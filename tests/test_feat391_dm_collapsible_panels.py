#!/usr/bin/env python3
"""
Feature & Regression Test Suite for FEAT-391:
Mặc định thu gọn 2 bảng lớn trên tab Thống kê PT → Mô hình bệnh tật:
  1. Ma Trận 2 Tầng: Nhóm Bệnh ICD-10 × Đường Mổ & 6 Trục Năng Lực (#sstats-dm-icd-panel)
  2. Xu Hướng Mô Hình Bệnh Tật Theo Tháng (#sstats-dm-monthly-panel)
Kiểm chứng trên Desktop (Light & Dark #0C1022) và Mobile (390×844):
  - Mặc định cả 2 đều thu gọn (aria-expanded="false", không render body).
  - Bấm mở / thu gọn độc lập từng phần.
  - Tự thu gọn lại khi đổi tab hoặc đổi khung thời gian (setPeriod / setActiveTab).
  - Vùng chạm Mobile >= 44px, 0px tràn ngang, 0 lỗi console/page.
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


class TestFeat391DmCollapsiblePanels(unittest.TestCase):
    def setUp(self) -> None:
        self._orig_env = {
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
        self._tmp = tempfile.TemporaryDirectory(prefix="ptdtt_feat391_")
        tmp_root = pathlib.Path(self._tmp.name)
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
        os.environ["JWT_SECRET"] = "feat391-dm-collapsible-test-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        self.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        self._orig_sf_attrs = {
            "DATA_DIR": self.sf.DATA_DIR,
            "DATA_FILE": self.sf.DATA_FILE,
            "AUTH_FILE": self.sf.AUTH_FILE,
            "LOG_DIR": self.sf.LOG_DIR,
            "_DB_LOCK_FILE": self.sf._DB_LOCK_FILE,
            "_data_lock": self.sf._data_lock,
        }

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        # Minimal multi-month surgery dataset so both ICD matrix and Monthly trend render
        surgeries = [
            {
                "id": 9001,
                "date": "2026-01-12",
                "patientName": "TEST BENH NHAN A",
                "birthYear": 1965,
                "gender": "Nam",
                "diagnosis": "Ung thư đại tràng sigma",
                "method": "Phẫu thuật nội soi cắt đại tràng sigma",
                "surgeryType": "chuongtrinh",
                "mainSurgeon": 2,
                "assist1": 7,
            },
            {
                "id": 9002,
                "date": "2026-02-18",
                "patientName": "TEST BENH NHAN B",
                "birthYear": 1978,
                "gender": "Nữ",
                "diagnosis": "Trĩ độ III",
                "method": "Phẫu thuật cắt trĩ Longo",
                "surgeryType": "chuongtrinh",
                "mainSurgeon": 6,
                "assist1": 8,
            },
            {
                "id": 9003,
                "date": "2026-03-22",
                "patientName": "TEST BENH NHAN C",
                "birthYear": 1960,
                "gender": "Nam",
                "diagnosis": "Ung thư trực tràng giữa",
                "method": "Phẫu thuật Robot cắt trực tràng",
                "surgeryType": "robot",
                "mainSurgeon": 1,
                "assist1": 2,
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
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 20},
            "_revisions": {k: 1 for k in self.sf.DELTA_SYNC_KEYS},
        }
        data_file = data_dir / "db.json"
        data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = self.sf._hash_password("Feat391TestPass2026!")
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
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

        self.sf.DATA_DIR = str(data_dir)
        self.sf.DATA_FILE = str(data_file)
        self.sf.AUTH_FILE = str(auth_file)
        self.sf.LOG_DIR = str(log_dir)
        self.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        self.sf._data_lock = threading.RLock()

        port = _find_free_port()
        self.server = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{port}"

    def tearDown(self) -> None:
        if getattr(self, "server", None):
            self.server.shutdown()
            self.thread.join(timeout=5)
        if getattr(self, "_orig_sf_attrs", None):
            for k, v in self._orig_sf_attrs.items():
                setattr(self.sf, k, v)
        if getattr(self, "_orig_env", None):
            for k, v in self._orig_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
        self._tmp.cleanup()

    def _open_dm_tab(self, browser, width: int, height: int, theme: str):
        ctx = browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        ctx.route(
            "**/api/emr*",
            lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'),
        )
        page = ctx.new_page()
        cerr: list[str] = []
        perr: list[str] = []
        page.on("console", lambda m: cerr.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda e: perr.append(str(e)))

        resp = self.sf.app.test_client().post("/api/auth/login", json={"username": "vkan", "password": "Feat391TestPass2026!"})
        self.assertEqual(resp.status_code, 200)
        body = resp.get_json()

        page.goto(self.base_url + "/manifest.json", wait_until="load", timeout=10000)
        page.evaluate(
            """([tok, userJson, theme]) => {
                localStorage.setItem('ptdtt_jwt', tok);
                localStorage.setItem('ptdtt_user', userJson);
                localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                localStorage.setItem('ptdtt_disable_tutorials', '1');
                localStorage.setItem('ptdtt_theme', theme);
            }""",
            [body["token"], json.dumps(body["user"]), theme],
        )
        page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
        page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && typeof App !== 'undefined')", timeout=15000)
        page.evaluate("() => App.navigate('surgery-stats')")
        page.wait_for_selector("#surgery-stats-page", timeout=15000)
        page.wait_for_function("() => typeof SurgeryStatsPage !== 'undefined'", timeout=15000)
        page.evaluate(
            """() => {
                SurgeryStatsPage.setPeriod('year');
                SurgeryStatsPage.setActiveTab('disease_model');
            }"""
        )
        page.wait_for_selector("#sstats-dm-icd-toggle-btn", timeout=10000)
        return ctx, page, cerr, perr

    def test_default_collapsed_independent_toggle_and_auto_reset(self) -> None:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                for label, w, h, theme in (
                    ("desktop_light", 1280, 900, "light"),
                    ("desktop_dark", 1280, 900, "dark"),
                    ("mobile_light", 390, 844, "light"),
                ):
                    with self.subTest(viewport=label):
                        ctx, page, cerr, perr = self._open_dm_tab(browser, w, h, theme)
                        try:
                            if w <= 768:
                                page.evaluate("() => SurgeryStatsPage.setDiseaseMobileSection('icd')")
                                page.wait_for_timeout(80)
                                self.assertEqual(page.get_attribute("#sstats-dm-icd-toggle-btn", "aria-expanded"), "false")
                                self.assertEqual(page.locator("#sstats-dm-icd-body").count(), 0)
                                btn_h = page.evaluate("() => document.getElementById('sstats-dm-icd-toggle-btn').getBoundingClientRect().height")
                                self.assertGreaterEqual(btn_h, 44.0)
                                page.click("#sstats-dm-icd-toggle-btn")
                                page.wait_for_selector("#sstats-dm-icd-body", timeout=3000)
                                self.assertEqual(page.get_attribute("#sstats-dm-icd-toggle-btn", "aria-expanded"), "true")
                                ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                                self.assertLessEqual(ov, 1)

                                page.evaluate("() => SurgeryStatsPage.setDiseaseMobileSection('monthly')")
                                page.wait_for_timeout(80)
                                self.assertEqual(page.get_attribute("#sstats-dm-monthly-toggle-btn", "aria-expanded"), "false")
                                self.assertEqual(page.locator("#sstats-dm-monthly-body").count(), 0)
                                m_btn_h = page.evaluate("() => document.getElementById('sstats-dm-monthly-toggle-btn').getBoundingClientRect().height")
                                self.assertGreaterEqual(m_btn_h, 44.0)
                                page.click("#sstats-dm-monthly-toggle-btn")
                                page.wait_for_selector("#sstats-dm-monthly-body", timeout=3000)
                                self.assertEqual(page.get_attribute("#sstats-dm-monthly-toggle-btn", "aria-expanded"), "true")
                                ov2 = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                                self.assertLessEqual(ov2, 1)
                            else:
                                # Default collapsed
                                self.assertEqual(page.get_attribute("#sstats-dm-icd-toggle-btn", "aria-expanded"), "false")
                                self.assertEqual(page.get_attribute("#sstats-dm-monthly-toggle-btn", "aria-expanded"), "false")
                                self.assertEqual(page.locator("#sstats-dm-icd-body").count(), 0)
                                self.assertEqual(page.locator("#sstats-dm-monthly-body").count(), 0)

                                # Expand ICD independently
                                page.click("#sstats-dm-icd-toggle-btn")
                                page.wait_for_selector(".sstats-dm-icd-table", timeout=3000)
                                self.assertEqual(page.get_attribute("#sstats-dm-icd-toggle-btn", "aria-expanded"), "true")
                                self.assertEqual(page.get_attribute("#sstats-dm-monthly-toggle-btn", "aria-expanded"), "false")
                                self.assertEqual(page.locator("#sstats-dm-monthly-body").count(), 0)

                                # Expand Monthly independently
                                page.click("#sstats-dm-monthly-toggle-btn")
                                page.wait_for_selector(".sstats-dm-monthly-table", timeout=3000)
                                self.assertEqual(page.get_attribute("#sstats-dm-monthly-toggle-btn", "aria-expanded"), "true")

                                # Collapse ICD again while Monthly remains expanded
                                page.click("#sstats-dm-icd-toggle-btn")
                                page.wait_for_timeout(80)
                                self.assertEqual(page.get_attribute("#sstats-dm-icd-toggle-btn", "aria-expanded"), "false")
                                self.assertEqual(page.locator("#sstats-dm-icd-body").count(), 0)
                                self.assertEqual(page.get_attribute("#sstats-dm-monthly-toggle-btn", "aria-expanded"), "true")

                                # Re-open ICD, then switch period -> both auto-collapse
                                page.click("#sstats-dm-icd-toggle-btn")
                                page.wait_for_selector("#sstats-dm-icd-body", timeout=3000)
                                page.evaluate("() => SurgeryStatsPage.setPeriod('all')")
                                page.wait_for_timeout(120)
                                self.assertEqual(page.get_attribute("#sstats-dm-icd-toggle-btn", "aria-expanded"), "false")
                                self.assertEqual(page.get_attribute("#sstats-dm-monthly-toggle-btn", "aria-expanded"), "false")

                                # Re-open both, switch tab away & back -> both auto-collapse
                                page.click("#sstats-dm-icd-toggle-btn")
                                page.click("#sstats-dm-monthly-toggle-btn")
                                page.wait_for_selector("#sstats-dm-monthly-body", timeout=3000)
                                page.evaluate("() => { SurgeryStatsPage.setActiveTab('overview'); SurgeryStatsPage.setActiveTab('disease_model'); }")
                                page.wait_for_timeout(120)
                                self.assertEqual(page.get_attribute("#sstats-dm-icd-toggle-btn", "aria-expanded"), "false")
                                self.assertEqual(page.get_attribute("#sstats-dm-monthly-toggle-btn", "aria-expanded"), "false")

                            self.assertEqual(cerr, [], f"{label} console errors: {cerr}")
                            self.assertEqual(perr, [], f"{label} page errors: {perr}")
                        finally:
                            ctx.close()
            finally:
                browser.close()


if __name__ == "__main__":
    unittest.main()
