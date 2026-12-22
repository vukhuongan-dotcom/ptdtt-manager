"""
PTDTT Manager — Persistent Background Web Push Worker & Startup Recovery (FEAT-284)
====================================================================================
- Background `ThreadPoolExecutor(max_workers=2)` (keeps Gunicorn 4 threads unblocked).
- `pywebpush` RFC 8291/8292 (VAPID ES256 + aes128gcm) with pluggable test transport.
- Startup recovery (`C1`): pending pushes < 30 min are re-enqueued; >= 30 min marked `expired`.
- Auto-deactivates endpoints returning HTTP 404 / 410 Gone (A1c).
- Pilot-only guard (F5) & Zero-PHI payload enforcement (B1) + `tag="notif_<id>"` `renotify=False` (A4).
"""

from __future__ import annotations

import hashlib
import inspect
import json
import os
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from urllib.parse import urlparse

try:
    import requests
except ImportError:  # pragma: no cover
    requests = None

try:
    from pywebpush import WebPushException, webpush as _pywebpush_send
except ImportError:  # pragma: no cover - graceful degradation if pywebpush missing in dev
    WebPushException = Exception  # type: ignore[assignment,misc]
    _pywebpush_send = None

from notification_engine import (
    VN_TZ,
    _connect,
    get_staff_unread_and_rev,
    is_notif_pilot_staff,
    now_vn_dt,
    now_vn_iso,
    sanitize_push_error,
    scrub_zero_phi_text,
)

_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="ptdtt-webpush")
_PENDING_LOCK = threading.Lock()
_INFLIGHT_FUTURES: set = set()
_TRANSPORT_OVERRIDE = None
_PUSH_THREAD_LOCAL = threading.local()
_PYWEBPUSH_SUPPORTS_SESSION = bool(
    callable(_pywebpush_send) and "requests_session" in inspect.signature(_pywebpush_send).parameters
)


def _get_thread_requests_session():
    if requests is None or not _PYWEBPUSH_SUPPORTS_SESSION:
        return None
    sess = getattr(_PUSH_THREAD_LOCAL, "session", None)
    if sess is None:
        sess = requests.Session()
        _PUSH_THREAD_LOCAL.session = sess
    return sess


def set_push_transport_override(fn) -> None:
    """Test hook: `fn(subscription_info, payload_str, vapid_claims, ttl, urgency)` -> `(ok, status_code, detail)`."""
    global _TRANSPORT_OVERRIDE
    _TRANSPORT_OVERRIDE = fn


def get_vapid_config() -> dict:
    disabled = str(os.environ.get("PTDTT_PUSH_DISABLED", "") or "").strip() == "1"
    pub = str(os.environ.get("VAPID_PUBLIC_KEY", "") or "").strip()
    priv = str(os.environ.get("VAPID_PRIVATE_KEY", "") or "").strip()
    sub = str(os.environ.get("VAPID_SUBJECT", "mailto:admin@khoaptdtt.info.vn") or "mailto:admin@khoaptdtt.info.vn").strip()
    has_keys = bool(pub and priv)
    has_driver = bool(_pywebpush_send is not None or _TRANSPORT_OVERRIDE is not None)
    return {
        "disabled": disabled,
        "publicKey": pub,
        "privateKey": priv,
        "subject": sub,
        "pushAvailable": bool((not disabled) and has_keys and has_driver),
    }


def _parse_iso_dt(raw: str | None) -> datetime | None:
    txt = str(raw or "").strip()
    if not txt:
        return None
    try:
        dt = datetime.fromisoformat(txt)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=VN_TZ)
        return dt.astimezone(VN_TZ)
    except Exception:
        return None


def build_push_payload(row_dict: dict, *, unread_count: int, notif_rev: int) -> dict:
    nid = int(row_dict["id"])
    dedup_key = str(row_dict.get("dedup_key") or "").strip()
    if dedup_key:
        tag = "dedup_" + hashlib.sha256(dedup_key.encode("utf-8")).hexdigest()[:16]
    else:
        tag = f"notif_{nid}"

    title = scrub_zero_phi_text(row_dict.get("push_title") or row_dict.get("title") or "🔔 Thông báo PTDTT")[:120]
    body = scrub_zero_phi_text(row_dict.get("push_body") or row_dict.get("message") or title)[:240]
    try:
        ref = json.loads(row_dict.get("deep_link_ref") or "{}")
        if not isinstance(ref, dict):
            ref = {}
    except Exception:
        ref = {}
    raw_items = ref.pop("items", None)
    if isinstance(raw_items, list) and len(raw_items) > 0:
        ref["itemCount"] = len(raw_items)
    ref["notifId"] = nid
    ref["tab"] = row_dict.get("deep_link_tab") or "dashboard"
    return {
        "notifId": nid,
        "title": title,
        "body": body,
        "tag": tag,
        "renotify": bool(dedup_key),
        "createdAt": str(row_dict.get("created_at") or now_vn_iso()),
        "priority": row_dict.get("priority") or "important",
        "module": row_dict.get("module") or "system",
        "unreadCount": int(unread_count),
        "notifRev": int(notif_rev),
        "deepLink": ref,
    }


def _send_single_subscription(sub_row: dict, payload_str: str, vapid_cfg: dict, *, ttl: int, urgency: str) -> tuple[bool, int | None, str]:
    sub_info = {
        "endpoint": sub_row["endpoint"],
        "keys": {
            "p256dh": sub_row["p256dh"],
            "auth": sub_row["auth"],
        },
    }
    vapid_claims = {"sub": vapid_cfg["subject"]}
    if callable(_TRANSPORT_OVERRIDE):
        try:
            res = _TRANSPORT_OVERRIDE(sub_info, payload_str, vapid_claims, ttl, urgency)
            if isinstance(res, tuple):
                ok = bool(res[0])
                code = res[1] if len(res) > 1 else (201 if ok else 500)
                detail = str(res[2]) if len(res) > 2 else ""
                return ok, code, detail
            return bool(res), (201 if res else 500), ""
        except Exception as exc:
            code = getattr(getattr(exc, "response", None), "status_code", None)
            return False, code, str(exc)[:200]

    if _pywebpush_send is None:
        return False, None, "pywebpush_missing"

    last_code = None
    last_err = ""
    sess = _get_thread_requests_session()
    call_kwargs = {
        "subscription_info": sub_info,
        "data": payload_str,
        "vapid_private_key": vapid_cfg["privateKey"],
        "vapid_claims": vapid_claims,
        "ttl": ttl,
        "headers": {"Urgency": urgency},
        "timeout": 6,
    }
    if sess is not None:
        call_kwargs["requests_session"] = sess
    for attempt in range(2):
        try:
            resp = _pywebpush_send(**call_kwargs)
            status = getattr(resp, "status_code", 201)
            return True, int(status or 201), "ok"
        except WebPushException as wpe:
            resp_obj = getattr(wpe, "response", None)
            last_code = getattr(resp_obj, "status_code", None)
            body_txt = ""
            try:
                body_txt = str(getattr(resp_obj, "text", "") or "").strip()
            except Exception:
                body_txt = ""
            raw_detail = body_txt or str(wpe)
            last_err = sanitize_push_error(last_code, raw_detail)
            if last_code in (400, 401, 403, 404, 410, 413):
                return False, last_code, last_err
        except Exception as exc:
            last_err = sanitize_push_error(last_code, str(exc))
    return False, last_code, last_err


def dispatch_notification_push_sync(data_dir: str, notif_id: int) -> dict:
    """Sends Web Push to all active devices of the pilot recipient for `notif_id`."""
    nid = int(notif_id)
    vapid_cfg = get_vapid_config()

    with _connect(data_dir) as conn:
        row = conn.execute("SELECT * FROM notifications WHERE id = ? AND deleted_at IS NULL", (nid,)).fetchone()
        if not row:
            return {"notifId": nid, "status": "missing"}
        row_d = dict(row)
        to_sid = int(row_d["to_staff_id"])
        if not is_notif_pilot_staff(to_sid):
            conn.execute("UPDATE notifications SET push_status = 'skipped_non_pilot' WHERE id = ?", (nid,))
            conn.commit()
            return {"notifId": nid, "status": "skipped_non_pilot"}
        if vapid_cfg["disabled"]:
            conn.execute("UPDATE notifications SET push_status = 'disabled', push_last_error = 'push_disabled' WHERE id = ?", (nid,))
            conn.commit()
            return {"notifId": nid, "status": "disabled", "sentCount": 0, "lastError": "push_disabled", "httpStatus": None, "deviceResults": []}
        if not vapid_cfg["pushAvailable"]:
            unavail_reason = (
                "pywebpush_missing"
                if (_pywebpush_send is None and not callable(_TRANSPORT_OVERRIDE))
                else "vapid_keys_missing"
            )
            conn.execute(
                "UPDATE notifications SET push_status = 'unavailable', push_attempts = push_attempts + 1, push_last_error = ? WHERE id = ?",
                (unavail_reason, nid),
            )
            conn.commit()
            return {"notifId": nid, "status": "unavailable", "sentCount": 0, "lastError": unavail_reason, "httpStatus": None, "deviceResults": []}

        subs = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM push_subscriptions WHERE staff_id = ? AND active = 1 ORDER BY id DESC",
                (to_sid,),
            ).fetchall()
        ]

    if not subs:
        with _connect(data_dir) as conn:
            conn.execute("UPDATE notifications SET push_status = 'no_sub', push_last_error = NULL WHERE id = ?", (nid,))
            conn.commit()
        return {"notifId": nid, "status": "no_sub", "sentCount": 0, "lastError": None, "httpStatus": None, "deviceResults": []}

    unread, rev = get_staff_unread_and_rev(data_dir, to_sid, allow_sandbox=bool(row_d.get("is_test_sandbox")))
    payload = build_push_payload(row_d, unread_count=unread, notif_rev=rev)
    payload_str = json.dumps(payload, ensure_ascii=False)
    prio = str(row_d.get("priority") or "important").strip().lower()
    is_urgent = prio == "urgent"
    ttl = 3600 if is_urgent else 86400
    urgency = "high" if prio in ("urgent", "important") else "normal"

    sent_count = 0
    gone_updates: list[tuple[int, str]] = []
    ok_ids: list[int] = []
    fail_updates: list[tuple[int, str]] = []
    device_results: list[dict] = []
    first_ok_code: int | None = None
    first_fail_code: int | None = None
    err_messages: list[str] = []

    def _deliver_one(sub_item: dict) -> tuple[dict, bool, int | None, str]:
        ok_i, code_i, detail_i = _send_single_subscription(
            sub_item, payload_str, vapid_cfg, ttl=ttl, urgency=urgency
        )
        return sub_item, ok_i, code_i, detail_i

    if len(subs) <= 1:
        raw_results = [_deliver_one(subs[0])]
    else:
        max_w = min(len(subs), 6)
        with ThreadPoolExecutor(max_workers=max_w, thread_name_prefix="ptdtt-push-fanout") as pool:
            futures = [pool.submit(_deliver_one, s) for s in subs]
            raw_results = [f.result() for f in futures]

    for sub, ok, code, detail in raw_results:
        sub_id = int(sub["id"])
        ep_host = ""
        try:
            ep_host = urlparse(str(sub.get("endpoint") or "")).netloc or ""
        except Exception:
            ep_host = ""
        code_int = int(code) if isinstance(code, int) and code > 0 else None
        err_txt = "" if ok else sanitize_push_error(code_int, detail)
        device_results.append({
            "subscriptionId": sub_id,
            "platform": sub.get("platform") or "desktop",
            "endpointHost": ep_host,
            "ok": bool(ok),
            "statusCode": code_int,
            "error": err_txt or None,
        })
        if ok:
            sent_count += 1
            ok_ids.append(sub_id)
            if first_ok_code is None:
                first_ok_code = code_int or 201
        else:
            if first_fail_code is None and code_int is not None:
                first_fail_code = code_int
            if err_txt and err_txt not in err_messages:
                err_messages.append(err_txt)
            if code_int in (404, 410):
                gone_updates.append((sub_id, err_txt))
            else:
                fail_updates.append((sub_id, err_txt))

    ts = now_vn_iso()
    final_status = "sent" if sent_count > 0 else "failed"
    primary_http_code = first_ok_code if sent_count > 0 else first_fail_code
    summary_err = "; ".join(err_messages)[:120] if err_messages else None
    with _connect(data_dir) as conn:
        for sid_sub, err_txt in gone_updates:
            conn.execute(
                "UPDATE push_subscriptions SET active = 0, last_seen_at = ?, last_error = ? WHERE id = ?",
                (ts, err_txt, sid_sub),
            )
        for sid_sub in ok_ids:
            conn.execute(
                "UPDATE push_subscriptions SET last_push_ok_at = ?, last_seen_at = ?, fail_count = 0, last_error = NULL WHERE id = ?",
                (ts, ts, sid_sub),
            )
        for sid_sub, err_txt in fail_updates:
            conn.execute(
                "UPDATE push_subscriptions SET fail_count = fail_count + 1, last_seen_at = ?, last_error = ? WHERE id = ?",
                (ts, err_txt, sid_sub),
            )
        conn.execute(
            "UPDATE notifications SET push_status = ?, push_attempts = push_attempts + 1, push_sent_at = CASE WHEN ? = 'sent' THEN ? ELSE push_sent_at END, push_last_error = ? WHERE id = ?",
            (final_status, final_status, ts, summary_err, nid),
        )
        conn.commit()
    return {
        "notifId": nid,
        "status": final_status,
        "sentCount": sent_count,
        "deactivatedCount": len(gone_updates),
        "httpStatus": primary_http_code,
        "lastError": summary_err,
        "deviceResults": device_results,
    }


def enqueue_push(data_dir: str, notif_id: int) -> None:
    fut = _EXECUTOR.submit(dispatch_notification_push_sync, data_dir, int(notif_id))
    with _PENDING_LOCK:
        _INFLIGHT_FUTURES.add(fut)
    fut.add_done_callback(lambda f: _INFLIGHT_FUTURES.discard(f))


def wait_for_push_idle(timeout: float = 5.0) -> None:
    deadline = datetime.now() + timedelta(seconds=float(timeout))
    while True:
        with _PENDING_LOCK:
            futs = [f for f in list(_INFLIGHT_FUTURES) if not f.done()]
        if not futs:
            return
        rem = (deadline - datetime.now()).total_seconds()
        if rem <= 0:
            return
        for f in futs:
            try:
                f.result(timeout=min(rem, 0.2))
            except Exception:
                pass


def recover_pending_pushes_on_startup(data_dir: str, *, now_dt: datetime | None = None, enqueue: bool = True) -> dict:
    """
    C1 & FEAT-288: Survives `systemctl restart ptdtt`.
    - Flushes any coalesced `schedule_diff_buffer` entries before recovering pending pushes.
    - `push_status = 'pending'` created < 30 minutes ago -> re-enqueued (or `skipped_non_pilot` if removed from pilot).
    - `push_status = 'pending'` created >= 30 minutes ago -> marked `expired`.
    """
    flushed_buffers = 0
    try:
        from notification_diff_engine import flush_due_schedule_buffers
        f_res = flush_due_schedule_buffers(
            data_dir,
            force_all=True,
            now_dt=now_dt,
            enqueue_push=enqueue,
            push_enqueuer=(enqueue_push if enqueue else None),
        )
        flushed_buffers = int(f_res.get("count") or 0)
    except Exception:
        flushed_buffers = 0

    ref_dt = (now_dt.astimezone(VN_TZ) if (now_dt and now_dt.tzinfo) else (now_dt or now_vn_dt()))
    cutoff = ref_dt - timedelta(minutes=30)
    requeued: list[int] = []
    expired_ids: list[int] = []
    skipped_non_pilot: list[int] = []

    with _connect(data_dir) as conn:
        rows = conn.execute(
            "SELECT id, to_staff_id, created_at FROM notifications WHERE push_status = 'pending' AND deleted_at IS NULL ORDER BY id ASC"
        ).fetchall()
        for r in rows:
            nid = int(r["id"])
            to_sid = int(r["to_staff_id"])
            cdt = _parse_iso_dt(r["created_at"])
            if cdt is None or cdt <= cutoff:
                conn.execute("UPDATE notifications SET push_status = 'expired' WHERE id = ?", (nid,))
                expired_ids.append(nid)
            elif not is_notif_pilot_staff(to_sid):
                conn.execute("UPDATE notifications SET push_status = 'skipped_non_pilot' WHERE id = ?", (nid,))
                skipped_non_pilot.append(nid)
            else:
                requeued.append(nid)
        conn.commit()

    if enqueue:
        for nid in requeued:
            enqueue_push(data_dir, nid)

    return {
        "requeued": requeued,
        "expired": expired_ids,
        "skippedNonPilot": skipped_non_pilot,
        "flushedBuffers": flushed_buffers,
    }
