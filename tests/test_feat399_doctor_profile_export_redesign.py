#!/usr/bin/env python3
"""
Verification Suite for FEAT-399:
Tái thiết kế ảnh xuất Hồ sơ phẫu thuật bác sĩ (tab Thống kê PT > Bác sĩ):
1. Mặc định `dept_total`: menu Xuất có `sstats-export-profile-btn`, KHÔNG có `sstats-export-profile-summary-btn`.
2. BS cá nhân có ca mổ chính & ảnh trong STAFF_PHOTO_IDS: menu có đủ 2 mục;
   `_buildProfileSummaryHtml` rộng 1080, cao <= 1350, tiêu đề khoa 1 dòng, ảnh chân dung data:image/png,
   khớp đúng mainCount/assistOnlyCount, Top <= 3 trục (>0), KHÔNG có svg radar và KHÔNG có chuỗi "IQR".
3. Phụ lục A4 (`_buildProfileExportHtml`): rộng 1240, cao >= 1754, có svg radar, đủ 6 hàng trục &
   đủ hàng nhóm con theo SUB_AXIS_MAP; có cột "Chênh lệch" khi đặt compareDoctorId.
4. Capture 2x thực tế (html2canvas thật, bắt canvas qua _downloadExportCanvas):
   - Tóm tắt: 2160×2700, filename bắt đầu `HoSo_BS_TomTat_`.
   - Phụ lục: rộng 2480, cao >= 3508, filename bắt đầu `HoSo_BS_PhuLuc_`.
5. D1 fallback: BS có 0 ca mổ chính và >0 ca phụ mổ → trọng tâm chuyển sang `PHỤ MỔ`.
"""

from __future__ import annotations

import base64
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

SCRATCH_DIR = pathlib.Path(
    "/Users/khuonganvu/.gemini/antigravity/brain/29ab8858-9b82-43c7-afcd-dfec96a96d5f/scratch"
)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _seed_surgeries() -> list[dict]:
    """Deterministic set of 2026 surgeries across >= 4 clinical axes for doctor 2 (and assist-only doctor 54)."""
    base = [
        # Doctor 2 main cases (10 cases across colon, rectal, proctology, hernia)
        (90001, "2026-10-02", "chuongtrinh", "noisoi", 2, 7, "Ung thư đại tràng sigma", "Phẫu thuật nội soi cắt đại tràng sigma", 150),
        (90002, "2026-10-04", "yeucau", "noisoi", 2, 8, "Ung thư đại tràng phải", "Phẫu thuật nội soi cắt đại tràng phải", 165),
        (90003, "2026-10-07", "robot", "robot", 2, 7, "Ung thư trực tràng giữa", "Phẫu thuật robot cắt trước thấp LAR TME", 240),
        (90004, "2026-10-09", "yeucau", "robot", 2, 9, "Ung thư trực tràng thấp", "Phẫu thuật robot cắt trước thấp LAR", 230),
        (90005, "2026-10-12", "chuongtrinh", "mom", 2, 8, "Trĩ hỗn hợp độ 3", "Phẫu thuật Longo cắt trĩ", 35),
        (90006, "2026-10-14", "bankhan", "mom", 2, 10, "Áp xe cạnh hậu môn", "Rạch dẫn lưu áp xe cạnh hậu môn", 25),
        (90007, "2026-10-16", "chuongtrinh", "mom", 2, 11, "Rò hậu môn phức tạp", "Phẫu thuật điều trị rò hậu môn đặt seton", 45),
        (90008, "2026-10-18", "chuongtrinh", "noisoi", 2, 12, "Thoát vị bẹn phải", "Phẫu thuật nội soi TAPP đặt lưới", 65),
        (90009, "2026-10-20", "yeucau", "noisoi", 2, 7, "Ung thư đại tràng trái", "Phẫu thuật nội soi cắt đại tràng trái", 170),
        (90010, "2026-10-22", "bankhan", "mom", 2, 8, "Tắc ruột / K đại tràng", "Mở hậu môn nhân tạo đại tràng sigma", 70),
        # Doctor 2 assist-only cases (3 cases where doctor 1 is main)
        (90011, "2026-10-05", "robot", "robot", 1, 2, "Ung thư trực tràng giữa", "Phẫu thuật robot cắt trước thấp LAR TME", 250),
        (90012, "2026-10-08", "yeucau", "noisoi", 1, 2, "Ung thư đại tràng phải", "Phẫu thuật nội soi cắt đại tràng phải", 155),
        (90013, "2026-10-15", "chuongtrinh", "mom", 1, 2, "Trĩ nội độ 4", "Phẫu thuật cắt trĩ Milligan-Morgan", 40),
        # Doctor 1 additional main cases for comparison
        (90014, "2026-10-11", "chuongtrinh", "noisoi", 1, 54, "Ung thư đại tràng sigma", "Phẫu thuật nội soi cắt đại tràng sigma", 145),
        (90015, "2026-10-19", "yeucau", "mom", 1, 54, "Sỏi túi mật", "Phẫu thuật nội soi cắt túi mật", 50),
    ]
    rows = []
    for sid, dt, stype, app, main_id, a1_id, diag, proc, dur in base:
        rows.append({
            "id": sid,
            "date": dt,
            "patientName": f"BN MAU {sid}",
            "birthYear": 1965,
            "gender": "Nam" if sid % 2 else "Nữ",
            "type": stype,
            "surgeryType": stype,
            "approach": app,
            "mainSurgeon": main_id,
            "assistSurgeon1": a1_id,
            "assistSurgeon2": None,
            "assistSurgeon3": None,
            "diagnosis": diag,
            "procedure": proc,
            "duration": dur,
            "status": "completed",
        })
    return rows


class TestFeat399DoctorProfileExportRedesign(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat399_")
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
        os.environ["JWT_SECRET"] = "feat399-profile-export-test-secret-2026"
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

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        surgeries = _seed_surgeries()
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
            "nextIds": {"staff": 200, "specialTeams": 10, "surgeries": 100000, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat399TestPass2026!")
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
            json={"username": "vkan", "password": "Feat399TestPass2026!"},
        )
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        b = r.get_json()
        return b["token"], b["user"]

    def test_summary_and_appendix_export_redesign(self) -> None:
        tok, user = self._api_login()
        ctx = self.browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        page = ctx.new_page()
        page_errors: list[str] = []
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        try:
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
            page.evaluate("() => App.navigate('surgery-stats')")
            page.wait_for_selector("#surgery-stats-page", timeout=15000)
            page.evaluate("() => { SurgeryStatsPage.setPeriod('all'); SurgeryStatsPage.setActiveTab('radar'); }")
            page.wait_for_selector(".sstats-radar-svg", timeout=8000)

            # 1. Default dept_total: appendix button present, summary button absent, exactly 1 exportProfileImage onclick
            self.assertEqual(page.locator('#surgery-stats-page [onclick*="exportProfileImage"]').count(), 1)
            page.click("#sstats-export-menu-btn")
            page.wait_for_selector("#sstats-export-menu:not([hidden])", timeout=5000)
            menu_dept = page.locator("#sstats-export-menu").inner_html()
            self.assertIn("sstats-export-profile-btn", menu_dept)
            self.assertNotIn("sstats-export-profile-summary-btn", menu_dept)
            page.keyboard.press("Escape")

            # 2. Switch to individual doctor #2 (in STAFF_PHOTO_IDS, has 10 main + 3 assist)
            page.evaluate("() => { SurgeryStatsPage.setPrimaryDoctor('2'); SurgeryStatsPage.setCompareDoctor('none'); SurgeryStatsPage.setRoleScope('main'); }")
            page.wait_for_timeout(150)

            page.click("#sstats-export-menu-btn")
            page.wait_for_selector("#sstats-export-menu:not([hidden])", timeout=5000)
            menu_doc = page.locator("#sstats-export-menu").inner_html()
            self.assertIn("sstats-export-profile-summary-btn", menu_doc)
            self.assertIn("sstats-export-profile-btn", menu_doc)
            page.keyboard.press("Escape")

            # Inspect rendered Summary DOM inside an iframe
            sum_check = page.evaluate(
                r"""async () => {
                    const surgeries = SurgeryStatsPage.getSurgeriesInRange();
                    const pMain = SurgeryStatsPage.computeSurgeonProfile('2', surgeries, 'main');
                    const pAssist = SurgeryStatsPage.computeSurgeonProfile('2', surgeries, 'assist');
                    const built = await SurgeryStatsPage._buildProfileSummaryHtml(surgeries);
                    const iframe = document.createElement('iframe');
                    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1140px;height:1800px;border:none;';
                    document.body.appendChild(iframe);
                    await new Promise(res => { iframe.onload = res; iframe.srcdoc = built.fullHtml; });
                    if (iframe.contentDocument.fonts && iframe.contentDocument.fonts.ready) {
                        await Promise.race([iframe.contentDocument.fonts.ready, new Promise(r => setTimeout(r, 2000))]);
                    }
                    await new Promise(r => setTimeout(r, 100));
                    const cap = iframe.contentDocument.getElementById('capture');
                    const titleEl = cap.querySelector('[data-export-dept-title]');
                    const titleFs = parseFloat(getComputedStyle(titleEl).fontSize);
                    const titleH = titleEl.getBoundingClientRect().height;
                    const avatarImg = cap.querySelector('img.sum-avatar-img');
                    const bigNum = cap.querySelector('.sum-num-big')?.textContent.trim();
                    const medNum = cap.querySelector('.sum-num-med')?.textContent.trim();
                    const topRows = cap.querySelectorAll('.sum-top-row').length;
                    const axesPositive = Object.values(pMain.axisCounts).filter(c => c > 0).length;
                    const hasSvg = !!cap.querySelector('svg');
                    const text = cap.innerText || '';
                    const minFont = Math.min(...Array.from(cap.querySelectorAll('*'))
                        .filter(el => el.children.length === 0 && (el.textContent || '').trim().length > 0)
                        .map(el => parseFloat(getComputedStyle(el).fontSize) || 99));
                    const out = {
                        capW: Math.round(cap.getBoundingClientRect().width),
                        scrollH: cap.scrollHeight,
                        titleH, titleFs,
                        hasAvatarPng: !!(avatarImg && avatarImg.getAttribute('src')?.startsWith('data:image/png')),
                        bigNum, medNum,
                        expectedMain: String(pMain.mainCount),
                        expectedAssist: String(pAssist.total),
                        topRows,
                        expectedTop: Math.min(3, axesPositive),
                        hasSvg,
                        hasIqr: /IQR/i.test(text),
                        minFont,
                        focusScope: built.focusScope,
                    };
                    document.body.removeChild(iframe);
                    return out;
                }"""
            )
            self.assertEqual(sum_check["capW"], 1080)
            self.assertLessEqual(sum_check["scrollH"], 1350, sum_check)
            self.assertLessEqual(sum_check["titleH"], 1.6 * sum_check["titleFs"], sum_check)
            self.assertTrue(sum_check["hasAvatarPng"], sum_check)
            self.assertEqual(sum_check["bigNum"], sum_check["expectedMain"], sum_check)
            self.assertEqual(sum_check["medNum"], sum_check["expectedAssist"], sum_check)
            self.assertEqual(sum_check["topRows"], sum_check["expectedTop"], sum_check)
            self.assertFalse(sum_check["hasSvg"], "Summary must not include radar SVG")
            self.assertFalse(sum_check["hasIqr"], "Summary must not include IQR text")
            self.assertGreaterEqual(sum_check["minFont"], 15.0, sum_check)
            self.assertEqual(sum_check["focusScope"], "main")

            # 3. Inspect Appendix A4 DOM (single and compare modes)
            apx_check = page.evaluate(
                r"""async () => {
                    const surgeries = SurgeryStatsPage.getSurgeriesInRange();
                    const expectedSubRows = Object.keys(SurgeryStatsPage.CLINICAL_AXES)
                        .reduce((acc, k) => acc + Object.keys(SurgeryStatsPage.SUB_AXIS_MAP[k] || {}).length, 0);
                    const inspect = async () => {
                        const built = SurgeryStatsPage._buildProfileExportHtml(surgeries);
                        const iframe = document.createElement('iframe');
                        iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1300px;height:2400px;border:none;';
                        document.body.appendChild(iframe);
                        await new Promise(res => { iframe.onload = res; iframe.srcdoc = built.fullHtml; });
                        await new Promise(r => setTimeout(r, 100));
                        const cap = iframe.contentDocument.getElementById('capture');
                        const titleEl = cap.querySelector('[data-export-dept-title]');
                        const titleFs = parseFloat(getComputedStyle(titleEl).fontSize);
                        const out = {
                            capW: Math.round(cap.getBoundingClientRect().width),
                            capH: Math.round(cap.getBoundingClientRect().height),
                            titleH: titleEl.getBoundingClientRect().height,
                            titleFs,
                            hasSvg: !!cap.querySelector('svg'),
                            axisRows: cap.querySelectorAll('tbody tr.apx-row-axis:not(.is-unclass)').length,
                            subRows: cap.querySelectorAll('tbody tr.apx-row-sub').length,
                            hasDeltaCol: /Chênh lệch/.test(cap.querySelector('thead')?.innerText || ''),
                            hasSignBlock: /XÁC NHẬN CỦA TRƯỞNG KHOA/.test(cap.innerText || ''),
                        };
                        document.body.removeChild(iframe);
                        return out;
                    };
                    const single = await inspect();
                    SurgeryStatsPage.setCompareDoctor('1');
                    const compare = await inspect();
                    SurgeryStatsPage.setCompareDoctor('none');
                    return { single, compare, expectedSubRows };
                }"""
            )
            self.assertEqual(apx_check["single"]["capW"], 1240)
            self.assertGreaterEqual(apx_check["single"]["capH"], 1754)
            self.assertLessEqual(apx_check["single"]["titleH"], 1.6 * apx_check["single"]["titleFs"])
            self.assertTrue(apx_check["single"]["hasSvg"])
            self.assertEqual(apx_check["single"]["axisRows"], 6)
            self.assertEqual(apx_check["single"]["subRows"], apx_check["expectedSubRows"])
            self.assertFalse(apx_check["single"]["hasDeltaCol"])
            self.assertTrue(apx_check["single"]["hasSignBlock"])
            self.assertTrue(apx_check["compare"]["hasDeltaCol"])

            # 4. Real html2canvas capture dimensions + filenames + save 2 sample PNGs
            capture_res = page.evaluate(
                r"""async () => {
                    window.__exp = [];
                    const origDl = SurgeryStatsPage._downloadExportCanvas.bind(SurgeryStatsPage);
                    SurgeryStatsPage._downloadExportCanvas = async (canvas, filename) => {
                        SurgeryStatsPage._addProfileWatermark(canvas);
                        window.__exp.push({
                            w: canvas.width,
                            h: canvas.height,
                            filename,
                            dataUrl: canvas.toDataURL('image/png'),
                        });
                    };
                    SurgeryStatsPage.setPrimaryDoctor('2');
                    SurgeryStatsPage.setCompareDoctor('none');
                    SurgeryStatsPage.setRoleScope('main');
                    await SurgeryStatsPage.exportProfileSummaryImage();
                    await SurgeryStatsPage.exportProfileImage('appendix');
                    SurgeryStatsPage._downloadExportCanvas = origDl;
                    return window.__exp;
                }"""
            )
            self.assertEqual(len(capture_res), 2)
            sum_cap, apx_cap = capture_res[0], capture_res[1]
            self.assertEqual((sum_cap["w"], sum_cap["h"]), (2160, 2700), (sum_cap["w"], sum_cap["h"]))
            self.assertTrue(sum_cap["filename"].startswith("HoSo_BS_TomTat_"), sum_cap["filename"])
            self.assertEqual(apx_cap["w"], 2480)
            self.assertGreaterEqual(apx_cap["h"], 3508)
            self.assertTrue(apx_cap["filename"].startswith("HoSo_BS_PhuLuc_"), apx_cap["filename"])

            # Save sample PNGs for visual inspection
            if os.environ.get("FEAT399_SAVE_SAMPLES", "1") == "1":
                SCRATCH_DIR.mkdir(parents=True, exist_ok=True)
                for out_name, item in (("feat399_summary_sample.png", sum_cap), ("feat399_appendix_sample.png", apx_cap)):
                    b64 = item["dataUrl"].split(",", 1)[1]
                    (SCRATCH_DIR / out_name).write_bytes(base64.b64decode(b64))

            # 5. D1 fallback: doctor #54 has 0 main cases and 2 assist cases
            d1_check = page.evaluate(
                r"""async () => {
                    SurgeryStatsPage.setPrimaryDoctor('54');
                    const surgeries = SurgeryStatsPage.getSurgeriesInRange();
                    const built = await SurgeryStatsPage._buildProfileSummaryHtml(surgeries);
                    const div = document.createElement('div');
                    div.innerHTML = built.fullHtml.replace(/^[\s\S]*<body>/, '').replace(/<\/body>[\s\S]*$/, '');
                    return {
                        focusScope: built.focusScope,
                        primaryLabel: div.querySelector('.sum-num-primary .sum-num-label')?.textContent.trim(),
                        secLabel: div.querySelector('.sum-num-secondary .sum-num-label')?.textContent.trim(),
                        secVal: div.querySelector('.sum-num-med')?.textContent.trim(),
                        hasD1Note: /Số liệu theo vai trò Phụ mổ/.test(div.textContent || ''),
                    };
                }"""
            )
            self.assertEqual(d1_check["focusScope"], "assist", d1_check)
            self.assertEqual(d1_check["primaryLabel"], "PHỤ MỔ", d1_check)
            self.assertEqual(d1_check["secLabel"], "MỔ CHÍNH", d1_check)
            self.assertEqual(d1_check["secVal"], "0", d1_check)
            self.assertTrue(d1_check["hasD1Note"], d1_check)

            self.assertEqual(page_errors, [], f"Page errors: {page_errors}")
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
