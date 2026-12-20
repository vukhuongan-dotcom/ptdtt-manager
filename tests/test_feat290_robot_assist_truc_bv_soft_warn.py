#!/usr/bin/env python3
"""
FEAT-290: Soft warning (allow save) when Robot Surgery assistants (Phụ 1–3)
on Ca 2 or Ca 3 overlap with Trực BV (trucBV), while keeping Ca 1 silent
and keeping Trực khoa (trucKhoa) hard-blocked across all slots, synced
across all 3 tabs (Lịch mổ tuần, Điều phối Robot, Phân công tuần) + Backend.
"""

from __future__ import annotations

import copy
import importlib
import json
import os
import pathlib
import re
import shutil
import socket
import sys
import tempfile
import threading
import unittest
import uuid
from datetime import datetime, timedelta, timezone

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _iso_offset(days_delta: int) -> str:
    return (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days_delta)).isoformat()


def _monday_of(iso_date: str) -> str:
    dt = datetime.strptime(iso_date, "%Y-%m-%d").date()
    return (dt - timedelta(days=dt.weekday())).isoformat()


def _day_key_of(iso_date: str) -> str:
    dt = datetime.strptime(iso_date, "%Y-%m-%d").date()
    return ["T2", "T3", "T4", "T5", "T6", "T7", "CN"][dt.weekday()]


class TestFeat290RobotAssistTrucBvSoftWarn(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat290_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat290-unit-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.sroutes = importlib.import_module("surgery_approval_routes")

        src_db_path = REPO_ROOT / "data" / "db.json"
        cls.src_db = json.loads(src_db_path.read_text(encoding="utf-8")) if src_db_path.is_file() else {
            "staff": [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                {"id": 4, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                {"id": 5, "name": "Bùi Hồng Minh Hậu", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                {"id": 7, "name": "Trần Văn Phú", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                {"id": 8, "name": "Nguyễn Văn Quy", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                {"id": 10, "name": "Phan Văn Sử", "title": "ThS. BS", "role": "Bác sĩ điều trị", "status": "active"},
                {"id": 11, "name": "Lê Anh Huy", "title": "BSCKI", "role": "Bác sĩ điều trị", "status": "active"},
                {"id": 12, "name": "Phạm Thị Tuyết Minh", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
            ],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
        }
        cls.pw_hash = cls.sf._hash_password("Feat290Test!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612071040"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for fn in (cls.browser.close, cls.pw.stop):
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

    def _new_env(self):
        case_dir = self.tmp_root / f"case_{uuid.uuid4().hex[:10]}"
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", data_dir / "procedure_catalog_2026_v1.json")

        today = datetime.now(timezone(timedelta(hours=7))).date()
        next_mon = today - timedelta(days=today.weekday()) + timedelta(days=7)
        target_wed = (next_mon + timedelta(days=2)).isoformat()  # T4
        wk = next_mon.isoformat()
        dk = _day_key_of(target_wed)

        cfg = copy.deepcopy(self.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["sandboxOnlyMode"] = False
        cfg["rolloutAccessMode"] = "all_staff"

        db_payload = {
            "_version": 12,
            "staff": copy.deepcopy(self.src_db.get("staff") or []),
            "departedStaff": copy.deepcopy(self.src_db.get("departedStaff") or []),
            "rooms": copy.deepcopy(self.src_db.get("rooms") or []),
            "externalDoctors": copy.deepcopy(self.src_db.get("externalDoctors") or []),
            "surgeries": [],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "robotCases": [],
            "schedules": [
                {
                    "id": 1,
                    "weekKey": wk,
                    "positions": {
                        "trucKhoa": {f"{dk}_0": 7},
                        "trucBV": {f"{dk}_0": 10, f"{dk}_1": 7},  # 7 is in BOTH trucKhoa & trucBV; 10 is ONLY trucBV
                    },
                    "notes": "",
                    "robotSurgery": [],
                }
            ],
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 100, "surgeries": 1001, "schedules": 10, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "surgeriesTrash": 1, "schedules": 1, "notifications": 1, "robotCases": 1, "robotConfig": 1},
        }
        db_file = data_dir / "db.json"
        db_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        users = {
            "vkan": {
                "passwordHash": self.pw_hash, "name": "Vũ Khương An", "title": "BSCKII",
                "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True,
                "mustChangePassword": False, "disabled": False, "sessionEpoch": 1,
            },
            "ptminh": {
                "passwordHash": self.pw_hash, "name": "Phạm Thị Tuyết Minh", "title": "BSCKII",
                "role": "Bác sĩ chính", "staffId": 12, "isAdmin": False, "isSuperAdmin": False,
                "mustChangePassword": False, "disabled": False, "sessionEpoch": 1,
            },
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")

        self.sf.BASE_DIR = str(REPO_ROOT)
        self.sf.DATA_DIR = str(data_dir)
        self.sf.DATA_FILE = str(db_file)
        self.sf.AUTH_FILE = str(auth_file)
        self.sf.LOG_DIR = str(log_dir)
        self.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        self.sf._data_lock = self.sf._CrossProcessLock(self.sf._DB_LOCK_FILE)
        self.sf._login_attempts.clear()
        self.sf.app.config["TESTING"] = True

        self.sroutes.ensure_approval_bootstrapped(self.sf)
        self.rroutes.ensure_robot_bootstrapped(self.sf)
        self._users = users
        return target_wed, wk, db_file, self.sf.app.test_client()

    def _headers(self, username: str) -> dict:
        tok = self.sf._create_jwt(username, self._users[username])
        return {
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/json",
            "X-Client-Build": self.sw_build_ver,
        }

    def test_api_truc_bv_vs_truc_khoa_by_slot(self):
        target_wed, _, _, client = self._new_env()
        hdrs = self._headers("ptminh")

        # 1. Ca 1 + assistSurgeon1=10 (trucBV only) -> 201 with NO dutyWarnings
        r_ca1 = client.post("/api/surgeries", headers=hdrs, json={
            "patientName": "BN ROBOT CA 1 TRUC BV",
            "birthYear": 1966,
            "date": target_wed,
            "surgeryType": "robot",
            "approachType": "robot",
            "robotSystem": "H",
            "robotCaseSlot": "Ca 1",
            "mainSurgeon": 1,
            "assistSurgeon1": 10,
            "diagnosis": "U đại tràng",
            "method": "Cắt đại tràng Robot",
        })
        self.assertEqual(r_ca1.status_code, 201, r_ca1.get_data(as_text=True))
        self.assertEqual(r_ca1.get_json().get("dutyWarnings"), [])

        # 2. Ca 2 + assistSurgeon1=10 (trucBV only) -> 201 WITH 1 dutyWarning
        r_ca2 = client.post("/api/surgeries", headers=hdrs, json={
            "patientName": "BN ROBOT CA 2 TRUC BV",
            "birthYear": 1968,
            "date": target_wed,
            "surgeryType": "robot",
            "approachType": "robot",
            "robotSystem": "H",
            "robotCaseSlot": "Ca 2",
            "mainSurgeon": 4,
            "assistSurgeon1": 10,
            "diagnosis": "U trực tràng",
            "method": "Cắt trực tràng Robot",
        })
        self.assertEqual(r_ca2.status_code, 201, r_ca2.get_data(as_text=True))
        d2 = r_ca2.get_json()
        self.assertEqual(len(d2.get("dutyWarnings") or []), 1)
        self.assertEqual(d2["dutyWarnings"][0]["warningType"], "ROBOT_ASSIST_TRUC_BV_WARN")
        self.assertEqual(d2["dutyWarnings"][0]["staffId"], 10)
        self.assertEqual(d2["dutyWarnings"][0]["caseSlot"], "Ca 2")
        sid2 = d2["surgery"]["id"]

        # 3. Ca 2 + PATCH /api/robot-assistants with staffId=7 (BOTH trucKhoa & trucBV) -> 422 ROBOT_ASSIST_DUTY_CONFLICT
        r_tk = client.patch("/api/robot-assistants", headers=hdrs, json={
            "surgeryId": sid2,
            "assistSurgeon1": 7,
        })
        self.assertEqual(r_tk.status_code, 422, r_tk.get_data(as_text=True))
        self.assertEqual(r_tk.get_json().get("errorCode"), "ROBOT_ASSIST_DUTY_CONFLICT")

        # 4. Create Ca 3 and assign staffId=10 in assistSurgeon2 via PATCH /api/surgeries & PATCH /api/robot-assistants -> 200 with dutyWarnings
        r_ca3 = client.post("/api/surgeries", headers=hdrs, json={
            "patientName": "BN ROBOT CA 3 TRUC BV",
            "birthYear": 1970,
            "date": target_wed,
            "surgeryType": "robot",
            "approachType": "robot",
            "robotSystem": "H",
            "robotCaseSlot": "Ca 3",
            "mainSurgeon": 5,
            "diagnosis": "U đại tràng Sigma",
            "method": "Cắt đại tràng Sigma Robot",
        })
        self.assertEqual(r_ca3.status_code, 201, r_ca3.get_data(as_text=True))
        sid3 = r_ca3.get_json()["surgery"]["id"]

        p_ca3 = client.patch(f"/api/surgeries/{sid3}", headers=hdrs, json={
            "assistSurgeon1": 8,
            "assistSurgeon2": 10,
            "expectedCaseRevision": 1,
        })
        self.assertEqual(p_ca3.status_code, 200, p_ca3.get_data(as_text=True))
        w3 = p_ca3.get_json().get("dutyWarnings") or []
        self.assertEqual(len(w3), 1)
        self.assertEqual(w3[0]["slot"], 2)
        self.assertEqual(w3[0]["staffId"], 10)
        self.assertEqual(w3[0]["caseSlot"], "Ca 3")

        p_ra = client.patch("/api/robot-assistants", headers=hdrs, json={
            "surgeryId": sid3,
            "assistSurgeon1": 10,
            "assistSurgeon2": 8,
        })
        self.assertEqual(p_ra.status_code, 200, p_ra.get_data(as_text=True))
        w_ra = p_ra.get_json().get("dutyWarnings") or []
        self.assertEqual(len(w_ra), 1)
        self.assertEqual(w_ra[0]["slot"], 1)
        self.assertEqual(w_ra[0]["caseSlot"], "Ca 3")

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_e2e_3tabs_truc_bv_soft_warn_desktop_and_mobile(self):
        target_wed, _, _, client = self._new_env()
        hdrs_bcn = self._headers("vkan")

        # Seed a direct robot case on Ca 2 via /api/robot/cases so it appears in ALL 3 tabs (Điều phối Robot + Lịch mổ tuần + Phân công tuần)
        r_rc = client.post("/api/robot/cases", headers=hdrs_bcn, json={
            "action": "create_case",
            "patientName": "BN SYNC 3TAB TRUC BV",
            "birthYear": 1965,
            "gender": "Nam",
            "wardRoom": "B708",
            "admissionSource": "phong_kham",
            "admittingDoctorType": "staff",
            "admittingDoctorId": 1,
            "admittingDoctorName": "TS. BSCKII. Nguyễn Phú Hữu",
            "diagnosis": "K trực tràng",
            "robotProcedure": "Phẫu thuật nội soi cắt trực tràng thấp+ nạo vét hạch",
            "surgeryDate": target_wed,
            "robotSystem": "H",
            "caseSlot": "Ca 2",
            "mainSurgeonId": 1,
            "durationMinutes": 180,
        })
        self.assertEqual(r_rc.status_code, 201, r_rc.get_data(as_text=True))
        rc_code = r_rc.get_json()["case"]["robotCaseCode"]
        linked_sid = r_rc.get_json()["case"]["canonicalSurgeryId"]

        port = _find_free_port()
        srv = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        th = threading.Thread(target=srv.serve_forever, daemon=True)
        th.start()
        base_url = f"http://127.0.0.1:{port}"

        def _login_ctx(width: int, height: int, dark: bool = False):
            ctx = self.browser.new_context(viewport={"width": width, "height": height})
            page = ctx.new_page()
            errs = []
            page.on("pageerror", lambda exc: errs.append(f"pageerror:{exc}"))
            page.on("console", lambda m: errs.append(f"console:{m.text}") if m.type == "error" and "/api/emr" not in m.text and "emr.com.vn" not in m.text else None)
            page.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"ok":true,"patients":[]}'))
            uinfo = self._users["ptminh"]
            tok = self.sf._create_jwt("ptminh", uinfo)
            sess_obj = {
                "staffId": uinfo["staffId"], "username": "ptminh", "name": uinfo["name"],
                "role": uinfo["role"], "title": uinfo["title"], "isAdmin": False, "isSuperAdmin": False, "token": tok,
            }
            page.add_init_script(f"""
                sessionStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess_obj, ensure_ascii=False))});
                localStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess_obj, ensure_ascii=False))});
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_disable_tutorials', '1');
                localStorage.setItem('ptdtt_theme', {json.dumps('dark' if dark else 'light')});
            """)
            page.goto(f"{base_url}/?noTutorial=1", wait_until="load")
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && typeof App !== 'undefined')", timeout=15000)
            self.assertEqual(page.evaluate("() => Auth.getSession()?.username"), "ptminh")
            return ctx, page, errs

        try:
            # A. Desktop Light (1440x900)
            ctx, page, errs = _login_ctx(1440, 900, dark=False)
            page.evaluate("App.navigate('surgery')")
            page.wait_for_selector(".surgery-week-grid", timeout=8000)

            # Open create form for target_wed: test reverse order (choose Phụ 2 = trucBV 10 under Ca 1 -> hidden warn, then switch Ca 1 -> Ca 2 -> live warn shown & save enabled)
            page.evaluate(f"SurgeryPage.openForm(null, '{target_wed}')")
            page.wait_for_selector('#modal form[data-autosave-key^="surgery-"]', timeout=5000)
            page.fill('#modal input[name="patientName"]', "BN FORM LIVE CA 2")
            page.click('#modal [data-surg-type="robot"]')
            page.click('#surg-robot-slot-group [data-surg-robot-sys="H"]')
            page.click('#surg-robot-slot-group [data-surg-robot-slot="Ca 1"]')
            page.evaluate("""() => {
                const m = document.querySelector('#modal select[name="mainSurgeon"]');
                m.value = '4';
                m.dispatchEvent(new Event('change', { bubbles: true }));
            }""")
            page.wait_for_timeout(150)

            # trucKhoa (7) disabled, trucBV (10) NOT disabled on assistSurgeon2 & chip assistSurgeon1
            self.assertTrue(page.eval_on_selector('#modal select[name="assistSurgeon2"] option[value="7"]', "o => o.disabled"))
            self.assertFalse(page.eval_on_selector('#modal select[name="assistSurgeon2"] option[value="10"]', "o => o.disabled"))
            self.assertTrue(page.eval_on_selector('#surg-doc-chips-assistSurgeon1 button[data-doc-id="7"]', "b => b.disabled"))
            self.assertFalse(page.eval_on_selector('#surg-doc-chips-assistSurgeon1 button[data-doc-id="10"]', "b => b.disabled"))

            page.select_option('#modal select[name="assistSurgeon2"]', "10")
            page.wait_for_timeout(100)
            # Ca 1 must NOT show #surg-robot-trucbv-warn
            self.assertEqual(page.eval_on_selector('#surg-robot-trucbv-warn', "el => getComputedStyle(el).display"), "none")

            # Switch Ca 1 -> Ca 2: live soft warn MUST appear & Save button MUST remain enabled
            page.click('#surg-robot-slot-group [data-surg-robot-slot="Ca 2"]')
            page.wait_for_timeout(150)
            self.assertNotEqual(page.eval_on_selector('#surg-robot-trucbv-warn', "el => getComputedStyle(el).display"), "none")
            self.assertIn("Trực BV", page.locator('#surg-robot-trucbv-warn').inner_text())
            self.assertFalse(page.eval_on_selector('#surg-submit-primary-btn', "b => b.disabled"))

            # Save directly without confirmation prompt
            page.click('#surg-submit-primary-btn')
            page.wait_for_selector('#modal-overlay:not(.active)', state='attached', timeout=8000)

            # FEAT-329: Soft warnings (Trực BV, Đợt mới / duplicateOverride) MUST NOT appear on Lịch mổ tuần cards!
            self.assertEqual(page.locator('.surgery-week-grid .surg-robot-trucbv-badge').count(), 0)

            # Now edit synced linked_sid in /surgery, expand Phụ 1 picker, assign Phụ 1 = 10 on Ca 2 and save -> propagates to all 3 tabs
            page.evaluate(f"SurgeryPage.openForm({linked_sid})")
            page.wait_for_selector('#surg-robot-extra-assists', timeout=5000)
            page.click('#surg-assist-toggle-btn')
            page.wait_for_selector('#surg-doc-chips-assistSurgeon1 button[data-doc-id="10"]', state='visible', timeout=5000)
            page.click('#surg-doc-chips-assistSurgeon1 button[data-doc-id="10"]')
            page.wait_for_timeout(100)
            self.assertNotEqual(page.eval_on_selector('#surg-robot-trucbv-warn', "el => getComputedStyle(el).display"), "none")
            page.click('#surg-submit-primary-btn')
            page.wait_for_selector('#modal-overlay:not(.active)', state='attached', timeout=8000)
            self.assertEqual(page.locator('.surgery-week-grid .surg-robot-trucbv-badge').count(), 0)

            # Detail modal MUST still show Trực BV warning row + duplicateOverride ('Đợt mới') cleanly without leaking badges to weekly card
            page.evaluate(f"""() => {{
                const item = Store.getById('surgeries', {linked_sid});
                if (item) {{
                    item.duplicateOverride = {{ resolution: 'new_episode_same_patient', type: 'new_episode_same_patient', confirmedBy: 'BS Test' }};
                }}
                App.renderCurrentPage();
            }}""")
            self.assertEqual(page.locator('.surgery-week-grid .badge-duplicate-patient').count(), 0)
            self.assertEqual(page.locator('.surgery-week-grid .badge-different-patient').count(), 0)
            page.evaluate(f"SurgeryPage.viewDetail({linked_sid})")
            page.wait_for_selector('.surgery-detail-row--warn .surg-robot-trucbv-badge', timeout=5000)
            self.assertIn("Đợt mới", page.locator('#modal .badge-duplicate-patient').inner_text())
            page.click('#modal button:has-text("Đóng")')
            page.wait_for_selector('#modal-overlay:not(.active)', state='attached', timeout=5000)

            # Tab 2: Điều phối Robot -> switch to next week (where target_wed lives) -> card badge & edit assistants modal live warning
            page.evaluate("App.navigate('robot-schedule')")
            page.wait_for_selector('#robot-schedule-page', timeout=8000)
            page.click('[data-rbt-subtab="week"]')
            page.wait_for_selector('.rbt-desktop-only-flex[data-rbt-action="week_next"]', timeout=5000)
            page.click('.rbt-desktop-only-flex[data-rbt-action="week_next"]')
            page.wait_for_selector('.rbt-case-card .surg-robot-trucbv-badge', timeout=8000)
            page.click(f'[data-rbt-action="open_edit_assistants"][data-rbt-code="{rc_code}"]')
            page.wait_for_selector('#rbt-ast-1', timeout=5000)
            self.assertTrue(page.eval_on_selector('#rbt-ast-1 option[value="7"]', "o => o.disabled"))
            self.assertFalse(page.eval_on_selector('#rbt-ast-1 option[value="10"]', "o => o.disabled"))
            self.assertNotEqual(page.eval_on_selector('#rbt-ast-trucbv-warn', "el => getComputedStyle(el).display"), "none")
            page.click('#modal button:has-text("Hủy")')
            page.wait_for_selector('#modal-overlay:not(.active)', state='attached', timeout=5000)

            # Tab 3: Phân công tuần -> row badge & edit modal live warning + dynamic clear
            page.evaluate("App.navigate('schedule')")
            page.wait_for_selector('.robot-table--synced', timeout=8000)
            # Navigate to next week where target_wed lives
            page.evaluate("SchedulePage.nextWeek()")
            page.wait_for_selector(f'tr[data-robot-entry-id="surg-{linked_sid}"] .surg-robot-trucbv-badge', timeout=8000)
            page.click(f'tr[data-robot-entry-id="surg-{linked_sid}"] .sched-rbt-assist-btn')
            page.wait_for_selector('#robot-assist-form', timeout=5000)
            self.assertTrue(page.eval_on_selector('#robot-doc-0 option[value="7"]', "o => o.disabled"))
            self.assertFalse(page.eval_on_selector('#robot-doc-0 option[value="10"]', "o => o.disabled"))
            self.assertNotEqual(page.eval_on_selector('#sched-rbt-ast-trucbv-warn', "el => getComputedStyle(el).display"), "none")
            # Switching to non-trucBV clears warning; switching back restores it and allows save
            page.select_option('#robot-doc-0', "8")
            page.wait_for_timeout(100)
            self.assertEqual(page.eval_on_selector('#sched-rbt-ast-trucbv-warn', "el => getComputedStyle(el).display"), "none")
            page.select_option('#robot-doc-0', "10")
            page.wait_for_timeout(100)
            self.assertNotEqual(page.eval_on_selector('#sched-rbt-ast-trucbv-warn', "el => getComputedStyle(el).display"), "none")
            page.click('#robot-assist-save-btn')
            page.wait_for_selector('#modal-overlay:not(.active)', state='attached', timeout=8000)

            self.assertEqual(errs, [], f"Desktop console/page errors: {errs}")
            ctx.close()

            # B. Mobile Dark Mode (390x844): weekly card MUST hide Trực BV & Đợt mới badges, Chi tiết ca mổ MUST show them
            ctx_m, page_m, errs_m = _login_ctx(390, 844, dark=True)
            mon_wed = _monday_of(target_wed)
            page_m.evaluate(f"""() => {{
                const item = Store.getById('surgeries', {linked_sid});
                if (item) {{
                    item.duplicateOverride = {{ resolution: 'new_episode_same_patient', type: 'new_episode_same_patient', confirmedBy: 'BS Test' }};
                }}
                const p = '{mon_wed}'.split('-').map(Number);
                SurgeryPage.currentWeekStart = new Date(p[0], p[1] - 1, p[2]);
                SurgeryPage.currentWeekStart.setHours(0, 0, 0, 0);
                SurgeryPage._selectedDayStr = '{target_wed}';
                App.navigate('surgery');
            }}""")
            page_m.wait_for_selector(f'.surg-mobile-full-card[data-surgery-id="{linked_sid}"]', timeout=8000)
            self.assertEqual(page_m.locator('.surg-mobile-full-card .surg-robot-trucbv-badge').count(), 0)
            self.assertEqual(page_m.locator('.surg-mobile-full-card .badge-duplicate-patient').count(), 0)
            page_m.evaluate(f"SurgeryPage.viewDetail({linked_sid})")
            page_m.wait_for_selector('.surgery-detail-row--warn .surg-robot-trucbv-badge', timeout=5000)
            self.assertIn("Đợt mới", page_m.locator('#modal .badge-duplicate-patient').inner_text())
            self.assertEqual(errs_m, [], f"Mobile Dark console/page errors: {errs_m}")
            ctx_m.close()
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
