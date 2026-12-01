#!/usr/bin/env python3
"""
Idempotent Repair Script for BUG-259:
Normalize active Robot-linked surgeries (scheduledApproach == 'robot') whose
surgeryType or approachType drifted from 'robot' (e.g. linked from an existing
Weekly Schedule surgery before link_existing_surgery synced both fields).
Zero-PHI output — IDs and counts only.
"""

import argparse
import fcntl
import hashlib
import json
import os
import sys
from datetime import datetime
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as rf:
        for chunk in iter(lambda: rf.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _atomic_write_json(path: Path, payload: dict) -> None:
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as wf:
        json.dump(payload, wf, ensure_ascii=False, indent=2)
        wf.flush()
        os.fsync(wf.fileno())
    os.replace(tmp, path)


def _expected_approach_for_linked_surgery(surg: dict, rcase: dict | None) -> str:
    meta = surg.get("robotSyncMeta")
    if (
        (isinstance(rcase, dict) and (rcase.get("status") == "da_xep_noisoi" or rcase.get("scheduledApproach") == "noisoi"))
        or (isinstance(meta, dict) and meta.get("scheduledApproach") == "noisoi")
    ):
        return "noisoi"
    return "robot"


def repair_db_dict(db: dict) -> dict:
    """Normalizes mismatched linked Robot surgeries in memory. Returns Zero-PHI counts & IDs."""
    robot_cases = {}
    for rc in (db.get("robotCases") or []):
        if not isinstance(rc, dict):
            continue
        code = str(rc.get("robotCaseCode") or rc.get("soNV") or "").strip()
        if code:
            robot_cases[code] = rc

    repaired_items = []
    for surg in (db.get("surgeries") or []):
        if not isinstance(surg, dict):
            continue
        code = str(surg.get("robotCaseId") or "").strip()
        if not code:
            continue
        rcase = robot_cases.get(code)
        if _expected_approach_for_linked_surgery(surg, rcase) != "robot":
            continue

        old_approach = surg.get("approachType")
        old_type = surg.get("surgeryType")
        if old_approach == "robot" and old_type == "robot":
            continue

        surg["approachType"] = "robot"
        surg["surgeryType"] = "robot"
        repaired_items.append({
            "surgeryId": surg.get("id"),
            "robotCaseId": code,
            "date": surg.get("date"),
            "oldApproachType": old_approach,
            "oldSurgeryType": old_type,
        })

    if repaired_items:
        revs = db.setdefault("_revisions", {})
        revs["surgeries"] = int(revs.get("surgeries", 1) or 1) + 1

    return {
        "repaired_linked_robot": len(repaired_items),
        "repaired_items": repaired_items,
    }


def run_cli(argv=None) -> int:
    parser = argparse.ArgumentParser(description="BUG-259 linked Robot surgeryType/approachType repair (Zero-PHI).")
    parser.add_argument("--db", required=True, help="Path to db.json")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="Inspect counts without modifying db.json")
    mode.add_argument("--apply", action="store_true", help="Create backup + .sha256 and write repaired db.json")
    parser.add_argument("--backup-dir", default="/var/backups/ptdtt", help="Backup directory for --apply")
    args = parser.parse_args(argv)

    db_path = Path(args.db).resolve()
    if not db_path.exists():
        print(json.dumps({"ok": False, "error": f"DB file not found: {db_path}"}, ensure_ascii=False))
        return 1

    lock_path = db_path.with_name(".db.lock")
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with open(lock_path, "a+", encoding="utf-8") as lf:
        fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
        try:
            with open(db_path, "r", encoding="utf-8") as rf:
                db = json.load(rf)

            summary = repair_db_dict(db)
            out = {
                "ok": True,
                "mode": "dry-run" if args.dry_run else "apply",
                "db": str(db_path),
                "surgeriesRevision": int((db.get("_revisions") or {}).get("surgeries", 1) or 1),
                **summary,
            }

            if args.apply and summary["repaired_linked_robot"] > 0:
                backup_dir = Path(args.backup_dir)
                backup_dir.mkdir(parents=True, exist_ok=True)
                stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                backup_path = backup_dir / f"db_pre_bug259_{stamp}.json"
                raw_bytes = db_path.read_bytes()
                with open(backup_path, "wb") as bf:
                    bf.write(raw_bytes)
                    bf.flush()
                    os.fsync(bf.fileno())
                sha = _sha256_file(backup_path)
                backup_path.with_suffix(".json.sha256").write_text(f"{sha}  {backup_path.name}\n", encoding="utf-8")
                _atomic_write_json(db_path, db)
                out["backupPath"] = str(backup_path)
                out["backupSha256"] = sha

            print(json.dumps(out, ensure_ascii=False, indent=2))
            return 0
        finally:
            fcntl.flock(lf.fileno(), fcntl.LOCK_UN)


if __name__ == "__main__":
    raise SystemExit(run_cli())
