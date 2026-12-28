#!/usr/bin/env python3
"""
E2E, Layout, Lazy-Load, RBAC & Multi-Browser Verification Suite for FEAT-377:
4-Tab Surgery Statistics Redesign (overview, radar, summary, disease_model).
- Chromium & WebKit across Desktop (1440x900, 1280x720) & Mobile (390x844, 360x800)
- Light & Dark (#0C1022) themes
- Captures 2 Desktop Light/Dark screenshots when PTDTT_FEAT377_SCREENSHOT_DIR is set
  (defaults to the active QA artifact directory if present in env or skips gracefully).
"""

from __future__ import annotations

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

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
DEFAULT_SCREENSHOT_DIR = os.environ.get("PTDTT_FEAT377_SCREENSHOT_DIR", "").strip()


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeatSstatsRedesign(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat377_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", boot_dir / "data" / "procedure_catalog_2026_v1.json")
        shutil.copy2(REPO_ROOT / "data" / "disease_taxonomy_2026.json", boot_dir / "data" / "disease_taxonomy_2026.json")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat377-unit-test-secret-2026-ptdtt-redesign"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in os.sys.path:
            os.sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in os.sys.modules:
            cls.sf = importlib.reload(os.sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")

        cls.pw_hash = cls.sf._hash_password("Feat377Test!2026")
        users = {
            "vkan": {
                "passwordHash": cls.pw_hash,
                "name": "Vũ Khương An",
                "title": "BSCKII",
                "role": "BS Phó trưởng khoa",
                "staffId": 2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "mustChangePassword": False,
                "disabled": False,
                "sessionEpoch": 1,
            },
            "ptminh_user": {
                "passwordHash": cls.pw_hash,
                "name": "Phạm Thị Tuyết Minh",
                "title": "BSCKI",
                "role": "Bác sĩ điều trị",
                "staffId": 12,
                "isAdmin": False,
                "isSuperAdmin": False,
                "mustChangePassword": False,
                "disabled": False,
                "sessionEpoch": 1,
            },
        }
        (boot_dir / "data" / "auth.json").write_text(
            json.dumps({"users": users}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        shutil.copy2(REPO_ROOT / "data" / "db.json", boot_dir / "data" / "db.json")
        cls.users = users

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612222007"

        cls.port = _find_free_port()
        cls.srv = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.pw = sync_playwright().start()
        cls.chromium = cls.pw.chromium.launch(headless=True)
        cls.webkit = cls.pw.webkit.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for obj in (cls.chromium, cls.webkit):
            try:
                obj.close()
            except Exception:
                pass
        try:
            cls.srv.shutdown()
            cls.srv_thread.join(timeout=5)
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

    def _open_context(
        self,
        browser,
        *,
        username: str | None = "vkan",
        width: int = 1440,
        height: int = 900,
        theme: str = "light",
        block_local_session: bool = False,
    ):
        ctx = browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"patients":[]}'))
        if block_local_session:
            ctx.route(
                "**/api/auth/local-session*",
                lambda r: r.fulfill(status=401, content_type="application/json", body='{"error":"Unauthorized"}'),
            )

        chart_requests: list[str] = []

        def _track_req(req):
            if "chart.umd.min.js" in req.url:
                chart_requests.append(req.url)

        if username is not None:
            u = self.users[username]
            tok = self.sf._create_jwt(username, u)
            sess = {
                "staffId": u["staffId"],
                "username": username,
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
                localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
                localStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                sessionStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess, ensure_ascii=False))});
                sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess, ensure_ascii=False))});
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
            """)
        else:
            ctx.add_init_script(f"""
                localStorage.setItem('ptdtt_cache_ver', '2609281105');
                localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
                localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            """)

        page = ctx.new_page()
        page.on("request", _track_req)
        console_errs: list[str] = []
        page_errs: list[str] = []
        page.on(
            "console",
            lambda m: console_errs.append(m.text)
            if (m.type == "error" and "emr.com.vn" not in m.text and "local-session" not in m.text and "401" not in m.text)
            else None,
        )
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        if username is not None:
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)
        return ctx, page, console_errs, page_errs, chart_requests

    def test_01_login_screen_zero_chartjs_and_non_admin_blocked(self) -> None:
        """Chart.js is NOT loaded on login screen; non-admin cannot open #surgery-stats-page."""
        ctx, page, console_errs, page_errs, chart_reqs = self._open_context(
            self.chromium, username=None, width=1440, height=900, block_local_session=True
        )
        try:
            page.wait_for_timeout(500)
            self.assertEqual(chart_reqs, [], "Chart.js must not load on login screen")
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

        ctx, page, console_errs, page_errs, chart_reqs = self._open_context(
            self.chromium, username="ptminh_user", width=1440, height=900, block_local_session=True
        )
        try:
            res = page.evaluate("""async () => {
                await App.navigate('surgery-stats');
                const pageNow = App.currentPage;
                const el = document.getElementById('surgery-stats-page');
                const mod = await App.ensureModule('surgery-stats');
                const deniedHtml = mod ? mod.render() : '';
                return { pageNow, hasPageEl: Boolean(el), deniedHtml };
            }""")
            self.assertNotEqual(res["pageNow"], "surgery-stats")
            self.assertFalse(res["hasPageEl"], "Non-admin must not render #surgery-stats-page")
            self.assertIn("Khu Vực Quản Trị Phẫu Thuật", res["deniedHtml"])
            self.assertEqual(chart_reqs, [], "Chart.js must not load for blocked non-admin")
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_02_desktop_4tabs_overview_chartjs_custom_range_export_and_doctor_hero(self) -> None:
        """Full desktop flow on Chromium & WebKit (Light & Dark #0C1022) + screenshots."""
        for browser_name, browser in (("chromium", self.chromium), ("webkit", self.webkit)):
            for theme in ("light", "dark"):
                with self.subTest(browser=browser_name, theme=theme):
                    ctx, page, console_errs, page_errs, chart_reqs = self._open_context(
                        browser, username="vkan", width=1440, height=900, theme=theme
                    )
                    try:
                        page.evaluate("() => App.navigate('surgery-stats')")
                        page.wait_for_selector("#surgery-stats-page", timeout=15000)
                        page.wait_for_function(
                            "() => typeof Chart !== 'undefined' && Boolean(SurgeryStatsPage._trendChartInstance)",
                            timeout=15000,
                        )
                        # Wait briefly for Chart.js animation frames to settle before screenshot
                        page.wait_for_timeout(450)

                        # Capture requested 2 screenshots on Chromium 1440x900
                        if browser_name == "chromium" and DEFAULT_SCREENSHOT_DIR:
                            out_dir = pathlib.Path(DEFAULT_SCREENSHOT_DIR)
                            out_dir.mkdir(parents=True, exist_ok=True)
                            fname = f"sstats_overview_desktop_{theme}.png"
                            page.screenshot(path=str(out_dir / fname), full_page=False)

                        state = page.evaluate("""() => {
                            const tabs = Array.from(document.querySelectorAll('.sstats-view-tab'));
                            const tabRects = tabs.map(t => t.getBoundingClientRect());
                            const sameRow = tabRects.every(r => Math.abs(r.top - tabRects[0].top) <= 4);
                            const minTabH = Math.min(...tabRects.map(r => r.height));
                            const kpis = document.querySelectorAll('.sstats-ov-kpi-card');
                            const deltaTexts = Array.from(document.querySelectorAll('.sstats-ov-delta')).map(e => e.textContent.trim());
                            const axes = document.querySelectorAll('.sstats-ov-axis-row');
                            const docRows = document.querySelectorAll('.sstats-ov-doc-row');
                            const themeAttr = document.documentElement.getAttribute('data-theme');
                            const hasGenderBtn = Boolean(document.getElementById('sstats-gender-backfill-btn'));
                            const missCnt = SurgeryStatsPage._getMissingGenderSurgeries().length;
                            const menuBtn = document.getElementById('sstats-export-menu-btn');
                            return {
                                activeTab: SurgeryStatsPage.activeTab,
                                period: SurgeryStatsPage.period,
                                tabCount: tabs.length,
                                sameRow,
                                minTabH,
                                kpiCount: kpis.length,
                                deltaTexts,
                                axisCount: axes.length,
                                docRowCount: docRows.length,
                                themeAttr,
                                hasGenderBtn,
                                missCnt,
                                hasMenuBtn: Boolean(menuBtn),
                                colVerifyEnabled: Boolean(SurgeryStatsPage.COLUMN_VERIFY_ENABLED),
                                overflow1440: document.documentElement.scrollWidth > window.innerWidth,
                            };
                        }""")

                        self.assertEqual(state["activeTab"], "overview")
                        self.assertEqual(state["period"], "year")
                        self.assertEqual(state["tabCount"], 5 if state["colVerifyEnabled"] else 4)
                        self.assertTrue(state["sameRow"], "Tabs must sit on 1 row")
                        self.assertGreaterEqual(state["minTabH"], 44.0)
                        self.assertEqual(state["kpiCount"], 6)
                        self.assertGreaterEqual(state["axisCount"], 6)
                        self.assertGreater(state["docRowCount"], 0)
                        self.assertGreaterEqual(len(chart_reqs), 1, "Chart.js must lazy-load on overview")
                        self.assertTrue(state["hasMenuBtn"])
                        if state["missCnt"] > 0:
                            self.assertFalse(state["hasGenderBtn"], "#sstats-gender-backfill-btn must stay hidden when GENDER_BACKFILL_ENABLED is false")
                        for dt in state["deltaTexts"]:
                            self.assertNotIn("NaN", dt)
                            self.assertNotIn("Infinity", dt)
                        self.assertFalse(state["overflow1440"], f"Overflow at 1440px ({browser_name}/{theme})")
                        if theme == "dark":
                            self.assertEqual(state["themeAttr"], "dark")

                        # FEAT-385: Verify 12-month trend chart palette matches weekly surgery schedule tokens (--stype-*)
                        expected_palette = (
                            {
                                "chuongtrinh": "#1878B4",
                                "yeucau": "#FFC107",
                                "bankhan": "#CB242D",
                                "robot": "#B2C1FD",
                            }
                            if theme == "dark"
                            else {
                                "chuongtrinh": "#1878B4",
                                "yeucau": "#FFC107",
                                "bankhan": "#AC011A",
                                "robot": "#333C83",
                            }
                        )
                        toggled_palette = {
                            "chuongtrinh": "#1878B4",
                            "yeucau": "#FFC107",
                            "bankhan": "#AC011A" if theme == "dark" else "#CB242D",
                            "robot": "#333C83" if theme == "dark" else "#B2C1FD",
                        }
                        page.wait_for_function(
                            "() => Boolean(SurgeryStatsPage._trendChartInstance && SurgeryStatsPage._trendChartInstance.data && SurgeryStatsPage._trendChartInstance.data.datasets.length === 4)",
                            timeout=10000,
                        )
                        actual_colors = page.evaluate("""() => {
                            const out = {};
                            for (const ds of SurgeryStatsPage._trendChartInstance.data.datasets) {
                                out[ds._ovTypeKey] = String(ds.backgroundColor || '').toUpperCase();
                            }
                            return out;
                        }""")
                        self.assertEqual(
                            actual_colors,
                            expected_palette,
                            f"Trend chart palette mismatch ({browser_name}/{theme}): {actual_colors}",
                        )
                        # Toggle Light <-> Dark live and verify MutationObserver updates bar colors immediately
                        alt_theme = "light" if theme == "dark" else "dark"
                        page.evaluate("(t) => document.documentElement.setAttribute('data-theme', t)", alt_theme)
                        page.wait_for_timeout(120)
                        actual_toggled = page.evaluate("""() => {
                            const out = {};
                            for (const ds of SurgeryStatsPage._trendChartInstance.data.datasets) {
                                out[ds._ovTypeKey] = String(ds.backgroundColor || '').toUpperCase();
                            }
                            return out;
                        }""")
                        self.assertEqual(
                            actual_toggled,
                            toggled_palette,
                            f"Trend chart live theme toggle mismatch ({browser_name} {theme}->{alt_theme}): {actual_toggled}",
                        )
                        page.evaluate("(t) => document.documentElement.setAttribute('data-theme', t)", theme)
                        page.wait_for_timeout(100)

                        # Test 1280px overflow
                        page.set_viewport_size({"width": 1280, "height": 800})
                        page.wait_for_timeout(150)
                        self.assertFalse(
                            page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth"),
                            f"Overflow at 1280px ({browser_name}/{theme})",
                        )
                        page.set_viewport_size({"width": 1440, "height": 900})

                        # Unified export menu checks across all 4 tabs
                        expected_items = {
                            "overview": ("exportAttendingSummaryImage", "exportExcel"),
                            "radar": ("sstats-export-profile-btn",),
                            "summary": ("sstats-export-attending-btn", "sstats-export-excel-btn"),
                            "disease_model": ("sstats-dm-export-excel-btn", "sstats-dm-print-btn"),
                        }
                        for tab_key, tokens in expected_items.items():
                            page.evaluate("(t) => SurgeryStatsPage.setActiveTab(t)", tab_key)
                            page.click("#sstats-export-menu-btn")
                            page.wait_for_selector("#sstats-export-menu:not([hidden])", timeout=5000)
                            menu_html = page.locator("#sstats-export-menu").inner_html()
                            for tok in tokens:
                                self.assertIn(tok, menu_html, f"Missing {tok} in export menu for tab={tab_key}")
                            # Escape closes menu
                            page.keyboard.press("Escape")
                            page.wait_for_selector("#sstats-export-menu[hidden]", state="attached", timeout=5000)

                        # Back to overview: test KPI drill-down modal + search
                        page.evaluate("() => SurgeryStatsPage.setActiveTab('overview')")
                        page.wait_for_selector(".sstats-ov-kpi-card[data-ov-kpi='total']", timeout=10000)
                        page.click(".sstats-ov-kpi-card[data-ov-kpi='total']")
                        page.wait_for_selector("#sstats-drill-search", timeout=10000)
                        total_cnt_text = page.inner_text("#sstats-drill-count").strip()
                        page.fill("#sstats-drill-search", "zzzz_no_match_xyz_999")
                        page.wait_for_timeout(150)
                        self.assertIn("0", page.inner_text("#sstats-drill-count"))
                        self.assertNotEqual(total_cnt_text, "0 ca")
                        # Close modal
                        page.evaluate("() => { if (typeof Modal !== 'undefined' && Modal.close) Modal.close(); }")

                        # FEAT-387: Verify overview trend chart dynamically syncs with selected period (trendTotal === kpiTotal)
                        def _read_trend():
                            return page.evaluate("""() => {
                                const title = (document.querySelector('.sstats-ov-trend-card .sstats-ov-panel-title')?.textContent || '').trim();
                                const totalPill = (document.querySelector('.sstats-ov-trend-card .sstats-ov-pill-total')?.textContent || '').trim();
                                const kpiTotal = SurgeryStatsPage.getSurgeriesInRange().length;
                                const buckets = SurgeryStatsPage._ovTrendBuckets || [];
                                const trendTotal = buckets.reduce((acc, b) => acc + b.all.length, 0);
                                const labels = buckets.map(b => b.label);
                                return { title, totalPill, kpiTotal, trendTotal, bucketCount: buckets.length, labels };
                            }""")

                        # 1) year (default) -> 12 months
                        tr_year = _read_trend()
                        self.assertEqual(tr_year["bucketCount"], 12)
                        self.assertEqual(tr_year["trendTotal"], tr_year["kpiTotal"])
                        self.assertIn("Xu hướng phẫu thuật năm", tr_year["title"])

                        # 2) quarter -> 3 months
                        page.evaluate("() => SurgeryStatsPage.setPeriod('quarter')")
                        page.wait_for_timeout(150)
                        tr_q = _read_trend()
                        self.assertEqual(tr_q["bucketCount"], 3)
                        self.assertEqual(tr_q["trendTotal"], tr_q["kpiTotal"])
                        self.assertIn("Xu hướng phẫu thuật theo quý", tr_q["title"])
                        if browser_name == "chromium" and theme == "light" and DEFAULT_SCREENSHOT_DIR:
                            page.wait_for_timeout(200)
                            page.locator(".sstats-ov-trend-card").scroll_into_view_if_needed()
                            page.screenshot(path=str(pathlib.Path(DEFAULT_SCREENSHOT_DIR) / "sstats_trend_quarter_light.png"), full_page=False)

                        # 3) month -> 4..6 clipped weekly buckets
                        page.evaluate("() => SurgeryStatsPage.setPeriod('month')")
                        page.wait_for_timeout(150)
                        tr_m = _read_trend()
                        self.assertGreaterEqual(tr_m["bucketCount"], 4)
                        self.assertLessEqual(tr_m["bucketCount"], 6)
                        self.assertEqual(tr_m["trendTotal"], tr_m["kpiTotal"])
                        self.assertIn("Xu hướng phẫu thuật theo tuần", tr_m["title"])
                        if browser_name == "chromium" and theme == "light" and DEFAULT_SCREENSHOT_DIR:
                            page.wait_for_timeout(200)
                            page.locator(".sstats-ov-trend-card").scroll_into_view_if_needed()
                            page.screenshot(path=str(pathlib.Path(DEFAULT_SCREENSHOT_DIR) / "sstats_trend_month_light.png"), full_page=False)

                        # 4) week -> 7 daily buckets (T2..CN)
                        page.evaluate("() => SurgeryStatsPage.setPeriod('week')")
                        page.wait_for_timeout(150)
                        tr_w = _read_trend()
                        self.assertEqual(tr_w["bucketCount"], 7)
                        self.assertEqual(tr_w["trendTotal"], tr_w["kpiTotal"])
                        self.assertIn("Xu hướng phẫu thuật trong tuần", tr_w["title"])
                        self.assertTrue(tr_w["labels"][0].startswith("T2 "), tr_w["labels"])
                        self.assertTrue(tr_w["labels"][-1].startswith("CN "), tr_w["labels"])

                        # 5) custom 30 days (June 2026: Mon 01/06 -> Tue 30/06) -> 5 weekly buckets
                        page.evaluate("""() => {
                            SurgeryStatsPage.setPeriod('custom');
                            SurgeryStatsPage.setCustomDateRange('2026-06-01', '2026-06-30');
                        }""")
                        page.wait_for_selector("#sstats-custom-start", timeout=5000)
                        page.wait_for_selector("#sstats-custom-end", timeout=5000)
                        custom_info = page.evaluate("""() => {
                            const deltas = Array.from(document.querySelectorAll('.sstats-ov-delta')).map(e => e.textContent.trim());
                            return {
                                startVal: document.getElementById('sstats-custom-start').value,
                                endVal: document.getElementById('sstats-custom-end').value,
                                count: SurgeryStatsPage.getSurgeriesInRange().length,
                                deltas,
                            };
                        }""")
                        self.assertEqual(custom_info["startVal"], "2026-06-01")
                        self.assertEqual(custom_info["endVal"], "2026-06-30")
                        for dt in custom_info["deltas"]:
                            self.assertNotIn("NaN", dt)
                            self.assertNotIn("Infinity", dt)
                        tr_c30 = _read_trend()
                        self.assertEqual(tr_c30["bucketCount"], 5)
                        self.assertEqual(tr_c30["trendTotal"], tr_c30["kpiTotal"])
                        self.assertIn("Xu hướng phẫu thuật tùy chọn", tr_c30["title"])

                        # 6) custom 10 days -> 10 daily buckets
                        page.evaluate("() => SurgeryStatsPage.setCustomDateRange('2026-06-01', '2026-06-10')")
                        page.wait_for_timeout(120)
                        tr_c10 = _read_trend()
                        self.assertEqual(tr_c10["bucketCount"], 10)
                        self.assertEqual(tr_c10["trendTotal"], tr_c10["kpiTotal"])

                        # 7) all -> matches total history
                        page.evaluate("() => SurgeryStatsPage.setPeriod('all')")
                        page.wait_for_timeout(120)
                        tr_all = _read_trend()
                        self.assertGreaterEqual(tr_all["bucketCount"], 1)
                        self.assertEqual(tr_all["trendTotal"], tr_all["kpiTotal"])
                        self.assertIn("Xu hướng phẫu thuật toàn bộ", tr_all["title"])

                        # Switch back to 'year', click first Top Surgeon -> jumps to 'radar' for that doctor
                        page.evaluate("() => SurgeryStatsPage.setPeriod('year')")
                        page.wait_for_selector(".sstats-ov-doc-row", timeout=10000)
                        target_doc_id = page.locator(".sstats-ov-doc-row").first.get_attribute("data-doc-id")
                        page.locator(".sstats-ov-doc-row").first.click()
                        page.wait_for_selector(".sstats-doc-hero", timeout=10000)
                        doc_state = page.evaluate("""() => ({
                            activeTab: SurgeryStatsPage.activeTab,
                            primaryDoctorId: String(SurgeryStatsPage.primaryDoctorId || ''),
                            hasHero: Boolean(document.querySelector('.sstats-doc-hero')),
                            toggleExpanded: document.getElementById('sstats-logbook-toggle-btn')?.getAttribute('aria-expanded'),
                            hasLogbookBody: Boolean(document.getElementById('sstats-logbook-body')),
                            hasPagination: Boolean(document.querySelector('.sstats-logbook-pagination-bar')),
                        })""")
                        self.assertEqual(doc_state["activeTab"], "radar")
                        self.assertEqual(doc_state["primaryDoctorId"], str(target_doc_id))
                        self.assertTrue(doc_state["hasHero"], "Doctor Profile Hero Card (.sstats-doc-hero) missing")
                        # FEAT-386: Logbook MUST be collapsed by default
                        self.assertEqual(doc_state["toggleExpanded"], "false")
                        self.assertFalse(doc_state["hasLogbookBody"], "Logbook body must be hidden when collapsed")
                        self.assertFalse(doc_state["hasPagination"], "Logbook pagination bar must be hidden when collapsed")

                        if browser_name == "chromium" and DEFAULT_SCREENSHOT_DIR:
                            out_dir = pathlib.Path(DEFAULT_SCREENSHOT_DIR)
                            out_dir.mkdir(parents=True, exist_ok=True)
                            page.locator("#sstats-logbook-section").scroll_into_view_if_needed()
                            page.wait_for_timeout(120)
                            page.screenshot(path=str(out_dir / f"sstats_radar_logbook_collapsed_{theme}.png"), full_page=False)

                        # Manual expand shows body & pagination
                        page.click("#sstats-logbook-toggle-btn")
                        page.wait_for_selector("#sstats-logbook-body", timeout=5000)
                        self.assertEqual(
                            page.get_attribute("#sstats-logbook-toggle-btn", "aria-expanded"),
                            "true",
                        )
                        self.assertTrue(
                            page.evaluate("() => Boolean(document.querySelector('.sstats-logbook-pagination-bar'))"),
                            "Logbook pagination bar missing when expanded",
                        )

                        # Changing period auto-collapses Logbook
                        page.evaluate("() => SurgeryStatsPage.setPeriod('all')")
                        page.wait_for_selector("#sstats-logbook-toggle-btn", timeout=5000)
                        self.assertEqual(
                            page.get_attribute("#sstats-logbook-toggle-btn", "aria-expanded"),
                            "false",
                        )
                        page.evaluate("() => SurgeryStatsPage.setPeriod('year')")
                        page.wait_for_selector("#sstats-logbook-toggle-btn", timeout=5000)
                        self.assertEqual(
                            page.get_attribute("#sstats-logbook-toggle-btn", "aria-expanded"),
                            "false",
                        )

                        # Clicking "Lọc nhật ký" chip in 6-axis matrix auto-expands Logbook
                        if page.locator(".sstats-axis-filter-chip").count() > 0:
                            page.locator(".sstats-axis-filter-chip").first.click()
                            page.wait_for_selector("#sstats-logbook-body", timeout=5000)
                            self.assertEqual(
                                page.get_attribute("#sstats-logbook-toggle-btn", "aria-expanded"),
                                "true",
                            )
                            # Clicking header collapses again
                            page.click("#sstats-logbook-toggle-btn")
                            page.wait_for_selector("#sstats-logbook-toggle-btn[aria-expanded='false']", timeout=5000)
                            self.assertFalse(
                                page.evaluate("() => Boolean(document.getElementById('sstats-logbook-body'))"),
                            )

                        self.assertEqual(console_errs, [], f"Console errors ({browser_name}/{theme}): {console_errs}")
                        self.assertEqual(page_errs, [], f"Page errors ({browser_name}/{theme}): {page_errs}")
                    finally:
                        ctx.close()

    def test_03_mobile_overflow_and_touch_targets(self) -> None:
        """Mobile 390x844 & 360x800 on Chromium & WebKit (Light & Dark): 0px overflow & >=44px targets."""
        for browser_name, browser in (("chromium", self.chromium), ("webkit", self.webkit)):
            for vw, vh in ((390, 844), (360, 800)):
                theme = "dark" if (vw == 360) else "light"
                with self.subTest(browser=browser_name, viewport=f"{vw}x{vh}", theme=theme):
                    ctx, page, console_errs, page_errs, _ = self._open_context(
                        browser, username="vkan", width=vw, height=vh, theme=theme
                    )
                    try:
                        page.evaluate("() => App.navigate('surgery-stats')")
                        page.wait_for_selector("#surgery-stats-page", timeout=15000)
                        page.wait_for_timeout(300)

                        for tab_key in ("overview", "radar", "summary", "disease_model"):
                            page.evaluate("(t) => SurgeryStatsPage.setActiveTab(t)", tab_key)
                            page.wait_for_timeout(150)
                            metrics = page.evaluate("""() => {
                                const tabs = Array.from(document.querySelectorAll('.sstats-view-tab'));
                                const tabRects = tabs.map(t => t.getBoundingClientRect());
                                const sameRow = tabRects.every(r => Math.abs(r.top - tabRects[0].top) <= 4);
                                const minTabH = Math.min(...tabRects.map(r => r.height));
                                const periods = Array.from(document.querySelectorAll('.sstats-period-btn'));
                                const minPeriodH = Math.min(...periods.map(p => p.getBoundingClientRect().height));
                                return {
                                    scrollW: document.documentElement.scrollWidth,
                                    innerW: window.innerWidth,
                                    sameRow,
                                    minTabH,
                                    minPeriodH,
                                };
                            }""")
                            self.assertLessEqual(
                                metrics["scrollW"],
                                metrics["innerW"],
                                f"Horizontal overflow on {browser_name} {vw}x{vh} {theme} tab={tab_key}: {metrics['scrollW']} > {metrics['innerW']}",
                            )
                            self.assertTrue(metrics["sameRow"], f"4 tabs wrapped on {vw}px tab={tab_key}")
                            self.assertGreaterEqual(metrics["minTabH"], 44.0, f"Tab touch target <44px on {vw}px tab={tab_key}")
                            self.assertGreaterEqual(metrics["minPeriodH"], 44.0, f"Period touch target <44px on {vw}px tab={tab_key}")
                            if tab_key == "radar":
                                log_metrics = page.evaluate("""() => {
                                    const btn = document.getElementById('sstats-logbook-toggle-btn');
                                    const pill = document.querySelector('.sstats-logbook-toggle-pill');
                                    return {
                                        exists: Boolean(btn),
                                        expanded: btn ? btn.getAttribute('aria-expanded') : null,
                                        btnH: btn ? btn.getBoundingClientRect().height : 0,
                                        pillH: pill ? pill.getBoundingClientRect().height : 0,
                                    };
                                }""")
                                self.assertTrue(log_metrics["exists"], f"Logbook toggle missing on {vw}px")
                                self.assertEqual(log_metrics["expanded"], "false", f"Logbook must start collapsed on {vw}px")
                                self.assertGreaterEqual(log_metrics["btnH"], 44.0, f"Logbook toggle height <44px on {vw}px")
                                self.assertGreaterEqual(log_metrics["pillH"], 44.0, f"Logbook pill height <44px on {vw}px")

                        self.assertEqual(console_errs, [])
                        self.assertEqual(page_errs, [])
                    finally:
                        ctx.close()


if __name__ == "__main__":
    unittest.main()
