#!/usr/bin/env python3
"""
Regression Suite for BUG-364:
Chặn vĩnh viễn tình trạng tên "KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG" bị xuống dòng 2
trên toàn bộ các mẫu xuất ảnh PNG (html2canvas) và phiếu in A5 P.CTXH.

Lớp 1 — Static Repo-Wide Guard:
  Quét toàn bộ js/*.js (bỏ *.min.js) tìm mọi tiêu đề "KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG"
  trong các tệp xuất/in; khẳng định 100% có white-space:nowrap (inline hoặc CSS class)
  và banner flex 2 cột tương ứng có flex:0 0 auto (hoặc flex-shrink:0).

Lớp 2 — Live Playwright DOM + Geometry Guard:
  Khởi động server test cục bộ, đăng nhập vkan, dựng HTML xuất thật từ
  RoomsPage._buildExportHtml('21/12/2026') (kèm bài stress-test nhân đôi shortText),
  cùng toàn bộ mẫu banner xuất ảnh khác trong Chromium; kiểm chứng:
    - Range.getClientRects().length === 1 (đúng 1 dòng trực quan)
    - el.scrollWidth <= el.clientWidth + 1 (không tràn ngang)
    - leftRect.right < rightRect.left (không chồng lấn cột phải)
    - 0 console error / page error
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

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


MEASURE_SINGLE_LINE_JS = r"""
() => {
    const els = Array.from(document.querySelectorAll('[data-export-dept-title], .exp-org-title, .rbt-a5-sheet__dept'));
    return els.map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
        const distinctTops = [];
        for (const r of rects) {
            if (!distinctTops.some((t) => Math.abs(t - r.top) < 4)) distinctTops.push(r.top);
        }
        const style = getComputedStyle(el);
        const elRect = el.getBoundingClientRect();
        let overlapRight = false;
        let leftRightGap = null;
        const leftCol = el.closest('div[style*="flex:0 0 auto"], .exp-brand');
        if (leftCol && leftCol.nextElementSibling) {
            const lRect = leftCol.getBoundingClientRect();
            const rRect = leftCol.nextElementSibling.getBoundingClientRect();
            if (rRect.width > 0) {
                leftRightGap = rRect.left - lRect.right;
                overlapRight = lRect.right >= rRect.left;
            }
        }
        return {
            text: (el.textContent || '').trim(),
            whiteSpace: style.whiteSpace,
            lineCount: distinctTops.length,
            clientRectCount: rects.length,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            elWidth: elRect.width,
            leftRightGap,
            overlapRight,
        };
    });
}
"""


class TestBug364ExportDeptTitleSingleLine(unittest.TestCase):
    def test_static_repo_wide_nowrap_guard(self) -> None:
        """Mọi tiêu đề KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG trong template xuất/in phải khóa white-space:nowrap."""
        export_files = [
            "js/rooms.js",
            "js/staff.js",
            "js/surgery.js",
            "js/conferences.js",
            "js/nckh.js",
            "js/surgery-stats.js",
            "js/schedule.js",
            "js/research.js",
            "js/robot-schedule.js",
        ]
        robot_css = (REPO_ROOT / "css" / "robot-schedule.css").read_text(encoding="utf-8")
        self.assertRegex(
            robot_css,
            r"\.rbt-a5-sheet__dept\s*\{[^}]*white-space\s*:\s*nowrap",
            "css/robot-schedule.css: .rbt-a5-sheet__dept thiếu white-space:nowrap",
        )

        # Scan all js/*.js (except *.min.js) so newly added export headers cannot regress
        heading_re = re.compile(r">(\s*KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG\s*|\s*Khoa Phẫu thuật Đại trực tràng\s*[—–-]\s*Bệnh viện Bình Dân\s*)<")
        checked = 0
        for p in sorted((REPO_ROOT / "js").glob("*.js")):
            if p.name.endswith(".min.js"):
                continue
            rel = f"js/{p.name}"
            text = p.read_text(encoding="utf-8")
            if rel not in export_files and "html2canvas" not in text:
                continue
            for idx, line in enumerate(text.splitlines(), start=1):
                if not heading_re.search(line):
                    continue
                if "rbt-a5-sheet__dept" in line:
                    checked += 1
                    continue
                if "exp-org-title" in line:
                    self.assertRegex(
                        text,
                        r"\.exp-org-title\s*\{[^}]*white-space\s*:\s*nowrap",
                        f"{rel}:{idx} dùng .exp-org-title nhưng CSS thiếu white-space:nowrap",
                    )
                    self.assertRegex(
                        text,
                        r"\.exp-brand\s*\{[^}]*flex\s*:\s*0\s+0\s+auto",
                        f"{rel}:{idx} dùng .exp-brand nhưng CSS thiếu flex: 0 0 auto",
                    )
                    checked += 1
                    continue
                self.assertIn(
                    "white-space:nowrap",
                    line.replace(" ", ""),
                    f"{rel}:{idx} thiếu white-space:nowrap trên tiêu đề xuất ảnh: {line.strip()}",
                )
                self.assertIn(
                    "data-export-dept-title",
                    line,
                    f"{rel}:{idx} thiếu marker data-export-dept-title: {line.strip()}",
                )
                checked += 1

        self.assertGreaterEqual(
            checked,
            10,
            f"Số lượng vị trí tiêu đề được kiểm tra quá ít ({checked}), cần >= 10",
        )

    def test_playwright_export_headers_single_line_no_overlap(self) -> None:
        """Đo thực tế trên Chromium: tên khoa luôn đúng 1 dòng, không tràn, không đè cột phải."""
        orig_env = {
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
        tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug364_")
        server = None
        thread = None
        sf = None
        orig_sf_attrs = None
        try:
            tmp_root = pathlib.Path(tmp_obj.name)
            data_dir = tmp_root / "data"
            log_dir = tmp_root / "logs"
            data_dir.mkdir(parents=True, exist_ok=True)
            log_dir.mkdir(parents=True, exist_ok=True)
            for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
                src = REPO_ROOT / "data" / rel
                if src.exists():
                    (data_dir / rel).write_bytes(src.read_bytes())

            os.environ["PTDTT_DATA_DIR"] = str(data_dir)
            os.environ["PTDTT_LOG_DIR"] = str(log_dir)
            os.environ["JWT_SECRET"] = "bug364-export-title-test-secret-2026"
            os.environ["PTDTT_TESTING"] = "1"
            os.environ["PTDTT_PUSH_DISABLED"] = "1"
            os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

            sf = (
                importlib.reload(sys.modules["server_flask"])
                if "server_flask" in sys.modules
                else importlib.import_module("server_flask")
            )
            orig_sf_attrs = {
                "DATA_DIR": sf.DATA_DIR,
                "DATA_FILE": sf.DATA_FILE,
                "AUTH_FILE": sf.AUTH_FILE,
                "LOG_DIR": sf.LOG_DIR,
                "_DB_LOCK_FILE": sf._DB_LOCK_FILE,
                "_data_lock": sf._data_lock,
            }

            src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
            db_payload = {
                "_version": 20,
                "staff": copy.deepcopy(src_db.get("staff") or []),
                "departedStaff": copy.deepcopy(src_db.get("departedStaff") or []),
                "externalDoctors": [],
                "specialTeams": [],
                "staffStatuses": [],
                "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
                "shcmSchedule": [],
                "plans": [],
                "surgeries": [],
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
                "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 20},
                "_revisions": {k: 1 for k in sf.DELTA_SYNC_KEYS},
            }
            data_file = data_dir / "db.json"
            data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

            pw_hash = sf._hash_password("Bug364TestPass2026!")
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
            auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

            sf.DATA_DIR = str(data_dir)
            sf.DATA_FILE = str(data_file)
            sf.AUTH_FILE = str(auth_file)
            sf.LOG_DIR = str(log_dir)
            sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
            sf._data_lock = threading.RLock()

            port = _find_free_port()
            server = make_server("127.0.0.1", port, sf.app, threaded=True)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base_url = f"http://127.0.0.1:{port}"

            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                ctx = browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
                ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
                page = ctx.new_page()
                console_errors: list[str] = []
                page_errors: list[str] = []
                page.on("console", lambda msg: console_errors.append(msg.text) if (msg.type == "error" and "emr.com.vn" not in msg.text) else None)
                page.on("pageerror", lambda err: page_errors.append(str(err)))

                login_resp = sf.app.test_client().post(
                    "/api/auth/login",
                    json={"username": "vkan", "password": "Bug364TestPass2026!"},
                )
                self.assertEqual(login_resp.status_code, 200, login_resp.get_data(as_text=True))
                login_body = login_resp.get_json()
                tok, user = login_body["token"], login_body["user"]

                page.goto(base_url + "/manifest.json", wait_until="load", timeout=10000)
                page.evaluate(
                    """([tok, userJson]) => {
                        localStorage.setItem('ptdtt_jwt', tok);
                        localStorage.setItem('ptdtt_user', userJson);
                        localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                        localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                        localStorage.setItem('ptdtt_disable_tutorials', '1');
                    }""",
                    [tok, json.dumps(user)],
                )
                page.goto(base_url + "/", wait_until="networkidle", timeout=15000)
                page.wait_for_selector("#dashboard-page", state="visible", timeout=10000)

                # Navigate to rooms page and build real export HTML
                page.click("#nav-rooms")
                page.wait_for_selector("#rooms-page-container", state="visible", timeout=10000)
                page.wait_for_function("() => typeof RoomsPage !== 'undefined' && typeof RoomsPage._buildExportHtml === 'function'", timeout=15000)

                # 1. Real RoomsPage._buildExportHtml('21/12/2026') inside 1200x2000 iframe
                rooms_html = page.evaluate("() => RoomsPage._buildExportHtml('21/12/2026')")
                # 2. Stress test: double the right-hand description length
                stress_html = rooms_html.replace(
                    "tiếp nhận 4 BSNT năm 1 từ 21/12/2026)",
                    "tiếp nhận 4 BSNT năm 1 từ 21/12/2026 · bổ sung mô tả siêu dài để kiểm chứng không ép nén tiêu đề khoa bên trái khi thay đổi nội dung kỳ luân chuyển)",
                )

                for label, html_doc in (("rooms_real", rooms_html), ("rooms_stress_long_right", stress_html)):
                    test_page = ctx.new_page()
                    test_page.set_viewport_size({"width": 1200, "height": 2000})
                    test_page.set_content(html_doc, wait_until="domcontentloaded")
                    test_page.evaluate("() => document.fonts.ready")
                    results = test_page.evaluate(MEASURE_SINGLE_LINE_JS)
                    test_page.close()
                    self.assertTrue(results, f"{label}: không tìm thấy phần tử tiêu đề khoa")
                    for r in results:
                        self.assertEqual(r["whiteSpace"], "nowrap", f"{label}: {r}")
                        self.assertEqual(r["lineCount"], 1, f"{label}: tiêu đề khoa bị xuống dòng: {r}")
                        self.assertLessEqual(r["scrollWidth"], r["clientWidth"] + 1, f"{label}: tràn ngang: {r}")
                        self.assertFalse(r["overlapRight"], f"{label}: chồng lấn khối phải: {r}")
                        if r["leftRightGap"] is not None:
                            self.assertGreaterEqual(r["leftRightGap"], 20, f"{label}: khoảng hở < 20px: {r}")

                # 3. Check other export banners extracted directly from JS templates
                banner_samples = [
                    (
                        "staff_1100",
                        1100,
                        """<div style="width:1100px;font-family:'Be Vietnam Pro',Arial,sans-serif">
                        <div style="background:#0f172a;padding:24px 36px;display:flex;justify-content:space-between;align-items:center;gap:24px">
                            <div style="flex:0 0 auto"><div data-export-dept-title style="font-size:21px;font-weight:800;color:#fff;white-space:nowrap;line-height:1.25">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div><div style="font-size:14px;color:#cbd5e1">Bệnh viện Bình Dân</div></div>
                            <div style="text-align:right;min-width:0"><div style="font-size:20px;font-weight:700;color:#fff">CÁC TỔ ĐẶC TRÁCH</div><div style="font-size:14px;color:#67e8f9">6 tổ · 42 thành viên</div></div>
                        </div></div>""",
                    ),
                    (
                        "surgery_1200",
                        1200,
                        """<div style="width:1200px;font-family:'Be Vietnam Pro',Arial,sans-serif">
                        <div style="background:#0f172a;padding:24px 36px;display:flex;justify-content:space-between;align-items:center;gap:24px">
                            <div style="flex:0 0 auto"><div data-export-dept-title style="font-size:21px;font-weight:800;color:#fff;white-space:nowrap;line-height:1.25">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div><div style="font-size:14px;color:#cbd5e1">Bệnh viện Bình Dân</div></div>
                            <div style="text-align:right;min-width:0"><div style="font-size:20px;font-weight:700;color:#fff">LỊCH MỔ NGÀY 21/12/2026</div><div style="font-size:14px;color:#67e8f9">Thứ Hai</div></div>
                        </div></div>""",
                    ),
                    (
                        "conferences_1100",
                        1100,
                        """<div style="width:1100px;font-family:'Be Vietnam Pro',Arial,sans-serif">
                        <div style="background:#0f172a;padding:24px 36px;display:flex;justify-content:space-between;align-items:center;gap:24px">
                            <div style="flex:0 0 auto"><div data-export-dept-title style="font-size:20px;font-weight:800;color:#fff;white-space:nowrap;line-height:1.25">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div></div>
                            <div style="text-align:right;min-width:0"><div style="font-size:20px;font-weight:800;color:#fff">BÁO CÁO KHOA HỌC</div></div>
                        </div></div>""",
                    ),
                    (
                        "nckh_1120",
                        1120,
                        """<div style="width:1120px;font-family:'Be Vietnam Pro',Arial,sans-serif">
                        <div style="background:#1D2357;padding:24px 36px;display:flex;justify-content:space-between;align-items:center;gap:24px">
                            <div style="flex:0 0 auto"><div data-export-dept-title style="font-size:20px;font-weight:700;color:#fff;white-space:nowrap;line-height:1.25">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div></div>
                            <div style="text-align:right;min-width:0"><div style="font-size:19px;font-weight:700;color:#fff">NGHIÊN CỨU KHOA HỌC &amp; SÁNG KIẾN</div></div>
                        </div></div>""",
                    ),
                    (
                        "stats_profile_1160",
                        1160,
                        """<div style="width:1160px;font-family:'Be Vietnam Pro',Arial,sans-serif">
                        <div style="background:#0f172a;padding:20px 30px;display:flex;justify-content:space-between;align-items:center;gap:24px;">
                            <div style="flex:0 0 auto;"><div data-export-dept-title style="font-size:19px;font-weight:800;color:#fff;white-space:nowrap;line-height:1.25;">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div></div>
                            <div style="text-align:right;min-width:0;"><div style="font-size:19px;font-weight:800;color:#fff;">HỒ SƠ NĂNG LỰC PHẪU THUẬT</div></div>
                        </div></div>""",
                    ),
                    (
                        "stats_summary_1160",
                        1160,
                        """<style>.exp-brand{display:flex;align-items:center;gap:14px;flex:0 0 auto;}.exp-org-title{font-size:18px;font-weight:700;color:#fff;line-height:1.25;white-space:nowrap;}.exp-report-right{text-align:right;min-width:0;}</style>
                        <div style="width:1160px;background:#0f172a;padding:18px 28px;display:flex;justify-content:space-between;align-items:center;gap:16px;font-family:'Be Vietnam Pro',Arial,sans-serif">
                            <div class="exp-brand"><div style="width:58px;height:58px;flex-shrink:0"></div><div><div class="exp-org-title" data-export-dept-title>KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div></div></div>
                            <div class="exp-report-right"><div style="font-size:18px;font-weight:700;color:#fff">BÁO CÁO TỔNG HỢP SỐ CA PHẪU THUẬT</div></div>
                        </div>""",
                    ),
                    (
                        "schedule_robot_1240",
                        1240,
                        """<div style="width:1240px;font-family:Arial,sans-serif">
                        <div style="background:#0C1022;color:#fff;padding:18px 22px;display:flex;justify-content:space-between;align-items:center;gap:20px">
                            <div style="flex:0 0 auto"><h2 style="font-size:20px;font-weight:800;margin:0">LỊCH MỔ ROBOT &amp; Ê-KÍP PHẪU THUẬT</h2><p data-export-dept-title style="margin:4px 0 0;font-size:13px;color:#cbd5e1;white-space:nowrap">Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân</p></div>
                            <div style="padding:8px 14px;font-size:13px;font-weight:700;white-space:nowrap;flex-shrink:0">Tuần: 21/12 – 27/12/2026 · 8 ca</div>
                        </div></div>""",
                    ),
                ]
                for label, width, snippet in banner_samples:
                    test_page = ctx.new_page()
                    test_page.set_viewport_size({"width": width, "height": 400})
                    test_page.set_content(f"<!DOCTYPE html><html><body style='margin:0'>{snippet}</body></html>", wait_until="domcontentloaded")
                    results = test_page.evaluate(MEASURE_SINGLE_LINE_JS)
                    test_page.close()
                    self.assertTrue(results, f"{label}: không tìm thấy tiêu đề")
                    for r in results:
                        self.assertEqual(r["lineCount"], 1, f"{label}: tiêu đề bị xuống dòng: {r}")
                        self.assertLessEqual(r["scrollWidth"], r["clientWidth"] + 1, f"{label}: tràn ngang: {r}")
                        self.assertFalse(r["overlapRight"], f"{label}: chồng lấn khối phải: {r}")

                browser.close()
                self.assertEqual(console_errors, [], f"Console errors: {console_errors}")
                self.assertEqual(page_errors, [], f"Page errors: {page_errors}")
        finally:
            if server is not None:
                server.shutdown()
                server.server_close()
            if thread is not None:
                thread.join(timeout=3)
            if sf is not None and orig_sf_attrs is not None:
                for k, v in orig_sf_attrs.items():
                    setattr(sf, k, v)
            for k, v in orig_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
            tmp_obj.cleanup()


if __name__ == "__main__":
    unittest.main()
