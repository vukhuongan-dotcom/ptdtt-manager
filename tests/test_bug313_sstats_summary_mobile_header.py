#!/usr/bin/env python3
"""
Regression & Visual E2E Suite for BUG-313:
- Verifies '.sstats-main-table-header' stacks vertically ('flex-direction: column') on mobile viewports
  (320x667, 360x800, 390x844, 430x932) in Light and Dark (#0C1022) modes.
- Verifies the heading <h3> spans full available header width without wrapping into a narrow vertical column,
  and '.sstats-cohort-filter-bar' sits cleanly below the title block spanning >= 85% of header inner width
  with >= 44px pill height and zero page horizontal overflow.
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


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestBug313SstatsSummaryMobileHeader(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug313_suite_")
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
        os.environ["JWT_SECRET"] = "bug313-unit-test-secret-2026-ptdtt-mobile-layout"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in os.sys.path:
            os.sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in os.sys.modules:
            cls.sf = importlib.reload(os.sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")

        cls.pw_hash = cls.sf._hash_password("Bug313Test!2026")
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
            }
        }
        (boot_dir / "data" / "auth.json").write_text(
            json.dumps({"users": users}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        shutil.copy2(REPO_ROOT / "data" / "db.json", boot_dir / "data" / "db.json")
        cls.users = users

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612111410"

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

    def _open_mobile(self, width: int, height: int, theme: str):
        ctx = self.browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"patients":[]}'))
        u = self.users["vkan"]
        tok = self.sf._create_jwt("vkan", u)
        sess = {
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

    def test_01_mobile_summary_header_stacked_and_unclipped(self) -> None:
        """TC-313-01: Verify stacked mobile header & full-width cohort filter across 320-430px Light/Dark."""
        preview_path = os.environ.get("PTDTT_BUG313_PREVIEW_PATH", "").strip()
        cases = [
            (320, 667, "light"),
            (360, 800, "dark"),
            (390, 844, "light"),
            (430, 932, "dark"),
        ]

        for width, height, theme in cases:
            ctx, page, console_errs, page_errs = self._open_mobile(width, height, theme)
            try:
                page.evaluate("() => App.navigate('surgery-stats')")
                page.wait_for_selector("#surgery-stats-page", timeout=15000)
                page.evaluate("() => SurgeryStatsPage.setActiveTab('summary')")
                page.wait_for_selector(".sstats-main-table-card .sstats-main-table-header", timeout=10000)

                geom = page.evaluate("""() => {
                    const card = document.querySelector('.sstats-main-table-card');
                    const hdr = card.querySelector('.sstats-main-table-header');
                    const titleBox = hdr.firstElementChild;
                    const h3 = hdr.querySelector('h3');
                    const filterBar = hdr.querySelector('.sstats-cohort-filter-bar');
                    const activeBtn = filterBar.querySelector('.sstats-cohort-filter-btn.active');
                    const hdrStyle = getComputedStyle(hdr);
                    const hdrPadL = parseFloat(hdrStyle.paddingLeft) || 0;
                    const hdrPadR = parseFloat(hdrStyle.paddingRight) || 0;
                    const hdrRect = hdr.getBoundingClientRect();
                    const hdrInnerW = Math.max(1, hdrRect.width - hdrPadL - hdrPadR);
                    const titleRect = titleBox.getBoundingClientRect();
                    const h3Rect = h3.getBoundingClientRect();
                    const filterRect = filterBar.getBoundingClientRect();
                    const btnRect = activeBtn.getBoundingClientRect();

                    const colHdr = document.querySelector('#sstats-column-rank-section .sstats-main-table-header');
                    const colHdrStyle = colHdr ? getComputedStyle(colHdr) : null;

                    return {
                        flexDirection: hdrStyle.flexDirection,
                        colFlexDirection: colHdrStyle ? colHdrStyle.flexDirection : null,
                        hdrInnerW,
                        h3Width: h3Rect.width,
                        h3Height: h3Rect.height,
                        titleBottom: titleRect.bottom,
                        filterTop: filterRect.top,
                        filterWidth: filterRect.width,
                        filterRightClip: filterRect.right > card.getBoundingClientRect().right + 1,
                        activeBtnHeight: btnRect.height,
                        overflowX: document.documentElement.scrollWidth > window.innerWidth,
                    };
                }""")

                self.assertEqual(geom["flexDirection"], "column", f"{width}x{height} {theme}: header must stack vertically")
                self.assertEqual(geom["colFlexDirection"], "column", f"{width}x{height} {theme}: colrank header must stack vertically")
                self.assertGreaterEqual(geom["h3Width"], geom["hdrInnerW"] * 0.75, f"{width}x{height} {theme}: h3 crushed horizontally: {geom}")
                self.assertLessEqual(geom["h3Height"], 64.0, f"{width}x{height} {theme}: h3 wrapped into tall narrow column: {geom}")
                self.assertGreaterEqual(geom["filterTop"], geom["titleBottom"] - 1.0, f"{width}x{height} {theme}: filter bar overlapped title: {geom}")
                self.assertGreaterEqual(geom["filterWidth"], geom["hdrInnerW"] * 0.85, f"{width}x{height} {theme}: filter bar too narrow: {geom}")
                self.assertFalse(geom["filterRightClip"], f"{width}x{height} {theme}: filter bar clipped past card right edge")
                self.assertGreaterEqual(geom["activeBtnHeight"], 44.0, f"{width}x{height} {theme}: filter button < 44px")
                self.assertFalse(geom["overflowX"], f"{width}x{height} {theme}: horizontal overflow detected")

                if preview_path and width == 390 and theme == "light":
                    page.locator(".sstats-main-table-card").scroll_into_view_if_needed()
                    p = pathlib.Path(preview_path)
                    p.parent.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(p))

                self.assertEqual(console_errs, [])
                self.assertEqual(page_errs, [])
            finally:
                ctx.close()


if __name__ == "__main__":
    unittest.main()
