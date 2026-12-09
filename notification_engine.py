"""
PTDTT Manager — Notification Engine & SQLite WAL Store (FEAT-284 Pha 1a Pilot)
================================================================================
- Dedicated SQLite WAL store: `<DATA_DIR>/notifications.sqlite3` (never bloats `db.json`).
- SQLite `read_at` / `deleted_at` is the Single Source of Truth (SSoT) for read state.
- `legacy_notification_id` UNIQUE partial index prevents duplicate mirroring even when
  legacy records lack `sourceEventId` (`11/12` local, `11/56` VPS).
- Pilot gating via `PTDTT_NOTIF_PILOT_STAFF_IDS` env var (0 schema changes in auth.json/db.json).
- Zero-PHI enforcement: SQLite `notifications` and Push payloads store 0% patient names,
  patient initials, birth years, diagnoses, or phone numbers; client composes initials at render time.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

VN_TZ = timezone(timedelta(hours=7))

VALID_MODULES = ("approval", "robot", "task", "surgery", "schedule", "shcm_plan", "report", "broadcast", "system")
VALID_PRIORITIES = ("urgent", "important", "info")
VALID_PLATFORMS = ("ios_pwa", "android", "desktop")

DEFAULT_MODULE_PREFS = {
    "approval": True,
    "robot": True,
    "task": True,
    "surgery": True,
    "schedule": True,
    "shcm_plan": True,
    "report": False,
    "broadcast": True,
}

_SCHEMA_LOCK = threading.Lock()
_INITIALIZED_PATHS: set[str] = set()

_PHONE_RE = re.compile(r"(?<!\d)(?:\+?84|0)(?:\s*\d){8,10}(?!\d)")
_INITIAL_YEAR_RE = re.compile(r"\b(?:[A-ZÀ-Ỹ]\.){2,}[A-ZÀ-Ỹ]?\.?\s*\((?:19|20)\d{2}\)")
_HHMM_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


def now_vn_dt() -> datetime:
    return datetime.now(VN_TZ)


def now_vn_iso() -> str:
    return now_vn_dt().isoformat(timespec="seconds")


def is_pos_int(val) -> bool:
    return isinstance(val, int) and not isinstance(val, bool) and val > 0


# ───────────────────────── Pilot Env Gate (F2, F4, F5, F7) ─────────────────────────

def get_pilot_staff_config() -> tuple[bool, set[int]]:
    """
    Dynamically reads `PTDTT_NOTIF_PILOT_STAFF_IDS` on every check so test fixtures
    or VPS restarts reflect changes immediately without restarting Python interpreter.
    - Empty / unset -> (False, set())  (all new notification/push features OFF)
    - "*"           -> (True, set())   (all internal staff enabled)
    - "1,2,3,6,9,45" -> (False, {1, 2, 3, 6, 9, 45})
    """
    raw = str(os.environ.get("PTDTT_NOTIF_PILOT_STAFF_IDS", "") or "").strip()
    if not raw:
        return False, set()
    if raw == "*":
        return True, set()
    ids: set[int] = set()
    for part in raw.split(","):
        tok = part.strip()
        if tok.isdigit():
            num = int(tok)
            if num > 0:
                ids.add(num)
    return False, ids


def is_notif_pilot_staff(staff_id) -> bool:
    if isinstance(staff_id, bool):
        return False
    try:
        sid = int(staff_id)
    except (TypeError, ValueError):
        return False
    if sid <= 0:
        return False
    wildcard, ids = get_pilot_staff_config()
    return wildcard or (sid in ids)


# ───────────────────────── SQLite Connection & Schema ─────────────────────────

def get_sqlite_path(data_dir: str) -> str:
    return os.path.join(os.path.abspath(data_dir), "notifications.sqlite3")


def ensure_notif_db(data_dir: str) -> str:
    os.makedirs(data_dir, exist_ok=True)
    db_path = get_sqlite_path(data_dir)
    if db_path in _INITIALIZED_PATHS and os.path.exists(db_path):
        return db_path
    with _SCHEMA_LOCK:
        if db_path in _INITIALIZED_PATHS and os.path.exists(db_path):
            return db_path
        conn = sqlite3.connect(db_path, timeout=5.0, check_same_thread=False)
        try:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA synchronous=NORMAL;")
            conn.execute("PRAGMA busy_timeout=5000;")
            conn.execute("PRAGMA foreign_keys=ON;")
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    to_staff_id INTEGER NOT NULL,
                    from_staff_id INTEGER,
                    module TEXT NOT NULL,
                    notif_type TEXT NOT NULL,
                    priority TEXT NOT NULL DEFAULT 'important',
                    title TEXT NOT NULL DEFAULT '',
                    message TEXT NOT NULL,
                    push_title TEXT NOT NULL DEFAULT '',
                    push_body TEXT NOT NULL DEFAULT '',
                    deep_link_tab TEXT NOT NULL DEFAULT 'dashboard',
                    deep_link_ref TEXT NOT NULL DEFAULT '{}',
                    surgery_id INTEGER,
                    robot_case_code TEXT,
                    task_id INTEGER,
                    broadcast_id INTEGER,
                    dedup_key TEXT,
                    legacy_notification_id INTEGER,
                    push_status TEXT NOT NULL DEFAULT 'none',
                    push_attempts INTEGER NOT NULL DEFAULT 0,
                    push_sent_at TEXT,
                    push_last_error TEXT,
                    is_test_sandbox INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    read_at TEXT,
                    deleted_at TEXT
                );

                CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_legacy_id
                    ON notifications(legacy_notification_id)
                    WHERE legacy_notification_id IS NOT NULL;

                CREATE INDEX IF NOT EXISTS idx_notif_staff_feed
                    ON notifications(to_staff_id, deleted_at, id DESC);

                CREATE INDEX IF NOT EXISTS idx_notif_staff_unread
                    ON notifications(to_staff_id, read_at, deleted_at);

                CREATE INDEX IF NOT EXISTS idx_notif_push_status
                    ON notifications(push_status, created_at);

                CREATE INDEX IF NOT EXISTS idx_notif_dedup
                    ON notifications(dedup_key, created_at);

                CREATE TABLE IF NOT EXISTS staff_notif_state (
                    staff_id INTEGER PRIMARY KEY,
                    notif_rev INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS push_subscriptions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    staff_id INTEGER NOT NULL,
                    username TEXT NOT NULL DEFAULT '',
                    endpoint TEXT NOT NULL UNIQUE,
                    p256dh TEXT NOT NULL,
                    auth TEXT NOT NULL,
                    user_agent_label TEXT NOT NULL DEFAULT '',
                    platform TEXT NOT NULL DEFAULT 'desktop',
                    created_at TEXT NOT NULL,
                    last_seen_at TEXT NOT NULL,
                    last_push_ok_at TEXT,
                    fail_count INTEGER NOT NULL DEFAULT 0,
                    active INTEGER NOT NULL DEFAULT 1,
                    last_error TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_push_sub_staff_active
                    ON push_subscriptions(staff_id, active);

                CREATE TABLE IF NOT EXISTS notification_prefs (
                    staff_id INTEGER PRIMARY KEY,
                    push_enabled INTEGER NOT NULL DEFAULT 1,
                    quiet_enabled INTEGER NOT NULL DEFAULT 1,
                    quiet_start TEXT NOT NULL DEFAULT '22:00',
                    quiet_end TEXT NOT NULL DEFAULT '06:30',
                    modules_json TEXT NOT NULL DEFAULT '{}',
                    in_app_sound_enabled INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS broadcasts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_by_staff_id INTEGER NOT NULL,
                    created_by_name TEXT NOT NULL DEFAULT '',
                    audience_type TEXT NOT NULL,
                    audience_staff_ids_json TEXT NOT NULL DEFAULT '[]',
                    priority TEXT NOT NULL DEFAULT 'normal',
                    title TEXT NOT NULL,
                    body TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    recipient_count INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS reminder_runs (
                    run_key TEXT PRIMARY KEY,
                    ran_at TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'ok'
                );

                CREATE TABLE IF NOT EXISTS schedule_diff_buffer (
                    staff_id INTEGER NOT NULL,
                    week_key TEXT NOT NULL,
                    actor_staff_id INTEGER,
                    deltas_json TEXT NOT NULL DEFAULT '[]',
                    has_urgent INTEGER NOT NULL DEFAULT 0,
                    first_seen_at TEXT NOT NULL,
                    flush_after_ts TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (staff_id, week_key)
                );

                CREATE INDEX IF NOT EXISTS idx_sched_buf_flush
                    ON schedule_diff_buffer(flush_after_ts);
                """
            )
            # Additive, backward-compatible migrations for existing SQLite databases (BUG-299)
            notif_cols = {r[1] for r in conn.execute("PRAGMA table_info(notifications)").fetchall()}
            if "push_last_error" not in notif_cols:
                conn.execute("ALTER TABLE notifications ADD COLUMN push_last_error TEXT;")
            sub_cols = {r[1] for r in conn.execute("PRAGMA table_info(push_subscriptions)").fetchall()}
            if "last_error" not in sub_cols:
                conn.execute("ALTER TABLE push_subscriptions ADD COLUMN last_error TEXT;")
            pref_cols = {r[1] for r in conn.execute("PRAGMA table_info(notification_prefs)").fetchall()}
            if "in_app_sound_enabled" not in pref_cols:
                conn.execute("ALTER TABLE notification_prefs ADD COLUMN in_app_sound_enabled INTEGER NOT NULL DEFAULT 1;")
            conn.commit()
            _INITIALIZED_PATHS.add(db_path)
        finally:
            conn.close()
    return db_path


def _connect(data_dir: str) -> sqlite3.Connection:
    db_path = ensure_notif_db(data_dir)
    conn = sqlite3.connect(db_path, timeout=5.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def _bump_staff_rev(conn: sqlite3.Connection, staff_id: int, ts: str) -> int:
    conn.execute(
        """
        INSERT INTO staff_notif_state (staff_id, notif_rev, updated_at)
        VALUES (?, 2, ?)
        ON CONFLICT(staff_id) DO UPDATE SET
            notif_rev = staff_notif_state.notif_rev + 1,
            updated_at = excluded.updated_at
        """,
        (int(staff_id), ts),
    )
    row = conn.execute("SELECT notif_rev FROM staff_notif_state WHERE staff_id = ?", (int(staff_id),)).fetchone()
    return int(row["notif_rev"]) if row else 1


# ───────────────────────── Zero-PHI Guard (B1) ─────────────────────────

def _collect_sensitive_phi_tokens(db: dict | None) -> tuple[list[str], set[str]]:
    if not isinstance(db, dict):
        return [], set()
    names: set[str] = set()
    years: set[str] = set()
    for col in ("surgeries", "surgeriesTrash", "robotCases"):
        for item in (db.get(col) or []):
            if not isinstance(item, dict):
                continue
            pname = str(item.get("patientName") or "").strip()
            if len(pname) >= 4:
                names.add(pname)
            diag = str(item.get("diagnosis") or "").strip()
            if len(diag) >= 8:
                names.add(diag)
            by = item.get("birthYear")
            if isinstance(by, int) and 1900 <= by <= 2100:
                years.add(str(by))
            elif isinstance(by, str) and by.strip().isdigit() and len(by.strip()) == 4:
                years.add(by.strip())
    return sorted(names, key=len, reverse=True), years


def scrub_zero_phi_text(text: str, db: dict | None = None) -> str:
    """
    Guarantees 0% PHI inside SQLite notifications & external APNs/FCM Push payloads:
    - Redacts phone numbers
    - Redacts patient initials + (birthYear) like 'N.V.A (1968)'
    - Redacts known patientName / diagnosis strings & `(birthYear)` from db surgeries/robotCases
    Preserves neutral #id, date, room tag, and staff roles/names.
    """
    out = str(text or "").strip()
    if not out:
        return ""
    out = _PHONE_RE.sub("[đã ẩn SĐT]", out)
    out = _INITIAL_YEAR_RE.sub("[ca bệnh]", out)
    tokens, years = _collect_sensitive_phi_tokens(db)
    for tok in tokens:
        if tok in out or tok.lower() in out.lower():
            out = re.sub(re.escape(tok), "[bệnh nhân]", out, flags=re.IGNORECASE)
    for y in years:
        out = re.sub(rf"\(\s*{re.escape(y)}\s*\)", "", out)
        out = re.sub(rf"\bSN\s*{re.escape(y)}\b", "", out, flags=re.IGNORECASE)
    out = re.sub(r"\s{2,}", " ", out).strip()
    return out


def sanitize_push_error(code: int | None, detail: str | None) -> str:
    """
    Normalizes APNs/FCM/network failure metadata to a concise Zero-PHI string (<= 120 chars).
    Never stores URLs, endpoints, or notification payloads.
    """
    raw = str(detail or "").strip()
    if raw:
        raw = re.sub(r"https?://\S+", "", raw)
        raw = re.sub(r"[\r\n\t]+", " ", raw).strip()
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict) and parsed.get("reason"):
                raw = str(parsed["reason"]).strip()
        except Exception:
            m_reason = re.search(r'"reason"\s*:\s*"([^"]+)"', raw)
            if m_reason:
                raw = m_reason.group(1).strip()
            else:
                m_body = re.search(r'Response body:\s*(.+)$', raw, flags=re.IGNORECASE)
                if m_body:
                    raw = m_body.group(1).strip()
        raw = scrub_zero_phi_text(raw)
        raw = re.sub(r"\s{2,}", " ", raw).strip(" :-")
    code_int = int(code) if isinstance(code, int) and code > 0 else None
    if code_int is not None and raw:
        prefix = f"HTTP {code_int}: "
        if raw.upper().startswith(f"HTTP {code_int}"):
            out = raw
        else:
            out = f"{prefix}{raw}"
    elif code_int is not None:
        out = f"HTTP {code_int}"
    else:
        out = raw or "push_failed"
    return out[:120]


# ───────────────────────── Preferences & Quiet Hours ─────────────────────────

def _normalize_prefs_row(row: sqlite3.Row | None, staff_id: int) -> dict:
    mods = dict(DEFAULT_MODULE_PREFS)
    if row is None:
        return {
            "staffId": int(staff_id),
            "pushEnabled": True,
            "quietEnabled": True,
            "quietStart": "22:00",
            "quietEnd": "06:30",
            "inAppSoundEnabled": True,
            "modules": mods,
        }
    try:
        raw_mods = json.loads(row["modules_json"] or "{}")
        if isinstance(raw_mods, dict):
            for k in mods:
                if k in raw_mods:
                    mods[k] = bool(raw_mods[k])
    except Exception:
        pass
    raw_sound = row["in_app_sound_enabled"] if "in_app_sound_enabled" in row.keys() else 1
    in_app_sound = True if raw_sound is None else bool(raw_sound)
    return {
        "staffId": int(staff_id),
        "pushEnabled": bool(row["push_enabled"]),
        "quietEnabled": bool(row["quiet_enabled"]),
        "quietStart": row["quiet_start"] if _HHMM_RE.match(str(row["quiet_start"] or "")) else "22:00",
        "quietEnd": row["quiet_end"] if _HHMM_RE.match(str(row["quiet_end"] or "")) else "06:30",
        "inAppSoundEnabled": in_app_sound,
        "modules": mods,
    }


def get_notification_prefs(data_dir: str, staff_id: int) -> dict:
    with _connect(data_dir) as conn:
        row = conn.execute("SELECT * FROM notification_prefs WHERE staff_id = ?", (int(staff_id),)).fetchone()
        return _normalize_prefs_row(row, int(staff_id))


def save_notification_prefs(data_dir: str, staff_id: int, payload: dict) -> dict:
    cur = get_notification_prefs(data_dir, int(staff_id))
    push_enabled = bool(payload["pushEnabled"]) if "pushEnabled" in payload else cur["pushEnabled"]
    quiet_enabled = bool(payload["quietEnabled"]) if "quietEnabled" in payload else cur["quietEnabled"]
    in_app_sound_enabled = (
        bool(payload["inAppSoundEnabled"])
        if "inAppSoundEnabled" in payload
        else cur.get("inAppSoundEnabled", True)
    )
    q_start = str(payload.get("quietStart") or cur["quietStart"]).strip()
    q_end = str(payload.get("quietEnd") or cur["quietEnd"]).strip()
    if not _HHMM_RE.match(q_start):
        raise ValueError("Giờ bắt đầu yên tĩnh phải đúng định dạng HH:MM (ví dụ 22:00).")
    if not _HHMM_RE.match(q_end):
        raise ValueError("Giờ kết thúc yên tĩnh phải đúng định dạng HH:MM (ví dụ 06:30).")
    mods = dict(cur["modules"])
    if isinstance(payload.get("modules"), dict):
        for k, v in payload["modules"].items():
            if k in DEFAULT_MODULE_PREFS:
                mods[k] = bool(v)

    ts = now_vn_iso()
    with _connect(data_dir) as conn:
        conn.execute(
            """
            INSERT INTO notification_prefs (staff_id, push_enabled, quiet_enabled, quiet_start, quiet_end, modules_json, in_app_sound_enabled, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(staff_id) DO UPDATE SET
                push_enabled = excluded.push_enabled,
                quiet_enabled = excluded.quiet_enabled,
                quiet_start = excluded.quiet_start,
                quiet_end = excluded.quiet_end,
                modules_json = excluded.modules_json,
                in_app_sound_enabled = excluded.in_app_sound_enabled,
                updated_at = excluded.updated_at
            """,
            (int(staff_id), int(push_enabled), int(quiet_enabled), q_start, q_end, json.dumps(mods, ensure_ascii=False), int(in_app_sound_enabled), ts),
        )
        conn.commit()
    return {
        "staffId": int(staff_id),
        "pushEnabled": push_enabled,
        "quietEnabled": quiet_enabled,
        "quietStart": q_start,
        "quietEnd": q_end,
        "inAppSoundEnabled": in_app_sound_enabled,
        "modules": mods,
    }


def is_in_quiet_hours(prefs: dict, dt_vn: datetime | None = None) -> bool:
    if not prefs or not prefs.get("quietEnabled", True):
        return False
    dt = dt_vn.astimezone(VN_TZ) if (dt_vn and dt_vn.tzinfo) else (dt_vn or now_vn_dt())
    cur_mins = dt.hour * 60 + dt.minute
    try:
        sh, sm = (int(x) for x in str(prefs.get("quietStart") or "22:00").split(":"))
        eh, em = (int(x) for x in str(prefs.get("quietEnd") or "06:30").split(":"))
    except Exception:
        sh, sm, eh, em = 22, 0, 6, 30
    start_m = sh * 60 + sm
    end_m = eh * 60 + em
    if start_m == end_m:
        return False
    if start_m < end_m:
        return start_m <= cur_mins < end_m
    return cur_mins >= start_m or cur_mins < end_m


def _compute_initial_push_status(
    *,
    to_staff_id: int,
    module: str,
    priority: str,
    prefs: dict,
    enqueue_push: bool,
    dt_vn: datetime | None = None,
) -> str:
    if not enqueue_push:
        return "none"
    if not is_notif_pilot_staff(to_staff_id):
        return "skipped_non_pilot"
    if not prefs.get("pushEnabled", True):
        return "skipped_pref"
    mods = prefs.get("modules") or {}
    if module in mods and not bool(mods.get(module)):
        return "skipped_pref"
    if priority == "info" and not bool(mods.get(module, False)):
        return "skipped_pref"
    if priority == "important" and is_in_quiet_hours(prefs, dt_vn=dt_vn):
        return "skipped_quiet"
    return "pending"


# ───────────────────────── Legacy Notification Classification & Mirror (A2, B2) ─────────────────────────

def _classify_legacy_notification(rec: dict, db: dict | None = None) -> dict:
    src_type = str(rec.get("sourceType") or "").strip()
    ntype = str(rec.get("type") or "").strip()
    surgery_id = int(rec["surgeryId"]) if is_pos_int(rec.get("surgeryId")) else None
    robot_code = str(rec.get("robotCaseCode") or "").strip() or None
    task_id = int(rec["taskId"]) if is_pos_int(rec.get("taskId")) else None

    if src_type == "surgery_approval" or ntype.startswith("surgery_"):
        module = "approval"
        deep_tab = "surgery-approval"
        if ntype in ("surgery_returned_for_revision", "surgery_post_approval_hold", "surgery_revoked", "surgery_emergency_exception"):
            priority = "urgent"
        else:
            priority = "important"
        default_title = "📋 Duyệt mổ tại khoa"
    elif src_type == "robot_coordination" or ntype.startswith("robot_"):
        module = "robot"
        deep_tab = "robot-schedule"
        if ntype in ("robot_consult_requested", "robot_assistants_reset", "robot_readmit_reminder"):
            priority = "urgent"
        else:
            priority = "important"
        default_title = "🤖 Điều phối Robot"
    elif ntype.startswith("task_") or task_id is not None:
        module = "task"
        deep_tab = "dashboard"
        priority = "important"
        default_title = "📋 Công việc khoa"
        if ntype == "task_accepted":
            default_title = "✅ Tiếp nhận công việc"
        elif ntype == "task_completed":
            default_title = "🎉 Hoàn thành công việc"
        elif isinstance(db, dict) and task_id is not None:
            t_rec = next((t for t in (db.get("tasks") or []) if isinstance(t, dict) and t.get("id") == task_id), None)
            if t_rec and str(t_rec.get("priority") or "").lower() in ("urgent", "high"):
                priority = "urgent"
    else:
        module = "system"
        deep_tab = "plans"
        priority = "info"
        default_title = "🔔 Thông báo PTDTT"

    raw_title = str(rec.get("title") or "").strip() or default_title
    raw_msg = str(rec.get("message") or "").strip()
    clean_title = scrub_zero_phi_text(raw_title, db) or default_title
    clean_msg = scrub_zero_phi_text(raw_msg, db) or clean_title
    ref = {}
    if surgery_id is not None:
        ref["surgeryId"] = surgery_id
    if robot_code:
        ref["robotCaseCode"] = robot_code
    if task_id is not None:
        ref["taskId"] = task_id
    if ntype:
        ref["notifType"] = ntype

    return {
        "module": module,
        "notif_type": ntype or "legacy_event",
        "priority": priority,
        "title": clean_title[:160],
        "message": clean_msg[:1000],
        "push_title": clean_title[:120],
        "push_body": clean_msg[:240],
        "deep_link_tab": deep_tab,
        "deep_link_ref": json.dumps(ref, ensure_ascii=False),
        "surgery_id": surgery_id,
        "robot_case_code": robot_code,
        "task_id": task_id,
    }


def mirror_legacy_notifications_to_store(
    data_dir: str,
    db: dict,
    *,
    enqueue_push: bool = True,
    push_enqueuer=None,
    now_dt: datetime | None = None,
) -> dict:
    """
    Idempotent mirror from `db["notifications"]` into SQLite WAL.
    - Uses `legacy_notification_id = int(rec["id"])` with UNIQUE index (A2).
    - Preserves SQLite `read_at` as SSoT: never overwrites existing rows on re-mirror.
    - Respects pilot gating for push_status (F4/F5), while mirroring history for all users.
    """
    raw_list = db.get("notifications") if isinstance(db, dict) else None
    if not isinstance(raw_list, list) or not raw_list:
        return {"insertedIds": [], "pendingPushIds": []}

    inserted_ids: list[int] = []
    pending_push_ids: list[int] = []
    ts_now = (now_dt or now_vn_dt()).isoformat(timespec="seconds")

    with _connect(data_dir) as conn:
        prefs_cache: dict[int, dict] = {}
        touched_staff: set[int] = set()
        for rec in raw_list:
            if not isinstance(rec, dict):
                continue
            lid = rec.get("id")
            to_sid = rec.get("toStaffId")
            if not is_pos_int(lid) or not is_pos_int(to_sid):
                continue
            lid_int = int(lid)
            to_int = int(to_sid)
            from_sid = int(rec["fromStaffId"]) if is_pos_int(rec.get("fromStaffId")) else None
            is_sandbox = 1 if rec.get("isTestSandboxCase") is True else 0
            created_at = str(rec.get("createdAt") or ts_now).strip() or ts_now
            already_read = bool(rec.get("read") is True)
            read_at = created_at if already_read else None

            meta = _classify_legacy_notification(rec, db)
            if to_int not in prefs_cache:
                row_p = conn.execute("SELECT * FROM notification_prefs WHERE staff_id = ?", (to_int,)).fetchone()
                prefs_cache[to_int] = _normalize_prefs_row(row_p, to_int)

            push_status = "none"
            if enqueue_push and not already_read:
                push_status = _compute_initial_push_status(
                    to_staff_id=to_int,
                    module=meta["module"],
                    priority=meta["priority"],
                    prefs=prefs_cache[to_int],
                    enqueue_push=True,
                    dt_vn=now_dt,
                )

            cur = conn.execute(
                """
                INSERT OR IGNORE INTO notifications (
                    to_staff_id, from_staff_id, module, notif_type, priority,
                    title, message, push_title, push_body,
                    deep_link_tab, deep_link_ref, surgery_id, robot_case_code, task_id,
                    dedup_key, legacy_notification_id, push_status, is_test_sandbox,
                    created_at, read_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    to_int,
                    from_sid,
                    meta["module"],
                    meta["notif_type"],
                    meta["priority"],
                    meta["title"],
                    meta["message"],
                    meta["push_title"],
                    meta["push_body"],
                    meta["deep_link_tab"],
                    meta["deep_link_ref"],
                    meta["surgery_id"],
                    meta["robot_case_code"],
                    meta["task_id"],
                    str(rec.get("dedupKey") or "").strip() or None,
                    lid_int,
                    push_status,
                    is_sandbox,
                    created_at,
                    read_at,
                ),
            )
            if cur.rowcount and cur.rowcount > 0:
                new_nid = int(cur.lastrowid)
                inserted_ids.append(new_nid)
                touched_staff.add(to_int)
                if push_status == "pending":
                    pending_push_ids.append(new_nid)

        for sid in touched_staff:
            _bump_staff_rev(conn, sid, ts_now)
        conn.commit()

    if callable(push_enqueuer) and pending_push_ids:
        for nid in pending_push_ids:
            try:
                push_enqueuer(data_dir, nid)
            except Exception:
                pass

    return {"insertedIds": inserted_ids, "pendingPushIds": pending_push_ids}


def has_reminder_run(data_dir: str, run_key: str) -> bool:
    key = str(run_key or "").strip()
    if not key:
        return False
    with _connect(data_dir) as conn:
        row = conn.execute("SELECT 1 FROM reminder_runs WHERE run_key = ? LIMIT 1", (key,)).fetchone()
        return row is not None


def try_claim_reminder_run(
    data_dir: str,
    run_key: str,
    *,
    ran_at: str | None = None,
    status: str = "ok",
) -> bool:
    key = str(run_key or "").strip()
    if not key:
        return False
    ts = str(ran_at or now_vn_iso())
    with _connect(data_dir) as conn:
        cur = conn.execute(
            "INSERT OR IGNORE INTO reminder_runs (run_key, ran_at, status) VALUES (?, ?, ?)",
            (key, ts, str(status or "ok")[:32]),
        )
        conn.commit()
        return bool(cur.rowcount and cur.rowcount > 0)


# ───────────────────────── Direct Creation, Feed & Read State SSoT ─────────────────────────

def create_direct_notification(
    data_dir: str,
    *,
    to_staff_id: int,
    from_staff_id: int | None = None,
    module: str = "system",
    notif_type: str = "push_test",
    priority: str = "important",
    title: str = "",
    message: str = "",
    push_title: str = "",
    push_body: str = "",
    deep_link_tab: str = "dashboard",
    deep_link_ref: dict | None = None,
    surgery_id: int | None = None,
    robot_case_code: str | None = None,
    task_id: int | None = None,
    dedup_key: str | None = None,
    is_test_sandbox: bool = False,
    enqueue_push: bool = True,
    bypass_quiet_for_test: bool = False,
    db: dict | None = None,
    now_dt: datetime | None = None,
) -> dict:
    to_int = int(to_staff_id)
    mod = module if module in VALID_MODULES else "system"
    prio = priority if priority in VALID_PRIORITIES else "important"
    clean_title = scrub_zero_phi_text(title or "🔔 Thông báo PTDTT", db)[:160]
    clean_msg = scrub_zero_phi_text(message or clean_title, db)[:1000]
    clean_ptitle = scrub_zero_phi_text(push_title or clean_title, db)[:120]
    clean_pbody = scrub_zero_phi_text(push_body or clean_msg, db)[:240]
    ref_dict = dict(deep_link_ref or {})
    if surgery_id is not None and "surgeryId" not in ref_dict:
        ref_dict["surgeryId"] = int(surgery_id)
    if robot_case_code and "robotCaseCode" not in ref_dict:
        ref_dict["robotCaseCode"] = str(robot_case_code)
    if task_id is not None and "taskId" not in ref_dict:
        ref_dict["taskId"] = int(task_id)

    ts = (now_dt or now_vn_dt()).isoformat(timespec="seconds")
    prefs = get_notification_prefs(data_dir, to_int)
    if bypass_quiet_for_test and enqueue_push and is_notif_pilot_staff(to_int):
        push_status = "pending"
    else:
        push_status = _compute_initial_push_status(
            to_staff_id=to_int,
            module=mod,
            priority=prio,
            prefs=prefs,
            enqueue_push=enqueue_push,
            dt_vn=now_dt,
        )

    with _connect(data_dir) as conn:
        cur = conn.execute(
            """
            INSERT INTO notifications (
                to_staff_id, from_staff_id, module, notif_type, priority,
                title, message, push_title, push_body,
                deep_link_tab, deep_link_ref, surgery_id, robot_case_code, task_id,
                dedup_key, push_status, is_test_sandbox, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                to_int,
                int(from_staff_id) if is_pos_int(from_staff_id) else None,
                mod,
                str(notif_type or "system")[:64],
                prio,
                clean_title,
                clean_msg,
                clean_ptitle,
                clean_pbody,
                str(deep_link_tab or "dashboard")[:48],
                json.dumps(ref_dict, ensure_ascii=False),
                int(surgery_id) if is_pos_int(surgery_id) else None,
                str(robot_case_code).strip() if robot_case_code else None,
                int(task_id) if is_pos_int(task_id) else None,
                str(dedup_key).strip() if dedup_key else None,
                push_status,
                1 if is_test_sandbox else 0,
                ts,
            ),
        )
        nid = int(cur.lastrowid)
        ref_dict.setdefault("notifId", nid)
        conn.execute(
            "UPDATE notifications SET deep_link_ref = ? WHERE id = ?",
            (json.dumps(ref_dict, ensure_ascii=False), nid),
        )
        rev = _bump_staff_rev(conn, to_int, ts)
        conn.commit()
    return {"id": nid, "pushStatus": push_status, "notifRev": rev, "createdAt": ts}


def get_staff_unread_and_rev(data_dir: str, staff_id: int, *, allow_sandbox: bool = False) -> tuple[int, int]:
    sid = int(staff_id)
    with _connect(data_dir) as conn:
        sbx_clause = "" if allow_sandbox else " AND is_test_sandbox = 0"
        row_cnt = conn.execute(
            f"SELECT COUNT(*) AS c FROM notifications WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NULL{sbx_clause}",
            (sid,),
        ).fetchone()
        row_rev = conn.execute("SELECT notif_rev FROM staff_notif_state WHERE staff_id = ?", (sid,)).fetchone()
        unread = int(row_cnt["c"]) if row_cnt else 0
        rev = int(row_rev["notif_rev"]) if row_rev else 1
        return unread, rev


def _serialize_notif_row(row: sqlite3.Row) -> dict:
    try:
        ref = json.loads(row["deep_link_ref"] or "{}")
        if not isinstance(ref, dict):
            ref = {}
    except Exception:
        ref = {}
    ref.setdefault("notifId", int(row["id"]))
    ref.setdefault("tab", row["deep_link_tab"] or "dashboard")
    return {
        "id": int(row["id"]),
        "legacyNotificationId": row["legacy_notification_id"],
        "toStaffId": int(row["to_staff_id"]),
        "fromStaffId": row["from_staff_id"],
        "module": row["module"],
        "type": row["notif_type"],
        "priority": row["priority"],
        "title": row["title"],
        "message": row["message"],
        "deepLinkTab": row["deep_link_tab"],
        "deepLinkRef": ref,
        "surgeryId": row["surgery_id"],
        "robotCaseCode": row["robot_case_code"],
        "taskId": row["task_id"],
        "dedupKey": row["dedup_key"],
        "pushStatus": row["push_status"],
        "pushLastError": row["push_last_error"] if "push_last_error" in row.keys() else None,
        "isTestSandboxCase": bool(row["is_test_sandbox"]),
        "createdAt": row["created_at"],
        "read": bool(row["read_at"]),
        "readAt": row["read_at"],
    }


def list_staff_notifications(
    data_dir: str,
    staff_id: int,
    *,
    allow_sandbox: bool = False,
    filter_mode: str = "all",
    before_id: int | None = None,
    limit: int = 40,
) -> dict:
    sid = int(staff_id)
    lim = max(1, min(int(limit or 40), 100))
    clauses = ["to_staff_id = ?", "deleted_at IS NULL"]
    params: list = [sid]
    if not allow_sandbox:
        clauses.append("is_test_sandbox = 0")

    fmode = str(filter_mode or "all").strip().lower()
    if fmode == "unread":
        clauses.append("read_at IS NULL")
    elif fmode == "urgent":
        clauses.append("priority = 'urgent'")
    elif fmode in VALID_MODULES:
        clauses.append("module = ?")
        params.append(fmode)

    if is_pos_int(before_id):
        clauses.append("id < ?")
        params.append(int(before_id))

    where_sql = " AND ".join(clauses)
    with _connect(data_dir) as conn:
        rows = conn.execute(
            f"SELECT * FROM notifications WHERE {where_sql} ORDER BY id DESC LIMIT ?",
            (*params, lim + 1),
        ).fetchall()
        has_more = len(rows) > lim
        items = [_serialize_notif_row(r) for r in rows[:lim]]

        sbx_clause = "" if allow_sandbox else " AND is_test_sandbox = 0"
        read_rows = conn.execute(
            f"SELECT id, legacy_notification_id FROM notifications WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NOT NULL{sbx_clause} ORDER BY id DESC LIMIT 50",
            (sid,),
        ).fetchall()
        recent_read_ids = [int(r["id"]) for r in read_rows]
        recent_read_legacy_ids = [int(r["legacy_notification_id"]) for r in read_rows if r["legacy_notification_id"] is not None]

        row_cnt = conn.execute(
            f"SELECT COUNT(*) AS c FROM notifications WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NULL{sbx_clause}",
            (sid,),
        ).fetchone()
        row_rev = conn.execute("SELECT notif_rev FROM staff_notif_state WHERE staff_id = ?", (sid,)).fetchone()
        unread = int(row_cnt["c"]) if row_cnt else 0
        rev = int(row_rev["notif_rev"]) if row_rev else 1

    return {
        "items": items,
        "hasMore": has_more,
        "unreadCount": unread,
        "notifRev": rev,
        "recentReadIds": recent_read_ids,
        "recentReadLegacyIds": recent_read_legacy_ids,
    }


def get_staff_notification_by_id(data_dir: str, staff_id: int, notif_id: int, *, allow_sandbox: bool = False) -> dict | None:
    with _connect(data_dir) as conn:
        sbx_clause = "" if allow_sandbox else " AND is_test_sandbox = 0"
        row = conn.execute(
            f"SELECT * FROM notifications WHERE (id = ? OR legacy_notification_id = ?) AND to_staff_id = ? AND deleted_at IS NULL{sbx_clause} ORDER BY id DESC LIMIT 1",
            (int(notif_id), int(notif_id), int(staff_id)),
        ).fetchone()
        return _serialize_notif_row(row) if row else None


def mark_notifications_read(
    data_dir: str,
    staff_id: int,
    *,
    ids: list[int] | None = None,
    mark_all: bool = False,
    allow_sandbox: bool = False,
) -> dict:
    sid = int(staff_id)
    ts = now_vn_iso()
    read_ids: list[int] = []
    with _connect(data_dir) as conn:
        sbx_clause = "" if allow_sandbox else " AND is_test_sandbox = 0"
        if mark_all:
            rows = conn.execute(
                f"SELECT id FROM notifications WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NULL{sbx_clause}",
                (sid,),
            ).fetchall()
            read_ids = [int(r["id"]) for r in rows]
            if read_ids:
                conn.execute(
                    f"UPDATE notifications SET read_at = ? WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NULL{sbx_clause}",
                    (ts, sid),
                )
        elif ids:
            clean_ids = sorted({int(x) for x in ids if is_pos_int(x)})
            if clean_ids:
                placeholders = ",".join("?" for _ in clean_ids)
                rows = conn.execute(
                    f"SELECT id FROM notifications WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NULL AND (id IN ({placeholders}) OR legacy_notification_id IN ({placeholders})){sbx_clause}",
                    (sid, *clean_ids, *clean_ids),
                ).fetchall()
                read_ids = [int(r["id"]) for r in rows]
                if read_ids:
                    ph2 = ",".join("?" for _ in read_ids)
                    conn.execute(
                        f"UPDATE notifications SET read_at = ? WHERE to_staff_id = ? AND id IN ({ph2})",
                        (ts, sid, *read_ids),
                    )
        if read_ids:
            rev = _bump_staff_rev(conn, sid, ts)
        else:
            row_rev = conn.execute("SELECT notif_rev FROM staff_notif_state WHERE staff_id = ?", (sid,)).fetchone()
            rev = int(row_rev["notif_rev"]) if row_rev else 1
        row_cnt = conn.execute(
            f"SELECT COUNT(*) AS c FROM notifications WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NULL{sbx_clause}",
            (sid,),
        ).fetchone()
        unread = int(row_cnt["c"]) if row_cnt else 0
        conn.commit()
    return {"updated": len(read_ids), "readIds": read_ids, "unreadCount": unread, "notifRev": rev}


def delete_read_notifications(
    data_dir: str,
    staff_id: int,
    *,
    ids: list[int] | None = None,
    allow_sandbox: bool = False,
) -> dict:
    sid = int(staff_id)
    ts = now_vn_iso()
    with _connect(data_dir) as conn:
        sbx_clause = "" if allow_sandbox else " AND is_test_sandbox = 0"
        if ids:
            clean_ids = sorted({int(x) for x in ids if is_pos_int(x)})
            if clean_ids:
                ph = ",".join("?" for _ in clean_ids)
                cur = conn.execute(
                    f"UPDATE notifications SET deleted_at = ? WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NOT NULL AND id IN ({ph}){sbx_clause}",
                    (ts, sid, *clean_ids),
                )
            else:
                cur = None
        else:
            cur = conn.execute(
                f"UPDATE notifications SET deleted_at = ? WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NOT NULL{sbx_clause}",
                (ts, sid),
            )
        removed = int(cur.rowcount) if (cur and cur.rowcount) else 0
        if removed > 0:
            rev = _bump_staff_rev(conn, sid, ts)
        else:
            row_rev = conn.execute("SELECT notif_rev FROM staff_notif_state WHERE staff_id = ?", (sid,)).fetchone()
            rev = int(row_rev["notif_rev"]) if row_rev else 1
        row_cnt = conn.execute(
            f"SELECT COUNT(*) AS c FROM notifications WHERE to_staff_id = ? AND deleted_at IS NULL AND read_at IS NULL{sbx_clause}",
            (sid,),
        ).fetchone()
        unread = int(row_cnt["c"]) if row_cnt else 0
        conn.commit()
    return {"removed": removed, "unreadCount": unread, "notifRev": rev}


# ───────────────────────── Push Subscription Management (A1, A3) ─────────────────────────

def upsert_push_subscription(
    data_dir: str,
    *,
    staff_id: int,
    username: str,
    endpoint: str,
    p256dh: str,
    auth_key: str,
    user_agent_label: str = "",
    platform: str = "desktop",
) -> dict:
    ts = now_vn_iso()
    plat = platform if platform in VALID_PLATFORMS else "desktop"
    label = str(user_agent_label or "").strip()[:120] or plat
    with _connect(data_dir) as conn:
        conn.execute(
            """
            INSERT INTO push_subscriptions (
                staff_id, username, endpoint, p256dh, auth, user_agent_label,
                platform, created_at, last_seen_at, fail_count, active, last_error
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, NULL)
            ON CONFLICT(endpoint) DO UPDATE SET
                staff_id = excluded.staff_id,
                username = excluded.username,
                p256dh = excluded.p256dh,
                auth = excluded.auth,
                user_agent_label = excluded.user_agent_label,
                platform = excluded.platform,
                last_seen_at = excluded.last_seen_at,
                fail_count = 0,
                active = 1,
                last_error = NULL
            """,
            (int(staff_id), str(username or ""), endpoint.strip(), p256dh.strip(), auth_key.strip(), label, plat, ts, ts),
        )
        row = conn.execute("SELECT * FROM push_subscriptions WHERE endpoint = ?", (endpoint.strip(),)).fetchone()
        conn.commit()
    return _serialize_subscription(row)


def _serialize_subscription(row: sqlite3.Row) -> dict:
    ep = str(row["endpoint"] or "")
    ep_hash = hashlib.sha256(ep.encode("utf-8")).hexdigest()[:12]
    try:
        ep_host = urlparse(ep).netloc or ""
    except Exception:
        ep_host = ""
    keys = row.keys()
    return {
        "id": int(row["id"]),
        "staffId": int(row["staff_id"]),
        "endpointHash": ep_hash,
        "endpointHost": ep_host,
        "endpoint": ep,
        "userAgentLabel": row["user_agent_label"],
        "platform": row["platform"],
        "createdAt": row["created_at"],
        "lastSeenAt": row["last_seen_at"],
        "lastPushOkAt": row["last_push_ok_at"],
        "failCount": int(row["fail_count"] or 0) if "fail_count" in keys else 0,
        "lastError": row["last_error"] if "last_error" in keys else None,
        "active": bool(row["active"]),
    }


def list_staff_push_subscriptions(data_dir: str, staff_id: int) -> list[dict]:
    with _connect(data_dir) as conn:
        rows = conn.execute(
            "SELECT * FROM push_subscriptions WHERE staff_id = ? AND active = 1 ORDER BY id DESC",
            (int(staff_id),),
        ).fetchall()
        return [_serialize_subscription(r) for r in rows]


def deactivate_push_subscription(
    data_dir: str,
    staff_id: int,
    *,
    endpoint: str | None = None,
    subscription_id: int | None = None,
) -> int:
    """
    A3 Strict Per-Device Unsubscribe:
    Deactivates ONLY the matching `(staff_id, endpoint)` or `(staff_id, id)`.
    NEVER deactivates all subscriptions belonging to `staff_id`.
    """
    ts = now_vn_iso()
    ep = str(endpoint or "").strip()
    with _connect(data_dir) as conn:
        if ep:
            cur = conn.execute(
                "UPDATE push_subscriptions SET active = 0, last_seen_at = ? WHERE staff_id = ? AND endpoint = ? AND active = 1",
                (ts, int(staff_id), ep),
            )
        elif is_pos_int(subscription_id):
            cur = conn.execute(
                "UPDATE push_subscriptions SET active = 0, last_seen_at = ? WHERE staff_id = ? AND id = ? AND active = 1",
                (ts, int(staff_id), int(subscription_id)),
            )
        else:
            return 0
        changed = int(cur.rowcount or 0)
        conn.commit()
    return changed


# ───────────────────────── Retention Pruning (60 days / 200 per user) ─────────────────────────

def prune_old_notifications(data_dir: str, *, max_days: int = 60, max_per_user: int = 200, now_dt: datetime | None = None) -> dict:
    ref_dt = now_dt or now_vn_dt()
    cutoff_iso = (ref_dt - timedelta(days=int(max_days))).isoformat(timespec="seconds")
    removed_age = 0
    removed_cap = 0
    with _connect(data_dir) as conn:
        cur1 = conn.execute(
            "DELETE FROM notifications WHERE created_at < ? OR (deleted_at IS NOT NULL AND deleted_at < ?)",
            (cutoff_iso, (ref_dt - timedelta(days=7)).isoformat(timespec="seconds")),
        )
        removed_age = int(cur1.rowcount or 0)

        staff_rows = conn.execute("SELECT DISTINCT to_staff_id FROM notifications").fetchall()
        for sr in staff_rows:
            sid = int(sr["to_staff_id"])
            cur2 = conn.execute(
                """
                DELETE FROM notifications
                WHERE to_staff_id = ?
                  AND id NOT IN (
                      SELECT id FROM notifications
                      WHERE to_staff_id = ? AND deleted_at IS NULL
                      ORDER BY id DESC
                      LIMIT ?
                  )
                """,
                (sid, sid, int(max_per_user)),
            )
            removed_cap += int(cur2.rowcount or 0)
        conn.commit()
    return {"removedByAge": removed_age, "removedByCap": removed_cap}
