#!/usr/bin/env python3
"""
Verification Suite for FEAT-393:
Bổ sung lựa chọn bác sĩ ngoài khoa (`externalDoctors`, ID >= 101) cho mục
Bác sĩ phụ 1 (`assistSurgeon1`) ở ca mổ thường trên UnifiedSurgeryForm.
Kiểm chứng:
1. Cặp nút `#usf-a1-tab-khoa` / `#usf-a1-tab-ext` hiển thị trên Bước 3 ca thường.
2. Tìm nhanh theo tên và theo khoa/chuyên khoa; không áp khóa Trực Khoa/Trực BV
   cho bác sĩ ngoài khoa.
3. Lưu ca mới qua POST /api/surgeries thật (HTTP 200/201) với assistSurgeon1=102.
4. Lịch mổ tuần hiện tên gọn (không lặp `(Ngoại Tiêu hoá)`).
5. Hộp thoại Chi tiết ca mổ (`viewDetail`) hiện tên + `(Ngoại Tiêu hoá)`
   (fallback `(Ngoài khoa)` nếu `department` & `specialty` trống).
6. Sửa ca (`openEdit`) tự động mở tab `Ngoài khoa` và đánh dấu đúng BS #102.
7. Chặn trùng BS mổ chính: chọn #102 làm PTV chính tự xóa assist1 và ẩn khỏi lưới Phụ 1.
8. Chuyển sang loại `robot`: ẩn `#usf-std-assist-wrap`, hiện `#usf-robot-assist-wrap`,
   tự xóa ID BS ngoài khoa khỏi assist1.
9. Kiểm chứng Desktop (1280x900) & Mobile (390x844): 0 overflow, 0 console/page errors.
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


class TestFeat393Assist1ExternalDoctor(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat393_")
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
        os.environ["JWT_SECRET"] = "feat393-assist1-ext-test-secret-2026"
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
            {"id": 101, "name": "Lương Thanh Tùng", "title": "PGS.TS.BS", "department": "Ban giám đốc", "specialty": "Ngoại tổng quát", "active": True},
            {"id": 102, "name": "Hoàng Vĩnh Chúc", "title": "BSCKII", "department": "Ngoại Tiêu hoá", "specialty": "Tiêu hoá", "active": True},
            {"id": 105, "name": "Dương Văn Hải", "title": "TS.BS", "department": "", "specialty": "", "active": True},
        ]
        fallback_case = {
            "id": 99305,
            "patientName": "TRẦN VĂN KIỂM",
            "birthYear": 1970,
            "gender": "Nam",
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "date": "2026-12-28",
            "duration": 60,
            "diagnosis": "Thoát vị bẹn phải",
            "method": "Điều trị thoát vị bẹn (mổ mở)",
            "mainSurgeon": 10,
            "assistSurgeon1": 105,
            "notes": "Test fallback ngoài khoa",
        }
        # Put internal doctor id=12 (Phạm Thị Tuyết Minh) in trucKhoa/trucBV on 2026-12-28 (T2)
        # to verify internal doctors remain locked while external doctors are never locked.
        schedules = [
            {
                "weekKey": "2026-12-28",
                "positions": {
                    "trucKhoa": {
                        "T2_0": 12,
                    },
                    "trucBV": {
                        "T2_0": 12,
                    },
                    "mo": {},
                },
                "notes": "",
                "noteItems": [],
            }
        ]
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
            "surgeries": [fallback_case],
            "surgeriesTrash": [],
            "schedules": schedules,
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
            "nextIds": {"staff": 200, "surgeries": 100000, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat393TestPass2026!")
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
            json={"username": "vkan", "password": "Feat393TestPass2026!"},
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

    def test_desktop_create_detail_edit_dup_robot_and_mobile(self) -> None:
        tok, user = self._api_login()
        # 1. Desktop end-to-end flow
        ctx = self.browser.new_context(
            viewport={"width": 1280, "height": 900},
            service_workers="block",
        )
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        page = ctx.new_page()
        console_errors: list[str] = []
        page_errors: list[str] = []
        page.on("console", lambda m: console_errors.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        try:
            self._login(page, tok, user)

            # Open new standard case on 2026-12-28
            page.evaluate("() => UnifiedSurgeryForm.openNew({ date: '2026-12-28', surgeryType: 'chuongtrinh' })")
            page.wait_for_selector("#usf-sheet", timeout=10000)

            # Fill Step 1
            page.fill("#usf-inp-name", "NGUYỄN VĂN PHỐI")
            page.fill("#usf-inp-birth", "1968")
            page.evaluate(
                """() => {
                    const g = document.querySelector('[data-usf-gender="Nam"]');
                    if (g) g.click();
                }"""
            )
            page.click('[data-usf-act="next"]')
            page.wait_for_selector("#usf-sec-2:not([hidden])", timeout=10000)

            # Fill Step 2 (minimal valid clinical fields)
            page.evaluate(
                """() => {
                    UnifiedSurgeryForm.state.approach = 'mo';
                    UnifiedSurgeryForm.state.diagnosis = 'U đại tràng sigma';
                    UnifiedSurgeryForm.state.method = 'Cắt đại tràng sigma (mổ mở)';
                    UnifiedSurgeryForm.state.duration = 90;
                    UnifiedSurgeryForm.state.dvktId = 'OUTSIDE_CATALOG';
                    UnifiedSurgeryForm.state.outsideCatalog = true;
                    UnifiedSurgeryForm.state.outsideReason = 'Kiểm thử FEAT-393';
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm._renderAll();
                }"""
            )
            page.wait_for_selector("#usf-sec-3:not([hidden])", timeout=10000)

            # Verify Assist 1 tabs exist & default is Trong khoa (internal #12 is locked by trucKhoa)
            self.assertEqual(page.get_attribute("#usf-a1-tab-khoa", "aria-pressed"), "true")
            self.assertEqual(page.get_attribute("#usf-a1-tab-ext", "aria-pressed"), "false")
            tile12 = page.locator('[data-usf-a1="12"]')
            tile12.wait_for(state="visible", timeout=5000)
            self.assertTrue(tile12.is_disabled(), "Internal doctor on trucKhoa must stay locked")
            self.assertIn("Khóa: Trực Khoa", tile12.inner_text())

            # Pick internal main surgeon (id=2 Vũ Khương An)
            page.click('[data-usf-main="2"]')

            # Switch Assist 1 to Ngoài khoa
            page.click("#usf-a1-tab-ext")
            self.assertEqual(page.get_attribute("#usf-a1-tab-ext", "aria-pressed"), "true")
            self.assertEqual(page.get_attribute("#usf-a1-tab-khoa", "aria-pressed"), "false")

            # Search by name
            page.fill("#usf-inp-a1-search", "Hoàng Vĩnh Chúc")
            page.wait_for_selector('[data-usf-a1="102"]', timeout=5000)
            # Search by department
            page.fill("#usf-inp-a1-search", "Ngoại Tiêu hoá")
            tile102 = page.locator('[data-usf-a1="102"]')
            tile102.wait_for(state="visible", timeout=5000)
            self.assertFalse(tile102.is_disabled(), "External doctor must NOT be locked by trucKhoa")
            tile_txt = tile102.inner_text()
            self.assertIn("Tiêu hoá", tile_txt)
            self.assertNotIn("Trực Khoa", tile_txt)
            self.assertNotIn("Trực BV", tile_txt)

            # Select #102 as Assist 1
            tile102.click()
            self.assertEqual(page.get_attribute('[data-usf-a1="102"]', "aria-pressed"), "true")

            # Save via real POST /api/surgeries
            with page.expect_response(lambda r: "/api/surgeries" in r.url and r.request.method == "POST") as resp_info:
                page.click('[data-usf-act="save"]')
            resp = resp_info.value
            self.assertIn(resp.status, (200, 201), f"POST /api/surgeries failed: {resp.status} {resp.text()}")
            created_json = resp.json()
            created_id = (
                created_json.get("id")
                or (created_json.get("surgery") or {}).get("id")
                or (created_json.get("item") or {}).get("id")
            )
            self.assertTrue(created_id, f"Missing created id in response: {created_json}")

            # Verify DB persisted assistSurgeon1 == 102
            db_now = json.loads(self.data_file.read_text(encoding="utf-8"))
            saved = next(s for s in db_now["surgeries"] if int(s["id"]) == int(created_id))
            self.assertEqual(int(saved["assistSurgeon1"]), 102)

            # Verify weekly schedule card renders clean name WITHOUT (Ngoại Tiêu hoá)
            page.evaluate(
                """() => {
                    SurgeryPage.jumpToDate('2026-12-28');
                    SurgeryPage.toggleAllCards();
                }"""
            )
            page.wait_for_timeout(400)
            sched_txt = page.locator("#main-content").inner_text()
            self.assertIn("Hoàng Vĩnh Chúc", sched_txt)
            self.assertNotIn("(Ngoại Tiêu hoá)", sched_txt)

            # Verify Surgery Detail Modal shows (Ngoại Tiêu hoá)
            page.evaluate(f"() => SurgeryPage.viewDetail({int(created_id)})")
            page.wait_for_selector(".cdm-root", timeout=5000)
            detail_txt = page.locator(".cdm-root").inner_text()
            self.assertIn("Hoàng Vĩnh Chúc", detail_txt)
            self.assertIn("(Ngoại Tiêu hoá)", detail_txt)
            self.assertEqual(page.locator(".cdm-ext-dept").count(), 1)
            page.evaluate("() => Modal.close()")

            # Verify fallback '(Ngoài khoa)' for id=105 (empty department & specialty)
            page.evaluate("() => SurgeryPage.viewDetail(99305)")
            page.wait_for_selector(".cdm-root", timeout=5000)
            fb_txt = page.locator(".cdm-root").inner_text()
            self.assertIn("Dương Văn Hải", fb_txt)
            self.assertIn("(Ngoài khoa)", fb_txt)
            page.evaluate("() => Modal.close()")

            # Verify openEdit auto-switches Assist 1 tab to Ngoài khoa and highlights #102
            page.evaluate(f"() => UnifiedSurgeryForm.openEdit({int(created_id)}, 3)")
            page.wait_for_selector("#usf-sec-3:not([hidden])", timeout=10000)
            self.assertEqual(page.get_attribute("#usf-a1-tab-ext", "aria-pressed"), "true")
            self.assertEqual(page.get_attribute('[data-usf-a1="102"]', "aria-pressed"), "true")

            # Verify duplicate block: picking #102 as mainSurgeon clears assist1 & hides #102 in Assist 1 grid
            page.click("#usf-tab-ext")
            page.click('[data-usf-main="102"]')
            a1_after_dup = page.evaluate("() => UnifiedSurgeryForm.state.assist1")
            self.assertIsNone(a1_after_dup)
            self.assertEqual(page.locator('[data-usf-a1="102"]').count(), 0)

            # Re-select internal main & external assist1, then switch to robot -> hides std wrap & clears ext assist1
            page.click("#usf-tab-khoa")
            page.click('[data-usf-main="2"]')
            page.click('[data-usf-a1="102"]')
            self.assertEqual(page.evaluate("() => UnifiedSurgeryForm.state.assist1"), 102)
            page.evaluate("() => UnifiedSurgeryForm._setSurgeryType('robot')")
            self.assertTrue(page.locator("#usf-std-assist-wrap").is_hidden())
            self.assertFalse(page.locator("#usf-robot-assist-wrap").is_hidden())
            self.assertIsNone(page.evaluate("() => UnifiedSurgeryForm.state.assist1"))

            # Desktop horizontal overflow check
            overflow_dt = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            self.assertLessEqual(overflow_dt, 1, f"Desktop horizontal overflow: {overflow_dt}px")
            page.evaluate("() => UnifiedSurgeryForm.close()")
        finally:
            ctx.close()

        self.assertEqual(console_errors, [], f"Desktop console errors: {console_errors}")
        self.assertEqual(page_errors, [], f"Desktop page errors: {page_errors}")

        # 2. Mobile 390x844 layout & touch check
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
            mpage.evaluate("() => UnifiedSurgeryForm.openNew({ date: '2026-12-28', surgeryType: 'yeucau' })")
            mpage.wait_for_selector("#usf-sheet", timeout=10000)
            mpage.evaluate(
                """() => {
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm.state.a1Tab = 'ext';
                    UnifiedSurgeryForm._renderAll();
                }"""
            )
            mpage.wait_for_selector("#usf-a1-tab-ext", timeout=5000)
            self.assertEqual(mpage.get_attribute("#usf-a1-tab-ext", "aria-pressed"), "true")
            mpage.wait_for_selector('[data-usf-a1="102"]', timeout=5000)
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
