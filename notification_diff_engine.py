"""
PTDTT Manager — Collection Diff Notification Engine & Schedule Debounce Buffer (FEAT-288)
==========================================================================================
Generates Zero-PHI notifications in `notifications.sqlite3` for:
1. `schedule`  — Weekly Roster (`schedules`): 10 positions + `noteItems`, coalesced per
                 `(staff_id, week_key)` in SQLite `schedule_diff_buffer` (default 120s debounce).
2. `surgery`   — Operating List (`surgeries`): `mainSurgeon` & `assistSurgeon1..3`
                 across atomic endpoints & `PUT /api/data/surgeries`, excluding linked Robot cases.
3. `shcm_plan` — SHCM (`shcmSchedule`) & Monthly Plans (`plans`, excluding `source == 'shcm'`
                 / `shcmId`), stratified across presenter/responsible, doctors, and all active staff.

Non-pilot isolation: writes strictly to `notifications.sqlite3` (push_status = `skipped_non_pilot`
for non-pilot staff) and NEVER bloats `db.json["notifications"]`.
"""

from __future__ import annotations

import json
import os
import threading
from datetime import date, datetime, timedelta

from notification_engine import (
    VN_TZ,
    _connect,
    create_direct_notification,
    is_pos_int,
    now_vn_dt,
    scrub_zero_phi_text,
)

DEPUTY_STAFF_ID = 2

DOCTOR_ROLES = {
    "BS Trưởng khoa",
    "BS Phó trưởng khoa",
    "Bác sĩ chính",
    "Bác sĩ học viên",
}

SCHEDULE_POSITION_LABELS = {
    "trucKhoa": "Trực khoa",
    "sieuAm": "Siêu âm",
    "pkB023": "PK B023",
    "pkB020": "PK B020",
    "pkK001": "PK K001",
    "mo": "Đi mổ",
    "trucBCN": "Trực BCN",
    "trucBV": "Trực BV",
    "trucDD": "Trực ĐD",
    "trucHL": "Trực HL",
}

DAY_INDEX_MAP = {
    "T2": 0,
    "T3": 1,
    "T4": 2,
    "T5": 3,
    "T6": 4,
    "T7": 5,
    "CN": 6,
}

NOTE_TYPE_LABELS = {
    "leave": "Nghỉ phép",
    "school": "Về trường/Thi",
    "business": "Công tác/HN",
    "khth": "Phòng KHTH",
    "busy": "Bận việc riêng",
    "swap": "Đổi/Trực thay",
    "other": "Ghi chú",
}

SURGERY_ROLES = (
    ("mainSurgeon", "PTV chính"),
    ("assistSurgeon1", "Phụ 1"),
    ("assistSurgeon2", "Phụ 2"),
    ("assistSurgeon3", "Phụ 3"),
)

SURGERY_TYPE_LABELS = {
    "chuongtrinh": "Chương trình",
    "yeucau": "Yêu cầu",
    "bankhan": "Bán khẩn",
    "capcuu": "Cấp cứu",
    "robot": "Robot",
}

PLAN_TYPE_LABELS = {
    "meeting": "Giao ban",
    "consultation": "Hội chẩn",
    "training": "Đào tạo",
    "conference": "Hội nghị",
    "other": "Kế hoạch",
}

_TIMER_LOCK = threading.Lock()
_FLUSH_TIMERS: dict[str, threading.Timer] = {}


def get_schedule_debounce_seconds() -> int:
    raw = str(os.environ.get("PTDTT_SCHEDULE_DEBOUNCE_SEC", "120") or "120").strip()
    try:
        val = int(raw)
    except ValueError:
        return 120
    return max(0, val)


def parse_iso_date(raw) -> date | None:
    txt = str(raw or "").strip()[:10]
    if len(txt) != 10:
        return None
    try:
        return datetime.strptime(txt, "%Y-%m-%d").date()
    except ValueError:
        return None


def fmt_vi_ddmm(raw) -> str:
    d = raw if isinstance(raw, date) else parse_iso_date(raw)
    return f"{d.day:02d}/{d.month:02d}" if d else str(raw or "—")


def _today_vn_date(now_dt: datetime | None = None) -> date:
    dt = now_dt.astimezone(VN_TZ) if (now_dt and now_dt.tzinfo) else (now_dt or now_vn_dt())
    return dt.date()


def _priority_for_dates(dates: list[date | str | None], today_d: date) -> str:
    for item in dates:
        d = item if isinstance(item, date) else parse_iso_date(item)
        if d is not None:
            diff = (d - today_d).days
            if 0 <= diff <= 1:
                return "urgent"
    return "important"


def get_active_internal_staff_ids(db: dict | None, today_str: str | None = None) -> set[int]:
    if not isinstance(db, dict):
        return set()
    ref_day = today_str or now_vn_dt().date().isoformat()
    out: set[int] = set()
    for s in (db.get("staff") or []):
        if not isinstance(s, dict):
            continue
        sid = s.get("id")
        if not is_pos_int(sid):
            continue
        sd = str(s.get("startDate") or "").strip()[:10]
        if sd and sd > ref_day:
            continue
        out.add(int(sid))
    return out


def get_active_doctor_staff_ids(db: dict | None, today_str: str | None = None) -> set[int]:
    if not isinstance(db, dict):
        return set()
    ref_day = today_str or now_vn_dt().date().isoformat()
    out: set[int] = set()
    for s in (db.get("staff") or []):
        if not isinstance(s, dict):
            continue
        sid = s.get("id")
        if not is_pos_int(sid):
            continue
        sd = str(s.get("startDate") or "").strip()[:10]
        if sd and sd > ref_day:
            continue
        if str(s.get("role") or "").strip() in DOCTOR_ROLES:
            out.add(int(sid))
    return out


def _staff_label_map(db: dict | None) -> dict[int, str]:
    out: dict[int, str] = {}
    if not isinstance(db, dict):
        return out
    for s in (db.get("staff") or []):
        if isinstance(s, dict) and is_pos_int(s.get("id")):
            title = str(s.get("title") or "").strip()
            name = str(s.get("name") or "").strip()
            out[int(s["id"])] = f"{title} {name}".strip() or f"NV #{s['id']}"
    return out


def _emit_direct_with_push(
    data_dir: str,
    *,
    to_staff_id: int,
    from_staff_id: int | None,
    module: str,
    notif_type: str,
    priority: str,
    title: str,
    message: str,
    deep_link_tab: str,
    deep_link_ref: dict | None = None,
    surgery_id: int | None = None,
    dedup_key: str | None = None,
    is_test_sandbox: bool = False,
    db: dict | None = None,
    now_dt: datetime | None = None,
    enqueue_push: bool = True,
    push_enqueuer=None,
) -> dict:
    created = create_direct_notification(
        data_dir,
        to_staff_id=int(to_staff_id),
        from_staff_id=from_staff_id if is_pos_int(from_staff_id) else None,
        module=module,
        notif_type=notif_type,
        priority=priority,
        title=title,
        message=message,
        push_title=title,
        push_body=message,
        deep_link_tab=deep_link_tab,
        deep_link_ref=deep_link_ref,
        surgery_id=surgery_id,
        dedup_key=dedup_key,
        is_test_sandbox=is_test_sandbox,
        enqueue_push=enqueue_push,
        db=db,
        now_dt=now_dt,
    )
    if enqueue_push and created.get("pushStatus") == "pending" and callable(push_enqueuer):
        try:
            push_enqueuer(data_dir, created["id"])
        except Exception:
            pass
    return created


# ───────────────────────── A. Weekly Schedule Diff + 120s Debounce ─────────────────────────

def _week_bounds(week_obj: dict) -> tuple[date | None, date | None]:
    wk = str((week_obj or {}).get("weekKey") or "").strip()[:10]
    s_dt = parse_iso_date((week_obj or {}).get("startDate")) or parse_iso_date(wk)
    e_dt = parse_iso_date((week_obj or {}).get("endDate"))
    if e_dt is None and s_dt is not None:
        e_dt = s_dt + timedelta(days=6)
    return s_dt, e_dt


def _extract_schedule_position_cells(week_obj: dict | None, week_start: date, today_d: date) -> dict[tuple[str, str], tuple[int, str, str]]:
    """Returns `{(pos_key, cell_key): (staff_id, day_tok, cell_date_iso)}` skipping robotSurgery & past days."""
    out: dict[tuple[str, str], tuple[int, str, str]] = {}
    if not isinstance(week_obj, dict):
        return out
    positions = week_obj.get("positions")
    if not isinstance(positions, dict):
        return out
    for pos_key, pos_label in SCHEDULE_POSITION_LABELS.items():
        cells = positions.get(pos_key)
        if not isinstance(cells, dict):
            continue
        for cell_key, raw_sid in cells.items():
            try:
                sid = int(raw_sid)
            except (TypeError, ValueError):
                continue
            if sid <= 0:
                continue
            day_tok = str(cell_key or "").split("_")[0]
            if day_tok not in DAY_INDEX_MAP:
                continue
            c_date = week_start + timedelta(days=DAY_INDEX_MAP[day_tok])
            if c_date < today_d:
                continue
            out[(pos_key, str(cell_key))] = (sid, day_tok, c_date.isoformat())
    return out


def _extract_schedule_notes_by_staff(week_obj: dict | None, week_start: date, today_d: date) -> dict[int, set[tuple]]:
    """Returns `{staff_id: {(type_code, days_tuple, session, is_absence, earliest_iso)}}` without raw detail text (Zero-PHI)."""
    out: dict[int, set[tuple]] = {}
    if not isinstance(week_obj, dict):
        return out
    for item in (week_obj.get("noteItems") or []):
        if not isinstance(item, dict):
            continue
        raw_days = [str(d).strip() for d in (item.get("days") or []) if str(d).strip() in DAY_INDEX_MAP]
        future_dates = [week_start + timedelta(days=DAY_INDEX_MAP[d]) for d in raw_days if (week_start + timedelta(days=DAY_INDEX_MAP[d])) >= today_d]
        if raw_days and not future_dates:
            continue
        earliest_iso = min(future_dates).isoformat() if future_dates else week_start.isoformat()
        sig = (
            str(item.get("type") or "other"),
            tuple(raw_days),
            str(item.get("session") or "all"),
            bool(item.get("isAbsence")),
            earliest_iso,
        )
        for raw_sid in (item.get("staffIds") or []):
            try:
                sid = int(raw_sid)
            except (TypeError, ValueError):
                continue
            if sid > 0:
                out.setdefault(sid, set()).add(sig)
    return out


def _schedule_flush_timer_key(data_dir: str) -> str:
    return os.path.abspath(data_dir)


def _schedule_next_flush_timer(data_dir: str, delay_sec: float, push_enqueuer=None) -> None:
    if delay_sec <= 0:
        return
    tkey = _schedule_flush_timer_key(data_dir)

    def _run():
        with _TIMER_LOCK:
            _FLUSH_TIMERS.pop(tkey, None)
        try:
            res = flush_due_schedule_buffers(data_dir, push_enqueuer=push_enqueuer)
            if res.get("nextDelaySeconds"):
                _schedule_next_flush_timer(data_dir, float(res["nextDelaySeconds"]), push_enqueuer=push_enqueuer)
        except Exception:
            pass

    with _TIMER_LOCK:
        old_t = _FLUSH_TIMERS.pop(tkey, None)
        if old_t is not None:
            old_t.cancel()
        t = threading.Timer(max(0.05, float(delay_sec)), _run)
        t.daemon = True
        _FLUSH_TIMERS[tkey] = t
        t.start()


def cancel_schedule_flush_timers() -> None:
    with _TIMER_LOCK:
        for t in list(_FLUSH_TIMERS.values()):
            try:
                t.cancel()
            except Exception:
                pass
        _FLUSH_TIMERS.clear()


def _build_schedule_buffer_items(week_key: str, deltas: list[dict]) -> list[dict]:
    deduped: list[tuple[str, int, str]] = []
    seen_keys: set[tuple[str, str]] = set()
    for idx, d in enumerate(deltas):
        if not isinstance(d, dict):
            continue
        summary = str(d.get("summary") or "").strip()
        if not summary:
            continue
        dt_iso = str(d.get("date") or "").strip() or week_key
        key = (dt_iso, summary)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        deduped.append((dt_iso, idx, summary))

    deduped.sort(key=lambda row: (row[0] or week_key, row[1]))
    items: list[dict] = []
    for dt_iso, _idx, summary in deduped:
        parsed_d = parse_iso_date(dt_iso)
        detail = fmt_vi_ddmm(parsed_d) if parsed_d else (dt_iso or week_key)
        items.append(
            {
                "group": "schedule",
                "label": summary,
                "detail": detail,
                "tab": "schedule",
                "ref": {"weekKey": week_key, "date": dt_iso or week_key},
            }
        )
    return items


def _format_schedule_buffer_message(week_key: str, deltas: list[dict]) -> tuple[str, str, str]:
    wk_d = parse_iso_date(week_key)
    if wk_d:
        wk_end = wk_d + timedelta(days=6)
        wk_lbl = f"{fmt_vi_ddmm(wk_d)}–{fmt_vi_ddmm(wk_end)}"
    else:
        wk_lbl = week_key

    seen_phrases: list[str] = []
    dates: list[str] = []
    for d in deltas:
        if not isinstance(d, dict):
            continue
        p = str(d.get("summary") or "").strip()
        if p and p not in seen_phrases:
            seen_phrases.append(p)
        dt_iso = str(d.get("date") or "").strip()
        if dt_iso:
            dates.append(dt_iso)

    preview = "; ".join(seen_phrases[:4])
    if len(seen_phrases) > 4:
        preview += f" (+{len(seen_phrases) - 4} mục)"
    earliest = min(dates) if dates else week_key
    title = f"📅 Cập nhật Phân công tuần {wk_lbl}"
    msg = f"Lịch tuần {wk_lbl}: {preview}." if preview else f"Lịch phân công tuần {wk_lbl} của bạn vừa được cập nhật."
    return title, msg, earliest


def flush_due_schedule_buffers(
    data_dir: str,
    *,
    force_all: bool = False,
    now_dt: datetime | None = None,
    enqueue_push: bool = True,
    push_enqueuer=None,
) -> dict:
    ref_dt = now_dt.astimezone(VN_TZ) if (now_dt and now_dt.tzinfo) else (now_dt or now_vn_dt())
    now_iso = ref_dt.isoformat(timespec="seconds")

    due_rows: list[dict] = []
    next_delay: float | None = None
    with _connect(data_dir) as conn:
        if force_all:
            rows = conn.execute("SELECT * FROM schedule_diff_buffer ORDER BY first_seen_at ASC").fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM schedule_diff_buffer WHERE flush_after_ts <= ? ORDER BY first_seen_at ASC",
                (now_iso,),
            ).fetchall()
        for r in rows:
            due_rows.append(dict(r))
        for r in due_rows:
            conn.execute(
                "DELETE FROM schedule_diff_buffer WHERE staff_id = ? AND week_key = ? AND updated_at = ?",
                (int(r["staff_id"]), str(r["week_key"]), str(r["updated_at"])),
            )
        if not force_all:
            nxt = conn.execute("SELECT flush_after_ts FROM schedule_diff_buffer ORDER BY flush_after_ts ASC LIMIT 1").fetchone()
            if nxt:
                try:
                    ndt = datetime.fromisoformat(str(nxt["flush_after_ts"]))
                    if ndt.tzinfo is None:
                        ndt = ndt.replace(tzinfo=VN_TZ)
                    next_delay = max(0.05, (ndt - ref_dt).total_seconds())
                except Exception:
                    next_delay = None
        conn.commit()

    emitted: list[dict] = []
    for row in due_rows:
        try:
            deltas = json.loads(row.get("deltas_json") or "[]")
            if not isinstance(deltas, list):
                deltas = []
        except Exception:
            deltas = []
        if not deltas:
            continue

        sid = int(row["staff_id"])
        week_key = str(row["week_key"])
        actor_sid = row.get("actor_staff_id")
        is_urg = bool(row.get("has_urgent"))
        title, msg, earliest = _format_schedule_buffer_message(week_key, deltas)
        schedule_items = _build_schedule_buffer_items(week_key, deltas)
        sched_ref: dict = {"weekKey": week_key, "date": earliest}
        if schedule_items:
            sched_ref["items"] = schedule_items
        bucket = ref_dt.strftime("%Y%m%d%H%M%S")
        res = _emit_direct_with_push(
            data_dir,
            to_staff_id=sid,
            from_staff_id=actor_sid,
            module="schedule",
            notif_type="schedule_week_updated",
            priority="urgent" if is_urg else "important",
            title=title,
            message=msg,
            deep_link_tab="schedule",
            deep_link_ref=sched_ref,
            dedup_key=f"sched:{week_key}:{sid}:{bucket}",
            now_dt=ref_dt,
            enqueue_push=enqueue_push,
            push_enqueuer=push_enqueuer,
        )
        emitted.append(res)

    return {"flushed": emitted, "count": len(emitted), "nextDelaySeconds": next_delay}


def process_schedules_diff(
    data_dir: str,
    db: dict,
    *,
    old_items: list,
    new_items: list,
    actor_staff_id: int | None = None,
    now_dt: datetime | None = None,
    enqueue_push: bool = True,
    push_enqueuer=None,
) -> dict:
    ref_dt = now_dt.astimezone(VN_TZ) if (now_dt and now_dt.tzinfo) else (now_dt or now_vn_dt())
    today_d = ref_dt.date()
    today_str = today_d.isoformat()
    active_staff = get_active_internal_staff_ids(db, today_str)

    old_by_wk = {str(w.get("weekKey")): w for w in (old_items or []) if isinstance(w, dict) and w.get("weekKey")}
    new_by_wk = {str(w.get("weekKey")): w for w in (new_items or []) if isinstance(w, dict) and w.get("weekKey")}

    per_target: dict[tuple[int, str], dict] = {}

    def _add_delta(staff_id: int, week_key: str, summary: str, dt_iso: str) -> None:
        if staff_id not in active_staff:
            return
        if is_pos_int(actor_staff_id) and staff_id == int(actor_staff_id):
            return
        bucket = per_target.setdefault((staff_id, week_key), {"deltas": [], "urgent": False})
        bucket["deltas"].append({"summary": summary, "date": dt_iso})
        if _priority_for_dates([dt_iso], today_d) == "urgent":
            bucket["urgent"] = True

    for wk in sorted(set(old_by_wk) | set(new_by_wk)):
        ow = old_by_wk.get(wk)
        nw = new_by_wk.get(wk)
        s_dt, e_dt = _week_bounds(nw or ow or {})
        if s_dt is None or (e_dt is not None and e_dt < today_d):
            continue

        o_cells = _extract_schedule_position_cells(ow, s_dt, today_d)
        n_cells = _extract_schedule_position_cells(nw, s_dt, today_d)
        for key in sorted(set(o_cells) | set(n_cells)):
            pos_key, _ckey = key
            pos_label = SCHEDULE_POSITION_LABELS.get(pos_key, pos_key)
            o_val = o_cells.get(key)
            n_val = n_cells.get(key)
            if o_val and (not n_val or n_val[0] != o_val[0]):
                _add_delta(o_val[0], wk, f"Gỡ {pos_label} {o_val[1]} ({fmt_vi_ddmm(o_val[2])})", o_val[2])
            if n_val and (not o_val or o_val[0] != n_val[0]):
                _add_delta(n_val[0], wk, f"Phân {pos_label} {n_val[1]} ({fmt_vi_ddmm(n_val[2])})", n_val[2])

        o_notes = _extract_schedule_notes_by_staff(ow, s_dt, today_d)
        n_notes = _extract_schedule_notes_by_staff(nw, s_dt, today_d)
        for sid in sorted(set(o_notes) | set(n_notes)):
            oset = o_notes.get(sid, set())
            nset = n_notes.get(sid, set())
            for sig in sorted(nset - oset):
                t_lbl = NOTE_TYPE_LABELS.get(sig[0], "Ghi chú")
                days_txt = ",".join(sig[1]) if sig[1] else "trong tuần"
                _add_delta(sid, wk, f"Thêm thẻ {t_lbl} ({days_txt})", sig[4])
            for sig in sorted(oset - nset):
                t_lbl = NOTE_TYPE_LABELS.get(sig[0], "Ghi chú")
                days_txt = ",".join(sig[1]) if sig[1] else "trong tuần"
                _add_delta(sid, wk, f"Gỡ thẻ {t_lbl} ({days_txt})", sig[4])

    if not per_target:
        return {"buffered": 0, "flushed": []}

    debounce_sec = get_schedule_debounce_seconds()
    now_iso = ref_dt.isoformat(timespec="seconds")
    flush_iso = (ref_dt + timedelta(seconds=debounce_sec)).isoformat(timespec="seconds")

    with _connect(data_dir) as conn:
        for (sid, wk), info in per_target.items():
            row = conn.execute(
                "SELECT deltas_json, has_urgent, first_seen_at FROM schedule_diff_buffer WHERE staff_id = ? AND week_key = ?",
                (sid, wk),
            ).fetchone()
            existing_deltas: list = []
            prev_urgent = 0
            first_seen = now_iso
            if row:
                try:
                    parsed = json.loads(row["deltas_json"] or "[]")
                    if isinstance(parsed, list):
                        existing_deltas = parsed
                except Exception:
                    existing_deltas = []
                prev_urgent = int(row["has_urgent"] or 0)
                first_seen = str(row["first_seen_at"] or now_iso)
            merged_deltas = (existing_deltas + info["deltas"])[-40:]
            merged_urgent = 1 if (prev_urgent or info["urgent"]) else 0
            conn.execute(
                """
                INSERT INTO schedule_diff_buffer (
                    staff_id, week_key, actor_staff_id, deltas_json, has_urgent,
                    first_seen_at, flush_after_ts, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(staff_id, week_key) DO UPDATE SET
                    actor_staff_id = excluded.actor_staff_id,
                    deltas_json = excluded.deltas_json,
                    has_urgent = excluded.has_urgent,
                    flush_after_ts = excluded.flush_after_ts,
                    updated_at = excluded.updated_at
                """,
                (
                    sid,
                    wk,
                    int(actor_staff_id) if is_pos_int(actor_staff_id) else None,
                    json.dumps(merged_deltas, ensure_ascii=False),
                    merged_urgent,
                    first_seen,
                    flush_iso,
                    now_iso,
                ),
            )
        conn.commit()

    if debounce_sec <= 0:
        flushed = flush_due_schedule_buffers(
            data_dir,
            force_all=True,
            now_dt=ref_dt,
            enqueue_push=enqueue_push,
            push_enqueuer=push_enqueuer,
        )
        return {"buffered": len(per_target), "flushed": flushed["flushed"]}

    _schedule_next_flush_timer(data_dir, debounce_sec, push_enqueuer=(push_enqueuer if enqueue_push else None))
    return {"buffered": len(per_target), "flushed": []}


# ───────────────────────── B. Surgery Case Diff (Zero-PHI) ─────────────────────────

def _surgery_roles_by_staff(rec: dict | None, *, active_staff: set[int], is_sandbox: bool) -> dict[int, list[str]]:
    out: dict[int, list[str]] = {}
    if not isinstance(rec, dict):
        return out
    for field, label in SURGERY_ROLES:
        raw = rec.get(field)
        try:
            sid = int(raw)
        except (TypeError, ValueError):
            continue
        if sid <= 0 or sid not in active_staff:
            continue
        if is_sandbox and sid != DEPUTY_STAFF_ID:
            continue
        out.setdefault(sid, []).append(label)
    return out


def process_surgery_record_change(
    data_dir: str,
    db: dict,
    *,
    action: str,
    old_rec: dict | None = None,
    new_rec: dict | None = None,
    actor_staff_id: int | None = None,
    now_dt: datetime | None = None,
    enqueue_push: bool = True,
    push_enqueuer=None,
) -> list[dict]:
    ref = new_rec or old_rec
    if not isinstance(ref, dict):
        return []
    if ref.get("robotCaseId") or (old_rec and old_rec.get("robotCaseId")):
        # Linked Robot cases are already covered by robot_* handoff notifications.
        return []

    sid_case = ref.get("id")
    if not is_pos_int(sid_case):
        return []

    ref_dt = now_dt.astimezone(VN_TZ) if (now_dt and now_dt.tzinfo) else (now_dt or now_vn_dt())
    today_d = ref_dt.date()
    today_str = today_d.isoformat()
    active_staff = get_active_internal_staff_ids(db, today_str)

    old_date_str = str((old_rec or {}).get("date") or "").strip()[:10]
    new_date_str = str((new_rec or {}).get("date") or "").strip()[:10]
    old_d = parse_iso_date(old_date_str)
    new_d = parse_iso_date(new_date_str)

    if action == "create":
        if new_d is None or new_d < today_d:
            return []
    elif action in ("trash", "cancelled"):
        if old_d is None or old_d < today_d:
            return []
    elif action == "restore":
        if new_d is None or new_d < today_d:
            return []
    else:
        if (old_d is None or old_d < today_d) and (new_d is None or new_d < today_d):
            return []

    is_sandbox = bool(ref.get("isTestSandboxCase") is True)
    prefix = "[TEST] " if is_sandbox else ""
    s_type = str(ref.get("surgeryType") or "chuongtrinh").strip()
    type_lbl = SURGERY_TYPE_LABELS.get(s_type, "Phẫu thuật")
    old_roles = _surgery_roles_by_staff(old_rec, active_staff=active_staff, is_sandbox=is_sandbox)
    new_roles = _surgery_roles_by_staff(new_rec, active_staff=active_staff, is_sandbox=is_sandbox)

    emitted: list[dict] = []

    def _send(target_sid: int, *, ntype: str, title: str, msg: str, prio: str, target_date: str) -> None:
        if is_pos_int(actor_staff_id) and int(target_sid) == int(actor_staff_id):
            return
        emitted.append(
            _emit_direct_with_push(
                data_dir,
                to_staff_id=target_sid,
                from_staff_id=actor_staff_id,
                module="surgery",
                notif_type=ntype,
                priority=prio,
                title=f"{prefix}{title}",
                message=f"{prefix}{msg}",
                deep_link_tab="surgery",
                deep_link_ref={"surgeryId": int(sid_case), "surgeryDate": target_date},
                surgery_id=int(sid_case),
                is_test_sandbox=is_sandbox,
                db=db,
                now_dt=ref_dt,
                enqueue_push=enqueue_push,
                push_enqueuer=push_enqueuer,
            )
        )

    if action == "create":
        prio = _priority_for_dates([new_d], today_d)
        for target_sid, rlist in sorted(new_roles.items()):
            _send(
                target_sid,
                ntype="surgery_case_assigned",
                title="🔪 Phân công ca mổ mới",
                msg=f"Bạn được phân công {' + '.join(rlist)} ca mổ #{sid_case} ngày {fmt_vi_ddmm(new_d)} ({type_lbl}).",
                prio=prio,
                target_date=new_date_str,
            )
        return emitted

    if action in ("trash", "cancelled"):
        prio = _priority_for_dates([old_d], today_d)
        for target_sid, rlist in sorted(old_roles.items()):
            _send(
                target_sid,
                ntype="surgery_case_cancelled",
                title="❌ Hủy/Xóa ca mổ tuần",
                msg=f"Ca mổ #{sid_case} ngày {fmt_vi_ddmm(old_d)} ({' + '.join(rlist)}, {type_lbl}) đã chuyển vào Thùng rác.",
                prio=prio,
                target_date=old_date_str,
            )
        return emitted

    if action == "restore":
        prio = _priority_for_dates([new_d], today_d)
        for target_sid, rlist in sorted(new_roles.items()):
            _send(
                target_sid,
                ntype="surgery_case_restored",
                title="♻️ Khôi phục ca mổ tuần",
                msg=f"Ca mổ #{sid_case} ngày {fmt_vi_ddmm(new_d)} ({' + '.join(rlist)}, {type_lbl}) đã được khôi phục vào lịch mổ.",
                prio=prio,
                target_date=new_date_str,
            )
        return emitted

    date_changed = bool(old_date_str and new_date_str and old_date_str != new_date_str)
    prio = _priority_for_dates([old_d, new_d], today_d)
    target_date_link = new_date_str or old_date_str

    for target_sid in sorted(set(old_roles) | set(new_roles)):
        in_old = target_sid in old_roles
        in_new = target_sid in new_roles
        if in_new and not in_old:
            _send(
                target_sid,
                ntype="surgery_case_assigned",
                title="🔪 Phân công ca mổ tuần",
                msg=f"Bạn được phân công {' + '.join(new_roles[target_sid])} ca mổ #{sid_case} ngày {fmt_vi_ddmm(new_d or old_d)} ({type_lbl}).",
                prio=prio,
                target_date=target_date_link,
            )
        elif in_old and not in_new:
            _send(
                target_sid,
                ntype="surgery_case_unassigned",
                title="🔄 Thay đổi phân công ca mổ",
                msg=f"Bạn không còn phụ trách {' + '.join(old_roles[target_sid])} ca mổ #{sid_case} ngày {fmt_vi_ddmm(new_d or old_d)}.",
                prio=prio,
                target_date=target_date_link,
            )
        elif date_changed:
            _send(
                target_sid,
                ntype="surgery_case_rescheduled",
                title="📅 Đổi ngày mổ",
                msg=f"Ca mổ #{sid_case} ({' + '.join(new_roles[target_sid])}, {type_lbl}) đổi ngày từ {fmt_vi_ddmm(old_d)} sang {fmt_vi_ddmm(new_d)}.",
                prio=prio,
                target_date=target_date_link,
            )
        elif old_roles[target_sid] != new_roles[target_sid]:
            _send(
                target_sid,
                ntype="surgery_case_assigned",
                title="🔪 Cập nhật vai trò ca mổ",
                msg=f"Cập nhật vai trò ca mổ #{sid_case} ngày {fmt_vi_ddmm(new_d or old_d)}: {' + '.join(new_roles[target_sid])}.",
                prio=prio,
                target_date=target_date_link,
            )

    return emitted


def process_surgeries_collection_diff(
    data_dir: str,
    db: dict,
    *,
    old_items: list,
    new_items: list,
    actor_staff_id: int | None = None,
    now_dt: datetime | None = None,
    enqueue_push: bool = True,
    push_enqueuer=None,
) -> list[dict]:
    old_by_id = {int(s["id"]): s for s in (old_items or []) if isinstance(s, dict) and is_pos_int(s.get("id"))}
    new_by_id = {int(s["id"]): s for s in (new_items or []) if isinstance(s, dict) and is_pos_int(s.get("id"))}

    emitted: list[dict] = []
    for sid in sorted(set(old_by_id) | set(new_by_id)):
        o = old_by_id.get(sid)
        n = new_by_id.get(sid)
        if o is None and n is not None:
            emitted.extend(
                process_surgery_record_change(
                    data_dir,
                    db,
                    action="create",
                    new_rec=n,
                    actor_staff_id=actor_staff_id,
                    now_dt=now_dt,
                    enqueue_push=enqueue_push,
                    push_enqueuer=push_enqueuer,
                )
            )
        elif n is None and o is not None:
            emitted.extend(
                process_surgery_record_change(
                    data_dir,
                    db,
                    action="trash",
                    old_rec=o,
                    actor_staff_id=actor_staff_id,
                    now_dt=now_dt,
                    enqueue_push=enqueue_push,
                    push_enqueuer=push_enqueuer,
                )
            )
        elif o is not None and n is not None:
            watched = ("date", "mainSurgeon", "assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "surgeryType")
            if any(o.get(k) != n.get(k) for k in watched):
                emitted.extend(
                    process_surgery_record_change(
                        data_dir,
                        db,
                        action="patch",
                        old_rec=o,
                        new_rec=n,
                        actor_staff_id=actor_staff_id,
                        now_dt=now_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
    return emitted


# ───────────────────────── C. SHCM Schedule Diff ─────────────────────────

def process_shcm_diff(
    data_dir: str,
    db: dict,
    *,
    old_items: list,
    new_items: list,
    actor_staff_id: int | None = None,
    now_dt: datetime | None = None,
    enqueue_push: bool = True,
    push_enqueuer=None,
) -> list[dict]:
    ref_dt = now_dt.astimezone(VN_TZ) if (now_dt and now_dt.tzinfo) else (now_dt or now_vn_dt())
    today_d = ref_dt.date()
    today_str = today_d.isoformat()
    active_staff = get_active_internal_staff_ids(db, today_str)
    active_doctors = get_active_doctor_staff_ids(db, today_str)
    staff_names = _staff_label_map(db)

    old_by_id = {int(x["id"]): x for x in (old_items or []) if isinstance(x, dict) and is_pos_int(x.get("id"))}
    new_by_id = {int(x["id"]): x for x in (new_items or []) if isinstance(x, dict) and is_pos_int(x.get("id"))}

    emitted: list[dict] = []

    def _doc_id_of(item: dict | None) -> int | None:
        if not isinstance(item, dict):
            return None
        try:
            v = int(item.get("doctorId"))
            return v if (v > 0 and v in active_staff) else None
        except (TypeError, ValueError):
            return None

    for sid in sorted(set(old_by_id) | set(new_by_id)):
        o = old_by_id.get(sid)
        n = new_by_id.get(sid)
        o_date = parse_iso_date((o or {}).get("presentDate"))
        n_date = parse_iso_date((n or {}).get("presentDate"))

        if o is None and n is not None:
            if n_date is None or n_date < today_d:
                continue
            prio = _priority_for_dates([n_date], today_d)
            doc_id = _doc_id_of(n)
            title_txt = scrub_zero_phi_text(str(n.get("title") or "").strip(), db)
            topic_part = f" — {title_txt}" if title_txt else ""
            doc_name = staff_names.get(doc_id, str(n.get("doctorName") or "Báo cáo viên").strip()) if doc_id else str(n.get("doctorName") or "Báo cáo viên").strip()
            notified: set[int] = set()
            if doc_id and doc_id != actor_staff_id:
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=doc_id,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="shcm_presenter_assigned",
                        priority=prio,
                        title="🎓 Phân công báo cáo SHCM",
                        message=f"Bạn được phân công báo cáo SHCM ngày {fmt_vi_ddmm(n_date)}{topic_part}.",
                        deep_link_tab="research",
                        deep_link_ref={"shcmId": sid, "presentDate": n_date.isoformat()},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
                notified.add(doc_id)
            for target_sid in sorted(active_doctors):
                if target_sid == actor_staff_id or target_sid in notified:
                    continue
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=target_sid,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="shcm_schedule_updated",
                        priority=prio,
                        title="🎓 Lịch Sinh hoạt chuyên môn mới",
                        message=f"Lịch SHCM ngày {fmt_vi_ddmm(n_date)}: {doc_name}{topic_part}.",
                        deep_link_tab="research",
                        deep_link_ref={"shcmId": sid, "presentDate": n_date.isoformat()},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
            continue

        if n is None and o is not None:
            if o_date is None or o_date < today_d:
                continue
            prio = _priority_for_dates([o_date], today_d)
            title_txt = scrub_zero_phi_text(str(o.get("title") or "").strip(), db)
            topic_part = f" ({title_txt})" if title_txt else ""
            targets = set(active_doctors)
            doc_id = _doc_id_of(o)
            if doc_id:
                targets.add(doc_id)
            for target_sid in sorted(targets):
                if target_sid == actor_staff_id:
                    continue
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=target_sid,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="shcm_cancelled",
                        priority=prio,
                        title="🚫 Hủy lịch Sinh hoạt chuyên môn",
                        message=f"Buổi SHCM ngày {fmt_vi_ddmm(o_date)}{topic_part} đã được hủy khỏi lịch.",
                        deep_link_tab="research",
                        deep_link_ref={"shcmId": sid, "presentDate": o_date.isoformat()},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
            continue

        assert o is not None and n is not None
        if (o_date is None or o_date < today_d) and (n_date is None or n_date < today_d):
            continue
        old_doc = _doc_id_of(o)
        new_doc = _doc_id_of(n)
        date_changed = o_date != n_date
        title_changed = str(o.get("title") or "").strip() != str(n.get("title") or "").strip()
        if not (old_doc != new_doc or date_changed or title_changed):
            continue

        prio = _priority_for_dates([o_date, n_date], today_d)
        target_d = n_date or o_date
        d_iso = target_d.isoformat() if target_d else ""
        title_txt = scrub_zero_phi_text(str(n.get("title") or "").strip(), db)
        topic_part = f" — {title_txt}" if title_txt else ""
        doc_name = staff_names.get(new_doc, str(n.get("doctorName") or "Báo cáo viên").strip()) if new_doc else str(n.get("doctorName") or "Báo cáo viên").strip()

        already_notified: set[int] = set()
        if old_doc != new_doc:
            if new_doc and new_doc != actor_staff_id:
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=new_doc,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="shcm_presenter_assigned",
                        priority=prio,
                        title="🎓 Phân công báo cáo SHCM",
                        message=f"Bạn được phân công báo cáo SHCM ngày {fmt_vi_ddmm(target_d)}{topic_part}.",
                        deep_link_tab="research",
                        deep_link_ref={"shcmId": sid, "presentDate": d_iso},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
                already_notified.add(new_doc)
            if old_doc and old_doc != actor_staff_id:
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=old_doc,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="shcm_presenter_assigned",
                        priority=prio,
                        title="🔄 Thay đổi báo cáo viên SHCM",
                        message=f"Lịch báo cáo SHCM ngày {fmt_vi_ddmm(target_d)} đã chuyển sang báo cáo viên khác ({doc_name}).",
                        deep_link_tab="research",
                        deep_link_ref={"shcmId": sid, "presentDate": d_iso},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
                already_notified.add(old_doc)

        if date_changed or title_changed:
            msg_upd = (
                f"Lịch SHCM đổi từ {fmt_vi_ddmm(o_date)} sang {fmt_vi_ddmm(n_date)}: {doc_name}{topic_part}."
                if date_changed
                else f"Cập nhật chuyên đề SHCM ngày {fmt_vi_ddmm(target_d)}: {doc_name}{topic_part}."
            )
            targets = set(active_doctors)
            if new_doc:
                targets.add(new_doc)
            for target_sid in sorted(targets):
                if target_sid == actor_staff_id or target_sid in already_notified:
                    continue
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=target_sid,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="shcm_schedule_updated",
                        priority=prio,
                        title="🎓 Cập nhật lịch SHCM",
                        message=msg_upd,
                        deep_link_tab="research",
                        deep_link_ref={"shcmId": sid, "presentDate": d_iso},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
    return emitted


# ───────────────────────── D. Monthly Plans Diff (No SHCM Duplicate) ─────────────────────────

def is_shcm_linked_plan(plan: dict | None) -> bool:
    if not isinstance(plan, dict):
        return False
    if str(plan.get("source") or "").strip().lower() == "shcm":
        return True
    if is_pos_int(plan.get("shcmId")):
        return True
    return False


def _plan_date_bounds(plan: dict | None) -> tuple[date | None, date | None]:
    if not isinstance(plan, dict):
        return None, None
    s_d = parse_iso_date(plan.get("date"))
    e_d = parse_iso_date(plan.get("endDate")) or s_d
    return s_d, e_d


def _plan_audience_ids(plan: dict | None, active_staff: set[int], active_doctors: set[int]) -> set[int]:
    ptype = str((plan or {}).get("type") or "other").strip().lower()
    if ptype == "consultation":
        return set(active_doctors)
    return set(active_staff)


def _plan_when_label(plan: dict) -> str:
    s_d, e_d = _plan_date_bounds(plan)
    d_lbl = fmt_vi_ddmm(s_d)
    if e_d and s_d and e_d != s_d:
        d_lbl = f"{fmt_vi_ddmm(s_d)}–{fmt_vi_ddmm(e_d)}"
    tm = str(plan.get("time") or "").strip()
    if tm and tm != "00:00":
        return f"{tm} ngày {d_lbl}"
    return f"ngày {d_lbl}"


def process_plans_diff(
    data_dir: str,
    db: dict,
    *,
    old_items: list,
    new_items: list,
    actor_staff_id: int | None = None,
    now_dt: datetime | None = None,
    enqueue_push: bool = True,
    push_enqueuer=None,
) -> list[dict]:
    ref_dt = now_dt.astimezone(VN_TZ) if (now_dt and now_dt.tzinfo) else (now_dt or now_vn_dt())
    today_d = ref_dt.date()
    today_str = today_d.isoformat()
    active_staff = get_active_internal_staff_ids(db, today_str)
    active_doctors = get_active_doctor_staff_ids(db, today_str)

    old_by_id = {
        int(p["id"]): p
        for p in (old_items or [])
        if isinstance(p, dict) and is_pos_int(p.get("id")) and not is_shcm_linked_plan(p)
    }
    new_by_id = {
        int(p["id"]): p
        for p in (new_items or [])
        if isinstance(p, dict) and is_pos_int(p.get("id")) and not is_shcm_linked_plan(p)
    }

    emitted: list[dict] = []

    def _resp_id_of(plan: dict | None) -> int | None:
        if not isinstance(plan, dict):
            return None
        try:
            v = int(plan.get("responsible"))
            return v if (v > 0 and v in active_staff) else None
        except (TypeError, ValueError):
            return None

    for pid in sorted(set(old_by_id) | set(new_by_id)):
        o = old_by_id.get(pid)
        n = new_by_id.get(pid)
        o_s, o_e = _plan_date_bounds(o)
        n_s, n_e = _plan_date_bounds(n)

        if o is None and n is not None:
            if n_e is None or n_e < today_d:
                continue
            prio = _priority_for_dates([n_s, n_e], today_d)
            p_title = scrub_zero_phi_text(str(n.get("title") or "Kế hoạch mới").strip(), db)
            ptype_lbl = PLAN_TYPE_LABELS.get(str(n.get("type") or "other").strip().lower(), "Kế hoạch")
            when_lbl = _plan_when_label(n)
            loc = scrub_zero_phi_text(str(n.get("location") or "").strip(), db)
            loc_part = f" tại {loc}" if loc else ""
            d_iso = n_s.isoformat() if n_s else today_str

            resp_id = _resp_id_of(n)
            notified: set[int] = set()
            if resp_id and resp_id != actor_staff_id:
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=resp_id,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="plan_responsible_assigned",
                        priority=prio,
                        title="📌 Phụ trách kế hoạch mới",
                        message=f"Bạn được phân công phụ trách ({ptype_lbl}): {p_title} — {when_lbl}{loc_part}.",
                        deep_link_tab="plans",
                        deep_link_ref={"planId": pid, "date": d_iso},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
                notified.add(resp_id)

            for target_sid in sorted(_plan_audience_ids(n, active_staff, active_doctors)):
                if target_sid == actor_staff_id or target_sid in notified:
                    continue
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=target_sid,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="plan_created",
                        priority=prio,
                        title=f"🗓️ {ptype_lbl} mới",
                        message=f"{ptype_lbl}: {p_title} — {when_lbl}{loc_part}.",
                        deep_link_tab="plans",
                        deep_link_ref={"planId": pid, "date": d_iso},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
            continue

        if n is None and o is not None:
            if o_e is None or o_e < today_d:
                continue
            prio = _priority_for_dates([o_s, o_e], today_d)
            p_title = scrub_zero_phi_text(str(o.get("title") or "Kế hoạch").strip(), db)
            ptype_lbl = PLAN_TYPE_LABELS.get(str(o.get("type") or "other").strip().lower(), "Kế hoạch")
            when_lbl = _plan_when_label(o)
            d_iso = o_s.isoformat() if o_s else today_str

            targets = _plan_audience_ids(o, active_staff, active_doctors)
            resp_id = _resp_id_of(o)
            if resp_id:
                targets.add(resp_id)
            for target_sid in sorted(targets):
                if target_sid == actor_staff_id:
                    continue
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=target_sid,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="plan_cancelled",
                        priority=prio,
                        title=f"🚫 Hủy {ptype_lbl.lower()}",
                        message=f"Đã hủy kế hoạch ({ptype_lbl}): {p_title} ({when_lbl}).",
                        deep_link_tab="plans",
                        deep_link_ref={"planId": pid, "date": d_iso},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
            continue

        assert o is not None and n is not None
        if (o_e is None or o_e < today_d) and (n_e is None or n_e < today_d):
            continue
        watched = ("date", "endDate", "time", "location", "title", "type", "responsible")
        if not any(o.get(k) != n.get(k) for k in watched):
            continue

        prio = _priority_for_dates([o_s, o_e, n_s, n_e], today_d)
        p_title = scrub_zero_phi_text(str(n.get("title") or "Kế hoạch").strip(), db)
        ptype_lbl = PLAN_TYPE_LABELS.get(str(n.get("type") or "other").strip().lower(), "Kế hoạch")
        when_lbl = _plan_when_label(n)
        loc = scrub_zero_phi_text(str(n.get("location") or "").strip(), db)
        loc_part = f" tại {loc}" if loc else ""
        d_iso = n_s.isoformat() if n_s else (o_s.isoformat() if o_s else today_str)

        old_resp = _resp_id_of(o)
        new_resp = _resp_id_of(n)
        already_notified: set[int] = set()
        if old_resp != new_resp and new_resp and new_resp != actor_staff_id:
            emitted.append(
                _emit_direct_with_push(
                    data_dir,
                    to_staff_id=new_resp,
                    from_staff_id=actor_staff_id,
                    module="shcm_plan",
                    notif_type="plan_responsible_assigned",
                    priority=prio,
                    title="📌 Phụ trách kế hoạch",
                    message=f"Bạn được phân công phụ trách ({ptype_lbl}): {p_title} — {when_lbl}{loc_part}.",
                    deep_link_tab="plans",
                    deep_link_ref={"planId": pid, "date": d_iso},
                    db=db,
                    now_dt=ref_dt,
                    enqueue_push=enqueue_push,
                    push_enqueuer=push_enqueuer,
                )
            )
            already_notified.add(new_resp)

        if any(o.get(k) != n.get(k) for k in ("date", "endDate", "time", "location", "title", "type")):
            targets = _plan_audience_ids(n, active_staff, active_doctors)
            if new_resp:
                targets.add(new_resp)
            for target_sid in sorted(targets):
                if target_sid == actor_staff_id or target_sid in already_notified:
                    continue
                emitted.append(
                    _emit_direct_with_push(
                        data_dir,
                        to_staff_id=target_sid,
                        from_staff_id=actor_staff_id,
                        module="shcm_plan",
                        notif_type="plan_updated",
                        priority=prio,
                        title=f"🗓️ Cập nhật {ptype_lbl.lower()}",
                        message=f"Cập nhật {ptype_lbl}: {p_title} — {when_lbl}{loc_part}.",
                        deep_link_tab="plans",
                        deep_link_ref={"planId": pid, "date": d_iso},
                        db=db,
                        now_dt=ref_dt,
                        enqueue_push=enqueue_push,
                        push_enqueuer=push_enqueuer,
                    )
                )
    return emitted


def dispatch_collection_diff_notifications(
    data_dir: str,
    db: dict,
    *,
    collection: str,
    old_items: list,
    new_items: list,
    actor_staff_id: int | None = None,
    now_dt: datetime | None = None,
    enqueue_push: bool = True,
    push_enqueuer=None,
) -> dict:
    if collection == "schedules":
        return process_schedules_diff(
            data_dir,
            db,
            old_items=old_items,
            new_items=new_items,
            actor_staff_id=actor_staff_id,
            now_dt=now_dt,
            enqueue_push=enqueue_push,
            push_enqueuer=push_enqueuer,
        )
    if collection == "surgeries":
        res = process_surgeries_collection_diff(
            data_dir,
            db,
            old_items=old_items,
            new_items=new_items,
            actor_staff_id=actor_staff_id,
            now_dt=now_dt,
            enqueue_push=enqueue_push,
            push_enqueuer=push_enqueuer,
        )
        return {"emitted": res, "count": len(res)}
    if collection == "shcmSchedule":
        res = process_shcm_diff(
            data_dir,
            db,
            old_items=old_items,
            new_items=new_items,
            actor_staff_id=actor_staff_id,
            now_dt=now_dt,
            enqueue_push=enqueue_push,
            push_enqueuer=push_enqueuer,
        )
        return {"emitted": res, "count": len(res)}
    if collection == "plans":
        res = process_plans_diff(
            data_dir,
            db,
            old_items=old_items,
            new_items=new_items,
            actor_staff_id=actor_staff_id,
            now_dt=now_dt,
            enqueue_push=enqueue_push,
            push_enqueuer=push_enqueuer,
        )
        return {"emitted": res, "count": len(res)}
    return {"emitted": [], "count": 0}
