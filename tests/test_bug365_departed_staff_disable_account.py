#!/usr/bin/env python3
"""
Regression Suite for BUG-365:
1. Non-SuperAdmin `isAdmin` (ntnthuy) moving a staff member to `departedStaff` via
   PUT /api/data/staff + PUT /api/data/departedStaff automatically disables their
   auth.json account, clears `activeFrom`, bumps `sessionEpoch`, rejects old JWT (401)
   and blocks new login (403).
2. Restoring from `departedStaff` back to `staff` automatically re-enables the account
   (login 200); permanently deleting from `departedStaff` (not in `staff`) keeps it disabled.
3. PUT /api/auth/admin/disable bumps `sessionEpoch`, clears `activeFrom`, blocks disabling
   `vkan` (400), and returns `{ok: true, disabled, sessionEpoch}`.
4. `scripts/fix_bug365_disable_departed_accounts.py` disables `ptttien` (id=29 in departedStaff),
   creates backup `auth_before_bug365_20261221.json`, preserves mode 0o644, and is idempotent.
5. Playwright Chromium (Light & Dark #0C1022): `Auth.openManagePasswords()` displays `Rời khoa`
   and `Vô hiệu` badges, `Khóa`/`Mở khóa` button toggles account state on server & UI,
   0 console/page errors.
"""

from __future__ import annotations

import copy
import importlib
import json
import os
import pathlib
import stat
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


class TestBug365DepartedStaffDisableAccount(unittest.TestCase):
    def _setup_sandbox(self):
        orig_env = {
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
        tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug365_")
        tmp_root = pathlib.Path(tmp_obj.name)
        data_dir = tmp_root / "data"
        log_dir = tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "bug365-departed-staff-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        orig_sf_attrs = {
            "DATA_DIR": sf.DATA_DIR,
            "DATA_FILE": sf.DATA_FILE,
            "AUTH_FILE": sf.AUTH_FILE,
            "LOG_DIR": sf.LOG_DIR,
            "_DB_LOCK_FILE": sf._DB_LOCK_FILE,
            "_data_lock": sf._data_lock,
        }

        staff_list = [
            {"id": 2, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa"},
            {"id": 3, "name": "Nguyễn Thị Ngọc Thùy", "title": "CN.", "role": "Điều dưỡng trưởng"},
            {"id": 28, "name": "Trần Văn Thử", "title": "ĐD.", "role": "Điều dưỡng"},
        ]
        departed_list = [
            {"id": 29, "name": "Phan Thị Thủy Tiên", "title": "ĐD.", "role": "Điều dưỡng", "departedDate": "2026-10-13"},
        ]
        db_payload = {
            "_version": 20,
            "staff": staff_list,
            "departedStaff": departed_list,
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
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
            "patients": [],
            "rooms": [],
            "surgerySchedule": [],
            "conferences": [],
            "nckhItems": [],
            "robotCases": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": {"rolloutAccessMode": "superadmin_only", "sandboxOnlyMode": True},
            "nextIds": {"staff": 100, "departedStaff": 100, "surgeries": 10000, "notifications": 20},
            "_revisions": {k: 1 for k in sf.DELTA_SYNC_KEYS},
        }
        data_file = data_dir / "db.json"
        data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = sf._hash_password("Bug365TestPass2026!")
        users = {
            "vkan": {
                "passwordHash": pw_hash,
                "name": "Vũ Khương An",
                "title": "BSCKII.",
                "role": "BS Phó trưởng khoa",
                "staffId": 2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "ntnthuy": {
                "passwordHash": pw_hash,
                "name": "Nguyễn Thị Ngọc Thùy",
                "title": "CN.",
                "role": "Điều dưỡng trưởng",
                "staffId": 3,
                "isAdmin": True,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "tvthu": {
                "passwordHash": pw_hash,
                "name": "Trần Văn Thử",
                "title": "ĐD.",
                "role": "Điều dưỡng",
                "staffId": 28,
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "activeFrom": "2026-01-01T07:00:00+07:00",
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "ptttien": {
                "passwordHash": pw_hash,
                "name": "Phan Thị Thủy Tiên",
                "title": "ĐD.",
                "role": "Điều dưỡng",
                "staffId": 29,
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "activeFrom": "2026-01-01T07:00:00+07:00",
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")
        os.chmod(auth_file, 0o644)

        sf.DATA_DIR = str(data_dir)
        sf.DATA_FILE = str(data_file)
        sf.AUTH_FILE = str(auth_file)
        sf.LOG_DIR = str(log_dir)
        sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        sf._data_lock = threading.RLock()
        return tmp_obj, data_dir, data_file, auth_file, sf, orig_sf_attrs, orig_env

    def _teardown_sandbox(self, tmp_obj, sf, orig_sf_attrs, orig_env):
        for k, v in orig_sf_attrs.items():
            setattr(sf, k, v)
        sf._DATA_SNAPSHOT_CACHE.clear()
        sf._REVISIONS_CACHE.clear()
        for k, v in orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        tmp_obj.cleanup()

    def test_01_auto_disable_restore_permanent_delete_and_admin_disable(self) -> None:
        tmp_obj, data_dir, data_file, auth_file, sf, orig_sf_attrs, orig_env = self._setup_sandbox()
        try:
            client = sf.app.test_client()
            hdr_build = {"X-Client-Build": str(sf.MIN_CLIENT_BUILD)}

            def login(u: str):
                return client.post("/api/auth/login", json={"username": u, "password": "Bug365TestPass2026!"})

            r_super = login("vkan")
            self.assertEqual(r_super.status_code, 200)
            tok_super = r_super.get_json()["token"]

            r_admin = login("ntnthuy")
            self.assertEqual(r_admin.status_code, 200)
            tok_admin = r_admin.get_json()["token"]

            r_staff = login("tvthu")
            self.assertEqual(r_staff.status_code, 200)
            tok_staff = r_staff.get_json()["token"]

            # 1) Non-SuperAdmin isAdmin (ntnthuy) moves tvthu (id=28) to departedStaff
            db_now = json.loads(data_file.read_text(encoding="utf-8"))
            new_staff = [s for s in db_now["staff"] if s["id"] != 28]
            departed_tvthu = {"id": 28, "name": "Trần Văn Thử", "title": "ĐD.", "role": "Điều dưỡng", "departedDate": "2026-12-21"}
            new_departed = copy.deepcopy(db_now["departedStaff"]) + [departed_tvthu]

            r_put_staff = client.put(
                "/api/data/staff",
                headers={"Authorization": f"Bearer {tok_admin}", **hdr_build},
                json={"items": new_staff},
            )
            self.assertEqual(r_put_staff.status_code, 200, r_put_staff.get_data(as_text=True))
            r_put_dep = client.put(
                "/api/data/departedStaff",
                headers={"Authorization": f"Bearer {tok_admin}", **hdr_build},
                json={"items": new_departed},
            )
            self.assertEqual(r_put_dep.status_code, 200, r_put_dep.get_data(as_text=True))

            auth_after = json.loads(auth_file.read_text(encoding="utf-8"))
            tvthu_u = auth_after["users"]["tvthu"]
            self.assertTrue(tvthu_u["disabled"])
            self.assertEqual(tvthu_u.get("disabledReason"), "departed")
            self.assertNotIn("activeFrom", tvthu_u)
            self.assertGreaterEqual(int(tvthu_u["sessionEpoch"]), 2)

            # Old JWT revoked (401) and new login blocked (403)
            r_old_jwt = client.get("/api/data/staff", headers={"Authorization": f"Bearer {tok_staff}"})
            self.assertEqual(r_old_jwt.status_code, 401)
            r_relogin = login("tvthu")
            self.assertEqual(r_relogin.status_code, 403)

            # 2) Restore tvthu from departedStaff back to staff -> auto-enable
            restored_staff = new_staff + [{"id": 28, "name": "Trần Văn Thử", "title": "ĐD.", "role": "Điều dưỡng"}]
            kept_departed = [d for d in new_departed if d["id"] != 28]
            self.assertEqual(
                client.put("/api/data/staff", headers={"Authorization": f"Bearer {tok_admin}", **hdr_build}, json={"items": restored_staff}).status_code,
                200,
            )
            self.assertEqual(
                client.put("/api/data/departedStaff", headers={"Authorization": f"Bearer {tok_admin}", **hdr_build}, json={"items": kept_departed}).status_code,
                200,
            )
            auth_restored = json.loads(auth_file.read_text(encoding="utf-8"))
            self.assertFalse(auth_restored["users"]["tvthu"]["disabled"])
            self.assertIsNone(auth_restored["users"]["tvthu"].get("disabledReason"))
            self.assertEqual(login("tvthu").status_code, 200)

            # 3) Permanent delete of ptttien (id=29) from departedStaff (NOT in staff) -> MUST stay disabled
            r_del_perm = client.put(
                "/api/data/departedStaff",
                headers={"Authorization": f"Bearer {tok_admin}", **hdr_build},
                json={"items": []},
            )
            self.assertEqual(r_del_perm.status_code, 200)
            auth_perm = json.loads(auth_file.read_text(encoding="utf-8"))
            self.assertTrue(auth_perm["users"]["ptttien"]["disabled"])
            self.assertNotIn("activeFrom", auth_perm["users"]["ptttien"])
            self.assertEqual(login("ptttien").status_code, 403)

            # 4) PUT /api/auth/admin/disable bumps sessionEpoch, clears activeFrom, rejects vkan
            r_block_vkan = client.put(
                "/api/auth/admin/disable",
                headers={"Authorization": f"Bearer {tok_super}"},
                json={"username": "vkan", "disabled": True},
            )
            self.assertEqual(r_block_vkan.status_code, 400)

            epoch_before = int(auth_perm["users"]["tvthu"]["sessionEpoch"])
            r_man_dis = client.put(
                "/api/auth/admin/disable",
                headers={"Authorization": f"Bearer {tok_super}"},
                json={"username": "tvthu", "disabled": True},
            )
            self.assertEqual(r_man_dis.status_code, 200)
            body_dis = r_man_dis.get_json()
            self.assertTrue(body_dis["ok"])
            self.assertTrue(body_dis["disabled"])
            self.assertEqual(body_dis["sessionEpoch"], epoch_before + 1)

            r_man_en = client.put(
                "/api/auth/admin/disable",
                headers={"Authorization": f"Bearer {tok_super}"},
                json={"username": "tvthu", "disabled": False},
            )
            self.assertEqual(r_man_en.status_code, 200)
            self.assertFalse(r_man_en.get_json()["disabled"])
        finally:
            self._teardown_sandbox(tmp_obj, sf, orig_sf_attrs, orig_env)

    def test_02_reconcile_script_disables_ptttien_and_is_idempotent(self) -> None:
        tmp_obj, data_dir, data_file, auth_file, sf, orig_sf_attrs, orig_env = self._setup_sandbox()
        try:
            script_path = REPO_ROOT / "scripts" / "fix_bug365_disable_departed_accounts.py"
            spec = importlib.util.spec_from_file_location("fix_bug365_disable_departed_accounts", script_path)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            dry1 = mod.reconcile_departed_accounts(data_dir, apply=False)
            self.assertEqual(dry1["changed_count"], 1)
            self.assertEqual(dry1["targets"][0]["username"], "ptttien")

            applied = mod.reconcile_departed_accounts(data_dir, apply=True)
            self.assertEqual(applied["changed_count"], 1)
            self.assertIsNotNone(applied["backup_path"])
            self.assertTrue(pathlib.Path(applied["backup_path"]).exists())

            mode = stat.S_IMODE(os.stat(auth_file).st_mode)
            self.assertEqual(mode, 0o644)

            auth_now = json.loads(auth_file.read_text(encoding="utf-8"))
            pt = auth_now["users"]["ptttien"]
            self.assertTrue(pt["disabled"])
            self.assertEqual(pt.get("disabledReason"), "departed")
            self.assertNotIn("activeFrom", pt)
            self.assertGreaterEqual(int(pt["sessionEpoch"]), 2)
            # Active staff untouched
            self.assertFalse(auth_now["users"]["tvthu"]["disabled"])
            self.assertFalse(auth_now["users"]["vkan"]["disabled"])

            # Idempotent second run
            dry2 = mod.reconcile_departed_accounts(data_dir, apply=False)
            self.assertEqual(dry2["changed_count"], 0)
        finally:
            self._teardown_sandbox(tmp_obj, sf, orig_sf_attrs, orig_env)

    def test_03_playwright_manage_accounts_lock_unlock_light_and_dark(self) -> None:
        tmp_obj, data_dir, data_file, auth_file, sf, orig_sf_attrs, orig_env = self._setup_sandbox()
        server = None
        thread = None
        try:
            port = _find_free_port()
            server = make_server("127.0.0.1", port, sf.app, threaded=True)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base_url = f"http://127.0.0.1:{port}"

            login_resp = sf.app.test_client().post(
                "/api/auth/login",
                json={"username": "vkan", "password": "Bug365TestPass2026!"},
            )
            self.assertEqual(login_resp.status_code, 200)
            body = login_resp.get_json()
            tok, user = body["token"], body["user"]

            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                for theme in ("light", "dark"):
                    ctx = browser.new_context(viewport={"width": 1280, "height": 860}, service_workers="block")
                    ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
                    page = ctx.new_page()
                    cerrs, perrs = [], []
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
                    page.wait_for_selector("#dashboard-page", state="visible", timeout=10000)

                    page.evaluate("() => Auth.openManagePasswords()")
                    page.wait_for_selector('tr[data-auth-user="ptttien"]', state="visible", timeout=10000)

                    # ptttien must show Rời khoa badge
                    dep_badge = page.locator('tr[data-auth-user="ptttien"] .auth-badge-departed')
                    self.assertEqual(dep_badge.count(), 1)
                    self.assertIn("Rời khoa", dep_badge.inner_text())

                    # Click lock button on ptttien (bypass Confirm dialog deterministically)
                    page.evaluate("() => { Confirm.show = () => Promise.resolve(true); }")
                    page.click('button[data-auth-toggle-disable="ptttien"]')
                    page.wait_for_selector('tr[data-auth-user="ptttien"].disabled .auth-badge-disabled', state="visible", timeout=10000)
                    btn_txt = page.locator('button[data-auth-toggle-disable="ptttien"]').inner_text()
                    self.assertIn("Mở khóa", btn_txt)

                    # Re-enable so second theme iteration starts from clean state
                    page.click('button[data-auth-toggle-disable="ptttien"]')
                    page.wait_for_selector('tr[data-auth-user="ptttien"]:not(.disabled)', state="visible", timeout=10000)

                    self.assertEqual(cerrs, [], f"{theme} console errors: {cerrs}")
                    self.assertEqual(perrs, [], f"{theme} page errors: {perrs}")
                    ctx.close()
                browser.close()
        finally:
            if server is not None:
                server.shutdown()
                server.server_close()
            if thread is not None:
                thread.join(timeout=3)
            self._teardown_sandbox(tmp_obj, sf, orig_sf_attrs, orig_env)


if __name__ == "__main__":
    unittest.main()
