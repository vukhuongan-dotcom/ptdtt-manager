#!/usr/bin/env python3
"""
PTDTT Manager — Scheduled Notification Reminders Runner (FEAT-288)
===================================================================
Designed to run via `ptdtt-notif-reminders.timer` every 5 minutes, OUTSIDE Gunicorn.
Supports `--now YYYY-MM-DDTHH:MM` and `--dry-run` for deterministic testing.

4 Scheduled Windows (Asia/Ho_Chi_Minh, UTC+7), strictly idempotent via SQLite `reminder_runs`:
  1. 19:00–19:29 : `daily_tomorrow_digest:<tomorrow_iso>` (1 coalesced Zero-PHI summary per active staff)
  2. 08:00–08:29 : `shcm_prep:<shcmId>:<offset>d:<presentDate>` (7d & 2d prep reminder to presenter)
  3. 07:30–07:59 : `shcm_day_morning:<shcmId>:<presentDate>` (SHCM day reminder to active doctors)
  4. T-65..T-50m  : `event_t60:<kind>:<id>:<today_iso>:<hhmm>` (60-minute pre-event reminder for SHCM & plans)
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime, timedelta
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from notification_diff_engine import (  # noqa: E402
    DAY_INDEX_MAP,
    NOTE_TYPE_LABELS,
    PLAN_TYPE_LABELS,
    SCHEDULE_POSITION_LABELS,
    SURGERY_ROLES,
    fmt_vi_ddmm,
    get_active_doctor_staff_ids,
    get_active_internal_staff_ids,
    is_shcm_linked_plan,
    parse_iso_date,
)
from notification_engine import (  # noqa: E402
    VN_TZ,
    create_direct_notification,
    has_reminder_run,
    is_pos_int,
    now_vn_dt,
    scrub_zero_phi_text,
    try_claim_reminder_run,
)
from notification_push import dispatch_notification_push_sync  # noqa: E402

_INDEX_TO_DAY_TOK = {v: k for k, v in DAY_INDEX_MAP.items()}
_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


def _parse_hhmm(raw) -> tuple[int, int, str] | None:
    txt = str(raw or "").strip()
    m = _HHMM_RE.match(txt)
    if not m:
        return None
    return int(m.group(1)), int(m.group(2)), txt


def _load_db_json(data_dir: str) -> dict:
    db_path = Path(data_dir) / "db.json"
    if not db_path.is_file():
        return {}
    return json.loads(db_path.read_text(encoding="utf-8"))


def _shcm_time_and_location(db: dict, item: dict) -> tuple[str, str]:
    pid = item.get("planId")
    plan = None
    if is_pos_int(pid):
        plan = next((p for p in (db.get("plans") or []) if isinstance(p, dict) and p.get("id") == int(pid)), None)
    if plan is None and is_pos_int(item.get("id")):
        plan = next((p for p in (db.get("plans") or []) if isinstance(p, dict) and p.get("shcmId") == int(item["id"])), None)
    default_time = "15:30"
    settings = db.get("shcmSettings") or []
    if isinstance(settings, list) and settings and isinstance(settings[0], dict):
        dt = str(settings[0].get("defaultTime") or "").strip()
        if _parse_hhmm(dt):
            default_time = dt
    tm = str((plan or {}).get("time") or "").strip()
    if not _parse_hhmm(tm) or tm == "00:00":
        tm = default_time
    loc = scrub_zero_phi_text(str((plan or {}).get("location") or "").strip(), db)
    return tm, loc


def _staff_name_map(db: dict) -> dict[int, str]:
    out: dict[int, str] = {}
    for s in (db.get("staff") or []):
        if isinstance(s, dict) and is_pos_int(s.get("id")):
            t = str(s.get("title") or "").strip()
            n = str(s.get("name") or "").strip()
            out[int(s["id"])] = f"{t} {n}".strip() or f"NV #{s['id']}"
    return out


def _collect_tomorrow_digest_data(
    db: dict, tomorrow_d, active_staff: set[int], active_doctors: set[int]
) -> tuple[dict[int, list[str]], dict[int, list[dict]], str]:
    tomorrow_iso = tomorrow_d.isoformat()
    tomorrow_ddmm = fmt_vi_ddmm(tomorrow_d)
    day_tok = _INDEX_TO_DAY_TOK.get(tomorrow_d.weekday(), "")
    lines_by_staff: dict[int, list[str]] = {}
    items_by_staff: dict[int, list[dict]] = {}
    target_week_key = ""

    def _push_item(sid: int, line_text: str, item_obj: dict) -> None:
        lines_by_staff.setdefault(sid, []).append(line_text)
        items_by_staff.setdefault(sid, []).append(item_obj)

    # 1. Schedules (10 positions + noteItems)
    for w in (db.get("schedules") or []):
        if not isinstance(w, dict):
            continue
        s_d = parse_iso_date(w.get("startDate") or w.get("weekKey"))
        e_d = parse_iso_date(w.get("endDate")) or (s_d + timedelta(days=6) if s_d else None)
        if not s_d or not e_d or not (s_d <= tomorrow_d <= e_d):
            continue
        w_key = str(w.get("weekKey") or s_d.isoformat())
        target_week_key = w_key
        sched_ref = {"weekKey": w_key, "date": tomorrow_iso}
        positions = w.get("positions") or {}
        if isinstance(positions, dict) and day_tok:
            for pos_key, pos_lbl in SCHEDULE_POSITION_LABELS.items():
                cells = positions.get(pos_key)
                if not isinstance(cells, dict):
                    continue
                for cell_key, raw_sid in cells.items():
                    if not str(cell_key or "").startswith(f"{day_tok}_"):
                        continue
                    try:
                        sid = int(raw_sid)
                    except (TypeError, ValueError):
                        continue
                    if sid in active_staff:
                        _push_item(
                            sid,
                            pos_lbl,
                            {
                                "group": "schedule",
                                "label": pos_lbl,
                                "detail": tomorrow_ddmm,
                                "tab": "schedule",
                                "ref": dict(sched_ref),
                            },
                        )

        for ni in (w.get("noteItems") or []):
            if not isinstance(ni, dict):
                continue
            ndays = [str(x).strip() for x in (ni.get("days") or [])]
            if day_tok and ndays and day_tok not in ndays:
                continue
            nlbl = NOTE_TYPE_LABELS.get(str(ni.get("type") or "other"), "Ghi chú")
            note_txt = f"Ghi chú: {nlbl}"
            for raw_sid in (ni.get("staffIds") or []):
                try:
                    sid = int(raw_sid)
                except (TypeError, ValueError):
                    continue
                if sid in active_staff:
                    _push_item(
                        sid,
                        note_txt,
                        {
                            "group": "schedule",
                            "label": note_txt,
                            "detail": tomorrow_ddmm,
                            "tab": "schedule",
                            "ref": dict(sched_ref),
                        },
                    )

    # 2. Surgeries count per role (0% PHI)
    surg_counts: dict[int, dict[str, int]] = {}
    for s in (db.get("surgeries") or []):
        if not isinstance(s, dict) or s.get("isTestSandboxCase") is True:
            continue
        if str(s.get("date") or "").strip()[:10] != tomorrow_iso:
            continue
        for field, rlbl in SURGERY_ROLES:
            try:
                sid = int(s.get(field))
            except (TypeError, ValueError):
                continue
            if sid in active_staff:
                role_key = "Mổ chính" if field == "mainSurgeon" else "Phụ mổ"
                surg_counts.setdefault(sid, {})[role_key] = surg_counts.get(sid, {}).get(role_key, 0) + 1

    for sid, rcounts in surg_counts.items():
        parts = [f"{k} {v} ca" for k, v in sorted(rcounts.items())]
        surg_txt = "Phẫu thuật: " + ", ".join(parts)
        _push_item(
            sid,
            surg_txt,
            {
                "group": "surgery",
                "label": surg_txt,
                "detail": tomorrow_ddmm,
                "tab": "surgery",
                "ref": {"date": tomorrow_iso, "surgeryDate": tomorrow_iso},
            },
        )

    # 3. Plans (non-SHCM) & SHCM on tomorrow
    for p in (db.get("plans") or []):
        if not isinstance(p, dict) or is_shcm_linked_plan(p):
            continue
        ps = parse_iso_date(p.get("date"))
        pe = parse_iso_date(p.get("endDate")) or ps
        if not ps or not pe or not (ps <= tomorrow_d <= pe):
            continue
        ptype = str(p.get("type") or "other").strip().lower()
        ptype_lbl = PLAN_TYPE_LABELS.get(ptype, "Kế hoạch")
        ptitle = scrub_zero_phi_text(str(p.get("title") or ptype_lbl).strip(), db)[:80]
        tm = str(p.get("time") or "").strip()
        tm_clean = tm if (_parse_hhmm(tm) and tm != "00:00") else ""
        tm_prefix = f"{tm_clean} " if tm_clean else ""
        plan_label = f"{ptype_lbl}: {ptitle}"
        summary = f"{tm_prefix}{plan_label}"
        plan_ref: dict = {"date": tomorrow_iso}
        if is_pos_int(p.get("id")):
            plan_ref["planId"] = int(p["id"])
        audience = set(active_doctors) if ptype == "consultation" else set(active_staff)
        resp = p.get("responsible")
        if is_pos_int(resp) and int(resp) in active_staff:
            audience.add(int(resp))
        for sid in audience:
            _push_item(
                sid,
                summary,
                {
                    "group": "plan",
                    "label": plan_label,
                    "detail": tm_clean or tomorrow_ddmm,
                    "tab": "plans",
                    "ref": dict(plan_ref),
                },
            )

    for sh in (db.get("shcmSchedule") or []):
        if not isinstance(sh, dict) or sh.get("status") == "completed":
            continue
        sd = parse_iso_date(sh.get("presentDate"))
        if sd != tomorrow_d:
            continue
        tm, _loc = _shcm_time_and_location(db, sh)
        stitle = scrub_zero_phi_text(str(sh.get("title") or "").strip(), db)[:70]
        shcm_label = "SHCM" + (f": {stitle}" if stitle else "")
        txt = f"{tm} {shcm_label}"
        sh_ref: dict = {"presentDate": tomorrow_iso}
        if is_pos_int(sh.get("id")):
            sh_ref["shcmId"] = int(sh["id"])
        targets = set(active_doctors)
        if is_pos_int(sh.get("doctorId")) and int(sh["doctorId"]) in active_staff:
            targets.add(int(sh["doctorId"]))
        for sid in targets:
            _push_item(
                sid,
                txt,
                {
                    "group": "shcm",
                    "label": shcm_label,
                    "detail": tm,
                    "tab": "research",
                    "ref": dict(sh_ref),
                },
            )

    return lines_by_staff, items_by_staff, target_week_key


def _collect_tomorrow_digest_lines(db: dict, tomorrow_d, active_staff: set[int], active_doctors: set[int]) -> tuple[dict[int, list[str]], str]:
    lines_by_staff, _items_by_staff, target_week_key = _collect_tomorrow_digest_data(
        db, tomorrow_d, active_staff, active_doctors
    )
    return lines_by_staff, target_week_key


def run_reminders(
    data_dir: str,
    *,
    now_dt: datetime | None = None,
    dry_run: bool = False,
    push_dispatcher=None,
) -> dict:
    ref_dt = now_dt.astimezone(VN_TZ) if (now_dt and now_dt.tzinfo) else (now_dt or now_vn_dt())
    today_d = ref_dt.date()
    today_iso = today_d.isoformat()
    tomorrow_d = today_d + timedelta(days=1)
    tomorrow_iso = tomorrow_d.isoformat()

    db = _load_db_json(data_dir)
    if not db:
        return {"ok": False, "error": "db_missing", "createdCount": 0, "runsClaimed": []}

    active_staff = get_active_internal_staff_ids(db, today_iso)
    active_doctors = get_active_doctor_staff_ids(db, today_iso)
    staff_names = _staff_name_map(db)

    summary = {
        "ok": True,
        "now": ref_dt.isoformat(timespec="seconds"),
        "dryRun": bool(dry_run),
        "createdCount": 0,
        "pushedCount": 0,
        "runsClaimed": [],
        "skippedAlreadyRan": [],
    }

    def _emit_and_push(*, to_staff_id: int, module: str, notif_type: str, title: str, message: str, tab: str, ref: dict, dedup_key: str) -> None:
        if dry_run:
            summary["createdCount"] += 1
            return
        created = create_direct_notification(
            data_dir,
            to_staff_id=to_staff_id,
            from_staff_id=None,
            module=module,
            notif_type=notif_type,
            priority="important",
            title=title,
            message=message,
            push_title=title,
            push_body=message,
            deep_link_tab=tab,
            deep_link_ref=ref,
            dedup_key=dedup_key,
            enqueue_push=True,
            db=db,
            now_dt=ref_dt,
        )
        summary["createdCount"] += 1
        if created.get("pushStatus") == "pending":
            fn = push_dispatcher or dispatch_notification_push_sync
            try:
                res = fn(data_dir, created["id"])
                summary["pushedCount"] += int(res.get("sentCount") or 0)
            except Exception:
                pass

    def _claim(run_key: str) -> bool:
        if dry_run:
            if has_reminder_run(data_dir, run_key):
                summary["skippedAlreadyRan"].append(run_key)
                return False
            summary["runsClaimed"].append(run_key)
            return True
        if not try_claim_reminder_run(data_dir, run_key, ran_at=ref_dt.isoformat(timespec="seconds")):
            summary["skippedAlreadyRan"].append(run_key)
            return False
        summary["runsClaimed"].append(run_key)
        return True

    # 1. Window 19:00–19:29 -> Tomorrow coalesced digest
    if ref_dt.hour == 19 and 0 <= ref_dt.minute < 30:
        rkey = f"daily_tomorrow_digest:{tomorrow_iso}"
        lines_map, items_map, wk_key = _collect_tomorrow_digest_data(db, tomorrow_d, active_staff, active_doctors)
        if lines_map and _claim(rkey):
            tm_fmt = fmt_vi_ddmm(tomorrow_d)
            for sid in sorted(lines_map):
                deduped = list(dict.fromkeys(lines_map[sid]))
                seen_item_keys: set[tuple[str, str, str]] = set()
                deduped_items: list[dict] = []
                for it in items_map.get(sid, []):
                    ikey = (str(it.get("group") or ""), str(it.get("label") or ""), str(it.get("detail") or ""))
                    if ikey in seen_item_keys:
                        continue
                    seen_item_keys.add(ikey)
                    deduped_items.append(it)
                body = f"Lịch ngày mai ({tm_fmt}): " + "; ".join(deduped[:5])
                if len(deduped) > 5:
                    body += f" (+{len(deduped) - 5} mục)."
                else:
                    body += "."
                digest_ref: dict = {"weekKey": wk_key or tomorrow_iso, "date": tomorrow_iso}
                if deduped_items:
                    digest_ref["items"] = deduped_items
                _emit_and_push(
                    to_staff_id=sid,
                    module="schedule",
                    notif_type="reminder_tomorrow_digest",
                    title=f"🌙 Lịch làm việc ngày mai ({tm_fmt})",
                    message=body,
                    tab="schedule",
                    ref=digest_ref,
                    dedup_key=f"{rkey}:{sid}",
                )

    # 2. Window 08:00–08:29 -> SHCM presenter prep (7 days & 2 days ahead)
    if ref_dt.hour == 8 and 0 <= ref_dt.minute < 30:
        for sh in (db.get("shcmSchedule") or []):
            if not isinstance(sh, dict) or sh.get("status") == "completed":
                continue
            sid_shcm = sh.get("id")
            doc_id = sh.get("doctorId")
            pdate = parse_iso_date(sh.get("presentDate"))
            if not is_pos_int(sid_shcm) or not is_pos_int(doc_id) or int(doc_id) not in active_staff or pdate is None:
                continue
            diff_d = (pdate - today_d).days
            if diff_d not in (7, 2):
                continue
            rkey = f"shcm_prep:{int(sid_shcm)}:{diff_d}d:{pdate.isoformat()}"
            if not _claim(rkey):
                continue
            raw_title = scrub_zero_phi_text(str(sh.get("title") or "").strip(), db)
            if raw_title:
                topic_hint = f"Chuyên đề: {raw_title}."
            elif diff_d == 2:
                topic_hint = "Vui lòng cập nhật tên chuyên đề và chuẩn bị bài trình bày."
            else:
                topic_hint = "Nhắc chuẩn bị nội dung bài báo cáo."
            _emit_and_push(
                to_staff_id=int(doc_id),
                module="shcm_plan",
                notif_type="reminder_shcm_presenter_prep",
                title=f"🎓 Nhắc báo cáo SHCM còn {diff_d} ngày",
                message=f"Còn {diff_d} ngày tới buổi SHCM của bạn ({fmt_vi_ddmm(pdate)}). {topic_hint}",
                tab="research",
                ref={"shcmId": int(sid_shcm), "presentDate": pdate.isoformat()},
                dedup_key=rkey,
            )

    # 3. Window 07:30–07:59 -> SHCM day-morning reminder to active doctors
    if ref_dt.hour == 7 and 30 <= ref_dt.minute <= 59:
        for sh in (db.get("shcmSchedule") or []):
            if not isinstance(sh, dict) or sh.get("status") == "completed":
                continue
            sid_shcm = sh.get("id")
            pdate = parse_iso_date(sh.get("presentDate"))
            if not is_pos_int(sid_shcm) or pdate != today_d:
                continue
            rkey = f"shcm_day_morning:{int(sid_shcm)}:{today_iso}"
            if not _claim(rkey):
                continue
            tm, loc = _shcm_time_and_location(db, sh)
            doc_id = sh.get("doctorId")
            doc_name = staff_names.get(int(doc_id), str(sh.get("doctorName") or "Báo cáo viên").strip()) if is_pos_int(doc_id) else str(sh.get("doctorName") or "Báo cáo viên").strip()
            stitle = scrub_zero_phi_text(str(sh.get("title") or "").strip(), db)
            topic_part = f" — {stitle}" if stitle else ""
            loc_part = f" tại {loc}" if loc else ""
            targets = set(active_doctors)
            if is_pos_int(doc_id) and int(doc_id) in active_staff:
                targets.add(int(doc_id))
            for tsid in sorted(targets):
                _emit_and_push(
                    to_staff_id=tsid,
                    module="shcm_plan",
                    notif_type="reminder_shcm_today",
                    title=f"🎓 SHCM hôm nay lúc {tm}",
                    message=f"Hôm nay {tm}{loc_part}: Sinh hoạt chuyên môn ({doc_name}){topic_part}.",
                    tab="research",
                    ref={"shcmId": int(sid_shcm), "presentDate": today_iso},
                    dedup_key=f"{rkey}:{tsid}",
                )

    # 4. Pre-event T-60 minutes (50 <= mins_until <= 65) for SHCM & non-SHCM Plans
    for sh in (db.get("shcmSchedule") or []):
        if not isinstance(sh, dict) or sh.get("status") == "completed":
            continue
        sid_shcm = sh.get("id")
        pdate = parse_iso_date(sh.get("presentDate"))
        if not is_pos_int(sid_shcm) or pdate != today_d:
            continue
        tm, loc = _shcm_time_and_location(db, sh)
        parsed_hm = _parse_hhmm(tm)
        if not parsed_hm:
            continue
        hh, mm, hm_txt = parsed_hm
        ev_dt = datetime(today_d.year, today_d.month, today_d.day, hh, mm, tzinfo=VN_TZ)
        mins_until = (ev_dt - ref_dt).total_seconds() / 60.0
        if not (50.0 <= mins_until <= 65.0):
            continue
        rkey = f"event_t60:shcm:{int(sid_shcm)}:{today_iso}:{hm_txt}"
        if not _claim(rkey):
            continue
        doc_id = sh.get("doctorId")
        doc_name = staff_names.get(int(doc_id), str(sh.get("doctorName") or "Báo cáo viên").strip()) if is_pos_int(doc_id) else str(sh.get("doctorName") or "Báo cáo viên").strip()
        stitle = scrub_zero_phi_text(str(sh.get("title") or "").strip(), db)
        topic_part = f" — {stitle}" if stitle else ""
        loc_part = f" tại {loc}" if loc else ""
        targets = set(active_doctors)
        if is_pos_int(doc_id) and int(doc_id) in active_staff:
            targets.add(int(doc_id))
        for tsid in sorted(targets):
            _emit_and_push(
                to_staff_id=tsid,
                module="shcm_plan",
                notif_type="reminder_shcm_t60",
                title=f"⏰ Còn ~60 phút tới giờ SHCM ({hm_txt})",
                message=f"Sắp diễn ra lúc {hm_txt}{loc_part}: Sinh hoạt chuyên môn ({doc_name}){topic_part}.",
                tab="research",
                ref={"shcmId": int(sid_shcm), "presentDate": today_iso},
                dedup_key=f"{rkey}:{tsid}",
            )

    for p in (db.get("plans") or []):
        if not isinstance(p, dict) or is_shcm_linked_plan(p):
            continue
        pid = p.get("id")
        ps = parse_iso_date(p.get("date"))
        pe = parse_iso_date(p.get("endDate")) or ps
        if not is_pos_int(pid) or not ps or not pe or not (ps <= today_d <= pe):
            continue
        tm_raw = str(p.get("time") or "").strip()
        parsed_hm = _parse_hhmm(tm_raw)
        if not parsed_hm or tm_raw == "00:00":
            continue
        hh, mm, hm_txt = parsed_hm
        ev_dt = datetime(today_d.year, today_d.month, today_d.day, hh, mm, tzinfo=VN_TZ)
        mins_until = (ev_dt - ref_dt).total_seconds() / 60.0
        if not (50.0 <= mins_until <= 65.0):
            continue
        rkey = f"event_t60:plan:{int(pid)}:{today_iso}:{hm_txt}"
        if not _claim(rkey):
            continue
        ptype = str(p.get("type") or "other").strip().lower()
        ptype_lbl = PLAN_TYPE_LABELS.get(ptype, "Kế hoạch")
        ptitle = scrub_zero_phi_text(str(p.get("title") or ptype_lbl).strip(), db)
        loc = scrub_zero_phi_text(str(p.get("location") or "").strip(), db)
        loc_part = f" tại {loc}" if loc else ""
        targets = set(active_doctors) if ptype == "consultation" else set(active_staff)
        if is_pos_int(p.get("responsible")) and int(p["responsible"]) in active_staff:
            targets.add(int(p["responsible"]))
        for tsid in sorted(targets):
            _emit_and_push(
                to_staff_id=tsid,
                module="shcm_plan",
                notif_type="reminder_plan_t60",
                title=f"⏰ Còn ~60 phút: {ptype_lbl} ({hm_txt})",
                message=f"Sắp diễn ra lúc {hm_txt}{loc_part}: {ptitle}.",
                tab="plans",
                ref={"planId": int(pid), "date": today_iso},
                dedup_key=f"{rkey}:{tsid}",
            )

    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run PTDTT scheduled notification reminders")
    parser.add_argument(
        "--data-dir",
        default=os.environ.get("PTDTT_DATA_DIR") or str(REPO_ROOT / "data"),
        help="Path to data directory containing db.json and notifications.sqlite3",
    )
    parser.add_argument(
        "--now",
        default=None,
        help="Override current VN time (YYYY-MM-DDTHH:MM) for deterministic testing",
    )
    parser.add_argument("--dry-run", action="store_true", help="Evaluate schedules without writing SQLite or sending Push")
    args = parser.parse_args(argv)

    override_dt = None
    if args.now:
        txt = str(args.now).strip()
        override_dt = datetime.fromisoformat(txt)
        if override_dt.tzinfo is None:
            override_dt = override_dt.replace(tzinfo=VN_TZ)
        else:
            override_dt = override_dt.astimezone(VN_TZ)

    res = run_reminders(args.data_dir, now_dt=override_dt, dry_run=args.dry_run)
    print(json.dumps(res, ensure_ascii=False))
    return 0 if res.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
