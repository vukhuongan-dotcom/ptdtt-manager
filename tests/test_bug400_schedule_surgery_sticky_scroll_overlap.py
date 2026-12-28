"""End-to-end Playwright regression test for BUG-400:
Sticky-header scroll overlap & bleed-through on Lịch phân công tuần (css/schedule.css)
and Lịch mổ tuần (css/surgery.css) in Light & Dark (#0C1022) modes on Chromium & WebKit.
"""
from __future__ import annotations

import datetime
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
import time
import unittest
from urllib.request import urlopen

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


def _parse_alpha(css_color: str) -> float:
    m = re.match(r"rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*([\d.]+)\s*)?\)", (css_color or "").strip())
    if not m:
        return 0.0
    return 1.0 if m.group(1) is None else float(m.group(1))


class TestBug400ScheduleSurgeryStickyScrollOverlap(unittest.TestCase):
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
            )
        }
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug400_")
        tmp_path = pathlib.Path(cls.tmp_obj.name)
        data_dir = tmp_path / "data"
        log_dir = tmp_path / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                shutil.copy2(src, data_dir / rel)

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today = datetime.date.today()
        monday = today - datetime.timedelta(days=today.weekday())
        wk_key = monday.isoformat()
        day_codes = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]
        today_code = day_codes[today.weekday()]

        bs_staff = [
            s for s in (src_db.get("staff") or [])
            if s and not s.get("excludeFromSchedule") and int(s.get("id") or 0) != 50
            and any(tok in str(s.get("role") or "") for tok in ("Bác sĩ", "Trưởng khoa", "Phó trưởng khoa"))
        ]
        doc_ids = [s["id"] for s in bs_staff[:6]]
        positions = {
            "trucKhoa": {f"{dc}_0": doc_ids[i % len(doc_ids)] for i, dc in enumerate(day_codes)},
            "trucBCN": {f"{dc}_0": doc_ids[0] for dc in day_codes},
            "mo": {
                f"{dc}_{slot}": doc_ids[(i + slot) % len(doc_ids)]
                for i, dc in enumerate(day_codes)
                for slot in range(6)
            },
            "pkB023": {
                f"{dc}_{s}": doc_ids[(i + s) % len(doc_ids)]
                for i, dc in enumerate(day_codes[:5])
                for s in (0, 1)
            },
            "pkB020": {
                f"{dc}_{s}": doc_ids[(i + s + 1) % len(doc_ids)]
                for i, dc in enumerate(day_codes[:5])
                for s in (0, 1)
            },
            "pkK001": {
                f"{dc}_{s}": doc_ids[(i + s + 2) % len(doc_ids)]
                for i, dc in enumerate(day_codes[:5])
                for s in (0, 1)
            },
        }
        surgeries = []
        sid = 940000
        for d_off in range(7):
            day_s = (monday + datetime.timedelta(days=d_off)).isoformat()
            for k in range(12):
                sid += 1
                surgeries.append({
                    "id": sid,
                    "patientName": f"BỆNH NHÂN KIỂM THỬ {d_off + 1}-{k + 1}",
                    "birthYear": 1960 + k,
                    "gender": "Nam" if k % 2 == 0 else "Nữ",
                    "surgeryType": ["chuongtrinh", "yeucau", "bankhan"][k % 3],
                    "approachType": ["mo", "noisoi", "robot"][k % 3],
                    "date": day_s,
                    "duration": 60,
                    "diagnosis": "U đại tràng",
                    "method": "PTNS cắt đại tràng",
                    "mainSurgeon": doc_ids[k % len(doc_ids)],
                    "assistSurgeon1": doc_ids[(k + 1) % len(doc_ids)],
                })

        synth_db = {
            "_version": 15,
            "staff": src_db.get("staff", []),
            "departedStaff": src_db.get("departedStaff", []),
            "rooms": src_db.get("rooms", []),
            "externalDoctors": src_db.get("externalDoctors", []),
            "staffStatuses": [],
            "plans": [],
            "schedules": [
                {
                    "id": 40001,
                    "weekKey": wk_key,
                    "positions": positions,
                    "noteItems": [
                        {
                            "id": "n-bug400",
                            "type": "leave",
                            "staffIds": [doc_ids[0]],
                            "days": [today_code],
                            "session": "all",
                            "isAbsence": True,
                            "detail": "Về trường C",
                        }
                    ],
                    "freeNotes": "",
                    "notes": "",
                    "robotSurgery": [],
                }
            ],
            "reports16h": [],
            "reports7h": [],
            "surgeries": surgeries,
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
        (data_dir / "db.json").write_text(json.dumps(synth_db, ensure_ascii=False), encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "bug400-sticky-scroll-test-secret-2026-32b"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"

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

    def _run_desktop_checks(self, engine_name: str, theme: str, screenshot_dir: pathlib.Path | None = None) -> None:
        with sync_playwright() as p:
            browser = getattr(p, engine_name).launch()
            ctx = browser.new_context(viewport={"width": 1440, "height": 860})
            ctx.add_init_script(
                """(() => {
                    try {
                        localStorage.setItem('ptdtt_disable_tutorials', '1');
                        localStorage.setItem('ptdtt_onboarding_done', 'true');
                        localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
                        localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                        localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed', '1');
                        localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');
                        localStorage.setItem('ptdtt_theme', %s);
                        document.documentElement.setAttribute('data-theme', %s);
                    } catch (_) {}
                })();""" % (json.dumps(theme), json.dumps(theme))
            )
            page = ctx.new_page()
            console_errors: list[str] = []
            page_errors: list[str] = []
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" and "emr.com.vn" not in m.text else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            page.goto(self.base_url, wait_until="networkidle")
            page.wait_for_selector("#main-content", timeout=15000)
            page.wait_for_timeout(400)
            page.evaluate("(t) => document.documentElement.setAttribute('data-theme', t)", theme)

            # 1) Lịch phân công tuần
            page.evaluate("() => App.navigate('schedule')")
            page.wait_for_selector(".schedule-table-wrap .schedule-day-header.today", timeout=15000)
            page.wait_for_timeout(300)

            sched_wrap_info = page.evaluate(
                """() => {
                    const wrap = document.querySelector('.schedule-table-wrap');
                    wrap.style.scrollBehavior = 'auto';
                    wrap.scrollTop = 260;
                    const thToday = document.querySelector('.schedule-day-header.today');
                    const posLabel = document.querySelector('.schedule-pos-label');
                    const tr = thToday.getBoundingClientRect();
                    const cx = tr.left + tr.width / 2;
                    const cy = tr.top + tr.height / 2;
                    const topHit = document.elementsFromPoint(cx, cy)[0];
                    const insideTh = !!(topHit && (topHit === thToday || thToday.contains(topHit)));
                    return {
                        wrapScrollTop: wrap.scrollTop,
                        thTodayBg: getComputedStyle(thToday).backgroundColor,
                        thTodayBgImg: getComputedStyle(thToday).backgroundImage,
                        posLabelBg: getComputedStyle(posLabel).backgroundColor,
                        insideTh,
                        topHitTag: topHit ? `${topHit.tagName}.${topHit.className}` : null,
                    };
                }"""
            )
            self.assertGreater(sched_wrap_info["wrapScrollTop"], 100, f"{engine_name}/{theme}: schedule table did not scroll")
            self.assertEqual(_parse_alpha(sched_wrap_info["thTodayBg"]), 1.0, f"{engine_name}/{theme}: .schedule-day-header.today bg not opaque: {sched_wrap_info['thTodayBg']}")
            self.assertIn("linear-gradient", sched_wrap_info["thTodayBgImg"], f"{engine_name}/{theme}: missing opaque gradient layer on today header")
            self.assertEqual(_parse_alpha(sched_wrap_info["posLabelBg"]), 1.0, f"{engine_name}/{theme}: .schedule-pos-label bg not opaque: {sched_wrap_info['posLabelBg']}")
            self.assertTrue(sched_wrap_info["insideTh"], f"{engine_name}/{theme}: today header occluded by {sched_wrap_info['topHitTag']}")

            sched_mc_info = page.evaluate(
                """() => {
                    const mc = document.querySelector('.main-content');
                    mc.style.scrollBehavior = 'auto';
                    mc.scrollTop = 220;
                    const tb = document.querySelector('.sched-toolbar');
                    const r = tb.getBoundingClientRect();
                    const mcTop = mc.getBoundingClientRect().top;
                    const gapHit = document.elementsFromPoint(r.left + r.width / 2, mcTop + 12)[0];
                    const insideTb = !!(gapHit && (gapHit === tb || tb.contains(gapHit)));
                    return {
                        mcScrollTop: mc.scrollTop,
                        tbTopOffset: r.top - mcTop,
                        tbBottomOffset: r.bottom - mcTop,
                        insideTb,
                        gapHitTag: gapHit ? `${gapHit.tagName}.${gapHit.className}` : null,
                    };
                }"""
            )
            self.assertGreater(sched_mc_info["mcScrollTop"], 100, f"{engine_name}/{theme}: main-content did not scroll on schedule")
            self.assertLessEqual(sched_mc_info["tbTopOffset"], 1.0, f"{engine_name}/{theme}: .sched-toolbar left top gap {sched_mc_info['tbTopOffset']}px")
            self.assertGreaterEqual(sched_mc_info["tbTopOffset"], -1.0, f"{engine_name}/{theme}: .sched-toolbar clipped above viewport {sched_mc_info['tbTopOffset']}px")
            self.assertTrue(sched_mc_info["insideTb"], f"{engine_name}/{theme}: top strip above .sched-toolbar hit {sched_mc_info['gapHitTag']}")

            if screenshot_dir is not None and engine_name == "chromium":
                page.screenshot(path=str(screenshot_dir / f"bug400_schedule_{theme}.png"))

            # 2) Lịch mổ tuần
            page.evaluate("() => App.navigate('surgery')")
            page.wait_for_selector(".surgery-week-grid .surgery-day.today .surgery-day-header", timeout=15000)
            page.wait_for_timeout(300)

            surg_info = page.evaluate(
                """() => {
                    const mc = document.querySelector('.main-content');
                    mc.style.scrollBehavior = 'auto';
                    mc.scrollTop = 320;
                    const sticky = document.querySelector('.surgery-sticky-header');
                    const dayHdr = document.querySelector('.surgery-day-header');
                    const dayTodayHdr = document.querySelector('.surgery-day.today .surgery-day-header');
                    const sr = sticky.getBoundingClientRect();
                    const mcTop = mc.getBoundingClientRect().top;
                    const gapHit = document.elementsFromPoint(sr.left + sr.width / 2, mcTop + 12)[0];
                    const insideSticky = !!(gapHit && (gapHit === sticky || sticky.contains(gapHit)));
                    return {
                        mcScrollTop: mc.scrollTop,
                        stickyTopOffset: sr.top - mcTop,
                        stickyBg: getComputedStyle(sticky).backgroundColor,
                        dayHdrBg: getComputedStyle(dayHdr).backgroundColor,
                        dayTodayHdrBg: getComputedStyle(dayTodayHdr).backgroundColor,
                        insideSticky,
                        gapHitTag: gapHit ? `${gapHit.tagName}.${gapHit.className}` : null,
                    };
                }"""
            )
            self.assertGreater(surg_info["mcScrollTop"], 100, f"{engine_name}/{theme}: main-content did not scroll on surgery")
            self.assertLessEqual(surg_info["stickyTopOffset"], 1.0, f"{engine_name}/{theme}: .surgery-sticky-header left top gap {surg_info['stickyTopOffset']}px")
            self.assertGreaterEqual(surg_info["stickyTopOffset"], -1.0, f"{engine_name}/{theme}: .surgery-sticky-header shifted above viewport {surg_info['stickyTopOffset']}px")
            self.assertEqual(_parse_alpha(surg_info["stickyBg"]), 1.0, f"{engine_name}/{theme}: .surgery-sticky-header bg not opaque")
            self.assertEqual(_parse_alpha(surg_info["dayHdrBg"]), 1.0, f"{engine_name}/{theme}: .surgery-day-header bg not opaque: {surg_info['dayHdrBg']}")
            self.assertEqual(_parse_alpha(surg_info["dayTodayHdrBg"]), 1.0, f"{engine_name}/{theme}: .surgery-day.today .surgery-day-header bg not opaque: {surg_info['dayTodayHdrBg']}")
            self.assertTrue(surg_info["insideSticky"], f"{engine_name}/{theme}: top strip above .surgery-sticky-header hit {surg_info['gapHitTag']}")

            if screenshot_dir is not None and engine_name == "chromium":
                page.screenshot(path=str(screenshot_dir / f"bug400_surgery_{theme}.png"))

            self.assertEqual(page_errors, [], f"{engine_name}/{theme} page errors: {page_errors}")
            self.assertEqual(console_errors, [], f"{engine_name}/{theme} console errors: {console_errors}")
            browser.close()

    def test_desktop_chromium_light(self) -> None:
        self._run_desktop_checks("chromium", "light", pathlib.Path(os.environ["BUG400_SHOT_DIR"]) if os.environ.get("BUG400_SHOT_DIR") else None)

    def test_desktop_chromium_dark(self) -> None:
        self._run_desktop_checks("chromium", "dark", pathlib.Path(os.environ["BUG400_SHOT_DIR"]) if os.environ.get("BUG400_SHOT_DIR") else None)

    def test_desktop_webkit_light(self) -> None:
        self._run_desktop_checks("webkit", "light")

    def test_desktop_webkit_dark(self) -> None:
        self._run_desktop_checks("webkit", "dark")

    def test_mobile_static_headers_and_zero_overflow(self) -> None:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(viewport={"width": 390, "height": 844})
            ctx.add_init_script(
                """(() => {
                    try {
                        localStorage.setItem('ptdtt_disable_tutorials', '1');
                        localStorage.setItem('ptdtt_onboarding_done', 'true');
                        localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
                        localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                        localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed', '1');
                        localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');
                    } catch (_) {}
                })();"""
            )
            page = ctx.new_page()
            console_errors: list[str] = []
            page_errors: list[str] = []
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" and "emr.com.vn" not in m.text else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            page.goto(self.base_url, wait_until="networkidle")
            page.wait_for_selector("#main-content", timeout=15000)

            page.evaluate("() => App.navigate('schedule')")
            page.wait_for_selector(".sched-toolbar", timeout=15000)
            page.wait_for_timeout(250)
            sched_mob = page.evaluate(
                """() => ({
                    pos: getComputedStyle(document.querySelector('.sched-toolbar')).position,
                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                })"""
            )
            self.assertEqual(sched_mob["pos"], "static")
            self.assertLessEqual(sched_mob["overflow"], 1)

            page.evaluate("() => App.navigate('surgery')")
            page.wait_for_selector("#surgery-page .surgery-sticky-header", timeout=15000)
            page.wait_for_timeout(250)
            surg_mob = page.evaluate(
                """() => {
                    const el = document.querySelector('#surgery-page .surgery-sticky-header');
                    return {
                        pos: getComputedStyle(el).position,
                        padTop: getComputedStyle(el).paddingTop,
                        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    };
                }"""
            )
            self.assertEqual(surg_mob["pos"], "static")
            self.assertEqual(surg_mob["padTop"], "0px")
            self.assertLessEqual(surg_mob["overflow"], 1)
            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
            browser.close()


if __name__ == "__main__":
    unittest.main()
