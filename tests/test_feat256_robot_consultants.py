#!/usr/bin/env python3
"""
Automated Playwright + API + RBAC tests for FEAT-256:
Expand Robot Surgery Consultants from 1 (TS. Hữu) to 3 (TS. Hữu, BS. An, BS. Hậu).
Runs on Chromium & WebKit (Light & Dark #0C1022). Zero PHI (synthetic test names only).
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


class TestFeat256RobotConsultants(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat256_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat256-unit-test-secret-2026-ptdtt"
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

        src_db_path = REPO_ROOT / "data" / "db.json"
        if src_db_path.is_file():
            cls.src_db = json.loads(src_db_path.read_text(encoding="utf-8"))
        else:
            cls.src_db = {
                "staff": [
                    {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                    {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                    {"id": 4, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 5, "name": "Bùi Hồng Minh Hậu", "title": "BSCKII", "role": "Bác sĩ chính", "positionNote": "Phó Trưởng phòng Điều hành (P.KHTH)", "status": "active"},
                    {"id": 6, "name": "Võ Chí Nguyện", "title": "BSCKII", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 7, "name": "Phạm Vĩnh Phú", "title": "ThS. BSCKI", "role": "Bác sĩ chính", "status": "active"},
                    {"id": 11, "name": "Trần Như Đức", "title": "BSCKI", "role": "Bác sĩ chính", "status": "active"},
                ],
                "departedStaff": [],
                "rooms": [],
                "externalDoctors": [],
            }

        cls.pw_hash = cls.sf._hash_password("Feat256Robot!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2611301620"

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
                "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
            "vkan": {
                "passwordHash": self.pw_hash, "name": "Vũ Khương An", "title": "BSCKII",
                "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True,
                "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
            "bhmhau": {
                "passwordHash": self.pw_hash, "name": "Bùi Hồng Minh Hậu", "title": "BSCKII",
                "role": "Bác sĩ chính", "staffId": 5, "isAdmin": False, "isSuperAdmin": False,
                "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
            "vcnguyen": {
                "passwordHash": self.pw_hash, "name": "Võ Chí Nguyện", "title": "BSCKII",
                "role": "Bác sĩ chính", "staffId": 6, "isAdmin": False, "isSuperAdmin": False,
                "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
            "pvphu": {
                "passwordHash": self.pw_hash, "name": "Phạm Vĩnh Phú", "title": "ThS. BSCKI",
                "role": "Bác sĩ chính", "staffId": 7, "isAdmin": False, "isSuperAdmin": False,
                "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
            "vnatuan": {
                "passwordHash": self.pw_hash, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII",
                "role": "Bác sĩ chính", "staffId": 4, "isAdmin": False, "isSuperAdmin": False,
                "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
        }
        (data_dir / "auth.json").write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")

        self.sf.DATA_DIR = str(data_dir)
        self.sf.BASE_DIR = str(REPO_ROOT)
        self.sf.DATA_FILE = str(db_file)
        self.sf.AUTH_FILE = str(data_dir / "auth.json")
        self.sf.LOG_DIR = str(log_dir)
        self.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        self.sf._data_lock = self.sf._CrossProcessLock(self.sf._DB_LOCK_FILE)
        self.sf._login_attempts.clear()
        self.sf.app.config["TESTING"] = True
        self.sroutes.ensure_approval_bootstrapped(self.sf)
        self.rroutes.ensure_robot_bootstrapped(self.sf)

        client = self.sf.app.test_client()
        tokens = {u: self.sf._create_jwt(u, info) for u, info in users.items()}
        return client, users, tokens, db_file

    def _headers(self, token: str) -> dict:
        return {
            "Authorization": f"Bearer {token}",
            "X-Client-Build": self.sw_build_ver,
            "Content-Type": "application/json",
            "Idempotency-Key": str(uuid.uuid4()),
        }

    def _open_live_page(self, base_url: str, browser_name: str, width: int, height: int, username: str, user_info: dict, token: str, *, dark: bool = False):
        session_obj = {
            "staffId": user_info["staffId"],
            "username": username,
            "name": user_info["name"],
            "role": user_info["role"],
            "title": user_info["title"],
            "isAdmin": user_info["isAdmin"],
            "isSuperAdmin": user_info["isSuperAdmin"],
            "isRobotCoordinator": username in ("vcnguyen", "lvhoan", "vkan"),
            "mustChangePassword": False,
        }
        ctx = self.browsers[browser_name].new_context(
            viewport={"width": width, "height": height},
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
            localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed', '1');
            localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
            localStorage.setItem('ptdtt_theme', {json.dumps('dark' if dark else 'light')});
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" and "emr.com.vn" not in (m.text or "") else None)
        page.on("pageerror", lambda err: page_errs.append(str(err)))
        page.goto(base_url + "/", wait_until="load")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('nav-robot-schedule'))",
            timeout=12000,
        )
        page.evaluate(
            f"""() => {{
                const style = document.createElement('style');
                style.textContent = '#modal, #modal-overlay {{ transition: none !important; animation: none !important; transform: none !important; }}';
                document.head.appendChild(style);
                if ({'true' if dark else 'false'}) document.documentElement.setAttribute('data-theme', 'dark');
                else document.documentElement.removeAttribute('data-theme');
            }}"""
        )
        return ctx, page, console_errs, page_errs

    def test_01_backend_consultant_ssot_rbac_validation_and_notifications(self) -> None:
        client, _users, tokens, db_file = self._new_env()

        # 1. Bootstrap as BS Hậu (bhmhau: staffId=5, role='Bác sĩ chính', isAdmin=False)
        boot_hau = client.get("/api/robot/bootstrap", headers={"Authorization": f"Bearer {tokens['bhmhau']}"})
        self.assertEqual(boot_hau.status_code, 200)
        bh = boot_hau.get_json()
        self.assertEqual(bh["robotConfig"]["consultantStaffIds"], [1, 2, 5])
        self.assertEqual([c["id"] for c in bh["consultants"]], [1, 2, 5])
        self.assertTrue(bh["permissions"]["isConsultant"])
        self.assertTrue(bh["permissions"]["canDecideConsult"])
        self.assertTrue(bh["permissions"]["canScheduleConsult"])
        self.assertTrue(bh["permissions"]["canEditSchedule"])
        self.assertFalse(bh["permissions"]["canConfigureCoordinators"])

        # 2. Bootstrap as regular attending NOT in consultants (pvphu: staffId=7)
        boot_phu = client.get("/api/robot/bootstrap", headers={"Authorization": f"Bearer {tokens['pvphu']}"})
        self.assertEqual(boot_phu.status_code, 200)
        bp = boot_phu.get_json()
        self.assertFalse(bp["permissions"]["isConsultant"])
        self.assertFalse(bp["permissions"]["canDecideConsult"])
        self.assertFalse(bp["permissions"]["canScheduleConsult"])

        # 3. Create consult defaulting consultedByStaffId -> 1 (backward compatibility)
        c_def = client.post(
            "/api/robot/cases",
            headers=self._headers(tokens["pvphu"]),
            json={
                "action": "create_consult",
                "patientName": "NGUYỄN VĂN MẶC ĐỊNH",
                "birthYear": 1970,
                "wardRoom": "B708",
                "admissionSource": "cap_cuu",
                "diagnosis": "U đại tràng Sigma",
                "labsReadyConfirmed": True,
            },
        )
        self.assertEqual(c_def.status_code, 201, c_def.get_data(as_text=True))
        self.assertEqual(c_def.get_json()["case"]["consultedByStaffId"], 1)

        # 4. Reject invalid consultant (staffId=7 not in [1, 2, 5])
        c_bad = client.post(
            "/api/robot/cases",
            headers=self._headers(tokens["pvphu"]),
            json={
                "action": "create_consult",
                "patientName": "TRẦN VĂN SAI BS",
                "birthYear": 1972,
                "wardRoom": "B709",
                "admissionSource": "cap_cuu",
                "diagnosis": "U trực tràng",
                "consultedByStaffId": 7,
                "labsReadyConfirmed": True,
            },
        )
        self.assertEqual(c_bad.status_code, 422, c_bad.get_data(as_text=True))
        self.assertEqual(c_bad.get_json()["code"], "INVALID_ROBOT_CONSULTANT")

        # 5. Create consult selecting BS Hậu (staffId=5)
        c_hau = client.post(
            "/api/robot/cases",
            headers=self._headers(tokens["pvphu"]),
            json={
                "action": "create_consult",
                "patientName": "LÊ THỊ TƯ VẤN HẬU",
                "birthYear": 1968,
                "wardRoom": "B710",
                "admissionSource": "cap_cuu",
                "diagnosis": "K trực tràng giữa cT3N0M0",
                "consultedByStaffId": 5,
                "labsReadyConfirmed": True,
            },
        )
        self.assertEqual(c_hau.status_code, 201, c_hau.get_data(as_text=True))
        rc_hau = c_hau.get_json()["case"]
        code_hau = rc_hau["robotCaseCode"]
        self.assertEqual(rc_hau["consultedByStaffId"], 5)
        self.assertIn("Bùi Hồng Minh Hậu", rc_hau["consultedByName"])

        # 6. Regular attending pvphu CANNOT schedule or decide
        p_forb1 = client.patch(
            f"/api/robot/cases/{code_hau}",
            headers=self._headers(tokens["pvphu"]),
            json={
                "action": "schedule_consult",
                "expectedRevision": rc_hau["caseRevision"],
                "consultDate": _iso_offset(1),
                "consultSession": "sang",
            },
        )
        self.assertEqual(p_forb1.status_code, 403)
        p_forb2 = client.patch(
            f"/api/robot/cases/{code_hau}",
            headers=self._headers(tokens["pvphu"]),
            json={
                "action": "decide_consult",
                "expectedRevision": rc_hau["caseRevision"],
                "decision": "noisoi",
                "surgeryDate": _iso_offset(3),
                "mainSurgeonId": 2,
            },
        )
        self.assertEqual(p_forb2.status_code, 403)

        # 7. Schedule consult for BS Hậu -> Zero-PHI notification sent to staffId=5 with 'BS. Hậu'
        p_sched = client.patch(
            f"/api/robot/cases/{code_hau}",
            headers=self._headers(tokens["vcnguyen"]),
            json={
                "action": "schedule_consult",
                "expectedRevision": rc_hau["caseRevision"],
                "consultedByStaffId": 5,
                "consultDate": _iso_offset(1),
                "consultSession": "chieu",
                "consultScheduleNote": "Phòng khám lầu 7",
            },
        )
        self.assertEqual(p_sched.status_code, 200, p_sched.get_data(as_text=True))
        rc_sched = p_sched.get_json()["case"]
        self.assertEqual(rc_sched["consultedByStaffId"], 5)
        db_after_sched = json.loads(db_file.read_text(encoding="utf-8"))
        sched_notifs = [n for n in db_after_sched.get("notifications", []) if n.get("type") == "robot_consult_scheduled"]
        self.assertTrue(any(n.get("toStaffId") == 5 and "BS. Hậu" in (n.get("message") or "") for n in sched_notifs))
        self.assertFalse(any(n.get("toStaffId") == 1 and code_hau in (n.get("message") or "") for n in sched_notifs))

        # 8. BS Hậu (bhmhau) logs in & decides Robot -> SUCCEEDS (200), preserves consultedByStaffId=5!
        p_dec = client.patch(
            f"/api/robot/cases/{code_hau}",
            headers=self._headers(tokens["bhmhau"]),
            json={
                "action": "decide_consult",
                "expectedRevision": rc_sched["caseRevision"],
                "decision": "robot",
                "consultedByStaffId": 5,
                "surgeryDate": _iso_offset(4),
                "caseSlot": "Ca 1",
                "mainSurgeonId": 1,
                "robotProcedure": "Phẫu thuật Robot cắt trước thấp (LAR)",
            },
        )
        self.assertEqual(p_dec.status_code, 200, p_dec.get_data(as_text=True))
        rc_dec = p_dec.get_json()["case"]
        self.assertEqual(rc_dec["status"], "da_xep_robot")
        self.assertEqual(rc_dec["consultedByStaffId"], 5)
        self.assertIn("Bùi Hồng Minh Hậu", rc_dec["consultedByName"])
        db_after_dec = json.loads(db_file.read_text(encoding="utf-8"))
        dec_notifs = [n for n in db_after_dec.get("notifications", []) if n.get("type") == "robot_consult_decided"]
        self.assertTrue(any("BS. Hậu chốt Mổ Robot" in (n.get("message") or "") for n in dec_notifs))

        # 9. Config PUT RBAC + validation + updating consultantStaffIds
        cfg_forb = client.put(
            "/api/robot/config",
            headers=self._headers(tokens["bhmhau"]),
            json={"consultantStaffIds": [1, 2]},
        )
        self.assertEqual(cfg_forb.status_code, 403)

        cfg_empty = client.put(
            "/api/robot/config",
            headers=self._headers(tokens["vkan"]),
            json={"consultantStaffIds": [], "expectedConfigRevision": 1},
        )
        self.assertEqual(cfg_empty.status_code, 422)

        cfg_ok = client.put(
            "/api/robot/config",
            headers=self._headers(tokens["vkan"]),
            json={"consultantStaffIds": [1, 2, 5, 4], "expectedConfigRevision": 1},
        )
        self.assertEqual(cfg_ok.status_code, 200, cfg_ok.get_data(as_text=True))
        self.assertEqual(cfg_ok.get_json()["robotConfig"]["consultantStaffIds"], [1, 2, 5, 4])

        # Verify added doctor (vnatuan: staffId=4) now gets isConsultant=True dynamically
        boot_tuan = client.get("/api/robot/bootstrap", headers={"Authorization": f"Bearer {tokens['vnatuan']}"})
        self.assertTrue(boot_tuan.get_json()["permissions"]["isConsultant"])

    def test_02_ui_consultants_3_chips_filter_zalo_a5_config_and_screenshots(self) -> None:
        client, users, tokens, _db_file = self._new_env()
        port = _find_free_port()
        srv = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
        srv_thread.start()
        base_url = f"http://127.0.0.1:{port}"
        try:
            pass_idx = 0
            for browser_name in ("chromium", "webkit"):
                for dark in (False, True):
                    pass_idx += 1
                    # Reset a clean synthetic case for each engine/theme pass via API
                    tag = f"{browser_name[:3].upper()}{'D' if dark else 'L'}"
                    ctx_bcn, page_bcn, cerr1, perr1 = self._open_live_page(
                        base_url, browser_name, 1440, 900, "vkan", users["vkan"], tokens["vkan"], dark=dark
                    )
                    try:
                        page_bcn.click("#nav-robot-schedule")
                        page_bcn.wait_for_selector("#robot-schedule-page .rbt-consult-split")

                        # Config subtab has 3 default consultants checked
                        page_bcn.click('.rbt-subtab[data-rbt-subtab="config"]')
                        page_bcn.wait_for_selector(".rbt-cfg-consultant")
                        checked_vals = page_bcn.eval_on_selector_all(
                            ".rbt-cfg-consultant:checked", "els => els.map(e => Number(e.value))"
                        )
                        self.assertEqual(sorted(checked_vals), [1, 2, 5])

                        # Return to Consult subtab and open Step 1 Create Consult modal
                        page_bcn.click('.rbt-subtab[data-rbt-subtab="consult"]')
                        page_bcn.wait_for_selector('[data-rbt-action="open_create_consult"]')
                        page_bcn.click('[data-rbt-action="open_create_consult"]')
                        page_bcn.wait_for_selector("#rbt-inp-name")

                        # Verify 3 consultant chips exist and pick BS. Hậu (5)
                        chips = page_bcn.eval_on_selector_all(
                            '.rbt-seg-btn[data-rbt-target="rbt-inp-consultant"]',
                            "els => els.map(e => ({ val: e.dataset.rbtPickSeg, label: e.textContent.trim() }))",
                        )
                        self.assertEqual([c["val"] for c in chips], ["1", "2", "5"])
                        page_bcn.click('.rbt-seg-btn[data-rbt-target="rbt-inp-consultant"][data-rbt-pick-seg="5"]')

                        page_bcn.fill("#rbt-inp-name", f"NGUYỄN VĂN MẪU {tag}")
                        page_bcn.fill("#rbt-inp-birth", "1970")
                        page_bcn.click('#rbt-inp-adm-source-wrap [data-rbt-pick-source="cap_cuu"]')
                        page_bcn.click('[data-rbt-pick-room="B708"][data-rbt-target="rbt-inp-ward-room"]')
                        page_bcn.fill("#rbt-inp-diag", "K trực tràng giữa cT3N0M0")
                        page_bcn.check("#rbt-inp-labs-ready")
                        page_bcn.click('[data-rbt-action="submit_create"]')
                        page_bcn.wait_for_function(
                            "() => !document.getElementById('modal-overlay')?.classList.contains('active')",
                            timeout=6000,
                        )

                        # Schedule consult on Step 2 choosing BS. Hậu -> check Zalo copy & doctor filter
                        sched_btn = page_bcn.locator('[data-rbt-action="open_schedule_consult"]').first
                        sched_btn.click()
                        page_bcn.wait_for_selector('[data-rbt-action="submit_schedule_consult"]')
                        page_bcn.click('[data-rbt-action="submit_schedule_consult"]')
                        page_bcn.wait_for_function(
                            "() => !document.getElementById('modal-overlay')?.classList.contains('active')",
                            timeout=6000,
                        )

                        # Filter by BS. Hậu (5) shows card, filter by BS. An (2) hides card
                        page_bcn.select_option("#rbt-consult-doctor-filter", "5")
                        self.assertGreater(page_bcn.locator(".rbt-consult-doc-badge", has_text="BS. Hậu").count(), 0)
                        if browser_name == "chromium" and not dark:
                            page_bcn.screenshot(path=str(ARTIFACT_SCRATCH / "feat256_robot_consultants_tab.png"), full_page=False)

                        # Verify Copy Zalo text format
                        zalo_txt = page_bcn.evaluate(
                            """async () => {
                                window.__copiedZalo = '';
                                Object.defineProperty(navigator, 'clipboard', {
                                    configurable: true,
                                    value: { writeText: (t) => { window.__copiedZalo = t; return Promise.resolve(); } }
                                });
                                await RobotSchedulePage.copyZaloConsultSchedule();
                                return window.__copiedZalo;
                            }"""
                        )
                        self.assertIn("KHOA PT ĐẠI TRỰC TRÀNG", zalo_txt)
                        self.assertIn("BS TV: BS. Hậu", zalo_txt)
                        page_bcn.select_option("#rbt-consult-doctor-filter", "2")
                        self.assertEqual(page_bcn.locator(".rbt-consult-doc-badge", has_text="BS. Hậu").count(), 0)
                        page_bcn.select_option("#rbt-consult-doctor-filter", "all")

                        self.assertEqual(cerr1, [])
                        self.assertEqual(perr1, [])
                    finally:
                        ctx_bcn.close()

                    # Login as BS Hậu (bhmhau) -> Role pill = 'BS Tư vấn Robot' & Step 3 auto-selects BS. Hậu -> Decide Robot -> check A5 PDF card
                    ctx_hau, page_hau, cerr2, perr2 = self._open_live_page(
                        base_url, browser_name, 1440, 900, "bhmhau", users["bhmhau"], tokens["bhmhau"], dark=dark
                    )
                    try:
                        page_hau.click("#nav-robot-schedule")
                        page_hau.wait_for_selector("#robot-schedule-page .rbt-role-pill")
                        self.assertIn("BS Tư vấn Robot", page_hau.locator(".rbt-role-pill").inner_text())

                        decide_btn = page_hau.locator('[data-rbt-action="open_decide_consult"]').first
                        decide_btn.click()
                        page_hau.wait_for_selector('[data-rbt-action="submit_decide_consult"]')
                        self.assertEqual(page_hau.eval_on_selector("#rbt-inp-dec-consultant", "el => el.value"), "5")

                        if browser_name == "chromium" and not dark:
                            page_hau.screenshot(path=str(ARTIFACT_SCRATCH / "feat256_robot_decide_modal.png"), full_page=False)

                        page_hau.fill("#rbt-inp-date", _iso_offset(2 + pass_idx))
                        page_hau.fill("#rbt-inp-dec-proc", "Phẫu thuật Robot cắt trước thấp (LAR)")
                        # FEAT-338: auto-open/print A5 checkbox completely removed; saving must NOT auto-open P.CTXH modal
                        self.assertEqual(page_hau.locator("#rbt-inp-dec-print-after").count(), 0)
                        page_hau.click('[data-rbt-action="submit_decide_consult"]')
                        page_hau.wait_for_timeout(600)
                        self.assertEqual(page_hau.locator("#rbt-print-preview-host .rbt-a5-sheet").count(), 0)
                        # Open manual A5 print modal via card/header button to verify consultant & head signatures + Zero-PHI (no admissionId)
                        page_hau.locator('[data-rbt-action="open_print_modal"]').first.click()
                        page_hau.wait_for_selector("#rbt-print-preview-host .rbt-a5-sheet", timeout=8000)
                        a5_text = page_hau.locator("#rbt-print-preview-host .rbt-a5-sheet").inner_text()
                        self.assertNotIn("Số nhập viện", a5_text)
                        footer_text = page_hau.locator("#rbt-print-preview-host .rbt-a5-sheet__footer").inner_text()
                        self.assertIn("Nguyễn Phú Hữu", footer_text)

                        self.assertEqual(cerr2, [])
                        self.assertEqual(perr2, [])
                    finally:
                        ctx_hau.close()
        finally:
            try:
                srv.shutdown()
                srv.server_close()
            except Exception:
                pass


if __name__ == "__main__":
    unittest.main()
