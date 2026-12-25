#!/usr/bin/env python3
"""
Automated Unit + Parity + Playwright E2E tests for FEAT-261:
1. 100% parity between Python scripts/disease_model_engine.py and JS js/disease-model.js
   across representative real-world clinical diagnoses & methods (Zero-PHI).
2. Automatic cutoff resolution: --cutoff auto resolves to 11M (2026-11-30) on 2026-12-03
   and automatically switches to full 12M (2026-12-31) once past 2026-12-31.
3. Playwright E2E (Chromium Desktop 1440x900 & Mobile 360x800, Light & Dark #0C1022):
   Subtab 'Mô hình bệnh tật' renders 4 KPIs, Top conditions, Age distribution,
   2-tier ICD-10 x 6-axis matrix, drill-down rows, malignancy & period filters,
   with 0 console/page errors and 0 horizontal overflow.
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
import subprocess
import sys
import tempfile
import threading
import unittest
import uuid
from datetime import datetime, timedelta, timezone

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "scripts"))

import disease_model_engine as dme  # noqa: E402


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _node_bin() -> str:
    for candidate in ("/opt/homebrew/bin/node", "/usr/local/bin/node", "node"):
        if os.path.exists(candidate) or shutil.which(candidate):
            return candidate
    return "node"


SAMPLE_CASES = [
    {"id": 1, "date": "2026-01-10", "birthYear": 1957, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Hồi tràng ra da/ K trực tràng đã mổ", "method": "Cắt đoạn ruột non, lập lại lưu thông"},
    {"id": 2, "date": "2026-02-12", "birthYear": 1966, "surgeryType": "robot", "approachType": "robot", "diagnosis": "K trực tràng giữa", "method": "Phẫu thuật Robot cắt trước thấp (LAR)"},
    {"id": 3, "date": "2026-03-15", "birthYear": 1962, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "K đại tràng sigma", "method": "PTNS cắt đại tràng sigma"},
    {"id": 4, "date": "2026-04-18", "birthYear": 1988, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Rò hậu môn phức tạp", "method": "Cắt đường rò hậu môn"},
    {"id": 5, "date": "2026-05-09", "birthYear": 1982, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Trĩ hỗn hợp độ III", "method": "Phẫu thuật Longo"},
    {"id": 6, "date": "2026-06-11", "birthYear": 1995, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Condyloma hậu môn", "method": "Đốt u sùi condyloma"},
    {"id": 7, "date": "2026-06-22", "birthYear": 1971, "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "Thóat vị bẹn phải", "method": "PTNS đặt lưới TAPP"},
    {"id": 8, "date": "2026-07-04", "birthYear": 1959, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "Thoát vị vết mổ cũ", "method": "PTNS phục hồi thành bụng"},
    {"id": 9, "date": "2026-07-19", "birthYear": 1974, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "Sỏi túi mật đau", "method": "PTNS cắt túi mật"},
    {"id": 10, "date": "2026-08-08", "birthYear": 1960, "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "K dạ dày hang vị", "method": "PTNS cắt bán phần dưới dạ dày"},
    {"id": 11, "date": "2026-08-21", "birthYear": 1985, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "Co thắt tâm vị", "method": "PTNS mở cơ thực quản Heller"},
    {"id": 12, "date": "2026-09-03", "birthYear": 1998, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Xoang tổ lông vùng cùng cụt", "method": "Cắt xoang tổ lông"},
    {"id": 13, "date": "2026-09-14", "birthYear": 1968, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Theo dõi carcinomatosis ổ bụng", "method": "Sinh thiết phúc mạc"},
    {"id": 14, "date": "2026-09-28", "birthYear": 1979, "surgeryType": "bankhan", "approachType": "noisoi", "diagnosis": "Viêm ruột thừa cấp", "method": "PTNS cắt ruột thừa"},
    {"id": 15, "date": "2026-10-06", "birthYear": 1964, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Nứt hậu môn mạn tính", "method": "Cắt cơ thắt trong hậu môn"},
    {"id": 16, "date": "2026-10-19", "birthYear": 1952, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Áp xe cạnh hậu môn", "method": "Rạch thoát mủ áp xe"},
    {"id": 17, "date": "2026-10-25", "birthYear": 1967, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Đóng hồi tràng ra da", "method": "Đóng hồi tràng"},
    {"id": 18, "date": "2026-11-05", "birthYear": 1973, "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "U đại tràng góc gan", "method": "PTNS cắt đại tràng phải"},
    {"id": 19, "date": "2026-11-18", "birthYear": 1991, "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "Nang niệu rốn", "method": "PTNS cắt nang niệu rốn"},
    {"id": 20, "date": "2026-11-26", "birthYear": 1963, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Hẹp niệu quản trái", "method": "Tạo hình niệu quản"},
    {"id": 21, "date": "2026-12-10", "birthYear": 1970, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Trĩ độ IV", "method": "Cắt trĩ Milligan-Morgan"},
    {"id": 22, "date": "2026-11-28", "birthYear": 1965, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "U dưới niêm trực tràng", "method": "PTNS cắt u dưới niêm"},
]


class TestFeat261DiseaseModelTab(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat261_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat261-unit-test-secret-2026-ptdtt"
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
                ],
                "departedStaff": [],
                "rooms": [],
                "externalDoctors": [],
            }

        cls.pw_hash = cls.sf._hash_password("Feat261Test!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612030930"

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

    def test_01_js_vs_python_taxonomy_parity(self):
        tax = dme.load_taxonomy()
        compiled = dme.CompiledTaxonomy(tax)
        py_out = [
            {
                "id": s["id"],
                "icdGroup": c["icdGroup"],
                "malignancy": c["malignancy"],
                "hasCancerHistory": c["hasCancerHistory"],
                "conditionKey": c["conditionKey"],
                "conditionIcdCode": c["conditionIcdCode"],
                "ageGroup": c["ageGroup"],
            }
            for s in SAMPLE_CASES
            for c in [dme.classify_surgery_disease(s, compiled)]
        ]

        node_script = (
            f"const dm = require({json.dumps(str(REPO_ROOT / 'js' / 'disease-model.js'))});"
            f"const cases = {json.dumps(SAMPLE_CASES, ensure_ascii=False)};"
            "const out = cases.map(s => { const c = dm.classifySurgery(s); return {"
            "id: s.id, icdGroup: c.icdGroup, malignancy: c.malignancy, "
            "hasCancerHistory: c.hasCancerHistory, conditionKey: c.conditionKey, conditionIcdCode: c.conditionIcdCode, ageGroup: c.ageGroup }; });"
            "console.log(JSON.stringify(out));"
        )
        proc = subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True)
        js_out = json.loads(proc.stdout)

        self.assertEqual(len(js_out), len(py_out))
        for j, p in zip(js_out, py_out):
            self.assertEqual(j, p, f"Parity mismatch on case id={p['id']}: js={j} vs py={p}")

        # Verify stoma with cancer history stays benign Z43_Z93 with hasCancerHistory=True
        self.assertEqual(py_out[0]["icdGroup"], "Z43_Z93")
        self.assertEqual(py_out[0]["malignancy"], "benign")
        self.assertTrue(py_out[0]["hasCancerHistory"])
        # Verify stoma without cancer history has hasCancerHistory=False
        self.assertEqual(py_out[16]["icdGroup"], "Z43_Z93")
        self.assertFalse(py_out[16]["hasCancerHistory"])

    def test_02_auto_cutoff_11m_vs_full_12m_transition(self):
        tax = dme.load_taxonomy()
        res_11m = dme.aggregate_disease_model(SAMPLE_CASES, tax, year=2026, cutoff_date="auto", today_vn="2026-12-03")
        self.assertEqual(res_11m["cutoffInfo"]["cutoffDate"], "2026-11-30")
        self.assertEqual(res_11m["cutoffInfo"]["completedMonths"], 11)
        self.assertFalse(res_11m["cutoffInfo"]["isFullYear"])
        self.assertEqual(res_11m["current"]["total"], 21)
        self.assertEqual(res_11m["scheduledFutureCount"], 1)

        res_12m = dme.aggregate_disease_model(SAMPLE_CASES, tax, year=2026, cutoff_date="auto", today_vn="2027-01-02")
        self.assertEqual(res_12m["cutoffInfo"]["cutoffDate"], "2026-12-31")
        self.assertEqual(res_12m["cutoffInfo"]["completedMonths"], 12)
        self.assertTrue(res_12m["cutoffInfo"]["isFullYear"])
        self.assertEqual(res_12m["current"]["total"], 22)
        self.assertEqual(res_12m["scheduledFutureCount"], 0)
        self.assertIsNone(res_12m["projectedFullYearTotal"])

    def _new_server(self):
        case_dir = self.tmp_root / f"case_{uuid.uuid4().hex[:10]}"
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", data_dir / "procedure_catalog_2026_v1.json")

        cfg = copy.deepcopy(self.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["sandboxOnlyMode"] = False
        cfg["rolloutAccessMode"] = "all_staff"

        seeded = []
        for s in SAMPLE_CASES:
            item = copy.deepcopy(s)
            item["patientName"] = f"BN TEST {s['id']}"
            item["mainSurgeon"] = 1 if s["id"] % 2 else 2
            seeded.append(item)

        db_payload = {
            "_version": 12,
            "staff": copy.deepcopy(self.src_db.get("staff") or []),
            "departedStaff": copy.deepcopy(self.src_db.get("departedStaff") or []),
            "rooms": copy.deepcopy(self.src_db.get("rooms") or []),
            "externalDoctors": copy.deepcopy(self.src_db.get("externalDoctors") or []),
            "surgeries": seeded,
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "robotCases": [],
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 100, "surgeries": 2001, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 2, "surgeriesTrash": 1, "notifications": 1, "robotCases": 1, "robotConfig": 1},
        }
        db_file = data_dir / "db.json"
        db_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        users = {
            "vkan": {
                "passwordHash": self.pw_hash, "name": "Vũ Khương An", "title": "BSCKII",
                "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True,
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

    def test_03_playwright_e2e_disease_model_subtab_desktop_mobile_light_dark(self):
        self._new_server()
        port = _find_free_port()
        srv = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
        srv_thread.start()
        base_url = f"http://127.0.0.1:{port}"

        try:
            u = self._users["vkan"]
            token = self.sf._create_jwt("vkan", u)
            session_obj = {
                "staffId": u["staffId"],
                "username": "vkan",
                "name": u["name"],
                "role": u["role"],
                "title": u["title"],
                "isAdmin": u["isAdmin"],
                "isSuperAdmin": u["isSuperAdmin"],
                "mustChangePassword": False,
            }

            for label, vp, dark in (
                ("desktop_light", {"width": 1440, "height": 900}, False),
                ("desktop_dark", {"width": 1440, "height": 900}, True),
                ("mobile_light", {"width": 360, "height": 800}, False),
                ("mobile_dark", {"width": 360, "height": 800}, True),
            ):
                with self.subTest(case=label):
                    ctx = self.browser.new_context(viewport=vp, service_workers="block")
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
                        """
                    )
                    page = ctx.new_page()
                    console_errs = []
                    page_errs = []
                    page.on("console", lambda msg: console_errs.append(msg.text) if (msg.type == "error" and "emr.com.vn" not in msg.text) else None)
                    page.on("pageerror", lambda err: page_errs.append(str(err)))

                    try:
                        page.goto(base_url + "/", wait_until="load")
                        page.wait_for_function(
                            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)",
                            timeout=10000,
                        )
                        page.evaluate(f"""async () => {{
                            document.documentElement.setAttribute('data-theme', '{'dark' if dark else 'light'}');
                            await App.navigate('surgery-stats');
                            SurgeryStatsPage.getTodayStr = () => '2026-12-09';
                            SurgeryStatsPage.setPeriod('year');
                            SurgeryStatsPage.setActiveTab('disease_model');
                        }}""")
                        page.wait_for_selector("#sstats-disease-model-root", timeout=5000)

                        # Check KPI total (21 past/present cases in SAMPLE_CASES up to today, excluding Dec 10 future)
                        kpi_total = page.inner_text("#sstats-dm-kpi-total").strip()
                        self.assertEqual(kpi_total, "21")

                        # Test malignancy filter toggle -> Ác tính (SAMPLE_CASES id=13 TD carcinomatosis moved to suspected)
                        page.click('.sstats-dm-pill[data-dm-filter="malignant"]')
                        page.wait_for_timeout(320)
                        mal_total = page.inner_text("#sstats-dm-kpi-total").strip()
                        self.assertEqual(mal_total, "4")

                        # Test suspected filter toggle -> Nghi ác – chưa GPB (D37-D48)
                        page.click('.sstats-dm-pill[data-dm-filter="suspected"]')
                        page.wait_for_timeout(320)
                        sus_total = page.inner_text("#sstats-dm-kpi-total").strip()
                        self.assertEqual(sus_total, "2")

                        # Verify combined malignant + suspected line, provisional note & WCAG AA contrast
                        combined_text = page.inner_text("#sstats-dm-mal-incl-suspected")
                        self.assertIn("Tỷ trọng ác tính nếu tính cả nghi ác", combined_text)
                        self.assertIn("phân loại tạm", combined_text.lower())
                        # Expand ICD-10 matrix panel (FEAT-391 defaults collapsed) so table badge is visible
                        page.click("#sstats-dm-icd-toggle-btn")
                        page.wait_for_selector("#sstats-dm-icd-body", timeout=3000)
                        contrast_ratio = page.evaluate("""() => {
                            const parseRgb = (str) => {
                                const m = String(str || '').match(/[\\d.]+/g);
                                return m ? m.slice(0, 4).map(Number) : [0, 0, 0, 1];
                            };
                            const srgbToLin = (v) => {
                                const c = v / 255;
                                return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
                            };
                            const relLum = ([r, g, b]) => 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
                            const badge = [...document.querySelectorAll('.sstats-dm-badge.is-suspected')].find(el => el.offsetParent !== null) || document.querySelector('.sstats-dm-badge.is-suspected');
                            if (!badge) return 0;
                            const fg = parseRgb(getComputedStyle(badge).color);
                            const bgRaw = parseRgb(getComputedStyle(badge).backgroundColor);
                            const alpha = bgRaw.length >= 4 ? bgRaw[3] : 1;
                            let base = [255, 255, 255];
                            let cur = badge.parentElement;
                            while (cur) {
                                const c = parseRgb(getComputedStyle(cur).backgroundColor);
                                const a = c.length >= 4 ? c[3] : 1;
                                if (a > 0.9) { base = c.slice(0, 3); break; }
                                cur = cur.parentElement;
                            }
                            const compBg = [
                                Math.round(bgRaw[0] * alpha + base[0] * (1 - alpha)),
                                Math.round(bgRaw[1] * alpha + base[1] * (1 - alpha)),
                                Math.round(bgRaw[2] * alpha + base[2] * (1 - alpha)),
                            ];
                            const l1 = relLum(fg.slice(0, 3));
                            const l2 = relLum(compBg);
                            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
                        }""")
                        self.assertGreaterEqual(contrast_ratio, 4.5, f"WCAG AA contrast too low in {label}: {contrast_ratio:.2f}")

                        # FEAT-293: Warning-yellow palette for Nghi ác – chưa GPB
                        expected_sus_rgb = "rgb(250, 204, 21)" if dark else "rgb(234, 179, 8)"
                        sus_colors = page.evaluate("""() => {
                            const dot = [...document.querySelectorAll('.sstats-dm-dot.is-suspected')].find(el => el.offsetParent !== null) || document.querySelector('.sstats-dm-dot.is-suspected');
                            const bar = [...document.querySelectorAll('.sstats-dm-bar-fill.is-suspected')].find(el => el.offsetParent !== null) || document.querySelector('.sstats-dm-bar-fill.is-suspected');
                            return {
                                dot: dot ? getComputedStyle(dot).backgroundColor : null,
                                bar: bar ? getComputedStyle(bar).backgroundColor : null,
                            };
                        }""")
                        self.assertEqual(sus_colors["dot"], expected_sus_rgb)
                        self.assertEqual(sus_colors["bar"], expected_sus_rgb)

                        # Reset filter back to all
                        page.click('.sstats-dm-pill[data-dm-filter="all"]')
                        page.wait_for_timeout(120)

                        # Drilldown interaction differs between Desktop (inline table row) and Mobile (Bottom Sheet)
                        if vp["width"] <= 768:
                            first_card = page.locator(".sstats-dm-icd-card").first
                            first_card.click()
                            page.wait_for_selector("#modal #sstats-dm-cases-sheet", timeout=3000)
                            self.assertGreaterEqual(page.locator("#modal .sstats-dm-case-card").count(), 1)
                            page.evaluate("() => Modal.close()")
                            page.wait_for_timeout(100)
                        else:
                            first_row = page.locator(".sstats-dm-icd-row").first
                            first_row.click()
                            page.wait_for_selector("#sstats-dm-drilldown-row", timeout=3000)

                        # Check zero horizontal overflow on page
                        ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                        self.assertLessEqual(ov, 1, f"Horizontal overflow detected in {label}: {ov}")

                        # Reset drilldown & switch period to 'all'
                        page.evaluate("() => SurgeryStatsPage.setPeriod('all')")
                        page.wait_for_timeout(320)
                        self.assertEqual(page.inner_text("#sstats-dm-kpi-total").strip(), "21")

                        self.assertEqual(console_errs, [])
                        self.assertEqual(page_errs, [])
                    finally:
                        ctx.close()
        finally:
            srv.shutdown()
            srv_thread.join(timeout=5)

    def test_04_taxonomy_ssot_json_vs_generated_js(self):
        json_tax = json.loads((REPO_ROOT / "data" / "disease_taxonomy_2026.json").read_text(encoding="utf-8"))
        dm_src = (REPO_ROOT / "js" / "disease-model.js").read_text(encoding="utf-8")
        self.assertNotIn("DEFAULT_TAXONOMY", dm_src, "js/disease-model.js must not hardcode DEFAULT_TAXONOMY")

        node_script = f"""
const fs = require('fs');
const vm = require('vm');
const genCode = fs.readFileSync({json.dumps(str(REPO_ROOT / 'js' / 'disease-taxonomy.generated.js'))}, 'utf8');
const dmCode = fs.readFileSync({json.dumps(str(REPO_ROOT / 'js' / 'disease-model.js'))}, 'utf8');
const ctx = {{ window: {{}}, console, RegExp, Array, Object, String, Number, Math, Date, Set, Map, JSON }};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(genCode + '\\n' + dmCode, ctx);
console.log(JSON.stringify({{ winTax: ctx.window.DISEASE_TAXONOMY_2026, engTax: ctx.DiseaseModelEngine.TAXONOMY }}));
"""
        proc = subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True)
        js_data = json.loads(proc.stdout)
        self.assertEqual(js_data["winTax"], json_tax)
        self.assertEqual(js_data["engTax"], json_tax)

    def test_05_full_2026_anonymized_js_vs_python_parity_including_axis(self):
        fixture_path = REPO_ROOT / "tests" / "fixtures" / "surgeries_2026_anonymized.json"
        rows = json.loads(fixture_path.read_text(encoding="utf-8"))
        self.assertGreaterEqual(len(rows), 2000)

        forbidden_phi = {"patientName", "name", "phone", "patientPhone", "cccd", "address", "notes", "surgeon", "patientId"}
        for r in rows:
            self.assertFalse(forbidden_phi.intersection(r.keys()), f"PHI field found in fixture row id={r.get('id')}: {forbidden_phi.intersection(r.keys())}")

        compiled_py = dme.CompiledTaxonomy(dme.load_taxonomy())
        py_out = [
            {
                "id": r["id"],
                "icdGroup": d["icdGroup"],
                "conditionKey": d["conditionKey"],
                "conditionIcdCode": d["conditionIcdCode"],
                "malignancy": d["malignancy"],
                "hasCancerHistory": bool(d["hasCancerHistory"]),
                "clinicalAxis": d["clinicalAxis"],
            }
            for r in rows
            for d in [dme.classify_surgery_disease(r, compiled_py)]
        ]

        node_script = f"""
const fs = require('fs');
const vm = require('vm');
const genCode = fs.readFileSync({json.dumps(str(REPO_ROOT / 'js' / 'disease-taxonomy.generated.js'))}, 'utf8');
const dmCode = fs.readFileSync({json.dumps(str(REPO_ROOT / 'js' / 'disease-model.js'))}, 'utf8');
const ssCode = fs.readFileSync({json.dumps(str(REPO_ROOT / 'js' / 'surgery-stats.js'))}, 'utf8');
const ctx = {{
  window: {{}},
  document: {{ createElement: () => ({{}}) }},
  console, RegExp, Array, Object, String, Number, Math, Date, Set, Map, JSON,
  SurgeryMetrics: {{
    getApproach: (s) => (s.approachType || '').toUpperCase() || 'OPEN',
    getType: (s) => (s.surgeryType || '').toLowerCase(),
  }},
  App: {{}}, Store: {{}}, Auth: {{}}, Toast: {{}},
}};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(genCode + '\\n' + dmCode + '\\n' + ssCode + '\\nthis.SurgeryStatsPage = SurgeryStatsPage;', ctx);
const engine = ctx.DiseaseModelEngine;
const compiled = engine.compileTaxonomy(engine.TAXONOMY);
const rows = JSON.parse(fs.readFileSync({json.dumps(str(fixture_path))}, 'utf8'));
const out = rows.map(s => {{
  const dm = engine.classifySurgery(s, compiled);
  const axis = ctx.SurgeryStatsPage.classifySurgery(s);
  return {{
    id: s.id,
    icdGroup: dm.icdGroup,
    conditionKey: dm.conditionKey,
    conditionIcdCode: dm.conditionIcdCode,
    malignancy: dm.malignancy,
    hasCancerHistory: Boolean(dm.hasCancerHistory),
    clinicalAxis: axis,
  }};
}});
console.log(JSON.stringify(out));
"""
        proc = subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True)
        js_out = json.loads(proc.stdout)
        self.assertEqual(len(js_out), len(py_out))
        mismatches = [
            {"id": p["id"], "js": j, "py": p}
            for j, p in zip(js_out, py_out)
            if j != p
        ]
        self.assertEqual(mismatches, [], f"Parity mismatches found: {mismatches[:5]}")

    def test_06_bug262_regression_cases(self):
        reg_cases = [
            {"id": 1, "diagnosis": "K trực tràng giữa", "method": "PT robot cắt trước thấp + mở hồi tràng ra da", "exp_icd": "C19_C21", "exp_mal": "malignant"},
            {"id": 2, "diagnosis": "K trực tràng thấp", "method": "PT Miles", "exp_icd": "C19_C21", "exp_mal": "malignant"},
            {"id": 3, "diagnosis": "K đại tràng sigma tắc ruột", "method": "PT Hartmann", "exp_icd": "C18", "exp_mal": "malignant"},
            {"id": 4, "diagnosis": "Tắc ruột do K đại tràng xuống", "method": "Mở hậu môn nhân tạo đại tràng ngang giải áp", "exp_icd": "C18", "exp_mal": "malignant"},
            {"id": 5, "diagnosis": "Hồi tràng ra da / K trực tràng đã mổ", "method": "Đóng hồi tràng ra da", "exp_icd": "Z43_Z93", "exp_mal": "benign", "exp_hist": True},
            {"id": 6, "diagnosis": "Hậu môn nhân tạo đại tràng sigma", "method": "Tái lập lưu thông tiêu hóa", "exp_icd": "Z43_Z93", "exp_mal": "benign", "exp_hist": False},
            {"id": 7, "diagnosis": "Thoát vị vết mổ sau đóng HMNT / K đại tràng đã mổ", "method": "PTNS đặt lưới phục hồi thành bụng", "exp_icd": "K42_K44", "exp_mal": "benign"},
            {"id": 8, "diagnosis": "Rò hậu môn", "method": "PT laser điều trị rò hậu môn", "exp_icd": "K60_K61_FISTULA", "exp_mal": "benign"},
            {"id": 9, "diagnosis": "Sa trực tràng kiểu túi", "method": "PT STARR", "exp_icd": "K60_K62_OTHER", "exp_mal": "benign"},
            {"id": 10, "diagnosis": "Rò hậu môn phức tạp", "method": "PT cắt mô xơ đường rò kiểu Saint-Mark", "exp_icd": "K60_K61_FISTULA", "exp_mal": "benign"},
            {"id": 11, "diagnosis": "Áp xe ruột thừa", "method": "PTNS cắt ruột thừa + rửa bụng", "exp_icd": "K35_K56_K65", "exp_mal": "benign"},
            {"id": 12, "diagnosis": "Trĩ độ III / K phổi đã điều trị", "method": "PT Longo", "exp_icd": "K64", "exp_mal": "benign"},
            {"id": 13, "diagnosis": "U dưới niêm đại tràng sigma", "method": "PTNS cắt u dưới niêm", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 14, "diagnosis": "U trực tràng LST-NG", "method": "Cắt u qua ngả hậu môn", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 15, "diagnosis": "U hang vị nghi hóa ác", "method": "PTNS cắt bán phần dưới dạ dày", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant"},
            {"id": 16, "diagnosis": "Rò vùng cùng cụt", "method": "Cắt đường rò vùng cùng cụt", "exp_icd": "K60_K61_FISTULA", "exp_mal": "benign", "exp_cond": "pilonidal_sinus"},
            {"id": 17, "diagnosis": "Hẹp miệng nối trực tràng / K trực tràng đã mổ", "method": "Nội soi tiêu hóa nong miệng nối", "exp_icd": "K60_K62_OTHER", "exp_mal": "benign"},
            {"id": 18, "diagnosis": "Hẹp môn vị do K hang vị", "method": "PTNS cắt bán phần dưới dạ dày", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant"},
        ]

        compiled_py = dme.CompiledTaxonomy(dme.load_taxonomy())
        node_cases = [{"id": c["id"], "diagnosis": c["diagnosis"], "method": c["method"], "date": "2026-06-01"} for c in reg_cases]
        node_script = (
            f"const dm = require({json.dumps(str(REPO_ROOT / 'js' / 'disease-model.js'))});"
            f"const cases = {json.dumps(node_cases, ensure_ascii=False)};"
            "console.log(JSON.stringify(cases.map(s => dm.classifySurgery(s))));"
        )
        proc = subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True)
        js_out = json.loads(proc.stdout)

        for tc, j in zip(reg_cases, js_out):
            payload = {"id": tc["id"], "diagnosis": tc["diagnosis"], "method": tc["method"], "date": "2026-06-01"}
            p = dme.classify_surgery_disease(payload, compiled_py)
            with self.subTest(case_id=tc["id"], diag=tc["diagnosis"]):
                self.assertEqual(p["icdGroup"], tc["exp_icd"], f"PY failed for {tc}")
                self.assertEqual(j["icdGroup"], tc["exp_icd"], f"JS failed for {tc}")
                self.assertEqual(p["malignancy"], tc["exp_mal"])
                self.assertEqual(j["malignancy"], tc["exp_mal"])
                if "exp_hist" in tc:
                    self.assertEqual(bool(p["hasCancerHistory"]), tc["exp_hist"])
                    self.assertEqual(bool(j["hasCancerHistory"]), tc["exp_hist"])
                if "exp_cond" in tc:
                    self.assertEqual(p["conditionKey"], tc["exp_cond"])
                    self.assertEqual(j["conditionKey"], tc["exp_cond"])

    def test_07_bug266_suspected_d37_d48_and_gpb_override(self):
        cases = [
            {"id": 101, "diagnosis": "U trực tràng LST-G", "method": "Cắt u ESD", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 102, "diagnosis": "U LST đại tràng ngang", "method": "PTNS cắt đại tràng", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 103, "diagnosis": "U đặc sau phúc mạc chưa rõ bản chất", "method": "PTNS cắt u sau phúc mạc", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 104, "diagnosis": "U nang mạc treo ruột non", "method": "PTNS cắt u nang mạc treo", "exp_icd": "K21_D12_E66_BENIGN", "exp_mal": "benign"},
            {"id": 105, "diagnosis": "U gan phải", "method": "PTNS sinh thiết u gan", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 106, "diagnosis": "U tụy", "method": "PTNS sinh thiết u", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 107, "diagnosis": "Rò hậu môn", "method": "PT cắt đường rò, xử lý tùy thương tổn", "exp_icd": "K60_K61_FISTULA", "exp_mal": "benign"},
            {"id": 108, "diagnosis": "U tuyến đại tràng", "method": "Nội soi cắt polyp đại tràng", "exp_icd": "K21_D12_E66_BENIGN", "exp_mal": "benign"},
            {"id": 109, "diagnosis": "U mỡ sau phúc mạc", "method": "Mổ mở cắt u mỡ sau phúc mạc", "exp_icd": "K21_D12_E66_BENIGN", "exp_mal": "benign"},
            {"id": 110, "diagnosis": "Adenocarcinoma trực tràng", "method": "PT robot cắt trước thấp", "exp_icd": "C19_C21", "exp_mal": "malignant"},
            {"id": 111, "diagnosis": "U dưới niêm dạ dày - GIST", "method": "PTNS cắt u dạ dày", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant"},
            {"id": 112, "diagnosis": "U thần kinh nội tiết (NET) trực tràng", "method": "Cắt u qua ngả hậu môn", "exp_icd": "C19_C21", "exp_mal": "malignant"},
            {"id": 113, "diagnosis": "U gan di căn từ K đại tràng", "method": "PTNS cắt u gan + đại tràng", "exp_icd": "C18", "exp_mal": "malignant"},
            {"id": 114, "diagnosis": "U dưới niêm trực tràng", "method": "PTNS cắt u", "pathologyResult": "Adenocarcinoma tuyến trực tràng", "exp_icd": "C19_C21", "exp_mal": "malignant"},
            {"id": 115, "diagnosis": "U dưới niêm đại tràng sigma", "method": "PTNS cắt u", "pathologyResult": "U cơ trơn lành tính, không thấy tế bào ác tính", "exp_icd": "K21_D12_E66_BENIGN", "exp_mal": "benign"},
            {"id": 116, "diagnosis": "U dưới niêm đại tràng sigma", "method": "PTNS cắt u", "pathologyResult": "", "exp_icd": "D37_D48", "exp_mal": "suspected"},
        ]
        tax = dme.load_taxonomy()
        compiled_py = dme.CompiledTaxonomy(tax)
        node_cases = [{**c, "date": "2026-06-01"} for c in cases]
        node_script = (
            f"const dm = require({json.dumps(str(REPO_ROOT / 'js' / 'disease-model.js'))});"
            f"const cases = {json.dumps(node_cases, ensure_ascii=False)};"
            "const cls = cases.map(s => dm.classifySurgery(s));"
            "const agg = dm.aggregate(cases);"
            "console.log(JSON.stringify({ cls, agg }));"
        )
        proc = subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True)
        js_res = json.loads(proc.stdout)

        for tc, j in zip(cases, js_res["cls"]):
            payload = {**tc, "date": "2026-06-01"}
            p = dme.classify_surgery_disease(payload, compiled_py)
            with self.subTest(case_id=tc["id"], diag=tc["diagnosis"]):
                self.assertEqual(p["icdGroup"], tc["exp_icd"], f"PY failed for {tc}")
                self.assertEqual(j["icdGroup"], tc["exp_icd"], f"JS failed for {tc}")
                self.assertEqual(p["malignancy"], tc["exp_mal"])
                self.assertEqual(j["malignancy"], tc["exp_mal"])

        py_agg = dme.aggregate_disease_model(node_cases, tax, year=2026, cutoff_date="2026-12-31")["current"]
        js_agg = js_res["agg"]
        self.assertEqual(py_agg["malignantCount"], js_agg["malignantCount"])
        self.assertEqual(py_agg["suspectedCount"], js_agg["suspectedCount"])
        self.assertEqual(
            py_agg["malignantInclSuspectedCount"],
            py_agg["malignantCount"] + py_agg["suspectedCount"],
        )
        self.assertEqual(py_agg["malignantInclSuspectedCount"], js_agg["malignantInclSuspectedCount"])
        self.assertEqual(py_agg["malignantInclSuspectedPct"], js_agg["malignantInclSuspectedPct"])

    def test_08_feat269_granular_non_crc_cancer_and_non_gi_invasive(self):
        cases = [
            {"id": 201, "diagnosis": "K hang vị", "method": "PTNS cắt bán phần dưới dạ dày", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant", "exp_cond": "gastric_cancer", "exp_cond_icd": "C16"},
            {"id": 202, "diagnosis": "U ác tâm vị - Lão suy", "method": "Nội soi đặt stent thực quản", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant", "exp_cond": "gastric_cancer", "exp_cond_icd": "C16"},
            {"id": 203, "diagnosis": "K hang vị xâm lấn", "method": "Mổ mở, mở hỗng tràng nuôi ăn", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant", "exp_cond": "gastric_cancer", "exp_cond_icd": "C16"},
            {"id": 204, "diagnosis": "GIST dạ dày vùng phình vị", "method": "PTNS cắt dạ dày không điển hình", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant", "exp_cond": "gist_tumor", "exp_cond_icd": "C16 / C17 / C20"},
            {"id": 205, "diagnosis": "Theo dõi GIST trực tràng xâm lấn chậu", "method": "PTNS mở HMNT + sinh thiết", "exp_icd": "D37_D48", "exp_mal": "suspected", "exp_cond": "suspected_malignant_nogpb", "exp_cond_icd": "D37–D48"},
            {"id": 206, "diagnosis": "Theo dõi Carcinomatosis ổ bụng / GIST ruột non đã mổ", "method": "PTNS sinh thiết ổ bụng", "exp_icd": "D37_D48", "exp_mal": "suspected", "exp_cond": "suspected_malignant_nogpb", "exp_cond_icd": "D37–D48"},
            {"id": 207, "diagnosis": "Sarcoma mỡ tái phát", "method": "Mổ mở cắt trọn u", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant", "exp_cond": "peritoneal_carcinomatosis_sarcoma", "exp_cond_icd": "C48 / C49 / C78 / C81–C85"},
            {"id": 208, "diagnosis": "K thực quản 1/3 giữa/ U thận PHẢI đã cắt", "method": "PTNS ngực bụng cắt thực quản", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant", "exp_cond": "esophageal_cancer", "exp_cond_icd": "C15"},
            {"id": 209, "diagnosis": "U ác tá tràng D1-D2 xâm lấn đầu tụy", "method": "PTNS nối vị tràng", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant", "exp_cond": "small_bowel_cancer", "exp_cond_icd": "C17"},
            {"id": 210, "diagnosis": "K đầu tụy", "method": "PTNS nối mật ruột", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant", "exp_cond": "hpb_cancer", "exp_cond_icd": "C22–C25"},
            {"id": 211, "diagnosis": "Tắc ruột non do bã thức ăn/K phổi đang hoá trị", "method": "Mở hồi tràng ra da", "exp_icd": "K35_K56_K65", "exp_mal": "benign"},
            {"id": 212, "diagnosis": "Tắc ruột non do dính , K bàng quang tái phát xâm lấn", "method": "PT thám sát gỡ dính +/- mở HMNT", "exp_icd": "C50_C80_NON_GI_INVASIVE", "exp_mal": "malignant", "exp_cond": "non_gi_invasive_cancer", "exp_cond_icd": "C53, C56, C67…"},
            {"id": 213, "diagnosis": "Thoát vị vết mổ cũ / K bàng quang đã mổ", "method": "Mổ mở phục hồi thành bụng bằng Mesh", "exp_icd": "K42_K44", "exp_mal": "benign"},
            {"id": 214, "diagnosis": "Hồi tràng ra da/ K buồng trứng đã mổ", "method": "Mổ mở đóng hồi tràng", "exp_icd": "Z43_Z93", "exp_mal": "benign", "exp_hist": True},
        ]
        tax = dme.load_taxonomy()
        compiled_py = dme.CompiledTaxonomy(tax)
        node_cases = [{**c, "date": "2026-06-01"} for c in cases]
        node_script = (
            f"const dm = require({json.dumps(str(REPO_ROOT / 'js' / 'disease-model.js'))});"
            f"const cases = {json.dumps(node_cases, ensure_ascii=False)};"
            "console.log(JSON.stringify(cases.map(s => dm.classifySurgery(s))));"
        )
        proc = subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True)
        js_out = json.loads(proc.stdout)

        for tc, j in zip(cases, js_out):
            payload = {**tc, "date": "2026-06-01"}
            p = dme.classify_surgery_disease(payload, compiled_py)
            with self.subTest(case_id=tc["id"], diag=tc["diagnosis"]):
                self.assertEqual(p["icdGroup"], tc["exp_icd"], f"PY failed for {tc}")
                self.assertEqual(j["icdGroup"], tc["exp_icd"], f"JS failed for {tc}")
                self.assertEqual(p["malignancy"], tc["exp_mal"])
                self.assertEqual(j["malignancy"], tc["exp_mal"])
                if "exp_cond" in tc:
                    self.assertEqual(p["conditionKey"], tc["exp_cond"])
                    self.assertEqual(j["conditionKey"], tc["exp_cond"])
                if "exp_cond_icd" in tc:
                    self.assertEqual(p["conditionIcdCode"], tc["exp_cond_icd"])
                    self.assertEqual(j["conditionIcdCode"], tc["exp_cond_icd"])
                if "exp_hist" in tc:
                    self.assertEqual(bool(p["hasCancerHistory"]), tc["exp_hist"])
                    self.assertEqual(bool(j["hasCancerHistory"]), tc["exp_hist"])


if __name__ == "__main__":
    unittest.main()
