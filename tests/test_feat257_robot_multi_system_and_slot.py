#!/usr/bin/env python3
"""
Automated API + Migration + Playwright E2E tests for FEAT-257:
Multi-Robot Systems (H1, H2, D), Da Vinci 17-Case Quota & Retirement,
and Weekly Surgery Schedule Display + 2-Way Sync.
Runs on Chromium & WebKit (Light & Dark #0C1022, Desktop 1440px & Mobile 360px).
Strict Zero-PHI: synthetic test patient names only.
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
ARTIFACT_SCRATCH = pathlib.Path(
    "/Users/khuonganvu/.gemini/antigravity/brain/6d9b695e-5d81-4b39-9a0f-bbf442e40c96/scratch"
)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _iso_offset(days_delta: int) -> str:
    return (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days_delta)).isoformat()


class TestFeat257RobotMultiSystemAndSlot(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat257_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat257-unit-test-secret-2026-ptdtt"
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
        mig_spec = importlib.util.spec_from_file_location(
            "migrate_robot_systems_2026",
            str(REPO_ROOT / "scripts" / "migrate_robot_systems_2026.py"),
        )
        cls.mig_mod = importlib.util.module_from_spec(mig_spec)
        mig_spec.loader.exec_module(cls.mig_mod)

        src_db_path = REPO_ROOT / "data" / "db.json"
        if src_db_path.is_file():
            cls.src_db = json.loads(src_db_path.read_text(encoding="utf-8"))
        else:
            cls.src_db = {
                "staff": [
                    {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                    {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                    {"id": 4, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 5, "name": "Bùi Hồng Minh Hậu", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 6, "name": "Võ Chí Nguyện", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                ],
                "departedStaff": [],
                "rooms": [],
                "externalDoctors": [],
            }

        cls.pw_hash = cls.sf._hash_password("Feat257Robot!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612011430"

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }
        ARTIFACT_SCRATCH.mkdir(parents=True, exist_ok=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for b in cls.browsers.values():
            try:
                b.close()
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
            "nextIds": {"staff": 100, "surgeries": 1001, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "surgeriesTrash": 1, "notifications": 1, "robotCases": 1, "robotConfig": 1},
        }
        db_file = data_dir / "db.json"
        db_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        users = {
            "nphuu": {
                "passwordHash": self.pw_hash, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII",
                "role": "BS Trưởng khoa", "staffId": 1, "isAdmin": True, "isSuperAdmin": False,
                "mustChangePassword": False, "disabled": False, "sessionEpoch": 1,
            },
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

    def _create_robot_case(self, client, *, patient: str, s_date: str, robot_system: str, slot: str, surgeon_id: int = 1, user: str = "vcnguyen"):
        return client.post(
            "/api/robot/cases",
            headers=self._headers(user),
            json={
                "action": "create_case",
                "patientName": patient,
                "birthYear": 1966,
                "wardRoom": "B708",
                "labsReadyConfirmed": True,
                "diagnosis": "U ác trực tràng giữa cT3N1M0",
                "robotProcedure": "Phẫu thuật Robot cắt trước thấp (LAR)",
                "surgeryDate": s_date,
                "robotSystem": robot_system,
                "caseSlot": slot,
                "mainSurgeonId": surgeon_id,
            },
        )

    def test_tc01_parallel_hinotori_and_davinci_and_cross_machine_surgeon_conflict(self):
        _, db_file, client = self._new_env()
        self._extend_davinci_retire_for_test(db_file)
        target_day = _iso_offset(3)
        if target_day < "2026-12-01":
            target_day = "2026-12-10"

        # 2 parallel Hinotori (H1/H2 normalized -> H) + 1 Da Vinci on SAME day & SAME Ca 1 with 3 different surgeons -> ALL 201!
        r_h1 = self._create_robot_case(client, patient="BN TONG HOP MOT", s_date=target_day, robot_system="H1", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r_h1.status_code, 201, r_h1.get_data(as_text=True))
        self.assertEqual(r_h1.get_json()["case"]["robotSystem"], "H")

        r_h2 = self._create_robot_case(client, patient="BN TONG HOP HAI", s_date=target_day, robot_system="H2", slot="Ca 1", surgeon_id=2)
        self.assertEqual(r_h2.status_code, 201, r_h2.get_data(as_text=True))
        self.assertEqual(r_h2.get_json()["case"]["robotSystem"], "H")

        r_d = self._create_robot_case(client, patient="BN TONG HOP BA", s_date=target_day, robot_system="D", slot="Ca 1", surgeon_id=5)
        self.assertEqual(r_d.status_code, 201, r_d.get_data(as_text=True))
        self.assertEqual(r_d.get_json()["case"]["robotSystem"], "D")

        # 3rd Hinotori in same Ca 1 (exceeds 2/2 parallel slots) -> 409 SCHEDULE_SLOT_CONFLICT
        r_same_sys = self._create_robot_case(client, patient="BN TRUNG MAY MOT", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=4)
        self.assertEqual(r_same_sys.status_code, 409)
        self.assertEqual(r_same_sys.get_json()["code"], "SCHEDULE_SLOT_CONFLICT")
        self.assertTrue(any(c.get("conflictType") == "ROBOT_ROOM_OR_SYSTEM_SLOT_CONFLICT" for c in r_same_sys.get_json()["conflicts"]))

        # Same Ca 2 SAME surgeonId=1 across Hinotori parallel -> 201 ALLOWED with soft warning ROBOT_SURGEON_SLOT_CONFLICT
        r_h1_c2 = self._create_robot_case(client, patient="BN MAY H CA HAI", s_date=target_day, robot_system="H", slot="Ca 2", surgeon_id=1)
        self.assertEqual(r_h1_c2.status_code, 201)
        r_h2_c2_same_doc = self._create_robot_case(client, patient="BN TRUNG PTV XUYEN MAY", s_date=target_day, robot_system="H", slot="Ca 2", surgeon_id=1)
        self.assertEqual(r_h2_c2_same_doc.status_code, 201, r_h2_c2_same_doc.get_data(as_text=True))
        self.assertTrue(any(w.get("conflictType") == "ROBOT_SURGEON_SLOT_CONFLICT" for w in (r_h2_c2_same_doc.get_json().get("warnings") or [])))

    def test_tc02_hinotori_soft_warning_and_capacity_4_to_6(self):
        _, db_file, client = self._new_env()
        self._extend_davinci_retire_for_test(db_file)
        db = json.loads(db_file.read_text(encoding="utf-8"))
        db.setdefault("robotConfig", {})["hinotoriFull6EffectiveFrom"] = _iso_offset(31)
        db_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")
        target_day = _iso_offset(4)

        r1 = self._create_robot_case(client, patient="BN H CA MOT A", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=1)
        r2 = self._create_robot_case(client, patient="BN H CA MOT B", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=2)
        r3 = self._create_robot_case(client, patient="BN H CA HAI A", s_date=target_day, robot_system="H", slot="Ca 2", surgeon_id=4)
        r4 = self._create_robot_case(client, patient="BN H CA HAI B", s_date=target_day, robot_system="H", slot="Ca 2", surgeon_id=5)
        for rx in (r1, r2, r3, r4):
            self.assertEqual(rx.status_code, 201, rx.get_data(as_text=True))

        # 5th & 6th cases (Ca 3) on H succeed with soft warning HINOTORI_OVER_STANDARD_SLOTS
        r5 = self._create_robot_case(client, patient="BN H CA BA A", s_date=target_day, robot_system="H", slot="Ca 3", surgeon_id=1)
        self.assertEqual(r5.status_code, 201, r5.get_data(as_text=True))
        warns = r5.get_json().get("warnings") or []
        self.assertTrue(any(w.get("conflictType") == "HINOTORI_OVER_STANDARD_SLOTS" for w in warns))

        r6 = self._create_robot_case(client, patient="BN H CA BA B", s_date=target_day, robot_system="H", slot="Ca 3", surgeon_id=2)
        self.assertEqual(r6.status_code, 201, r6.get_data(as_text=True))

        # 7th case on H -> 409 ROBOT_DAILY_CAPACITY_EXCEEDED
        r7 = self._create_robot_case(client, patient="BN H VUOT 6 CA", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=6)
        self.assertEqual(r7.status_code, 409)
        self.assertEqual(r7.get_json()["code"], "ROBOT_DAILY_CAPACITY_EXCEEDED")

        # Da Vinci on the same day is STILL empty and accepts Ca 1 -> 201 (with another surgeon)
        r_d = self._create_robot_case(client, patient="BN D DOC LAP", s_date=target_day, robot_system="D", slot="Ca 1", surgeon_id=6)
        self.assertEqual(r_d.status_code, 201)

    def _extend_davinci_retire_for_test(self, db_file: pathlib.Path, days: int = 30) -> None:
        db = json.loads(db_file.read_text(encoding="utf-8"))
        db.setdefault("robotConfig", {}).setdefault("davinciQuota", {})["autoRetireAfter"] = _iso_offset(days)
        db_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")

    def test_tc03_davinci_17_quota_auto_decrement_restore_and_retirement(self):
        _, db_file, client = self._new_env()
        self._extend_davinci_retire_for_test(db_file)
        target_day = _iso_offset(5)
        if target_day < "2026-12-01":
            target_day = "2026-12-12"

        boot0 = client.get("/api/robot/bootstrap", headers=self._headers("vcnguyen")).get_json()
        self.assertEqual(boot0["davinciSummary"]["initialHospitalLimit"], 17)
        self.assertEqual(boot0["davinciSummary"]["remainingHospitalSlots"], 17)
        self.assertTrue(boot0["davinciSummary"]["isAvailable"])

        # Schedule a D case >= 2026-12-01 -> remainingHospitalSlots decrements 17 -> 16
        r_d = self._create_robot_case(client, patient="BN DAVINCI QUOTA MOT", s_date=target_day, robot_system="D", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r_d.status_code, 201, r_d.get_data(as_text=True))
        d_json = r_d.get_json()
        d_code = d_json["case"]["robotCaseCode"]
        d_rev = d_json["case"]["caseRevision"]
        self.assertEqual(d_json["davinciSummary"]["remainingHospitalSlots"], 16)
        self.assertEqual(d_json["davinciSummary"]["deptCasesUsed"], 1)

        # Postpone before surgery -> restores remainingHospitalSlots 16 -> 17
        r_pp = client.patch(
            f"/api/robot/cases/{d_code}",
            headers=self._headers("vcnguyen"),
            json={"action": "postpone", "expectedRevision": d_rev, "postponeReasonCode": "benh_nhan_xin_hoan"},
        )
        self.assertEqual(r_pp.status_code, 200, r_pp.get_data(as_text=True))
        self.assertEqual(r_pp.get_json()["davinciSummary"]["remainingHospitalSlots"], 17)
        self.assertEqual(r_pp.get_json()["davinciSummary"]["deptCasesUsed"], 0)

        # Create another D case (17 -> 16) BEFORE retiring Da Vinci
        r_d2 = self._create_robot_case(client, patient="BN DAVINCI CU CONG", s_date=target_day, robot_system="D", slot="Ca 2", surgeon_id=2)
        self.assertEqual(r_d2.status_code, 201)
        d2_code = r_d2.get_json()["case"]["robotCaseCode"]
        d2_rev = r_d2.get_json()["case"]["caseRevision"]

        # Coordinator blocked from BCN-only fields (403 ROBOT_CONFIG_FORBIDDEN)
        r_cfg_forbid = client.put(
            "/api/robot/config",
            headers=self._headers("vcnguyen"),
            json={"coordinators": ["vcnguyen"], "davinciQuota": {"retired": True}},
        )
        self.assertEqual(r_cfg_forbid.status_code, 403)
        self.assertEqual(r_cfg_forbid.get_json()["code"], "ROBOT_CONFIG_FORBIDDEN")

        # Coordinator CAN retire Da Vinci -> 200
        boot1 = client.get("/api/robot/bootstrap", headers=self._headers("vcnguyen")).get_json()
        r_cfg_ok = client.put(
            "/api/robot/config",
            headers=self._headers("vcnguyen"),
            json={
                "expectedConfigRevision": boot1["configRevision"],
                "davinciQuota": {"remainingHospitalSlots": 0, "retired": True, "retiredNote": "Hết dụng cụ Da Vinci từ 12/2026"},
            },
        )
        self.assertEqual(r_cfg_ok.status_code, 200, r_cfg_ok.get_data(as_text=True))
        self.assertFalse(r_cfg_ok.get_json()["davinciSummary"]["isAvailable"])

        # New D booking blocked -> 422 DAVINCI_RETIRED_OR_EXHAUSTED
        r_block_d = self._create_robot_case(client, patient="BN DAVINCI BI KHOA", s_date=target_day, robot_system="D", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r_block_d.status_code, 422)
        self.assertEqual(r_block_d.get_json()["code"], "DAVINCI_RETIRED_OR_EXHAUSTED")

        # New H1 booking STILL succeeds -> 201
        r_ok_h1 = self._create_robot_case(client, patient="BN HINOTORI SAU KHI KHOA D", s_date=target_day, robot_system="H1", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r_ok_h1.status_code, 201)

        # Editing existing D case (d2_code) stays allowed -> 200
        r_edit_d2 = client.patch(
            f"/api/robot/cases/{d2_code}",
            headers=self._headers("vcnguyen"),
            json={"action": "edit_schedule", "expectedRevision": d2_rev, "surgeryDate": _iso_offset(6), "robotSystem": "D", "caseSlot": "Ca 1"},
        )
        self.assertEqual(r_edit_d2.status_code, 200, r_edit_d2.get_data(as_text=True))

    def test_tc04_weekly_surgery_2way_sync_and_direct_robot_entry(self):
        _, db_file, client = self._new_env()
        self._extend_davinci_retire_for_test(db_file)
        target_day = _iso_offset(7)
        if target_day < "2026-12-01":
            target_day = "2026-12-15"

        r_h2 = self._create_robot_case(client, patient="BN DONG BO H2", s_date=target_day, robot_system="H2", slot="Ca 2", surgeon_id=2)
        self.assertEqual(r_h2.status_code, 201)
        sid = r_h2.get_json()["case"]["canonicalSurgeryId"]

        data_resp = client.get("/api/data", headers=self._headers("vkan")).get_json()
        s_rec = next(x for x in data_resp["surgeries"] if x["id"] == sid)
        self.assertEqual(s_rec["robotSystem"], "H")
        self.assertEqual(s_rec["robotCaseSlot"], "Ca 2")
        self.assertEqual(s_rec["robotSyncMeta"]["robotSystem"], "H")

        # Direct unlinked Weekly Schedule Robot entry saves robotSystem + robotCaseSlot & consumes Da Vinci quota
        direct_id = 992571
        new_items = list(data_resp["surgeries"]) + [{
            "id": direct_id,
            "patientName": "BN NHAP TRUC TIEP ROBOT D",
            "birthYear": 1971,
            "admissionId": "26992571",
            "surgeryType": "robot",
            "approachType": "robot",
            "robotSystem": "D",
            "robotCaseSlot": "Ca 1",
            "date": target_day,
            "duration": 180,
            "mainSurgeon": 1,
            "diagnosis": "Ung thư đại tràng Sigma cT3N0M0",
            "method": "Phẫu thuật Robot cắt đoạn đại tràng Sigma",
            "isFirstCase": True,
        }]
        r_put = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={"items": new_items, "baseRevision": data_resp["_revisions"]["surgeries"], "baseItems": data_resp["surgeries"]},
        )
        self.assertEqual(r_put.status_code, 200, r_put.get_data(as_text=True))

        cat_resp = client.get("/api/surgery/procedure-catalog", headers=self._headers("vkan")).get_json()
        self.assertEqual(cat_resp["davinciSummary"]["remainingHospitalSlots"], 16)
        self.assertEqual(cat_resp["davinciSummary"]["deptCasesUsed"], 1)

        # Retire Da Vinci -> new direct Weekly Schedule D entry MUST return 422 DAVINCI_RETIRED_OR_EXHAUSTED
        boot = client.get("/api/robot/bootstrap", headers=self._headers("vkan")).get_json()
        client.put(
            "/api/robot/config",
            headers=self._headers("vkan"),
            json={"expectedConfigRevision": boot["configRevision"], "davinciQuota": {"retired": True, "remainingHospitalSlots": 0}},
        )
        data_now = client.get("/api/data", headers=self._headers("vkan")).get_json()
        fail_items = list(data_now["surgeries"]) + [{
            "id": 992572,
            "patientName": "BN TRUC TIEP D BI CHAN",
            "birthYear": 1970,
            "admissionId": "26992572",
            "surgeryType": "robot",
            "approachType": "robot",
            "robotSystem": "D",
            "robotCaseSlot": "Ca 2",
            "date": target_day,
            "duration": 180,
            "mainSurgeon": 2,
            "diagnosis": "Ung thư trực tràng",
            "method": "Phẫu thuật Robot cắt trước thấp (LAR)",
        }]
        r_put_fail = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={"items": fail_items, "baseRevision": data_now["_revisions"]["surgeries"], "baseItems": data_now["surgeries"]},
        )
        self.assertEqual(r_put_fail.status_code, 422)
        self.assertEqual(r_put_fail.get_json()["code"], "DAVINCI_RETIRED_OR_EXHAUSTED")

    def test_tc05_migration_script_idempotent_backup_and_cutoff(self):
        with tempfile.TemporaryDirectory(prefix="ptdtt_mig_257_") as td:
            td_path = pathlib.Path(td)
            db_file = td_path / "db.json"
            bak_dir = td_path / "backups"
            sample_db = {
                "robotConfig": {"coordinators": ["vcnguyen", "lvhoan"], "sharedSingleRobotSystem": True, "robotConfigSchemaVersion": 2},
                "surgeries": [
                    {"id": 1, "date": "2026-11-28", "approachType": "robot", "surgeryType": "robot", "patientName": "BN CU MOT", "robotSyncMeta": {"caseSlot": "Ca 1"}},
                    {"id": 2, "date": "2026-12-01", "approachType": "robot", "surgeryType": "robot", "patientName": "BN MOI MOT", "robotSyncMeta": {"caseSlot": "Ca 1"}},
                    {"id": 3, "date": "2026-11-25", "approachType": "noisoi", "surgeryType": "chuongtrinh", "patientName": "BN NOI SOI"},
                ],
                "robotCases": [
                    {"robotCaseCode": "RB-1", "status": "da_mo", "surgeryDate": "2026-11-28", "caseSlot": "Ca 1"},
                    {"robotCaseCode": "RB-2", "status": "da_xep_robot", "surgeryDate": "2026-12-02", "caseSlot": "Ca 1"},
                    {"robotCaseCode": "RB-3", "status": "da_xep_noisoi", "surgeryDate": "2026-11-29", "caseSlot": ""},
                ],
                "_revisions": {"surgeries": 5, "robotCases": 3, "robotConfig": 2},
            }
            db_file.write_text(json.dumps(sample_db, ensure_ascii=False, indent=2), encoding="utf-8")

            self.assertEqual(self.mig_mod.run_cli(["--db", str(db_file), "--dry-run"]), 0)
            after_dry = json.loads(db_file.read_text(encoding="utf-8"))
            self.assertTrue(after_dry["robotConfig"]["sharedSingleRobotSystem"])
            self.assertNotIn("robotSystem", after_dry["surgeries"][0])

            self.assertEqual(self.mig_mod.run_cli(["--db", str(db_file), "--apply", "--backup-dir", str(bak_dir)]), 0)
            after_apply = json.loads(db_file.read_text(encoding="utf-8"))
            self.assertFalse(after_apply["robotConfig"]["sharedSingleRobotSystem"])
            self.assertEqual(after_apply["robotConfig"]["robotConfigSchemaVersion"], 3)
            self.assertEqual(after_apply["robotConfig"]["davinciQuota"]["initialHospitalLimit"], 17)
            self.assertEqual(after_apply["surgeries"][0]["robotSystem"], "D")
            self.assertEqual(after_apply["surgeries"][0]["robotSyncMeta"]["robotSystem"], "D")
            self.assertEqual(after_apply["surgeries"][1].get("robotSystem", ""), "")
            self.assertEqual(after_apply["surgeries"][2].get("robotSystem", ""), "")
            self.assertEqual(after_apply["robotCases"][0]["robotSystem"], "D")
            self.assertEqual(after_apply["robotCases"][1].get("robotSystem", ""), "")
            self.assertEqual(after_apply["robotCases"][2].get("robotSystem", ""), "")

            bak_files = list(bak_dir.glob("db_pre_feat257_*.json"))
            sha_files = list(bak_dir.glob("db_pre_feat257_*.json.sha256"))
            self.assertEqual(len(bak_files), 1)
            self.assertEqual(len(sha_files), 1)

            # Second dry-run must report total_changed == 0
            mutated_counts = self.mig_mod.migrate_db_dict(after_apply)
            self.assertEqual(mutated_counts["total_changed"], 0)

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_tc06_playwright_chromium_and_webkit_e2e_and_screenshots(self):
        _, db_file, client = self._new_env()
        self._extend_davinci_retire_for_test(db_file)
        db = json.loads(db_file.read_text(encoding="utf-8"))
        db.setdefault("robotConfig", {})["hinotoriFull6EffectiveFrom"] = _iso_offset(31)
        db_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")
        target_day = _iso_offset(2)
        if target_day < "2026-12-01":
            target_day = "2026-12-05"

        r_h1 = self._create_robot_case(client, patient="BN GIA LAP H1 MOT", s_date=target_day, robot_system="H1", slot="Ca 1", surgeon_id=1)
        r_h2 = self._create_robot_case(client, patient="BN GIA LAP H2 HAI", s_date=target_day, robot_system="H2", slot="Ca 2", surgeon_id=2)
        r_d = self._create_robot_case(client, patient="BN GIA LAP DAVINCI BA", s_date=target_day, robot_system="D", slot="Ca 1", surgeon_id=5)
        self.assertEqual(r_h1.status_code, 201)
        self.assertEqual(r_h2.status_code, 201)
        self.assertEqual(r_d.status_code, 201)
        h1_sid = r_h1.get_json()["case"]["canonicalSurgeryId"]
        h1_code = r_h1.get_json()["case"]["robotCaseCode"]

        port = _find_free_port()
        srv = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
        srv_thread.start()
        base_url = f"http://127.0.0.1:{port}"

        try:
            def _open_page(browser_name: str, w: int, h: int, username: str):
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
                    "mustChangePassword": False,
                }
                ctx = self.browsers[browser_name].new_context(
                    viewport={"width": w, "height": h},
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
                    localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');
                    localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
                    localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                    localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed:' + {json.dumps(username)}, '1');
                    localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed', '1');
                    localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed:' + {json.dumps(username)}, '1');
                    """
                )
                pg = ctx.new_page()
                pg.goto(base_url + "/", wait_until="load")
                pg.wait_for_function(
                    "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('nav-robot-schedule'))",
                    timeout=10000,
                )
                return ctx, pg

            # 1) Chromium Desktop 1440x900 as Coordinator (vcnguyen)
            ctx_desk, page = _open_page("chromium", 1440, 900, "vcnguyen")
            try:
                # Open Robot Schedule tab -> Week subtab -> check Da Vinci banner + system filter + badges
                page.click("#nav-robot-schedule")
                page.wait_for_selector("#robot-schedule-page #rbt-davinci-banner", timeout=8000)
                banner_txt = page.inner_text("#rbt-davinci-banner")
                self.assertIn("16/17", banner_txt)

                page.click('.rbt-subtab[data-rbt-subtab="week"]')
                page.wait_for_selector("#rbt-week-system-filter", timeout=5000)
                # Ensure target_day is visible by setting week start to Monday of target_day if needed
                page.evaluate(f"""() => {{
                    const d = new Date({json.dumps(target_day + 'T12:00:00')});
                    const dow = d.getDay();
                    d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow));
                    const mIso = d.toISOString().slice(0, 10);
                    RobotSchedulePage._weekStartIso = mIso;
                    RobotSchedulePage._rerenderPage();
                }}""")
                page.wait_for_timeout(150)

                week_txt = page.inner_text("#robot-schedule-page")
                self.assertIn("Hinotori · Ca 1", week_txt)
                self.assertIn("Hinotori · Ca 2", week_txt)
                self.assertIn("Da Vinci · Ca 1", week_txt)

                # Verify A5 sheet HTML contains system & slot
                a5_html = page.evaluate(f"() => {{ RobotSchedulePage._printState.scope = 'single'; RobotSchedulePage._printState.caseCode = {json.dumps(h1_code)}; return RobotSchedulePage._buildA5SheetHtml(); }}")
                self.assertIn("Hinotori", a5_html)
                self.assertIn("Ca 1", a5_html)

                # Filter to D -> Hinotori cards hidden, Da Vinci card shown
                page.select_option("#rbt-week-system-filter", "D")
                page.wait_for_timeout(100)
                filtered_txt = page.inner_text("#robot-schedule-page .rbt-week-grid")
                self.assertIn("Da Vinci · Ca 1", filtered_txt)
                self.assertNotIn("BN GIA LAP H1 MOT", filtered_txt)
                page.select_option("#rbt-week-system-filter", "all")

                # Open direct create modal -> pick H + Ca 3 -> see Hinotori soft warning -> capture screenshot 1
                page.evaluate("() => RobotSchedulePage.openCreateModal('create_case')")
                page.wait_for_selector("#rbt-sys-picker-wrap", timeout=5000)
                page.click('[data-rbt-pick-system="H"]')
                page.click('[data-rbt-pick-slot="Ca 3"]')
                page.wait_for_timeout(120)
                self.assertTrue(page.is_visible("#rbt-hinotori-soft-warn"))
                page.screenshot(path=str(ARTIFACT_SCRATCH / "feat257_robot_multi_system.png"))
                page.evaluate("() => Modal.close(true)")
                page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')")

                # Switch to Weekly Surgery Schedule tab -> verify Desktop badges + Dark #0C1022 + screenshot 2
                page.evaluate(f"""() => {{
                    const mIso = SurgeryPage._getMondayOfWeek({json.dumps(target_day)});
                    SurgeryPage.currentWeekStart = new Date(mIso + 'T00:00:00');
                    App.navigate('surgery');
                }}""")
                page.wait_for_selector(".surgery-week-grid", timeout=8000)
                page.wait_for_timeout(200)
                surg_grid_txt = page.inner_text(".surgery-week-grid")
                self.assertIn("Hinotori · Ca 1", surg_grid_txt)
                self.assertIn("Hinotori · Ca 2", surg_grid_txt)
                self.assertIn("Da Vinci · Ca 1", surg_grid_txt)

                # Capture Dark Mode Weekly Schedule screenshot (Zero PHI)
                page.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
                page.wait_for_timeout(120)
                page.screenshot(path=str(ARTIFACT_SCRATCH / "feat257_weekly_schedule_badges.png"))
                page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")

                # Open Detail modal -> check Hệ thống & Ca Robot row
                page.evaluate(f"() => SurgeryPage.viewDetail({h1_sid})")
                page.wait_for_selector(".surgery-detail", timeout=5000)
                det_txt = page.inner_text("#modal .surgery-detail")
                self.assertIn("Hinotori · Ca 1", det_txt)
                page.evaluate("() => Modal.close(true)")
                page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')")

                # Open New Surgery Form -> select approach Robot -> check inline #surg-robot-slot-group -> capture screenshot 3
                page.evaluate(f"() => SurgeryPage.openForm(null, {json.dumps(target_day)})")
                page.wait_for_selector('.surg-approach-btn[data-approach="robot"]', timeout=5000)
                page.click('.surg-approach-btn[data-approach="robot"]')
                page.wait_for_selector("#surg-robot-slot-group:not([hidden])", timeout=3000)
                page.click('#surg-robot-slot-group [data-surg-robot-sys="H"]')
                page.click('#surg-robot-slot-group [data-surg-robot-slot="Ca 3"]')
                page.wait_for_timeout(120)
                self.assertTrue(page.is_visible("#surg-robot-hinotori-warn"))
                page.screenshot(path=str(ARTIFACT_SCRATCH / "feat257_surgery_form_and_detail.png"))
                page.evaluate("() => Modal.close(true)")
                page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')")

                # Verify Coordinator Config Tab can retire Da Vinci, after which D button becomes disabled!
                page.evaluate("() => App.navigate('robot-schedule')")
                page.wait_for_selector('.rbt-subtab[data-rbt-subtab="config"]', timeout=5000)
                page.click('.rbt-subtab[data-rbt-subtab="config"]')
                page.wait_for_selector("#rbt-cfg-dq-retired", timeout=5000)
                # Non-BCN coordinator does NOT see BCN-only staff config inputs
                self.assertEqual(page.locator("#rbt-cfg-scheduler").count(), 0)
                page.check("#rbt-cfg-dq-retired")
                page.fill("#rbt-cfg-dq-rem", "0")
                page.click('[data-rbt-action="save_config"]')
                page.wait_for_timeout(500)
                self.assertIn("ngưng hoạt động", page.inner_text("#rbt-davinci-banner").lower())

                page.evaluate("() => RobotSchedulePage.openCreateModal('create_case')")
                page.wait_for_selector('#rbt-sys-picker-wrap [data-rbt-pick-system="D"]', timeout=5000)
                self.assertTrue(page.locator('#rbt-sys-picker-wrap [data-rbt-pick-system="D"]').is_disabled())
                page.evaluate("() => Modal.close(true)")
                page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')")
            finally:
                ctx_desk.close()

            # 2) WebKit Mobile 360x800 Light & Dark #0C1022 zero-overflow check
            ctx_mob, mpage = _open_page("webkit", 360, 800, "vkan")
            try:
                mpage.evaluate(f"""() => {{
                    const mIso = SurgeryPage._getMondayOfWeek({json.dumps(target_day)});
                    SurgeryPage.currentWeekStart = new Date(mIso + 'T00:00:00');
                    SurgeryPage._selectedDayStr = {json.dumps(target_day)};
                    App.navigate('surgery');
                }}""")
                mpage.wait_for_selector(".surgery-mobile-day-view .surg-mobile-full-card", timeout=8000)
                mpage.wait_for_timeout(200)
                mob_txt = mpage.inner_text(".surgery-mobile-day-view")
                self.assertIn("H · Ca 1", mob_txt)
                for dark in (False, True):
                    mpage.evaluate(f"() => document.documentElement.setAttribute('data-theme', '{'dark' if dark else 'light'}')")
                    ov = mpage.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                    self.assertLessEqual(ov, 0, f"Mobile surgery overflow dark={dark}: {ov}")

                # Check Daily JPEG export HTML includes Hinotori · Ca 1 & NO '!' warning badge
                exp_html = mpage.evaluate(f"""() => {{
                    window.__origCreateEl = window.__origCreateEl || document.createElement.bind(document);
                    SurgeryPage._exportImageForDate(new Date({json.dumps(target_day + 'T00:00:00')}));
                    return document.getElementById('surgery-export-target')?.innerHTML || '';
                }}""")
                self.assertIn("Hinotori · Ca 1", exp_html)
                self.assertNotIn("surg-overcol-badge", exp_html)
            finally:
                ctx_mob.close()
        finally:
            srv.shutdown()
            srv_thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
