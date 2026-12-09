#!/usr/bin/env python3
"""
Verification Suite for FEAT-305: Remember default login username on personal device
when 'Ghi nhớ thiết bị này' is checked (Zero-password storage, Face ID 1-tap friendly).
"""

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


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat305RememberDefaultUsername(unittest.TestCase):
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
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat305_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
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
        os.environ["JWT_SECRET"] = "feat305-remember-username-secret-2026"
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

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        cls.db_template = {
            "_version": 20,
            "staff": copy.deepcopy(src_db.get("staff") or [
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "color": "#1D2357", "status": "active"},
                {"id": 6, "name": "Võ Chí Nguyện", "title": "BSCKII.", "role": "Bác sĩ chính", "color": "#1878B4", "status": "active"},
            ]),
            "departedStaff": [],
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": {},
            "shcmSchedule": [],
            "plans": [],
            "surgeries": [],
            "surgeriesTrash": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [],
            "robotCases": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "tasks": 600, "notifications": 20},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "tasks": 1, "notifications": 1, "robotCases": 1},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(cls.db_template, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.test_pass = "Feat305TestPass2026!"
        pw_hash = cls.sf._hash_password(cls.test_pass)
        cls.users = {
            "vkan": {
                "passwordHash": pw_hash,
                "name": "Vũ Khương An",
                "title": "BSCKII.",
                "role": "BS Phó trưởng khoa",
                "staffId": 2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "isRobotCoordinator": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "vcnguyen": {
                "passwordHash": pw_hash,
                "name": "Võ Chí Nguyện",
                "title": "BSCKII.",
                "role": "Bác sĩ chính",
                "staffId": 6,
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
        }
        cls.auth_file = cls.data_dir / "auth.json"
        cls.auth_file.write_text(json.dumps({"users": cls.users}, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(cls.auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._DATA_SNAPSHOT_CACHE.clear()
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True

        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

        cls.server_port = _find_free_port()
        cls.httpd = make_server("127.0.0.1", cls.server_port, cls.sf.app, threaded=True)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.base_url = f"http://127.0.0.1:{cls.server_port}"

    @classmethod
    def tearDownClass(cls) -> None:
        for fn in (cls.httpd.shutdown, cls.httpd.server_close):
            try:
                fn()
            except Exception:
                pass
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

    def setUp(self) -> None:
        self.data_file.write_text(json.dumps(self.db_template, ensure_ascii=False, indent=2), encoding="utf-8")
        self.auth_file.write_text(json.dumps({"users": self.users}, ensure_ascii=False, indent=2), encoding="utf-8")
        self.sf._DATA_SNAPSHOT_CACHE.clear()
        self.sf._login_attempts.clear()

    def test_01_remember_username_prefill_focus_zero_password_and_switch(self) -> None:
        ctx = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            service_workers="block",
        )
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        ctx.route("**/api/auth/local-session", lambda r: r.fulfill(status=200, content_type="application/json", body='{"success":false}'))
        try:
            page = ctx.new_page()
            cerrs, perrs = [], []
            page.on("console", lambda m: cerrs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
            page.on("pageerror", lambda e: perrs.append(str(e)))

            # 1) Fresh visit -> username empty, remember unchecked, no clear button
            page.goto(self.base_url + "/", wait_until="load", timeout=15000)
            page.wait_for_selector("#login-form", state="visible", timeout=8000)
            self.assertEqual(page.input_value("#login-username"), "")
            self.assertFalse(page.is_checked("#login-remember"))
            self.assertEqual(page.locator("#login-clear-remembered-btn").count(), 0)

            # 2) Login as vkan with 'Ghi nhớ thiết bị này' checked -> stores ONLY username (ZERO password!)
            page.fill("#login-username", "vkan")
            page.fill("#login-password", self.test_pass)
            page.check("#login-remember")
            page.click("#login-form button[type='submit']")
            page.wait_for_selector("#dashboard-page", state="visible", timeout=10000)

            storage_check = page.evaluate(
                """(pw) => {
                    const ls = Object.keys(localStorage).map(k => k + '=' + localStorage.getItem(k)).join('|');
                    const ss = Object.keys(sessionStorage).map(k => k + '=' + sessionStorage.getItem(k)).join('|');
                    return {
                        remUser: localStorage.getItem('ptdtt_remembered_username'),
                        pwInLs: ls.includes(pw),
                        pwInSs: ss.includes(pw),
                    };
                }""",
                self.test_pass,
            )
            self.assertEqual(storage_check["remUser"], "vkan")
            self.assertFalse(storage_check["pwInLs"])
            self.assertFalse(storage_check["pwInSs"])

            # 3) Simulate iPhone Home Screen reopen after JWT expiry -> prefills vkan, checks box, focuses password, shows 'Đổi tài khoản'
            page.evaluate("() => { localStorage.removeItem('ptdtt_jwt'); sessionStorage.removeItem('ptdtt_jwt'); }")
            page.goto(self.base_url + "/", wait_until="load", timeout=15000)
            page.wait_for_selector("#login-form", state="visible", timeout=8000)
            page.wait_for_timeout(80)
            reopen_state = page.evaluate("""() => ({
                user: document.getElementById('login-username')?.value || '',
                remember: Boolean(document.getElementById('login-remember')?.checked),
                hasClear: Boolean(document.getElementById('login-clear-remembered-btn')),
                activeId: document.activeElement ? document.activeElement.id : '',
            })""")
            self.assertEqual(reopen_state["user"], "vkan")
            self.assertTrue(reopen_state["remember"])
            self.assertTrue(reopen_state["hasClear"])
            self.assertEqual(reopen_state["activeId"], "login-password")

            # 4) Click 'Đổi tài khoản' -> clears remembered user, empties input, unchecks box
            page.click("#login-clear-remembered-btn")
            cleared_state = page.evaluate("""() => ({
                remStorage: localStorage.getItem('ptdtt_remembered_username'),
                user: document.getElementById('login-username')?.value || '',
                remember: Boolean(document.getElementById('login-remember')?.checked),
                hasClear: Boolean(document.getElementById('login-clear-remembered-btn')),
            })""")
            self.assertIsNone(cleared_state["remStorage"])
            self.assertEqual(cleared_state["user"], "")
            self.assertFalse(cleared_state["remember"])
            self.assertFalse(cleared_state["hasClear"])

            # 5) Login WITHOUT checking remember -> does not store ptdtt_remembered_username
            page.fill("#login-username", "vcnguyen")
            page.fill("#login-password", self.test_pass)
            page.click("#login-form button[type='submit']")
            page.wait_for_selector("#dashboard-page", state="visible", timeout=10000)
            self.assertIsNone(page.evaluate("() => localStorage.getItem('ptdtt_remembered_username')"))

            self.assertEqual(cerrs, [], f"Console errors: {cerrs}")
            self.assertEqual(perrs, [], f"Page errors: {perrs}")
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
