#!/usr/bin/env python3
"""E2E & Contract Regression Suite for BUG-325:
1. BS Quy (staffId=8) vs BS Vĩnh Phú (staffId=7) T5/T6 duty swap (>= 2026-10-26):
   - SSoT _buildFixedPositionsForWeek(weekKey) removes dead-code in getDefaultCellVal(),
     copyFromPrevWeek(), and clearSchedule() so Thursday (T5) TrucKhoa is BS Vĩnh Phú (7)
     and Friday (T6) TrucKhoa is BS Quy (8) — allowing BS Quy as Robot assistant on Thursday!
2. Empty doctor stub weeks (like ĐD Trưởng creating next week's trucDD/trucHL or Robot sync
   creating positions:{}) still auto-populate fixed doctor positions via _shouldFallbackToDefaultPos().
3. copyFromPrevWeek() preserves target week's trucDD/trucHL and target week's own noteItems,
   does NOT copy old week's leave notes, strips flexible mo slots conflicting with swapped
   TrucKhoa, and never gets blocked by .toast.hide or ScheduleTutorial.
4. Mobile 390x844 copy from #sched-mobile-more-btn & duty picker work cleanly as pttminh.
"""

from __future__ import annotations

import copy
import importlib
import json
import os
import socket
import sys
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class Bug325ScheduleCopyAndRobotQuyDutyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._prev_env = {k: os.environ.get(k) for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "EMR_PROXY_ENABLED")}
        cls.tmp_root = Path(tempfile.mkdtemp(prefix="ptdtt_bug325_"))
        data_dir = cls.tmp_root / "data"
        log_dir = cls.tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)

        cat_src = REPO_ROOT / "data" / "procedure_catalog_2026_v1.json"
        if cat_src.exists():
            (data_dir / "procedure_catalog_2026_v1.json").write_bytes(cat_src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "bug325-test-secret-key-2026-32chars!!"
        os.environ["EMR_PROXY_ENABLED"] = "0"

        if "server_flask" in sys.modules:
            cls.sf = importlib.reload(sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.sroutes = importlib.import_module("surgery_approval_routes")

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_vn = datetime.now(timezone(timedelta(hours=7))).date()
        cur_monday = today_vn - timedelta(days=today_vn.weekday())
        prev_monday = cur_monday
        # Ensure we use cur_monday (current week) -> next_monday (+1w) -> week2 (+2w)
        # so non-superadmin pttminh can edit ALL 3 weeks (none < current_wk)!
        if cur_monday < datetime(2026, 11, 30).date():
            cur_monday = datetime(2026, 12, 7).date()
        cls.wk0 = cur_monday.isoformat()
        cls.wk1 = (cur_monday + timedelta(days=7)).isoformat()
        cls.wk2 = (cur_monday + timedelta(days=14)).isoformat()
        # Thursday (T5) & Friday (T6) in wk1; Thursday (T5) in wk2
        cls.wk1_t5 = (cur_monday + timedelta(days=7 + 3)).isoformat()
        cls.wk1_t6 = (cur_monday + timedelta(days=7 + 4)).isoformat()
        cls.wk2_t5 = (cur_monday + timedelta(days=14 + 3)).isoformat()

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
                    "id": 38,
                    "weekKey": cls.wk0,
                    "positions": {
                        "trucKhoa": {"T2_0": 4, "T3_0": 9, "T4_0": 6, "T5_0": 7, "T6_0": 8, "T2_1": 12, "T3_1": 10},
                        "sieuAm": {"T2_0": 4, "T3_0": 9, "T4_0": 6, "T5_0": 7, "T6_0": 8},
                        "pkB023": {"T2_0": 5, "T2_1": 5, "T3_0": 1, "T3_1": 1},
                        "pkB020": {"T2_0": 8, "T2_1": 8, "T3_0": 2},
                        "pkK001": {"T2_0": 2, "T2_1": 9, "T6_0": 7, "T6_1": 7},
                        "mo": {"T2_0": 1, "T2_1": 7, "T3_0": 4, "T3_1": 8, "T4_0": 2, "T5_0": 1, "T5_2": 8, "T5_3": 7, "T6_0": 5, "T6_1": 11},
                        "trucBCN": {"T2_0": 2, "T3_0": 1, "T4_0": 1, "T5_0": 2, "T6_0": 1, "T7_0": 1, "CN_0": 2},
                        "trucBV": {"T5_0": 8},
                        "trucDD": {"T2_0": 30},
                        "trucHL": {"T2_0": 39},
                    },
                    "noteItems": [
                        {"id": "old_leave_1", "staffIds": [9], "type": "leave", "days": ["T2"], "session": "all", "detail": "Tuần cũ", "isAbsence": True}
                    ],
                    "notes": "• BS. M.Đức — Nghỉ phép (Thứ 2): Tuần cũ",
                    "freeNotes": "",
                    "robotSurgery": [],
                },
                {
                    # Mirrors live SC39 (wk1): ĐD Trưởng already entered trucDD/trucHL & BS Minh entered a note,
                    # while core doctor groups (pkB023, pkB020, pkK001, mo, trucBCN) are still empty {}!
                    "id": 39,
                    "weekKey": cls.wk1,
                    "positions": {
                        "trucKhoa": {},
                        "sieuAm": {},
                        "pkB023": {},
                        "pkB020": {},
                        "pkK001": {},
                        "mo": {},
                        "trucBCN": {},
                        "trucBV": {},
                        "trucDD": {"T2_0": 28, "T3_0": 26},
                        "trucHL": {"T2_0": 37},
                    },
                    "noteItems": [
                        {"id": "wk1_note_1", "staffIds": [10, 11], "type": "school", "days": ["T3"], "session": "all", "detail": "Thi NCKH", "isAbsence": True}
                    ],
                    "notes": "• BS. N.Đức, BS. Hoan — Về trường / Dạy / Thi (Thứ 3): Thi NCKH",
                    "freeNotes": "",
                    "robotSurgery": [],
                },
                {
                    # Mirrors live SC40 (wk2): auto-created empty stub positions: {}
                    "id": 40,
                    "weekKey": cls.wk2,
                    "positions": {},
                    "notes": "",
                    "robotSurgery": [],
                },
            ],
            "reports7h": [],
            "reports16h": [],
            "shcmSchedule": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "surgeries": [
                {
                    "id": 9993251,
                    "patientName": "NGUYEN VAN ROBOT TH5",
                    "birthYear": 1965,
                    "date": cls.wk1_t5,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 3",
                    "robotCaseId": "RB-2026-9951",
                    "caseRevision": 1,
                    "diagnosis": "U đại tràng sigma",
                    "method": "PT Robot cắt đại tràng sigma",
                    "duration": 150,
                    "mainSurgeon": 1,
                    "assistSurgeon1": None,
                    "assistSurgeon2": None,
                    "assistSurgeon3": None,
                    "dvktClass": "ĐB",
                },
                {
                    "id": 9993252,
                    "patientName": "TRAN THI ROBOT TH6",
                    "birthYear": 1968,
                    "date": cls.wk1_t6,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "robotCaseId": "RB-2026-9952",
                    "caseRevision": 1,
                    "diagnosis": "U trực tràng",
                    "method": "PT Robot cắt trực tràng",
                    "duration": 150,
                    "mainSurgeon": 1,
                    "assistSurgeon1": None,
                    "assistSurgeon2": None,
                    "assistSurgeon3": None,
                    "dvktClass": "ĐB",
                },
                {
                    "id": 9993253,
                    "patientName": "LE VAN ROBOT WK2",
                    "birthYear": 1963,
                    "date": cls.wk2_t5,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "robotCaseId": "RB-2026-9953",
                    "caseRevision": 1,
                    "diagnosis": "U đại tràng phải",
                    "method": "PT Robot cắt đại tràng phải",
                    "duration": 150,
                    "mainSurgeon": 1,
                    "assistSurgeon1": None,
                    "assistSurgeon2": None,
                    "assistSurgeon3": None,
                    "dvktClass": "ĐB",
                },
            ],
            "surgeriesTrash": [],
            "robotCases": [
                {
                    "robotCaseCode": "RB-2026-9951",
                    "patientName": "NGUYEN VAN ROBOT TH5",
                    "birthYear": 1965,
                    "status": "da_xep_robot",
                    "surgeryDate": cls.wk1_t5,
                    "robotSystem": "H",
                    "caseSlot": "Ca 3",
                    "mainSurgeonId": 1,
                    "activeLinkedSurgeryId": 9993251,
                    "canonicalSurgeryId": 9993251,
                    "caseRevision": 1,
                },
                {
                    "robotCaseCode": "RB-2026-9952",
                    "patientName": "TRAN THI ROBOT TH6",
                    "birthYear": 1968,
                    "status": "da_xep_robot",
                    "surgeryDate": cls.wk1_t6,
                    "robotSystem": "H",
                    "caseSlot": "Ca 1",
                    "mainSurgeonId": 1,
                    "activeLinkedSurgeryId": 9993252,
                    "canonicalSurgeryId": 9993252,
                    "caseRevision": 1,
                },
                {
                    "robotCaseCode": "RB-2026-9953",
                    "patientName": "LE VAN ROBOT WK2",
                    "birthYear": 1963,
                    "status": "da_xep_robot",
                    "surgeryDate": cls.wk2_t5,
                    "robotSystem": "H",
                    "caseSlot": "Ca 1",
                    "mainSurgeonId": 1,
                    "activeLinkedSurgeryId": 9993253,
                    "canonicalSurgeryId": 9993253,
                    "caseRevision": 1,
                },
            ],
            "robotCasesTrash": [],
            "robotConfig": {
                "coordinators": [{"staffId": 2, "name": "BSCKII. Vũ Khương An", "active": True}],
                "consultants": [1, 2, 5],
            },
            "surgeryApprovals": [],
            "surgeryApprovalConfig": {"rolloutAccessMode": "all_staff", "sandboxOnlyMode": False},
            "researchTopics": [],
            "conferences": [],
            "nckhItems": [],
            "tasks": [],
            "notifications": [],
            "nextIds": {"staff": 100, "schedules": 100, "surgeries": 10000, "notifications": 1},
            "_revisions": {"staff": 1, "schedules": 10, "surgeries": 10, "robotCases": 10},
        }
        cls.data_file = data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Bug325Minh!2026")
        users = {
            "pttminh": {
                "staffId": 12,
                "name": "Phạm Thị Tuyết Minh",
                "role": "Bác sĩ chính",
                "title": "BSCKI",
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
                "passwordHash": pw_hash,
            }
        }
        (data_dir / "auth.json").write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.sf.DATA_DIR = str(data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(data_dir / "auth.json")
        cls.sf.LOG_DIR = str(log_dir)
        cls.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True
        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        cls.port = _free_port()
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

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
        try:
            cls.server.shutdown()
        except Exception:
            pass
        for k, v in cls._prev_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def _open_schedule_as_minh(self, width: int = 1280, height: int = 800, has_touch: bool = False):
        ctx = self.browser.new_context(
            viewport={"width": width, "height": height},
            service_workers="block",
            has_touch=has_touch,
            is_mobile=width <= 768,
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on(
            "console",
            lambda m: console_errs.append(m.text)
            if m.type == "error" and "404" not in m.text and "emr.com.vn" not in m.text
            else None,
        )
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        ctx.route("**/api/auth/local-session", lambda r: r.fulfill(status=200, content_type="application/json", body='{"success":false}'))
        ctx.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"ok":true,"patients":[]}'))
        ctx.add_init_script(
            "localStorage.setItem('ptdtt_onboarding_done', '1');"
            "localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');"
            "localStorage.setItem('ptdtt_disable_tutorials', '1');"
        )
        page.goto(f"http://127.0.0.1:{self.port}/", wait_until="domcontentloaded")
        page.wait_for_selector("#login-username", timeout=10000)
        page.fill("#login-username", "pttminh")
        page.fill("#login-password", "Bug325Minh!2026")
        page.click('button[type="submit"]')
        page.wait_for_selector("#nav-schedule", timeout=10000)
        page.click("#nav-schedule")
        page.wait_for_selector("#schedule-page", timeout=10000)
        page.wait_for_timeout(250)
        return ctx, page, console_errs, page_errs

    def test_01_default_truc_khoa_and_clinic_swap_post_oct26(self) -> None:
        ctx, page, console_errs, page_errs = self._open_schedule_as_minh(1280, 800)
        try:
            res = page.evaluate(
                """({wk1, wk2, wk1T5, wk1T6, wk2T5}) => ({
                    wk1_T5: SchedulePage.getDefaultCellVal('trucKhoa', 'T5_0', wk1),
                    wk1_T6: SchedulePage.getDefaultCellVal('trucKhoa', 'T6_0', wk1),
                    wk1_sa_T5: SchedulePage.getDefaultCellVal('sieuAm', 'T5_0', wk1),
                    wk1_sa_T6: SchedulePage.getDefaultCellVal('sieuAm', 'T6_0', wk1),
                    wk1_b020_T2: SchedulePage.getDefaultCellVal('pkB020', 'T2_0', wk1),
                    wk1_k001_T6: SchedulePage.getDefaultCellVal('pkK001', 'T6_0', wk1),
                    pre_2027_k001_T2_0: SchedulePage.getDefaultCellVal('pkK001', 'T2_0', '2026-12-28'),
                    k001_2027_T2_0: SchedulePage.getDefaultCellVal('pkK001', 'T2_0', '2027-01-04'),
                    k001_2027_T2_1: SchedulePage.getDefaultCellVal('pkK001', 'T2_1', '2027-01-04'),
                    k001_2027_T6_0: SchedulePage.getDefaultCellVal('pkK001', 'T6_0', '2027-01-04'),
                    pre_T5: SchedulePage.getDefaultCellVal('trucKhoa', 'T5_0', '2026-10-19'),
                    pre_T6: SchedulePage.getDefaultCellVal('trucKhoa', 'T6_0', '2026-10-19'),
                    pre_b020_T2: SchedulePage.getDefaultCellVal('pkB020', 'T2_0', '2026-10-19'),
                    pre_k001_T6: SchedulePage.getDefaultCellVal('pkK001', 'T6_0', '2026-10-19'),
                    mo_T7_0: SchedulePage.getDefaultCellVal('mo', 'T7_0', wk2),
                    tk_wk1T5: [...SchedulePage._getDutyConflictsForDate(wk1T5).trucKhoa],
                    tk_wk1T6: [...SchedulePage._getDutyConflictsForDate(wk1T6).trucKhoa],
                    tk_wk2T5: [...SchedulePage._getDutyConflictsForDate(wk2T5).trucKhoa],
                })""",
                {"wk1": self.wk1, "wk2": self.wk2, "wk1T5": self.wk1_t5, "wk1T6": self.wk1_t6, "wk2T5": self.wk2_t5},
            )
            self.assertEqual(res["wk1_T5"], 7)   # BS Vĩnh Phú (Thursday >= 26/10)
            self.assertEqual(res["wk1_T6"], 8)   # BS Quy (Friday >= 26/10)
            self.assertEqual(res["wk1_sa_T5"], 7)
            self.assertEqual(res["wk1_sa_T6"], 8)
            self.assertEqual(res["wk1_b020_T2"], 8)
            self.assertEqual(res["wk1_k001_T6"], 7)
            self.assertEqual(res["pre_2027_k001_T2_0"], 2)   # Legacy before 04/01/2027 preserved
            self.assertEqual(res["k001_2027_T2_0"], 9)       # FEAT-407: BS Minh Đức K001 T2 morning
            self.assertEqual(res["k001_2027_T2_1"], 9)       # FEAT-407: BS Minh Đức K001 T2 afternoon
            self.assertEqual(res["k001_2027_T6_0"], 7)       # Friday stays BS Vĩnh Phú
            self.assertEqual(res["pre_T5"], 8)   # Legacy before 26/10 preserved
            self.assertEqual(res["pre_T6"], 7)
            self.assertEqual(res["pre_b020_T2"], 7)
            self.assertEqual(res["pre_k001_T6"], 8)
            self.assertEqual(res["mo_T7_0"], "")
            self.assertIn(7, res["tk_wk1T5"])
            self.assertNotIn(8, res["tk_wk1T5"])
            self.assertIn(8, res["tk_wk1T6"])
            self.assertNotIn(7, res["tk_wk1T6"])
            self.assertIn(7, res["tk_wk2T5"])
            self.assertNotIn(8, res["tk_wk2T5"])
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_02_empty_doctor_stub_populates_defaults_and_allows_click_select(self) -> None:
        ctx, page, console_errs, page_errs = self._open_schedule_as_minh(980, 720)
        try:
            for target_wk in (self.wk1, self.wk2):
                with self.subTest(week=target_wk):
                    page.evaluate("(wk) => SchedulePage.jumpToWeekKey(wk)", target_wk)
                    page.wait_for_timeout(200)
                    vals = page.evaluate(
                        """() => {
                            const g = (p, c) => document.querySelector(`.schedule-select[data-pos="${p}"][data-cell="${c}"]`)?.value || '';
                            return {
                                pkB023_T2_0: g('pkB023', 'T2_0'),
                                pkB020_T2_0: g('pkB020', 'T2_0'),
                                pkK001_T6_0: g('pkK001', 'T6_0'),
                                tk_T5_0: g('trucKhoa', 'T5_0'),
                                tk_T6_0: g('trucKhoa', 'T6_0'),
                                trucBCN_T2_0: g('trucBCN', 'T2_0'),
                                mo_T2_0: g('mo', 'T2_0'),
                            };
                        }"""
                    )
                    self.assertEqual(vals["pkB023_T2_0"], "5")
                    self.assertEqual(vals["pkB020_T2_0"], "8")
                    self.assertEqual(vals["pkK001_T6_0"], "7")
                    self.assertEqual(vals["tk_T5_0"], "7")
                    self.assertEqual(vals["tk_T6_0"], "8")
                    self.assertEqual(vals["trucBCN_T2_0"], "2")
                    self.assertEqual(vals["mo_T2_0"], "1")

            # Click & select an empty flexible doctor cell directly
            sel = page.locator('.schedule-select[data-pos="mo"][data-cell="T2_1"]')
            sel.scroll_into_view_if_needed()
            box = sel.bounding_box()
            self.assertIsNotNone(box)
            self.assertGreaterEqual(box["height"], 30)
            sel.select_option("8")
            page.wait_for_timeout(150)
            self.assertEqual(sel.input_value(), "8")
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_03_copy_from_prev_week_preserves_dd_notes_and_allows_bs_quy_robot_thursday(self) -> None:
        ctx, page, console_errs, page_errs = self._open_schedule_as_minh(1280, 800)
        try:
            page.evaluate("(wk) => SchedulePage.jumpToWeekKey(wk)", self.wk1)
            page.wait_for_timeout(200)

            page.click('button[aria-label="Sao chép phân công từ tuần trước"]')
            page.wait_for_selector("#confirm-ok", timeout=5000)
            page.click("#confirm-ok")
            page.wait_for_timeout(800)

            copied = page.evaluate(
                """(wk) => {
                    const sc = SchedulePage.getScheduleData(wk);
                    const hardCount = document.querySelectorAll('.schedule-select--conflict-block').length;
                    return {
                        tk_T5_0: sc?.positions?.trucKhoa?.T5_0,
                        tk_T6_0: sc?.positions?.trucKhoa?.T6_0,
                        sa_T5_0: sc?.positions?.sieuAm?.T5_0,
                        sa_T6_0: sc?.positions?.sieuAm?.T6_0,
                        pkB020_T2_0: sc?.positions?.pkB020?.T2_0,
                        pkK001_T6_0: sc?.positions?.pkK001?.T6_0,
                        mo_T5_2: sc?.positions?.mo?.T5_2,
                        mo_T5_3: sc?.positions?.mo?.T5_3,
                        trucDD_T2_0: sc?.positions?.trucDD?.T2_0,
                        trucHL_T2_0: sc?.positions?.trucHL?.T2_0,
                        noteIds: (sc?.noteItems || []).map(x => x.id),
                        hardCount,
                    };
                }""",
                self.wk1,
            )
            self.assertEqual(copied["tk_T5_0"], 7)   # BS Vĩnh Phú (T5)
            self.assertEqual(copied["tk_T6_0"], 8)   # BS Quy (T6)
            self.assertEqual(copied["sa_T5_0"], 7)
            self.assertEqual(copied["sa_T6_0"], 8)
            self.assertEqual(copied["pkB020_T2_0"], 8)
            self.assertEqual(copied["pkK001_T6_0"], 7)
            self.assertEqual(copied["mo_T5_2"], 8)   # BS Quy free to operate Thursday
            self.assertIsNone(copied["mo_T5_3"])     # BS Phú (7) auto-cleared from T5 mo because he is TrucKhoa T5
            self.assertEqual(copied["trucDD_T2_0"], 28)  # Target week ĐD preserved!
            self.assertEqual(copied["trucHL_T2_0"], 37)  # Target week HL preserved!
            self.assertEqual(copied["noteIds"], ["wk1_note_1"])  # Target notes kept, prev leave notes NOT copied
            self.assertEqual(copied["hardCount"], 0)

            # Thursday Robot case (wk1_t5): opens UnifiedSurgeryForm Step 3 — BS Quy (8) MUST be enabled, BS Phú (7) disabled (Trực Khoa)!
            page.evaluate("() => SchedulePage.openRobotAssistModal(9993251)")
            page.wait_for_selector("#usf-overlay #usf-robot-assist-slots", timeout=5000)
            quy_th5 = page.evaluate(
                """() => {
                    const b8 = document.querySelector('#usf-robot-assist-slots [data-usf-slot="1"][data-usf-aid="8"]');
                    const b7 = document.querySelector('#usf-robot-assist-slots [data-usf-slot="1"][data-usf-aid="7"]');
                    return {
                        quyDisabled: b8 ? b8.disabled : null,
                        quyText: b8 ? b8.textContent : '',
                        phuDisabled: b7 ? b7.disabled : null,
                        phuText: b7 ? b7.textContent : '',
                    };
                }"""
            )
            self.assertFalse(quy_th5["quyDisabled"], f"BS Quy must be selectable on Thursday: {quy_th5}")
            self.assertNotIn("Trực Khoa", quy_th5["quyText"])
            self.assertTrue(quy_th5["phuDisabled"])  # BS Phú is TrucKhoa Thursday
            self.assertIn("Trực Khoa", quy_th5["phuText"])

            page.click('#usf-robot-assist-slots [data-usf-slot="1"][data-usf-aid="8"]')
            page.evaluate("() => UnifiedSurgeryForm.close()")

            # Verify backend PATCH /api/robot-assistants still accepts BS Quy (8) on Thursday HTTP 200
            save_ok = page.evaluate(
                """async () => {
                    const res = await Store.patchRobotAssistants({ surgeryId: 9993251, assistSurgeon1: 8 });
                    return Boolean(res && res.ok !== false);
                }"""
            )
            self.assertTrue(save_ok)
            saved_db = json.loads(self.data_file.read_text(encoding="utf-8"))
            surg_t5 = next(s for s in saved_db["surgeries"] if s["id"] == 9993251)
            self.assertEqual(surg_t5["assistSurgeon1"], 8)

            # Friday Robot case (wk1_t6): BS Quy (8) MUST be disabled ("Trực Khoa"), BS Phú (7) enabled!
            page.evaluate("() => SchedulePage.openRobotAssistModal(9993252)")
            page.wait_for_selector("#usf-overlay #usf-robot-assist-slots", timeout=5000)
            quy_th6 = page.evaluate(
                """() => {
                    const b8 = document.querySelector('#usf-robot-assist-slots [data-usf-slot="1"][data-usf-aid="8"]');
                    const b7 = document.querySelector('#usf-robot-assist-slots [data-usf-slot="1"][data-usf-aid="7"]');
                    return {
                        quyDisabled: b8 ? b8.disabled : null,
                        quyText: b8 ? b8.textContent : '',
                        phuDisabled: b7 ? b7.disabled : null,
                    };
                }"""
            )
            self.assertTrue(quy_th6["quyDisabled"])
            self.assertIn("Trực Khoa", quy_th6["quyText"])
            self.assertFalse(quy_th6["phuDisabled"])
            page.evaluate("() => UnifiedSurgeryForm.close()")
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_04_mobile_copy_and_duty_picker_as_pttminh(self) -> None:
        ctx, page, console_errs, page_errs = self._open_schedule_as_minh(390, 844, has_touch=True)
        try:
            page.evaluate("(wk) => SchedulePage.jumpToWeekKey(wk)", self.wk2)
            page.wait_for_timeout(200)

            # Tap Mobile duty card pkB023 and change slot
            page.click('.schedule-day-duty-item[data-sched-pos="pkB023"]')
            page.wait_for_selector("#sched-picker-slot-0", timeout=5000)
            page.select_option("#sched-picker-slot-0", "5")
            page.click("#sched-picker-apply-btn")
            page.wait_for_timeout(250)

            # Copy via Mobile Tools Sheet (must not be intercepted by .toast.hide)
            page.click("#sched-mobile-more-btn")
            page.wait_for_selector('.sched-sheet-btn:has-text("Sao chép")', timeout=5000)
            page.click('.sched-sheet-btn:has-text("Sao chép")')
            page.wait_for_selector("#confirm-ok", timeout=5000)
            page.click("#confirm-ok")
            page.wait_for_timeout(800)

            wk2_mo = page.evaluate("(wk) => Object.keys(SchedulePage.getScheduleData(wk)?.positions?.mo || {}).length", self.wk2)
            self.assertGreaterEqual(wk2_mo, 4)
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
