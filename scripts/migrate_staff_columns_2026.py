#!/usr/bin/env python3
"""
Migration script (FEAT-255): Seed annual surgicalColumnSchedules['2026']
per Notice 116/TB-KHTH (19/10/2026) and synchronize academic degrees (ThS. BSCKI
for staff IDs 7, 8, 9) and P.KHTH deputy position note (staff ID 5).

Safety guarantees:
- Acquires cross-process `.db.lock` alongside `db.json` when `--apply` is used.
- Creates a timestamped pre-migration backup + `.sha256` BEFORE writing.
- Atomic write (`temp file + flush + os.fsync + os.replace`).
- Idempotent: re-running after `--apply` reports `total_changed == 0`.
- Zero PHI in stdout/stderr.
"""

import argparse
import copy
import fcntl
import hashlib
import json
import os
import shutil
import sys
import tempfile
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from surgery_approval_engine import DEFAULT_SURGICAL_COLUMN_SCHEDULE_2026  # noqa: E402

VN_TZ = timezone(timedelta(hours=7))
THS_BSCKI_IDS = {7, 8, 9}
PKHTH_DEPUTY_ID = 5
PKHTH_NOTE = "Phó Trưởng phòng Điều hành (P.KHTH)"


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


class _DbFileLock:
    def __init__(self, lock_path: Path):
        self.lock_path = lock_path
        self._fd = None

    def __enter__(self):
        self.lock_path.parent.mkdir(parents=True, exist_ok=True)
        self._fd = open(self.lock_path, "a+", encoding="utf-8")
        fcntl.flock(self._fd, fcntl.LOCK_EX)
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            if self._fd is not None:
                fcntl.flock(self._fd, fcntl.LOCK_UN)
                self._fd.close()
        finally:
            self._fd = None


def run_migration(db_path: Path, backup_dir: Path, apply: bool) -> dict:
    db_path = db_path.resolve()
    backup_dir = backup_dir.resolve()
    if not db_path.is_file():
        raise FileNotFoundError(f"DB file not found: {db_path}")

    lock_path = db_path.parent / ".db.lock"
    ctx = _DbFileLock(lock_path) if apply else nullcontext()

    with ctx:
        data = json.loads(db_path.read_text(encoding="utf-8"))
        staff_changed = 0
        schedule_changed = 0

        for item in data.get("staff") or []:
            if not isinstance(item, dict):
                continue
            sid = item.get("id")
            if sid in THS_BSCKI_IDS and str(item.get("title") or "").strip() == "BSCKI":
                staff_changed += 1
                if apply:
                    item["title"] = "ThS. BSCKI"
            if sid == PKHTH_DEPUTY_ID and str(item.get("positionNote") or "").strip() != PKHTH_NOTE:
                staff_changed += 1
                if apply:
                    item["positionNote"] = PKHTH_NOTE

        raw_scheds = data.get("surgicalColumnSchedules")
        if not isinstance(raw_scheds, dict) or "2026" not in raw_scheds or not isinstance(raw_scheds.get("2026"), dict) or not isinstance((raw_scheds.get("2026") or {}).get("columns"), dict):
            schedule_changed = 1
            if apply:
                if not isinstance(raw_scheds, dict):
                    data["surgicalColumnSchedules"] = {}
                data["surgicalColumnSchedules"]["2026"] = copy.deepcopy(DEFAULT_SURGICAL_COLUMN_SCHEDULE_2026)

        total_changed = staff_changed + schedule_changed
        backup_path_str = None
        backup_sha256 = None

        if apply and total_changed > 0:
            revs = data.setdefault("_revisions", {})
            if staff_changed > 0:
                revs["staff"] = int(revs.get("staff", 1) or 1) + 1
            if schedule_changed > 0:
                revs["surgicalColumnSchedules"] = int(revs.get("surgicalColumnSchedules", 1) or 1) + 1

            backup_dir.mkdir(parents=True, exist_ok=True)
            ts = datetime.now(VN_TZ).strftime("%Y%m%d_%H%M%S")
            backup_path = backup_dir / f"db_pre_columns_2026_{ts}.json"
            suffix = 1
            while backup_path.exists():
                backup_path = backup_dir / f"db_pre_columns_2026_{ts}_{suffix}.json"
                suffix += 1
            shutil.copy2(db_path, backup_path)
            backup_sha256 = _sha256_file(backup_path)
            (Path(str(backup_path) + ".sha256")).write_text(
                f"{backup_sha256}  {backup_path.name}\n", encoding="utf-8"
            )
            backup_path_str = str(backup_path)

            serialized = json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")
            fd, tmp_name = tempfile.mkstemp(prefix=".db_col26_", suffix=".tmp", dir=str(db_path.parent))
            tmp_path = Path(tmp_name)
            try:
                with os.fdopen(fd, "wb") as tf:
                    tf.write(serialized)
                    tf.flush()
                    os.fsync(tf.fileno())
                os.chmod(tmp_path, 0o664 if os.geteuid() == 0 else 0o644)
                os.replace(tmp_path, db_path)
            finally:
                if tmp_path.exists():
                    tmp_path.unlink(missing_ok=True)

        return {
            "mode": "apply" if apply else "dry_run",
            "db_path": str(db_path),
            "staff_changed": staff_changed,
            "schedule_changed": schedule_changed,
            "total_changed": total_changed,
            "backup_path": backup_path_str,
            "backup_sha256": backup_sha256,
        }


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed 2026 surgical column schedules & doctor titles (116/TB-KHTH).")
    parser.add_argument("--db-path", default=str(REPO_ROOT / "data" / "db.json"))
    parser.add_argument("--backup-dir", default=str(REPO_ROOT / "data" / "backups"))
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--dry-run", action="store_true", help="Inspect only (default).")
    group.add_argument("--apply", action="store_true", help="Backup and apply migration atomically.")
    args = parser.parse_args()

    res = run_migration(Path(args.db_path), Path(args.backup_dir), apply=bool(args.apply))
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
