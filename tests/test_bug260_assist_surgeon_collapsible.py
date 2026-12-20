#!/usr/bin/env python3
"""
Automated Playwright E2E tests for BUG-260:
Assist surgeon (BS phụ 1) chip picker MUST collapse by default on BOTH
Desktop (1440x900) and Mobile (360x800), Light and Dark (#0C1022) themes,
both for new cases and when editing an existing case with assistSurgeon1,
auto-collapse after picking a chip, and allow clearing from header pill.
Zero-PHI synthetic test data only.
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


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _iso_offset(days_delta: int) -> str:
    return (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days_delta)).isoformat()


class TestBug260AssistSurgeonCollapsible(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug260_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "bug260-unit-test-secret-2026-ptdtt"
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
                    {"id": 16, "name": "Nguyễn Minh Nhật Phương", "title": "BSCKI", "role": "Bác sĩ điều trị", "status": "active"},
                ],
                "departedStaff": [],
                "rooms": [],
                "externalDoctors": [],
            }

        cls.pw_hash = cls.sf._hash_password("Bug260Test!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612012050"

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

    def _new_server(self):
        case_dir = self.tmp_root / f"case_{uuid.uuid4().hex[:10]}"
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(
            REPO_ROOT / "data" / "procedure_catalog_2026_v1.json",
            data_dir / "procedure_catalog_2026_v1.json",
        )

        target_day = _iso_offset(2)
        if target_day < "2026-12-01":
            target_day = "2026-12-05"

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
                    "id": 9501,
                    "patientName": "BN TEST BUG260 EDIT",
                    "birthYear": 1962,
                    "admissionId": "26995501",
                    "surgeryType": "chuongtrinh",
                    "approachType": "noisoi",
                    "date": target_day,
                    "mainSurgeon": 1,
                    "assistSurgeon1": 4,
                    "diagnosis": "U đại tràng",
                    "method": "Cắt đại tràng nội soi",
                    "caseRevision": 1,
                }
            ],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "robotCases": [],
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 100, "surgeries": 9600, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 2, "surgeriesTrash": 1, "notifications": 1, "robotCases": 1, "robotConfig": 1},
        }
        db_file = data_dir / "db.json"
        db_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        users = {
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
        return target_day

    def _run_assist_flow(self, viewport: dict, dark_mode: bool, target_day: str, base_url: str) -> None:
        u = self._users["vnatuan"]
        token = self.sf._create_jwt("vnatuan", u)
        session_obj = {
            "staffId": u["staffId"],
            "username": "vnatuan",
            "name": u["name"],
            "role": u["role"],
            "title": u["title"],
            "isAdmin": u["isAdmin"],
            "isSuperAdmin": u["isSuperAdmin"],
            "mustChangePassword": False,
        }
        ctx = self.browser.new_context(viewport=viewport, service_workers="block")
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
            localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed:vnatuan', '1');
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        pg_filter = lambda msg: console_errs.append(msg.text) if (msg.type == "error" and "emr.com.vn" not in msg.text) else None
        page.on("console", pg_filter)
        page.on("pageerror", lambda err: page_errs.append(str(err)))

        try:
            page.goto(base_url + "/", wait_until="load")
            page.wait_for_function(
                "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && typeof SurgeryPage !== 'undefined')",
                timeout=10000,
            )
            page.evaluate(f"""() => {{
                document.documentElement.setAttribute('data-theme', '{'dark' if dark_mode else 'light'}');
                const mIso = SurgeryPage._getMondayOfWeek({json.dumps(target_day)});
                SurgeryPage.currentWeekStart = new Date(mIso + 'T00:00:00');
                App.navigate('surgery');
                SurgeryPage.openForm(null, {json.dumps(target_day)});
            }}""")
            page.wait_for_selector("#surg-assist-toggle-btn", timeout=5000)

            # 1) Collapsed by default on NEW form
            init_state = page.evaluate("""() => {
                const body = document.getElementById('surg-assist-picker-body');
                const btn = document.getElementById('surg-assist-toggle-btn');
                const mb = document.getElementById('modal-body');
                return {
                    bodyDisplay: getComputedStyle(body).display,
                    btnDisplay: getComputedStyle(btn).display,
                    btnText: btn.textContent.trim(),
                    expandedAttr: btn.getAttribute('aria-expanded'),
                    hasCollapsedCls: body.classList.contains('is-collapsed-mobile'),
                    pillHtml: document.getElementById('surg-assist-header-pill').innerHTML.trim(),
                    mbOverflow: mb.scrollWidth - mb.clientWidth,
                };
            }""")
            self.assertEqual(init_state["bodyDisplay"], "none")
            self.assertNotEqual(init_state["btnDisplay"], "none")
            self.assertEqual(init_state["btnText"], "＋ Chọn BS phụ 1 (tùy chọn)")
            self.assertEqual(init_state["expandedAttr"], "false")
            self.assertTrue(init_state["hasCollapsedCls"])
            self.assertEqual(init_state["pillHtml"], "")
            self.assertLessEqual(init_state["mbOverflow"], 1)

            # 2) Click toggle -> expands picker
            page.click("#surg-assist-toggle-btn")
            open_state = page.evaluate("""() => ({
                bodyDisplay: getComputedStyle(document.getElementById('surg-assist-picker-body')).display,
                btnText: document.getElementById('surg-assist-toggle-btn').textContent.trim(),
                expandedAttr: document.getElementById('surg-assist-toggle-btn').getAttribute('aria-expanded'),
            })""")
            self.assertEqual(open_state["bodyDisplay"], "flex")
            self.assertEqual(open_state["btnText"], "▾ Thu gọn BS phụ 1")
            self.assertEqual(open_state["expandedAttr"], "true")

            # 3) Pick a chip -> auto-collapses & displays header pill + '✎ Đổi BS phụ 1'
            page.click('#surg-doc-chips-assistSurgeon1 .surg-doc-chip[data-doc-id="4"]')
            picked_state = page.evaluate("""() => ({
                bodyDisplay: getComputedStyle(document.getElementById('surg-assist-picker-body')).display,
                btnText: document.getElementById('surg-assist-toggle-btn').textContent.trim(),
                expandedAttr: document.getElementById('surg-assist-toggle-btn').getAttribute('aria-expanded'),
                pillText: document.getElementById('surg-assist-header-pill').textContent.trim(),
                selectVal: document.querySelector('#modal form select[name="assistSurgeon1"]').value,
            })""")
            self.assertEqual(picked_state["bodyDisplay"], "none")
            self.assertEqual(picked_state["btnText"], "Đổi BS phụ 1")
            self.assertEqual(picked_state["expandedAttr"], "false")
            self.assertEqual(picked_state["selectVal"], "4")
            self.assertIn("Tuấn", picked_state["pillText"])

            # 4) Clear from header pill -> clears select without reopening picker
            page.click("#surg-assist-header-pill .surg-doc-clear-btn")
            cleared_state = page.evaluate("""() => ({
                bodyDisplay: getComputedStyle(document.getElementById('surg-assist-picker-body')).display,
                btnText: document.getElementById('surg-assist-toggle-btn').textContent.trim(),
                pillHtml: document.getElementById('surg-assist-header-pill').innerHTML.trim(),
                selectVal: document.querySelector('#modal form select[name="assistSurgeon1"]').value,
            })""")
            self.assertEqual(cleared_state["bodyDisplay"], "none")
            self.assertEqual(cleared_state["btnText"], "＋ Chọn BS phụ 1 (tùy chọn)")
            self.assertEqual(cleared_state["pillHtml"], "")
            self.assertEqual(cleared_state["selectVal"], "")

            # 5) Edit existing case that already has assistSurgeon1=4 -> stays collapsed with pill & '✎ Đổi BS phụ 1'
            page.evaluate("() => { Modal.close(true); SurgeryPage.openForm(9501); }")
            page.wait_for_selector("#surg-assist-toggle-btn", timeout=5000)
            edit_state = page.evaluate("""() => ({
                bodyDisplay: getComputedStyle(document.getElementById('surg-assist-picker-body')).display,
                btnText: document.getElementById('surg-assist-toggle-btn').textContent.trim(),
                pillText: document.getElementById('surg-assist-header-pill').textContent.trim(),
                selectVal: document.querySelector('#modal form select[name="assistSurgeon1"]').value,
            })""")
            self.assertEqual(edit_state["bodyDisplay"], "none")
            self.assertEqual(edit_state["btnText"], "Đổi BS phụ 1")
            self.assertEqual(edit_state["selectVal"], "4")
            self.assertIn("Tuấn", edit_state["pillText"])

            # Open and manually collapse via button
            page.click("#surg-assist-toggle-btn")
            self.assertEqual(page.evaluate("() => getComputedStyle(document.getElementById('surg-assist-picker-body')).display"), "flex")
            page.click("#surg-assist-toggle-btn")
            self.assertEqual(page.evaluate("() => getComputedStyle(document.getElementById('surg-assist-picker-body')).display"), "none")

            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_01_desktop_and_mobile_light_and_dark_assist_collapsible(self):
        target_day = self._new_server()
        port = _find_free_port()
        srv = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
        srv_thread.start()
        base_url = f"http://127.0.0.1:{port}"
        try:
            for label, vp, dark in (
                ("desktop_light", {"width": 1440, "height": 900}, False),
                ("desktop_dark", {"width": 1440, "height": 900}, True),
                ("mobile_light", {"width": 360, "height": 800}, False),
                ("mobile_dark", {"width": 360, "height": 800}, True),
            ):
                with self.subTest(case=label):
                    self._run_assist_flow(vp, dark, target_day, base_url)
        finally:
            srv.shutdown()
            srv_thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
