#!/usr/bin/env python3
"""
Regression & Visual E2E Suite for BUG-314:
- Verifies '.sstats-table-responsive' and '.sstats-dm-icd-table' keep the 11-column
  'Ma Trận 2 Tầng: Nhóm Bệnh ICD-10 × Đường Mổ & 6 Trục Năng Lực' table completely inside
  '.sstats-dm-panel' without overflowing 'TUỔI TB' or row background past the card border.
- Verifies long 45-char ICD-10 code pills wrap within <= 165px so 'Nhóm bệnh lý' stays >= 200px wide.
- Verifies 1024x768 contained horizontal scroll and 390x844 mobile card containment.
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


class TestBug314DmIcdTableOverflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug314_suite_")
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
        os.environ["JWT_SECRET"] = "bug314-unit-test-secret-2026-ptdtt-table-overflow"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in os.sys.path:
            os.sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in os.sys.modules:
            cls.sf = importlib.reload(os.sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")

        cls.pw_hash = cls.sf._hash_password("Bug314Test!2026")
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
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612111652"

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

    def _open_auth(self, width: int, height: int, theme: str):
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

    def test_01_desktop_matrix_fits_inside_card_and_columns_balanced(self) -> None:
        """TC-314-01: Verify ICD-10 matrix table fits cleanly inside .sstats-dm-panel across Desktop & Tablet."""
        preview_path = os.environ.get("PTDTT_BUG314_PREVIEW_PATH", "").strip()
        desktop_cases = [
            (1280, 800, "light"),
            (1366, 900, "dark"),
            (1440, 900, "light"),
        ]

        for width, height, theme in desktop_cases:
            ctx, page, console_errs, page_errs = self._open_auth(width, height, theme)
            try:
                page.evaluate("() => App.navigate('surgery-stats')")
                page.wait_for_selector("#surgery-stats-page", timeout=15000)
                page.evaluate("() => SurgeryStatsPage.setActiveTab('disease_model')")
                page.wait_for_selector("#sstats-dm-icd-toggle-btn", timeout=15000)
                page.click("#sstats-dm-icd-toggle-btn")
                page.wait_for_selector(".sstats-dm-icd-table", timeout=15000)

                geom = page.evaluate("""() => {
                    const panel = document.querySelector('.sstats-dm-panel[data-dm-mobile-sec="icd"]');
                    const scrollWrap = panel.querySelector('.sstats-table-responsive');
                    const table = panel.querySelector('.sstats-dm-icd-table');
                    const ths = Array.from(table.querySelectorAll('thead th'));
                    const panelRect = panel.getBoundingClientRect();
                    const wrapRect = scrollWrap.getBoundingClientRect();
                    const tableRect = table.getBoundingClientRect();
                    const th2Rect = ths[1].getBoundingClientRect();
                    const th3Rect = ths[2].getBoundingClientRect();
                    const thLastRect = ths[ths.length - 1].getBoundingClientRect();
                    return {
                        panelRight: panelRect.right,
                        wrapRight: wrapRect.right,
                        tableRight: tableRect.right,
                        col2Width: th2Rect.width,
                        col3Width: th3Rect.width,
                        lastThRight: thLastRect.right,
                        lastThText: ths[ths.length - 1].innerText.trim(),
                        overflowX: document.documentElement.scrollWidth > window.innerWidth,
                    };
                }""")

                self.assertEqual(geom["lastThText"].upper(), "TUỔI TB")
                self.assertLessEqual(geom["wrapRight"], geom["panelRight"] + 1.0, f"{width}x{height} {theme}: scrollWrap exceeded panel: {geom}")
                self.assertLessEqual(geom["tableRight"], geom["panelRight"] + 1.0, f"{width}x{height} {theme}: table overflowed card border: {geom}")
                self.assertLessEqual(geom["col2Width"], 165.0, f"{width}x{height} {theme}: ICD code column too wide: {geom}")
                self.assertGreaterEqual(geom["col3Width"], 200.0, f"{width}x{height} {theme}: Nhom benh ly column crushed: {geom}")
                self.assertLessEqual(geom["lastThRight"], geom["panelRight"] - 2.0, f"{width}x{height} {theme}: Tuoi TB clipped: {geom}")
                self.assertFalse(geom["overflowX"], f"{width}x{height} {theme}: page horizontal overflow")

                if preview_path and width == 1280 and theme == "light":
                    page.set_viewport_size({"width": 1280, "height": 2600})
                    panel = page.locator('.sstats-dm-panel[data-dm-mobile-sec="icd"]')
                    p = pathlib.Path(preview_path)
                    p.parent.mkdir(parents=True, exist_ok=True)
                    panel.screenshot(path=str(p))

                self.assertEqual(console_errs, [])
                self.assertEqual(page_errs, [])
            finally:
                ctx.close()

        # Narrow laptop / tablet 1024x768: contained horizontal scroll inside card
        ctx, page, console_errs, page_errs = self._open_auth(1024, 768, "light")
        try:
            page.evaluate("() => App.navigate('surgery-stats')")
            page.wait_for_selector("#surgery-stats-page", timeout=15000)
            page.evaluate("() => SurgeryStatsPage.setActiveTab('disease_model')")
            page.wait_for_selector("#sstats-dm-icd-toggle-btn", timeout=15000)
            page.click("#sstats-dm-icd-toggle-btn")
            page.wait_for_selector(".sstats-dm-icd-table", timeout=15000)
            geom = page.evaluate("""() => {
                const panel = document.querySelector('.sstats-dm-panel[data-dm-mobile-sec="icd"]');
                const wrap = panel.querySelector('.sstats-table-responsive');
                const panelRect = panel.getBoundingClientRect();
                const wrapRect = wrap.getBoundingClientRect();
                return {
                    wrapOverflowX: getComputedStyle(wrap).overflowX,
                    wrapRight: wrapRect.right,
                    panelRight: panelRect.right,
                    pageOverflowX: document.documentElement.scrollWidth > window.innerWidth,
                };
            }""")
            self.assertEqual(geom["wrapOverflowX"], "auto")
            self.assertLessEqual(geom["wrapRight"], geom["panelRight"] + 1.0)
            self.assertFalse(geom["pageOverflowX"])
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

        # Mobile 390x844: code pills stay inside cards with 0 horizontal overflow
        ctx, page, console_errs, page_errs = self._open_auth(390, 844, "light")
        try:
            page.evaluate("() => App.navigate('surgery-stats')")
            page.wait_for_selector("#surgery-stats-page", timeout=15000)
            page.evaluate("() => SurgeryStatsPage.setActiveTab('disease_model')")
            page.wait_for_selector("#sstats-dm-icd-toggle-btn", timeout=15000)
            page.click("#sstats-dm-icd-toggle-btn")
            page.wait_for_selector(".sstats-dm-icd-card", timeout=15000)
            mob = page.evaluate("""() => {
                const cards = Array.from(document.querySelectorAll('.sstats-dm-icd-card'));
                let maxClip = 0;
                for (const c of cards) {
                    const cRect = c.getBoundingClientRect();
                    const code = c.querySelector('.sstats-dm-code');
                    if (code) {
                        maxClip = Math.max(maxClip, code.getBoundingClientRect().right - cRect.right);
                    }
                }
                return {
                    maxClip,
                    pageOverflowX: document.documentElement.scrollWidth > window.innerWidth,
                };
            }""")
            self.assertLessEqual(mob["maxClip"], 1.0)
            self.assertFalse(mob["pageOverflowX"])
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
