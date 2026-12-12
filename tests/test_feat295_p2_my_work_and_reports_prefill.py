#!/usr/bin/env python3
"""Playwright E2E & API Contract Verification Suite for FEAT-295 (Phase 2 Package C1):
  - P2-1: Role-personalized Dashboard "Việc của tôi" (#dash-my-work-panel) across all role groups,
          with BS Trưởng khoa / BS Phó trưởng khoa (bcn_surgeon) showing BOTH Bác sĩ chính AND Ban Chủ nhiệm branches,
          backed by Zero-PHI summary API GET /api/dashboard/my-work.
  - P2-2: Reports 7h/16h smart prefill from previous report (and surgeries for tomorrow's 16h),
          Zero-copy safety for 7h patient details + explicit copy/reset buttons, edit mode untouched,
          and 1-column large-type mobile dawn form (>= 48x48px steppers, 0px horizontal overflow).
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


class TestFeat295Phase2MyWorkAndReports(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat295_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat295-unit-test-secret-2026-ptdtt"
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
        cls.today_iso = today_vn.isoformat()
        cls.yesterday_iso = (today_vn - timedelta(days=1)).isoformat()
        # Match ReportsPage._getNextSurgeryDay(): Saturday (weekday==5) skips Sunday -> Monday (+2d)
        cls.next_day_iso = (today_vn + timedelta(days=2 if today_vn.weekday() == 5 else 1)).isoformat()
        if today_vn.weekday() == 4:
            # On Friday, 16h report uses Saturday (+1d) and Monday (+3d)
            cls.monday_after_iso = (today_vn + timedelta(days=3)).isoformat()
        else:
            cls.monday_after_iso = None
        monday = today_vn - timedelta(days=today_vn.weekday())
        week_key = monday.isoformat()

        staff = copy.deepcopy(src_db.get("staff") or [])
        staff_by_id = {int(s.get("id") or 0): s for s in staff}

        # Pick canonical members from data/db.json
        bcn_doc = staff_by_id.get(2) or {"id": 2, "name": "BSCKII. Vũ Khương An", "role": "BS Phó trưởng khoa", "title": "BSCKII"}
        surgeon_doc = next((s for s in staff if int(s.get("id") or 0) == 4), None) or {"id": 4, "name": "BSCKII. Võ Nguyễn Anh Tuấn", "role": "Bác sĩ chính", "title": "BSCKII"}
        trainee_doc = next((s for s in staff if "học viên" in str(s.get("role", "")).lower()), None) or {"id": 16, "name": "BS. Học viên Test", "role": "Bác sĩ học viên", "title": "BS"}
        nurse_doc = next((s for s in staff if str(s.get("role", "")).lower() == "điều dưỡng"), None) or {"id": 24, "name": "ĐD. Test", "role": "Điều dưỡng", "title": "CN"}

        cls.accounts = {
            "vkan": {
                "username": "vkan",
                "staffId": int(bcn_doc["id"]),
                "name": bcn_doc["name"],
                "role": bcn_doc.get("role") or "BS Phó trưởng khoa",
                "title": bcn_doc.get("title") or "BSCKII",
                "isAdmin": True,
                "isSuperAdmin": True,
            },
            "vnatuan": {
                "username": "vnatuan",
                "staffId": int(surgeon_doc["id"]),
                "name": surgeon_doc["name"],
                "role": surgeon_doc.get("role") or "Bác sĩ chính",
                "title": surgeon_doc.get("title") or "BSCKII",
                "isAdmin": False,
                "isSuperAdmin": False,
            },
            "bsnt": {
                "username": "bsnt",
                "staffId": int(trainee_doc["id"]),
                "name": trainee_doc["name"],
                "role": trainee_doc.get("role") or "Bác sĩ học viên",
                "title": trainee_doc.get("title") or "BS",
                "isAdmin": False,
                "isSuperAdmin": False,
            },
            "dd_thao": {
                "username": "dd_thao",
                "staffId": int(nurse_doc["id"]),
                "name": nurse_doc["name"],
                "role": nurse_doc.get("role") or "Điều dưỡng",
                "title": nurse_doc.get("title") or "CN",
                "isAdmin": False,
                "isSuperAdmin": False,
            },
        }

        cfg = copy.deepcopy(cls.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["rolloutAccessMode"] = "all_staff"
        cfg["sandboxOnlyMode"] = False

        # Canary PHI strings that must NEVER appear in GET /api/dashboard/my-work
        cls.canary_phi_name = "NGUYEN VAN CANARY PHI"
        cls.canary_phi_phone = "0987654321"

        surgeries = [
            {
                "id": 995001,
                "patientName": cls.canary_phi_name,
                "patientPhone": cls.canary_phi_phone,
                "birthYear": 1966,
                "date": cls.today_iso,
                "surgeryType": "chuongtrinh",
                "approachType": "noisoi",
                "diagnosis": "U đại tràng phải",
                "method": "PTNS cắt đại tràng phải",
                "duration": 120,
                "mainSurgeon": int(bcn_doc["id"]),
                "assistSurgeon1": int(trainee_doc["id"]),
                "schemaVersion": cls.eng.SCHEMA_VERSION,
                "ruleVersion": cls.eng.RULE_VERSION,
                "approval": {"status": "submitted"},
            },
            {
                "id": 995002,
                "patientName": "TRAN THI BINH",
                "birthYear": 1971,
                "date": cls.today_iso,
                "surgeryType": "yeucau",
                "approachType": "noisoi",
                "diagnosis": "U trực tràng",
                "method": "PTNS cắt đoạn trực tràng",
                "duration": 120,
                "mainSurgeon": int(surgeon_doc["id"]),
            },
            # Surgeries scheduled for tomorrow (+1d) to verify 16h smart schedule count
            {
                "id": 995003,
                "patientName": "LE VAN NGAY MAI CT",
                "birthYear": 1968,
                "date": cls.next_day_iso,
                "surgeryType": "chuongtrinh",
                "approachType": "noisoi",
                "diagnosis": "U đại tràng trái",
                "method": "PTNS cắt đại tràng trái",
                "duration": 120,
                "mainSurgeon": int(bcn_doc["id"]),
            },
            {
                "id": 995004,
                "patientName": "PHAM THI NGAY MAI YC",
                "birthYear": 1974,
                "date": cls.next_day_iso,
                "surgeryType": "yeucau",
                "approachType": "noisoi",
                "diagnosis": "U đại tràng sigma",
                "method": "PTNS cắt đại tràng sigma",
                "duration": 110,
                "mainSurgeon": int(surgeon_doc["id"]),
            },
            {
                "id": 995005,
                "patientName": "HOANG VAN NGAY MAI ROBOT",
                "birthYear": 1965,
                "date": cls.next_day_iso,
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "H",
                "robotCaseSlot": "Ca 1",
                "diagnosis": "K trực tràng thấp",
                "method": "Phẫu thuật Robot cắt trước thấp",
                "duration": 160,
                "mainSurgeon": int(bcn_doc["id"]),
            },
        ]

        reports16h = [
            {
                "id": 995161,
                "date": cls.yesterday_iso,
                "totalPatients": 42,
                "postOpNotReturned": 3,
                "admissions": 5,
                "discharges": 4,
                "severePatients": 2,
                "surgeryCT": 1,
                "surgeryYC": 1,
                "surgeryRobot": 0,
                "surgeryTotal": 2,
                "surgery2CT": 0,
                "surgery2YC": 0,
                "surgery2Robot": 0,
                "surgery2Total": 0,
                "reporterName": trainee_doc["name"],
                "notes": "Ghi chú 16h hôm qua",
            }
        ]
        reports7h = [
            {
                "id": 995071,
                "date": cls.yesterday_iso,
                "totalPatients": 41,
                "fromHSCC": 2,
                "fromHSCCDetail": "Canary Detail Old HSCC",
                "fromHoiTinh": 1,
                "fromHoiTinhDetail": "Canary Detail Old HoiTinh",
                "fromICU": 0,
                "fromICUDetail": "",
                "fromGiaiAp": 1,
                "fromGiaiApDetail": "Canary Detail Old GiaiAp",
                "reporterName": nurse_doc["name"],
                "notes": "Ghi chú 7h hôm qua",
            }
        ]

        robot_cases = [
            {
                "id": 995801,
                "patientName": cls.canary_phi_name,
                "phone": cls.canary_phi_phone,
                "birthYear": 1963,
                "diagnosis": "U trực tràng cao",
                "mainSurgeonId": int(bcn_doc["id"]),
                "consultedByStaffId": int(bcn_doc["id"]),
                "status": "da_xep_tu_van",
                "surgeryDate": cls.today_iso,
                "createdAt": cls.yesterday_iso + "T09:00:00+07:00",
            }
        ]

        surgery_approvals = [
            {
                "id": "appr-canary-1",
                "patientName": cls.canary_phi_name,
                "status": "pending",
                "scheduledDate": cls.today_iso,
                "mainSurgeon": int(bcn_doc["id"]),
                "createdAt": cls.yesterday_iso + "T10:00:00+07:00",
            }
        ]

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
            "reports7h": reports7h,
            "reports16h": reports16h,
            "shcmSchedule": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "surgeries": surgeries,
            "surgeriesTrash": [],
            "robotCases": robot_cases,
            "robotCasesTrash": [],
            "robotConfig": {
                "coordinators": [
                    {"staffId": 2, "name": bcn_doc["name"], "active": True},
                ],
                "consultants": [1, 2, int(surgeon_doc["id"])],
            },
            "surgeryApprovals": surgery_approvals,
            "surgeryApprovalConfig": cfg,
            "researchTopics": [],
            "conferences": [],
            "nckhProjects": [],
            "tasks": [],
            "notifications": [],
        }
        (data_dir / "db.json").write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat295Test!2026")
        auth_users = {}
        cls.tokens = {}
        for uname, uinfo in cls.accounts.items():
            auth_users[uname] = {**uinfo, "passwordHash": pw_hash, "mustChangePassword": False}
            cls.tokens[uname] = cls.sf._create_jwt(uname, uinfo)

        (data_dir / "auth.json").write_text(json.dumps({"users": auth_users}, ensure_ascii=False, indent=2), encoding="utf-8")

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

        cls.port = _find_free_port()
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612071315"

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

    def _open_page_as(self, username: str, vw: int, vh: int, theme: str = "light"):
        ctx = self.browser.new_context(viewport={"width": vw, "height": vh})
        page = ctx.new_page()
        uinfo = self.accounts[username]
        token_str = self.tokens[username]
        session_obj = {
            **uinfo,
            "sessionEpoch": 1,
            "loginTime": datetime.now(timezone.utc).isoformat(),
            "clientBuild": int(self.sw_build_ver),
        }
        session_json = json.dumps(session_obj)
        page.add_init_script(f"""
            localStorage.setItem('ptdtt_jwt', {json.dumps(token_str)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(token_str)});
            localStorage.setItem('ptdtt_session', {json.dumps(session_json)});
            sessionStorage.setItem('ptdtt_session', {json.dumps(session_json)});
            localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
            localStorage.setItem('ptdtt_client_build', {json.dumps(str(self.sw_build_ver))});
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_tutorial_surgery_done', 'true');
            localStorage.setItem('ptdtt_tutorial_robot_done', 'true');
            localStorage.setItem('ptdtt_tutorial_schedule_done', 'true');
            window.__PTDTT_TESTING__ = true;
        """)
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.goto(f"{self.base_url}/", wait_until="domcontentloaded")
        page.wait_for_selector("#dash-my-work-panel", state="visible", timeout=15000)
        page.wait_for_timeout(450)
        return ctx, page, page_errors

    def test_01_my_work_api_zero_phi_and_4_role_groups(self) -> None:
        # 1. Verify GET /api/dashboard/my-work via Flask test client for Zero-PHI and accurate counts
        client = self.sf.app.test_client()
        expected_groups = {
            "vkan": ("bcn_surgeon", 1, 1, 1),
            "vnatuan": ("surgeon", 1, 1, 1),
            "bsnt": ("trainee", 1, 1, 1),
            "dd_thao": ("nurse", 0, 1, 1),
        }
        for uname, (exp_group, exp_surg_today, exp_robot_queue, exp_pending_appr) in expected_groups.items():
            res = client.get(
                "/api/dashboard/my-work",
                headers={"Authorization": f"Bearer {self.tokens[uname]}"},
            )
            self.assertEqual(res.status_code, 200, f"HTTP 200 failed for {uname}: {res.data}")
            raw_txt = res.get_data(as_text=True)
            self.assertNotIn(self.canary_phi_name, raw_txt)
            self.assertNotIn(self.canary_phi_phone, raw_txt)
            self.assertNotIn("patientName", raw_txt)
            data = res.get_json()
            self.assertEqual(data["roleGroup"], exp_group)
            self.assertEqual(data["mySurgeriesToday"], exp_surg_today)
            self.assertEqual(data["robotConsultQueueCount"], exp_robot_queue)
            self.assertEqual(data["pendingApprovalCount"], exp_pending_appr)
            if uname == "vkan":
                self.assertEqual(data["robotMyConsultCount"], 1)
            elif uname == "vnatuan":
                self.assertEqual(data["robotMyConsultCount"], 0)
            self.assertFalse(data["report7hDoneToday"])
            self.assertFalse(data["report16hDoneToday"])

        # 2. Verify UI for bcn_surgeon (vkan) on Desktop (1440x900) and Mobile Light/Dark (360x800)
        for vw, vh, theme in ((1440, 900, "light"), (360, 800, "light"), (360, 800, "dark")):
            ctx, page, errs = self._open_page_as("vkan", vw, vh, theme)
            try:
                self.assertEqual(errs, [], f"Page errors on vkan {vw}x{vh} {theme}: {errs}")
                panel = page.locator("#dash-my-work-panel")
                self.assertEqual(panel.get_attribute("data-role-group"), "bcn_surgeon")
                self.assertTrue(page.locator('#dash-my-work-panel [data-mw-branch="surgeon"]').is_visible())
                self.assertTrue(page.locator('#dash-my-work-panel [data-mw-branch="bcn"]').is_visible())
                for card_id in ("my-surgeries", "my-robot", "bcn-approvals", "bcn-reports"):
                    self.assertTrue(
                        page.locator(f'#dash-my-work-panel [data-mw-card="{card_id}"]').is_visible(),
                        f"Missing card {card_id} for bcn_surgeon on {vw}x{vh}",
                    )
                dash_txt = page.locator("#dashboard-page").inner_text()
                self.assertNotIn("Hoạt động sắp tới", dash_txt)

                overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                self.assertLessEqual(overflow, 0, f"Horizontal overflow={overflow} on vkan {vw}x{vh}")
            finally:
                ctx.close()

        # 2b. Verify surgeon (vnatuan) sees Bác sĩ chính cards WITHOUT BCN branch
        ctx, page, errs = self._open_page_as("vnatuan", 1280, 800, "light")
        try:
            self.assertEqual(errs, [])
            self.assertEqual(page.locator("#dash-my-work-panel").get_attribute("data-role-group"), "surgeon")
            self.assertEqual(page.locator('#dash-my-work-panel [data-mw-branch="bcn"]').count(), 0)
            self.assertTrue(page.locator('#dash-my-work-panel [data-mw-card="my-surgeries"]').is_visible())
            self.assertTrue(page.locator('#dash-my-work-panel [data-mw-card="my-robot"]').is_visible())
        finally:
            ctx.close()

        # 3. Verify trainee UI + 1-tap shortcut into Reports 16h prefilled form
        ctx, page, errs = self._open_page_as("bsnt", 1280, 800, "light")
        try:
            self.assertEqual(errs, [])
            self.assertEqual(page.locator("#dash-my-work-panel").get_attribute("data-role-group"), "trainee")
            self.assertTrue(page.locator('[data-mw-card="trainee-surgery"]').is_visible())
            rpt16_card = page.locator('[data-mw-card="trainee-report16"]')
            self.assertTrue(rpt16_card.is_visible())
            rpt16_card.click()
            page.wait_for_selector("#modal .rpt-mobile-form", state="visible", timeout=8000)
            self.assertTrue(page.locator("#rpt-16h-prefill-banner").is_visible())
        finally:
            ctx.close()

        # 4. Verify nurse UI + 1-tap shortcut into Reports 7h prefilled form
        ctx, page, errs = self._open_page_as("dd_thao", 390, 844, "light")
        try:
            self.assertEqual(errs, [])
            self.assertEqual(page.locator("#dash-my-work-panel").get_attribute("data-role-group"), "nurse")
            self.assertTrue(page.locator('[data-mw-card="nurse-rooms"]').is_visible())
            rpt7_card = page.locator('[data-mw-card="nurse-report7"]')
            self.assertTrue(rpt7_card.is_visible())
            rpt7_card.click()
            page.wait_for_selector("#modal .rpt-mobile-form", state="visible", timeout=8000)
            self.assertTrue(page.locator("#rpt-7h-prefill-banner").is_visible())
        finally:
            ctx.close()

    def test_02_reports_smart_prefill_safety_and_edit_preserve(self) -> None:
        ctx, page, errs = self._open_page_as("vkan", 1440, 900, "light")
        try:
            self.assertEqual(errs, [])
            page.evaluate("App.navigate('reports')")
            page.wait_for_selector("#reports-page", state="visible", timeout=8000)

            # A. New 16h form prefill: inherits admissions/discharges/severePatients from prev16,
            # counts tomorrow's surgeries (1 CT, 1 YC, 1 Robot) from Lịch mổ tuần
            page.evaluate("ReportsPage.openReport16hForm()")
            page.wait_for_selector("#modal .rpt-mobile-form", state="visible", timeout=5000)
            self.assertTrue(page.locator("#rpt-16h-prefill-banner").is_visible())
            self.assertEqual(page.locator('#modal input[name="admissions"]').input_value(), "5")
            self.assertEqual(page.locator('#modal input[name="discharges"]').input_value(), "4")
            self.assertEqual(page.locator('#modal input[name="severePatients"]').input_value(), "2")
            self.assertEqual(page.locator('#modal input[name="surgeryCT"]').input_value(), "1")
            self.assertEqual(page.locator('#modal input[name="surgeryYC"]').input_value(), "1")
            self.assertEqual(page.locator('#modal input[name="surgeryRobot"]').input_value(), "1")
            self.assertEqual(page.locator('#modal input[name="surgeryTotal"]').input_value(), "3")

            # Click "Đặt về 0"
            page.locator("#rpt-16h-reset-btn").click()
            for fname in ("admissions", "discharges", "severePatients", "surgeryCT", "surgeryYC", "surgeryRobot", "surgeryTotal"):
                self.assertEqual(page.locator(f'#modal input[name="{fname}"]').input_value(), "0")
            page.evaluate("Modal.close()")

            # B. Edit existing yesterday 16h report -> NO prefill banner, original counts preserved
            page.evaluate(f"ReportsPage.openReport16hForm('{self.yesterday_iso}')")
            page.wait_for_selector("#modal .rpt-mobile-form", state="visible", timeout=5000)
            self.assertEqual(page.locator("#rpt-16h-prefill-banner").count(), 0)
            self.assertEqual(page.locator('#modal input[name="surgeryCT"]').input_value(), "1")
            self.assertEqual(page.locator('#modal input[name="surgeryYC"]').input_value(), "1")
            self.assertEqual(page.locator('#modal input[name="surgeryRobot"]').input_value(), "0")
            page.evaluate("Modal.close()")

            # C. New 7h form prefill: inherits counts (fromHSCC=2) WITHOUT copying patient details!
            page.evaluate("ReportsPage.switchTab('report7h')")
            page.wait_for_timeout(150)
            page.evaluate("ReportsPage.openReport7hForm()")
            page.wait_for_selector("#modal .rpt-mobile-form", state="visible", timeout=5000)
            self.assertTrue(page.locator("#rpt-7h-prefill-banner").is_visible())
            self.assertEqual(page.locator('#modal input[name="fromHSCC"]').input_value(), "2")
            self.assertEqual(page.locator('#modal input[name="fromHoiTinh"]').input_value(), "1")
            self.assertEqual(page.locator('#modal input[name="fromHSCCDetail"]').input_value(), "")
            self.assertEqual(page.locator('#modal input[name="fromHoiTinhDetail"]').input_value(), "")

            # Explicit button copies yesterday's patient details
            page.locator("#rpt-7h-copy-details-btn").click()
            self.assertEqual(page.locator('#modal input[name="fromHSCCDetail"]').input_value(), "Canary Detail Old HSCC")
            self.assertEqual(page.locator('#modal input[name="fromHoiTinhDetail"]').input_value(), "Canary Detail Old HoiTinh")

            # Reset clears counts and details
            page.locator("#rpt-7h-reset-btn").click()
            self.assertEqual(page.locator('#modal input[name="fromHSCC"]').input_value(), "0")
            self.assertEqual(page.locator('#modal input[name="fromHSCCDetail"]').input_value(), "")
            page.evaluate("Modal.close()")

            # D. Edit existing yesterday 7h report -> NO prefill banner, original details preserved
            page.evaluate(f"ReportsPage.openReport7hForm('{self.yesterday_iso}')")
            page.wait_for_selector("#modal .rpt-mobile-form", state="visible", timeout=5000)
            self.assertEqual(page.locator("#rpt-7h-prefill-banner").count(), 0)
            self.assertEqual(page.locator('#modal input[name="fromHSCCDetail"]').input_value(), "Canary Detail Old HSCC")
        finally:
            ctx.close()

    def test_03_reports_mobile_1col_dawn_form_48px_and_zero_overflow(self) -> None:
        for vw, vh, theme in ((360, 800, "light"), (360, 800, "dark"), (390, 844, "light")):
            ctx, page, errs = self._open_page_as("dd_thao", vw, vh, theme)
            try:
                self.assertEqual(errs, [], f"Errors on {vw}x{vh} {theme}: {errs}")
                page.evaluate("App.navigate('reports')")
                page.wait_for_selector("#reports-page", state="visible", timeout=8000)

                for form_kind in ("report7h", "report16h"):
                    if form_kind == "report7h":
                        page.evaluate("ReportsPage.switchTab('report7h'); ReportsPage.openReport7hForm();")
                        grid_sel = "#modal .rpt-mobile-form .rpt-form-4col-surgery-mb"
                    else:
                        page.evaluate("ReportsPage.switchTab('report16h'); ReportsPage.openReport16hForm();")
                        grid_sel = "#modal .rpt-mobile-form .rpt-form-3col"

                    page.wait_for_selector("#modal .rpt-mobile-form", state="visible", timeout=5000)
                    metrics = page.evaluate(f"""() => {{
                        const cells = Array.from(document.querySelectorAll({json.dumps(grid_sel)} + ' > *'));
                        const tops = cells.map(el => Math.round(el.getBoundingClientRect().top));
                        const steppers = Array.from(document.querySelectorAll('#modal .rpt-stepper-btn')).map(btn => {{
                            const r = btn.getBoundingClientRect();
                            return {{ w: Math.round(r.width), h: Math.round(r.height) }};
                        }});
                        const minFont = Array.from(document.querySelectorAll('#modal .rpt-mobile-form *'))
                            .filter(el => {{
                                const st = getComputedStyle(el);
                                return st.display !== 'none' && el.childElementCount === 0 && el.textContent.trim().length > 0;
                            }})
                            .reduce((mn, el) => Math.min(mn, parseFloat(getComputedStyle(el).fontSize) || 99), 99);
                        return {{
                            cellCount: cells.length,
                            tops,
                            steppers,
                            minFont,
                            overflow: document.documentElement.scrollWidth - window.innerWidth
                        }};
                    }}""")
                    self.assertGreaterEqual(metrics["cellCount"], 3)
                    # 1-column stacking: each child's top strictly increases
                    tops = metrics["tops"]
                    for idx in range(1, len(tops)):
                        self.assertGreater(
                            tops[idx],
                            tops[idx - 1],
                            f"Expected 1-col stack in {form_kind} {vw}x{vh}, got tops={tops}",
                        )
                    self.assertGreater(len(metrics["steppers"]), 0)
                    for sb in metrics["steppers"]:
                        self.assertGreaterEqual(sb["w"], 48, f"Stepper width < 48px: {sb}")
                        self.assertGreaterEqual(sb["h"], 48, f"Stepper height < 48px: {sb}")
                    self.assertGreaterEqual(metrics["minFont"], 12.0, f"Modal font < 12px: {metrics['minFont']}")
                    self.assertLessEqual(metrics["overflow"], 0, f"Horizontal overflow on {form_kind} {vw}x{vh}: {metrics['overflow']}")
                    page.evaluate("Modal.close()")
            finally:
                ctx.close()


if __name__ == "__main__":
    unittest.main()
