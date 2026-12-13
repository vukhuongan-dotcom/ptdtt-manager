#!/usr/bin/env python3
"""Playwright E2E & Contract Test Suite for FEAT-321:
Swiss Clinical Operate & Editorial Login/Dashboard Redesign across Chromium & WebKit:
  - 2-layer surface tokens (--surface-2 Light #F7F9FC / Dark rgb(12, 16, 34))
  - JetBrains Mono .woff2 HTTP 200 & document.fonts loading
  - PTDTTIcons.svg & Utils.renderSkeleton / renderEmptyState / renderErrorState
  - 2-column Editorial Login (0px overflow, >= 16px inputs, >= 44x44px toggles)
  - Editorial Dashboard (65%/35% Desktop, flat 1px KPI strip tabular-nums,
    2-branch "Việc của tôi", compact birthday banner below KPI strip)
  - Mobile 5 pinned tabs + #nav-mobile-more bottom sheet for BOTH approval-enabled
    user (Duyệt mổ khoa in slot #4) AND non-approval nurse/staff (Báo cáo in slot #4)
  - Thống kê PT Bảng 1 tactile 1px drill-down chips & 0px horizontal overflow across tabs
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


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _today_vn(offset_days: int = 0):
    d = datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=offset_days)
    return d


class TestFeat321SwissClinicalRedesign(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in (
                "PTDTT_DATA_DIR",
                "PTDTT_LOG_DIR",
                "JWT_SECRET",
                "PTDTT_TESTING",
                "PTDTT_DISABLE_LOCAL_AUTOLOGIN",
            )
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat321_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat321-swiss-clinical-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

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
        if cat_src.exists():
            (data_dir / "procedure_catalog_2026_v1.json").write_bytes(cat_src.read_bytes())

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_vn = _today_vn(0)
        today_iso = today_vn.isoformat()
        monday = today_vn - timedelta(days=today_vn.weekday())
        week_key = monday.isoformat()

        staff = copy.deepcopy(src_db.get("staff") or [])
        for st in staff:
            if int(st.get("id") or 0) == 2:
                st["dob"] = f"{today_vn.day:02d}/{today_vn.month:02d}/1985"
                st["birthday"] = f"{today_vn.day:02d}/{today_vn.month:02d}/1985"
                st["birthDate"] = f"1985-{today_vn.month:02d}-{today_vn.day:02d}"

        cfg = copy.deepcopy(cls.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        # Mirror production rolloutAccessMode='all_staff' so FEAT-323 role pinning is verified with Duyệt mổ khoa visible
        cfg["rolloutAccessMode"] = "all_staff"
        cfg["sandboxOnlyMode"] = False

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
                    "positions": {"1": [2], "2": [4]},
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
                    "id": 9993211,
                    "patientName": "NGUYEN VAN TEST MOT",
                    "birthYear": 1966,
                    "date": today_iso,
                    "surgeryType": "chuongtrinh",
                    "approachType": "noisoi",
                    "diagnosis": "U đại tràng phải",
                    "method": "PTNS cắt đại tràng phải",
                    "duration": 120,
                    "mainSurgeon": 1,
                    "assistSurgeon1": 7,
                    "dvktClass": "ĐB",
                },
                {
                    "id": 9993212,
                    "patientName": "TRAN THI TEST HAI",
                    "birthYear": 1972,
                    "date": today_iso,
                    "surgeryType": "yeucau",
                    "approachType": "noisoi",
                    "diagnosis": "U đại tràng sigma",
                    "method": "PTNS cắt đại tràng sigma",
                    "duration": 120,
                    "mainSurgeon": 2,
                    "assistSurgeon1": 8,
                    "dvktClass": "I",
                },
                {
                    "id": 9993213,
                    "patientName": "LE VAN TEST BA",
                    "birthYear": 1960,
                    "date": today_iso,
                    "surgeryType": "bankhan",
                    "approachType": "mo",
                    "diagnosis": "Tắc ruột do u",
                    "method": "Mổ mở làm hậu môn nhân tạo",
                    "duration": 90,
                    "mainSurgeon": 4,
                    "dvktClass": "II",
                },
                {
                    "id": 9993214,
                    "patientName": "PHAM THI TEST BON",
                    "birthYear": 1969,
                    "date": today_iso,
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "diagnosis": "U trực tràng giữa",
                    "method": "Phẫu thuật Robot cắt đoạn trực tràng",
                    "duration": 150,
                    "mainSurgeon": 1,
                    "assistSurgeon1": 5,
                    "dvktClass": "ĐB",
                },
            ],
            "surgeriesTrash": [],
            "robotCases": [],
            "robotCasesTrash": [],
            "robotConfig": {
                "coordinators": [
                    {"staffId": 2, "name": "BSCKII. Vũ Khương An", "active": True},
                    {"staffId": 5, "name": "BSCKII. Bùi Hồng Minh Hậu", "active": True},
                ],
                "consultants": [1, 2, 5],
            },
            "surgeryApprovals": [],
            "surgeryApprovalConfig": cfg,
            "researchTopics": [],
            "conferences": [],
            "nckhItems": [],
            "tasks": [],
            "notifications": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "notifications": 1, "robotCases": 1},
        }
        (data_dir / "db.json").write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat321Strong!2026")
        cls._users = {
            "vkan": {
                "staffId": 2,
                "name": "Vũ Khương An",
                "role": "BS Phó trưởng khoa",
                "title": "BSCKII",
                "isAdmin": True,
                "isSuperAdmin": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
                "passwordHash": pw_hash,
            },
            "ddtest": {
                "staffId": 24,
                "name": "Điều dưỡng Kiểm thử",
                "role": "Điều dưỡng",
                "title": "CNĐD",
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
                "passwordHash": pw_hash,
            },
            "bschinh": {
                "staffId": 4,
                "name": "Bác sĩ chính Kiểm thử",
                "role": "Bác sĩ chính",
                "title": "BSCKII",
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
                "passwordHash": pw_hash,
            },
            "ddttest": {
                "staffId": 3,
                "name": "Điều dưỡng trưởng Kiểm thử",
                "role": "Điều dưỡng trưởng",
                "title": "ThS. ĐD",
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
                "passwordHash": pw_hash,
            },
            "bsnttest": {
                "staffId": 43,
                "name": "BSNT Kiểm thử",
                "role": "Bác sĩ học viên",
                "title": "BSNT",
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
                "passwordHash": pw_hash,
            },
            "bsntrole": {
                "staffId": 44,
                "name": "Bác sĩ nội trú Kiểm thử",
                "role": "Bác sĩ nội trú",
                "title": "BSNT",
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
                "passwordHash": pw_hash,
            },
            "hvtest": {
                "staffId": 16,
                "name": "Học viên Kiểm thử",
                "role": "Bác sĩ học viên",
                "title": "BS. Học viên",
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
                "passwordHash": pw_hash,
            },
        }
        (data_dir / "auth.json").write_text(json.dumps({"users": cls._users}, ensure_ascii=False, indent=2), encoding="utf-8")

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

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612131233"

        cls.port = _find_free_port()
        cls.srv = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

    @classmethod
    def tearDownClass(cls) -> None:
        if getattr(cls, "srv", None):
            try:
                cls.srv.shutdown()
                cls.srv.server_close()
            except Exception:
                pass
        for b in getattr(cls, "browsers", {}).values():
            try:
                b.close()
            except Exception:
                pass
        if getattr(cls, "pw", None):
            try:
                cls.pw.stop()
            except Exception:
                pass
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        if getattr(cls, "tmp_root_obj", None):
            cls.tmp_root_obj.cleanup()

    def _open_auth(self, engine: str, width: int, height: int, theme: str = "light", username: str = "vkan"):
        u = self._users[username]
        token = self.sf._create_jwt(username, u)
        session_obj = {
            "staffId": u["staffId"],
            "username": username,
            "name": u["name"],
            "role": u["role"],
            "title": u["title"],
            "isAdmin": u["isAdmin"],
            "isSuperAdmin": u["isSuperAdmin"],
            "isRobotCoordinator": u["isAdmin"],
            "mustChangePassword": False,
        }
        ctx = self.browsers[engine].new_context(
            viewport={"width": width, "height": height},
            color_scheme=theme,
            service_workers="block",
        )
        ctx.route("**/api/auth/local-session", lambda r: r.fulfill(status=200, content_type="application/json", body='{"success":false}'))
        ctx.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"ok":true,"patients":[]}'))
        ctx.add_init_script(
            f"""
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            localStorage.setItem('ptdtt_disable_tutorials', '1');
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" and "emr.com.vn" not in m.text else None)
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('dashboard-page'))",
            timeout=12000,
        )
        return ctx, page, console_errs, page_errs

    def _open_login(self, engine: str, width: int, height: int, theme: str = "light"):
        ctx = self.browsers[engine].new_context(
            viewport={"width": width, "height": height},
            color_scheme=theme,
            service_workers="block",
        )
        ctx.route("**/api/auth/local-session", lambda r: r.fulfill(status=200, content_type="application/json", body='{"success":false}'))
        ctx.add_init_script(
            f"""
            localStorage.clear();
            sessionStorage.clear();
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            localStorage.setItem('ptdtt_disable_tutorials', '1');
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" and "emr.com.vn" not in m.text else None)
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_selector(".login-shell .login-card", timeout=10000)
        return ctx, page, console_errs, page_errs

    def test_01_surface_tokens_fonts_icons_and_async_states(self) -> None:
        """2-layer surface tokens, JetBrains Mono .woff2 HTTP 200 & document.fonts, PTDTTIcons.svg, and Utils async state helpers."""
        client = self.sf.app.test_client()
        for font_path in (
            "/fonts/jetbrains-mono-400-normal.woff2",
            "/fonts/jetbrains-mono-700-normal.woff2",
            "/huong_dan_bao_cao.html",
        ):
            res = client.get(font_path)
            self.assertEqual(res.status_code, 200, f"Expected HTTP 200 for {font_path}, got {res.status_code}")

        for theme, expected_bg in (("light", "rgb(247, 249, 252)"), ("dark", "rgb(12, 16, 34)")):
            with self.subTest(theme=theme):
                ctx, page, console_errs, page_errs = self._open_auth("chromium", 1440, 900, theme, "vkan")
                try:
                    audit = page.evaluate(
                        """async () => {
                            await document.fonts.load('400 14px "JetBrains Mono"');
                            await document.fonts.load('700 14px "JetBrains Mono"');
                            const csRoot = getComputedStyle(document.documentElement);
                            const bodyBg = getComputedStyle(document.body).backgroundColor;
                            const loadedFonts = [...document.fonts].filter(f => f.status === 'loaded').map(f => `${f.family}:${f.weight}`);
                            const icoHtml = PTDTTIcons.svg('award', 16, 'test-ico');
                            const skelHtml = Utils.renderSkeleton({ rows: 3, height: 48 });
                            const emptyHtml = Utils.renderEmptyState({ title: 'Không có dữ liệu', hint: 'Thử lại sau', icon: 'inbox' });
                            const errHtml = Utils.renderErrorState({ title: 'Lỗi tải dữ liệu', retryOnClick: 'App.renderCurrentPage()' });
                            const tmp = document.createElement('div');
                            tmp.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;';
                            tmp.innerHTML = errHtml;
                            document.body.appendChild(tmp);
                            const retryBtn = tmp.querySelector('.ui-error-retry-btn');
                            const retryH = retryBtn ? Math.round(retryBtn.getBoundingClientRect().height) : 0;
                            tmp.remove();
                            return {
                                surface2: csRoot.getPropertyValue('--surface-2').trim(),
                                bodyBg,
                                loadedFonts,
                                icoHtml,
                                skelHasClass: skelHtml.includes('ui-skeleton'),
                                emptyHasClass: emptyHtml.includes('ui-empty-state'),
                                errHasClass: errHtml.includes('ui-error-state'),
                                retryH,
                            };
                        }"""
                    )
                    self.assertEqual(audit["bodyBg"], expected_bg)
                    self.assertTrue(any("JetBrains Mono" in f for f in audit["loadedFonts"]), f"Missing JetBrains Mono in {audit['loadedFonts']}")
                    self.assertIn('stroke-width="1.75"', audit["icoHtml"])
                    self.assertIn('aria-hidden="true"', audit["icoHtml"])
                    self.assertTrue(audit["skelHasClass"])
                    self.assertTrue(audit["emptyHasClass"])
                    self.assertTrue(audit["errHasClass"])
                    self.assertGreaterEqual(audit["retryH"], 44)
                    self.assertEqual(console_errs, [])
                    self.assertEqual(page_errs, [])
                finally:
                    ctx.close()

    def test_02_editorial_two_column_login_light_and_dark(self) -> None:
        """2-col Editorial Login across Chromium & WebKit (360x800, 390x844, 852x393, 1440x900) Light & Dark #0C1022."""
        matrix = [
            ("chromium", 360, 800, "light"),
            ("chromium", 390, 844, "dark"),
            ("chromium", 852, 393, "light"),
            ("chromium", 900, 768, "light"),
            ("chromium", 1280, 800, "light"),
            ("chromium", 1440, 900, "light"),
            ("chromium", 1440, 900, "dark"),
            ("webkit", 390, 844, "light"),
            ("webkit", 1440, 900, "dark"),
        ]
        for engine, w, h, theme in matrix:
            with self.subTest(engine=engine, width=w, height=h, theme=theme):
                ctx, page, console_errs, page_errs = self._open_login(engine, w, h, theme)
                try:
                    res = page.evaluate(
                        """() => {
                            const shell = document.querySelector('.login-shell');
                            const pane = document.querySelector('.login-editorial-pane');
                            const card = document.querySelector('.login-card');
                            const userInp = document.getElementById('login-username');
                            const pwInp = document.getElementById('login-password');
                            const pwToggle = document.getElementById('login-pw-toggle');
                            const themeBtn = document.querySelector('.login-theme-toggle') || document.getElementById('theme-toggle-btn');
                            const remChk = document.getElementById('login-remember');
                            const sub = document.querySelector('.login-hero-sub');
                            const paneR = pane ? pane.getBoundingClientRect() : null;
                            const cardR = card ? card.getBoundingClientRect() : null;
                            let subLineCount = 0;
                            let subScrollW = 0;
                            let subClientW = 0;
                            let subRight = 0;
                            let subText = '';
                            if (sub) {
                                subText = sub.textContent.trim();
                                const range = document.createRange();
                                range.selectNodeContents(sub);
                                subLineCount = range.getClientRects().length;
                                subScrollW = Math.ceil(sub.scrollWidth);
                                subClientW = Math.ceil(sub.clientWidth);
                                subRight = Math.round(sub.getBoundingClientRect().right);
                            }
                            return {
                                overflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
                                hasShell: Boolean(shell),
                                hasPane: Boolean(pane),
                                hasCard: Boolean(card),
                                paneBg: pane ? getComputedStyle(pane).backgroundColor : '',
                                cardBg: card ? getComputedStyle(card).backgroundColor : '',
                                paneRight: paneR ? Math.round(paneR.right) : 0,
                                cardLeft: cardR ? Math.round(cardR.left) : 0,
                                userFont: userInp ? parseFloat(getComputedStyle(userInp).fontSize) : 0,
                                pwFont: pwInp ? parseFloat(getComputedStyle(pwInp).fontSize) : 0,
                                pwToggleW: pwToggle ? Math.round(pwToggle.getBoundingClientRect().width) : 0,
                                pwToggleH: pwToggle ? Math.round(pwToggle.getBoundingClientRect().height) : 0,
                                themeBtnW: themeBtn ? Math.round(themeBtn.getBoundingClientRect().width) : 0,
                                themeBtnH: themeBtn ? Math.round(themeBtn.getBoundingClientRect().height) : 0,
                                remW: remChk ? Math.round(remChk.getBoundingClientRect().width) : 0,
                                remH: remChk ? Math.round(remChk.getBoundingClientRect().height) : 0,
                                subText,
                                subLineCount,
                                subScrollW,
                                subClientW,
                                subRight,
                            };
                        }"""
                    )
                    self.assertEqual(res["overflowPx"], 0, f"Login overflow on {engine} {w}x{h} {theme}: {res}")
                    self.assertTrue(res["hasShell"] and res["hasPane"] and res["hasCard"])
                    self.assertGreaterEqual(res["userFont"], 16.0)
                    self.assertGreaterEqual(res["pwFont"], 16.0)
                    self.assertGreaterEqual(res["pwToggleW"], 44)
                    self.assertGreaterEqual(res["pwToggleH"], 44)
                    self.assertGreaterEqual(res["themeBtnW"], 44)
                    self.assertGreaterEqual(res["themeBtnH"], 44)
                    self.assertGreaterEqual(res["remW"], 44)
                    self.assertGreaterEqual(res["remH"], 44)
                    self.assertEqual(res["subText"], "Hệ thống Điều hành Lâm sàng & Phẫu thuật")
                    self.assertNotIn("Bệnh viện Bình Dân", res["subText"])
                    self.assertEqual(res["subLineCount"], 1, f"Login subtitle wrapped on {engine} {w}x{h}: {res}")
                    self.assertLessEqual(res["subScrollW"], res["subClientW"] + 1, f"Login subtitle clipped on {engine} {w}x{h}: {res}")
                    self.assertLessEqual(res["subRight"], res["paneRight"], f"Login subtitle exceeds pane on {engine} {w}x{h}: {res}")
                    if w >= 900:
                        self.assertLessEqual(res["paneRight"], res["cardLeft"] + 2, "Desktop >= 900px must display 2-column side-by-side Editorial pane + card")
                    self.assertEqual(console_errs, [])
                    self.assertEqual(page_errs, [])
                finally:
                    ctx.close()

    def test_03_editorial_dashboard_65_35_kpi_strip_my_work_and_birthday(self) -> None:
        """Editorial Dashboard: 65%/35% Desktop split, flat 1px KPI strip tabular-nums, 2-branch Việc của tôi, compact birthday banner below KPIs."""
        for engine in ("chromium", "webkit"):
            for theme in ("light", "dark"):
                with self.subTest(engine=engine, theme=theme):
                    ctx, page, console_errs, page_errs = self._open_auth(engine, 1440, 900, theme, "vkan")
                    try:
                        audit = page.evaluate(
                            """() => {
                                const hero = document.querySelector('#dashboard-page .hero-analytics-row');
                                const trend = document.querySelector('#dashboard-page .trend-chart-card');
                                const sideCol = document.querySelector('#dashboard-page .sidebar-widgets-column');
                                const kpiStrip = document.querySelector('#dashboard-page .stats-grid');
                                const statVal = document.querySelector('#dashboard-page .stat-value');
                                const myWork = document.getElementById('dash-my-work-panel');
                                const bday = document.querySelector('#dashboard-page .birthday-banner');
                                const branches = myWork ? myWork.querySelectorAll('.my-work-branch, .mw-role-group, [data-mw-role], .my-work-section-label').length : 0;
                                const trendW = trend ? trend.getBoundingClientRect().width : 0;
                                const sideW = sideCol ? sideCol.getBoundingClientRect().width : 0;
                                const kpiTop = kpiStrip ? kpiStrip.getBoundingClientRect().top : 0;
                                const bdayTop = bday ? bday.getBoundingClientRect().top : 0;
                                return {
                                    overflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
                                    ratio: sideW > 0 ? trendW / (trendW + sideW) : 0,
                                    kpiBorder: kpiStrip ? getComputedStyle(kpiStrip).borderTopWidth : '',
                                    statTnum: statVal ? getComputedStyle(statVal).fontVariantNumeric : '',
                                    myWorkHasWidgetCard: myWork ? myWork.classList.contains('widget-card') : false,
                                    myWorkText: myWork ? myWork.innerText : '',
                                    hasBirthday: Boolean(bday),
                                    bdayBelowKpi: bdayTop > kpiTop,
                                    branches,
                                };
                            }"""
                        )
                        self.assertEqual(audit["overflowPx"], 0)
                        self.assertGreater(audit["ratio"], 0.58)
                        self.assertLess(audit["ratio"], 0.72)
                        self.assertEqual(audit["kpiBorder"], "1px")
                        self.assertIn("tabular-nums", audit["statTnum"])
                        self.assertFalse(audit["myWorkHasWidgetCard"])
                        self.assertIn("Vai trò Bác sĩ chính", audit["myWorkText"])
                        self.assertIn("Vai trò Ban Chủ nhiệm", audit["myWorkText"])
                        self.assertTrue(audit["hasBirthday"])
                        self.assertTrue(audit["bdayBelowKpi"])
                        self.assertEqual(console_errs, [])
                        self.assertEqual(page_errs, [])
                    finally:
                        ctx.close()

    def test_04_mobile_5_pinned_tabs_more_sheet_and_rbac_swap(self) -> None:
        """Mobile 5 pinned tabs + #nav-mobile-more bottom sheet for BOTH approval-enabled (vkan) & non-approval nurse (ddtest)."""
        for engine, w, h, theme in (
            ("chromium", 360, 800, "light"),
            ("webkit", 390, 844, "dark"),
        ):
            # 1) Approval-enabled user (SuperAdmin vkan -> slot #4 = Duyệt mổ khoa)
            with self.subTest(user="vkan", engine=engine, width=w, height=h, theme=theme):
                ctx, page, console_errs, page_errs = self._open_auth(engine, w, h, theme, "vkan")
                try:
                    info = page.evaluate(
                        """() => {
                            const pinned = [...document.querySelectorAll('.sidebar-nav .nav-item[data-mobile-pinned="1"]')];
                            const more = document.getElementById('nav-mobile-more');
                            const controls = [...pinned, ...(more ? [more] : [])];
                            return {
                                pinnedIds: pinned.map(el => el.id),
                                minW: Math.min(...controls.map(el => Math.round(el.getBoundingClientRect().width))),
                                minH: Math.min(...controls.map(el => Math.round(el.getBoundingClientRect().height))),
                                overflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
                            };
                        }"""
                    )
                    self.assertEqual(info["pinnedIds"], ["nav-dashboard", "nav-surgery", "nav-robot-schedule", "nav-surgery-approval", "nav-schedule"])
                    self.assertGreaterEqual(info["minW"], 44)
                    self.assertGreaterEqual(info["minH"], 44)
                    self.assertEqual(info["overflowPx"], 0)

                    # BUG-322 regression guard: Mobile #live-clock must keep non-white pill bg & >= 4.5:1 contrast in Light & Dark
                    clock_audit = page.evaluate(
                        """() => {
                            const hdr = document.querySelector('#dashboard-page > .page-header');
                            const clk = document.getElementById('live-clock');
                            if (!hdr || !clk) return null;
                            const parseRgb = (s) => {
                                const m = String(s || '').match(/rgba?\\(\\s*([\\d.]+)\\s*,\\s*([\\d.]+)\\s*,\\s*([\\d.]+)(?:\\s*,\\s*([\\d.]+))?\\s*\\)/i);
                                return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1] : [0, 0, 0, 1];
                            };
                            const blend = (fg, bg) => {
                                const a = fg[3];
                                return [
                                    a * fg[0] + (1 - a) * bg[0],
                                    a * fg[1] + (1 - a) * bg[1],
                                    a * fg[2] + (1 - a) * bg[2],
                                ];
                            };
                            const relLuma = ([r, g, b]) => {
                                const ch = [r, g, b].map((v) => {
                                    const c = v / 255;
                                    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
                                });
                                return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
                            };
                            const hdrBg = parseRgb(getComputedStyle(hdr).backgroundColor);
                            const rightBox = document.querySelector('#dashboard-page > .page-header .dash-header-right');
                            const rightBg = blend(parseRgb(getComputedStyle(rightBox).backgroundColor), hdrBg);
                            const clkBgRaw = parseRgb(getComputedStyle(clk).backgroundColor);
                            const clkBgEff = blend(clkBgRaw, rightBg);
                            const clkFg = parseRgb(getComputedStyle(clk).color);
                            const l1 = relLuma(clkFg);
                            const l2 = relLuma(clkBgEff);
                            const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
                            return {
                                text: clk.textContent.trim(),
                                bg: getComputedStyle(clk).backgroundColor,
                                fg: getComputedStyle(clk).color,
                                ratio: Number(ratio.toFixed(2)),
                            };
                        }"""
                    )
                    self.assertIsNotNone(clock_audit)
                    self.assertRegex(clock_audit["text"], r"^\d{2}:\d{2}:\d{2}$")
                    self.assertNotEqual(clock_audit["bg"], "rgb(255, 255, 255)")
                    self.assertGreaterEqual(clock_audit["ratio"], 4.5, f"BUG-322 low #live-clock contrast ({theme}): {clock_audit}")

                    page.click("#nav-mobile-more")
                    page.wait_for_selector("#modal-overlay.active .mobile-more-nav-item", timeout=4000)
                    sheet_items = page.eval_on_selector_all(
                        "#modal-overlay.active .mobile-more-nav-item",
                        "els => els.map(el => ({page: el.getAttribute('data-more-page'), h: Math.round(el.getBoundingClientRect().height)}))",
                    )
                    self.assertGreaterEqual(len(sheet_items), 6)
                    self.assertTrue(all(it["h"] >= 44 for it in sheet_items), f"Small more sheet items: {sheet_items}")
                    page.click('#modal-overlay.active .mobile-more-nav-item[data-more-page="rooms"]')
                    page.wait_for_selector("#rooms-page-container", timeout=5000)
                    self.assertTrue(page.locator("#nav-mobile-more").evaluate("el => el.classList.contains('active')"))
                    self.assertEqual(console_errs, [])
                    self.assertEqual(page_errs, [])
                finally:
                    ctx.close()

            # 2) Nurse / Chief Nurse / BSNT / Trainee roles -> slot #4 swaps to Báo cáo even under rolloutAccessMode='all_staff'
            reports_role_cases = [
                ("ddtest", engine, w, h, theme),
            ]
            if engine == "chromium":
                reports_role_cases.extend([
                    ("ddttest", engine, w, h, theme),
                    ("bsnttest", engine, w, h, theme),
                    ("bsntrole", engine, w, h, theme),
                    ("hvtest", engine, w, h, theme),
                ])
            else:
                reports_role_cases.append(("bsnttest", engine, w, h, theme))

            for username, eng, vw, vh, th in reports_role_cases:
                with self.subTest(user=username, engine=eng, width=vw, height=vh, theme=th):
                    ctx, page, console_errs, page_errs = self._open_auth(eng, vw, vh, th, username)
                    try:
                        info = page.evaluate(
                            """() => {
                                const pinned = [...document.querySelectorAll('.sidebar-nav .nav-item[data-mobile-pinned="1"]')];
                                const more = document.getElementById('nav-mobile-more');
                                const controls = [...pinned, ...(more ? [more] : [])];
                                return {
                                    pinnedIds: pinned.map(el => el.id),
                                    minW: Math.min(...controls.map(el => Math.round(el.getBoundingClientRect().width))),
                                    minH: Math.min(...controls.map(el => Math.round(el.getBoundingClientRect().height))),
                                    overflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
                                };
                            }"""
                        )
                        self.assertEqual(info["pinnedIds"], ["nav-dashboard", "nav-surgery", "nav-robot-schedule", "nav-reports", "nav-schedule"])
                        self.assertGreaterEqual(info["minW"], 44)
                        self.assertGreaterEqual(info["minH"], 44)
                        self.assertEqual(info["overflowPx"], 0)

                        page.click("#nav-mobile-more")
                        page.wait_for_selector("#modal-overlay.active .mobile-more-nav-item", timeout=4000)
                        more_items = page.eval_on_selector_all(
                            "#modal-overlay.active .mobile-more-nav-item",
                            "els => els.map(el => ({page: el.getAttribute('data-more-page'), h: Math.round(el.getBoundingClientRect().height)}))",
                        )
                        approval_more = [it for it in more_items if it["page"] == "surgery-approval"]
                        self.assertEqual(len(approval_more), 1, f"{username} should still see surgery-approval inside Danh mục khác: {more_items}")
                        self.assertGreaterEqual(approval_more[0]["h"], 44)
                        page.click("#modal-overlay .modal-close")
                        page.wait_for_timeout(150)

                        page.click("#nav-reports")
                        page.wait_for_selector("#reports-page", timeout=5000)
                        self.assertEqual(page.locator("#mobile-header-title").inner_text().strip(), "Báo cáo")
                        self.assertFalse(page.locator("#nav-mobile-more").evaluate("el => el.classList.contains('active')"))
                        self.assertEqual(console_errs, [])
                        self.assertEqual(page_errs, [])
                    finally:
                        ctx.close()

        # 3) Bác sĩ chính -> keeps Duyệt mổ khoa in slot #4 when rolloutAccessMode='all_staff'
        with self.subTest(user="bschinh", engine="chromium", width=360, height=800, theme="light"):
            ctx, page, console_errs, page_errs = self._open_auth("chromium", 360, 800, "light", "bschinh")
            try:
                pinned_ids = page.evaluate(
                    "() => [...document.querySelectorAll('.sidebar-nav .nav-item[data-mobile-pinned=\"1\"]')].map(el => el.id)"
                )
                self.assertEqual(pinned_ids, ["nav-dashboard", "nav-surgery", "nav-robot-schedule", "nav-surgery-approval", "nav-schedule"])
                self.assertEqual(console_errs, [])
                self.assertEqual(page_errs, [])
            finally:
                ctx.close()

    def test_05_surgery_stats_table1_tactile_chips_and_cross_tab_zero_overflow(self) -> None:
        """Thống kê PT Bảng 1 tactile 1px drill-down chips & 0px horizontal overflow across tabs (Chromium + WebKit, 360/390/852/1440 Light & Dark)."""
        matrix = [
            ("chromium", 360, 800, "light"),
            ("chromium", 390, 844, "dark"),
            ("chromium", 852, 393, "light"),
            ("chromium", 1440, 900, "light"),
            ("webkit", 390, 844, "light"),
            ("webkit", 1440, 900, "dark"),
        ]
        tabs = [
            ("dashboard", "#dashboard-page"),
            ("surgery", "#surgery-page"),
            ("robot-schedule", "#robot-schedule-page"),
            ("surgery-stats", "#surgery-stats-page"),
            ("rooms", "#rooms-page-container"),
            ("reports", "#reports-page"),
        ]
        for engine, w, h, theme in matrix:
            with self.subTest(engine=engine, width=w, height=h, theme=theme):
                ctx, page, console_errs, page_errs = self._open_auth(engine, w, h, theme, "vkan")
                try:
                    for route_name, root_sel in tabs:
                        page.evaluate(f"() => App.navigate({json.dumps(route_name)})")
                        page.wait_for_selector(root_sel, state="visible", timeout=8000)
                        page.wait_for_timeout(150)
                        ov = page.evaluate("() => Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))")
                        self.assertEqual(ov, 0, f"Overflow on {engine} {w}x{h} {theme} tab={route_name}: {ov}px")

                        if route_name == "surgery-stats":
                            page.evaluate("() => { if (typeof SurgeryStatsPage !== 'undefined' && SurgeryStatsPage.activeTab !== 'summary') SurgeryStatsPage.setActiveTab('summary'); }")
                            page.wait_for_selector(".sstats-colrank-num-btn", state="visible", timeout=6000)
                            chip_audit = page.evaluate(
                                """() => {
                                    const btn = document.querySelector('.sstats-colrank-num-btn');
                                    const cs = btn ? getComputedStyle(btn) : null;
                                    return {
                                        count: document.querySelectorAll('.sstats-colrank-num-btn').length,
                                        borderW: cs ? cs.borderTopWidth : '',
                                        tnum: cs ? cs.fontVariantNumeric : '',
                                        font: cs ? cs.fontFamily : '',
                                        h: btn ? Math.round(btn.getBoundingClientRect().height) : 0,
                                    };
                                }"""
                            )
                            self.assertGreater(chip_audit["count"], 0)
                            self.assertEqual(chip_audit["borderW"], "1px")
                            self.assertIn("tabular-nums", chip_audit["tnum"])
                            self.assertIn("JetBrains Mono", chip_audit["font"])
                            if w <= 768:
                                self.assertGreaterEqual(chip_audit["h"], 44)

                    # Verify drill-down modal opens cleanly on a non-zero chip in surgery-stats
                    if w == 1440 and engine == "chromium":
                        page.evaluate("() => App.navigate('surgery-stats')")
                        page.wait_for_selector(".sstats-colrank-num-btn", state="visible", timeout=6000)
                        nonzero_btn = page.locator(".sstats-colrank-num-btn:not(:has-text('0'))").first
                        if nonzero_btn.count() > 0:
                            nonzero_btn.click()
                            page.wait_for_selector("#modal-overlay.active .sstats-colrank-drill-list", timeout=4000)
                            page.evaluate("() => Modal.close(true)")

                    self.assertEqual(console_errs, [])
                    self.assertEqual(page_errs, [])
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main()
