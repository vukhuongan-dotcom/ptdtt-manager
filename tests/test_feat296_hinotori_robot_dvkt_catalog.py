#!/usr/bin/env python3
"""Playwright E2E, Backend & SSoT Contract Verification Suite for FEAT-296:
  1. Static SSoT contract on data/procedure_catalog_2026_v1.json:
     - 317 total entries (191 mo, 118 noisoi, 8 robot), catalogVersion 2026.v2
     - Exact 8 Hinotori Robot BV entries (ROBOT-H01..ROBOT-H08), PT-ĐB, ZERO (ĐT), ZERO price keys/strings.
  2. Backend suggest_procedure_from_method:
     - Hinotori Robot name resolves directly to ROBOT-H01..H08 (PT-ĐB)
     - Legacy Robot free-text still falls back cleanly to PTNS noisoi entries without regression.
  3. Playwright E2E across all 3 method-selection surfaces:
     - Lịch mổ tuần (SurgeryPage.openForm): Robot diagnosis/autocomplete prioritizes ROBOT-H01 at #1 with Robot · PT-ĐB and saves without DVKT mismatch dialog.
     - Điều phối Robot (RobotSchedulePage.openCreateModal): #rbt-inp-proc suggests Hinotori DVKT entries.
     - Duyệt mổ (SurgeryApprovalPage.openCaseModal): shows Robot (8) filter chip, Phẫu thuật Robot Hinotori group, and all 8 entries.
"""

from __future__ import annotations

import copy
import importlib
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

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]

EXPECTED_HINOTORI_NAMES = [
    "Phẫu thuật nội soi có Robot [cắt đoạn đại trực tràng] -Hinotori",
    "Phẫu thuật nội soi có Robot [cắt dạ dày] -Hinotori",
    "Phẫu thuật nội soi có Robot [cắt thực quản] -Hinotori",
    "Phẫu thuật nội soi có Robot [cắt gan] -Hinotori",
    "Phẫu thuật nội soi có Robot [cắt nang ống mật chủ] -Hinotori",
    "Phẫu thuật nội soi có Robot [cắt u tụy] -Hinotori",
    "Phẫu thuật nội soi có Robot [u đường mật ngoài gan] -Hinotori",
    "Phẫu thuật nội soi có Robot [điều trị sa sinh dục] -Hinotori",
]

FORBIDDEN_PRICE_TOKENS = (
    "126,387,000", "126,468,000", "115,802,000", "115,883,000",
    "118,115,000", "118,196,000", "101,517,000", "101,598,000",
    "116,462,000", "105,877,000", "108,190,000", "91,592,000",
    "86,213,600", "80,382,600", "81,037", "(ĐT)", "(dt)",
)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat296HinotoriRobotDvktCatalog(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat296_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat296-unit-test-secret-2026-ptdtt"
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

        data_dir = cls.tmp_root / "data"
        log_dir = cls.tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        cat_src = REPO_ROOT / "data" / "procedure_catalog_2026_v1.json"
        (data_dir / "procedure_catalog_2026_v1.json").write_bytes(cat_src.read_bytes())

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_vn = datetime.now(timezone(timedelta(hours=7))).date()
        cls.today_iso = today_vn.isoformat()
        monday = today_vn - timedelta(days=today_vn.weekday())
        week_key = monday.isoformat()

        staff = copy.deepcopy(src_db.get("staff") or [])
        cfg = copy.deepcopy(cls.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["rolloutAccessMode"] = "all_staff"
        cfg["sandboxOnlyMode"] = False

        cls.robot_case_id = 996001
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
                    "birthYear": 1967,
                    "date": cls.today_iso,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "diagnosis": "Ung thư trực tràng",
                    "method": "Phẫu thuật nội soi có Robot [cắt đoạn đại trực tràng] -Hinotori",
                    "duration": 150,
                    "mainSurgeon": 1,
                    "schemaVersion": cls.eng.SCHEMA_VERSION,
                    "ruleVersion": cls.eng.RULE_VERSION,
                    "approval": {
                        "status": "draft_unsubmitted",
                        "activeHold": None,
                        "history": [],
                    },
                }
            ],
            "surgeriesTrash": [],
            "robotCases": [],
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

        pw_hash = cls.sf._hash_password("Feat296Test!2026")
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
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612091030"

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

    def _open_page(self, vw: int = 1440, vh: int = 900):
        ctx = self.browser.new_context(viewport={"width": vw, "height": vh})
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
            localStorage.setItem('ptdtt_theme', 'light');
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_tutorial_surgery_done', 'true');
            localStorage.setItem('ptdtt_tutorial_robot_done', 'true');
            localStorage.setItem('ptdtt_tutorial_schedule_done', 'true');
            window.__PTDTT_TESTING__ = true;
        """)
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(f"{self.base_url}/", wait_until="domcontentloaded")
        page.wait_for_selector("#dashboard-page", state="visible", timeout=15000)
        page.wait_for_timeout(350)
        return ctx, page, errors

    def test_01_static_catalog_contract_no_prices_no_training(self) -> None:
        raw_text = (REPO_ROOT / "data" / "procedure_catalog_2026_v1.json").read_text(encoding="utf-8")
        cat = json.loads(raw_text)
        self.assertEqual(cat.get("catalogVersion"), "2026.v4")
        procs = cat.get("procedures") or []
        self.assertEqual(len(procs), 321)
        self.assertEqual(len(cat.get("robotClinicalTemplates") or []), 21)

        robot_procs = [p for p in procs if p.get("approachGroup") == "robot"]
        self.assertEqual([p.get("approachGroup") for p in procs].count("mo"), 192)
        self.assertEqual([p.get("approachGroup") for p in procs].count("noisoi"), 121)
        self.assertEqual(len(robot_procs), 8)
        self.assertEqual([p.get("officialName") for p in robot_procs], EXPECTED_HINOTORI_NAMES)

        for rp in robot_procs:
            self.assertTrue(str(rp.get("catalogEntryId", "")).startswith("ROBOT-H0"))
            self.assertEqual(rp.get("procedureClass"), "PT-ĐB")
            self.assertEqual(len(rp.get("dvktCodes") or []), 1)
            keys_lower = {k.lower() for k in rp.keys()}
            self.assertEqual(keys_lower & {"price", "gia", "giabhyt", "giadv", "giadvmoi", "clnd350"}, set())

        lower_raw = raw_text.lower()
        for forbidden in FORBIDDEN_PRICE_TOKENS:
            self.assertNotIn(forbidden.lower(), lower_raw, f"Unexpected token in catalog: {forbidden}")

    def test_02_backend_suggest_procedure_robot_and_legacy_fallback(self) -> None:
        cat = json.loads((REPO_ROOT / "data" / "procedure_catalog_2026_v1.json").read_text(encoding="utf-8"))

        # Exact Hinotori DVKT name -> ROBOT-H01 / PT-ĐB
        cid, pclass, matches = self.eng.suggest_procedure_from_method(
            cat,
            "Phẫu thuật nội soi có Robot [cắt đoạn đại trực tràng] -Hinotori",
            "robot",
        )
        self.assertEqual(cid, "ROBOT-H01")
        self.assertEqual(pclass, "PT-ĐB")
        self.assertEqual(matches[0]["catalogEntryId"], "ROBOT-H01")

        # Unique Hinotori short alias -> ROBOT-H08
        cid8, pclass8, _ = self.eng.suggest_procedure_from_method(cat, "Robot điều trị sa sinh dục", "robot")
        self.assertEqual(cid8, "ROBOT-H08")
        self.assertEqual(pclass8, "PT-ĐB")

        # 2-layer Robot clinical method -> resolves cleanly to ROBOT-H01 (PT-ĐB) without mutating method text
        cid_leg, pcls_leg, _ = self.eng.suggest_procedure_from_method(cat, "Phẫu thuật Robot cắt đoạn đại trực tràng + nạo vét hạch", "robot")
        self.assertEqual(cid_leg, "ROBOT-H01", f"Expected ROBOT-H01, got {cid_leg}")
        self.assertEqual(pcls_leg, "PT-ĐB")

        # Laparoscopic PTNS fallback still resolves to PTNS-216 cleanly
        cid_ns, _, _ = self.eng.suggest_procedure_from_method(cat, "Phẫu thuật nội soi cắt đoạn đại trực tràng + nạo vét hạch", "noisoi")
        self.assertEqual(cid_ns, "PTNS-216", f"Expected PTNS-216, got {cid_ns}")

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_03_playwright_three_surfaces_robot_hinotori_selection(self) -> None:
        ctx, page, errs = self._open_page(1440, 900)
        try:
            self.assertEqual(errs, [])

            # Surface A: Lịch mổ tuần (SurgeryPage)
            page.evaluate("App.navigate('surgery')")
            page.wait_for_selector("#surgery-page", state="visible", timeout=10000)
            page.evaluate("""async () => {
                await SurgeryPage._ensureProcedureCatalog();
                SurgeryPage.openForm();
                document.querySelector('.surg-seg-btn[data-surg-type="robot"]').click();
            }""")
            page.wait_for_selector('#modal form[data-autosave-key^="surgery-"]', state="visible", timeout=5000)

            diag_inp = page.locator('#modal input[name="diagnosis"]')
            diag_inp.fill("Ung thư trực tràng")
            method_inp = page.locator('#modal input[name="method"]')
            method_inp.focus()
            page.wait_for_selector("#surg-ac-method .surg-ac-item", state="visible", timeout=5000)
            first_item_txt = page.locator("#surg-ac-method .surg-ac-item").first.inner_text()
            self.assertIn("Phẫu thuật Robot cắt trước thấp (LAR)", first_item_txt)
            self.assertIn("ROBOT-H01 · PT-ĐB", first_item_txt)

            # Typing "lar" shows matching clinical Robot template
            method_inp.fill("lar")
            page.wait_for_timeout(120)
            lar_items = page.locator("#surg-ac-method .surg-ac-item").all_inner_texts()
            self.assertTrue(any("Phẫu thuật Robot cắt trước thấp (LAR)" in t for t in lar_items))

            # Pick first Robot clinical option and verify direct save WITHOUT triggering DVKT confirm dialog
            page.locator("#surg-ac-method .surg-ac-item").first.dispatch_event("mousedown")
            page.locator('[data-surg-robot-sys="H"]').click()
            page.locator('[data-surg-robot-slot="Ca 2"]').click()
            page.locator('#modal input[name="patientName"]').fill("NGUYEN VAN HINOTORI TEST")
            page.locator('#modal input[name="birthYear"]').fill("1968")
            page.locator('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="1"]').click()
            page.locator('#surg-submit-primary-btn').click()
            saved_ok = page.evaluate("""async () => {
                const deadline = Date.now() + 4000;
                while (Date.now() < deadline) {
                    if ((Store.getAll('surgeries') || []).some(
                        x => (x.patientName || '').toUpperCase().includes('NGUYEN VAN HINOTORI TEST')
                          && x.method === 'Phẫu thuật Robot cắt trước thấp (LAR)'
                          && x.dvktEntryId === 'ROBOT-H01'
                    )) return true;
                    await new Promise(r => setTimeout(r, 40));
                }
                return false;
            }""")
            self.assertEqual(page.locator("#surgery-dvkt-dialog").count(), 0, "Robot save should NOT trigger DVKT mismatch dialog")
            self.assertTrue(saved_ok)

            # Surface B: Điều phối Robot (RobotSchedulePage)
            page.evaluate("""async () => {
                if (Modal && Modal.close) Modal.close();
                await App.navigate('robot-schedule');
                await SurgeryPage._ensureProcedureCatalog();
                RobotSchedulePage.openCreateModal('create_consult');
            }""")
            page.wait_for_selector("#rbt-inp-proc", state="visible", timeout=10000)
            rbt_proc = page.locator("#rbt-inp-proc")
            rbt_proc.fill("cat truoc thap")
            page.wait_for_selector(".surg-ac-item", state="visible", timeout=5000)
            rbt_items = page.locator(".surg-ac-item").all_inner_texts()
            self.assertTrue(len(rbt_items) >= 1)
            self.assertIn("Phẫu thuật Robot cắt trước thấp", rbt_items[0])

            # Surface C: Duyệt mổ (SurgeryApprovalPage)
            page.evaluate(f"""async () => {{
                if (Modal && Modal.close) Modal.close();
                await App.navigate('surgery-approval');
                await SurgeryApprovalPage.ensureCatalogLoaded();
                await SurgeryApprovalPage.openCaseModal({self.robot_case_id}, {{ viewMode: 'steps' }});
                SurgeryApprovalPage.openCatalogBrowser({self.robot_case_id}, false);
            }}""")
            page.wait_for_selector("#sap-catalog-browser-panel", state="visible", timeout=10000)
            panel_txt = page.locator("#sap-catalog-browser-panel").inner_text()
            self.assertIn("Robot (8)", panel_txt)
            self.assertIn("Phẫu thuật Robot Hinotori", panel_txt)
            self.assertIn("Phẫu thuật nội soi có Robot [cắt đoạn đại trực tràng] -Hinotori", panel_txt)

            # Click "Robot (8)" filter chip and verify 8 filtered items
            page.locator('#sap-catalog-browser-panel button.sap-chip:has-text("Robot (8)")').click()
            page.wait_for_timeout(150)
            self.assertEqual(page.locator("#sap-catalog-browser-panel .sap-catalog-option").count(), 8)
            self.assertEqual(errs, [], f"Unexpected JS errors: {errs}")
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
