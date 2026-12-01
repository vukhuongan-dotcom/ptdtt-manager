#!/usr/bin/env python3
"""
Idempotent Migration Script for FEAT-257:
Multi-Robot Systems (H1, H2, D) & Da Vinci 17-Case Quota (effective 2026-12-01).

Rules (Zero-PHI output — counts only):
  1. robotConfig: sets sharedSingleRobotSystem=False, robotConfigSchemaVersion=3,
     and initializes robotSystems + davinciQuota if missing.
  2. surgeries[] (approachType == "robot" or surgeryType == "robot"):
     - date < "2026-12-01" and missing robotSystem -> robotSystem = "D"
       (and robotSyncMeta.robotSystem = "D" when dict exists)
     - date >= "2026-12-01" and missing robotSystem -> preserved as "" (unassigned)
  3. robotCases[] (excluding status == "da_xep_noisoi"):
     - non-empty surgeryDate < "2026-12-01" and missing robotSystem -> robotSystem = "D"
     - surgeryDate >= "2026-12-01" and missing robotSystem -> preserved as ""
"""

import argparse
import copy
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

from surgery_approval_engine import (  # noqa: E402
    DEFAULT_DAVINCI_QUOTA,
    ROBOT_SYSTEM_META,
    get_robot_config,
    is_valid_iso_date,
    normalize_robot_system,
)

CUTOFF_DATE = "2026-12-01"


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


def migrate_db_dict(db: dict) -> dict:
    """Applies FEAT-257 multi-system migration in memory. Returns Zero-PHI summary counts."""
    counts = {
        "config_updated": 0,
        "surgeries_migrated_d": 0,
        "surgeries_post_cutoff_unset": 0,
        "robot_cases_migrated_d": 0,
        "robot_cases_post_cutoff_unset": 0,
        "total_changed": 0,
    }

    raw_cfg = db.get("robotConfig")
    norm_cfg = get_robot_config(db)
    cfg_needs_update = (
        not isinstance(raw_cfg, dict)
        or raw_cfg.get("sharedSingleRobotSystem") is not False
        or int(raw_cfg.get("robotConfigSchemaVersion") or 1) < 3
        or not isinstance(raw_cfg.get("davinciQuota"), dict)
        or not isinstance(raw_cfg.get("robotSystems"), dict)
    )
    if cfg_needs_update:
        norm_cfg["sharedSingleRobotSystem"] = False
        norm_cfg["robotConfigSchemaVersion"] = 3
        norm_cfg.setdefault("robotSystems", copy.deepcopy(ROBOT_SYSTEM_META))
        norm_cfg.setdefault("davinciQuota", copy.deepcopy(DEFAULT_DAVINCI_QUOTA))
        db["robotConfig"] = norm_cfg
        counts["config_updated"] = 1

    for surg in (db.get("surgeries") or []):
        if not isinstance(surg, dict):
            continue
        if surg.get("approachType") != "robot" and surg.get("surgeryType") != "robot":
            continue
        s_date = str(surg.get("date") or "").strip()
        cur_sys = normalize_robot_system(surg.get("robotSystem"))
        sync_meta = surg.get("robotSyncMeta")
        meta_sys = normalize_robot_system(sync_meta.get("robotSystem")) if isinstance(sync_meta, dict) else ""

        if is_valid_iso_date(s_date) and s_date < CUTOFF_DATE:
            if not cur_sys:
                surg["robotSystem"] = "D"
                if isinstance(sync_meta, dict):
                    sync_meta["robotSystem"] = "D"
                counts["surgeries_migrated_d"] += 1
            elif isinstance(sync_meta, dict) and not meta_sys:
                sync_meta["robotSystem"] = cur_sys
                counts["surgeries_migrated_d"] += 1
        elif is_valid_iso_date(s_date) and s_date >= CUTOFF_DATE:
            if not cur_sys:
                counts["surgeries_post_cutoff_unset"] += 1

    for rc in (db.get("robotCases") or []):
        if not isinstance(rc, dict):
            continue
        if rc.get("status") in ("da_xep_noisoi", "archived_deleted"):
            continue
        s_date = str(rc.get("surgeryDate") or "").strip()
        if not is_valid_iso_date(s_date):
            continue
        cur_sys = normalize_robot_system(rc.get("robotSystem"))
        if s_date < CUTOFF_DATE:
            if not cur_sys:
                rc["robotSystem"] = "D"
                counts["robot_cases_migrated_d"] += 1
        else:
            if not cur_sys:
                counts["robot_cases_post_cutoff_unset"] += 1

    counts["total_changed"] = (
        counts["config_updated"]
        + counts["surgeries_migrated_d"]
        + counts["robot_cases_migrated_d"]
    )
    if counts["total_changed"] > 0:
        revs = db.setdefault("_revisions", {})
        if counts["config_updated"]:
            revs["robotConfig"] = int(revs.get("robotConfig", 1) or 1) + 1
        if counts["surgeries_migrated_d"]:
            revs["surgeries"] = int(revs.get("surgeries", 1) or 1) + 1
        if counts["robot_cases_migrated_d"]:
            revs["robotCases"] = int(revs.get("robotCases", 1) or 1) + 1
    return counts


def run_cli(argv=None) -> int:
    parser = argparse.ArgumentParser(description="FEAT-257 multi-robot system migration (Zero-PHI).")
    parser.add_argument("--db", required=True, help="Path to db.json")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="Inspect counts without modifying db.json")
    mode.add_argument("--apply", action="store_true", help="Create backup + .sha256 and write migrated db.json")
    parser.add_argument("--backup-dir", default="/var/backups/ptdtt", help="Backup directory for --apply")
    args = parser.parse_args(argv)

    db_path = Path(args.db).resolve()
    if not db_path.exists():
        print(json.dumps({"ok": False, "error": f"DB file not found: {db_path}"}, ensure_ascii=False))
        return 1

    lock_path = db_path.with_name(".db.lock")
    lock_fd = open(lock_path, "a+")
    try:
        fcntl.flock(lock_fd, fcntl.LOCK_EX)
        with open(db_path, "r", encoding="utf-8") as rf:
            db = json.load(rf)

        counts = migrate_db_dict(db)
        result = {
            "ok": True,
            "mode": "apply" if args.apply else "dry-run",
            "cutoffDate": CUTOFF_DATE,
            **counts,
        }
        if args.apply and counts["total_changed"] > 0:
            bdir = Path(args.backup_dir)
            bdir.mkdir(parents=True, exist_ok=True)
            ts = datetime.now().strftime("%Y%m%d_%H%M%S")
            bpath = bdir / f"db_pre_feat257_{ts}.json"
            with open(db_path, "rb") as src, open(bpath, "wb") as dst:
                dst.write(src.read())
                dst.flush()
                os.fsync(dst.fileno())
            digest = _sha256_file(bpath)
            sha_path = bpath.with_suffix(".json.sha256")
            sha_path.write_text(f"{digest}  {bpath.name}\n", encoding="utf-8")
            db["_lastModified"] = datetime.now().isoformat()
            _atomic_write_json(db_path, db)
            result["backupPath"] = str(bpath)
            result["backupSha256"] = digest
        print(json.dumps(result, ensure_ascii=False))
        return 0
    finally:
        fcntl.flock(lock_fd, fcntl.LOCK_UN)
        lock_fd.close()


if __name__ == "__main__":
    raise SystemExit(run_cli())
