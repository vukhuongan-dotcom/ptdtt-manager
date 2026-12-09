#!/usr/bin/env python3
"""
Verification Suite for BUG-302 (Notification Drawer Header No-Overlap on Honor 500 360px,
320-430px Mobile & Desktop Light/Dark).
"""

from __future__ import annotations

import copy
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


class TestBug302NotifDrawerHeaderNoOverlap(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in (
                "PTDTT_DATA_DIR",
                "PTDTT_LOG_DIR",
                "JWT_SECRET",
                "PTDTT_TESTING",
                "PTDTT_NOTIF_PILOT_STAFF_IDS",
                "PTDTT_PUSH_DISABLED",
                "PTDTT_DISABLE_LOCAL_AUTOLOGIN",
            )
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug302_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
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
        os.environ["JWT_SECRET"] = "bug302-drawer-header-no-overlap-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = "1,2,3,6,9,45"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.neng = importlib.import_module("notification_engine")

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_iso = cls.neng.now_vn_dt().date().isoformat()
        cls.db_template = {
            "_version": 20,
            "staff": copy.deepcopy(src_db.get("staff") or [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII.", "role": "BS Trưởng khoa", "color": "#1D2357", "status": "active"},
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "color": "#1D2357", "status": "active"},
            ]),
            "departedStaff": [],
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": {},
            "shcmSchedule": [],
            "plans": [{"id": 1, "title": "SHCM Demo", "date": today_iso}],
            "surgeries": [],
            "surgeriesTrash": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [],
            "robotCases": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "tasks": 600, "notifications": 20},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "tasks": 1, "notifications": 1, "robotCases": 1},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(cls.db_template, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Bug302TestPass2026!")
        cls.users = {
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
            },
        }
        cls.auth_file = cls.data_dir / "auth.json"
        cls.auth_file.write_text(json.dumps({"users": cls.users}, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(cls.auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True

        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

        cls.server_port = _find_free_port()
        cls.httpd = make_server("127.0.0.1", cls.server_port, cls.sf.app, threaded=True)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.base_url = f"http://127.0.0.1:{cls.server_port}"

    @classmethod
    def tearDownClass(cls) -> None:
        for fn in (cls.httpd.shutdown, cls.httpd.server_close):
            try:
                fn()
            except Exception:
                pass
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

    def setUp(self) -> None:
        self.client = self.sf.app.test_client()
        self.data_file.write_text(json.dumps(self.db_template, ensure_ascii=False, indent=2), encoding="utf-8")
        self.auth_file.write_text(json.dumps({"users": self.users}, ensure_ascii=False, indent=2), encoding="utf-8")
        self.sf._login_attempts.clear()

        self.neng._INITIALIZED_PATHS.clear()
        sqlite_p = pathlib.Path(self.neng.get_sqlite_path(str(self.data_dir)))
        for suffix in ("", "-wal", "-shm"):
            p = pathlib.Path(str(sqlite_p) + suffix)
            if p.exists():
                p.unlink()
        self.neng.ensure_notif_db(str(self.data_dir))

    def _login_api(self, username: str) -> tuple[str, dict]:
        resp = self.client.post("/api/auth/login", json={"username": username, "password": "Bug302TestPass2026!"})
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        body = resp.get_json()
        return body["token"], body

    def _seed_two_unread_one_read(self, token: str) -> None:
        n1 = self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            from_staff_id=2,
            module="system",
            notif_type="push_test",
            priority="urgent",
            title="🔔 Kiểm tra thông báo PTDTT #1",
            message="Thiết bị của bạn đã kết nối Web Push thành công.",
            enqueue_push=False,
        )
        self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            from_staff_id=2,
            module="system",
            notif_type="push_test",
            priority="urgent",
            title="🔔 Kiểm tra thông báo PTDTT #2",
            message="Thiết bị của bạn đã kết nối Web Push thành công.",
            enqueue_push=False,
        )
        self.neng.create_direct_notification(
            str(self.data_dir),
            to_staff_id=2,
            from_staff_id=2,
            module="schedule",
            notif_type="schedule_summary",
            priority="important",
            title="Lịch tuần",
            message="Lịch ngày mai (09/12): Đi mổ; Phẫu thuật: Mổ chính 8 ca.",
            enqueue_push=False,
        )
        res = self.client.post(
            "/api/notifications/v2/mark-read",
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json={"ids": [n1["id"]]},
        )
        self.assertEqual(res.status_code, 200, res.get_data(as_text=True))

    @staticmethod
    def _rect_overlaps(a: dict, b: dict) -> bool:
        return (
            a["right"] > b["left"] + 0.5
            and a["left"] < b["right"] - 0.5
            and a["bottom"] > b["top"] + 0.5
            and a["top"] < b["bottom"] - 0.5
        )

    def _measure_header_geometry(self, page, *, is_settings: bool = False) -> dict:
        return page.evaluate(
            """(isSettings) => {
                const drawer = document.getElementById('notif-drawer');
                const header = drawer.querySelector('.notif-drawer-header');
                const dr = drawer.getBoundingClientRect();
                const pick = (sel) => Array.from(header.querySelectorAll(sel)).map(el => {
                    const r = el.getBoundingClientRect();
                    return {
                        sel,
                        text: (el.textContent || '').trim(),
                        left: r.left,
                        right: r.right,
                        top: r.top,
                        bottom: r.bottom,
                        width: r.width,
                        height: r.height,
                    };
                });
                const elements = isSettings
                    ? [
                        ...pick('.notif-drawer-title-row .notif-icon-btn'),
                        ...pick('.notif-drawer-title'),
                        ...pick('.notif-drawer-actions .notif-icon-btn'),
                    ]
                    : [
                        ...pick('.notif-drawer-title'),
                        ...pick('.notif-pilot-pill'),
                        ...pick('.notif-unread-pill'),
                        ...pick('.notif-drawer-actions .notif-icon-btn'),
                        ...pick('.notif-drawer-bulk-actions .notif-text-btn'),
                    ];
                return {
                    drawer: { left: dr.left, right: dr.right, width: dr.width, scrollWidth: drawer.scrollWidth, clientWidth: drawer.clientWidth },
                    pills: [...pick('.notif-pilot-pill'), ...pick('.notif-unread-pill')],
                    iconBtns: pick('.notif-icon-btn'),
                    bulkBtns: pick('.notif-drawer-bulk-actions .notif-text-btn'),
                    elements,
                    hasBulkBar: Boolean(header.querySelector('.notif-drawer-bulk-actions')),
                };
            }""",
            is_settings,
        )

    def _assert_no_overlap_and_bounds(self, geo: dict, *, mobile: bool, ctx_label: str) -> None:
        dr = geo["drawer"]
        self.assertLessEqual(dr["scrollWidth"], dr["clientWidth"] + 1, f"{ctx_label}: overflow {dr}")
        elems = geo["elements"]
        self.assertGreaterEqual(len(elems), 3, f"{ctx_label}: missing elements {elems}")

        for el in elems:
            self.assertGreaterEqual(el["width"], 1, f"{ctx_label}: zero width {el}")
            self.assertGreaterEqual(el["height"], 1, f"{ctx_label}: zero height {el}")
            self.assertGreaterEqual(el["left"], dr["left"] - 1.0, f"{ctx_label}: clipped left {el} vs {dr}")
            self.assertLessEqual(el["right"], dr["right"] + 1.0, f"{ctx_label}: clipped right {el} vs {dr}")

        for i in range(len(elems)):
            for j in range(i + 1, len(elems)):
                a, b = elems[i], elems[j]
                self.assertFalse(
                    self._rect_overlaps(a, b),
                    f"{ctx_label}: bounding-box overlap between {a} and {b}",
                )

        for pill in geo["pills"]:
            self.assertLessEqual(pill["height"], 30.0, f"{ctx_label}: wrapped pill {pill}")

        if mobile:
            for btn in [*geo["iconBtns"], *geo["bulkBtns"]]:
                self.assertGreaterEqual(btn["width"], 44.0, f"{ctx_label}: touch target width < 44: {btn}")
                self.assertGreaterEqual(btn["height"], 44.0, f"{ctx_label}: touch target height < 44: {btn}")

    def test_01_drawer_header_no_overlap_honor500_mobile_and_desktop(self) -> None:
        tok, login_body = self._login_api("vkan")
        self._seed_two_unread_one_read(tok)
        user = login_body["user"]

        # Matrix: Chromium across 320, 360 (Honor 500), 390, 430, 1280 (Light & Dark); WebKit at 360x800 (Light & Dark)
        cases = []
        for vw, vh, is_mob in [(320, 667, True), (360, 800, True), (390, 844, True), (430, 932, True), (1280, 800, False)]:
            for theme in ("light", "dark"):
                cases.append(("chromium", vw, vh, is_mob, theme))
        for theme in ("light", "dark"):
            cases.append(("webkit", 360, 800, True, theme))

        for eng_name, vw, vh, is_mob, theme in cases:
            with self.subTest(engine=eng_name, vw=vw, vh=vh, theme=theme):
                ctx = self.browsers[eng_name].new_context(
                    viewport={"width": vw, "height": vh},
                    is_mobile=is_mob,
                    has_touch=is_mob,
                    service_workers="block",
                )
                ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
                page = ctx.new_page()
                cerrs, perrs, bad_resps = [], [], []
                page.on("console", lambda m: cerrs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
                page.on("pageerror", lambda e: perrs.append(str(e)))
                page.on("response", lambda r: bad_resps.append(f"{r.status} {r.url}") if r.status >= 400 else None)
                try:
                    page.add_init_script(f"""
                        localStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                        localStorage.setItem('ptdtt_user', {json.dumps(json.dumps(user))});
                        localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                        localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
                        localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                    """)
                    page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)

                    bell_sel = "#notif-bell-mobile" if is_mob else ".sidebar-bell-area .notif-bell-btn"
                    page.wait_for_selector(bell_sel, state="visible", timeout=8000)
                    page.wait_for_function("() => Boolean(typeof Notifications !== 'undefined' && Notifications._pilotHydrated === true)", timeout=8000)
                    page.click(bell_sel)
                    page.wait_for_selector("#notif-drawer .notif-drawer-bulk-actions .notif-text-btn", state="visible", timeout=5000)
                    page.wait_for_timeout(280)

                    feed_geo = self._measure_header_geometry(page, is_settings=False)
                    self.assertTrue(feed_geo["hasBulkBar"], f"{eng_name} {vw} {theme}: missing bulk bar")
                    self.assertTrue(any("2 mới" in p["text"] for p in feed_geo["pills"]), feed_geo["pills"])
                    self.assertEqual(len(feed_geo["bulkBtns"]), 2, feed_geo["bulkBtns"])
                    self._assert_no_overlap_and_bounds(feed_geo, mobile=is_mob, ctx_label=f"feed {eng_name} {vw} {theme}")

                    # Switch to Push Settings at narrow viewports (320 & 360) and verify zero overlap as well
                    if vw <= 360:
                        page.click(".notif-drawer-actions .notif-icon-btn[title*='Cài đặt']")
                        page.wait_for_selector("#notif-push-diag-card", state="visible", timeout=5000)
                        page.wait_for_timeout(150)
                        settings_geo = self._measure_header_geometry(page, is_settings=True)
                        self._assert_no_overlap_and_bounds(settings_geo, mobile=is_mob, ctx_label=f"settings {eng_name} {vw} {theme}")

                    self.assertEqual(cerrs, [], f"Console errors: {cerrs} | bad_resps={bad_resps}")
                    self.assertEqual(perrs, [], f"Page errors: {perrs}")
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
