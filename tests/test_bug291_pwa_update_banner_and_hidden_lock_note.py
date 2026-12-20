#!/usr/bin/env python3
"""
BUG-291 Regression Suite:
1. CSS [hidden] enforcement on .surg-col-hint, .surg-assist-toggle-btn, .surg-robot-extra-assists,
   and .surg-robot-slot-group so #surg-assist-robot-lock-note is actually hidden for BCN/BS Minh
   and #surg-assist-toggle-btn + #surg-robot-extra-assists are hidden for non-editor doctors.
2. Smart SW open-tab update banner (#sw-reload-banner): when server deploys Build B while Tab 1
   is open on Build A, Tab 1 detects reg.waiting (build !== expectedBuild) and displays the
   manual reload banner without auto-reloading; Tab 2 on Build B shows no false banner; clicking
   the reload button on Tab 1 triggers SKIP_WAITING and cleanly transitions Tab 1 to Build B.
"""

from __future__ import annotations

import copy
import importlib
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
from http.server import ThreadingHTTPServer

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tests.test_feat253_first_load_perf import (  # noqa: E402
    _TestSiteState,
    _find_free_port as _find_free_sw_port,
    _make_handler,
    _wait_async,
)


class TestBug291PwaBannerAndHiddenLockNote(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug291_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "bug291-unit-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"

        cls.sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.sroutes = importlib.import_module("surgery_approval_routes")

        src_db_path = REPO_ROOT / "data" / "db.json"
        cls.src_db = json.loads(src_db_path.read_text(encoding="utf-8")) if src_db_path.is_file() else {
            "staff": [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                {"id": 4, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                {"id": 12, "name": "Phạm Thị Tuyết Minh", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
            ],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
        }
        cls.pw_hash = cls.sf._hash_password("Bug291Test!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612071115"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for fn in (cls.browser.close, cls.pw.stop):
            try:
                fn()
            except Exception:
                pass
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_root_obj.cleanup()

    def _new_app_env(self):
        case_dir = self.tmp_root / f"case_{uuid.uuid4().hex[:10]}"
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", data_dir / "procedure_catalog_2026_v1.json")

        today = datetime.now(timezone(timedelta(hours=7))).date()
        target_day = (today + timedelta(days=3)).isoformat()
        cfg = copy.deepcopy(self.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["sandboxOnlyMode"] = False
        cfg["rolloutAccessMode"] = "all_staff"

        db_payload = {
            "_version": 12,
            "staff": copy.deepcopy(self.src_db.get("staff") or []),
            "departedStaff": copy.deepcopy(self.src_db.get("departedStaff") or []),
            "rooms": copy.deepcopy(self.src_db.get("rooms") or []),
            "externalDoctors": copy.deepcopy(self.src_db.get("externalDoctors") or []),
            "surgeries": [
                {
                    "id": 29101,
                    "patientName": "BN TEST LOCK NOTE CSS",
                    "birthYear": 1967,
                    "date": target_day,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 2",
                    "mainSurgeon": 1,
                    "assistSurgeon1": 2,
                    "assistSurgeon2": 4,
                    "assistSurgeon3": 12,
                    "diagnosis": "U đại tràng",
                    "method": "Phẫu thuật nội soi cắt trực tràng thấp+ nạo vét hạch",
                    "caseRevision": 1,
                }
            ],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "robotCases": [],
            "schedules": [],
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 100, "surgeries": 29102, "schedules": 10, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "surgeriesTrash": 1, "schedules": 1, "notifications": 1, "robotCases": 1, "robotConfig": 1},
        }
        db_file = data_dir / "db.json"
        db_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        users = {
            "vkan": {
                "passwordHash": self.pw_hash, "name": "Vũ Khương An", "title": "BSCKII",
                "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True,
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
        return users

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_01_css_hidden_robot_lock_note_and_extra_assists_both_roles(self):
        users = self._new_app_env()
        port = _find_free_sw_port()
        srv = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base_url = f"http://127.0.0.1:{port}"

        def _check_role(username: str):
            ctx = self.browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            errs = []
            page.on("pageerror", lambda exc: errs.append(f"pageerror:{exc}"))
            page.on("console", lambda m: errs.append(f"console:{m.text}") if m.type == "error" and "/api/emr" not in m.text and "emr.com.vn" not in m.text else None)
            page.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"ok":true,"patients":[]}'))
            uinfo = users[username]
            tok = self.sf._create_jwt(username, uinfo)
            sess_obj = {
                "staffId": uinfo["staffId"], "username": username, "name": uinfo["name"],
                "role": uinfo["role"], "title": uinfo["title"],
                "isAdmin": bool(uinfo["isAdmin"]), "isSuperAdmin": bool(uinfo["isSuperAdmin"]), "token": tok,
            }
            page.add_init_script(f"""
                sessionStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess_obj, ensure_ascii=False))});
                localStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess_obj, ensure_ascii=False))});
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_disable_tutorials', '1');
            """)
            page.goto(f"{base_url}/?noTutorial=1", wait_until="load")
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && typeof App !== 'undefined')", timeout=15000)
            self.assertEqual(page.evaluate("() => Auth.getSession()?.username"), username)
            page.evaluate("App.navigate('surgery'); SurgeryPage.openForm(29101);")
            page.wait_for_selector('#modal form[data-autosave-key="surgery-29101"]', timeout=8000)
            state = page.evaluate("""() => {
                const ln = document.getElementById('surg-assist-robot-lock-note');
                const ex = document.getElementById('surg-robot-extra-assists');
                const tg = document.getElementById('surg-assist-toggle-btn');
                return {
                    lockHiddenAttr: Boolean(ln && ln.hidden),
                    lockDisplay: ln ? getComputedStyle(ln).display : null,
                    extraHiddenAttr: Boolean(ex && ex.hidden),
                    extraDisplay: ex ? getComputedStyle(ex).display : null,
                    toggleHiddenAttr: Boolean(tg && tg.hidden),
                    toggleDisplay: tg ? getComputedStyle(tg).display : null,
                };
            }""")
            ctx.close()
            self.assertEqual(errs, [], f"Console/page errors for {username}: {errs}")
            return state

        try:
            bcn_state = _check_role("vkan")
            self.assertTrue(bcn_state["lockHiddenAttr"])
            self.assertEqual(bcn_state["lockDisplay"], "none", f"BCN lock note must stay hidden via CSS [hidden]: {bcn_state}")
            self.assertFalse(bcn_state["extraHiddenAttr"])
            self.assertNotEqual(bcn_state["extraDisplay"], "none")
            self.assertFalse(bcn_state["toggleHiddenAttr"])

            reg_state = _check_role("vnatuan")
            self.assertFalse(reg_state["lockHiddenAttr"])
            self.assertEqual(reg_state["lockDisplay"], "flex", f"Regular doctor must see lock note: {reg_state}")
            self.assertTrue(reg_state["extraHiddenAttr"])
            self.assertEqual(reg_state["extraDisplay"], "none")
            self.assertTrue(reg_state["toggleHiddenAttr"])
            self.assertEqual(reg_state["toggleDisplay"], "none", f"Regular doctor toggle button must stay hidden via CSS [hidden]: {reg_state}")
        finally:
            srv.shutdown()
            srv.server_close()

    def test_02_pwa_waiting_update_banner_across_deploy_and_manual_reload(self):
        state = _TestSiteState()
        state.mode = "build_a"
        port = _find_free_sw_port()
        server = ThreadingHTTPServer(("127.0.0.1", port), _make_handler(state))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base_url = f"http://127.0.0.1:{port}"

        ctx = self.browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="allow")
        try:
            tab1 = ctx.new_page()
            tab1.goto(base_url + "/", wait_until="load", timeout=15000)
            _wait_async(
                tab1,
                "async () => Boolean(navigator.serviceWorker.controller && localStorage.getItem('ptdtt_sw_build') === '2611301001')",
                timeout_s=12.0,
            )
            self.assertEqual(tab1.locator("#sw-reload-banner").count(), 0)

            # Deploy Build B on server, then open Tab 2 on Build B (causing SW B to install into waiting)
            state.mode = "build_b"
            tab2 = ctx.new_page()
            tab2.goto(base_url + "/", wait_until="load", timeout=15000)
            _wait_async(
                tab2,
                "async () => { const r = await navigator.serviceWorker.getRegistration(); return Boolean(r && r.waiting); }",
                timeout_s=12.0,
            )
            tab2.wait_for_timeout(500)

            # Tab 2 already runs Build B -> must NOT show false banner
            self.assertEqual(tab2.locator("#sw-reload-banner").count(), 0)

            # Tab 1 (still open on Build A) MUST show #sw-reload-banner WITHOUT auto-reloading!
            tab1.wait_for_selector("#sw-reload-banner", timeout=8000)
            self.assertEqual(tab1.evaluate("() => document.documentElement.getAttribute('data-test-build')"), "BUILD_A_MARKER")

            # Close Tab 2 so only Tab 1 remains, then click "Tải lại" on Tab 1 -> skips waiting and reloads onto Build B
            tab2.close()
            tab1.click("#sw-reload-banner button")
            _wait_async(
                tab1,
                "async () => document.documentElement.getAttribute('data-test-build') === 'BUILD_B_MARKER' && localStorage.getItem('ptdtt_sw_build') === '2611301002'",
                timeout_s=12.0,
            )
            tab1.close()
        finally:
            ctx.close()
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
