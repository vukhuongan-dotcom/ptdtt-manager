#!/usr/bin/env python3
"""
E2E Chromium + WebKit Test Suite for BUG-287:
- Verifies iOS standalone PWA safe-area-inset-top (--safe-top / --safe-bottom) handling:
  1) Standard browser (--safe-top: 0px): .mobile-header = 52px, ::before = 0px, 0px overflow.
  2) iPhone Air standalone simulation (--safe-top: 68px; --safe-bottom: 34px) on 420x912 & 360x800
     across Light & Dark (#0C1022) in BOTH Chromium and WebKit:
     - .mobile-header top === 0, height === 120px (52 + 68)
     - .mobile-header::before height === 68px, contrast bg rgb(29, 35, 87) Light / rgb(12, 16, 34) Dark
     - .mobile-header-logo, #mobile-header-title & every button in .mobile-header-right within y=[68..120],
       button height >= 44px & clickable
     - .main-content .page-header top >= 120px (never clipped under fixed header)
     - Top-anchored overlays (.network-status-banner, .notif-panel, #idle-warning-bar, .login-theme-toggle)
       all respect --safe-top offset
     - 0px horizontal overflow, 0 console/page errors.
"""

from __future__ import annotations

import copy
import importlib
import json
import os
import pathlib
import re
import shutil
import socket
import tempfile
import threading
import unittest
import uuid

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestBug287IosPwaSafeAreaTop(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug287_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "bug287-unit-test-secret-2026-ptdtt-safe"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in os.sys.path:
            os.sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in os.sys.modules:
            cls.sf = importlib.reload(os.sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.sroutes = importlib.import_module("surgery_approval_routes")

        cls.pw_hash = cls.sf._hash_password("Bug287Test!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612062240"

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

        cls._setup_server()

    @classmethod
    def _setup_server(cls) -> None:
        case_dir = cls.tmp_root / f"srv_{uuid.uuid4().hex[:8]}"
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", data_dir / "procedure_catalog_2026_v1.json")

        cfg = copy.deepcopy(cls.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["sandboxOnlyMode"] = False
        cfg["rolloutAccessMode"] = "all_staff"

        db_payload = {
            "_version": 10,
            "staff": [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
            ],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "surgeries": [],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "robotCases": [],
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 50, "surgeries": 100, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "surgeriesTrash": 1, "notifications": 1, "robotCases": 1, "robotConfig": 1},
        }
        db_file = data_dir / "db.json"
        db_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        users = {
            "vkan": {
                "passwordHash": cls.pw_hash, "name": "Vũ Khương An", "title": "BSCKII",
                "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True,
                "mustChangePassword": False, "disabled": False, "sessionEpoch": 1,
            },
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.sf.BASE_DIR = str(REPO_ROOT)
        cls.sf.DATA_DIR = str(data_dir)
        cls.sf.DATA_FILE = str(db_file)
        cls.sf.AUTH_FILE = str(auth_file)
        cls.sf.LOG_DIR = str(log_dir)
        cls.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True
        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        cls.users = users
        cls.port = _find_free_port()
        cls.srv = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.srv.shutdown()
            cls.srv_thread.join(timeout=5)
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

    def _open_mobile_app(self, browser_name: str, width: int, height: int, theme: str, *, logged_in: bool = True):
        browser = self.browsers[browser_name]
        ctx = browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        ctx.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"patients":[]}'))

        if logged_in:
            u = self.users["vkan"]
            token = self.sf._create_jwt("vkan", u)
            session_obj = {
                "staffId": u["staffId"],
                "username": "vkan",
                "name": u["name"],
                "role": u["role"],
                "title": u["title"],
                "isAdmin": u["isAdmin"],
                "isSuperAdmin": u["isSuperAdmin"],
                "mustChangePassword": False,
            }
            ctx.add_init_script(f"""
                localStorage.setItem('ptdtt_cache_ver', '2609281105');
                localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
                localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
                sessionStorage.setItem('ptdtt_jwt', {json.dumps(token)});
                localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
                sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            """)
        else:
            ctx.add_init_script(f"""
                localStorage.setItem('ptdtt_cache_ver', '2609281105');
                localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
                localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            """)

        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        if logged_in:
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=10000)
            page.wait_for_selector("#mobile-header", state="visible", timeout=5000)
        else:
            page.wait_for_selector(".login-theme-toggle", state="visible", timeout=5000)
        page.evaluate(f"() => document.documentElement.setAttribute('data-theme', {json.dumps(theme)})")
        page.wait_for_timeout(120)
        return ctx, page, console_errs, page_errs

    def test_01_bundle_calc_preserved_and_zero_safe_area_regression(self) -> None:
        """TC-287-01: Bundle CSS preserves calc spacing, and safe-top=0px preserves exact 52px header on Chromium & WebKit."""
        bundle = (REPO_ROOT / "css" / "app.bundle.css").read_text(encoding="utf-8")
        self.assertIn("height:calc(52px + var(--safe-top,0px) + var(--ios-standalone-top-extra,0px))", bundle)
        self.assertIn(".mobile-header::before{", bundle)

        for eng in ("chromium", "webkit"):
            for vp in ((360, 800), (390, 844), (420, 912)):
                with self.subTest(engine=eng, vp=vp):
                    ctx, page, console_errs, page_errs = self._open_mobile_app(eng, vp[0], vp[1], "light")
                    try:
                        m = page.evaluate("""() => {
                            const hdr = document.getElementById('mobile-header');
                            const r = hdr.getBoundingClientRect();
                            const bef = getComputedStyle(hdr, '::before');
                            return {
                                top: Math.round(r.top),
                                height: Math.round(r.height),
                                beforeHeight: Math.round(parseFloat(bef.height || '0')),
                                overflow: document.documentElement.scrollWidth - window.innerWidth,
                            };
                        }""")
                        self.assertEqual(m["top"], 0)
                        self.assertEqual(m["height"], 52)
                        self.assertEqual(m["beforeHeight"], 0)
                        self.assertLessEqual(m["overflow"], 1)
                        self.assertEqual(console_errs, [])
                        self.assertEqual(page_errs, [])
                    finally:
                        ctx.close()

    def test_02_iphone_air_standalone_safe_area_top_chromium_and_webkit_light_dark(self) -> None:
        """TC-287-02: Simulate iPhone Air (--safe-top: 68px; --safe-bottom: 34px) across 420x912 & 360x800, Light & Dark #0C1022."""
        for eng in ("chromium", "webkit"):
            for vp in ((420, 912), (360, 800)):
                for theme in ("light", "dark"):
                    with self.subTest(engine=eng, vp=vp, theme=theme):
                        ctx, page, console_errs, page_errs = self._open_mobile_app(eng, vp[0], vp[1], theme)
                        try:
                            m = page.evaluate("""() => {
                                document.documentElement.style.setProperty('--safe-top', '68px');
                                document.documentElement.style.setProperty('--safe-bottom', '34px');

                                // Make top-anchored overlays temporarily inspectable for offset verification
                                const netBanner = document.createElement('div');
                                netBanner.className = 'network-status-banner offline';
                                document.body.appendChild(netBanner);

                                const idleBar = document.createElement('div');
                                idleBar.id = 'idle-warning-bar';
                                idleBar.textContent = 'Test idle';
                                document.body.appendChild(idleBar);

                                const np = document.createElement('div');
                                np.className = 'notif-panel';
                                np.style.display = 'block';
                                document.body.appendChild(np);

                                const hdr = document.getElementById('mobile-header');
                                const hdrRect = hdr.getBoundingClientRect();
                                const bef = getComputedStyle(hdr, '::before');
                                const logoRect = hdr.querySelector('.mobile-header-logo').getBoundingClientRect();
                                const titleRect = document.getElementById('mobile-header-title').getBoundingClientRect();
                                const btns = Array.from(hdr.querySelectorAll('.mobile-header-right button')).map(b => {
                                    const r = b.getBoundingClientRect();
                                    return { cls: b.className, top: r.top, bottom: r.bottom, height: r.height, width: r.width };
                                });
                                const pageHdr = document.querySelector('.main-content .page-header');
                                const pageHdrRect = pageHdr ? pageHdr.getBoundingClientRect() : null;

                                const netTop = parseFloat(getComputedStyle(netBanner).top);
                                const npTop = parseFloat(getComputedStyle(np).top);
                                const idlePadTop = parseFloat(getComputedStyle(idleBar).paddingTop);

                                netBanner.remove();
                                idleBar.remove();
                                np.remove();

                                return {
                                    hdrTop: Math.round(hdrRect.top),
                                    hdrHeight: Math.round(hdrRect.height),
                                    beforeHeight: Math.round(parseFloat(bef.height || '0')),
                                    beforeBg: bef.backgroundColor,
                                    logoTop: logoRect.top,
                                    logoBottom: logoRect.bottom,
                                    titleTop: titleRect.top,
                                    titleBottom: titleRect.bottom,
                                    titleText: document.getElementById('mobile-header-title').textContent.trim(),
                                    btns,
                                    pageHdrTop: pageHdrRect ? pageHdrRect.top : null,
                                    netTop,
                                    npTop,
                                    idlePadTop,
                                    overflow: document.documentElement.scrollWidth - window.innerWidth,
                                };
                            }""")

                            self.assertEqual(m["hdrTop"], 0)
                            self.assertEqual(m["hdrHeight"], 120)
                            self.assertEqual(m["beforeHeight"], 68)
                            expected_bg = "rgb(255, 255, 255)" if theme == "light" else "rgb(12, 16, 34)"
                            self.assertEqual(m["beforeBg"], expected_bg)

                            self.assertGreaterEqual(m["logoTop"], 68)
                            self.assertLessEqual(m["logoBottom"], 120)
                            self.assertGreaterEqual(m["titleTop"], 68)
                            self.assertLessEqual(m["titleBottom"], 120)
                            self.assertGreater(len(m["titleText"]), 0)

                            self.assertGreaterEqual(len(m["btns"]), 4)
                            for b in m["btns"]:
                                self.assertGreaterEqual(b["top"], 68, f"Button clipped above safe-top: {b}")
                                self.assertLessEqual(b["bottom"], 120, f"Button overflows header bottom: {b}")
                                self.assertGreaterEqual(b["height"], 44, f"Touch target < 44px: {b}")

                            # Real click check on search button
                            page.click(".mobile-search-btn")
                            page.wait_for_selector(".search-overlay.active", state="visible", timeout=3000)
                            page.keyboard.press("Escape")
                            page.wait_for_timeout(100)

                            self.assertIsNotNone(m["pageHdrTop"])
                            self.assertGreaterEqual(m["pageHdrTop"], 120)
                            self.assertEqual(round(m["netTop"]), 126)
                            self.assertEqual(round(m["npTop"]), 120)
                            self.assertEqual(round(m["idlePadTop"]), 78)
                            self.assertLessEqual(m["overflow"], 1)
                            self.assertEqual(console_errs, [])
                            self.assertEqual(page_errs, [])
                        finally:
                            ctx.close()

    def test_03_login_theme_toggle_respects_safe_top(self) -> None:
        """TC-287-03: Login theme toggle shifts down by --safe-top on WebKit & Chromium."""
        for eng in ("chromium", "webkit"):
            with self.subTest(engine=eng):
                ctx, page, console_errs, page_errs = self._open_mobile_app(eng, 420, 912, "light", logged_in=True)
                try:
                    page.evaluate("() => { App.showLogin(); document.documentElement.style.setProperty('--safe-top', '68px'); }")
                    page.wait_for_selector(".login-theme-toggle", state="visible", timeout=5000)
                    top_val = page.evaluate("""() => {
                        const btn = document.querySelector('.login-theme-toggle');
                        return parseFloat(getComputedStyle(btn).top);
                    }""")
                    self.assertEqual(round(top_val), 88)
                    self.assertEqual(console_errs, [])
                    self.assertEqual(page_errs, [])
                finally:
                    ctx.close()

    def test_04_ios_standalone_pwa_extra_top_clearance_and_meta_tags(self) -> None:
        """TC-306-01: iOS 26 standalone PWA extra top clearance (12px), Light #FFFFFF / Dark #0C1022 ::before & meta tags."""
        html_text = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('<meta name="apple-mobile-web-app-status-bar-style" content="default">', html_text)
        self.assertIn('<meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)">', html_text)
        self.assertIn('<meta name="theme-color" content="#0C1022" media="(prefers-color-scheme: dark)">', html_text)

        manifest_data = json.loads((REPO_ROOT / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest_data.get("theme_color"), "#FFFFFF")

        for eng in ("chromium", "webkit"):
            for vp in ((420, 912), (360, 800)):
                for theme in ("light", "dark"):
                    with self.subTest(engine=eng, vp=vp, theme=theme):
                        ctx, page, console_errs, page_errs = self._open_mobile_app(eng, vp[0], vp[1], theme)
                        try:
                            m = page.evaluate("""(th) => {
                                document.documentElement.classList.add('ios-standalone-pwa');
                                document.documentElement.style.setProperty('--safe-top', '68px');
                                document.documentElement.style.setProperty('--safe-bottom', '34px');
                                App._updateMetaThemeColor(th);

                                const netBanner = document.createElement('div');
                                netBanner.className = 'network-status-banner offline';
                                document.body.appendChild(netBanner);

                                const np = document.createElement('div');
                                np.className = 'notif-panel';
                                np.style.display = 'block';
                                document.body.appendChild(np);

                                const acctMenu = document.createElement('div');
                                acctMenu.className = 'mobile-account-menu';
                                document.body.appendChild(acctMenu);

                                const hdr = document.getElementById('mobile-header');
                                const hdrRect = hdr.getBoundingClientRect();
                                const bef = getComputedStyle(hdr, '::before');
                                const logoRect = hdr.querySelector('.mobile-header-logo').getBoundingClientRect();
                                const titleRect = document.getElementById('mobile-header-title').getBoundingClientRect();
                                const btns = Array.from(hdr.querySelectorAll('.mobile-header-right button')).map(b => {
                                    const r = b.getBoundingClientRect();
                                    return { cls: b.className, top: r.top, bottom: r.bottom, height: r.height };
                                });
                                const pageHdr = document.querySelector('.main-content .page-header');
                                const pageHdrRect = pageHdr ? pageHdr.getBoundingClientRect() : null;
                                const metaColors = Array.from(document.querySelectorAll('meta[name="theme-color"]'))
                                    .map(el => el.getAttribute('content'));

                                const netTop = parseFloat(getComputedStyle(netBanner).top);
                                const npTop = parseFloat(getComputedStyle(np).top);
                                const acctTop = parseFloat(getComputedStyle(acctMenu).top);

                                netBanner.remove();
                                np.remove();
                                acctMenu.remove();

                                return {
                                    hdrTop: Math.round(hdrRect.top),
                                    hdrHeight: Math.round(hdrRect.height),
                                    beforeHeight: Math.round(parseFloat(bef.height || '0')),
                                    beforeBg: bef.backgroundColor,
                                    logoTop: logoRect.top,
                                    logoBottom: logoRect.bottom,
                                    titleTop: titleRect.top,
                                    titleBottom: titleRect.bottom,
                                    btns,
                                    pageHdrTop: pageHdrRect ? pageHdrRect.top : null,
                                    netTop,
                                    npTop,
                                    acctTop,
                                    metaColors,
                                    overflow: document.documentElement.scrollWidth - window.innerWidth,
                                };
                            }""", theme)

                            self.assertEqual(m["hdrTop"], 0)
                            self.assertEqual(m["hdrHeight"], 132)
                            self.assertEqual(m["beforeHeight"], 80)
                            expected_bg = "rgb(255, 255, 255)" if theme == "light" else "rgb(12, 16, 34)"
                            self.assertEqual(m["beforeBg"], expected_bg)
                            expected_meta = "#FFFFFF" if theme == "light" else "#0C1022"
                            self.assertEqual(m["metaColors"], [expected_meta, expected_meta])

                            self.assertGreaterEqual(m["logoTop"], 80)
                            self.assertLessEqual(m["logoBottom"], 132)
                            self.assertGreaterEqual(m["titleTop"], 80)
                            self.assertLessEqual(m["titleBottom"], 132)

                            self.assertGreaterEqual(len(m["btns"]), 4)
                            for b in m["btns"]:
                                self.assertGreaterEqual(b["top"], 80, f"Button within iOS 26 blur zone: {b}")
                                self.assertLessEqual(b["bottom"], 132, f"Button overflows header bottom: {b}")
                                self.assertGreaterEqual(b["height"], 44, f"Touch target < 44px: {b}")

                            self.assertIsNotNone(m["pageHdrTop"])
                            self.assertGreaterEqual(m["pageHdrTop"], 132)
                            self.assertEqual(round(m["netTop"]), 138)
                            self.assertEqual(round(m["npTop"]), 132)
                            self.assertEqual(round(m["acctTop"]), 136)
                            self.assertLessEqual(m["overflow"], 1)
                            self.assertEqual(console_errs, [])
                            self.assertEqual(page_errs, [])
                        finally:
                            ctx.close()


if __name__ == "__main__":
    unittest.main()
