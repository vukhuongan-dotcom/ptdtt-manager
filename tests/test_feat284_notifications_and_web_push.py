#!/usr/bin/env python3
"""
Comprehensive Verification Suite for FEAT-284 (Pha 1a Pilot):
- A1: Subscription lifecycle (idle 10m & JWT 8h DO NOT unsubscribe; manual logout DOES; deep link return context across login).
- A2: Idempotent mirror via `legacy_notification_id UNIQUE NOT NULL`; SQLite read_at SSoT; configurable `assistantsResetRecipientStaffIds`.
- A3: Multi-device isolation (manual logout deactivates ONLY current endpoint; sibling device keeps receiving Push).
- A4: Multi-device read sync (`notifRev`, `tag="notif_<id>"` `renotify=False`, SW `CLEAR_READ_NOTIFICATIONS` `.close()`, `setAppBadge`/`clearAppBadge`).
- B1: Zero-PHI strict scan across SQLite text columns, Push payloads, and browser storage; client render-time initials composition.
- B2: Tasks module preservation (`task_assigned` -> accept in Drawer -> `doing` + `task_accepted` notification).
- C1: Persistent push queue startup recovery (<30m requeued, >=30m marked `expired`, 404/410 endpoint auto-deactivated).
- C3/C4/C5: Existing `PATCH /api/robot-assistants` trigger, merged `/api/data/version` (`unreadCount` + `notifRev` for Pilot only), `backup.sh` Git exclusion.
- F8: Exact 6 Pilot staffIds (`1,2,3,6,9,45`) vs non-pilot UI isolation, 403 guards, dynamic env scope change.
- Playwright UI: Desktop 1440x900 & Mobile 390x844 Light + Dark `#0C1022` (0px overflow, >=44px targets, Zero-Teal).
"""

from __future__ import annotations

import base64
import copy
import importlib
import json
import os
import pathlib
import re
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from datetime import datetime, timedelta

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
PILOT_IDS = (1, 2, 3, 6, 9, 45)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _gen_vapid_pair() -> tuple[str, str]:
    priv = ec.generate_private_key(ec.SECP256R1())
    raw_priv = priv.private_numbers().private_value.to_bytes(32, "big")
    raw_pub = priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return (
        base64.urlsafe_b64encode(raw_pub).rstrip(b"=").decode("ascii"),
        base64.urlsafe_b64encode(raw_priv).rstrip(b"=").decode("ascii"),
    )


class TestFeat284NotificationsAndWebPush(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in (
                "PTDTT_DATA_DIR",
                "PTDTT_LOG_DIR",
                "JWT_SECRET",
                "PTDTT_TESTING",
                "PTDTT_NOTIF_PILOT_STAFF_IDS",
                "VAPID_PUBLIC_KEY",
                "VAPID_PRIVATE_KEY",
                "VAPID_SUBJECT",
                "PTDTT_PUSH_DISABLED",
                "PTDTT_DISABLE_LOCAL_AUTOLOGIN",
            )
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat284_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
        cls.data_dir = cls.tmp_root / "data"
        cls.log_dir = cls.tmp_root / "logs"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (cls.data_dir / rel).write_bytes(src.read_bytes())

        pub_key, priv_key = _gen_vapid_pair()
        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = "feat284-notif-webpush-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = "1,2,3,6,9,45"
        os.environ["VAPID_PUBLIC_KEY"] = pub_key
        os.environ["VAPID_PRIVATE_KEY"] = priv_key
        os.environ["VAPID_SUBJECT"] = "mailto:admin@khoaptdtt.info.vn"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"
        os.environ.pop("PTDTT_PUSH_DISABLED", None)

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.neng = importlib.import_module("notification_engine")
        cls.npush = importlib.import_module("notification_push")

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_iso = cls.neng.now_vn_dt().date().isoformat()
        week_key = cls.eng._monday_week_key_of(today_iso)
        cls.db_template = {
            "_version": 20,
            "staff": copy.deepcopy(src_db.get("staff") or []),
            "departedStaff": [],
            "rooms": (copy.deepcopy(src_db.get("rooms") or [])[:4]) or [{"id": 1, "name": "Phòng 705", "floor": "T7", "beds": 6, "doctorIds": [1, 2]}],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [
                {
                    "weekKey": week_key,
                    "positions": {
                        "trucKhoa": {
                            "T2_0": 4, "T3_0": 4, "T4_0": 4, "T5_0": 4, "T6_0": 4, "T7_0": 4, "CN_0": 4
                        }
                    },
                }
            ],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [
                {
                    "id": 9101,
                    "patientName": "NGUYỄN VĂN ANH PHI",
                    "birthYear": 1968,
                    "phone": "0909123456",
                    "diagnosis": "Ung thư đại tràng sigma T3N1M0",
                    "procedure": "Phẫu thuật nội soi Robot cắt đại tràng",
                    "approachType": "robot",
                    "surgeryType": "robot",
                    "date": today_iso,
                    "mainSurgeon": 1,
                    "assistSurgeon1": 6,
                    "operatingRoom": "PM Robot",
                    "robotCaseId": "RBT-261206-99",
                    "caseRevision": 1,
                    "podAssignment": {"wardRoom": "B705"},
                    "isTestSandboxCase": False,
                }
            ],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [],
            "conferences": [],
            "nckhItems": [],
            "tasks": [
                {
                    "id": 501,
                    "title": "Chuẩn bị hồ sơ hội chẩn tuần",
                    "desc": "Kiểm tra kết quả CLS trước giao ban",
                    "category": "admin",
                    "priority": "high",
                    "assigner": 2,
                    "assignee": 6,
                    "status": "todo",
                    "startDate": today_iso,
                    "deadline": today_iso,
                }
            ],
            # Intentionally seed 11 notifications WITHOUT sourceEventId (mirrors real data/db.json)
            "notifications": [
                {
                    "id": idx,
                    "type": "task_assigned" if idx != 1 else "surgery_approved",
                    **({"sourceType": "surgery_approval", "surgeryId": 9101} if idx == 1 else {"taskId": 501}),
                    "fromStaffId": 2,
                    "toStaffId": 6 if idx in (1, 2) else (12 if idx == 3 else 14),
                    "message": (
                        "Ca mổ #9101 (2026-12-06 • P.B705): Đã duyệt mổ"
                        if idx == 1
                        else f"BSCKII. Vũ Khương An giao cho bạn: \"Chuẩn bị hồ sơ #{idx}\""
                    ),
                    "createdAt": cls.neng.now_vn_iso(),
                    "read": False,
                }
                for idx in range(1, 12)
            ],
            "robotCases": [
                {
                    "robotCaseCode": "RBT-261206-99",
                    "patientName": "NGUYỄN VĂN ANH PHI",
                    "birthYear": 1968,
                    "phone": "0909123456",
                    "diagnosis": "Ung thư đại tràng sigma",
                    "wardRoom": "B705",
                    "status": "da_xep_robot",
                    "canonicalSurgeryId": 9101,
                    "activeLinkedSurgeryId": 9101,
                    "isTestSandboxCase": False,
                }
            ],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "tasks": 600, "notifications": 20},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "tasks": 1, "notifications": 1, "robotCases": 1},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(cls.db_template, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat284TestPass2026!")
        cls.users = {
            "nphuu": {"passwordHash": pw_hash, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII.", "role": "BS Trưởng khoa", "staffId": 1, "isAdmin": True, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "vkan": {"passwordHash": pw_hash, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "ntnthuy": {"passwordHash": pw_hash, "name": "Nguyễn Thị Ngọc Thùy", "title": "ThS. ĐD.", "role": "Điều dưỡng trưởng", "staffId": 3, "isAdmin": True, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "vcnguyen": {"passwordHash": pw_hash, "name": "Võ Chí Nguyện", "title": "BSCKII.", "role": "Bác sĩ chính", "staffId": 6, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "thmduc": {"passwordHash": pw_hash, "name": "Trịnh Hoàng Minh Đức", "title": "ThS. BSCKI.", "role": "Bác sĩ chính", "staffId": 9, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "ndluan": {"passwordHash": pw_hash, "name": "Nguyễn Đức Luân", "title": "BSNT", "role": "Bác sĩ học viên", "staffId": 45, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            # Non-pilot users: staffId 12 (BS Minh) & staffId 14
            "pttminh": {"passwordHash": pw_hash, "name": "Phan Tấn Thuận Minh", "title": "ThS. BS.", "role": "Bác sĩ chính", "staffId": 12, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "nonpilot14": {"passwordHash": pw_hash, "name": "Điều Dưỡng Ngoài Pilot", "title": "ĐD.", "role": "Điều dưỡng", "staffId": 14, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
        }
        cls.auth_file = cls.data_dir / "auth.json"
        cls.auth_file.write_text(json.dumps({"users": cls.users}, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(cls.auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True

        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        cls.captured_pushes = []

        def _fake_transport(sub_info, payload_str, vapid_claims, ttl, urgency):
            ep = sub_info["endpoint"]
            cls.captured_pushes.append({
                "endpoint": ep,
                "payload": json.loads(payload_str),
                "payloadStr": payload_str,
                "ttl": ttl,
                "urgency": urgency,
            })
            if "gone-410" in ep:
                return (False, 410, "Gone")
            return (True, 201, "Created")

        cls.npush.set_push_transport_override(_fake_transport)

        port = _find_free_port()
        cls.srv = make_server("127.0.0.1", port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{port}"
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.npush.set_push_transport_override(None)
        try:
            cls.browser.close()
        except Exception:
            pass
        try:
            cls.pw.stop()
        except Exception:
            pass
        try:
            cls.srv.shutdown()
        except Exception:
            pass
        cls.tmp_root_obj.cleanup()
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val

    def setUp(self) -> None:
        self.__class__.captured_pushes.clear()
        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = "1,2,3,6,9,45"
        os.environ.pop("PTDTT_PUSH_DISABLED", None)
        self.sf._login_attempts.clear()
        self.data_file.write_text(json.dumps(self.db_template, ensure_ascii=False, indent=2), encoding="utf-8")
        # Reset SQLite file cleanly per test
        sqlite_path = self.data_dir / "notifications.sqlite3"
        for p in (sqlite_path, pathlib.Path(str(sqlite_path) + "-wal"), pathlib.Path(str(sqlite_path) + "-shm")):
            if p.exists():
                p.unlink()
        self.neng._INITIALIZED_PATHS.discard(str(sqlite_path))
        self.neng.ensure_notif_db(str(self.data_dir))
        self.client = self.sf.app.test_client()

    def _login_api(self, username: str) -> tuple[str, dict]:
        res = self.client.post("/api/auth/login", json={"username": username, "password": "Feat284TestPass2026!"})
        self.assertEqual(res.status_code, 200, res.get_json())
        body = res.get_json()
        return body["token"], body

    def _hdr(self, token: str) -> dict:
        return {"Authorization": f"Bearer {token}", "X-Client-Build": "2612062100"}

    def _subscribe_api(self, token: str, endpoint: str, platform: str = "desktop", label: str = "Laptop"):
        return self.client.post(
            "/api/notifications/push/subscribe",
            headers=self._hdr(token),
            json={
                "subscription": {
                    "endpoint": endpoint,
                    "keys": {"p256dh": "BTestP256dhKeyValue1234567890", "auth": "TestAuthKey123"},
                },
                "platform": platform,
                "userAgentLabel": label,
            },
        )

    def test_01_a2_idempotent_mirror_ssot_and_configurable_robot_reset(self) -> None:
        """A2: Re-mirroring legacy records (missing sourceEventId) creates 0 duplicates; SQLite read_at is SSoT; notify_robot_assistants_cleared reads config."""
        db = self.sf.load_data()
        r1 = self.neng.mirror_legacy_notifications_to_store(str(self.data_dir), db, enqueue_push=False)
        self.assertEqual(len(r1["insertedIds"]), 11)

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            cnt1 = conn.execute("SELECT COUNT(*) FROM notifications").fetchone()[0]
        self.assertEqual(cnt1, 11)

        # Mark notif for staff 6 as read in SQLite (SSoT), while db.json still has read=False
        tok6, _ = self._login_api("vcnguyen")
        feed = self.client.get("/api/notifications/v2/feed", headers=self._hdr(tok6)).get_json()
        first_id = feed["items"][0]["id"]
        mr = self.client.post("/api/notifications/v2/mark-read", headers=self._hdr(tok6), json={"ids": [first_id]})
        self.assertEqual(mr.status_code, 200)

        # Re-mirror same db again (plus repeat): count stays 11 AND SQLite read_at stays intact!
        r2 = self.neng.mirror_legacy_notifications_to_store(str(self.data_dir), db, enqueue_push=False)
        self.assertEqual(r2["insertedIds"], [])
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            cnt2 = conn.execute("SELECT COUNT(*) FROM notifications").fetchone()[0]
            read_at = conn.execute("SELECT read_at FROM notifications WHERE id = ?", (first_id,)).fetchone()[0]
        self.assertEqual(cnt2, 11)
        self.assertIsNotNone(read_at, "SQLite read_at SSoT must never be overwritten by legacy db.json mirror")

        # Configurable assistantsResetRecipientStaffIds (A2)
        db_cfg = copy.deepcopy(db)
        db_cfg["robotConfig"] = {"assistantsResetRecipientStaffIds": [2, 6]}
        self.eng.notify_robot_assistants_cleared(
            db_cfg, old_date="2026-12-07", new_date="2026-12-09", robot_code="RBT-261206-99", surgery_id=9101
        )
        reset_notifs = [n for n in db_cfg["notifications"] if n.get("type") == "robot_assistants_reset"]
        self.assertEqual(sorted(n["toStaffId"] for n in reset_notifs), [2, 6])

    def test_02_f8_pilot_6_accounts_gate_and_c4_merged_version_heartbeat(self) -> None:
        """F8 & C4: 6 pilot accounts get new APIs + merged /api/data/version; non-pilot gets 403 and no Push; empty env disables all."""
        # Anonymous /api/data/version leaks zero notification metadata
        anon_v = self.client.get("/api/data/version").get_json()
        self.assertEqual(set(anon_v.keys()), {"version"})

        # Check all 6 pilot accounts (`1,2,3,6,9,45`) vs non-pilot (`12,14`)
        for uname in ("nphuu", "vkan", "ntnthuy", "vcnguyen", "thmduc", "ndluan"):
            tok, login_body = self._login_api(uname)
            self.assertTrue(login_body["user"]["notifPilot"], f"{uname} should have notifPilot=True")
            me = self.client.get("/api/auth/me", headers=self._hdr(tok)).get_json()
            self.assertTrue(me["notifPilot"])
            ver = self.client.get("/api/data/version", headers=self._hdr(tok)).get_json()
            self.assertIn("unreadCount", ver)
            self.assertIn("notifRev", ver)

        for non_u in ("pttminh", "nonpilot14"):
            tok_np, login_np = self._login_api(non_u)
            self.assertFalse(login_np["user"]["notifPilot"])
            ver_np = self.client.get("/api/data/version", headers=self._hdr(tok_np)).get_json()
            self.assertEqual(set(ver_np.keys()), {"version"})
            self.assertEqual(self.client.get("/api/notifications/v2/feed", headers=self._hdr(tok_np)).status_code, 403)
            self.assertEqual(self._subscribe_api(tok_np, f"https://push.example/{non_u}").status_code, 403)
            self.assertEqual(self.client.post("/api/notifications/push/test", headers=self._hdr(tok_np), json={}).status_code, 403)
            self.assertEqual(self.client.post("/api/notifications/broadcast", headers=self._hdr(tok_np), json={}).status_code, 403)

        # Changing PTDTT_NOTIF_PILOT_STAFF_IDS dynamically changes gate
        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = ""
        tok6, _ = self._login_api("vcnguyen")
        self.assertEqual(self.client.get("/api/notifications/v2/feed", headers=self._hdr(tok6)).status_code, 403)

        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = "12"
        tok12, _ = self._login_api("pttminh")
        self.assertEqual(self.client.get("/api/notifications/v2/feed", headers=self._hdr(tok12)).status_code, 200)

    def test_03_a3_multi_device_per_device_unsubscribe_and_410_cleanup(self) -> None:
        """A3 & A1c: Single pilot user registers laptop + mobile -> manual logout on laptop leaves mobile active (and vice-versa); 410 Gone auto-deactivates."""
        tok6, _ = self._login_api("vcnguyen")
        self.assertEqual(self._subscribe_api(tok6, "https://push.example/vkan-laptop-6", "desktop", "Laptop Khoa").status_code, 200)
        self.assertEqual(self._subscribe_api(tok6, "https://push.example/vkan-iphone-6", "ios_pwa", "iPhone PWA").status_code, 200)
        self.assertEqual(self._subscribe_api(tok6, "https://push.example/gone-410-device", "android", "Old Android").status_code, 200)

        # Unsubscribe ONLY laptop endpoint -> mobile still receives Push
        unsub = self.client.delete(
            "/api/notifications/push/subscription",
            headers=self._hdr(tok6),
            json={"endpoint": "https://push.example/vkan-laptop-6"},
        )
        self.assertEqual(unsub.status_code, 200)
        self.assertEqual(unsub.get_json()["deactivated"], 1)

        self.captured_pushes.clear()
        res_t1 = self.client.post("/api/notifications/push/test", headers=self._hdr(tok6), json={})
        self.assertEqual(res_t1.status_code, 200)
        self.assertEqual(res_t1.get_json()["sentCount"], 1)
        self.assertEqual(res_t1.get_json()["deactivatedCount"], 1)
        sent_eps = [p["endpoint"] for p in self.captured_pushes]
        self.assertIn("https://push.example/vkan-iphone-6", sent_eps)
        self.assertNotIn("https://push.example/vkan-laptop-6", sent_eps)

        # Verify gone-410 was auto-deactivated, only iPhone remains active
        subs_left = self.client.get("/api/notifications/push/subscriptions", headers=self._hdr(tok6)).get_json()["subscriptions"]
        self.assertEqual([s["endpoint"] for s in subs_left], ["https://push.example/vkan-iphone-6"])

        # Re-register laptop, unsubscribe mobile instead -> laptop still receives!
        self.assertEqual(self._subscribe_api(tok6, "https://push.example/vkan-laptop-6", "desktop", "Laptop Khoa").status_code, 200)
        self.assertEqual(
            self.client.delete("/api/notifications/push/subscription", headers=self._hdr(tok6), json={"endpoint": "https://push.example/vkan-iphone-6"}).status_code,
            200,
        )
        self.captured_pushes.clear()
        res_t2 = self.client.post("/api/notifications/push/test", headers=self._hdr(tok6), json={})
        self.assertEqual(res_t2.get_json()["sentCount"], 1)
        self.assertEqual([p["endpoint"] for p in self.captured_pushes], ["https://push.example/vkan-laptop-6"])

    def test_04_c1_startup_recovery_and_c3_existing_robot_assistants_hook(self) -> None:
        """C1 & C3 & B1 Zero-PHI: Pending <30m requeued, >=30m expired on restart; existing PATCH /api/robot-assistants emits Zero-PHI Pilot Push."""
        tok6, _ = self._login_api("vcnguyen")
        self._subscribe_api(tok6, "https://push.example/rec-dev-6", "android", "Android 15")

        now = self.neng.now_vn_dt()
        recent = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=6,
            module="robot",
            notif_type="robot_test_recent",
            priority="urgent",
            title="Tin vừa tạo",
            message="Kiểm tra gửi bù <30p",
            bypass_quiet_for_test=True,
            now_dt=now - timedelta(minutes=5),
        )
        stale = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=6,
            module="robot",
            notif_type="robot_test_stale",
            priority="urgent",
            title="Tin cũ",
            message="Kiểm tra hết hạn >=30p",
            bypass_quiet_for_test=True,
            now_dt=now - timedelta(minutes=45),
        )

        self.captured_pushes.clear()
        rec_res = self.npush.recover_pending_pushes_on_startup(str(self.data_dir), now_dt=now, enqueue=True)
        self.npush.wait_for_push_idle(5.0)
        self.assertIn(recent["id"], rec_res["requeued"])
        self.assertIn(stale["id"], rec_res["expired"])

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            st_recent = conn.execute("SELECT push_status FROM notifications WHERE id = ?", (recent["id"],)).fetchone()[0]
            st_stale = conn.execute("SELECT push_status FROM notifications WHERE id = ?", (stale["id"],)).fetchone()[0]
        self.assertEqual(st_recent, "sent")
        self.assertEqual(st_stale, "expired")

        # C3: Existing PATCH /api/robot-assistants by BS Minh (staffId 12) notifies Phụ 1 (staffId 9 -> Pilot) & Phụ 2 (staffId 8 -> Non-Pilot doctor)
        tok12, _ = self._login_api("pttminh")
        self.captured_pushes.clear()
        patch_res = self.client.patch(
            "/api/robot-assistants",
            headers=self._hdr(tok12),
            json={"surgeryId": 9101, "robotCaseCode": "RBT-261206-99", "assistSurgeon1": 9, "assistSurgeon2": 8, "expectedCaseRevision": 1},
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.get_json())
        self.npush.wait_for_push_idle(5.0)
        # Pilot staff 9 got notification in SQLite & non-pilot doctor 8 skipped push
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute("SELECT * FROM notifications WHERE notif_type = 'robot_assistants_assigned'").fetchall()
            all_text_rows = conn.execute("SELECT title, message, push_title, push_body FROM notifications").fetchall()
        self.assertTrue(any(r["to_staff_id"] == 9 for r in rows))
        s8 = [r for r in rows if r["to_staff_id"] == 8]
        self.assertTrue(s8 and s8[0]["push_status"] == "skipped_non_pilot")

        # B1 Forensic Zero-PHI check across EVERY text row in SQLite and EVERY captured Push payload
        forbidden = ["NGUYỄN VĂN ANH PHI", "N.V.A.P", "1968", "0909123456", "Ung thư đại tràng sigma"]
        for r in all_text_rows:
            blob = " | ".join(str(r[k] or "") for k in ("title", "message", "push_title", "push_body"))
            for bad in forbidden:
                self.assertNotIn(bad, blob, f"PHI leak detected in SQLite: {bad} in {blob}")
        for p in self.captured_pushes:
            self.assertRegex(p["payload"]["tag"], r"^(notif_|dedup_)")
            self.assertFalse(p["payload"]["renotify"])
            for bad in forbidden:
                self.assertNotIn(bad, p["payloadStr"], f"PHI leak detected in Push: {bad}")

    def test_05_c5_backup_sh_excludes_sqlite_from_git_and_includes_snapshot_in_tar(self) -> None:
        """C5: scripts/backup.sh excludes notifications.sqlite3* from Git backup worktree while snapping via sqlite3 .backup() into tar.gz."""
        bsh = (REPO_ROOT / "scripts" / "backup.sh").read_text(encoding="utf-8")
        self.assertIn("sqlite3.connect", bsh)
        self.assertIn("sconn.backup(dconn)", bsh)
        self.assertIn("notifications.sqlite3*", bsh)
        # Verify notifications.sqlite3* is skipped before copying to BACKUP_WORKTREE/data/
        idx_git = bsh.index('mkdir -p "$BACKUP_WORKTREE/data"')
        self.assertIn("notifications.sqlite3*", bsh[idx_git:idx_git + 450])

    def test_06_playwright_a1_a3_a4_b1_b2_f8_desktop_and_mobile_light_dark(self) -> None:
        """
        Full E2E Playwright Verification:
        - F8: Non-pilot (pttminh) sees legacy #notif-panel dropdown & zero Pilot UI; Pilot (vkan/vcnguyen) sees new Drawer/Bottom Sheet.
        - B1: Render-time client composition shows `N.V.A.P (1968)` in DOM with 0% PHI cached in localStorage/sessionStorage.
        - B2: Task workflow end-to-end inside Drawer (accept -> status=doing & task_accepted notification).
        - A1: Idle 10m logout does NOT call unsubscribe; manual Logout button DOES call DELETE with ONLY current endpoint & clears deep-link properly; tapping Push deep-link when logged out restores destination after login.
        - A4: Multi-device read sync + AppBadge + notification `.close()` trigger in SW message.
        - Desktop 1440x900 & Mobile 390x844 Light + Dark `#0C1022`: 0px horizontal overflow, >=44px mobile touch targets, Zero-Teal.
        """
        # 1) Desktop 1440x900 — Non-Pilot (`pttminh`) stays on legacy #notif-panel
        ctx_np = self.browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
        ctx_np.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
        ctx_np.add_init_script("(() => { localStorage.setItem('ptdtt_disable_tutorials', '1'); localStorage.setItem('ptdtt_onboarding_done', 'true'); localStorage.setItem('ptdtt_icon_guide_seen', '1'); })();")
        page_np = ctx_np.new_page()
        page_np.goto(self.base_url, wait_until="domcontentloaded")
        page_np.wait_for_selector("#login-username", timeout=8000)
        page_np.fill("#login-username", "pttminh")
        page_np.fill("#login-password", "Feat284TestPass2026!")
        page_np.click("button.login-btn")
        page_np.wait_for_selector("#notif-bell-desktop", timeout=10000)
        page_np.click("#notif-bell-desktop")
        page_np.wait_for_selector("#notif-panel", timeout=5000)
        self.assertEqual(page_np.locator("#notif-drawer").count(), 0)
        self.assertEqual(page_np.locator("#notif-pilot-onboarding").count(), 0)
        ctx_np.close()

        # 2) Desktop 1440x900 — Pilot (`vcnguyen`, staffId=6) tests Drawer, B1 PHI compose, B2 Task Accept, A1 Idle vs Logout, A4 Badge/SW close
        ctx_p = self.browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
        ctx_p.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
        page_p = ctx_p.new_page()
        page_p.add_init_script(
            """(() => {
                localStorage.setItem('ptdtt_disable_tutorials', '1');
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_icon_guide_seen', '1');
                window.__badgeCalls = [];
                window.__swClearCalls = [];
                try {
                    navigator.setAppBadge = (n) => { window.__badgeCalls.push(['set', n]); return Promise.resolve(); };
                    navigator.clearAppBadge = () => { window.__badgeCalls.push(['clear', 0]); return Promise.resolve(); };
                } catch (_) {}
            })();"""
        )
        page_p.goto(self.base_url, wait_until="domcontentloaded")
        page_p.wait_for_selector("#login-username", timeout=8000)
        page_p.fill("#login-username", "vcnguyen")
        page_p.fill("#login-password", "Feat284TestPass2026!")
        page_p.click("button.login-btn")
        page_p.wait_for_selector("#notif-bell-desktop", timeout=10000)

        # Wait until pilot hydration completes & test onboarding banner (with Notification.permission='default')
        page_p.wait_for_function("() => typeof Notifications !== 'undefined' && Notifications._pilotHydrated === true", timeout=8000)
        page_p.evaluate("""() => {
            try { Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'default' }); } catch (_) {}
            Notifications.maybeRenderOnboardingBanner();
        }""")
        page_p.wait_for_selector("#notif-pilot-onboarding", timeout=5000)
        page_p.evaluate("""() => {
            const orig = Notifications._syncSwClearRead.bind(Notifications);
            Notifications._syncSwClearRead = (rids, rlids, unread) => {
                window.__swClearCalls.push({ rids, rlids, unread });
                return orig(rids, rlids, unread);
            };
        }""")
        page_p.click("#notif-bell-desktop")
        page_p.wait_for_selector("#notif-drawer", timeout=5000)

        # B1: Surgery #9101 renders composed initials `N.V.A.P (1968)` in DOM ONLY, 0% in localStorage/sessionStorage
        drawer_txt = page_p.locator("#notif-drawer").inner_text()
        self.assertIn("N.V.A.P (1968)", drawer_txt)
        storage_dump = page_p.evaluate("() => JSON.stringify(localStorage) + ' ' + JSON.stringify(sessionStorage)")
        self.assertNotIn("N.V.A.P", storage_dump)

        # B2: Accept unread task notification #501 directly inside Drawer -> task becomes doing & assigner (vkan=2) gets task_accepted
        accept_btn = page_p.locator(".notif-task-accept-btn").first
        self.assertGreaterEqual(accept_btn.count(), 1)
        accept_btn.click()
        page_p.wait_for_timeout(600)
        task_status = page_p.evaluate("() => (Store.getById('tasks', 501) || {}).status")
        self.assertEqual(task_status, "doing")
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            acc_rows = conn.execute("SELECT to_staff_id, module, notif_type FROM notifications WHERE notif_type = 'task_accepted'").fetchall()
        self.assertIn((2, "task", "task_accepted"), acc_rows)

        # A4: App badge & CLEAR_READ_NOTIFICATIONS updated when marking read
        badge_calls = page_p.evaluate("() => window.__badgeCalls")
        sw_clear_calls = page_p.evaluate("() => window.__swClearCalls")
        self.assertTrue(len(badge_calls) >= 1)
        self.assertTrue(len(sw_clear_calls) >= 1)

        # A1 Idle logout MUST NOT call DELETE /api/notifications/push/subscription; manual Logout MUST
        delete_requests = []
        page_p.on("request", lambda req: delete_requests.append((req.method, req.url, req.post_data)) if "/api/notifications/push/subscription" in req.url and req.method == "DELETE" else None)

        # Simulate active endpoint registered on this browser
        tok6, _ = self._login_api("vcnguyen")
        self._subscribe_api(tok6, "https://push.example/playwright-desktop-6", "desktop", "PW Laptop")
        self._subscribe_api(tok6, "https://push.example/playwright-mobile-6", "ios_pwa", "PW iPhone")
        page_p.evaluate("() => { Notifications._currentEndpoint = 'https://push.example/playwright-desktop-6'; localStorage.setItem('ptdtt_lastActivity', String(Date.now() - 16 * 60 * 1000)); App._checkIdle(); }")
        page_p.wait_for_selector("button.login-btn", timeout=5000)
        self.assertEqual(len(delete_requests), 0, "Idle auto-logout MUST NOT delete push subscription!")

        # Log back in & click REAL Logout button -> MUST send DELETE ONLY for playwright-desktop-6
        page_p.fill("#login-username", "vcnguyen")
        page_p.fill("#login-password", "Feat284TestPass2026!")
        page_p.click("button.login-btn")
        page_p.wait_for_selector("#user-info-toggle", timeout=10000)
        page_p.evaluate("() => { Notifications._currentEndpoint = 'https://push.example/playwright-desktop-6'; }")
        page_p.click("#user-info-toggle")
        page_p.wait_for_selector("#logout-btn.show", timeout=5000)
        page_p.click("#logout-btn")
        page_p.wait_for_selector("button.login-btn", timeout=6000)
        page_p.wait_for_timeout(300)
        self.assertEqual(len(delete_requests), 1)
        self.assertIn("playwright-desktop-6", delete_requests[0][2] or "")

        # Verify mobile subscription stayed active (`A3`)!
        subs_after = self.client.get("/api/notifications/push/subscriptions", headers=self._hdr(tok6)).get_json()["subscriptions"]
        self.assertEqual([s["endpoint"] for s in subs_after], ["https://push.example/playwright-mobile-6"])
        ctx_p.close()

        # 3) A1 Deep Link when logged out: cold open /?notif_id=<id>&notif_tab=robot-schedule -> login -> opens Robot tab!
        dl_created = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            module="robot",
            notif_type="robot_consult_scheduled",
            priority="important",
            title="Hội chẩn Robot",
            message="Ca RBT-261206-99 đã xếp lịch hội chẩn",
            deep_link_tab="robot-schedule",
            robot_case_code="RBT-261206-99",
            enqueue_push=False,
        )
        ctx_dl = self.browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
        ctx_dl.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
        page_dl = ctx_dl.new_page()
        page_dl.add_init_script("(() => { localStorage.setItem('ptdtt_disable_tutorials', '1'); localStorage.setItem('ptdtt_onboarding_done', 'true'); localStorage.setItem('ptdtt_icon_guide_seen', '1'); })();")
        page_dl.goto(f"{self.base_url}/?notif_id={dl_created['id']}&notif_tab=robot-schedule", wait_until="domcontentloaded")
        page_dl.wait_for_selector("button.login-btn", timeout=6000)
        page_dl.fill("#login-username", "vkan")
        page_dl.fill("#login-password", "Feat284TestPass2026!")
        page_dl.click("button.login-btn")
        page_dl.wait_for_selector("#notif-bell-desktop", timeout=10000)
        page_dl.wait_for_function("() => typeof App !== 'undefined' && App.currentPage === 'robot-schedule'", timeout=8000)
        self.assertNotIn("notif_id=", page_dl.url)
        ctx_dl.close()

        # 4) Mobile 390x844 Light & Dark #0C1022 UX Audit (0px overflow, >=44px targets, Zero-Teal)
        for theme in ("light", "dark"):
            ctx_m = self.browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
            ctx_m.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
            page_m = ctx_m.new_page()
            page_m.add_init_script(f"(() => {{ localStorage.setItem('ptdtt_disable_tutorials', '1'); localStorage.setItem('ptdtt_onboarding_done', 'true'); localStorage.setItem('ptdtt_icon_guide_seen', '1'); localStorage.setItem('ptdtt_theme', '{theme}'); }})();")
            page_m.goto(self.base_url, wait_until="domcontentloaded")
            page_m.wait_for_selector("#login-username", timeout=8000)
            page_m.fill("#login-username", "vkan")
            page_m.fill("#login-password", "Feat284TestPass2026!")
            page_m.click("button.login-btn")
            page_m.wait_for_selector("#notif-bell-mobile", timeout=10000)
            page_m.wait_for_function("() => typeof Notifications !== 'undefined' && Notifications._pilotHydrated === true", timeout=8000)
            page_m.click("#notif-bell-mobile")
            page_m.wait_for_selector("#notif-drawer", timeout=5000)
            page_m.click(".notif-drawer-actions .notif-icon-btn")
            page_m.wait_for_selector(".notif-settings-body", timeout=5000)

            audit = page_m.evaluate(
                """() => {
                    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
                    const drawer = document.getElementById('notif-drawer');
                    const drRect = drawer.getBoundingClientRect();
                    const btns = Array.from(drawer.querySelectorAll('button')).filter(b => b.offsetParent !== null);
                    const smallBtns = btns.map(b => {
                        const r = b.getBoundingClientRect();
                        return { txt: b.innerText.trim().slice(0, 20), w: Math.round(r.width), h: Math.round(r.height) };
                    }).filter(x => x.h < 44 || x.w < 44);
                    const drawerBg = getComputedStyle(drawer).backgroundColor;
                    const hasTeal = Array.from(drawer.querySelectorAll('*')).some(el => {
                        const cs = getComputedStyle(el);
                        return [cs.backgroundColor, cs.color, cs.borderColor].some(c => c.includes('13, 148, 136') || c.includes('20, 184, 166'));
                    });
                    return { docOverflow, drRightOverflow: drRect.right - window.innerWidth, smallBtns, drawerBg, hasTeal, theme: document.documentElement.getAttribute('data-theme') };
                }"""
            )
            self.assertLessEqual(audit["docOverflow"], 0, f"{theme} horizontal overflow: {audit}")
            self.assertLessEqual(audit["drRightOverflow"], 0, f"{theme} drawer right overflow: {audit}")
            self.assertEqual(audit["smallBtns"], [], f"{theme} touch targets <44px: {audit}")
            self.assertFalse(audit["hasTeal"], f"{theme} contains banned Teal color")
            if theme == "dark":
                self.assertEqual(audit["drawerBg"], "rgb(12, 16, 34)")
            ctx_m.close()


if __name__ == "__main__":
    unittest.main()
