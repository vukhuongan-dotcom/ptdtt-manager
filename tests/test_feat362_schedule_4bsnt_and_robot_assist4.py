#!/usr/bin/env python3
"""
FEAT-362 Verification Suite:
1. Exclude BS. HV Đặng Cẩm Tú (ID 50) from clinical schedules & pickers while keeping
   staff record (excludeFromSchedule=True) and historical name resolution.
2. Assign 4 PGY-1 BSNT (53..56) to trucKhoa (10 BSNT = 2/day, 0 POD collision),
   expand mo.slots 9 -> 12, split 4 PGY-1 BSNT across Sat Kíp 1 (53,54) & Kíp 2 (55,56).
3. Robot assistSurgeon4 (Phụ 4) full-stack support:
   - Backend validation: duplicate check across main + assist1..4, hard-block trucKhoa,
     soft-warn trucBV on Ca 2/3 (slot: 4), PATCH /api/robot-assistants sync to surgeries & robotCases.
   - Migration script apply_feat362_schedule_2026_12_21.py: removes 50, populates 53..56,
     no trucKhoa<->mo conflicts, idempotent on 2nd run, preserves 0o644 file mode.
   - Playwright E2E (Desktop 1280x800 Light/Dark + Mobile 360x800 & 390x844 Light/Dark #0C1022):
     mo.slots == 12, ID 50 hidden from Schedule/Form pickers, week 2026-12-28 defaults,
     Robot table Phụ 4 column, mobile 2x2 .robot-team-grid with 0px overflow,
     UnifiedSurgeryForm Step 3 shows 4 pools (Phụ 3 = 43..48, Phụ 4 = 53..56), 0 console/page errors.
"""

from __future__ import annotations

import copy
import importlib
import json
import os
import pathlib
import socket
import stat
import sys
import tempfile
import threading
import unittest

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import apply_feat362_schedule_2026_12_21 as mig


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat362Schedule4BsntAndRobotAssist4(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in (
                "PTDTT_DATA_DIR",
                "PTDTT_LOG_DIR",
                "JWT_SECRET",
                "PTDTT_TESTING",
                "PTDTT_PUSH_DISABLED",
                "PTDTT_DISABLE_LOCAL_AUTOLOGIN",
            )
        }
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat362_")
        cls.tmp_root = pathlib.Path(cls.tmp_obj.name)
        cls.data_dir = cls.tmp_root / "data"
        cls.log_dir = cls.tmp_root / "logs"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (cls.data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = "feat362-unit-test-secret-2026-robot-assist4"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.engine = importlib.import_module("surgery_approval_engine")
        cls._orig_sf_attrs = {
            "DATA_DIR": cls.sf.DATA_DIR,
            "DATA_FILE": cls.sf.DATA_FILE,
            "AUTH_FILE": cls.sf.AUTH_FILE,
            "LOG_DIR": cls.sf.LOG_DIR,
            "_DB_LOCK_FILE": cls.sf._DB_LOCK_FILE,
            "_data_lock": cls.sf._data_lock,
        }

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        staff = copy.deepcopy(src_db.get("staff") or [])
        # Ensure ID 50 is present in staff (support role) and IDs 53..56 exist
        if not any(s.get("id") == 50 for s in staff):
            staff.append({
                "id": 50,
                "name": "Đặng Cẩm Tú",
                "title": "BS. Học viên",
                "role": "Bác sĩ học viên",
                "startDate": "2026-07-31",
                "status": "active",
            })
        for st in staff:
            if st.get("id") == 50:
                st["excludeFromSchedule"] = True
        for y1_id, y1_name in [
            (53, "Nguyễn Duy Lý Đức Hiếu"),
            (54, "Đoàn Lê Khánh Duy"),
            (55, "Nông Đức Tình"),
            (56, "Huỳnh Hoàng Dân Anh Phương"),
        ]:
            if not any(s.get("id") == y1_id for s in staff):
                staff.append({
                    "id": y1_id,
                    "name": y1_name,
                    "title": "BS. Nội trú",
                    "role": "Bác sĩ học viên",
                    "startDate": "2026-12-21",
                    "status": "active",
                })

        # Seed a linked robot surgery on 2026-12-23 (Wed / T4) Ca 2:
        # trucKhoa on T4 includes 54 (Khánh Duy); trucBV includes 53 (Hiếu) for soft-warn test
        cls.test_date = "2026-12-23"
        cls.test_week = "2026-12-21"
        db_payload = {
            "_version": 20,
            "staff": staff,
            "departedStaff": copy.deepcopy(src_db.get("departedStaff") or []),
            "externalDoctors": copy.deepcopy(src_db.get("externalDoctors") or []),
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "shcmSchedule": [],
            "plans": [],
            "surgeries": [
                {
                    "id": 9501,
                    "date": cls.test_date,
                    "patientName": "NGUYEN VAN ROBOT TEST",
                    "birthYear": 1970,
                    "gender": "Nam",
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 2",
                    "robotCaseId": "RBT-F362-01",
                    "diagnosis": "K trực tràng giữa",
                    "method": "Phẫu thuật Robot cắt trước thấp (LAR)",
                    "dvktEntryId": "ROBOT-H01",
                    "dvktCode": "03.4157.1208",
                    "procedureClass": "PT-ĐB",
                    "mainSurgeon": 1,
                    "assistSurgeon1": 7,
                    "assistSurgeon2": 12,
                    "assistSurgeon3": 46,
                    "assistSurgeon4": None,
                    "duration": 180,
                    "caseRevision": 1,
                }
            ],
            "surgeriesTrash": [],
            "schedules": [
                {
                    "id": 1,
                    "weekKey": cls.test_week,
                    "startDate": "2026-12-21",
                    "endDate": "2026-12-27",
                    "positions": {
                        "trucKhoa": {
                            "T2_0": 4, "T2_1": 12, "T2_2": 46, "T2_3": 48,
                            "T3_0": 9, "T3_1": 11, "T3_2": 44, "T3_3": 55,
                            "T4_0": 6, "T4_1": 10, "T4_2": 47, "T4_3": 54,
                            "T5_0": 7, "T5_1": 11, "T5_2": 45, "T5_3": 56,
                            "T6_0": 8, "T6_1": 10, "T6_2": 43, "T6_3": 53,
                        },
                        "trucBV": {
                            "T4_0": 53,
                        },
                        "mo": {
                            "T2_0": 1, "T2_1": 6, "T2_2": 7,
                        },
                    },
                    "robotSurgery": [],
                    "notes": "",
                }
            ],
            "reports16h": [],
            "reports7h": [],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [],
            "patients": [],
            "rooms": [],
            "surgerySchedule": [],
            "conferences": [],
            "nckhItems": [],
            "robotCases": [
                {
                    "schemaVersion": 2,
                    "robotCaseCode": "RBT-F362-01",
                    "soNV": "RBT-F362-01",
                    "status": "da_xep_robot",
                    "scheduledApproach": "robot",
                    "scheduledSurgeryType": "robot",
                    "patientName": "NGUYEN VAN ROBOT TEST",
                    "birthYear": 1970,
                    "gender": "Nam",
                    "surgeryDate": cls.test_date,
                    "robotSystem": "H",
                    "caseSlot": "Ca 2",
                    "operatingRoom": "PM Robot",
                    "durationMinutes": 180,
                    "diagnosis": "K trực tràng giữa",
                    "robotProcedure": "Phẫu thuật Robot cắt trước thấp (LAR)",
                    "dvktEntryId": "ROBOT-H01",
                    "dvktCode": "03.4157.1208",
                    "procedureClass": "PT-ĐB",
                    "mainSurgeonId": 1,
                    "mainSurgeonName": "TS. BSCKII. Nguyễn Phú Hữu",
                    "assistSurgeon1": 7,
                    "assistSurgeon2": 12,
                    "assistSurgeon3": 46,
                    "assistSurgeon4": None,
                    "canonicalSurgeryId": 9501,
                    "activeLinkedSurgeryId": 9501,
                    "caseRevision": 1,
                }
            ],
            "approvalDelegations": [],
            "surgeryApprovalConfig": {"rolloutAccessMode": "superadmin_only", "sandboxOnlyMode": True},
            "nextIds": {"staff": 57, "surgeries": 10000, "schedules": 10, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_admin = cls.sf._hash_password("Feat362Admin!2026")
        cls.auth_file = cls.data_dir / "auth.json"
        auth_payload = {
            "users": {
                "vkan": {
                    "passwordHash": pw_admin,
                    "role": "BS Phó trưởng khoa",
                    "isAdmin": True,
                    "isSuperAdmin": True,
                    "staffId": 2,
                    "name": "Vũ Khương An",
                    "sessionEpoch": 1,
                },
                "pttminh": {
                    "passwordHash": pw_admin,
                    "role": "Bác sĩ chính",
                    "isAdmin": False,
                    "staffId": 12,
                    "name": "Phạm Thị Tuyết Minh",
                    "canEditSchedule": True,
                    "sessionEpoch": 1,
                },
            }
        }
        cls.auth_file.write_text(json.dumps(auth_payload, ensure_ascii=False), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(cls.auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._DATA_SNAPSHOT_CACHE.clear()
        cls.sf._REVISIONS_CACHE.clear()
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True

        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)
        cls.client = cls.sf.app.test_client()

    @classmethod
    def tearDownClass(cls) -> None:
        for attr, val in cls._orig_sf_attrs.items():
            setattr(cls.sf, attr, val)
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    def _login(self, username: str = "vkan") -> tuple[str, dict]:
        resp = self.client.post("/api/auth/login", json={"username": username, "password": "Feat362Admin!2026"})
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        data = resp.get_json()
        return data["token"], data["user"]

    def test_01_migration_script_idempotent_and_preserves_mode(self) -> None:
        with tempfile.TemporaryDirectory(prefix="ptdtt_mig362_") as td:
            db_p = pathlib.Path(td) / "db.json"
            sample = {
                "staff": [
                    {"id": 50, "name": "Đặng Cẩm Tú", "role": "Bác sĩ học viên"},
                    {"id": 53, "name": "Hiếu", "role": "Bác sĩ học viên"},
                ],
                "schedules": [
                    {
                        "id": 1,
                        "weekKey": "2026-12-21",
                        "positions": {
                            "trucKhoa": {"T2_3": 48, "T3_3": 50},
                            "mo": {
                                "T2_0": 1, "T2_1": 6, "T2_2": 50, "T2_3": 47,
                                "T3_0": 4, "T3_1": 46,
                                "T4_0": 2, "T4_1": 45,
                                "T5_0": 1, "T5_1": 50, "T5_2": 48,
                                "T6_0": 5, "T6_1": 44,
                                "T7_1": 11, "T7_2": 46, "T7_3": 45, "T7_4": 48,
                            },
                        },
                    }
                ],
                "_revisions": {"staff": 1, "schedules": 1},
            }
            db_p.write_text(json.dumps(sample, ensure_ascii=False), encoding="utf-8")
            os.chmod(db_p, 0o644)

            ch1 = mig.apply_changes(sample)
            self.assertTrue(len(ch1) > 0)
            mig._atomic_write_json_preserve_meta(db_p, sample)
            self.assertEqual(stat.S_IMODE(db_p.stat().st_mode), 0o644)

            reloaded = json.loads(db_p.read_text(encoding="utf-8"))
            self.assertTrue(reloaded["staff"][0]["excludeFromSchedule"])
            sc = reloaded["schedules"][0]["positions"]
            self.assertEqual(sc["trucKhoa"]["T3_3"], 55)
            self.assertEqual(sc["trucKhoa"]["T4_3"], 54)
            self.assertEqual(sc["trucKhoa"]["T5_3"], 56)
            self.assertEqual(sc["trucKhoa"]["T6_3"], 53)
            self.assertNotIn(50, sc["trucKhoa"].values())
            self.assertNotIn(50, sc["mo"].values())
            for dk in ("T2", "T3", "T4", "T5", "T6"):
                tk_day = {v for k, v in sc["trucKhoa"].items() if k.startswith(dk + "_")}
                mo_day = {v for k, v in sc["mo"].items() if k.startswith(dk + "_")}
                self.assertEqual(tk_day & mo_day, set(), f"Conflict on {dk}")
            self.assertEqual(list(sc["mo"][k] for k in sorted(sc["mo"]) if k.startswith("T7_")), [11, 46, 45, 48, 53, 54])

            # Second run must be idempotent
            ch2 = mig.apply_changes(reloaded)
            self.assertEqual(ch2, [])

    def test_02_backend_assist4_sync_duplicate_truc_khoa_and_truc_bv(self) -> None:
        tok, _ = self._login("pttminh")
        hdrs = {"Authorization": f"Bearer {tok}", "X-Client-Build": "2612210921"}

        # 1. Duplicate in slot 4 vs slot 1 -> 422
        r_dup = self.client.patch(
            "/api/robot-assistants",
            headers=hdrs,
            json={
                "surgeryId": 9501,
                "robotCaseCode": "RBT-F362-01",
                "assistSurgeon1": 7,
                "assistSurgeon2": 12,
                "assistSurgeon3": 46,
                "assistSurgeon4": 7,
                "expectedCaseRevision": 1,
            },
        )
        self.assertEqual(r_dup.status_code, 422, r_dup.get_data(as_text=True))
        self.assertEqual(r_dup.get_json().get("errorCode"), "DUPLICATE_SURGEON_IN_CASE")

        # 2. Hard block trucKhoa on slot 4 (id=54 is on T4 trucKhoa)
        r_tk = self.client.patch(
            "/api/robot-assistants",
            headers=hdrs,
            json={
                "surgeryId": 9501,
                "robotCaseCode": "RBT-F362-01",
                "assistSurgeon1": 7,
                "assistSurgeon2": 12,
                "assistSurgeon3": 46,
                "assistSurgeon4": 54,
                "expectedCaseRevision": 1,
            },
        )
        self.assertEqual(r_tk.status_code, 422, r_tk.get_data(as_text=True))
        self.assertEqual(r_tk.get_json().get("errorCode"), "ROBOT_ASSIST_DUTY_CONFLICT")
        self.assertIn("Phụ 4", r_tk.get_json().get("error", ""))

        # 3. Soft warning trucBV on slot 4 (id=53 is on T4 trucBV, Ca 2) + full sync
        r_ok = self.client.patch(
            "/api/robot-assistants",
            headers=hdrs,
            json={
                "surgeryId": 9501,
                "robotCaseCode": "RBT-F362-01",
                "assistSurgeon1": 7,
                "assistSurgeon2": 12,
                "assistSurgeon3": 46,
                "assistSurgeon4": 53,
                "expectedCaseRevision": 1,
            },
        )
        self.assertEqual(r_ok.status_code, 200, r_ok.get_data(as_text=True))
        body = r_ok.get_json()
        self.assertEqual(body["surgery"]["assistSurgeon4"], 53)
        self.assertEqual(body["case"]["assistSurgeon4"], 53)
        self.assertTrue(any(w.get("slot") == 4 and w.get("staffId") == 53 for w in body.get("dutyWarnings", [])))

    def test_03_playwright_schedule_12_slots_exclude_50_and_robot_phu4(self) -> None:
        tok, user = self._login("vkan")
        port = _find_free_port()
        httpd = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        base_url = f"http://127.0.0.1:{port}"
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                try:
                    for width, height, is_mobile, theme in [
                        (1280, 800, False, "light"),
                        (1280, 800, False, "dark"),
                        (360, 800, True, "light"),
                        (390, 844, True, "dark"),
                    ]:
                        with self.subTest(width=width, height=height, theme=theme):
                            ctx = browser.new_context(
                                viewport={"width": width, "height": height},
                                is_mobile=is_mobile,
                                has_touch=is_mobile,
                                service_workers="block",
                            )
                            ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
                            cerrs, perrs = [], []
                            try:
                                page = ctx.new_page()
                                page.on("console", lambda m: cerrs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
                                page.on("pageerror", lambda e: perrs.append(str(e)))
                                page.goto(base_url + "/manifest.json", wait_until="load", timeout=10000)
                                page.evaluate(
                                    """([tok, userJson, theme]) => {
                                        localStorage.setItem('ptdtt_jwt', tok);
                                        localStorage.setItem('ptdtt_user', userJson);
                                        localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                                        localStorage.setItem('ptdtt_theme', theme);
                                        localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                                        localStorage.setItem('ptdtt_disable_tutorials', '1');
                                    }""",
                                    [tok, json.dumps(user), theme],
                                )
                                page.goto(base_url + "/", wait_until="networkidle", timeout=15000)
                                page.wait_for_selector("#dashboard-page", state="visible", timeout=8000)
                                page.evaluate("() => App.navigate('schedule')")
                                page.wait_for_selector("#schedule-page", state="visible", timeout=8000)

                                sched_snap = page.evaluate("""() => {
                                    const moPos = SCHEDULE_POSITIONS.find(x => x.key === 'mo');
                                    const bsIds = SchedulePage.getStaffOptions('bs').map(x => Number(x.id));
                                    const fix28 = SchedulePage._buildFixedPositionsForWeek('2026-12-28');
                                    const fix21 = SchedulePage._buildFixedPositionsForWeek('2026-12-21');
                                    const tblTxt = document.querySelector('.robot-table--synced thead')?.innerText || '';
                                    const mobileSlots = document.querySelectorAll('.robot-mobile-cards .robot-team-slot').length;
                                    const ov = document.documentElement.scrollWidth - document.documentElement.clientWidth;
                                    return { moSlots: moPos ? moPos.slots : 0, bsIds, fix28, fix21, tblTxt, mobileSlots, ov };
                                }""")
                                self.assertEqual(sched_snap["moSlots"], 12)
                                self.assertNotIn(50, sched_snap["bsIds"])
                                self.assertEqual(sched_snap["fix21"]["trucKhoa"]["T3_3"], 55)
                                self.assertEqual(sched_snap["fix21"]["trucKhoa"]["T4_3"], 54)
                                self.assertEqual(sched_snap["fix21"]["trucKhoa"]["T5_3"], 56)
                                self.assertEqual(sched_snap["fix21"]["trucKhoa"]["T6_3"], 53)
                                self.assertEqual(sched_snap["fix21"]["mo"]["T7_4"], 53)
                                self.assertEqual(sched_snap["fix21"]["mo"]["T7_5"], 54)
                                self.assertEqual(sched_snap["fix28"]["mo"]["T7_4"], 55)
                                self.assertEqual(sched_snap["fix28"]["mo"]["T7_5"], 56)
                                self.assertIn("PHỤ 4", sched_snap["tblTxt"].upper())
                                self.assertEqual(sched_snap["mobileSlots"], 4)
                                self.assertLessEqual(sched_snap["ov"], 0, f"Overflow {width}x{height} {theme}: {sched_snap['ov']}")

                                # Open UnifiedSurgeryForm on Robot edit case -> verify pools 3 & 4 and #50 excluded
                                form_snap = page.evaluate("""() => {
                                    UnifiedSurgeryForm.openEdit(9501, 3, { canEditRobotAssistants: true });
                                    const p3 = UnifiedSurgeryForm._getRobotAssistPool(3).map(x => x.id);
                                    const p4 = UnifiedSurgeryForm._getRobotAssistPool(4).map(x => x.id);
                                    const intIds = UnifiedSurgeryForm._getInternalDoctors().map(x => x.id);
                                    const slotLabels = Array.from(document.querySelectorAll('#usf-robot-assist-slots [data-usf-ra-slot]')).map(el => el.getAttribute('data-usf-ra-slot'));
                                    UnifiedSurgeryForm.close(true);
                                    return { p3, p4, intIds, slotLabels };
                                }""")
                                self.assertEqual(form_snap["slotLabels"], ["1", "2", "3", "4"])
                                self.assertEqual(form_snap["p3"], [43, 44, 45, 46, 47, 48])
                                self.assertEqual(form_snap["p4"], [53, 54, 55, 56])
                                self.assertNotIn(50, form_snap["intIds"])

                                self.assertEqual(cerrs, [], f"Console errors: {cerrs}")
                                self.assertEqual(perrs, [], f"Page errors: {perrs}")
                            finally:
                                ctx.close()
                finally:
                    browser.close()
        finally:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
