#!/usr/bin/env python3
"""
Verification Suite for BUG-299 (Pilot FEAT-284 iOS PWA Lockscreen Push, Diagnostics, SW Auto-Activate,
Mobile Bell 320-430px & In-App Alert Audio).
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
import sys
import tempfile
import threading
import unittest
from datetime import timedelta
from http.server import ThreadingHTTPServer

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tests.test_feat253_first_load_perf import (  # noqa: E402
    _TestSiteState,
    _find_free_port as _find_free_sw_port,
    _make_handler,
    _wait_async,
)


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


class TestBug299IosPushLockscreenAndMobileBell(unittest.TestCase):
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
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug299_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
        cls.data_dir = cls.tmp_root / "data"
        cls.log_dir = cls.tmp_root / "logs"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (cls.data_dir / rel).write_bytes(src.read_bytes())

        cls.pub_key, cls.priv_key = _gen_vapid_pair()
        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = "bug299-ios-push-mobile-bell-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = "1,2,3,6,9,45"
        os.environ["VAPID_PUBLIC_KEY"] = cls.pub_key
        os.environ["VAPID_PRIVATE_KEY"] = cls.priv_key
        os.environ["VAPID_SUBJECT"] = "mailto:admin@khoaptdtt.info.vn"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"
        os.environ.pop("PTDTT_PUSH_DISABLED", None)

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
        cls.db_template = {
            "_version": 20,
            "staff": copy.deepcopy(src_db.get("staff") or [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII.", "role": "BS Trưởng khoa", "color": "#1D2357", "status": "active"},
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "color": "#1D2357", "status": "active"},
                {"id": 3, "name": "Nguyễn Thị Ngọc Thùy", "title": "ThS. ĐD.", "role": "Điều dưỡng trưởng", "color": "#1878B4", "status": "active"},
                {"id": 6, "name": "Võ Chí Nguyện", "title": "BSCKII.", "role": "Bác sĩ chính", "color": "#1878B4", "status": "active"},
            ]),
            "departedStaff": [],
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": {},
            "shcmSchedule": [],
            "plans": [{"id": 1, "title": "SHCM Demo", "date": today_iso}],
            "surgeries": [],
            "surgeriesTrash": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [],
            "robotCases": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "tasks": 600, "notifications": 20},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "tasks": 1, "notifications": 1, "robotCases": 1},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(cls.db_template, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Bug299TestPass2026!")
        cls.users = {
            "vkan": {"passwordHash": pw_hash, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "vcnguyen": {"passwordHash": pw_hash, "name": "Võ Chí Nguyện", "title": "BSCKII.", "role": "Bác sĩ chính", "staffId": 6, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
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

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

        cls.server_port = _find_free_port()
        cls.httpd = make_server("127.0.0.1", cls.server_port, cls.sf.app, threaded=True)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.base_url = f"http://127.0.0.1:{cls.server_port}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.npush.set_push_transport_override(None)
        for fn in (cls.httpd.shutdown, cls.httpd.server_close):
            try:
                fn()
            except Exception:
                pass
        for b in cls.browsers.values():
            try:
                b.close()
            except Exception:
                pass
        try:
            cls.pw.stop()
        except Exception:
            pass
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_root_obj.cleanup()

    def setUp(self) -> None:
        self.client = self.sf.app.test_client()
        self.npush.set_push_transport_override(None)
        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = "1,2,3,6,9,45"
        os.environ["VAPID_PUBLIC_KEY"] = self.pub_key
        os.environ["VAPID_PRIVATE_KEY"] = self.priv_key
        os.environ.pop("PTDTT_PUSH_DISABLED", None)

        self.data_file.write_text(json.dumps(self.db_template, ensure_ascii=False, indent=2), encoding="utf-8")
        self.auth_file.write_text(json.dumps({"users": self.users}, ensure_ascii=False, indent=2), encoding="utf-8")
        self.sf._login_attempts.clear()

        self.neng._INITIALIZED_PATHS.clear()
        sqlite_p = pathlib.Path(self.neng.get_sqlite_path(str(self.data_dir)))
        for suffix in ("", "-wal", "-shm"):
            p = pathlib.Path(str(sqlite_p) + suffix)
            if p.exists():
                p.unlink()
        self.neng.ensure_notif_db(str(self.data_dir))

    def _login_api(self, username: str) -> tuple[str, dict]:
        resp = self.client.post("/api/auth/login", json={"username": username, "password": "Bug299TestPass2026!"})
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        body = resp.get_json()
        return body["token"], body

    def _hdr(self, token: str) -> dict:
        return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

    def test_01_sqlite_migration_push_last_error_and_inapp_sound_pref(self) -> None:
        # 1. Verify additive migration on a legacy pre-BUG299 database preserves existing data
        legacy_dir = self.tmp_root / "legacy_sqlite_migration"
        legacy_dir.mkdir(parents=True, exist_ok=True)
        legacy_db = pathlib.Path(self.neng.get_sqlite_path(str(legacy_dir)))
        if legacy_db.exists():
            legacy_db.unlink()
        with sqlite3.connect(legacy_db) as conn:
            conn.executescript(
                """
                CREATE TABLE notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    to_staff_id INTEGER NOT NULL,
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
                    is_test_sandbox INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    read_at TEXT,
                    deleted_at TEXT
                );
                CREATE TABLE push_subscriptions (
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
                    active INTEGER NOT NULL DEFAULT 1
                );
                CREATE TABLE notification_prefs (
                    staff_id INTEGER PRIMARY KEY,
                    push_enabled INTEGER NOT NULL DEFAULT 1,
                    quiet_enabled INTEGER NOT NULL DEFAULT 1,
                    quiet_start TEXT NOT NULL DEFAULT '22:00',
                    quiet_end TEXT NOT NULL DEFAULT '06:30',
                    modules_json TEXT NOT NULL DEFAULT '{}',
                    updated_at TEXT NOT NULL
                );
                INSERT INTO notification_prefs (staff_id, push_enabled, quiet_enabled, quiet_start, quiet_end, modules_json, updated_at)
                VALUES (2, 1, 1, '22:00', '06:30', '{}', '2026-12-06T00:00:00+07:00');
                """
            )
            conn.commit()

        self.neng._INITIALIZED_PATHS.discard(str(legacy_db))
        self.neng.ensure_notif_db(str(legacy_dir))
        with sqlite3.connect(legacy_db) as conn:
            n_cols = {r[1] for r in conn.execute("PRAGMA table_info(notifications)").fetchall()}
            s_cols = {r[1] for r in conn.execute("PRAGMA table_info(push_subscriptions)").fetchall()}
            p_cols = {r[1] for r in conn.execute("PRAGMA table_info(notification_prefs)").fetchall()}
        self.assertIn("push_last_error", n_cols)
        self.assertIn("last_error", s_cols)
        self.assertIn("in_app_sound_enabled", p_cols)
        prefs_migrated = self.neng.get_notification_prefs(str(legacy_dir), 2)
        self.assertTrue(prefs_migrated["inAppSoundEnabled"])

        # 2. Verify inAppSoundEnabled defaults True, toggles False per-user without affecting sibling user
        tok2, _ = self._login_api("vkan")
        tok6, _ = self._login_api("vcnguyen")
        p2 = self.client.get("/api/notifications/prefs", headers=self._hdr(tok2)).get_json()["prefs"]
        p6 = self.client.get("/api/notifications/prefs", headers=self._hdr(tok6)).get_json()["prefs"]
        self.assertTrue(p2["inAppSoundEnabled"])
        self.assertTrue(p6["inAppSoundEnabled"])

        upd = self.client.put("/api/notifications/prefs", headers=self._hdr(tok2), json={"inAppSoundEnabled": False})
        self.assertEqual(upd.status_code, 200)
        self.assertFalse(upd.get_json()["prefs"]["inAppSoundEnabled"])
        self.assertTrue(self.client.get("/api/notifications/prefs", headers=self._hdr(tok6)).get_json()["prefs"]["inAppSoundEnabled"])

        # 3. Verify push_last_error & push_subscriptions.last_error sanitization (403, 410, timeout, Zero-PHI)
        self.neng.upsert_push_subscription(
            str(self.data_dir),
            staff_id=2,
            username="vkan",
            endpoint="https://web.push.apple.com/QTEST_BUG299_403",
            p256dh="k1",
            auth_key="a1",
            user_agent_label="iPhone/iPad PWA",
            platform="ios_pwa",
        )
        self.neng.upsert_push_subscription(
            str(self.data_dir),
            staff_id=2,
            username="vkan",
            endpoint="https://fcm.googleapis.com/fcm/send/QTEST_BUG299_410",
            p256dh="k2",
            auth_key="a2",
            user_agent_label="Android PWA",
            platform="android",
        )

        def _err_transport(sub_info, payload_str, vapid_claims, ttl, urgency):
            if "apple.com" in sub_info["endpoint"]:
                return False, 403, '{"reason":"BadJwtToken"} https://web.push.apple.com/secret-token N.V.A (1968)'
            if "googleapis.com" in sub_info["endpoint"]:
                return False, 410, "ExpiredSubscription"
            return False, None, "Read timed out"

        self.npush.set_push_transport_override(_err_transport)
        created = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            from_staff_id=6,
            module="approval",
            notif_type="surgery_approved",
            priority="urgent",
            title="Test error capture",
            message="Ca #1 đã duyệt",
            enqueue_push=True,
        )
        res = self.npush.dispatch_notification_push_sync(str(self.data_dir), created["id"])
        self.assertEqual(res["status"], "failed")
        self.assertEqual(res["httpStatus"], 410)  # sorted by sub id DESC -> android first
        self.assertIn("BadJwtToken", res["lastError"])
        self.assertNotIn("secret-token", res["lastError"])
        self.assertNotIn("N.V.A", res["lastError"])

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            conn.row_factory = sqlite3.Row
            nrow = conn.execute("SELECT push_status, push_last_error FROM notifications WHERE id = ?", (created["id"],)).fetchone()
            srows = conn.execute("SELECT platform, active, fail_count, last_error FROM push_subscriptions ORDER BY id ASC").fetchall()
        self.assertEqual(nrow["push_status"], "failed")
        self.assertIn("403", nrow["push_last_error"])
        self.assertIn("410", nrow["push_last_error"])
        apple_sub = [r for r in srows if r["platform"] == "ios_pwa"][0]
        android_sub = [r for r in srows if r["platform"] == "android"][0]
        self.assertEqual(apple_sub["active"], 1)
        self.assertEqual(apple_sub["fail_count"], 1)
        self.assertEqual(apple_sub["last_error"], "HTTP 403: BadJwtToken")
        self.assertEqual(android_sub["active"], 0)
        self.assertEqual(android_sub["last_error"], "HTTP 410: ExpiredSubscription")

    def test_02_push_test_endpoint_all_4_statuses_and_current_device(self) -> None:
        tok2, _ = self._login_api("vkan")

        # 0. Verify /sounds/notif-alert.wav is served with HTTP 200 and uses the new Lyria 4 Sample A asset (>30KB RIFF WAV)
        wav_resp = self.client.get("/sounds/notif-alert.wav")
        self.assertEqual(wav_resp.status_code, 200)
        self.assertTrue(wav_resp.data.startswith(b"RIFF"))
        self.assertGreater(len(wav_resp.data), 30000)

        # Status 1: no_sub
        r_nosub = self.client.post("/api/notifications/push/test", headers=self._hdr(tok2), json={})
        self.assertEqual(r_nosub.status_code, 200)
        self.assertEqual(r_nosub.get_json()["status"], "no_sub")

        # Status 2: unavailable (missing VAPID keys)
        os.environ["VAPID_PUBLIC_KEY"] = ""
        os.environ["VAPID_PRIVATE_KEY"] = ""
        r_unavail = self.client.post("/api/notifications/push/test", headers=self._hdr(tok2), json={})
        self.assertEqual(r_unavail.status_code, 200)
        j_unavail = r_unavail.get_json()
        self.assertEqual(j_unavail["status"], "unavailable")
        self.assertEqual(j_unavail["lastError"], "vapid_keys_missing")

        os.environ["VAPID_PUBLIC_KEY"] = self.pub_key
        os.environ["VAPID_PRIVATE_KEY"] = self.priv_key

        # Register 2 subscriptions for vkan
        ep_ios = "https://web.push.apple.com/BUG299_IOS_EP"
        self.client.post(
            "/api/notifications/push/subscribe",
            headers=self._hdr(tok2),
            json={"subscription": {"endpoint": ep_ios, "keys": {"p256dh": "k1", "auth": "a1"}}, "platform": "ios_pwa", "userAgentLabel": "iPhone/iPad PWA"},
        )

        # Status 3: failed:403
        self.npush.set_push_transport_override(lambda *a, **kw: (False, 403, '{"reason":"BadJwtToken"}'))
        r_fail = self.client.post("/api/notifications/push/test", headers=self._hdr(tok2), json={"currentEndpoint": ep_ios})
        self.assertEqual(r_fail.status_code, 200)
        j_fail = r_fail.get_json()
        self.assertEqual(j_fail["status"], "failed:403")
        self.assertEqual(j_fail["httpStatus"], 403)
        self.assertIn("BadJwtToken", j_fail["lastError"])
        self.assertTrue(j_fail["currentDeviceResult"]["matched"])
        self.assertFalse(j_fail["currentDeviceResult"]["ok"])

        # Status 4: sent
        self.npush.set_push_transport_override(lambda *a, **kw: (True, 201, "ok"))
        r_ok = self.client.post("/api/notifications/push/test", headers=self._hdr(tok2), json={"currentEndpoint": ep_ios})
        self.assertEqual(r_ok.status_code, 200)
        j_ok = r_ok.get_json()
        self.assertEqual(j_ok["status"], "sent")
        self.assertEqual(j_ok["sentCount"], 1)
        self.assertEqual(j_ok["httpStatus"], 201)
        self.assertTrue(j_ok["currentDeviceResult"]["matched"])
        self.assertTrue(j_ok["currentDeviceResult"]["ok"])

        # Mismatched currentEndpoint reports matched=False cleanly
        r_other = self.client.post("/api/notifications/push/test", headers=self._hdr(tok2), json={"currentEndpoint": "https://web.push.apple.com/UNREGISTERED"})
        self.assertFalse(r_other.get_json()["currentDeviceResult"]["matched"])

    def test_03_sw_standalone_auto_activate_and_auto_resubscribe(self) -> None:
        # 1. Static SW contract checks
        sw_txt = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        self.assertIn("'/sounds/notif-alert.wav'", sw_txt)
        self.assertIn("silent: false", sw_txt)
        self.assertIn("PUSH_ERROR", sw_txt)
        self.assertIn("pushsubscriptionchange", sw_txt)

        # 2. Standalone PWA: Build A SW -> Deploy Build B -> tab opens on Build B while Build A SW still controls ->
        #    waiting Build B SW (meta.build === expectedBuild) MUST auto-SKIP_WAITING and become controller!
        state = _TestSiteState()
        state.mode = "build_a"
        sw_port = _find_free_sw_port()
        sw_srv = ThreadingHTTPServer(("127.0.0.1", sw_port), _make_handler(state))
        threading.Thread(target=sw_srv.serve_forever, daemon=True).start()
        sw_url = f"http://127.0.0.1:{sw_port}"

        ctx = self.browsers["chromium"].new_context(viewport={"width": 390, "height": 844}, service_workers="allow")
        try:
            p = ctx.new_page()
            p.add_init_script("window.__ptdttForceStandaloneForTest = true;")
            p.goto(sw_url + "/", wait_until="load", timeout=15000)
            _wait_async(
                p,
                "async () => Boolean(navigator.serviceWorker.controller && localStorage.getItem('ptdtt_sw_build') === '2611301001')",
                timeout_s=12.0,
            )

            # Deploy Build B on server, reload page in standalone PWA -> reg.waiting has Build B while Build A controls initially
            state.mode = "build_b"
            p.reload(wait_until="load", timeout=15000)
            _wait_async(
                p,
                "async () => { const ctrl = navigator.serviceWorker.controller; if (!ctrl || typeof window.__ptdttPingSw !== 'function') return false; const m = await window.__ptdttPingSw(ctrl, 300); return Boolean(m && m.build === '2611301002'); }",
                timeout_s=12.0,
            )
            p.close()
        finally:
            ctx.close()
            sw_srv.shutdown()
            sw_srv.server_close()

        # 3. Notifications.ensurePilotPushSubscriptionSynced auto-resubscribes when getSubscription() === null
        tok2, login_body = self._login_api("vkan")
        u = login_body["user"]
        ctx2 = self.browsers["chromium"].new_context(viewport={"width": 390, "height": 844})
        try:
            page = ctx2.new_page()
            page.add_init_script(f"""
                localStorage.setItem('ptdtt_jwt', {json.dumps(tok2)});
                localStorage.setItem('ptdtt_user', {json.dumps(json.dumps(u))});
                localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                window.Notification = Object.assign(function() {{}}, {{ permission: 'granted', requestPermission: async () => 'granted' }});
                window.PushManager = function() {{}};
                window.__fakeSubState = null;
                window.__fakeSubCalls = 0;
                const fakeReg = {{
                    active: {{ postMessage: () => {{}} }},
                    pushManager: {{
                        getSubscription: async () => window.__fakeSubState,
                        subscribe: async (opts) => {{
                            window.__fakeSubCalls += 1;
                            window.__fakeSubState = {{
                                endpoint: 'https://web.push.apple.com/AUTO_RESUB_' + window.__fakeSubCalls,
                                options: {{ applicationServerKey: opts.applicationServerKey }},
                                toJSON: () => ({{
                                    endpoint: 'https://web.push.apple.com/AUTO_RESUB_' + window.__fakeSubCalls,
                                    keys: {{ p256dh: 'resub_k1', auth: 'resub_a1' }}
                                }})
                            }};
                            return window.__fakeSubState;
                        }}
                    }}
                }};
                Object.defineProperty(navigator, 'serviceWorker', {{
                    configurable: true,
                    value: {{
                        controller: null,
                        ready: Promise.resolve(fakeReg),
                        getRegistration: async () => fakeReg,
                        addEventListener: () => {{}},
                        removeEventListener: () => {{}}
                    }}
                }});
            """)
            page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
            page.wait_for_function("() => typeof Notifications !== 'undefined' && Notifications._pilotHydrated === true", timeout=8000)
            # Startup auto-sync already called subscribe() once when fakeSubState was initially null!
            self.assertEqual(page.evaluate("() => window.__fakeSubCalls"), 1)
            # Now simulate lost local subscription (getSubscription() -> null) and confirm forced re-subscribe recovers it!
            page.evaluate("() => { window.__fakeSubState = null; }")
            res = page.evaluate("""async () => {
                return await Notifications.ensurePilotPushSubscriptionSynced({ force: true });
            }""")
            self.assertTrue(res["synced"], res)
            self.assertTrue(res["resubscribed"], res)
            self.assertEqual(page.evaluate("() => window.__fakeSubCalls"), 2)
            subs_srv = self.client.get("/api/notifications/push/subscriptions", headers=self._hdr(tok2)).get_json()["subscriptions"]
            self.assertTrue(any("AUTO_RESUB_2" in s["endpoint"] for s in subs_srv))
        finally:
            ctx2.close()

    def test_04_playwright_mobile_bell_320_390_430_diagnostics_and_inapp_sound(self) -> None:
        tok2, login_body = self._login_api("vkan")
        u = login_body["user"]

        # 1. Geometry + Visibility across 320x568, 360x800, 390x844, 430x932 on BOTH Chromium and WebKit (Light & Dark + Dynamic Island)
        for eng_name, browser in self.browsers.items():
            for vw, vh in [(320, 568), (360, 800), (390, 844), (430, 932)]:
                for theme in ("light", "dark"):
                    with self.subTest(engine=eng_name, vw=vw, theme=theme):
                        ctx = browser.new_context(viewport={"width": vw, "height": vh}, is_mobile=True, has_touch=True, service_workers="block")
                        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
                        page = ctx.new_page()
                        cerrs, perrs = [], []
                        page.on("console", lambda m: cerrs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
                        page.on("pageerror", lambda e: perrs.append(str(e)))
                        page.add_init_script(f"""
                            localStorage.setItem('ptdtt_jwt', {json.dumps(tok2)});
                            localStorage.setItem('ptdtt_user', {json.dumps(json.dumps(u))});
                            localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
                            localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                        """)
                        page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
                        page.wait_for_selector("#notif-bell-mobile", state="visible", timeout=8000)
                        geo = page.evaluate("""() => {
                            document.documentElement.style.setProperty('--safe-top', '68px');
                            const bell = document.getElementById('notif-bell-mobile');
                            const av = document.getElementById('mobile-avatar-menu-btn');
                            const br = bell.getBoundingClientRect();
                            const ar = av.getBoundingClientRect();
                            return {
                                bell: { l: br.left, r: br.right, t: br.top, b: br.bottom, w: br.width, h: br.height },
                                avatar: { l: ar.left, r: ar.right, t: ar.top, b: ar.bottom, w: ar.width, h: ar.height },
                                sw: document.documentElement.scrollWidth,
                                iw: window.innerWidth,
                            };
                        }""")
                        self.assertGreaterEqual(geo["bell"]["w"], 44, geo)
                        self.assertGreaterEqual(geo["bell"]["h"], 44, geo)
                        self.assertGreaterEqual(geo["bell"]["l"], 0, geo)
                        self.assertLessEqual(geo["bell"]["r"], vw, geo)
                        self.assertGreaterEqual(geo["bell"]["t"], 68, geo)
                        self.assertLessEqual(geo["bell"]["b"], 120, geo)
                        self.assertLessEqual(geo["sw"], geo["iw"] + 1, geo)
                        self.assertGreaterEqual(geo["avatar"]["w"], 44, geo)
                        self.assertEqual(cerrs, [], f"Console errors: {cerrs}")
                        self.assertEqual(perrs, [], f"Page errors: {perrs}")
                        ctx.close()

        # 2. Functional check on 390x844: Avatar menu theme toggle + Push Diagnostics + iOS guide + In-app sound default ON / toggle / priorities
        ctx = self.browsers["chromium"].new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
        try:
            page = ctx.new_page()
            page.add_init_script(f"""
                localStorage.setItem('ptdtt_jwt', {json.dumps(tok2)});
                localStorage.setItem('ptdtt_user', {json.dumps(json.dumps(u))});
                localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                localStorage.setItem('ptdtt_theme', 'light');
                localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                window.__audioPlayCalls = [];
                window.Audio = function(src) {{
                    return {{
                        src,
                        preload: 'auto',
                        volume: 1,
                        currentTime: 0,
                        play: function() {{
                            if (this.volume > 0.05) window.__audioPlayCalls.push({{ src: this.src, vol: this.volume }});
                            return Promise.resolve();
                        }},
                        pause: function() {{}}
                    }};
                }};
            """)
            page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)

            # Open Avatar Menu -> check theme toggle -> click toggles dark mode
            page.click("#mobile-avatar-menu-btn")
            page.wait_for_selector("#mobile-account-menu #mobile-theme-toggle-btn", state="visible", timeout=5000)
            page.click("#mobile-theme-toggle-btn")
            page.wait_for_function("() => document.documentElement.getAttribute('data-theme') === 'dark'", timeout=2000)
            self.assertEqual(page.evaluate("() => document.documentElement.getAttribute('data-theme')"), "dark")

            # Open Notifications Drawer via bell -> switch to Push Settings
            page.click("#notif-bell-mobile")
            page.wait_for_selector("#notif-drawer", state="visible", timeout=5000)
            page.evaluate("() => Notifications._switchPilotView('settings')")
            page.wait_for_selector("#notif-push-diag-card", state="visible", timeout=5000)
            page.wait_for_selector("#notif-ios-settings-guide", state="visible", timeout=5000)
            page.wait_for_selector("#notif-inapp-sound-toggle", state="visible", timeout=5000)

            # Sound toggle defaults to checked (ON)
            self.assertTrue(page.is_checked("#notif-inapp-sound-toggle"))

            # FEAT-326: Automated browser (navigator.webdriver === true) must skip alert audio & unlock
            notif_src = (REPO_ROOT / "js" / "notifications.js").read_text(encoding="utf-8")
            self.assertIn("navigator.webdriver === true", notif_src)
            res_webdriver = page.evaluate("""() => {
                window.__audioPlayCalls = [];
                Notifications._lastSoundPlayedAt = 0;
                Notifications._unlockAudioContext();
                const wdUrg = Notifications.playInAppAlertSound('urgent');
                const wdForce = Notifications.playInAppAlertSound('urgent', { force: true });
                const wdFallback = Notifications._playWebAudioFallbackChime();
                return {
                    webdriver: navigator.webdriver,
                    wdUrg,
                    wdForce,
                    wdFallback,
                    alertAudioEl: Notifications._alertAudioEl,
                    audioCtx: Notifications._audioCtx,
                    audioUnlocked: Notifications._audioUnlocked,
                    audioUnlockHandler: Notifications._audioUnlockHandler,
                    count: window.__audioPlayCalls.length,
                };
            }""")
            self.assertTrue(res_webdriver["webdriver"], res_webdriver)
            self.assertFalse(res_webdriver["wdUrg"], res_webdriver)
            self.assertFalse(res_webdriver["wdForce"], res_webdriver)
            self.assertFalse(res_webdriver["wdFallback"], res_webdriver)
            self.assertIsNone(res_webdriver["alertAudioEl"], res_webdriver)
            self.assertIsNone(res_webdriver["audioCtx"], res_webdriver)
            self.assertFalse(res_webdriver["audioUnlocked"], res_webdriver)
            self.assertIsNone(res_webdriver["audioUnlockHandler"], res_webdriver)
            self.assertEqual(res_webdriver["count"], 0, res_webdriver)

            # Alert sound plays for urgent & important, NEVER for info in normal (non-webdriver) browsers!
            res_sound = page.evaluate("""() => {
                Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false });
                window.__audioPlayCalls = [];
                Notifications._lastSoundPlayedAt = 0;
                const rUrg = Notifications.playInAppAlertSound('urgent');
                Notifications._lastSoundPlayedAt = 0;
                const rImp = Notifications.playInAppAlertSound('important');
                Notifications._lastSoundPlayedAt = 0;
                const rInf = Notifications.playInAppAlertSound('info');
                return { rUrg, rImp, rInf, count: window.__audioPlayCalls.length };
            }""")
            self.assertTrue(res_sound["rUrg"])
            self.assertTrue(res_sound["rImp"])
            self.assertFalse(res_sound["rInf"])
            self.assertEqual(res_sound["count"], 2)

            # Toggle sound OFF -> persists per-user -> stays silent even for urgent
            page.uncheck("#notif-inapp-sound-toggle")
            page.wait_for_timeout(400)
            res_off = page.evaluate("""() => {
                window.__audioPlayCalls = [];
                Notifications._lastSoundPlayedAt = 0;
                return Notifications.playInAppAlertSound('urgent');
            }""")
            self.assertFalse(res_off)
            self.assertFalse(self.client.get("/api/notifications/prefs", headers=self._hdr(tok2)).get_json()["prefs"]["inAppSoundEnabled"])
        finally:
            ctx.close()

    def test_05_feat328_multi_item_modal_unread_queue_bar_and_guide(self) -> None:
        tok2, login_body = self._login_api("vkan")
        u = login_body["user"]
        today_d = self.neng.now_vn_dt().date()
        tomorrow_d = today_d + timedelta(days=1)
        week_mon = tomorrow_d - timedelta(days=tomorrow_d.weekday())
        tm_iso = tomorrow_d.isoformat()

        digest_items = [
            {"group": "schedule", "label": "Trực khoa", "detail": tomorrow_d.strftime("%d/%m"), "tab": "schedule", "ref": {"weekKey": week_mon.isoformat(), "date": tm_iso}},
            {"group": "surgery", "label": "Phẫu thuật: Mổ chính 2 ca", "detail": tomorrow_d.strftime("%d/%m"), "tab": "surgery", "ref": {"date": tm_iso, "surgeryDate": tm_iso}},
            {"group": "plan", "label": "Giao ban: Giao ban đầu ngày", "detail": "08:00", "tab": "plans", "ref": {"planId": 1, "date": tm_iso}},
            {"group": "shcm", "label": "SHCM: Ca lâm sàng đại trực tràng", "detail": "15:30", "tab": "research", "ref": {"shcmId": 1, "presentDate": tm_iso}},
        ]
        n_digest = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            module="schedule",
            notif_type="reminder_tomorrow_digest",
            priority="important",
            title=f"🌙 Lịch làm việc ngày mai ({tomorrow_d.strftime('%d/%m')})",
            message="Lịch ngày mai: Trực khoa; Phẫu thuật: Mổ chính 2 ca; Giao ban; SHCM.",
            deep_link_tab="schedule",
            deep_link_ref={"weekKey": week_mon.isoformat(), "date": tm_iso, "items": digest_items},
            enqueue_push=False,
        )
        self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            module="surgery",
            notif_type="surgery_case_assigned",
            priority="urgent",
            title="Phân công ca mổ mới #1",
            message="Phân công PTV chính ca 1.",
            deep_link_tab="surgery",
            deep_link_ref={"surgeryDate": tm_iso},
            enqueue_push=False,
        )
        self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            module="shcm_plan",
            notif_type="plan_created",
            priority="important",
            title="Thông báo họp khoa #2",
            message="Họp giao ban tuần.",
            deep_link_tab="plans",
            deep_link_ref={"date": tm_iso},
            enqueue_push=False,
        )

        configs = [
            ("chromium", (390, 844), True, "light"),
            ("webkit", (390, 844), True, "dark"),
            ("chromium", (1280, 800), False, "light"),
        ]
        for eng_name, (vw, vh), is_mobile, theme in configs:
            with self.subTest(engine=eng_name, vw=vw, vh=vh, theme=theme):
                # Mark all notifications unread before each subtest
                with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
                    conn.execute("UPDATE notifications SET read_at = NULL WHERE to_staff_id = 2")
                    conn.commit()

                ctx = self.browsers[eng_name].new_context(
                    viewport={"width": vw, "height": vh},
                    is_mobile=is_mobile,
                    has_touch=is_mobile,
                    service_workers="block",
                )
                ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
                try:
                    page = ctx.new_page()
                    page.add_init_script(f"""
                        localStorage.setItem('ptdtt_jwt', {json.dumps(tok2)});
                        localStorage.setItem('ptdtt_user', {json.dumps(json.dumps(u))});
                        localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                        localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
                        localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                        localStorage.setItem('ptdtt_disable_tutorials', '1');
                        localStorage.setItem('ptdtt_icon_guide_seen', '1');
                        window.__audioPlayCalls = [];
                        window.Audio = function(src) {{
                            return {{
                                src,
                                preload: 'auto',
                                volume: 1,
                                currentTime: 0,
                                play: function() {{
                                    if (this.volume > 0.05) window.__audioPlayCalls.push({{ src: this.src, vol: this.volume }});
                                    return Promise.resolve();
                                }},
                                pause: function() {{}}
                            }};
                        }};
                    """)
                    page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
                    page.wait_for_function("() => typeof Notifications !== 'undefined' && Notifications._pilotHydrated === true", timeout=8000)

                    bell_sel = "#notif-bell-mobile" if is_mobile else "#notif-bell-desktop"
                    page.click(bell_sel)
                    page.wait_for_selector(f".notif-v2-item[data-notif-id='{n_digest['id']}']", timeout=5000)
                    chip_txt = page.locator(f".notif-v2-item[data-notif-id='{n_digest['id']}'] .notif-multi-count-chip").inner_text()
                    self.assertIn("4 đầu việc", chip_txt)

                    # Click multi-item digest -> opens #notif-multi-sheet instead of jumping immediately
                    page.click(f".notif-v2-item[data-notif-id='{n_digest['id']}']")
                    page.wait_for_selector("#notif-multi-sheet", state="visible", timeout=5000)
                    self.assertIn("Bấm vào từng đầu việc bên dưới", page.locator("#notif-multi-guide").inner_text())

                    modal_audit = page.evaluate("""() => {
                        const btns = Array.from(document.querySelectorAll('#notif-multi-sheet .notif-multi-item-btn'));
                        const minBtnH = Math.min(...btns.map(b => b.getBoundingClientRect().height));
                        return {
                            count: btns.length,
                            minBtnH,
                            overflow: document.documentElement.scrollWidth - window.innerWidth,
                            unreadBtnText: document.getElementById('notif-multi-unread-btn')?.innerText || '',
                        };
                    }""")
                    self.assertEqual(modal_audit["count"], 4, modal_audit)
                    self.assertGreaterEqual(modal_audit["minBtnH"], 44, modal_audit)
                    self.assertLessEqual(modal_audit["overflow"], 0, modal_audit)
                    self.assertIn("2", modal_audit["unreadBtnText"])

                    # Click Surgery item -> jumps cleanly to surgery tab & exact tomorrow date
                    page.click("#notif-multi-sheet .notif-multi-item-btn[data-multi-tab='surgery']")
                    page.wait_for_function(
                        f"() => typeof App !== 'undefined' && App.currentPage === 'surgery' && SurgeryPage._selectedDayStr === '{tm_iso}'",
                        timeout=6000,
                    )

                    # Floating unread & resume bar appears with >=44px controls and no mobile bottom-nav overlap
                    page.wait_for_selector("#notif-unread-queue-bar", state="visible", timeout=5000)
                    bar_audit = page.evaluate("""() => {
                        const bar = document.getElementById('notif-unread-queue-bar');
                        const barRect = bar.getBoundingClientRect();
                        const btns = Array.from(bar.querySelectorAll('button'));
                        const minBtnH = Math.min(...btns.map(b => b.getBoundingClientRect().height));
                        const sb = document.querySelector('.sidebar');
                        const sbRect = sb ? sb.getBoundingClientRect() : null;
                        return {
                            text: document.getElementById('notif-queue-bar-text')?.innerText || '',
                            minBtnH,
                            overflow: document.documentElement.scrollWidth - window.innerWidth,
                            barBottom: barRect.bottom,
                            sidebarTop: sbRect ? sbRect.top : null,
                            hasBackBtn: Boolean(document.getElementById('notif-queue-back-multi-btn')),
                            hasOpenBtn: Boolean(document.getElementById('notif-queue-open-btn')),
                        };
                    }""")
                    self.assertTrue(bar_audit["hasBackBtn"], bar_audit)
                    self.assertTrue(bar_audit["hasOpenBtn"], bar_audit)
                    self.assertIn("1/4", bar_audit["text"], bar_audit)
                    self.assertIn("2", bar_audit["text"], bar_audit)
                    self.assertGreaterEqual(bar_audit["minBtnH"], 44, bar_audit)
                    self.assertLessEqual(bar_audit["overflow"], 0, bar_audit)
                    if is_mobile and bar_audit["sidebarTop"] is not None:
                        self.assertLessEqual(bar_audit["barBottom"], bar_audit["sidebarTop"] + 1, bar_audit)

                    # Re-open summary sheet -> clicked row shows 'Đã xem'
                    page.click("#notif-queue-back-multi-btn")
                    page.wait_for_selector("#notif-multi-sheet", state="visible", timeout=5000)
                    visited_cnt = page.locator("#notif-multi-sheet .notif-multi-item-btn.is-visited").count()
                    self.assertEqual(visited_cnt, 1)

                    # Close modal -> click Open Unread Inbox -> opens drawer on 'unread' filter & hides bar
                    page.click("#notif-multi-sheet .notif-multi-close-btn")
                    page.wait_for_selector("#notif-unread-queue-bar", state="visible", timeout=4000)
                    page.click("#notif-queue-open-btn")
                    page.wait_for_selector("#notif-drawer", state="visible", timeout=5000)
                    self.assertEqual(page.evaluate("() => Notifications._pilotFilter"), "unread")
                    self.assertEqual(page.locator("#notif-unread-queue-bar").count(), 0)

                    # Open Settings -> verify guide card + cache-busted Lyria 4 audio URL (?v=)
                    page.evaluate("() => Notifications._switchPilotView('settings')")
                    page.wait_for_selector("#notif-multi-guide-card", state="visible", timeout=5000)
                    guide_txt = page.locator("#notif-multi-guide-card").inner_text()
                    self.assertIn("Lyria 4", guide_txt)
                    self.assertIn("đầu việc", guide_txt)

                    audio_src = page.evaluate("""() => {
                        Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false });
                        window.__audioPlayCalls = [];
                        Notifications._alertAudioEl = null;
                        Notifications._lastSoundPlayedAt = 0;
                        Notifications.playInAppAlertSound('urgent', { force: true });
                        return (window.__audioPlayCalls[0] && window.__audioPlayCalls[0].src) || '';
                    }""")
                    self.assertIn("/sounds/notif-alert.wav?v=", audio_src)
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
