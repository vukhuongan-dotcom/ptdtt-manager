"""Playwright E2E verification for FEAT-406:
Synchronize quick filters ('Ca của tôi', 'Robot', 'Yêu cầu') onto:
- Mobile 7-day strip badges (T2–CN) and 'Tuần: N/M ca' pill
- Mobile 'Xem bảng tuần' and Desktop 7-column grid '.surgery-day-count'
- Desktop '#surg-desktop-mine-btn' toggle and mutual exclusion with '#surg-filter-doc' / '#surg-filter-type'
- Summary panel and mobile summary sheet totals ('Tổng đã lọc')
- Preserving selected day when 0 matching cases & keeping getAllSurgeries() untouched for PNG export.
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
import time
import unittest
from urllib.request import urlopen

import jwt as pyjwt
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_server(base_url: str, timeout: float = 15.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urlopen(base_url + "/", timeout=2) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.15)
    raise RuntimeError("Flask server failed to start")


class TestFeat406SurgeryQuickFilterDayCounts(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in (
                "PTDTT_DATA_DIR",
                "PTDTT_LOG_DIR",
                "JWT_SECRET",
                "PTDTT_TESTING",
                "PTDTT_PUSH_DISABLED",
                "PTDTT_DISABLE_LOCAL_AUTOLOGIN",
            )
        }
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat406_")
        cls.tmp_root = pathlib.Path(cls.tmp_obj.name)
        cls.data_dir = cls.tmp_root / "data"
        cls.log_dir = cls.tmp_root / "logs"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                shutil.copy2(src, cls.data_dir / rel)

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))

        today = datetime.date.today()
        monday = today - datetime.timedelta(days=today.weekday())
        d_str = lambda offset: (monday + datetime.timedelta(days=offset)).isoformat()
        cls.days = [d_str(i) for i in range(7)]

        # User vkan is staffId=2.
        # Expected ALL counts (T2..CN):      [2, 3, 2, 1, 0, 0, 0] -> total 8
        # Expected MINE counts (staffId=2):  [1, 1, 0, 1, 0, 0, 0] -> total 3 (main + assist1 + assist4 robot)
        # Expected ROBOT counts:             [0, 1, 0, 1, 0, 0, 0] -> total 2
        # Expected YEUCAU counts:            [1, 1, 1, 0, 0, 0, 0] -> total 3
        synth_surgeries = [
            # T2 (0): 1 mine (main), 1 other (yeucau) => all=2, mine=1, robot=0, yc=1
            {"id": 406001, "date": cls.days[0], "patientName": "BN A1", "birthYear": 1970, "gender": "Nam", "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Trĩ độ III", "method": "Cắt trĩ", "mainSurgeon": 2, "assistSurgeon1": 9},
            {"id": 406002, "date": cls.days[0], "patientName": "BN A2", "birthYear": 1971, "gender": "Nữ", "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Trĩ hỗn hợp", "method": "Cắt trĩ", "mainSurgeon": 6, "assistSurgeon1": 10},
            # T3 (1): 1 mine (assist1), 1 other (yeucau), 1 other (robot) => all=3, mine=1, robot=1, yc=1
            {"id": 406003, "date": cls.days[1], "patientName": "BN B1", "birthYear": 1965, "gender": "Nam", "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "Sỏi túi mật", "method": "PTNS cắt túi mật", "mainSurgeon": 1, "assistSurgeon1": 2},
            {"id": 406004, "date": cls.days[1], "patientName": "BN B2", "birthYear": 1980, "gender": "Nam", "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Thoát vị bẹn", "method": "Lichtenstein", "mainSurgeon": 7, "assistSurgeon1": 11},
            {"id": 406005, "date": cls.days[1], "patientName": "BN B3", "birthYear": 1962, "gender": "Nữ", "surgeryType": "robot", "approachType": "robot", "diagnosis": "K trực tràng", "method": "Robot LAR", "mainSurgeon": 1, "assistSurgeon1": 8, "assistSurgeon2": 11},
            # T4 (2): 0 mine, 1 other (yeucau), 1 other (chuongtrinh) => all=2, mine=0, robot=0, yc=1
            {"id": 406006, "date": cls.days[2], "patientName": "BN C1", "birthYear": 1975, "gender": "Nam", "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Rò hậu môn", "method": "Cắt đường rò", "mainSurgeon": 4, "assistSurgeon1": 10},
            {"id": 406007, "date": cls.days[2], "patientName": "BN C2", "birthYear": 1978, "gender": "Nữ", "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "Polyp ĐT", "method": "PTNS cắt ĐT", "mainSurgeon": 6, "assistSurgeon1": 12},
            # T5 (3): 1 mine (assist4 robot!) => all=1, mine=1, robot=1, yc=0
            {"id": 406008, "date": cls.days[3], "patientName": "BN D1", "birthYear": 1958, "gender": "Nam", "surgeryType": "robot", "approachType": "robot", "diagnosis": "K đại tràng", "method": "Robot cắt ĐT", "mainSurgeon": 1, "assistSurgeon1": 8, "assistSurgeon2": 11, "assistSurgeon3": 47, "assistSurgeon4": 2},
        ]

        synth_db = {
            "_version": 15,
            "staff": src_db.get("staff", []),
            "departedStaff": src_db.get("departedStaff", []),
            "rooms": [],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "surgeries": synth_surgeries,
            "surgeriesTrash": [],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [],
            "conferences": [],
            "nckhItems": [],
            "shcmSchedule": [],
            "shcmSettings": {},
            "patients": [],
            "specialTeams": [],
            "robotCases": [],
        }
        (cls.data_dir / "db.json").write_text(json.dumps(synth_db, ensure_ascii=False), encoding="utf-8")

        cls.jwt_secret = "feat406-quick-filter-test-secret-2026-32bytes"
        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = cls.jwt_secret
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.port = _free_port()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        _wait_server(cls.base_url)

        now = datetime.datetime.now(datetime.timezone.utc)
        cls.admin_token = pyjwt.encode(
            {"sub": "vkan", "name": "BSCKII. Vũ Khương An", "role": "BS Phó trưởng khoa", "isAdmin": True, "isSuperAdmin": True, "staffId": 2, "sessionEpoch": 1, "exp": now + datetime.timedelta(hours=2), "iat": now},
            cls.jwt_secret,
            algorithm="HS256",
        )

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.server.shutdown()
            cls.server.server_close()
        except Exception:
            pass
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    def _open_page(self, browser, width: int, height: int, theme: str = "light", is_mobile: bool = False):
        ctx = browser.new_context(viewport={"width": width, "height": height}, is_mobile=is_mobile)
        ctx.add_init_script(
            f"""(() => {{
                localStorage.setItem('ptdtt_jwt', {json.dumps(self.admin_token)});
                localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
                localStorage.setItem('ptdtt_disable_tutorials', '1');
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
                localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed', '1');
                localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');
                if (document.documentElement) document.documentElement.setAttribute('data-theme', {json.dumps(theme)});
            }})();"""
        )
        page = ctx.new_page()
        console_errors: list[str] = []
        page_errors: list[str] = []
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" and "emr.com.vn" not in m.text else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.goto(self.base_url, wait_until="networkidle")
        page.wait_for_selector("#main-content", timeout=15000)
        page.evaluate("(t) => document.documentElement.setAttribute('data-theme', t)", theme)
        page.evaluate("() => App.navigate('surgery')")
        page.wait_for_selector("#surgery-page", timeout=15000)
        page.wait_for_timeout(250)
        return ctx, page, console_errors, page_errors

    def test_01_mobile_quick_filters_sync_day_pills_week_pill_and_table(self) -> None:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for theme in ("light", "dark"):
                ctx, page, cerrs, perrs = self._open_page(browser, 390, 844, theme=theme, is_mobile=True)

                # Select T4 (index 2) which has 2 total cases and 0 cases for vkan
                page.evaluate("(ds) => SurgeryPage.selectDay(ds)", self.days[2])
                page.wait_for_timeout(150)

                def _pill_badges():
                    return page.evaluate("() => Array.from(document.querySelectorAll('.surgery-day-pill .surg-pill-badge')).map(el => el.innerText.trim())")

                # Default: 'all'
                self.assertEqual(_pill_badges(), ["2", "3", "2", "1", "0", "0", "0"])
                self.assertIn("Tuần: 8 ca", page.locator("#surg-mobile-summary-toggle").inner_text())

                # Click 'Ca của tôi' -> updates T2–CN (includes main + assist1 + assist4 robot), keeps T4 selected!
                page.click('[data-surg-qfilter="mine"]')
                page.wait_for_timeout(150)
                self.assertEqual(_pill_badges(), ["1", "1", "0", "1", "0", "0", "0"])
                self.assertIn("Tuần: 3/8 ca", page.locator("#surg-mobile-summary-toggle").inner_text())
                self.assertEqual(page.evaluate("() => SurgeryPage._selectedDayStr"), self.days[2])
                self.assertIn("0 ca phẫu thuật (lọc từ 2 ca)", page.locator(".surg-day-focus-subtitle").inner_text())

                # Check overflow & touch target height on mobile quick filters
                metrics = page.evaluate("""() => ({
                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    minQfilterH: Math.min(...Array.from(document.querySelectorAll('.surg-qfilter-pill')).map(el => el.getBoundingClientRect().height)),
                })""")
                self.assertLessEqual(metrics["overflow"], 1)
                self.assertGreaterEqual(metrics["minQfilterH"], 44.0)

                # Summary sheet matches filtered total 3 / 8
                page.click("#surg-mobile-summary-toggle")
                page.wait_for_selector(".surg-summary-sheet-total", timeout=5000)
                sheet_txt = page.locator(".surg-summary-sheet-total").inner_text()
                self.assertIn("Tổng đã lọc", sheet_txt)
                self.assertIn("3 / 8 ca", sheet_txt)
                page.evaluate("() => Modal.close()")

                # Switch to 'Xem bảng tuần' while 'mine' is active
                page.evaluate("() => SurgeryPage.setMobileViewMode('week')")
                page.wait_for_timeout(150)
                week_counts = page.evaluate("() => Array.from(document.querySelectorAll('.surgery-day-count')).map(el => el.innerText.trim())")
                self.assertEqual(week_counts, ["1 ca", "1 ca", "0 ca", "1 ca", "0 ca", "0 ca", "0 ca"])

                # Switch back to day view and test Robot & Yêu cầu filters
                page.evaluate("() => SurgeryPage.setMobileViewMode('day')")
                page.click('[data-surg-qfilter="robot"]')
                page.wait_for_timeout(150)
                self.assertEqual(_pill_badges(), ["0", "1", "0", "1", "0", "0", "0"])
                self.assertIn("Tuần: 2/8 ca", page.locator("#surg-mobile-summary-toggle").inner_text())

                page.click('[data-surg-qfilter="yeucau"]')
                page.wait_for_timeout(150)
                self.assertEqual(_pill_badges(), ["1", "1", "1", "0", "0", "0", "0"])
                self.assertIn("Tuần: 3/8 ca", page.locator("#surg-mobile-summary-toggle").inner_text())

                self.assertEqual(perrs, [])
                self.assertEqual(cerrs, [])
                ctx.close()
            browser.close()

    def test_02_desktop_mine_toggle_and_filter_mutual_exclusion(self) -> None:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for theme in ("light", "dark"):
                ctx, page, cerrs, perrs = self._open_page(browser, 1440, 900, theme=theme, is_mobile=False)

                mine_btn = page.locator("#surg-desktop-mine-btn")
                self.assertTrue(mine_btn.is_visible())
                self.assertEqual(mine_btn.get_attribute("aria-pressed"), "false")

                def _day_counts():
                    return page.evaluate("() => Array.from(document.querySelectorAll('.surgery-day-count')).map(el => el.innerText.trim())")

                self.assertEqual(_day_counts(), ["2 ca", "3 ca", "2 ca", "1 ca", "0 ca", "0 ca", "0 ca"])

                # Toggle 'Ca của tôi' on
                mine_btn.click()
                page.wait_for_timeout(150)
                self.assertEqual(mine_btn.get_attribute("aria-pressed"), "true")
                self.assertEqual(_day_counts(), ["1 ca", "1 ca", "0 ca", "1 ca", "0 ca", "0 ca", "0 ca"])
                total_txt = page.locator(".surgery-summary-total").inner_text()
                self.assertIn("Tổng đã lọc", total_txt)
                self.assertIn("3/8", total_txt.replace(" ", ""))

                # Raw surgeries for PNG export remain intact
                raw_len = page.evaluate("() => SurgeryPage.getAllSurgeries().length")
                self.assertEqual(raw_len, 8)

                # Selecting a specific doctor in dropdown turns off 'Ca của tôi'
                page.select_option("#surg-filter-doc", "6")
                page.wait_for_timeout(150)
                self.assertEqual(page.locator("#surg-desktop-mine-btn").get_attribute("aria-pressed"), "false")
                self.assertEqual(page.evaluate("() => SurgeryPage._mobileQuickFilter"), "all")

                # Re-clicking 'Ca của tôi' resets '#surg-filter-doc' back to 'all'
                page.locator("#surg-desktop-mine-btn").click()
                page.wait_for_timeout(150)
                self.assertEqual(page.locator("#surg-desktop-mine-btn").get_attribute("aria-pressed"), "true")
                self.assertEqual(page.evaluate("() => SurgeryPage._filterDoctor"), "all")
                self.assertEqual(_day_counts(), ["1 ca", "1 ca", "0 ca", "1 ca", "0 ca", "0 ca", "0 ca"])

                self.assertEqual(perrs, [])
                self.assertEqual(cerrs, [])
                ctx.close()
            browser.close()


if __name__ == "__main__":
    unittest.main()
