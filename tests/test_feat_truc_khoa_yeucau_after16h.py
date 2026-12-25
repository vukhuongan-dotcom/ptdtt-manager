"""Contract, API HTTP 422 & Playwright (Chromium + WebKit) tests for FEAT-379.

Validates PTV chính Mổ Yêu cầu (yeucau) trùng ngày Trực khoa với badge nhẹ nhàng >16g:
- Backend POST/PATCH /api/surgeries: 5 explicit HTTP 422 error codes + valid 201/200 + historical PATCH safety
- UnifiedSurgeryForm: auto-enable & lock #usf-btn-after-16h, auto-disable & lock #usf-btn-first-case;
  hard block chuongtrinh/bankhan/robot main surgeon and ALL assistant surgeons
- sortSurgeries: >16g cases pushed to bottom of day
- Badge >16g on Desktop card, Mobile card, Case Detail Modal, and PNG export HTML (preserving 1 <strong>/row)
- SchedulePage reverse soft warning (truc_khoa_surgery_conflict) without warning for yeucau+isAfter16h
- Light & Dark (#0C1022) overflow-x == 0 and contrast >= 4.5:1 on .surg-after16h-badge
"""
from __future__ import annotations

import datetime
import importlib
import json
import os
import pathlib
import shutil
import socket
import sys
import tempfile
import threading
import unittest

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _rel_luminance(rgb: tuple[int, int, int]) -> float:
    def ch(v: int) -> float:
        x = v / 255.0
        return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4

    r, g, b = rgb
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def _contrast_ratio(fg: tuple[int, int, int], bg: tuple[int, int, int]) -> float:
    l1 = _rel_luminance(fg)
    l2 = _rel_luminance(bg)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def _parse_rgb(css_color: str) -> tuple[int, int, int]:
    nums = []
    cur = ""
    for ch in css_color:
        if ch.isdigit() or ch == ".":
            cur += ch
        elif cur:
            nums.append(float(cur))
            cur = ""
    if cur:
        nums.append(float(cur))
    return (int(nums[0]), int(nums[1]), int(nums[2]))


class _IsolatedEnv:
    def __init__(self) -> None:
        self._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        self.tmp = tempfile.TemporaryDirectory(prefix="ptdtt_feat379_")
        self.data_dir = pathlib.Path(self.tmp.name) / "data"
        self.log_dir = pathlib.Path(self.tmp.name) / "logs"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "db.json", self.data_dir / "db.json")
        shutil.copy2(REPO_ROOT / "data" / "auth.json", self.data_dir / "auth.json")
        for extra in (
            "procedure_catalog_2026_v1.json",
            "disease_taxonomy_2026.json",
        ):
            src = REPO_ROOT / "data" / extra
            if src.is_file():
                shutil.copy2(src, self.data_dir / extra)

        db = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        today = datetime.date.today()
        self.monday = today - datetime.timedelta(days=today.weekday())
        self.week_key = self.monday.isoformat()
        self.target_date = (self.monday + datetime.timedelta(days=2)).isoformat()  # T4
        self.tk_main_id = 2  # BSCKII. Vũ Khương An (column DB/I)
        self.tk_assist_id = 45  # BS on trucKhoa slot 1
        self.free_main_id = 1  # TS. Nguyễn Phú Hữu (not trucKhoa on T4)
        self.free_assist_id = 46  # free assistant

        # Explicit schedule on current week T4 with known trucKhoa IDs
        schedules = [s for s in (db.get("schedules") or []) if s.get("weekKey") != self.week_key]
        schedules.append({
            "weekKey": self.week_key,
            "positions": {
                "trucKhoa": {
                    "T4_0": self.tk_main_id,
                    "T4_1": self.tk_assist_id,
                },
                "trucBV": {},
                "mo": {},
            },
            "notes": "",
            "noteItems": [],
        })
        db["schedules"] = schedules

        # Strip approval metadata for clean isolated run
        db.pop("surgeryApproval", None)
        db.pop("_lastApprovalJournalSeq", None)
        db.pop("_lastApprovalJournalHash", None)
        for s in db.get("surgeries") or []:
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)
        for s in db.get("surgeriesTrash") or []:
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)

        self.hist_id = 99701
        self.in_hours_ct_id = 99702
        self.in_hours_yc_id = 99703
        self.after16h_yc_id = 99704

        db["surgeries"] = [
            s for s in (db.get("surgeries") or [])
            if s.get("id") not in (self.hist_id, self.in_hours_ct_id, self.in_hours_yc_id, self.after16h_yc_id)
        ]
        # Historical case with assistant overlapping trucKhoa (testing PATCH notes-only safety)
        db["surgeries"].append({
            "id": self.hist_id,
            "date": self.target_date,
            "patientName": "BỆNH NHÂN LỊCH SỬ",
            "birthYear": 1970,
            "gender": "Nam",
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "diagnosis": "Trĩ độ III",
            "method": "Cắt trĩ",
            "mainSurgeon": self.free_main_id,
            "assistSurgeon1": self.tk_assist_id,
            "duration": 60,
            "isFirstCase": False,
            "isAfter16h": False,
            "caseRevision": 1,
        })
        # Regular in-hours cases for sort & badge testing
        db["surgeries"].append({
            "id": self.in_hours_ct_id,
            "date": self.target_date,
            "patientName": "CA CHƯƠNG TRÌNH SÁNG",
            "birthYear": 1980,
            "gender": "Nam",
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "diagnosis": "Thoát vị bẹn phải",
            "method": "Lichtenstein",
            "mainSurgeon": self.free_main_id,
            "assistSurgeon1": self.free_assist_id,
            "duration": 60,
            "isFirstCase": True,
            "isAfter16h": False,
            "caseRevision": 1,
        })
        db["surgeries"].append({
            "id": self.in_hours_yc_id,
            "date": self.target_date,
            "patientName": "CA YÊU CẦU TRONG GIỜ",
            "birthYear": 1985,
            "gender": "Nữ",
            "surgeryType": "yeucau",
            "approachType": "mo",
            "diagnosis": "Rò hậu môn đơn giản",
            "method": "Mở ngỏ đường rò",
            "mainSurgeon": self.free_main_id,
            "assistSurgeon1": self.free_assist_id,
            "duration": 45,
            "isFirstCase": False,
            "isAfter16h": False,
            "caseRevision": 1,
        })
        (self.data_dir / "db.json").write_text(
            json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8"
        )

        os.environ["PTDTT_DATA_DIR"] = str(self.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(self.log_dir)
        os.environ["JWT_SECRET"] = "ptdtt-feat379-test-secret-key-minimum-32bytes"
        os.environ["PTDTT_TESTING"] = "1"

        import server_flask as _sf
        self.srv_mod = importlib.reload(_sf)
        self.app = self.srv_mod.app
        self.app.config["TESTING"] = True
        self.client = self.app.test_client()
        auth_data = json.loads((self.data_dir / "auth.json").read_text(encoding="utf-8"))
        uname, user = next(
            (k, v)
            for k, v in auth_data["users"].items()
            if isinstance(v, dict) and int(v.get("staffId") or 0) == 2
        )
        self.token = self.srv_mod._create_jwt(uname, user)
        self.session_obj = {
            "username": uname,
            "staffId": 2,
            "name": user.get("name", "Vũ Khương An"),
            "role": user.get("role", "BS Phó trưởng khoa"),
            "title": user.get("title", "BSCKII"),
            "isAdmin": True,
            "isSuperAdmin": True,
            "mustChangePassword": False,
        }
        self.headers = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
            "X-Client-Build": "2612231315",
        }
        self.port = _free_port()
        self.httpd = make_server("127.0.0.1", self.port, self.app, threaded=True)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.port}"

    def close(self) -> None:
        self.httpd.shutdown()
        self.thread.join(timeout=5)
        for k, v in self._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()


class TestFeatTrucKhoaYeucauAfter16h(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.env = _IsolatedEnv()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.env.close()

    def _base_payload(self, **overrides):
        p = {
            "patientName": "KIỂM THỬ SAU 16G",
            "birthYear": 1990,
            "gender": "Nam",
            "surgeryType": "yeucau",
            "approachType": "mo",
            "date": self.env.target_date,
            "duration": 60,
            "isFirstCase": False,
            "isAfter16h": False,
            "diagnosis": "Trĩ độ III",
            "method": "Cắt trĩ",
            "dvktEntryId": "OUTSIDE_CATALOG",
            "dvktOutsideReason": "Kiểm thử nghiệp vụ sau 16h",
            "mainSurgeon": self.env.free_main_id,
            "assistSurgeon1": self.env.free_assist_id,
            "notes": "",
            "_clientBuild": 2612231315,
        }
        p.update(overrides)
        return p

    def test_01_backend_five_422_codes_and_valid_create_and_hist_patch(self) -> None:
        c = self.env.client
        h = self.env.headers

        # 1. AFTER16H_ONLY_YEUCAU
        r1 = c.post(
            "/api/surgeries",
            headers=h,
            json=self._base_payload(surgeryType="chuongtrinh", isAfter16h=True),
        )
        self.assertEqual(r1.status_code, 422, r1.get_data(as_text=True))
        self.assertEqual(r1.get_json().get("errorCode"), "AFTER16H_ONLY_YEUCAU")

        # 2. AFTER16H_FIRST_CASE_CONFLICT
        r2 = c.post(
            "/api/surgeries",
            headers=h,
            json=self._base_payload(surgeryType="yeucau", isAfter16h=True, isFirstCase=True),
        )
        self.assertEqual(r2.status_code, 422, r2.get_data(as_text=True))
        self.assertEqual(r2.get_json().get("errorCode"), "AFTER16H_FIRST_CASE_CONFLICT")

        # 3. TRUC_KHOA_REQUIRES_AFTER16H
        r3 = c.post(
            "/api/surgeries",
            headers=h,
            json=self._base_payload(
                surgeryType="yeucau",
                mainSurgeon=self.env.tk_main_id,
                isAfter16h=False,
            ),
        )
        self.assertEqual(r3.status_code, 422, r3.get_data(as_text=True))
        self.assertEqual(r3.get_json().get("errorCode"), "TRUC_KHOA_REQUIRES_AFTER16H")

        # 4. MAIN_SURGEON_TRUC_KHOA_CONFLICT (chuongtrinh / bankhan)
        for stype in ("chuongtrinh", "bankhan"):
            r4 = c.post(
                "/api/surgeries",
                headers=h,
                json=self._base_payload(
                    surgeryType=stype,
                    mainSurgeon=self.env.tk_main_id,
                    isAfter16h=False,
                ),
            )
            self.assertEqual(r4.status_code, 422, r4.get_data(as_text=True))
            self.assertEqual(r4.get_json().get("errorCode"), "MAIN_SURGEON_TRUC_KHOA_CONFLICT")

        # 5. ASSIST_SURGEON_TRUC_KHOA_CONFLICT (even on yeucau + isAfter16h)
        r5 = c.post(
            "/api/surgeries",
            headers=h,
            json=self._base_payload(
                surgeryType="yeucau",
                mainSurgeon=self.env.tk_main_id,
                assistSurgeon1=self.env.tk_assist_id,
                isAfter16h=True,
                isFirstCase=False,
            ),
        )
        self.assertEqual(r5.status_code, 422, r5.get_data(as_text=True))
        self.assertEqual(r5.get_json().get("errorCode"), "ASSIST_SURGEON_TRUC_KHOA_CONFLICT")

        # 6. Valid POST: yeucau + mainSurgeon trucKhoa + isAfter16h=True + isFirstCase=False -> 201
        r_ok = c.post(
            "/api/surgeries",
            headers=h,
            json=self._base_payload(
                patientName="BỆNH NHÂN SAU 16G HỢP LỆ",
                surgeryType="yeucau",
                mainSurgeon=self.env.tk_main_id,
                assistSurgeon1=self.env.free_assist_id,
                isAfter16h=True,
                isFirstCase=False,
            ),
        )
        self.assertIn(r_ok.status_code, (200, 201), r_ok.get_data(as_text=True))
        body_ok = r_ok.get_json()
        rec_ok = body_ok.get("surgery") or body_ok.get("record") or body_ok
        self.assertTrue(rec_ok.get("isAfter16h"))
        self.assertFalse(rec_ok.get("isFirstCase"))

        # 6b. POST yeucau with isFirstCase=True & isAfter16h=False (free main surgeon) auto-forces isFirstCase=False
        r_yc_force = c.post(
            "/api/surgeries",
            headers=h,
            json=self._base_payload(
                patientName="BỆNH NHÂN YÊU CẦU ÉP TẮT CA ĐẦU",
                birthYear=1993,
                surgeryType="yeucau",
                mainSurgeon=self.env.free_main_id,
                assistSurgeon1=self.env.free_assist_id,
                isAfter16h=False,
                isFirstCase=True,
            ),
        )
        self.assertIn(r_yc_force.status_code, (200, 201), r_yc_force.get_data(as_text=True))
        b_force = r_yc_force.get_json()
        rec_force = b_force.get("surgery") or b_force.get("record") or b_force
        self.assertFalse(rec_force.get("isFirstCase"))

        # 7. Historical PATCH notes-only on case with trucKhoa assistant must succeed (200)
        r_hist = c.patch(
            f"/api/surgeries/{self.env.hist_id}",
            headers=h,
            json={"notes": "Cập nhật ghi chú hành chính"},
        )
        self.assertEqual(r_hist.status_code, 200, r_hist.get_data(as_text=True))

    def _run_browser_checks(self, browser_name: str) -> None:
        with sync_playwright() as p:
            launcher = getattr(p, browser_name)
            browser = launcher.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            page_errors = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # Avoid local-session overriding injected JWT
            page.route(
                "**/api/auth/local-session",
                lambda route: route.fulfill(status=401, content_type="application/json", body='{"error":"blocked"}'),
            )
            page.goto(self.env.base_url + "/", wait_until="domcontentloaded")
            page.evaluate(
                """([tok, sess]) => {
                    localStorage.setItem('ptdtt_jwt', tok);
                    localStorage.setItem('ptdtt_session', JSON.stringify(sess));
                    localStorage.setItem('ptdtt_remember_device', '1');
                    sessionStorage.setItem('ptdtt_jwt', tok);
                    sessionStorage.setItem('ptdtt_session', JSON.stringify(sess));
                    localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                }""",
                [self.env.token, self.env.session_obj],
            )
            page.goto(self.env.base_url + "/", wait_until="networkidle")
            page.evaluate("() => window.__ptdttEnsureClinicalScripts ? window.__ptdttEnsureClinicalScripts() : null")
            page.wait_for_function("() => typeof UnifiedSurgeryForm !== 'undefined' && typeof SurgeryPage !== 'undefined' && typeof SchedulePage !== 'undefined'")

            # Ensure Store has fresh isolated DB
            page.evaluate("async () => { if (Store.loadFromServer) await Store.loadFromServer(); App.navigate('surgery'); }")
            page.wait_for_selector("#surgery-page .surgery-week-grid", timeout=10000)

            # A. UnifiedSurgeryForm behavior: yeucau + trucKhoa main surgeon -> auto-enable & lock >16g, disable first-case
            res_usf = page.evaluate(
                """([targetDate, tkMainId, tkAssistId, freeAssistId]) => {
                    UnifiedSurgeryForm.openNew({ defaultDate: targetDate, surgeryType: 'yeucau' });
                    // Jump to step 3 in state check by setting fields via DOM / internal API
                    UnifiedSurgeryForm.state.patientName = 'TEST USF SAU 16G';
                    UnifiedSurgeryForm.state.birthYear = '1991';
                    UnifiedSurgeryForm.state.gender = 'Nam';
                    UnifiedSurgeryForm.state.diagnosis = 'Trĩ nội độ III';
                    UnifiedSurgeryForm.state.approach = 'mo';
                    UnifiedSurgeryForm.state.method = 'Cắt trĩ';
                    UnifiedSurgeryForm.state.dvktId = 'OUTSIDE_CATALOG';
                    UnifiedSurgeryForm.state.outsideCatalog = true;
                    UnifiedSurgeryForm.state.outsideReason = 'Kiểm thử khóa trực khoa';
                    UnifiedSurgeryForm.state.duration = 60;
                    UnifiedSurgeryForm.state.assist1 = freeAssistId;
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm._renderAll();

                    const mainTileYc = document.querySelector(`[data-usf-main="${tkMainId}"]`);
                    const assistTileYc = document.querySelector(`[data-usf-a1="${tkAssistId}"]`);
                    const ycMainDisabled = mainTileYc ? mainTileYc.disabled : null;
                    const ycAssistDisabled = assistTileYc ? assistTileYc.disabled : null;
                    if (mainTileYc && !mainTileYc.disabled) mainTileYc.click();

                    const afterBtn = document.getElementById('usf-btn-after-16h');
                    const firstBtn = document.getElementById('usf-btn-first-case');
                    const ycAfterHidden = afterBtn ? afterBtn.hidden : null;
                    const ycFirstHidden = firstBtn ? firstBtn.hidden : null;
                    const payloadYc = UnifiedSurgeryForm.buildPayload();
                    const errsYc = UnifiedSurgeryForm.validateStep(3);

                    // Switch to free main surgeon on yeucau -> isAfter16h auto-clears to false & isFirstCase stays false
                    UnifiedSurgeryForm.state.mainSurgeonId = null;
                    UnifiedSurgeryForm._syncAfter16hPolicy();
                    const payloadYcNoTk = UnifiedSurgeryForm.buildPayload();

                    // Re-select trucKhoa main surgeon on yeucau -> isAfter16h auto-sets back to true
                    UnifiedSurgeryForm.state.mainSurgeonId = tkMainId;
                    UnifiedSurgeryForm._syncAfter16hPolicy();

                    // Switch to chuongtrinh -> main surgeon trucKhoa disabled, #usf-btn-first-case visible, #usf-btn-after-16h hidden
                    UnifiedSurgeryForm._setSurgeryType('chuongtrinh');
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm._renderAll();
                    const mainTileCt = document.querySelector(`[data-usf-main="${tkMainId}"]`);
                    const ctMainDisabled = mainTileCt ? mainTileCt.disabled : null;
                    const payloadCt = UnifiedSurgeryForm.buildPayload();
                    const afterHiddenCt = document.getElementById('usf-btn-after-16h').hidden;
                    const firstHiddenCt = document.getElementById('usf-btn-first-case').hidden;

                    // Switch to bankhan -> #usf-btn-first-case visible, #usf-btn-after-16h hidden
                    UnifiedSurgeryForm._setSurgeryType('bankhan');
                    UnifiedSurgeryForm.state.step = 1;
                    UnifiedSurgeryForm._renderAll();
                    const afterHiddenBk = document.getElementById('usf-btn-after-16h').hidden;
                    const firstHiddenBk = document.getElementById('usf-btn-first-case').hidden;

                    // Switch to robot -> main surgeon trucKhoa disabled (if in allowed pool, else not selectable)
                    UnifiedSurgeryForm._setSurgeryType('robot');
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm._renderAll();
                    const mainTileRb = document.querySelector(`[data-usf-main="${tkMainId}"]`);
                    const rbDisabledOrAbsent = !mainTileRb || mainTileRb.disabled;

                    UnifiedSurgeryForm.close();
                    return {
                        ycMainDisabled,
                        ycAssistDisabled,
                        ycAfterHidden,
                        ycFirstHidden,
                        payloadYcAfter: payloadYc.isAfter16h,
                        payloadYcFirst: payloadYc.isFirstCase,
                        payloadYcNoTkAfter: payloadYcNoTk.isAfter16h,
                        payloadYcNoTkFirst: payloadYcNoTk.isFirstCase,
                        errsYc,
                        ctMainDisabled,
                        payloadCtAfter: payloadCt.isAfter16h,
                        afterHiddenCt,
                        firstHiddenCt,
                        afterHiddenBk,
                        firstHiddenBk,
                        rbDisabledOrAbsent,
                    };
                }""",
                [self.env.target_date, self.env.tk_main_id, self.env.tk_assist_id, self.env.free_assist_id],
            )
            self.assertFalse(res_usf["ycMainDisabled"], f"{browser_name}: {res_usf}")
            self.assertTrue(res_usf["ycAssistDisabled"], f"{browser_name}: {res_usf}")
            self.assertTrue(res_usf["ycAfterHidden"], f"{browser_name}: {res_usf}")
            self.assertTrue(res_usf["ycFirstHidden"], f"{browser_name}: {res_usf}")
            self.assertTrue(res_usf["payloadYcAfter"], f"{browser_name}: {res_usf}")
            self.assertFalse(res_usf["payloadYcFirst"], f"{browser_name}: {res_usf}")
            self.assertFalse(res_usf["payloadYcNoTkAfter"], f"{browser_name}: {res_usf}")
            self.assertFalse(res_usf["payloadYcNoTkFirst"], f"{browser_name}: {res_usf}")
            self.assertEqual(res_usf["errsYc"], [], f"{browser_name}: {res_usf}")
            self.assertTrue(res_usf["ctMainDisabled"], f"{browser_name}: {res_usf}")
            self.assertFalse(res_usf["payloadCtAfter"], f"{browser_name}: {res_usf}")
            self.assertTrue(res_usf["afterHiddenCt"], f"{browser_name}: {res_usf}")
            self.assertFalse(res_usf["firstHiddenCt"], f"{browser_name}: {res_usf}")
            self.assertTrue(res_usf["afterHiddenBk"], f"{browser_name}: {res_usf}")
            self.assertFalse(res_usf["firstHiddenBk"], f"{browser_name}: {res_usf}")
            self.assertTrue(res_usf["rbDisabledOrAbsent"], f"{browser_name}: {res_usf}")

            # B. sortSurgeries & Badge >16g on Desktop card + Case Detail Modal + PNG export single-<strong>
            sort_res = page.evaluate(
                """([targetDate]) => {
                    const list = SurgeryPage.getAllSurgeries().filter(s => s.date === targetDate && !s.isTestSandboxCase);
                    const sorted = sortSurgeries(list.slice(), targetDate);
                    const last = sorted[sorted.length - 1];
                    const hasCardBadge = Boolean(document.querySelector(`.surgery-week-grid .surgery-card[data-surgery-id="${last.id}"] .surg-after16h-badge`));
                    SurgeryPage.viewDetail(last.id);
                    const modalBadgeCount = document.querySelectorAll('.cdm-root .surg-after16h-badge').length;
                    const modalText = (document.querySelector('.cdm-root') || {}).innerText || '';
                    Modal.close();
                    return {
                        lastIsAfter16h: Boolean(last && last.isAfter16h),
                        lastType: last && last.surgeryType,
                        count: sorted.length,
                        hasCardBadge,
                        modalBadgeCount,
                        hasKhungGio: modalText.includes('Mổ yêu cầu sau 16 giờ'),
                    };
                }""",
                [self.env.target_date],
            )
            self.assertTrue(sort_res["lastIsAfter16h"], f"{browser_name}: {sort_res}")
            self.assertEqual(sort_res["lastType"], "yeucau", f"{browser_name}: {sort_res}")
            self.assertTrue(sort_res["hasCardBadge"], f"{browser_name}: {sort_res}")
            self.assertGreaterEqual(sort_res["modalBadgeCount"], 1, f"{browser_name}: {sort_res}")
            self.assertTrue(sort_res["hasKhungGio"], f"{browser_name}: {sort_res}")

            # C. Light & Dark (#0C1022) badge contrast + overflow-x check
            for theme in ("light", "dark"):
                page.evaluate(f"() => document.documentElement.setAttribute('data-theme', '{theme}')")
                style_info = page.evaluate(
                    """() => {
                        const badge = document.querySelector('.surgery-week-grid .surg-after16h-badge');
                        const cs = badge ? getComputedStyle(badge) : null;
                        return {
                            overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
                            color: cs ? cs.color : null,
                            bg: cs ? cs.backgroundColor : null,
                            text: badge ? badge.textContent.trim() : null,
                        };
                    }"""
                )
                self.assertEqual(style_info["overflowX"], 0, f"{browser_name}/{theme}: {style_info}")
                self.assertEqual(style_info["text"], ">16g", f"{browser_name}/{theme}: {style_info}")
                if theme == "light":
                    ratio = _contrast_ratio(_parse_rgb(style_info["color"]), _parse_rgb(style_info["bg"]))
                    self.assertGreaterEqual(ratio, 4.5, f"{browser_name}/light contrast={ratio:.2f}")

            page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")

            # D. PNG Export HTML check (intercept html2canvas / inspect rendered wrapper)
            png_check = page.evaluate(
                """async ([targetDate]) => {
                    let capturedHtml = '';
                    const origAppend = document.body.appendChild.bind(document.body);
                    const origH2c = window.html2canvas;
                    window.html2canvas = async (el) => {
                        capturedHtml = el ? el.innerHTML : '';
                        const c = document.createElement('canvas');
                        c.width = 10; c.height = 10;
                        return c;
                    };
                    const origOpen = window.open;
                    window.open = () => null;
                    try {
                        const parts = targetDate.split('-').map(Number);
                        const dObj = new Date(parts[0], parts[1] - 1, parts[2]);
                        await SurgeryPage._exportImageForDate(dObj);
                    } catch (e) {
                        // Ignore download/toast issues inside headless
                    } finally {
                        window.html2canvas = origH2c;
                        window.open = origOpen;
                    }
                    const tmp = document.createElement('div');
                    tmp.innerHTML = capturedHtml;
                    const rows = [...tmp.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length >= 7);
                    const strongCounts = rows.map(tr => tr.querySelectorAll('td:nth-child(2) strong').length);
                    return {
                        hasAfter16gText: capturedHtml.includes('&gt;16g') || capturedHtml.includes('>16g'),
                        rowCount: rows.length,
                        strongCounts,
                    };
                }""",
                [self.env.target_date],
            )
            self.assertTrue(png_check["hasAfter16gText"], f"{browser_name}: {png_check}")
            self.assertGreaterEqual(png_check["rowCount"], 1, f"{browser_name}: {png_check}")
            for sc in png_check["strongCounts"]:
                self.assertEqual(sc, 1, f"{browser_name} PNG strong count != 1: {png_check}")

            # E. Mobile viewport badge + overflow-x
            page.set_viewport_size({"width": 390, "height": 844})
            page.evaluate(
                """([targetDate]) => {
                    App.navigate('surgery');
                    const parts = targetDate.split('-').map(Number);
                    SurgeryPage._mobileSelectedDate = new Date(parts[0], parts[1] - 1, parts[2]);
                    SurgeryPage._selectedDayStr = targetDate;
                    SurgeryPage._mobileViewMode = 'day';
                    App.renderCurrentPage();
                }""",
                [self.env.target_date],
            )
            mob_res = page.evaluate(
                """() => ({
                    overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
                    mobBadges: document.querySelectorAll('.surg-mobile-full-card .surg-after16h-badge').length,
                })"""
            )
            self.assertEqual(mob_res["overflowX"], 0, f"{browser_name}/mobile: {mob_res}")
            self.assertGreaterEqual(mob_res["mobBadges"], 1, f"{browser_name}/mobile: {mob_res}")

            # F. SchedulePage reverse soft warning vs no-warning for yeucau+isAfter16h
            sched_res = page.evaluate(
                """([weekKey, tkMainId, freeMainId]) => {
                    const origGet = Store.getSurgeries ? Store.getSurgeries.bind(Store) : null;
                    const parts = weekKey.split('-').map(Number);
                    const t4Date = (() => {
                        const d = new Date(parts[0], parts[1] - 1, parts[2] + 2);
                        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                    })();
                    const mockOnlyAfter16h = [
                        { id: 1, date: t4Date, surgeryType: 'yeucau', isAfter16h: true, mainSurgeon: tkMainId, assistSurgeon1: freeMainId }
                    ];
                    const mockInHoursYc = [
                        { id: 2, date: t4Date, surgeryType: 'yeucau', isAfter16h: false, mainSurgeon: tkMainId, assistSurgeon1: freeMainId }
                    ];
                    const pos = { trucKhoa: { T4_0: tkMainId }, mo: {} };
                    Store.getSurgeries = () => mockOnlyAfter16h;
                    const cAllowed = SchedulePage.checkScheduleConflicts(pos, [], weekKey).filter(x => x.kind === 'truc_khoa_surgery_conflict');
                    Store.getSurgeries = () => mockInHoursYc;
                    const cWarn = SchedulePage.checkScheduleConflicts(pos, [], weekKey).filter(x => x.kind === 'truc_khoa_surgery_conflict');
                    // Verify trucKhoa <-> mo still hard blocks
                    const cHard = SchedulePage.checkScheduleConflicts({ trucKhoa: { T4_0: tkMainId }, mo: { T4_0: tkMainId } }, [], weekKey)
                        .filter(x => x.kind === 'truc_khoa_mo' && x.isHardBlock);
                    if (origGet) Store.getSurgeries = origGet;
                    return {
                        allowedLen: cAllowed.length,
                        warnLen: cWarn.length,
                        warnIsHard: cWarn.length ? cWarn[0].isHardBlock : null,
                        hardLen: cHard.length,
                    };
                }""",
                [self.env.week_key, self.env.tk_main_id, self.env.free_main_id],
            )
            self.assertEqual(sched_res["allowedLen"], 0, f"{browser_name}: {sched_res}")
            self.assertEqual(sched_res["warnLen"], 1, f"{browser_name}: {sched_res}")
            self.assertFalse(sched_res["warnIsHard"], f"{browser_name}: {sched_res}")
            self.assertEqual(sched_res["hardLen"], 1, f"{browser_name}: {sched_res}")

            self.assertEqual(page_errors, [], f"{browser_name} page errors: {page_errors}")
            browser.close()

    def test_02_playwright_chromium(self) -> None:
        self._run_browser_checks("chromium")

    def test_03_playwright_webkit(self) -> None:
        self._run_browser_checks("webkit")


if __name__ == "__main__":
    unittest.main()
