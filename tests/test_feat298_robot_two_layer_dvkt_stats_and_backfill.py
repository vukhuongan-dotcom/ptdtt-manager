#!/usr/bin/env python3
"""Comprehensive SSoT, Backend Sync, Backfill & Playwright E2E Test Suite for FEAT-298:
  1. Static SSoT contract (`2026.v3`, 317 procedures, 21 robotClinicalTemplates, 0 prices).
  2. Backend 2-layer normalization & 3-way sync (`robotCases <-> surgeries <-> Duyệt mổ`),
     preserving exact clinical `method` / `robotProcedure` and avoiding false keyword hits.
  3. Idempotent Zero-PHI backfill script (`scripts/backfill_hinotori_2026_two_layer.py`)
     updating ONLY non-sandbox 2026 Hinotori (`robotSystem == 'H'`) cases without changing `method`.
  4. Playwright E2E across ALL 5 synchronized Robot entry points (`openForm`, `openCreateModal`,
     `openDecideConsultModal`, `openEditInfoModal`, `openCaseModal` Step 1), 2-way sync,
     2-week contextual notice (09/12 - 23/12/2026), Light & Dark UI metrics (`>= 12px`, `>= 44px`),
     Surgical Column-Rank Statistics (Bang 1 + Bang 2 + Drilldown), and 4-sheet Excel export verified via openpyxl.
"""

from __future__ import annotations

import copy
import importlib
import importlib.util
import json
import os
import pathlib
import re
import socket
import sys
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone

import openpyxl
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

_bf_spec = importlib.util.spec_from_file_location(
    "backfill_hinotori_2026_two_layer",
    str(REPO_ROOT / "scripts" / "backfill_hinotori_2026_two_layer.py"),
)
_bf_mod = importlib.util.module_from_spec(_bf_spec)
_bf_spec.loader.exec_module(_bf_mod)
backfill_hinotori_two_layer = _bf_mod.backfill_hinotori_two_layer


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat298RobotTwoLayerDvktStatsAndBackfill(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat298_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat298-unit-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"

        if "server_flask" in sys.modules:
            cls.sf = importlib.reload(sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.sroutes = importlib.import_module("surgery_approval_routes")

        data_dir = cls.tmp_root / "data"
        log_dir = cls.tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        cat_src = REPO_ROOT / "data" / "procedure_catalog_2026_v1.json"
        (data_dir / "procedure_catalog_2026_v1.json").write_bytes(cat_src.read_bytes())

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_vn = datetime.now(timezone(timedelta(hours=7))).date()
        cls.today_iso = today_vn.isoformat()
        cls.future_iso = (today_vn + timedelta(days=3)).isoformat()
        monday = today_vn - timedelta(days=today_vn.weekday())
        week_key = monday.isoformat()

        staff = copy.deepcopy(src_db.get("staff") or [])
        cfg = copy.deepcopy(cls.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["rolloutAccessMode"] = "all_staff"
        cfg["sandboxOnlyMode"] = False

        cls.robot_case_id = 998001
        cls.robot_consult_code = "RB-2026-9001"
        cls.robot_sched_code = "RB-2026-9002"
        db_payload = {
            "_version": 12,
            "staff": staff,
            "departedStaff": [],
            "rooms": copy.deepcopy(src_db.get("rooms") or []),
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [
                {
                    "id": 1,
                    "weekKey": week_key,
                    "weekLabel": f"{monday.strftime('%d/%m')} – {(monday + timedelta(days=6)).strftime('%d/%m/%Y')}",
                    "positions": {},
                    "notes": "",
                    "robotSurgery": [],
                }
            ],
            "reports7h": [],
            "reports16h": [],
            "shcmSchedule": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "surgeries": [
                {
                    "id": cls.robot_case_id,
                    "patientName": "TRAN VAN ROBOT TEST",
                    "birthYear": 1966,
                    "date": cls.future_iso,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "robotCaseId": cls.robot_sched_code,
                    "diagnosis": "K trực tràng giữa",
                    "method": "Phẫu thuật Robot cắt trước thấp (LAR)",
                    "dvktEntryId": "ROBOT-H01",
                    "dvktCode": "03.4157.1208",
                    "dvktOfficialName": "Phẫu thuật nội soi có Robot [cắt đoạn đại trực tràng] -Hinotori",
                    "procedureClass": "PT-ĐB",
                    "duration": 150,
                    "mainSurgeon": 1,
                    "schemaVersion": cls.eng.SCHEMA_VERSION,
                    "ruleVersion": cls.eng.RULE_VERSION,
                    "caseRevision": 1,
                    "approval": {
                        "status": "draft_unsubmitted",
                        "activeHold": None,
                        "history": [],
                    },
                },
                {
                    "id": 998002,
                    "patientName": "NGUYEN THI DA DAY TEST",
                    "birthYear": 1970,
                    "date": cls.today_iso,
                    "surgeryType": "chuongtrinh",
                    "approachType": "mo",
                    "diagnosis": "Rò hậu môn thấp",
                    "method": "Phẫu thuật cắt đường rò hậu môn đơn giản",
                    "procedureClass": "PT-III",
                    "duration": 45,
                    "mainSurgeon": 2,
                    "schemaVersion": cls.eng.SCHEMA_VERSION,
                    "ruleVersion": cls.eng.RULE_VERSION,
                    "approval": {"status": "not_in_scope", "activeHold": None, "history": []},
                },
            ],
            "surgeriesTrash": [],
            "robotCases": [
                {
                    "schemaVersion": 2,
                    "robotCaseCode": cls.robot_consult_code,
                    "soNV": cls.robot_consult_code,
                    "status": "da_xep_tu_van",
                    "patientName": "LE VAN TU VAN TEST",
                    "birthYear": 1969,
                    "gender": "Nam",
                    "wardRoom": "718",
                    "labsReadyConfirmed": True,
                    "indicationType": "robot_hoac_noisoi",
                    "diagnosis": "K dạ dày hang vị",
                    "robotProcedure": "Phẫu thuật Robot cắt bán phần dưới dạ dày",
                    "dvktEntryId": "ROBOT-H02",
                    "dvktCode": "03.4157.1208",
                    "dvktOfficialName": "Phẫu thuật nội soi có Robot [cắt dạ dày] -Hinotori",
                    "procedureClass": "PT-ĐB",
                    "mainSurgeonId": 1,
                    "mainSurgeonName": "TS. BSCKII. Nguyễn Phú Hữu",
                    "consultDate": cls.today_iso,
                    "consultSession": "sang",
                    "consultedByStaffId": 1,
                    "consultedByName": "TS. BSCKII. Nguyễn Phú Hữu",
                    "caseRevision": 1,
                },
                {
                    "schemaVersion": 2,
                    "robotCaseCode": cls.robot_sched_code,
                    "soNV": cls.robot_sched_code,
                    "status": "da_xep_robot",
                    "patientName": "TRAN VAN ROBOT TEST",
                    "birthYear": 1966,
                    "gender": "Nam",
                    "wardRoom": "718",
                    "labsReadyConfirmed": True,
                    "indicationType": "uu_tien_robot",
                    "diagnosis": "K trực tràng giữa",
                    "robotProcedure": "Phẫu thuật Robot cắt trước thấp (LAR)",
                    "dvktEntryId": "ROBOT-H01",
                    "dvktCode": "03.4157.1208",
                    "dvktOfficialName": "Phẫu thuật nội soi có Robot [cắt đoạn đại trực tràng] -Hinotori",
                    "procedureClass": "PT-ĐB",
                    "mainSurgeonId": 1,
                    "mainSurgeonName": "TS. BSCKII. Nguyễn Phú Hữu",
                    "scheduledApproach": "robot",
                    "scheduledSurgeryType": "robot",
                    "surgeryDate": cls.future_iso,
                    "robotSystem": "H",
                    "caseSlot": "Ca 1",
                    "canonicalSurgeryId": cls.robot_case_id,
                    "activeLinkedSurgeryId": cls.robot_case_id,
                    "caseRevision": 1,
                },
            ],
            "robotCasesTrash": [],
            "robotConfig": {
                "coordinators": [{"staffId": 2, "name": "BSCKII. Vũ Khương An", "active": True}],
                "consultants": [1, 2, 5],
            },
            "surgeryApprovals": [],
            "surgeryApprovalConfig": cfg,
            "researchTopics": [],
            "conferences": [],
            "nckhProjects": [],
            "tasks": [],
            "notifications": [],
        }
        (data_dir / "db.json").write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat298Test!2026")
        vkan_user = {
            "username": "vkan",
            "staffId": 2,
            "name": "BSCKII. Vũ Khương An",
            "role": "BS Phó trưởng khoa",
            "title": "BSCKII",
            "isAdmin": True,
            "isSuperAdmin": True,
        }
        (data_dir / "auth.json").write_text(
            json.dumps({"users": {"vkan": {**vkan_user, "passwordHash": pw_hash, "mustChangePassword": False}}}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        cls.vkan_user = vkan_user
        cls.token = cls.sf._create_jwt("vkan", vkan_user)

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        cls.sf.DATA_DIR = str(data_dir)
        cls.sf.DATA_FILE = str(data_dir / "db.json")
        cls.sf.AUTH_FILE = str(data_dir / "auth.json")
        cls.sf.LOG_DIR = str(log_dir)
        cls.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True
        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        cls.port = _find_free_port()
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612091200"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for fn in (cls.server.shutdown, cls.browser.close, cls.pw.stop):
            try:
                fn()
            except Exception:
                pass
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_root_obj.cleanup()

    def _open_page(self, vw: int = 1440, vh: int = 900, theme: str = "light", notice_now: str = "2026-12-10T10:00:00+07:00"):
        ctx = self.browser.new_context(viewport={"width": vw, "height": vh}, accept_downloads=True)
        page = ctx.new_page()
        session_obj = {
            **self.vkan_user,
            "sessionEpoch": 1,
            "loginTime": datetime.now(timezone.utc).isoformat(),
            "clientBuild": int(self.sw_build_ver),
        }
        session_json = json.dumps(session_obj)
        page.add_init_script(f"""
            localStorage.setItem('ptdtt_jwt', {json.dumps(self.token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(self.token)});
            localStorage.setItem('ptdtt_session', {json.dumps(session_json)});
            sessionStorage.setItem('ptdtt_session', {json.dumps(session_json)});
            localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
            localStorage.setItem('ptdtt_client_build', {json.dumps(str(self.sw_build_ver))});
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_tutorial_surgery_done', 'true');
            localStorage.setItem('ptdtt_tutorial_robot_done', 'true');
            localStorage.setItem('ptdtt_tutorial_schedule_done', 'true');
            window.__PTDTT_TESTING__ = true;
            window.__PTDTT_FORCE_ROBOT_NOTICE__ = true;
            window.__PTDTT_ROBOT_NOTICE_NOW__ = {json.dumps(notice_now)};
        """)
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(f"{self.base_url}/", wait_until="domcontentloaded")
        page.wait_for_selector("#dashboard-page", state="visible", timeout=15000)
        page.wait_for_timeout(350)
        return ctx, page, errors

    def test_01_catalog_2026_v3_and_backend_resolution_and_backfill(self) -> None:
        cat = json.loads((REPO_ROOT / "data" / "procedure_catalog_2026_v1.json").read_text(encoding="utf-8"))
        self.assertEqual(cat.get("catalogVersion"), "2026.v4")
        self.assertEqual(len(cat.get("procedures") or []), 321)
        tpls = cat.get("robotClinicalTemplates") or []
        self.assertEqual(len(tpls), 21)

        # No false boundary match on "U tuyến thượng thận"
        res_adrenal = self.eng.resolve_robot_dvkt_from_catalog(
            cat, method="Phẫu thuật Robot cắt tuyến thượng thận", diagnosis="U tuyến thượng thận"
        )
        self.assertEqual(res_adrenal["dvktEntryId"], "")

        # Empty-method colorectal Hinotori case resolves cleanly from diagnosis
        res_empty = self.eng.resolve_robot_dvkt_from_catalog(
            cat, method="", diagnosis="K trực tràng giữa đã hóa trị tân hỗ trợ"
        )
        self.assertEqual(res_empty["dvktEntryId"], "ROBOT-H01")
        self.assertEqual(res_empty["procedureClass"], "PT-ĐB")

        # Backfill unit check: only non-sandbox 2026 Hinotori touched; method untouched; idempotent
        sample_db = {
            "surgeries": [
                {"id": 1, "date": "2026-12-10", "approachType": "robot", "surgeryType": "robot", "robotSystem": "H", "diagnosis": "K đại tràng góc gan", "method": "Phẫu thuật Robot cắt đại tràng PHẢI mở rộng"},
                {"id": 2, "date": "2026-12-15", "approachType": "robot", "surgeryType": "robot", "robotSystem": "H", "diagnosis": "K trực tràng giữa", "method": ""},
                {"id": 3, "date": "2026-12-11", "approachType": "robot", "surgeryType": "robot", "robotSystem": "D", "diagnosis": "K trực tràng", "method": "Phẫu thuật Robot cắt trước thấp"},
                {"id": 4, "date": "2026-12-12", "approachType": "robot", "surgeryType": "robot", "robotSystem": "H", "isTestSandboxCase": True, "diagnosis": "K trực tràng", "method": "Phẫu thuật Robot cắt trước thấp"},
            ],
            "robotCases": [
                {"robotCaseCode": "RB-1", "surgeryDate": "2026-12-10", "status": "da_xep_robot", "robotSystem": "H", "diagnosis": "K đại tràng góc gan", "robotProcedure": "Phẫu thuật Robot cắt đại tràng PHẢI mở rộng"},
                {"robotCaseCode": "RB-2", "surgeryDate": "2026-12-15", "status": "da_xep_robot", "robotSystem": "H", "diagnosis": "K trực tràng", "robotProcedure": ""},
                {"robotCaseCode": "RB-D", "surgeryDate": "2026-12-11", "status": "da_xep_robot", "robotSystem": "D", "diagnosis": "K trực tràng", "robotProcedure": "Phẫu thuật Robot cắt trước thấp"},
            ],
        }
        dry = backfill_hinotori_two_layer(copy.deepcopy(sample_db), cat, year=2026, apply=False)
        self.assertEqual(dry["surgeriesMatched"], 2)
        self.assertEqual(dry["surgeriesUpdated"], 2)
        self.assertEqual(dry["robotCasesMatched"], 2)
        self.assertEqual(dry["robotCasesUpdated"], 2)
        self.assertEqual(dry["unresolved"], [])

        applied = backfill_hinotori_two_layer(sample_db, cat, year=2026, apply=True)
        self.assertEqual(applied["surgeriesUpdated"], 2)
        self.assertEqual(applied["robotCasesUpdated"], 2)
        self.assertEqual(sample_db["surgeries"][0]["method"], "Phẫu thuật Robot cắt đại tràng PHẢI mở rộng")
        self.assertEqual(sample_db["surgeries"][0]["dvktEntryId"], "ROBOT-H01")
        self.assertEqual(sample_db["surgeries"][1]["method"], "")
        self.assertEqual(sample_db["surgeries"][1]["dvktEntryId"], "ROBOT-H01")
        self.assertNotIn("dvktEntryId", sample_db["surgeries"][2])  # Da Vinci untouched
        self.assertNotIn("dvktEntryId", sample_db["surgeries"][3])  # Sandbox untouched
        self.assertEqual(sample_db["robotCases"][0]["dvktEntryId"], "ROBOT-H01")
        self.assertEqual(sample_db["robotCases"][1]["robotProcedure"], "")

        second_dry = backfill_hinotori_two_layer(sample_db, cat, year=2026, apply=False)
        self.assertEqual(second_dry["surgeriesUpdated"], 0)
        self.assertEqual(second_dry["robotCasesUpdated"], 0)

    def test_02_backend_api_3way_sync_approval_and_outside_8_codes(self) -> None:
        client = self.sf.app.test_client()
        hdrs = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
            "X-Client-Build": str(self.sw_build_ver),
        }

        # Catalog endpoint returns robotClinicalTemplates
        rcat = client.get("/api/surgery/procedure-catalog", headers=hdrs)
        self.assertEqual(rcat.status_code, 200)
        self.assertEqual(rcat.get_json().get("catalogVersion"), "2026.v4")
        self.assertEqual(len(rcat.get_json().get("robotClinicalTemplates") or []), 21)

        # Approval draft patch on ROBOT-H01..H08 syncs top-level dvktEntryId AND linked robotCase without overwriting method!
        resp = client.post(
            f"/api/surgery-approval/{self.robot_case_id}/draft",
            headers=hdrs,
            json={
                "_clientBuild": int(self.sw_build_ver),
                "expectedCaseRevision": 1,
                "clinicalClassification": {
                    "procedureClass": {
                        "confirmedCatalogEntryId": "ROBOT-H02",
                        "confirmedClass": "PT-ĐB",
                    }
                },
            },
        )
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        saved_s = resp.get_json()["surgery"]
        self.assertEqual(saved_s["method"], "Phẫu thuật Robot cắt trước thấp (LAR)")
        self.assertEqual(saved_s["dvktEntryId"], "ROBOT-H02")
        self.assertEqual(saved_s["procedureClass"], "PT-ĐB")

        db_after = self.sf.load_data()
        rc_linked = next(c for c in db_after["robotCases"] if c["robotCaseCode"] == self.robot_sched_code)
        self.assertEqual(rc_linked["dvktEntryId"], "ROBOT-H02")
        self.assertEqual(rc_linked["robotProcedure"], "Phẫu thuật Robot cắt trước thấp (LAR)")

        # Restore back to ROBOT-H01 so UI tests start cleanly
        client.post(
            f"/api/surgery-approval/{self.robot_case_id}/draft",
            headers=hdrs,
            json={
                "_clientBuild": int(self.sw_build_ver),
                "expectedCaseRevision": saved_s["caseRevision"],
                "clinicalClassification": {
                    "procedureClass": {
                        "confirmedCatalogEntryId": "ROBOT-H01",
                        "confirmedClass": "PT-ĐB",
                    }
                },
            },
        )

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_03_playwright_5_entry_points_notice_dark_mode_stats_and_excel(self) -> None:
        ctx, page, errs = self._open_page(1440, 900, theme="light", notice_now="2026-12-10T10:00:00+07:00")
        try:
            # --- Entry Point 1: Lịch mổ tuần (SurgeryPage.openForm) ---
            page.evaluate("App.navigate('surgery')")
            page.wait_for_selector("#surgery-page", state="visible", timeout=10000)
            page.evaluate("""async () => {
                await SurgeryPage._ensureProcedureCatalog();
                SurgeryPage.openForm();
                document.querySelector('.surg-seg-btn[data-surg-type="robot"]').click();
            }""")
            page.wait_for_selector("#surg-rbt-dvkt-select", state="visible", timeout=5000)
            self.assertEqual(page.locator('#surg-rbt-notice-host .surg-rbt-update-notice').count(), 1)

            # Check always-visible guide title (no 09/12 - 23/12), no close/dismiss buttons, font >= 12px, Da Vinci enabled for 2026-12-14
            orig_form_date = page.locator('#modal form[data-autosave-key^="surgery-"] input[name="date"]').input_value()
            page.fill('#modal form[data-autosave-key^="surgery-"] input[name="date"]', "2026-12-14")
            page.dispatch_event('#modal form[data-autosave-key^="surgery-"] input[name="date"]', "change")
            page.wait_for_timeout(150)
            metrics = page.evaluate("""() => {
                const notice = document.querySelector('#surg-rbt-notice-host .surg-rbt-update-notice');
                const titleEl = notice.querySelector('.surg-rbt-update-notice-title');
                const dBtn = document.querySelector('[data-surg-robot-sys="D"]');
                return {
                    fontSize: parseFloat(getComputedStyle(notice).fontSize),
                    titleText: titleEl ? titleEl.innerText.trim() : '',
                    closeBtnCount: notice.querySelectorAll('.surg-rbt-notice-x, .surg-rbt-notice-dismiss-btn').length,
                    davinciDisabled: dBtn ? Boolean(dBtn.disabled) : true
                };
            }""")
            self.assertGreaterEqual(metrics["fontSize"], 12.0)
            self.assertIn("Hướng dẫn: Tách riêng Phương pháp mổ & Mã DVKT Robot BVBD", metrics["titleText"])
            self.assertNotIn("09/12", metrics["titleText"])
            self.assertNotIn("23/12", metrics["titleText"])
            self.assertEqual(metrics["closeBtnCount"], 0)
            self.assertFalse(metrics["davinciDisabled"], "Da Vinci chip must be unlocked on 2026-12-14")
            preview_path = os.environ.get("PTDTT_FEAT315_PREVIEW_PATH", "").strip()
            if preview_path:
                p = pathlib.Path(preview_path)
                p.parent.mkdir(parents=True, exist_ok=True)
                notice_loc = page.locator("#surg-rbt-notice-host .surg-rbt-update-notice")
                notice_loc.scroll_into_view_if_needed()
                notice_loc.screenshot(path=str(p.with_name("preview_feat315_guide_only.png")))
                page.locator("#modal").screenshot(path=str(p))
            page.fill('#modal form[data-autosave-key^="surgery-"] input[name="date"]', orig_form_date)
            page.dispatch_event('#modal form[data-autosave-key^="surgery-"] input[name="date"]', "change")

            # Diagnosis auto-fills Field 1 without blocking
            page.locator('#modal input[name="diagnosis"]').fill("K trực tràng giữa")
            page.wait_for_timeout(120)
            self.assertEqual(page.locator("#surg-rbt-dvkt-select").input_value(), "ROBOT-H01")

            # Hand-type custom unusual Robot procedure and select OUTSIDE_CATALOG -> saves with zero modal dialog
            page.locator('#modal input[name="method"]').fill("Phẫu thuật Robot cắt tuyến thượng thận")
            page.locator('#surg-rbt-dvkt-select').select_option("OUTSIDE_CATALOG")
            page.locator('[data-surg-robot-sys="H"]').click()
            page.locator('[data-surg-robot-slot="Ca 2"]').click()
            page.locator('#modal input[name="patientName"]').fill("NGUYEN VAN NGOAI TAM MA")
            page.locator('#modal input[name="birthYear"]').fill("1965")
            page.locator('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="1"]').click()
            page.locator('#surg-submit-primary-btn').click()
            saved_out = page.evaluate("""async () => {
                const deadline = Date.now() + 4000;
                while (Date.now() < deadline) {
                    const hit = (Store.getAll('surgeries') || []).find(x => (x.patientName || '').includes('NGUYEN VAN NGOAI TAM MA'));
                    if (hit && hit.method === 'Phẫu thuật Robot cắt tuyến thượng thận' && hit.dvktEntryId === 'OUTSIDE_CATALOG') return true;
                    await new Promise(r => setTimeout(r, 40));
                }
                return false;
            }""")
            self.assertTrue(saved_out)
            self.assertEqual(page.locator("#surgery-dvkt-dialog").count(), 0)

            # --- Entry Point 2: Điều phối Robot openCreateModal ---
            page.evaluate(f"""async () => {{
                if (Modal && Modal.close) Modal.close();
                await App.navigate('robot-schedule');
                await SurgeryPage._ensureProcedureCatalog();
                RobotSchedulePage.openCreateModal('create_consult');
            }}""")
            page.wait_for_selector("#rbt-inp-proc", state="visible", timeout=10000)
            # Notice visible in Point 2
            self.assertEqual(page.locator('#rbt-create-notice-host .surg-rbt-update-notice').count(), 1)
            # Select H02 manually, verify hand-typed proc is NOT overwritten when changing DVKT
            page.locator('#rbt-inp-proc').fill("Kỹ thuật mô tả tay riêng biệt")
            page.locator('#rbt-create-dvkt-select').select_option("ROBOT-H02")
            self.assertEqual(page.locator('#rbt-inp-proc').input_value(), "Kỹ thuật mô tả tay riêng biệt")

            # --- Entry Point 3: Điều phối Robot openDecideConsultModal ---
            page.evaluate(f"""async () => {{
                Modal.close();
                RobotSchedulePage.openDecideConsultModal('{self.robot_consult_code}', 'robot');
            }}""")
            page.wait_for_selector("#rbt-dec-dvkt-select", state="visible", timeout=5000)
            self.assertEqual(page.locator('#rbt-dec-notice-host .surg-rbt-update-notice').count(), 1)
            # Switching to noisoi hides 2-layer notice & DVKT box; switching back to robot shows them
            page.locator('[data-rbt-pick-decision="noisoi"]').click()
            self.assertTrue(page.locator('#rbt-dec-dvkt-host').is_hidden())
            page.locator('[data-rbt-pick-decision="robot"]').click()
            self.assertTrue(page.locator('#rbt-dec-dvkt-host').is_visible())

            # --- Entry Point 4: Điều phối Robot openEditInfoModal ---
            page.evaluate(f"""async () => {{
                Modal.close();
                RobotSchedulePage.openEditInfoModal('{self.robot_sched_code}');
            }}""")
            page.wait_for_selector("#rbt-ei-dvkt-select", state="visible", timeout=5000)
            self.assertEqual(page.locator('#rbt-ei-notice-host .surg-rbt-update-notice').count(), 1)
            self.assertEqual(page.locator("#rbt-ei-dvkt-select").input_value(), "ROBOT-H01")

            # --- Entry Point 5: Duyệt mổ openCaseModal Step 1 + Always-Visible Check (no dismiss buttons) ---
            page.evaluate(f"""async () => {{
                Modal.close();
                await App.navigate('surgery-approval');
                await SurgeryApprovalPage.ensureCatalogLoaded();
                await SurgeryApprovalPage.openCaseModal({self.robot_case_id}, {{ viewMode: 'steps' }});
            }}""")
            page.wait_for_selector("#sap-robot-2layer-box", state="visible", timeout=10000)
            self.assertEqual(page.locator('#sap-f-catalog .surg-rbt-update-notice').count(), 1)
            self.assertEqual(page.locator('#sap-f-catalog .surg-rbt-notice-x, #sap-f-catalog .surg-rbt-notice-dismiss-btn').count(), 0)

            # Verify Point 1 STILL renders the guide even with legacy localStorage flag and post-23/12 timestamp
            page.evaluate("""() => {
                localStorage.setItem('ptdtt_robot_2layer_notice_v261209_dismissed:vkan', '1');
                window.__PTDTT_ROBOT_NOTICE_NOW__ = '2026-12-24T00:00:01+07:00';
                Modal.close();
                App.navigate('surgery');
                SurgeryPage.openForm();
                document.querySelector('.surg-seg-btn[data-surg-type="robot"]').click();
            }""")
            page.wait_for_selector("#surg-rbt-dvkt-select", state="visible", timeout=5000)
            self.assertEqual(page.locator('#surg-rbt-notice-host .surg-rbt-update-notice').count(), 1)
            self.assertTrue(page.locator('#surg-rbt-notice-host .surg-rbt-update-notice').is_visible())

            # --- Dark Mode check + Thống kê Cột Phẫu Thuật & Excel 4 Sheets ---
            page.evaluate("""() => {
                Modal.close();
                document.documentElement.setAttribute('data-theme', 'dark');
                App.navigate('surgery-stats');
            }""")
            page.wait_for_function("() => typeof SurgeryStatsPage !== 'undefined'", timeout=10000)
            page.evaluate("SurgeryStatsPage.setActiveTab('summary')")
            page.wait_for_selector("#sstats-column-rank-section", state="visible", timeout=10000)
            col_sec_txt = page.locator("#sstats-column-rank-section").inner_text()
            self.assertIn("Bảng 1 · Cơ cấu Hạng / Cột Phẫu Thuật Toàn Khoa", col_sec_txt)
            self.assertIn("Bảng 2 · Ma Trận Cột Phẫu Thuật Theo Bác Sĩ Mổ Chính", col_sec_txt)
            self.assertIn("PT-ĐB", col_sec_txt)
            self.assertIn("PT-III", col_sec_txt)

            # Trigger Excel export & inspect sheets with openpyxl
            xlsx_path = self.tmp_root / "export_check.xlsx"
            with page.expect_download(timeout=15000) as dl_info:
                page.evaluate("SurgeryStatsPage.exportExcel()")
            dl = dl_info.value
            dl.save_as(str(xlsx_path))
            wb = openpyxl.load_workbook(str(xlsx_path))
            self.assertIn("Phan hang cot PT", wb.sheetnames)
            ws2 = wb["Chi tiet"]
            ws2_headers = [cell.value for cell in ws2[1]]
            self.assertIn("Hang PT", ws2_headers)
            self.assertIn("Ma DVKT", ws2_headers)
            self.assertIn("Ten DVKT BVBD", ws2_headers)
            ws4 = wb["Phan hang cot PT"]
            ws4_vals = [[c.value for c in row] for row in ws4.iter_rows()]
            flat_ws4 = " | ".join(str(x) for row in ws4_vals for x in row if x is not None)
            self.assertIn("PT-ĐB", flat_ws4)
            self.assertIn("BẢNG 2: MA TRẬN CỘT PHẪU THUẬT THEO BÁC SĨ MỔ CHÍNH", flat_ws4)

            self.assertEqual(errs, [], f"Unexpected JS pageerrors: {errs}")
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
