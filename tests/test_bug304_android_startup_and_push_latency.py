#!/usr/bin/env python3
"""
Verification Suite for BUG-304 (Android PWA Startup Speed & Web Push Latency Optimization):
1. Parallel Web Push fan-out + High Urgency for both urgent & important priorities.
2. sw.js precaches icon-192 & favicon-48, enables Navigation Preload, and sets vibrate.
3. GET /api/data immutable snapshot cache returns 304 Not Modified, isolates users, and invalidates on write.
4. Playwright Android cold start sends persisted If-None-Match -> 304, parallel auth+data Fail-Closed,
   clears ETag on logout, and surfaces Android battery guide first on Android UA.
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
import sys
import tempfile
import threading
import time
import unittest

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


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


class TestBug304AndroidStartupAndPushLatency(unittest.TestCase):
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
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug304_")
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
        os.environ["JWT_SECRET"] = "bug304-android-perf-and-push-secret-2026"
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

        pw_hash = cls.sf._hash_password("Bug304TestPass2026!")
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
        cls.sf._DATA_SNAPSHOT_CACHE.clear()
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True

        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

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
        try:
            cls.browser.close()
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
        self.sf._DATA_SNAPSHOT_CACHE.clear()
        self.sf._login_attempts.clear()

        self.neng._INITIALIZED_PATHS.clear()
        sqlite_p = pathlib.Path(self.neng.get_sqlite_path(str(self.data_dir)))
        for suffix in ("", "-wal", "-shm"):
            p = pathlib.Path(str(sqlite_p) + suffix)
            if p.exists():
                p.unlink()
        self.neng.ensure_notif_db(str(self.data_dir))

    def _login_api(self, username: str) -> tuple[str, dict]:
        resp = self.client.post("/api/auth/login", json={"username": username, "password": "Bug304TestPass2026!"})
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        body = resp.get_json()
        return body["token"], body

    def test_01_parallel_push_fanout_and_high_urgency_for_important(self) -> None:
        tok, _ = self._login_api("vkan")
        hdr = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}

        # Register 4 active devices matching real-world profile (2 iOS before Android + Desktop)
        devices = [
            ("https://fcm.googleapis.com/fcm/send/dev-desktop", "desktop"),
            ("https://fcm.googleapis.com/fcm/send/dev-android-honor", "android"),
            ("https://web.push.apple.com/dev-ios-1", "ios_pwa"),
            ("https://web.push.apple.com/dev-ios-2", "ios_pwa"),
        ]
        for ep, plat in devices:
            r = self.client.post(
                "/api/notifications/push/subscribe",
                headers=hdr,
                json={"platform": plat, "subscription": {"endpoint": ep, "keys": {"p256dh": "k1", "auth": "k2"}}},
            )
            self.assertEqual(r.status_code, 200)

        calls: list[dict] = []
        calls_lock = threading.Lock()

        def _slow_transport(sub_info, payload_str, vapid_claims, ttl, urgency):
            time.sleep(0.25)
            with calls_lock:
                calls.append({"ep": sub_info["endpoint"], "ttl": ttl, "urgency": urgency})
            return (True, 201, "Created")

        self.npush.set_push_transport_override(_slow_transport)

        # 1) important priority -> parallel fan-out (< 0.65s vs >= 1.0s sequential) + Urgency: high
        notif_imp = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            from_staff_id=6,
            module="robot",
            notif_type="robot_consult_decided",
            priority="important",
            title="Tin quan trọng Robot",
            message="Thông báo thử nghiệm mức quan trọng.",
            enqueue_push=False,
        )
        t0 = time.monotonic()
        res_imp = self.npush.dispatch_notification_push_sync(str(self.data_dir), notif_imp["id"])
        elapsed = time.monotonic() - t0

        self.assertEqual(res_imp["status"], "sent")
        self.assertEqual(res_imp["sentCount"], 4)
        self.assertEqual(len(res_imp["deviceResults"]), 4)
        self.assertLess(elapsed, 0.70, f"Fan-out took {elapsed:.3f}s — expected parallel < 0.70s!")
        # Verify order preserved (ORDER BY id DESC: ios-2, ios-1, android, desktop)
        self.assertEqual(
            [d["endpointHost"] for d in res_imp["deviceResults"]],
            ["web.push.apple.com", "web.push.apple.com", "fcm.googleapis.com", "fcm.googleapis.com"],
        )
        self.assertTrue(all(c["urgency"] == "high" for c in calls), calls)

        # 2) info priority -> Urgency: normal
        calls.clear()
        notif_info = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            from_staff_id=6,
            module="system",
            notif_type="info_digest",
            priority="info",
            title="Thông tin",
            message="Bản tin tham khảo.",
            enqueue_push=False,
        )
        res_info = self.npush.dispatch_notification_push_sync(str(self.data_dir), notif_info["id"])
        self.assertEqual(res_info["status"], "sent")
        self.assertTrue(all(c["urgency"] == "normal" for c in calls), calls)

    def test_02_sw_precache_icons_navigation_preload_and_vibrate(self) -> None:
        sw_txt = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        m_unver = re.search(r"const UNVERSIONED_CORE_URLS\s*=\s*\[(.*?)\];", sw_txt, re.S)
        m_runtime = re.search(r"const RUNTIME_UNVERSIONED_PATHS\s*=\s*new Set\(\[(.*?)\]\);", sw_txt, re.S)
        self.assertIsNotNone(m_unver)
        self.assertIsNotNone(m_runtime)
        unver_urls = set(re.findall(r"'([^']+)'", m_unver.group(1)))
        runtime_urls = set(re.findall(r"'([^']+)'", m_runtime.group(1)))

        self.assertIn("/img/icon-192.png", unver_urls)
        self.assertIn("/img/favicon-48.png", unver_urls)
        self.assertNotIn("/img/icon-192.png", runtime_urls)
        self.assertNotIn("/img/favicon-48.png", runtime_urls)
        self.assertIn("navigationPreload", sw_txt)
        self.assertIn("preloadResponse", sw_txt)
        self.assertIn("vibrate", sw_txt)

    def test_03_api_data_immutable_snapshot_cache_304_and_invalidation(self) -> None:
        tok_an, _ = self._login_api("vkan")
        tok_ng, _ = self._login_api("vcnguyen")

        r1 = self.client.get("/api/data", headers={"Authorization": f"Bearer {tok_an}"})
        self.assertEqual(r1.status_code, 200)
        etag_an = r1.headers.get("ETag")
        self.assertTrue(etag_an)
        self.assertGreaterEqual(len(self.sf._DATA_SNAPSHOT_CACHE), 1)

        # Conditional GET hits snapshot cache -> 304 Not Modified
        r2 = self.client.get("/api/data", headers={"Authorization": f"Bearer {tok_an}", "If-None-Match": etag_an})
        self.assertEqual(r2.status_code, 304)
        self.assertEqual(r2.headers.get("ETag"), etag_an)

        # Different user gets isolated ETag
        r_ng = self.client.get("/api/data", headers={"Authorization": f"Bearer {tok_ng}"})
        self.assertEqual(r_ng.status_code, 200)
        etag_ng = r_ng.headers.get("ETag")
        self.assertNotEqual(etag_an, etag_ng)

        # Mutate db.json via save_data -> os.replace changes inode/mtime -> cache invalidates immediately
        with self.sf._data_lock:
            d = self.sf.load_data()
            d.setdefault("plans", []).append({"id": 999, "title": "Invalidate Cache Test", "date": "2026-12-09"})
            self.sf.save_data(d)

        r3 = self.client.get("/api/data", headers={"Authorization": f"Bearer {tok_an}", "If-None-Match": etag_an})
        self.assertEqual(r3.status_code, 200)
        self.assertNotEqual(r3.headers.get("ETag"), etag_an)

    def test_04_playwright_cold_start_304_parallel_boot_fail_closed_and_android_guide(self) -> None:
        tok, login_body = self._login_api("vkan")
        user = login_body["user"]
        android_ua = (
            "Mozilla/5.0 (Linux; Android 14; HONOR 500) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
        )

        ctx = self.browser.new_context(
            viewport={"width": 360, "height": 800},
            is_mobile=True,
            has_touch=True,
            user_agent=android_ua,
            service_workers="block",
        )
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        data_events: list[tuple[bool, int]] = []
        try:
            page = ctx.new_page()
            cerrs, perrs = [], []
            page.on("console", lambda m: cerrs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
            page.on("pageerror", lambda e: perrs.append(str(e)))
            page.on(
                "response",
                lambda r: data_events.append((bool(r.request.headers.get("if-none-match")), r.status))
                if r.url.endswith("/api/data")
                else None,
            )

            # Seed token once on same-origin manifest before cold load 1
            page.goto(self.base_url + "/manifest.json", wait_until="load", timeout=10000)
            page.evaluate(
                """([tok, userJson]) => {
                    localStorage.setItem('ptdtt_jwt', tok);
                    localStorage.setItem('ptdtt_user', userJson);
                    localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                    localStorage.setItem('ptdtt_theme', 'light');
                    localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                }""",
                [tok, json.dumps(user)],
            )

            # Cold load 1 -> 200 OK + persists ptdtt_data_etag_v1
            page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
            page.wait_for_selector("#dashboard-page", state="visible", timeout=8000)
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=8000)

            etag_raw = page.evaluate("() => localStorage.getItem('ptdtt_data_etag_v1')")
            self.assertIsNotNone(etag_raw)
            etag_obj = json.loads(etag_raw)
            self.assertEqual(etag_obj.get("ownerKey"), "vkan:2")
            self.assertTrue(etag_obj.get("etag"))
            self.assertNotIn("Bệnh Nhân", etag_raw)
            self.assertTrue(any(not has_inm and st == 200 for has_inm, st in data_events), data_events)

            # Cold load 2 -> sends If-None-Match immediately & receives HTTP 304
            data_events.clear()
            page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
            page.wait_for_selector("#dashboard-page", state="visible", timeout=8000)
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=8000)
            self.assertTrue(any(has_inm and st == 304 for has_inm, st in data_events), data_events)

            # Open Notifications -> Settings -> Android guide appears before iOS guide
            page.click("#notif-bell-mobile")
            page.wait_for_selector("#notif-drawer", state="visible", timeout=5000)
            page.click(".notif-drawer-actions .notif-icon-btn[title*='Cài đặt']")
            page.wait_for_selector("#notif-android-settings-guide", state="visible", timeout=5000)
            guide_order = page.evaluate("""() => {
                const a = document.getElementById('notif-android-settings-guide').getBoundingClientRect().top;
                const i = document.getElementById('notif-ios-settings-guide').getBoundingClientRect().top;
                return { aTop: a, iTop: i };
            }""")
            self.assertLess(guide_order["aTop"], guide_order["iTop"], guide_order)

            # Logout clears both ptdtt_data_etag_v1 and ptdtt_manager
            page.evaluate("() => Auth.logout({ silentBroadcast: true })")
            after_logout = page.evaluate("""() => ({
                etag: localStorage.getItem('ptdtt_data_etag_v1'),
                mgr: localStorage.getItem('ptdtt_manager'),
            })""")
            self.assertIsNone(after_logout["etag"])
            self.assertIsNone(after_logout["mgr"])

            self.assertEqual(cerrs, [], f"Console errors: {cerrs}")
            self.assertEqual(perrs, [], f"Page errors: {perrs}")
        finally:
            ctx.close()

        # Fail-Closed check: invalid token with parallel boot stays on login screen & never shows #app
        ctx2 = self.browser.new_context(viewport={"width": 360, "height": 800}, is_mobile=True, service_workers="block")
        try:
            page2 = ctx2.new_page()
            page2.goto(self.base_url + "/manifest.json", wait_until="load", timeout=10000)
            fake_payload = base64.urlsafe_b64encode(json.dumps({"sub": "vkan", "staffId": 2, "exp": int(time.time()) + 3600}).encode()).rstrip(b"=").decode("ascii")
            fake_tok = f"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.{fake_payload}.invalidsig"
            page2.evaluate(
                """([ft]) => {
                    localStorage.setItem('ptdtt_jwt', ft);
                    localStorage.setItem('ptdtt_data_etag_v1', JSON.stringify({ ownerKey: 'vkan:2', etag: '"dead"' }));
                }""",
                [fake_tok],
            )
            page2.goto(self.base_url + "/", wait_until="load", timeout=15000)
            page2.wait_for_selector("#login-container", state="visible", timeout=8000)
            app_hidden = page2.evaluate("() => document.getElementById('app').style.display")
            self.assertEqual(app_hidden, "none")
            self.assertIsNone(page2.evaluate("() => localStorage.getItem('ptdtt_data_etag_v1')"))
        finally:
            ctx2.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
