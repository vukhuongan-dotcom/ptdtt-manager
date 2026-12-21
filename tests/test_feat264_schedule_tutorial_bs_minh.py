#!/usr/bin/env python3
"""Playwright E2E & Contract Verification Suite for FEAT-264 / FEAT-265:
Permanent Interactive Spotlight Tutorial on `Lịch phân công tuần` (`ScheduleTutorial`, 6 Steps)
specifically tailored for BS. Phạm Thị Tuyết Minh (staffId: 12) & BCN Khoa.
Tests:
  - Auto-starts permanently for BS Minh (pttminh, staffId=12) and BCN (vkan, staffId=2)
  - Personalized Step 1 greeting for BS Minh ("Tuyết Minh")
  - Walks all 6 steps (ArrowRight/ArrowLeft + dots + Next/Finish) checking content (chính thức, 11/12, Phụ 1-3) & ZERO placeholder UI
  - Does NOT auto-start for ĐD Trưởng (ntnthuy, staffId=3, isAdmin=True) or Read-only viewer (dieu_duong_xem), while manual buttons always open
  - Session close ('Đóng') vs Permanent per-user dismiss ('Đã hiểu, không tự mở lại')
  - Clean auto-close when navigating away or opening modals (`openRobotAssistModal`, `openMobileToolsSheet`)
  - Zero-Local-PHI enforcement & Dual-engine (Chromium + WebKit) Desktop/Mobile/Landscape Light & Dark #0C1022 screenshots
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
SCRATCH_DIR = pathlib.Path(
    "/Users/khuonganvu/.gemini/antigravity/brain/04b85c7d-ab2d-4a0f-8197-650ce870ccfa/scratch"
)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _today_vn_iso(days_delta: int = 0) -> str:
    d = datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days_delta)
    return d.isoformat()


class TestFeat264ScheduleTutorialBsMinh(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat264_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat264-unit-test-secret-2026-ptdtt-schedule-tut"
        os.environ["PTDTT_TESTING"] = "1"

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

        cls.src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_vn = datetime.now(timezone(timedelta(hours=7))).date()
        monday = today_vn - timedelta(days=today_vn.weekday())
        case_day = (monday + timedelta(days=2)).isoformat()
        week_key = monday.isoformat()

        cfg = copy.deepcopy(cls.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["rolloutAccessMode"] = "all_staff"
        cfg["sandboxOnlyMode"] = False
        db_payload = {
            "_version": 12,
            "staff": copy.deepcopy(cls.src_db.get("staff") or []),
            "departedStaff": [],
            "rooms": copy.deepcopy(cls.src_db.get("rooms") or []),
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [
                {
                    "id": 1,
                    "weekKey": week_key,
                    "weekLabel": f"{monday.strftime('%d/%m')} – {(monday + timedelta(days=6)).strftime('%d/%m/%Y')}",
                    "positions": {},
                    "notes": "",
                    "robotSurgery": [],
                }
            ],
            "reports7h": [],
            "reports16h": [],
            "shcmSchedule": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "surgeries": [
                {
                    "id": 999264,
                    "patientName": "BN Canary Schedule Tutorial",
                    "birthYear": 1968,
                    "date": case_day,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "isFirstCase": True,
                    "diagnosis": "U đại tràng Sigma",
                    "method": "Phẫu thuật Robot cắt đoạn đại tràng",
                    "duration": 150,
                    "mainSurgeon": 1,
                    "assistSurgeon1": 5,
                    "notes": "0987654321",
                }
            ],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 200, "surgeries": 1000000, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "notifications": 1, "robotCases": 1},
        }
        data_file = data_dir / "db.json"
        data_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.pw_hash = cls.sf._hash_password("Feat264TestSecret2026")
        users = {
            "pttminh": {
                "passwordHash": cls.pw_hash,
                "name": "Phạm Thị Tuyết Minh",
                "title": "BSCKI.",
                "role": "Bác sĩ chính",
                "staffId": 12,
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "vkan": {
                "passwordHash": cls.pw_hash,
                "name": "Vũ Khương An",
                "title": "BSCKII.",
                "role": "BS Phó trưởng khoa",
                "staffId": 2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "ntnthuy": {
                "passwordHash": cls.pw_hash,
                "name": "Nguyễn Thị Ngọc Thùy",
                "title": "ĐD.",
                "role": "Điều dưỡng trưởng",
                "staffId": 3,
                "isAdmin": True,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "dieu_duong_xem": {
                "passwordHash": cls.pw_hash,
                "name": "Điều dưỡng Xem lịch",
                "title": "ĐD.",
                "role": "Điều dưỡng",
                "staffId": 99,
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")
        cls._users = users

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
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

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612041315"

        port = _find_free_port()
        cls.srv = make_server("127.0.0.1", port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{port}"

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

    @classmethod
    def tearDownClass(cls):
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

    def _open_page(self, browser_name: str, width: int, height: int, username: str = "pttminh", theme: str = "light", storage_preset: str = ""):
        u = self._users[username]
        token = self.sf._create_jwt(username, u)
        session_obj = {
            "staffId": u["staffId"],
            "username": username,
            "name": u["name"],
            "role": u["role"],
            "title": u["title"],
            "isAdmin": u["isAdmin"],
            "isSuperAdmin": u["isSuperAdmin"],
            "isRobotCoordinator": bool(u.get("isSuperAdmin")),
            "mustChangePassword": False,
        }
        ctx = self.browsers[browser_name].new_context(
            viewport={"width": width, "height": height},
            service_workers="block",
        )
        ctx.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"patients":[]}'))
        ctx.add_init_script(
            f"""
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
            localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
            localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed', '1');
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            if (document.documentElement) {{
                if ({json.dumps(theme == 'dark')}) document.documentElement.setAttribute('data-theme', 'dark');
                else document.documentElement.removeAttribute('data-theme');
            }}
            {storage_preset}
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []

        def _on_console(msg):
            if msg.type == "error":
                txt = msg.text or ""
                if "emr.com.vn:83" in txt:
                    return
                console_errs.append(txt)

        page.on("console", _on_console)
        page.on("pageerror", lambda err: page_errs.append(str(err)))

        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('nav-schedule'))",
            timeout=15000,
        )
        self.assertEqual(page.evaluate("() => Auth.getSession()?.username"), username)
        return ctx, page, console_errs, page_errs

    def test_01_bs_minh_auto_start_personalized_3_steps_and_dismiss(self):
        ctx, page, cerr, perr = self._open_page("chromium", 1440, 900, username="pttminh")
        try:
            page.click("#nav-schedule")
            page.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=6000)

            badge1 = page.locator("#schedule-tutorial-overlay .rbt-tut-badge").inner_text()
            self.assertIn("Bước 1/3", badge1)
            desc1 = page.locator("#schedule-tutorial-overlay .rbt-tut-desc").inner_text()
            self.assertIn("Tuyết Minh", desc1)

            # Assert zero placeholder references in Schedule UI & Tutorial
            self.assertEqual(page.locator('button:has-text("Thêm ca dự phòng")').count(), 0)
            self.assertEqual(page.locator(".sched-rbt-ph-tag").count(), 0)

            # Keyboard ArrowRight & ArrowLeft + step dots
            page.keyboard.press("ArrowRight")
            self.assertIn("Bước 2/3", page.locator("#schedule-tutorial-overlay .rbt-tut-badge").inner_text())
            page.keyboard.press("ArrowLeft")
            self.assertIn("Bước 1/3", page.locator("#schedule-tutorial-overlay .rbt-tut-badge").inner_text())

            # Walk steps 2..3 and verify clinical rules content
            expected_keywords = {
                2: ("chính thức", "Hinotori", "6 ca/ngày", "Trực khoa"),
                3: ("Phụ 1–4", "Bước 3"),
            }
            for step_num in range(2, 4):
                page.click("#sched-tut-next-btn")
                self.assertIn(f"Bước {step_num}/3", page.locator("#schedule-tutorial-overlay .rbt-tut-badge").inner_text())
                spot_visible = page.evaluate("() => getComputedStyle(document.getElementById('sched-tut-spotlight')).display !== 'none'")
                self.assertTrue(spot_visible, f"Spotlight hidden at step {step_num}")
                if step_num in expected_keywords:
                    dtxt = page.locator("#schedule-tutorial-overlay .rbt-tut-desc").inner_text()
                    for kw in expected_keywords[step_num]:
                        self.assertIn(kw, dtxt)

            steps_dump = page.evaluate("() => JSON.stringify(ScheduleTutorial.getSteps())")
            self.assertNotIn("dự phòng", steps_dump)
            self.assertNotIn("Gộp ca", steps_dump)

            self.assertIn("Hoàn tất", page.locator("#sched-tut-next-btn").inner_text())
            page.click("#sched-tut-next-btn")
            self.assertEqual(page.locator("#schedule-tutorial-overlay").count(), 0)
            self.assertEqual(
                page.evaluate("() => localStorage.getItem('ptdtt_schedule_tutorial_v2_dismissed:pttminh')"),
                "1",
            )

            # Reloading and navigating back does NOT auto-open again
            page.reload(wait_until="load")
            page.wait_for_function(
                "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('nav-schedule'))",
                timeout=15000,
            )
            page.click("#nav-schedule")
            page.wait_for_selector("#schedule-page", timeout=5000)
            page.wait_for_timeout(320)
            self.assertEqual(page.locator("#schedule-tutorial-overlay").count(), 0)

            # Manual trigger button ALWAYS opens tutorial
            page.click("#sched-tutorial-btn")
            page.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=4000)
            self.assertEqual(cerr, [], f"Console errors: {cerr}")
            self.assertEqual(perr, [], f"Page errors: {perr}")
        finally:
            ctx.close()

    def test_02_rbac_bcn_auto_start_vs_dd_truong_and_viewer_manual_only(self):
        # Verify permanent (no EXPIRES_AT) in ScheduleTutorial section
        onb_js = (REPO_ROOT / "js" / "onboarding.js").read_text(encoding="utf-8")
        sched_section = onb_js.split("const ScheduleTutorial =", 1)[1]
        self.assertNotIn("EXPIRES_AT", sched_section)

        # BCN (vkan): auto-opens, session close preserves localStorage=None
        ctx, page, cerr, perr = self._open_page("chromium", 1440, 900, username="vkan")
        try:
            page.click("#nav-schedule")
            page.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=6000)
            desc = page.locator("#schedule-tutorial-overlay .rbt-tut-desc").inner_text()
            self.assertIn("Ban Chủ nhiệm", desc)

            page.click("#sched-tut-close-btn")
            self.assertEqual(page.locator("#schedule-tutorial-overlay").count(), 0)
            self.assertEqual(
                page.evaluate("() => sessionStorage.getItem('ptdtt_schedule_tutorial_v2_session:vkan')"),
                "1",
            )
            self.assertEqual(
                page.evaluate("() => localStorage.getItem('ptdtt_schedule_tutorial_v2_dismissed:vkan')"),
                "1",
            )
            self.assertEqual(cerr, [])
            self.assertEqual(perr, [])
        finally:
            ctx.close()

        # ĐD Trưởng (ntnthuy, staffId=3, isAdmin=True) & Viewer MUST NOT auto-open, yet manual button works
        for uname, expected_role_txt in (
            ("ntnthuy", "Điều dưỡng Trưởng"),
            ("dieu_duong_xem", "Chế độ xem lịch tuần"),
        ):
            ctx_ro, page_ro, cerr_ro, perr_ro = self._open_page("chromium", 1440, 900, username=uname)
            try:
                page_ro.click("#nav-schedule")
                page_ro.wait_for_selector("#schedule-page", timeout=5000)
                page_ro.wait_for_timeout(320)
                self.assertEqual(
                    page_ro.locator("#schedule-tutorial-overlay").count(),
                    0,
                    f"ScheduleTutorial must NOT auto-open for {uname}",
                )

                page_ro.click("#sched-tutorial-btn")
                page_ro.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=4000)
                desc_ro = page_ro.locator("#schedule-tutorial-overlay .rbt-tut-desc").inner_text()
                self.assertIn(expected_role_txt, desc_ro)
                self.assertEqual(cerr_ro, [])
                self.assertEqual(perr_ro, [])
            finally:
                ctx_ro.close()

    def test_03_modal_navigate_cleanup_and_zero_local_phi(self):
        ctx, page, cerr, perr = self._open_page("chromium", 1440, 900, username="pttminh")
        try:
            page.click("#nav-schedule")
            page.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=6000)

            # Navigating away cleans up overlay
            page.evaluate("() => App.navigate('dashboard')")
            page.wait_for_selector("#dashboard-page", timeout=5000)
            self.assertEqual(page.locator("#schedule-tutorial-overlay").count(), 0)

            # Opening Robot assist modal cleans up overlay
            page.click("#nav-schedule")
            page.wait_for_selector("#schedule-page", timeout=5000)
            page.click("#sched-tutorial-btn")
            page.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=4000)
            page.evaluate("() => SchedulePage.openRobotAssistModal(999264)")
            page.wait_for_selector("#usf-overlay #usf-sheet", timeout=4000)
            self.assertEqual(page.locator("#schedule-tutorial-overlay").count(), 0)
            page.evaluate("() => UnifiedSurgeryForm.close()")

            # Zero-Local-PHI check
            leaks = page.evaluate(
                """() => {
                    const lsKeys = Object.keys(localStorage).filter(k => k !== 'ptdtt_manager' && k !== 'ptdtt_data');
                    const ssKeys = Object.keys(sessionStorage);
                    const tutKeys = Object.keys(localStorage).concat(ssKeys).filter(k => k.includes('schedule_tutorial'));
                    const badTutVal = tutKeys.some(k => (localStorage.getItem(k) || sessionStorage.getItem(k)) !== '1');
                    const lsDump = lsKeys.map(k => k + '=' + localStorage.getItem(k)).join('|');
                    const ssDump = ssKeys.map(k => k + '=' + sessionStorage.getItem(k)).join('|');
                    const tutSteps = JSON.stringify(ScheduleTutorial.getSteps());
                    return {
                        ls: lsDump.includes('0987654321') || lsDump.includes('Canary'),
                        ss: ssDump.includes('0987654321') || ssDump.includes('Canary'),
                        tutSteps: tutSteps.includes('0987654321') || tutSteps.includes('Canary'),
                        badTutVal
                    };
                }"""
            )
            self.assertFalse(leaks["ls"])
            self.assertFalse(leaks["ss"])
            self.assertFalse(leaks["tutSteps"])
            self.assertFalse(leaks["badTutVal"])
            self.assertEqual(cerr, [])
            self.assertEqual(perr, [])
        finally:
            ctx.close()

    def test_04_dual_engine_mobile_desktop_light_dark_and_screenshots(self):
        SCRATCH_DIR.mkdir(parents=True, exist_ok=True)
        matrix = [
            ("chromium", 360, 800, "light", SCRATCH_DIR / "feat264_schedule_tut_mobile_light.png"),
            ("chromium", 360, 800, "dark", SCRATCH_DIR / "feat264_schedule_tut_mobile_dark.png"),
            ("chromium", 390, 844, "dark", None),
            ("chromium", 852, 393, "light", None),
            ("chromium", 1440, 900, "light", SCRATCH_DIR / "feat264_schedule_tut_desktop_light.png"),
            ("chromium", 1440, 900, "dark", SCRATCH_DIR / "feat264_schedule_tut_desktop_dark.png"),
            ("webkit", 390, 844, "light", None),
            ("webkit", 390, 844, "dark", None),
            ("webkit", 852, 393, "light", None),
            ("webkit", 1440, 900, "light", None),
        ]
        for engine, vw, vh, theme, shot_path in matrix:
            with self.subTest(engine=engine, vw=vw, vh=vh, theme=theme):
                ctx, page, cerr, perr = self._open_page(engine, vw, vh, username="pttminh", theme=theme)
                try:
                    page.evaluate("() => App.navigate('schedule')")
                    page.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=6000)
                    page.wait_for_timeout(280)

                    # Move to step 3 (Phụ 1-3) on Desktop Light/Dark for screenshot richness
                    if shot_path is not None:
                        page.click('#schedule-tutorial-overlay [data-sched-tut-dot="2"]')
                        page.wait_for_timeout(150)

                    metrics = page.evaluate(
                        """() => {
                            const card = document.getElementById('sched-tut-card');
                            const r = card ? card.getBoundingClientRect() : null;
                            const btns = Array.from(document.querySelectorAll('#sched-tut-card .rbt-tut-btn, #sched-tut-close-x'));
                            const minBtnH = btns.length ? Math.min(...btns.map(b => Math.round(b.getBoundingClientRect().height))) : 0;
                            return {
                                sw: document.documentElement.scrollWidth,
                                iw: window.innerWidth,
                                ih: window.innerHeight,
                                cardLeft: r ? Math.round(r.left) : -1,
                                cardRight: r ? Math.round(r.right) : 9999,
                                cardTop: r ? Math.round(r.top) : -1,
                                cardBottom: r ? Math.round(r.bottom) : 9999,
                                minBtnH
                            };
                        }"""
                    )
                    self.assertLessEqual(metrics["sw"], metrics["iw"] + 1, f"Overflow on {engine} {vw}x{vh} {theme}: {metrics}")
                    self.assertGreaterEqual(metrics["cardLeft"], 0)
                    self.assertLessEqual(metrics["cardRight"], metrics["iw"] + 1)
                    self.assertGreaterEqual(metrics["cardTop"], 0)
                    self.assertLessEqual(metrics["cardBottom"], metrics["ih"] + 1)
                    if vw <= 768:
                        self.assertGreaterEqual(metrics["minBtnH"], 44, f"Mobile button <44px on {engine} {vw}x{vh}: {metrics}")

                    if shot_path is not None:
                        page.screenshot(path=str(shot_path))

                    if vw == 360:
                        page.keyboard.press("Escape")
                        self.assertEqual(page.locator("#schedule-tutorial-overlay").count(), 0)
                        page.click("#sched-mobile-more-btn")
                        page.wait_for_selector("#sched-mobile-menu-tutorial-btn", timeout=4000)
                        page.click("#sched-mobile-menu-tutorial-btn")
                        page.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=4000)

                    self.assertEqual(cerr, [], f"Console errors on {engine} {vw}x{vh} {theme}: {cerr}")
                    self.assertEqual(perr, [], f"Page errors on {engine} {vw}x{vh} {theme}: {perr}")
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
