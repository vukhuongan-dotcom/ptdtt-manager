"""
PTDTT Manager — Notification & Web Push API Routes (FEAT-284 Pha 1a Pilot)
===========================================================================
All `/api/notifications/v2/*` and `/api/notifications/push/*` (except DELETE self-device)
enforce strict Pilot gating (`PTDTT_NOTIF_PILOT_STAFF_IDS`). Non-pilot users receive HTTP 403
and keep the legacy `db["notifications"]` flow untouched.
"""

from __future__ import annotations

from urllib.parse import urlparse

from flask import jsonify, request

from notification_engine import (
    create_direct_notification,
    deactivate_push_subscription,
    delete_read_notifications,
    get_notification_prefs,
    get_staff_notification_by_id,
    get_staff_unread_and_rev,
    is_notif_pilot_staff,
    is_pos_int,
    list_staff_notifications,
    list_staff_push_subscriptions,
    mark_notifications_read,
    mirror_legacy_notifications_to_store,
    save_notification_prefs,
    upsert_push_subscription,
)
from notification_push import (
    dispatch_notification_push_sync,
    enqueue_push,
    get_vapid_config,
)
from surgery_approval_engine import ApprovalEngineError, resolve_live_user_fail_closed


def _is_valid_push_endpoint(raw_url: str) -> bool:
    txt = str(raw_url or "").strip()
    if not txt or len(txt) > 2048:
        return False
    try:
        parsed = urlparse(txt)
    except Exception:
        return False
    if parsed.scheme == "https" and bool(parsed.netloc):
        return True
    if parsed.scheme == "http" and (parsed.hostname in ("localhost", "127.0.0.1")):
        return True
    return False


def register_notification_routes(app, sf_mod) -> None:
    def _auth_live_user(*, require_pilot: bool = True) -> tuple[dict | None, dict | None, tuple | None]:
        try:
            db = sf_mod.load_data()
            live_user = resolve_live_user_fail_closed(
                request.headers.get("Authorization", ""),
                sf_mod._verify_jwt,
                sf_mod.AUTH_FILE,
                db,
                sf_mod._save_auth,
            )
        except ApprovalEngineError as err:
            return None, None, (jsonify(err.to_dict()), err.status_code)

        if require_pilot and not is_notif_pilot_staff(live_user.get("staffId")):
            return None, None, (
                jsonify({
                    "error": "Tính năng thông báo mới & Web Push đang thử nghiệm (Pilot).",
                    "errorCode": "NOTIF_PILOT_REQUIRED",
                    "code": "NOTIF_PILOT_REQUIRED",
                }),
                403,
            )
        return live_user, db, None

    @app.route("/api/notifications/v2/feed", methods=["GET"])
    def notif_v2_feed():
        live_user, db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        mirror_legacy_notifications_to_store(sf_mod.DATA_DIR, db, enqueue_push=False)
        sid = int(live_user["staffId"])
        allow_sbx = bool(live_user.get("isSuperAdmin"))
        filter_mode = request.args.get("filter", "all")
        before_raw = request.args.get("beforeId")
        before_id = int(before_raw) if (before_raw and str(before_raw).isdigit() and int(before_raw) > 0) else None
        try:
            limit = int(request.args.get("limit", 40) or 40)
        except ValueError:
            limit = 40

        feed = list_staff_notifications(
            sf_mod.DATA_DIR,
            sid,
            allow_sandbox=allow_sbx,
            filter_mode=filter_mode,
            before_id=before_id,
            limit=limit,
        )
        vapid_cfg = get_vapid_config()
        feed["pushAvailable"] = vapid_cfg["pushAvailable"]
        feed["vapidPublicKey"] = vapid_cfg["publicKey"]
        feed["prefs"] = get_notification_prefs(sf_mod.DATA_DIR, sid)
        return jsonify(feed)

    @app.route("/api/notifications/v2/<int:nid>", methods=["GET"])
    def notif_v2_item(nid: int):
        live_user, db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        mirror_legacy_notifications_to_store(sf_mod.DATA_DIR, db, enqueue_push=False)
        item = get_staff_notification_by_id(
            sf_mod.DATA_DIR,
            int(live_user["staffId"]),
            nid,
            allow_sandbox=bool(live_user.get("isSuperAdmin")),
        )
        if not item:
            return jsonify({"error": "Không tìm thấy thông báo thuộc tài khoản của bạn.", "errorCode": "NOTIF_NOT_FOUND"}), 404
        return jsonify({"ok": True, "item": item})

    @app.route("/api/notifications/v2/mark-read", methods=["POST"])
    def notif_v2_mark_read():
        live_user, _db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        body = request.get_json(force=True, silent=True) or {}
        ids = body.get("ids") if isinstance(body.get("ids"), list) else None
        mark_all = bool(body.get("all"))
        res = mark_notifications_read(
            sf_mod.DATA_DIR,
            int(live_user["staffId"]),
            ids=ids,
            mark_all=mark_all,
            allow_sandbox=bool(live_user.get("isSuperAdmin")),
        )
        return jsonify({"ok": True, **res})

    @app.route("/api/notifications/v2/delete-read", methods=["POST"])
    def notif_v2_delete_read():
        live_user, _db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        body = request.get_json(force=True, silent=True) or {}
        ids = body.get("ids") if isinstance(body.get("ids"), list) else None
        res = delete_read_notifications(
            sf_mod.DATA_DIR,
            int(live_user["staffId"]),
            ids=ids,
            allow_sandbox=bool(live_user.get("isSuperAdmin")),
        )
        return jsonify({"ok": True, **res})

    @app.route("/api/notifications/prefs", methods=["GET", "PUT"])
    def notif_prefs_route():
        live_user, _db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        sid = int(live_user["staffId"])
        if request.method == "GET":
            return jsonify({"ok": True, "prefs": get_notification_prefs(sf_mod.DATA_DIR, sid)})
        body = request.get_json(force=True, silent=True) or {}
        try:
            saved = save_notification_prefs(sf_mod.DATA_DIR, sid, body)
        except ValueError as ve:
            return jsonify({"error": str(ve), "errorCode": "INVALID_NOTIF_PREFS"}), 400
        return jsonify({"ok": True, "prefs": saved})

    @app.route("/api/notifications/push/vapid-public-key", methods=["GET"])
    def notif_vapid_public_key():
        _live_user, _db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        cfg = get_vapid_config()
        return jsonify({
            "ok": True,
            "publicKey": cfg["publicKey"],
            "pushAvailable": cfg["pushAvailable"],
        })

    @app.route("/api/notifications/push/subscriptions", methods=["GET"])
    def notif_list_push_subscriptions():
        live_user, _db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        subs = list_staff_push_subscriptions(sf_mod.DATA_DIR, int(live_user["staffId"]))
        return jsonify({"ok": True, "subscriptions": subs})

    @app.route("/api/notifications/push/subscribe", methods=["POST"])
    def notif_push_subscribe():
        live_user, _db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        body = request.get_json(force=True, silent=True) or {}
        sub_obj = body.get("subscription") if isinstance(body.get("subscription"), dict) else body
        endpoint = str(sub_obj.get("endpoint") or "").strip()
        keys = sub_obj.get("keys") if isinstance(sub_obj.get("keys"), dict) else {}
        p256dh = str(keys.get("p256dh") or "").strip()
        auth_key = str(keys.get("auth") or "").strip()
        if not _is_valid_push_endpoint(endpoint) or not p256dh or not auth_key:
            return jsonify({
                "error": "Dữ liệu đăng ký Web Push không hợp lệ (thiếu endpoint HTTPS hoặc keys p256dh/auth).",
                "errorCode": "INVALID_PUSH_SUBSCRIPTION",
            }), 400

        platform = str(body.get("platform") or "desktop").strip().lower()
        ua_label = str(body.get("userAgentLabel") or "").strip()
        sub = upsert_push_subscription(
            sf_mod.DATA_DIR,
            staff_id=int(live_user["staffId"]),
            username=str(live_user.get("username") or live_user.get("sub") or ""),
            endpoint=endpoint,
            p256dh=p256dh,
            auth_key=auth_key,
            user_agent_label=ua_label,
            platform=platform,
        )
        sf_mod.audit_log(
            str(live_user.get("username") or "unknown"),
            "notifications.push.subscribe",
            {"staffId": live_user["staffId"], "platform": sub["platform"], "endpointHash": sub["endpointHash"]},
        )
        return jsonify({"ok": True, "subscription": sub})

    @app.route("/api/notifications/push/subscription", methods=["DELETE"])
    def notif_push_unsubscribe_device():
        """
        A3 Per-Device Unsubscribe:
        Allowed for any authenticated user (even if later removed from pilot) and requires
        an explicit `endpoint` or `id` so logging out on one device never removes other devices.
        """
        live_user, _db, err_resp = _auth_live_user(require_pilot=False)
        if err_resp:
            return err_resp
        body = request.get_json(force=True, silent=True) or {}
        endpoint = str(body.get("endpoint") or request.args.get("endpoint") or "").strip()
        sub_id = body.get("id") or request.args.get("id")
        try:
            sub_id_int = int(sub_id) if (sub_id is not None and str(sub_id).isdigit()) else None
        except ValueError:
            sub_id_int = None

        if not endpoint and not is_pos_int(sub_id_int):
            return jsonify({
                "error": "Bắt buộc truyền endpoint hoặc id thiết bị cần hủy.",
                "errorCode": "DEVICE_ENDPOINT_REQUIRED",
            }), 400

        deactivated = deactivate_push_subscription(
            sf_mod.DATA_DIR,
            int(live_user["staffId"]),
            endpoint=endpoint or None,
            subscription_id=sub_id_int,
        )
        return jsonify({"ok": True, "deactivated": deactivated})

    @app.route("/api/notifications/push/test", methods=["POST"])
    def notif_push_test():
        live_user, _db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        body = request.get_json(force=True, silent=True) or {}
        current_ep = str(body.get("currentEndpoint") or "").strip()
        sid = int(live_user["staffId"])
        subs = list_staff_push_subscriptions(sf_mod.DATA_DIR, sid)
        vapid_cfg = get_vapid_config()
        created = create_direct_notification(
            sf_mod.DATA_DIR,
            to_staff_id=sid,
            from_staff_id=sid,
            module="system",
            notif_type="push_test",
            priority="urgent",
            title="🔔 Kiểm tra thông báo PTDTT",
            message="Thiết bị của bạn đã kết nối Web Push thành công. Chạm để mở ứng dụng.",
            push_title="🔔 Kiểm tra thông báo PTDTT",
            push_body="Thiết bị đã sẵn sàng nhận thông báo. Chạm để mở PTDTT Manager.",
            deep_link_tab="dashboard",
            enqueue_push=True,
            bypass_quiet_for_test=True,
        )
        res = dispatch_notification_push_sync(sf_mod.DATA_DIR, created["id"])
        unread, rev = get_staff_unread_and_rev(sf_mod.DATA_DIR, sid, allow_sandbox=bool(live_user.get("isSuperAdmin")))

        raw_status = str(res.get("status") or "")
        http_status = res.get("httpStatus")
        last_error = res.get("lastError")
        dev_results = list(res.get("deviceResults") or [])
        cur_dev_res = None
        if current_ep:
            ep_to_sub_id = {str(s.get("endpoint") or ""): int(s["id"]) for s in subs}
            matched_sid = ep_to_sub_id.get(current_ep)
            if matched_sid is not None:
                found = next((d for d in dev_results if int(d.get("subscriptionId") or 0) == matched_sid), None)
                if found:
                    cur_dev_res = {"matched": True, **found}
            if cur_dev_res is None:
                cur_dev_res = {
                    "matched": False,
                    "ok": False,
                    "statusCode": None,
                    "error": "not_registered_on_server",
                }

        if raw_status == "failed":
            api_status = f"failed:{http_status}" if http_status else "failed:error"
        elif not vapid_cfg["pushAvailable"] or vapid_cfg["disabled"]:
            api_status = "unavailable" if not vapid_cfg["disabled"] else "disabled"
        else:
            api_status = raw_status

        msg = None
        if api_status == "no_sub":
            msg = "Chưa có thiết bị nào đang bật Push cho tài khoản này."
        elif api_status in ("unavailable", "disabled"):
            msg = "Máy chủ chưa sẵn sàng gửi Web Push."

        payload = {
            "ok": True,
            "notifId": created["id"],
            "status": api_status,
            "sentCount": int(res.get("sentCount") or 0),
            "deactivatedCount": int(res.get("deactivatedCount") or 0),
            "httpStatus": http_status,
            "lastError": last_error,
            "deviceResults": dev_results,
            "currentDeviceResult": cur_dev_res,
            "unreadCount": unread,
            "notifRev": rev,
        }
        if msg:
            payload["message"] = msg
        return jsonify(payload)

    @app.route("/api/notifications/broadcast", methods=["POST"])
    def notif_broadcast_stub():
        live_user, _db, err_resp = _auth_live_user(require_pilot=True)
        if err_resp:
            return err_resp
        return jsonify({
            "error": "Tính năng Broadcast nội bộ BCN thuộc Pha 1b (chưa kích hoạt ở Pha 1a Pilot).",
            "errorCode": "BROADCAST_PHA_1B_PENDING",
        }), 501
