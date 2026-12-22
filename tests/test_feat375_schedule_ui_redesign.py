"""End-to-end Playwright verification for Weekly Schedule UI Redesign (FEAT-375)."""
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

from playwright.sync_api import sync_playwright

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent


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


class TestFeat375ScheduleUiRedesign(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat375_")
        tmp_path = pathlib.Path(cls.tmp_root_obj.name)
        data_dir = tmp_path / "data"
        log_dir = tmp_path / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                shutil.copy2(src, data_dir / rel)

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        synth_staff = (src_db.get("staff") or [])[:18]
        today = datetime.date.today()
        monday = today - datetime.timedelta(days=today.weekday())
        wk_key = monday.isoformat()
        day_codes = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]
        today_code = day_codes[today.weekday()]

        bs_staff = [
            s for s in synth_staff
            if s and not s.get("excludeFromSchedule") and int(s.get("id") or 0) != 50
            and any(tok in str(s.get("role") or "") for tok in ("Bác sĩ", "Trưởng khoa", "Phó trưởng khoa"))
        ]
        doc1, doc2, doc3, doc4 = [s["id"] for s in bs_staff[:4]]

        synth_db = {
            "_version": 15,
            "staff": synth_staff,
            "departedStaff": [],
            "rooms": (src_db.get("rooms") or [])[:4],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [
                {
                    "id": 37501,
                    "weekKey": wk_key,
                    "positions": {
                        "trucKhoa": {f"{today_code}_0": doc1},
                        "mo": {f"{today_code}_0": doc2, f"{today_code}_1": doc3},
                    },
                    "noteItems": [
                        {
                            "id": "note-abs-1",
                            "type": "leave",
                            "staffIds": [doc4],
                            "days": [today_code],
                            "session": "all",
                            "isAbsence": True,
                            "detail": "Nghỉ phép test",
                        }
                    ],
                    "freeNotes": "",
                    "notes": "",
                    "robotSurgery": [],
                }
            ],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [],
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
            "robotConsults": [],
        }
        (data_dir / "db.json").write_text(json.dumps(synth_db, ensure_ascii=False), encoding="utf-8")
        src_auth = json.loads((REPO_ROOT / "data" / "auth.json").read_text(encoding="utf-8"))
        (data_dir / "auth.json").write_text(json.dumps(src_auth, ensure_ascii=False), encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "feat375-schedule-redesign-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        importlib.import_module("surgery_approval_routes")
        importlib.import_module("robot_schedule_routes")

        cls.users = src_auth.get("users", {})
        cls.admin_key = "vkan" if "vkan" in cls.users else next(iter(cls.users.keys()))
        cls.viewer_key = next(
            (
                k
                for k, u in cls.users.items()
                if not u.get("isAdmin") and not u.get("isSuperAdmin") and int(u.get("staffId") or 0) not in (3, 12) and k.lower() != "pttminh" and not u.get("disabled")
            ),
            None,
        )
        cls.admin_token = cls.sf._create_jwt(cls.admin_key, cls.users[cls.admin_key])
        cls.viewer_token = cls.sf._create_jwt(cls.viewer_key, cls.users[cls.viewer_key]) if cls.viewer_key else None
        cls.doc1 = doc1
        cls.doc4 = doc4

        cls.port = _free_port()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.srv_thread = threading.Thread(
            target=lambda: cls.sf.app.run(
                host="127.0.0.1", port=cls.port, debug=False, use_reloader=False, threaded=True
            ),
            daemon=True,
        )
        cls.srv_thread.start()
        _wait_server(cls.base_url)

    @classmethod
    def tearDownClass(cls) -> None:
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        if getattr(cls, "tmp_root_obj", None):
            cls.tmp_root_obj.cleanup()

    def _open(self, browser, width, height, user_key, token, theme="light"):
        u = self.users[user_key]
        session_obj = {
            "staffId": u.get("staffId"),
            "username": user_key,
            "name": u.get("name", user_key),
            "role": u.get("role", "user"),
            "title": u.get("title", ""),
            "isAdmin": bool(u.get("isAdmin", False)),
            "isSuperAdmin": bool(u.get("isSuperAdmin", False)),
            "isRobotCoordinator": bool(u.get("isRobotCoordinator", False)),
            "mustChangePassword": False,
        }
        ctx = browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        ctx.route(
            "**/api/emr*",
            lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'),
        )
        ctx.route(
            "**/api/auth/local-session",
            lambda r: r.fulfill(status=401, content_type="application/json", body='{"authenticated":false}'),
        )
        ctx.add_init_script(
            f"""
            localStorage.setItem('ptdtt_auth_token', {json.dumps(token)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');
            localStorage.setItem('ptdtt_icon_guide_seen', '1');
            localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            """
        )
        page = ctx.new_page()
        page_errs = []
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function("() => Boolean(typeof App !== 'undefined' && typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)
        page.evaluate("() => App.navigate('schedule')")
        page.wait_for_selector("#schedule-page .sched-toolbar", timeout=10000)
        page.wait_for_timeout(200)
        return ctx, page, page_errs

    def test_01_desktop_editor_sticky_groups_mo_collapse_dirty_and_ctrl_s(self) -> None:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx, page, errs = self._open(browser, 1440, 900, self.admin_key, self.admin_token, "light")
            try:
                info = page.evaluate("""() => {
                    const tb = document.getElementById('sched-toolbar');
                    const wrap = document.querySelector('.schedule-table-wrap');
                    const th = document.querySelector('.schedule-table thead th');
                    const lbl = document.querySelector('.schedule-pos-label');
                    const grpHeaders = document.querySelectorAll('tr.schedule-group-header').length;
                    const oldBanner = document.querySelectorAll('.schedule-alert-banner').length;
                    const todayCells = document.querySelectorAll('td.schedule-cell.is-today').length;
                    const moVisible = document.querySelectorAll('tr[data-group="mo"]:not(.schedule-row-collapsed)').length;
                    const moTotal = document.querySelectorAll('tr[data-group="mo"]').length;
                    const statusTxt = document.getElementById('sched-status-summary')?.textContent || '';
                    return {
                        tbPos: getComputedStyle(tb).position,
                        wrapOverflow: getComputedStyle(wrap).overflowY,
                        thPos: getComputedStyle(th).position,
                        lblPos: getComputedStyle(lbl).position,
                        grpHeaders,
                        oldBanner,
                        todayCells,
                        moVisible,
                        moTotal,
                        statusTxt,
                        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                    };
                }""")
                self.assertEqual(info["tbPos"], "sticky")
                self.assertEqual(info["wrapOverflow"], "auto")
                self.assertEqual(info["thPos"], "sticky")
                self.assertEqual(info["lblPos"], "sticky")
                self.assertEqual(info["grpHeaders"], 4)
                self.assertEqual(info["oldBanner"], 0)
                self.assertGreater(info["todayCells"], 0)
                self.assertEqual(info["moVisible"], 3)  # maxFilled=1 -> 1+2=3
                self.assertEqual(info["moTotal"], 12)
                self.assertIn("1 ghi chú vắng · 0 xung đột", info["statusTxt"])
                self.assertFalse(info["overflowX"])

                # Status strip defaults collapsed (FEAT-376) -> expand/collapse toggle works
                self.assertFalse(page.locator("#sched-status-strip-body").is_visible())
                self.assertEqual(page.locator("#sched-status-strip-toggle").get_attribute("aria-expanded"), "false")
                self.assertIn("Chi tiết", page.locator("#sched-status-strip-toggle").inner_text())
                page.click("#sched-status-strip-toggle")
                self.assertTrue(page.locator("#sched-status-strip-body").is_visible())
                self.assertEqual(page.locator("#sched-status-strip-toggle").get_attribute("aria-expanded"), "true")
                page.click("#sched-status-strip-toggle")
                self.assertFalse(page.locator("#sched-status-strip-body").is_visible())

                # Expand Mổ row via button
                page.click("#sched-mo-add-row-btn")
                self.assertEqual(page.locator('tr[data-group="mo"]:not(.schedule-row-collapsed)').count(), 4)

                # Edit a cell -> dirty badge & cell outline
                page.select_option('.schedule-select[data-pos="pkB023"][data-cell="T2_0"]', str(self.doc4))
                page.wait_for_timeout(100)
                self.assertTrue(page.locator("#sched-dirty-badge").is_visible())
                self.assertIn("chưa lưu", page.locator("#sched-dirty-badge").inner_text())
                self.assertGreaterEqual(page.locator("td.schedule-cell.is-dirty-cell").count(), 1)

                # Trying nextWeek() opens unsaved modal
                page.evaluate("() => SchedulePage.nextWeek()")
                page.wait_for_selector("#sched-unsaved-save-btn", timeout=5000)
                page.click("#sched-unsaved-cancel-btn")
                page.wait_for_timeout(100)

                # Desktop Robot section toggle collapse/expand
                page.click("#sched-robot-desktop-toggle")
                self.assertFalse(page.locator("#sched-robot-body-wrap").is_visible())
                page.click("#sched-robot-desktop-toggle")
                self.assertTrue(page.locator("#sched-robot-body-wrap").is_visible())

                # Ctrl+S saves & clears dirty badge (resolve any warning dialog if shown)
                page.keyboard.press("Control+s")
                page.wait_for_timeout(600)
                if page.locator("#confirm-ok").count() > 0 and page.locator("#confirm-ok").is_visible():
                    page.click("#confirm-ok")
                    page.wait_for_timeout(600)
                self.assertFalse(page.locator("#sched-dirty-badge").is_visible())

                # Expanding strip then switching week resets it back to collapsed (FEAT-376)
                page.click("#sched-status-strip-toggle")
                self.assertTrue(page.locator("#sched-status-strip-body").is_visible())
                page.evaluate("() => SchedulePage.nextWeek()")
                page.wait_for_timeout(150)
                self.assertFalse(page.locator("#sched-status-strip-body").is_visible())
                self.assertEqual(page.locator("#sched-status-strip-toggle").get_attribute("aria-expanded"), "false")
                self.assertEqual(errs, [])
            finally:
                ctx.close()
                browser.close()

    def test_02_readonly_desktop_mobile_and_webkit_parity(self) -> None:
        if not self.viewer_key or not self.viewer_token:
            self.skipTest("No readonly viewer user in auth.json")
        with sync_playwright() as p:
            for engine_name in ("chromium", "webkit"):
                eng = p.webkit if engine_name == "webkit" else p.chromium
                browser = eng.launch()
                # Desktop readonly Dark #0C1022
                ctx_d, page_d, errs_d = self._open(browser, 1440, 900, self.viewer_key, self.viewer_token, "dark")
                try:
                    ro_info = page_d.evaluate("""() => {
                        const dashCount = Array.from(document.querySelectorAll('.schedule-cell.readonly .schedule-name')).filter(e => e.textContent.trim() === '—').length;
                        const moRows = document.querySelectorAll('tr[data-group="mo"]').length;
                        return {
                            dashCount,
                            moRows,
                            overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                        };
                    }""")
                    self.assertEqual(ro_info["dashCount"], 0)
                    self.assertEqual(ro_info["moRows"], 2)  # only filled slots 0 and 1
                    self.assertFalse(ro_info["overflowX"])
                    self.assertEqual(errs_d, [])
                finally:
                    ctx_d.close()

                # Mobile readonly 390x844 Dark
                ctx_m, page_m, errs_m = self._open(browser, 390, 844, self.viewer_key, self.viewer_token, "dark")
                try:
                    mob = page_m.evaluate("""() => {
                        const tb = document.getElementById('sched-toolbar');
                        const absStrip = document.querySelector('.schedule-day-card .sched-day-absence-strip');
                        const emptyToggle = document.getElementById('sched-mobile-empty-toggle');
                        return {
                            tbPos: getComputedStyle(tb).position,
                            hasAbsStrip: !!absStrip,
                            hasEmptyToggle: !!emptyToggle,
                            emptyToggleH: emptyToggle ? Math.round(emptyToggle.getBoundingClientRect().height) : 0,
                            overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                        };
                    }""")
                    self.assertEqual(mob["tbPos"], "static")
                    self.assertTrue(mob["hasAbsStrip"])
                    self.assertTrue(mob["hasEmptyToggle"])
                    self.assertGreaterEqual(mob["emptyToggleH"], 44)
                    self.assertFalse(mob["overflowX"])
                    self.assertEqual(errs_m, [])
                finally:
                    ctx_m.close()
                browser.close()


if __name__ == "__main__":
    unittest.main()
