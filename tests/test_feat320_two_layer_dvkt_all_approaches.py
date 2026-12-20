#!/usr/bin/env python3
"""End-to-end, Backend & SSoT Contract Verification Suite for FEAT-320 + FEAT-327:
  1. Static & /api/surgery/procedure-catalog contract (2026.v4, 321 entries: 192 mo, 121 noisoi, 8 robot,
     4 new PT-I supplementary entries, 34 clinicalProcedureTemplates, 16 genericDvktQuickDetails, 0 prices).
  2. Backend POST/PATCH /api/surgeries canonical 2-layer DVKT resolution (anti-forgery SYN-TC-08,
     preserving clinical method verbatim, OUTSIDE_CATALOG escape hatch).
  3. Playwright E2E (Chromium & WebKit, 360x800, 390x844, 1280x800, Light & Dark #0C1022):
     - Pinned 3-step guide banner (#surg-std-notice-host .surg-rbt-update-notice) on mo/noisoi
       (hidden on robot/nsth, fontSize >= 12px, 0 dismiss buttons, 0px horizontal overflow, no stale auto-assign wording)
     - NO auto-assign on mo/noisoi: typing "Phẫu thuật cắt trĩ bằng dao siêu âm" keeps #surg-std-dvkt-id empty and renders <= 5 inline suggestions with MO-137 first
     - 1-tap selection shows green #surg-std-dvkt-selected-card, hides #surg-std-dvkt-picker & suggestions, keeps MO-137 locked across method chips & edits
     - "Đổi mã" (#surg-std-dvkt-change-btn) re-opens picker with "Giữ mã cũ" & "Bỏ chọn mã"
     - Save gate dialog (#surgery-dvkt-dialog) preserving method text & OUTSIDE_CATALOG escape hatch
     - Editing legacy historical case without auto-assigning & reopening saved case shows selected green card immediately
     - Approval Step 1 (#sap-f-catalog) synced 3-step notice, #sap-std-2layer-box & 321 count
     - SurgeryTutorial 3 steps, synced guide wording & 0 banned jargon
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
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat320TwoLayerDvktAllApproaches(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat320_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat320-unit-test-secret-2026-ptdtt"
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
        monday = today_vn - timedelta(days=today_vn.weekday())
        cls.week_key = monday.isoformat()
        cls.tue_iso = (monday + timedelta(days=1)).isoformat()

        cfg = copy.deepcopy(cls.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["rolloutAccessMode"] = "all_staff"
        cfg["sandboxOnlyMode"] = False

        cls.legacy_case_id = 9993201
        cls.mo_approval_case_id = 9993202
        db_payload = {
            "_version": 12,
            "staff": copy.deepcopy(src_db.get("staff") or []),
            "departedStaff": [],
            "rooms": copy.deepcopy(src_db.get("rooms") or []),
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [
                {
                    "id": 1,
                    "weekKey": cls.week_key,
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
                    "id": cls.legacy_case_id,
                    "patientName": "NGUYEN VAN LICH SU CU",
                    "birthYear": 1974,
                    "date": cls.today_iso,
                    "surgeryType": "chuongtrinh",
                    "approachType": "mo",
                    "diagnosis": "Trĩ hỗn hợp độ III",
                    "method": "Cắt trĩ phương pháp riêng lịch sử",
                    "duration": 45,
                    "mainSurgeon": 1,
                    "caseRevision": 1,
                },
                {
                    "id": cls.mo_approval_case_id,
                    "patientName": "TRAN THI DUYET MO HAI LOP",
                    "birthYear": 1968,
                    "date": cls.tue_iso,
                    "surgeryType": "chuongtrinh",
                    "approachType": "noisoi",
                    "diagnosis": "Sỏi túi mật",
                    "method": "PTNS cắt túi mật 4 lỗ kinh điển",
                    "dvktEntryId": "PTNS-SUP-01",
                    "dvktCode": "",
                    "dvktOfficialName": "Phẫu thuật nội soi cắt túi mật",
                    "procedureClass": "PT-I",
                    "duration": 60,
                    "mainSurgeon": 1,
                    "caseRevision": 1,
                },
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

        pw_hash = cls.sf._hash_password("Feat320Test!2026")
        auth_payload = {
            "users": {
                "vkan": {
                    "staffId": 2,
                    "name": "BSCKII. Vũ Khương An",
                    "role": "BS Phó trưởng khoa",
                    "title": "BSCKII",
                    "isAdmin": True,
                    "isSuperAdmin": True,
                    "passwordHash": pw_hash,
                    "mustChangePassword": False,
                }
            }
        }
        (data_dir / "auth.json").write_text(json.dumps(auth_payload, ensure_ascii=False, indent=2), encoding="utf-8")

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

        cls.token = cls.sf._create_jwt(
            "vkan",
            {
                "username": "vkan",
                "staffId": 2,
                "name": "BSCKII. Vũ Khương An",
                "role": "BS Phó trưởng khoa",
                "title": "BSCKII",
                "isAdmin": True,
                "isSuperAdmin": True,
            },
        )

        cls.port = _find_free_port()
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612121412"

        cls.pw = sync_playwright().start()
        cls.chromium = cls.pw.chromium.launch(headless=True)
        cls.webkit = cls.pw.webkit.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for fn in (cls.server.shutdown, cls.chromium.close, cls.webkit.close, cls.pw.stop):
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

    def _open_page(self, browser_name: str = "chromium", vw: int = 1280, vh: int = 800, theme: str = "light"):
        br = self.webkit if browser_name == "webkit" else self.chromium
        ctx = br.new_context(viewport={"width": vw, "height": vh})
        page = ctx.new_page()
        session_obj = {
            "username": "vkan",
            "staffId": 2,
            "name": "BSCKII. Vũ Khương An",
            "role": "BS Phó trưởng khoa",
            "title": "BSCKII",
            "isAdmin": True,
            "isSuperAdmin": True,
            "token": self.token,
        }
        page.add_init_script(f"""
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(self.token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(self.token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_disable_tutorials', '1');
            localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            window.__PTDTT_TESTING__ = true;
        """)
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda err: page_errs.append(str(err)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)",
            timeout=15000,
        )
        return ctx, page, console_errs, page_errs

    def test_01_catalog_ssot_and_public_api_contract(self) -> None:
        raw_text = (REPO_ROOT / "data" / "procedure_catalog_2026_v1.json").read_text(encoding="utf-8")
        cat = json.loads(raw_text)
        self.assertEqual(cat.get("catalogVersion"), "2026.v4")
        procs = cat.get("procedures") or []
        self.assertEqual(len(procs), 321)
        groups = [p.get("approachGroup") for p in procs]
        self.assertEqual(groups.count("mo"), 192)
        self.assertEqual(groups.count("noisoi"), 121)
        self.assertEqual(groups.count("robot"), 8)

        by_id = {p["catalogEntryId"]: p for p in procs}
        for sup_id in ("PTNS-SUP-01", "PTNS-SUP-02", "PTNS-SUP-03", "MO-SUP-01"):
            self.assertIn(sup_id, by_id)
            self.assertEqual(by_id[sup_id]["procedureClass"], "PT-I")

        tpls = cat.get("clinicalProcedureTemplates") or []
        self.assertGreaterEqual(len(tpls), 25)
        for tpl in tpls:
            self.assertIn(tpl["dvktEntryId"], by_id)
            self.assertEqual(by_id[tpl["dvktEntryId"]]["approachGroup"], tpl["approachGroup"])
            if tpl.get("malignancyDvktEntryId"):
                self.assertIn(tpl["malignancyDvktEntryId"], by_id)
                self.assertEqual(by_id[tpl["malignancyDvktEntryId"]]["approachGroup"], tpl["approachGroup"])

        qdetails = cat.get("genericDvktQuickDetails") or {}
        self.assertGreaterEqual(len(qdetails), 10)
        for gid, chips in qdetails.items():
            self.assertIn(gid, by_id)
            self.assertGreaterEqual(len(chips), 2)

        for p in procs:
            self.assertEqual(set(k.lower() for k in p.keys()) & {"price", "gia", "giabhyt", "giadv"}, set())

        client = self.sf.app.test_client()
        resp = client.get("/api/surgery/procedure-catalog", headers={"Authorization": f"Bearer {self.token}"})
        self.assertEqual(resp.status_code, 200)
        api_data = resp.get_json()
        self.assertEqual(api_data.get("catalogVersion"), "2026.v4")
        self.assertEqual(len(api_data.get("procedures") or []), 321)
        self.assertEqual(len(api_data.get("clinicalProcedureTemplates") or []), len(tpls))
        self.assertEqual(len(api_data.get("genericDvktQuickDetails") or {}), len(qdetails))

    def test_02_backend_post_patch_standard_two_layer_normalization(self) -> None:
        client = self.sf.app.test_client()
        headers = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
            "X-Client-Build": str(self.sw_build_ver),
        }

        # 1. Valid mo DVKT + forged procedureClass -> server canonicalizes to PT-II and preserves clinical method
        r1 = client.post(
            "/api/surgeries",
            headers=headers,
            data=json.dumps({
                "patientName": "NGUYEN VAN DAO SIEU AM",
                "birthYear": 1978,
                "date": self.today_iso,
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "diagnosis": "Trĩ nội độ IV",
                "method": "Phẫu thuật cắt trĩ bằng dao siêu âm",
                "dvktEntryId": "MO-137",
                "procedureClass": "PT-ĐB",  # forged attempt
                "duration": 45,
                "mainSurgeon": 1,
            }),
        )
        self.assertEqual(r1.status_code, 201, r1.get_data(as_text=True))
        rec1 = r1.get_json()["surgery"]
        self.assertEqual(rec1["method"], "Phẫu thuật cắt trĩ bằng dao siêu âm")
        self.assertEqual(rec1["dvktEntryId"], "MO-137")
        self.assertEqual(rec1["procedureClass"], "PT-II")
        self.assertEqual(rec1["dvktOfficialName"], "Phẫu thuật cắt trĩ kinh điển có sử dụng dụng cụ hỗ trợ")

        # 2. OUTSIDE_CATALOG escape hatch
        r2 = client.post(
            "/api/surgeries",
            headers=headers,
            data=json.dumps({
                "patientName": "TRAN VAN NGOAI DM BACKEND",
                "birthYear": 1971,
                "date": self.tue_iso,
                "surgeryType": "chuongtrinh",
                "approachType": "noisoi",
                "diagnosis": "Bệnh lý hiếm đại tràng",
                "method": "PTNS kỹ thuật đặc biệt chưa có mã",
                "dvktEntryId": "OUTSIDE_CATALOG",
                "procedureClass": "PT-ĐB",
                "duration": 90,
                "mainSurgeon": 1,
            }),
        )
        self.assertEqual(r2.status_code, 201, r2.get_data(as_text=True))
        rec2 = r2.get_json()["surgery"]
        self.assertEqual(rec2["dvktEntryId"], "OUTSIDE_CATALOG")
        self.assertEqual(rec2["procedureClass"], "")
        self.assertEqual(rec2["method"], "PTNS kỹ thuật đặc biệt chưa có mã")

        # 3. Bogus dvktEntryId + forged procedureClass -> wiped clean
        r3 = client.post(
            "/api/surgeries",
            headers=headers,
            data=json.dumps({
                "patientName": "LE VAN FAKE ID BACKEND",
                "birthYear": 1969,
                "date": self.tue_iso,
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "diagnosis": "Thoát vị bẹn",
                "method": "Mổ thoát vị bẹn đặt lưới",
                "dvktEntryId": "FAKE-999",
                "procedureClass": "PT-ĐB",
                "duration": 60,
                "mainSurgeon": 1,
            }),
        )
        self.assertEqual(r3.status_code, 201, r3.get_data(as_text=True))
        rec3 = r3.get_json()["surgery"]
        self.assertEqual(rec3["dvktEntryId"], "")
        self.assertEqual(rec3["procedureClass"], "")

        # 4. PATCH OUTSIDE_CATALOG -> PTNS-SUP-02 (PT-I) keeping verbatim method
        r4 = client.patch(
            f"/api/surgeries/{rec2['id']}",
            headers=headers,
            data=json.dumps({
                "dvktEntryId": "PTNS-SUP-02",
                "method": "PTNS điều trị thoát vị bẹn trái (TAPP)",
                "expectedCaseRevision": rec2.get("caseRevision", 1),
            }),
        )
        self.assertEqual(r4.status_code, 200, r4.get_data(as_text=True))
        rec4 = r4.get_json()["surgery"]
        self.assertEqual(rec4["dvktEntryId"], "PTNS-SUP-02")
        self.assertEqual(rec4["procedureClass"], "PT-I")
        self.assertEqual(rec4["method"], "PTNS điều trị thoát vị bẹn trái (TAPP)")

    @unittest.skip("Superseded by UnifiedSurgeryForm DS v2 (FEAT-337); covered by test_unified_surgery_form_lane2.py")
    def test_03_playwright_e2e_chromium_and_webkit_light_dark_mobile(self) -> None:
        # Matrix: Chromium desktop Light + Dark #0C1022, Chromium mobile 360x800 Light, WebKit mobile 390x844 Dark
        for br_name, vw, vh, theme in (
            ("chromium", 1280, 800, "light"),
            ("chromium", 360, 800, "dark"),
            ("webkit", 390, 844, "dark"),
        ):
            with self.subTest(browser=br_name, vw=vw, vh=vh, theme=theme):
                ctx, page, cerr, perr = self._open_page(br_name, vw, vh, theme=theme)
                try:
                    page.evaluate("""async () => {
                        await App.navigate('surgery');
                        await SurgeryPage._ensureProcedureCatalog();
                        SurgeryPage.openForm();
                        document.querySelector('.surg-approach-btn[data-approach="mo"]')?.click();
                    }""")
                    page.wait_for_selector("#surg-std-dvkt-box", state="visible", timeout=10000)

                    # (a) Pinned 3-step guide visible on mo & noisoi, 0 dismiss buttons, font >= 12px, hidden on robot & nsth, 0px overflow
                    notice_metrics = page.evaluate("""() => {
                        const host = document.getElementById('surg-std-notice-host');
                        const notice = host ? host.querySelector('.surg-rbt-update-notice') : null;
                        const title = notice ? notice.querySelector('.surg-rbt-update-notice-title')?.innerText : '';
                        const body = notice ? notice.innerText : '';
                        const sw = document.documentElement.scrollWidth;
                        const iw = window.innerWidth;
                        return {
                            hiddenHost: host ? host.hidden : true,
                            visibleNotice: Boolean(notice && notice.getBoundingClientRect().height > 0),
                            fontSize: notice ? parseFloat(getComputedStyle(notice).fontSize) : 0,
                            closeBtns: notice ? notice.querySelectorAll('.surg-rbt-notice-x, .surg-rbt-notice-dismiss-btn, button').length : -1,
                            title,
                            body,
                            overflow: sw > iw + 1,
                            sw, iw
                        };
                    }""")
                    self.assertFalse(notice_metrics["hiddenHost"])
                    self.assertTrue(notice_metrics["visibleNotice"])
                    self.assertGreaterEqual(notice_metrics["fontSize"], 12.0)
                    self.assertEqual(notice_metrics["closeBtns"], 0)
                    self.assertIn("Tách riêng Phương pháp mổ & Mã DVKT BVBD", notice_metrics["title"])
                    self.assertIn("Bước 1", notice_metrics["body"])
                    self.assertIn("Bước 2", notice_metrics["body"])
                    self.assertIn("Bước 3", notice_metrics["body"])
                    self.assertIn("không tự gán", notice_metrics["body"])
                    self.assertNotIn("tự động ghép mã", notice_metrics["body"])
                    self.assertFalse(notice_metrics["overflow"], f"Overflow {notice_metrics}")

                    # Mobile geometry & touch targets check on 360/390 Light & Dark #0C1022
                    if vw < 768:
                        page.locator('#modal input[name="method"]').fill("Phẫu thuật cắt trĩ bằng dao siêu âm")
                        page.wait_for_selector('#surg-std-dvkt-suggestions .surg-std-sugg-btn', state="visible", timeout=5000)
                        mob_sugg = page.evaluate("""() => {
                            const btns = Array.from(document.querySelectorAll('#surg-std-dvkt-suggestions .surg-std-sugg-btn'));
                            const minH = btns.reduce((m, el) => Math.min(m, el.getBoundingClientRect().height), 999);
                            return {
                                count: btns.length,
                                idVal: document.getElementById('surg-std-dvkt-id')?.value || '',
                                minH,
                                overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
                            };
                        }""")
                        self.assertEqual(mob_sugg["idVal"], "", "Mobile mo must NOT auto-assign dvktEntryId")
                        self.assertGreaterEqual(mob_sugg["count"], 1)
                        self.assertLessEqual(mob_sugg["count"], 5)
                        self.assertGreaterEqual(mob_sugg["minH"], 44.0)
                        self.assertFalse(mob_sugg["overflow"], f"Mobile suggestions overflow: {mob_sugg}")

                        page.locator('#surg-std-dvkt-suggestions .surg-std-sugg-btn').first.click()
                        page.wait_for_selector('#surg-std-dvkt-selected-card', state="visible", timeout=5000)
                        mob_sel = page.evaluate("""() => {
                            const card = document.getElementById('surg-std-dvkt-selected-card');
                            const btn = document.getElementById('surg-std-dvkt-change-btn');
                            const picker = document.getElementById('surg-std-dvkt-picker');
                            return {
                                cardText: card ? card.innerText : '',
                                changeBtnH: btn ? btn.getBoundingClientRect().height : 0,
                                pickerHidden: picker ? picker.hidden : false,
                                overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
                            };
                        }""")
                        self.assertTrue(mob_sel["pickerHidden"])
                        self.assertIn("ĐÃ CHỌN XONG", mob_sel["cardText"])
                        self.assertGreaterEqual(mob_sel["changeBtnH"], 44.0)
                        self.assertFalse(mob_sel["overflow"], f"Mobile selected card overflow: {mob_sel}")
                        page.locator('#surg-std-dvkt-change-btn').click()
                        page.locator('#surg-std-dvkt-clear-btn').click()
                        page.locator('#modal input[name="method"]').fill("")

                    # Switch to nsth -> notice & std dvkt box hidden; switch to noisoi -> visible; robot -> rbt visible, std hidden
                    page.locator('.surg-approach-btn[data-approach="nsth"]').click()
                    self.assertTrue(page.locator('#surg-std-notice-host').is_hidden())
                    self.assertTrue(page.locator('#surg-std-dvkt-host').is_hidden())
                    page.locator('.surg-approach-btn[data-approach="robot"]').click()
                    self.assertTrue(page.locator('#surg-rbt-notice-host').is_visible())
                    self.assertTrue(page.locator('#surg-std-notice-host').is_hidden())
                    page.locator('.surg-approach-btn[data-approach="mo"]').click()
                    self.assertTrue(page.locator('#surg-std-notice-host').is_visible())
                    self.assertTrue(page.locator('#surg-std-dvkt-host').is_visible())

                    if br_name == "chromium" and vw == 1280:
                        # (b) FEAT-327: NO auto-assign on "Phẫu thuật cắt trĩ bằng dao siêu âm" -> shows <= 5 inline suggestions with MO-137 first
                        tag = "E2E_AUTO_CAT_TRI"
                        page.locator('#modal input[name="patientName"]').fill(f"NGUYEN VAN {tag}")
                        page.locator('#modal input[name="birthYear"]').fill("1980")
                        page.locator('#modal input[name="method"]').fill("Phẫu thuật cắt trĩ bằng dao siêu âm")
                        page.wait_for_selector('#surg-std-dvkt-suggestions .surg-std-sugg-btn', state="visible", timeout=5000)
                        sugg_state = page.evaluate("""() => {
                            const btns = Array.from(document.querySelectorAll('#surg-std-dvkt-suggestions .surg-std-sugg-btn'));
                            return {
                                idVal: document.getElementById('surg-std-dvkt-id')?.value || '',
                                selHidden: document.getElementById('surg-std-dvkt-selected-card')?.hidden,
                                pickerHidden: document.getElementById('surg-std-dvkt-picker')?.hidden,
                                count: btns.length,
                                ids: btns.map(b => b.getAttribute('data-std-sugg-eid')),
                                badgeText: document.querySelector('#surg-std-dvkt-box [data-std-dvkt-badge="1"]')?.innerText || '',
                            };
                        }""")
                        self.assertEqual(sugg_state["idVal"], "")
                        self.assertTrue(sugg_state["selHidden"])
                        self.assertFalse(sugg_state["pickerHidden"])
                        self.assertGreaterEqual(sugg_state["count"], 1)
                        self.assertLessEqual(sugg_state["count"], 5)
                        self.assertEqual(sugg_state["ids"][0], "MO-137")
                        self.assertIn("Chưa chọn", sugg_state["badgeText"])

                        # Tap suggestion MO-137 -> shows green selected card & collapses search/suggestions
                        page.locator('#surg-std-dvkt-suggestions .surg-std-sugg-btn[data-std-sugg-eid="MO-137"]').click()
                        page.wait_for_selector('#surg-std-dvkt-selected-card', state="visible", timeout=5000)
                        sel_state = page.evaluate("""() => ({
                            idVal: document.getElementById('surg-std-dvkt-id')?.value || '',
                            cardText: document.getElementById('surg-std-dvkt-selected-card')?.innerText || '',
                            pickerHidden: document.getElementById('surg-std-dvkt-picker')?.hidden,
                            badgeText: document.querySelector('#surg-std-dvkt-box [data-std-dvkt-badge="1"]')?.innerText || '',
                        })""")
                        self.assertEqual(sel_state["idVal"], "MO-137")
                        self.assertTrue(sel_state["pickerHidden"])
                        self.assertIn("ĐÃ CHỌN XONG", sel_state["cardText"])
                        self.assertIn("MO-137", sel_state["cardText"])
                        self.assertIn("PT-II", sel_state["cardText"])
                        self.assertIn("✓ Đã chọn · MO-137 · PT-II", sel_state["badgeText"])

                        # (c) 1-tap quick detail chip keeps MO-137 locked while updating method text
                        self.assertTrue(page.locator('#surg-clinical-detail-chips').is_visible())
                        page.locator('#surg-clinical-detail-chips .surg-detail-chip', has_text="Saint Mark").click()
                        self.assertEqual(page.locator('#modal input[name="method"]').input_value(), "Phẫu thuật cắt trĩ Saint Mark")
                        self.assertEqual(page.locator('#surg-std-dvkt-id').input_value(), "MO-137")
                        self.assertEqual(page.locator('#surg-std-dvkt-id').get_attribute("data-user-locked"), "1")
                        self.assertTrue(page.locator('#surg-std-dvkt-selected-card').is_visible())

                        # Save without any blocking dialog
                        page.locator('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="1"]').click()
                        page.locator('#surg-submit-primary-btn').click()
                        page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')", timeout=8000)
                        self.assertEqual(page.locator("#surgery-dvkt-dialog").count(), 0)

                        # Check stored record and Detail Modal 2-line display
                        saved_info = page.evaluate(f"""() => {{
                            const s = Store.getAll('surgeries').find(x => (x.patientName || '').includes('{tag}'));
                            SurgeryPage.viewDetail(s.id);
                            return {{
                                id: s.id,
                                method: s.method,
                                dvktEntryId: s.dvktEntryId,
                                procedureClass: s.procedureClass,
                                detailHtml: document.getElementById('modal')?.innerText || ''
                            }};
                        }}""")
                        self.assertEqual(saved_info["method"], "Phẫu thuật cắt trĩ Saint Mark")
                        self.assertEqual(saved_info["dvktEntryId"], "MO-137")
                        self.assertEqual(saved_info["procedureClass"], "PT-II")
                        self.assertIn("Mã DVKT BVBD", saved_info["detailHtml"])
                        self.assertNotIn("MO-137 · Phẫu thuật cắt trĩ", saved_info["detailHtml"])

                        # (d) Search combobox (accent-insensitive) -> Selected card -> "Đổi mã" -> "Giữ mã cũ" & "Bỏ chọn mã"
                        page.evaluate("() => { Modal.close(); SurgeryPage.openForm(); }")
                        page.wait_for_selector('#modal form[data-autosave-key^="surgery-"]', state="visible", timeout=5000)
                        page.locator('.surg-approach-btn[data-approach="mo"]').click()
                        page.wait_for_selector("#surg-std-dvkt-input", state="visible", timeout=5000)
                        page.locator('#surg-std-dvkt-input').focus()
                        page.locator('#surg-std-dvkt-input').fill("ro hau mon phuc tap")
                        page.wait_for_selector("#surg-std-dvkt-list .surg-std-dvkt-opt", state="visible", timeout=5000)
                        page.locator('#surg-std-dvkt-list .surg-std-dvkt-opt', has_text="MO-145").dispatch_event("mousedown")
                        self.assertEqual(page.locator('#surg-std-dvkt-id').input_value(), "MO-145")
                        self.assertTrue(page.locator('#surg-std-dvkt-selected-card').is_visible())
                        self.assertTrue(page.locator('#surg-std-dvkt-picker').is_hidden())
                        page.locator('#modal input[name="method"]').fill("Cắt mô xơ đường rò đơn giản")
                        page.wait_for_timeout(120)
                        # Chosen MO-145 stays selected when editing method text
                        self.assertEqual(page.locator('#surg-std-dvkt-id').input_value(), "MO-145")
                        self.assertTrue(page.locator('#surg-std-dvkt-selected-card').is_visible())

                        # Click "Đổi mã" -> picker opens with "Giữ mã cũ"; clicking "Giữ mã cũ" restores card for MO-145
                        page.locator('#surg-std-dvkt-change-btn').click()
                        self.assertTrue(page.locator('#surg-std-dvkt-picker').is_visible())
                        self.assertTrue(page.locator('#surg-std-dvkt-cancel-change-btn').is_visible())
                        self.assertTrue(page.locator('#surg-std-dvkt-clear-btn').is_visible())
                        page.locator('#surg-std-dvkt-cancel-change-btn').click()
                        self.assertEqual(page.locator('#surg-std-dvkt-id').input_value(), "MO-145")
                        self.assertTrue(page.locator('#surg-std-dvkt-selected-card').is_visible())

                        # (e) Unclick to empty ("Bỏ chọn mã") -> #surgery-dvkt-dialog -> Outside Catalog escape hatch
                        page.locator('#surg-std-dvkt-change-btn').click()
                        page.locator('#surg-std-dvkt-clear-btn').click()
                        self.assertEqual(page.locator('#surg-std-dvkt-id').input_value(), "")
                        page.locator('#modal input[name="patientName"]').fill("NGUYEN VAN NGOAI DANH MUC UI")
                        page.locator('#modal input[name="birthYear"]').fill("1975")
                        page.locator('#modal input[name="method"]').fill("Kỹ thuật tạo hình cơ thắt cải tiến XYZ")
                        page.locator('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="1"]').click()
                        page.locator('#surg-submit-primary-btn').click()
                        page.wait_for_selector("#surgery-dvkt-dialog", state="visible", timeout=5000)
                        dlg_txt = page.locator("#surgery-dvkt-dialog").inner_text()
                        self.assertIn("giữ nguyên 100%", dlg_txt)
                        self.assertIn("không tự gán mã DVKT", dlg_txt)
                        self.assertLessEqual(page.locator('#surg-dvkt-list .surg-dvkt-item').count(), 5)
                        self.assertNotIn("btn-primary", page.locator('#surg-dvkt-keep-custom-btn').get_attribute("class") or "")
                        page.locator('#surg-dvkt-keep-custom-btn').click()
                        page.wait_for_selector("#surgery-outside-confirm-dialog", state="visible", timeout=5000)
                        # Reason < 5 chars is blocked by validation error
                        page.locator('#surg-outside-reason-input').fill("abc")
                        page.locator('#surg-outside-confirm-submit-btn').click()
                        self.assertTrue(page.locator('#surg-outside-reason-err').is_visible())
                        page.locator('#surg-outside-reason-input').fill("Kỹ thuật tạo hình cơ thắt cải tiến ngoài danh mục")
                        page.locator('#surg-outside-confirm-submit-btn').click()
                        page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')", timeout=8000)

                        # (f) Edit legacy case: preserves custom method text, does NOT auto-assign, and reopening after save shows green card
                        page.evaluate(f"() => {{ SurgeryPage.openForm({self.legacy_case_id}); }}")
                        page.wait_for_selector("#surg-std-dvkt-box", state="visible", timeout=5000)
                        self.assertEqual(page.locator('#modal input[name="method"]').input_value(), "Cắt trĩ phương pháp riêng lịch sử")
                        self.assertEqual(page.locator('#surg-std-dvkt-id').input_value(), "")
                        self.assertTrue(page.locator('#surg-std-dvkt-selected-card').is_hidden())
                        page.locator('#surg-std-dvkt-input').focus()
                        page.locator('#surg-std-dvkt-input').fill("MO-137")
                        page.wait_for_selector('#surg-std-dvkt-list .surg-std-dvkt-opt[data-std-eid="MO-137"]', state="visible", timeout=5000)
                        page.locator('#surg-std-dvkt-list .surg-std-dvkt-opt[data-std-eid="MO-137"]').dispatch_event("mousedown")
                        self.assertTrue(page.locator('#surg-std-dvkt-selected-card').is_visible())
                        page.locator('#surg-submit-primary-btn').click()
                        page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')", timeout=8000)
                        leg_after = page.evaluate(f"""() => {{
                            const s = Store.getAll('surgeries').find(x => x.id === {self.legacy_case_id});
                            SurgeryPage.openForm({self.legacy_case_id});
                            return {{
                                method: s?.method,
                                dvktEntryId: s?.dvktEntryId,
                                procedureClass: s?.procedureClass,
                                reopenCardVisible: !document.getElementById('surg-std-dvkt-selected-card')?.hidden,
                                reopenPickerHidden: document.getElementById('surg-std-dvkt-picker')?.hidden,
                            }};
                        }}""")
                        self.assertEqual(leg_after["method"], "Cắt trĩ phương pháp riêng lịch sử")
                        self.assertEqual(leg_after["dvktEntryId"], "MO-137")
                        self.assertEqual(leg_after["procedureClass"], "PT-II")
                        self.assertTrue(leg_after["reopenCardVisible"])
                        self.assertTrue(leg_after["reopenPickerHidden"])

                        # Stats verification on lazy-loaded SurgeryStatsPage (PT-II for chosen MO-137 + Chưa xếp loại for OUTSIDE_CATALOG)
                        page.evaluate("() => { Modal.close(); App.navigate('surgery-stats'); }")
                        page.wait_for_function("() => typeof SurgeryStatsPage !== 'undefined'", timeout=10000)
                        stats_check = page.evaluate(f"""() => {{
                            const sAuto = Store.getAll('surgeries').find(x => (x.patientName || '').includes('{tag}'));
                            const sOut = Store.getAll('surgeries').find(x => (x.patientName || '').includes('NGOAI DANH MUC UI'));
                            return {{
                                autoRank: SurgeryStatsPage.resolveCaseColumnRankAndDvkt(sAuto).rankBucket,
                                outEntryId: sOut?.dvktEntryId,
                                outMethod: sOut?.method,
                                outRank: SurgeryStatsPage.resolveCaseColumnRankAndDvkt(sOut).rankBucket,
                            }};
                        }}""")
                        self.assertEqual(stats_check["autoRank"], "PT-II")
                        self.assertEqual(stats_check["outMethod"], "Kỹ thuật tạo hình cơ thắt cải tiến XYZ")
                        self.assertEqual(stats_check["outEntryId"], "OUTSIDE_CATALOG")
                        self.assertEqual(stats_check["outRank"], "Chưa xếp loại")
                        out_reason_saved = page.evaluate("""() => {
                            const s = Store.getAll('surgeries').find(x => (x.patientName || '').includes('NGOAI DANH MUC UI'));
                            return s ? s.dvktOutsideReason : '';
                        }""")
                        self.assertEqual(out_reason_saved, "Kỹ thuật tạo hình cơ thắt cải tiến ngoài danh mục")

                        # (g) Duyệt mổ Step 1 shows synced 3-step notice (no stale auto-assign wording), #sap-std-2layer-box & '321 kỹ thuật'
                        page.evaluate(f"""async () => {{
                            Modal.close();
                            await App.navigate('surgery-approval');
                            await SurgeryApprovalPage.ensureCatalogLoaded();
                            await SurgeryApprovalPage.openCaseModal({self.mo_approval_case_id}, {{ viewMode: 'steps' }});
                        }}""")
                        page.wait_for_selector("#sap-std-2layer-box", state="visible", timeout=10000)
                        sap_txt = page.locator("#sap-f-catalog").inner_text()
                        self.assertIn("321 kỹ thuật", sap_txt)
                        self.assertIn("không tự gán", sap_txt)
                        self.assertIn("MO-074", sap_txt)
                        self.assertIn("MO-SUP-01", sap_txt)
                        self.assertNotIn("tự động ghép mã", sap_txt)
                        self.assertEqual(page.locator("#sap-f-catalog .surg-rbt-update-notice").count(), 1)
                        self.assertEqual(page.locator("#sap-f-catalog .surg-rbt-notice-x, #sap-f-catalog .surg-rbt-notice-dismiss-btn").count(), 0)

                        # (h) Verify SurgeryTutorial keeps 3 steps, synced guide wording & 0 banned jargon
                        tut_info = page.evaluate("""() => ({
                            len: SurgeryTutorial.getSteps().length,
                            step2Title: SurgeryTutorial.getSteps()[1]?.title || '',
                            step2Desc: SurgeryTutorial.getSteps()[1]?.desc || '',
                            dump: JSON.stringify(SurgeryTutorial.getSteps())
                        })""")
                        self.assertEqual(tut_info["len"], 3)
                        self.assertIn("5 mã gợi ý", tut_info["step2Desc"])
                        self.assertIn("MO-074", tut_info["step2Desc"])
                        self.assertIn("MO-SUP-01", tut_info["step2Desc"])
                        self.assertNotIn("tự ghép Mã DVKT", tut_info["step2Desc"])
                        self.assertIsNone(re.search(r"(Ctrl/Cmd\+Enter|Server ACK|kiểm tra trùng 2 tầng|liên thông 2 chiều|Zero-Local-PHI|\bslot\b)", tut_info["dump"], re.I))

                        # (i) FEAT-331: Synonyms (MO-003, MO-074, MO-SUP-01), 2-layer Outside Guard Top-3 recovery, and Generic Detail Save Prompt
                        feat331_sugg = page.evaluate("""() => {
                            const g = SurgeryPage._suggestTopStandardDvkt('Mổ mở, mở dạ dày nuôi ăn', 'K thực quản', 'mo', 5).map(x => x.catalogEntryId);
                            const ileo = SurgeryPage._suggestTopStandardDvkt('Đóng hồi tràng ra da', 'Hồi tràng ra da', 'mo', 5).map(x => x.catalogEntryId);
                            const hmnt = SurgeryPage._suggestTopStandardDvkt('Mổ mở đóng hậu môn nhân tạo đại tràng', '', 'mo', 5).map(x => x.catalogEntryId);
                            return { g, ileo, hmnt };
                        }""")
                        self.assertIn("MO-003", feat331_sugg["g"], feat331_sugg)
                        self.assertEqual(feat331_sugg["ileo"][0], "MO-074", feat331_sugg)
                        self.assertEqual(feat331_sugg["hmnt"][0], "MO-SUP-01", feat331_sugg)

                        # Outside-Catalog Top-3 recovery on PTNS cắt trước thấp -> picks PTNS-218 directly
                        page.evaluate("() => { App.navigate('surgery'); }")
                        page.wait_for_selector("#surgery-page", state="visible", timeout=6000)
                        page.evaluate("() => { SurgeryPage.openForm(); }")
                        page.wait_for_selector('#modal form[data-autosave-key^="surgery-"]', state="visible", timeout=5000)
                        page.locator('.surg-approach-btn[data-approach="noisoi"]').click()
                        page.locator('#modal input[name="diagnosis"]').fill("K trực tràng giữa")
                        page.locator('#modal input[name="method"]').fill("Phẫu thuật nội soi cắt trước thấp")
                        page.locator('#surg-std-dvkt-outside-btn').click()
                        page.wait_for_selector("#surgery-outside-confirm-dialog", state="visible", timeout=5000)
                        guard_layout = page.evaluate("""() => {
                            const btns = Array.from(document.querySelectorAll('#surgery-outside-confirm-dialog button, #surgery-outside-confirm-dialog input'));
                            const minH = Math.min(...btns.map(b => b.getBoundingClientRect().height));
                            return {
                                top3Ids: Array.from(document.querySelectorAll('#surgery-outside-confirm-dialog .surg-outside-top3-btn')).map(b => b.dataset.outsidePickEid),
                                minH,
                                overflow: document.documentElement.scrollWidth - window.innerWidth,
                            };
                        }""")
                        self.assertIn("PTNS-218", guard_layout["top3Ids"], guard_layout)
                        self.assertGreaterEqual(guard_layout["minH"], 44, guard_layout)
                        self.assertLessEqual(guard_layout["overflow"], 0, guard_layout)
                        page.locator('#surgery-outside-confirm-dialog .surg-outside-top3-btn[data-outside-pick-eid="PTNS-218"]').click()
                        page.wait_for_selector("#surgery-outside-confirm-dialog", state="detached", timeout=5000)
                        self.assertEqual(page.locator('#surg-std-dvkt-id').input_value(), "PTNS-218")
                        self.assertTrue(page.locator('#surg-std-dvkt-selected-card').is_visible())

                        # Generic DVKT detail prompt: MO-137 with method == officialName -> opens #surgery-detail-confirm-dialog -> 1-tap LHP saves!
                        page.locator('.surg-approach-btn[data-approach="mo"]').click()
                        page.locator('#modal input[name="patientName"]').fill("TRAN VAN CHI TIET LHP")
                        page.locator('#modal input[name="birthYear"]').fill("1972")
                        page.locator('#modal input[name="diagnosis"]').fill("Trĩ hỗn hợp độ III")
                        page.locator('#modal input[name="method"]').fill("Phẫu thuật cắt trĩ kinh điển có sử dụng dụng cụ hỗ trợ")
                        page.locator('#surg-std-dvkt-input').focus()
                        page.locator('#surg-std-dvkt-input').fill("MO-137")
                        page.wait_for_selector('#surg-std-dvkt-list .surg-std-dvkt-opt[data-std-eid="MO-137"]', state="visible", timeout=5000)
                        page.locator('#surg-std-dvkt-list .surg-std-dvkt-opt[data-std-eid="MO-137"]').dispatch_event("mousedown")
                        page.locator('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="1"]').click()
                        page.locator('#surg-submit-primary-btn').click()
                        page.wait_for_selector("#surgery-detail-confirm-dialog", state="visible", timeout=5000)
                        detail_audit = page.evaluate("""() => {
                            const btns = Array.from(document.querySelectorAll('#surgery-detail-confirm-dialog button'));
                            return {
                                minH: Math.min(...btns.map(b => b.getBoundingClientRect().height)),
                                overflow: document.documentElement.scrollWidth - window.innerWidth,
                            };
                        }""")
                        self.assertGreaterEqual(detail_audit["minH"], 44, detail_audit)
                        self.assertLessEqual(detail_audit["overflow"], 0, detail_audit)
                        page.locator('#surgery-detail-confirm-dialog .surg-detail-confirm-opt', has_text="Laser (LHP)").click()
                        page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')", timeout=8000)
                        lhp_saved = page.evaluate("""() => {
                            const s = Store.getAll('surgeries').find(x => (x.patientName || '').includes('CHI TIET LHP'));
                            return s ? { method: s.method, dvktEntryId: s.dvktEntryId } : null;
                        }""")
                        self.assertIsNotNone(lhp_saved)
                        self.assertIn("Laser (LHP)", lhp_saved["method"])
                        self.assertEqual(lhp_saved["dvktEntryId"], "MO-137")

                        # Soft fallback: 'Giữ nguyên tên DVKT & Lưu' does NOT hard-block when needed
                        page.evaluate("() => { SurgeryPage.openForm(); }")
                        page.wait_for_selector('#modal form[data-autosave-key^="surgery-"]', state="visible", timeout=5000)
                        page.locator('.surg-approach-btn[data-approach="mo"]').click()
                        page.locator('#modal input[name="patientName"]').fill("TRAN VAN GIU NGUYEN DVKT")
                        page.locator('#modal input[name="birthYear"]').fill("1973")
                        page.locator('#modal input[name="diagnosis"]').fill("Trĩ độ III")
                        page.locator('#modal input[name="method"]').fill("Phẫu thuật cắt trĩ kinh điển có sử dụng dụng cụ hỗ trợ")
                        page.locator('#surg-std-dvkt-input').focus()
                        page.locator('#surg-std-dvkt-input').fill("MO-137")
                        page.wait_for_selector('#surg-std-dvkt-list .surg-std-dvkt-opt[data-std-eid="MO-137"]', state="visible", timeout=5000)
                        page.locator('#surg-std-dvkt-list .surg-std-dvkt-opt[data-std-eid="MO-137"]').dispatch_event("mousedown")
                        page.locator('#surg-doc-chips-mainSurgeon .surg-doc-chip[data-doc-id="1"]').click()
                        page.locator('#surg-submit-primary-btn').click()
                        page.wait_for_selector("#surgery-detail-confirm-dialog", state="visible", timeout=5000)
                        page.locator('#surg-detail-confirm-keep-btn').click()
                        page.wait_for_function("() => !document.getElementById('modal-overlay')?.classList.contains('active')", timeout=8000)

                    self.assertEqual(cerr, [], f"Console errors: {cerr}")
                    self.assertEqual(perr, [], f"Page errors: {perr}")
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
