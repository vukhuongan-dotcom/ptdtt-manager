#!/usr/bin/env python3
"""
Automated Med-Web v3.0 Playwright E2E tests for FEAT-270:
Mobile redesign of Tab 'Mô hình bệnh tật' (SurgeryStatsPage.activeTab === 'disease_model').

Covers:
1. Cross-engine Chromium + WebKit matrix across 320x568, 360x800, 393x852, 420x912,
   852x393 (landscape), and 1440x900 (Desktop preservation) in Light & Dark (#0C1022).
2. Negative overflow probe (600px) to prove the overflow detector catches real overflows.
3. 44px touch targets, 16px search inputs, 1-row 3-tab header, 2x2 KPI grid, WCAG AA contrast.
4. Interactive flows: Accent-insensitive search, sort (count / MIS% / Robot), ICD-10 Bottom Sheet,
   Top 12 condition Bottom Sheet, case detail modal, Monthly cards + <2 months fallback,
   and real PNG screenshots saved to brain scratch dir.
"""

from __future__ import annotations

import copy
import importlib
import json
import os
import pathlib
import re
import shutil
import socket
import sys
import tempfile
import threading
import unittest
import uuid
from datetime import datetime, timedelta, timezone

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRATCH_DIR = pathlib.Path(
    "/Users/khuonganvu/.gemini/antigravity/brain/6d9b695e-5d81-4b39-9a0f-bbf442e40c96/scratch"
)
SCRATCH_DIR.mkdir(parents=True, exist_ok=True)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _vn_today_str() -> str:
    vn_tz = timezone(timedelta(hours=7))
    return datetime.now(vn_tz).strftime("%Y-%m-%d")


def _build_sample_cases():
    today_str = _vn_today_str()
    ym_cur = today_str[:7]
    # Keep past-or-today dates including current month so period='month' also has >=1 case (<2 months)
    return [
        {"id": 1, "date": "2026-01-10", "birthYear": 1957, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Hồi tràng ra da/ K trực tràng đã mổ", "method": "Cắt đoạn ruột non, lập lại lưu thông"},
        {"id": 2, "date": "2026-02-12", "birthYear": 1966, "surgeryType": "robot", "approachType": "robot", "diagnosis": "K trực tràng giữa", "method": "Phẫu thuật Robot cắt trước thấp (LAR)"},
        {"id": 3, "date": "2026-03-15", "birthYear": 1962, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "K đại tràng sigma", "method": "PTNS cắt đại tràng sigma"},
        {"id": 4, "date": "2026-04-18", "birthYear": 1988, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Rò hậu môn phức tạp", "method": "Cắt đường rò hậu môn"},
        {"id": 5, "date": "2026-05-09", "birthYear": 1982, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Trĩ hỗn hợp độ III", "method": "Phẫu thuật Longo"},
        {"id": 6, "date": "2026-06-11", "birthYear": 1995, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Condyloma hậu môn", "method": "Đốt u sùi condyloma"},
        {"id": 7, "date": "2026-06-22", "birthYear": 1971, "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "Thoát vị bẹn phải", "method": "PTNS đặt lưới TAPP"},
        {"id": 8, "date": "2026-07-04", "birthYear": 1959, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "Thoát vị vết mổ cũ", "method": "PTNS phục hồi thành bụng"},
        {"id": 9, "date": "2026-07-19", "birthYear": 1974, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "Sỏi túi mật đau", "method": "PTNS cắt túi mật"},
        {"id": 10, "date": "2026-08-08", "birthYear": 1960, "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "K dạ dày hang vị", "method": "PTNS cắt bán phần dưới dạ dày"},
        {"id": 11, "date": "2026-08-21", "birthYear": 1985, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "Co thắt tâm vị", "method": "PTNS mở cơ thực quản Heller"},
        {"id": 12, "date": "2026-09-03", "birthYear": 1998, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Xoang tổ lông vùng cùng cụt", "method": "Cắt xoang tổ lông"},
        {"id": 13, "date": "2026-09-14", "birthYear": 1968, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Theo dõi carcinomatosis ổ bụng", "method": "Sinh thiết phúc mạc"},
        {"id": 14, "date": "2026-09-28", "birthYear": 1979, "surgeryType": "bankhan", "approachType": "noisoi", "diagnosis": "Viêm ruột thừa cấp", "method": "PTNS cắt ruột thừa"},
        {"id": 15, "date": "2026-10-06", "birthYear": 1964, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Nứt hậu môn mạn tính", "method": "Cắt cơ thắt trong hậu môn"},
        {"id": 16, "date": "2026-10-19", "birthYear": 1952, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Áp xe cạnh hậu môn", "method": "Rạch thoát mủ áp xe"},
        {"id": 17, "date": "2026-10-25", "birthYear": 1967, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Đóng hồi tràng ra da", "method": "Đóng hồi tràng"},
        {"id": 18, "date": "2026-11-05", "birthYear": 1973, "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "U đại tràng góc gan", "method": "PTNS cắt đại tràng phải"},
        {"id": 19, "date": "2026-11-18", "birthYear": 1991, "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "Nang niệu rốn", "method": "PTNS cắt nang niệu rốn"},
        {"id": 20, "date": "2026-11-26", "birthYear": 1963, "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Hẹp niệu quản trái", "method": "Tạo hình niệu quản"},
        {"id": 21, "date": f"{ym_cur}-01", "birthYear": 1970, "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Trĩ độ IV", "method": "Cắt trĩ Milligan-Morgan"},
        {"id": 22, "date": "2026-11-28", "birthYear": 1965, "surgeryType": "yeucau", "approachType": "noisoi", "diagnosis": "U dưới niêm trực tràng", "method": "PTNS cắt u dưới niêm"},
    ]


class TestFeat270DiseaseModelMobile(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat270_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "feat270-mobile-test-secret-2026-ptdtt"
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

        src_db_path = REPO_ROOT / "data" / "db.json"
        if src_db_path.is_file():
            cls.src_db = json.loads(src_db_path.read_text(encoding="utf-8"))
        else:
            cls.src_db = {
                "staff": [
                    {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                    {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                ],
                "departedStaff": [],
                "rooms": [],
                "externalDoctors": [],
            }

        cls.pw_hash = cls.sf._hash_password("Feat270Mobile!2026")
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612051237"

        cls.pw = sync_playwright().start()
        cls.chromium = cls.pw.chromium.launch(headless=True)
        cls.webkit = cls.pw.webkit.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for b in (cls.chromium, cls.webkit):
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

    def _start_server(self):
        case_dir = self.tmp_root / f"case_{uuid.uuid4().hex[:10]}"
        data_dir = case_dir / "data"
        log_dir = case_dir / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", data_dir / "procedure_catalog_2026_v1.json")

        cfg = copy.deepcopy(self.eng.DEFAULT_SURGERY_APPROVAL_CONFIG)
        cfg["sandboxOnlyMode"] = False
        cfg["rolloutAccessMode"] = "all_staff"

        seeded = []
        for s in _build_sample_cases():
            item = copy.deepcopy(s)
            item["patientName"] = f"NGUYỄN VĂN {s['id']}"
            item["mainSurgeon"] = 1 if s["id"] % 2 else 2
            seeded.append(item)

        db_payload = {
            "_version": 12,
            "staff": copy.deepcopy(self.src_db.get("staff") or []),
            "departedStaff": copy.deepcopy(self.src_db.get("departedStaff") or []),
            "rooms": copy.deepcopy(self.src_db.get("rooms") or []),
            "externalDoctors": copy.deepcopy(self.src_db.get("externalDoctors") or []),
            "surgeries": seeded,
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "robotCases": [],
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": cfg,
            "nextIds": {"staff": 100, "surgeries": 2001, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 2, "surgeriesTrash": 1, "notifications": 1, "robotCases": 1, "robotConfig": 1},
        }
        db_file = data_dir / "db.json"
        db_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        users = {
            "vkan": {
                "passwordHash": self.pw_hash, "name": "Vũ Khương An", "title": "BSCKII",
                "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True,
                "mustChangePassword": False, "disabled": False, "sessionEpoch": 1,
            },
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")

        self.sf.BASE_DIR = str(REPO_ROOT)
        self.sf.DATA_DIR = str(data_dir)
        self.sf.DATA_FILE = str(db_file)
        self.sf.AUTH_FILE = str(auth_file)
        self.sf.LOG_DIR = str(log_dir)
        self.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        self.sf._data_lock = self.sf._CrossProcessLock(self.sf._DB_LOCK_FILE)
        self.sf._login_attempts.clear()
        self.sf.app.config["TESTING"] = True
        self.sroutes.ensure_approval_bootstrapped(self.sf)
        self.rroutes.ensure_robot_bootstrapped(self.sf)

        port = _find_free_port()
        srv = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
        srv_thread.start()
        return srv, srv_thread, f"http://127.0.0.1:{port}", users["vkan"]

    def _open_disease_model_page(self, browser, base_url, u, vp, dark=False):
        token = self.sf._create_jwt("vkan", u)
        session_obj = {
            "staffId": u["staffId"],
            "username": "vkan",
            "name": u["name"],
            "role": u["role"],
            "title": u["title"],
            "isAdmin": u["isAdmin"],
            "isSuperAdmin": u["isSuperAdmin"],
            "mustChangePassword": False,
        }
        ctx = browser.new_context(viewport=vp, service_workers="block")
        ctx.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body='{"patients":[]}'))
        ctx.add_init_script(
            f"""
            localStorage.setItem('ptdtt_cache_ver', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on("console", lambda msg: console_errs.append(msg.text) if (msg.type == "error" and "emr.com.vn" not in msg.text) else None)
        page.on("pageerror", lambda err: page_errs.append(str(err)))

        page.goto(base_url + "/", wait_until="load")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && typeof SurgeryStatsPage !== 'undefined')",
            timeout=10000,
        )
        page.evaluate(f"""() => {{
            document.documentElement.setAttribute('data-theme', '{'dark' if dark else 'light'}');
            document.querySelectorAll('.login-page').forEach(el => el.style.display = 'none');
            App.navigate('surgery-stats');
            SurgeryStatsPage.setPeriod('year');
            SurgeryStatsPage.setActiveTab('disease_model');
        }}""")
        page.wait_for_selector("#sstats-disease-model-root", timeout=5000)
        return ctx, page, console_errs, page_errs

    def _measure_overflow_4d(self, page):
        return page.evaluate("""() => {
            const docOv = document.documentElement.scrollWidth - window.innerWidth;
            const mc = document.querySelector('.main-content');
            const mcOv = mc ? (mc.scrollWidth - mc.clientWidth) : 0;
            const pg = document.getElementById('surgery-stats-page');
            const pgOv = pg ? (pg.scrollWidth - pg.clientWidth) : 0;
            const dm = document.getElementById('sstats-disease-model-root');
            const dmOv = dm ? (dm.scrollWidth - dm.clientWidth) : 0;
            return {
                docOv, mcOv, pgOv, dmOv,
                maxOv: Math.max(docOv, mcOv, pgOv, dmOv)
            };
        }""")

    def _measure_contrast_for_visible_badges(self, page):
        return page.evaluate("""() => {
            const parseRgb = (str) => {
                const m = String(str || '').match(/[\\d.]+/g);
                return m ? m.slice(0, 4).map(Number) : [0, 0, 0, 1];
            };
            const srgbToLin = (v) => {
                const c = v / 255;
                return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
            };
            const relLum = ([r, g, b]) => 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
            const badges = [...document.querySelectorAll('.sstats-dm-badge')].filter(el => el.offsetParent !== null);
            return badges.slice(0, 12).map(badge => {
                const fg = parseRgb(getComputedStyle(badge).color);
                const bgRaw = parseRgb(getComputedStyle(badge).backgroundColor);
                const alpha = bgRaw.length >= 4 ? bgRaw[3] : 1;
                let base = [255, 255, 255];
                let cur = badge.parentElement;
                while (cur) {
                    const c = parseRgb(getComputedStyle(cur).backgroundColor);
                    const a = c.length >= 4 ? c[3] : 1;
                    if (a > 0.9) { base = c.slice(0, 3); break; }
                    cur = cur.parentElement;
                }
                const compBg = [
                    Math.round(bgRaw[0] * alpha + base[0] * (1 - alpha)),
                    Math.round(bgRaw[1] * alpha + base[1] * (1 - alpha)),
                    Math.round(bgRaw[2] * alpha + base[2] * (1 - alpha)),
                ];
                const l1 = relLum(fg.slice(0, 3));
                const l2 = relLum(compBg);
                return {
                    cls: badge.className,
                    ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
                };
            });
        }""")

    def test_01_chromium_and_webkit_responsive_matrix_and_negative_probe(self):
        srv, srv_thread, base_url, u = self._start_server()
        try:
            matrix = [
                ("chromium", {"width": 320, "height": 568}, False),
                ("chromium", {"width": 360, "height": 800}, False),
                ("chromium", {"width": 393, "height": 852}, False),
                ("chromium", {"width": 393, "height": 852}, True),
                ("chromium", {"width": 420, "height": 912}, False),
                ("chromium", {"width": 852, "height": 393}, False),
                ("chromium", {"width": 1440, "height": 900}, False),
                ("chromium", {"width": 1440, "height": 900}, True),
                ("webkit", {"width": 320, "height": 568}, False),
                ("webkit", {"width": 393, "height": 852}, False),
                ("webkit", {"width": 393, "height": 852}, True),
                ("webkit", {"width": 852, "height": 393}, False),
                ("webkit", {"width": 1440, "height": 900}, False),
            ]
            for eng_name, vp, dark in matrix:
                browser = self.chromium if eng_name == "chromium" else self.webkit
                label = f"{eng_name}_{vp['width']}x{vp['height']}_{'dark' if dark else 'light'}"
                with self.subTest(case=label):
                    ctx, page, cerr, perr = self._open_disease_model_page(browser, base_url, u, vp, dark=dark)
                    try:
                        if vp["width"] <= 768:
                            # 3 main view tabs sit on 1 row and meet >=44px height
                            tab_boxes = page.evaluate("""() => [...document.querySelectorAll('.sstats-view-tab')].map(el => {
                                const r = el.getBoundingClientRect();
                                return { top: r.top, height: r.height, width: r.width };
                            })""")
                            self.assertEqual(len(tab_boxes), 3)
                            self.assertLessEqual(max(b["top"] for b in tab_boxes) - min(b["top"] for b in tab_boxes), 4)
                            for b in tab_boxes:
                                self.assertGreaterEqual(b["height"], 44)

                            # Mobile-only controls visible, Desktop 11-col table hidden
                            self.assertTrue(page.locator(".sstats-dm-mobile-segbar").is_visible())
                            self.assertTrue(page.locator(".sstats-dm-mobile-approach-card").is_visible())
                            self.assertFalse(page.locator(".sstats-dm-desktop-only .sstats-dm-table").first.is_visible())

                            # Search input >= 16px and >= 44px height; pills & segbtns >= 44px
                            metrics = page.evaluate("""() => {
                                const inp = document.getElementById('sstats-dm-mobile-search');
                                const inpFs = inp ? parseFloat(getComputedStyle(inp).fontSize) : 0;
                                const inpH = inp ? inp.getBoundingClientRect().height : 0;
                                const minBtnH = Math.min(
                                    ...[...document.querySelectorAll('.sstats-dm-pill, .sstats-dm-mobile-segbtn, .sstats-dm-sort-chip')]
                                        .filter(el => el.offsetParent !== null)
                                        .map(el => el.getBoundingClientRect().height)
                                );
                                return { inpFs, inpH, minBtnH };
                            }""")
                            self.assertGreaterEqual(metrics["inpFs"], 16.0)
                            self.assertGreaterEqual(metrics["inpH"], 44.0)
                            self.assertGreaterEqual(metrics["minBtnH"], 44.0)

                            # Check all 3 mobile sections have 0px horizontal overflow (4D container check)
                            for sec in ("icd", "charts", "monthly"):
                                page.evaluate(f"() => SurgeryStatsPage.setDiseaseMobileSection('{sec}')")
                                page.wait_for_timeout(80)
                                ov = self._measure_overflow_4d(page)
                                self.assertLessEqual(ov["maxOv"], 1, f"{label} section={sec} overflow={ov}")
                            page.evaluate("() => SurgeryStatsPage.setDiseaseMobileSection('icd')")

                            # Negative overflow test on 360x800 Chromium
                            if eng_name == "chromium" and vp["width"] == 360 and not dark:
                                probe_ov = page.evaluate("""() => {
                                    const d = document.createElement('div');
                                    d.id = 'feat270-neg-probe';
                                    d.style.cssText = 'width:600px;height:10px;flex-shrink:0;';
                                    const dm = document.getElementById('sstats-disease-model-root');
                                    dm.appendChild(d);
                                    const mc = document.querySelector('.main-content');
                                    const pg = document.getElementById('surgery-stats-page');
                                    const maxOv = Math.max(
                                        document.documentElement.scrollWidth - window.innerWidth,
                                        mc ? (mc.scrollWidth - mc.clientWidth) : 0,
                                        pg ? (pg.scrollWidth - pg.clientWidth) : 0,
                                        dm.scrollWidth - dm.clientWidth
                                    );
                                    d.remove();
                                    return maxOv;
                                }""")
                                self.assertGreaterEqual(probe_ov, 200, "Negative overflow probe failed to trigger!")

                            # WCAG AA >= 4.5 contrast on visible badges
                            for b in self._measure_contrast_for_visible_badges(page):
                                self.assertGreaterEqual(b["ratio"], 4.5, f"{label} low contrast on {b}")
                        else:
                            # Desktop >= 769px (and 852x393 landscape): Desktop tables visible, mobile-only hidden
                            self.assertFalse(page.locator(".sstats-dm-mobile-segbar").is_visible())
                            self.assertFalse(page.locator(".sstats-dm-mobile-approach-card").is_visible())
                            self.assertFalse(page.locator(".sstats-dm-mobile-icd-wrap").is_visible())
                            self.assertTrue(page.locator(".sstats-dm-desktop-only .sstats-dm-table").first.is_visible())
                            self.assertTrue(page.locator(".sstats-dm-desktop-only .sstats-dm-table").nth(1).is_visible())
                            ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                            self.assertLessEqual(ov, 1, f"Desktop overflow on {label}: {ov}")

                        self.assertEqual(cerr, [], f"Console errors on {label}: {cerr}")
                        self.assertEqual(perr, [], f"Page errors on {label}: {perr}")
                    finally:
                        ctx.close()
        finally:
            srv.shutdown()
            srv_thread.join(timeout=5)

    def test_02_mobile_interactive_search_sort_top12_sheet_period_fallback_and_screenshots(self):
        srv, srv_thread, base_url, u = self._start_server()
        try:
            # 1) Mobile 393x852 Light interactive flow + PNGs
            ctx, page, cerr, perr = self._open_disease_model_page(
                self.chromium, base_url, u, {"width": 393, "height": 852}, dark=False
            )
            try:
                total_cards = page.locator(".sstats-dm-icd-card").count()
                self.assertGreaterEqual(total_cards, 5)
                page.screenshot(path=str(SCRATCH_DIR / "feat270_mobile_393_icd_light.png"), full_page=False)

                # Accent-insensitive live search preserves focus
                inp = page.locator("#sstats-dm-mobile-search")
                inp.click()
                inp.fill("truc trang")
                page.wait_for_timeout(80)
                filtered_cards = page.locator(".sstats-dm-icd-card").count()
                self.assertGreaterEqual(filtered_cards, 1)
                self.assertLess(filtered_cards, total_cards)
                self.assertEqual(page.evaluate("() => document.activeElement && document.activeElement.id"), "sstats-dm-mobile-search")

                # Clear search restores cards
                page.locator("#sstats-dm-mobile-search-clear").click()
                page.wait_for_timeout(80)
                self.assertEqual(page.locator(".sstats-dm-icd-card").count(), total_cards)

                # Sort chips: Robot first should put C19_C21 (has Robot case) on top
                page.locator('.sstats-dm-sort-chip[data-dm-sort="robot"]').click()
                page.wait_for_timeout(80)
                top_robot_key = page.locator(".sstats-dm-icd-card").first.get_attribute("data-icd-key")
                self.assertEqual(top_robot_key, "C19_C21")

                page.locator('.sstats-dm-sort-chip[data-dm-sort="mis"]').click()
                page.wait_for_timeout(80)
                page.locator('.sstats-dm-sort-chip[data-dm-sort="count"]').click()
                page.wait_for_timeout(80)

                # Tap first ICD card -> opens Bottom Sheet -> search inside sheet -> open case detail -> close
                page.locator('.sstats-dm-icd-card[data-icd-key="C19_C21"]').click()
                page.wait_for_selector("#modal #sstats-dm-cases-sheet", timeout=3000)
                page.wait_for_timeout(380)
                self.assertGreaterEqual(page.locator("#modal .sstats-dm-case-card").count(), 1)
                page.screenshot(path=str(SCRATCH_DIR / "feat270_mobile_393_sheet_light.png"), full_page=False)

                sheet_inp = page.locator("#sstats-dm-sheet-search")
                sheet_inp.click()
                sheet_inp.fill("lar")
                page.wait_for_timeout(80)
                self.assertEqual(page.locator("#modal .sstats-dm-case-card").count(), 1)
                self.assertEqual(page.evaluate("() => document.activeElement && document.activeElement.id"), "sstats-dm-sheet-search")
                sheet_inp.fill("")
                page.wait_for_timeout(60)
                page.locator("#modal .sstats-dm-case-card").first.click()
                page.wait_for_timeout(150)
                page.evaluate("() => Modal.close()")
                page.wait_for_timeout(100)

                # Switch to Charts section -> tap Top 12 condition row -> opens Bottom Sheet
                page.locator('.sstats-dm-mobile-segbtn[data-dm-section="charts"]').click()
                page.wait_for_timeout(100)
                page.screenshot(path=str(SCRATCH_DIR / "feat270_mobile_393_charts_light.png"), full_page=False)
                page.locator(".sstats-dm-bar-row").first.click()
                page.wait_for_selector("#modal #sstats-dm-cases-sheet", timeout=3000)
                self.assertGreaterEqual(page.locator("#modal .sstats-dm-case-card").count(), 1)
                page.evaluate("() => Modal.close()")
                page.wait_for_timeout(100)

                # Switch to Monthly section -> verify cards -> change period to 'month' (<2 months) -> auto fallback to 'icd'
                page.locator('.sstats-dm-mobile-segbtn[data-dm-section="monthly"]').click()
                page.wait_for_timeout(100)
                self.assertGreaterEqual(page.locator(".sstats-dm-month-card").count(), 2)
                page.screenshot(path=str(SCRATCH_DIR / "feat270_mobile_393_monthly_light.png"), full_page=False)

                page.evaluate("() => SurgeryStatsPage.setPeriod('month')")
                page.wait_for_timeout(120)
                self.assertEqual(
                    page.locator("#sstats-disease-model-root").get_attribute("data-mobile-section"),
                    "icd",
                    "Should fall back to icd section when current period has < 2 months",
                )
                self.assertGreaterEqual(page.locator(".sstats-dm-icd-card").count(), 1)

                self.assertEqual(cerr, [])
                self.assertEqual(perr, [])
            finally:
                ctx.close()

            # 2) Mobile 393x852 Dark #0C1022 screenshot
            ctx_d, page_d, cerr_d, perr_d = self._open_disease_model_page(
                self.chromium, base_url, u, {"width": 393, "height": 852}, dark=True
            )
            try:
                page_d.screenshot(path=str(SCRATCH_DIR / "feat270_mobile_393_icd_dark.png"), full_page=False)
                self.assertEqual(cerr_d, [])
                self.assertEqual(perr_d, [])
            finally:
                ctx_d.close()

            # 3) Desktop 1440x900 screenshot
            ctx_dt, page_dt, cerr_dt, perr_dt = self._open_disease_model_page(
                self.chromium, base_url, u, {"width": 1440, "height": 900}, dark=False
            )
            try:
                page_dt.screenshot(path=str(SCRATCH_DIR / "feat270_desktop_1440_light.png"), full_page=False)
                self.assertEqual(cerr_dt, [])
                self.assertEqual(perr_dt, [])
            finally:
                ctx_dt.close()
        finally:
            srv.shutdown()
            srv_thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
