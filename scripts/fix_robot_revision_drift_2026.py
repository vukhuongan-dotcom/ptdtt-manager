#!/usr/bin/env python3
"""
Idempotent Repair Script for BUG-269:
Reconciles active Robot-linked surgeries whose surgeries[].robotSyncMeta.robotCaseRevision
drifted from robotCases[].caseRevision (caused by auto_date_rollover, migrate_robot_cases_v2,
or mark_completed before BUG-269).
Uses fcntl.flock on .db.lock, creates SHA-256 backup before --apply, writes compact JSON,
and prints Zero-PHI output (IDs, codes, revision ints, and counts only).
"""

import argparse
import fcntl
import hashlib
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

VN_TZ = timezone(timedelta(hours=7))


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as rf:
        for chunk in iter(lambda: rf.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _atomic_write_json(path: Path, payload: dict) -> None:
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as wf:
        json.dump(payload, wf, ensure_ascii=False, separators=(",", ":"))
        wf.flush()
        os.fsync(wf.fileno())
    os.replace(tmp, path)


def repair_db_dict(db: dict) -> dict:
    """Syncs robotSyncMeta.robotCaseRevision == rcase['caseRevision'] in memory. Zero-PHI."""
    robot_cases = {}
    for rc in (db.get("robotCases") or []):
        if not isinstance(rc, dict):
            continue
        code = str(rc.get("robotCaseCode") or rc.get("soNV") or "").strip()
        if code:
            robot_cases[code] = rc

    now_vn = datetime.now(VN_TZ).isoformat(timespec="seconds")
    repaired_items = []
    for surg in (db.get("surgeries") or []):
        if not isinstance(surg, dict):
            continue
        code = str(surg.get("robotCaseId") or "").strip()
        if not code:
            continue
        rcase = robot_cases.get(code)
        if not isinstance(rcase, dict):
            continue

        target_rev = int(rcase.get("caseRevision", 1) or 1)
        meta = surg.get("robotSyncMeta")
        if not isinstance(meta, dict):
            meta = {}
            surg["robotSyncMeta"] = meta
        old_meta_rev = meta.get("robotCaseRevision")
        if old_meta_rev == target_rev:
            continue

        meta["robotCaseRevision"] = target_rev
        meta["syncedAt"] = now_vn
        repaired_items.append({
            "surgeryId": surg.get("id"),
            "robotCaseId": code,
            "date": surg.get("date"),
            "rcStatus": rcase.get("status"),
            "oldRobotCaseRevision": old_meta_rev,
            "newRobotCaseRevision": target_rev,
        })

    if repaired_items:
        revs = db.setdefault("_revisions", {})
        revs["surgeries"] = int(revs.get("surgeries", 1) or 1) + 1
        db["_lastModified"] = datetime.now().isoformat()

    return {
        "repaired_count": len(repaired_items),
        "repaired_items": repaired_items,
    }


def run_cli(argv=None) -> int:
    parser = argparse.ArgumentParser(description="BUG-269 robotCaseRevision drift repair (Zero-PHI).")
    parser.add_argument("--db", required=True, help="Path to db.json")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="Inspect drift count without modifying db.json")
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

            if args.apply and summary["repaired_count"] > 0:
                backup_dir = Path(args.backup_dir)
                backup_dir.mkdir(parents=True, exist_ok=True)
                stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                backup_path = backup_dir / f"db_pre_bug269_{stamp}.json"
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
