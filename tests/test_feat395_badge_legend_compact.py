#!/usr/bin/env python3
"""
Verification Suite for FEAT-395:
Thiết kế gọn cảnh báo vượt cột và tạo bảng chú giải badge trên Lịch mổ tuần:
1. Bỏ hoàn toàn khung đỏ `.surgery-overcol-legend` trên Desktop & Mobile.
2. Desktop (1280x900 & 1024x768):
   - Nút `#surg-legend-btn` hiển thị, `#surg-legend-popover` ẩn mặc định.
   - Bấm mở popover: đúng 3 dòng `.surg-legend-row` (Màu loại mổ, `!`, `>16g`).
   - Đóng bằng phím `Escape` và đóng khi bấm ngoài `.surg-legend-bar`.
   - Pill `#surg-overcol-count-pill` chỉ hiện khi tuần có >= 1 ca vượt cột, bấm mở popover.
   - Gom 2 nhóm `Loại mổ` | `Đường mổ`, chỉ còn đúng 1 chip `Robot` (bỏ chip trùng).
   - 0px horizontal overflow, 0 console/page errors.
3. Mobile (390x844):
   - Pill `#surg-mobile-overcol-pill` hiển thị, chiều cao chạm >= 44px.
   - Bấm mở bottom sheet `.surg-summary-sheet` có đúng 3 dòng chú giải và 1 chip `Robot`.
   - 0px horizontal overflow, 0 console/page errors.
"""

from __future__ import annotations

import copy
import datetime
import importlib
import json
import os
import pathlib
import socket
import sys
import tempfile
import threading
import unittest

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat395BadgeLegendCompact(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat395_")
        cls.tmp_root = pathlib.Path(cls.tmp_obj.name)
        cls.data_dir = cls.tmp_root / "data"
        cls.log_dir = cls.tmp_root / "logs"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (cls.data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = "feat395-badge-legend-test-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls._orig_sf_attrs = {
            "DATA_DIR": cls.sf.DATA_DIR,
            "DATA_FILE": cls.sf.DATA_FILE,
            "AUTH_FILE": cls.sf.AUTH_FILE,
            "LOG_DIR": cls.sf.LOG_DIR,
            "_DB_LOCK_FILE": cls.sf._DB_LOCK_FILE,
            "_data_lock": cls.sf._data_lock,
        }

        today = datetime.date.today()
        today_str = today.isoformat()
        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        surgeries = [
            {
                "id": 99501,
                "patientName": "TRẦN CHƯƠNG TRÌNH",
                "birthYear": 1970,
                "gender": "Nam",
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "date": today_str,
                "duration": 60,
                "diagnosis": "Thoát vị bẹn",
                "method": "Lichtenstein",
                "mainSurgeon": 2,
                "assistSurgeon1": 9,
            },
            {
                "id": 99502,
                "patientName": "LÊ YÊU CẦU",
                "birthYear": 1965,
                "gender": "Nữ",
                "surgeryType": "yeucau",
                "approachType": "noisoi",
                "isAfter16h": True,
                "date": today_str,
                "duration": 90,
                "diagnosis": "Sỏi túi mật",
                "method": "PTNS cắt túi mật",
                "mainSurgeon": 2,
                "assistSurgeon1": 9,
            },
            {
                "id": 99503,
                "patientName": "PHẠM ROBOT",
                "birthYear": 1960,
                "gender": "Nam",
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "H",
                "robotCaseSlot": "Ca 1",
                "date": today_str,
                "duration": 180,
                "diagnosis": "U trực tràng",
                "method": "PT Robot cắt trước thấp",
                "mainSurgeon": 1,
                "assistSurgeon1": 6,
            },
        ]
        db_payload = {
            "_version": 20,
            "staff": copy.deepcopy(src_db.get("staff") or []),
            "departedStaff": [],
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "shcmSchedule": [],
            "plans": [],
            "surgeries": surgeries,
            "surgeriesTrash": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [],
            "patients": [],
            "rooms": [],
            "surgerySchedule": [],
            "conferences": [],
            "nckhItems": [],
            "robotCases": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": {"rolloutAccessMode": "superadmin_only", "sandboxOnlyMode": True},
            "nextIds": {"staff": 200, "surgeries": 100000, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat395TestPass2026!")
        users = {
            "vkan": {
                "passwordHash": pw_hash,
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
            }
        }
        cls.auth_file = cls.data_dir / "auth.json"
        cls.auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(cls.auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = threading.RLock()

        cls.port = _find_free_port()
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.browser.close()
        finally:
            cls.pw.stop()
        cls.server.shutdown()
        cls.thread.join(timeout=5)
        for k, v in cls._orig_sf_attrs.items():
            setattr(cls.sf, k, v)
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    def _api_login(self) -> tuple[str, dict]:
        r = self.sf.app.test_client().post(
            "/api/auth/login",
            json={"username": "vkan", "password": "Feat395TestPass2026!"},
        )
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        b = r.get_json()
        return b["token"], b["user"]

    def _login(self, page, tok: str, user: dict) -> None:
        page.goto(self.base_url + "/manifest.json", wait_until="load", timeout=10000)
        page.evaluate(
            """([t, u]) => {
                localStorage.setItem('ptdtt_jwt', t);
                localStorage.setItem('ptdtt_user', u);
                localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                localStorage.setItem('ptdtt_theme', 'light');
                localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                localStorage.setItem('ptdtt_disable_tutorials', '1');
            }""",
            [tok, json.dumps(user)],
        )
        page.goto(self.base_url + "/", wait_until="networkidle", timeout=20000)
        page.wait_for_function(
            "() => typeof Store !== 'undefined' && Store._hasLoadedServerOnce && typeof App !== 'undefined'",
            timeout=20000,
        )
        page.evaluate("() => App.navigate('surgery')")
        page.wait_for_selector("#surgery-page .surgery-summary-panel", state="attached", timeout=15000)

    def test_desktop_and_mobile_compact_legend(self) -> None:
        tok, user = self._api_login()

        # 1. Desktop (1280x900 & 1024x768)
        ctx = self.browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        page = ctx.new_page()
        console_errors: list[str] = []
        page_errors: list[str] = []
        page.on("console", lambda m: console_errors.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        try:
            self._login(page, tok, user)

            # Old red banner must be gone
            self.assertEqual(page.locator(".surgery-overcol-legend").count(), 0)

            # Grouped summary chips: Loại mổ | Đường mổ, single Robot chip
            grp_labels = page.eval_on_selector_all(".surg-sum-group-label", "els => els.map(e => e.textContent.trim())")
            self.assertEqual(grp_labels, ["Loại mổ", "Đường mổ"])
            robot_chip_count = page.eval_on_selector_all(
                ".surgery-summary-panel .surgery-summary-chip .surgery-summary-label",
                "els => els.filter(e => e.textContent.trim() === 'Robot').length",
            )
            self.assertEqual(robot_chip_count, 1)

            # Force 1 over-column case via override & re-render
            page.evaluate(
                """() => {
                    window.__origEvalCol = SurgeryPage.evaluateCaseColumnStatus.bind(SurgeryPage);
                    SurgeryPage.evaluateCaseColumnStatus = function(s) {
                        if (s && Number(s.id) === 99501) return { isOverColumn: true, reason: 'Vượt cột test' };
                        return { isOverColumn: false, reason: '' };
                    };
                    App.renderCurrentPage();
                }"""
            )
            page.wait_for_selector("#surg-overcol-count-pill", state="visible", timeout=5000)
            self.assertIn("1 ca vượt cột", page.inner_text("#surg-overcol-count-pill"))

            # Popover hidden by default
            self.assertTrue(page.locator("#surg-legend-popover").is_hidden())
            self.assertEqual(page.get_attribute("#surg-legend-btn", "aria-expanded"), "false")

            # Click legend button -> opens with exactly 3 rows
            page.click("#surg-legend-btn")
            self.assertTrue(page.locator("#surg-legend-popover").is_visible())
            self.assertEqual(page.get_attribute("#surg-legend-btn", "aria-expanded"), "true")
            rows = page.locator("#surg-legend-popover .surg-legend-row")
            self.assertEqual(rows.count(), 3)
            pop_txt = page.inner_text("#surg-legend-popover")
            for kw in ("Chương trình", "!", ">16g"):
                self.assertIn(kw, pop_txt)
            self.assertEqual(page.locator("#surg-legend-popover .surg-legend-note").count(), 0)
            self.assertNotIn("Badge chỉ hiển thị trên web", pop_txt)

            # Escape closes popover
            page.keyboard.press("Escape")
            self.assertTrue(page.locator("#surg-legend-popover").is_hidden())
            self.assertEqual(page.get_attribute("#surg-legend-btn", "aria-expanded"), "false")

            # Click overcol pill opens popover; click outside closes it
            page.click("#surg-overcol-count-pill")
            self.assertTrue(page.locator("#surg-legend-popover").is_visible())
            page.click(".page-title")
            self.assertTrue(page.locator("#surg-legend-popover").is_hidden())

            # Overflow checks at 1280x900 and 1024x768
            for w, h in ((1280, 900), (1024, 768)):
                page.set_viewport_size({"width": w, "height": h})
                ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                self.assertLessEqual(ov, 1, f"Desktop {w}x{h} overflow: {ov}px")

            # Clear override -> pill disappears
            page.evaluate(
                """() => {
                    SurgeryPage.evaluateCaseColumnStatus = function() { return { isOverColumn: false, reason: '' }; };
                    App.renderCurrentPage();
                }"""
            )
            self.assertEqual(page.locator("#surg-overcol-count-pill").count(), 0)
        finally:
            ctx.close()

        self.assertEqual(console_errors, [], f"Desktop console errors: {console_errors}")
        self.assertEqual(page_errors, [], f"Desktop page errors: {page_errors}")

        # 2. Mobile (390x844)
        mctx = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            service_workers="block",
        )
        mctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        mpage = mctx.new_page()
        m_console_errors: list[str] = []
        m_page_errors: list[str] = []
        mpage.on("console", lambda m: m_console_errors.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        mpage.on("pageerror", lambda e: m_page_errors.append(str(e)))
        try:
            self._login(mpage, tok, user)
            mpage.evaluate(
                """() => {
                    SurgeryPage.evaluateCaseColumnStatus = function(s) {
                        if (s && Number(s.id) === 99501) return { isOverColumn: true, reason: 'Vượt cột test' };
                        return { isOverColumn: false, reason: '' };
                    };
                    App.renderCurrentPage();
                }"""
            )
            pill = mpage.locator("#surg-mobile-overcol-pill")
            pill.wait_for(state="visible", timeout=5000)
            bbox = pill.bounding_box()
            self.assertIsNotNone(bbox)
            self.assertGreaterEqual(bbox["height"], 44.0, f"Mobile pill height < 44px: {bbox}")

            pill.click()
            mpage.wait_for_selector(".surg-summary-sheet .surg-badge-legend", timeout=5000)
            self.assertEqual(mpage.locator(".surg-summary-sheet .surg-legend-row").count(), 3)
            self.assertEqual(mpage.locator(".surg-summary-sheet .surgery-overcol-legend").count(), 0)
            self.assertEqual(mpage.locator(".surg-summary-sheet .surg-legend-note").count(), 0)
            self.assertNotIn("Badge chỉ hiển thị trên web", mpage.inner_text(".surg-summary-sheet"))
            m_robot_chips = mpage.eval_on_selector_all(
                ".surg-summary-sheet .surgery-summary-chip .surgery-summary-label",
                "els => els.filter(e => e.textContent.trim() === 'Robot').length",
            )
            self.assertEqual(m_robot_chips, 1)

            # BUG-396: Verify CSS Grid 2-col layout and full-width group labels in both Light & Dark
            for theme in ("light", "dark"):
                mpage.evaluate(f"() => document.documentElement.setAttribute('data-theme', '{theme}')")
                grid_info = mpage.evaluate(
                    """() => {
                        const grid = document.querySelector('.surg-summary-sheet-grid');
                        const gr = grid.getBoundingClientRect();
                        const labels = Array.from(grid.querySelectorAll('.surg-sheet-group-label')).map(el => {
                            const r = el.getBoundingClientRect();
                            return { text: el.textContent.trim(), width: r.width, top: r.top, bottom: r.bottom };
                        });
                        const chips = Array.from(grid.querySelectorAll('.surgery-summary-chip')).map(el => {
                            const r = el.getBoundingClientRect();
                            const lbl = el.querySelector('.surgery-summary-label').getBoundingClientRect();
                            const cnt = el.querySelector('.surgery-summary-count').getBoundingClientRect();
                            return { top: r.top, bottom: r.bottom, labelRight: lbl.right, countLeft: cnt.left };
                        });
                        return {
                            display: getComputedStyle(grid).display,
                            gridWidth: gr.width,
                            labels,
                            chips,
                            overflow: document.documentElement.scrollWidth - window.innerWidth,
                        };
                    }"""
                )
                self.assertEqual(grid_info["display"], "grid", f"{theme}: expected grid")
                self.assertEqual(len(grid_info["labels"]), 2, f"{theme}: expected 2 group labels")
                for lbl in grid_info["labels"]:
                    self.assertGreaterEqual(lbl["width"], grid_info["gridWidth"] * 0.9, f"{theme}: label too narrow: {lbl}")
                # No chip should overlap the same vertical band as either group label
                l1, l2 = grid_info["labels"][0], grid_info["labels"][1]
                for ch in grid_info["chips"]:
                    overlaps_l1 = not (ch["top"] >= l1["bottom"] - 1 or ch["bottom"] <= l1["top"] + 1)
                    overlaps_l2 = not (ch["top"] >= l2["bottom"] - 1 or ch["bottom"] <= l2["top"] + 1)
                    self.assertFalse(overlaps_l1 or overlaps_l2, f"{theme}: chip overlaps group label: {ch}")
                    self.assertLessEqual(ch["labelRight"], ch["countLeft"] + 1, f"{theme}: label/count overlap: {ch}")
                self.assertLessEqual(grid_info["overflow"], 1, f"{theme}: overflow {grid_info['overflow']}px")

            mpage.evaluate("() => Modal.close()")

            ov_m = mpage.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            self.assertLessEqual(ov_m, 1, f"Mobile overflow: {ov_m}px")
        finally:
            mctx.close()

        self.assertEqual(m_console_errors, [], f"Mobile console errors: {m_console_errors}")
        self.assertEqual(m_page_errors, [], f"Mobile page errors: {m_page_errors}")


if __name__ == "__main__":
    unittest.main()
