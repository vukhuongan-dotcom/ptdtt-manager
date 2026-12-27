#!/usr/bin/env python3
"""
Verification Suite for FEAT-396:
Tắt giao diện bổ sung giới tính hàng loạt qua cờ `SurgeryStatsPage.GENDER_BACKFILL_ENABLED = false`:
1. Dù DB vẫn có ca thiếu giới tính (missCnt == 2), cả 3 lối vào đều bị ẩn:
   - `#sstats-gender-backfill-btn` (header Desktop)
   - `#sstats-dm-gender-backfill-btn` (KPI thứ 5 Mô hình bệnh tật)
   - Mục "Bổ sung giới tính" trong `openMobileToolsSheet()` (Mobile)
2. Gọi trực tiếp `SurgeryStatsPage.openGenderBackfillModal()` không mở `#gb-modal-root`.
3. Thẻ KPI thứ 5 `#sstats-dm-kpi-gender` vẫn hiển thị bình thường.
4. 0 lỗi console/page trên cả Desktop (1280x900) và Mobile (390x844).
"""

from __future__ import annotations

import copy
import datetime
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


class TestFeat396DisableGenderBackfill(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat396_")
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
        os.environ["JWT_SECRET"] = "feat396-disable-gb-test-secret-2026"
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

        today_str = datetime.date.today().isoformat()
        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        surgeries = [
            {
                "id": 99601,
                "patientName": "TRẦN NAM TEST",
                "birthYear": 1970,
                "gender": "Nam",
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "date": today_str,
                "duration": 60,
                "diagnosis": "Thoát vị bẹn",
                "method": "Lichtenstein",
                "mainSurgeon": 2,
                "assistSurgeon1": 9,
            },
            {
                "id": 99602,
                "patientName": "LÊ THIẾU GIỚI MỘT",
                "birthYear": 1965,
                "gender": "",
                "surgeryType": "yeucau",
                "approachType": "noisoi",
                "date": today_str,
                "duration": 90,
                "diagnosis": "Sỏi túi mật",
                "method": "PTNS cắt túi mật",
                "mainSurgeon": 2,
                "assistSurgeon1": 9,
            },
            {
                "id": 99603,
                "patientName": "PHẠM THIẾU GIỚI HAI",
                "birthYear": 1960,
                "gender": None,
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "date": today_str,
                "duration": 60,
                "diagnosis": "Bệnh trĩ",
                "method": "Longo",
                "mainSurgeon": 2,
                "assistSurgeon1": 9,
            },
        ]
        db_payload = {
            "_version": 20,
            "staff": copy.deepcopy(src_db.get("staff") or []),
            "departedStaff": [],
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "shcmSchedule": [],
            "plans": [],
            "surgeries": surgeries,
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
            "nextIds": {"staff": 200, "surgeries": 100000, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat396TestPass2026!")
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
            json={"username": "vkan", "password": "Feat396TestPass2026!"},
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
        page.evaluate("() => App.navigate('surgery-stats')")
        page.wait_for_function(
            "() => typeof SurgeryStatsPage !== 'undefined' && document.getElementById('surgery-stats-page') !== null",
            timeout=20000,
        )

    def test_gender_backfill_hidden_and_guarded(self) -> None:
        tok, user = self._api_login()

        # 1. Desktop (1280x900)
        ctx = self.browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        page = ctx.new_page()
        console_errors: list[str] = []
        page_errors: list[str] = []
        page.on("console", lambda m: console_errors.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        try:
            self._login(page, tok, user)

            self.assertFalse(page.evaluate("() => SurgeryStatsPage.GENDER_BACKFILL_ENABLED"))
            self.assertEqual(page.evaluate("() => SurgeryStatsPage._getMissingGenderSurgeries().length"), 2)
            self.assertEqual(page.locator("#sstats-gender-backfill-btn").count(), 0)

            page.evaluate("() => SurgeryStatsPage.setActiveTab('disease_model')")
            page.wait_for_selector("#sstats-dm-kpi-gender", state="visible", timeout=10000)
            self.assertEqual(page.locator("#sstats-dm-gender-backfill-btn").count(), 0)
            self.assertIn("Nam 100%", page.inner_text("#sstats-dm-kpi-gender"))

            # Direct modal call is guarded
            page.evaluate("() => SurgeryStatsPage.openGenderBackfillModal()")
            page.wait_for_timeout(150)
            self.assertEqual(page.locator("#gb-modal-root").count(), 0)
        finally:
            ctx.close()

        self.assertEqual(console_errors, [], f"Desktop console errors: {console_errors}")
        self.assertEqual(page_errors, [], f"Desktop page errors: {page_errors}")

        # 2. Mobile (390x844)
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
            mpage.evaluate("() => SurgeryStatsPage.openMobileToolsSheet()")
            mpage.wait_for_selector(".sstats-sheet-actions", state="visible", timeout=5000)
            self.assertNotIn("Bổ sung giới tính", mpage.inner_text(".sstats-sheet-actions"))
            mpage.evaluate("() => Modal.close()")
        finally:
            mctx.close()

        self.assertEqual(m_console_errors, [], f"Mobile console errors: {m_console_errors}")
        self.assertEqual(m_page_errors, [], f"Mobile page errors: {m_page_errors}")


if __name__ == "__main__":
    unittest.main()
