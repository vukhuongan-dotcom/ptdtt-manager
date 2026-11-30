#!/usr/bin/env python3
"""
Migration script (FEAT-254): Normalize all historical patientName values to
Unicode NFC Vietnamese UPPERCASE across ptdtt-manager DB collections.

Safety guarantees:
- Acquires cross-process `.db.lock` alongside `db.json` when `--apply` is used.
- Creates a timestamped pre-migration backup + `.sha256` BEFORE writing.
- Atomic write (`temp file + flush + os.fsync + os.replace`).
- Preserves 100% of `approval`, `episodeId`, `caseRevision`, and journal hashes.
- Idempotent: re-running after `--apply` reports `total_changed == 0`.
- Zero PHI in stdout/stderr (prints counts, approval parity, backup path & SHA-256 only).
"""

import argparse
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

from surgery_approval_engine import normalize_patient_name_upper  # noqa: E402

VN_TZ = timezone(timedelta(hours=7))
COLLECTIONS = (
    "surgeries",
    "surgeriesTrash",
    "surgeriesArchivedInactive",
    "robotCases",
    "robotCasesSandbox",
)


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


def _count_approved(data: dict) -> int:
    count = 0
    for col in ("surgeries", "surgeriesTrash", "surgeriesArchivedInactive"):
        for item in data.get(col) or []:
            if isinstance(item, dict) and (item.get("approval") or {}).get("status") == "approved":
                count += 1
    return count


def run_migration(db_path: Path, backup_dir: Path, apply: bool) -> dict:
    db_path = db_path.resolve()
    backup_dir = backup_dir.resolve()
    if not db_path.is_file():
        raise FileNotFoundError(f"DB file not found: {db_path}")

    lock_path = db_path.parent / ".db.lock"
    ctx = _DbFileLock(lock_path) if apply else nullcontext()

    with ctx:
        raw_bytes = db_path.read_bytes()
        data = json.loads(raw_bytes.decode("utf-8"))
        approved_before = _count_approved(data)
        last_app_hash_before = data.get("_lastApprovalJournalHash")
        last_attr_hash_before = data.get("_lastAttributionJournalHash")

        per_collection = {}
        total_changed = 0
        revs = data.get("_revisions") if isinstance(data.get("_revisions"), dict) else {}

        for col in COLLECTIONS:
            items = data.get(col)
            if not isinstance(items, list):
                per_collection[col] = {"total": 0, "named": 0, "changed": 0}
                continue
            named = 0
            changed = 0
            for item in items:
                if not isinstance(item, dict):
                    continue
                old_val = item.get("patientName")
                if not isinstance(old_val, str) or not old_val.strip():
                    continue
                named += 1
                new_val = normalize_patient_name_upper(old_val)
                if new_val != old_val:
                    changed += 1
                    if apply:
                        item["patientName"] = new_val
            if apply and changed > 0:
                if "_revisions" not in data or not isinstance(data.get("_revisions"), dict):
                    data["_revisions"] = revs
                data["_revisions"][col] = int(data["_revisions"].get(col, 1) or 1) + 1
            per_collection[col] = {"total": len(items), "named": named, "changed": changed}
            total_changed += changed

        approved_after = _count_approved(data)
        backup_path_str = None
        backup_sha256 = None

        if apply and total_changed > 0:
            backup_dir.mkdir(parents=True, exist_ok=True)
            ts = datetime.now(VN_TZ).strftime("%Y%m%d_%H%M%S")
            backup_path = backup_dir / f"db_pre_uppercase_{ts}.json"
            suffix = 1
            while backup_path.exists():
                backup_path = backup_dir / f"db_pre_uppercase_{ts}_{suffix}.json"
                suffix += 1
            shutil.copy2(db_path, backup_path)
            backup_sha256 = _sha256_file(backup_path)
            (Path(str(backup_path) + ".sha256")).write_text(
                f"{backup_sha256}  {backup_path.name}\n", encoding="utf-8"
            )
            backup_path_str = str(backup_path)

            serialized = json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")
            fd, tmp_name = tempfile.mkstemp(prefix=".db_upper_", suffix=".tmp", dir=str(db_path.parent))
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
            "total_changed": total_changed,
            "collections": per_collection,
            "approved_before": approved_before,
            "approved_after": approved_after,
            "journal_hashes_preserved": (
                data.get("_lastApprovalJournalHash") == last_app_hash_before
                and data.get("_lastAttributionJournalHash") == last_attr_hash_before
            ),
            "backup_path": backup_path_str,
            "backup_sha256": backup_sha256,
        }


def main() -> int:
    parser = argparse.ArgumentParser(description="Migrate patientName values to Unicode NFC UPPERCASE.")
    parser.add_argument("--db-path", default=str(REPO_ROOT / "data" / "db.json"))
    parser.add_argument("--backup-dir", default=str(REPO_ROOT / "data" / "backups"))
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--dry-run", action="store_true", help="Inspect only (default).")
    group.add_argument("--apply", action="store_true", help="Backup and write normalized DB atomically.")
    args = parser.parse_args()

    result = run_migration(Path(args.db_path), Path(args.backup_dir), apply=bool(args.apply))
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
