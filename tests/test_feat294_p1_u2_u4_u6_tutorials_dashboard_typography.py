#!/usr/bin/env python3
"""Playwright E2E & Contract Verification Suite for FEAT-294 (Giai đoạn 1 UX):
  - U2: Tutorials (Onboarding, SurgeryTutorial, RobotTutorial, ScheduleTutorial)
        max 3 steps, role-based, plain clinical language (no technical jargon),
        first-visit auto-open once (close persists to localStorage), ? always reopens.
  - U4: Mobile Dashboard re-layout: no duplicate "Tổng quan" title, KPI cards above
        1-row compact birthday banner, "PT hôm nay" compact breakdown without ellipsis clip.
  - U6: Zero CSS declarations < 12px across css/*.css; mobile < 389px (360x800) topbar
        5 buttons >= 44x44px with 0px horizontal overflow; computed dashboard text >= 12px.
"""

from __future__ import annotations

import copy
import glob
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


class TestFeat294Phase1UxPolish(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat294_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat294-unit-test-secret-2026-ptdtt"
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

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_vn = datetime.now(timezone(timedelta(hours=7))).date()
        today_iso = today_vn.isoformat()
        monday = today_vn - timedelta(days=today_vn.weekday())
        week_key = monday.isoformat()

        staff = copy.deepcopy(src_db.get("staff") or [])
        for st in staff:
            if int(st.get("id") or 0) == 2:
                st["dob"] = f"{today_vn.day:02d}/{today_vn.month:02d}/1985"
                st["birthday"] = f"{today_vn.day:02d}/{today_vn.month:02d}/1985"
                st["birthDate"] = f"1985-{today_vn.month:02d}-{today_vn.day:02d}"

        cfg = copy.deepcopy(cls.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["rolloutAccessMode"] = "all_staff"
        cfg["sandboxOnlyMode"] = False

        db_payload = {
            "_version": 12,
            "staff": staff,
            "departedStaff": [],
            "rooms": copy.deepcopy(src_db.get("rooms") or []),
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
                    "id": 9992941,
                    "patientName": "NGUYEN VAN TEST MOT",
                    "birthYear": 1966,
                    "date": today_iso,
                    "surgeryType": "chuongtrinh",
                    "approachType": "noisoi",
                    "diagnosis": "U đại tràng phải",
                    "method": "PTNS cắt đại tràng phải",
                    "duration": 120,
                    "mainSurgeon": 1,
                },
                {
                    "id": 9992942,
                    "patientName": "TRAN THI TEST HAI",
                    "birthYear": 1972,
                    "date": today_iso,
                    "surgeryType": "yeucau",
                    "approachType": "noisoi",
                    "diagnosis": "U đại tràng sigma",
                    "method": "PTNS cắt đại tràng sigma",
                    "duration": 120,
                    "mainSurgeon": 2,
                },
                {
                    "id": 9992943,
                    "patientName": "LE VAN TEST BA",
                    "birthYear": 1960,
                    "date": today_iso,
                    "surgeryType": "bankhan",
                    "approachType": "momor",
                    "diagnosis": "Tắc ruột do u",
                    "method": "Mổ mở làm hậu môn nhân tạo",
                    "duration": 90,
                    "mainSurgeon": 4,
                },
                {
                    "id": 9992944,
                    "patientName": "PHAM THI TEST BON",
                    "birthYear": 1969,
                    "date": today_iso,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "diagnosis": "U trực tràng giữa",
                    "method": "Phẫu thuật Robot cắt đoạn trực tràng",
                    "duration": 150,
                    "mainSurgeon": 1,
                    "assistSurgeon1": 5,
                },
            ],
            "surgeriesTrash": [],
            "robotCases": [],
            "robotCasesTrash": [],
            "robotConfig": {
                "coordinators": [
                    {"staffId": 2, "name": "BSCKII. Vũ Khương An", "active": True},
                    {"staffId": 5, "name": "BSCKII. Lê Hữu Hậu", "active": True},
                ],
                "consultants": [1, 2, 5],
            },
            "surgeryApprovals": [],
            "surgeryApprovalConfig": cfg,
            "researchTopics": [],
            "conferences": [],
            "nckhProjects": [],
            "tasks": [],
            "notifications": [],
        }
        (data_dir / "db.json").write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat294Test!2026")
        auth_payload = {
            "users": {
                "vkan": {
                    "staffId": 2,
                    "name": "BSCKII. Vũ Khương An",
                    "role": "BS Phó trưởng khoa",
                    "title": "BSCKII",
                    "isAdmin": True,
                    "isSuperAdmin": True,
                    "passwordHash": pw_hash,
                    "mustChangePassword": False,
                }
            }
        }
        (data_dir / "auth.json").write_text(json.dumps(auth_payload, ensure_ascii=False, indent=2), encoding="utf-8")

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

        cls.token = cls.sf._create_jwt(
            "vkan",
            {
                "username": "vkan",
                "staffId": 2,
                "name": "BSCKII. Vũ Khương An",
                "role": "BS Phó trưởng khoa",
                "title": "BSCKII",
                "isAdmin": True,
                "isSuperAdmin": True,
            }
        )

        cls.port = _find_free_port()
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612071200"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for fn in (cls.server.shutdown, cls.browser.close, cls.pw.stop):
            try:
                fn()
            except Exception:
                pass
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_root_obj.cleanup()

    def _open_page(self, vw: int, vh: int, theme: str = "light", with_tutorials: bool = False):
        ctx = self.browser.new_context(viewport={"width": vw, "height": vh})
        page = ctx.new_page()
        session_obj = {
            "username": "vkan",
            "staffId": 2,
            "name": "BSCKII. Vũ Khương An",
            "role": "BS Phó trưởng khoa",
            "title": "BSCKII",
            "isAdmin": True,
            "isSuperAdmin": True,
            "token": self.token,
        }
        dismiss_script = "" if with_tutorials else """
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_disable_tutorials', '1');
        """
        page.add_init_script(f"""
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(self.token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(self.token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            {dismiss_script}
        """)
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda err: page_errs.append(str(err)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('dashboard-page'))",
            timeout=12000,
        )
        return ctx, page, console_errs, page_errs

    def test_01_u2_tutorials_max_3_steps_no_jargon_first_visit_and_reopen(self) -> None:
        ctx, page, cerr, perr = self._open_page(1440, 900, theme="light", with_tutorials=True)
        banned_re = re.compile(r"(Ctrl/Cmd\+Enter|Server ACK|kiểm tra trùng 2 tầng|liên thông 2 chiều|Zero-Local-PHI|Ctrl\+K|⌘K|\bslot\b)", re.I)
        try:
            # 1. Onboarding: <= 3 steps, plain clinical copy, completes cleanly & does not reopen on reload
            page.wait_for_selector("#onboarding-overlay .onboarding-tooltip", timeout=6000)
            onb_info = page.evaluate("""() => ({
                defaultLen: Onboarding.steps.length,
                roleLen: Onboarding.getSteps().length,
                dump: JSON.stringify(Onboarding.getSteps())
            })""")
            self.assertLessEqual(onb_info["defaultLen"], 3)
            self.assertLessEqual(onb_info["roleLen"], 3)
            self.assertIsNone(banned_re.search(onb_info["dump"]), f"Technical jargon in Onboarding: {onb_info['dump']}")

            page.click("#onboarding-overlay .onb-btn-skip")
            self.assertEqual(page.locator("#onboarding-overlay").count(), 0)
            self.assertEqual(page.evaluate("() => localStorage.getItem('ptdtt_onboarding_done')"), "true")
            self.assertFalse(page.evaluate("() => Onboarding.shouldShow()"))

            # 2. SurgeryTutorial: auto-opens once (3 steps), Đóng persists localStorage so reload won't auto-open, ? reopens
            page.click("#nav-surgery")
            page.wait_for_selector("#surgery-tutorial-overlay #surg-tut-card", timeout=5000)
            self.assertIn("Bước 1/3", page.locator("#surgery-tutorial-overlay .rbt-tut-badge").inner_text())
            surg_dump = page.evaluate("() => JSON.stringify(SurgeryTutorial.getSteps())")
            self.assertEqual(page.evaluate("() => SurgeryTutorial.getSteps().length"), 3)
            self.assertIsNone(banned_re.search(surg_dump), f"Technical jargon in SurgeryTutorial: {surg_dump}")

            page.click("#surg-tut-close-btn")
            self.assertEqual(page.evaluate("() => localStorage.getItem('ptdtt_surgery_tutorial_v261204_dismissed:vkan')"), "1")
            page.click("#surg-tutorial-btn")
            page.wait_for_selector("#surgery-tutorial-overlay #surg-tut-card", timeout=4000)
            page.keyboard.press("Escape")

            # 3. RobotTutorial: auto-opens once (3 steps), × persists localStorage, ? reopens
            page.click("#nav-robot-schedule")
            page.wait_for_selector("#robot-tutorial-overlay #rbt-tut-card", timeout=6000)
            self.assertIn("Bước 1/3", page.locator("#robot-tutorial-overlay .rbt-tut-badge").inner_text())
            rbt_dump = page.evaluate("() => JSON.stringify(RobotTutorial.getSteps())")
            self.assertEqual(page.evaluate("() => RobotTutorial.getSteps().length"), 3)
            self.assertIsNone(banned_re.search(rbt_dump), f"Technical jargon in RobotTutorial: {rbt_dump}")

            page.click("#rbt-tut-close-x")
            self.assertEqual(page.evaluate("() => localStorage.getItem('ptdtt_robot_tutorial_v3_dismissed:vkan')"), "1")
            page.click("#rbt-tutorial-btn")
            page.wait_for_selector("#robot-tutorial-overlay #rbt-tut-card", timeout=4000)
            page.keyboard.press("Escape")

            # 4. ScheduleTutorial: auto-opens once (3 steps), Đóng persists localStorage, ? reopens
            page.click("#nav-schedule")
            page.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=6000)
            self.assertIn("Bước 1/3", page.locator("#schedule-tutorial-overlay .rbt-tut-badge").inner_text())
            sched_dump = page.evaluate("() => JSON.stringify(ScheduleTutorial.getSteps())")
            self.assertEqual(page.evaluate("() => ScheduleTutorial.getSteps().length"), 3)
            self.assertIsNone(banned_re.search(sched_dump), f"Technical jargon in ScheduleTutorial: {sched_dump}")

            page.click("#sched-tut-close-btn")
            self.assertEqual(page.evaluate("() => localStorage.getItem('ptdtt_schedule_tutorial_v2_dismissed:vkan')"), "1")
            page.click("#sched-tutorial-btn")
            page.wait_for_selector("#schedule-tutorial-overlay #sched-tut-card", timeout=4000)
            page.keyboard.press("Escape")

            # Reloading must NOT auto-open any of the 3 modules again
            page.reload(wait_until="load")
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=12000)
            for nav_sel, overlay_sel in (
                ("#nav-surgery", "#surgery-tutorial-overlay"),
                ("#nav-robot-schedule", "#robot-tutorial-overlay"),
                ("#nav-schedule", "#schedule-tutorial-overlay"),
            ):
                page.click(nav_sel)
                page.wait_for_timeout(280)
                self.assertEqual(page.locator(overlay_sel).count(), 0, f"{overlay_sel} re-opened after reload")

            self.assertEqual(cerr, [])
            self.assertEqual(perr, [])
        finally:
            ctx.close()

    def test_02_u4_dashboard_mobile_order_birthday_compact_no_dup_title_no_truncate(self) -> None:
        for vw, vh in ((390, 844), (360, 800)):
            for theme in ("light", "dark"):
                with self.subTest(vw=vw, vh=vh, theme=theme):
                    ctx, page, cerr, perr = self._open_page(vw, vh, theme=theme, with_tutorials=False)
                    try:
                        audit = page.evaluate("""() => {
                            const titleEl = document.querySelector('#dashboard-page > .page-header .page-title');
                            const hdrEl = document.querySelector('#dashboard-page > .page-header');
                            const kpiEl = document.querySelector('#dashboard-page > .stats-grid');
                            const bdayEl = document.querySelector('#dashboard-page > .birthday-banner');
                            const bdayCompact = document.querySelector('#dashboard-page .birthday-mobile-compact');
                            const bdayDesktop = document.querySelector('#dashboard-page .birthday-banner-inner');
                            const bdayBtn = document.querySelector('#dashboard-page .birthday-mobile-btn');
                            const surgSub = document.querySelector('#dashboard-page .stat-card[data-dash-nav="surgery"] .stat-change-surgery');
                            return {
                                titleVisible: Boolean(titleEl && getComputedStyle(titleEl).display !== 'none' && titleEl.getBoundingClientRect().height > 0),
                                hdrH: hdrEl ? Math.round(hdrEl.getBoundingClientRect().height) : 999,
                                kpiTop: kpiEl ? Math.round(kpiEl.getBoundingClientRect().top) : 9999,
                                bdayTop: bdayEl ? Math.round(bdayEl.getBoundingClientRect().top) : -1,
                                bdayH: bdayEl ? Math.round(bdayEl.getBoundingClientRect().height) : 999,
                                bdayCompactVisible: Boolean(bdayCompact && getComputedStyle(bdayCompact).display === 'flex'),
                                bdayDesktopHidden: Boolean(!bdayDesktop || getComputedStyle(bdayDesktop).display === 'none'),
                                bdayBtnH: bdayBtn ? Math.round(bdayBtn.getBoundingClientRect().height) : 0,
                                surgText: surgSub ? surgSub.textContent.trim() : '',
                                surgScrollW: surgSub ? surgSub.scrollWidth : 999,
                                surgClientW: surgSub ? surgSub.clientWidth : 0,
                                sw: document.documentElement.scrollWidth,
                                iw: window.innerWidth,
                            };
                        }""")
                        self.assertFalse(audit["titleVisible"], f"Duplicate page-title visible on mobile: {audit}")
                        self.assertLessEqual(audit["hdrH"], 80)
                        self.assertGreater(audit["bdayTop"], audit["kpiTop"], f"Birthday banner must sit BELOW KPI grid: {audit}")
                        self.assertTrue(audit["bdayCompactVisible"])
                        self.assertTrue(audit["bdayDesktopHidden"])
                        self.assertLessEqual(audit["bdayH"], 62, f"Birthday banner not compact 1-row: {audit}")
                        self.assertGreaterEqual(audit["bdayBtnH"], 44)
                        self.assertIn("CT: 1", audit["surgText"])
                        self.assertIn("Robot: 1", audit["surgText"])
                        self.assertLessEqual(audit["surgScrollW"], audit["surgClientW"] + 2, f"PT hôm nay text clipped: {audit}")
                        self.assertLessEqual(audit["sw"], audit["iw"] + 1, f"Horizontal overflow at {vw}x{vh}: {audit}")
                        self.assertEqual(cerr, [])
                        self.assertEqual(perr, [])
                    finally:
                        ctx.close()

    def test_03_u6_css_font_floor_12px_and_mobile_360px_topbar_44x44(self) -> None:
        # 1. Static CSS check across all css/*.css (excluding app.bundle.css)
        below_12 = []
        pattern = re.compile(r"font-size\s*:\s*([0-9.]+)(rem|px)")
        for p in sorted(glob.glob(str(REPO_ROOT / "css" / "*.css"))):
            if p.endswith("app.bundle.css"):
                continue
            txt = pathlib.Path(p).read_text(encoding="utf-8")
            for idx, line in enumerate(txt.splitlines(), 1):
                for m in pattern.finditer(line):
                    val, unit = float(m.group(1)), m.group(2)
                    px = val * 15.0 if unit == "rem" else val
                    if px < 12.0:
                        below_12.append(f"{pathlib.Path(p).name}:{idx} -> {m.group(0)} ({px:.2f}px)")
        self.assertEqual(below_12, [], f"Found CSS font-size < 12px: {below_12}")

        # 2. Live 360x800 (< 389px breakpoint) Light & Dark checks
        for theme in ("light", "dark"):
            with self.subTest(theme=theme):
                ctx, page, cerr, perr = self._open_page(360, 800, theme=theme, with_tutorials=False)
                try:
                    metrics = page.evaluate("""() => {
                        const selectors = [
                            '.mobile-search-btn',
                            '.mobile-header-right .notif-bell-btn',
                            '.mobile-user-avatar',
                            '.mobile-logout-btn',
                        ];
                        const buttons = selectors.map(sel => {
                            const el = document.querySelector(sel);
                            const r = el ? el.getBoundingClientRect() : null;
                            return { sel, w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0 };
                        });
                        const textEls = Array.from(document.querySelectorAll('#dashboard-page *, #mobile-header *'))
                            .filter(el => el.offsetParent !== null && el.childNodes.length === 1 && el.childNodes[0].nodeType === 3 && el.textContent.trim().length > 0);
                        const smallFonts = textEls
                            .map(el => ({ tag: el.className || el.tagName, fs: parseFloat(getComputedStyle(el).fontSize) }))
                            .filter(x => x.fs < 12.0);
                        return {
                            buttons,
                            smallFonts,
                            sw: document.documentElement.scrollWidth,
                            iw: window.innerWidth,
                        };
                    }""")
                    page.click('#mobile-avatar-menu-btn')
                    page.wait_for_selector('#mobile-account-menu .mobile-theme-toggle', state='visible', timeout=3000)
                    theme_rect = page.evaluate("""() => {
                        const el = document.querySelector('#mobile-account-menu .mobile-theme-toggle');
                        const r = el ? el.getBoundingClientRect() : null;
                        return { sel: '.mobile-theme-toggle', w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0 };
                    }""")
                    page.keyboard.press('Escape')
                    metrics["buttons"].append(theme_rect)
                    for b in metrics["buttons"]:
                        self.assertGreaterEqual(b["w"], 44, f"Topbar control width < 44px on 360x800 ({theme}): {b}")
                        self.assertGreaterEqual(b["h"], 44, f"Topbar control height < 44px on 360x800 ({theme}): {b}")
                    self.assertEqual(metrics["smallFonts"], [], f"Computed font < 12px on {theme}: {metrics['smallFonts']}")
                    self.assertLessEqual(metrics["sw"], metrics["iw"] + 1, f"Horizontal overflow at 360x800 ({theme}): {metrics}")
                    self.assertEqual(cerr, [])
                    self.assertEqual(perr, [])
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
