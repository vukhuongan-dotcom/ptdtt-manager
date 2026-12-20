#!/usr/bin/env python3
"""
Automated Unit + Integration + Playwright E2E tests for BUG-259:
1. link_existing_surgery syncs both approachType='robot' and surgeryType='robot'
   on the linked weekly surgery record so subsequent bulk PUTs succeed.
2. _reconcile_linked_robot_surgery_edit isolates untouched legacy linked Robot
   surgeries (no poison-pill blast radius on unrelated PUT /api/data/surgeries),
   while STILL hard-blocking 409 ROBOT_APPROACH_LOCKED on real mutations that
   try to change approachType or surgeryType away from Robot.
3. scripts/fix_linked_robot_surgery_type_2026.py repairs mismatched linked Robot
   surgeries idempotently with backup + .sha256 and Zero-PHI output.
4. Playwright E2E (Chromium): SurgeryPage.save() awaits server ACK before
   closing modal or showing success toast; 409/4xx rejection keeps modal +
   user inputs open and restores submit button; 200 closes modal and persists.
"""

from __future__ import annotations

import copy
import importlib
import importlib.util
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


class TestBug259LinkedRobotPoisonPillAndSaveAck(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug259_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "bug259-unit-test-secret-2026-ptdtt"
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

        fix_spec = importlib.util.spec_from_file_location(
            "fix_linked_robot_surgery_type_2026",
            str(REPO_ROOT / "scripts" / "fix_linked_robot_surgery_type_2026.py"),
        )
        cls.fix_mod = importlib.util.module_from_spec(fix_spec)
        fix_spec.loader.exec_module(cls.fix_mod)

        src_db_path = REPO_ROOT / "data" / "db.json"
        if src_db_path.is_file():
            cls.src_db = json.loads(src_db_path.read_text(encoding="utf-8"))
        else:
            cls.src_db = {
                "staff": [
                    {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                    {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                    {"id": 4, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 6, "name": "Võ Chí Nguyện", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                ],
                "departedStaff": [],
                "rooms": [],
                "externalDoctors": [],
            }

        cls.pw_hash = cls.sf._hash_password("Bug259Test!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612012035"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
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

    def _new_env(self):
        case_dir = self.tmp_root / f"case_{uuid.uuid4().hex[:10]}"
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(
            REPO_ROOT / "data" / "procedure_catalog_2026_v1.json",
            data_dir / "procedure_catalog_2026_v1.json",
        )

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
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 100, "surgeries": 2001, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "surgeriesTrash": 1, "notifications": 1, "robotCases": 1, "robotConfig": 1},
        }
        db_file = data_dir / "db.json"
        db_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        users = {
            "vkan": {
                "passwordHash": self.pw_hash, "name": "Vũ Khương An", "title": "BSCKII",
                "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True,
                "mustChangePassword": False, "disabled": False, "sessionEpoch": 1,
            },
            "vcnguyen": {
                "passwordHash": self.pw_hash, "name": "Võ Chí Nguyện", "title": "BSCKII",
                "role": "Bác sĩ chính", "staffId": 6, "isAdmin": False, "isSuperAdmin": False,
                "mustChangePassword": False, "disabled": False, "sessionEpoch": 1,
            },
            "vnatuan": {
                "passwordHash": self.pw_hash, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII",
                "role": "Bác sĩ chính", "staffId": 4, "isAdmin": False, "isSuperAdmin": False,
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
        return case_dir, db_file, self.sf.app.test_client()

    def _headers(self, username: str) -> dict:
        token = self.sf._create_jwt(username, self._users[username])
        return {
            "Authorization": f"Bearer {token}",
            "X-Client-Build": str(self.sw_build_ver),
            "Idempotency-Key": str(uuid.uuid4()),
            "Content-Type": "application/json",
        }

    def test_01_link_existing_surgery_syncs_surgery_and_approach_type_to_robot(self):
        _, db_file, client = self._new_env()
        target_day = _iso_offset(3)

        # Create a surgery on Weekly Schedule whose surgeryType was 'chuongtrinh' but approachType was 'robot'
        put1 = client.put(
            "/api/data/surgeries",
            headers=self._headers("vnatuan"),
            json={
                "baseRevision": 1,
                "clientMutationId": "mut_seed_link_1",
                "items": [
                    {
                        "id": 9101,
                        "patientName": "BN TEST LINK ROBOT",
                        "birthYear": 1968,
                        "admissionId": "26990101",
                        "surgeryType": "chuongtrinh",
                        "approachType": "robot",
                        "robotSystem": "H",
                        "robotCaseSlot": "Ca 1",
                        "date": target_day,
                        "mainSurgeon": 1,
                        "diagnosis": "U đại tràng sigma",
                        "method": "Phẫu thuật nội soi Robot cắt đoạn đại tràng",
                    }
                ],
            },
        )
        self.assertEqual(put1.status_code, 200, put1.get_data(as_text=True))
        rev = put1.get_json()["revision"]

        link_res = client.post(
            "/api/robot/cases/link-surgery",
            headers=self._headers("vcnguyen"),
            json={
                "action": "link_existing_surgery",
                "surgeryId": 9101,
                "robotSystem": "H",
                "caseSlot": "Ca 1",
                "operatingRoom": "PM Robot",
                "wardRoom": "B708",
                "phone": "0901234567",
            },
        )
        self.assertEqual(link_res.status_code, 201, link_res.get_data(as_text=True))

        db = json.loads(db_file.read_text(encoding="utf-8"))
        linked = next(s for s in db["surgeries"] if s.get("id") == 9101)
        self.assertEqual(linked["approachType"], "robot")
        self.assertEqual(linked["surgeryType"], "robot")
        self.assertTrue(bool(linked.get("robotCaseId")))

        # Subsequent bulk PUT adding an unrelated open surgery MUST succeed 200
        get_res = client.get("/api/data", headers=self._headers("vnatuan")).get_json()
        items = copy.deepcopy(get_res["surgeries"])
        items.append({
            "id": 9102,
            "patientName": "BN TEST MO MO",
            "birthYear": 1957,
            "admissionId": "26990102",
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "date": target_day,
            "mainSurgeon": 1,
            "diagnosis": "Đóng hậu môn nhân tạo",
            "method": "Cắt đoạn ruột non, lập lại lưu thông",
        })
        put2 = client.put(
            "/api/data/surgeries",
            headers=self._headers("vnatuan"),
            json={
                "baseRevision": get_res["_revisions"]["surgeries"],
                "clientMutationId": "mut_after_link_2",
                "items": items,
            },
        )
        self.assertEqual(put2.status_code, 200, put2.get_data(as_text=True))
        self.assertGreater(put2.get_json()["revision"], rev)

    def test_02_poison_pill_isolated_while_lock_still_blocks_real_approach_edits(self):
        _, db_file, client = self._new_env()
        target_day = _iso_offset(4)

        # Inject a legacy broken linked record (robotCaseId set, surgeryType='chuongtrinh', approachType='robot')
        # AND a standard linked record (surgeryType='robot', approachType='robot') directly into db.json
        db = json.loads(db_file.read_text(encoding="utf-8"))
        db["robotCases"].extend([
            {
                "robotCaseCode": "RB-LEGACY-01",
                "soNV": "RB-LEGACY-01",
                "status": "da_xep_robot",
                "scheduledApproach": "robot",
                "robotSystem": "H",
                "caseSlot": "Ca 1",
                "surgeryDate": target_day,
                "mainSurgeonId": 1,
                "canonicalSurgeryId": 9201,
                "activeLinkedSurgeryId": 9201,
                "caseRevision": 1,
            },
            {
                "robotCaseCode": "RB-STD-02",
                "soNV": "RB-STD-02",
                "status": "da_xep_robot",
                "scheduledApproach": "robot",
                "robotSystem": "H",
                "caseSlot": "Ca 2",
                "surgeryDate": target_day,
                "mainSurgeonId": 2,
                "canonicalSurgeryId": 9202,
                "activeLinkedSurgeryId": 9202,
                "caseRevision": 1,
            },
        ])
        db["surgeries"].extend([
            {
                "id": 9201,
                "patientName": "BN LEGACY POISON PILL",
                "birthYear": 1965,
                "admissionId": "26990201",
                "surgeryType": "chuongtrinh",
                "approachType": "robot",
                "robotSystem": "H",
                "robotCaseSlot": "Ca 1",
                "robotCaseId": "RB-LEGACY-01",
                "robotSyncMeta": {"scheduledApproach": "robot", "robotSystem": "H", "caseSlot": "Ca 1", "robotCaseRevision": 1},
                "date": target_day,
                "mainSurgeon": 1,
                "diagnosis": "U trực tràng",
                "method": "Cắt trước thấp Robot",
                "caseRevision": 1,
            },
            {
                "id": 9202,
                "patientName": "BN STD ROBOT",
                "birthYear": 1969,
                "admissionId": "26990202",
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "H",
                "robotCaseSlot": "Ca 2",
                "robotCaseId": "RB-STD-02",
                "robotSyncMeta": {"scheduledApproach": "robot", "robotSystem": "H", "caseSlot": "Ca 2", "robotCaseRevision": 1},
                "date": target_day,
                "mainSurgeon": 2,
                "diagnosis": "U đại tràng phải",
                "method": "Cắt đại tràng phải Robot",
                "caseRevision": 1,
            },
        ])
        db["_revisions"]["surgeries"] = 5
        db_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")

        # A) Unrelated doctor adds a new open surgery while legacy RB-LEGACY-01 stays untouched -> MUST return 200!
        cur_data = client.get("/api/data", headers=self._headers("vnatuan")).get_json()
        items_add = copy.deepcopy(cur_data["surgeries"])
        items_add.append({
            "id": 9203,
            "patientName": "BN MO MO KHONG BI CHAN",
            "birthYear": 1957,
            "admissionId": "26990203",
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "date": target_day,
            "mainSurgeon": 4,
            "diagnosis": "Tắc ruột sau mổ",
            "method": "Mổ mở gỡ dính",
        })
        res_add = client.put(
            "/api/data/surgeries",
            headers=self._headers("vnatuan"),
            json={"baseRevision": cur_data["_revisions"]["surgeries"], "clientMutationId": "mut_add_open", "items": items_add},
        )
        self.assertEqual(res_add.status_code, 200, res_add.get_data(as_text=True))

        # B) Attempting to change approachType on RB-LEGACY-01 to 'mo' MUST still 409 ROBOT_APPROACH_LOCKED
        cur2 = client.get("/api/data", headers=self._headers("vkan")).get_json()
        items_bad1 = copy.deepcopy(cur2["surgeries"])
        for it in items_bad1:
            if it["id"] == 9201:
                it["approachType"] = "mo"
        res_bad1 = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={"baseRevision": cur2["_revisions"]["surgeries"], "clientMutationId": "mut_bad_approach", "items": items_bad1},
        )
        self.assertEqual(res_bad1.status_code, 409)
        self.assertEqual(res_bad1.get_json()["errorCode"], "ROBOT_APPROACH_LOCKED")

        # C) Attempting to change surgeryType on standard Robot case RB-STD-02 to 'chuongtrinh' MUST still 409 ROBOT_APPROACH_LOCKED
        items_bad2 = copy.deepcopy(cur2["surgeries"])
        for it in items_bad2:
            if it["id"] == 9202:
                it["surgeryType"] = "chuongtrinh"
        res_bad2 = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={"baseRevision": cur2["_revisions"]["surgeries"], "clientMutationId": "mut_bad_type", "items": items_bad2},
        )
        self.assertEqual(res_bad2.status_code, 409)
        self.assertEqual(res_bad2.get_json()["errorCode"], "ROBOT_APPROACH_LOCKED")

    def test_03_repair_script_idempotent_with_backup_and_sha256(self):
        with tempfile.TemporaryDirectory(prefix="ptdtt_fix_259_") as td:
            td_path = pathlib.Path(td)
            db_file = td_path / "db.json"
            bak_dir = td_path / "backups"
            sample_db = {
                "robotCases": [
                    {"robotCaseCode": "RB-BROKEN", "status": "da_xep_robot", "scheduledApproach": "robot"},
                    {"robotCaseCode": "RB-NOISOI", "status": "da_xep_noisoi", "scheduledApproach": "noisoi"},
                    {"robotCaseCode": "RB-OK", "status": "da_xep_robot", "scheduledApproach": "robot"},
                ],
                "surgeries": [
                    {
                        "id": 1001,
                        "robotCaseId": "RB-BROKEN",
                        "surgeryType": "chuongtrinh",
                        "approachType": "robot",
                        "robotSyncMeta": {"scheduledApproach": "robot"},
                    },
                    {
                        "id": 1002,
                        "robotCaseId": "RB-NOISOI",
                        "surgeryType": "chuongtrinh",
                        "approachType": "noisoi",
                        "robotSyncMeta": {"scheduledApproach": "noisoi"},
                    },
                    {
                        "id": 1003,
                        "robotCaseId": "RB-OK",
                        "surgeryType": "robot",
                        "approachType": "robot",
                        "robotSyncMeta": {"scheduledApproach": "robot"},
                    },
                ],
                "_revisions": {"surgeries": 10},
            }
            db_file.write_text(json.dumps(sample_db, ensure_ascii=False, indent=2), encoding="utf-8")

            # Dry-run leaves file untouched
            self.assertEqual(self.fix_mod.run_cli(["--db", str(db_file), "--dry-run"]), 0)
            after_dry = json.loads(db_file.read_text(encoding="utf-8"))
            self.assertEqual(after_dry["surgeries"][0]["surgeryType"], "chuongtrinh")
            self.assertEqual(after_dry["_revisions"]["surgeries"], 10)

            # First apply repairs exactly 1 record + writes backup & sha256 + bumps revision
            self.assertEqual(self.fix_mod.run_cli(["--db", str(db_file), "--apply", "--backup-dir", str(bak_dir)]), 0)
            after_apply = json.loads(db_file.read_text(encoding="utf-8"))
            self.assertEqual(after_apply["surgeries"][0]["surgeryType"], "robot")
            self.assertEqual(after_apply["surgeries"][0]["approachType"], "robot")
            self.assertEqual(after_apply["surgeries"][1]["surgeryType"], "chuongtrinh")
            self.assertEqual(after_apply["surgeries"][1]["approachType"], "noisoi")
            self.assertEqual(after_apply["_revisions"]["surgeries"], 11)
            self.assertEqual(len(list(bak_dir.glob("db_pre_bug259_*.json"))), 1)
            self.assertEqual(len(list(bak_dir.glob("db_pre_bug259_*.json.sha256"))), 1)

            # Second apply is idempotent (0 changes)
            second = self.fix_mod.repair_db_dict(after_apply)
            self.assertEqual(second["repaired_linked_robot"], 0)
            self.assertEqual(after_apply["_revisions"]["surgeries"], 11)

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_04_playwright_e2e_surgery_save_waits_for_server_ack(self):
        _, _, _ = self._new_env()
        target_day = _iso_offset(2)
        if target_day < "2026-12-01":
            target_day = "2026-12-05"

        port = _find_free_port()
        srv = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
        srv_thread.start()
        base_url = f"http://127.0.0.1:{port}"

        try:
            u = self._users["vnatuan"]
            token = self.sf._create_jwt("vnatuan", u)
            session_obj = {
                "staffId": u["staffId"],
                "username": "vnatuan",
                "name": u["name"],
                "role": u["role"],
                "title": u["title"],
                "isAdmin": u["isAdmin"],
                "isSuperAdmin": u["isSuperAdmin"],
                "mustChangePassword": False,
            }
            ctx = self.browser.new_context(viewport={"width": 1366, "height": 860}, service_workers="block")
            ctx.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"patients":[]}'))

            block_state = {"reject": True}

            def _handle_put_surgeries(route):
                if route.request.method in ("PUT", "POST", "PATCH") and block_state["reject"]:
                    route.fulfill(
                        status=409,
                        content_type="application/json",
                        body=json.dumps({
                            "error": "Ca mổ #1796097635906 đang liên kết Điều phối Robot — không thể đổi khác đường mổ Robot.",
                            "code": "ROBOT_APPROACH_LOCKED",
                            "errorCode": "ROBOT_APPROACH_LOCKED",
                        }, ensure_ascii=False),
                    )
                else:
                    route.continue_()

            ctx.route("**/api/data/surgeries*", _handle_put_surgeries)
            ctx.route("**/api/surgeries*", _handle_put_surgeries)
            ctx.add_init_script(
                f"""
                localStorage.setItem('ptdtt_cache_ver', '2609281105');
                localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
                localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
                sessionStorage.setItem('ptdtt_jwt', {json.dumps(token)});
                localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
                sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');
                localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
                localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed:vnatuan', '1');
                """
            )
            page = ctx.new_page()
            page_errs = []
            page.on("pageerror", lambda err: page_errs.append(str(err)))

            try:
                page.goto(base_url + "/", wait_until="load")
                page.wait_for_function(
                    "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && typeof SurgeryPage !== 'undefined')",
                    timeout=10000,
                )
                page.evaluate(f"""() => {{
                    const mIso = SurgeryPage._getMondayOfWeek({json.dumps(target_day)});
                    SurgeryPage.currentWeekStart = new Date(mIso + 'T00:00:00');
                    App.navigate('surgery');
                    SurgeryPage.openForm(null, {json.dumps(target_day)});
                }}""")
                page.wait_for_selector('#modal form[data-autosave-key^="surgery-"]', timeout=5000)

                page.fill('#modal input[name="patientName"]', 'BN TEST E2E SAVE ACK')
                page.fill('#modal input[name="birthYear"]', '1957')
                page.fill('#modal input[name="admissionId"]', '26999888')
                page.click('.surg-approach-btn[data-approach="mo"]')
                page.fill('#modal input[name="diagnosis"]', 'Hồi tràng ra da / K trực tràng')
                page.fill('#modal input[name="method"]', 'Cắt đoạn ruột non, lập lại lưu thông')
                page.wait_for_selector('#surg-std-dvkt-suggestions .surg-std-sugg-btn', state='visible', timeout=5000)
                page.locator('#surg-std-dvkt-suggestions .surg-std-sugg-btn').first.click()
                page.wait_for_selector('#surg-std-dvkt-selected-card', state='visible', timeout=5000)
                page.evaluate("""() => {
                    const sel = document.querySelector('#modal form select[name="mainSurgeon"]');
                    if (sel) { sel.value = '4'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
                }""")

                # 1) Server rejects with 409 -> modal MUST STAY OPEN, no fake success toast, inputs preserved, submit enabled
                page.click('#surg-submit-primary-btn')
                page.wait_for_timeout(700)

                self.assertTrue(page.evaluate("() => document.getElementById('modal-overlay')?.classList.contains('active')"))
                self.assertEqual(page.input_value('#modal input[name="patientName"]'), 'BN TEST E2E SAVE ACK')
                self.assertEqual(page.input_value('#modal input[name="admissionId"]'), '26999888')
                self.assertFalse(page.locator('#surg-submit-primary-btn').is_disabled())
                toast_txt = page.inner_text('#toast-container') if page.locator('#toast-container').count() else ''
                self.assertNotIn('Đã thêm ca mổ', toast_txt)

                # 2) Allow server PUT -> retry clicking Save -> modal closes, success toast appears, record persists across reload
                block_state["reject"] = False
                page.click('#surg-submit-primary-btn')
                page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')", timeout=8000)
                toast_ok = page.inner_text('#toast-container')
                self.assertIn('Đã thêm ca mổ', toast_ok)

                page.reload(wait_until="load")
                page.wait_for_function(
                    "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)",
                    timeout=10000,
                )
                persisted = page.evaluate("() => (Store._data.surgeries || []).some(s => String(s.admissionId) === '26999888')")
                self.assertTrue(persisted)
                self.assertEqual(page_errs, [])
            finally:
                ctx.close()
        finally:
            srv.shutdown()
            srv_thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
