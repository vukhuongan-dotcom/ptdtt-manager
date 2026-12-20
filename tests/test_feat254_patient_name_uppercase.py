#!/usr/bin/env python3
"""
Automated Playwright + API + Migration tests for FEAT-254:
Vietnamese NFC UPPERCASE Patient Names & Anti-Wrap Layout across Web + Exports.
Runs on Chromium & WebKit (Light & Dark #0C1022). Zero PHI (uses synthetic test names only).
"""

from __future__ import annotations

import copy
import importlib
import importlib.util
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
ARTIFACT_SCRATCH = pathlib.Path(
    "/Users/khuonganvu/.gemini/antigravity/brain/6d9b695e-5d81-4b39-9a0f-bbf442e40c96/scratch"
)

NAME_22 = "NGUYỄN THỊ PHƯƠNG THẢO"
NAME_31 = "NGUYỄN HUỲNH THỊ PHƯƠNG THANH"


def _iso_offset(days_delta: int) -> str:
    return (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days_delta)).isoformat()


def _base_staff_list() -> list[dict]:
    db_file = REPO_ROOT / "data" / "db.json"
    if db_file.is_file():
        d = json.loads(db_file.read_text(encoding="utf-8"))
        if isinstance(d.get("staff"), list) and d["staff"]:
            return copy.deepcopy(d["staff"])
    return [
        {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII.", "role": "Trưởng khoa", "color": "#1D2357"},
        {"id": 2, "name": "Vũ Khương An", "title": "BSCKII.", "role": "Phó trưởng khoa", "color": "#1878B4"},
    ]


class TestFeat254PatientNameUppercase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat254_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat254-unit-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in sys.modules:
            cls.sf = importlib.reload(sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")
        mig_spec = importlib.util.spec_from_file_location(
            "migrate_uppercase_patient_names",
            str(REPO_ROOT / "scripts" / "migrate_uppercase_patient_names.py"),
        )
        mig_mod = importlib.util.module_from_spec(mig_spec)
        mig_spec.loader.exec_module(mig_mod)
        cls.mig = mig_mod
        cls.staff_list = _base_staff_list()
        cls.cat_data = cls.eng.load_procedure_catalog(REPO_ROOT / "data", REPO_ROOT)
        cls.pw_hash = cls.sf._hash_password("Feat254Test!2026")

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2611301105"

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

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

    def _new_flask_env(self):
        case_dir = self.tmp_root / f"api_{uuid.uuid4().hex[:8]}"
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        backup_dir = case_dir / "backups"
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
            "staff": copy.deepcopy(self.staff_list),
            "externalDoctors": [],
            "surgeries": [],
            "surgeriesTrash": [],
            "robotCases": [],
            "robotCasesSandbox": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 100, "surgeries": 1001, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "surgeriesTrash": 1, "robotCases": 1},
        }
        db_path = data_dir / "db.json"
        db_path.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")
        users = {
            "vkan": {
                "passwordHash": self.pw_hash,
                "name": "Vũ Khương An",
                "title": "BSCKII.",
                "role": "Phó trưởng khoa",
                "staffId": 2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "isRobotCoordinator": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            }
        }
        (data_dir / "auth.json").write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

        self.sf.DATA_DIR = str(data_dir)
        self.sf.BASE_DIR = str(case_dir)
        self.sf.DATA_FILE = str(db_path)
        self.sf.AUTH_FILE = str(data_dir / "auth.json")
        self.sf.LOG_DIR = str(log_dir)
        client = self.sf.app.test_client()
        tok = self.sf._create_jwt("vkan", users["vkan"])
        return client, tok, db_path, backup_dir

    def _open_synthetic_page(
        self,
        browser_name: str,
        width: int,
        height: int,
        *,
        dark: bool = False,
        surgeries: list[dict] | None = None,
        robot_cases: list[dict] | None = None,
        emr_patients: list[dict] | None = None,
    ):
        browser = self.browsers[browser_name]
        context = browser.new_context(viewport={"width": width, "height": height})
        tomorrow = _iso_offset(0)
        synth_surgeries = surgeries if surgeries is not None else [
            {
                "id": 88001,
                "patientName": NAME_22,
                "birthYear": 1978,
                "admissionId": "26090001",
                "date": tomorrow,
                "surgeryType": "chuongtrinh",
                "approachType": "noisoi",
                "diagnosis": "U đại tràng Sigma cT3N0M0",
                "method": "Phẫu thuật nội soi cắt đoạn đại tràng Sigma",
                "duration": 150,
                "mainSurgeon": 2,
            },
            {
                "id": 88002,
                "patientName": "nguyễn  huỳnh thị   phương thanh",  # intentionally mixed-case to verify display normalizer
                "birthYear": 1966,
                "admissionId": "26090002",
                "date": tomorrow,
                "surgeryType": "robot",
                "approachType": "robot",
                "diagnosis": "K trực tràng giữa cT3N1M0",
                "method": "Phẫu thuật Robot cắt trước thấp (LAR)",
                "duration": 210,
                "mainSurgeon": 1,
            },
        ]
        synth_robots = robot_cases if robot_cases is not None else [
            {
                "robotCaseCode": "RBT-261130-01",
                "soNV": "RBT-261130-01",
                "status": "da_xep_robot",
                "patientName": NAME_22,
                "birthYear": 1978,
                "gender": "Nữ",
                "admissionId": "26090001",
                "wardRoom": "B708",
                "surgeryDate": tomorrow,
                "caseSlot": "Ca 1",
                "diagnosis": "K trực tràng giữa cT3N1M0",
                "robotProcedure": "Phẫu thuật Robot cắt trước thấp (LAR)",
                "mainSurgeonId": 1,
                "mainSurgeonName": "TS. BSCKII. Nguyễn Phú Hữu",
                "consultedByName": "TS. BSCKII. Nguyễn Phú Hữu",
                "caseRevision": 1,
            },
            {
                "robotCaseCode": "RBT-261130-02",
                "soNV": "RBT-261130-02",
                "status": "da_xep_robot",
                "patientName": "nguyễn huỳnh thị phương thanh",
                "birthYear": 1966,
                "gender": "Nữ",
                "admissionId": "26090002",
                "wardRoom": "B710",
                "surgeryDate": tomorrow,
                "caseSlot": "Ca 2",
                "diagnosis": "K đại tràng phải cT3N0M0",
                "robotProcedure": "Phẫu thuật Robot cắt đại tràng phải",
                "mainSurgeonId": 2,
                "mainSurgeonName": "BSCKII. Vũ Khương An",
                "consultedByName": "TS. BSCKII. Nguyễn Phú Hữu",
                "caseRevision": 1,
            },
        ]
        synth_emr = emr_patients if emr_patients is not None else [
            {"maNhapVien": "26090001", "hoTen": "nguyễn thị phương thảo", "phong": "B708", "ngayVao": "28/11/2026"},
            {"maNhapVien": "26090002", "hoTen": "nguyễn huỳnh thị phương thanh", "phong": "B710", "ngayVao": "29/11/2026"},
        ]

        db_copy = {
            "_version": 12,
            "staff": copy.deepcopy(self.staff_list),
            "externalDoctors": [],
            "surgeries": synth_surgeries,
            "surgeriesTrash": [],
            "patients": [],
            "schedules": [],
            "tasks": [],
            "plans": [],
            "conferences": [],
            "research": [],
            "reports16h": [],
            "reports7h": [],
            "nextIds": {"surgeries": 90000, "staff": 100},
            "_revisions": {"surgeries": 1, "staff": 1},
        }
        db_raw = json.dumps(db_copy, ensure_ascii=False)
        cat_raw = json.dumps(
            {
                "catalogVersion": self.cat_data.get("catalogVersion", "2026.v1"),
                "procedures": self.cat_data.get("procedures") or [],
                "attendingColumns": (self.cat_data.get("privilegeMatrix") or {}).get("attendingColumns") or {},
                "robotCertifiedStaffIds": (self.cat_data.get("privilegeMatrix") or {}).get("robotCertifiedStaffIds") or [1],
                "overColumnPolicy": (self.cat_data.get("privilegeMatrix") or {}).get("overColumnPolicy") or {},
            },
            ensure_ascii=False,
        )
        robot_boot_raw = json.dumps(
            {
                "cases": synth_robots,
                "sandboxCases": [],
                "robotConfig": {
                    "coordinatorUsernames": ["vcnguyen", "lvhoan", "vkan"],
                    "defaultSchedulerName": "BSCKII. Võ Chí Nguyện",
                    "wardRooms": ["B705", "B706", "B707", "B708", "B709", "B710"],
                },
                "permissions": {
                    "canCreateConsult": True,
                    "canScheduleConsult": True,
                    "canDecideRobot": True,
                    "canEditSchedule": True,
                    "canManageRobot": True,
                    "canManageConfig": True,
                    "canAccessSandbox": True,
                    "canUseMockCases": True,
                },
                "todayVn": _iso_offset(0),
                "serverTime": "2026-11-30T11:00:00+07:00",
                "robotCasesRevision": 1,
                "myWorkCounts": {"totalActionable": 0},
                "notifications": [],
            },
            ensure_ascii=False,
        )

        context.add_init_script(
            f"""
            const sessionObj = {{
                staffId: 2,
                username: 'vkan',
                name: 'BSCKII. Vũ Khương An',
                role: 'Phó trưởng khoa',
                isAdmin: true,
                isSuperAdmin: true,
                isRobotCoordinator: true
            }};
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', '{self.sw_build_ver}');
            localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
            localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
            localStorage.setItem('ptdtt_data', {json.dumps(db_raw)});
            localStorage.setItem('ptdtt_theme', '{'dark' if dark else 'light'}');
            localStorage.setItem('ptdtt_auth', JSON.stringify(sessionObj));
            localStorage.setItem('ptdtt_session', JSON.stringify(sessionObj));
            sessionStorage.setItem('ptdtt_session', JSON.stringify(sessionObj));
            sessionStorage.setItem('ptdtt_token', 'test-jwt-token');
            sessionStorage.setItem('ptdtt_user', JSON.stringify(sessionObj));
            window.__EMR_MOCK = {json.dumps(synth_emr, ensure_ascii=False)};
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

        def handle_route(route):
            url = route.request.url
            if "fonts.googleapis.com" in url or "fonts.gstatic.com" in url:
                route.abort()
            else:
                route.continue_()

        page.route("**/*", handle_route)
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
                    username: 'vkan',
                    name: 'BSCKII. Vũ Khương An',
                    role: 'Phó trưởng khoa',
                    isAdmin: true,
                    isSuperAdmin: true,
                    isRobotCoordinator: true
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
                if (typeof EMR !== 'undefined') {{
                    EMR.fetchPatients = async () => window.__EMR_MOCK;
                    EMR.getData = () => ({{
                        totalAll: window.__EMR_MOCK.length,
                        totalDept: window.__EMR_MOCK.length,
                        department: window.__EMR_MOCK,
                        byRoom: {{
                            B708: [window.__EMR_MOCK[0]],
                            B710: [window.__EMR_MOCK[1]]
                        }}
                    }});
                    EMR.getStatus = () => 'ok';
                    EMR.getTimeSinceUpdate = () => 'Vừa cập nhật';
                }}
                const robotBootPayload = {json.dumps(robot_boot_raw)};
                const catPayload = {json.dumps(cat_raw)};
                const appBootPayload = {json.dumps(json.dumps({"config": {"sandboxOnlyMode": False, "rolloutAccessMode": "all_doctors"}, "privileges": {"isSuperAdmin": True}, "cases": synth_surgeries}))};
                const emrPayload = {json.dumps(json.dumps({"ok": True, "patients": synth_emr, "fetchedAt": "2026-11-30 11:00"}))};
                const origFetch = window.fetch;
                window.fetch = async (input, init) => {{
                    const url = typeof input === 'string' ? input : (input && input.url) || '';
                    const mkJson = (txt, status = 200) => new Response(txt, {{ status, headers: {{ 'Content-Type': 'application/json' }} }});
                    if (url.includes('/api/robot/bootstrap')) return mkJson(robotBootPayload);
                    if (url.includes('/api/surgery-approval/bootstrap')) return mkJson(appBootPayload);
                    if (url.includes('/api/data/catalog')) return mkJson(catPayload);
                    if (url.includes('/api/data/version')) return mkJson('{{"version":1,"revisions":{{"surgeries":1}}}}');
                    if (url.includes('/api/emr/patients')) return mkJson(emrPayload);
                    if (url.includes('/api/auth/me')) return mkJson(JSON.stringify(session));
                    if (url.includes('/api/surgeries') && init && (init.method === 'POST' || init.method === 'PATCH')) {{
                        const body = JSON.parse(init.body || '{{}}');
                        const rec = Object.assign({{ id: body.id || Date.now(), caseRevision: 1 }}, body);
                        return mkJson(JSON.stringify({{ ok: true, version: 2, revisions: {{ surgeries: 2 }}, surgery: rec }}), init.method === 'POST' ? 201 : 200);
                    }}
                    if (url.includes('/api/')) return mkJson('{{"ok":true,"version":2,"revisions":{{"surgeries":2}}}}');
                    return origFetch ? origFetch(input, init) : mkJson('{{}}');
                }};
                App.navigate('surgery');
            }}"""
        )
        page.wait_for_selector("#surgery-page", state="visible")
        return context, page

    def test_01_ime_safe_uppercase_paste_hints_and_reports_exclusion(self) -> None:
        """TC-01: IME-safe typing, NFD paste normalization, hint notes in Light/Dark, [TEST] prefix, and Reports exclusion."""
        for engine in ("chromium", "webkit"):
            for dark in (False, True):
                with self.subTest(engine=engine, dark=dark):
                    ctx, page = self._open_synthetic_page(engine, 1280, 860, dark=dark)
                    try:
                        # 1. UnifiedSurgeryForm (FEAT-337: replaces #modal old surgery form; zero [TEST] toggle)
                        page.evaluate("() => SurgeryPage.openForm(null, SurgeryPage.dateStr(SurgeryPage.getWeekDates()[1]))")
                        page.wait_for_selector('#usf-inp-name', state="visible")
                        surg_check = page.evaluate(
                            """() => {
                                const inp = document.querySelector('#usf-inp-name');
                                const hint = inp.parentElement.querySelector('.ds-help');
                                const ph1 = inp.placeholder;

                                // Simulated active IME composition must NOT mutate value mid-composition
                                inp.dispatchEvent(new CompositionEvent('compositionstart', { data: 'nguyeen' }));
                                inp.value = 'nguyeen';
                                inp.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: 'n' }));
                                const midComposingVal = inp.value;

                                // Ending composition converts to NFC UPPERCASE
                                inp.value = 'nguyễn';
                                inp.dispatchEvent(new CompositionEvent('compositionend', { data: 'nguyễn' }));
                                const postCompVal = inp.value;

                                // Typing multi-word preserves single spaces live; blur collapses excess whitespace + NFD -> NFC
                                inp.value = "  ngu\\u0079e\\u0302\\u0303n   va\\u0306n   a\\u0301  ";
                                inp.dispatchEvent(new Event('blur'));
                                const blurNfcVal = inp.value;
                                const isNfc = blurNfcVal === blurNfcVal.normalize('NFC');

                                return {
                                    hasClass: inp.classList.contains('ds-input-upper'),
                                    hintText: hint ? hint.textContent.trim() : '',
                                    hintVisible: hint ? hint.getBoundingClientRect().height > 8 : false,
                                    ph1,
                                    midComposingVal,
                                    postCompVal,
                                    blurNfcVal,
                                    isNfc,
                                    hasSandbox: !!document.getElementById('surg-is-sandbox-case'),
                                };
                            }"""
                        )
                        self.assertTrue(surg_check["hasClass"])
                        self.assertIn("Tự chuyển IN HOA tiếng Việt", surg_check["hintText"])
                        self.assertTrue(surg_check["hintVisible"])
                        self.assertEqual(surg_check["ph1"], "VD: NGUYỄN VĂN A")
                        self.assertEqual(surg_check["midComposingVal"], "nguyeen")
                        self.assertEqual(surg_check["postCompVal"], "NGUYỄN")
                        self.assertEqual(surg_check["blurNfcVal"], "NGUYỄN VĂN Á")
                        self.assertTrue(surg_check["isNfc"])
                        self.assertFalse(surg_check["hasSandbox"])

                        if engine == "chromium" and not dark:
                            ARTIFACT_SCRATCH.mkdir(parents=True, exist_ok=True)
                            page.locator("#usf-sheet").screenshot(path=str(ARTIFACT_SCRATCH / "feat254_form_light.png"))

                        # Save real record via UnifiedSurgeryForm -> verify UPPERCASE stored (zero [TEST] prefix)
                        page.evaluate(
                            """async () => {
                                UnifiedSurgeryForm.state.patientName = 'TRẦN VĂN THỬ NGHIỆM';
                                UnifiedSurgeryForm.state.birthYear = '1975';
                                UnifiedSurgeryForm.state.gender = 'Nam';
                                UnifiedSurgeryForm.state.surgeryType = 'chuongtrinh';
                                UnifiedSurgeryForm.state.approach = 'nsth';
                                UnifiedSurgeryForm.state.diagnosis = 'Trĩ hỗn hợp độ III';
                                UnifiedSurgeryForm.state.method = 'Nội soi can thiệp';
                                UnifiedSurgeryForm.state.mainSurgeonId = 2;
                                const _tk = UnifiedSurgeryForm._getDutyConflicts(UnifiedSurgeryForm.state.date).trucKhoa;
                                UnifiedSurgeryForm.state.assist1 = (UnifiedSurgeryForm._getInternalDoctors().find(d => d.id !== 2 && !_tk.has(d.id)) || {}).id || 16;
                                UnifiedSurgeryForm.state.duration = 45;
                                await UnifiedSurgeryForm.save();
                            }"""
                        )
                        page.wait_for_function(
                            "() => (Store._data.surgeries || []).some(x => (x.patientName || '').includes('THỬ NGHIỆM'))",
                            timeout=5000,
                        )
                        saved_names = page.evaluate("() => (Store._data.surgeries || []).map(x => x.patientName)")
                        self.assertIn("TRẦN VĂN THỬ NGHIỆM", saved_names)

                        # 2. Robot Create + Edit modals
                        page.evaluate("() => App.navigate('robot-schedule')")
                        page.wait_for_selector("#robot-schedule-page", state="visible")
                        page.evaluate("() => RobotSchedulePage.openCreateModal('create_consult')")
                        page.wait_for_selector("#rbt-inp-name", state="visible")
                        rbt_create = page.evaluate(
                            """() => {
                                const el = document.getElementById('rbt-inp-name');
                                const hint = el.parentElement.querySelector('.form-help-upper');
                                el.value = '  lê   minh   tâm ';
                                el.dispatchEvent(new Event('blur'));
                                return {
                                    hasClass: el.classList.contains('input-patient-name-upper'),
                                    ph: el.placeholder,
                                    hintText: hint ? hint.textContent.trim() : '',
                                    val: el.value,
                                };
                            }"""
                        )
                        self.assertTrue(rbt_create["hasClass"])
                        self.assertEqual(rbt_create["ph"], "VD: NGUYỄN VĂN A")
                        self.assertIn("Tự động viết IN HOA", rbt_create["hintText"])
                        self.assertEqual(rbt_create["val"], "LÊ MINH TÂM")

                        page.evaluate("() => { Modal.close(); RobotSchedulePage.openEditInfoModal('RBT-261130-02'); }")
                        page.wait_for_selector("#rbt-ei-name", state="visible")
                        rbt_edit = page.evaluate(
                            """() => {
                                const el = document.getElementById('rbt-ei-name');
                                const hint = el.parentElement.querySelector('.form-help-upper');
                                const initVal = el.value;
                                el.value = 'phạm   hoàng   vũ';
                                el.dispatchEvent(new Event('input', { bubbles: true }));
                                el.dispatchEvent(new Event('blur'));
                                return {
                                    initVal,
                                    afterVal: el.value,
                                    hasClass: el.classList.contains('input-patient-name-upper'),
                                    hintText: hint ? hint.textContent.trim() : '',
                                };
                            }"""
                        )
                        self.assertEqual(rbt_edit["initVal"], NAME_31)
                        self.assertEqual(rbt_edit["afterVal"], "PHẠM HOÀNG VŨ")
                        self.assertTrue(rbt_edit["hasClass"])
                        self.assertIn("Tự động viết IN HOA", rbt_edit["hintText"])

                        # 3. Reports HSCC free-text exclusion must keep mixed case
                        page.evaluate("() => { Modal.close(); App.navigate('reports'); }")
                        page.wait_for_selector("#reports-page", state="visible")
                        rpt_res = page.evaluate(
                            """() => {
                                const hscc = document.querySelector('input[name="fromHSCCDetail"]');
                                if (!hscc) return { skipped: true };
                                hscc.value = 'BN Trần Văn B phòng B708 hồi tỉnh ổn';
                                hscc.dispatchEvent(new Event('input', { bubbles: true }));
                                hscc.dispatchEvent(new Event('blur'));
                                return { skipped: false, val: hscc.value, hasUpperClass: hscc.classList.contains('input-patient-name-upper') };
                            }"""
                        )
                        if not rpt_res["skipped"]:
                            self.assertFalse(rpt_res["hasUpperClass"])
                            self.assertEqual(rpt_res["val"], "BN Trần Văn B phòng B708 hồi tỉnh ổn")
                    finally:
                        ctx.close()

    def test_02_backend_zero_bypass_surgeries_and_robot(self) -> None:
        """TC-02: Direct API writes with lowercase NFD patient names are normalized to Unicode NFC UPPERCASE."""
        client, tok, db_path, _ = self._new_flask_env()
        hdrs = {"Authorization": f"Bearer {tok}", "X-Client-Build": self.sw_build_ver}

        # 1. PUT /api/data/surgeries (real + sandbox)
        r_put = client.put(
            "/api/data/surgeries",
            headers=hdrs,
            json={
                "items": [
                    {
                        "id": 2001,
                        "patientName": "  ngu\u0079e\u0302\u0303n   va\u0306n   bi\u0300nh ",
                        "birthYear": 1970,
                        "admissionId": "26110001",
                        "date": _iso_offset(2),
                        "surgeryType": "chuongtrinh",
                        "approachType": "mo",
                        "diagnosis": "Trĩ độ III",
                        "method": "Cắt trĩ",
                        "duration": 45,
                        "mainSurgeon": 2,
                    },
                    {
                        "id": 2002,
                        "isTestSandboxCase": True,
                        "patientName": "lê  thị   thử  nghiệm",
                        "birthYear": 1980,
                        "admissionId": "26110002",
                        "date": _iso_offset(2),
                        "surgeryType": "chuongtrinh",
                        "approachType": "mo",
                        "diagnosis": "Rò hậu môn",
                        "method": "Cắt đường rò",
                        "duration": 40,
                        "mainSurgeon": 2,
                    },
                ],
                "baseRevision": 1,
            },
        )
        self.assertEqual(r_put.status_code, 200, r_put.get_data(as_text=True))

        # 2. POST /api/robot/cases + PATCH /api/robot/cases/<code> edit_info
        r_rbt = client.post(
            "/api/robot/cases",
            headers=hdrs,
            json={
                "action": "create_consult",
                "patientName": "  pha\u0323m   thi\u0323   hoa\u0300i ",
                "birthYear": 1968,
                "gender": "Nữ",
                "wardRoom": "B708",
                "admissionSource": "cap_cuu",
                "labsReadyConfirmed": True,
                "diagnosis": "K trực tràng",
            },
        )
        self.assertEqual(r_rbt.status_code, 201, r_rbt.get_data(as_text=True))
        code = r_rbt.get_json()["case"]["robotCaseCode"]
        self.assertEqual(r_rbt.get_json()["case"]["patientName"], "PHẠM THỊ HOÀI")

        r_ed = client.patch(
            f"/api/robot/cases/{code}",
            headers=hdrs,
            json={"action": "edit_info", "expectedRevision": 1, "patientName": "  phạm  thị   hoài   anh "},
        )
        self.assertEqual(r_ed.status_code, 200, r_ed.get_data(as_text=True))
        self.assertEqual(r_ed.get_json()["case"]["patientName"], "PHẠM THỊ HOÀI ANH")

        db_after = json.loads(db_path.read_text(encoding="utf-8"))
        names_surg = {s["id"]: s["patientName"] for s in db_after["surgeries"]}
        self.assertEqual(names_surg[2001], "NGUYỄN VĂN BÌNH")
        self.assertEqual(names_surg[2002], "[TEST] LÊ THỊ THỬ NGHIỆM")

    def test_03_migration_script_backup_idempotency_and_approval_preservation(self) -> None:
        """TC-03: Migration script dry-run, apply with backup + SHA-256, idempotency, and approval preservation."""
        with tempfile.TemporaryDirectory(prefix="ptdtt_mig_test_") as td:
            td_path = pathlib.Path(td)
            db_path = td_path / "db.json"
            bak_dir = td_path / "backups"
            sample_db = {
                "_version": 12,
                "_lastApprovalJournalHash": "abc123genesis",
                "_lastAttributionJournalHash": "def456genesis",
                "_revisions": {"surgeries": 10, "surgeriesTrash": 2, "robotCases": 5},
                "surgeries": [
                    {
                        "id": 1,
                        "episodeId": "ep-111",
                        "patientName": "  nguyễn  văn  an ",
                        "approval": {"status": "approved", "approvedAt": "2026-11-29T10:00:00+07:00"},
                    },
                    {"id": 2, "patientName": "NGUYỄN VĂN ĐÃ HOA"},
                ],
                "surgeriesTrash": [{"id": 3, "patientName": "trần thị thu"}],
                "surgeriesArchivedInactive": [],
                "robotCases": [{"robotCaseCode": "RBT-1", "patientName": "lê  hoàng  nam", "caseRevision": 3}],
                "robotCasesSandbox": [{"robotCaseCode": "SBX-1", "patientName": "[test] phạm văn test"}],
            }
            orig_bytes = json.dumps(sample_db, ensure_ascii=False, indent=2).encode("utf-8")
            db_path.write_bytes(orig_bytes)

            dry = self.mig.run_migration(db_path, bak_dir, apply=False)
            self.assertEqual(dry["total_changed"], 4)
            self.assertEqual(db_path.read_bytes(), orig_bytes)
            self.assertIsNone(dry["backup_path"])

            applied = self.mig.run_migration(db_path, bak_dir, apply=True)
            self.assertEqual(applied["total_changed"], 4)
            self.assertEqual(applied["approved_before"], 1)
            self.assertEqual(applied["approved_after"], 1)
            self.assertTrue(applied["journal_hashes_preserved"])
            self.assertTrue(pathlib.Path(applied["backup_path"]).is_file())
            self.assertTrue(pathlib.Path(applied["backup_path"] + ".sha256").is_file())

            migrated = json.loads(db_path.read_text(encoding="utf-8"))
            self.assertEqual(migrated["surgeries"][0]["patientName"], "NGUYỄN VĂN AN")
            self.assertEqual(migrated["surgeries"][0]["episodeId"], "ep-111")
            self.assertEqual(migrated["surgeries"][0]["approval"]["status"], "approved")
            self.assertEqual(migrated["surgeriesTrash"][0]["patientName"], "TRẦN THỊ THU")
            self.assertEqual(migrated["robotCases"][0]["patientName"], "LÊ HOÀNG NAM")
            self.assertEqual(migrated["robotCasesSandbox"][0]["patientName"], "[TEST] PHẠM VĂN TEST")
            self.assertEqual(migrated["_revisions"]["surgeries"], 11)

            dry2 = self.mig.run_migration(db_path, bak_dir, apply=False)
            self.assertEqual(dry2["total_changed"], 0)

    def test_04_anti_wrap_geometry_web_jpeg_a5_and_excel(self) -> None:
        """TC-04: Measure line count & overflow across Web (Mobile/Desktop), JPEG export, A5 P.CTXH print, and Excel."""
        measure_js = """
        (el) => {
            if (!el) return null;
            const range = document.createRange();
            let targetNode = el;
            const strong = el.querySelector('strong');
            if (strong && strong.firstChild) targetNode = strong;
            range.selectNodeContents(targetNode);
            const rects = Array.from(range.getClientRects()).filter(r => r.width > 0.5 && r.height > 0.5);
            const lines = [];
            rects.forEach(r => {
                if (!lines.some(y => Math.abs(y - r.top) < 3.0)) lines.push(r.top);
            });
            const cs = getComputedStyle(targetNode);
            return {
                text: targetNode.textContent.trim(),
                lineCount: lines.length || 1,
                scrollWidth: el.scrollWidth,
                clientWidth: el.clientWidth,
                textOverflow: cs.textOverflow,
                wordBreak: cs.wordBreak,
            };
        }
        """
        for engine in ("chromium", "webkit"):
            with self.subTest(engine=engine):
                # A. Mobile 360x800 Web Views (Weekly Surgery + Robot + Patients)
                ctx_m, page_m = self._open_synthetic_page(engine, 360, 800, dark=False)
                try:
                    mob_surg = page_m.evaluate(
                        f"""() => {{
                            const measure = {measure_js};
                            const cards = Array.from(document.querySelectorAll('.surg-mc-patient'));
                            const c22 = cards.find(el => el.textContent.includes('{NAME_22}'));
                            const c31 = cards.find(el => el.textContent.includes('{NAME_31}'));
                            return {{
                                docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                                m22: measure(c22),
                                m31: measure(c31),
                            }};
                        }}"""
                    )
                    self.assertFalse(mob_surg["docOverflow"], f"Mobile 360 horizontal overflow on {engine}")
                    self.assertIsNotNone(mob_surg["m22"])
                    self.assertIsNotNone(mob_surg["m31"])
                    self.assertLessEqual(mob_surg["m22"]["lineCount"], 2)
                    self.assertLessEqual(mob_surg["m31"]["lineCount"], 2)
                    self.assertNotEqual(mob_surg["m31"]["textOverflow"], "ellipsis")

                    # Robot Mobile Cards (switch to 'week' subtab where da_xep_robot cases render)
                    page_m.evaluate("() => App.navigate('robot-schedule')")
                    page_m.wait_for_selector("#robot-schedule-page", state="visible")
                    page_m.click('[data-rbt-subtab="week"]')
                    page_m.wait_for_function(
                        "() => Array.from(document.querySelectorAll('.rbt-case-name')).some(el => el.offsetParent !== null)"
                    )
                    mob_rbt = page_m.evaluate(
                        f"""() => {{
                            const measure = {measure_js};
                            const names = Array.from(document.querySelectorAll('.rbt-case-name')).filter(el => el.offsetParent !== null);
                            const r22 = names.find(el => el.textContent.includes('{NAME_22}'));
                            const r31 = names.find(el => el.textContent.includes('{NAME_31}'));
                            return {{
                                docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                                r22: measure(r22),
                                r31: measure(r31),
                            }};
                        }}"""
                    )
                    self.assertFalse(mob_rbt["docOverflow"])
                    self.assertIsNotNone(mob_rbt["r22"])
                    self.assertIsNotNone(mob_rbt["r31"])
                    self.assertLessEqual(mob_rbt["r31"]["lineCount"], 2)

                    # EMR Patients helper rendering (patients tab is archived from direct nav)
                    pat_html = page_m.evaluate("async () => { await App._loadScriptOnce('js/patients.js'); return PatientsPage.render(); }")
                    self.assertIn(NAME_22, pat_html)
                    self.assertIn(NAME_31, pat_html)
                    self.assertIn("patients-th-name", pat_html)
                    self.assertIn("patients-td-name", pat_html)
                finally:
                    ctx_m.close()

                # B. Desktop 1440x900 (Weekly Grid, JPEG Export 9/10 cols, A5 Print Single/Table, Excel cols)
                ctx_d, page_d = self._open_synthetic_page(engine, 1440, 900, dark=False)
                try:
                    # 1. JPEG Export DOM geometry (intercept html2canvas before cleanup)
                    jpeg_metrics = page_d.evaluate(
                        f"""async () => {{
                            const measure = {measure_js};
                            let captured9 = null;
                            let captured10 = null;
                            Utils.loadScript = () => Promise.resolve();
                            window.html2canvas = async (el) => {{
                                const rows = Array.from(el.querySelectorAll('tbody tr strong'));
                                const s22 = rows.find(x => x.textContent.trim() === '{NAME_22}');
                                const s31 = rows.find(x => x.textContent.trim() === '{NAME_31}');
                                const td22 = s22 ? s22.closest('td') : null;
                                const td31 = s31 ? s31.closest('td') : null;
                                const snap = {{
                                    targetWidth: el.getBoundingClientRect().width,
                                    scrollWidth: el.scrollWidth,
                                    clientWidth: el.clientWidth,
                                    m22: measure(td22),
                                    m31: measure(td31),
                                }};
                                if (!captured10) captured10 = snap;
                                else captured9 = snap;
                                const cv = document.createElement('canvas');
                                cv.width = 10; cv.height = 10;
                                return cv;
                            }};
                            const tom = new Date();
                            // Run with approval shown (10 cols)
                            await SurgeryPage._exportImageForDate(tom);
                            // Run with approval hidden (9 cols)
                            const origVis = SurgeryApprovalPage.isFeatureVisibleForCurrentUser;
                            SurgeryApprovalPage.isFeatureVisibleForCurrentUser = () => false;
                            await SurgeryPage._exportImageForDate(tom);
                            SurgeryApprovalPage.isFeatureVisibleForCurrentUser = origVis;
                            return {{ captured10, captured9 }};
                        }}"""
                    )
                    for key in ("captured10", "captured9"):
                        snap = jpeg_metrics[key]
                        self.assertIsNotNone(snap, f"Missing JPEG snapshot {key}")
                        self.assertLessEqual(snap["scrollWidth"], snap["clientWidth"] + 1)
                        self.assertEqual(snap["m22"]["lineCount"], 1, f"{key} 22-char wrapped: {snap['m22']}")
                        self.assertLessEqual(snap["m31"]["lineCount"], 2, f"{key} 31-char > 2 lines: {snap['m31']}")

                    if engine == "chromium":
                        # Render #surgery-export-target into visible test host temporarily to capture PNG
                        page_d.evaluate(
                            """async () => {
                                Utils.loadScript = () => Promise.resolve();
                                window.html2canvas = async (el) => {
                                    const clone = el.cloneNode(true);
                                    clone.id = 'feat254-visual-jpeg';
                                    clone.style.position = 'fixed';
                                    clone.style.left = '0';
                                    clone.style.top = '0';
                                    clone.style.zIndex = '99999';
                                    document.body.appendChild(clone);
                                    const cv = document.createElement('canvas'); cv.width = 10; cv.height = 10; return cv;
                                };
                                const tom = new Date();
                                await SurgeryPage._exportImageForDate(tom);
                            }"""
                        )
                        ARTIFACT_SCRATCH.mkdir(parents=True, exist_ok=True)
                        page_d.locator("#feat254-visual-jpeg").screenshot(path=str(ARTIFACT_SCRATCH / "feat254_jpeg_export.png"))
                        page_d.evaluate("() => document.getElementById('feat254-visual-jpeg')?.remove()")

                    # 2. Phiếu in P.CTXH A5 (128mm ~ 483px width): Single & Week table
                    page_d.evaluate("() => App.navigate('robot-schedule')")
                    page_d.wait_for_selector("#robot-schedule-page", state="visible")
                    a5_metrics = page_d.evaluate(
                        f"""() => {{
                            const measure = {measure_js};
                            RobotSchedulePage.openPrintPctxhModal('RBT-261130-02');
                            const host = document.getElementById('rbt-print-preview-host');
                            host.style.width = '483px';
                            host.style.maxWidth = '483px';
                            const singleSheet = host.querySelector('.rbt-a5-sheet');
                            const singleRow = host.querySelector('.rbt-a5-ref-patient-row');
                            const singleRes = {{
                                overflow: singleSheet.scrollWidth > singleSheet.clientWidth,
                                nameM: measure(singleRow),
                            }};

                            // Switch to week multi-case table
                            const scopeSel = document.getElementById('rbt-inp-print-scope');
                            scopeSel.value = 'week';
                            RobotSchedulePage._syncPrintPreviewFromModal();
                            const tableSheet = host.querySelector('.rbt-a5-sheet');
                            const cells = Array.from(host.querySelectorAll('.rbt-a5-col-patient'));
                            const c22 = cells.find(x => x.textContent.includes('{NAME_22}'));
                            const c31 = cells.find(x => x.textContent.includes('{NAME_31}'));
                            return {{
                                singleRes,
                                tableOverflow: tableSheet.scrollWidth > tableSheet.clientWidth,
                                t22: measure(c22),
                                t31: measure(c31),
                            }};
                        }}"""
                    )
                    self.assertFalse(a5_metrics["singleRes"]["overflow"], "A5 Single sheet overflowed 483px")
                    self.assertFalse(a5_metrics["tableOverflow"], "A5 Table sheet overflowed 483px")
                    self.assertLessEqual(a5_metrics["t22"]["lineCount"], 2, f"A5 22-char wrapped too much: {a5_metrics['t22']}")
                    self.assertLessEqual(a5_metrics["t31"]["lineCount"], 2, f"A5 31-char > 2 lines: {a5_metrics['t31']}")

                    if engine == "chromium":
                        page_d.locator("#rbt-print-preview-host .rbt-a5-sheet").screenshot(
                            path=str(ARTIFACT_SCRATCH / "feat254_a5_print.png")
                        )

                    # 3. Excel Export columns & values verification
                    page_d.evaluate("() => { Modal.close(); App.navigate('surgery-stats'); }")
                    page_d.wait_for_selector("#surgery-stats-page", state="visible")
                    excel_res = page_d.evaluate(
                        """() => {
                            let capturedSheet2 = null;
                            let capturedRows = null;
                            window.XLSX = {
                                utils: {
                                    book_new: () => ({ Sheets: {}, SheetNames: [] }),
                                    aoa_to_sheet: (aoa) => ({ _aoa: aoa }),
                                    book_append_sheet: (wb, ws, name) => {
                                        wb.Sheets[name] = ws;
                                        wb.SheetNames.push(name);
                                        if (name === 'Chi tiet') {
                                            capturedSheet2 = ws;
                                            capturedRows = ws._aoa;
                                        }
                                    },
                                },
                                write: () => new ArrayBuffer(8),
                            };
                            SurgeryStatsPage._doExportExcel();
                            return {
                                cols: capturedSheet2 ? capturedSheet2['!cols'] : null,
                                names: capturedRows ? capturedRows.slice(1).map(r => r[2]) : [],
                            };
                        }"""
                    )
                    self.assertIsNotNone(excel_res["cols"])
                    self.assertEqual(excel_res["cols"][2]["wch"], 30)
                    self.assertIn(NAME_22, excel_res["names"])
                    self.assertIn(NAME_31, excel_res["names"])
                finally:
                    ctx_d.close()


if __name__ == "__main__":
    unittest.main()
