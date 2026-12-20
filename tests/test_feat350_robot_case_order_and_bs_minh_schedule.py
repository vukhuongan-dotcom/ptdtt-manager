#!/usr/bin/env python3
"""API & Playwright E2E tests for FEAT-350:
1. BS. Minh (pttminh, staffId=12) granted canEditSchedule & canOverrideConflict (NOT canManageRobot / consult).
   Head Nurse (staffId=3) and regular attending (staffId=4) remain blocked (403).
2. /api/auth/login & /api/auth/me expose canEditRobotSchedule accurately.
3. _slot_to_session_int('', False) == 2 and _slot_to_session_int('', True) == 1.
4. PATCH /api/surgeries/<id> as pttminh changes Ca 3 -> Ca 2 -> Ca 1, syncing isFirstCase,
   robotCases[].caseSlot, robotSyncMeta.caseSlot, and schedules[].robotSurgery[].session;
   attempting 3rd Hinotori case into full Ca 1 (2/2) returns 409 SCHEDULE_SLOT_CONFLICT.
5. Playwright E2E (Chromium + WebKit, Desktop 1440x900 & Mobile 390x844, Light & Dark #0C1022) as pttminh:
   - Điều phối Robot shows 'Sửa lịch' button -> opens UnifiedSurgeryForm Step 1 with Ca 1/2/3 picker
   - Changing Ca 3 -> Ca 2 syncs all 3 tabs (Điều phối Robot, Lịch mổ tuần, Phân công tuần)
   - Clicking 'Hinotori (H) · Ca X' pill on Phân công tuần opens Step 1
   - Non-Robot form hides #usf-robot-slot-wrap and keeps #usf-btn-first-case
   - 0 console/page errors, 0px horizontal overflow, slot buttons >= 44px, readable Dark Mode contrast.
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
VN_TZ = timezone(timedelta(hours=7))


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _read_client_build() -> str:
    txt = (REPO_ROOT / "js" / "store.js").read_text(encoding="utf-8")
    m = re.search(r"const CLIENT_BUILD\s*=\s*(\d+)\s*;", txt)
    return m.group(1) if m else "2612201815"


class TestFeat350RobotCaseOrderAndBsMinhSchedule(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {k: os.environ.get(k) for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")}
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat350_")
        tmp = pathlib.Path(cls.tmp_obj.name)
        cls.data_dir = tmp / "data"
        cls.log_dir = tmp / "logs"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir.mkdir(parents=True, exist_ok=True)
        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (cls.data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = "feat350-test-secret-key-2026-strong"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")

        cls.client_build = _read_client_build()

        today = datetime.now(VN_TZ).date()
        this_mon = today - timedelta(days=today.weekday())
        cls.week_mon = this_mon
        cls.target_date = (cls.week_mon + timedelta(days=2)).isoformat()  # Wednesday of current week (future-safe)
        if cls.target_date <= today.isoformat():
            cls.week_mon = cls.week_mon + timedelta(days=7)
            cls.target_date = (cls.week_mon + timedelta(days=2)).isoformat()
        cls.week_key = cls.week_mon.isoformat()
        cls.sched_week_offset = (cls.week_mon - this_mon).days // 7

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        staff = copy.deepcopy(src_db.get("staff") or [])
        cls.db_init = {
            "_version": 15,
            "staff": staff,
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [
                {"id": 1, "weekKey": cls.week_key, "positions": {}, "notes": "", "robotSurgery": []}
            ],
            "reports16h": [],
            "reports7h": [],
            "robotConfig": {
                "coordinators": ["lvhoan", "vcnguyen"],
                "consultantStaffIds": [1, 2, 5],
                "davinciQuota": {"effectiveFrom": "2026-12-01", "remainingHospitalSlots": 0, "retired": True},
            },
            "surgeries": [
                {
                    "id": 9901,
                    "date": cls.target_date,
                    "patientName": "BN ROBOT CA MOT A",
                    "birthYear": 1970,
                    "gender": "Nam",
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "isFirstCase": True,
                    "robotCaseId": "RB-350-01",
                    "mainSurgeon": 1,
                    "diagnosis": "K trực tràng",
                    "method": "Phẫu thuật Robot cắt trước thấp",
                    "dvktEntryId": "RB-01",
                    "dvktCode": "ROBOT-H01",
                    "duration": 180,
                    "wardRoom": "B708",
                    "admissionSource": "tai_khoa",
                    "createdBy": "vcnguyen",
                    "robotSyncMeta": {"scheduledApproach": "robot", "robotSystem": "H", "caseSlot": "Ca 1", "robotCaseRevision": 1},
                    "caseRevision": 1,
                },
                {
                    "id": 9902,
                    "date": cls.target_date,
                    "patientName": "BN ROBOT CA MOT B",
                    "birthYear": 1968,
                    "gender": "Nữ",
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "isFirstCase": True,
                    "robotCaseId": "RB-350-02",
                    "mainSurgeon": 1,
                    "diagnosis": "K đại tràng",
                    "method": "Phẫu thuật Robot cắt đại tràng phải",
                    "dvktEntryId": "RB-02",
                    "dvktCode": "ROBOT-H02",
                    "duration": 180,
                    "wardRoom": "B707",
                    "admissionSource": "tai_khoa",
                    "createdBy": "vcnguyen",
                    "robotSyncMeta": {"scheduledApproach": "robot", "robotSystem": "H", "caseSlot": "Ca 1", "robotCaseRevision": 1},
                    "caseRevision": 1,
                },
                {
                    "id": 9903,
                    "date": cls.target_date,
                    "patientName": "BN ROBOT CAN DOI CA",
                    "birthYear": 1975,
                    "gender": "Nam",
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 3",
                    "isFirstCase": False,
                    "robotCaseId": "RB-350-03",
                    "mainSurgeon": 1,
                    "diagnosis": "K sigma",
                    "method": "Phẫu thuật Robot cắt đại tràng sigma",
                    "dvktEntryId": "RB-02",
                    "dvktCode": "ROBOT-H02",
                    "duration": 180,
                    "wardRoom": "B705",
                    "admissionSource": "tai_khoa",
                    "createdBy": "vcnguyen",
                    "robotSyncMeta": {"scheduledApproach": "robot", "robotSystem": "H", "caseSlot": "Ca 3", "robotCaseRevision": 1},
                    "caseRevision": 1,
                },
            ],
            "robotCases": [
                {
                    "robotCaseCode": "RB-350-01",
                    "soNV": "RB-350-01",
                    "patientName": "BN ROBOT CA MOT A",
                    "birthYear": 1970,
                    "gender": "Nam",
                    "wardRoom": "B708",
                    "status": "da_xep_robot",
                    "surgeryDate": cls.target_date,
                    "robotSystem": "H",
                    "caseSlot": "Ca 1",
                    "scheduledApproach": "robot",
                    "consultOutcome": "robot",
                    "mainSurgeonId": 1,
                    "robotProcedure": "Phẫu thuật Robot cắt trước thấp",
                    "durationMinutes": 180,
                    "canonicalSurgeryId": 9901,
                    "activeLinkedSurgeryId": 9901,
                    "linkState": "active",
                    "createdBy": "vcnguyen",
                    "caseRevision": 1,
                },
                {
                    "robotCaseCode": "RB-350-02",
                    "soNV": "RB-350-02",
                    "patientName": "BN ROBOT CA MOT B",
                    "birthYear": 1968,
                    "gender": "Nữ",
                    "wardRoom": "B707",
                    "status": "da_xep_robot",
                    "surgeryDate": cls.target_date,
                    "robotSystem": "H",
                    "caseSlot": "Ca 1",
                    "scheduledApproach": "robot",
                    "consultOutcome": "robot",
                    "mainSurgeonId": 1,
                    "robotProcedure": "Phẫu thuật Robot cắt đại tràng phải",
                    "durationMinutes": 180,
                    "canonicalSurgeryId": 9902,
                    "activeLinkedSurgeryId": 9902,
                    "linkState": "active",
                    "createdBy": "vcnguyen",
                    "caseRevision": 1,
                },
                {
                    "robotCaseCode": "RB-350-03",
                    "soNV": "RB-350-03",
                    "patientName": "BN ROBOT CAN DOI CA",
                    "birthYear": 1975,
                    "gender": "Nam",
                    "wardRoom": "B705",
                    "status": "da_xep_robot",
                    "surgeryDate": cls.target_date,
                    "robotSystem": "H",
                    "caseSlot": "Ca 3",
                    "scheduledApproach": "robot",
                    "consultOutcome": "robot",
                    "mainSurgeonId": 1,
                    "robotProcedure": "Phẫu thuật Robot cắt đại tràng sigma",
                    "durationMinutes": 180,
                    "canonicalSurgeryId": 9903,
                    "activeLinkedSurgeryId": 9903,
                    "linkState": "active",
                    "createdBy": "vcnguyen",
                    "caseRevision": 1,
                },
            ],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [],
            "conferences": [],
            "nckhItems": [],
            "notifications": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 200, "surgeries": 10000, "schedules": 10, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "robotCases": 1},
        }
        cls.eng.sync_robot_surgeries_to_weekly_schedules(cls.db_init, bump_revision=False)
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(cls.db_init, ensure_ascii=False), encoding="utf-8")

        cls.users = {
            "pttminh": {
                "passwordHash": cls.sf._hash_password("StrongMinh2026!"),
                "name": "Phạm Thị Tuyết Minh", "title": "BSCKI.", "role": "Bác sĩ chính", "staffId": 12,
                "isAdmin": False, "isSuperAdmin": False, "isRobotCoordinator": False,
                "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
            "ddtruong": {
                "passwordHash": cls.sf._hash_password("StrongNurse2026!"),
                "name": "Nguyễn Thị Ngọc Thùy", "title": "ThS. ĐD", "role": "Điều dưỡng trưởng", "staffId": 3,
                "isAdmin": True, "isSuperAdmin": False, "isRobotCoordinator": False,
                "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
            "bskhac": {
                "passwordHash": cls.sf._hash_password("StrongDoc2026!"),
                "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII.", "role": "Bác sĩ chính", "staffId": 4,
                "isAdmin": False, "isSuperAdmin": False, "isRobotCoordinator": False,
                "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
        }
        auth_file = cls.data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": cls.users}, ensure_ascii=False), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True
        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        port = _free_port()
        cls.srv = make_server("127.0.0.1", port, cls.sf.app, threaded=True)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base_url = f"http://127.0.0.1:{port}"
        cls.client = cls.sf.app.test_client()
        cls.pw = sync_playwright().start()

    @classmethod
    def tearDownClass(cls) -> None:
        for obj, fn in ((cls.srv, lambda s: (s.shutdown(), s.server_close())), (cls.pw, lambda p: p.stop())):
            try:
                fn(obj)
            except Exception:
                pass
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    def _hdr(self, uname: str) -> dict:
        tok = self.sf._create_jwt(uname, self.users[uname])
        return {
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/json",
            "X-Idempotency-Key": f"idem-{uname}-{datetime.now().timestamp()}",
            "X-Client-Build": self.client_build,
            "X-PTDTT-Client-Build": self.client_build,
        }

    def test_01_rbac_session_flags_and_slot_sync_api(self) -> None:
        db = json.loads(self.data_file.read_text(encoding="utf-8"))

        # _slot_to_session_int fix
        self.assertEqual(self.eng._slot_to_session_int("", False), 2)
        self.assertEqual(self.eng._slot_to_session_int("", True), 1)
        self.assertEqual(self.eng._slot_to_session_int("Ca 3", False), 3)

        # resolve_robot_permissions
        p_minh = self.eng.resolve_robot_permissions({"username": "pttminh", **self.users["pttminh"]}, db)
        self.assertTrue(p_minh["canEditSchedule"])
        self.assertTrue(p_minh["canOverrideConflict"])
        self.assertTrue(p_minh["canEditRobotAssistants"])
        self.assertFalse(p_minh["canManageRobot"])
        self.assertFalse(p_minh["canScheduleConsult"])
        self.assertFalse(p_minh["canDecideConsult"])

        p_nurse = self.eng.resolve_robot_permissions({"username": "ddtruong", **self.users["ddtruong"]}, db)
        self.assertFalse(p_nurse["canEditSchedule"])
        self.assertFalse(p_nurse["canEditRobotAssistants"])

        p_doc = self.eng.resolve_robot_permissions({"username": "bskhac", **self.users["bskhac"]}, db)
        self.assertFalse(p_doc["canEditSchedule"])

        # /api/auth/login & /api/auth/me expose canEditRobotSchedule
        r_login = self.client.post("/api/auth/login", json={"username": "pttminh", "password": "StrongMinh2026!"})
        self.assertEqual(r_login.status_code, 200, r_login.get_data(as_text=True))
        self.assertTrue(r_login.get_json()["user"]["canEditRobotSchedule"])
        r_me = self.client.get("/api/auth/me", headers=self._hdr("pttminh"))
        self.assertEqual(r_me.status_code, 200)
        self.assertTrue(r_me.get_json()["canEditRobotSchedule"])

        r_me_doc = self.client.get("/api/auth/me", headers=self._hdr("bskhac"))
        self.assertEqual(r_me_doc.status_code, 200)
        self.assertFalse(r_me_doc.get_json()["canEditRobotSchedule"])

        # Read post-bootstrap revisions dynamically (ensure_robot_bootstrapped may migrate schema v1->v2)
        def _revs(sid: int, code: str) -> tuple[int, int]:
            cur = json.loads(self.data_file.read_text(encoding="utf-8"))
            s_rec = next(x for x in cur["surgeries"] if x["id"] == sid)
            r_rec = next(x for x in cur["robotCases"] if x["robotCaseCode"] == code)
            return int(s_rec.get("caseRevision", 1) or 1), int(r_rec.get("caseRevision", 1) or 1)

        s9903_rev, r9903_rev = _revs(9903, "RB-350-03")
        s9902_rev, r9902_rev = _revs(9902, "RB-350-02")

        # Regular attending trying to change robotCaseSlot -> 403
        r_forbid = self.client.patch(
            "/api/surgeries/9903",
            headers=self._hdr("bskhac"),
            data=json.dumps({
                "robotCaseSlot": "Ca 2",
                "caseRevision": s9903_rev,
                "robotSyncMeta": {"robotCaseRevision": r9903_rev},
            }),
        )
        self.assertEqual(r_forbid.status_code, 403, r_forbid.get_data(as_text=True))
        self.assertEqual(r_forbid.get_json().get("errorCode"), "ROBOT_SCHEDULE_COORDINATOR_REQUIRED")

        # BS. Minh moving 9903 into full Ca 1 (already 2/2 Hinotori) -> 409 SCHEDULE_SLOT_CONFLICT
        r_full = self.client.patch(
            "/api/surgeries/9903",
            headers=self._hdr("pttminh"),
            data=json.dumps({
                "robotCaseSlot": "Ca 1",
                "isFirstCase": True,
                "caseRevision": s9903_rev,
                "robotSyncMeta": {"robotCaseRevision": r9903_rev},
            }),
        )
        self.assertEqual(r_full.status_code, 409, r_full.get_data(as_text=True))
        self.assertEqual(r_full.get_json().get("errorCode"), "SCHEDULE_SLOT_CONFLICT")

        # BS. Minh moving 9903 from Ca 3 -> Ca 2 succeeds and syncs all 3 collections
        r_ok = self.client.patch(
            "/api/surgeries/9903",
            headers=self._hdr("pttminh"),
            data=json.dumps({
                "robotCaseSlot": "Ca 2",
                "isFirstCase": False,
                "caseRevision": s9903_rev,
                "robotSyncMeta": {"robotCaseRevision": r9903_rev},
            }),
        )
        self.assertEqual(r_ok.status_code, 200, r_ok.get_data(as_text=True))
        j_ok = r_ok.get_json()
        self.assertEqual(j_ok["surgery"]["robotCaseSlot"], "Ca 2")
        self.assertFalse(j_ok["surgery"]["isFirstCase"])
        self.assertEqual(j_ok["case"]["caseSlot"], "Ca 2")
        self.assertEqual(j_ok["surgery"]["robotSyncMeta"]["caseSlot"], "Ca 2")

        # Now move 9902 from Ca 1 -> Ca 3, then move 9903 from Ca 2 -> Ca 1 (verifies isFirstCase flips True!)
        r_m2 = self.client.patch(
            "/api/surgeries/9902",
            headers=self._hdr("pttminh"),
            data=json.dumps({
                "robotCaseSlot": "Ca 3",
                "isFirstCase": False,
                "caseRevision": s9902_rev,
                "robotSyncMeta": {"robotCaseRevision": r9902_rev},
            }),
        )
        self.assertEqual(r_m2.status_code, 200, r_m2.get_data(as_text=True))
        new_s3_rev, new_r3_rev = _revs(9903, "RB-350-03")
        r_m3 = self.client.patch(
            "/api/surgeries/9903",
            headers=self._hdr("pttminh"),
            data=json.dumps({
                "robotCaseSlot": "Ca 1",
                "isFirstCase": True,
                "caseRevision": new_s3_rev,
                "robotSyncMeta": {"robotCaseRevision": new_r3_rev},
            }),
        )
        self.assertEqual(r_m3.status_code, 200, r_m3.get_data(as_text=True))
        self.assertEqual(r_m3.get_json()["surgery"]["robotCaseSlot"], "Ca 1")
        self.assertTrue(r_m3.get_json()["surgery"]["isFirstCase"])
        self.assertEqual(r_m3.get_json()["case"]["caseSlot"], "Ca 1")

        db_after = json.loads(self.data_file.read_text(encoding="utf-8"))
        sched = next(x for x in db_after["schedules"] if x["weekKey"] == self.week_key)
        sess_map = {e["surgeryId"]: e["session"] for e in sched["robotSurgery"]}
        self.assertEqual(sess_map[9901], 1)
        self.assertEqual(sess_map[9902], 3)
        self.assertEqual(sess_map[9903], 1)

    def test_02_e2e_bs_minh_reorder_across_3_tabs(self) -> None:
        # Reset db cleanly for E2E (9901=Ca1, 9902=Ca1, 9903=Ca3), clearing test_01 WAL files so crash-recovery doesn't replay test_01
        for wal_name in ("surgery_approval_logs.jsonl", "surgery_attribution.jsonl", "journal_checkpoint.json", "idempotency_keys.json"):
            (self.data_dir / wal_name).unlink(missing_ok=True)
        db_fresh = copy.deepcopy(self.db_init)
        self.data_file.write_text(json.dumps(db_fresh, ensure_ascii=False), encoding="utf-8")
        self.sroutes.ensure_approval_bootstrapped(self.sf)
        self.rroutes.ensure_robot_bootstrapped(self.sf)

        for engine_name, vw, vh, theme in (
            ("chromium", 1440, 900, "light"),
            ("chromium", 390, 844, "dark"),
            ("webkit", 1440, 900, "dark"),
        ):
            browser = getattr(self.pw, engine_name).launch(headless=True)
            ctx = browser.new_context(viewport={"width": vw, "height": vh})
            page = ctx.new_page()
            cerr: list[str] = []
            perr: list[str] = []
            page.on("console", lambda m: cerr.append(m.text) if (m.type == "error" and "status of 404" not in m.text and "emr.com.vn" not in m.text) else None)
            page.on("pageerror", lambda e: perr.append(str(e)))
            try:
                page.add_init_script(
                    "localStorage.setItem('ptdtt_robot_tutorial_v1_dismissed:pttminh', '1');"
                    "localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed:pttminh', '1');"
                    "localStorage.setItem('ptdtt_surgery_tutorial_v1_dismissed:pttminh', '1');"
                    "localStorage.setItem('ptdtt_disable_tutorials', '1');"
                )
                page.goto(self.base_url, wait_until="domcontentloaded")
                page.wait_for_selector("#login-username", timeout=10000)
                page.fill("#login-username", "pttminh")
                page.fill("#login-password", "StrongMinh2026!")
                page.click('button[type="submit"]')
                page.wait_for_selector("#nav-schedule", timeout=12000)
                page.evaluate("() => { if (window.__ptdttEnsureClinicalScripts) return window.__ptdttEnsureClinicalScripts(); }")
                page.evaluate(f"() => document.documentElement.setAttribute('data-theme', {json.dumps(theme)})")

                # Check non-Robot form hides #usf-robot-slot-wrap & shows #usf-btn-first-case
                page.evaluate("() => UnifiedSurgeryForm.openNew({ surgeryType: 'chuongtrinh' })")
                page.wait_for_selector("#usf-overlay", timeout=6000)
                nr_state = page.evaluate("""() => ({
                    slotHidden: document.getElementById('usf-robot-slot-wrap').hidden,
                    firstVisible: !document.getElementById('usf-btn-first-case').hidden
                })""")
                self.assertTrue(nr_state["slotHidden"])
                self.assertTrue(nr_state["firstVisible"])
                page.evaluate("() => UnifiedSurgeryForm.close()")

                if engine_name == "chromium" and vw == 1440:
                    # Navigate to Điều phối Robot -> open 'week' subtab -> switch to the week containing target_date
                    page.evaluate("() => App.navigate('robot-schedule')")
                    page.wait_for_selector('button.rbt-subtab[data-rbt-subtab="week"]', timeout=10000)
                    page.click('button.rbt-subtab[data-rbt-subtab="week"]')
                    page.evaluate(f"() => {{ RobotSchedulePage._weekStartIso = {json.dumps(self.week_key)}; RobotSchedulePage._rerenderPage(); }}")
                    page.wait_for_selector('[data-rbt-action="open_edit_schedule"][data-rbt-code="RB-350-03"]', timeout=10000)
                    page.evaluate("() => { const el = document.getElementById('robot-tutorial-overlay'); if (el) el.remove(); }")

                    # Desktop: click 'Sửa lịch' on RB-350-03 -> change Ca 3 -> Ca 2 and save
                    page.click('[data-rbt-action="open_edit_schedule"][data-rbt-code="RB-350-03"]')
                    page.wait_for_selector('#usf-robot-slot-wrap:not([hidden])', timeout=6000)
                    slot_btns = page.evaluate("""() => Array.from(document.querySelectorAll('#usf-robot-slot-grid [data-usf-rslot]')).map(b => ({
                        slot: b.getAttribute('data-usf-rslot'),
                        disabled: b.disabled,
                        pressed: b.getAttribute('aria-pressed'),
                        h: b.getBoundingClientRect().height
                    }))""")
                    self.assertEqual([b["slot"] for b in slot_btns], ["Ca 1", "Ca 2", "Ca 3"])
                    self.assertTrue(slot_btns[0]["disabled"], "Ca 1 (2/2) should be disabled when editing Ca 3")
                    self.assertFalse(slot_btns[1]["disabled"], "Ca 2 (0/2) should be enabled")
                    self.assertEqual(slot_btns[2]["pressed"], "true")
                    for b in slot_btns:
                        self.assertGreaterEqual(b["h"], 44.0)

                    page.click('#usf-robot-slot-grid [data-usf-rslot="Ca 2"]')
                    self.assertEqual(page.get_attribute('#usf-robot-slot-grid [data-usf-rslot="Ca 2"]', "aria-pressed"), "true")
                    page.click('#usf-foot [data-usf-act="save"]')
                    page.wait_for_selector("#usf-overlay", state="detached", timeout=10000)

                    # Verify updated in Phân công tuần & clicking Ca pill opens Step 1
                    page.evaluate(f"() => {{ SchedulePage.weekOffset = {self.sched_week_offset}; App.navigate('schedule'); }}")
                    page.wait_for_selector(".robot-table--synced", timeout=8000)
                    page.evaluate("() => { const el = document.getElementById('schedule-tutorial-overlay'); if (el) el.remove(); }")
                    sched_txt = page.locator('tr[data-robot-entry-id="surg-9903"] .sched-rbt-sys-pill.is-clickable').inner_text()
                    self.assertIn("Ca 2", sched_txt)

                    # BUG-351: Verify exportRobotImage() HTML includes Ca 1 / Ca 2 in 'Hệ thống & Ca' column
                    export_html = page.evaluate("""async () => {
                        let captured = '';
                        const origAppend = document.body.appendChild.bind(document.body);
                        const origRemove = document.body.removeChild.bind(document.body);
                        const origLoad = Utils.loadScript;
                        const origH2c = window.html2canvas;
                        const origFetch = window.fetch;
                        Utils.loadScript = async () => {};
                        window.html2canvas = async () => {
                            const c = document.createElement('canvas');
                            c.width = 10; c.height = 10;
                            return c;
                        };
                        window.fetch = async (url, opts) => {
                            if (String(url).includes('/api/download-image')) {
                                return new Response(new Blob(['ok']), { status: 200 });
                            }
                            return origFetch(url, opts);
                        };
                        document.body.appendChild = (el) => {
                            const res = origAppend(el);
                            if (el && el.tagName === 'IFRAME') {
                                const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
                                Object.defineProperty(el, 'srcdoc', {
                                    configurable: true,
                                    set(v) {
                                        captured = String(v || '');
                                        if (desc && desc.set) desc.set.call(this, v);
                                    },
                                    get() { return captured; }
                                });
                            }
                            return res;
                        };
                        try {
                            await SchedulePage.exportRobotImage();
                        } finally {
                            document.body.appendChild = origAppend;
                            document.body.removeChild = origRemove;
                            Utils.loadScript = origLoad;
                            window.html2canvas = origH2c;
                            window.fetch = origFetch;
                        }
                        return captured;
                    }""")
                    self.assertIn("Hinotori (H) · Ca 1", export_html)
                    self.assertIn("Hinotori (H) · Ca 2", export_html)
                    self.assertIn("width:155px", export_html)

                    page.click('tr[data-robot-entry-id="surg-9903"] .sched-rbt-sys-pill.is-clickable')
                    page.wait_for_selector('#usf-robot-slot-wrap:not([hidden])', timeout=6000)
                    self.assertEqual(page.get_attribute('#usf-robot-slot-grid [data-usf-rslot="Ca 2"]', "aria-pressed"), "true")
                    page.evaluate("() => UnifiedSurgeryForm.close()")

                    # Verify Lịch mổ tuần badge & sort order (Ca 1 -> Ca 1 -> Ca 2)
                    page.evaluate(f"() => {{ SurgeryPage.currentWeekStart = new Date({json.dumps(self.week_key)} + 'T00:00:00'); App.navigate('surgery'); }}")
                    page.wait_for_selector('.surgery-card[data-surgery-id="9903"]', timeout=8000)
                    surg_badge = page.locator('.surgery-card[data-surgery-id="9903"]').inner_text()
                    self.assertIn("Ca 2", surg_badge)
                    ordered_ids = page.evaluate("() => Array.from(document.querySelectorAll('.surgery-week-grid .surgery-card[data-surgery-id]')).map(el => el.getAttribute('data-surgery-id'))")
                    self.assertEqual(ordered_ids, ["9901", "9902", "9903"])

                # Overflow check on all 3 viewports
                if vw == 390:
                    page.evaluate(f"() => {{ SchedulePage.weekOffset = {self.sched_week_offset}; App.navigate('schedule'); }}")
                    page.wait_for_selector(".sched-robot-mobile-summary", timeout=8000)
                    page.click(".sched-robot-toggle-btn")
                    page.wait_for_selector(".robot-mobile-cards .sched-rbt-sys-pill.is-clickable", timeout=6000)
                    pill_h = page.evaluate("() => document.querySelector('.robot-mobile-cards .sched-rbt-sys-pill.is-clickable').getBoundingClientRect().height")
                    self.assertGreaterEqual(pill_h, 44.0)
                else:
                    page.evaluate("() => App.navigate('robot-schedule')")
                    page.wait_for_selector('button.rbt-subtab[data-rbt-subtab="week"]', timeout=10000)
                    page.click('button.rbt-subtab[data-rbt-subtab="week"]')
                    page.evaluate(f"() => {{ RobotSchedulePage._weekStartIso = {json.dumps(self.week_key)}; RobotSchedulePage._rerenderPage(); }}")
                    page.wait_for_selector('[data-rbt-action="open_edit_schedule"][data-rbt-code="RB-350-03"]', timeout=10000)

                ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                self.assertLessEqual(ov, 0, f"Horizontal overflow {ov} on {engine_name} {vw}x{vh} {theme}")
                self.assertEqual(cerr, [], f"Console errors: {cerr}")
                self.assertEqual(perr, [], f"Page errors: {perr}")
            finally:
                ctx.close()
                browser.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
