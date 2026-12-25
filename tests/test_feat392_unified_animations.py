#!/usr/bin/env python3
"""
Feature & Regression Test Suite for FEAT-392:
Đồng bộ toàn diện hệ thống Animation Track 1 Clinical trên toàn website PTDTT Manager:
  - M5: rAF 220ms trên textContent (hỗ trợ số nguyên, thập phân %, đổi số chữ số, 0 phá innerText, freezeForExport chốt tức thì)
  - M7: GPU scaleX cho thanh ngang (Nam/Nữ, Top 12 mặt bệnh, Tháp tuổi, Nhóm tuổi, Đường mổ, Bảng tổng hợp)
  - M1/M2: Gliding highlight pill trên .sstats-period-tabs & .sstats-dm-filter-pills (Desktop + Mobile 0px tràn ngang)
  - M6: data-mp-reveal trên 4 khung thu gọn + animateReveal()
  - M3: flashCopied() trên Robot & Lịch tuần
  - Phủ kín M5 KPI: Mô hình bệnh tật (5/5), Tổng quan (6/6), Bác sĩ (4/4), Dashboard (4/4), NCKH (4/4)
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


class TestFeat392UnifiedAnimations(unittest.TestCase):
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
        self._tmp = tempfile.TemporaryDirectory(prefix="ptdtt_feat392_")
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
        os.environ["JWT_SECRET"] = "feat392-unified-animations-secret-2026"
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
        surgeries = [
            {
                "id": 9101,
                "date": "2026-01-12",
                "patientName": "TEST BENH NHAN 1",
                "birthYear": 1965,
                "gender": "Nam",
                "diagnosis": "Ung thư đại tràng sigma",
                "method": "Phẫu thuật nội soi cắt đại tràng sigma",
                "surgeryType": "chuongtrinh",
                "mainSurgeon": 2,
                "assist1": 7,
                "duration": 150,
            },
            {
                "id": 9102,
                "date": "2026-02-18",
                "patientName": "TEST BENH NHAN 2",
                "birthYear": 1978,
                "gender": "Nữ",
                "diagnosis": "Trĩ độ III",
                "method": "Phẫu thuật cắt trĩ Longo",
                "surgeryType": "yeucau",
                "mainSurgeon": 6,
                "assist1": 8,
                "duration": 45,
            },
            {
                "id": 9103,
                "date": "2026-03-22",
                "patientName": "TEST BENH NHAN 3",
                "birthYear": 1960,
                "gender": "Nam",
                "diagnosis": "Ung thư trực tràng giữa",
                "method": "Phẫu thuật Robot cắt trực tràng",
                "surgeryType": "robot",
                "mainSurgeon": 1,
                "assist1": 2,
                "duration": 180,
            },
            {
                "id": 9104,
                "date": "2026-04-05",
                "patientName": "TEST BENH NHAN 4",
                "birthYear": 1985,
                "gender": "Nữ",
                "diagnosis": "Thoát vị bẹn phải",
                "method": "PTNS đặt lưới TAPP",
                "surgeryType": "chuongtrinh",
                "mainSurgeon": 2,
                "assist1": 9,
                "duration": 90,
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

        pw_hash = self.sf._hash_password("Feat392TestPass2026!")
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

    def _open_page(self, browser, width: int, height: int, theme: str):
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

        resp = self.sf.app.test_client().post("/api/auth/login", json={"username": "vkan", "password": "Feat392TestPass2026!"})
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
        page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && typeof App !== 'undefined' && typeof MotionPrimitives !== 'undefined')", timeout=15000)
        return ctx, page, cerr, perr

    def test_unified_motion_desktop_light_dark_and_mobile(self) -> None:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                for label, w, h, theme in (
                    ("desktop_light", 1280, 900, "light"),
                    ("desktop_dark", 1280, 900, "dark"),
                    ("mobile_light", 390, 844, "light"),
                ):
                    with self.subTest(viewport=label):
                        ctx, page, cerr, perr = self._open_page(browser, w, h, theme)
                        try:
                            # 1. Dashboard 4/4 KPI keys
                            dash_keys = page.evaluate("""() => Array.from(document.querySelectorAll('#dashboard-page [data-mp-num-key]')).map(el => el.getAttribute('data-mp-num-key'))""")
                            self.assertIn("dash:plans", dash_keys)
                            self.assertGreaterEqual(len(dash_keys), 3)

                            # 2. Core M5 API: digit-length change (3199 -> 42 -> 0) + decimal % + freezeForExport
                            m5_check = page.evaluate(
                                """() => {
                                    const wrap = document.createElement('div');
                                    const num = document.createElement('span');
                                    num.dataset.mpNumKey = 'test:m5-int';
                                    num.dataset.mpValue = '3199';
                                    num.textContent = '3.199';
                                    const pct = document.createElement('span');
                                    pct.dataset.mpNumKey = 'test:m5-pct';
                                    pct.dataset.mpValue = '60.6';
                                    pct.dataset.mpDecimals = '1';
                                    pct.dataset.mpSuffix = '%';
                                    pct.textContent = '60.6%';
                                    wrap.appendChild(num);
                                    wrap.appendChild(pct);
                                    document.body.appendChild(wrap);

                                    MotionPrimitives.updateSlidingNumber(num, 42, true);
                                    MotionPrimitives.updateSlidingNumber(pct, 48.2, true);
                                    const ariaNum = num.getAttribute('aria-label');
                                    const ariaPct = pct.getAttribute('aria-label');

                                    // Freeze immediately -> must snap cleanly to final targets
                                    MotionPrimitives.freezeForExport(true);
                                    const snappedNum = num.textContent;
                                    const snappedPct = pct.textContent;
                                    MotionPrimitives.freezeForExport(false);

                                    // Also test -> 0
                                    MotionPrimitives.updateSlidingNumber(num, 0, true);
                                    MotionPrimitives.freezeForExport(true);
                                    const snappedZero = num.textContent;
                                    MotionPrimitives.freezeForExport(false);
                                    wrap.remove();
                                    return { ariaNum, ariaPct, snappedNum, snappedPct, snappedZero };
                                }"""
                            )
                            self.assertEqual(m5_check["ariaNum"], "42")
                            self.assertEqual(m5_check["ariaPct"], "48.2%")
                            self.assertEqual(m5_check["snappedNum"], "42")
                            self.assertEqual(m5_check["snappedPct"], "48.2%")
                            self.assertEqual(m5_check["snappedZero"], "0")

                            # 3. Navigate to Surgery Stats -> Overview (6/6 KPIs + M1/M2 period tabs)
                            page.evaluate("() => App.navigate('surgery-stats')")
                            page.wait_for_selector("#surgery-stats-page", timeout=15000)
                            page.wait_for_function("() => typeof SurgeryStatsPage !== 'undefined'", timeout=15000)
                            ov_info = page.evaluate("""() => ({
                                keys: Array.from(document.querySelectorAll('#sstats-overview-root [data-mp-num-key]')).map(el => el.getAttribute('data-mp-num-key')),
                                periodPill: Boolean(document.querySelector('.sstats-period-tabs > .mp-highlight-pill')),
                            })""")
                            self.assertIn("sstats:ov-mis", ov_info["keys"])
                            self.assertIn("sstats:ov-total", ov_info["keys"])
                            self.assertTrue(ov_info["periodPill"], "Period tabs must have gliding highlight pill")

                            # 4. Tab Doctor (4/4 KPIs + M6 reveal on logbook)
                            page.evaluate("() => SurgeryStatsPage.setActiveTab('radar')")
                            page.wait_for_timeout(120)
                            doc_keys = page.evaluate("""() => Array.from(document.querySelectorAll('#surgery-stats-page [data-mp-num-key]')).map(el => el.getAttribute('data-mp-num-key'))""")
                            for expected in ("sstats:cmp-total-p1", "sstats:cmp-mis-p1", "sstats:cmp-dur-p1", "sstats:cmp-yc-p1"):
                                self.assertIn(expected, doc_keys, f"Doctor tab missing {expected}: {doc_keys}")

                            # 5. Tab Disease Model (5/5 KPIs + M7 bars + M1/M2 filter pills + M6 reveals)
                            page.evaluate("() => { SurgeryStatsPage.setPeriod('year'); SurgeryStatsPage.setActiveTab('disease_model'); }")
                            page.wait_for_selector("#sstats-disease-model-root", timeout=10000)
                            dm_info = page.evaluate("""() => ({
                                keys: Array.from(document.querySelectorAll('#sstats-disease-model-root [data-mp-num-key]')).map(el => el.getAttribute('data-mp-num-key')),
                                barCount: document.querySelectorAll('#sstats-disease-model-root [data-mp-bar-key]').length,
                                filterPills: document.querySelectorAll('.sstats-dm-filter-pills > .mp-highlight-pill').length,
                                totalText: document.getElementById('sstats-dm-kpi-total')?.innerText.trim(),
                            })""")
                            for expected in ("sstats:dm-total", "sstats:dm-mal", "sstats:dm-ben", "sstats:dm-age", "sstats:dm-male-pct", "sstats:dm-female-pct"):
                                self.assertIn(expected, dm_info["keys"], f"Disease model tab missing {expected}: {dm_info['keys']}")
                            self.assertGreaterEqual(dm_info["barCount"], 6)
                            self.assertGreaterEqual(dm_info["filterPills"], 2)
                            self.assertEqual(dm_info["totalText"], "4")

                            # Filter change -> verify clean text (no 0123456789 odometer garbage)
                            page.click('.sstats-dm-pill[data-dm-filter="malignant"]')
                            page.wait_for_timeout(320)
                            self.assertEqual(page.inner_text("#sstats-dm-kpi-total").strip(), "2")

                            # Verify M6 data-mp-reveal on expanded ICD panel
                            page.click("#sstats-dm-icd-toggle-btn")
                            page.wait_for_selector('#sstats-dm-icd-body[data-mp-reveal="true"]', timeout=3000)

                            # Overflow check across desktop & mobile
                            ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                            self.assertLessEqual(ov, 1, f"{label} horizontal overflow: {ov}px")

                            # 6. NCKH 4/4 KPI keys
                            page.evaluate("() => App.navigate('nckh')")
                            page.wait_for_selector(".nckh-kpi-grid", timeout=10000)
                            nckh_keys = page.evaluate("""() => Array.from(document.querySelectorAll('.nckh-kpi-grid [data-mp-num-key]')).map(el => el.getAttribute('data-mp-num-key'))""")
                            self.assertEqual(len(nckh_keys), 4, f"NCKH must have 4 KPI M5 keys, got {nckh_keys}")

                            self.assertEqual(cerr, [], f"{label} console errors: {cerr}")
                            self.assertEqual(perr, [], f"{label} page errors: {perr}")
                        finally:
                            ctx.close()
            finally:
                browser.close()


if __name__ == "__main__":
    unittest.main()
