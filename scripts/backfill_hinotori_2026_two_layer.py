#!/usr/bin/env python3
"""
Idempotent Zero-PHI 2-Layer Backfill Tool for 2026 Hinotori Robot Cases (FEAT-298).

Populates the 4 official DVKT classification fields (`dvktEntryId`, `dvktCode`,
`dvktOfficialName`, `procedureClass`) on non-sandbox 2026 Hinotori (`robotSystem == 'H'`)
records in `surgeries[]` and `robotCases[]` WITHOUT modifying clinical `method` or
`robotProcedure` strings (including intentionally preserving empty strings if blank).
"""

from __future__ import annotations

import argparse
import copy
import fcntl
import json
import os
import shutil
import stat
import sys
import tempfile
from datetime import datetime, timezone, timedelta
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import surgery_approval_engine as eng  # noqa: E402


def _now_vn_stamp() -> str:
    return datetime.now(timezone(timedelta(hours=7))).strftime("%Y%m%d_%H%M%S")


def _is_hinotori_surgery(s: dict, year_prefix: str, *, include_sandbox: bool = False) -> bool:
    if not isinstance(s, dict):
        return False
    if not include_sandbox and s.get("isTestSandboxCase") is True:
        return False
    if not str(s.get("date") or "").startswith(year_prefix):
        return False
    is_robot = s.get("approachType") == "robot" or s.get("surgeryType") == "robot"
    if not is_robot:
        return False
    raw_sys = s.get("robotSystem") or (s.get("robotSyncMeta") or {}).get("robotSystem") or ""
    return eng.normalize_robot_system(raw_sys) == "H"


def _is_hinotori_robot_case(rc: dict, year_prefix: str, *, include_sandbox: bool = False) -> bool:
    if not isinstance(rc, dict):
        return False
    if not include_sandbox and rc.get("isTestSandboxCase") is True:
        return False
    date_ref = str(rc.get("surgeryDate") or rc.get("createdAt") or "")
    if not date_ref.startswith(year_prefix):
        return False
    if rc.get("status") == "da_xep_noisoi" or rc.get("scheduledApproach") == "noisoi":
        return False
    return eng.normalize_robot_system(rc.get("robotSystem") or "") == "H"


def backfill_hinotori_two_layer(
    db: dict,
    catalog: dict,
    *,
    year: int = 2026,
    apply: bool = False,
    include_sandbox: bool = False,
) -> dict:
    year_prefix = f"{int(year):04d}-"
    surgeries = db.get("surgeries") or []
    robot_cases = db.get("robotCases") or []

    s_matched = 0
    s_updated = 0
    rc_matched = 0
    rc_updated = 0
    unresolved = []
    details = []

    for s in surgeries:
        if not _is_hinotori_surgery(s, year_prefix, include_sandbox=include_sandbox):
            continue
        s_matched += 1
        cur_eid = str(s.get("dvktEntryId") or "").strip()
        if cur_eid == "OUTSIDE_CATALOG":
            continue
        method_val = str(s.get("method") or "").strip()
        diag_val = str(s.get("diagnosis") or "").strip()
        resolved = eng.resolve_robot_dvkt_from_catalog(
            catalog,
            dvkt_entry_id=cur_eid,
            method=method_val,
            diagnosis=diag_val,
        )
        if not resolved["dvktEntryId"]:
            unresolved.append({"collection": "surgeries", "key": str(s.get("id")), "date": str(s.get("date") or "")})
            continue
        changed = any(str(s.get(fk) or "") != str(resolved[fk]) for fk in eng.ROBOT_DVKT_FIELDS)
        if changed:
            s_updated += 1
            if apply:
                for fk in eng.ROBOT_DVKT_FIELDS:
                    s[fk] = resolved[fk]
            details.append({
                "collection": "surgeries",
                "key": str(s.get("id")),
                "date": str(s.get("date") or ""),
                "dvktEntryId": resolved["dvktEntryId"],
                "dvktCode": resolved["dvktCode"],
                "procedureClass": resolved["procedureClass"],
                "methodWasEmpty": not bool(method_val),
            })

    for rc in robot_cases:
        if not _is_hinotori_robot_case(rc, year_prefix, include_sandbox=include_sandbox):
            continue
        rc_matched += 1
        cur_eid = str(rc.get("dvktEntryId") or "").strip()
        if cur_eid == "OUTSIDE_CATALOG":
            continue
        proc_val = str(rc.get("robotProcedure") or "").strip()
        diag_val = str(rc.get("diagnosis") or "").strip()
        resolved = eng.resolve_robot_dvkt_from_catalog(
            catalog,
            dvkt_entry_id=cur_eid,
            method=proc_val,
            diagnosis=diag_val,
        )
        if not resolved["dvktEntryId"]:
            unresolved.append({"collection": "robotCases", "key": str(rc.get("robotCaseCode") or rc.get("soNV") or ""), "date": str(rc.get("surgeryDate") or "")})
            continue
        changed = any(str(rc.get(fk) or "") != str(resolved[fk]) for fk in eng.ROBOT_DVKT_FIELDS)
        if changed:
            rc_updated += 1
            if apply:
                for fk in eng.ROBOT_DVKT_FIELDS:
                    rc[fk] = resolved[fk]
            details.append({
                "collection": "robotCases",
                "key": str(rc.get("robotCaseCode") or rc.get("soNV") or ""),
                "date": str(rc.get("surgeryDate") or ""),
                "dvktEntryId": resolved["dvktEntryId"],
                "dvktCode": resolved["dvktCode"],
                "procedureClass": resolved["procedureClass"],
                "methodWasEmpty": not bool(proc_val),
            })

    if apply and (s_updated > 0 or rc_updated > 0):
        revs = db.setdefault("_revisions", {})
        if s_updated > 0:
            revs["surgeries"] = int(revs.get("surgeries", 1)) + 1
        if rc_updated > 0:
            revs["robotCases"] = int(revs.get("robotCases", 1)) + 1
        db["_lastModified"] = eng.now_vn_iso()

    return {
        "year": int(year),
        "mode": "apply" if apply else "dry-run",
        "surgeriesMatched": s_matched,
        "surgeriesUpdated": s_updated,
        "robotCasesMatched": rc_matched,
        "robotCasesUpdated": rc_updated,
        "unresolved": unresolved,
        "details": details,
    }


def _atomic_write_json(path: Path, data: dict) -> None:
    orig_stat = path.stat() if path.exists() else None
    fd, tmp_name = tempfile.mkstemp(prefix=".db_backfill_", suffix=".json", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
            f.flush()
            os.fsync(f.fileno())
        if orig_stat is not None:
            os.chmod(tmp_name, stat.S_IMODE(orig_stat.st_mode))
            try:
                os.chown(tmp_name, orig_stat.st_uid, orig_stat.st_gid)
            except (AttributeError, PermissionError):
                pass
        os.replace(tmp_name, str(path))
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description="Backfill 2-layer Hinotori DVKT fields for 2026 Robot cases (Zero-PHI).")
    parser.add_argument("--db", default="/var/www/ptdtt-manager/data/db.json", help="Path to db.json")
    parser.add_argument("--catalog", default=str(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json"), help="Path to procedure catalog JSON")
    parser.add_argument("--year", type=int, default=2026, help="Target surgery year")
    parser.add_argument("--backup-dir", default="/var/backups/ptdtt", help="Directory for pre-apply backup")
    parser.add_argument("--include-sandbox", action="store_true", help="Also include [TEST] sandbox cases")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--dry-run", action="store_true", help="Preview changes without modifying db.json (default)")
    group.add_argument("--apply", action="store_true", help="Persist backfilled fields atomically with backup & flock")
    args = parser.parse_args()

    db_path = Path(args.db).resolve()
    cat_path = Path(args.catalog).resolve()
    if not db_path.is_file():
        print(json.dumps({"error": f"DB not found: {db_path}"}))
        return 2
    if not cat_path.is_file():
        print(json.dumps({"error": f"Catalog not found: {cat_path}"}))
        return 2

    catalog = json.loads(cat_path.read_text(encoding="utf-8"))

    if not args.apply:
        db = json.loads(db_path.read_text(encoding="utf-8"))
        report = backfill_hinotori_two_layer(db, catalog, year=args.year, apply=False, include_sandbox=args.include_sandbox)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0 if not report["unresolved"] else 1

    lock_path = db_path.parent / ".db.lock"
    lock_fd = os.open(str(lock_path), os.O_CREAT | os.O_RDWR, 0o644)
    backup_written = None
    try:
        fcntl.flock(lock_fd, fcntl.LOCK_EX)
        db = json.loads(db_path.read_text(encoding="utf-8"))
        preview = backfill_hinotori_two_layer(copy.deepcopy(db), catalog, year=args.year, apply=False, include_sandbox=args.include_sandbox)
        if preview["surgeriesUpdated"] > 0 or preview["robotCasesUpdated"] > 0:
            bdir = Path(args.backup_dir)
            bdir.mkdir(parents=True, exist_ok=True)
            backup_path = bdir / f"db_pre_feat298_hinotori_backfill_{_now_vn_stamp()}.json"
            shutil.copy2(str(db_path), str(backup_path))
            os.chmod(str(backup_path), 0o600)
            backup_written = str(backup_path)
            report = backfill_hinotori_two_layer(db, catalog, year=args.year, apply=True, include_sandbox=args.include_sandbox)
            _atomic_write_json(db_path, db)
        else:
            report = preview
            report["mode"] = "apply"
        report["backupPath"] = backup_written
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0 if not report["unresolved"] else 1
    finally:
        fcntl.flock(lock_fd, fcntl.LOCK_UN)
        os.close(lock_fd)


if __name__ == "__main__":
    raise SystemExit(main())
