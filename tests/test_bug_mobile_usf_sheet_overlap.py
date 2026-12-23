"""Playwright (Chromium + WebKit) regression tests for BUG-383.

Validates UnifiedSurgeryForm mobile iOS PWA overlap fixes:
- .ds-sheet-overlay covers 100% viewport height even when --app-vh is stuck small (480px)
- body.has-sheet-open hides .sidebar and .mobile-header (visibility: hidden, pointer-events: none)
- App.navigate('robot-schedule') automatically closes UnifiedSurgeryForm, removes has-sheet-open & clears --app-vh
- .ds-sheet-head respects --safe-top + --ios-standalone-top-extra (Dynamic Island clearance)
- .ds-input[type="date"] fits cleanly within .ds-group width with 0px horizontal overflow (Light & Dark #0C1022)
"""
from __future__ import annotations

import importlib
import json
import os
import pathlib
import shutil
import socket
import sys
import tempfile
import threading
import unittest

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class _IsolatedEnv:
    def __init__(self) -> None:
        self._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        self.tmp = tempfile.TemporaryDirectory(prefix="ptdtt_bug383_")
        self.data_dir = pathlib.Path(self.tmp.name) / "data"
        self.log_dir = pathlib.Path(self.tmp.name) / "logs"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "db.json", self.data_dir / "db.json")
        shutil.copy2(REPO_ROOT / "data" / "auth.json", self.data_dir / "auth.json")
        for extra in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / extra
            if src.is_file():
                shutil.copy2(src, self.data_dir / extra)

        db = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        db.pop("surgeryApproval", None)
        db.pop("_lastApprovalJournalSeq", None)
        db.pop("_lastApprovalJournalHash", None)
        for s in db.get("surgeries") or []:
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)
        for s in db.get("surgeriesTrash") or []:
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)
        (self.data_dir / "db.json").write_text(
            json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8"
        )

        os.environ["PTDTT_DATA_DIR"] = str(self.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(self.log_dir)
        os.environ["JWT_SECRET"] = "ptdtt-bug383-test-secret-key-minimum-32bytes"
        os.environ["PTDTT_TESTING"] = "1"

        import server_flask as _sf
        self.srv_mod = importlib.reload(_sf)
        auth_data = json.loads((self.data_dir / "auth.json").read_text(encoding="utf-8"))
        uname, user = next(
            (k, v)
            for k, v in auth_data["users"].items()
            if isinstance(v, dict) and int(v.get("staffId") or 0) == 2
        )
        self.token = self.srv_mod._create_jwt(uname, user)
        self.session_obj = {
            "username": uname,
            "staffId": 2,
            "name": user.get("name", "Vũ Khương An"),
            "role": user.get("role", "BS Phó trưởng khoa"),
            "title": user.get("title", "BSCKII"),
            "isAdmin": True,
            "isSuperAdmin": True,
            "mustChangePassword": False,
        }
        self.port = _free_port()
        self.httpd = make_server("127.0.0.1", self.port, self.srv_mod.app, threaded=True)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.port}"

    def close(self) -> None:
        self.httpd.shutdown()
        self.thread.join(timeout=5)
        for k, v in self._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()


class TestBugMobileUsfSheetOverlap(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.env = _IsolatedEnv()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.env.close()

    def _run_mobile_checks(self, browser_name: str) -> None:
        with sync_playwright() as p:
            launcher = getattr(p, browser_name)
            browser = launcher.launch(headless=True)
            context = browser.new_context(viewport={"width": 390, "height": 844})
            page = context.new_page()
            page_errors = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.route(
                "**/api/auth/local-session",
                lambda route: route.fulfill(status=401, content_type="application/json", body='{"error":"blocked"}'),
            )
            page.goto(self.env.base_url + "/", wait_until="domcontentloaded")
            page.evaluate(
                """([tok, sess]) => {
                    localStorage.setItem('ptdtt_jwt', tok);
                    localStorage.setItem('ptdtt_session', JSON.stringify(sess));
                    localStorage.setItem('ptdtt_remember_device', '1');
                    sessionStorage.setItem('ptdtt_jwt', tok);
                    sessionStorage.setItem('ptdtt_session', JSON.stringify(sess));
                    localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                }""",
                [self.env.token, self.env.session_obj],
            )
            page.goto(self.env.base_url + "/", wait_until="networkidle")
            page.evaluate("() => window.__ptdttEnsureClinicalScripts ? window.__ptdttEnsureClinicalScripts() : null")
            page.wait_for_function("() => typeof UnifiedSurgeryForm !== 'undefined' && typeof App !== 'undefined'")

            for theme in ("light", "dark"):
                res = page.evaluate(
                    """([theme]) => {
                        document.documentElement.setAttribute('data-theme', theme);
                        document.documentElement.style.setProperty('--safe-top', '47px');
                        document.documentElement.style.setProperty('--ios-standalone-top-extra', '12px');
                        UnifiedSurgeryForm.openNew({ surgeryType: 'yeucau' });
                        // Simulate stuck iOS --app-vh smaller than viewport
                        document.documentElement.style.setProperty('--app-vh', '480px');

                        const overlay = document.getElementById('usf-overlay');
                        const head = overlay.querySelector('.ds-sheet-head');
                        const dateInp = document.getElementById('usf-inp-date');
                        const sec1 = document.getElementById('usf-sec-1');
                        const sidebar = document.querySelector('.sidebar');
                        const ovRect = overlay.getBoundingClientRect();
                        const dateRect = dateInp.getBoundingClientRect();
                        const secRect = sec1.getBoundingClientRect();
                        const sbStyle = sidebar ? getComputedStyle(sidebar) : null;
                        const sbVis = sbStyle ? sbStyle.visibility : null;
                        const sbPtr = sbStyle ? sbStyle.pointerEvents : null;
                        const headPadTop = parseFloat(getComputedStyle(head).paddingTop);
                        const bodyHasCls = document.body.classList.contains('has-sheet-open');
                        const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);

                        // Navigate while sheet is open -> must auto-close cleanly
                        App.navigate('robot-schedule');
                        const overlayAfterNav = document.getElementById('usf-overlay');
                        const bodyClsAfterNav = document.body.classList.contains('has-sheet-open');
                        const appVhAfterNav = document.documentElement.style.getPropertyValue('--app-vh');

                        document.documentElement.style.removeProperty('--safe-top');
                        document.documentElement.style.removeProperty('--ios-standalone-top-extra');

                        return {
                            bodyHasCls,
                            ovHeight: Math.round(ovRect.height),
                            sbVis,
                            sbPtr,
                            headPadTop,
                            dateRight: dateRect.right,
                            secRight: secRect.right,
                            overflowX,
                            overlayAfterNav: Boolean(overlayAfterNav),
                            bodyClsAfterNav,
                            appVhAfterNav,
                        };
                    }""",
                    [theme],
                )
                self.assertTrue(res["bodyHasCls"], f"{browser_name}/{theme}: {res}")
                self.assertGreaterEqual(res["ovHeight"], 844, f"{browser_name}/{theme}: {res}")
                self.assertEqual(res["sbVis"], "hidden", f"{browser_name}/{theme}: {res}")
                self.assertEqual(res["sbPtr"], "none", f"{browser_name}/{theme}: {res}")
                self.assertGreaterEqual(res["headPadTop"], 65, f"{browser_name}/{theme}: {res}")
                self.assertLessEqual(res["dateRight"], res["secRight"] + 1, f"{browser_name}/{theme}: {res}")
                self.assertEqual(res["overflowX"], 0, f"{browser_name}/{theme}: {res}")
                self.assertFalse(res["overlayAfterNav"], f"{browser_name}/{theme}: {res}")
                self.assertFalse(res["bodyClsAfterNav"], f"{browser_name}/{theme}: {res}")
                self.assertEqual(res["appVhAfterNav"], "", f"{browser_name}/{theme}: {res}")

            self.assertEqual(page_errors, [], f"{browser_name} page errors: {page_errors}")
            browser.close()

    def test_01_chromium_mobile_sheet_isolation(self) -> None:
        self._run_mobile_checks("chromium")

    def test_02_webkit_mobile_sheet_isolation(self) -> None:
        self._run_mobile_checks("webkit")


if __name__ == "__main__":
    unittest.main()
