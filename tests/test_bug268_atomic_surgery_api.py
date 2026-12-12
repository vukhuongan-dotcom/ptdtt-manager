#!/usr/bin/env python3
"""
Automated Integration & Security Test Suite for BUG-268:
- Atomic POST /api/surgeries & PATCH /api/surgeries/<id>
- 2-way sync with robotCases + Dual WAL + schedules[].robotSurgery[] across moved weeks
- Fail-closed OCC (caseRevision, expectedCaseRevision, robotSyncMeta.robotCaseRevision)
- Full RBAC, week-lock, trainee guard, Da Vinci quota/retirement, unlinked slot conflicts
- 2-tier duplicate protection & same_admission_multistage peer sync (updatedSurgeries)
- Idempotency-Key replay protection on POST /api/surgeries
- Response phone masking for non-canViewFullPhone users
- SERVER_OWNED_SURGERY_FIELDS protection & sandboxOnlyMode hygiene
- Secondary bulk PUT optimizations preserving _stamp_audit_fields & audit diff semantics
- Frontend wiring in js/store.js & js/surgery.js
"""

from __future__ import annotations

import copy
import importlib
import json
import os
import pathlib
import shutil
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _iso_offset(days_delta: int) -> str:
    return (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days_delta)).isoformat()


def _monday_of(iso_date: str) -> str:
    dt = datetime.strptime(iso_date, "%Y-%m-%d").date()
    return (dt - timedelta(days=dt.weekday())).isoformat()


class TestBug268AtomicSurgeryApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug268_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "bug268-unit-test-secret-2026-ptdtt"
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
        cls.pw_hash = cls.sf._hash_password("Bug268Test!2026")

    @classmethod
    def tearDownClass(cls) -> None:
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_root_obj.cleanup()

    def _setup_env(self, *, surgeries=None, robot_cases=None, schedules=None, extra_cfg=None, extra_rcfg=None):
        case_dir = pathlib.Path(tempfile.mkdtemp(dir=str(self.tmp_root), prefix="env_"))
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", data_dir / "procedure_catalog_2026_v1.json")

        cfg = copy.deepcopy(self.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["sandboxOnlyMode"] = False
        cfg["rolloutAccessMode"] = "all"
        if extra_cfg:
            cfg.update(extra_cfg)

        rcfg = copy.deepcopy(self.eng.DEFAULT_ROBOT_CONFIG)
        if extra_rcfg:
            rcfg.update(extra_rcfg)

        db = {
            "_version": 12,
            "staff": [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                {"id": 4, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                {"id": 6, "name": "Võ Chí Nguyện", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                {"id": 9, "name": "Ngô Minh Đức", "title": "ThS. BS", "role": "Bác sĩ điều trị", "status": "active"},
                {"id": 12, "name": "Phạm Thị Tuyết Minh", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                {"id": 16, "name": "Nguyễn Minh Nhật Phương", "title": "BSCKI", "role": "Bác sĩ điều trị", "status": "active"},
                {"id": 21, "name": "Lê Hữu Điều Dưỡng", "title": "ĐD", "role": "Điều dưỡng", "status": "active"},
            ],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "surgeries": list(surgeries or []),
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "robotCases": list(robot_cases or []),
            "schedules": list(schedules or []),
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "robotConfig": rcfg,
            "_revisions": {
                "staff": 1,
                "surgeries": 10,
                "surgeriesTrash": 1,
                "notifications": 1,
                "robotCases": 5,
                "robotConfig": 1,
                "schedules": 3,
            },
            "nextIds": {"staff": 50, "surgeries": 5000, "schedules": 10, "notifications": 1},
        }
        auth = {
            "users": {
                "vkan": {
                    "username": "vkan", "passwordHash": self.pw_hash, "name": "Vũ Khương An",
                    "title": "BSCKII", "role": "BS Phó trưởng khoa", "isAdmin": True, "isSuperAdmin": True,
                    "staffId": 2, "sessionEpoch": 1, "mustChangePassword": False,
                },
                "tuan": {
                    "username": "tuan", "passwordHash": self.pw_hash, "name": "Vũ Ngọc Anh Tuấn",
                    "title": "BSCKII", "role": "Bác sĩ chính", "isAdmin": False, "isSuperAdmin": False,
                    "staffId": 4, "sessionEpoch": 1, "mustChangePassword": False,
                },
                "duc": {
                    "username": "duc", "passwordHash": self.pw_hash, "name": "Ngô Minh Đức",
                    "title": "ThS. BS", "role": "Bác sĩ điều trị", "isAdmin": False, "isSuperAdmin": False,
                    "staffId": 9, "sessionEpoch": 1, "mustChangePassword": False,
                },
                "bsminh": {
                    "username": "bsminh", "passwordHash": self.pw_hash, "name": "Phạm Thị Tuyết Minh",
                    "title": "BSCKII", "role": "Bác sĩ chính", "isAdmin": False, "isSuperAdmin": False,
                    "staffId": 12, "sessionEpoch": 1, "mustChangePassword": False,
                },
                "nurse": {
                    "username": "nurse", "passwordHash": self.pw_hash, "name": "Lê Hữu Điều Dưỡng",
                    "title": "ĐD", "role": "Điều dưỡng", "isAdmin": False, "isSuperAdmin": False,
                    "staffId": 21, "sessionEpoch": 1, "mustChangePassword": False,
                },
            }
        }

        (data_dir / "db.json").write_text(json.dumps(db, ensure_ascii=False), encoding="utf-8")
        (data_dir / "auth.json").write_text(json.dumps(auth, ensure_ascii=False), encoding="utf-8")

        self.sf.DATA_DIR = str(data_dir)
        self.sf.DATA_FILE = str(data_dir / "db.json")
        self.sf.AUTH_FILE = str(data_dir / "auth.json")
        self.sf.LOG_DIR = str(log_dir)
        self.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        self.eng._WAL_VERIFIED_CACHE.clear()
        return data_dir

    def _headers(self, username: str, staff_id: int, role: str, *, is_admin=False, is_sa=False, idem=None):
        tok = self.sf._create_jwt(username, {
            "sub": username,
            "username": username,
            "staffId": staff_id,
            "role": role,
            "isAdmin": is_admin,
            "isSuperAdmin": is_sa,
            "sessionEpoch": 1,
        })
        hdrs = {
            "Authorization": f"Bearer {tok}",
            "X-User": username,
            "X-Client-Build": str(self.sf.MIN_CLIENT_BUILD),
            "Content-Type": "application/json",
        }
        if idem:
            hdrs["Idempotency-Key"] = idem
        return hdrs

    def _linked_pair(self, *, sid=501, date_str=None, r_sys="H", slot="Ca 1"):
        s_date = date_str or _iso_offset(1)
        rc = {
            "robotCaseCode": "RB-2026-0901",
            "patientName": "TRAN VAN ROBOT",
            "birthYear": 1966,
            "admissionId": "26009010",
            "phone": "0909123456",
            "relativePhone": "0908654321",
            "diagnosis": "K trực tràng",
            "robotProcedure": "PT robot cắt trước thấp",
            "surgeryDate": s_date,
            "robotSystem": r_sys,
            "operatingRoom": "PM Robot",
            "caseSlot": slot,
            "mainSurgeonId": 1,
            "mainSurgeonName": "Nguyễn Phú Hữu",
            "assistSurgeon1": 4,
            "assistSurgeon2": 6,
            "assistSurgeon3": None,
            "durationMinutes": 180,
            "status": "da_xep_robot",
            "scheduledApproach": "robot",
            "canonicalSurgeryId": sid,
            "activeLinkedSurgeryId": sid,
            "caseRevision": 3,
        }
        surg = {
            "id": sid,
            "date": s_date,
            "patientName": "TRAN VAN ROBOT",
            "birthYear": 1966,
            "admissionId": "26009010",
            "surgeryType": "robot",
            "approachType": "robot",
            "robotSystem": r_sys,
            "robotCaseSlot": slot,
            "operatingRoom": "PM Robot",
            "mainSurgeon": 1,
            "assistSurgeon1": 4,
            "assistSurgeon2": 6,
            "assistSurgeon3": None,
            "duration": 180,
            "diagnosis": "K trực tràng",
            "method": "PT robot cắt trước thấp",
            "notes": "",
            "isFirstCase": slot == "Ca 1",
            "robotCaseId": "RB-2026-0901",
            "robotSyncMeta": {
                "scheduledApproach": "robot",
                "robotSystem": r_sys,
                "caseSlot": slot,
                "robotCaseRevision": 3,
            },
            "caseRevision": 4,
            "episodeId": "ep-robot-501",
        }
        return surg, rc

    def test_01_patch_linked_robot_syncs_robot_wal_schedules_and_masks_phone(self):
        s_date = _iso_offset(1)
        if s_date < "2026-11-30":
            s_date = "2026-12-08"
        surg, rc = self._linked_pair(date_str=s_date)
        data_dir = self._setup_env(surgeries=[surg], robot_cases=[rc])
        client = self.sf.app.test_client()

        # StaffId 9 ("Bác sĩ điều trị") edits diagnosis only -> allowed & phone masked!
        resp = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=self._headers("duc", 9, "Bác sĩ điều trị"),
            data=json.dumps({
                "diagnosis": "K trực tràng đoạn giữa T3N1M0",
                "caseRevision": 4,
                "expectedCaseRevision": 4,
                "robotSyncMeta": {"robotCaseRevision": 3},
            }),
        )
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        body = resp.get_json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["surgery"]["diagnosis"], "K trực tràng đoạn giữa T3N1M0")
        self.assertEqual(body["surgery"]["caseRevision"], 5)
        self.assertIsNotNone(body["case"])
        self.assertEqual(body["case"]["diagnosis"], "K trực tràng đoạn giữa T3N1M0")
        self.assertEqual(body["case"]["caseRevision"], 4)
        # Dual WAL written & stamped onto robotCase
        self.assertGreaterEqual(body["case"].get("lastJournalSeq", 0), 1)
        # Phone must be masked for Bác sĩ điều trị (non-coordinator/non-attending)
        self.assertNotEqual(body["case"].get("phone"), "0909123456")
        self.assertIn("*", str(body["case"].get("phone")))
        # Weekly schedule updated & returned
        wk = _monday_of(s_date)
        self.assertTrue(any(w["weekKey"] == wk for w in body.get("scheduleWeeks", [])))
        wal_path = data_dir / "surgery_approval_logs.jsonl"
        self.assertTrue(wal_path.is_file() and wal_path.stat().st_size > 0)

    def test_02_patch_linked_robot_occ_fail_closed(self):
        s_date = "2026-12-08"
        surg, rc = self._linked_pair(date_str=s_date)
        self._setup_env(surgeries=[surg], robot_cases=[rc])
        client = self.sf.app.test_client()
        hdrs = self._headers("vkan", 2, "BS Phó trưởng khoa", is_admin=True, is_sa=True)

        bad_payloads = [
            {"diagnosis": "Sửa thiếu rev"},
            {"diagnosis": "Sửa lệch caseRev", "caseRevision": 1, "robotSyncMeta": {"robotCaseRevision": 3}},
            {"diagnosis": "Sửa thiếu rcMeta", "caseRevision": 4},
            {"diagnosis": "Sửa lệch rcRev", "caseRevision": 4, "robotSyncMeta": {"robotCaseRevision": 99}},
        ]
        for idx, p in enumerate(bad_payloads):
            with self.subTest(case=idx):
                r = client.patch(f"/api/surgeries/{surg['id']}", headers=hdrs, data=json.dumps(p))
                self.assertEqual(r.status_code, 409, r.get_data(as_text=True))
                self.assertEqual(r.get_json().get("errorCode"), "CASE_REVISION_MISMATCH")

        # expectedCaseRevision also protects non-synced field edits like notes
        r_notes = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=hdrs,
            data=json.dumps({"notes": "Ghi chú cũ", "expectedCaseRevision": 1}),
        )
        self.assertEqual(r_notes.status_code, 409)
        self.assertEqual(r_notes.get_json().get("errorCode"), "CASE_REVISION_MISMATCH")

    def test_03_patch_robot_cross_week_move_clears_assistants_and_returns_both_weeks(self):
        d1 = _iso_offset(1)
        wk1 = _monday_of(d1)
        d2 = (datetime.strptime(wk1, "%Y-%m-%d").date() + timedelta(days=9)).isoformat()  # Next week Wednesday
        wk2 = _monday_of(d2)
        self.assertNotEqual(wk1, wk2)

        surg, rc = self._linked_pair(date_str=d1)
        old_week = {
            "id": 1,
            "weekKey": wk1,
            "positions": {},
            "notes": "",
            "robotSurgery": [{
                "entryId": f"surg-{surg['id']}",
                "source": "linked",
                "surgeryId": surg["id"],
                "robotCaseId": rc["robotCaseCode"],
                "day": d1,
                "robotSystem": "H",
                "session": 1,
                "doctors": [4, 6, None],
            }],
        }
        self._setup_env(surgeries=[surg], robot_cases=[rc], schedules=[old_week])
        client = self.sf.app.test_client()
        hdrs = self._headers("vkan", 2, "BS Phó trưởng khoa", is_admin=True, is_sa=True)

        resp = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=hdrs,
            data=json.dumps({
                "date": d2,
                "caseRevision": 4,
                "expectedCaseRevision": 4,
                "robotSyncMeta": {"robotCaseRevision": 3},
            }),
        )
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        body = resp.get_json()
        # Assistants cleared & notifications emitted
        self.assertIsNone(body["surgery"].get("assistSurgeon1"))
        self.assertIsNone(body["surgery"].get("assistSurgeon2"))
        self.assertIsNone(body["case"].get("assistSurgeon1"))
        # Both wk1 (emptied) and wk2 (populated) returned
        wks = {w["weekKey"]: w for w in body.get("scheduleWeeks", [])}
        self.assertIn(wk1, wks)
        self.assertIn(wk2, wks)
        self.assertEqual(wks[wk1]["robotSurgery"], [])
        self.assertEqual(len(wks[wk2]["robotSurgery"]), 1)
        self.assertEqual(wks[wk2]["robotSurgery"][0]["day"], d2)
        # Verify notification persisted
        db_after = json.loads(pathlib.Path(self.sf.DATA_FILE).read_text(encoding="utf-8"))
        self.assertTrue(len(db_after.get("notifications") or []) >= 1)

    def test_04_rbac_and_week_lock_and_trainee_guards(self):
        s_date = _iso_offset(1)
        surg, rc = self._linked_pair(date_str=s_date)
        past_locked_date = _iso_offset(-21)
        locked_surg = {
            "id": 601,
            "date": past_locked_date,
            "patientName": "BN TUAN KHOA",
            "birthYear": 1970,
            "surgeryType": "chuongtrinh",
            "approachType": "noisoi",
            "mainSurgeon": 4,
            "diagnosis": "Sỏi túi mật",
            "method": "Cắt túi mật nội soi",
        }
        self._setup_env(surgeries=[surg, locked_surg], robot_cases=[rc])
        client = self.sf.app.test_client()

        # Non-doctor/non-admin -> 403
        r_nurse = client.post(
            "/api/surgeries",
            headers=self._headers("nurse", 21, "Điều dưỡng"),
            data=json.dumps({"date": s_date, "patientName": "BN A", "approachType": "mo", "surgeryType": "chuongtrinh", "mainSurgeon": 4}),
        )
        self.assertEqual(r_nurse.status_code, 403)

        # Non-coordinator changing date on linked Robot -> 403
        r_coord = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=self._headers("tuan", 4, "Bác sĩ chính"),
            data=json.dumps({
                "date": _iso_offset(2),
                "caseRevision": 4,
                "robotSyncMeta": {"robotCaseRevision": 3},
            }),
        )
        self.assertEqual(r_coord.status_code, 403)
        self.assertEqual(r_coord.get_json().get("errorCode"), "ROBOT_SCHEDULE_COORDINATOR_REQUIRED")

        # Non-assist-editor changing assistSurgeon2 on Robot -> 403
        r_assist = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=self._headers("tuan", 4, "Bác sĩ chính"),
            data=json.dumps({
                "assistSurgeon2": 9,
                "caseRevision": 4,
                "robotSyncMeta": {"robotCaseRevision": 3},
            }),
        )
        self.assertEqual(r_assist.status_code, 403)
        self.assertEqual(r_assist.get_json().get("errorCode"), "ROBOT_ASSIST_EDITOR_REQUIRED")

        # Trainee staffId (first in TRAINEE_STAFF_IDS) as mainSurgeon -> 422
        trainee_id = next(iter(self.eng.TRAINEE_STAFF_IDS), 16)
        r_trainee = client.post(
            "/api/surgeries",
            headers=self._headers("vkan", 2, "BS Phó trưởng khoa", is_admin=True, is_sa=True),
            data=json.dumps({
                "date": s_date,
                "patientName": "BN HOC VIEN",
                "birthYear": 1980,
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "mainSurgeon": trainee_id,
            }),
        )
        self.assertEqual(r_trainee.status_code, 422)
        self.assertEqual(r_trainee.get_json().get("errorCode"), "INVALID_MAIN_SURGEON")

        # Non-superadmin creating or editing in locked week -> 403
        r_lock_post = client.post(
            "/api/surgeries",
            headers=self._headers("tuan", 4, "Bác sĩ chính"),
            data=json.dumps({"date": past_locked_date, "patientName": "BN KHOA", "approachType": "mo", "surgeryType": "chuongtrinh", "mainSurgeon": 4}),
        )
        self.assertEqual(r_lock_post.status_code, 403)
        self.assertEqual(r_lock_post.get_json().get("errorCode"), "WEEK_LOCKED")

        r_lock_patch = client.patch(
            "/api/surgeries/601",
            headers=self._headers("tuan", 4, "Bác sĩ chính"),
            data=json.dumps({"notes": "Cố sửa"}),
        )
        self.assertEqual(r_lock_patch.status_code, 403)

    def test_05_unlinked_robot_slot_conflict_and_davinci_quota_guard(self):
        existing_unlinked = {
            "id": 701,
            "date": "2026-12-08",
            "patientName": "BN UNLINKED ONE",
            "birthYear": 1972,
            "admissionId": "26007011",
            "surgeryType": "robot",
            "approachType": "robot",
            "robotSystem": "D",
            "robotCaseSlot": "Ca 1",
            "mainSurgeon": 1,
            "diagnosis": "K trực tràng",
            "method": "PT robot",
            "isFirstCase": True,
        }
        self._setup_env(surgeries=[existing_unlinked])
        client = self.sf.app.test_client()
        hdrs = self._headers("vkan", 2, "BS Phó trưởng khoa", is_admin=True, is_sa=True)

        # Duplicate Da Vinci Ca 1 on same date -> 409 SCHEDULE_SLOT_CONFLICT (Da Vinci max 1/slot)
        r_conflict = client.post(
            "/api/surgeries",
            headers=hdrs,
            data=json.dumps({
                "date": "2026-12-08",
                "patientName": "BN UNLINKED TWO",
                "birthYear": 1975,
                "admissionId": "26007022",
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "D",
                "robotCaseSlot": "Ca 1",
                "mainSurgeon": 4,
            }),
        )
        self.assertEqual(r_conflict.status_code, 409, r_conflict.get_data(as_text=True))
        self.assertEqual(r_conflict.get_json().get("errorCode"), "SCHEDULE_SLOT_CONFLICT")

        # Valid Da Vinci Ca 2 decrements quota
        r_ok = client.post(
            "/api/surgeries",
            headers=hdrs,
            data=json.dumps({
                "date": "2026-12-08",
                "patientName": "BN UNLINKED TWO",
                "birthYear": 1975,
                "admissionId": "26007022",
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "D",
                "robotCaseSlot": "Ca 2",
                "mainSurgeon": 4,
            }),
        )
        self.assertEqual(r_ok.status_code, 201, r_ok.get_data(as_text=True))
        new_id = r_ok.get_json()["surgery"]["id"]
        rem_after_add = r_ok.get_json()["davinciSummary"]["remainingHospitalSlots"]

        # Moving Da Vinci past old 2026-12-11 cutoff is NOW ALLOWED when quota > 0
        r_move = client.patch(
            f"/api/surgeries/{new_id}",
            headers=hdrs,
            data=json.dumps({"date": "2026-12-12"}),
        )
        self.assertEqual(r_move.status_code, 200, r_move.get_data(as_text=True))

        # Explicit BCN manual retire still blocks new Da Vinci creation on 2026-12-14 -> 422
        rcfg_rev = client.get("/api/robot/bootstrap", headers=hdrs).get_json()["configRevision"]
        r_cfg_off = client.put(
            "/api/robot/config",
            headers=hdrs,
            data=json.dumps({"expectedConfigRevision": rcfg_rev, "davinciQuota": {"retired": True, "retiredNote": "Test BCN khóa"}}),
        )
        self.assertEqual(r_cfg_off.status_code, 200, r_cfg_off.get_data(as_text=True))
        r_blocked = client.post(
            "/api/surgeries",
            headers=hdrs,
            data=json.dumps({
                "date": "2026-12-14",
                "patientName": "BN UNLINKED BLOCKED RETIRE",
                "birthYear": 1972,
                "admissionId": "26007029",
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "D",
                "robotCaseSlot": "Ca 1",
                "mainSurgeon": 5,
            }),
        )
        self.assertEqual(r_blocked.status_code, 422, r_blocked.get_data(as_text=True))
        self.assertEqual(r_blocked.get_json().get("errorCode"), "DAVINCI_RETIRED_OR_EXHAUSTED")
        rcfg_rev2 = r_cfg_off.get_json()["configRevision"]
        r_cfg_on = client.put(
            "/api/robot/config",
            headers=hdrs,
            data=json.dumps({"expectedConfigRevision": rcfg_rev2, "davinciQuota": {"retired": False, "retiredNote": ""}}),
        )
        self.assertEqual(r_cfg_on.status_code, 200, r_cfg_on.get_data(as_text=True))

        # Switching new_id to Hinotori restores Da Vinci slot
        r_switch = client.patch(
            f"/api/surgeries/{new_id}",
            headers=hdrs,
            data=json.dumps({"robotSystem": "H"}),
        )
        self.assertEqual(r_switch.status_code, 200, r_switch.get_data(as_text=True))
        self.assertEqual(r_switch.get_json()["davinciSummary"]["remainingHospitalSlots"], rem_after_add + 1)

    def test_06_duplicate_2tier_and_same_admission_multistage_peer_sync(self):
        d1 = _iso_offset(1)
        first_case = {
            "id": 801,
            "date": d1,
            "patientName": "NGUYEN VAN HAI GIAI DOAN",
            "birthYear": 1968,
            "admissionId": "26008011",
            "surgeryType": "chuongtrinh",
            "approachType": "noisoi",
            "mainSurgeon": 4,
            "diagnosis": "K trực tràng",
            "method": "Cắt trước thấp",
            "episodeId": "ep-shared-801",
        }
        self._setup_env(surgeries=[first_case])
        client = self.sf.app.test_client()
        hdrs = self._headers("vkan", 2, "BS Phó trưởng khoa", is_admin=True, is_sa=True)

        # Tier 1 active admission duplicate without override -> 409 DUPLICATE_ACTIVE_ADMISSION_CASE
        r_t1 = client.post(
            "/api/surgeries",
            headers=hdrs,
            data=json.dumps({
                "date": _iso_offset(2),
                "patientName": "NGUYEN VAN HAI GIAI DOAN",
                "birthYear": 1968,
                "admissionId": "26008011",
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "mainSurgeon": 4,
            }),
        )
        self.assertEqual(r_t1.status_code, 409)
        self.assertEqual(r_t1.get_json().get("errorCode"), "DUPLICATE_ACTIVE_ADMISSION_CASE")

        # Tier 2 name+birthYear without admissionId -> 409 POTENTIAL_DUPLICATE_CONFIRM_REQUIRED
        r_t2 = client.post(
            "/api/surgeries",
            headers=hdrs,
            data=json.dumps({
                "date": _iso_offset(2),
                "patientName": "NGUYEN VAN HAI GIAI DOAN",
                "birthYear": 1968,
                "admissionId": "",
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "mainSurgeon": 4,
            }),
        )
        self.assertEqual(r_t2.status_code, 409)
        self.assertEqual(r_t2.get_json().get("errorCode"), "POTENTIAL_DUPLICATE_CONFIRM_REQUIRED")

        # Tier 1 with same_admission_multistage -> 201, shared episodeId AND updatedSurgeries includes peer
        r_ok = client.post(
            "/api/surgeries",
            headers=hdrs,
            data=json.dumps({
                "date": _iso_offset(2),
                "patientName": "NGUYEN VAN HAI GIAI DOAN",
                "birthYear": 1968,
                "admissionId": "26008011",
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "mainSurgeon": 4,
                "duplicateOverride": {
                    "resolution": "same_admission_multistage",
                    "matchedWithId": 801,
                    "reasonChip": "planned_two_stage",
                },
            }),
        )
        self.assertEqual(r_ok.status_code, 201, r_ok.get_data(as_text=True))
        body = r_ok.get_json()
        self.assertEqual(body["surgery"]["episodeId"], "ep-shared-801")
        self.assertTrue(any(p["id"] == 801 and p["episodeId"] == "ep-shared-801" for p in body.get("updatedSurgeries", [])))

    def test_07_post_idempotency_replay_prevents_duplicate(self):
        d1 = _iso_offset(1)
        self._setup_env(surgeries=[])
        client = self.sf.app.test_client()
        hdrs = self._headers("vkan", 2, "BS Phó trưởng khoa", is_admin=True, is_sa=True, idem="create-idem-268-001")
        payload = {
            "date": d1,
            "patientName": "TRAN IDEM",
            "birthYear": 1982,
            "admissionId": "26009911",
            "surgeryType": "chuongtrinh",
            "approachType": "noisoi",
            "mainSurgeon": 4,
            "diagnosis": "Sỏi túi mật",
            "method": "Cắt túi mật nội soi",
        }

        r1 = client.post("/api/surgeries", headers=hdrs, data=json.dumps(payload))
        self.assertEqual(r1.status_code, 201)
        r2 = client.post("/api/surgeries", headers=hdrs, data=json.dumps(payload))
        self.assertEqual(r2.status_code, 201)
        self.assertEqual(r1.get_json()["surgery"]["id"], r2.get_json()["surgery"]["id"])
        db_after = json.loads(pathlib.Path(self.sf.DATA_FILE).read_text(encoding="utf-8"))
        self.assertEqual(len(db_after["surgeries"]), 1)

    def test_08_server_owned_fields_protected_and_sandbox_only_hygiene(self):
        d1 = _iso_offset(1)
        surg = {
            "id": 901,
            "date": d1,
            "patientName": "BN THAT SANDBOX MODE",
            "birthYear": 1977,
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "mainSurgeon": 4,
            "diagnosis": "Thoát vị bẹn",
            "method": "Phẫu thuật Lichtenstein",
            "episodeId": "ep-real-901",
            "robotCaseId": "RB-LOCKED",
        }
        self._setup_env(surgeries=[surg], extra_cfg={"sandboxOnlyMode": True})
        client = self.sf.app.test_client()
        hdrs = self._headers("vkan", 2, "BS Phó trưởng khoa", is_admin=True, is_sa=True)

        resp = client.patch(
            "/api/surgeries/901",
            headers=hdrs,
            data=json.dumps({
                "notes": "Cập nhật hợp lệ",
                "episodeId": "forged-episode",
                "robotCaseId": "forged-rc",
                "approval": {"status": "approved"},
                "lastJournalSeq": 999,
            }),
        )
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        saved = resp.get_json()["surgery"]
        self.assertEqual(saved["notes"], "Cập nhật hợp lệ")
        self.assertEqual(saved["episodeId"], "ep-real-901")
        self.assertEqual(saved["robotCaseId"], "RB-LOCKED")
        self.assertNotIn("approval", saved)
        self.assertNotIn("lastJournalSeq", saved)

    def test_09_bulk_put_optimizations_preserve_audit_diff_and_updated_by(self):
        d1 = _iso_offset(1)
        s1 = {
            "id": 951, "date": d1, "patientName": "BN BULK ONE", "birthYear": 1970,
            "surgeryType": "chuongtrinh", "approachType": "mo", "mainSurgeon": 4,
            "diagnosis": "Trĩ", "method": "PT Milligan-Morgan", "updatedBy": "otherdoc",
            "episodeId": "ep-b-1",
        }
        s2 = {
            "id": 952, "date": d1, "patientName": "BN BULK TWO", "birthYear": 1971,
            "surgeryType": "chuongtrinh", "approachType": "mo", "mainSurgeon": 4,
            "diagnosis": "Rò hậu môn", "method": "Cắt đường rò", "updatedBy": "otherdoc",
            "episodeId": "ep-b-2",
        }
        self._setup_env(surgeries=[s1, s2])
        client = self.sf.app.test_client()
        hdrs = self._headers("vkan", 2, "BS Phó trưởng khoa", is_admin=True, is_sa=True)

        cand = copy.deepcopy([s1, s2])
        cand[1]["diagnosis"] = "Rò hậu môn phức tạp"
        cand[1]["updatedBy"] = "forged-user"

        resp = client.put(
            "/api/data/surgeries",
            headers=hdrs,
            data=json.dumps({"items": cand, "baseItems": [s1, s2], "baseRevision": 10}),
        )
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        items = resp.get_json()["items"]
        by_id = {x["id"]: x for x in items}
        # Unchanged item keeps original updatedBy; modified item gets server-stamped updatedBy
        self.assertEqual(by_id[951]["updatedBy"], "otherdoc")
        self.assertEqual(by_id[952]["updatedBy"], "vkan")

    def test_10_frontend_atomic_wiring_and_non_fallback_4xx(self):
        store_js = (REPO_ROOT / "js" / "store.js").read_text(encoding="utf-8")
        surg_js = (REPO_ROOT / "js" / "surgery.js").read_text(encoding="utf-8")

        self.assertIn("applySurgeryMutationResult(res)", store_js)
        self.assertIn("async saveSurgeryAtomic(id, payload, opts = {})", store_js)
        self.assertIn("/api/surgeries/${encodeURIComponent(id)}", store_js)
        self.assertIn("'Idempotency-Key': idem", store_js)
        self.assertIn("transient: !(isPermanent4xx || isAuthOrStale)", store_js)
        self.assertIn("Store.saveSurgeryAtomic(", surg_js)
        self.assertIn("expectedCaseRevision: existingRec.caseRevision", surg_js)
        self.assertIn("async _rescheduleSurgery(", surg_js)
        self.assertIn("srvErr.detail?.matchedCase", surg_js)


if __name__ == "__main__":
    unittest.main(verbosity=2)
