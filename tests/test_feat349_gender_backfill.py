#!/usr/bin/env python3
"""Tests for FEAT-349: 3-tier surgery gender backfill (migration + API + E2E UI)."""
from __future__ import annotations

import copy
import importlib
import json
import os
import pathlib
import socket
import sys
import tempfile
import threading
import unittest

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
import importlib.util
_SPEC = importlib.util.spec_from_file_location("backfill_surgery_gender_2026", REPO_ROOT / "scripts" / "backfill_surgery_gender_2026.py")
_MOD = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MOD)
run_gender_backfill = _MOD.run_gender_backfill


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat349GenderBackfill(unittest.TestCase):
    def test_01_migration_script_rules_and_idempotency(self) -> None:
        db = {
            "robotCases": [
                {"robotCaseCode": "RB-100", "patientName": "Trần Minh A", "birthYear": 1975, "gender": "Nam"},
            ],
            "surgeries": [
                {"id": 1, "date": "2026-10-01", "patientName": "Trần Minh A", "birthYear": 1975, "robotCaseId": "RB-100", "gender": ""},
                {"id": 2, "date": "2026-09-01", "patientName": "Văn Thị Hoa", "birthYear": 1980, "gender": ""},
                {"id": 3, "date": "2026-08-01", "patientName": "Nguyễn Văn Bình", "birthYear": 1965, "gender": ""},
                {"id": 4, "date": "2025-11-01", "patientName": "Lê Minh An", "birthYear": 1990, "gender": ""},
                {"id": 5, "date": "2026-07-01", "patientName": "Nguyễn Văn C", "birthYear": 1970, "gender": "Nữ"},
            ],
            "_revisions": {"surgeries": 1},
        }
        st1 = run_gender_backfill(db, apply_changes=True)
        self.assertEqual(st1["filledRobotSync"], 1)
        self.assertEqual(st1["filledMidThi"], 1)
        self.assertEqual(st1["filledMidVan"], 1)
        self.assertEqual(st1["remainingMissing"], 1)
        self.assertEqual(db["surgeries"][0]["gender"], "Nam")
        self.assertEqual(db["surgeries"][0]["genderSource"], "robot_sync")
        # Surname "Văn" must NOT override middle name "Thị"
        self.assertEqual(db["surgeries"][1]["gender"], "Nữ")
        self.assertEqual(db["surgeries"][1]["genderSource"], "name_rule_high")
        self.assertEqual(db["surgeries"][2]["gender"], "Nam")
        self.assertEqual(db["surgeries"][3]["gender"], "")
        # Existing gender NEVER overwritten
        self.assertEqual(db["surgeries"][4]["gender"], "Nữ")
        self.assertEqual(db["_revisions"]["surgeries"], 2)

        # Idempotent 2nd run
        st2 = run_gender_backfill(db, apply_changes=True)
        self.assertEqual(st2["totalFilled"], 0)
        self.assertEqual(db["_revisions"]["surgeries"], 2)

    def test_02_api_rbac_preview_conflicts_batch_and_ui(self) -> None:
        orig_env = {k: os.environ.get(k) for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")}
        tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat349_")
        tmp = pathlib.Path(tmp_obj.name)
        data_dir = tmp / "data"
        log_dir = tmp / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (data_dir / rel).write_bytes(src.read_bytes())
        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "feat349-test-secret-key-2026-strong"
        os.environ["PTDTT_TESTING"] = "1"

        sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")
        sroutes = importlib.import_module("surgery_approval_routes")
        rroutes = importlib.import_module("robot_schedule_routes")
        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        db_init = {
            "_version": 15,
            "staff": copy.deepcopy(src_db.get("staff") or [])[:8],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [
                {"id": 9901, "date": "2026-11-10", "patientName": "Lê Minh An", "birthYear": 1982, "gender": "", "diagnosis": "Trĩ", "method": "Cắt trĩ", "mainSurgeon": 1},
                {"id": 9902, "date": "2026-11-11", "patientName": "Phạm Thanh Hà", "birthYear": 1978, "gender": "", "diagnosis": "Rò hậu môn", "method": "Cắt rò", "mainSurgeon": 1},
                {"id": 9903, "date": "2025-10-12", "patientName": "Trùng Tên Khác GT", "birthYear": 1970, "gender": "", "diagnosis": "Thoát vị", "method": "TAPP", "mainSurgeon": 1},
            ],
            "robotCases": [],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [],
            "conferences": [],
            "nckhItems": [],
            "notifications": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "robotCases": 1},
        }
        data_file = data_dir / "db.json"
        data_file.write_text(json.dumps(db_init, ensure_ascii=False), encoding="utf-8")
        users = {
            "admin": {"passwordHash": sf._hash_password("StrongAdmin2026!"), "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "doc": {"passwordHash": sf._hash_password("StrongDoc2026!"), "name": "Bác sĩ Thường", "title": "BS.", "role": "Bác sĩ điều trị", "staffId": 7, "isAdmin": False, "isSuperAdmin": False, "isRobotCoordinator": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")
        sf.DATA_DIR = str(data_dir)
        sf.DATA_FILE = str(data_file)
        sf.AUTH_FILE = str(auth_file)
        sf.LOG_DIR = str(log_dir)
        sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        sf._data_lock = sf._CrossProcessLock(sf._DB_LOCK_FILE)
        sf._login_attempts.clear()
        sf.app.config["TESTING"] = True
        sroutes.ensure_approval_bootstrapped(sf)
        rroutes.ensure_robot_bootstrapped(sf)

        port = _free_port()
        srv = make_server("127.0.0.1", port, sf.app, threaded=True)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base_url = f"http://127.0.0.1:{port}"
        client = sf.app.test_client()
        tok_admin = sf._create_jwt("admin", users["admin"])
        tok_doc = sf._create_jwt("doc", users["doc"])

        try:
            # RBAC: non-admin rejected
            r_no = client.post("/api/surgeries/gender-backfill/preview-import", headers={"Authorization": f"Bearer {tok_doc}", "Content-Type": "application/json"}, data=json.dumps({"rows": []}))
            self.assertEqual(r_no.status_code, 403)
            r_no2 = client.post("/api/surgeries/gender-backfill/batch", headers={"Authorization": f"Bearer {tok_doc}", "Content-Type": "application/json"}, data=json.dumps({"updates": [{"id": 9901, "gender": "Nam"}]}))
            self.assertEqual(r_no2.status_code, 403)

            # Preview-import skips conflicting gender entries
            r_prev = client.post(
                "/api/surgeries/gender-backfill/preview-import",
                headers={"Authorization": f"Bearer {tok_admin}", "Content-Type": "application/json"},
                data=json.dumps({"rows": [
                    {"patientName": "Lê Minh An", "birthYear": "1982", "gender": "Nam"},
                    {"patientName": "Trùng Tên Khác GT", "birthYear": "1970", "gender": "Nam"},
                    {"patientName": "Trùng Tên Khác GT", "birthYear": "1970", "gender": "Nữ"},
                ]}),
            )
            self.assertEqual(r_prev.status_code, 200, r_prev.get_data(as_text=True))
            pjson = r_prev.get_json()
            self.assertEqual(pjson["stats"]["matchedMissingCount"], 1)
            self.assertEqual(pjson["stats"]["conflictSkippedCount"], 1)
            self.assertEqual(pjson["previewUpdates"][0]["id"], 9901)

            # Batch save updates atomically and creates backup
            r_bat = client.post(
                "/api/surgeries/gender-backfill/batch",
                headers={"Authorization": f"Bearer {tok_admin}", "Content-Type": "application/json"},
                data=json.dumps({"updates": [{"id": 9901, "gender": "Nam", "source": "his_import"}], "createBackup": True}),
            )
            self.assertEqual(r_bat.status_code, 200)
            bjson = r_bat.get_json()
            self.assertEqual(bjson["updatedCount"], 1)
            self.assertEqual(bjson["remainingMissingCount"], 2)
            self.assertEqual(bjson["surgeriesRevision"], 2)
            self.assertTrue(any(f.startswith("db_before_gender_batch_") for f in os.listdir(data_dir / "backups")))

            # Playwright E2E UI: Admin sees button (còn 2 ca), shortcuts 1 & 2 work, hides at 0
            sess_a = {"staffId": 2, "username": "admin", "name": "Vũ Khương An", "role": "BS Phó trưởng khoa", "title": "BSCKII.", "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "mustChangePassword": False}
            with sync_playwright() as pw:
                browser = pw.chromium.launch(headless=True)
                ctx = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
                ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
                ctx.add_init_script(f"""
                    localStorage.setItem('ptdtt_jwt', {json.dumps(tok_admin)});
                    localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess_a, ensure_ascii=False))});
                    localStorage.setItem('ptdtt_onboarding_done', 'true');
                    localStorage.setItem('ptdtt_icon_guide_seen', '1');
                    localStorage.setItem('ptdtt_theme', 'dark');
                """)
                page = ctx.new_page()
                page.goto(base_url + "/", wait_until="load")
                page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)
                page.evaluate("() => App.navigate('surgery-stats')")
                btn = page.wait_for_selector("#sstats-gender-backfill-btn", timeout=10000)
                self.assertIn("còn 2 ca", btn.inner_text())
                btn.click()
                page.wait_for_selector("#gb-modal-root", timeout=5000)
                # Filter all years so both 2026 & 2025 appear
                page.select_option("#gb-year", "all")
                page.wait_for_timeout(150)
                # Press '2' for first row (9902 -> Nữ), '1' for second row (9903 -> Nam)
                page.keyboard.press("2")
                page.wait_for_timeout(100)
                page.keyboard.press("1")
                page.wait_for_timeout(100)
                save_btn = page.locator("#gb-save-btn")
                self.assertIn("2 ca", save_btn.inner_text())
                save_btn.click()
                page.wait_for_timeout(400)
                # Button auto-hides when 0 missing
                self.assertEqual(page.locator("#sstats-gender-backfill-btn").count(), 0)
                ctx.close()
                browser.close()
        finally:
            srv.shutdown()
            srv.server_close()
            for k, v in orig_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
            tmp_obj.cleanup()


if __name__ == "__main__":
    unittest.main()
