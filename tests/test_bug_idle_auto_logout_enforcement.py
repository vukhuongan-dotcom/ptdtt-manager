"""Playwright E2E tests enforcing 15-min idle auto sign-out (BUG-378) across Chromium & WebKit."""
from __future__ import annotations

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
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_server(base_url: str, timeout: float = 15.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urlopen(base_url + "/", timeout=2) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.15)
    raise RuntimeError("Flask server failed to start")


class TestBugIdleAutoLogoutEnforcement(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug378_")
        tmp_path = pathlib.Path(cls.tmp_root_obj.name)
        data_dir = tmp_path / "data"
        log_dir = tmp_path / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)

        synth_db = {
            "_version": 15,
            "staff": [
                {
                    "id": 2,
                    "name": "BS. Test Idle",
                    "role": "BS Phó trưởng khoa",
                    "title": "BSCKII",
                    "group": "BS",
                    "color": "#1878B4",
                }
            ],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [],
            "surgeriesTrash": [],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [],
            "conferences": [],
            "nckhItems": [],
            "shcmSchedule": [],
            "shcmSettings": {},
            "patients": [],
            "specialTeams": [],
            "robotCases": [],
            "robotConsults": [],
        }
        (data_dir / "db.json").write_text(json.dumps(synth_db, ensure_ascii=False), encoding="utf-8")

        cls.test_user = "vkan"
        cls.test_pass = "IdleTest2026!"
        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "bug378-idle-auto-logout-enforcement-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        importlib.import_module("surgery_approval_routes")
        importlib.import_module("robot_schedule_routes")

        hashed = cls.sf._hash_password(cls.test_pass)
        auth_data = {
            "users": {
                cls.test_user: {
                    "staffId": 2,
                    "name": "BS. Test Idle",
                    "role": "BS Phó trưởng khoa",
                    "title": "BSCKII",
                    "isAdmin": True,
                    "isSuperAdmin": True,
                    "passwordHash": hashed,
                    "mustChangePassword": False,
                    "sessionEpoch": 1,
                    "color": "#1878B4",
                }
            }
        }
        (data_dir / "auth.json").write_text(json.dumps(auth_data, ensure_ascii=False), encoding="utf-8")
        cls.auth_file = data_dir / "auth.json"
        cls.log_dir = log_dir

        cls.port = _free_port()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.srv_thread = threading.Thread(
            target=lambda: cls.sf.app.run(
                host="127.0.0.1", port=cls.port, debug=False, use_reloader=False, threaded=True
            ),
            daemon=True,
        )
        cls.srv_thread.start()
        _wait_server(cls.base_url)

    @classmethod
    def tearDownClass(cls) -> None:
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        if getattr(cls, "tmp_root_obj", None):
            cls.tmp_root_obj.cleanup()

    def _new_ctx_page(self, browser, width=1280, height=800):
        ctx = browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        ctx.route(
            "**/api/auth/local-session",
            lambda r: r.fulfill(status=401, content_type="application/json", body='{"authenticated":false}'),
        )
        ctx.route(
            "**/api/emr*",
            lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'),
        )
        ctx.add_init_script(
            """
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
            """
        )
        page = ctx.new_page()
        page_errs = []
        logout_hits = []
        version_hits = []
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.on("request", lambda req: logout_hits.append(req.url) if "/api/auth/logout" in req.url else None)
        page.on("request", lambda req: version_hits.append(req.url) if "/api/data/version" in req.url else None)
        return ctx, page, page_errs, logout_hits, version_hits

    def _ui_login(self, page, remember=True) -> None:
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_selector("#login-form", timeout=10000)
        page.fill("#login-username", self.test_user)
        page.fill("#login-password", self.test_pass)
        chk = page.locator("#login-remember")
        if remember and not chk.is_checked():
            chk.check()
        elif not remember and chk.is_checked():
            chk.uncheck()
        page.click("#login-form button[type='submit']")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && Auth.isLoggedIn() && document.getElementById('app').style.display !== 'none')",
            timeout=15000,
        )

    def test_idle_auto_logout_enforcement_chromium_and_webkit(self) -> None:
        with sync_playwright() as p:
            for eng_name in ("chromium", "webkit"):
                eng = p.webkit if eng_name == "webkit" else p.chromium
                browser = eng.launch()
                try:
                    with self.subTest(engine=eng_name):
                        # 1) Cold reload (App.init) after 16m on remembered device -> immediate login with (15 phút) + /api/auth/logout beacon
                        ctx, page, errs, logout_hits, version_hits = self._new_ctx_page(browser)
                        try:
                            self._ui_login(page, remember=True)
                            page.evaluate(
                                """() => {
                                    const old = String(Date.now() - 16 * 60 * 1000);
                                    localStorage.setItem(App._IDLE_KEY, old);
                                    sessionStorage.setItem(App._IDLE_KEY, old);
                                }"""
                            )
                            logout_hits.clear()
                            page.reload(wait_until="load")
                            page.wait_for_selector("#login-error.is-warning.show", timeout=10000)
                            self.assertIn("(15 phút)", page.inner_text("#login-error"))
                            self.assertEqual(page.evaluate("() => document.getElementById('app').style.display"), "none")
                            page.wait_for_timeout(200)
                            self.assertGreaterEqual(len(logout_hits), 1, f"{eng_name}: missing /api/auth/logout beacon on cold reload")

                            # 5) Typing / moving mouse on Login screen must NOT write ptdtt_lastActivity
                            page.fill("#login-username", "abc")
                            page.mouse.move(100, 100)
                            page.mouse.click(200, 200)
                            ls_val = page.evaluate("() => localStorage.getItem(App._IDLE_KEY)")
                            ss_val = page.evaluate("() => sessionStorage.getItem(App._IDLE_KEY)")
                            self.assertIsNone(ls_val)
                            self.assertIsNone(ss_val)

                            # 2) Cold reload at 10m keeps session alive and does NOT reset timestamp to now
                            self._ui_login(page, remember=True)
                            target_ts = page.evaluate(
                                """() => {
                                    const ts = Date.now() - 10 * 60 * 1000;
                                    localStorage.setItem(App._IDLE_KEY, String(ts));
                                    sessionStorage.setItem(App._IDLE_KEY, String(ts));
                                    return ts;
                                }"""
                            )
                            page.reload(wait_until="load")
                            page.wait_for_function(
                                "() => Boolean(typeof Auth !== 'undefined' && Auth.isLoggedIn() && document.getElementById('app').style.display !== 'none')",
                                timeout=15000,
                            )
                            after_reload_ts = page.evaluate("() => parseInt(localStorage.getItem(App._IDLE_KEY) || '0', 10)")
                            self.assertLessEqual(abs(after_reload_ts - target_ts), 15000, f"{eng_name}: reload reset 10m idle timestamp to now!")

                            # 3) Check-before-reset: touchstart & mousedown/click after 16m MUST log out immediately
                            page.evaluate(
                                """() => {
                                    const old = String(Date.now() - 16 * 60 * 1000);
                                    localStorage.setItem(App._IDLE_KEY, old);
                                    sessionStorage.setItem(App._IDLE_KEY, old);
                                    document.dispatchEvent(new Event('touchstart', { bubbles: true }));
                                }"""
                            )
                            page.wait_for_selector("#login-error.is-warning.show", timeout=5000)
                            self.assertIn("(15 phút)", page.inner_text("#login-error"))

                            # Also verify mousedown trigger
                            self._ui_login(page, remember=True)
                            page.evaluate(
                                """() => {
                                    const old = String(Date.now() - 16 * 60 * 1000);
                                    localStorage.setItem(App._IDLE_KEY, old);
                                    sessionStorage.setItem(App._IDLE_KEY, old);
                                    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
                                }"""
                            )
                            page.wait_for_selector("#login-error.is-warning.show", timeout=5000)
                            self.assertIn("(15 phút)", page.inner_text("#login-error"))

                            # 4) pageshow (iOS bfcache restore) after 16m MUST log out
                            self._ui_login(page, remember=True)
                            page.evaluate(
                                """() => {
                                    const old = String(Date.now() - 16 * 60 * 1000);
                                    localStorage.setItem(App._IDLE_KEY, old);
                                    sessionStorage.setItem(App._IDLE_KEY, old);
                                    let ev;
                                    try { ev = new PageTransitionEvent('pageshow', { persisted: true }); }
                                    catch (_) { ev = new Event('pageshow'); }
                                    window.dispatchEvent(ev);
                                }"""
                            )
                            page.wait_for_selector("#login-error.is-warning.show", timeout=5000)
                            self.assertIn("(15 phút)", page.inner_text("#login-error"))

                            # 7) Live countdown at 14m20s + Store._checkForUpdates blocked at 16m
                            self._ui_login(page, remember=True)
                            page.evaluate(
                                """() => {
                                    const ts = String(Date.now() - (14 * 60 * 1000 + 20 * 1000));
                                    localStorage.setItem(App._IDLE_KEY, ts);
                                    sessionStorage.setItem(App._IDLE_KEY, ts);
                                    App._checkIdle();
                                }"""
                            )
                            page.wait_for_selector("#idle-warning-bar #idle-countdown-text", timeout=5000)
                            t1_txt = page.inner_text("#idle-countdown-text")
                            m1 = re.search(r"(\d+)", t1_txt)
                            self.assertIsNotNone(m1)
                            s1 = int(m1.group(1))
                            self.assertLessEqual(s1, 41)
                            page.wait_for_timeout(1400)
                            t2_txt = page.inner_text("#idle-countdown-text")
                            m2 = re.search(r"(\d+)", t2_txt)
                            self.assertIsNotNone(m2)
                            self.assertLess(int(m2.group(1)), s1, f"{eng_name}: countdown did not tick down ({s1} -> {m2.group(1)})")

                            # Block Store._checkForUpdates({ force: true }) once expired
                            version_hits.clear()
                            page.evaluate(
                                """() => {
                                    const old = String(Date.now() - 16 * 60 * 1000);
                                    localStorage.setItem(App._IDLE_KEY, old);
                                    sessionStorage.setItem(App._IDLE_KEY, old);
                                    Store._checkForUpdates({ force: true });
                                }"""
                            )
                            page.wait_for_selector("#login-error.is-warning.show", timeout=5000)
                            self.assertEqual(len(version_hits), 0, f"{eng_name}: Store sent /api/data/version after idle expiry!")

                            # 6) Multi-tab isolation: non-remembered Tab A backdated 16m while localStorage is fresh MUST still log out
                            self._ui_login(page, remember=False)
                            page.evaluate(
                                """() => {
                                    sessionStorage.setItem(App._IDLE_KEY, String(Date.now() - 16 * 60 * 1000));
                                    localStorage.setItem(App._IDLE_KEY, String(Date.now()));
                                    App._checkIdle();
                                }"""
                            )
                            page.wait_for_selector("#login-error.is-warning.show", timeout=5000)
                            self.assertIn("(15 phút)", page.inner_text("#login-error"))

                            self.assertEqual(errs, [], f"{eng_name} page errors: {errs}")
                        finally:
                            ctx.close()
                finally:
                    browser.close()


if __name__ == "__main__":
    unittest.main()
