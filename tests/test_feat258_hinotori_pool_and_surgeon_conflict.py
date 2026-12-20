#!/usr/bin/env python3
"""
Automated Unit + Integration + Playwright E2E tests for FEAT-258:
- Consolidate H1/H2 -> Hinotori (H) vs Da Vinci (D)
- Hinotori 2 parallel slots per Ca (4 standard -> 6 expanded, configurable by Coordinator & BCN)
- Hard-block cross-system (H <-> D) and parallel (H <-> H) main surgeon slot conflicts
  both in Robot Coordination Tab AND Weekly Surgery Schedule PUT /api/data/surgeries (no override)
- Downgrade Ca 1 Robot vs non-robot isFirstCase overlap to soft warning only
- Chromium & WebKit Playwright E2E (Light & Dark #0C1022, Desktop & Mobile 360px), Zero-PHI.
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


class TestFeat258HinotoriPoolAndSurgeonConflict(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat258_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat258-unit-test-secret-2026-ptdtt"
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
            "migrate_hinotori_pool_2026",
            str(REPO_ROOT / "scripts" / "migrate_hinotori_pool_2026.py"),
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

        cls.pw_hash = cls.sf._hash_password("Feat258Robot!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612011745"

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
            "nextIds": {"staff": 100, "surgeries": 2001, "notifications": 1},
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

    def _create_robot_case(self, client, *, patient: str, s_date: str, robot_system: str, slot: str, surgeon_id: int = 1, user: str = "vcnguyen", extra: dict = None):
        body = {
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
        }
        if extra:
            body.update(extra)
        return client.post("/api/robot/cases", headers=self._headers(user), json=body)

    def test_01_normalize_h1_h2_aliases_and_idempotent_migration(self):
        self.assertEqual(self.eng.normalize_robot_system("H1"), "H")
        self.assertEqual(self.eng.normalize_robot_system("h2"), "H")
        self.assertEqual(self.eng.normalize_robot_system("Hinotori 1"), "H")
        self.assertEqual(self.eng.normalize_robot_system("Da Vinci"), "D")

        _, _, client = self._new_env()
        target_day = _iso_offset(2)
        r1 = self._create_robot_case(client, patient="BN ALIAS H1", s_date=target_day, robot_system="H1", slot="Ca 1", surgeon_id=1)
        r2 = self._create_robot_case(client, patient="BN ALIAS H2", s_date=target_day, robot_system="H2", slot="Ca 2", surgeon_id=2)
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r2.status_code, 201)
        self.assertEqual(r1.get_json()["case"]["robotSystem"], "H")
        self.assertEqual(r2.get_json()["case"]["robotSystem"], "H")

        with tempfile.TemporaryDirectory(prefix="ptdtt_mig_258_") as td:
            td_path = pathlib.Path(td)
            db_file = td_path / "db.json"
            bak_dir = td_path / "backups"
            sample_db = {
                "robotConfig": {
                    "coordinators": ["vcnguyen", "lvhoan"],
                    "robotConfigSchemaVersion": 3,
                    "robotSystems": {
                        "H1": {"code": "H1", "label": "Hinotori 1"},
                        "H2": {"code": "H2", "label": "Hinotori 2"},
                        "D": {"code": "D", "label": "Da Vinci"},
                    },
                    "davinciQuota": copy.deepcopy(self.eng.DEFAULT_DAVINCI_QUOTA),
                },
                "robotCases": [
                    {"robotCaseCode": "RB-1", "status": "da_xep_robot", "robotSystem": "H1", "surgeryDate": "2026-12-03"},
                    {"robotCaseCode": "RB-2", "status": "da_xep_robot", "robotSystem": "H2", "surgeryDate": "2026-12-03"},
                    {"robotCaseCode": "RB-3", "status": "da_xep_robot", "robotSystem": "D", "surgeryDate": "2026-12-03"},
                ],
                "surgeries": [
                    {"id": 10, "robotSystem": "H1", "robotSyncMeta": {"robotSystem": "H1"}},
                    {"id": 11, "robotSystem": "D", "robotSyncMeta": {"robotSystem": "D"}},
                ],
                "surgeriesTrash": [{"id": 12, "robotSystem": "H2", "robotSyncMeta": {"robotSystem": "H2"}}],
                "surgeriesArchivedInactive": [],
                "_revisions": {"robotConfig": 1, "robotCases": 1, "surgeries": 1},
            }
            db_file.write_text(json.dumps(sample_db, ensure_ascii=False, indent=2), encoding="utf-8")

            self.assertEqual(self.mig_mod.run_cli(["--db", str(db_file), "--dry-run"]), 0)
            after_dry = json.loads(db_file.read_text(encoding="utf-8"))
            self.assertEqual(after_dry["robotCases"][0]["robotSystem"], "H1")

            self.assertEqual(self.mig_mod.run_cli(["--db", str(db_file), "--apply", "--backup-dir", str(bak_dir)]), 0)
            after_apply = json.loads(db_file.read_text(encoding="utf-8"))
            self.assertEqual(set(after_apply["robotConfig"]["robotSystems"].keys()), {"H", "D"})
            self.assertEqual(after_apply["robotConfig"]["robotConfigSchemaVersion"], 4)
            self.assertEqual(after_apply["robotConfig"]["robotSystems"]["H"]["slotsPerCaseSlot"], 2)
            self.assertEqual(after_apply["robotConfig"]["robotSystems"]["H"]["standardDailySlots"], 4)
            self.assertEqual(after_apply["robotConfig"]["robotSystems"]["H"]["maxDailySlots"], 6)
            self.assertEqual(after_apply["robotCases"][0]["robotSystem"], "H")
            self.assertEqual(after_apply["robotCases"][1]["robotSystem"], "H")
            self.assertEqual(after_apply["robotCases"][2]["robotSystem"], "D")
            self.assertEqual(after_apply["surgeries"][0]["robotSystem"], "H")
            self.assertEqual(after_apply["surgeries"][0]["robotSyncMeta"]["robotSystem"], "H")
            self.assertEqual(after_apply["surgeriesTrash"][0]["robotSystem"], "H")
            self.assertEqual(len(list(bak_dir.glob("db_pre_feat258_*.json"))), 1)
            self.assertEqual(len(list(bak_dir.glob("db_pre_feat258_*.json.sha256"))), 1)

            second = self.mig_mod.migrate_db_dict(after_apply)
            self.assertEqual(second["total_changed"], 0)

    def test_02_hinotori_parallel_2_slots_per_ca_and_4_to_6_capacity(self):
        _, db_file, client = self._new_env()
        db = json.loads(db_file.read_text(encoding="utf-8"))
        db.setdefault("robotConfig", {})["hinotoriFull6EffectiveFrom"] = _iso_offset(30)
        db_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")
        target_day = _iso_offset(4)

        # Ca 1 accepts 2 different surgeons on H
        c1 = self._create_robot_case(client, patient="BN CA1 MAY A", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=1)
        c2 = self._create_robot_case(client, patient="BN CA1 MAY B", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=2)
        self.assertEqual(c1.status_code, 201)
        self.assertEqual(c2.status_code, 201)

        # 3rd case in Ca 1 blocked (2/2 slots full)
        c3_full = self._create_robot_case(client, patient="BN CA1 THU 3", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=4)
        self.assertEqual(c3_full.status_code, 409)
        self.assertEqual(c3_full.get_json()["code"], "SCHEDULE_SLOT_CONFLICT")

        # Ca 2 accepts 2 different surgeons (3rd & 4th cases -> standardDailySlots=4, NO over-standard warning)
        c3 = self._create_robot_case(client, patient="BN CA2 MAY A", s_date=target_day, robot_system="H", slot="Ca 2", surgeon_id=4)
        c4 = self._create_robot_case(client, patient="BN CA2 MAY B", s_date=target_day, robot_system="H", slot="Ca 2", surgeon_id=5)
        self.assertEqual(c3.status_code, 201)
        self.assertEqual(c4.status_code, 201)
        self.assertFalse(any(w.get("conflictType") == "HINOTORI_OVER_STANDARD_SLOTS" for w in (c4.get_json().get("warnings") or [])))

        # 5th & 6th cases in Ca 3 succeed WITH soft warning HINOTORI_OVER_STANDARD_SLOTS
        c5 = self._create_robot_case(client, patient="BN CA3 THU 5", s_date=target_day, robot_system="H", slot="Ca 3", surgeon_id=1)
        c6 = self._create_robot_case(client, patient="BN CA3 THU 6", s_date=target_day, robot_system="H", slot="Ca 3", surgeon_id=2)
        self.assertEqual(c5.status_code, 201)
        self.assertEqual(c6.status_code, 201)
        self.assertTrue(any(w.get("conflictType") == "HINOTORI_OVER_STANDARD_SLOTS" for w in (c5.get_json().get("warnings") or [])))

        # 7th case on H same day -> hard blocked 409 ROBOT_DAILY_CAPACITY_EXCEEDED
        c7 = self._create_robot_case(client, patient="BN VUOT 6 CA", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=6)
        self.assertEqual(c7.status_code, 409)
        self.assertEqual(c7.get_json()["code"], "ROBOT_DAILY_CAPACITY_EXCEEDED")
        self.assertFalse(c7.get_json().get("canOverrideConflict", True))

    def test_03_config_toggle_hinotori_4_to_6_by_coord_and_bcn(self):
        _, _, client = self._new_env()
        target_day = _iso_offset(5)

        boot0 = client.get("/api/robot/bootstrap", headers=self._headers("vcnguyen")).get_json()
        self.assertEqual(boot0["robotSystems"]["H"]["standardDailySlots"], 4)

        # Regular doctor cannot update config -> 403
        r_forbid = client.put(
            "/api/robot/config",
            headers=self._headers("vnatuan"),
            json={"hinotoriStandardDailySlots": 6},
        )
        self.assertEqual(r_forbid.status_code, 403)

        # Invalid value (5) -> 422
        r_bad = client.put(
            "/api/robot/config",
            headers=self._headers("vcnguyen"),
            json={"expectedConfigRevision": boot0["configRevision"], "hinotoriStandardDailySlots": 5},
        )
        self.assertEqual(r_bad.status_code, 422)
        self.assertEqual(r_bad.get_json()["code"], "INVALID_HINOTORI_CAPACITY")

        # Coordinator switches Hinotori standard capacity 4 -> 6 -> 200
        r_ok = client.put(
            "/api/robot/config",
            headers=self._headers("vcnguyen"),
            json={"expectedConfigRevision": boot0["configRevision"], "hinotoriStandardDailySlots": 6},
        )
        self.assertEqual(r_ok.status_code, 200, r_ok.get_data(as_text=True))
        self.assertEqual(r_ok.get_json()["robotSystems"]["H"]["standardDailySlots"], 6)

        cat = client.get("/api/surgery/procedure-catalog", headers=self._headers("vkan")).get_json()
        self.assertEqual(cat["robotSystems"]["H"]["standardDailySlots"], 6)

        # When expanded to 6, Ca 3 booking no longer triggers HINOTORI_OVER_STANDARD_SLOTS warning
        r_ca3 = self._create_robot_case(client, patient="BN CA3 KHI MO 6", s_date=target_day, robot_system="H", slot="Ca 3", surgeon_id=1)
        self.assertEqual(r_ca3.status_code, 201)
        self.assertFalse(any(w.get("conflictType") == "HINOTORI_OVER_STANDARD_SLOTS" for w in (r_ca3.get_json().get("warnings") or [])))

    def _extend_davinci_retire_for_test(self, db_file: pathlib.Path, days: int = 30) -> None:
        db = json.loads(db_file.read_text(encoding="utf-8"))
        db.setdefault("robotConfig", {}).setdefault("davinciQuota", {})["autoRetireAfter"] = _iso_offset(days)
        db_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")

    def test_04_soft_warn_surgeon_conflict_h_vs_d_and_h_vs_h_and_hard_block_machine_slots(self):
        _, db_file, client = self._new_env()
        self._extend_davinci_retire_for_test(db_file)
        target_day = _iso_offset(6)

        # Case 1: surgeonId=1 on H · Ca 1
        r1 = self._create_robot_case(client, patient="BN PTV MOT H CA1", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r1.status_code, 201)

        # Cross-system same surgeonId=1 on D · Ca 1 -> 201 ALLOWED with Zero-PHI soft warning!
        r_hd = self._create_robot_case(client, patient="BN TRUNG PTV H VA D", s_date=target_day, robot_system="D", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r_hd.status_code, 201, r_hd.get_data(as_text=True))
        hd_warns = [w for w in (r_hd.get_json().get("warnings") or []) if w.get("conflictType") == "ROBOT_SURGEON_SLOT_CONFLICT"]
        self.assertEqual(len(hd_warns), 1)
        for w in hd_warns:
            self.assertNotIn("phone", w)
            self.assertIn("chỉ cảnh báo, vẫn cho phép lưu", w.get("message", ""))

        # Parallel H <-> H same surgeonId=1 on 2nd Hinotori Ca 1 slot -> 201 ALLOWED with Zero-PHI soft warning!
        r_hh = self._create_robot_case(client, patient="BN TRUNG PTV H SONG SONG", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r_hh.status_code, 201, r_hh.get_data(as_text=True))
        hh_warns = [w for w in (r_hh.get_json().get("warnings") or []) if w.get("conflictType") == "ROBOT_SURGEON_SLOT_CONFLICT"]
        self.assertGreaterEqual(len(hh_warns), 1)
        for w in hh_warns:
            self.assertNotIn("phone", w)

        # Machine slot capacity STILL hard-blocked: 3rd H · Ca 1 (2/2 full) and 2nd D · Ca 1 (1/1 full) -> 409!
        r_h_full = self._create_robot_case(client, patient="BN KIN MAY H CA1", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=5)
        self.assertEqual(r_h_full.status_code, 409)
        self.assertEqual(r_h_full.get_json()["code"], "SCHEDULE_SLOT_CONFLICT")

        r_d_full = self._create_robot_case(client, patient="BN KIN MAY D CA1", s_date=target_day, robot_system="D", slot="Ca 1", surgeon_id=2)
        self.assertEqual(r_d_full.status_code, 409)
        self.assertEqual(r_d_full.get_json()["code"], "SCHEDULE_SLOT_CONFLICT")

    def test_05_soft_allow_surgeon_overlap_and_hard_block_machine_slot_weekly_put(self):
        _, db_file, client = self._new_env()
        self._extend_davinci_retire_for_test(db_file)
        target_day = _iso_offset(7)

        # Book H · Ca 1 with surgeonId=1 in Robot module
        r1 = self._create_robot_case(client, patient="BN ROBOT H CA1", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r1.status_code, 201)

        # Direct unlinked Weekly Schedule PUT adding D · Ca 1 with SAME surgeonId=1 -> 200 ALLOWED (soft warning only)!
        d0 = client.get("/api/data", headers=self._headers("vkan")).get_json()
        put_surgeon_overlap = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={
                "items": list(d0["surgeries"]) + [{
                    "id": 992581,
                    "patientName": "BN LICH TUAN TRUNG PTV",
                    "birthYear": 1969,
                    "admissionId": "26992581",
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "D",
                    "robotCaseSlot": "Ca 1",
                    "date": target_day,
                    "duration": 180,
                    "mainSurgeon": 1,
                    "diagnosis": "K trực tràng",
                    "method": "Phẫu thuật Robot cắt trước thấp (LAR)",
                }],
                "baseRevision": d0["_revisions"]["surgeries"],
                "baseItems": d0["surgeries"],
            },
        )
        self.assertEqual(put_surgeon_overlap.status_code, 200, put_surgeon_overlap.get_data(as_text=True))

        # Batch PUT adding two unlinked weekly Robot surgeries with SAME surgeonId=2 on H · Ca 2 & D · Ca 2 -> 200 ALLOWED!
        d1 = client.get("/api/data", headers=self._headers("vkan")).get_json()
        put_batch_ok = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={
                "items": list(d1["surgeries"]) + [
                    {
                        "id": 992582, "patientName": "BN TUAN BATCH MOT", "birthYear": 1968, "admissionId": "26992582",
                        "surgeryType": "robot", "approachType": "robot", "robotSystem": "H", "robotCaseSlot": "Ca 2",
                        "date": target_day, "duration": 180, "mainSurgeon": 2, "diagnosis": "K đại tràng", "method": "PT Robot",
                    },
                    {
                        "id": 992583, "patientName": "BN TUAN BATCH HAI", "birthYear": 1967, "admissionId": "26992583",
                        "surgeryType": "robot", "approachType": "robot", "robotSystem": "D", "robotCaseSlot": "Ca 2",
                        "date": target_day, "duration": 180, "mainSurgeon": 2, "diagnosis": "K đại tràng", "method": "PT Robot",
                    },
                ],
                "baseRevision": d1["_revisions"]["surgeries"],
                "baseItems": d1["surgeries"],
            },
        )
        self.assertEqual(put_batch_ok.status_code, 200, put_batch_ok.get_data(as_text=True))

        # Adding a 2nd D · Ca 1 (exceeding 1/1 Da Vinci machine slot) via PUT -> STILL 409 hard-block!
        d2 = client.get("/api/data", headers=self._headers("vkan")).get_json()
        put_slot_full = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={
                "items": list(d2["surgeries"]) + [{
                    "id": 992584,
                    "patientName": "BN LICH TUAN KIN MAY D",
                    "birthYear": 1969,
                    "admissionId": "26992584",
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "D",
                    "robotCaseSlot": "Ca 1",
                    "date": target_day,
                    "duration": 180,
                    "mainSurgeon": 4,
                    "diagnosis": "K trực tràng",
                    "method": "Phẫu thuật Robot cắt trước thấp (LAR)",
                }],
                "baseRevision": d2["_revisions"]["surgeries"],
                "baseItems": d2["surgeries"],
            },
        )
        self.assertEqual(put_slot_full.status_code, 409)
        self.assertFalse(put_slot_full.get_json().get("canOverrideConflict", True))

    def test_06_soft_warning_only_for_robot_ca1_vs_non_robot_first_case(self):
        _, _, client = self._new_env()
        target_day = _iso_offset(8)

        # Create non-robot laparoscopic surgery marked isFirstCase=True for surgeonId=1
        d0 = client.get("/api/data", headers=self._headers("vkan")).get_json()
        r_ns = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={
                "items": list(d0["surgeries"]) + [{
                    "id": 992585,
                    "patientName": "BN NOI SOI CA DAU",
                    "birthYear": 1972,
                    "admissionId": "26992585",
                    "surgeryType": "chuongtrinh",
                    "approachType": "noisoi",
                    "date": target_day,
                    "duration": 90,
                    "mainSurgeon": 1,
                    "diagnosis": "U đại tràng phải",
                    "method": "Phẫu thuật nội soi cắt đại tràng phải",
                    "isFirstCase": True,
                }],
                "baseRevision": d0["_revisions"]["surgeries"],
                "baseItems": d0["surgeries"],
            },
        )
        self.assertEqual(r_ns.status_code, 200, r_ns.get_data(as_text=True))

        # Scheduling Robot Ca 1 for same surgeonId=1 on same day MUST SUCCEED (201) with soft warning ONLY!
        r_rb = self._create_robot_case(client, patient="BN ROBOT CA1 SOFT WARN", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r_rb.status_code, 201, r_rb.get_data(as_text=True))
        warns = r_rb.get_json().get("warnings") or []
        self.assertTrue(any(w.get("conflictType") == "FIRST_CASE_NON_ROBOT_WARNING" for w in warns))

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_07_playwright_e2e_chromium_and_webkit_live_conflict_and_config(self):
        _, db_file, client = self._new_env()
        self._extend_davinci_retire_for_test(db_file)
        target_day = _iso_offset(2)
        if target_day < "2026-12-01":
            target_day = "2026-12-05"

        # Seed 1 H · Ca 1 case by surgeonId=1 (Ca 1 has 1/2 slots left AND surgeon 1 is busy at Ca 1)
        # Seed 1 D · Ca 2 case by surgeonId=2 and mark it discharge_wait to test weekly card cleanup vs Detail Modal
        r_h = self._create_robot_case(client, patient="BN HINOTORI CA MOT", s_date=target_day, robot_system="H", slot="Ca 1", surgeon_id=1)
        r_d = self._create_robot_case(client, patient="BN DAVINCI CA HAI", s_date=target_day, robot_system="D", slot="Ca 2", surgeon_id=2)
        self.assertEqual(r_h.status_code, 201)
        self.assertEqual(r_d.status_code, 201)
        r_d_case = r_d.get_json()["case"]
        r_d_code = r_d_case["robotCaseCode"]
        r_d_sid = r_d_case["canonicalSurgeryId"]
        r_dw = client.patch(
            f"/api/robot/cases/{r_d_code}",
            headers=self._headers("vcnguyen"),
            json={
                "action": "discharge_wait",
                "expectedRevision": r_d_case["caseRevision"],
                "plannedReadmitDate": _iso_offset(1),
                "dischargeReason": "Theo dõi ngưng kháng đông",
            },
        )
        self.assertEqual(r_dw.status_code, 200, r_dw.get_data(as_text=True))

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
                console_errs = []
                page_errs = []
                pg.on("console", lambda msg: console_errs.append(msg.text) if (msg.type == "error" and "emr.com.vn" not in msg.text) else None)
                pg.on("pageerror", lambda err: page_errs.append(str(err)))
                pg.goto(base_url + "/", wait_until="load")
                pg.wait_for_function(
                    "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('nav-robot-schedule'))",
                    timeout=10000,
                )
                return ctx, pg, console_errs, page_errs

            # 1) Chromium Desktop 1366x860 Light & Dark #0C1022 as Coordinator (vcnguyen)
            ctx_desk, page, cerrs, perrs = _open_page("chromium", 1366, 860, "vcnguyen")
            try:
                page.click("#nav-robot-schedule")
                page.wait_for_selector("#robot-schedule-page #rbt-davinci-banner", timeout=8000)

                # Verify 2 systems only (Hinotori & Da Vinci), Ca 1 shows "Còn 1/2 chỗ", selecting surgeonId=1 triggers red hard-block alert + disables submit
                page.evaluate("() => RobotSchedulePage.openCreateModal('create_case')")
                page.wait_for_selector("#rbt-sys-picker-wrap", timeout=5000)
                self.assertEqual(page.locator("[data-rbt-pick-system]").count(), 2)
                self.assertEqual(page.locator('[data-rbt-pick-system="H1"]').count(), 0)
                page.fill("#rbt-inp-date", target_day)
                page.click('[data-rbt-pick-system="H"]')
                page.click('[data-rbt-pick-slot="Ca 1"]')
                page.wait_for_timeout(120)

                slot_txt = page.inner_text('#rbt-create-slot-wrap [data-rbt-pick-slot="Ca 1"]')
                self.assertIn("1/2 chỗ", slot_txt)

                # Select surgeonId=1 (busy on H · Ca 1) -> amber soft warning visible & submit STILL ENABLED!
                page.select_option("#rbt-inp-surgeon", "1")
                page.wait_for_timeout(120)
                self.assertTrue(page.is_visible("#rbt-surgeon-soft-warn"))
                self.assertIn("Lưu ý trùng ca phẫu thuật viên", page.inner_text("#rbt-surgeon-soft-warn"))
                self.assertIn("vẫn cho phép lưu", page.inner_text("#rbt-surgeon-soft-warn"))
                self.assertFalse(page.is_visible("#rbt-surgeon-conflict-alert"))
                self.assertFalse(page.locator('[data-rbt-primary-submit="1"]').is_disabled())

                # Switch to Da Vinci · Ca 1 with surgeonId=1 -> STILL amber soft warning & submit STILL ENABLED!
                page.click('[data-rbt-pick-system="D"]')
                page.click('[data-rbt-pick-slot="Ca 1"]')
                page.wait_for_timeout(120)
                self.assertTrue(page.is_visible("#rbt-surgeon-soft-warn"))
                self.assertFalse(page.is_visible("#rbt-surgeon-conflict-alert"))
                self.assertFalse(page.locator('[data-rbt-primary-submit="1"]').is_disabled())
                page.screenshot(path=str(ARTIFACT_SCRATCH / "feat317_robot_soft_warn_light.png"))

                # Select D · Ca 2 (1/1 machine slot full) -> red hard-block visible & submit disabled!
                page.click('[data-rbt-pick-slot="Ca 2"]')
                page.wait_for_timeout(120)
                self.assertTrue(page.is_visible("#rbt-surgeon-conflict-alert"))
                self.assertIn("Khung giờ đã kín", page.inner_text("#rbt-surgeon-conflict-alert"))
                self.assertTrue(page.locator('[data-rbt-primary-submit="1"]').is_disabled())

                # Switch back to D · Ca 1 + surgeonId=5 -> both alerts clear & submit enabled!
                page.click('[data-rbt-pick-slot="Ca 1"]')
                page.select_option("#rbt-inp-surgeon", "5")
                page.wait_for_timeout(100)
                self.assertFalse(page.is_visible("#rbt-surgeon-soft-warn"))
                self.assertFalse(page.is_visible("#rbt-surgeon-conflict-alert"))
                self.assertFalse(page.locator('[data-rbt-primary-submit="1"]').is_disabled())
                page.evaluate("() => Modal.close(true)")
                page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')")

                # Coordinator switches Hinotori 4 -> 6 in Config tab
                page.click('.rbt-subtab[data-rbt-subtab="config"]')
                page.wait_for_selector("#rbt-cfg-h-std-6", timeout=5000)
                page.check("#rbt-cfg-h-std-6")
                page.click('[data-rbt-action="save_config"]')
                page.wait_for_timeout(400)
                page.evaluate("() => RobotSchedulePage.openCreateModal('create_case')")
                page.wait_for_selector('#rbt-sys-picker-wrap [data-rbt-pick-system="H"]', timeout=5000)
                self.assertIn("6 ca", page.inner_text('#rbt-sys-picker-wrap [data-rbt-pick-system="H"]'))
                page.screenshot(path=str(ARTIFACT_SCRATCH / "feat258_config_4_to_6_and_mobile.png"))
                page.evaluate("() => Modal.close(true)")
                page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')")

                # Navigate to Weekly Surgery Schedule -> Dark Mode #0C1022
                page.evaluate(f"""() => {{
                    document.documentElement.setAttribute('data-theme', 'dark');
                    const mIso = SurgeryPage._getMondayOfWeek({json.dumps(target_day)});
                    SurgeryPage.currentWeekStart = new Date(mIso + 'T00:00:00');
                    App.navigate('surgery');
                }}""")
                page.wait_for_selector(".surgery-week-grid", timeout=8000)
                grid_txt = page.inner_text(".surgery-week-grid")
                self.assertIn("Hinotori · Ca 1", grid_txt)
                self.assertIn("Da Vinci · Ca 2", grid_txt)
                # Weekly grid cards MUST NOT render Điều phối Robot (RB-...) link badge or XV chờ badge (both compact & expanded)
                self.assertEqual(page.locator(".surgery-week-grid .rbt-weekly-link-badge").count(), 0)
                self.assertNotIn("XV chờ", grid_txt)
                page.evaluate("() => SurgeryPage.toggleAllCards()")
                page.wait_for_timeout(100)
                self.assertEqual(page.locator(".surgery-week-grid .rbt-weekly-link-badge").count(), 0)
                self.assertNotIn("XV chờ", page.inner_text(".surgery-week-grid"))
                page.screenshot(path=str(ARTIFACT_SCRATCH / "feat317_weekly_clean_grid_dark.png"))

                # Detail modal MUST still show link badge + RB code + XV chờ + footer button
                page.evaluate(f"() => SurgeryPage.viewDetail({r_d_sid})")
                page.wait_for_selector("#modal .rbt-weekly-link-badge", timeout=5000)
                self.assertIn(r_d_code, page.inner_text("#modal .rbt-weekly-link-badge"))
                self.assertIn("XV chờ", page.inner_text("#modal"))
                self.assertIn("Điều phối Robot", page.inner_text("#modal .modal-footer"))
                page.screenshot(path=str(ARTIFACT_SCRATCH / "feat317_detail_modal_has_link_dark.png"))
                page.evaluate("() => Modal.close(true)")
                page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')")

                # Weekly form: surgeon conflict shows amber soft warning & Save remains ENABLED; full machine slot hard-blocks!
                page.evaluate(f"() => SurgeryPage.openForm(null, {json.dumps(target_day)})")
                page.wait_for_selector('.surg-approach-btn[data-approach="robot"]', timeout=5000)
                page.click('.surg-approach-btn[data-approach="robot"]')
                page.wait_for_selector("#surg-robot-slot-group:not([hidden])", timeout=3000)
                page.click('#surg-robot-slot-group [data-surg-robot-sys="D"]')
                page.click('#surg-robot-slot-group [data-surg-robot-slot="Ca 1"]')
                page.evaluate("""() => {
                    const sel = document.querySelector('#modal form select[name="mainSurgeon"]');
                    if (sel) {
                        sel.value = '1';
                        sel.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                }""")
                page.wait_for_timeout(150)
                self.assertTrue(page.is_visible("#surg-robot-surgeon-warn"))
                self.assertIn("Lưu ý trùng ca phẫu thuật viên", page.inner_text("#surg-robot-surgeon-warn"))
                self.assertIn("vẫn cho phép lưu", page.inner_text("#surg-robot-surgeon-warn"))
                self.assertFalse(page.is_visible("#surg-robot-hard-block"))
                self.assertFalse(page.locator("#surg-submit-primary-btn").is_disabled())
                page.screenshot(path=str(ARTIFACT_SCRATCH / "feat317_weekly_soft_warn_dark.png"))

                # Switch to D · Ca 2 (1/1 machine full) -> red hard block visible & Save disabled!
                page.click('#surg-robot-slot-group [data-surg-robot-slot="Ca 2"]')
                page.wait_for_timeout(150)
                self.assertTrue(page.is_visible("#surg-robot-hard-block"))
                self.assertTrue(page.locator("#surg-submit-primary-btn").is_disabled())
                self.assertEqual(cerrs, [])
                self.assertEqual(perrs, [])
            finally:
                ctx_desk.close()

            # 2) WebKit Mobile 360x800 Dark & Light zero overflow check
            ctx_mob, mpage, mcerrs, mperrs = _open_page("webkit", 360, 800, "vkan")
            try:
                mpage.evaluate(f"""() => {{
                    const mIso = SurgeryPage._getMondayOfWeek({json.dumps(target_day)});
                    SurgeryPage.currentWeekStart = new Date(mIso + 'T00:00:00');
                    SurgeryPage._selectedDayStr = {json.dumps(target_day)};
                    App.navigate('surgery');
                }}""")
                mpage.wait_for_selector(".surgery-mobile-day-view .surg-mobile-full-card", timeout=8000)
                self.assertEqual(mpage.locator(".surgery-mobile-day-view .rbt-weekly-link-badge").count(), 0)
                self.assertNotIn("XV chờ", mpage.inner_text(".surgery-mobile-day-view"))
                for dark in (False, True):
                    mpage.evaluate(f"() => document.documentElement.setAttribute('data-theme', '{'dark' if dark else 'light'}')")
                    mpage.wait_for_timeout(100)
                    ov = mpage.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                    self.assertLessEqual(ov, 0, f"Mobile weekly overflow dark={dark}: {ov}")
                self.assertEqual(mcerrs, [])
                self.assertEqual(mperrs, [])
            finally:
                ctx_mob.close()
        finally:
            srv.shutdown()
            srv_thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
