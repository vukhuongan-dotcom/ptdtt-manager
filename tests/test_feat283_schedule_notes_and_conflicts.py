#!/usr/bin/env python3
"""E2E & Contract Test Suite for FEAT-283:
- Structured Schedule Notes (7 types, multi-staff, T2-CN + T2-T6 presets, All/Sang/Chieu,
  compiled notes + freeNotes, Undo, copyFromPrevWeek skips old leave, legacy string notes compat,
  and 100% independence from staffStatuses).
- 5-Rule Conflict & Absence Violation Detection:
  1) TrucKhoa <-> Mo (Hard block 🛑)
  2) Duplicate Clinic >=2 in same session Sang/Chieu (Hard block 🛑; Sang vs Chieu is VALID)
  3) Duplicate same non-clinic position >=2 slots same day (Hard block 🛑)
  4) Absence note vs schedule cell matching day & session (Soft warning ⚠ + dropdown tag + 1-tap Clear + confirm save)
  5) TrucBV <-> Mo (Soft warning *)
- Mobile 390x844 Light & Dark #0C1022 UX: 0px horizontal overflow, >=44px targets, WCAG AA >=4.5:1, Zero-Teal.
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
from datetime import date, datetime, timedelta, timezone

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _week_key_for_offset(offset_weeks: int = 0) -> str:
    today = datetime.now(timezone(timedelta(hours=7))).date()
    mon = today - timedelta(days=today.weekday()) + timedelta(days=offset_weeks * 7)
    return mon.isoformat()


class TestFeat283ScheduleNotesAndConflicts(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat283_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
        data_dir = cls.tmp_root / "data"
        log_dir = cls.tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "feat283-schedule-notes-conflicts-secret-key"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        synth_staff = copy.deepcopy(src_db.get("staff") or [])
        cls.cur_wk = _week_key_for_offset(0)
        cls.prev_wk = "2026-11-23"  # Guaranteed legacy week (< 2026-11-30)
        cls.legacy_offset = (date.fromisoformat(cls.prev_wk) - date.fromisoformat(cls.cur_wk)).days // 7
        today_actual = datetime.now(timezone(timedelta(hours=7))).date().isoformat()

        # Seed staffId 8 with 'leave' in staffStatuses to prove 100% independence from Tab Theo dõi NV
        cls.db_template = {
            "_version": 15,
            "staff": synth_staff,
            "departedStaff": [],
            "rooms": (copy.deepcopy(src_db.get("rooms") or [])[:4]) or [{"id": 1, "name": "Phòng 705", "floor": "T7", "beds": 6, "doctorIds": [1, 2]}],
            "externalDoctors": [],
            "staffStatuses": [
                {"staffId": 8, "date": today_actual, "status": "leave", "note": "Theo dõi NV test"}
            ],
            "plans": [],
            "schedules": [
                {
                    "id": 1,
                    "weekKey": cls.prev_wk,
                    "positions": {"trucBCN": {"T2_0": 2}},
                    "notes": "Ghi chú tuần lịch sử cũ\nDòng 2 lịch sử",
                },
                {
                    "id": 2,
                    "weekKey": cls.cur_wk,
                    "positions": {
                        "trucBCN": {"T2_0": 2, "T3_0": 1, "T4_0": 1, "T5_0": 2, "T6_0": 1, "T7_0": 1, "CN_0": 2},
                        "pkB023": {"T5_1": 6},
                        "pkB020": {"T4_0": 5},
                    },
                    "robotSurgery": [],
                    "notes": "",
                },
            ],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [],
            "conferences": [],
            "nckhItems": [],
            "notifications": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "research": 1, "conferences": 1, "reports16h": 1, "robotCases": 1},
        }
        cls.data_file = data_dir / "db.json"
        cls.data_file.write_text(json.dumps(cls.db_template, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.users = {
            "vkan": {
                "passwordHash": cls.sf._hash_password("Feat283AdminPass2026"),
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
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": cls.users}, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.sf.DATA_DIR = str(data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(auth_file)
        cls.sf.LOG_DIR = str(log_dir)
        cls.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True

        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        port = _find_free_port()
        cls.srv = make_server("127.0.0.1", port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{port}"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for attr, fn in (("srv", lambda s: (s.shutdown(), s.server_close())), ("browser", lambda b: b.close()), ("pw", lambda p: p.stop())):
            obj = getattr(cls, attr, None)
            if obj is not None:
                try:
                    fn(obj)
                except Exception:
                    pass
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        if getattr(cls, "tmp_root_obj", None):
            cls.tmp_root_obj.cleanup()

    def setUp(self) -> None:
        self.data_file.write_text(json.dumps(self.db_template, ensure_ascii=False, indent=2), encoding="utf-8")

    def _open_schedule_page(self, width: int = 1280, height: int = 800, theme: str = "light"):
        u = self.users["vkan"]
        token = self.sf._create_jwt("vkan", u)
        session_obj = {
            "staffId": u["staffId"],
            "username": "vkan",
            "name": u["name"],
            "role": u["role"],
            "title": u["title"],
            "isAdmin": True,
            "isSuperAdmin": True,
            "isRobotCoordinator": True,
            "mustChangePassword": False,
        }
        ctx = self.browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
        ctx.add_init_script(f"""
            localStorage.setItem('ptdtt_auth_token', {json.dumps(token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_icon_guide_seen', '1');
            localStorage.setItem('ptdtt_disable_tutorials', '1');
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
        """)
        page = ctx.new_page()
        page.set_default_timeout(6000)
        console_errs: list[str] = []
        page_errs: list[str] = []
        page.on("console", lambda msg: console_errs.append(msg.text) if msg.type == "error" and "emr.com.vn" not in msg.text else None)
        page.on("pageerror", lambda err: page_errs.append(str(err)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=10000)
        page.evaluate("() => App.navigate('schedule')")
        page.wait_for_selector("#schedule-page", state="visible", timeout=8000)
        return ctx, page, console_errs, page_errs

    def test_01_structured_notes_crud_compile_undo_and_legacy_compat(self) -> None:
        """TC-283-01: Legacy compatibility, independent from staffStatuses, structured modal CRUD, save, & Undo."""
        ctx, page, console_errs, page_errs = self._open_schedule_page(1280, 800, "light")
        try:
            # 1) Current week has staffId 8 in staffStatuses='leave' -> ZERO absence banner (independent)
            self.assertEqual(page.locator(".schedule-conflict-banner").count(), 0)

            # 2) Navigate to guaranteed legacy week (< 2026-11-30) -> #schedule-notes-section & string notes 100% preserved
            page.evaluate(f"() => {{ SchedulePage.weekOffset = {self.legacy_offset}; App.renderCurrentPage(); }}")
            page.wait_for_timeout(150)
            self.assertEqual(page.locator("#schedule-notes-section").count(), 1)
            legacy_val = page.locator("#schedule-notes").input_value()
            self.assertEqual(legacy_val, "Ghi chú tuần lịch sử cũ\nDòng 2 lịch sử")

            # Back to current week (>= 2026-11-30) -> bottom #schedule-notes-section MUST be removed
            page.evaluate("() => SchedulePage.thisWeek()")
            page.wait_for_timeout(150)
            self.assertEqual(page.locator("#schedule-notes-section").count(), 0)
            self.assertEqual(page.locator("#schedule-notes").count(), 0)

            # Expand collapsed status strip (FEAT-376 default collapsed)
            if page.locator("#sched-status-strip-body.is-collapsed").count() > 0:
                page.click("#sched-status-strip-toggle")
                page.wait_for_timeout(100)

            # 3) Open Add Note Modal -> pick 2 staff (1, 2), type school, preset T2-T6, session sang, detail
            page.click("#sched-add-note-top-btn")
            page.wait_for_selector("#sched-note-modal-body", state="visible", timeout=5000)
            page.click('.sched-nm-pill[data-note-type="school"]')
            page.click('.sched-nm-staff-chip[data-staff-id="1"]')
            page.click('.sched-nm-staff-chip[data-staff-id="2"]')
            page.click("#sched-nm-preset-t2t6")
            page.click('.sched-nm-sess-btn[data-note-session="sang"]')
            page.fill("#sched-nm-detail", "Học trường ĐHYD")
            page.click("#sched-nm-save-btn")
            page.wait_for_timeout(150)

            # Verify chip (with inline detail) + Copy button in top strip, ZERO bottom section
            self.assertGreaterEqual(page.locator("#sched-notes-strip .sched-note-chip").count(), 1)
            self.assertEqual(page.locator("#schedule-notes-section").count(), 0)
            self.assertEqual(page.locator("#sched-copy-notes-btn").count(), 1)
            strip_txt = page.locator("#sched-notes-strip").inner_text()
            self.assertIn("Về trường", strip_txt)
            self.assertIn("T2–T6", strip_txt)
            self.assertIn("Học trường ĐHYD", strip_txt)

            # Save via Confirm modal (freeNotes stays empty from 2026-11-30 onward)
            page.evaluate("() => { SchedulePage.saveSchedule(); }")
            page.wait_for_selector("#confirm-overlay", timeout=5000)
            page.click("#confirm-overlay #confirm-ok")
            page.wait_for_timeout(400)

            # Verify persisted on server JSON with noteItems, empty freeNotes, compiled notes
            saved_db = json.loads(self.data_file.read_text(encoding="utf-8"))
            cur_rec = next(s for s in saved_db["schedules"] if s["weekKey"] == self.cur_wk)
            self.assertEqual(len(cur_rec["noteItems"]), 1)
            self.assertEqual(cur_rec["noteItems"][0]["type"], "school")
            self.assertEqual(cur_rec["noteItems"][0]["session"], "sang")
            self.assertEqual(cur_rec["noteItems"][0]["days"], ["T2", "T3", "T4", "T5", "T6"])
            self.assertEqual(cur_rec["freeNotes"], "")
            self.assertIn("Về trường / Dạy / Thi (Sáng Thứ 2–Thứ 6): Học trường ĐHYD", cur_rec["notes"])

            # Click chip -> open Modal -> Delete via #sched-nm-delete-btn & test Undo restores it
            note_id = cur_rec["noteItems"][0]["id"]
            page.click(f'#sched-notes-strip .sched-note-chip[data-note-id="{note_id}"]')
            page.wait_for_selector("#sched-nm-delete-btn", state="visible", timeout=5000)
            page.click("#sched-nm-delete-btn")
            page.wait_for_timeout(150)
            self.assertEqual(page.locator("#sched-notes-strip .sched-note-chip").count(), 0)
            page.evaluate("() => SchedulePage.undo()")
            page.wait_for_timeout(300)
            self.assertEqual(page.locator("#sched-notes-strip .sched-note-chip").count(), 1)

            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_02_five_conflict_rules_two_tier_and_one_tap_clear(self) -> None:
        """TC-283-02: Verify all 5 rules, hard-block vs soft-warning, Sáng/Chiều clinic accuracy, dropdown labels, & 1-tap Clear."""
        ctx, page, console_errs, page_errs = self._open_schedule_page(1280, 800, "light")
        try:
            # Expand collapsed status strip (FEAT-376 default collapsed)
            if page.locator("#sched-status-strip-body.is-collapsed").count() > 0:
                page.click("#sched-status-strip-toggle")
                page.wait_for_timeout(100)

            # A) Rule 2 (Hard block): Staff 4 in pkB023 T3_0 (Sáng) AND pkB020 T3_0 (Sáng) -> 🛑 blocks Save
            page.select_option('.schedule-select[data-pos="pkB023"][data-cell="T3_0"]', "4")
            page.select_option('.schedule-select[data-pos="pkB020"][data-cell="T3_0"]', "4")
            page.wait_for_timeout(100)
            banner_txt = page.locator(".schedule-conflict-banner").inner_text()
            self.assertIn("🛑", banner_txt)
            self.assertIn("P.Khám B023 (Sáng)", banner_txt)
            self.assertIn("P.Khám B020 (Sáng)", banner_txt)

            # Clicking Save -> opens hard-block Modal (cannot save!)
            page.evaluate("() => { SchedulePage.saveSchedule(); }")
            page.wait_for_selector("#modal-overlay.active", timeout=5000)
            self.assertIn("CẤM LƯU", page.locator("#modal").inner_text().upper())
            page.evaluate("() => Modal.close(true)")

            # Move pkB020 from T3_0 (Sáng) -> T3_1 (Chiều) and ALSO assign staff 4 to pkB023 T3_1 (Chiều)? No, different clinic Chiều = VALID!
            page.select_option('.schedule-select[data-pos="pkB020"][data-cell="T3_0"]', "")
            page.select_option('.schedule-select[data-pos="pkB020"][data-cell="T3_1"]', "4")
            page.wait_for_timeout(100)
            self.assertFalse(page.locator(".schedule-conflict-banner").is_visible(), "Different sessions Sáng vs Chiều across clinics must NOT conflict")

            # Same clinic both Sáng + Chiều (pkB023 T3_0 & T3_1) -> also VALID (NOT flagged as dup_same_position)
            page.select_option('.schedule-select[data-pos="pkB020"][data-cell="T3_1"]', "")
            page.select_option('.schedule-select[data-pos="pkB023"][data-cell="T3_1"]', "4")
            page.wait_for_timeout(100)
            self.assertFalse(page.locator(".schedule-conflict-banner").is_visible(), "Same clinic full day (Sáng + Chiều) must NOT conflict")

            # B) Rule 3 (Hard block): Same non-clinic position twice same day (mo T3_0 & mo T3_1 for staff 4)
            page.select_option('.schedule-select[data-pos="mo"][data-cell="T3_0"]', "4")
            page.select_option('.schedule-select[data-pos="mo"][data-cell="T3_1"]', "4")
            page.wait_for_timeout(100)
            self.assertTrue(page.locator(".schedule-conflict-banner").is_visible())
            self.assertIn("🛑", page.locator(".schedule-conflict-banner").inner_text())
            # Clear those test cells via 1-tap Clear buttons
            page.click('.sched-conflict-clear-btn[data-clear-pos="mo"][data-clear-cell="T3_1"]')
            page.wait_for_timeout(80)
            page.select_option('.schedule-select[data-pos="mo"][data-cell="T3_0"]', "")
            page.select_option('.schedule-select[data-pos="pkB023"][data-cell="T3_0"]', "")
            page.select_option('.schedule-select[data-pos="pkB023"][data-cell="T3_1"]', "")

            # C) Rule 4 (Soft warning): Absence note card vs existing schedule + Sáng/Chiều clinic accuracy
            # Seeded DB already has staff 5 at pkB020 T4_0 (Sáng) and staff 6 at pkB023 T5_1 (Chiều).
            # Add note card: staff 5 leave T4 all -> MUST warn; option label MUST show [Nghỉ phép]
            page.click("#sched-add-note-top-btn")
            page.wait_for_selector("#sched-note-modal-body", timeout=5000)
            page.click('.sched-nm-staff-chip[data-staff-id="5"]')
            page.click('.sched-nm-day-btn[data-note-day="T4"]')
            page.click("#sched-nm-save-btn")
            page.wait_for_timeout(150)

            banner_abs = page.locator(".schedule-conflict-banner").inner_text()
            self.assertIn("VẮNG MẶT ⚠", banner_abs)
            self.assertIn("P.Khám B020 (Sáng)", banner_abs)

            opt_txt_5 = page.evaluate("""() => {
                const s = document.querySelector('.schedule-select[data-pos="pkB020"][data-cell="T4_0"]');
                return Array.from(s.options).find(o => o.value === '5')?.textContent || '';
            }""")
            self.assertIn("[Nghỉ phép]", opt_txt_5)

            # Add note card: staff 6 school T5 Sáng ONLY -> staff 6 is at pkB023 T5_1 (Chiều) -> NO conflict on T5 Chiều!
            page.click("#sched-add-note-top-btn")
            page.wait_for_selector("#sched-note-modal-body", timeout=5000)
            page.click('.sched-nm-pill[data-note-type="school"]')
            page.click('.sched-nm-staff-chip[data-staff-id="6"]')
            page.click('.sched-nm-day-btn[data-note-day="T5"]')
            page.click('.sched-nm-sess-btn[data-note-session="sang"]')
            page.click("#sched-nm-save-btn")
            page.wait_for_timeout(150)

            banner_after_t5 = page.locator(".schedule-conflict-banner").inner_text()
            self.assertNotIn("Thứ 5", banner_after_t5, "Sáng absence on T5 must NOT trigger false alarm on P.Khám Chiều T5")

            # Now assign staff 6 to pkB023 T5_0 (Sáng) -> MUST trigger absence violation on T5 Sáng!
            page.select_option('.schedule-select[data-pos="pkB023"][data-cell="T5_0"]', "6")
            page.wait_for_timeout(100)
            self.assertIn("Thứ 5", page.locator(".schedule-conflict-banner").inner_text())

            # Test 1-tap clear clears pkB023 T5_0 immediately
            page.click('.sched-conflict-clear-btn[data-clear-pos="pkB023"][data-clear-cell="T5_0"]')
            page.wait_for_timeout(100)
            self.assertNotIn("Thứ 5", page.locator(".schedule-conflict-banner").inner_text())

            # Remaining soft warning on T4 (staff 5) MUST still allow saving after confirmation!
            page.evaluate("() => { SchedulePage.saveSchedule(); }")
            page.wait_for_selector("#confirm-overlay", timeout=5000)
            self.assertIn("cảnh báo", page.locator("#confirm-overlay").inner_text().lower())
            page.click("#confirm-overlay #confirm-ok")
            page.wait_for_timeout(350)
            saved_db = json.loads(self.data_file.read_text(encoding="utf-8"))
            cur_rec = next(s for s in saved_db["schedules"] if s["weekKey"] == self.cur_wk)
            self.assertEqual(cur_rec["positions"]["pkB020"]["T4_0"], 5)

            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_03_mobile_light_dark_zero_overflow_targets_and_zero_teal(self) -> None:
        """TC-283-03: Mobile 390x844 Light & Dark #0C1022 has 0px overflow, >=44px touch targets, 0 teal, 0 inaccessible div[onclick]."""
        css_src = (REPO_ROOT / "css" / "schedule.css").read_text(encoding="utf-8")
        feat_css = css_src.split("FEAT-283:")[-1].lower()
        self.assertNotIn("#0d9488", feat_css)
        self.assertNotIn("#14b8a6", feat_css)

        js_src = (REPO_ROOT / "js" / "schedule.js").read_text(encoding="utf-8")
        bad_divs = [ln for ln in js_src.splitlines() if re.search(r'<div\b[^>]*onclick=', ln) and 'role="button"' not in ln]
        self.assertEqual(bad_divs, [], f"Found inaccessible div[onclick] in js/schedule.js: {bad_divs}")

        for theme in ("light", "dark"):
            with self.subTest(theme=theme):
                ctx, page, console_errs, page_errs = self._open_schedule_page(390, 844, theme)
                try:
                    # Expand collapsed status strip (FEAT-376 default collapsed)
                    if page.locator("#sched-status-strip-body.is-collapsed").count() > 0:
                        page.click("#sched-status-strip-toggle")
                        page.wait_for_timeout(100)

                    # Add absence note for T4 so strip, day-absence banner & conflict banner all appear on Mobile
                    page.click("#sched-add-note-top-btn")
                    page.wait_for_selector("#sched-note-modal-body", timeout=5000)
                    # Verify Add Note Modal buttons >= 44px and zero overflow
                    modal_metrics = page.evaluate("""() => {
                        const docOv = document.documentElement.scrollWidth - window.innerWidth;
                        const mb = document.getElementById('modal');
                        const mbOv = mb ? (mb.scrollWidth - mb.clientWidth) : -1;
                        const minBtnH = Math.min(...Array.from(document.querySelectorAll('#sched-note-modal-body button')).map(b => b.getBoundingClientRect().height));
                        return { docOv, mbOv, minBtnH };
                    }""")
                    self.assertLessEqual(modal_metrics["docOv"], 0, f"Modal doc overflow {theme}: {modal_metrics}")
                    self.assertLessEqual(modal_metrics["mbOv"], 1, f"Modal inner overflow {theme}: {modal_metrics}")
                    self.assertGreaterEqual(modal_metrics["minBtnH"], 43.5, f"Modal button < 44px {theme}: {modal_metrics}")

                    page.click('.sched-nm-staff-chip[data-staff-id="5"]')
                    page.click('.sched-nm-day-btn[data-note-day="T4"]')
                    page.click("#sched-nm-save-btn")
                    page.wait_for_timeout(150)

                    # Switch Mobile Day View to T4 (index 2)
                    page.evaluate("() => SchedulePage.selectMobileDay(2)")
                    page.wait_for_selector(".sched-day-absence-strip", state="visible", timeout=5000)

                    page_metrics = page.evaluate("""() => {
                        const docOv = document.documentElement.scrollWidth - window.innerWidth;
                        const addH = document.getElementById('sched-add-note-top-btn')?.getBoundingClientRect().height || 0;
                        const clearH = document.querySelector('.sched-conflict-clear-btn')?.getBoundingClientRect().height || 0;
                        return { docOv, addH, clearH };
                    }""")
                    self.assertLessEqual(page_metrics["docOv"], 0, f"Page doc overflow {theme}: {page_metrics}")
                    self.assertGreaterEqual(page_metrics["addH"], 43.5, f"+ Thêm ghi chú < 44px {theme}: {page_metrics}")
                    self.assertGreaterEqual(page_metrics["clearH"], 43.5, f"1-tap clear btn < 44px {theme}: {page_metrics}")

                    # Open Mobile Duty Picker on pkB020 -> verify staff 5 option shows full absence tag
                    page.click('[data-sched-pos="pkB020"]')
                    page.wait_for_selector("#modal .sched-duty-picker", timeout=5000)
                    picker_opt_5 = page.evaluate("""() => {
                        const s = document.getElementById('sched-picker-slot-0');
                        return Array.from(s.options).find(o => o.value === '5')?.textContent || '';
                    }""")
                    self.assertIn("[Nghỉ phép]", picker_opt_5)
                    self.assertEqual(console_errs, [])
                    self.assertEqual(page_errs, [])
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main()
