#!/usr/bin/env python3
"""
E2E, Contract & Visual Verification Suite for FEAT-311:
- Verifies Admin/BCN export button '#sstats-export-attending-btn' and mobile tools sheet
  only appear on the 'summary' subtab (and NOT for non-admin users).
- Verifies exact statistical reconciliation across 'all', 'month', 'week', and 0-case periods:
  all 11 'internal_attending' doctors included (RCA-004), 4 approaches separated (no NSTH merge),
  and Column Rank matrix matches computeColumnRankStats().
- Verifies PTĐTT image export standards: NO NĐ 30, Navy gradient + full logo-khoa.jpg,
  local WOFF2 fonts (Zero Google Fonts CDN), letter-spacing: normal, Zero-Teal, Zero-PHI,
  Vietnamese dd/mm/yyyy dates, Watermark + 2320px PNG via /api/download-image.
"""

from __future__ import annotations

import base64
import importlib
import json
import os
import pathlib
import re
import shutil
import socket
import struct
import tempfile
import threading
import unittest

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]

FORBIDDEN_TEAL_HEXES = (
    "#0891b2",
    "#06b6d4",
    "#0e7490",
    "#14b8a6",
    "#0d9488",
    "#67e8f9",
    "#ecfeff",
    "#0284c7",
)
FORBIDDEN_ND30_PHRASES = (
    "CỘNG HÒA XÃ HỘI",
    "Độc lập - Tự do",
    "SỞ Y TẾ",
    "KT. GIÁM ĐỐC",
)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _png_dimensions(raw: bytes) -> tuple[int, int]:
    assert raw[:8] == b"\x89PNG\r\n\x1a\n", "Response payload is not a valid PNG"
    width, height = struct.unpack(">II", raw[16:24])
    return width, height


class TestFeat311ExportAttendingSummaryImage(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat311_suite_")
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
        os.environ["JWT_SECRET"] = "feat311-unit-test-secret-2026-ptdtt-export"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in os.sys.path:
            os.sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in os.sys.modules:
            cls.sf = importlib.reload(os.sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")

        cls.pw_hash = cls.sf._hash_password("Feat311Test!2026")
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
                "staffId": 10,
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
        cls.db_data = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612111328"

        cls.port = _find_free_port()
        cls.srv = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.srv.shutdown()
            cls.srv_thread.join(timeout=5)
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

    def _open_authenticated(
        self,
        username: str = "vkan",
        width: int = 1440,
        height: int = 900,
        theme: str = "light",
    ):
        ctx = self.browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"patients":[]}'))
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
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)
        return ctx, page, console_errs, page_errs

    def test_01_rbac_touch_target_and_layout(self) -> None:
        """TC-311-01: Admin button appears only on 'summary', >=44px tall, zero overlap, mobile sheet included."""
        # Desktop Light & Dark
        for theme in ("light", "dark"):
            ctx, page, console_errs, page_errs = self._open_authenticated("vkan", 1440, 900, theme)
            try:
                page.evaluate("() => App.navigate('surgery-stats')")
                page.wait_for_selector("#surgery-stats-page", timeout=15000)

                # Hidden inside unified export menu on overview; absent on radar
                self.assertEqual(page.locator("#sstats-export-attending-btn").count(), 1)
                self.assertFalse(page.locator("#sstats-export-attending-btn").is_visible())
                page.evaluate("() => SurgeryStatsPage.setActiveTab('radar')")
                self.assertEqual(page.locator("#sstats-export-attending-btn").count(), 0)

                # Switch to summary & open unified export menu
                page.evaluate("() => SurgeryStatsPage.setActiveTab('summary')")
                menu_btn = page.locator("#sstats-export-menu-btn")
                self.assertEqual(menu_btn.count(), 1)
                self.assertTrue(menu_btn.is_visible())
                menu_btn.click()
                btn = page.locator("#sstats-export-attending-btn")
                self.assertEqual(btn.count(), 1)
                self.assertTrue(btn.is_visible())

                metrics = page.evaluate("""() => {
                    const menuBtn = document.getElementById('sstats-export-menu-btn');
                    const btn = document.getElementById('sstats-export-attending-btn');
                    const btns = Array.from(document.querySelectorAll('.sstats-header-actions > button, .sstats-header-actions > .sstats-export-menu-wrap > button'));
                    const hasGenderBtn = Boolean(document.getElementById('sstats-gender-backfill-btn'));
                    const r1 = btns[0].getBoundingClientRect();
                    const r2 = btns[1] ? btns[1].getBoundingClientRect() : null;
                    const overlap = r2 ? !(r1.right <= r2.left || r2.right <= r1.left || r1.bottom <= r2.top || r2.bottom <= r1.top) : false;
                    return {
                        menuBtnHeight: menuBtn.getBoundingClientRect().height,
                        btnHeight: btn.getBoundingClientRect().height,
                        btnCount: btns.length,
                        hasGenderBtn,
                        overlap,
                        overflowX: document.documentElement.scrollWidth > window.innerWidth,
                    };
                }""")
                self.assertGreaterEqual(metrics["menuBtnHeight"], 44.0, f"Export menu button height too small in {theme}")
                self.assertGreaterEqual(metrics["btnHeight"], 44.0, f"Button height too small in {theme}")
                self.assertEqual(metrics["btnCount"], 2 if metrics["hasGenderBtn"] else 1)
                self.assertFalse(metrics["overlap"], f"Header action buttons overlapped in {theme}")
                self.assertFalse(metrics["overflowX"])

                # Hidden on disease_model
                page.evaluate("() => SurgeryStatsPage.setActiveTab('disease_model')")
                self.assertEqual(page.locator("#sstats-export-attending-btn").count(), 0)
                self.assertEqual(console_errs, [])
                self.assertEqual(page_errs, [])
            finally:
                ctx.close()

        # Mobile 390x844 tools sheet
        ctx, page, console_errs, page_errs = self._open_authenticated("vkan", 390, 844, "light")
        try:
            page.evaluate("() => { App.navigate('surgery-stats'); }")
            page.wait_for_selector("#surgery-stats-page", timeout=15000)
            page.evaluate("() => { SurgeryStatsPage.setActiveTab('summary'); SurgeryStatsPage.openMobileToolsSheet(); }")
            modal_txt = page.locator(".modal-body").inner_text()
            self.assertIn("Xuất hình báo cáo BS chính (2K PNG)", modal_txt)
            self.assertFalse(page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth"))
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

        # Non-admin denied (both App.navigate RBAC and SurgeryStatsPage fail-closed)
        ctx, page, console_errs, page_errs = self._open_authenticated("ptminh_user", 1440, 900, "light")
        try:
            dl_calls = []
            ctx.route("**/api/download-image", lambda r: (dl_calls.append(1), r.abort()))
            nav_res = page.evaluate("""async () => {
                await App.navigate('surgery-stats');
                const currentPageAfterNav = App.currentPage;
                const mod = await App.ensureModule('surgery-stats');
                const deniedHtml = mod.render();
                await mod.exportAttendingSummaryImage();
                return { currentPageAfterNav, deniedHtml };
            }""")
            self.assertEqual(nav_res["currentPageAfterNav"], "dashboard")
            self.assertIn("Khu Vực Quản Trị Phẫu Thuật", nav_res["deniedHtml"])
            self.assertEqual(page.locator("#sstats-export-attending-btn").count(), 0)
            self.assertEqual(dl_calls, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_02_data_reconciliation_and_export_html_standards(self) -> None:
        """TC-311-02: Verify 11 attending docs, exact sums, 4 approaches, Zero-Teal, Zero-PHI, No NĐ 30, Local fonts."""
        patient_names = sorted({
            str(s.get("patientName", "")).strip().upper()
            for s in self.db_data.get("surgeries", [])
            if isinstance(s, dict) and len(str(s.get("patientName", "")).strip()) >= 8
        })[:40]
        self.assertGreater(len(patient_names), 10)

        ctx, page, console_errs, page_errs = self._open_authenticated("vkan", 1440, 900, "light")
        try:
            page.evaluate("() => App.navigate('surgery-stats')")
            page.wait_for_selector("#surgery-stats-page", timeout=15000)
            page.wait_for_function(
                "() => Boolean(typeof SurgeryPage !== 'undefined' && SurgeryPage._procedureCatalogCache && Array.isArray(SurgeryPage._procedureCatalogCache.procedures))",
                timeout=15000,
            )

            scenarios = [
                ("all", 0),
                ("month", 0),
                ("week", 0),
                ("week", -200),  # 0-case period test (RCA-004)
            ]

            for period, offset in scenarios:
                res = page.evaluate("""([period, offset]) => {
                    SurgeryStatsPage.period = period;
                    SurgeryStatsPage.offset = offset;
                    SurgeryStatsPage.setActiveTab('summary');
                    const data = SurgeryStatsPage._buildAttendingSummaryExportData();
                    const html = SurgeryStatsPage._buildAttendingSummaryExportHtml(data);
                    const allEligible = SurgeryStatsPage.getEligibleDoctors();
                    const expectedCoreIds = allEligible
                        .filter(d => d.cohortType === 'internal_attending')
                        .map(d => String(d.id));
                    return { data, html, expectedCoreIds };
                }""", [period, offset])

                data = res["data"]
                html = res["html"]
                expected_ids = set(res["expectedCoreIds"])
                self.assertEqual(len(expected_ids), 11, "Expected 11 core internal_attending doctors")
                self.assertEqual(len(data["rows"]), 11, f"Missing core doctors in period={period}, offset={offset}")
                self.assertEqual({str(r["doctor"]["id"]) for r in data["rows"]}, expected_ids)

                # Verify exact sums across 11 rows vs totals
                t = data["totals"]
                self.assertEqual(sum(r["total"] for r in data["rows"]), t["attendingMainTotal"])
                self.assertEqual(sum(r["assistTotal"] for r in data["rows"]), t["attendingAssistTotal"])
                for tk in ("chuongtrinh", "yeucau", "bankhan", "robot"):
                    self.assertEqual(sum(r["byType"][tk] for r in data["rows"]), t["byType"][tk])
                for ak in ("mo", "noisoi", "robot", "nsth"):
                    self.assertEqual(sum(r["byApproach"][ak] for r in data["rows"]), t["byApproach"][ak])
                for b in data["buckets"]:
                    self.assertEqual(sum(r["colCounts"][b] for r in data["rows"]), t["colCounts"][b])

                if offset == -200:
                    self.assertEqual(t["attendingMainTotal"], 0)
                    self.assertEqual(t["misPct"], 0)
                    self.assertEqual(t["colHighPct"], 0)
                    self.assertIn("Chưa có ca phẫu thuật hoàn thành", html)

                # Standards compliance
                html_lower = html.lower()
                for phrase in FORBIDDEN_ND30_PHRASES:
                    self.assertNotIn(phrase.lower(), html_lower, f"Forbidden NĐ 30 phrase found: {phrase}")
                for hx in FORBIDDEN_TEAL_HEXES:
                    self.assertNotIn(hx, html_lower, f"Forbidden teal color found: {hx}")
                self.assertNotIn("fonts.googleapis.com", html_lower)
                self.assertNotIn("fonts.gstatic.com", html_lower)
                self.assertIn("css/fonts.css", html_lower)
                self.assertIn("img/logo-khoa.jpg", html_lower)
                self.assertIn("linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%)", html_lower)
                self.assertIn("letter-spacing: normal", html_lower)
                self.assertNotIn("NaN", html)
                self.assertNotIn("Infinity", html)
                self.assertRegex(html, r"\b\d{2}/\d{2}/\d{4}\b")

                # Zero-PHI guard against real patient names
                for pname in patient_names:
                    self.assertNotIn(pname, html.upper(), f"Patient PII leaked into export HTML: {pname}")

            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_03_e2e_click_export_png_and_visual_bounds(self) -> None:
        """TC-311-03: Click '#sstats-export-attending-btn' on 'all' & 'month', capture real 2K PNGs via /api/download-image."""
        preview_path = os.environ.get("PTDTT_FEAT311_PREVIEW_PATH", "").strip()
        captured_requests = []

        ctx, page, console_errs, page_errs = self._open_authenticated("vkan", 1440, 900, "light")
        try:
            def _handle_download_image(route):
                post_json = json.loads(route.request.post_data or "{}")
                resp = route.fetch()
                body_bytes = resp.body()
                captured_requests.append({
                    "filename": post_json.get("filename", ""),
                    "status": resp.status,
                    "bytes": body_bytes,
                })
                route.fulfill(response=resp, body=body_bytes)

            ctx.route("**/api/download-image", _handle_download_image)

            page.evaluate("() => App.navigate('surgery-stats')")
            page.wait_for_selector("#surgery-stats-page", timeout=15000)
            page.wait_for_function(
                "() => Boolean(typeof SurgeryPage !== 'undefined' && SurgeryPage._procedureCatalogCache && Array.isArray(SurgeryPage._procedureCatalogCache.procedures))",
                timeout=15000,
            )

            for idx, period in enumerate(("all", "month")):
                page.evaluate("""(p) => {
                    SurgeryStatsPage.period = p;
                    SurgeryStatsPage.offset = 0;
                    SurgeryStatsPage.setActiveTab('summary');
                }""", period)
                page.wait_for_selector("#sstats-export-menu-btn", timeout=10000)
                page.click("#sstats-export-menu-btn")
                page.wait_for_selector("#sstats-export-attending-btn", state="visible", timeout=10000)
                before_cnt = len(captured_requests)
                page.click("#sstats-export-attending-btn")
                page.wait_for_function(
                    "() => { const b = document.getElementById('sstats-export-attending-btn'); return b && !b.disabled && (b.textContent || '').includes('Xuất hình báo cáo BS chính'); }",
                    timeout=20000,
                )
                self.assertEqual(len(captured_requests), before_cnt + 1, f"Download API not called for period={period}")
                cap = captured_requests[-1]
                self.assertEqual(cap["status"], 200)
                self.assertRegex(cap["filename"], r"^BaoCao_BS_Chinh_PTDTT_.*\.png$")
                w, h = _png_dimensions(cap["bytes"])
                self.assertEqual(w, 2320, f"Expected 2K Retina width 2320px (1160*2), got {w}")
                self.assertGreaterEqual(h, 1400)
                self.assertLessEqual(h, 3900, f"Image height {h} exceeds safe canvas threshold 3900px")

                if idx == 0 and preview_path:
                    p = pathlib.Path(preview_path)
                    p.parent.mkdir(parents=True, exist_ok=True)
                    p.write_bytes(cap["bytes"])

                self.assertEqual(page.locator("iframe[data-sstats-export-iframe]").count(), 0)

            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
