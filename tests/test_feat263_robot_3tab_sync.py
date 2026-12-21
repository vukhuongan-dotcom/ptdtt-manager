#!/usr/bin/env python3
"""
Comprehensive Backend API + Migration + Headless Playwright E2E Suite for FEAT-263:
- 2-way 3-tab SSoT sync (robotCases <-> surgeries <-> schedules[].robotSurgery[])
- Strict RBAC (BS Minh staffId=12 & BCN allowed; ĐD Trưởng staffId=3 w/ isAdmin=true blocked 403 on robot assistants while nursing schedule saves safely; approval=approved preserved)
- Hard-block duty conflicts (trucKhoa + fixed default fallback + trucBV) & no top Mổ row auto-fill
- Date change clears Phụ 1-3 + sends Zero-PHI notification to staffId=12; same-day slot change keeps; postpone/trash/noisoi removes from schedules.robotSurgery
- 11/12/2026 rules: Hinotori 6 standard slots >= 2026-12-11; Da Vinci unlocked past 2026-12-11 while quota > 0 & retired == False (blocked 422 only if quota == 0 or manually retired)
- surgery-stats.js assistSurgeon3 counting & backfill_robot_assistants_2026.py strict 1-to-1 unit tests
- Headless Playwright Desktop (1440x900) & Mobile (390x844), Light & Dark mode, 2K PNG export width >= 2000, BUG-260 non-robot intact, 0 console/page errors.
"""

from __future__ import annotations

import base64
import copy
import importlib
import importlib.util
import json
import os
import pathlib
import re
import shutil
import socket
import struct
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


class TestFeat263Robot3TabSync(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat263_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat263-unit-test-secret-2026-ptdtt"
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

        bf_spec = importlib.util.spec_from_file_location(
            "backfill_robot_assistants_2026",
            str(REPO_ROOT / "scripts" / "backfill_robot_assistants_2026.py"),
        )
        cls.bf_mod = importlib.util.module_from_spec(bf_spec)
        bf_spec.loader.exec_module(cls.bf_mod)

        src_db_path = REPO_ROOT / "data" / "db.json"
        if src_db_path.is_file():
            cls.src_db = json.loads(src_db_path.read_text(encoding="utf-8"))
        else:
            cls.src_db = {
                "staff": [
                    {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                    {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                    {"id": 3, "name": "Nguyễn Thị Ngọc Thùy", "title": "", "role": "Điều dưỡng trưởng", "status": "active"},
                    {"id": 4, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 5, "name": "Bùi Hồng Minh Hậu", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 6, "name": "Võ Chí Nguyện", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 7, "name": "Trần Văn Phú", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 8, "name": "Nguyễn Văn Quy", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 9, "name": "Ngô Minh Đức", "title": "ThS. BS", "role": "Bác sĩ điều trị", "status": "active"},
                    {"id": 10, "name": "Phan Văn Sử", "title": "ThS. BS", "role": "Bác sĩ điều trị", "status": "active"},
                    {"id": 12, "name": "Phạm Thị Tuyết Minh", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 16, "name": "Nguyễn Minh Nhật Phương", "title": "BSCKI", "role": "Bác sĩ điều trị", "status": "active"},
                ],
                "departedStaff": [],
                "rooms": [],
                "externalDoctors": [],
            }

        cls.pw_hash = cls.sf._hash_password("Feat263Test!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612041245"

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

        legacy_wk = "2026-11-16"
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
                    "weekKey": legacy_wk,
                    "positions": {},
                    "notes": "Legacy frozen week",
                    "robotSurgery": [
                        {"day": "2026-11-18", "session": 1, "doctors": [4, 5, 6]}
                    ],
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
            "ntnthuy": {
                "passwordHash": self.pw_hash, "name": "Nguyễn Thị Ngọc Thùy", "title": "",
                "role": "Điều dưỡng trưởng", "staffId": 3, "isAdmin": True, "isSuperAdmin": False,
                "mustChangePassword": False, "disabled": False, "sessionEpoch": 1,
            },
            "ptminh": {
                "passwordHash": self.pw_hash, "name": "Phạm Thị Tuyết Minh", "title": "BSCKII",
                "role": "Bác sĩ chính", "staffId": 12, "isAdmin": False, "isSuperAdmin": False,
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

    def _create_direct_robot(self, client, *, patient: str, s_date: str, sys_code: str = "H", slot: str = "Ca 1", surgeon_id: int = 1, user: str = "vcnguyen"):
        return client.post(
            "/api/robot/cases",
            headers=self._headers(user),
            json={
                "action": "create_case",
                "patientName": patient,
                "birthYear": 1966,
                "gender": "Nam",
                "wardRoom": "B708",
                "admissionSource": "phong_kham",
                "admittingDoctorType": "staff",
                "admittingDoctorId": 1,
                "admittingDoctorName": "TS. BSCKII. Nguyễn Phú Hữu",
                "diagnosis": "K trực tràng giữa",
                "robotProcedure": "Phẫu thuật Robot cắt trước thấp",
                "mainSurgeonId": surgeon_id,
                "surgeryDate": s_date,
                "robotSystem": sys_code,
                "caseSlot": slot,
                "confirmConflict": True,
                "conflictOverrideReason": "Test synthetic fixture",
            },
        )

    def _read_db(self, db_file: pathlib.Path) -> dict:
        return json.loads(db_file.read_text(encoding="utf-8"))

    # ── Gate 1: 2-way 3-tab SSoT Sync + Consult Isolation + Placeholder Merge + Legacy Freeze ──
    def test_gate1_three_tab_sync_consult_placeholder_merge_and_legacy_freeze(self):
        _, db_file, client = self._new_env()
        target_date = _iso_offset(4)  # future day in current/next week
        wk = _monday_of(target_date)

        # 1a. Consult-only case MUST NOT create an entry in schedules[].robotSurgery
        rc_cons = client.post(
            "/api/robot/cases",
            headers=self._headers("vnatuan"),
            json={
                "action": "create_consult",
                "patientName": "BN TEST TU VAN",
                "birthYear": 1970,
                "gender": "Nam",
                "wardRoom": "B707",
                "admissionSource": "phong_kham",
                "admittingDoctorType": "staff",
                "admittingDoctorId": 4,
                "admittingDoctorName": "BSCKII. Vũ Ngọc Anh Tuấn",
                "labsReadyConfirmed": True,
                "diagnosis": "K đại tràng Sigma",
                "mainSurgeonId": 1,
            },
        )
        self.assertEqual(rc_cons.status_code, 201, rc_cons.get_data(as_text=True))
        db = self._read_db(db_file)
        wk_rec = next((s for s in db["schedules"] if s.get("weekKey") == wk), None)
        self.assertIsNone(wk_rec)

        # 1b. Scheduled robot case immediately mirrors into schedules[].robotSurgery[]
        r1 = self._create_direct_robot(client, patient="BN ROBOT SYNC ONE", s_date=target_date, sys_code="H", slot="Ca 2", surgeon_id=1)
        self.assertEqual(r1.status_code, 201, r1.get_data(as_text=True))
        rc1 = r1.get_json()["case"]
        sid1 = rc1["canonicalSurgeryId"]

        # 1c. Unlinked weekly Robot surgery created via PUT /api/data/surgeries also mirrors
        unlinked_date = _iso_offset(5)
        unlinked_wk = _monday_of(unlinked_date)
        db = self._read_db(db_file)
        cur_surgs = db["surgeries"]
        cur_rev = db["_revisions"]["surgeries"]
        unlinked_sid = 9001
        res_put = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={
                "baseRevision": cur_rev,
                "items": cur_surgs + [{
                    "id": unlinked_sid,
                    "patientName": "BN UNLINKED ROBOT",
                    "birthYear": 1965,
                    "date": unlinked_date,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "mainSurgeon": 2,
                    "diagnosis": "K trực tràng cao",
                    "method": "Cắt trước thấp Robot",
                }],
            },
        )
        self.assertEqual(res_put.status_code, 200, res_put.get_data(as_text=True))

        db = self._read_db(db_file)
        wk_rec = next((s for s in db["schedules"] if s.get("weekKey") == wk), None)
        self.assertIsNotNone(wk_rec)
        linked_ids = [e.get("surgeryId") for e in wk_rec["robotSurgery"] if e.get("source") == "linked"]
        self.assertIn(sid1, linked_ids)
        wk_unlinked = next((s for s in db["schedules"] if s.get("weekKey") == unlinked_wk), None)
        self.assertIn(unlinked_sid, [e.get("surgeryId") for e in wk_unlinked["robotSurgery"] if e.get("source") == "linked"])

        # 1d. Legacy week 2026-11-16 stays frozen untouched
        legacy_rec = next(s for s in db["schedules"] if s.get("weekKey") == "2026-11-16")
        self.assertEqual(legacy_rec["robotSurgery"], [{"day": "2026-11-18", "session": 1, "doctors": [4, 5, 6]}])

        # 1e. Deprecated manual_placeholder & merge-placeholder are blocked (422/410), while legacy client schedule saves strip stale placeholders cleanly (200)
        sched_rev = db["_revisions"]["schedules"]
        wk_copy = copy.deepcopy(wk_rec)
        ph_id = "manual-test-ph-1"
        wk_copy["robotSurgery"].append({
            "entryId": ph_id,
            "source": "manual_placeholder",
            "day": target_date,
            "robotSystem": "H",
            "session": 2,
            "doctors": [5, 7, 10],
        })
        new_schedules = [wk_copy if s.get("weekKey") == wk else s for s in db["schedules"]]
        ph_intent_put = client.put(
            "/api/data/schedules",
            headers=self._headers("ptminh"),
            json={"baseRevision": sched_rev, "items": [{**wk_copy, "robotAssistIntent": True} if s.get("weekKey") == wk else s for s in db["schedules"]]},
        )
        self.assertEqual(ph_intent_put.status_code, 422, ph_intent_put.get_data(as_text=True))
        self.assertEqual(ph_intent_put.get_json().get("code"), "ROBOT_PLACEHOLDER_DISABLED")

        merge_res = client.post(
            "/api/robot-assistants/merge-placeholder",
            headers=self._headers("ptminh"),
            json={"weekKey": wk, "placeholderEntryId": ph_id, "targetSurgeryId": sid1},
        )
        self.assertEqual(merge_res.status_code, 410, merge_res.get_data(as_text=True))
        self.assertEqual(merge_res.get_json().get("code"), "ROBOT_PLACEHOLDER_DISABLED")

        # Stale tab regular schedule save strips placeholder and keeps linked surgeries intact
        stale_put = client.put(
            "/api/data/schedules",
            headers=self._headers("ptminh"),
            json={"baseRevision": sched_rev, "items": new_schedules},
        )
        self.assertEqual(stale_put.status_code, 200, stale_put.get_data(as_text=True))
        db_clean = self._read_db(db_file)
        wk_after_clean = next(s for s in db_clean["schedules"] if s.get("weekKey") == wk)
        self.assertFalse(any(e.get("source") != "linked" for e in wk_after_clean["robotSurgery"]))
        self.assertTrue(any(e.get("surgeryId") == sid1 for e in wk_after_clean["robotSurgery"]))

    # ── Gate 2: Strict RBAC & Approval Preservation ──
    def test_gate2_strict_rbac_and_approved_preservation(self):
        _, db_file, client = self._new_env()
        # Pick deterministic next Monday (T2): default trucKhoa={4,46,48}, never conflicting with assist {5,7,10}
        today_vn = datetime.now(timezone(timedelta(hours=7))).date()
        days_to_mon = (7 - today_vn.weekday()) % 7 or 7
        target_date = _iso_offset(days_to_mon)
        wk = _monday_of(target_date)
        r1 = self._create_direct_robot(client, patient="BN RBAC TEST", s_date=target_date, sys_code="H", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r1.status_code, 201)
        sid = r1.get_json()["case"]["canonicalSurgeryId"]
        code = r1.get_json()["case"]["robotCaseCode"]

        # Simulate BCN approved state on the surgery
        db = self._read_db(db_file)
        for s in db["surgeries"]:
            if s["id"] == sid:
                s.setdefault("approval", {})["status"] = "approved"
        db_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")

        # ĐD Trưởng (ntnthuy, staffId=3, isAdmin=True!) MUST be rejected with 403
        dd_patch = client.patch(
            "/api/robot-assistants",
            headers=self._headers("ntnthuy"),
            json={"surgeryId": sid, "assistSurgeon1": 5, "assistSurgeon2": 7},
        )
        self.assertEqual(dd_patch.status_code, 403, dd_patch.get_data(as_text=True))

        # Coordinator non-BCN & regular doctor also 403
        for uname in ("vcnguyen", "vnatuan"):
            res_forb = client.patch(
                "/api/robot-assistants",
                headers=self._headers(uname),
                json={"surgeryId": sid, "assistSurgeon1": 5},
            )
            self.assertEqual(res_forb.status_code, 403, f"Expected 403 for {uname}")

        # BS Minh (ptminh, staffId=12) gets 200 and preserves approval.status == "approved"
        ok_minh = client.patch(
            "/api/robot-assistants",
            headers=self._headers("ptminh"),
            json={"surgeryId": sid, "robotCaseCode": code, "assistSurgeon1": 5, "assistSurgeon2": 7, "assistSurgeon3": 10},
        )
        self.assertEqual(ok_minh.status_code, 200, ok_minh.get_data(as_text=True))
        ok_data = ok_minh.get_json()
        self.assertEqual(ok_data["surgery"]["approval"]["status"], "approved")
        self.assertEqual(ok_data["surgery"]["assistSurgeon3"], 10)

        # ĐD Trưởng saving nursing shifts (trucDD) succeeds 200 AND server preserves robotSurgery untouched
        db = self._read_db(db_file)
        sched_rev = db["_revisions"]["schedules"]
        scheds = copy.deepcopy(db["schedules"])
        for w in scheds:
            if w["weekKey"] == wk:
                w.setdefault("positions", {})["trucDD"] = {"T2_0": 3}
                w["robotSurgery"] = []  # Attempted tamper/clear from client
        dd_sched_put = client.put(
            "/api/data/schedules",
            headers=self._headers("ntnthuy"),
            json={"baseRevision": sched_rev, "items": scheds},
        )
        self.assertEqual(dd_sched_put.status_code, 200, dd_sched_put.get_data(as_text=True))
        db_after = self._read_db(db_file)
        wk_after = next(s for s in db_after["schedules"] if s["weekKey"] == wk)
        self.assertEqual(wk_after["positions"]["trucDD"]["T2_0"], 3)
        self.assertEqual(len(wk_after["robotSurgery"]), 1)
        self.assertEqual(wk_after["robotSurgery"][0]["doctors"], [5, 7, 10, None])

    # ── Gate 3: Hard-Block Duty Conflicts (trucKhoa, fixed defaults, trucBV, duplicate) ──
    def test_gate3_duty_conflicts_and_no_top_mo_autofill(self):
        _, db_file, client = self._new_env()
        # Pick a Tuesday in next week so fixed trucKhoa default T3_0 = 9 applies even before schedule exists
        today = datetime.now(timezone(timedelta(hours=7))).date()
        next_mon = today - timedelta(days=today.weekday()) + timedelta(days=7)
        tuesday = (next_mon + timedelta(days=1)).isoformat()  # T3 -> default trucKhoa T3_0 = 9 (BS M.Đức)
        monday = next_mon.isoformat()
        wk = monday

        r1 = self._create_direct_robot(client, patient="BN CONFLICT DUTY", s_date=tuesday, sys_code="H", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r1.status_code, 201)
        sid = r1.get_json()["case"]["canonicalSurgeryId"]

        # Attempt assigning staffId=9 (default trucKhoa on T3!) -> 422 ROBOT_ASSIST_DUTY_CONFLICT
        c_def = client.patch(
            "/api/robot-assistants",
            headers=self._headers("ptminh"),
            json={"surgeryId": sid, "assistSurgeon1": 9},
        )
        self.assertEqual(c_def.status_code, 422, c_def.get_data(as_text=True))
        self.assertEqual(c_def.get_json().get("errorCode"), "ROBOT_ASSIST_DUTY_CONFLICT")

        # Now explicitly set trucKhoa T3_1 = 7 and trucBV T3_0 = 10 in schedules
        db = self._read_db(db_file)
        scheds = copy.deepcopy(db["schedules"])
        for w in scheds:
            if w["weekKey"] == wk:
                w.setdefault("positions", {})["trucKhoa"] = {"T3_1": 7}
                w["positions"]["trucBV"] = {"T3_0": 10}
        self.assertEqual(
            client.put("/api/data/schedules", headers=self._headers("ntnthuy"), json={"baseRevision": db["_revisions"]["schedules"], "items": scheds}).status_code,
            200,
        )

        # Assign 7 (trucKhoa) -> 422
        c_tk = client.patch("/api/robot-assistants", headers=self._headers("ptminh"), json={"surgeryId": sid, "assistSurgeon1": 7})
        self.assertEqual(c_tk.status_code, 422)
        self.assertEqual(c_tk.get_json().get("errorCode"), "ROBOT_ASSIST_DUTY_CONFLICT")

        # Assign 10 in Phụ 2 (trucBV) on Ca 1 -> FEAT-290 allows save (200) with no warning on Ca 1
        c_tbv = client.patch("/api/robot-assistants", headers=self._headers("ptminh"), json={"surgeryId": sid, "assistSurgeon1": 5, "assistSurgeon2": 10})
        self.assertEqual(c_tbv.status_code, 200, c_tbv.get_data(as_text=True))
        self.assertEqual(c_tbv.get_json().get("dutyWarnings"), [])

        # Duplicate surgeon (1 == mainSurgeon, or 5 == 5) -> 422 DUPLICATE_SURGEON_IN_CASE
        c_dup = client.patch("/api/robot-assistants", headers=self._headers("ptminh"), json={"surgeryId": sid, "assistSurgeon1": 1})
        self.assertEqual(c_dup.status_code, 422)
        self.assertEqual(c_dup.get_json().get("errorCode"), "DUPLICATE_SURGEON_IN_CASE")

        # Valid assignment (5, 8, 12) -> 200, AND top positions.mo stays completely empty!
        ok_res = client.patch(
            "/api/robot-assistants",
            headers=self._headers("ptminh"),
            json={"surgeryId": sid, "assistSurgeon1": 5, "assistSurgeon2": 8, "assistSurgeon3": 12},
        )
        self.assertEqual(ok_res.status_code, 200, ok_res.get_data(as_text=True))
        self.assertFalse(ok_res.get_json()["scheduleWeek"].get("positions", {}).get("mo"))

    # ── Gate 4: Date Change Resets Assistants + Zero-PHI Notif; Same-Day Keeps; Postpone/Trash/Noisoi Removes ──
    def test_gate4_date_change_reset_same_day_preserve_and_removal_sync(self):
        _, db_file, client = self._new_env()
        day1 = _iso_offset(3)
        day2 = _iso_offset(5)
        wk1 = _monday_of(day1)

        r1 = self._create_direct_robot(client, patient="BN DATE RESET", s_date=day1, sys_code="H", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r1.status_code, 201)
        rc = r1.get_json()["case"]
        code = rc["robotCaseCode"]
        sid = rc["canonicalSurgeryId"]

        p_res = client.patch(
            "/api/robot-assistants",
            headers=self._headers("ptminh"),
            json={"surgeryId": sid, "assistSurgeon1": 5, "assistSurgeon2": 11, "assistSurgeon3": 10},
        )
        self.assertEqual(p_res.status_code, 200)

        # Same-day slot change Ca 1 -> Ca 2 keeps Phụ 1-3
        db = self._read_db(db_file)
        cur_rc = next(c for c in db["robotCases"] if c["robotCaseCode"] == code)
        same_day = client.patch(
            f"/api/robot/cases/{code}",
            headers=self._headers("vcnguyen"),
            json={
                "action": "edit_schedule",
                "expectedRevision": cur_rc["caseRevision"],
                "surgeryDate": day1,
                "robotSystem": "H",
                "caseSlot": "Ca 2",
                "confirmConflict": True,
                "conflictOverrideReason": "Test same day",
            },
        )
        self.assertEqual(same_day.status_code, 200, same_day.get_data(as_text=True))
        self.assertEqual(same_day.get_json()["case"]["assistSurgeon2"], 11)
        self.assertEqual(same_day.get_json()["case"]["assistSurgeon3"], 10)

        # Changing surgeryDate day1 -> day2 resets Phụ 1-3 to None AND sends Zero-PHI notification to staffId=12
        rev_now = same_day.get_json()["case"]["caseRevision"]
        diff_day = client.patch(
            f"/api/robot/cases/{code}",
            headers=self._headers("vcnguyen"),
            json={
                "action": "edit_schedule",
                "expectedRevision": rev_now,
                "surgeryDate": day2,
                "robotSystem": "H",
                "caseSlot": "Ca 2",
                "confirmConflict": True,
                "conflictOverrideReason": "Test move day",
            },
        )
        self.assertEqual(diff_day.status_code, 200, diff_day.get_data(as_text=True))
        moved = diff_day.get_json()["case"]
        self.assertIsNone(moved.get("assistSurgeon1"))
        self.assertIsNone(moved.get("assistSurgeon2"))
        self.assertIsNone(moved.get("assistSurgeon3"))

        db = self._read_db(db_file)
        notif = next((n for n in db["notifications"] if n.get("type") == "robot_assistants_reset" and n.get("toStaffId") == 12), None)
        self.assertIsNotNone(notif)
        self.assertNotIn("BN DATE RESET", json.dumps(notif, ensure_ascii=False))

        # Postpone removes case from schedules[].robotSurgery[]
        post_res = client.patch(
            f"/api/robot/cases/{code}",
            headers=self._headers("vcnguyen"),
            json={
                "action": "postpone",
                "expectedRevision": moved["caseRevision"],
                "postponeReasonCode": "benh_nhan_xin_hoan",
            },
        )
        self.assertEqual(post_res.status_code, 200)
        db = self._read_db(db_file)
        for sched in db["schedules"]:
            self.assertFalse(any(e.get("surgeryId") == sid for e in (sched.get("robotSurgery") or [])))

        # Reopen -> decide noisoi must NOT add back to schedules.robotSurgery and clears assistSurgeon2/3
        rev_p = post_res.get_json()["case"]["caseRevision"]
        reop = client.patch(f"/api/robot/cases/{code}", headers=self._headers("vcnguyen"), json={"action": "reopen_consult", "expectedRevision": rev_p})
        self.assertEqual(reop.status_code, 200)
        dec_ns = client.patch(
            f"/api/robot/cases/{code}",
            headers=self._headers("nphuu"),
            json={"action": "decide_consult", "expectedRevision": reop.get_json()["case"]["caseRevision"], "decision": "noisoi", "surgeryDate": day2, "mainSurgeonId": 1, "assistSurgeon1": 5},
        )
        self.assertEqual(dec_ns.status_code, 200, dec_ns.get_data(as_text=True))
        self.assertIsNone(dec_ns.get_json()["case"].get("assistSurgeon2"))
        db = self._read_db(db_file)
        for sched in db["schedules"]:
            self.assertFalse(any(e.get("surgeryId") == sid for e in (sched.get("robotSurgery") or [])))

        # Direct unlinked Robot surgery trash -> removed from schedules.robotSurgery, restore -> restored
        unlinked_id = 9123
        res_u = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={
                "baseRevision": db["_revisions"]["surgeries"],
                "items": db["surgeries"] + [{
                    "id": unlinked_id,
                    "patientName": "BN TRASH RESTORE",
                    "birthYear": 1962,
                    "date": day1,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 3",
                    "mainSurgeon": 4,
                    "diagnosis": "K đại tràng",
                    "method": "PT Robot",
                }],
            },
        )
        self.assertEqual(res_u.status_code, 200)
        db = self._read_db(db_file)
        wk_r = next(s for s in db["schedules"] if s["weekKey"] == wk1)
        self.assertIn(unlinked_id, [e["surgeryId"] for e in wk_r["robotSurgery"]])

        tr_res = client.post(
            f"/api/surgeries/{unlinked_id}/trash",
            headers=self._headers("vkan"),
            json={"expectedCaseRevision": 1},
        )
        self.assertEqual(tr_res.status_code, 200, tr_res.get_data(as_text=True))
        db = self._read_db(db_file)
        wk_r = next(s for s in db["schedules"] if s["weekKey"] == wk1)
        self.assertNotIn(unlinked_id, [e["surgeryId"] for e in wk_r["robotSurgery"]])

        rst_res = client.post(
            f"/api/surgeries/{unlinked_id}/restore",
            headers=self._headers("vkan"),
            json={"expectedCaseRevision": 2},
        )
        self.assertEqual(rst_res.status_code, 200, rst_res.get_data(as_text=True))
        db = self._read_db(db_file)
        wk_r = next(s for s in db["schedules"] if s["weekKey"] == wk1)
        self.assertIn(unlinked_id, [e["surgeryId"] for e in wk_r["robotSurgery"]])

    # ── Gate 5: Hinotori 6-Slot Standard (>= 2026-12-11) & Da Vinci Unlocked (Manual Retire Still Enforced) ──
    def test_gate5_dec11_hinotori_6_slots_and_davinci_auto_retire(self):
        _, db_file, client = self._new_env()
        day0 = _iso_offset(0)
        if day0 < "2026-12-11":
            day0 = "2026-12-11"
        day1 = _iso_offset(1)
        if day1 <= day0:
            day1 = "2026-12-14"
        day2 = _iso_offset(2)
        if day2 <= day1:
            day2 = "2026-12-15"

        # On >= 2026-12-11, 6 Hinotori cases (2 per Ca 1-3) MUST have 0 HINOTORI_OVER_STANDARD_SLOTS warnings
        surgeons_cycle = [1, 2, 4, 5, 6, 7]
        for idx, slot_name in enumerate(["Ca 1", "Ca 1", "Ca 2", "Ca 2", "Ca 3", "Ca 3"]):
            res = self._create_direct_robot(
                client,
                patient=f"BN HINO DEC11 {idx+1}",
                s_date=day0,
                sys_code="H",
                slot=slot_name,
                surgeon_id=surgeons_cycle[idx],
            )
            self.assertEqual(res.status_code, 201, res.get_data(as_text=True))
            warns = res.get_json().get("warnings") or []
            self.assertFalse(
                any(w.get("conflictType") == "HINOTORI_OVER_STANDARD_SLOTS" for w in warns),
                f"Unexpected Hinotori standard-slot warning on >= 2026-12-11: {warns}",
            )

        # On >= 2026-12-11, Da Vinci is unlocked & allowed when quota > 0 and retired == False
        d0_res = self._create_direct_robot(client, patient="BN DAVINCI DAY0 OK", s_date=day0, sys_code="D", slot="Ca 1", surgeon_id=8)
        self.assertEqual(d0_res.status_code, 201, d0_res.get_data(as_text=True))
        d0_code = d0_res.get_json()["case"]["robotCaseCode"]
        d0_rev = d0_res.get_json()["case"]["caseRevision"]

        # Subsequent day (> 2026-12-11), Da Vinci MUST also succeed (201) when unlocked!
        d1_res = self._create_direct_robot(client, patient="BN DAVINCI DAY1 OK", s_date=day1, sys_code="D", slot="Ca 1", surgeon_id=9)
        self.assertEqual(d1_res.status_code, 201, d1_res.get_data(as_text=True))

        # Moving day0 Da Vinci case to day1 MUST ALSO succeed (200)
        move_d = client.patch(
            f"/api/robot/cases/{d0_code}",
            headers=self._headers("vcnguyen"),
            json={
                "action": "edit_schedule",
                "expectedRevision": d0_rev,
                "surgeryDate": day1,
                "robotSystem": "D",
                "caseSlot": "Ca 2",
                "confirmConflict": True,
                "conflictOverrideReason": "Test move past old cutoff",
            },
        )
        self.assertEqual(move_d.status_code, 200, move_d.get_data(as_text=True))

        # Unlinked weekly Robot PUT on day1 with Da Vinci MUST succeed (200)
        db = self._read_db(db_file)
        w12 = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={
                "baseRevision": db["_revisions"]["surgeries"],
                "items": db["surgeries"] + [{
                    "id": 9200,
                    "patientName": "BN WEEKLY DAVINCI OK",
                    "birthYear": 1960,
                    "date": day1,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "D",
                    "robotCaseSlot": "Ca 3",
                    "mainSurgeon": 1,
                    "diagnosis": "K trực tràng",
                    "method": "PT Robot",
                }],
            },
        )
        self.assertEqual(w12.status_code, 200, w12.get_data(as_text=True))

        # When BCN explicitly sets retired=True, new Da Vinci on day2 & weekly PUT with D MUST return 422 DAVINCI_RETIRED_OR_EXHAUSTED
        cfg_rev = client.get("/api/robot/bootstrap", headers=self._headers("vkan")).get_json()["configRevision"]
        ret_cfg = client.put(
            "/api/robot/config",
            headers=self._headers("vkan"),
            json={"expectedConfigRevision": cfg_rev, "davinciQuota": {"retired": True, "retiredNote": "Test manual retire"}},
        )
        self.assertEqual(ret_cfg.status_code, 200, ret_cfg.get_data(as_text=True))
        d2_fail = self._create_direct_robot(client, patient="BN DAVINCI MANUAL RETIRED", s_date=day2, sys_code="D", slot="Ca 1", surgeon_id=2)
        self.assertEqual(d2_fail.status_code, 422, d2_fail.get_data(as_text=True))
        self.assertEqual(d2_fail.get_json().get("errorCode"), "DAVINCI_RETIRED_OR_EXHAUSTED")
        db2 = self._read_db(db_file)
        w14_fail = client.put(
            "/api/data/surgeries",
            headers=self._headers("vkan"),
            json={
                "baseRevision": db2["_revisions"]["surgeries"],
                "items": db2["surgeries"] + [{
                    "id": 9201,
                    "patientName": "BN WEEKLY DAVINCI BLOCK",
                    "birthYear": 1960,
                    "date": day2,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "D",
                    "robotCaseSlot": "Ca 1",
                    "mainSurgeon": 1,
                    "diagnosis": "K trực tràng",
                    "method": "PT Robot",
                }],
            },
        )
        self.assertEqual(w14_fail.status_code, 422, w14_fail.get_data(as_text=True))
        self.assertEqual(w14_fail.get_json().get("errorCode"), "DAVINCI_RETIRED_OR_EXHAUSTED")

    # ── Gate 6: Historical Backfill Script Strict 1-to-1 Unit Test ──
    def test_gate6_backfill_script_dry_run_and_apply(self):
        sample_db = {
            "_revisions": {"surgeries": 1, "robotCases": 1, "schedules": 1},
            "robotCases": [{"robotCaseCode": "RB-2026-0099", "caseRevision": 1, "assistSurgeon1": None, "assistSurgeon2": None, "assistSurgeon3": None}],
            "surgeries": [
                {"id": 101, "date": "2026-05-04", "approachType": "robot", "surgeryType": "robot", "robotCaseSlot": "Ca 1", "mainSurgeon": 1, "robotCaseId": "RB-2026-0099", "caseRevision": 1, "approval": {"status": "approved"}},
                # Ambiguous day with 2 robot cases in same slot
                {"id": 102, "date": "2026-05-06", "approachType": "robot", "surgeryType": "robot", "robotCaseSlot": "Ca 1", "mainSurgeon": 1, "caseRevision": 1},
                {"id": 103, "date": "2026-05-06", "approachType": "robot", "surgeryType": "robot", "robotCaseSlot": "Ca 1", "mainSurgeon": 2, "caseRevision": 1},
            ],
            "schedules": [
                {
                    "id": 1,
                    "weekKey": "2026-05-04",
                    "robotSurgery": [
                        {"day": "2026-05-04", "session": 1, "doctors": [5, 7, 10]},
                        {"day": "2026-05-06", "session": 1, "doctors": [4, 6, 8]},
                    ],
                }
            ],
        }
        dry = self.bf_mod.run_backfill(copy.deepcopy(sample_db), year=2026, apply=False)
        self.assertEqual(dry["matched_ready_to_backfill"], 1)
        self.assertEqual(dry["ambiguous_skipped"], 1)
        self.assertEqual(dry["applied_count"], 0)

        live_copy = copy.deepcopy(sample_db)
        applied = self.bf_mod.run_backfill(live_copy, year=2026, apply=True)
        self.assertEqual(applied["applied_count"], 1)
        self.assertEqual(applied["linked_robot_cases_updated"], 1)
        s101 = next(s for s in live_copy["surgeries"] if s["id"] == 101)
        self.assertEqual([s101["assistSurgeon1"], s101["assistSurgeon2"], s101["assistSurgeon3"]], [5, 7, 10])
        self.assertEqual(s101["approval"]["status"], "approved")
        self.assertEqual(live_copy["robotCases"][0]["assistSurgeon3"], 10)

    # ── Gate 7: Headless Playwright Desktop + Mobile + Dark Mode + 2K PNG Export + BUG-260 Check ──
    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_gate7_playwright_ui_desktop_mobile_light_dark_2k_export(self):
        _, db_file, client = self._new_env()
        # Use fixed Monday inside current week + 1 day (so it falls inside current week on /schedule)
        today = datetime.now(timezone(timedelta(hours=7))).date()
        s_day = today.isoformat()
        # Ensure s_day >= 2026-11-30 and in current week
        wk = _monday_of(s_day)
        day_key = _day_key_of(s_day)

        # Put a consult case for chip count & schedule 1 direct Robot case + duty conflict on s_day
        client.post(
            "/api/robot/cases",
            headers=self._headers("vnatuan"),
            json={
                "action": "create_consult",
                "patientName": "BN UI CHIP CONSULT",
                "birthYear": 1971,
                "gender": "Nam",
                "wardRoom": "B706",
                "admissionSource": "phong_kham",
                "admittingDoctorType": "staff",
                "admittingDoctorId": 4,
                "admittingDoctorName": "BSCKII. Vũ Ngọc Anh Tuấn",
                "labsReadyConfirmed": True,
                "diagnosis": "K trực tràng thấp",
                "mainSurgeonId": 1,
            },
        )
        r1 = self._create_direct_robot(client, patient="BN PLAYWRIGHT SYNC", s_date=s_day, sys_code="H", slot="Ca 1", surgeon_id=1)
        self.assertEqual(r1.status_code, 201, r1.get_data(as_text=True))
        sid = r1.get_json()["case"]["canonicalSurgeryId"]

        # Seed duty conflict on s_day (staffId 7 = trucKhoa, staffId 10 = trucBV) + non-robot case for BUG-260
        db = self._read_db(db_file)
        for w in db["schedules"]:
            if w["weekKey"] == wk:
                w.setdefault("positions", {})["trucKhoa"] = {f"{day_key}_0": 7}
                w["positions"]["trucBV"] = {f"{day_key}_0": 10}
        db["surgeries"].append({
            "id": 9501,
            "patientName": "BN NON ROBOT BUG260",
            "birthYear": 1968,
            "date": s_day,
            "surgeryType": "chuongtrinh",
            "approachType": "noisoi",
            "mainSurgeon": 4,
            "assistSurgeon1": 5,
            "diagnosis": "Polyp đại tràng",
            "method": "Cắt đại tràng nội soi",
            "caseRevision": 1,
        })
        db_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")

        port = _find_free_port()
        srv = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        th = threading.Thread(target=srv.serve_forever, daemon=True)
        th.start()
        base_url = f"http://127.0.0.1:{port}"

        def _login_context(username: str, width: int, height: int, dark: bool = False):
            ctx = self.browser.new_context(viewport={"width": width, "height": height}, accept_downloads=True)
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda exc: errors.append(f"pageerror:{exc}"))
            page.on(
                "console",
                lambda msg: errors.append(f"console:{msg.text}")
                if msg.type == "error" and "download-image" not in msg.text and "502" not in msg.text and "/api/emr" not in msg.text and "emr.com.vn" not in msg.text
                else None,
            )
            page.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"ok":true,"patients":[]}'))
            tok = self.sf._create_jwt(username, self._users[username])
            uinfo = self._users[username]
            sess_obj = {
                "staffId": uinfo["staffId"],
                "username": username,
                "name": uinfo["name"],
                "role": uinfo["role"],
                "title": uinfo["title"],
                "isAdmin": bool(uinfo["isAdmin"]),
                "isSuperAdmin": bool(uinfo["isSuperAdmin"]),
                "mustChangePassword": False,
                "sessionEpoch": 1,
            }
            ctx.add_init_script(
                f"""(() => {{
                    const tok = {json.dumps(tok)};
                    const sess = {json.dumps(sess_obj)};
                    const dark = {json.dumps(bool(dark))};
                    sessionStorage.setItem('ptdtt_jwt', tok);
                    sessionStorage.setItem('ptdtt_session', JSON.stringify(sess));
                    localStorage.setItem('ptdtt_jwt', tok);
                    localStorage.setItem('ptdtt_session', JSON.stringify(sess));
                    localStorage.setItem('ptdtt_onboarding_done', 'true');
                    localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
                    localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                    localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed', '1');
                    localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');
                    localStorage.setItem('ptdtt_theme', dark ? 'dark' : 'light');
                    if (document.documentElement) {{
                        if (dark) document.documentElement.setAttribute('data-theme', 'dark');
                        else document.documentElement.removeAttribute('data-theme');
                    }}
                }})();"""
            )
            page.goto(base_url, wait_until="load")
            page.wait_for_function(
                "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && typeof App !== 'undefined')",
                timeout=15000,
            )
            self.assertEqual(page.evaluate("() => Auth.getSession()?.username"), username)
            return ctx, page, errors

        try:
            # A. BS Minh (ptminh) on Desktop 1440x900 (Light) -> Edit Phụ 1-3 on /schedule, export 2K PNG, check /surgery & /robot-schedule & /surgery-stats
            ctx, page, errs = _login_context("ptminh", 1440, 900, dark=False)
            page.evaluate("App.navigate('schedule')")
            page.wait_for_selector(".robot-table--synced", timeout=8000)
            page.wait_for_selector("#sched-robot-consult-chip:not([hidden])", timeout=8000)
            self.assertEqual(page.locator('button:has-text("Thêm ca dự phòng")').count(), 0)
            self.assertEqual(page.locator('button:has-text("Gộp ca")').count(), 0)
            self.assertEqual(page.locator(".sched-rbt-ph-tag").count(), 0)

            # Open Phụ 1-3 modal on /schedule -> check trucKhoa (7) disabled, trucBV (10) enabled per FEAT-290, select 5, 8, 12
            page.click(f'tr[data-robot-entry-id="surg-{sid}"] .sched-rbt-assist-btn')
            page.wait_for_selector("#robot-assist-form", timeout=5000)
            is_tk_dis = page.eval_on_selector('#robot-doc-0 option[value="7"]', "o => o.disabled")
            is_tbv_dis = page.eval_on_selector('#robot-doc-0 option[value="10"]', "o => o.disabled")
            self.assertTrue(is_tk_dis, "trucKhoa (7) must remain disabled in dropdown")
            self.assertFalse(is_tbv_dis, "trucBV (10) must be selectable (not disabled) per FEAT-290")
            page.select_option("#robot-doc-0", "5")
            page.select_option("#robot-doc-1", "8")
            page.select_option("#robot-doc-2", "12")
            page.click("#robot-assist-save-btn")
            page.wait_for_selector("#modal-overlay:not(.active)", state="attached", timeout=8000)

            # Verify 2K PNG Export image dimension via intercepted /api/download-image
            captured_png_sizes = []
            def _handle_dl(route):
                post_data = json.loads(route.request.post_data or "{}")
                b64 = str(post_data.get("image") or "").split(",", 1)[-1]
                raw = base64.b64decode(b64)
                if raw[:8] == b"\x89PNG\r\n\x1a\n":
                    w, h = struct.unpack(">II", raw[16:24])
                    captured_png_sizes.append((w, h))
                route.fulfill(status=200, content_type="image/png", body=raw)
            page.route("**/api/download-image*", _handle_dl)
            page.click("#export-robot-btn")
            page.wait_for_timeout(1800)
            self.assertTrue(captured_png_sizes and captured_png_sizes[0][0] >= 2000, f"Expected 2K PNG width >= 2000, got {captured_png_sizes}")

            # Verify /surgery synced Phụ 1-3 AND check date > 2026-12-11 keeps Da Vinci chip unlocked AND BUG-260 non-robot intact
            page.evaluate("App.navigate('surgery')")
            page.wait_for_selector(".surgery-week-grid", timeout=8000)
            card_txt = page.locator(f'.surgery-week-grid .surgery-card[data-surgery-id="{sid}"] .surgery-card-surgeons').text_content() or ""
            self.assertIn("Minh", card_txt)

            # Open non-robot BUG-260 surgery edit form -> extra assists MUST be hidden and picker collapsed!
            page.evaluate("SurgeryPage.openForm(9501)")
            page.wait_for_selector("#surg-robot-extra-assists", state="hidden", timeout=5000)
            self.assertTrue(page.eval_on_selector("#surg-assist-picker-body", "el => el.classList.contains('is-collapsed-mobile')"))
            page.click("#modal button:has-text('Huỷ')")
            page.wait_for_selector("#modal-overlay:not(.active)", state="attached", timeout=5000)

            # Open Robot surgery edit form and change date to 2026-12-12 -> Da Vinci chip MUST remain enabled!
            page.evaluate(f"SurgeryPage.openForm({sid})")
            page.wait_for_selector('#surg-robot-slot-group', timeout=5000)
            page.fill('#modal form[data-autosave-key^="surgery-"] input[name="date"]', "2026-12-12")
            page.dispatch_event('#modal form[data-autosave-key^="surgery-"] input[name="date"]', "change")
            page.wait_for_timeout(200)
            self.assertFalse(page.eval_on_selector('[data-surg-robot-sys="D"]', "b => b.disabled"), "Da Vinci chip must remain enabled after 2026-12-11 unlock")
            page.click("#modal button:has-text('Huỷ')")
            page.wait_for_selector("#modal-overlay:not(.active)", state="attached", timeout=5000)

            # Verify /robot-schedule shows Phụ 1-3 & allows edit modal & 2026-12-12 Da Vinci disable
            page.evaluate("App.navigate('robot-schedule')")
            page.wait_for_selector("#robot-schedule-page", timeout=8000)
            page.click('[data-rbt-subtab="week"]')
            page.wait_for_selector('.rbt-case-meta:has-text("Phụ 1–4")', timeout=8000)
            self.assertIn("Minh", page.locator("#robot-schedule-page").inner_text())

            # Verify /surgery-stats counts assistSurgeon3 (staffId=12 -> >=1 assist case) using BCN account vkan
            ctx_bcn, page_bcn, errs_bcn = _login_context("vkan", 1440, 900, dark=False)
            page_bcn.evaluate("App.navigate('surgery-stats')")
            page_bcn.wait_for_selector("#surgery-stats-page", timeout=8000)
            stats_check = page_bcn.evaluate("""() => {
                SurgeryStatsPage.period = 'all';
                const detailed = SurgeryStatsPage.computeDetailedStats().find(d => Number(d.doctor.id) === 12);
                const prof = SurgeryStatsPage.computeSurgeonProfile(12, SurgeryStatsPage.getSurgeriesInRange(), 'assist');
                return { assistTotal: detailed ? detailed.assistTotal : -1, profAssist: prof ? prof.assistOnlyCount : -1 };
            }""")
            self.assertGreaterEqual(stats_check["assistTotal"], 1, f"staffId=12 assistSurgeon3 must be counted in computeDetailedStats: {stats_check}")
            self.assertGreaterEqual(stats_check["profAssist"], 1, f"staffId=12 assistSurgeon3 must be counted in computeSurgeonProfile: {stats_check}")
            self.assertEqual(errs_bcn, [], f"Console/Page errors on BCN surgery-stats: {errs_bcn}")
            ctx_bcn.close()

            self.assertEqual(errs, [], f"Console/Page errors on Desktop Light: {errs}")
            ctx.close()

            # B. ĐD Trưởng (ntnthuy, staffId=3) on Desktop Dark Mode (#0C1022) -> no Robot edit buttons + nursing edit still works!
            ctx_dd, page_dd, errs_dd = _login_context("ntnthuy", 1440, 900, dark=True)
            page_dd.evaluate("App.navigate('schedule')")
            page_dd.wait_for_selector(".robot-table--synced", timeout=8000)
            self.assertEqual(page_dd.locator(".sched-rbt-assist-btn").count(), 0, "ĐD Trưởng must NOT see Phụ 1-3 edit buttons")
            self.assertEqual(page_dd.locator('button:has-text("Thêm ca dự phòng")').count(), 0, "ĐD Trưởng must NOT see + Thêm ca dự phòng")
            self.assertEqual(page_dd.locator(".sched-rbt-ph-tag").count(), 0)
            self.assertEqual(errs_dd, [], f"Console/Page errors on Desktop Dark: {errs_dd}")
            ctx_dd.close()

            # C. Mobile 390x844 Dark Mode as ptminh -> summary & expandable cards cleanly render without errors
            ctx_mob, page_mob, errs_mob = _login_context("ptminh", 390, 844, dark=True)
            page_mob.evaluate("App.navigate('schedule')")
            page_mob.wait_for_selector(".sched-robot-mobile-summary", timeout=8000)
            page_mob.click(".sched-robot-toggle-btn")
            page_mob.wait_for_selector(".robot-card-item", timeout=5000)
            self.assertIn("BN PLAYWRIGHT SYNC", page_mob.locator(".robot-mobile-cards").inner_text())
            self.assertEqual(errs_mob, [], f"Console/Page errors on Mobile Dark: {errs_mob}")
            ctx_mob.close()
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
