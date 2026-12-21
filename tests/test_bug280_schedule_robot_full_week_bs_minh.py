#!/usr/bin/env python3
"""Regression & E2E verification for BUG-280:
1) SchedulePage.renderRobotSection displays 100% of the week's Robot surgeries
   (no longer filtered to 1 selected day / today) on both Desktop & Mobile.
2) BS Minh (pttminh, staffId=12, isAdmin=False) sees sticky 'Phu 1-3' action button
   within viewport (even at 1024x768) and can click either the button or directly
   on the Phu 1-3 cells/team-grid to assign assistants (PATCH /api/robot-assistants -> 200).
3) Head nurse (staffId=3, isAdmin=True) sees all 4 week cases read-only (0 edit buttons,
   PATCH -> 403), and backend can_edit_robot_assistants handles int/str staffId=12 & pttminh.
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


def _current_week_monday() -> datetime.date:
    today = datetime.now(timezone(timedelta(hours=7))).date()
    return today - timedelta(days=today.weekday())


class TestBug280ScheduleRobotFullWeekBsMinh(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug280_")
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
        os.environ["JWT_SECRET"] = "bug280-test-secret-2026-ptdtt-key"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        mon = _current_week_monday()
        cls.wk_key = mon.isoformat()
        cls.week_dates = [(mon + timedelta(days=i)).isoformat() for i in range(7)]

        synth_staff = copy.deepcopy(src_db.get("staff") or [])[:15]
        # Ensure staffId 3 (ĐD Trưởng) and 12 (BS Minh) exist in staff list
        ids_present = {int(s["id"]) for s in synth_staff if "id" in s}
        if 3 not in ids_present:
            synth_staff.append({"id": 3, "name": "Nguyễn Thị Ngọc Thùy", "title": "CNĐD", "role": "Điều dưỡng trưởng"})
        if 12 not in ids_present:
            synth_staff.append({"id": 12, "name": "Phạm Thị Tuyết Minh", "title": "BSCKI", "role": "Bác sĩ chính"})

        cls.synth_surgeries = [
            {
                "id": 9501,
                "date": cls.week_dates[0],  # T2
                "patientName": "BN ROBOT BUG280 T2",
                "birthYear": 1970,
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "H",
                "robotCaseSlot": "Ca 1",
                "mainSurgeon": 1,
                "diagnosis": "U trực tràng cao",
                "method": "Phẫu thuật Robot cắt trước",
                "caseRevision": 1,
                "isTestSandboxCase": False,
            },
            {
                "id": 9502,
                "date": cls.week_dates[1],  # T3
                "patientName": "BN ROBOT BUG280 T3",
                "birthYear": 1968,
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "D",
                "robotCaseSlot": "Ca 2",
                "mainSurgeon": 2,
                "diagnosis": "U đại tràng sigma",
                "method": "Phẫu thuật Robot cắt đại tràng sigma",
                "caseRevision": 1,
                "isTestSandboxCase": False,
            },
            {
                "id": 9503,
                "date": cls.week_dates[3],  # T5
                "patientName": "BN ROBOT BUG280 T5",
                "birthYear": 1965,
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "H",
                "robotCaseSlot": "Ca 1",
                "mainSurgeon": 1,
                "diagnosis": "U trực tràng giữa",
                "method": "Phẫu thuật Robot cắt trước thấp",
                "caseRevision": 1,
                "isTestSandboxCase": False,
            },
            {
                "id": 9504,
                "date": cls.week_dates[4],  # T6
                "patientName": "BN ROBOT BUG280 T6",
                "birthYear": 1973,
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "H",
                "robotCaseSlot": "Ca 2",
                "mainSurgeon": 2,
                "diagnosis": "U trực tràng thấp",
                "method": "Phẫu thuật Robot Miles",
                "caseRevision": 1,
                "isTestSandboxCase": False,
            },
        ]

        db_payload = {
            "_version": 20,
            "staff": synth_staff,
            "departedStaff": [],
            "rooms": [{"id": 1, "name": "Phòng 705", "floor": "T7", "beds": 6, "doctorIds": [1, 2]}],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [{"id": 1, "weekKey": cls.wk_key, "positions": {"trucBCN": {"T2_0": 2}}, "notes": ""}],
            "reports16h": [],
            "reports7h": [],
            "surgeries": cls.synth_surgeries,
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [],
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

        users = {
            "pttminh": {
                "passwordHash": cls.sf._hash_password("MinhPass2026!"),
                "name": "Phạm Thị Tuyết Minh",
                "title": "BSCKI",
                "role": "Bác sĩ chính",
                "staffId": 12,
                "isAdmin": False,
                "isSuperAdmin": False,
                "isRobotCoordinator": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "ddtruong": {
                "passwordHash": cls.sf._hash_password("DdTruong2026!"),
                "name": "Nguyễn Thị Ngọc Thùy",
                "title": "CNĐD",
                "role": "Điều dưỡng trưởng",
                "staffId": 3,
                "isAdmin": True,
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
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612061627"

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

    def _open_page(self, user_key: str, width: int, height: int, theme: str = "light"):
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
        ctx = self.browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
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
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && typeof App !== 'undefined')",
            timeout=12000,
        )
        page.evaluate(
            "(t) => { if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark'); else document.documentElement.removeAttribute('data-theme'); }",
            theme,
        )
        return ctx, page, console_errs, page_errs

    def test_01_backend_can_edit_robot_assistants_accepts_pttminh_and_str_id_blocks_head_nurse(self) -> None:
        self.assertTrue(self.eng.can_edit_robot_assistants({"username": "pttminh", "staffId": 12}))
        self.assertTrue(self.eng.can_edit_robot_assistants({"username": "other", "staffId": "12"}))
        self.assertTrue(self.eng.can_edit_robot_assistants({"username": "pttminh", "staffId": None}))
        self.assertFalse(self.eng.can_edit_robot_assistants({"username": "ddtruong", "staffId": 3, "isAdmin": True}))
        self.assertFalse(self.eng.can_edit_robot_assistants({"username": "ddtruong", "staffId": "3", "isAdmin": True}))

        client = self.sf.app.test_client()
        minh_token = self.sf._create_jwt("pttminh", self._users["pttminh"])
        dd_token = self.sf._create_jwt("ddtruong", self._users["ddtruong"])

        # Head nurse must be rejected with 403
        r_dd = client.patch(
            "/api/robot-assistants",
            headers={"Authorization": f"Bearer {dd_token}", "X-Client-Build": self.sw_build_ver},
            json={"surgeryId": 9501, "assistSurgeon1": 5},
        )
        self.assertEqual(r_dd.status_code, 403)

        # BS Minh (pttminh, isAdmin=False) succeeds with 200
        r_minh = client.patch(
            "/api/robot-assistants",
            headers={"Authorization": f"Bearer {minh_token}", "X-Client-Build": self.sw_build_ver},
            json={"surgeryId": 9501, "assistSurgeon1": 5, "expectedCaseRevision": 1},
        )
        self.assertEqual(r_minh.status_code, 200, r_minh.get_data(as_text=True))
        body = r_minh.get_json()
        self.assertTrue(body.get("ok"))
        self.assertEqual(body["surgery"]["assistSurgeon1"], 5)

    def test_02_bs_minh_sees_all_week_robot_cases_and_edits_desktop_and_mobile(self) -> None:
        # 1) Desktop 1024x768 (narrow laptop) Light & 1280x800 Dark (#0C1022)
        for vw, vh, theme in ((1024, 768, "light"), (1280, 800, "dark")):
            ctx, page, cerr, perr = self._open_page("pttminh", vw, vh, theme=theme)
            try:
                page.evaluate("() => App.navigate('schedule')")
                page.wait_for_selector(".robot-table--synced", timeout=8000)

                info = page.evaluate(
                    """() => {
                        const rows = document.querySelectorAll('.robot-table--synced tbody tr.sched-rbt-row--linked');
                        const badge = document.querySelector('.robot-card-header-badge')?.textContent?.trim() || '';
                        const btn = document.querySelector('.robot-table--synced .sched-rbt-assist-btn');
                        const btnRect = btn ? btn.getBoundingClientRect() : null;
                        const editCells = document.querySelectorAll('.robot-table--synced td.sched-rbt-assist-cell.is-editable');
                        return {
                            rowCount: rows.length,
                            badge,
                            hasBtn: Boolean(btn),
                            btnInViewport: Boolean(btnRect && btnRect.width > 0 && btnRect.right <= window.innerWidth + 1 && btnRect.left >= 0),
                            editCellCount: editCells.length,
                            overflow: document.documentElement.scrollWidth - window.innerWidth
                        };
                    }"""
                )
                print(f"[BUG-280 Desktop {vw}x{vh} {theme}] {info}")
                self.assertEqual(info["rowCount"], 4, f"Expected all 4 week cases, got {info}")
                self.assertIn("Tuần: 4 ca", info["badge"])
                self.assertTrue(info["hasBtn"] and info["btnInViewport"], f"Edit button missing/clipped: {info}")
                self.assertEqual(info["editCellCount"], 16)  # 4 rows x 4 Phu columns
                self.assertLessEqual(info["overflow"], 0)

                # Click directly on a Phu 1-3 cell of row 9502 (T3) -> opens UnifiedSurgeryForm Step 3 (unlocked 3-step)
                target_sid = 9502
                page.click(f'tr[data-robot-entry-id="surg-{target_sid}"] td.sched-rbt-assist-cell.is-editable')
                page.wait_for_selector("#usf-overlay #usf-robot-assist-slots", timeout=5000)

                chosen = page.evaluate(
                    """() => {
                        const btns = Array.from(document.querySelectorAll('#usf-robot-assist-slots [data-usf-slot="1"][data-usf-aid]'));
                        const btn = btns.find(b => !b.disabled && b.getAttribute('aria-pressed') !== 'true');
                        return btn ? { aid: btn.getAttribute('data-usf-aid'), text: btn.textContent.trim() } : null;
                    }"""
                )
                self.assertIsNotNone(chosen, "Expected at least one selectable P1 assistant doctor")
                page.click(f'#usf-robot-assist-slots [data-usf-slot="1"][data-usf-aid="{chosen["aid"]}"]')
                self.assertEqual(
                    page.get_attribute(f'#usf-robot-assist-slots [data-usf-slot="1"][data-usf-aid="{chosen["aid"]}"]', "aria-pressed"),
                    "true",
                )
                # Ensure Stepper has all 3 steps unlocked in Edit mode
                locked_steps = page.evaluate(
                    """() => Array.from(document.querySelectorAll('#usf-stepper .ds-step-btn')).map(s => s.classList.contains('is-locked'))"""
                )
                self.assertEqual(locked_steps, [False, False, False])
                page.evaluate("() => UnifiedSurgeryForm.close()")
                self.assertEqual(cerr, [])
                self.assertEqual(perr, [])
            finally:
                ctx.close()

        # 2) Mobile 390x844 Light & Dark (#0C1022)
        for theme in ("light", "dark"):
            mctx, mpage, mcerr, mperr = self._open_page("pttminh", 390, 844, theme=theme)
            try:
                mpage.evaluate("() => App.navigate('schedule')")
                mpage.wait_for_selector(".sched-robot-mobile-summary", timeout=8000)
                sum_txt = mpage.locator(".sched-robot-mobile-summary").text_content() or ""
                self.assertIn("4 ca", sum_txt)

                # Collapsed by default (preserves feat239), click Xem nhanh -> all 4 cards visible
                self.assertFalse(mpage.locator(".robot-surgery-card").is_visible())
                mpage.click(".sched-robot-toggle-btn")
                mpage.wait_for_selector(".robot-mobile-cards .robot-card-item", timeout=5000)

                mob_info = mpage.evaluate(
                    """() => {
                        const cards = document.querySelectorAll('.robot-mobile-cards .robot-card-item');
                        const btn = document.querySelector('.robot-mobile-cards .sched-rbt-assist-btn');
                        const btnH = btn ? btn.getBoundingClientRect().height : 0;
                        const grids = document.querySelectorAll('.robot-mobile-cards .robot-team-grid.is-editable');
                        return {
                            cardCount: cards.length,
                            btnH,
                            editableGrids: grids.length,
                            overflow: document.documentElement.scrollWidth - window.innerWidth
                        };
                    }"""
                )
                print(f"[BUG-280 Mobile {theme}] {mob_info}")
                self.assertEqual(mob_info["cardCount"], 4)
                self.assertGreaterEqual(mob_info["btnH"], 44.0)
                self.assertEqual(mob_info["editableGrids"], 4)
                self.assertLessEqual(mob_info["overflow"], 0)

                # Tap directly on robot-team-grid of 3rd card (T5 case) -> opens UnifiedSurgeryForm Step 3
                mpage.locator(".robot-mobile-cards .robot-team-grid.is-editable").nth(2).click()
                mpage.wait_for_selector("#usf-overlay #usf-robot-assist-slots", timeout=5000)
                chosen_mob = mpage.evaluate(
                    """() => {
                        const btns = Array.from(document.querySelectorAll('#usf-robot-assist-slots [data-usf-slot="2"][data-usf-aid]'));
                        const btn = btns.find(b => !b.disabled && b.getAttribute('aria-pressed') !== 'true');
                        return btn ? { aid: btn.getAttribute('data-usf-aid'), text: btn.textContent.trim() } : null;
                    }"""
                )
                self.assertIsNotNone(chosen_mob)
                mpage.click(f'#usf-robot-assist-slots [data-usf-slot="2"][data-usf-aid="{chosen_mob["aid"]}"]')
                self.assertEqual(
                    mpage.get_attribute(f'#usf-robot-assist-slots [data-usf-slot="2"][data-usf-aid="{chosen_mob["aid"]}"]', "aria-pressed"),
                    "true",
                )
                mpage.evaluate("() => UnifiedSurgeryForm.close()")

                self.assertEqual(mcerr, [])
                self.assertEqual(mperr, [])
            finally:
                mctx.close()

    def test_03_head_nurse_readonly_sees_full_week_without_edit_buttons(self) -> None:
        ctx, page, cerr, perr = self._open_page("ddtruong", 1280, 800, theme="light")
        try:
            page.evaluate("() => App.navigate('schedule')")
            page.wait_for_selector(".robot-table--synced", timeout=8000)
            self.assertEqual(page.locator(".robot-table--synced tbody tr.sched-rbt-row--linked").count(), 4)
            self.assertEqual(page.locator(".robot-table--synced .sched-rbt-assist-btn").count(), 0)
            self.assertEqual(page.locator(".robot-table--synced .sched-rbt-assist-cell.is-editable").count(), 0)
            self.assertEqual(cerr, [])
            self.assertEqual(perr, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
