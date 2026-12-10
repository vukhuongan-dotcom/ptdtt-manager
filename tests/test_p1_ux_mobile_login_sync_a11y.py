#!/usr/bin/env python3
"""Automated E2E + contract tests for P1 UX upgrade (FEAT-276..279):
1) FEAT-276 (P1-1): Mobile Header Compact <= 240px on Tab Lich mo tuan (390x844 Light & Dark #0C1022),
   0px overflow, >= 44px touch targets, Filter & Summary Bottom Sheets, Desktop 1280x800 preserved.
2) FEAT-277 (P1-2): Login iOS Keychain attributes (autocapitalize=none, label[for], 44x44 toggle),
   neutral format hint after >=2 failed attempts, 15-min IDLE_TIMEOUT return-context per matching user,
   cleared on explicit logout or different user login.
3) FEAT-278 (P1-3): Visibility-aware polling across Store 10s, Notifications 15s, and EMR (incl. bugfix
   for EMR._timer stuck when timeout fires while hidden), plus zero animation-delay on Dashboard KPIs.
4) FEAT-279 (P1-4): 0 interactive div[onclick] missing role=button/tabindex=0 across js/*.js, global Enter/Space
   keyboard activation without firing on nested buttons, and single prefers-reduced-motion block in css/base.css.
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
import unittest
from datetime import datetime, timedelta, timezone

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _vn_weekday_date_iso() -> str:
    d = datetime.now(timezone(timedelta(hours=7))).date()
    while d.weekday() >= 5:
        d = d - timedelta(days=1)
    return d.isoformat()


class TestP1UxMobileLoginSyncA11y(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_p1_ux_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
        data_dir = cls.tmp_root / "data"
        log_dir = cls.tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)

        cat_src = REPO_ROOT / "data" / "procedure_catalog_2026_v1.json"
        if cat_src.exists():
            (data_dir / "procedure_catalog_2026_v1.json").write_bytes(cat_src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "p1-ux-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_actual = datetime.now(timezone(timedelta(hours=7))).date().isoformat()
        today_iso = _vn_weekday_date_iso()
        mon_dt = datetime.strptime(today_actual, "%Y-%m-%d").date()
        mon_dt = mon_dt - timedelta(days=mon_dt.weekday())
        wk_key = mon_dt.isoformat()

        synth_staff = copy.deepcopy(src_db.get("staff") or [])[:10]
        synth_rooms = copy.deepcopy(src_db.get("rooms") or [])[:4] or [
            {"id": 1, "name": "Phòng 705", "floor": "T7", "beds": 6, "doctorIds": [1, 2]}
        ]
        doc1 = synth_staff[0]["id"] if synth_staff else 1
        doc2 = synth_staff[1]["id"] if len(synth_staff) > 1 else 2

        synth_surgeries = [
            {
                "id": 9201,
                "date": today_actual,
                "patientName": "BN KIỂM THỬ P1 MỘT",
                "birthYear": 1971,
                "surgeryType": "chuongtrinh",
                "approachType": "noisoi",
                "mainSurgeon": doc1,
                "assistSurgeon1": doc2,
                "diagnosis": "U đại tràng phải",
                "method": "Phẫu thuật nội soi cắt đại tràng phải",
                "isTestSandboxCase": False,
            },
            {
                "id": 9202,
                "date": today_actual,
                "patientName": "BN KIỂM THỬ P1 ROBOT",
                "birthYear": 1965,
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "H",
                "robotCaseSlot": "Ca 1",
                "mainSurgeon": doc2,
                "assistSurgeon1": doc1,
                "diagnosis": "U trực tràng giữa",
                "method": "Phẫu thuật Robot cắt trước thấp",
                "isTestSandboxCase": False,
            },
        ]

        synth_research = [
            {
                "id": 1,
                "doctorId": doc1,
                "topic": "Chuyên đề CME/TME trong ung thư đại tràng",
                "date": today_iso,
                "time": "14:00",
                "duration": 45,
                "status": "completed",
            },
            {
                "id": 2,
                "doctorId": doc2,
                "topic": "Phẫu thuật Robot điều trị ung thư trực tràng",
                "date": today_iso,
                "time": "14:00",
                "duration": 45,
                "status": "registered",
            },
        ]

        db_payload = {
            "_version": 15,
            "staff": synth_staff,
            "departedStaff": [],
            "rooms": synth_rooms,
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [{"id": 1, "weekKey": wk_key, "positions": {"trucBCN": {"T2_0": doc2}}, "notes": ""}],
            "reports16h": [],
            "reports7h": [],
            "surgeries": synth_surgeries,
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": synth_research,
            "conferences": [],
            "nckhItems": [],
            "notifications": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 1},
            "_revisions": {
                "staff": 1,
                "surgeries": 1,
                "schedules": 1,
                "research": 1,
                "conferences": 1,
                "reports16h": 1,
                "robotCases": 1,
            },
        }
        data_file = data_dir / "db.json"
        data_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.test_pass_a = "P1StrongPassA2026"
        cls.test_pass_b = "P1StrongPassB2026"
        users = {
            "vkan": {
                "passwordHash": cls.sf._hash_password(cls.test_pass_a),
                "name": "Vũ Khương An",
                "title": "BSCKII.",
                "role": "BS Phó trưởng khoa",
                "staffId": doc2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "isRobotCoordinator": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "bsnt": {
                "passwordHash": cls.sf._hash_password(cls.test_pass_b),
                "name": "Bác sĩ Nội trú Test",
                "title": "BS.",
                "role": "Bác sĩ nội trú",
                "staffId": doc1,
                "isAdmin": False,
                "isSuperAdmin": False,
                "isRobotCoordinator": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")
        cls._users = users

        cls.sf.DATA_DIR = str(data_dir)
        cls.sf.DATA_FILE = str(data_file)
        cls.sf.AUTH_FILE = str(auth_file)
        cls.sf.LOG_DIR = str(log_dir)
        cls.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True

        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        port = _find_free_port()
        cls.srv = make_server("127.0.0.1", port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{port}"

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612061557"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for attr, fn in (("srv", lambda s: (s.shutdown(), s.server_close())), ("browser", lambda b: b.close()), ("pw", lambda p: p.stop())):
            obj = getattr(cls, attr, None)
            if obj is not None:
                try:
                    fn(obj)
                except Exception:
                    pass
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        if getattr(cls, "tmp_root_obj", None):
            cls.tmp_root_obj.cleanup()

    def _open_authenticated_page(self, width: int, height: int, theme: str = "light", user_key: str = "vkan"):
        u = self._users[user_key]
        token = self.sf._create_jwt(user_key, u)
        session_obj = {
            "staffId": u["staffId"],
            "username": user_key,
            "name": u["name"],
            "role": u["role"],
            "title": u["title"],
            "isAdmin": bool(u["isAdmin"]),
            "isSuperAdmin": bool(u["isSuperAdmin"]),
            "isRobotCoordinator": bool(u["isRobotCoordinator"]),
            "mustChangePassword": False,
        }
        ctx = self.browser.new_context(
            viewport={"width": width, "height": height},
            service_workers="block",
        )
        ctx.route(
            "**/api/emr*",
            lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'),
        )
        ctx.add_init_script(
            f"""
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_disable_tutorials', '1');
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on(
            "console",
            lambda m: console_errs.append(m.text)
            if (m.type == "error" and "emr.com.vn" not in (m.text or ""))
            else None,
        )
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('dashboard-page'))",
            timeout=12000,
        )
        page.evaluate(
            "(t) => { if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark'); else document.documentElement.removeAttribute('data-theme'); }",
            theme,
        )
        return ctx, page, console_errs, page_errs

    def test_01_p1_1_surgery_mobile_header_compact_and_filter_sheet(self) -> None:
        for theme in ("light", "dark"):
            ctx, page, console_errs, page_errs = self._open_authenticated_page(390, 844, theme=theme)
            try:
                page.evaluate("() => App.navigate('surgery')")
                page.wait_for_selector("#surgery-page .surgery-sticky-header", timeout=8000)

                metrics = page.evaluate(
                    """() => {
                        const header = document.querySelector('#surgery-page .surgery-sticky-header');
                        const focusCard = document.querySelector('#surgery-page .surg-day-focus-card');
                        const firstCase = document.querySelector('#surgery-page .surg-mobile-full-card');
                        const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
                        const hiddenDesktopSelectors = ['.surgery-filters-bar', '.surgery-mobile-view-toggle', '.surgery-summary-panel'];
                        const hiddenOk = hiddenDesktopSelectors.every(sel => {
                            const el = document.querySelector(sel);
                            return el && getComputedStyle(el).display === 'none';
                        });
                        const btns = Array.from(header.querySelectorAll('button')).filter(b => {
                            const r = b.getBoundingClientRect();
                            return b.getClientRects().length > 0 && r.width > 0 && getComputedStyle(b).visibility !== 'hidden';
                        });
                        const smallBtns = btns.filter(b => b.getBoundingClientRect().height < 43.5).map(b => ({
                            id: b.id, cls: b.className, h: b.getBoundingClientRect().height
                        }));
                        return {
                            headerHeight: header.getBoundingClientRect().height,
                            focusCardTop: focusCard ? focusCard.getBoundingClientRect().top : null,
                            firstCaseTop: firstCase ? firstCase.getBoundingClientRect().top : null,
                            docOverflow,
                            hiddenOk,
                            smallBtns
                        };
                    }"""
                )
                print(f"[P1-1 {theme}] mobile metrics: {metrics}")
                self.assertLessEqual(metrics["headerHeight"], 240.0, f"Mobile sticky header too tall ({theme}): {metrics}")
                self.assertTrue(metrics["hiddenOk"], f"Desktop filter blocks still visible on mobile ({theme})")
                self.assertLessEqual(metrics["docOverflow"], 0, f"Horizontal overflow on mobile ({theme}): {metrics}")
                self.assertEqual(metrics["smallBtns"], [], f"Buttons < 44px on mobile ({theme}): {metrics['smallBtns']}")
                self.assertIsNotNone(metrics["firstCaseTop"])
                self.assertLess(metrics["firstCaseTop"], 844.0, "First surgery card must be visible in first viewport")

                # Open Bottom Sheet Filter & apply type filter
                page.click("#surg-mobile-filter-btn")
                page.wait_for_selector("#surg-sheet-filter-type", timeout=5000)
                select_font = page.evaluate("() => parseFloat(getComputedStyle(document.getElementById('surg-sheet-filter-type')).fontSize)")
                self.assertGreaterEqual(select_font, 16.0)
                page.select_option("#surg-sheet-filter-type", "robot")
                page.click("#surg-sheet-apply-btn")
                page.wait_for_function(
                    "() => (document.getElementById('surg-mobile-filter-btn')?.textContent || '').includes('(1)')",
                    timeout=5000,
                )

                # Open Summary & overcol legend sheet
                page.click("#surg-mobile-summary-toggle")
                page.wait_for_selector(".surg-summary-sheet .surgery-overcol-legend", timeout=5000)
                page.evaluate("() => Modal.close()")

                self.assertEqual(console_errs, [], f"Console errors ({theme}): {console_errs}")
                self.assertEqual(page_errs, [], f"Page errors ({theme}): {page_errs}")
            finally:
                ctx.close()

        # Verify Desktop 1280x800 preserves full desktop controls
        dctx, dpage, d_ce, d_pe = self._open_authenticated_page(1280, 800, theme="light")
        try:
            dpage.evaluate("() => App.navigate('surgery')")
            dpage.wait_for_selector("#surgery-page .surgery-filters-bar", timeout=8000)
            desktop_ok = dpage.evaluate(
                """() => {
                    const bar = document.querySelector('#surgery-page .surgery-filters-bar');
                    const panel = document.querySelector('#surgery-page .surgery-summary-panel');
                    const mobBtn = document.getElementById('surg-mobile-filter-btn');
                    return {
                        barVisible: Boolean(bar && getComputedStyle(bar).display !== 'none'),
                        panelVisible: Boolean(panel && getComputedStyle(panel).display !== 'none'),
                        mobBtnHidden: Boolean(mobBtn && getComputedStyle(mobBtn).display === 'none'),
                    };
                }"""
            )
            self.assertEqual(desktop_ok, {"barVisible": True, "panelVisible": True, "mobBtnHidden": True})
            self.assertEqual(d_ce, [])
            self.assertEqual(d_pe, [])
        finally:
            dctx.close()

    def test_02_p1_2_login_ios_keychain_toggle_hint_and_idle_return_context(self) -> None:
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        ctx.route(
            "**/api/emr*",
            lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'),
        )
        ctx.route(
            "**/api/auth/local-session*",
            lambda r: r.fulfill(status=403, content_type="application/json", body='{"error":"disabled in login test"}'),
        )
        ctx.add_init_script(
            f"""
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_disable_tutorials', '1');
            """
        )
        page = ctx.new_page()
        try:
            page.goto(self.base_url + "/", wait_until="load")
            page.wait_for_selector("#login-form", timeout=8000)

            attrs = page.evaluate(
                """() => {
                    const u = document.getElementById('login-username');
                    const p = document.getElementById('login-password');
                    const lu = document.querySelector('label[for="login-username"]');
                    const lp = document.querySelector('label[for="login-password"]');
                    const tog = document.getElementById('login-pw-toggle');
                    const rect = tog.getBoundingClientRect();
                    return {
                        autocapitalize: u.getAttribute('autocapitalize'),
                        autocorrect: u.getAttribute('autocorrect'),
                        spellcheck: u.getAttribute('spellcheck'),
                        uAuto: u.getAttribute('autocomplete'),
                        pAuto: p.getAttribute('autocomplete'),
                        hasLabelU: Boolean(lu),
                        hasLabelP: Boolean(lp),
                        togW: rect.width,
                        togH: rect.height,
                        pFontSize: parseFloat(getComputedStyle(p).fontSize),
                    };
                }"""
            )
            self.assertEqual(attrs["autocapitalize"], "none")
            self.assertEqual(attrs["autocorrect"], "off")
            self.assertEqual(attrs["spellcheck"], "false")
            self.assertEqual(attrs["uAuto"], "username")
            self.assertEqual(attrs["pAuto"], "current-password")
            self.assertTrue(attrs["hasLabelU"] and attrs["hasLabelP"])
            self.assertGreaterEqual(attrs["togW"], 44.0)
            self.assertGreaterEqual(attrs["togH"], 44.0)
            self.assertGreaterEqual(attrs["pFontSize"], 16.0)

            # Toggle password visibility
            page.fill("#login-password", "SecretTest123")
            page.click("#login-pw-toggle")
            self.assertEqual(page.get_attribute("#login-password", "type"), "text")
            self.assertEqual(page.get_attribute("#login-pw-toggle", "aria-pressed"), "true")
            page.click("#login-pw-toggle")
            self.assertEqual(page.get_attribute("#login-password", "type"), "password")

            # 2 consecutive wrong attempts show neutral format hint
            page.fill("#login-username", "nonexistent_user_1")
            page.fill("#login-password", "WrongPass999")
            page.click("#login-form button[type='submit']")
            page.wait_for_selector("#login-error.show", timeout=5000)
            self.assertFalse(page.evaluate("() => document.getElementById('login-hint').classList.contains('show')"))

            page.click("#login-form button[type='submit']")
            page.wait_for_selector("#login-hint.show", timeout=5000)
            hint_text = page.text_content("#login-hint") or ""
            self.assertIn("viết thường", hint_text)

            # Real login as vkan -> navigate to surgery -> simulate 15-min IDLE_TIMEOUT (stay alive at 11m, warn at 14m, logout at 16m)
            page.fill("#login-username", "vkan")
            page.fill("#login-password", self.test_pass_a)
            page.click("#login-form button[type='submit']")
            page.wait_for_function(
                "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('dashboard-page'))",
                timeout=12000,
            )
            page.evaluate("() => App.navigate('surgery')")
            page.wait_for_selector("#surgery-page", timeout=5000)

            still_active_at_11m = page.evaluate(
                """() => {
                    localStorage.setItem(App._IDLE_KEY, String(Date.now() - 11 * 60 * 1000));
                    App._checkIdle();
                    return {
                        loggedIn: Auth.isLoggedIn(),
                        warnBar: document.getElementById('idle-warning-bar') !== null,
                        page: App.currentPage,
                    };
                }"""
            )
            self.assertEqual(still_active_at_11m, {"loggedIn": True, "warnBar": False, "page": "surgery"})

            warned_at_14m = page.evaluate(
                """() => {
                    localStorage.setItem(App._IDLE_KEY, String(Date.now() - (14 * 60 * 1000 + 15000)));
                    App._checkIdle();
                    return {
                        loggedIn: Auth.isLoggedIn(),
                        warnBar: document.getElementById('idle-warning-bar') !== null,
                    };
                }"""
            )
            self.assertEqual(warned_at_14m, {"loggedIn": True, "warnBar": True})

            page.evaluate(
                """() => {
                    localStorage.setItem(App._IDLE_KEY, String(Date.now() - 16 * 60 * 1000));
                    App._checkIdle();
                }"""
            )
            page.wait_for_selector("#login-error.is-warning.show", timeout=5000)
            self.assertIn("(15 phút)", page.text_content("#login-error") or "")
            self.assertEqual(page.input_value("#login-username"), "vkan")

            # Re-login with same user returns to 'surgery'
            page.fill("#login-password", self.test_pass_a)
            page.click("#login-form button[type='submit']")
            page.wait_for_selector("#surgery-page", timeout=10000)
            self.assertEqual(page.evaluate("() => App.currentPage"), "surgery")

            # Simulate idle again from 'surgery', but different user logs in -> must land on 'dashboard'
            page.evaluate(
                """() => {
                    localStorage.setItem(App._IDLE_KEY, String(Date.now() - 16 * 60 * 1000));
                    App._checkIdle();
                }"""
            )
            page.wait_for_selector("#login-form", timeout=5000)
            page.fill("#login-username", "bsnt")
            page.fill("#login-password", self.test_pass_b)
            page.click("#login-form button[type='submit']")
            page.wait_for_selector("#dashboard-page", timeout=10000)
            self.assertEqual(page.evaluate("() => App.currentPage"), "dashboard")

            # Explicit logout clears return context even if same user logs back in
            page.evaluate("() => { Auth.logout(); App.showLogin(); }")
            page.wait_for_selector("#login-form", timeout=5000)
            self.assertEqual(page.evaluate("() => sessionStorage.getItem('ptdtt_return_context')"), None)
        finally:
            ctx.close()

    def test_03_p1_3_visibility_aware_sync_and_dashboard_no_delay(self) -> None:
        ctx, page, console_errs, page_errs = self._open_authenticated_page(1280, 800, theme="light")
        try:
            # Verify 0 animation-delay elements on Dashboard KPIs/widgets
            delayed_cnt = page.evaluate(
                """() => {
                    return Array.from(document.querySelectorAll('#dashboard-page .slide-up')).filter(el => {
                        const d = parseFloat(getComputedStyle(el).animationDelay || '0');
                        return d > 0.001 || (el.getAttribute('style') || '').includes('animation-delay');
                    }).length;
                }"""
            )
            self.assertEqual(delayed_cnt, 0, "Dashboard KPIs/widgets still have animation-delay")

            # Verify Store, Notifications, EMR pause when hidden & EMR does not deadlock timer
            sync_result = page.evaluate(
                """async () => {
                    let hiddenState = false;
                    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hiddenState });
                    Object.defineProperty(document, 'visibilityState', {
                        configurable: true,
                        get: () => (hiddenState ? 'hidden' : 'visible')
                    });

                    // Spy counters
                    let versionCalls = 0;
                    const origApi = Store._api.bind(Store);
                    Store._api = (url, opts) => {
                        if (String(url).includes('/api/data/version')) versionCalls += 1;
                        return origApi(url, opts);
                    };

                    let bellCalls = 0;
                    const origBell = Notifications.updateBell.bind(Notifications);
                    Notifications.updateBell = () => { bellCalls += 1; return origBell(); };

                    let emrCalls = 0;
                    EMR.fetchData = async () => { emrCalls += 1; EMR._lastFetch = new Date(); return { totalAll: 0 }; };

                    // Re-arm EMR cleanly with fake short interval
                    EMR.refreshInterval = 80;
                    EMR.startAutoRefresh();
                    await new Promise(r => setTimeout(r, 20));
                    const emrAfterStart = emrCalls;

                    // Hide tab: Store._checkForUpdates + Notifications tick + EMR timer firing while hidden
                    hiddenState = true;
                    Store._lastVersionCheckAt = 0;
                    Store._checkForUpdates();
                    document.dispatchEvent(new Event('visibilitychange'));
                    await new Promise(r => setTimeout(r, 120));
                    const versionWhileHidden = versionCalls;
                    const emrTimerWhileHidden = EMR._timer;
                    const emrWhileHidden = emrCalls - emrAfterStart;

                    // Unhide tab: should resume/catch up cleanly without stuck _timer
                    Notifications._lastBellSyncAt = Date.now() - 10000;
                    hiddenState = false;
                    EMR._lastFetch = new Date(Date.now() - 1000);
                    Store._lastVersionCheckAt = 0;
                    document.dispatchEvent(new Event('visibilitychange'));
                    await new Promise(r => setTimeout(r, 120));

                    Store._api = origApi;
                    Notifications.updateBell = origBell;

                    return {
                        versionWhileHidden,
                        emrTimerWhileHidden,
                        emrWhileHidden,
                        versionAfterUnhide: versionCalls,
                        bellAfterUnhide: bellCalls,
                        emrAfterUnhide: emrCalls - emrAfterStart,
                    };
                }"""
            )
            print(f"[P1-3] visibility sync result: {sync_result}")
            self.assertEqual(sync_result["versionWhileHidden"], 0)
            self.assertIsNone(sync_result["emrTimerWhileHidden"])
            self.assertEqual(sync_result["emrWhileHidden"], 0)
            self.assertGreaterEqual(sync_result["versionAfterUnhide"], 1)
            self.assertGreaterEqual(sync_result["bellAfterUnhide"], 1)
            self.assertGreaterEqual(sync_result["emrAfterUnhide"], 1)
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_04_p1_4_a11y_div_onclick_keyboard_and_single_reduced_motion(self) -> None:
        # 1) Static contract: zero interactive div[onclick] without role="button" and tabindex="0"
        js_dir = REPO_ROOT / "js"
        missing_role = []
        missing_tabindex = []
        div_onclick_re = re.compile(r"<div\b[^>]*\bonclick=")
        for js_file in sorted(js_dir.glob("*.js")):
            text = js_file.read_text(encoding="utf-8")
            for idx, line in enumerate(text.splitlines(), 1):
                if div_onclick_re.search(line):
                    if 'onclick="event.stopPropagation()"' in line:
                        continue
                    if 'role="button"' not in line:
                        missing_role.append(f"{js_file.name}:{idx}: {line.strip()[:90]}")
                    if 'tabindex="0"' not in line:
                        missing_tabindex.append(f"{js_file.name}:{idx}: {line.strip()[:90]}")
        self.assertEqual(missing_role, [], f"div[onclick] missing role=button: {missing_role}")
        self.assertEqual(missing_tabindex, [], f"div[onclick] missing tabindex=0: {missing_tabindex}")

        # 2) css/base.css must contain exactly 1 @media (prefers-reduced-motion: reduce) block
        base_css = (REPO_ROOT / "css" / "base.css").read_text(encoding="utf-8")
        self.assertEqual(base_css.count("@media (prefers-reduced-motion: reduce)"), 1)

        # 3) Live Playwright keyboard test: Enter/Space activates [role="button"][tabindex="0"][onclick] without inline onkeydown,
        #    and Enter on a nested <button> does NOT trigger the outer card's onclick handler.
        ctx, page, console_errs, page_errs = self._open_authenticated_page(1280, 800, theme="light")
        try:
            page.evaluate("() => App.navigate('research')")
            page.wait_for_selector(".rsch-stat-card.rsch-pending[role='button'][tabindex='0']", timeout=8000)
            page.focus(".rsch-stat-card.rsch-pending")
            page.keyboard.press("Enter")
            page.wait_for_function("() => ResearchPage.statusFilter === 'pending'", timeout=5000)

            page.focus(".rsch-stat-card.rsch-done")
            page.keyboard.press(" ")
            page.wait_for_function("() => ResearchPage.statusFilter === 'done'", timeout=5000)

            # Test nested child button protection on visible desktop surgery card
            page.evaluate("() => App.navigate('surgery')")
            page.wait_for_selector("#surgery-page .surgery-scroll-zone .surgery-card[role='button'][tabindex='0']", timeout=8000)
            nested_ok = page.evaluate(
                """() => {
                    const card = document.querySelector("#surgery-page .surgery-scroll-zone .surgery-card[role='button'][tabindex='0']");
                    if (!card) return null;
                    let cardClicks = 0;
                    card.addEventListener('click', () => { cardClicks += 1; }, true);
                    const childBtn = document.createElement('button');
                    childBtn.type = 'button';
                    childBtn.textContent = 'Child';
                    card.appendChild(childBtn);
                    childBtn.focus();
                    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
                    childBtn.dispatchEvent(ev);
                    const propagated = cardClicks;
                    childBtn.remove();
                    return { propagated };
                }"""
            )
            self.assertEqual(nested_ok, {"propagated": 0})
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
