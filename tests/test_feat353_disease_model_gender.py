#!/usr/bin/env python3
"""
FEAT-353 Test Suite — Comprehensive Gender Statistics in Disease Model:
1. 100% parity between JS (js/disease-model.js) and Python (scripts/disease_model_engine.py)
   for normalizeGender, _genderMetrics, classifySurgery, aggregate (cross-filters, n_valid
   denominator, byMalignancyGender, byIcdGroup, topConditions, byAgeGroup, byMonth, edge cases).
2. Excel 6-sheet export structure (including GioiTinh_PhanTang & removal of stale gender note).
3. Playwright E2E on Desktop (1280x800 Light, 1440x900 Dark #0C1022) & Mobile (360x800 Light, 393x852 Dark #0C1022):
   - Gender KPI 5th card, Admin backfill shortcut visibility (hidden for non-admin),
   - Cross-filtering (gender x malignancy), no NaN,
   - Gender x Malignancy panel, Age x Gender pyramid, Top 12 inline gender tag,
   - 12-col ICD-10 matrix (TUỔI TB last, contained within card border per BUG-314),
   - Drilldown 'Giới tính' column, Mobile Bottom Sheet gender badge & search 'nữ',
   - Zero horizontal overflow, WCAG 2.1 AA >= 4.5 contrast on gender badges, mobile touch targets >= 44px,
   - Live auto-refresh after Admin saves gender backfill without page reload!
"""

from __future__ import annotations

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

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "scripts"))

import disease_model_engine as dme  # noqa: E402


def _node_bin() -> str:
    return shutil.which("node") or "node"


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


SAMPLE_GENDER_CASES = [
    {"id": 1, "date": "2026-01-10", "patientName": "NGUYEN VAN A", "birthYear": 1960, "gender": "Nam", "diagnosis": "K trực tràng thấp", "method": "PT Robot cắt trước thấp", "approachType": "robot", "surgeryType": "robot"},
    {"id": 2, "date": "2026-01-15", "patientName": "TRAN THI B", "birthYear": 1972, "gender": "Nữ", "diagnosis": "K trực tràng giữa", "method": "PTNS cắt trước thấp", "approachType": "noisoi", "surgeryType": "chuongtrinh"},
    {"id": 3, "date": "2026-02-05", "patientName": "LE VAN C", "birthYear": 1955, "gender": "male", "diagnosis": "K đại tràng sigma", "method": "PTNS cắt đại tràng trái", "approachType": "noisoi", "surgeryType": "yeucau"},
    {"id": 4, "date": "2026-02-20", "patientName": "PHAM THI D", "birthYear": 1988, "gender": "Female", "diagnosis": "Trĩ nội độ 3", "method": "Phẫu thuật Longo", "approachType": "mo", "surgeryType": "chuongtrinh"},
    {"id": 5, "date": "2026-03-08", "patientName": "HOANG VAN E", "birthYear": 1992, "gender": "M", "diagnosis": "Rò hậu môn phức tạp", "method": "PT cắt đường rò", "approachType": "mo", "surgeryType": "chuongtrinh"},
    {"id": 6, "date": "2026-03-14", "patientName": "VU THI F", "birthYear": 1945, "gender": "F", "diagnosis": "U đại tràng phải chưa rõ bản chất", "method": "PTNS cắt đại tràng phải", "approachType": "noisoi", "surgeryType": "chuongtrinh"},
    {"id": 7, "date": "2026-04-02", "patientName": "DO VAN G", "birthYear": 1966, "gender": "", "diagnosis": "K đại tràng phải", "method": "PTNS cắt đại tràng phải", "approachType": "noisoi", "surgeryType": "chuongtrinh"},
    {"id": 8, "date": "2026-04-12", "patientName": "BUI THI H", "birthYear": 1979, "gender": None, "diagnosis": "Trĩ hỗn hợp độ 4", "method": "PT cắt trĩ dao siêu âm", "approachType": "mo", "surgeryType": "yeucau"},
    {"id": 9, "date": "2026-05-03", "patientName": "DANG VAN I", "birthYear": 1968, "gender": "Nam", "diagnosis": "Đóng hậu môn nhân tạo / K trực tràng đã mổ", "method": "Mổ mở đóng HMNT", "approachType": "mo", "surgeryType": "chuongtrinh"},
    {"id": 10, "date": "2026-05-19", "patientName": "NGO THI K", "birthYear": 1951, "gender": "nu", "diagnosis": "K trực tràng cao", "method": "PT Robot cắt trước thấp", "approachType": "robot", "surgeryType": "robot"},
]


class TestFeat353DiseaseModelGender(unittest.TestCase):
    def test_01_js_python_gender_parity_and_edge_cases(self) -> None:
        tax = dme.load_taxonomy()

        # Mixed dataset parity (all + cross-filter malignant x female)
        for mal_f, gen_f in (("all", "all"), ("malignant", "all"), ("all", "female"), ("malignant", "female"), ("all", "unknown")):
            py_res = dme.aggregate_disease_model(
                SAMPLE_GENDER_CASES, tax, year=2026, cutoff_date="2026-12-31",
                malignancy_filter=mal_f, gender_filter=gen_f,
            )["current"]
            node_script = (
                f"const dm = require({json.dumps(str(REPO_ROOT / 'js' / 'disease-model.js'))});"
                f"const cases = {json.dumps(SAMPLE_GENDER_CASES, ensure_ascii=False)};"
                f"console.log(JSON.stringify(dm.aggregate(cases, {{ malignancyFilter: {json.dumps(mal_f)}, genderFilter: {json.dumps(gen_f)} }})));"
            )
            proc = subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True)
            js_res = json.loads(proc.stdout)

            with self.subTest(malignancy_filter=mal_f, gender_filter=gen_f):
                for key in (
                    "totalAll", "malignantAll", "benignAll", "suspectedAll", "total",
                    "genderFilledCount", "genderCoveragePct",
                    "maleCount", "femaleCount", "unknownGenderCount",
                    "malePct", "femalePct", "maleFemaleRatio", "maleFemaleRatioText",
                ):
                    self.assertEqual(py_res[key], js_res[key], f"Mismatch on {key}: py={py_res[key]} vs js={js_res[key]}")
                self.assertEqual(py_res["genderFilterCounts"], js_res["genderFilterCounts"])

                # Verify byMalignancyGender exact parity
                for py_mg, js_mg in zip(py_res["byMalignancyGender"], js_res["byMalignancyGender"]):
                    self.assertEqual(py_mg, js_mg)

                # Verify ICD, Condition, Age, Month gender metrics match
                for bucket_name, key_field in (
                    ("byIcdGroup", "key"),
                    ("topConditions", "key"),
                    ("byAgeGroup", "key"),
                    ("byMonth", "monthKey"),
                ):
                    py_map = {r[key_field]: r for r in py_res[bucket_name]}
                    js_map = {r[key_field]: r for r in js_res[bucket_name]}
                    self.assertEqual(set(py_map.keys()), set(js_map.keys()))
                    for bk in py_map:
                        for gk in ("male", "female", "unknown", "genderValidCount", "genderCoveragePct", "malePct", "femalePct", "maleFemaleRatio", "maleFemaleRatioText"):
                            self.assertEqual(py_map[bk][gk], js_map[bk][gk], f"{bucket_name}[{bk}].{gk} mismatch")

        # Edge cases: 0 valid gender, 100% Nam, 100% Nữ
        edge_sets = [
            ("all_unknown", [{"id": 1, "date": "2026-01-01", "diagnosis": "Trĩ", "method": "Longo", "gender": ""}], 0, 0, "—"),
            ("only_male", [{"id": 1, "date": "2026-01-01", "diagnosis": "Trĩ", "method": "Longo", "gender": "Nam"}], 100.0, 0.0, "Chỉ Nam"),
            ("only_female", [{"id": 1, "date": "2026-01-01", "diagnosis": "Trĩ", "method": "Longo", "gender": "Nữ"}], 0.0, 100.0, "Chỉ Nữ"),
        ]
        for label, cases, exp_mpct, exp_fpct, exp_ratio_txt in edge_sets:
            py_e = dme.aggregate_disease_model(cases, tax, year=2026, cutoff_date="2026-12-31")["current"]
            node_script = (
                f"const dm = require({json.dumps(str(REPO_ROOT / 'js' / 'disease-model.js'))});"
                f"console.log(JSON.stringify(dm.aggregate({json.dumps(cases, ensure_ascii=False)})));"
            )
            js_e = json.loads(subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True).stdout)
            with self.subTest(edge=label):
                self.assertEqual(py_e["malePct"], exp_mpct)
                self.assertEqual(js_e["malePct"], exp_mpct)
                self.assertEqual(py_e["femalePct"], exp_fpct)
                self.assertEqual(js_e["femalePct"], exp_fpct)
                self.assertIsNone(py_e["maleFemaleRatio"])
                self.assertIsNone(js_e["maleFemaleRatio"])
                self.assertEqual(py_e["maleFemaleRatioText"], exp_ratio_txt)
                self.assertEqual(js_e["maleFemaleRatioText"], exp_ratio_txt)

    def test_02_excel_6_sheets_structure(self) -> None:
        node_script = f"""
        const sheets = {{}};
        const sheetOrder = [];
        global.XLSX = {{
            utils: {{
                book_new: () => ({{}}),
                aoa_to_sheet: (rows) => ({{ rows }}),
                book_append_sheet: (_wb, ws, name) => {{
                    sheetOrder.push(name);
                    sheets[name] = ws.rows;
                }}
            }},
            writeFile: (_wb, filename) => {{
                console.log(JSON.stringify({{ sheetOrder, sheets, filename }}));
            }}
        }};
        const dm = require({json.dumps(str(REPO_ROOT / 'js' / 'disease-model.js'))});
        const summary = dm.aggregate({json.dumps(SAMPLE_GENDER_CASES, ensure_ascii=False)});
        dm.exportExcelWorkbook(summary, 'Năm 2026');
        """
        proc = subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True)
        out = json.loads(proc.stdout)

        expected_sheets = ["TongQuan", "NhomBenh_ICD10", "TopMatBenh", "NhomTuoi", "XuHuongThang", "GioiTinh_PhanTang"]
        self.assertEqual(out["sheetOrder"], expected_sheets)

        tong_quan_text = json.dumps(out["sheets"]["TongQuan"], ensure_ascii=False)
        self.assertNotIn("không đủ cơ sở vẽ cơ cấu giới tính", tong_quan_text)
        self.assertIn("Tỷ số Nam : Nữ", tong_quan_text)
        self.assertIn("n_valid", tong_quan_text)

        # Verify added gender columns in sheets 2-5
        self.assertIn("Tỷ số Nam:Nữ", out["sheets"]["NhomBenh_ICD10"][0])
        self.assertIn("% Nam (n_valid)", out["sheets"]["TopMatBenh"][0])
        self.assertIn("Nam", out["sheets"]["NhomTuoi"][0])
        self.assertIn("Nữ", out["sheets"]["XuHuongThang"][0])

        # Verify Sheet 6 has both Tables A and B with accurate total row (4 Nam, 4 Nữ, 2 Chưa rõ -> 50% / 50%, 1.00:1)
        ws6_text = json.dumps(out["sheets"]["GioiTinh_PhanTang"], ensure_ascii=False)
        self.assertIn("BẢNG A — CƠ CẤU GIỚI TÍNH × TÍNH CHẤT BỆNH", ws6_text)
        self.assertIn("BẢNG B — THÁP TUỔI × GIỚI TÍNH", ws6_text)
        total_row = next(r for r in out["sheets"]["GioiTinh_PhanTang"] if r and r[0] == "Tổng cộng")
        self.assertEqual(total_row[1], 10)
        self.assertEqual(total_row[2], 8)
        self.assertEqual(total_row[3], 80.0)
        self.assertEqual(total_row[4], 4)
        self.assertEqual(total_row[5], 50.0)
        self.assertEqual(total_row[6], 4)
        self.assertEqual(total_row[7], 50.0)
        self.assertEqual(total_row[8], "1.00:1")
        self.assertEqual(total_row[9], 2)

    def test_03_playwright_e2e_desktop_mobile_light_dark_and_live_backfill(self) -> None:
        orig_env = {k: os.environ.get(k) for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")}
        tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat353_")
        tmp_root = pathlib.Path(tmp_obj.name)
        data_dir = tmp_root / "data"
        log_dir = tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", data_dir / "procedure_catalog_2026_v1.json")
        shutil.copy2(REPO_ROOT / "data" / "disease_taxonomy_2026.json", data_dir / "disease_taxonomy_2026.json")

        db_seed = {
            "staff": [
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "active": True},
                {"id": 5, "name": "Võ Chí Nguyện", "title": "BSCKII", "role": "Bác sĩ chính", "active": True},
            ],
            "surgeries": [
                {"id": 1001, "date": "2026-01-12", "patientName": "NGUYEN VAN ANH", "birthYear": 1962, "gender": "Nam", "diagnosis": "K trực tràng giữa", "method": "PT Robot cắt trước thấp", "approachType": "robot", "surgeryType": "robot", "surgeonId": 2},
                {"id": 1002, "date": "2026-01-20", "patientName": "TRAN THI BINH", "birthYear": 1970, "gender": "Nữ", "diagnosis": "K trực tràng thấp", "method": "PTNS cắt trước thấp", "approachType": "noisoi", "surgeryType": "chuongtrinh", "surgeonId": 2},
                {"id": 1003, "date": "2026-02-08", "patientName": "LE VAN CUONG", "birthYear": 1958, "gender": "Nam", "diagnosis": "K đại tràng sigma", "method": "PTNS cắt đại tràng trái", "approachType": "noisoi", "surgeryType": "yeucau", "surgeonId": 2},
                {"id": 1004, "date": "2026-02-18", "patientName": "PHAM THI DUNG", "birthYear": 1986, "gender": "Nữ", "diagnosis": "Trĩ nội độ 3", "method": "Phẫu thuật Longo", "approachType": "mo", "surgeryType": "chuongtrinh", "surgeonId": 5},
                {"id": 1005, "date": "2026-03-04", "patientName": "HOANG VAN EM", "birthYear": 1990, "gender": "", "diagnosis": "Rò hậu môn", "method": "PT cắt đường rò", "approachType": "mo", "surgeryType": "chuongtrinh", "surgeonId": 5},
                {"id": 1006, "date": "2026-03-19", "patientName": "VU THI HOA", "birthYear": 1948, "gender": "", "diagnosis": "K đại tràng phải", "method": "PTNS cắt đại tràng phải", "approachType": "noisoi", "surgeryType": "chuongtrinh", "surgeonId": 2},
            ],
            "schedules": [],
            "notifications": [],
        }
        (data_dir / "db.json").write_text(json.dumps(db_seed, ensure_ascii=False, indent=2), encoding="utf-8")
        (data_dir / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "feat353-unit-test-secret-2026-disease-model-gender"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")

        pw_hash = sf._hash_password("Feat353!Test2026")
        users = {
            "vkan": {"passwordHash": pw_hash, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True, "mustChangePassword": False, "disabled": False, "sessionEpoch": 1},
            "doc": {"passwordHash": pw_hash, "name": "Võ Chí Nguyện", "title": "BSCKII", "role": "Bác sĩ chính", "staffId": 5, "isAdmin": False, "isSuperAdmin": False, "mustChangePassword": False, "disabled": False, "sessionEpoch": 1},
        }
        (data_dir / "auth.json").write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        sw_build_ver = sw_m.group(1) if sw_m else "2612201956"

        port = _find_free_port()
        srv = make_server("127.0.0.1", port, sf.app, threaded=True)
        srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
        srv_thread.start()
        base_url = f"http://127.0.0.1:{port}"

        def _make_ctx(pw_browser, user_key, width, height, theme, navigate_stats=True):
            u = users[user_key]
            tok = sf._create_jwt(user_key, u)
            sess = {"staffId": u["staffId"], "username": user_key, "name": u["name"], "role": u["role"], "title": u["title"], "isAdmin": u["isAdmin"], "isSuperAdmin": u["isSuperAdmin"], "mustChangePassword": False}
            ctx = pw_browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
            ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"patients":[]}'))
            ctx.add_init_script(f"""
                localStorage.setItem('ptdtt_cache_ver', '2609281105');
                localStorage.setItem('ptdtt_sw_build', {json.dumps(sw_build_ver)});
                localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
                localStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                sessionStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess, ensure_ascii=False))});
                sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess, ensure_ascii=False))});
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                localStorage.setItem('ptdtt_icon_guide_seen', '1');
                localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
            """)
            page = ctx.new_page()
            cerr, perr = [], []
            page.on("console", lambda m: cerr.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
            page.on("pageerror", lambda e: perr.append(str(e)))
            page.goto(base_url + "/", wait_until="load")
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)
            if navigate_stats:
                page.evaluate("() => App.navigate('surgery-stats')")
                page.wait_for_selector("#surgery-stats-page", timeout=15000)
                page.evaluate("""() => {
                    SurgeryStatsPage.setPeriod('all');
                    SurgeryStatsPage.setActiveTab('disease_model');
                }""")
                page.wait_for_selector("#sstats-dm-kpi-gender", timeout=10000)
            return ctx, page, cerr, perr

        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(headless=True)
                try:
                    # 1) Non-admin is blocked from admin-only surgery-stats page
                    ctx_d, page_d, cerr_d, perr_d = _make_ctx(browser, "doc", 1280, 800, "light", navigate_stats=False)
                    try:
                        page_d.evaluate("() => App.navigate('surgery-stats')")
                        page_d.wait_for_timeout(300)
                        self.assertEqual(page_d.locator("#sstats-dm-gender-backfill-btn").count(), 0)
                        self.assertEqual(page_d.locator("#surgery-stats-page").count(), 0)
                        self.assertEqual(cerr_d, [])
                        self.assertEqual(perr_d, [])
                    finally:
                        ctx_d.close()

                    # 2) Matrix of Desktop & Mobile x Light & Dark
                    for label, w, h, theme in (
                        ("desktop_1280_light", 1280, 800, "light"),
                        ("desktop_1440_dark", 1440, 900, "dark"),
                        ("mobile_360_light", 360, 800, "light"),
                        ("mobile_393_dark", 393, 852, "dark"),
                    ):
                        with self.subTest(viewport=label):
                            ctx, page, cerr, perr = _make_ctx(browser, "vkan", w, h, theme)
                            try:
                                kpi_text = page.inner_text("#sstats-dm-kpi-gender")
                                self.assertIn("Nam 50%", kpi_text)
                                self.assertIn("Nữ 50%", kpi_text)
                                self.assertIn("1.00:1", kpi_text)
                                self.assertIn("Nam: 2", kpi_text)
                                self.assertIn("Nữ: 2", kpi_text)
                                self.assertNotIn("n_valid", kpi_text.lower())
                                self.assertNotIn("Độ phủ", kpi_text)
                                self.assertEqual(page.locator("#sstats-dm-gender-backfill-btn").count(), 0)

                                # Test gender cross-filtering
                                page.click('.sstats-dm-pill[data-dm-gender-filter="female"]')
                                page.wait_for_timeout(320)
                                self.assertEqual(page.inner_text("#sstats-dm-kpi-total").strip(), "2")
                                self.assertNotIn("NaN", page.inner_text("#sstats-dm-kpi-gender"))

                                page.click('.sstats-dm-pill[data-dm-filter="malignant"]')
                                page.wait_for_timeout(320)
                                self.assertEqual(page.inner_text("#sstats-dm-kpi-total").strip(), "1")

                                page.click('.sstats-dm-pill[data-dm-gender-filter="unknown"]')
                                page.wait_for_timeout(320)
                                self.assertNotIn("NaN", page.inner_text("#sstats-dm-kpi-gender"))

                                # Reset filters
                                page.click('.sstats-dm-pill[data-dm-filter="all"]')
                                page.click('.sstats-dm-pill[data-dm-gender-filter="all"]')
                                page.wait_for_timeout(320)

                                if w > 768:
                                    # Expand ICD-10 matrix panel (FEAT-391 defaults collapsed)
                                    page.click("#sstats-dm-icd-toggle-btn")
                                    page.wait_for_selector(".sstats-dm-icd-table", timeout=3000)
                                    # Desktop 12-col matrix geometry check (BUG-314)
                                    geom = page.evaluate("""() => {
                                        const panel = document.querySelector('.sstats-dm-panel[data-dm-mobile-sec="icd"]');
                                        const table = panel.querySelector('.sstats-dm-icd-table');
                                        const ths = Array.from(table.querySelectorAll('thead th'));
                                        const pRect = panel.getBoundingClientRect();
                                        const tRect = table.getBoundingClientRect();
                                        return {
                                            thCount: ths.length,
                                            lastTh: ths[ths.length - 1].innerText.trim().toUpperCase(),
                                            penultTh: ths[ths.length - 2].innerText.trim().toUpperCase(),
                                            col2W: ths[1].getBoundingClientRect().width,
                                            col3W: ths[2].getBoundingClientRect().width,
                                            tableRight: tRect.right,
                                            panelRight: pRect.right,
                                            ov: document.documentElement.scrollWidth - window.innerWidth,
                                        };
                                    }""")
                                    self.assertEqual(geom["thCount"], 12)
                                    self.assertEqual(geom["lastTh"], "TUỔI TB")
                                    self.assertIn("NAM", geom["penultTh"])
                                    self.assertLessEqual(geom["tableRight"], geom["panelRight"] + 1.0, f"{label}: {geom}")
                                    self.assertLessEqual(geom["col2W"], 165.0, f"{label}: {geom}")
                                    self.assertGreaterEqual(geom["col3W"], 200.0, f"{label}: {geom}")
                                    self.assertLessEqual(geom["ov"], 1)

                                    # Drilldown 'Giới tính' column + WCAG AA contrast on badges
                                    page.locator(".sstats-dm-icd-row").first.click()
                                    page.wait_for_selector("#sstats-dm-drilldown-row", timeout=3000)
                                    self.assertIn("GIỚI TÍNH", page.inner_text("#sstats-dm-drilldown-row thead").upper())
                                    self.assertTrue(page.locator("#sstats-dm-gender-mal-panel").is_visible())
                                    self.assertTrue(page.locator("#sstats-dm-age-gender-panel").is_visible())

                                    ratios = page.evaluate("""() => {
                                        const parseRgb = (str) => (String(str || '').match(/[\\d.]+/g) || [0,0,0,1]).slice(0,4).map(Number);
                                        const srgbToLin = (v) => { const c = v/255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); };
                                        const relLum = ([r,g,b]) => 0.2126*srgbToLin(r) + 0.7152*srgbToLin(g) + 0.0722*srgbToLin(b);
                                        return [...document.querySelectorAll('.sstats-dm-gender-badge')]
                                            .filter(el => el.offsetParent !== null)
                                            .map(el => {
                                                const fg = parseRgb(getComputedStyle(el).color);
                                                const bg = parseRgb(getComputedStyle(el).backgroundColor);
                                                const a = bg.length >= 4 ? bg[3] : 1;
                                                let base = [255,255,255], cur = el.parentElement;
                                                while (cur) {
                                                    const c = parseRgb(getComputedStyle(cur).backgroundColor);
                                                    if ((c.length >= 4 ? c[3] : 1) > 0.9) { base = c.slice(0,3); break; }
                                                    cur = cur.parentElement;
                                                }
                                                const comp = [0,1,2].map(i => Math.round(bg[i]*a + base[i]*(1-a)));
                                                const l1 = relLum(fg.slice(0,3)), l2 = relLum(comp);
                                                return { txt: el.innerText.trim(), ratio: (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05) };
                                            });
                                    }""")
                                    self.assertGreaterEqual(len(ratios), 2)
                                    for r in ratios:
                                        self.assertGreaterEqual(r["ratio"], 4.5, f"{label} contrast low: {r}")
                                else:
                                    # Mobile: 3 segments, >=44px targets, 0px overflow across all sections
                                    for sec in ("icd", "charts", "monthly"):
                                        page.evaluate(f"() => SurgeryStatsPage.setDiseaseMobileSection('{sec}')")
                                        page.wait_for_timeout(80)
                                        ov = page.evaluate("() => Math.max(document.documentElement.scrollWidth - window.innerWidth, document.getElementById('sstats-disease-model-root').scrollWidth - document.getElementById('sstats-disease-model-root').clientWidth)")
                                        self.assertLessEqual(ov, 1, f"{label} sec={sec} ov={ov}")
                                    min_h = page.evaluate("""() => Math.min(...[...document.querySelectorAll('.sstats-dm-pill, .sstats-dm-backfill-link, .sstats-dm-mobile-segbtn')].filter(el => el.offsetParent !== null).map(el => el.getBoundingClientRect().height))""")
                                    self.assertGreaterEqual(min_h, 44.0)

                                    # Bottom Sheet search by 'nữ'
                                    page.evaluate("() => SurgeryStatsPage.setDiseaseMobileSection('icd')")
                                    page.click("#sstats-dm-icd-toggle-btn")
                                    page.wait_for_selector(".sstats-dm-icd-card", timeout=3000)
                                    page.locator(".sstats-dm-icd-card").first.click()
                                    page.wait_for_selector("#sstats-dm-sheet-search", timeout=3000)
                                    page.fill("#sstats-dm-sheet-search", "nữ")
                                    page.wait_for_timeout(100)
                                    self.assertGreaterEqual(page.locator("#modal .sstats-dm-gender-badge.is-female").count(), 1)
                                    page.evaluate("() => Modal.close()")

                                self.assertEqual(cerr, [], f"{label} console errors: {cerr}")
                                self.assertEqual(perr, [], f"{label} page errors: {perr}")
                            finally:
                                ctx.close()

                    # 3) Live Auto-Refresh after Admin saves Gender Backfill (NO reload!)
                    ctx_a, page_a, cerr_a, perr_a = _make_ctx(browser, "vkan", 1440, 900, "light")
                    try:
                        # Temporarily re-enable feature flag to regression-test dormant backfill flow
                        page_a.evaluate("() => { SurgeryStatsPage.GENDER_BACKFILL_ENABLED = true; App.renderCurrentPage(); }")
                        page_a.wait_for_selector("#sstats-dm-gender-backfill-btn", timeout=5000)
                        page_a.click("#sstats-dm-gender-backfill-btn")
                        page_a.wait_for_selector("#gb-modal-root", timeout=5000)
                        page_a.select_option("#gb-year", "all")
                        page_a.wait_for_timeout(150)
                        page_a.keyboard.press("1")
                        page_a.wait_for_timeout(100)
                        page_a.keyboard.press("2")
                        page_a.wait_for_timeout(100)
                        page_a.click("#gb-save-btn")
                        page_a.wait_for_timeout(500)
                        # Verify immediate live refresh without reload
                        self.assertEqual(page_a.locator("#sstats-dm-gender-backfill-btn").count(), 0)
                        kpi_after = page_a.inner_text("#sstats-dm-kpi-gender")
                        self.assertIn("Nam: 3", kpi_after)
                        self.assertIn("Nữ: 3", kpi_after)
                        self.assertNotIn("Độ phủ", kpi_after)
                        self.assertEqual(cerr_a, [])
                        self.assertEqual(perr_a, [])
                    finally:
                        ctx_a.close()
                finally:
                    browser.close()
        finally:
            srv.shutdown()
            srv.server_close()
            for k, v in orig_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
            tmp_obj.cleanup()


if __name__ == "__main__":
    unittest.main()
