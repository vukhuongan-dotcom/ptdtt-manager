#!/usr/bin/env python3
"""
Idempotent Migration Script for FEAT-258:
Consolidate Hinotori systems (H1/H2 -> H) with 2 parallel slots per Ca (4->6 cases/day),
preserve Da Vinci (D) 17-case quota, and upgrade robotConfigSchemaVersion to 4.
Zero-PHI output — counts only.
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
    normalize_robot_system,
)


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
    """Applies FEAT-258 Hinotori H1/H2 -> H consolidation in memory. Returns Zero-PHI counts."""
    counts = {
        "config_updated": 0,
        "robot_cases_h1_h2_to_h": 0,
        "surgeries_h1_h2_to_h": 0,
        "trash_or_archive_h1_h2_to_h": 0,
        "total_changed": 0,
    }

    raw_cfg = db.get("robotConfig")
    norm_cfg = get_robot_config(db)
    raw_systems = (raw_cfg or {}).get("robotSystems") if isinstance(raw_cfg, dict) else None
    has_old_keys = isinstance(raw_systems, dict) and (
        "H1" in raw_systems or "H2" in raw_systems or set(raw_systems.keys()) != {"H", "D"}
    )
    h_meta = (raw_systems or {}).get("H") if isinstance(raw_systems, dict) else None
    cfg_needs_update = (
        not isinstance(raw_cfg, dict)
        or int(raw_cfg.get("robotConfigSchemaVersion") or 1) < 4
        or has_old_keys
        or not isinstance(h_meta, dict)
        or h_meta.get("slotsPerCaseSlot") != 2
        or h_meta.get("maxDailySlots") != 6
        or h_meta.get("standardDailySlots") not in (4, 6)
        or not isinstance(raw_cfg.get("davinciQuota"), dict)
    )
    if cfg_needs_update:
        norm_cfg["sharedSingleRobotSystem"] = False
        norm_cfg["robotConfigSchemaVersion"] = 4
        norm_systems = copy.deepcopy(ROBOT_SYSTEM_META)
        if isinstance(h_meta, dict) and h_meta.get("standardDailySlots") in (4, 6):
            norm_systems["H"]["standardDailySlots"] = int(h_meta["standardDailySlots"])
        norm_cfg["robotSystems"] = norm_systems
        if not isinstance(norm_cfg.get("davinciQuota"), dict):
            norm_cfg["davinciQuota"] = copy.deepcopy(DEFAULT_DAVINCI_QUOTA)
        db["robotConfig"] = norm_cfg
        counts["config_updated"] = 1

    for rc in (db.get("robotCases") or []):
        if not isinstance(rc, dict):
            continue
        raw_sys = str(rc.get("robotSystem") or "").strip().upper()
        if raw_sys in ("H1", "H2", "HINOTORI 1", "HINOTORI 2"):
            rc["robotSystem"] = normalize_robot_system(raw_sys)
            counts["robot_cases_h1_h2_to_h"] += 1

    for surg in (db.get("surgeries") or []):
        if not isinstance(surg, dict):
            continue
        changed_row = False
        raw_sys = str(surg.get("robotSystem") or "").strip().upper()
        if raw_sys in ("H1", "H2", "HINOTORI 1", "HINOTORI 2"):
            surg["robotSystem"] = normalize_robot_system(raw_sys)
            changed_row = True
        meta = surg.get("robotSyncMeta")
        if isinstance(meta, dict):
            m_raw = str(meta.get("robotSystem") or "").strip().upper()
            if m_raw in ("H1", "H2", "HINOTORI 1", "HINOTORI 2"):
                meta["robotSystem"] = normalize_robot_system(m_raw)
                changed_row = True
        if changed_row:
            counts["surgeries_h1_h2_to_h"] += 1

    for col in ("surgeriesTrash", "surgeriesArchivedInactive"):
        for item in (db.get(col) or []):
            if not isinstance(item, dict):
                continue
            changed_row = False
            raw_sys = str(item.get("robotSystem") or "").strip().upper()
            if raw_sys in ("H1", "H2", "HINOTORI 1", "HINOTORI 2"):
                item["robotSystem"] = normalize_robot_system(raw_sys)
                changed_row = True
            meta = item.get("robotSyncMeta")
            if isinstance(meta, dict):
                m_raw = str(meta.get("robotSystem") or "").strip().upper()
                if m_raw in ("H1", "H2", "HINOTORI 1", "HINOTORI 2"):
                    meta["robotSystem"] = normalize_robot_system(m_raw)
                    changed_row = True
            if changed_row:
                counts["trash_or_archive_h1_h2_to_h"] += 1

    counts["total_changed"] = (
        counts["config_updated"]
        + counts["robot_cases_h1_h2_to_h"]
        + counts["surgeries_h1_h2_to_h"]
        + counts["trash_or_archive_h1_h2_to_h"]
    )
    if counts["total_changed"] > 0:
        revs = db.setdefault("_revisions", {})
        if counts["config_updated"]:
            revs["robotConfig"] = int(revs.get("robotConfig", 1) or 1) + 1
        if counts["robot_cases_h1_h2_to_h"]:
            revs["robotCases"] = int(revs.get("robotCases", 1) or 1) + 1
        if counts["surgeries_h1_h2_to_h"]:
            revs["surgeries"] = int(revs.get("surgeries", 1) or 1) + 1
    return counts


def run_cli(argv=None) -> int:
    parser = argparse.ArgumentParser(description="FEAT-258 Hinotori H1/H2->H pool migration (Zero-PHI).")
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
            **counts,
        }
        if args.apply and counts["total_changed"] > 0:
            bdir = Path(args.backup_dir)
            bdir.mkdir(parents=True, exist_ok=True)
            ts = datetime.now().strftime("%Y%m%d_%H%M%S")
            bpath = bdir / f"db_pre_feat258_{ts}.json"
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
