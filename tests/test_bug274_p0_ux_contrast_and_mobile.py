#!/usr/bin/env python3
"""Automated regression & verification tests for BUG-274 (P0-UX):
1) Zero-Teal 100% across all source CSS & app.bundle.css.
2) WCAG AA Danger/Success fill tokens + 3 MEDIUM contrast pairs in Light & Dark (#0C1022).
3) Frontend version sync across sw.js, js/store.js, index.html (without bumping MIN_CLIENT_BUILD).
4) Mobile (#research-page) 0px horizontal overflow on 393x852 & 360x800 Light/Dark.
5) Mobile-only >= 44x44 px touch targets on targeted interactive controls without console/page errors.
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

TEAL_PATTERN = re.compile(
    r"(?i)(0d9488|14b8a6|0f766e|115e59|2dd4bf|5eead4|99f6e4|008080"
    r"|13,\s*148,\s*136|20,\s*184,\s*166|15,\s*118,\s*110|45,\s*212,\s*191)"
)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _vn_weekday_date_iso() -> str:
    """Return a non-weekend ISO date within current week or Mon..Fri nearby."""
    d = datetime.now(timezone(timedelta(hours=7))).date()
    while d.weekday() >= 5:
        d = d - timedelta(days=1)
    return d.isoformat()


class TestBug274P0UxContrastAndMobile(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug274_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
        data_dir = cls.tmp_root / "data"
        log_dir = cls.tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)

        cat_src = REPO_ROOT / "data" / "procedure_catalog_2026_v1.json"
        if cat_src.exists():
            (data_dir / "procedure_catalog_2026_v1.json").write_bytes(cat_src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "bug274-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_iso = _vn_weekday_date_iso()
        mon_dt = datetime.strptime(today_iso, "%Y-%m-%d").date()
        mon_dt = mon_dt - timedelta(days=mon_dt.weekday())
        wk_key = mon_dt.isoformat()

        synth_staff = copy.deepcopy(src_db.get("staff") or [])[:12]
        synth_rooms = copy.deepcopy(src_db.get("rooms") or [])[:6]
        if not synth_rooms:
            synth_rooms = [{"id": 1, "name": "Phòng 705", "floor": "T7", "beds": 6, "doctorIds": [1, 2]}]

        synth_surgeries = [
            {
                "id": 9101,
                "date": today_iso,
                "patientName": "BN KIỂM THỬ UX MỘT",
                "birthYear": 1970,
                "surgeryType": "chuongtrinh",
                "approachType": "noisoi",
                "mainSurgeon": synth_staff[0]["id"] if synth_staff else 1,
                "assistSurgeon1": synth_staff[1]["id"] if len(synth_staff) > 1 else 2,
                "diagnosis": "U đại tràng phải",
                "method": "Phẫu thuật nội soi cắt đại tràng phải",
                "isTestSandboxCase": False,
            },
            {
                "id": 9102,
                "date": today_iso,
                "patientName": "BN KIỂM THỬ ROBOT HAI",
                "birthYear": 1966,
                "surgeryType": "robot",
                "approachType": "robot",
                "robotSystem": "H",
                "robotCaseSlot": "Ca 1",
                "mainSurgeon": synth_staff[0]["id"] if synth_staff else 1,
                "assistSurgeon1": synth_staff[1]["id"] if len(synth_staff) > 1 else 2,
                "diagnosis": "U trực tràng giữa",
                "method": "Phẫu thuật Robot cắt trước thấp",
                "isTestSandboxCase": False,
            },
        ]

        synth_research = [
            {
                "id": 1,
                "doctorId": synth_staff[0]["id"] if synth_staff else 1,
                "topic": "Chuyên đề Cập nhật CME/TME trong ung thư đại tràng",
                "date": today_iso,
                "time": "14:00",
                "duration": 45,
                "status": "completed",
            },
            {
                "id": 2,
                "doctorId": synth_staff[1]["id"] if len(synth_staff) > 1 else 2,
                "topic": "Kỹ thuật khâu nối trong phúc mạc bằng Robot Hinotori",
                "date": today_iso,
                "time": "14:00",
                "duration": 45,
                "status": "registered",
            },
        ]

        synth_conferences = [
            {
                "id": 1,
                "name": "Hội nghị Phẫu thuật Đại trực tràng Quốc tế",
                "nameVi": "Hội nghị Khoa học Thường niên",
                "dates": f"{today_iso} — {today_iso}",
                "location": "TP.HCM",
                "region": "domestic",
                "presentations": [
                    {
                        "title": "Đánh giá kết quả sớm phẫu thuật Robot",
                        "presenter": "BSCKII. Vũ Khương An",
                        "language": "vi",
                        "time": "08:30",
                    }
                ],
            },
            {
                "id": 2,
                "name": "Hội thảo Chuyên đề Trống",
                "dates": today_iso,
                "location": "BV Bình Dân",
                "region": "domestic",
                "presentations": [],
            },
        ]

        synth_reports16h = [
            {
                "id": 1,
                "date": today_iso,
                "reporter": "BSCKII. Vũ Khương An",
                "totalPatients": 42,
                "newAdmissions": 5,
                "discharges": 4,
                "surgeries": 6,
                "critical": 0,
                "notes": "Tổng hợp thử nghiệm P0-UX",
            }
        ]

        synth_schedules = [
            {
                "id": 1,
                "weekKey": wk_key,
                "positions": {"trucBCN": {"T2_0": 2}},
                "robotSurgery": [
                    {
                        "surgeryId": 9102,
                        "day": today_iso,
                        "session": 1,
                        "caseSlot": "Ca 1",
                        "robotSystem": "H",
                        "patientName": "BN KIỂM THỬ ROBOT HAI",
                        "mainSurgeon": synth_staff[0]["id"] if synth_staff else 1,
                        "doctors": [synth_staff[1]["id"] if len(synth_staff) > 1 else 2],
                    }
                ],
                "notes": "",
            }
        ]

        db_payload = {
            "_version": 12,
            "staff": synth_staff,
            "departedStaff": [],
            "rooms": synth_rooms,
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": synth_schedules,
            "reports16h": synth_reports16h,
            "reports7h": [],
            "surgeries": synth_surgeries,
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": synth_research,
            "conferences": synth_conferences,
            "nckhItems": [],
            "notifications": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 1},
            "_revisions": {
                "staff": 1,
                "surgeries": 1,
                "schedules": 1,
                "research": 1,
                "conferences": 1,
                "reports16h": 1,
                "robotCases": 1,
            },
        }
        data_file = data_dir / "db.json"
        data_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Bug274Strong2026")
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
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")
        cls._users = users

        cls.sf.DATA_DIR = str(data_dir)
        cls.sf.DATA_FILE = str(data_file)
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

        cls.today_iso = today_iso
        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612061458"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        if getattr(cls, "srv", None):
            try:
                cls.srv.shutdown()
                cls.srv.server_close()
            except Exception:
                pass
        if getattr(cls, "browser", None):
            try:
                cls.browser.close()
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

    def _open_page(self, width: int, height: int, theme: str = "light"):
        u = self._users["vkan"]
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
        ctx = self.browser.new_context(
            viewport={"width": width, "height": height},
            service_workers="block",
        )
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
        ctx.add_init_script(
            f"""
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_disable_tutorials', '1');
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            """
        )
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on(
            "console",
            lambda m: console_errs.append(m.text)
            if (m.type == "error" and "emr.com.vn" not in (m.text or ""))
            else None,
        )
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function(
            "() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true && document.getElementById('dashboard-page'))",
            timeout=12000,
        )
        page.evaluate(
            f"(t) => {{ if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark'); else document.documentElement.removeAttribute('data-theme'); }}",
            theme,
        )
        return ctx, page, console_errs, page_errs

    def test_01_zero_teal_tokens_and_synced_build_markers(self) -> None:
        """TC-274-01: 0 Teal colors in any css/*.css, Danger/Success fill tokens present, 5 build markers synced & MIN_CLIENT_BUILD untouched."""
        for css_path in sorted((REPO_ROOT / "css").glob("*.css")):
            txt = css_path.read_text(encoding="utf-8")
            m = TEAL_PATTERN.search(txt)
            self.assertIsNone(m, f"Found Teal token/color '{m.group(0) if m else ''}' in {css_path.name}")

        tokens_txt = (REPO_ROOT / "css" / "tokens.css").read_text(encoding="utf-8")
        self.assertIn("--state-danger-fill: #CB242D", tokens_txt)
        self.assertIn("--state-danger-fill: #C81E1E", tokens_txt)
        self.assertIn("--state-success-fill: #316A20", tokens_txt)
        self.assertIn("--state-success-fill: #2E6B20", tokens_txt)

        vars_txt = (REPO_ROOT / "css" / "variables.css").read_text(encoding="utf-8")
        self.assertGreaterEqual(vars_txt.count("--danger-fill:"), 2)
        self.assertGreaterEqual(vars_txt.count("--success-fill:"), 2)

        idx_txt = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        sw_txt = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        store_txt = (REPO_ROOT / "js" / "store.js").read_text(encoding="utf-8")
        srv_txt = (REPO_ROOT / "server_flask.py").read_text(encoding="utf-8")

        v_sw = re.search(r"CACHE_VERSION\s*=\s*'(\d+)'", sw_txt).group(1)
        v_store = re.search(r"const CLIENT_BUILD\s*=\s*(\d+);", store_txt).group(1)
        v_idx_sw = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", idx_txt).group(1)
        v_idx_req = re.search(r"REQUIRED_VER\s*=\s*'(\d+)'", idx_txt).group(1)
        v_idx_css = re.search(r"css/app\.bundle\.css\?v=(\d+)", idx_txt).group(1)
        self.assertEqual({v_sw, v_store, v_idx_sw, v_idx_req, v_idx_css}, {v_sw})

        min_build = int(re.search(r"MIN_CLIENT_BUILD\s*=\s*int\(os\.environ\.get\('MIN_CLIENT_BUILD',\s*'(\d+)'\)\)", srv_txt).group(1))
        self.assertLessEqual(min_build, 2612051237, "MIN_CLIENT_BUILD must NOT be bumped in BUG-274")

    def test_02_wcag_aa_contrast_light_and_dark_desktop(self) -> None:
        """TC-274-02: Danger buttons, confirm-btn-danger, sandbox buttons, robot-card-title, Mổ phụ & Tổng MC achieve >= 4.5:1 in Light & Dark."""
        js_contrast_helper = """
        (selector) => {
            const el = document.querySelector(selector);
            if (!el) return { found: false, selector };
            const parseRgba = (s) => {
                const m = String(s || '').match(/rgba?\\(\\s*(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)(?:[,\\s/]+(\\d+(?:\\.\\d+)?))?\\s*\\)/i);
                if (!m) return null;
                return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
            };
            const blend = (fg, bg) => {
                const a = fg[3];
                return [
                    fg[0] * a + bg[0] * (1 - a),
                    fg[1] * a + bg[1] * (1 - a),
                    fg[2] * a + bg[2] * (1 - a),
                    1
                ];
            };
            const getEffectiveBg = (node) => {
                const chain = [];
                let cur = node;
                while (cur && cur.nodeType === 1) {
                    const bg = parseRgba(getComputedStyle(cur).backgroundColor);
                    if (bg && bg[3] > 0) chain.unshift(bg);
                    cur = cur.parentElement;
                }
                const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
                let acc = isDark ? [12, 16, 34, 1] : [255, 255, 255, 1];
                for (const layer of chain) acc = blend(layer, acc);
                return acc;
            };
            const lum = (rgb) => {
                const norm = rgb.slice(0, 3).map(v => {
                    const s = v / 255;
                    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
                });
                return 0.2126 * norm[0] + 0.7152 * norm[1] + 0.0722 * norm[2];
            };
            const bg = getEffectiveBg(el);
            const fgRaw = parseRgba(getComputedStyle(el).color) || [0, 0, 0, 1];
            const fg = fgRaw[3] < 1 ? blend(fgRaw, bg) : fgRaw;
            const l1 = lum(fg);
            const l2 = lum(bg);
            const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            return { found: true, selector, ratio: Math.round(ratio * 100) / 100, fg, bg };
        }
        """

        for theme in ("light", "dark"):
            with self.subTest(theme=theme):
                ctx, page, console_errs, page_errs = self._open_page(1440, 900, theme=theme)
                try:
                    # 1) Schedule page: .btn-danger and .robot-card-title
                    page.evaluate("() => App.navigate('schedule')")
                    page.wait_for_selector("#schedule-page .btn-danger", timeout=8000)
                    c_danger = page.evaluate(js_contrast_helper, "#schedule-page .btn-danger")
                    self.assertTrue(c_danger["found"])
                    self.assertGreaterEqual(c_danger["ratio"], 4.5, f"btn-danger {theme}: {c_danger}")

                    c_rbt_title = page.evaluate(js_contrast_helper, "#schedule-page .robot-card-title")
                    self.assertTrue(c_rbt_title["found"])
                    self.assertGreaterEqual(c_rbt_title["ratio"], 4.5, f"robot-card-title {theme}: {c_rbt_title}")

                    # 2) Confirm dialog: .confirm-btn-danger
                    page.evaluate("() => { Confirm.show({ title: 'Xác nhận', message: 'Xác nhận test P0-UX?', type: 'danger' }); }")
                    page.wait_for_selector("#confirm-overlay .confirm-btn-danger", timeout=5000)
                    c_confirm = page.evaluate(js_contrast_helper, "#confirm-overlay .confirm-btn-danger")
                    self.assertTrue(c_confirm["found"])
                    self.assertGreaterEqual(c_confirm["ratio"], 4.5, f"confirm-btn-danger {theme}: {c_confirm}")
                    page.click("#confirm-cancel")
                    page.wait_for_selector("#confirm-overlay", state="detached", timeout=5000)

                    # 3) Surgery page: #surg-create-sandbox-btn
                    page.evaluate("() => App.navigate('surgery')")
                    page.wait_for_selector("#surgery-page", timeout=8000)
                    if page.locator("#surg-create-sandbox-btn").count() > 0:
                        c_sbx = page.evaluate(js_contrast_helper, "#surg-create-sandbox-btn")
                        self.assertGreaterEqual(c_sbx["ratio"], 4.5, f"surg-create-sandbox-btn {theme}: {c_sbx}")

                    # 4) Robot Schedule page: .rbt-btn-sandbox
                    page.evaluate("() => App.navigate('robot-schedule')")
                    page.wait_for_selector("#robot-schedule-page", timeout=8000)
                    if page.locator("#rbt-open-sandbox-btn").count() > 0:
                        c_rbt_sbx = page.evaluate(js_contrast_helper, "#rbt-open-sandbox-btn")
                        self.assertGreaterEqual(c_rbt_sbx["ratio"], 4.5, f"rbt-btn-sandbox {theme}: {c_rbt_sbx}")

                    # 5) Surgery stats summary: .sstats-th-assist & .sstats-th-total
                    page.evaluate("async () => { await App.ensureModule('surgery-stats'); SurgeryStatsPage.activeTab = 'summary'; await App.navigate('surgery-stats'); }")
                    page.wait_for_selector("#surgery-stats-page .sstats-th-assist", timeout=8000)
                    c_assist = page.evaluate(js_contrast_helper, "#surgery-stats-page .sstats-th-assist")
                    c_total = page.evaluate(js_contrast_helper, "#surgery-stats-page .sstats-th-total")
                    self.assertGreaterEqual(c_assist["ratio"], 4.5, f"sstats-th-assist {theme}: {c_assist}")
                    self.assertGreaterEqual(c_total["ratio"], 4.5, f"sstats-th-total {theme}: {c_total}")

                    self.assertEqual(console_errs, [])
                    self.assertEqual(page_errs, [])
                finally:
                    ctx.close()

    def test_03_mobile_research_zero_overflow_and_touch_targets_ge_44px(self) -> None:
        """TC-274-03: Mobile 393x852 & 360x800 Light/Dark: #research-page 0px overflow & all targeted Mobile buttons >= 44x44px."""
        measure_targets_js = """
        (selector) => {
            const els = [...document.querySelectorAll(selector)].filter(el => {
                const r = el.getBoundingClientRect();
                const cs = getComputedStyle(el);
                return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
            });
            return els.map(el => {
                const r = el.getBoundingClientRect();
                return {
                    tag: el.tagName,
                    cls: el.className,
                    text: (el.textContent || '').trim().slice(0, 30),
                    w: Math.round(r.width * 10) / 10,
                    h: Math.round(r.height * 10) / 10,
                };
            });
        }
        """

        for vw, vh, theme in ((393, 852, "light"), (360, 800, "dark")):
            with self.subTest(viewport=f"{vw}x{vh}", theme=theme):
                ctx, page, console_errs, page_errs = self._open_page(vw, vh, theme=theme)
                try:
                    # 1) Research tab: 0px horizontal overflow
                    page.evaluate("() => App.navigate('research')")
                    page.wait_for_selector("#research-page .rsch-filter-pills", timeout=8000)
                    ov = page.evaluate(
                        """() => {
                            const rp = document.getElementById('research-page');
                            return {
                                docOv: document.documentElement.scrollWidth - window.innerWidth,
                                rpOv: rp ? (rp.scrollWidth - rp.clientWidth) : -1,
                            };
                        }"""
                    )
                    self.assertLessEqual(ov["docOv"], 0, f"Document overflow in research {vw}x{vh}: {ov}")
                    self.assertLessEqual(ov["rpOv"], 0, f"#research-page overflow {vw}x{vh}: {ov}")

                    # 2) Surgery: + Thêm ca button >= 44x44px
                    page.evaluate(f"() => {{ SurgeryPage._selectedDayStr = {json.dumps(self.today_iso)}; App.navigate('surgery'); }}")
                    page.wait_for_selector(".surg-day-focus-header .btn-sm", timeout=8000)
                    surg_btns = page.evaluate(measure_targets_js, ".surg-day-focus-header .btn-sm")
                    self.assertTrue(len(surg_btns) >= 1)
                    for b in surg_btns:
                        self.assertGreaterEqual(b["h"], 43.5, f"+ Thêm ca height < 44: {b}")
                        self.assertGreaterEqual(b["w"], 43.5, f"+ Thêm ca width < 44: {b}")

                    # 3) Robot schedule toolbar buttons >= 44px
                    page.evaluate("() => App.navigate('robot-schedule')")
                    page.wait_for_selector("#robot-schedule-page .rbt-toolbar__group .btn", timeout=8000)
                    rbt_btns = page.evaluate(measure_targets_js, "#robot-schedule-page .rbt-toolbar__group .btn")
                    self.assertTrue(len(rbt_btns) >= 1)
                    for b in rbt_btns:
                        self.assertGreaterEqual(b["h"], 43.5, f"Robot toolbar btn height < 44: {b}")
                        self.assertGreaterEqual(b["w"], 43.5, f"Robot toolbar btn width < 44: {b}")

                    # 4) Reports: Sửa button >= 44x44px
                    page.evaluate(f"async () => {{ await App.ensureModule('reports'); ReportsPage.selectedDate = {json.dumps(self.today_iso)}; await App.navigate('reports'); }}")
                    page.wait_for_selector("#reports-page .rpt-edit-btn", timeout=8000)
                    rpt_btns = page.evaluate(measure_targets_js, "#reports-page .rpt-edit-btn")
                    self.assertTrue(len(rpt_btns) >= 1)
                    for b in rpt_btns:
                        self.assertGreaterEqual(b["h"], 43.5, f"Reports Sửa height < 44: {b}")
                        self.assertGreaterEqual(b["w"], 43.5, f"Reports Sửa width < 44: {b}")

                    # 5) Schedule nav buttons >= 44x44px
                    page.evaluate("() => App.navigate('schedule')")
                    page.wait_for_selector("#schedule-page .schedule-nav button", timeout=8000)
                    sched_btns = page.evaluate(measure_targets_js, "#schedule-page .schedule-nav button")
                    self.assertTrue(len(sched_btns) >= 2)
                    for b in sched_btns:
                        self.assertGreaterEqual(b["h"], 43.5, f"schedule-nav btn height < 44: {b}")
                        self.assertGreaterEqual(b["w"], 43.5, f"schedule-nav btn width < 44: {b}")

                    # 6) Surgery stats radar scale toggle buttons >= 44x44px
                    page.evaluate("async () => { await App.ensureModule('surgery-stats'); SurgeryStatsPage.activeTab = 'radar'; await App.navigate('surgery-stats'); }")
                    page.wait_for_selector("#surgery-stats-page .sstats-radar-scale-btn", timeout=8000)
                    rad_btns = page.evaluate(measure_targets_js, "#surgery-stats-page .sstats-radar-scale-btn")
                    self.assertEqual(len(rad_btns), 2)
                    for b in rad_btns:
                        self.assertGreaterEqual(b["h"], 43.5, f"radar scale btn height < 44: {b}")
                        self.assertGreaterEqual(b["w"], 43.5, f"radar scale btn width < 44: {b}")

                    # 7) Conferences: .cp-stat-person-btn & semantic <button class="cp-empty-add-btn"> >= 44x44px
                    page.evaluate("() => App.navigate('conferences')")
                    page.wait_for_selector("#conferences-page .cp-stat-person-btn", timeout=8000)
                    if page.locator('[data-conf-toggle="2"]').count() > 0:
                        page.click('[data-conf-toggle="2"]')
                        page.wait_for_selector("#conferences-page .cp-empty-add-btn", state="visible", timeout=5000)
                    cp_pills = page.evaluate(measure_targets_js, "#conferences-page .cp-stat-person-btn")
                    cp_adds = page.evaluate(measure_targets_js, "#conferences-page .cp-empty-add-btn")
                    self.assertTrue(len(cp_pills) >= 1)
                    for b in cp_pills:
                        self.assertGreaterEqual(b["h"], 43.5, f"cp-stat-person-btn height < 44: {b}")
                    self.assertTrue(len(cp_adds) >= 1)
                    for b in cp_adds:
                        self.assertEqual(b["tag"], "BUTTON", "cp-empty-add-btn must be a semantic <button>")
                        self.assertGreaterEqual(b["h"], 43.5, f"cp-empty-add-btn height < 44: {b}")

                    # 8) Rooms & Staff: avatar buttons (not .mobile-user-avatar) >= 44x44px
                    for pg_name in ("rooms", "staff"):
                        page.evaluate(f"() => App.navigate({json.dumps(pg_name)})")
                        page.wait_for_function(
                            "() => [...document.querySelectorAll('#main-content button.avatar.avatar-btn:not(.mobile-user-avatar)')].some(el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none'; })",
                            timeout=8000,
                        )
                        av_btns = page.evaluate(measure_targets_js, "#main-content button.avatar.avatar-btn:not(.mobile-user-avatar)")
                        self.assertTrue(len(av_btns) >= 1, f"Expected avatar buttons on {pg_name}")
                        for b in av_btns:
                            self.assertGreaterEqual(b["h"], 43.5, f"{pg_name} avatar height < 44: {b}")
                            self.assertGreaterEqual(b["w"], 43.5, f"{pg_name} avatar width < 44: {b}")

                    self.assertEqual(console_errs, [])
                    self.assertEqual(page_errs, [])
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main()
