#!/usr/bin/env python3
"""
Verification Suite for FEAT-394:
Miễn bắt buộc Bác sĩ phụ 1 (`assistSurgeon1`) trên UnifiedSurgeryForm khi:
1. PTV chính là bác sĩ ngoài khoa (`scope === 'ext'`, ví dụ TS.BS Đỗ Lệnh Hùng id=212).
2. Đường mổ Nội soi tiêu hóa (`approach === 'nsth'`).
Đồng thời:
3. Giữ nguyên bắt buộc BS phụ 1 cho ca mổ thường của BS trong khoa (approach != 'nsth').
4. Giới hạn chiều cao `.ds-doc-grid` (`max-height: 280px; overflow-y: auto`) để
   danh sách 31 BS ngoài khoa không đẩy khuất mục BS phụ 1.
5. Kiểm chứng cả Desktop (1280x900) và Mobile (390x844): 0 overflow, 0 console/page errors.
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


class TestFeat394OptionalAssist1ExtNsth(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat394_")
        cls.tmp_root = pathlib.Path(cls.tmp_obj.name)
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
        os.environ["JWT_SECRET"] = "feat394-optional-assist1-test-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls._orig_sf_attrs = {
            "DATA_DIR": cls.sf.DATA_DIR,
            "DATA_FILE": cls.sf.DATA_FILE,
            "AUTH_FILE": cls.sf.AUTH_FILE,
            "LOG_DIR": cls.sf.LOG_DIR,
            "_DB_LOCK_FILE": cls.sf._DB_LOCK_FILE,
            "_data_lock": cls.sf._data_lock,
        }

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        ext_docs = [
            {"id": 101, "name": "Lương Thanh Tùng", "title": "PGS.TS.BS", "department": "Ban giám đốc", "active": True},
            {"id": 102, "name": "Hoàng Vĩnh Chúc", "title": "BSCKII", "department": "Ngoại Tiêu hoá", "active": True},
            {"id": 212, "name": "Đỗ Lệnh Hùng", "title": "TS.BS", "department": "Phẫu thuật tạo hình niệu đạo", "active": True},
        ]
        # Add filler external docs so the grid genuinely scrolls at max-height 280px
        for idx in range(103, 125):
            ext_docs.append(
                {"id": idx, "name": f"Bác sĩ Ngoài {idx}", "title": "BSCKII", "department": "Ngoại tổng quát", "active": True}
            )

        db_payload = {
            "_version": 20,
            "staff": copy.deepcopy(src_db.get("staff") or []),
            "departedStaff": [],
            "externalDoctors": ext_docs,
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
            "nextIds": {"staff": 300, "surgeries": 200000, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat394TestPass2026!")
        users = {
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
            }
        }
        cls.auth_file = cls.data_dir / "auth.json"
        cls.auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(cls.auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = threading.RLock()

        cls.port = _find_free_port()
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.browser.close()
        finally:
            cls.pw.stop()
        cls.server.shutdown()
        cls.thread.join(timeout=5)
        for k, v in cls._orig_sf_attrs.items():
            setattr(cls.sf, k, v)
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    def _api_login(self) -> tuple[str, dict]:
        r = self.sf.app.test_client().post(
            "/api/auth/login",
            json={"username": "vkan", "password": "Feat394TestPass2026!"},
        )
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        b = r.get_json()
        return b["token"], b["user"]

    def _login(self, page, tok: str, user: dict) -> None:
        page.goto(self.base_url + "/manifest.json", wait_until="load", timeout=10000)
        page.evaluate(
            """([t, u]) => {
                localStorage.setItem('ptdtt_jwt', t);
                localStorage.setItem('ptdtt_user', u);
                localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                localStorage.setItem('ptdtt_theme', 'light');
                localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                localStorage.setItem('ptdtt_disable_tutorials', '1');
            }""",
            [tok, json.dumps(user)],
        )
        page.goto(self.base_url + "/", wait_until="networkidle", timeout=20000)
        page.wait_for_function(
            "() => typeof Store !== 'undefined' && Store._hasLoadedServerOnce && typeof App !== 'undefined'",
            timeout=20000,
        )
        page.evaluate("() => App.navigate('surgery')")
        page.wait_for_function(
            "() => typeof SurgeryPage !== 'undefined' && typeof UnifiedSurgeryForm !== 'undefined'",
            timeout=20000,
        )

    def test_optional_assist1_ext_nsth_and_grid_cap(self) -> None:
        tok, user = self._api_login()

        # 1. Desktop checks
        ctx = self.browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        page = ctx.new_page()
        console_errors: list[str] = []
        page_errors: list[str] = []
        page.on("console", lambda m: console_errors.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        try:
            self._login(page, tok, user)

            # Case A: bankhan + external main surgeon (id=212 TS.BS Đỗ Lệnh Hùng) + assist1 = null
            page.evaluate("() => UnifiedSurgeryForm.openNew({ date: '2026-12-25', surgeryType: 'bankhan' })")
            page.wait_for_selector("#usf-sheet", timeout=10000)
            page.evaluate(
                """() => {
                    UnifiedSurgeryForm.state.patientName = 'TRẦN VĂN NHẬT';
                    UnifiedSurgeryForm.state.birthYear = 1993;
                    UnifiedSurgeryForm.state.gender = 'Nam';
                    UnifiedSurgeryForm.state.approach = 'noisoi';
                    UnifiedSurgeryForm.state.diagnosis = 'Nhiễm khuẩn huyết, AKI';
                    UnifiedSurgeryForm.state.method = 'Nội soi đặt JJ niệu quản hai bên';
                    UnifiedSurgeryForm.state.duration = 120;
                    UnifiedSurgeryForm.state.dvktId = 'OUTSIDE_CATALOG';
                    UnifiedSurgeryForm.state.outsideCatalog = true;
                    UnifiedSurgeryForm.state.outsideReason = 'Thủ thuật chuyên khoa Tiết niệu';
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm._renderAll();
                }"""
            )
            page.wait_for_selector("#usf-sec-3:not([hidden])", timeout=10000)

            # Before picking external surgeon, internal #2 requires Assist 1
            page.click('[data-usf-main="2"]')
            lbl_req = page.inner_text("#usf-a1-label")
            self.assertIn("*", lbl_req)
            self.assertEqual(page.locator("#usf-a1-label .ds-req").count(), 1)
            self.assertIn("Chọn bác sĩ phụ 1", page.evaluate("() => UnifiedSurgeryForm.validateStep(3)"))

            # Switch to Ngoài khoa tab and check .ds-doc-grid max-height & overflow-y
            page.click("#usf-tab-ext")
            grid_style = page.evaluate(
                """() => {
                    const g = document.getElementById('usf-main-grid');
                    const cs = getComputedStyle(g);
                    return { maxHeight: cs.maxHeight, overflowY: cs.overflowY, scrollHeight: g.scrollHeight, clientHeight: g.clientHeight };
                }"""
            )
            self.assertEqual(grid_style["maxHeight"], "280px", f"Unexpected maxHeight: {grid_style}")
            self.assertEqual(grid_style["overflowY"], "auto", f"Unexpected overflowY: {grid_style}")
            self.assertGreater(grid_style["scrollHeight"], grid_style["clientHeight"], f"Grid should scroll: {grid_style}")

            # Select TS.BS Đỗ Lệnh Hùng (id=212), leave assist1 empty -> optional & saveable
            page.click('[data-usf-main="212"]')
            lbl_opt = page.inner_text("#usf-a1-label")
            self.assertIn("(tùy chọn", lbl_opt)
            self.assertEqual(page.locator("#usf-a1-label .ds-req").count(), 0)
            self.assertEqual(page.evaluate("() => UnifiedSurgeryForm.validateStep(3)"), [])

            with page.expect_response(lambda r: "/api/surgeries" in r.url and r.request.method == "POST") as resp_ext_info:
                page.click('[data-usf-act="save"]')
            resp_ext = resp_ext_info.value
            self.assertIn(resp_ext.status, (200, 201), f"POST ext failed: {resp_ext.status} {resp_ext.text()}")
            ext_id = (resp_ext.json().get("surgery") or {}).get("id")
            self.assertTrue(ext_id)
            db_now = json.loads(self.data_file.read_text(encoding="utf-8"))
            saved_ext = next(s for s in db_now["surgeries"] if int(s["id"]) == int(ext_id))
            self.assertEqual(int(saved_ext["mainSurgeon"]), 212)
            self.assertIsNone(saved_ext.get("assistSurgeon1"))

            # Case B: internal main surgeon (id=2) + approach='nsth' + assist1 = null -> optional & saveable
            page.evaluate("() => UnifiedSurgeryForm.openNew({ date: '2026-12-26', surgeryType: 'chuongtrinh' })")
            page.wait_for_selector("#usf-sheet", timeout=10000)
            page.evaluate(
                """() => {
                    UnifiedSurgeryForm.state.patientName = 'NGUYỄN NSTH TEST';
                    UnifiedSurgeryForm.state.birthYear = 1975;
                    UnifiedSurgeryForm.state.gender = 'Nam';
                    UnifiedSurgeryForm.state.approach = 'nsth';
                    UnifiedSurgeryForm.state.diagnosis = 'Polyp đại tràng';
                    UnifiedSurgeryForm.state.method = 'Cắt polyp đại tràng qua nội soi';
                    UnifiedSurgeryForm.state.duration = 30;
                    UnifiedSurgeryForm.state.mainSurgeonId = 2;
                    UnifiedSurgeryForm.state.assist1 = null;
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm._renderAll();
                }"""
            )
            page.wait_for_selector("#usf-sec-3:not([hidden])", timeout=10000)
            self.assertIn("(tùy chọn", page.inner_text("#usf-a1-label"))
            self.assertEqual(page.locator("#usf-a1-label .ds-req").count(), 0)
            self.assertEqual(page.evaluate("() => UnifiedSurgeryForm.validateStep(3)"), [])

            with page.expect_response(lambda r: "/api/surgeries" in r.url and r.request.method == "POST") as resp_nsth_info:
                page.click('[data-usf-act="save"]')
            resp_nsth = resp_nsth_info.value
            self.assertIn(resp_nsth.status, (200, 201), f"POST nsth failed: {resp_nsth.status} {resp_nsth.text()}")
            nsth_id = (resp_nsth.json().get("surgery") or {}).get("id")
            self.assertTrue(nsth_id)
            db_now = json.loads(self.data_file.read_text(encoding="utf-8"))
            saved_nsth = next(s for s in db_now["surgeries"] if int(s["id"]) == int(nsth_id))
            self.assertEqual(saved_nsth["approachType"], "nsth")
            self.assertIsNone(saved_nsth.get("assistSurgeon1"))

            # Case C: internal main surgeon (id=2) + approach='mo' + assist1 = null -> MUST stay mandatory
            page.evaluate("() => UnifiedSurgeryForm.openNew({ date: '2026-12-27', surgeryType: 'chuongtrinh' })")
            page.wait_for_selector("#usf-sheet", timeout=10000)
            page.evaluate(
                """() => {
                    UnifiedSurgeryForm.state.patientName = 'NGUYỄN MỔ MỞ';
                    UnifiedSurgeryForm.state.birthYear = 1970;
                    UnifiedSurgeryForm.state.gender = 'Nữ';
                    UnifiedSurgeryForm.state.approach = 'mo';
                    UnifiedSurgeryForm.state.diagnosis = 'Thoát vị bẹn';
                    UnifiedSurgeryForm.state.method = 'Lichtenstein';
                    UnifiedSurgeryForm.state.duration = 60;
                    UnifiedSurgeryForm.state.dvktId = 'OUTSIDE_CATALOG';
                    UnifiedSurgeryForm.state.outsideCatalog = true;
                    UnifiedSurgeryForm.state.outsideReason = 'Kiểm thử bắt buộc phụ 1';
                    UnifiedSurgeryForm.state.mainSurgeonId = 2;
                    UnifiedSurgeryForm.state.assist1 = null;
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm._renderAll();
                }"""
            )
            page.wait_for_selector("#usf-sec-3:not([hidden])", timeout=10000)
            self.assertEqual(page.locator("#usf-a1-label .ds-req").count(), 1)
            self.assertIn("Chọn bác sĩ phụ 1", page.evaluate("() => UnifiedSurgeryForm.validateStep(3)"))

            overflow_dt = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            self.assertLessEqual(overflow_dt, 1, f"Desktop horizontal overflow: {overflow_dt}px")
            page.evaluate("() => UnifiedSurgeryForm.close()")
        finally:
            ctx.close()

        self.assertEqual(console_errors, [], f"Desktop console errors: {console_errors}")
        self.assertEqual(page_errors, [], f"Desktop page errors: {page_errors}")

        # 2. Mobile 390x844 checks
        mctx = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            service_workers="block",
        )
        mctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        mpage = mctx.new_page()
        m_console_errors: list[str] = []
        m_page_errors: list[str] = []
        mpage.on("console", lambda m: m_console_errors.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        mpage.on("pageerror", lambda e: m_page_errors.append(str(e)))
        try:
            self._login(mpage, tok, user)
            mpage.evaluate("() => UnifiedSurgeryForm.openNew({ date: '2026-12-25', surgeryType: 'bankhan' })")
            mpage.wait_for_selector("#usf-sheet", timeout=10000)
            mpage.evaluate(
                """() => {
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm.state.docTab = 'ext';
                    UnifiedSurgeryForm.state.mainSurgeonId = 212;
                    UnifiedSurgeryForm._renderAll();
                }"""
            )
            mpage.wait_for_selector("#usf-a1-label", timeout=5000)
            self.assertIn("(tùy chọn", mpage.inner_text("#usf-a1-label"))
            mgrid = mpage.evaluate(
                """() => {
                    const cs = getComputedStyle(document.getElementById('usf-main-grid'));
                    return { maxHeight: cs.maxHeight, overflowY: cs.overflowY };
                }"""
            )
            self.assertEqual(mgrid["maxHeight"], "280px")
            self.assertEqual(mgrid["overflowY"], "auto")
            overflow_mb = mpage.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            self.assertLessEqual(overflow_mb, 1, f"Mobile horizontal overflow: {overflow_mb}px")
            sheet_ov = mpage.evaluate(
                "() => { const s = document.getElementById('usf-body'); return s ? s.scrollWidth - s.clientWidth : 0; }"
            )
            self.assertLessEqual(sheet_ov, 1, f"Mobile sheet body overflow: {sheet_ov}px")
            mpage.evaluate("() => UnifiedSurgeryForm.close()")
        finally:
            mctx.close()

        self.assertEqual(m_console_errors, [], f"Mobile console errors: {m_console_errors}")
        self.assertEqual(m_page_errors, [], f"Mobile page errors: {m_page_errors}")


if __name__ == "__main__":
    unittest.main()
