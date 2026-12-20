#!/usr/bin/env python3
"""
FEAT-356: Idempotent sync of live PTDTT shcmSchedule & linked plans
to match "Lich SHCM Khoa Phau thuat Dai truc trang (updated).pdf".

Usage:
    python3 scripts/sync_shcm_2026_12_pdf.py --db /var/www/ptdtt-manager/data/db.json --dry-run
    python3 scripts/sync_shcm_2026_12_pdf.py --db /var/www/ptdtt-manager/data/db.json --apply
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import stat
import sys
import tempfile
from datetime import datetime, timezone

NEW_ITEM_SPEC = {
    "id": 41,
    "presentDate": "2026-12-21",
    "doctorId": 4,
    "doctorIds": [4],
    "presenterGroup": "",
    "customPresenters": "",
    "doctorName": "BS. Vũ Ngọc Anh Tuấn",
    "title": "Cập nhật điều trị trĩ",
    "status": "pending",
    "eventType": "khoa",
}

PENDING_DATE_UPDATES = {
    22: "2027-01-04",  # BS. Trần Như Đức
    23: "2027-01-18",  # BS. Giao Hữu Trường Quy
    24: "2027-02-01",  # BS. Lê Văn Hoan
    25: "2027-02-15",  # BS. Phạm Thị Tuyết Minh
    26: "2027-03-01",  # BS. Lê Văn Hoan
    27: "2027-03-15",  # BS. Võ Chí Nguyện
    28: "2027-03-29",  # BS. Lê Văn Hoan
    29: "2027-04-12",  # BS. Trịnh Hoàng Minh Đức
    30: "2027-04-26",  # BS. Lê Văn Hoan
    31: "2027-05-10",  # BS. Trần Như Đức
    32: "2027-05-24",  # BS. Phạm Thị Tuyết Minh
    33: "2027-06-07",  # BS. Giao Hữu Trường Quy
    34: "2027-06-21",  # BS. Giao Hữu Trường Quy
    35: "2027-07-05",  # BS. Vũ Khương An
}

DONE_METADATA_UPDATES = {
    17: {
        "eventType": "bv",
    },
    19: {
        "eventType": "clb",
    },
    36: {
        "doctorName": "BCN Khoa",
        "presenterGroup": "BCN Khoa",
        "doctorId": None,
        "doctorIds": [],
        "customPresenters": "",
    },
    40: {
        "doctorName": "TS. BS Nguyễn Phú Hữu, BS. Vũ Khương An",
        "doctorId": 1,
        "doctorIds": [1, 2],
        "presenterGroup": "",
        "customPresenters": "",
    },
}


def sync_db(db: dict) -> tuple[dict, list[str]]:
    """Mutate a deep-copied db dict idempotently and return (db, change_log)."""
    data = json.loads(json.dumps(db))
    changes: list[str] = []

    shcm = data.setdefault("shcmSchedule", [])
    plans = data.setdefault("plans", [])
    settings_list = data.get("shcmSettings") or []
    settings = settings_list[0] if settings_list else {"defaultTime": "15:30", "defaultDuration": "30m"}
    next_ids = data.setdefault("nextIds", {})
    col_revs = data.setdefault("_revisions", {})

    by_id = {r.get("id"): r for r in shcm if isinstance(r, dict)}
    plan_by_id = {p.get("id"): p for p in plans if isinstance(p, dict)}
    plan_by_shcm = {p.get("shcmId"): p for p in plans if isinstance(p, dict) and p.get("source") == "shcm" and p.get("shcmId") is not None}

    shcm_changed = False
    plans_changed = False

    # 1. Insert new session #26 (id=41, 2026-12-21, BS. Vũ Ngọc Anh Tuấn) if absent
    existing_new = next(
        (r for r in shcm if isinstance(r, dict) and (
            r.get("id") == NEW_ITEM_SPEC["id"]
            or (r.get("presentDate") == NEW_ITEM_SPEC["presentDate"] and "điều trị trĩ" in (r.get("title") or "").lower())
        )),
        None,
    )
    if existing_new is None:
        now_iso = datetime.now(timezone.utc).isoformat()
        new_id = max(int(next_ids.get("shcmSchedule") or 1), NEW_ITEM_SPEC["id"])
        if new_id in by_id:
            new_id = max(by_id.keys()) + 1
        new_item = {
            **NEW_ITEM_SPEC,
            "id": new_id,
            "createdAt": now_iso,
        }
        next_plan_id = max(int(next_ids.get("plans") or 1), max((p.get("id", 0) for p in plans), default=0) + 1)
        new_plan = {
            "id": next_plan_id,
            "title": "Sinh hoạt chuyên môn BS",
            "date": new_item["presentDate"],
            "time": settings.get("defaultTime", "15:30"),
            "duration": settings.get("defaultDuration", "30m"),
            "type": "training",
            "responsible": new_item["doctorId"],
            "location": "Phòng 7.14",
            "note": f"{new_item['doctorName']}: {new_item['title']}",
            "source": "shcm",
            "shcmId": new_id,
        }
        new_item["planId"] = next_plan_id
        shcm.append(new_item)
        plans.append(new_plan)
        by_id[new_id] = new_item
        plan_by_id[next_plan_id] = new_plan
        plan_by_shcm[new_id] = new_plan
        next_ids["shcmSchedule"] = max(int(next_ids.get("shcmSchedule") or 1), new_id + 1)
        next_ids["plans"] = max(int(next_ids.get("plans") or 1), next_plan_id + 1)
        changes.append(f"ADD shcm id={new_id} ({new_item['presentDate']} · {new_item['doctorName']} · {new_item['title']}) + plan id={next_plan_id}")
        shcm_changed = True
        plans_changed = True

    # 2. Update 14 pending dates (id=22..35) + linked plans
    for item_id, target_date in sorted(PENDING_DATE_UPDATES.items()):
        rec = by_id.get(item_id)
        if not rec:
            changes.append(f"WARN missing shcm id={item_id}")
            continue
        old_date = rec.get("presentDate")
        if old_date != target_date:
            rec["presentDate"] = target_date
            changes.append(f"DATE shcm id={item_id} ({rec.get('doctorName')}): {old_date} -> {target_date}")
            shcm_changed = True
        if rec.get("eventType") is None:
            rec["eventType"] = "khoa"
            shcm_changed = True
        plan = plan_by_shcm.get(item_id) or plan_by_id.get(rec.get("planId"))
        if plan and plan.get("date") != target_date:
            old_pd = plan.get("date")
            plan["date"] = target_date
            changes.append(f"DATE plan id={plan.get('id')} (shcmId={item_id}): {old_pd} -> {target_date}")
            plans_changed = True

    # 3. Standardize metadata on 4 completed sessions (17, 19, 36, 40)
    for item_id, patch in sorted(DONE_METADATA_UPDATES.items()):
        rec = by_id.get(item_id)
        if not rec:
            changes.append(f"WARN missing done shcm id={item_id}")
            continue
        rec_changed = False
        for k, v in patch.items():
            if rec.get(k) != v:
                rec[k] = v
                rec_changed = True
        if rec_changed:
            changes.append(f"META shcm id={item_id} ({rec.get('presentDate')}): updated {list(patch.keys())}")
            shcm_changed = True
        plan = plan_by_shcm.get(item_id) or plan_by_id.get(rec.get("planId"))
        if plan:
            desired_resp = rec.get("doctorId")
            desired_note = f"{rec.get('doctorName', '')}: {rec.get('title', '')}"
            if "doctorId" in patch and plan.get("responsible") != desired_resp:
                plan["responsible"] = desired_resp
                plans_changed = True
            if "doctorName" in patch and plan.get("note") != desired_note:
                plan["note"] = desired_note
                plans_changed = True

    if shcm_changed:
        col_revs["shcmSchedule"] = int(col_revs.get("shcmSchedule") or 0) + 1
    if plans_changed:
        col_revs["plans"] = int(col_revs.get("plans") or 0) + 1

    return data, changes


def verify_invariants(db: dict) -> list[str]:
    errors: list[str] = []
    shcm = db.get("shcmSchedule") or []
    plans = db.get("plans") or []
    plan_by_shcm = {p.get("shcmId"): p for p in plans if isinstance(p, dict) and p.get("source") == "shcm"}

    done = [r for r in shcm if r.get("status") == "done"]
    pending = [r for r in shcm if r.get("status") != "done"]

    if len(shcm) != 41:
        errors.append(f"Expected 41 total items, got {len(shcm)}")
    if len(done) != 26:
        errors.append(f"Expected 26 done items, got {len(done)}")
    if len(pending) != 15:
        errors.append(f"Expected 15 pending items, got {len(pending)}")

    pending_dates = sorted(r.get("presentDate") or "" for r in pending)
    if len(set(pending_dates)) != len(pending_dates):
        errors.append(f"Duplicate pending dates found: {pending_dates}")
    if pending_dates and (pending_dates[0] != "2026-12-21" or pending_dates[-1] != "2027-07-05"):
        errors.append(f"Pending date range mismatch: {pending_dates[0]} .. {pending_dates[-1]}")

    for r in pending:
        p = plan_by_shcm.get(r.get("id"))
        if not p:
            errors.append(f"Missing linked plan for pending shcm id={r.get('id')}")
        elif p.get("date") != r.get("presentDate"):
            errors.append(f"Plan date mismatch for shcm id={r.get('id')}: {p.get('date')} != {r.get('presentDate')}")

    by_id = {r.get("id"): r for r in shcm}
    if by_id.get(16, {}).get("title") is None or "Tổng duyệt" not in (by_id.get(16, {}).get("title") or ""):
        errors.append("id=16 Tổng duyệt Đợt 2 was not preserved")
    if by_id.get(19, {}).get("eventType") != "clb":
        errors.append("id=19 missing eventType=clb")
    if by_id.get(17, {}).get("eventType") != "bv":
        errors.append("id=17 missing eventType=bv")
    if by_id.get(36, {}).get("doctorName") != "BCN Khoa":
        errors.append("id=36 doctorName not BCN Khoa")
    if by_id.get(40, {}).get("doctorName") != "TS. BS Nguyễn Phú Hữu, BS. Vũ Khương An":
        errors.append("id=40 doctorName mismatch")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync shcmSchedule & plans with updated PDF")
    parser.add_argument("--db", required=True, help="Path to db.json")
    parser.add_argument("--dry-run", action="store_true", help="Show changes without writing")
    parser.add_argument("--apply", action="store_true", help="Backup and apply changes atomically")
    parser.add_argument("--backup-name", default="db_before_feat356_20261220.json")
    args = parser.parse_args()

    if not args.dry_run and not args.apply:
        parser.error("Specify --dry-run or --apply")

    with open(args.db, "r", encoding="utf-8") as f:
        raw_db = json.load(f)

    new_db, changes = sync_db(raw_db)
    errors = verify_invariants(new_db)

    print(f"=== SYNC SHCM 2026-12 PDF ({'APPLY' if args.apply else 'DRY-RUN'}) ===")
    print(f"Changes: {len(changes)}")
    for line in changes:
        print("  -", line)

    shcm = new_db.get("shcmSchedule") or []
    print(f"Post-sync counts: total={len(shcm)}, done={sum(1 for r in shcm if r.get('status')=='done')}, pending={sum(1 for r in shcm if r.get('status')!='done')}")

    if errors:
        print("INVARIANT ERRORS:")
        for e in errors:
            print("  !", e)
        return 1

    if args.apply:
        if not changes:
            print("Already synced (0 changes). Skipping write.")
            return 0
        db_dir = os.path.dirname(os.path.abspath(args.db))
        backup_path = os.path.join(db_dir, args.backup_name)
        if not os.path.exists(backup_path):
            shutil.copy2(args.db, backup_path)
            print(f"Backup created: {backup_path}")
        else:
            print(f"Backup already exists: {backup_path}")
        orig_stat = os.stat(args.db)
        fd, tmp_path = tempfile.mkstemp(prefix="db_feat356_", suffix=".json", dir=db_dir)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as tf:
                json.dump(new_db, tf, ensure_ascii=False, indent=2)
                tf.flush()
                os.fsync(tf.fileno())
            os.chmod(tmp_path, stat.S_IMODE(orig_stat.st_mode))
            if hasattr(os, "geteuid") and os.geteuid() == 0:
                os.chown(tmp_path, orig_stat.st_uid, orig_stat.st_gid)
            os.replace(tmp_path, args.db)
        except Exception:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            raise
        print(f"Applied atomically to {args.db}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
