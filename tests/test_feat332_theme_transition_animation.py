#!/usr/bin/env python3
"""Contract & Playwright E2E Test Suite for FEAT-332:
750ms circular View Transitions theme toggle animation across Chromium & WebKit:
  - CSS contract (750ms duration, cubic-bezier(0.4, 0, 0.2, 1), circular wipe,
    icon spin, pointer-events: none, single prefers-reduced-motion block)
  - Login screen toggle preserves typed username, matches trigger origin & #0C1022 dark mode
  - Desktop Sidebar toggle origin & rapid double-click safety (no stuck theme-vt-active)
  - Mobile Account Menu toggle measures button coordinates BEFORE closing menu
  - Reduced motion bypasses document.startViewTransition and swaps instantly
"""

from __future__ import annotations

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

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _parse_px(val: str) -> float:
    m = re.search(r"(-?\d+(?:\.\d+)?)px", val or "")
    if not m:
        raise AssertionError(f"Expected px CSS value, got {val!r}")
    return float(m.group(1))


class TestFeat332ThemeTransitionAnimation(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in (
                "PTDTT_DATA_DIR",
                "PTDTT_LOG_DIR",
                "JWT_SECRET",
                "PTDTT_TESTING",
                "PTDTT_DISABLE_LOCAL_AUTOLOGIN",
            )
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat332_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat332-theme-vt-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in sys.modules:
            cls.sf = importlib.reload(sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.sroutes = importlib.import_module("surgery_approval_routes")

        data_dir = cls.tmp_root / "data"
        log_dir = cls.tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        cat_src = REPO_ROOT / "data" / "procedure_catalog_2026_v1.json"
        if cat_src.exists():
            (data_dir / "procedure_catalog_2026_v1.json").write_bytes(cat_src.read_bytes())

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        cfg = copy.deepcopy(cls.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["rolloutAccessMode"] = "all_staff"
        cfg["sandboxOnlyMode"] = False

        db_payload = {
            "_version": 1,
            "staff": copy.deepcopy(src_db.get("staff") or []),
            "departedStaff": [],
            "rooms": copy.deepcopy(src_db.get("rooms") or []),
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "reports7h": [],
            "reports16h": [],
            "shcmSchedule": [],
            "shcmSettings": [],
            "surgeries": [],
            "surgeriesTrash": [],
            "robotCases": [],
            "robotCasesTrash": [],
            "robotConfig": {"coordinators": [], "consultants": []},
            "surgeryApprovals": [],
            "surgeryApprovalConfig": cfg,
            "researchTopics": [],
            "conferences": [],
            "nckhItems": [],
            "tasks": [],
            "notifications": [],
            "nextIds": {"staff": 100, "surgeries": 1000, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "notifications": 1, "robotCases": 1},
        }
        (data_dir / "db.json").write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat332Strong!2026")
        cls._users = {
            "vkan": {
                "staffId": 2,
                "name": "Vũ Khương An",
                "role": "BS Phó trưởng khoa",
                "title": "BSCKII",
                "isAdmin": True,
                "isSuperAdmin": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
                "passwordHash": pw_hash,
            }
        }
        (data_dir / "auth.json").write_text(json.dumps({"users": cls._users}, ensure_ascii=False, indent=2), encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        cls.sf.DATA_DIR = str(data_dir)
        cls.sf.DATA_FILE = str(data_dir / "db.json")
        cls.sf.AUTH_FILE = str(data_dir / "auth.json")
        cls.sf.LOG_DIR = str(log_dir)
        cls.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True
        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else ""

        cls.port = _find_free_port()
        cls.srv = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

    @classmethod
    def tearDownClass(cls) -> None:
        if getattr(cls, "srv", None):
            try:
                cls.srv.shutdown()
                cls.srv.server_close()
            except Exception:
                pass
        for b in getattr(cls, "browsers", {}).values():
            try:
                b.close()
            except Exception:
                pass
        if getattr(cls, "pw", None):
            try:
                cls.pw.stop()
            except Exception:
                pass
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        if getattr(cls, "tmp_root_obj", None):
            cls.tmp_root_obj.cleanup()

    def _open_login(self, engine: str, width: int, height: int, theme: str = "light"):
        ctx = self.browsers[engine].new_context(
            viewport={"width": width, "height": height},
            color_scheme=theme,
            service_workers="block",
        )
        ctx.route("**/api/auth/local-session", lambda r: r.fulfill(status=200, content_type="application/json", body='{"success":false}'))
        ctx.add_init_script(
            f"""
            localStorage.clear();
            sessionStorage.clear();
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            localStorage.setItem('ptdtt_disable_tutorials', '1');
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_selector(".login-theme-toggle", state="visible", timeout=10000)
        return ctx, page, console_errs, page_errs

    def _open_auth(self, engine: str, width: int, height: int, theme: str = "light"):
        u = self._users["vkan"]
        token = self.sf._create_jwt("vkan", u)
        session_obj = {
            "staffId": u["staffId"],
            "username": "vkan",
            "name": u["name"],
            "role": u["role"],
            "title": u["title"],
            "isAdmin": u["isAdmin"],
            "isSuperAdmin": u["isSuperAdmin"],
            "isRobotCoordinator": True,
            "mustChangePassword": False,
        }
        ctx = self.browsers[engine].new_context(
            viewport={"width": width, "height": height},
            color_scheme=theme,
            service_workers="block",
        )
        ctx.route("**/api/auth/local-session", lambda r: r.fulfill(status=200, content_type="application/json", body='{"success":false}'))
        ctx.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"ok":true,"patients":[]}'))
        ctx.add_init_script(
            f"""
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            localStorage.setItem('ptdtt_disable_tutorials', '1');
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" and "emr.com.vn" not in m.text else None)
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('dashboard-page'))",
            timeout=12000,
        )
        return ctx, page, console_errs, page_errs

    def test_01_css_and_bundle_contract(self) -> None:
        vars_css = (REPO_ROOT / "css" / "variables.css").read_text(encoding="utf-8")
        base_css = (REPO_ROOT / "css" / "base.css").read_text(encoding="utf-8")
        bundle_css = (REPO_ROOT / "css" / "app.bundle.css").read_text(encoding="utf-8")

        self.assertIn("--theme-vt-duration: 750ms;", vars_css)
        self.assertIn("cubic-bezier(0.4, 0, 0.2, 1)", vars_css)
        self.assertIn("color-scheme: light;", vars_css)
        self.assertIn("color-scheme: dark;", vars_css)
        self.assertIn("@keyframes ptdtt-theme-wipe", base_css)
        self.assertIn("clip-path: circle(", base_css)
        self.assertIn(".theme-icon-spin", base_css)
        self.assertIn("pointer-events: none;", base_css)
        self.assertIn(":-webkit-autofill", base_css)
        self.assertIn("box-shadow: 0 0 0 1000px var(--bg-primary) inset;", base_css)
        self.assertIn("-webkit-text-fill-color: var(--text-primary);", base_css)
        self.assertEqual(base_css.count("@media (prefers-reduced-motion: reduce)"), 1)
        self.assertIn("ptdtt-theme-wipe", bundle_css)
        self.assertIn("750ms", bundle_css)
        self.assertIn("-webkit-autofill", bundle_css)
        self.assertIn("color-scheme:dark", bundle_css)

    def test_02_login_toggle_preserves_input_and_origin(self) -> None:
        matrix = [
            ("chromium", 1280, 800),
            ("chromium", 390, 844),
            ("webkit", 1280, 800),
            ("webkit", 390, 844),
        ]
        for engine, w, h in matrix:
            with self.subTest(engine=engine, width=w, height=h):
                ctx, page, console_errs, page_errs = self._open_login(engine, w, h, "light")
                try:
                    page.fill("#login-username", "bacsi.test")
                    page.fill("#login-password", "SecretPass!1")
                    box = page.locator(".login-theme-toggle").bounding_box()
                    assert box is not None
                    cx = box["x"] + box["width"] / 2
                    cy = box["y"] + box["height"] / 2

                    has_vt = page.evaluate("() => typeof document.startViewTransition === 'function'")
                    page.click(".login-theme-toggle")
                    page.wait_for_function("() => document.documentElement.getAttribute('data-theme') === 'dark'", timeout=2000)

                    info = page.evaluate(
                        """() => {
                            const s = document.documentElement.style;
                            const btn = document.querySelector('.login-theme-toggle');
                            const svg = btn ? btn.querySelector('svg') : null;
                            const lp = document.querySelector('.login-page');
                            const pw = document.getElementById('login-password');
                            return {
                                username: document.getElementById('login-username')?.value || '',
                                password: pw?.value || '',
                                passwordBg: pw ? getComputedStyle(pw).backgroundColor : '',
                                colorScheme: getComputedStyle(document.documentElement).colorScheme || '',
                                ariaPressed: btn?.getAttribute('aria-pressed'),
                                hasSpin: Boolean(svg && svg.classList.contains('theme-icon-spin')),
                                vtX: s.getPropertyValue('--theme-vt-x'),
                                vtY: s.getPropertyValue('--theme-vt-y'),
                                vtR: s.getPropertyValue('--theme-vt-r'),
                                bg: lp ? getComputedStyle(lp).backgroundColor : '',
                            };
                        }"""
                    )
                    self.assertEqual(info["username"], "bacsi.test")
                    self.assertEqual(info["password"], "SecretPass!1")
                    self.assertEqual(info["passwordBg"], "rgb(12, 16, 34)")
                    self.assertIn("dark", info["colorScheme"])
                    self.assertEqual(info["ariaPressed"], "true")
                    self.assertEqual(info["bg"], "rgb(12, 16, 34)")
                    self.assertAlmostEqual(_parse_px(info["vtX"]), cx, delta=4.0)
                    self.assertAlmostEqual(_parse_px(info["vtY"]), cy, delta=4.0)
                    self.assertGreater(_parse_px(info["vtR"]), 400.0)
                    if has_vt:
                        self.assertTrue(info["hasSpin"])

                    page.wait_for_function(
                        "() => !document.documentElement.classList.contains('theme-vt-active')",
                        timeout=2500,
                    )
                    self.assertEqual(console_errs, [])
                    self.assertEqual(page_errs, [])
                finally:
                    ctx.close()

    def test_03_desktop_sidebar_toggle_and_rapid_double_click(self) -> None:
        ctx, page, console_errs, page_errs = self._open_auth("chromium", 1280, 800, "light")
        try:
            page.wait_for_selector("#theme-toggle-btn", state="visible", timeout=5000)
            box = page.locator("#theme-toggle-btn").bounding_box()
            assert box is not None
            cx = box["x"] + box["width"] / 2
            cy = box["y"] + box["height"] / 2

            page.click("#theme-toggle-btn")
            page.wait_for_function("() => document.documentElement.getAttribute('data-theme') === 'dark'", timeout=2000)
            vt_x = page.evaluate("() => document.documentElement.style.getPropertyValue('--theme-vt-x')")
            vt_y = page.evaluate("() => document.documentElement.style.getPropertyValue('--theme-vt-y')")
            self.assertAlmostEqual(_parse_px(vt_x), cx, delta=4.0)
            self.assertAlmostEqual(_parse_px(vt_y), cy, delta=4.0)
            page.wait_for_function("() => !document.documentElement.classList.contains('theme-vt-active')", timeout=2500)

            # Rapid double click (~80ms apart) must end cleanly without stuck state
            page.click("#theme-toggle-btn")
            time.sleep(0.08)
            page.click("#theme-toggle-btn")
            page.wait_for_function("() => !document.documentElement.classList.contains('theme-vt-active')", timeout=3000)
            final_state = page.evaluate(
                """() => ({
                    theme: document.documentElement.getAttribute('data-theme'),
                    pending: App._pendingTheme || null,
                    ariaPressed: document.getElementById('theme-toggle-btn')?.getAttribute('aria-pressed'),
                    activeClass: document.documentElement.classList.contains('theme-vt-active'),
                })"""
            )
            self.assertEqual(final_state["theme"], "dark")
            self.assertEqual(final_state["ariaPressed"], "true")
            self.assertIsNone(final_state["pending"])
            self.assertFalse(final_state["activeClass"])
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_04_mobile_account_menu_measures_before_close(self) -> None:
        ctx, page, console_errs, page_errs = self._open_auth("chromium", 390, 844, "light")
        try:
            page.click("#mobile-avatar-menu-btn")
            page.wait_for_selector("#mobile-account-menu #mobile-theme-toggle-btn", state="visible", timeout=5000)
            box = page.locator("#mobile-theme-toggle-btn").bounding_box()
            assert box is not None
            cx = box["x"] + box["width"] / 2
            cy = box["y"] + box["height"] / 2

            page.click("#mobile-theme-toggle-btn")
            page.wait_for_function("() => document.documentElement.getAttribute('data-theme') === 'dark'", timeout=2000)
            menu_closed = page.evaluate("() => !document.getElementById('mobile-account-menu')")
            vt_x = page.evaluate("() => document.documentElement.style.getPropertyValue('--theme-vt-x')")
            vt_y = page.evaluate("() => document.documentElement.style.getPropertyValue('--theme-vt-y')")
            self.assertTrue(menu_closed)
            self.assertAlmostEqual(_parse_px(vt_x), cx, delta=6.0)
            self.assertAlmostEqual(_parse_px(vt_y), cy, delta=6.0)
            page.wait_for_function("() => !document.documentElement.classList.contains('theme-vt-active')", timeout=2500)
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_05_reduced_motion_skips_view_transition(self) -> None:
        ctx, page, console_errs, page_errs = self._open_auth("chromium", 1280, 800, "light")
        try:
            page.emulate_media(reduced_motion="reduce")
            page.evaluate(
                """() => {
                    window.__vtCalls = 0;
                    const orig = document.startViewTransition;
                    document.startViewTransition = function(...args) {
                        window.__vtCalls += 1;
                        return orig ? orig.apply(this, args) : undefined;
                    };
                }"""
            )
            page.click("#theme-toggle-btn")
            res = page.evaluate(
                """() => ({
                    theme: document.documentElement.getAttribute('data-theme'),
                    vtCalls: window.__vtCalls,
                    activeClass: document.documentElement.classList.contains('theme-vt-active'),
                    hasSpin: Boolean(document.querySelector('#theme-toggle-btn svg.theme-icon-spin')),
                })"""
            )
            self.assertEqual(res["theme"], "dark")
            self.assertEqual(res["vtCalls"], 0)
            self.assertFalse(res["activeClass"])
            self.assertFalse(res["hasSpin"])
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
