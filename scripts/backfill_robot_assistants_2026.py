#!/usr/bin/env python3
"""
Strict 1-to-1 Backfill Tool for 2026 Robot Surgery Assistants (Phụ 1–3) — FEAT-263.
Matches historical schedules[].robotSurgery[] entries to active surgeries[] strictly when
there is an unambiguous 1-to-1 (day, session) or single-case-day match.
Zero-PHI: never outputs patient names, admission IDs, or phone numbers.
"""

import argparse
import copy
import json
import os
import re
import shutil
import sys
from datetime import datetime


def _pos_int(val):
    if isinstance(val, bool):
        return None
    try:
        iv = int(val)
        return iv if iv > 0 else None
    except (ValueError, TypeError):
        return None


def _slot_session(surg: dict):
    meta = surg.get("robotSyncMeta") if isinstance(surg.get("robotSyncMeta"), dict) else {}
    slot = str(surg.get("robotCaseSlot") or meta.get("caseSlot") or "").strip()
    m = re.search(r"(\d+)", slot)
    if m:
        s = int(m.group(1))
        if s in (1, 2, 3):
            return s
    if surg.get("isFirstCase") is True:
        return 1
    return None


def _is_robot_surgery(surg: dict) -> bool:
    return isinstance(surg, dict) and (
        surg.get("approachType") == "robot" or surg.get("surgeryType") == "robot"
    )


def run_backfill(
    db: dict,
    *,
    year: int = 2026,
    apply: bool = False,
    overwrite: bool = False,
) -> dict:
    year_prefix = f"{int(year):04d}-"
    surgeries = [s for s in (db.get("surgeries") or []) if isinstance(s, dict) and not s.get("isTestSandboxCase")]
    robot_cases = {
        str(rc.get("robotCaseCode") or rc.get("soNV") or "").strip(): rc
        for rc in (db.get("robotCases") or [])
        if isinstance(rc, dict) and str(rc.get("robotCaseCode") or rc.get("soNV") or "").strip()
    }

    by_day = {}
    by_day_session = {}
    for s in surgeries:
        if not _is_robot_surgery(s):
            continue
        d = str(s.get("date") or "").strip()
        if not d.startswith(year_prefix):
            continue
        by_day.setdefault(d, []).append(s)
        sess = _slot_session(s)
        if sess is not None:
            by_day_session.setdefault((d, sess), []).append(s)

    sched_entries_with_docs = []
    sched_day_counts = {}
    sched_day_sess_counts = {}
    for wk_rec in (db.get("schedules") or []):
        if not isinstance(wk_rec, dict):
            continue
        for entry in (wk_rec.get("robotSurgery") or []):
            if not isinstance(entry, dict):
                continue
            d = str(entry.get("day") or "").strip()
            if not d.startswith(year_prefix):
                continue
            raw_docs = entry.get("doctors") if isinstance(entry.get("doctors"), list) else []
            clean_docs = [_pos_int(raw_docs[i]) if i < len(raw_docs) else None for i in range(3)]
            if not any(clean_docs):
                continue
            sess = _pos_int(entry.get("session")) or 1
            if sess not in (1, 2, 3):
                sess = 1
            sched_entries_with_docs.append({
                "weekKey": wk_rec.get("weekKey") or "",
                "day": d,
                "session": sess,
                "doctors": clean_docs,
                "surgeryId": _pos_int(entry.get("surgeryId")),
            })
            sched_day_counts[d] = sched_day_counts.get(d, 0) + 1
            sched_day_sess_counts[(d, sess)] = sched_day_sess_counts.get((d, sess), 0) + 1

    stats = {
        "year": int(year),
        "mode": "apply" if apply else "dry-run",
        "total_schedule_entries_with_docs": len(sched_entries_with_docs),
        "matched_ready_to_backfill": 0,
        "already_synced": 0,
        "already_populated_skipped": 0,
        "ambiguous_skipped": 0,
        "unmatched_no_surgery": 0,
        "applied_count": 0,
        "linked_robot_cases_updated": 0,
        "matches_preview": [],
    }

    matched_sids = set()
    updated_rc = False

    for item in sched_entries_with_docs:
        d = item["day"]
        sess = item["session"]
        target_surg = None

        if item["surgeryId"] is not None:
            target_surg = next((s for s in by_day.get(d, []) if _pos_int(s.get("id")) == item["surgeryId"]), None)

        if target_surg is None:
            cands_ds = by_day_session.get((d, sess), [])
            if len(cands_ds) == 1 and sched_day_sess_counts.get((d, sess), 0) == 1:
                target_surg = cands_ds[0]
            else:
                cands_d = by_day.get(d, [])
                if len(cands_d) == 0:
                    stats["unmatched_no_surgery"] += 1
                    continue
                if len(cands_d) == 1 and sched_day_counts.get(d, 0) == 1:
                    target_surg = cands_d[0]
                else:
                    stats["ambiguous_skipped"] += 1
                    continue

        sid = _pos_int(target_surg.get("id"))
        if sid in matched_sids:
            stats["ambiguous_skipped"] += 1
            continue
        matched_sids.add(sid)

        main_id = _pos_int(target_surg.get("mainSurgeon"))
        seen = {main_id} if main_id else set()
        new_docs = []
        for did in item["doctors"]:
            if did and did not in seen:
                seen.add(did)
                new_docs.append(did)
            else:
                new_docs.append(None)

        cur_docs = [
            _pos_int(target_surg.get("assistSurgeon1")),
            _pos_int(target_surg.get("assistSurgeon2")),
            _pos_int(target_surg.get("assistSurgeon3")),
        ]
        if cur_docs == new_docs:
            stats["already_synced"] += 1
            continue
        if any(cur_docs) and not overwrite:
            stats["already_populated_skipped"] += 1
            continue

        stats["matched_ready_to_backfill"] += 1
        stats["matches_preview"].append({
            "date": d,
            "session": sess,
            "surgeryId": sid,
            "robotCaseId": str(target_surg.get("robotCaseId") or ""),
            "doctors": new_docs,
        })

        if apply:
            target_surg["assistSurgeon1"] = new_docs[0]
            target_surg["assistSurgeon2"] = new_docs[1]
            target_surg["assistSurgeon3"] = new_docs[2]
            target_surg["caseRevision"] = int(target_surg.get("caseRevision", 1) or 1) + 1
            stats["applied_count"] += 1
            rc_code = str(target_surg.get("robotCaseId") or "").strip()
            if rc_code and rc_code in robot_cases:
                rc = robot_cases[rc_code]
                rc["assistSurgeon1"] = new_docs[0]
                rc["assistSurgeon2"] = new_docs[1]
                rc["assistSurgeon3"] = new_docs[2]
                rc["caseRevision"] = int(rc.get("caseRevision", 1) or 1) + 1
                if isinstance(target_surg.get("robotSyncMeta"), dict):
                    target_surg["robotSyncMeta"]["robotCaseRevision"] = rc["caseRevision"]
                updated_rc = True
                stats["linked_robot_cases_updated"] += 1

    if apply and stats["applied_count"] > 0:
        revs = db.setdefault("_revisions", {})
        revs["surgeries"] = int(revs.get("surgeries", 1) or 1) + 1
        if updated_rc:
            revs["robotCases"] = int(revs.get("robotCases", 1) or 1) + 1

    return stats


def main():
    parser = argparse.ArgumentParser(description="Backfill 2026 Robot Assistants (Zero-PHI).")
    parser.add_argument("--db", default="data/db.json", help="Path to db.json")
    parser.add_argument("--year", type=int, default=2026, help="Target year (default 2026)")
    parser.add_argument("--dry-run", action="store_true", help="Preview only (default)")
    parser.add_argument("--apply", action="store_true", help="Write changes after timestamped backup")
    parser.add_argument("--overwrite", action="store_true", help="Overwrite existing assistSurgeon1..3")
    parser.add_argument("--backup-dir", default="/tmp", help="Directory for pre-apply backup")
    args = parser.parse_args()

    with open(args.db, "r", encoding="utf-8") as rf:
        db = json.load(rf)

    do_apply = bool(args.apply and not args.dry_run)
    res = run_backfill(db, year=args.year, apply=do_apply, overwrite=bool(args.overwrite))

    if do_apply and res["applied_count"] > 0:
        os.makedirs(args.backup_dir, exist_ok=True)
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_path = os.path.join(args.backup_dir, f"db_backup_feat263_{ts}.json")
        shutil.copy2(args.db, backup_path)
        res["backup_path"] = backup_path
        tmp_path = args.db + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as wf:
            json.dump(db, wf, ensure_ascii=False, indent=2)
            wf.flush()
            os.fsync(wf.fileno())
        os.replace(tmp_path, args.db)

    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
