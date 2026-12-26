#!/usr/bin/env python3
"""
Automated Playwright + API + Migration tests for FEAT-255:
Annual Surgical Privilege Columns (116/TB-KHTH & QD 1073), Red `!` Over-Column
Warning Badge + Legend (hidden on JPEG), and Detail Modal Classification/Column.
Runs on Chromium & WebKit (Light & Dark #0C1022). Zero PHI (synthetic test names only).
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


def _iso_offset(days_delta: int) -> str:
    return (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=days_delta)).isoformat()


def _base_staff_list() -> list[dict]:
    db_file = REPO_ROOT / "data" / "db.json"
    if db_file.is_file():
        d = json.loads(db_file.read_text(encoding="utf-8"))
        if isinstance(d.get("staff"), list) and d["staff"]:
            return copy.deepcopy(d["staff"])
    return [
        {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII.", "role": "BS Trưởng khoa", "color": "#1D2357", "status": "active"},
        {"id": 2, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "color": "#1878B4", "status": "active"},
        {"id": 4, "name": "Vũ Ngọc Anh Tuấn", "title": "BSCKII.", "role": "Bác sĩ chính", "color": "#0EA5E9", "status": "active"},
        {"id": 5, "name": "Bùi Hồng Minh Hậu", "title": "BSCKII.", "role": "Bác sĩ chính", "positionNote": "Phó Trưởng phòng Điều hành (P.KHTH)", "color": "#0284C7", "status": "active"},
        {"id": 6, "name": "Võ Chí Nguyện", "title": "BSCKII.", "role": "Bác sĩ chính", "color": "#0369A1", "status": "active"},
        {"id": 7, "name": "Phạm Vĩnh Phú", "title": "ThS. BSCKI", "role": "Bác sĩ chính", "color": "#0D9488", "status": "active"},
        {"id": 8, "name": "Giao Hữu Trường Quy", "title": "ThS. BSCKI", "role": "Bác sĩ chính", "color": "#0F766E", "status": "active"},
        {"id": 9, "name": "Trịnh Hoàng Minh Đức", "title": "ThS. BSCKI", "role": "Bác sĩ chính", "color": "#115E59", "status": "active"},
        {"id": 10, "name": "Lê Văn Hoan", "title": "BSCKI.", "role": "Bác sĩ chính", "color": "#64748B", "status": "active"},
        {"id": 11, "name": "Trần Như Đức", "title": "BSCKI.", "role": "Bác sĩ chính", "color": "#475569", "status": "active"},
        {"id": 12, "name": "Phạm Thị Tuyết Minh", "title": "BSCKI.", "role": "Bác sĩ chính", "color": "#334155", "status": "active"},
        {"id": 20, "name": "Điều Dưỡng Mẫu", "title": "CN. ĐD", "role": "Điều dưỡng", "color": "#94A3B8", "status": "active"},
    ]


class TestFeat255SurgicalColumnsAndWarning(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat255_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat255-unit-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in sys.modules:
            cls.sf = importlib.reload(sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")

        mig_spec = importlib.util.spec_from_file_location(
            "migrate_staff_columns_2026",
            str(REPO_ROOT / "scripts" / "migrate_staff_columns_2026.py"),
        )
        mig_mod = importlib.util.module_from_spec(mig_spec)
        mig_spec.loader.exec_module(mig_mod)
        cls.mig = mig_mod

        cls.staff_list = _base_staff_list()
        cls.cat_data = cls.eng.load_procedure_catalog(REPO_ROOT / "data", REPO_ROOT)
        cls.pw_hash = cls.sf._hash_password("Feat255Test!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2611301145"

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }
        ARTIFACT_SCRATCH.mkdir(parents=True, exist_ok=True)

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
        # Seed pre-migration staff records for idempotency check
        pre_staff = copy.deepcopy(self.staff_list)
        for s in pre_staff:
            if s.get("id") in (7, 8, 9):
                s["title"] = "BSCKI"
            if s.get("id") == 5:
                s.pop("positionNote", None)

        cfg = copy.deepcopy(self.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["rolloutAccessMode"] = "superadmin_only"
        db_payload = {
            "_version": 12,
            "staff": pre_staff,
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
                "role": "BS Phó trưởng khoa",
                "staffId": 2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "isRobotCoordinator": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "lvhoan": {
                "passwordHash": self.pw_hash,
                "name": "Lê Văn Hoan",
                "title": "BSCKI.",
                "role": "Bác sĩ chính",
                "staffId": 10,
                "isAdmin": False,
                "isSuperAdmin": False,
                "isRobotCoordinator": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
        }
        (data_dir / "auth.json").write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

        self.sf.DATA_DIR = str(data_dir)
        self.sf.BASE_DIR = str(case_dir)
        self.sf.DATA_FILE = str(db_path)
        self.sf.AUTH_FILE = str(data_dir / "auth.json")
        self.sf.LOG_DIR = str(log_dir)
        client = self.sf.app.test_client()
        tok_admin = self.sf._create_jwt("vkan", users["vkan"])
        tok_doc = self.sf._create_jwt("lvhoan", users["lvhoan"])
        return client, tok_admin, tok_doc, db_path, backup_dir

    def _build_synthetic_surgeries(self) -> list[dict]:
        base_day = _iso_offset(0)
        return [
            {
                "id": 95001,
                "patientName": "NGUYỄN VĂN VƯỢT CỘT",
                "birthYear": 1972,
                "admissionId": "26095001",
                "date": base_day,
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "diagnosis": "K đại tràng Sigma cT3N0M0",
                "method": "Phẫu thuật cắt đại tràng chậu hông",
                "procedureClass": "PT-I",
                "duration": 140,
                "mainSurgeon": 10,  # Cột III -> Over-column!
            },
            {
                "id": 95002,
                "patientName": "TRẦN THỊ BÁN KHẨN VƯỢT",
                "birthYear": 1968,
                "admissionId": "26095002",
                "date": base_day,
                "surgeryType": "bankhan",
                "approachType": "noisoi",
                "diagnosis": "Tắc ruột do u đại tràng trái",
                "method": "Phẫu thuật nội soi cắt đại tràng trái",
                "procedureClass": "PT-I",
                "duration": 150,
                "mainSurgeon": 10,  # Bán khẩn Cột III -> Over-column!
            },
            {
                "id": 95003,
                "patientName": "LÊ MINH ROBOT THIẾU CHỨNG CHỈ",
                "birthYear": 1965,
                "admissionId": "26095003",
                "date": base_day,
                "surgeryType": "robot",
                "approachType": "robot",
                "diagnosis": "K trực tràng giữa cT3N1M0",
                "method": "Phẫu thuật Robot cắt trước thấp (LAR)",
                "procedureClass": "PT-ĐB",
                "duration": 210,
                "mainSurgeon": 2,  # Cột ĐB without Robot cert -> Over-column!
            },
            {
                "id": 95004,
                "patientName": "PHẠM HOÀNG ĐÚNG CỘT",
                "birthYear": 1975,
                "admissionId": "26095004",
                "date": base_day,
                "surgeryType": "chuongtrinh",
                "approachType": "noisoi",
                "diagnosis": "Polyp nghịch sản nặng đại tràng Sigma",
                "method": "Phẫu thuật nội soi cắt đoạn đại tràng Sigma",
                "procedureClass": "PT-I",
                "duration": 120,
                "mainSurgeon": 6,  # Cột I -> Within column!
            },
            {
                "id": 95005,
                "patientName": "VŨ VĂN MIỄN NSTH",
                "birthYear": 1982,
                "admissionId": "26095005",
                "date": base_day,
                "surgeryType": "yeucau",
                "approachType": "nsth",
                "diagnosis": "Trĩ nội độ III xuất huyết",
                "method": "Phẫu thuật Longo cắt trĩ vòng",
                "procedureClass": "PT-II",
                "duration": 45,
                "mainSurgeon": 10,  # NSTH exempt!
            },
            {
                "id": 95006,
                "patientName": "HOÀNG THỊ TỰ DO NGOÀI DM",
                "birthYear": 1986,
                "admissionId": "26095006",
                "date": base_day,
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "diagnosis": "Rò hậu môn phức tạp tái phát",
                "method": "Thủ thuật tự do chưa phân loại mẫu thử",
                "duration": 50,
                "mainSurgeon": 10,  # Unclassified free-text exempt!
            },
        ]

    def _open_page(
        self,
        browser_name: str,
        width: int,
        height: int,
        *,
        dark: bool = False,
        is_admin: bool = True,
        surgeries: list[dict] | None = None,
    ):
        browser = self.browsers[browser_name]
        context = browser.new_context(viewport={"width": width, "height": height})
        synth_surgeries = surgeries if surgeries is not None else self._build_synthetic_surgeries()
        schedules_2026 = copy.deepcopy(self.eng.DEFAULT_SURGICAL_COLUMN_SCHEDULE_2026)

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
            "nextIds": {"surgeries": 99000, "staff": 100},
            "_revisions": {"surgeries": 1, "staff": 1},
        }
        db_raw = json.dumps(db_copy, ensure_ascii=False)
        catalog_payload = {
            "catalogVersion": self.cat_data.get("catalogVersion", "2026.v1"),
            "procedures": self.cat_data.get("procedures") or [],
            "attendingColumns": (self.cat_data.get("privilegeMatrix") or {}).get("attendingColumns") or {},
            "robotCertifiedStaffIds": (self.cat_data.get("privilegeMatrix") or {}).get("robotCertifiedStaffIds") or [1],
            "overColumnPolicy": (self.cat_data.get("privilegeMatrix") or {}).get("overColumnPolicy") or {},
            "surgicalColumnSchedules": {"2026": schedules_2026},
            "latestColumnYear": 2026,
        }
        schedules_api_payload = {
            "schedules": {"2026": schedules_2026},
            "years": [2026],
            "latestYear": 2026,
        }

        if is_admin:
            session_obj = {
                "staffId": 2,
                "username": "vkan",
                "name": "BSCKII. Vũ Khương An",
                "role": "BS Phó trưởng khoa",
                "isAdmin": True,
                "isSuperAdmin": True,
                "isRobotCoordinator": True,
            }
        else:
            session_obj = {
                "staffId": 10,
                "username": "lvhoan",
                "name": "BSCKI. Lê Văn Hoan",
                "role": "Bác sĩ chính",
                "isAdmin": False,
                "isSuperAdmin": False,
                "isRobotCoordinator": False,
            }

        context.add_init_script(
            f"""
            window.__ptdttTestSchedules = {json.dumps(schedules_api_payload, ensure_ascii=False)};
            window.__ptdttSavedColumnPuts = [];
            const origFetch = window.fetch ? window.fetch.bind(window) : null;
            window.fetch = async (url, opts) => {{
                const u = String(url || '');
                if (u.includes('/api/surgery/procedure-catalog')) {{
                    return new Response(JSON.stringify({json.dumps(catalog_payload, ensure_ascii=False)}), {{
                        status: 200,
                        headers: {{ 'Content-Type': 'application/json' }}
                    }});
                }}
                if (u.match(/\\/api\\/staff\\/surgical-columns\\/(\\d{{4}})$/)) {{
                    const m = u.match(/\\/api\\/staff\\/surgical-columns\\/(\\d{{4}})$/);
                    const yr = m[1];
                    const body = opts && opts.body ? JSON.parse(opts.body) : {{}};
                    window.__ptdttSavedColumnPuts.push({{ year: yr, body }});
                    window.__ptdttTestSchedules.schedules[yr] = Object.assign({{ year: Number(yr) }}, body);
                    window.__ptdttTestSchedules.years = Object.keys(window.__ptdttTestSchedules.schedules).map(Number).sort((a,b) => b-a);
                    window.__ptdttTestSchedules.latestYear = window.__ptdttTestSchedules.years[0];
                    return new Response(JSON.stringify({{
                        ok: true,
                        year: Number(yr),
                        schedule: window.__ptdttTestSchedules.schedules[yr],
                        schedules: window.__ptdttTestSchedules.schedules,
                        years: window.__ptdttTestSchedules.years,
                        latestYear: window.__ptdttTestSchedules.latestYear
                    }}), {{ status: 200, headers: {{ 'Content-Type': 'application/json' }} }});
                }}
                if (u.includes('/api/staff/surgical-columns')) {{
                    return new Response(JSON.stringify(window.__ptdttTestSchedules), {{
                        status: 200,
                        headers: {{ 'Content-Type': 'application/json' }}
                    }});
                }}
                if (origFetch) return origFetch(url, opts);
                return new Response('{{}}', {{ status: 200, headers: {{ 'Content-Type': 'application/json' }} }});
            }};
            const sessionObj = {json.dumps(session_obj, ensure_ascii=False)};
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', '{self.sw_build_ver}');
            localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
            localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
            localStorage.setItem('ptdtt_data', {json.dumps(db_raw)});
            localStorage.setItem('ptdtt_theme', '{'dark' if dark else 'light'}');
            localStorage.setItem('ptdtt_auth', JSON.stringify(session_obj));
            localStorage.setItem('ptdtt_session', JSON.stringify(session_obj));
            sessionStorage.setItem('ptdtt_session', JSON.stringify(session_obj));
            sessionStorage.setItem('ptdtt_token', 'test-jwt-token');
            sessionStorage.setItem('ptdtt_user', JSON.stringify(session_obj));
            if ({'true' if dark else 'false'}) {{
                document.documentElement.setAttribute('data-theme', 'dark');
            }} else {{
                document.documentElement.removeAttribute('data-theme');
            }}
            """
        )

        page = context.new_page()
        page.route(
            "**/*",
            lambda route: route.abort()
            if ("fonts.googleapis.com" in route.request.url or "fonts.gstatic.com" in route.request.url)
            else route.continue_(),
        )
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
                const session = {json.dumps(session_obj, ensure_ascii=False)};
                if (typeof Auth !== 'undefined') {{
                    Auth.getSession = () => session;
                    Auth.isLoggedIn = () => true;
                    Auth.canEdit = () => Boolean(session.isAdmin);
                    Auth.isAdmin = () => Boolean(session.isAdmin);
                    Auth.isSuperAdmin = () => Boolean(session.isSuperAdmin);
                    Auth.getRole = () => session.role;
                }}
                if (typeof Store !== 'undefined' && Store.init) {{
                    Store.init();
                    Store._data = Object.assign(Store._data || {{}}, JSON.parse({json.dumps(db_raw)}));
                }}
                if (typeof SurgeryPage !== 'undefined') {{
                    SurgeryPage._procedureCatalogCache = {json.dumps(catalog_payload, ensure_ascii=False)};
                }}
                if (typeof StaffPage !== 'undefined') {{
                    StaffPage._columnSchedules = {json.dumps({"2026": schedules_2026}, ensure_ascii=False)};
                    StaffPage._columnSchedulesLoaded = true;
                }}
            }}"""
        )
        return context, page

    def test_backend_surgical_columns_api_rbac_and_migration(self) -> None:
        client, tok_admin, tok_doc, db_path, backup_dir = self._new_flask_env()

        # 1. Idempotent 2026 migration check
        r1 = self.mig.run_migration(db_path, backup_dir, apply=False)
        self.assertGreater(r1["total_changed"], 0)
        r2 = self.mig.run_migration(db_path, backup_dir, apply=True)
        self.assertEqual(r2["staff_changed"], 4)
        self.assertEqual(r2["schedule_changed"], 1)
        r3 = self.mig.run_migration(db_path, backup_dir, apply=False)
        self.assertEqual(r3["total_changed"], 0)

        migrated = json.loads(db_path.read_text(encoding="utf-8"))
        by_id = {s["id"]: s for s in migrated["staff"]}
        self.assertEqual(by_id[7]["title"], "ThS. BSCKI")
        self.assertEqual(by_id[8]["title"], "ThS. BSCKI")
        self.assertEqual(by_id[9]["title"], "ThS. BSCKI")
        self.assertEqual(by_id[5]["positionNote"], "Phó Trưởng phòng Điều hành (P.KHTH)")
        self.assertEqual(migrated["surgicalColumnSchedules"]["2026"]["noticeRef"], "116/TB-KHTH")

        # 2. GET endpoints
        g_cols = client.get("/api/staff/surgical-columns", headers={"Authorization": f"Bearer {tok_doc}"})
        self.assertEqual(g_cols.status_code, 200)
        cols_json = g_cols.get_json()
        self.assertIn("2026", cols_json["schedules"])
        self.assertEqual(cols_json["latestYear"], 2026)

        g_cat = client.get("/api/surgery/procedure-catalog", headers={"Authorization": f"Bearer {tok_doc}"})
        self.assertEqual(g_cat.status_code, 200)
        cat_json = g_cat.get_json()
        self.assertIn("2026", cat_json["surgicalColumnSchedules"])

        # 3. RBAC check: regular doctor blocked (403) on PUT
        payload_2027 = {
            "noticeRef": "120/TB-KHTH",
            "noticeDate": "2027-01-05",
            "regulationRef": "QĐ 1073/QĐ-BVBD (09/06/2025)",
            "columns": {
                **copy.deepcopy(self.eng.DEFAULT_SURGICAL_COLUMN_SCHEDULE_2026["columns"]),
                "10": {"open": "I", "lap": "I", "robot": False},
            },
        }
        p_forbidden = client.put(
            "/api/staff/surgical-columns/2027",
            headers={"Authorization": f"Bearer {tok_doc}"},
            json=payload_2027,
        )
        self.assertEqual(p_forbidden.status_code, 403)

        p_ok = client.put(
            "/api/staff/surgical-columns/2027",
            headers={"Authorization": f"Bearer {tok_admin}"},
            json=payload_2027,
        )
        self.assertEqual(p_ok.status_code, 200)
        ok_json = p_ok.get_json()
        self.assertTrue(ok_json["ok"])
        self.assertEqual(ok_json["latestYear"], 2027)

        # 4. Year-specific compliance evaluation (2025 exempt, 2026 over, 2027 ok)
        db_after = json.loads(db_path.read_text(encoding="utf-8"))
        res_2025 = self.eng.resolve_surgical_columns_for_year(db_after, self.cat_data, 2025)
        self.assertFalse(res_2025["applicable"])
        comp_2026 = self.eng.evaluate_column_compliance(
            self.cat_data,
            db_after,
            main_surgeon_id=10,
            approach_type="mo",
            surgery_date="2026-11-01",
            confirmed_class="PT-I",
        )
        self.assertEqual(comp_2026["systemCheck"], "over_column")
        comp_2027 = self.eng.evaluate_column_compliance(
            self.cat_data,
            db_after,
            main_surgeon_id=10,
            approach_type="mo",
            surgery_date="2027-02-01",
            confirmed_class="PT-I",
        )
        self.assertEqual(comp_2027["systemCheck"], "within_column")

    def test_ui_staff_columns_overcolumn_badges_and_detail_modal(self) -> None:
        for browser_name in ("chromium", "webkit"):
            for dark in (False, True):
                ctx, page = self._open_page(browser_name, 1440, 900, dark=dark, is_admin=True)
                try:
                    # TC-01: Tab Nhân sự desktop columns + positionNote + titles
                    page.evaluate("() => App.navigate('staff')")
                    page.wait_for_selector("table.staff-table th.th-surgical-col")

                    headers = page.eval_on_selector_all(
                        "table.staff-table thead th",
                        "els => els.map(e => e.textContent.trim())",
                    )
                    role_idx = headers.index("Vai trò")
                    self.assertEqual(headers[role_idx + 1], "Xếp cột PT (2026)")

                    rows_text = page.eval_on_selector_all(
                        "table.staff-table tbody tr",
                        "rows => rows.map(r => r.textContent)",
                    )
                    joined_staff = "\n".join(rows_text)
                    self.assertIn("Nguyễn Phú Hữu", joined_staff)
                    self.assertIn("Cột ĐB", joined_staff)
                    self.assertIn("🤖", joined_staff)
                    self.assertIn("Phó Trưởng phòng Điều hành (P.KHTH)", joined_staff)
                    self.assertIn("ThS. BSCKI", joined_staff)
                    self.assertIn("Võ Chí Nguyện", joined_staff)
                    self.assertIn("Cột I", joined_staff)
                    self.assertIn("Cột II", joined_staff)
                    self.assertIn("Cột III", joined_staff)

                    # Verify Excel header ordering includes Xếp cột PT right after Vai trò
                    excel_check = page.evaluate(
                        """() => {
                            let capturedAoa = null;
                            window.XLSX = {
                                utils: {
                                    book_new: () => ({}),
                                    aoa_to_sheet: (aoa) => { if (!capturedAoa) capturedAoa = aoa; return {}; },
                                    book_append_sheet: () => {}
                                },
                                write: () => new Uint8Array([1])
                            };
                            StaffPage._doExportExcel();
                            return capturedAoa ? capturedAoa[0] : [];
                        }"""
                    )
                    ex_role_idx = excel_check.index("Vai trò")
                    self.assertEqual(excel_check[ex_role_idx + 1], "Xếp cột PT (2026)")

                    if browser_name == "chromium" and not dark:
                        page.screenshot(path=str(ARTIFACT_SCRATCH / "feat255_staff_columns.png"), full_page=False)

                    # TC-01b: Modal edit & create year 2027
                    page.click(".staff-col-config-btn")
                    page.wait_for_selector("#staff-col-modal-form")
                    page.evaluate(
                        """() => {
                            window.prompt = () => '2027';
                            StaffPage.createNewColumnYear();
                        }"""
                    )
                    page.wait_for_function("() => document.getElementById('staff-modal-col-year')?.value === '2027'")
                    page.select_option("select[name='open_10']", "I")
                    page.select_option("select[name='lap_10']", "I")
                    page.click("#btn-save-surgical-cols")
                    page.wait_for_function(
                        "() => document.getElementById('staff-col-year-select')?.value === '2027'"
                    )
                    self.assertEqual(page.eval_on_selector("#staff-col-year-select", "el => el.value"), "2027")

                    # Restore 2026 selected for surgery tests
                    page.evaluate("() => { StaffPage._columnSchedules = { '2026': StaffPage._getColumnSchedules()['2026'] }; StaffPage._selectedColumnYear = '2026'; }")

                    # TC-02: Weekly Surgery schedule over-column badges & legend
                    page.evaluate("() => App.navigate('surgery')")
                    page.wait_for_selector(".surgery-week-grid .surgery-card")
                    self.assertGreater(page.locator("#surg-legend-btn").count(), 0)
                    self.assertGreater(page.locator("#surg-overcol-count-pill").count(), 0)

                    card_checks = page.evaluate(
                        """() => Array.from(document.querySelectorAll('.surgery-week-grid .surgery-card')).map(el => ({
                            id: Number(el.getAttribute('data-surgery-id')),
                            hasOverColBadge: Boolean(el.querySelector('.surg-overcol-badge')),
                            text: el.textContent
                        }))"""
                    )
                    by_case = {c["id"]: c for c in card_checks}
                    self.assertTrue(by_case[95001]["hasOverColBadge"])   # Chương trình PT-I by Cột III
                    self.assertTrue(by_case[95002]["hasOverColBadge"])   # Bán khẩn PT-I by Cột III
                    self.assertTrue(by_case[95003]["hasOverColBadge"])   # Robot by doctor without Robot cert
                    self.assertFalse(by_case[95004]["hasOverColBadge"])  # Within column
                    self.assertFalse(by_case[95005]["hasOverColBadge"])  # NSTH exempt
                    self.assertFalse(by_case[95006]["hasOverColBadge"])  # Unclassified exempt

                    # Summary cards must NOT show classification/column strings
                    for c in card_checks:
                        self.assertNotIn("Xếp loại phẫu thuật", c["text"])
                        self.assertNotIn("Cột BS mổ chính", c["text"])

                    # Pre-2026 exemption check via evaluator
                    pre_2026_eval = page.evaluate(
                        """() => SurgeryPage.evaluateCaseColumnStatus({
                            id: 95099,
                            date: '2025-06-15',
                            approachType: 'mo',
                            surgeryType: 'chuongtrinh',
                            procedureClass: 'PT-I',
                            mainSurgeon: 10
                        })"""
                    )
                    self.assertTrue(pre_2026_eval["exempt"])
                    self.assertFalse(pre_2026_eval["isOverColumn"])

                    if browser_name == "chromium" and not dark:
                        page.screenshot(path=str(ARTIFACT_SCRATCH / "feat255_schedule_overcol_badge.png"), full_page=False)

                    # TC-02b: JPEG export DOM MUST hide ! badge
                    jpeg_badges = page.evaluate(
                        """() => {
                            let targetBadgeCount = -1;
                            let targetText = '';
                            window.html2canvas = (el) => {
                                targetBadgeCount = el.querySelectorAll('.surg-overcol-badge').length;
                                targetText = el.textContent || '';
                                return Promise.resolve({ toDataURL: () => 'data:image/jpeg;base64,/9j/4AAQ' });
                            };
                            const parts = new Date().toISOString().slice(0,10).split('-');
                            const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
                            SurgeryPage._exportImageForDate(d);
                            return new Promise(res => setTimeout(() => res({ targetBadgeCount, targetText }), 80));
                        }"""
                    )
                    self.assertEqual(jpeg_badges["targetBadgeCount"], 0)
                    self.assertNotIn("Cảnh báo vượt cột", jpeg_badges["targetText"])

                    # TC-03: Chi tiết ca mổ modal shows Xếp loại phẫu thuật below Phương pháp PT & Cột BS mổ chính
                    page.evaluate("() => SurgeryPage.viewDetail(95001)")
                    page.wait_for_selector(".surgery-detail")
                    modal_labels = page.eval_on_selector_all(
                        ".surgery-detail .surgery-detail-label",
                        "els => els.map(e => e.textContent.trim())",
                    )
                    pp_idx = modal_labels.index("Phương pháp PT")
                    self.assertEqual(modal_labels[pp_idx + 1], "Xếp loại phẫu thuật")
                    bs_idx = modal_labels.index("BS mổ chính")
                    self.assertEqual(modal_labels[bs_idx + 1], "Cảnh báo vượt cột")

                    detail_text = page.eval_on_selector(".surgery-detail", "el => el.textContent")
                    self.assertIn("Loại I (PT-I)", detail_text)
                    self.assertIn("Cột III (Mổ mở) (2026)", detail_text)
                    self.assertIn("vượt Cột III", detail_text)

                    if browser_name == "chromium" and not dark:
                        page.screenshot(path=str(ARTIFACT_SCRATCH / "feat255_detail_modal.png"), full_page=False)

                    page.evaluate("() => Modal.close()")
                finally:
                    ctx.close()

        # Verify non-admin doctor ALSO sees over-column ! badge & legend + Mobile 390px view
        ctx_doc, page_doc = self._open_page("chromium", 390, 844, dark=False, is_admin=False)
        try:
            page_doc.evaluate("() => App.navigate('staff')")
            page_doc.wait_for_selector(".stf-dir-card")
            self.assertEqual(page_doc.locator(".staff-col-config-btn").count(), 0)
            self.assertGreater(page_doc.locator(".stf-dir-line2 .staff-col-badge.is-compact").count(), 0)

            overflow_staff = page_doc.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 2")
            self.assertTrue(overflow_staff)

            page_doc.evaluate("() => App.navigate('surgery')")
            page_doc.wait_for_selector(".surg-mobile-full-card")
            self.assertGreater(page_doc.locator("#surg-mobile-overcol-pill").count(), 0)
            self.assertEqual(page_doc.locator(".surg-mobile-full-card .surg-overcol-badge").count(), 3)
        finally:
            ctx_doc.close()


if __name__ == "__main__":
    unittest.main()
