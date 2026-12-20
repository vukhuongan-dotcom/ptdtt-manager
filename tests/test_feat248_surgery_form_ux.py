#!/usr/bin/env python3
"""Automated E2E & API tests for FEAT-248: Dual Form-Factor Weekly Surgery Modal (Mobile & Laptop)."""

from __future__ import annotations

import copy
import importlib
import json
import os
import pathlib
import re
import shutil
import sys
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta, timezone

from playwright.sync_api import sync_playwright

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
INDEX_URL = (REPO_ROOT / "index.html").as_uri()
DB_PATH = REPO_ROOT / "data" / "db.json"


def _load_db_json() -> dict:
    if DB_PATH.exists():
        return json.loads(DB_PATH.read_text(encoding="utf-8"))
    return {"staff": [], "patients": [], "surgeries": [], "schedules": [], "externalDoctors": []}


def _iso_offset(days_delta: int) -> str:
    vn_now = datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days_delta)
    return vn_now.isoformat()


class TestFeat248SurgeryFormUx(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat248_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat248-unit-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in sys.modules:
            cls.sf = importlib.reload(sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.src_db = _load_db_json()
        cls.cat_data = cls.eng.load_procedure_catalog(REPO_ROOT / "data", REPO_ROOT)
        cls.pw_hash = cls.sf._hash_password("SurgForm2026!")

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2611280624"

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

    @classmethod
    def tearDownClass(cls):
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

    def _new_flask_client(self):
        case_dir = self.tmp_root / f"api_{uuid.uuid4().hex[:8]}"
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(
            REPO_ROOT / "data" / "procedure_catalog_2026_v1.json",
            data_dir / "procedure_catalog_2026_v1.json",
        )
        cfg = copy.deepcopy(self.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["rolloutAccessMode"] = "superadmin_only"
        db_payload = {
            "_version": 12,
            "staff": copy.deepcopy(self.src_db.get("staff") or []),
            "externalDoctors": copy.deepcopy(self.src_db.get("externalDoctors") or []),
            "surgeries": [],
            "surgeriesTrash": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 100, "surgeries": 1001, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "surgeriesTrash": 1},
        }
        (data_dir / "db.json").write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")
        users = {
            "bstrung": {
                "passwordHash": self.pw_hash,
                "name": "Võ Nguyên Trung",
                "title": "ThS. BS.",
                "role": "Bác sĩ chính",
                "staffId": 7,
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            }
        }
        (data_dir / "auth.json").write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

        self.sf.DATA_DIR = data_dir
        self.sf.BASE_DIR = case_dir
        self.sf.DATA_FILE = data_dir / "db.json"
        self.sf.AUTH_FILE = data_dir / "auth.json"
        self.sf.LOG_DIR = log_dir
        client = self.sf.app.test_client()
        tok = self.sf._create_jwt("bstrung", users["bstrung"])
        return client, tok

    def _open_app_page(self, browser_name: str, width: int, height: int, *, dark: bool = False):
        browser = self.browsers[browser_name]
        context = browser.new_context(viewport={"width": width, "height": height})
        db_copy = copy.deepcopy(self.src_db)
        # Ensure at least a couple of history entries exist for autocomplete test
        base_surgeries = db_copy.get("surgeries") or []
        if len(base_surgeries) < 2:
            base_surgeries.extend([
                {
                    "id": 999101,
                    "patientName": "Nguyễn Văn Test A",
                    "birthYear": 1965,
                    "date": _iso_offset(1),
                    "surgeryType": "chuongtrinh",
                    "approachType": "noisoi",
                    "diagnosis": "Ung thư đại tràng Sigma cT3N1M0",
                    "method": "Phẫu thuật nội soi cắt đại tràng Sigma + nạo vét hạch",
                    "duration": 150,
                    "mainSurgeon": 2,
                },
                {
                    "id": 999102,
                    "patientName": "Trần Thị Test B",
                    "birthYear": 1972,
                    "date": _iso_offset(1),
                    "surgeryType": "chuongtrinh",
                    "approachType": "mo",
                    "diagnosis": "Rò hậu môn phức tạp",
                    "method": "Phẫu thuật cắt đường rò hậu môn",
                    "duration": 60,
                    "mainSurgeon": 10,
                },
            ])
            db_copy["surgeries"] = base_surgeries

        db_raw = json.dumps(db_copy, ensure_ascii=False)
        cat_raw = json.dumps(
            {
                "catalogVersion": self.cat_data.get("catalogVersion", "2026.v1"),
                "procedures": self.cat_data.get("procedures") or [],
                "robotClinicalTemplates": self.cat_data.get("robotClinicalTemplates") or [],
                "attendingColumns": (self.cat_data.get("privilegeMatrix") or {}).get("attendingColumns") or {},
                "robotCertifiedStaffIds": (self.cat_data.get("privilegeMatrix") or {}).get("robotCertifiedStaffIds") or [1],
                "overColumnPolicy": (self.cat_data.get("privilegeMatrix") or {}).get("overColumnPolicy") or {},
            },
            ensure_ascii=False,
        )
        context.add_init_script(
            f"""
            const sessionObj = {{
                staffId: 2,
                username: 'vukhuongan',
                name: 'BSCKII. Vũ Khương An',
                role: 'Phó trưởng khoa',
                isAdmin: true,
                isSuperAdmin: true
            }};
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', '{self.sw_build_ver}');
            localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
            localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
            localStorage.setItem('ptdtt_data', {json.dumps(db_raw)});
            localStorage.setItem('ptdtt_auth', JSON.stringify(sessionObj));
            localStorage.setItem('ptdtt_session', JSON.stringify(sessionObj));
            sessionStorage.setItem('ptdtt_session', JSON.stringify(sessionObj));
            if ({'true' if dark else 'false'}) {{
                localStorage.setItem('ptdtt_theme', 'dark');
                document.documentElement.setAttribute('data-theme', 'dark');
            }} else {{
                localStorage.setItem('ptdtt_theme', 'light');
                document.documentElement.removeAttribute('data-theme');
            }}
            """
        )
        page = context.new_page()
        page.goto(INDEX_URL, wait_until="load")
        page.evaluate(
            f"""async () => {{
                if (typeof window.__ptdttEnsureClinicalScripts === 'function') {{
                    await window.__ptdttEnsureClinicalScripts();
                    if (typeof App !== 'undefined' && App._syncCorePages) App._syncCorePages();
                }}
                const style = document.createElement('style');
                style.textContent = '#modal, #modal-overlay {{ transition: none !important; animation: none !important; transform: none !important; }}';
                document.head.appendChild(style);
                const loginOverlay = document.getElementById('login-overlay');
                if (loginOverlay) loginOverlay.style.display = 'none';
                const loginPage = document.getElementById('login-page');
                if (loginPage) loginPage.style.display = 'none';
                const appEl = document.getElementById('app');
                if (appEl) appEl.style.display = '';
                if ({'true' if dark else 'false'}) {{
                    document.documentElement.setAttribute('data-theme', 'dark');
                }}
                const session = {{
                    staffId: 2,
                    username: 'vukhuongan',
                    name: 'BSCKII. Vũ Khương An',
                    role: 'Phó trưởng khoa',
                    isAdmin: true,
                    isSuperAdmin: true
                }};
                if (typeof Auth !== 'undefined') {{
                    Auth.getSession = () => session;
                    Auth.isLoggedIn = () => true;
                    Auth.canEdit = () => true;
                    Auth.isAdmin = () => true;
                    Auth.isSuperAdmin = () => true;
                    Auth.getRole = () => 'Phó trưởng khoa';
                }}
                if (typeof Store !== 'undefined' && Store.init) {{
                    Store.init();
                    Store._data = Object.assign(Store._data || {{}}, JSON.parse({json.dumps(db_raw)}));
                }}
                if (typeof SurgeryPage !== 'undefined') {{
                    SurgeryPage._procedureCatalogCache = {cat_raw};
                }}
            }}"""
        )
        return context, page

    def test_01_public_auth_procedure_catalog_endpoint(self):
        """TC-248-01: GET /api/surgery/procedure-catalog allows regular authenticated doctors even when rollout is superadmin_only, and rejects unauthenticated."""
        client, tok = self._new_flask_client()
        unauth = client.get("/api/surgery/procedure-catalog")
        self.assertEqual(unauth.status_code, 401)

        resp = client.get(
            "/api/surgery/procedure-catalog",
            headers={"Authorization": f"Bearer {tok}"},
        )
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        data = resp.get_json()
        self.assertGreaterEqual(len(data.get("procedures") or []), 300)
        self.assertEqual(len(data.get("attendingColumns") or {}), 11)
        self.assertIn(1, data.get("robotCertifiedStaffIds") or [])

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_02_one_touch_controls_and_robot_lock_sync(self):
        """TC-248-02: Segmented surgeryType, 4 approach buttons, day chips, and duration chips sync 2-way with form inputs."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            res = page.evaluate(
                """() => {
                    const baseDate = SurgeryPage.dateStr(SurgeryPage.getWeekDates()[1]); // T3
                    SurgeryPage.openForm(null, baseDate);
                    document.querySelector('.surg-seg-btn[data-surg-type="yeucau"]').click();
                    document.querySelector('.surg-approach-btn[data-approach="noisoi"]').click();
                    const thuChip = document.querySelectorAll('.surg-day-chip')[3]; // T5
                    const expectedThu = thuChip.dataset.date;
                    thuChip.click();
                    document.querySelector('.surg-dur-chip[data-dur="90"]').click();

                    const afterTap = {
                        surgeryType: document.querySelector('select[name="surgeryType"]').value,
                        approachType: document.getElementById('surgery-approach').value,
                        date: document.querySelector('input[name="date"]').value,
                        expectedThu,
                        duration: document.querySelector('input[name="duration"]').value,
                    };

                    // Selecting Robot surgeryType locks approachType = robot
                    document.querySelector('.surg-seg-btn[data-surg-type="robot"]').click();
                    const robotState = {
                        approachType: document.getElementById('surgery-approach').value,
                        approachDisabled: document.getElementById('surgery-approach').disabled,
                        moBtnDisabled: document.querySelector('.surg-approach-btn[data-approach="mo"]').disabled,
                    };
                    return { afterTap, robotState };
                }"""
            )
            self.assertEqual(res["afterTap"]["surgeryType"], "yeucau")
            self.assertEqual(res["afterTap"]["approachType"], "noisoi")
            self.assertEqual(res["afterTap"]["date"], res["afterTap"]["expectedThu"])
            self.assertEqual(res["afterTap"]["duration"], "90")
            self.assertEqual(res["robotState"]["approachType"], "robot")
            self.assertTrue(res["robotState"]["approachDisabled"])
            self.assertTrue(res["robotState"]["moBtnDisabled"])
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_03_doctor_chip_picker_no_autoprefill_and_search(self):
        """TC-248-03: No auto-prefill of mainSurgeon/assistSurgeon1; accent-insensitive search & External Doctors tab work."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            res = page.evaluate(
                """() => {
                    SurgeryPage.openForm();
                    const initMain = document.querySelector('select[name="mainSurgeon"]').value;
                    const initAssist = document.querySelector('select[name="assistSurgeon1"]').value;

                    // Click chip id=1 (TS. Hữu)
                    document.querySelector('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="1"]').click();
                    const pickedId1 = document.querySelector('select[name="mainSurgeon"]').value;

                    // Search accent-insensitive "khuong an"
                    const searchInp = document.querySelector('.surg-doc-picker[data-target="mainSurgeon"] .surg-doc-search');
                    searchInp.value = 'khuong an';
                    searchInp.dispatchEvent(new Event('input', { bubbles: true }));
                    const filteredChips = Array.from(document.querySelectorAll('#surg-doc-chips-mainSurgeon .surg-doc-chip')).map(el => el.dataset.docId);

                    // Clear search and switch to Ngoài khoa tab
                    searchInp.value = '';
                    searchInp.dispatchEvent(new Event('input', { bubbles: true }));
                    document.querySelector('.surg-doc-picker[data-target="mainSurgeon"] .surg-doc-tab[data-tab="ext"]').click();
                    const extCount = document.querySelectorAll('#surg-doc-chips-mainSurgeon .surg-doc-chip').length;
                    return { initMain, initAssist, pickedId1, filteredChips, extCount };
                }"""
            )
            self.assertEqual(res["initMain"], "")
            self.assertEqual(res["initAssist"], "")
            self.assertEqual(res["pickedId1"], "1")
            self.assertIn("2", res["filteredChips"])
            self.assertGreaterEqual(res["extCount"], 1)
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_04_independent_autocomplete_keyboard_navigation(self):
        """TC-248-04: Diagnosis & Method autocompletes work independently; Enter selects without submit; Escape closes dropdown without closing modal."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            page.evaluate(
                """() => {
                    SurgeryPage.openForm();
                    document.querySelector('.surg-approach-btn[data-approach="noisoi"]').click();
                }"""
            )
            diag_inp = page.locator('#modal input[name="diagnosis"]')
            diag_inp.click()
            diag_inp.fill("ung thu")
            page.wait_for_selector("#surg-ac-diagnosis .surg-ac-item", state="visible")
            diag_inp.press("Enter")

            method_inp = page.locator('#modal input[name="method"]')
            method_inp.click()
            method_inp.fill("cat dai trang")
            page.wait_for_selector("#surg-ac-method .surg-ac-item", state="visible")
            ac_method_count = page.locator("#surg-ac-method .surg-ac-item").count()
            method_inp.press("Escape")

            state = page.evaluate(
                """() => ({
                    modalActive: document.getElementById('modal-overlay').classList.contains('active'),
                    diagnosisVal: document.querySelector('#modal input[name="diagnosis"]').value,
                    methodVal: document.querySelector('#modal input[name="method"]').value,
                    methodAcHidden: document.getElementById('surg-ac-method').hidden,
                })"""
            )
            self.assertGreater(ac_method_count, 0)
            self.assertTrue(state["modalActive"], "Escape on autocomplete closed entire modal!")
            self.assertIn("Ung thư", state["diagnosisVal"])
            self.assertEqual(state["methodVal"], "cat dai trang")
            self.assertTrue(state["methodAcHidden"])
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_05_non_blocking_column_hint_still_saves(self):
        """TC-248-05: Soft column mismatch warns without blocking save; certified Robot shows ok badge."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            res = page.evaluate(
                """async () => {
                    const targetDate = SurgeryPage.dateStr(SurgeryPage.getWeekDates()[2]);
                    SurgeryPage.openForm(null, targetDate);

                    // Select Col III surgeon (id=10, BS. Trần Minh Đức) + PT-ĐB procedure + noisoi via top-5 suggestion
                    document.querySelector('.surg-approach-btn[data-approach="noisoi"]').click();
                    document.querySelector('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="10"]').click();
                    const methodInp = document.querySelector('#modal input[name="method"]');
                    methodInp.value = 'Cắt thực quản nội soi ngực và bụng';
                    methodInp.dispatchEvent(new Event('input', { bubbles: true }));
                    document.querySelector('#surg-std-dvkt-suggestions .surg-std-sugg-btn')?.click();
                    const warnClass = document.getElementById('surg-column-hint').className;
                    const warnText = document.getElementById('surg-column-hint').textContent;

                    // Test save STILL works despite soft warning!
                    document.querySelector('#modal input[name="patientName"]').value = 'Bệnh Nhân Vượt Cột Mềm';
                    document.querySelector('#modal input[name="birthYear"]').value = '1970';
                    document.getElementById('surg-submit-primary-btn').click();

                    const deadline = Date.now() + 4000;
                    while (Date.now() < deadline) {
                        if (Store.getAll('surgeries').some(x => (x.patientName || '').toUpperCase().includes('VƯỢT CỘT MỀM'))) break;
                        await new Promise(r => setTimeout(r, 30));
                    }
                    const savedAfterWarn = Store.getAll('surgeries').some(x => (x.patientName || '').toUpperCase().includes('VƯỢT CỘT MỀM'));

                    // Also test Robot certified badge with id=1 (TS. Hữu)
                    SurgeryPage.openForm(null, targetDate);
                    document.querySelector('.surg-seg-btn[data-surg-type="robot"]').click();
                    document.querySelector('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="1"]').click();
                    const okClass = document.getElementById('surg-column-hint').className;
                    return { warnClass, warnText, savedAfterWarn, okClass };
                }"""
            )
            self.assertIn("is-warn", res["warnClass"])
            self.assertIn("PT-ĐB", res["warnText"])
            self.assertTrue(res["savedAfterWarn"], "Soft column warning must NEVER block save")
            self.assertIn("is-ok", res["okClass"])
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_06_mobile_declutter_touch_targets_and_zero_overflow(self):
        """TC-248-06: Android 360x800 & iPhone Air 420x912 keep optional collapsed, >=44px chips, 0 horizontal overflow, equal date/text widths."""
        for browser_name in ("webkit", "chromium"):
            for w, h in ((360, 800), (420, 912)):
                with self.subTest(browser=browser_name, viewport=f"{w}x{h}"):
                    ctx, page = self._open_app_page(browser_name, w, h)
                    try:
                        metrics = page.evaluate(
                            """() => {
                                SurgeryPage.openForm();
                                const mb = document.getElementById('modal-body');
                                const form = mb.querySelector('form');
                                const optOpen = document.getElementById('surg-optional-details').open;
                                const assistCollapsed = document.getElementById('surg-assist-picker-body').classList.contains('is-collapsed-mobile');
                                const touchTargets = Array.from(form.querySelectorAll('.surg-seg-btn, .surg-approach-btn, .surg-day-chip, .surg-dur-chip, #surg-doc-chips-mainSurgeon .surg-doc-chip'));
                                const minBtnH = Math.min(...touchTargets.map(el => el.getBoundingClientRect().height));
                                const pRect = form.querySelector('input[name="patientName"]').getBoundingClientRect();
                                const dRect = form.querySelector('input[type="date"][name="date"]').getBoundingClientRect();
                                return {
                                    optOpen,
                                    assistCollapsed,
                                    minBtnH: Math.round(minBtnH * 10) / 10,
                                    dateDiff: Math.round(Math.abs(pRect.width - dRect.width) * 10) / 10,
                                    mbOverflow: mb.scrollWidth - mb.clientWidth,
                                    formOverflow: form.scrollWidth - form.clientWidth,
                                };
                            }"""
                        )
                        self.assertFalse(metrics["optOpen"], "Optional details should be collapsed by default on mobile new case")
                        self.assertTrue(metrics["assistCollapsed"], "Assist surgeon picker should be collapsed on mobile when empty")
                        self.assertGreaterEqual(metrics["minBtnH"], 43.5, f"Touch target below 44px: {metrics}")
                        self.assertLessEqual(metrics["dateDiff"], 1.5, f"date vs patientName width diff: {metrics}")
                        self.assertLessEqual(metrics["mbOverflow"], 1, f"modal-body horizontal overflow: {metrics}")
                        self.assertLessEqual(metrics["formOverflow"], 1, f"form horizontal overflow: {metrics}")
                    finally:
                        ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_07_save_and_add_next_batch_entry(self):
        """TC-248-07: Lưu & thêm ca tiếp saves case 1, keeps modal open on same date, clears patient/clinical/surgeon fields."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            target_date = page.evaluate(
                """() => {
                    const targetDate = SurgeryPage.dateStr(SurgeryPage.getWeekDates()[4]); // T6
                    SurgeryPage.openForm(null, targetDate);
                    document.querySelector('#modal input[name="patientName"]').value = 'Bệnh Nhân Batch Một';
                    document.querySelector('#modal input[name="birthYear"]').value = '1975';
                    document.querySelector('.surg-approach-btn[data-approach="mo"]').click();
                    document.querySelector('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="2"]').click();
                    document.querySelector('#modal input[name="diagnosis"]').value = 'Trĩ hỗn hợp độ III';
                    const mInp = document.querySelector('#modal input[name="method"]');
                    mInp.value = 'Phẫu thuật cắt 1 búi trĩ';
                    mInp.dispatchEvent(new Event('input', { bubbles: true }));
                    document.querySelector('#surg-std-dvkt-suggestions .surg-std-sugg-btn')?.click();

                    document.getElementById('surg-submit-add-next-btn').click();
                    return targetDate;
                }"""
            )
            page.wait_for_function(
                "() => document.querySelector('#modal input[name=\"patientName\"]')?.value === ''",
                timeout=5000,
            )
            res = page.evaluate(
                """(targetDate) => {
                    const allSurgeries = Store.getAll('surgeries');
                    const savedCase = allSurgeries.find(x => (x.patientName || '').toUpperCase().includes('BATCH MỘT'));
                    return {
                        saved: Boolean(savedCase),
                        modalStillOpen: document.getElementById('modal-overlay').classList.contains('active'),
                        nextDate: document.querySelector('#modal input[name="date"]').value,
                        expectedDate: targetDate,
                        nextName: document.querySelector('#modal input[name="patientName"]').value,
                        nextMainSurgeon: document.querySelector('#modal select[name="mainSurgeon"]').value,
                        nextDiagnosis: document.querySelector('#modal input[name="diagnosis"]').value,
                        nextMethod: document.querySelector('#modal input[name="method"]').value,
                        nextDvktId: document.getElementById('surg-std-dvkt-id')?.value || '',
                    };
                }""",
                target_date,
            )
            self.assertTrue(res["saved"])
            self.assertTrue(res["modalStillOpen"])
            self.assertEqual(res["nextDate"], res["expectedDate"])
            self.assertEqual(res["nextName"], "")
            self.assertEqual(res["nextMainSurgeon"], "")
            self.assertEqual(res["nextDiagnosis"], "")
            self.assertEqual(res["nextMethod"], "")
            self.assertEqual(res["nextDvktId"], "")
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_08_robot_linked_case_approach_lock_preserved(self):
        """TC-248-08: Editing a surgery linked to Robot Coordination preserves .rbt-dirty-banner and locks approach."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            res = page.evaluate(
                """() => {
                    const d = SurgeryPage.dateStr(SurgeryPage.getWeekDates()[1]);
                    const all = Store.getAll('surgeries');
                    all.push({
                        id: 888901,
                        patientName: 'Bệnh Nhân Robot Linked',
                        birthYear: 1966,
                        date: d,
                        surgeryType: 'robot',
                        approachType: 'robot',
                        robotCaseId: 'RBT-TEST-001',
                        mainSurgeon: 1,
                    });
                    Store._data.surgeries = all;
                    SurgeryPage.openForm(888901);
                    return {
                        hasBanner: Boolean(document.querySelector('#modal .rbt-dirty-banner')),
                        approachVal: document.getElementById('surgery-approach').value,
                        approachDisabled: document.getElementById('surgery-approach').disabled,
                        moBtnDisabled: document.querySelector('.surg-approach-btn[data-approach="mo"]').disabled,
                    };
                }"""
            )
            self.assertTrue(res["hasBanner"])
            self.assertEqual(res["approachVal"], "robot")
            self.assertTrue(res["approachDisabled"])
            self.assertTrue(res["moBtnDisabled"])
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_09_feat249_no_case_count_and_keep_dvkt_classification(self):
        """TC-249-01: Remove case count badges from diagnosis/method; keep PT classification badges on BVBD DVKT items."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            page.evaluate("() => { SurgeryPage.openForm(); document.querySelector('.surg-approach-btn[data-approach=\"noisoi\"]').click(); }")
            diag_inp = page.locator('#modal input[name="diagnosis"]')
            diag_inp.click()
            diag_inp.fill("")
            page.wait_for_selector("#surg-ac-diagnosis .surg-ac-item", state="visible")
            diag_metas = page.evaluate("() => Array.from(document.querySelectorAll('#surg-ac-diagnosis .surg-ac-meta')).map(e => e.textContent.trim())")
            self.assertEqual(diag_metas, [], f"Diagnosis suggestions must NOT display case counts: {diag_metas}")

            method_inp = page.locator('#modal input[name="method"]')
            method_inp.click()
            method_inp.fill("cat dai trang")
            page.wait_for_selector("#surg-ac-method .surg-ac-item", state="visible")
            method_metas = page.evaluate("() => Array.from(document.querySelectorAll('#surg-ac-method .surg-ac-meta')).map(e => e.textContent.trim())")
            self.assertTrue(any(m.startswith("PT-") for m in method_metas), f"DVKT items must preserve PT-* badge: {method_metas}")
            self.assertFalse(any(" ca" in m or m == "Lịch sử" for m in method_metas), f"Method suggestions must NOT show case counts: {method_metas}")
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_10_feat249_custom_method_pick_equivalent_dvkt_and_save(self):
        """TC-249-02 (FEAT-320 2-layer): Picking a DVKT in #surgery-dvkt-dialog attaches dvktEntryId+procedureClass while preserving verbatim clinical method."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            page.evaluate(
                """() => {
                    const d = SurgeryPage.dateStr(SurgeryPage.getWeekDates()[1]);
                    SurgeryPage.openForm(null, d);
                    document.querySelector('#modal input[name="patientName"]').value = 'Nguyễn Văn DVKT Chọn';
                    document.querySelector('#modal input[name="birthYear"]').value = '1965';
                    document.querySelector('.surg-approach-btn[data-approach="noisoi"]').click();
                    document.querySelector('#modal input[name="method"]').value = 'Cắt đại tràng phải nội soi';
                    document.getElementById('surg-submit-primary-btn').click();
                }"""
            )
            page.wait_for_selector("#surgery-dvkt-dialog", state="visible")
            dlg_info = page.evaluate(
                """() => ({
                    itemCount: document.querySelectorAll('#surg-dvkt-list .surg-dvkt-item').length,
                    firstText: document.querySelector('#surg-dvkt-list .surg-dvkt-item-name')?.textContent?.trim() || '',
                    hasClassBadge: Boolean(document.querySelector('#surg-dvkt-list .surg-dvkt-class-badge')),
                })"""
            )
            self.assertGreaterEqual(dlg_info["itemCount"], 1)
            self.assertLessEqual(dlg_info["itemCount"], 5)
            self.assertTrue(dlg_info["hasClassBadge"])

            page.locator("#surg-dvkt-list .surg-dvkt-item").first.click()
            page.wait_for_selector("#surgery-dvkt-dialog", state="detached")
            page.wait_for_function(
                "() => !document.getElementById('modal-overlay')?.classList.contains('active')",
                timeout=5000,
            )

            saved = page.evaluate(
                """() => {
                    const rec = Store.getAll('surgeries').find(x => (x.patientName || '').toUpperCase().includes('DVKT CHỌN'));
                    return {
                        modalClosed: !document.getElementById('modal-overlay').classList.contains('active'),
                        savedMethod: rec ? rec.method : null,
                        savedDvktEntryId: rec ? rec.dvktEntryId : '',
                        savedDvktOfficialName: rec ? rec.dvktOfficialName : '',
                        savedProcedureClass: rec ? rec.procedureClass : '',
                    };
                }"""
            )
            self.assertTrue(saved["modalClosed"])
            self.assertEqual(saved["savedMethod"], "Cắt đại tràng phải nội soi")
            self.assertTrue(saved["savedDvktEntryId"])
            self.assertEqual(saved["savedDvktOfficialName"], dlg_info["firstText"])
            self.assertTrue(saved["savedProcedureClass"])
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_11_feat249_custom_method_keep_custom_and_save(self):
        """TC-249-03: Clicking 'Vẫn lưu phương án tự nhập' saves verbatim custom method without altering text."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            page.evaluate(
                """() => {
                    const d = SurgeryPage.dateStr(SurgeryPage.getWeekDates()[2]);
                    SurgeryPage.openForm(null, d);
                    document.querySelector('#modal input[name="patientName"]').value = 'Trần Văn Tự Nhập';
                    document.querySelector('#modal input[name="birthYear"]').value = '1970';
                    document.querySelector('.surg-approach-btn[data-approach="mo"]').click();
                    document.querySelector('#modal input[name="method"]').value = 'Kỹ thuật tự nhập đặc biệt X';
                    document.getElementById('surg-submit-primary-btn').click();
                }"""
            )
            page.wait_for_selector("#surgery-dvkt-dialog", state="visible")
            page.locator("#surg-dvkt-keep-custom-btn").click()
            page.wait_for_selector("#surgery-outside-confirm-dialog", state="visible", timeout=5000)
            page.locator("#surg-outside-reason-input").fill("Kỹ thuật tự nhập đặc biệt chưa có trong 321 mã")
            page.locator("#surg-outside-confirm-submit-btn").click()
            page.wait_for_selector("#surgery-outside-confirm-dialog", state="detached")
            page.wait_for_selector("#surgery-dvkt-dialog", state="detached")
            page.wait_for_function(
                "() => !document.getElementById('modal-overlay')?.classList.contains('active')",
                timeout=5000,
            )

            saved = page.evaluate(
                """() => {
                    const rec = Store.getAll('surgeries').find(x => (x.patientName || '').toUpperCase().includes('TỰ NHẬP'));
                    return {
                        modalClosed: !document.getElementById('modal-overlay').classList.contains('active'),
                        savedMethod: rec ? rec.method : null,
                    };
                }"""
            )
            self.assertTrue(saved["modalClosed"])
            self.assertEqual(saved["savedMethod"], "Kỹ thuật tự nhập đặc biệt X")
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_12_feat249_skip_dvkt_dialog_for_nsth_and_empty_prompt_top5_for_unselected_noisoi(self):
        """TC-249-04 + FEAT-327: NSTH and empty method save directly; unselected noisoi prompts top-5 #surgery-dvkt-dialog with exact match at #1."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            res = page.evaluate(
                """async () => {
                    const d = SurgeryPage.dateStr(SurgeryPage.getWeekDates()[3]);
                    const waitSaved = async (needle) => {
                        const deadline = Date.now() + 4000;
                        while (Date.now() < deadline) {
                            if (Store.getAll('surgeries').some(x => (x.patientName || '').toUpperCase().includes(needle))) return true;
                            await new Promise(r => setTimeout(r, 30));
                        }
                        return false;
                    };
                    // Case A: NSTH with custom method
                    SurgeryPage.openForm(null, d);
                    document.querySelector('#modal input[name="patientName"]').value = 'Ca NSTH Direct';
                    document.querySelector('.surg-approach-btn[data-approach="nsth"]').click();
                    document.querySelector('#modal input[name="method"]').value = 'Cắt polyp đại tràng qua nội soi tiêu hoá';
                    document.getElementById('surg-submit-primary-btn').click();
                    const nsthSaved = await waitSaved('NSTH DIRECT');
                    const nsthOpenedDlg = Boolean(document.getElementById('surgery-dvkt-dialog'));

                    // Case B: Empty method
                    SurgeryPage.openForm(null, d);
                    document.querySelector('#modal input[name="patientName"]').value = 'Ca Empty Direct';
                    document.querySelector('.surg-approach-btn[data-approach="mo"]').click();
                    document.querySelector('#modal input[name="method"]').value = '';
                    document.getElementById('surg-submit-primary-btn').click();
                    const emptySaved = await waitSaved('EMPTY DIRECT');
                    const emptyOpenedDlg = Boolean(document.getElementById('surgery-dvkt-dialog'));

                    // Case C: FEAT-327 disables silent auto-assign for noisoi; clicking Save opens top-5 dialog with exact match #1
                    SurgeryPage.openForm(null, d);
                    document.querySelector('#modal input[name="patientName"]').value = 'Ca Exact Direct';
                    document.querySelector('.surg-approach-btn[data-approach="noisoi"]').click();
                    document.querySelector('#modal input[name="method"]').value = 'Cắt thực quản nội soi ngực và bụng';
                    const preSaveDvktId = document.getElementById('surg-std-dvkt-id')?.value || '';
                    document.getElementById('surg-submit-primary-btn').click();
                    await new Promise(r => setTimeout(r, 40));
                    const exactOpenedDlg = Boolean(document.getElementById('surgery-dvkt-dialog'));
                    const dlgItems = Array.from(document.querySelectorAll('#surg-dvkt-list .surg-dvkt-item .surg-dvkt-item-name')).map(el => el.textContent.trim());
                    if (exactOpenedDlg) {
                        document.querySelector('#surg-dvkt-list .surg-dvkt-item')?.click();
                    }
                    const exactSaved = await waitSaved('EXACT DIRECT');
                    const savedRec = Store.getAll('surgeries').find(x => (x.patientName || '').toUpperCase().includes('EXACT DIRECT'));

                    return {
                        nsthOpenedDlg,
                        nsthSaved,
                        emptyOpenedDlg,
                        emptySaved,
                        preSaveDvktId,
                        exactOpenedDlg,
                        dlgCount: dlgItems.length,
                        firstDlgItem: dlgItems[0] || '',
                        exactSaved,
                        savedDvktId: savedRec ? (savedRec.dvktEntryId || '') : '',
                    };
                }"""
            )
            self.assertFalse(res["nsthOpenedDlg"])
            self.assertTrue(res["nsthSaved"])
            self.assertFalse(res["emptyOpenedDlg"])
            self.assertTrue(res["emptySaved"])
            self.assertEqual(res["preSaveDvktId"], "")
            self.assertTrue(res["exactOpenedDlg"])
            self.assertGreaterEqual(res["dlgCount"], 1)
            self.assertLessEqual(res["dlgCount"], 5)
            self.assertEqual(res["firstDlgItem"], "Cắt thực quản nội soi ngực và bụng")
            self.assertTrue(res["exactSaved"])
            self.assertTrue(bool(res["savedDvktId"]))
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_13_feat250_diagnosis_recommends_5_bvbd_dvkt_on_method_click(self):
        """TC-250-01: Focusing/clicking empty method after entering diagnosis recommends 5 matching BVBD DVKT items."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            res = page.evaluate(
                """() => {
                    const checkCase = (diag, app) => {
                        SurgeryPage.openForm();
                        document.querySelector(`.surg-approach-btn[data-approach="${app}"]`).click();
                        const diagInp = document.querySelector('#modal input[name="diagnosis"]');
                        const methodInp = document.querySelector('#modal input[name="method"]');
                        diagInp.value = diag;
                        methodInp.value = '';
                        methodInp.focus();
                        SurgeryPage._onAcInput('method', methodInp);
                        const header = document.querySelector('#surg-ac-method .surg-ac-header')?.textContent?.trim() || '';
                        const items = Array.from(document.querySelectorAll('#surg-ac-method .surg-ac-item')).map(el => ({
                            text: el.querySelector('.surg-ac-text')?.textContent?.trim() || '',
                            meta: el.querySelector('.surg-ac-meta')?.textContent?.trim() || '',
                        }));
                        return { header, count: items.length, items };
                    };

                    const c1 = checkCase('K đại tràng Sigma', 'noisoi');
                    const c2 = checkCase('Trĩ độ III', 'mo');
                    const c3 = checkCase('Rò hậu môn phức tạp', 'mo');
                    const c4 = checkCase('Hồi tràng ra da / K trực tràng đã mổ', 'noisoi');

                    // Test picking item 0 on c4 keeps diagnosis untouched and fills method + matchedClass + column hint
                    document.querySelector('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="2"]').click();
                    document.querySelector('#surg-ac-method .surg-ac-item').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
                    const afterPick = {
                        diagnosis: document.querySelector('#modal input[name="diagnosis"]').value,
                        method: document.querySelector('#modal input[name="method"]').value,
                        matchedClass: document.querySelector('#modal input[name="method"]').dataset.matchedClass || '',
                        hintVisible: document.getElementById('surg-column-hint').style.display !== 'none',
                    };
                    return { c1, c2, c3, c4, afterPick };
                }"""
            )
            # 1. K đại tràng Sigma
            self.assertIn("5 DVKT BVBD", res["c1"]["header"])
            self.assertEqual(res["c1"]["count"], 5)
            c1_top_texts = " | ".join(x["text"].lower() for x in res["c1"]["items"])
            self.assertTrue("đại tràng chậu hông" in c1_top_texts or "đại tràng trái" in c1_top_texts, res["c1"])
            self.assertTrue(any(x["meta"] == "PT-ĐB" for x in res["c1"]["items"]), res["c1"])

            # 2. Trĩ độ III (NO false match on điều trị teo thực quản!)
            self.assertEqual(res["c2"]["count"], 5)
            for item in res["c2"]["items"]:
                low = item["text"].lower()
                self.assertTrue("trĩ" in low or "longo" in low, f"Non-hemorrhoid leaked into Trĩ top 5: {item}")
                self.assertNotIn("thực quản", low)

            # 3. Rò hậu môn phức tạp
            self.assertEqual(res["c3"]["count"], 5)
            self.assertIn("rò hậu môn phức tạp", res["c3"]["items"][0]["text"].lower(), res["c3"])

            # 4. Hồi tràng ra da / K trực tràng đã mổ -> Đóng HMNT first!
            self.assertEqual(res["c4"]["count"], 5)
            self.assertIn("đóng hậu môn nhân tạo", res["c4"]["items"][0]["text"].lower(), res["c4"])
            self.assertEqual(res["afterPick"]["diagnosis"], "Hồi tràng ra da / K trực tràng đã mổ")
            self.assertEqual(res["afterPick"]["method"], res["c4"]["items"][0]["text"])
            self.assertTrue(res["afterPick"]["hintVisible"])
        finally:
            ctx.close()

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_14_feat250_typing_in_method_switches_to_search_filter(self):
        """TC-250-02: Typing keywords into method replaces diagnosis recommendation header with direct search filter."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            page.evaluate(
                """() => {
                    SurgeryPage.openForm();
                    document.querySelector('.surg-approach-btn[data-approach="mo"]').click();
                    document.querySelector('#modal input[name="diagnosis"]').value = 'Rò hậu môn';
                }"""
            )
            method_inp = page.locator('#modal input[name="method"]')
            method_inp.click()
            page.wait_for_selector("#surg-ac-method .surg-ac-header", state="visible")

            method_inp.fill("thoat vi ben")
            page.wait_for_selector("#surg-ac-method .surg-ac-item", state="visible")
            res = page.evaluate(
                """() => ({
                    hasHeader: Boolean(document.querySelector('#surg-ac-method .surg-ac-header')),
                    texts: Array.from(document.querySelectorAll('#surg-ac-method .surg-ac-text')).map(e => e.textContent.trim().toLowerCase()),
                })"""
            )
            self.assertFalse(res["hasHeader"])
            self.assertTrue(any("thoát vị bẹn" in t for t in res["texts"]), res["texts"])
        finally:
            ctx.close()

    def test_15_feat251_robot_modals_diagnosis_and_5_dvkt_suggestions(self):
        """TC-251-01: All 3 RobotSchedulePage modals support diagnosis autocomplete (no counts) & 5 BVBD DVKT recommendations on method click."""
        ctx, page = self._open_app_page("chromium", 1440, 900)
        try:
            page.evaluate(
                """() => {
                    if (typeof RobotSchedulePage === 'undefined') throw new Error('RobotSchedulePage missing');
                    RobotSchedulePage._bootstrap = {
                        staff: Store.getAll('staff') || [],
                        externalDoctors: Store.getAll('externalDoctors') || [],
                        cases: [
                            {
                                robotCaseCode: 'RBT-TEST-251',
                                patientName: 'Bệnh Nhân Test Robot 251',
                                birthYear: 1962,
                                gender: 'Nam',
                                wardRoom: 'P301',
                                status: 'cho_bs_huu_tu_van',
                                indicationType: 'robot_hoac_noisoi',
                                diagnosis: 'K trực tràng thấp',
                                robotProcedure: '',
                                mainSurgeonId: 1,
                                caseRevision: 1
                            },
                            {
                                robotCaseCode: 'RBT-TEST-251B',
                                patientName: 'Bệnh Nhân Sửa Thông Tin',
                                birthYear: 1968,
                                gender: 'Nữ',
                                wardRoom: 'P302',
                                status: 'da_xep_noisoi',
                                indicationType: 'robot_hoac_noisoi',
                                diagnosis: 'Rò hậu môn phức tạp',
                                robotProcedure: '',
                                mainSurgeonId: 2,
                                caseRevision: 1
                            }
                        ]
                    };
                    RobotSchedulePage.openCreateModal('create_consult');
                }"""
            )
            # 1) Create Modal: diagnosis autocomplete without counts + Escape stays in modal
            diag_inp = page.locator('#rbt-inp-diag')
            diag_inp.click()
            diag_inp.fill('K đại tràng Sigma')
            page.wait_for_selector('#rbt-inp-diag-ac-list .surg-ac-item', state='visible')
            diag_metas = page.evaluate("() => Array.from(document.querySelectorAll('#rbt-inp-diag-ac-list .surg-ac-meta')).map(e => e.textContent)")
            self.assertEqual(diag_metas, [])
            diag_inp.press('Escape')

            # Open optional details & focus #rbt-inp-proc -> 5 BVBD DVKT matching K đại tràng Sigma
            page.evaluate("() => { const d = document.getElementById('rbt-optional-details'); if (d) d.open = true; }")
            proc_inp = page.locator('#rbt-inp-proc')
            proc_inp.click()
            page.wait_for_selector('#rbt-inp-proc-ac-list .surg-ac-item', state='visible')
            c1 = page.evaluate(
                """() => ({
                    header: document.querySelector('#rbt-inp-proc-ac-list .surg-ac-header')?.textContent?.trim() || '',
                    items: Array.from(document.querySelectorAll('#rbt-inp-proc-ac-list .surg-ac-item')).map(e => ({
                        text: e.querySelector('.surg-ac-text')?.textContent?.trim() || '',
                        meta: e.querySelector('.surg-ac-meta')?.textContent?.trim() || '',
                    })),
                })"""
            )
            self.assertIn('kỹ thuật Robot', c1['header'])
            self.assertGreaterEqual(len(c1['items']), 5)
            self.assertLessEqual(len(c1['items']), 8)
            self.assertTrue(any('sigma' in x['text'].lower() for x in c1['items']), c1)
            self.assertTrue(any('ROBOT-H01' in x['meta'] for x in c1['items']), c1)

            # Escape closes dropdown, keeps Robot modal open
            proc_inp.press('Escape')
            esc_state = page.evaluate(
                """() => ({
                    modalOpen: document.getElementById('modal-overlay').classList.contains('active'),
                    listHidden: document.getElementById('rbt-inp-proc-ac-list').hidden,
                })"""
            )
            self.assertTrue(esc_state['modalOpen'])
            self.assertTrue(esc_state['listHidden'])

            # Click proc again -> pick item 0
            proc_inp.click()
            page.wait_for_selector('#rbt-inp-proc-ac-list .surg-ac-item', state='visible')
            page.evaluate("() => document.querySelector('#rbt-inp-proc-ac-list .surg-ac-item').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))")
            picked_proc = page.evaluate("() => document.getElementById('rbt-inp-proc').value")
            self.assertEqual(picked_proc, c1['items'][0]['text'])

            # 2) Decide Consult Modal (Bước 3 TS. Hữu)
            page.evaluate("() => { Modal.close(true); RobotSchedulePage.openDecideConsultModal('RBT-TEST-251'); }")
            dec_inp = page.locator('#rbt-inp-dec-proc')
            dec_inp.click()
            page.wait_for_selector('#rbt-inp-dec-proc-ac-list .surg-ac-item', state='visible')
            c2 = page.evaluate(
                """() => Array.from(document.querySelectorAll('#rbt-inp-dec-proc-ac-list .surg-ac-item .surg-ac-text')).map(e => e.textContent.trim().toLowerCase())"""
            )
            self.assertGreaterEqual(len(c2), 5)
            self.assertLessEqual(len(c2), 8)
            self.assertTrue(any('trực tràng' in t for t in c2), c2)

            # 3) Edit Info Modal
            page.evaluate("() => { Modal.close(true); RobotSchedulePage.openEditInfoModal('RBT-TEST-251B'); }")
            ei_proc = page.locator('#rbt-ei-proc')
            ei_proc.click()
            page.wait_for_selector('#rbt-ei-proc-ac-list .surg-ac-item', state='visible')
            c3 = page.evaluate(
                """() => Array.from(document.querySelectorAll('#rbt-ei-proc-ac-list .surg-ac-item .surg-ac-text')).map(e => e.textContent.trim().toLowerCase())"""
            )
            self.assertEqual(len(c3), 5)
            self.assertIn('rò hậu môn phức tạp', c3[0], c3)
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
