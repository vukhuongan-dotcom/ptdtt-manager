#!/usr/bin/env python3
"""
Automated Regression & Repair Tests for BUG-269:
1. auto_date_rollover keeps surgeries[].robotSyncMeta.robotCaseRevision == robotCases[].caseRevision
   so subsequent PATCH /api/surgeries/<id> returns 200 OK instead of 409 CASE_REVISION_MISMATCH.
2. mark_completed keeps robotSyncMeta.robotCaseRevision synchronized with rcase['caseRevision'].
3. edit_info on 'da_mo' case preserves 'da_mo' status, syncs updated diagnosis to surgeries[],
   and keeps robotSyncMeta.robotCaseRevision in sync.
4. migrate_robot_cases_v2 syncs post-bump robotCaseRevision back to linked surgery & WAL linked_ops.
5. Self-healing OCC in _reconcile_linked_robot_surgery_edit: heals legacy drift for fresh clients
   sending old_meta_rev while blocking stale/missing clients (409 CASE_REVISION_MISMATCH + serverSurgery).
6. Normal synced DB still hard-blocks stale client robotCaseRevision with 409 CASE_REVISION_MISMATCH.
7. scripts/fix_robot_revision_drift_2026.py: --dry-run, --apply (compact JSON + backup + .sha256),
   and idempotency on repeat run.
"""

from __future__ import annotations

import copy
import hashlib
import importlib
import importlib.util
import json
import os
import pathlib
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _iso_offset(days_delta: int) -> str:
    return (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days_delta)).isoformat()


class TestBug269RobotRevisionDrift(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug269_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "bug269-unit-test-secret-2026-ptdtt-32b"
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
        cls.pw_hash = cls.sf._hash_password("Bug269Test!2026")

        spec = importlib.util.spec_from_file_location(
            "fix_robot_revision_drift_2026",
            str(REPO_ROOT / "scripts" / "fix_robot_revision_drift_2026.py"),
        )
        cls.fix_mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.fix_mod)

    @classmethod
    def tearDownClass(cls) -> None:
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_root_obj.cleanup()

    def _setup_env(self, *, surgeries=None, robot_cases=None, robot_cfg=None, sandbox_only=True):
        case_dir = pathlib.Path(tempfile.mkdtemp(dir=str(self.tmp_root), prefix="env_"))
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        src_cat = REPO_ROOT / "data" / "procedure_catalog_2026_v1.json"
        if src_cat.is_file():
            (data_dir / "procedure_catalog_2026_v1.json").write_text(src_cat.read_text(encoding="utf-8"), encoding="utf-8")

        cfg = copy.deepcopy(self.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["sandboxOnlyMode"] = sandbox_only
        cfg["rolloutAccessMode"] = "all"

        rcfg = copy.deepcopy(self.eng.DEFAULT_ROBOT_CONFIG)
        rcfg["robotConfigSchemaVersion"] = 3
        if robot_cfg:
            rcfg.update(robot_cfg)

        db = {
            "_version": 12,
            "staff": [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                {"id": 4, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
            ],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "surgeries": list(surgeries or []),
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "robotCases": list(robot_cases or []),
            "schedules": [],
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "robotConfig": rcfg,
            "_revisions": {
                "staff": 1, "surgeries": 10, "surgeriesTrash": 1, "notifications": 1,
                "robotCases": 5, "robotConfig": 1, "schedules": 3,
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
        return data_dir, data_dir / "db.json"

    def _headers(self, username="vkan", staff_id=2, role="BS Phó trưởng khoa", is_admin=True, is_sa=True):
        tok = self.sf._create_jwt(username, {
            "sub": username, "username": username, "staffId": staff_id,
            "role": role, "isAdmin": is_admin, "isSuperAdmin": is_sa, "sessionEpoch": 1,
        })
        return {
            "Authorization": f"Bearer {tok}",
            "X-User": username,
            "X-Client-Build": str(self.sf.MIN_CLIENT_BUILD),
            "Content-Type": "application/json",
        }

    def _linked_pair(self, *, sid=1001, code="RB-2026-0914", date_str=None, status="da_xep_robot", rcase_rev=3, meta_rev=3):
        s_date = date_str or _iso_offset(-1)
        rc = {
            "robotCaseCode": code,
            "patientName": "BN ROBOT ROLLOVER",
            "birthYear": 1968,
            "admissionId": "26009914",
            "phone": "0909123456",
            "diagnosis": "K trực tràng",
            "robotProcedure": "Phẫu thuật robot cắt đại tràng phải + APR",
            "surgeryDate": s_date,
            "robotSystem": "D",
            "operatingRoom": "PM Robot",
            "caseSlot": "Ca 1",
            "mainSurgeonId": 1,
            "mainSurgeonName": "Nguyễn Phú Hữu",
            "status": status,
            "scheduledApproach": "robot",
            "scheduledSurgeryType": "robot",
            "canonicalSurgeryId": sid,
            "activeLinkedSurgeryId": sid,
            "caseRevision": rcase_rev,
            "schemaVersion": 2,
        }
        surg = {
            "id": sid,
            "date": s_date,
            "patientName": "BN ROBOT ROLLOVER",
            "birthYear": 1968,
            "admissionId": "26009914",
            "surgeryType": "robot",
            "approachType": "robot",
            "robotSystem": "D",
            "robotCaseSlot": "Ca 1",
            "mainSurgeon": 1,
            "diagnosis": "K trực tràng",
            "method": "Phẫu thuật robot cắt đại tràng phải + APR",
            "notes": "",
            "isFirstCase": True,
            "robotCaseId": code,
            "robotSyncMeta": {
                "scheduledApproach": "robot",
                "robotSystem": "D",
                "caseSlot": "Ca 1",
                "robotCaseRevision": meta_rev,
            },
            "episodeId": "ep-269-1001",
        }
        return surg, rc

    def test_01_auto_date_rollover_syncs_revision_and_allows_weekly_patch(self):
        yesterday = _iso_offset(-1)
        surg, rc = self._linked_pair(date_str=yesterday, status="da_xep_robot", rcase_rev=3, meta_rev=3)
        _, db_path = self._setup_env(surgeries=[surg], robot_cases=[rc])
        client = self.sf.app.test_client()
        hdrs = self._headers()

        # Trigger lazy rollover via GET /api/robot/bootstrap
        r_boot = client.get("/api/robot/bootstrap", headers=hdrs)
        self.assertEqual(r_boot.status_code, 200, r_boot.get_data(as_text=True))

        db_after_boot = json.loads(db_path.read_text(encoding="utf-8"))
        rc_after = db_after_boot["robotCases"][0]
        s_after = db_after_boot["surgeries"][0]
        self.assertEqual(rc_after["status"], "da_mo")
        self.assertEqual(rc_after["caseRevision"], 4)
        self.assertEqual(s_after["robotSyncMeta"]["robotCaseRevision"], 4)

        # Now edit surgery on Lịch mổ tuần (what client loads from /api/data!) -> MUST succeed 200 OK
        r_patch = client.patch(
            f"/api/surgeries/{s_after['id']}",
            headers=hdrs,
            data=json.dumps({
                "diagnosis": "K trực tràng giữa đã hóa trị + K manh tràng",
                "robotSyncMeta": s_after["robotSyncMeta"],
            }),
        )
        self.assertEqual(r_patch.status_code, 200, r_patch.get_data(as_text=True))
        body = r_patch.get_json()
        self.assertEqual(body["surgery"]["diagnosis"], "K trực tràng giữa đã hóa trị + K manh tràng")
        self.assertEqual(body["surgery"]["robotSyncMeta"]["robotCaseRevision"], 5)
        self.assertEqual(body["case"]["caseRevision"], 5)

    def test_02_mark_completed_syncs_robot_case_revision(self):
        today = _iso_offset(0)
        surg, rc = self._linked_pair(date_str=today, status="da_xep_robot", rcase_rev=2, meta_rev=2)
        _, db_path = self._setup_env(surgeries=[surg], robot_cases=[rc])
        client = self.sf.app.test_client()
        hdrs = self._headers()

        r_mark = client.patch(
            f"/api/robot/cases/{rc['robotCaseCode']}",
            headers=hdrs,
            data=json.dumps({"action": "mark_completed", "expectedRevision": 2}),
        )
        self.assertEqual(r_mark.status_code, 200, r_mark.get_data(as_text=True))

        db_after = json.loads(db_path.read_text(encoding="utf-8"))
        self.assertEqual(db_after["robotCases"][0]["caseRevision"], 3)
        self.assertEqual(db_after["surgeries"][0]["robotSyncMeta"]["robotCaseRevision"], 3)

        r_patch = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=hdrs,
            data=json.dumps({
                "diagnosis": "K đại tràng phải cập nhật hậu phẫu",
                "robotSyncMeta": db_after["surgeries"][0]["robotSyncMeta"],
            }),
        )
        self.assertEqual(r_patch.status_code, 200, r_patch.get_data(as_text=True))

    def test_03_edit_info_on_da_mo_preserves_status_and_syncs_surgery(self):
        yesterday = _iso_offset(-1)
        surg, rc = self._linked_pair(date_str=yesterday, status="da_mo", rcase_rev=4, meta_rev=4)
        _, db_path = self._setup_env(surgeries=[surg], robot_cases=[rc])
        client = self.sf.app.test_client()
        hdrs = self._headers()

        r_edit = client.patch(
            f"/api/robot/cases/{rc['robotCaseCode']}",
            headers=hdrs,
            data=json.dumps({
                "action": "edit_info",
                "expectedRevision": 4,
                "diagnosis": "K trực tràng sau xạ (edit_info)",
            }),
        )
        self.assertEqual(r_edit.status_code, 200, r_edit.get_data(as_text=True))
        db_after = json.loads(db_path.read_text(encoding="utf-8"))
        rc_after = db_after["robotCases"][0]
        s_after = db_after["surgeries"][0]
        self.assertEqual(rc_after["status"], "da_mo")
        self.assertEqual(rc_after["caseRevision"], 5)
        self.assertEqual(s_after["diagnosis"], "K trực tràng sau xạ (edit_info)")
        self.assertEqual(s_after["robotSyncMeta"]["robotCaseRevision"], 5)

    def test_04_migrate_robot_cases_v2_syncs_post_bump_revision(self):
        future = _iso_offset(5)
        surg, rc = self._linked_pair(date_str=future, status="xuat_vien_cho", rcase_rev=4, meta_rev=4)
        rc["schemaVersion"] = 1
        data_dir, db_path = self._setup_env(surgeries=[surg], robot_cases=[rc])
        db = json.loads(db_path.read_text(encoding="utf-8"))
        catalog = self.eng.load_procedure_catalog(str(data_dir), str(REPO_ROOT))
        cfg = self.eng.get_approval_config(db)

        mig = self.rroutes.migrate_robot_cases_v2(db, catalog=catalog, cfg=cfg, sf_mod=self.sf)
        self.assertEqual(db["robotCases"][0]["schemaVersion"], 2)
        self.assertEqual(db["robotCases"][0]["caseRevision"], 5)
        self.assertEqual(db["surgeries"][0]["robotSyncMeta"]["robotCaseRevision"], 5)
        # linkedOps must carry the post-bump robotCaseRevision == 5
        last_op = [op for op in mig["linkedOps"] if op.get("op") == "upsert_active"][-1]
        self.assertEqual(last_op["record"]["robotSyncMeta"]["robotCaseRevision"], 5)

    def test_05_self_healing_occ_heals_legacy_drift_and_blocks_stale(self):
        yesterday = _iso_offset(-1)
        # Seed DB with legacy drift: rcase.caseRevision=4, surg.robotSyncMeta.robotCaseRevision=3
        surg, rc = self._linked_pair(date_str=yesterday, status="da_mo", rcase_rev=4, meta_rev=3)
        _, db_path = self._setup_env(surgeries=[surg], robot_cases=[rc])
        client = self.sf.app.test_client()
        hdrs = self._headers()

        # Stale client (sent 2 != 3 and != 4) -> 409 + includes serverSurgery
        r_stale = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=hdrs,
            data=json.dumps({"diagnosis": "Cũ", "robotSyncMeta": {"robotCaseRevision": 2}}),
        )
        self.assertEqual(r_stale.status_code, 409)
        j_stale = r_stale.get_json()
        self.assertEqual(j_stale.get("errorCode"), "CASE_REVISION_MISMATCH")
        self.assertIsInstance(j_stale.get("serverSurgery"), dict)

        # Missing robotSyncMeta -> 409 + includes serverSurgery
        r_missing = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=hdrs,
            data=json.dumps({"diagnosis": "Thiếu meta"}),
        )
        self.assertEqual(r_missing.status_code, 409)
        self.assertEqual(r_missing.get_json().get("errorCode"), "CASE_REVISION_MISMATCH")

        # Fresh client (loaded old_meta_rev=3 from /api/data) -> 200 OK & self-heals to 5 == 5
        r_heal = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=hdrs,
            data=json.dumps({
                "diagnosis": "Đã tự chữa lành",
                "robotSyncMeta": {"robotCaseRevision": 3},
            }),
        )
        self.assertEqual(r_heal.status_code, 200, r_heal.get_data(as_text=True))
        j_heal = r_heal.get_json()
        self.assertEqual(j_heal["surgery"]["robotSyncMeta"]["robotCaseRevision"], 5)
        self.assertEqual(j_heal["case"]["caseRevision"], 5)

    def test_06_synced_db_still_hard_blocks_stale_client_occ(self):
        today = _iso_offset(0)
        surg, rc = self._linked_pair(date_str=today, status="da_mo", rcase_rev=5, meta_rev=5)
        self._setup_env(surgeries=[surg], robot_cases=[rc])
        client = self.sf.app.test_client()
        hdrs = self._headers()

        r_stale = client.patch(
            f"/api/surgeries/{surg['id']}",
            headers=hdrs,
            data=json.dumps({"diagnosis": "Tab cũ", "robotSyncMeta": {"robotCaseRevision": 4}}),
        )
        self.assertEqual(r_stale.status_code, 409)
        j = r_stale.get_json()
        self.assertEqual(j.get("errorCode"), "CASE_REVISION_MISMATCH")
        self.assertIsInstance(j.get("serverSurgery"), dict)
        self.assertIsInstance(j.get("serverCase"), dict)

    def test_07_repair_script_dry_run_apply_backup_sha256_compact_and_idempotent(self):
        with tempfile.TemporaryDirectory(prefix="ptdtt_fix269_") as td:
            td_path = pathlib.Path(td)
            db_file = td_path / "db.json"
            bak_dir = td_path / "backups"
            s1, rc1 = self._linked_pair(sid=101, code="RB-2026-0014", date_str="2026-12-04", status="da_mo", rcase_rev=4, meta_rev=3)
            s2, rc2 = self._linked_pair(sid=102, code="RB-2026-0012", date_str="2026-12-10", status="da_xep_robot", rcase_rev=3, meta_rev=3)
            sample_db = {
                "_version": 12,
                "_revisions": {"surgeries": 20, "robotCases": 10},
                "robotCases": [rc1, rc2],
                "surgeries": [s1, s2],
            }
            db_file.write_text(json.dumps(sample_db, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

            # Dry-run must leave file untouched
            self.assertEqual(self.fix_mod.run_cli(["--db", str(db_file), "--dry-run"]), 0)
            after_dry = json.loads(db_file.read_text(encoding="utf-8"))
            self.assertEqual(after_dry["surgeries"][0]["robotSyncMeta"]["robotCaseRevision"], 3)
            self.assertEqual(after_dry["_revisions"]["surgeries"], 20)

            # Apply fixes s1 only, creates backup + matching .sha256, writes compact JSON
            self.assertEqual(self.fix_mod.run_cli(["--db", str(db_file), "--apply", "--backup-dir", str(bak_dir)]), 0)
            raw_after = db_file.read_text(encoding="utf-8")
            self.assertNotIn("\n", raw_after.strip())
            after_apply = json.loads(raw_after)
            self.assertEqual(after_apply["surgeries"][0]["robotSyncMeta"]["robotCaseRevision"], 4)
            self.assertEqual(after_apply["surgeries"][1]["robotSyncMeta"]["robotCaseRevision"], 3)
            self.assertEqual(after_apply["_revisions"]["surgeries"], 21)

            baks = list(bak_dir.glob("db_pre_bug269_*.json"))
            sha_files = list(bak_dir.glob("db_pre_bug269_*.json.sha256"))
            self.assertEqual(len(baks), 1)
            self.assertEqual(len(sha_files), 1)
            expected_sha = hashlib.sha256(baks[0].read_bytes()).hexdigest()
            self.assertTrue(sha_files[0].read_text(encoding="utf-8").startswith(expected_sha))

            # Repeat apply is idempotent (0 changes, no extra backup)
            self.assertEqual(self.fix_mod.run_cli(["--db", str(db_file), "--apply", "--backup-dir", str(bak_dir)]), 0)
            after_repeat = json.loads(db_file.read_text(encoding="utf-8"))
            self.assertEqual(after_repeat["_revisions"]["surgeries"], 21)
            self.assertEqual(len(list(bak_dir.glob("db_pre_bug269_*.json"))), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
