#!/usr/bin/env python3
"""
Verification Suite for FEAT-288:
- Weekly Schedule (`schedules`) diff across 10 positions + `noteItems`, coalesced in SQLite
  `schedule_diff_buffer` (120s debounce) + startup recovery flush.
- Surgery list (`surgeries`) diff via atomic endpoints (`/api/surgeries*`) & collection PUT,
  excluding linked Robot cases, self-edits, past dates, external doctors, and Zero-PHI guarantee.
- SHCM (`shcmSchedule`) & Monthly Plans (`plans`) diff with stratified audience
  (presenter/responsible, doctors, all active staff) and strict SHCM deduplication.
- Scheduled reminder runner (`scripts/run_notification_reminders.py`) across 4 windows
  (19:00, 08:00 7d/2d, 07:30, T-60m), idempotent via `reminder_runs`, `--dry-run`, Pilot push gate.
- Playwright Desktop (1440x900) & Mobile (390x844) Light/Dark #0C1022 Drawer filters, settings,
  and Deep Link navigation (including lazy-loaded `plans` and `research`).
"""

from __future__ import annotations

import base64
import copy
import importlib
import importlib.util
import json
import os
import pathlib
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from datetime import datetime, timedelta

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _gen_vapid_pair() -> tuple[str, str]:
    priv = ec.generate_private_key(ec.SECP256R1())
    raw_priv = priv.private_numbers().private_value.to_bytes(32, "big")
    raw_pub = priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return (
        base64.urlsafe_b64encode(raw_pub).rstrip(b"=").decode("ascii"),
        base64.urlsafe_b64encode(raw_priv).rstrip(b"=").decode("ascii"),
    )


class TestFeat288ModuleNotificationsAndReminders(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in (
                "PTDTT_DATA_DIR",
                "PTDTT_LOG_DIR",
                "JWT_SECRET",
                "PTDTT_TESTING",
                "PTDTT_NOTIF_PILOT_STAFF_IDS",
                "VAPID_PUBLIC_KEY",
                "VAPID_PRIVATE_KEY",
                "VAPID_SUBJECT",
                "PTDTT_PUSH_DISABLED",
                "PTDTT_DISABLE_LOCAL_AUTOLOGIN",
                "PTDTT_SCHEDULE_DEBOUNCE_SEC",
            )
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat288_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
        cls.data_dir = cls.tmp_root / "data"
        cls.log_dir = cls.tmp_root / "logs"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (cls.data_dir / rel).write_bytes(src.read_bytes())

        pub_key, priv_key = _gen_vapid_pair()
        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = "feat288-notif-expand-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = "1,2,3,6,9,45"
        os.environ["VAPID_PUBLIC_KEY"] = pub_key
        os.environ["VAPID_PRIVATE_KEY"] = priv_key
        os.environ["VAPID_SUBJECT"] = "mailto:admin@khoaptdtt.info.vn"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"
        os.environ["PTDTT_SCHEDULE_DEBOUNCE_SEC"] = "0"
        os.environ.pop("PTDTT_PUSH_DISABLED", None)

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.neng = importlib.import_module("notification_engine")
        cls.ndiff = importlib.import_module("notification_diff_engine")
        cls.npush = importlib.import_module("notification_push")
        rem_spec = importlib.util.spec_from_file_location(
            "run_notification_reminders",
            str(REPO_ROOT / "scripts" / "run_notification_reminders.py"),
        )
        cls.rem_runner = importlib.util.module_from_spec(rem_spec)
        assert rem_spec and rem_spec.loader
        rem_spec.loader.exec_module(cls.rem_runner)

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        cls.db_template = {
            "_version": 30,
            "staff": copy.deepcopy(src_db.get("staff") or []),
            "departedStaff": [],
            "rooms": (copy.deepcopy(src_db.get("rooms") or [])[:4]) or [{"id": 1, "name": "Phòng 705", "floor": "T7", "beds": 6, "doctorIds": [1, 2]}],
            "externalDoctors": [{"id": 105, "name": "BS Ngoại Viện 105", "department": "Ngoại"}],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "shcmSchedule": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [],
            "conferences": [],
            "nckhItems": [],
            "tasks": [],
            "notifications": [],
            "robotCases": [],
            "approvalDelegations": [],
            "nextIds": {
                "staff": 100,
                "surgeries": 12000,
                "schedules": 100,
                "plans": 200,
                "shcmSchedule": 100,
                "tasks": 600,
                "notifications": 50,
            },
            "_revisions": {
                "staff": 1,
                "surgeries": 1,
                "surgeriesTrash": 1,
                "schedules": 1,
                "plans": 1,
                "shcmSchedule": 1,
                "tasks": 1,
                "notifications": 1,
                "robotCases": 1,
            },
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(cls.db_template, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat288TestPass2026!")
        cls.users = {
            "nphuu": {"passwordHash": pw_hash, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII.", "role": "BS Trưởng khoa", "staffId": 1, "isAdmin": True, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "vkan": {"passwordHash": pw_hash, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "ntnthuy": {"passwordHash": pw_hash, "name": "Nguyễn Thị Ngọc Thùy", "title": "ThS. ĐD.", "role": "Điều dưỡng trưởng", "staffId": 3, "isAdmin": True, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "vcnguyen": {"passwordHash": pw_hash, "name": "Võ Chí Nguyện", "title": "BSCKII.", "role": "Bác sĩ chính", "staffId": 6, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "thmduc": {"passwordHash": pw_hash, "name": "Trịnh Hoàng Minh Đức", "title": "ThS. BSCKI.", "role": "Bác sĩ chính", "staffId": 9, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "pttminh": {"passwordHash": pw_hash, "name": "Phạm Thị Tuyết Minh", "title": "BSCKI.", "role": "Bác sĩ chính", "staffId": 12, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "nonpilot14": {"passwordHash": pw_hash, "name": "Điều Dưỡng 14", "title": "ĐD.", "role": "Điều dưỡng", "staffId": 14, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
        }
        cls.auth_file = cls.data_dir / "auth.json"
        cls.auth_file.write_text(json.dumps({"users": cls.users}, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(cls.auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True

        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        cls.captured_pushes = []

        def _fake_transport(sub_info, payload_str, vapid_claims, ttl, urgency):
            cls.captured_pushes.append({
                "endpoint": sub_info["endpoint"],
                "payload": json.loads(payload_str),
                "payloadStr": payload_str,
                "ttl": ttl,
                "urgency": urgency,
            })
            return (True, 201, "Created")

        cls.npush.set_push_transport_override(_fake_transport)

        port = _find_free_port()
        cls.srv = make_server("127.0.0.1", port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{port}"
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.ndiff.cancel_schedule_flush_timers()
        cls.npush.set_push_transport_override(None)
        try:
            cls.browser.close()
        except Exception:
            pass
        try:
            cls.pw.stop()
        except Exception:
            pass
        try:
            cls.srv.shutdown()
        except Exception:
            pass
        cls.tmp_root_obj.cleanup()
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val

    def setUp(self) -> None:
        self.ndiff.cancel_schedule_flush_timers()
        self.__class__.captured_pushes.clear()
        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = "1,2,3,6,9,45"
        os.environ["PTDTT_SCHEDULE_DEBOUNCE_SEC"] = "0"
        os.environ.pop("PTDTT_PUSH_DISABLED", None)
        self.sf._login_attempts.clear()
        self.data_file.write_text(json.dumps(self.db_template, ensure_ascii=False, indent=2), encoding="utf-8")
        sqlite_path = self.data_dir / "notifications.sqlite3"
        for p in (sqlite_path, pathlib.Path(str(sqlite_path) + "-wal"), pathlib.Path(str(sqlite_path) + "-shm")):
            if p.exists():
                p.unlink()
        self.client = self.sf.app.test_client()

    def _login_api(self, username: str) -> str:
        res = self.client.post("/api/auth/login", json={"username": username, "password": "Feat288TestPass2026!"})
        self.assertEqual(res.status_code, 200, res.get_json())
        return res.get_json()["token"]

    def _hdr(self, token: str) -> dict:
        return {"Authorization": f"Bearer {token}", "X-Client-Build": "2612070949"}

    def _subscribe_api(self, token: str, endpoint: str) -> None:
        r = self.client.post(
            "/api/notifications/push/subscribe",
            headers=self._hdr(token),
            json={"subscription": {"endpoint": endpoint, "keys": {"p256dh": "k1", "auth": "a1"}}, "platform": "desktop", "userAgentLabel": "Test"},
        )
        self.assertEqual(r.status_code, 200, r.get_json())

    def test_01_schedules_diff_positions_notes_debounce_and_startup_flush(self) -> None:
        tok_nt = self._login_api("ntnthuy")  # staffId=3
        tok_6 = self._login_api("vcnguyen")  # staffId=6 (Pilot)
        self._subscribe_api(tok_6, "https://push.example/pilot-6")

        today_d = self.neng.now_vn_dt().date()
        # Next Monday (at least +7 days) & current week starting today
        cur_mon = today_d - timedelta(days=today_d.weekday())
        cur_end = cur_mon + timedelta(days=6)
        past_mon = cur_mon - timedelta(days=14)
        past_end = past_mon + timedelta(days=6)
        next_mon = cur_mon + timedelta(days=14 if today_d.weekday() >= 5 else 7)
        next_end = next_mon + timedelta(days=6)

        day_toks = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]
        today_tok = day_toks[today_d.weekday()]

        # 1) Test coalesced 120s debounce across two consecutive saves on next week
        os.environ["PTDTT_SCHEDULE_DEBOUNCE_SEC"] = "120"
        wk_next_1 = {
            "id": 10,
            "weekKey": next_mon.isoformat(),
            "startDate": next_mon.isoformat(),
            "endDate": next_end.isoformat(),
            "positions": {"trucKhoa": {"T2_0": 6, "T3_0": 12}},  # 6 Pilot, 12 non-Pilot
            "robotSurgery": [{"caseCode": "RBT-999", "mainSurgeonId": 6}],  # MUST be ignored
            "noteItems": [],
        }
        r1 = self.client.put("/api/data/schedules", headers=self._hdr(tok_nt), json={"items": [wk_next_1], "baseRevision": 1})
        self.assertEqual(r1.status_code, 200, r1.get_json())
        rev = r1.get_json()["revision"]

        # Second save within debounce window adds PK B023 + noteItem with sensitive phone/detail
        wk_next_2 = copy.deepcopy(wk_next_1)
        wk_next_2["positions"]["pkB023"] = {"T4_0": 6}
        wk_next_2["noteItems"] = [
            {
                "id": "note_1",
                "staffIds": [6],
                "type": "leave",
                "days": ["T5"],
                "session": "all",
                "detail": "Bệnh nhân Nguyễn Văn Phi 0909888777 cần giữ bí mật",
                "isAbsence": True,
            }
        ]
        r2 = self.client.put("/api/data/schedules", headers=self._hdr(tok_nt), json={"items": [wk_next_2], "baseRevision": rev})
        self.assertEqual(r2.status_code, 200, r2.get_json())
        rev = r2.get_json()["revision"]

        # Buffer should hold coalesced rows (0 emitted yet)
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            buf_rows = conn.execute("SELECT staff_id, week_key, has_urgent FROM schedule_diff_buffer ORDER BY staff_id").fetchall()
            notif_cnt_before = conn.execute("SELECT COUNT(*) FROM notifications WHERE module = 'schedule'").fetchone()[0]
        self.assertEqual(len(buf_rows), 2)
        self.assertEqual(notif_cnt_before, 0)

        # Simulate restart recovery flushing coalesced buffers
        rec_res = self.npush.recover_pending_pushes_on_startup(str(self.data_dir), enqueue=True)
        self.assertEqual(rec_res["flushedBuffers"], 2)
        self.npush.wait_for_push_idle(3.0)

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            rows = conn.execute(
                "SELECT to_staff_id, priority, push_status, message FROM notifications WHERE module = 'schedule' ORDER BY to_staff_id"
            ).fetchall()
        self.assertEqual(len(rows), 2)
        by_sid = {r[0]: r for r in rows}
        # staffId=6 (Pilot): coalesced 1 notification with important priority; NO raw detail leaked!
        self.assertEqual(by_sid[6][1], "important")
        self.assertNotIn("0909888777", by_sid[6][3])
        self.assertNotIn("Nguyễn Văn Phi", by_sid[6][3])
        self.assertIn("Phân Trực khoa", by_sid[6][3])
        self.assertIn("Thêm thẻ Nghỉ phép", by_sid[6][3])
        # staffId=12 (non-Pilot): SQLite history recorded as skipped_non_pilot, 0 leaked into db.json["notifications"]
        self.assertEqual(by_sid[12][2], "skipped_non_pilot")
        legacy_db = json.loads(self.data_file.read_text(encoding="utf-8"))
        self.assertEqual(len(legacy_db.get("notifications") or []), 0)

        # 2) Today edit (by SuperAdmin vkan=2) with debounce=0 -> urgent; past week edit -> ignored; self edit -> ignored
        tok_an = self._login_api("vkan")
        os.environ["PTDTT_SCHEDULE_DEBOUNCE_SEC"] = "0"
        wk_cur = {
            "id": 11,
            "weekKey": cur_mon.isoformat(),
            "startDate": cur_mon.isoformat(),
            "endDate": cur_end.isoformat(),
            "positions": {"trucKhoa": {f"{today_tok}_0": 6, f"{today_tok}_1": 2}},  # staff 2 is actor -> excluded
            "noteItems": [],
        }
        wk_past = {
            "id": 12,
            "weekKey": past_mon.isoformat(),
            "startDate": past_mon.isoformat(),
            "endDate": past_end.isoformat(),
            "positions": {"trucKhoa": {"T2_0": 9}},
            "noteItems": [],
        }
        r3 = self.client.put(
            "/api/data/schedules",
            headers=self._hdr(tok_an),
            json={"items": [wk_next_2, wk_cur, wk_past], "baseRevision": rev},
        )
        self.assertEqual(r3.status_code, 200, r3.get_json())
        self.npush.wait_for_push_idle(3.0)

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            cur_rows = conn.execute(
                "SELECT to_staff_id, priority, deep_link_ref FROM notifications WHERE module = 'schedule' AND priority = 'urgent'"
            ).fetchall()
        self.assertEqual(len(cur_rows), 1)
        self.assertEqual(cur_rows[0][0], 6)
        self.assertIn(cur_mon.isoformat(), cur_rows[0][2])
        # Ensure staff 9 (past week) and staff 2 (actor) received nothing
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            none_rows = conn.execute("SELECT COUNT(*) FROM notifications WHERE to_staff_id IN (2, 9)").fetchone()[0]
        self.assertEqual(none_rows, 0)

    def test_02_surgeries_diff_atomic_collection_robot_exclusion_sandbox_and_zero_phi(self) -> None:
        tok_an = self._login_api("vkan")  # staffId=2 (SuperAdmin)
        tok_6 = self._login_api("vcnguyen")
        self._subscribe_api(tok_6, "https://push.example/surg-pilot-6")

        today_d = self.neng.now_vn_dt().date()
        today_iso = today_d.isoformat()
        plus4_iso = (today_d + timedelta(days=4)).isoformat()

        # 1) Atomic POST /api/surgeries: mainSurgeon=6, assistSurgeon1=9, assistSurgeon2=105 (external -> skip), actor=2 (skip)
        r_create = self.client.post(
            "/api/surgeries",
            headers=self._hdr(tok_an),
            json={
                "patientName": "TRẦN THỊ BÍ MẬT",
                "birthYear": 1959,
                "phone": "0912345678",
                "diagnosis": "K trực tràng thấp T3N1M0",
                "method": "Phẫu thuật Miles nội soi",
                "approachType": "noisoi",
                "surgeryType": "chuongtrinh",
                "date": today_iso,
                "mainSurgeon": 6,
                "assistSurgeon1": 9,
                "assistSurgeon2": 105,
            },
        )
        self.assertEqual(r_create.status_code, 201, r_create.get_json())
        surg_id = r_create.get_json()["surgery"]["id"]
        self.npush.wait_for_push_idle(3.0)

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            created_rows = conn.execute(
                "SELECT to_staff_id, notif_type, priority, message, deep_link_ref FROM notifications WHERE module = 'surgery' ORDER BY to_staff_id"
            ).fetchall()
        self.assertEqual([(r[0], r[1], r[2]) for r in created_rows], [
            (6, "surgery_case_assigned", "urgent"),
            (9, "surgery_case_assigned", "urgent"),
        ])

        # 2) Atomic PATCH /api/surgeries/<id>: reschedule to +4d and swap assistSurgeon1 from 9 -> 1
        r_patch = self.client.patch(
            f"/api/surgeries/{surg_id}",
            headers=self._hdr(tok_an),
            json={"date": plus4_iso, "assistSurgeon1": 1},
        )
        self.assertEqual(r_patch.status_code, 200, r_patch.get_json())
        self.npush.wait_for_push_idle(3.0)

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            patch_rows = conn.execute(
                "SELECT to_staff_id, notif_type, priority FROM notifications WHERE module = 'surgery' AND id > 2 ORDER BY to_staff_id"
            ).fetchall()
        self.assertEqual(patch_rows, [
            (1, "surgery_case_assigned", "urgent"),     # assigned, old date was today -> urgent
            (6, "surgery_case_rescheduled", "urgent"),  # date changed from today -> urgent
            (9, "surgery_case_unassigned", "urgent"),   # removed from today's case -> urgent
        ])

        # 3) Atomic trash & restore
        r_trash = self.client.post(f"/api/surgeries/{surg_id}/trash", headers=self._hdr(tok_an), json={})
        self.assertEqual(r_trash.status_code, 200, r_trash.get_json())
        r_rest = self.client.post(f"/api/surgeries/{surg_id}/restore", headers=self._hdr(tok_an), json={})
        self.assertEqual(r_rest.status_code, 200, r_rest.get_json())
        self.npush.wait_for_push_idle(3.0)

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            tr_types = [r[0] for r in conn.execute("SELECT DISTINCT notif_type FROM notifications WHERE module = 'surgery' ORDER BY notif_type").fetchall()]
        self.assertEqual(
            tr_types,
            ["surgery_case_assigned", "surgery_case_cancelled", "surgery_case_rescheduled", "surgery_case_restored", "surgery_case_unassigned"],
        )

        # 4) Robot-linked case & Sandbox isolation + Zero-PHI check
        robot_rec = {"id": 12050, "date": plus4_iso, "mainSurgeon": 6, "robotCaseId": "RBT-LINKED-01", "surgeryType": "robot", "patientName": "LÊ VĂN ROBOT", "birthYear": 1970}
        res_rbt = self.ndiff.process_surgery_record_change(str(self.data_dir), self.db_template, action="create", new_rec=robot_rec, actor_staff_id=2, enqueue_push=False)
        self.assertEqual(res_rbt, [])

        sbx_rec = {"id": 12051, "date": plus4_iso, "mainSurgeon": 6, "assistSurgeon1": 2, "surgeryType": "chuongtrinh", "isTestSandboxCase": True, "patientName": "HỒ SƠ TEST SANDBOX", "birthYear": 1980}
        res_sbx = self.ndiff.process_surgery_record_change(str(self.data_dir), self.db_template, action="create", new_rec=sbx_rec, actor_staff_id=3, enqueue_push=False)
        self.assertEqual(len(res_sbx), 1)

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            sbx_targets = conn.execute("SELECT to_staff_id, is_test_sandbox FROM notifications WHERE surgery_id = 12051").fetchall()
            self.assertEqual(sbx_targets, [(2, 1)])
            all_text = " ".join(
                str(x or "")
                for row in conn.execute("SELECT title, message, push_title, push_body, deep_link_ref FROM notifications").fetchall()
                for x in row
            )
        for phi in ("TRẦN THỊ BÍ MẬT", "BÍ MẬT", "1959", "0912345678", "Miles", "T3N1M0"):
            self.assertNotIn(phi, all_text)
        for p in self.captured_pushes:
            for phi in ("TRẦN THỊ BÍ MẬT", "1959", "0912345678", "T3N1M0"):
                self.assertNotIn(phi, p["payloadStr"])

    def test_03_shcm_and_plans_stratified_audiences_and_no_shcm_dup(self) -> None:
        tok_an = self._login_api("vkan")  # staffId=2 (actor)
        today_d = self.neng.now_vn_dt().date()
        future_d = (today_d + timedelta(days=5)).isoformat()
        tomorrow_d = (today_d + timedelta(days=1)).isoformat()

        # 1) Create SHCM item -> presenter (6) gets shcm_presenter_assigned, other active doctors get shcm_schedule_updated (no dup for presenter or actor)
        r_sh1 = self.client.put(
            "/api/data/shcmSchedule",
            headers=self._hdr(tok_an),
            json={
                "items": [
                    {
                        "id": 301,
                        "doctorId": 6,
                        "doctorName": "BSCKII. Võ Chí Nguyện",
                        "presentDate": future_d,
                        "status": "pending",
                        "planId": 401,
                        "title": "Cập nhật điều trị ung thư trực tràng",
                    }
                ],
                "baseRevision": 1,
            },
        )
        self.assertEqual(r_sh1.status_code, 200, r_sh1.get_json())
        rev_sh = r_sh1.get_json()["revision"]

        expected_doctors = self.ndiff.get_active_doctor_staff_ids(self.db_template, today_d.isoformat()) - {2}
        self.assertGreaterEqual(len(expected_doctors), 15)  # 19 doctors - actor 2 = 18

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            sh_rows = conn.execute(
                "SELECT to_staff_id, notif_type FROM notifications WHERE module = 'shcm_plan' ORDER BY to_staff_id"
            ).fetchall()
        self.assertEqual({r[0] for r in sh_rows}, expected_doctors)
        self.assertEqual(len(sh_rows), len(expected_doctors))  # strictly 1 per doctor
        self.assertEqual([r[1] for r in sh_rows if r[0] == 6], ["shcm_presenter_assigned"])

        # 2) PUT plans: shcm-linked plan (id 401) MUST emit 0; consultation plan -> doctors only; meeting plan -> all active staff
        r_pl = self.client.put(
            "/api/data/plans",
            headers=self._hdr(tok_an),
            json={
                "items": [
                    {"id": 401, "date": future_d, "time": "15:30", "type": "training", "source": "shcm", "shcmId": 301, "title": "SHCM synced", "responsible": 6},
                    {"id": 402, "date": tomorrow_d, "time": "10:00", "type": "consultation", "title": "Hội chẩn liên khoa", "responsible": 9},
                    {"id": 403, "date": future_d, "time": "08:00", "type": "meeting", "title": "Giao ban đầu tuần", "responsible": 3},
                ],
                "baseRevision": 1,
            },
        )
        self.assertEqual(r_pl.status_code, 200, r_pl.get_json())

        expected_all = self.ndiff.get_active_internal_staff_ids(self.db_template, today_d.isoformat()) - {2}
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            p401 = conn.execute("SELECT COUNT(*) FROM notifications WHERE deep_link_ref LIKE '%\"planId\": 401%'").fetchone()[0]
            p402 = conn.execute("SELECT to_staff_id, notif_type, priority FROM notifications WHERE deep_link_ref LIKE '%\"planId\": 402%'").fetchall()
            p403 = conn.execute("SELECT to_staff_id, notif_type, priority FROM notifications WHERE deep_link_ref LIKE '%\"planId\": 403%'").fetchall()
        self.assertEqual(p401, 0, "SHCM-linked plan must NOT emit duplicate notification!")
        self.assertEqual({r[0] for r in p402}, expected_doctors)
        self.assertTrue(all(r[2] == "urgent" for r in p402))
        self.assertEqual([r[1] for r in p402 if r[0] == 9], ["plan_responsible_assigned"])
        self.assertEqual({r[0] for r in p403}, expected_all)
        self.assertEqual([r[1] for r in p403 if r[0] == 3], ["plan_responsible_assigned"])
        self.assertTrue(all(r[2] == "important" for r in p403))

        # 3) Cancel SHCM -> emits shcm_cancelled
        r_sh_del = self.client.put("/api/data/shcmSchedule", headers=self._hdr(tok_an), json={"items": [], "baseRevision": rev_sh})
        self.assertEqual(r_sh_del.status_code, 200)
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            c_rows = conn.execute("SELECT COUNT(*) FROM notifications WHERE notif_type = 'shcm_cancelled'").fetchone()[0]
        self.assertEqual(c_rows, len(expected_doctors))

    def test_04_scheduled_reminders_4_windows_idempotent_and_dry_run(self) -> None:
        tok_6 = self._login_api("vcnguyen")
        self._subscribe_api(tok_6, "https://push.example/rem-pilot-6")

        base_d = datetime(2026, 12, 10, 0, 0, tzinfo=self.neng.VN_TZ).date()  # Thursday
        tomorrow_d = base_d + timedelta(days=1)  # Friday T6
        in_2d = base_d + timedelta(days=2)
        in_7d = base_d + timedelta(days=7)
        week_mon = base_d - timedelta(days=base_d.weekday())

        db = copy.deepcopy(self.db_template)
        db["schedules"] = [
            {
                "id": 50,
                "weekKey": week_mon.isoformat(),
                "startDate": week_mon.isoformat(),
                "endDate": (week_mon + timedelta(days=6)).isoformat(),
                "positions": {"trucKhoa": {"T6_0": 6}},  # staff 6 on duty tomorrow
                "noteItems": [],
            }
        ]
        db["surgeries"] = [
            {
                "id": 12901,
                "date": tomorrow_d.isoformat(),
                "mainSurgeon": 6,
                "patientName": "BỆNH NHÂN BÍ MẬT",
                "birthYear": 1964,
                "diagnosis": "Polyp đại tràng",
                "isTestSandboxCase": False,
            }
        ]
        db["shcmSchedule"] = [
            {"id": 601, "doctorId": 6, "doctorName": "BSCKII. Võ Chí Nguyện", "presentDate": base_d.isoformat(), "status": "pending", "planId": 701, "title": "SHCM Hôm Nay"},
            {"id": 602, "doctorId": 6, "doctorName": "BSCKII. Võ Chí Nguyện", "presentDate": in_2d.isoformat(), "status": "pending", "title": ""},
            {"id": 603, "doctorId": 9, "doctorName": "ThS. BSCKI. Trịnh Hoàng Minh Đức", "presentDate": in_7d.isoformat(), "status": "pending", "title": "Chuyên đề 7 ngày"},
        ]
        db["plans"] = [
            {"id": 701, "date": base_d.isoformat(), "time": "15:30", "type": "training", "source": "shcm", "shcmId": 601, "location": "Hội trường Khoa", "title": "SHCM Hôm Nay"},
            {"id": 702, "date": base_d.isoformat(), "time": "10:00", "type": "meeting", "location": "Phòng giao ban", "title": "Họp giao ban toàn khoa"},
            {"id": 703, "date": tomorrow_d.isoformat(), "time": "14:00", "type": "consultation", "location": "P.705", "title": "Hội chẩn ca khó"},
        ]
        self.data_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")

        # Dry-run at 19:00 must create 0 SQLite rows
        dry_res = self.rem_runner.run_reminders(
            str(self.data_dir),
            now_dt=datetime(2026, 12, 10, 19, 5, tzinfo=self.neng.VN_TZ),
            dry_run=True,
        )
        self.assertTrue(dry_res["ok"])
        self.assertGreater(dry_res["createdCount"], 0)
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM notifications").fetchone()[0], 0)

        # Real runs across all 4 time windows (using test override transport already active in cls)
        r_0730 = self.rem_runner.run_reminders(str(self.data_dir), now_dt=datetime(2026, 12, 10, 7, 32, tzinfo=self.neng.VN_TZ))
        r_0800 = self.rem_runner.run_reminders(str(self.data_dir), now_dt=datetime(2026, 12, 10, 8, 5, tzinfo=self.neng.VN_TZ))
        r_t60_plan = self.rem_runner.run_reminders(str(self.data_dir), now_dt=datetime(2026, 12, 10, 9, 0, tzinfo=self.neng.VN_TZ))  # 60m before 10:00
        r_t60_shcm = self.rem_runner.run_reminders(str(self.data_dir), now_dt=datetime(2026, 12, 10, 14, 30, tzinfo=self.neng.VN_TZ))  # 60m before 15:30
        r_1900 = self.rem_runner.run_reminders(str(self.data_dir), now_dt=datetime(2026, 12, 10, 19, 0, tzinfo=self.neng.VN_TZ))

        self.assertIn(f"shcm_day_morning:601:{base_d.isoformat()}", r_0730["runsClaimed"])
        self.assertIn(f"shcm_prep:602:2d:{in_2d.isoformat()}", r_0800["runsClaimed"])
        self.assertIn(f"shcm_prep:603:7d:{in_7d.isoformat()}", r_0800["runsClaimed"])
        self.assertIn(f"event_t60:plan:702:{base_d.isoformat()}:10:00", r_t60_plan["runsClaimed"])
        self.assertIn(f"event_t60:shcm:601:{base_d.isoformat()}:15:30", r_t60_shcm["runsClaimed"])
        self.assertIn(f"daily_tomorrow_digest:{tomorrow_d.isoformat()}", r_1900["runsClaimed"])

        # Re-running 19:00 and 14:30 MUST emit 0 new notifications (idempotent reminder_runs)
        r_1900_dup = self.rem_runner.run_reminders(str(self.data_dir), now_dt=datetime(2026, 12, 10, 19, 10, tzinfo=self.neng.VN_TZ))
        r_t60_dup = self.rem_runner.run_reminders(str(self.data_dir), now_dt=datetime(2026, 12, 10, 14, 35, tzinfo=self.neng.VN_TZ))
        self.assertEqual(r_1900_dup["createdCount"], 0)
        self.assertEqual(r_t60_dup["createdCount"], 0)

        # Verify Zero-PHI on tomorrow digest + Push only went to Pilot staff 6
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            dig6 = conn.execute(
                "SELECT message FROM notifications WHERE notif_type = 'reminder_tomorrow_digest' AND to_staff_id = 6"
            ).fetchone()[0]
            non_pilot_sent = conn.execute(
                "SELECT COUNT(*) FROM notifications WHERE to_staff_id = 14 AND push_status = 'sent'"
            ).fetchone()[0]
        self.assertIn("Trực khoa", dig6)
        self.assertIn("Mổ chính 1 ca", dig6)
        self.assertIn("Hội chẩn", dig6)
        self.assertNotIn("BỆNH NHÂN BÍ MẬT", dig6)
        self.assertEqual(non_pilot_sent, 0)
        self.assertGreaterEqual(len(self.captured_pushes), 4)

    def test_05_playwright_drawer_chips_settings_deeplinks_light_dark(self) -> None:
        today_d = self.neng.now_vn_dt().date()
        next_mon = today_d - timedelta(days=today_d.weekday()) + timedelta(days=7)
        surg_day = (today_d + timedelta(days=3)).isoformat()
        plan_day = (today_d + timedelta(days=6)).isoformat()

        # Seed 4 notifications for staffId=2 (vkan)
        n_sched = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            module="schedule",
            notif_type="schedule_week_updated",
            priority="important",
            title="Cập nhật Phân công tuần",
            message=f"Lịch tuần {next_mon.isoformat()}: Phân Trực BCN.",
            deep_link_tab="schedule",
            deep_link_ref={"weekKey": next_mon.isoformat(), "date": next_mon.isoformat()},
            enqueue_push=False,
        )
        n_surg = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            module="surgery",
            notif_type="surgery_case_assigned",
            priority="urgent",
            title="Phân công ca mổ mới",
            message=f"Phân công PTV chính ngày {surg_day}.",
            deep_link_tab="surgery",
            deep_link_ref={"surgeryId": 12001, "surgeryDate": surg_day},
            enqueue_push=False,
        )
        n_plan = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            module="shcm_plan",
            notif_type="plan_created",
            priority="important",
            title="Giao ban mới",
            message=f"Giao ban khoa ngày {plan_day}.",
            deep_link_tab="plans",
            deep_link_ref={"planId": 88, "date": plan_day},
            enqueue_push=False,
        )
        n_shcm = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            module="shcm_plan",
            notif_type="shcm_schedule_updated",
            priority="important",
            title="Lịch SHCM mới",
            message="Lịch SHCM sắp diễn ra.",
            deep_link_tab="research",
            deep_link_ref={"shcmId": 99, "presentDate": plan_day},
            enqueue_push=False,
        )

        # Desktop 1440x900 Light: verify chips, settings toggles & deep links across all 3 new modules
        ctx = self.browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
        page = ctx.new_page()
        page.add_init_script("(() => { localStorage.setItem('ptdtt_disable_tutorials', '1'); localStorage.setItem('ptdtt_onboarding_done', 'true'); localStorage.setItem('ptdtt_icon_guide_seen', '1'); })();")
        page.goto(self.base_url, wait_until="domcontentloaded")
        page.wait_for_selector("#login-username", timeout=8000)
        page.fill("#login-username", "vkan")
        page.fill("#login-password", "Feat288TestPass2026!")
        page.click("button.login-btn")
        page.wait_for_selector("#notif-bell-desktop", timeout=10000)
        page.wait_for_function("() => typeof Notifications !== 'undefined' && Notifications._pilotHydrated === true", timeout=8000)

        page.click("#notif-bell-desktop")
        page.wait_for_selector("#notif-drawer", timeout=5000)
        chip_texts = page.locator(".notif-filter-chip").all_inner_texts()
        self.assertIn("Lịch tuần", chip_texts)
        self.assertIn("Lịch mổ", chip_texts)
        self.assertIn("SHCM & KH", chip_texts)

        # Check Settings view has 6 module toggles
        page.click(".notif-drawer-actions .notif-icon-btn[title*='Cài đặt']")
        page.wait_for_selector(".notif-settings-body", timeout=5000)
        settings_txt = page.locator(".notif-settings-body").inner_text()
        self.assertIn("Lịch phân công tuần", settings_txt)
        self.assertIn("Danh sách ca mổ tuần", settings_txt)
        self.assertIn("SHCM & Kế hoạch tháng", settings_txt)
        page.click(".notif-drawer-title-row button[aria-label='Quay lại']")
        page.wait_for_selector(".notif-filter-bar", timeout=4000)

        # Deep Link 1: schedule -> jumps to next_mon weekKey
        page.click(f".notif-v2-item[data-notif-id='{n_sched['id']}']")
        page.wait_for_function(
            f"() => typeof App !== 'undefined' && App.currentPage === 'schedule' && SchedulePage.getWeekKey(SchedulePage.getWeekDates(SchedulePage.weekOffset)) === '{next_mon.isoformat()}'",
            timeout=6000,
        )

        # Deep Link 2: surgery -> jumps to surg_day
        page.click("#notif-bell-desktop")
        page.wait_for_selector(f".notif-v2-item[data-notif-id='{n_surg['id']}']", timeout=4000)
        page.click(f".notif-v2-item[data-notif-id='{n_surg['id']}']")
        page.wait_for_function(
            f"() => typeof App !== 'undefined' && App.currentPage === 'surgery' && SurgeryPage._selectedDayStr === '{surg_day}'",
            timeout=6000,
        )

        # Deep Link 3: shcm_plan (plan_created) -> lazy-loads PlansPage & selects plan_day
        page.click("#notif-bell-desktop")
        page.wait_for_selector(f".notif-v2-item[data-notif-id='{n_plan['id']}']", timeout=4000)
        page.click(f".notif-v2-item[data-notif-id='{n_plan['id']}']")
        page.wait_for_function(
            f"() => typeof App !== 'undefined' && App.currentPage === 'plans' && typeof PlansPage !== 'undefined' && PlansPage.selectedDate === '{plan_day}'",
            timeout=8000,
        )

        # Deep Link 4: shcm_plan (shcm_schedule_updated) -> lazy-loads ResearchPage
        page.click("#notif-bell-desktop")
        page.wait_for_selector(f".notif-v2-item[data-notif-id='{n_shcm['id']}']", timeout=4000)
        page.click(f".notif-v2-item[data-notif-id='{n_shcm['id']}']")
        page.wait_for_function(
            "() => typeof App !== 'undefined' && App.currentPage === 'research' && typeof ResearchPage !== 'undefined'",
            timeout=8000,
        )
        ctx.close()

        # Mobile 390x844 Light & Dark #0C1022 UX check (0px horizontal overflow, >=44px tap targets)
        for theme in ("light", "dark"):
            ctx_m = self.browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
            ctx_m.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
            page_m = ctx_m.new_page()
            page_m.add_init_script(f"(() => {{ localStorage.setItem('ptdtt_disable_tutorials', '1'); localStorage.setItem('ptdtt_onboarding_done', 'true'); localStorage.setItem('ptdtt_icon_guide_seen', '1'); localStorage.setItem('ptdtt_theme', '{theme}'); }})();")
            page_m.goto(self.base_url, wait_until="domcontentloaded")
            page_m.wait_for_selector("#login-username", timeout=8000)
            page_m.fill("#login-username", "vkan")
            page_m.fill("#login-password", "Feat288TestPass2026!")
            page_m.click("button.login-btn")
            page_m.wait_for_selector("#notif-bell-mobile", timeout=10000)
            page_m.wait_for_function("() => typeof Notifications !== 'undefined' && Notifications._pilotHydrated === true", timeout=8000)
            page_m.click("#notif-bell-mobile")
            page_m.wait_for_selector("#notif-drawer", timeout=5000)
            audit = page_m.evaluate(
                """() => {
                    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
                    const drawer = document.getElementById('notif-drawer');
                    const chipSmall = Array.from(drawer.querySelectorAll('.notif-filter-chip')).filter(c => c.getBoundingClientRect().height < 44).length;
                    return { docOverflow, chipSmall };
                }"""
            )
            self.assertLessEqual(audit["docOverflow"], 0, f"Overflow in {theme}: {audit}")
            self.assertEqual(audit["chipSmall"], 0, f"Chip <44px in {theme}: {audit}")
            ctx_m.close()

    def test_06_feat328_multi_item_digest_schedule_buffer_and_push_size_guard(self) -> None:
        tok_6 = self._login_api("vcnguyen")
        self._subscribe_api(tok_6, "https://push.example/feat328-pilot-6")

        base_d = datetime(2026, 12, 17, 19, 10, tzinfo=self.neng.VN_TZ)
        tomorrow_d = base_d.date() + timedelta(days=1)  # 2026-12-18 (Friday T6)
        week_mon = tomorrow_d - timedelta(days=tomorrow_d.weekday())

        db = copy.deepcopy(self.db_template)
        db["schedules"] = [
            {
                "id": 61,
                "weekKey": week_mon.isoformat(),
                "startDate": week_mon.isoformat(),
                "endDate": (week_mon + timedelta(days=6)).isoformat(),
                "positions": {
                    "trucKhoa": {"T6_0": 6},
                    "sieuAm": {"T6_0": 6},
                    "pkB023": {"T6_0": 6},
                },
                "noteItems": [
                    {"id": "n1", "days": ["T6"], "type": "training", "staffIds": [6]},
                ],
            }
        ]
        db["surgeries"] = [
            {
                "id": 13001,
                "date": tomorrow_d.isoformat(),
                "mainSurgeon": 6,
                "patientName": "BN BẢO MẬT PHI",
                "birthYear": 1970,
                "diagnosis": "U đại tràng",
                "isTestSandboxCase": False,
            }
        ]
        db["plans"] = [
            {"id": 801, "date": tomorrow_d.isoformat(), "time": "08:00", "type": "meeting", "title": "Giao ban khoa"},
            {"id": 802, "date": tomorrow_d.isoformat(), "time": "10:30", "type": "consultation", "title": "Hội chẩn chuyên môn"},
        ]
        db["shcmSchedule"] = [
            {"id": 901, "doctorId": 6, "doctorName": "BSCKII. Võ Chí Nguyện", "presentDate": tomorrow_d.isoformat(), "status": "pending", "title": "Báo cáo ca lâm sàng"}
        ]
        self.data_file.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")

        self.captured_pushes.clear()
        res = self.rem_runner.run_reminders(str(self.data_dir), now_dt=base_d)
        self.assertTrue(res["ok"])

        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                "SELECT id, message, deep_link_ref FROM notifications WHERE notif_type = 'reminder_tomorrow_digest' AND to_staff_id = 6"
            ).fetchone()
        self.assertIsNotNone(row)
        self.assertIn("(+3 mục)", row["message"])  # 8 items -> 5 in message preview + (+3 mục)
        ref = json.loads(row["deep_link_ref"])
        items = ref.get("items") or []
        self.assertEqual(len(items), 8, f"Expected all 8 digest items persisted, got: {items}")
        self.assertEqual({it["group"] for it in items}, {"schedule", "surgery", "plan", "shcm"})
        self.assertNotIn("BẢO MẬT PHI", row["deep_link_ref"])

        digest_pushes = [p for p in self.captured_pushes if p["payload"].get("notifId") == row["id"]]
        self.assertEqual(len(digest_pushes), 1)
        push_payload = digest_pushes[0]["payload"]
        self.assertNotIn("items", push_payload["deepLink"])
        self.assertEqual(push_payload["deepLink"].get("itemCount"), 8)
        self.assertLess(len(digest_pushes[0]["payloadStr"].encode("utf-8")), 1024)

        # Verify schedule_diff_buffer persists 100% multi-day deltas in deep_link_ref.items while keeping push < 1024B
        deltas = [
            {"date": (week_mon + timedelta(days=i)).isoformat(), "summary": f"Thứ {i + 2}: Phân công mục {i + 1}"}
            for i in range(5)
        ]
        now_iso = datetime(2026, 12, 17, 20, 0, tzinfo=self.neng.VN_TZ).isoformat(timespec="seconds")
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            conn.execute(
                """
                INSERT INTO schedule_diff_buffer (staff_id, week_key, actor_staff_id, first_seen_at, updated_at, flush_after_ts, has_urgent, deltas_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (6, week_mon.isoformat(), 2, now_iso, now_iso, now_iso, 0, json.dumps(deltas, ensure_ascii=False)),
            )
            conn.commit()
        self.captured_pushes.clear()
        flush_res = self.ndiff.flush_due_schedule_buffers(
            str(self.data_dir),
            force_all=True,
            now_dt=datetime(2026, 12, 17, 20, 5, tzinfo=self.neng.VN_TZ),
            push_enqueuer=self.npush.dispatch_notification_push_sync,
        )
        self.assertEqual(flush_res["count"], 1)
        with sqlite3.connect(self.neng.get_sqlite_path(str(self.data_dir))) as conn:
            conn.row_factory = sqlite3.Row
            srow = conn.execute(
                "SELECT id, deep_link_ref FROM notifications WHERE notif_type = 'schedule_week_updated' AND to_staff_id = 6 ORDER BY id DESC LIMIT 1"
            ).fetchone()
        sref = json.loads(srow["deep_link_ref"])
        self.assertEqual(len(sref.get("items") or []), 5)
        sched_pushes = [p for p in self.captured_pushes if p["payload"].get("notifId") == srow["id"]]
        self.assertEqual(len(sched_pushes), 1)
        self.assertNotIn("items", sched_pushes[0]["payload"]["deepLink"])
        self.assertEqual(sched_pushes[0]["payload"]["deepLink"].get("itemCount"), 5)
        self.assertLess(len(sched_pushes[0]["payloadStr"].encode("utf-8")), 1024)


if __name__ == "__main__":
    unittest.main(verbosity=2)
