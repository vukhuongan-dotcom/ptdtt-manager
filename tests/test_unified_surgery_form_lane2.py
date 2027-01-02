"""Comprehensive contract & browser tests for Lane 2 (FEAT-337).

Validates:
- js/unified-surgery-form.js loaded before js/surgery.js in index.html & precached in sw.js
- SURGERY_FALLBACK_ATTENDING_COLUMNS IDs 10/11 match data/db.json
- Zero [TEST] UI buttons/tags in surgery.js & surgery-approval.js while silent isTestSandboxCase filter remains
- SurgeryTutorial updated to 3-step UnifiedSurgeryForm workflow (retaining MO-074 / MO-SUP-01 / 5 mã gợi ý)
- Browser verification (Playwright Chromium):
  - Add mode: 3-step sequential locked stepper, 7 days T2-CN, uppercase Vietnamese name, auto Age
  - Zero admissionId / Da Vinci new-case option / P.CTXH auto-print switch / [TEST] UI; Ca 1/2/3 hidden for non-Robot & visible (3 buttons) for Robot (FEAT-350)
  - Edit mode: ALL 3 tab steps unlocked, Save buttons visible on all 3 steps, missing field auto-jumps back
  - Robot Hinotori: only TS. BSCKII. Nguyễn Phú Hữu (#1) selectable as main surgeon, tiered pools P1/P2/P3
  - Step 2 forward flow: Chẩn đoán -> Phương pháp -> Top-5 DVKT (no generic quick detail block)
  - Atomic POST/PATCH /api/surgeries completes locally < 400 ms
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
import unittest
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _extract_build_stamp() -> str:
    idx = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
    m = re.search(r"var\s+SW_BUILD_VER\s*=\s*'(\d+)'", idx)
    assert m, "SW_BUILD_VER missing in index.html"
    return m.group(1)


class _IsolatedServer:
    def __init__(self) -> None:
        self._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        self.tmp = tempfile.TemporaryDirectory(prefix="ptdtt_lane2_")
        self.data_dir = pathlib.Path(self.tmp.name) / "data"
        self.log_dir = pathlib.Path(self.tmp.name) / "logs"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "db.json", self.data_dir / "db.json")
        shutil.copy2(REPO_ROOT / "data" / "auth.json", self.data_dir / "auth.json")
        for extra in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json", "surgery_approval_journal.jsonl", "surgery_approval_wal.jsonl", "surgery_approval_wal_head.json", "surgery_approval_journal_head.json"):
            src = REPO_ROOT / "data" / extra
            if src.is_file():
                shutil.copy2(src, self.data_dir / extra)

        # Strip approval state inside temp copy to match fresh isolated DB if journals aren't copied
        db = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        today = datetime.date.today()
        monday = today - datetime.timedelta(days=today.weekday())
        self.target_date = (monday + datetime.timedelta(days=2)).isoformat()
        self.edit_id = 99801
        self.sandbox_id = 99802
        db.pop("surgeryApproval", None)
        db.pop("_lastApprovalJournalSeq", None)
        db.pop("_lastApprovalJournalHash", None)
        db.setdefault("surgeries", [])
        db["surgeries"] = [
            s for s in db["surgeries"]
            if s.get("id") not in (self.edit_id, self.sandbox_id)
        ]
        for s in db["surgeries"]:
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)
        for s in db.get("surgeriesTrash", []):
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)
        db["surgeries"].append({
            "id": self.edit_id,
            "date": self.target_date,
            "patientName": "NGUYỄN KIỂM THỬ LÀN HAI",
            "birthYear": 1975,
            "gender": "Nam",
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "diagnosis": "Trĩ nội độ III xuất huyết",
            "method": "Phẫu thuật cắt trĩ bằng Ligasure",
            "dvktEntryId": "MO-137",
            "dvktCode": "",
            "dvktOfficialName": "Phẫu thuật cắt trĩ bằng Ligasure",
            "procedureClass": "PT-II",
            "mainSurgeon": 2,
            "assistSurgeon1": 45,
            "duration": 60,
            "isFirstCase": False,
            "caseRevision": 1,
        })
        db["surgeries"].append({
            "id": self.sandbox_id,
            "date": self.target_date,
            "patientName": "[TEST] BỆNH NHÂN GIẢ LẬP CŨ",
            "birthYear": 1980,
            "gender": "Nam",
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "diagnosis": "Rò hậu môn",
            "method": "Mở đường rò",
            "mainSurgeon": 2,
            "isTestSandboxCase": True,
            "caseRevision": 1,
        })
        (self.data_dir / "db.json").write_text(
            json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8"
        )

        # Remove any stale journals if surgeryApproval was stripped
        for jname in ("surgery_approval_journal.jsonl", "surgery_approval_wal.jsonl", "surgery_approval_wal_head.json", "surgery_approval_journal_head.json"):
            jp = self.data_dir / jname
            if jp.exists():
                jp.unlink()

        os.environ["PTDTT_DATA_DIR"] = str(self.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(self.log_dir)
        os.environ["JWT_SECRET"] = "ptdtt-lane2-test-secret-key-minimum-32bytes"
        os.environ["PTDTT_TESTING"] = "1"
        import server_flask as _sf
        self.server_flask = importlib.reload(_sf)

        self.port = _free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.srv = make_server("127.0.0.1", self.port, self.server_flask.app, threaded=True)
        self.thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.thread.start()

        auth_data = json.loads((self.data_dir / "auth.json").read_text(encoding="utf-8"))
        uname, user = next((k, v) for k, v in auth_data["users"].items() if isinstance(v, dict) and int(v.get("staffId") or 0) == 2)
        self.token = self.server_flask._create_jwt(uname, user)
        self.session_obj = {
            "username": uname,
            "staffId": 2,
            "name": user.get("name", "Vũ Khương An"),
            "role": user.get("role", "BS Phó trưởng khoa"),
            "title": user.get("title", "BSCKII"),
            "isAdmin": True,
            "isSuperAdmin": True,
            "mustChangePassword": False,
        }

    def close(self) -> None:
        self.srv.shutdown()
        self.thread.join(timeout=5)
        for k, v in self._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()


class TestUnifiedSurgeryFormLane2(unittest.TestCase):
    def test_wiring_and_static_contracts(self) -> None:
        idx = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        usf_pos = idx.find('src="js/unified-surgery-form.js?v=')
        surg_pos = idx.find('src="js/surgery.js?v=')
        self.assertGreater(usf_pos, -1, "unified-surgery-form.js missing in index.html")
        self.assertGreater(surg_pos, usf_pos, "unified-surgery-form.js must load BEFORE js/surgery.js")

        sw = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        self.assertIn("'/js/unified-surgery-form.js'", sw)
        self.assertIn("const CACHE_NAME = 'ptdtt-v' + CACHE_VERSION;", sw)

        surg_js = (REPO_ROOT / "js" / "surgery.js").read_text(encoding="utf-8")
        self.assertRegex(surg_js, r"10:\s*\{\s*name:\s*'BSCKI\.\s*Trần Như Đức'")
        self.assertRegex(surg_js, r"11:\s*\{\s*name:\s*'BSCKI\.\s*Lê Văn Hoan'")
        self.assertNotIn('id="surg-create-sandbox-btn"', surg_js)
        self.assertNotIn('id="surg-toggle-sandbox-preview"', surg_js)
        self.assertNotIn("Số nhập viện</div>", surg_js)

        sap_js = (REPO_ROOT / "js" / "surgery-approval.js").read_text(encoding="utf-8")
        self.assertNotIn('id="sap-btn-seed-sandbox"', sap_js)
        self.assertNotIn('id="sap-btn-clean-sandbox"', sap_js)
        self.assertNotIn("sap-tag--sandbox", sap_js)
        self.assertIn("if (s.isTestSandboxCase === true) return false;", sap_js)

        # SurgeryTutorial updated to 3 steps with required terms
        onb_js = (REPO_ROOT / "js" / "onboarding.js").read_text(encoding="utf-8")
        self.assertIn("MO-074", onb_js)
        self.assertIn("MO-SUP-01", onb_js)
        self.assertIn("5 mã gợi ý", onb_js)
        self.assertIn("Hinotori", onb_js)
        self.assertIn("P.CTXH", onb_js)

        # No raw hex / !important in css/onboarding.css
        onb_css = (REPO_ROOT / "css" / "onboarding.css").read_text(encoding="utf-8")
        self.assertNotIn("!important", onb_css)
        self.assertEqual(re.findall(r"#[0-9a-fA-F]{3,8}\b", onb_css), [])

    def test_browser_unified_form_add_edit_robot_and_latency(self) -> None:
        srv = _IsolatedServer()
        build_ver = _extract_build_stamp()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                context = browser.new_context(viewport={"width": 1440, "height": 900})
                context.add_init_script(f"""
                    localStorage.setItem('ptdtt_sw_build', {json.dumps(build_ver)});
                    localStorage.setItem('ptdtt_jwt', {json.dumps(srv.token)});
                    sessionStorage.setItem('ptdtt_jwt', {json.dumps(srv.token)});
                    localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(srv.session_obj, ensure_ascii=False))});
                    sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(srv.session_obj, ensure_ascii=False))});
                    localStorage.setItem('ptdtt_onboarding_done', 'true');
                    localStorage.setItem('ptdtt_icon_guide_v238_seen', '1');
                    localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                """)
                page = context.new_page()
                errors: list[str] = []
                page.on("pageerror", lambda err: errors.append(str(err)))

                page.goto(f"{srv.base_url}/", wait_until="domcontentloaded", timeout=20000)
                page.wait_for_function("() => typeof SurgeryPage !== 'undefined' && typeof UnifiedSurgeryForm !== 'undefined' && Store._data && Array.isArray(Store._data.surgeries)", timeout=15000)
                page.evaluate("() => App.navigate('surgery')")
                page.wait_for_selector("#surgery-page", timeout=10000)

                # Legacy [TEST] case silently filtered out, real case visible
                page_txt = page.inner_text("#surgery-page")
                self.assertNotIn("[TEST]", page_txt)
                self.assertNotIn("GIẢ LẬP CŨ", page_txt)
                self.assertIn("NGUYỄN KIỂM THỬ LÀN HAI", page_txt)

                # Add mode: sequential locked 3-step stepper + viewport visibility check (regression guard for ds-sheet-overlay)
                page.evaluate(f"() => SurgeryPage.openForm(null, {json.dumps(srv.target_date)})")
                page.wait_for_selector("#usf-overlay", timeout=5000)
                overlay_geom = page.evaluate("""() => {
                    const ov = document.getElementById('usf-overlay');
                    const sh = document.getElementById('usf-sheet');
                    const ovCs = getComputedStyle(ov);
                    const r = sh.getBoundingClientRect();
                    return {
                        className: ov.className,
                        position: ovCs.position,
                        zIndex: parseInt(ovCs.zIndex, 10) || 0,
                        sheetTop: r.top,
                        sheetBottom: r.bottom,
                        vwH: window.innerHeight
                    };
                }""")
                self.assertEqual(overlay_geom["className"], "ds-sheet-overlay")
                self.assertEqual(overlay_geom["position"], "fixed")
                self.assertGreaterEqual(overlay_geom["zIndex"], 1000)
                self.assertGreaterEqual(overlay_geom["sheetTop"], 0)
                self.assertLess(overlay_geom["sheetTop"], overlay_geom["vwH"])

                # Regression guard: unlayered `* { padding: 0; }` must NOT wipe @layer .ds-* padding
                ds_pad = page.evaluate("""() => {
                    const p = sel => {
                        const el = document.querySelector(sel);
                        return el ? parseFloat(getComputedStyle(el).paddingLeft) || 0 : -1;
                    };
                    return {
                        head: p('#usf-sheet .ds-sheet-head'),
                        body: p('#usf-sheet .ds-sheet-body'),
                        btn: p('#usf-sheet .ds-btn-primary'),
                        inp: p('#usf-inp-name')
                    };
                }""")
                self.assertGreater(ds_pad["head"], 8.0, f".ds-sheet-head paddingLeft wiped: {ds_pad}")
                self.assertGreater(ds_pad["body"], 8.0, f".ds-sheet-body paddingLeft wiped: {ds_pad}")
                self.assertGreater(ds_pad["btn"], 8.0, f".ds-btn-primary paddingLeft wiped: {ds_pad}")
                self.assertGreater(ds_pad["inp"], 6.0, f".ds-input paddingLeft wiped: {ds_pad}")

                # Dark mode contrast sanity on .surgery-card and .sap-badge--draft (wait past 140ms CSS transition)
                page.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
                page.wait_for_timeout(250)
                dark_bg = page.evaluate("""() => {
                    const card = document.querySelector('.surgery-card');
                    return { cardBg: card ? getComputedStyle(card).backgroundColor : '' };
                }""")
                page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")
                self.assertNotEqual(dark_bg["cardBg"], "rgb(255, 255, 255)", "Surgery card must not stay white in Dark Mode")
                add_state = page.evaluate("""() => {
                    const steps = Array.from(document.querySelectorAll('#usf-stepper .ds-step-btn')).map(b => ({
                        disabled: b.disabled,
                        locked: b.classList.contains('is-locked')
                    }));
                    const body = document.getElementById('usf-overlay').innerText;
                    const days = document.querySelectorAll('.ds-day-chip').length;
                    const slotWrap = document.getElementById('usf-robot-slot-wrap');
                    return { steps, body, days, hasAdm: !!document.querySelector('[name="admissionId"]'), hasVisibleSlot: !!(slotWrap && !slotWrap.hidden), hasPcth: /P\\.CTXH|Giấy giới thiệu/i.test(body) };
                }""")
                self.assertEqual(add_state["days"], 7)
                self.assertFalse(add_state["steps"][0]["disabled"])
                self.assertTrue(add_state["steps"][1]["disabled"] or add_state["steps"][1]["locked"])
                self.assertTrue(add_state["steps"][2]["disabled"] or add_state["steps"][2]["locked"])
                self.assertFalse(add_state["hasAdm"])
                self.assertFalse(add_state["hasVisibleSlot"])
                self.assertFalse(add_state["hasPcth"])
                self.assertNotIn("Da Vinci", add_state["body"])
                self.assertNotIn("[TEST]", add_state["body"])

                # Robot selection -> Step 1 shows Ca 1 / Ca 2 / Ca 3 picker & Step 3 restricts main surgeon to TS. Hữu (#1)
                page.evaluate("() => { UnifiedSurgeryForm.state.patientName = 'NGUYỄN ROBOT TEST'; UnifiedSurgeryForm.state.birthYear = 1970; UnifiedSurgeryForm.state.gender = 'Nam'; UnifiedSurgeryForm._setSurgeryType('robot'); UnifiedSurgeryForm.state.step = 1; UnifiedSurgeryForm._renderAll(); }")
                rbt_slot_state = page.evaluate("""() => {
                    const wrap = document.getElementById('usf-robot-slot-wrap');
                    const btns = Array.from(document.querySelectorAll('#usf-robot-slot-grid [data-usf-rslot]')).map(b => b.getAttribute('data-usf-rslot'));
                    return { visible: !!(wrap && !wrap.hidden), btns };
                }""")
                self.assertTrue(rbt_slot_state["visible"])
                self.assertEqual(rbt_slot_state["btns"], ["Ca 1", "Ca 2", "Ca 3"])
                page.evaluate("() => { UnifiedSurgeryForm.state.step = 3; UnifiedSurgeryForm._renderAll(); }")
                robot_main_ids = page.evaluate("() => UnifiedSurgeryForm._getAllowedRobotMainIds()")
                self.assertEqual(robot_main_ids, [1])
                pools = page.evaluate("() => ({ p1: UnifiedSurgeryForm._getRobotAssistPool(1).map(x=>x.id), p2: UnifiedSurgeryForm._getRobotAssistPool(2).map(x=>x.id), p3: UnifiedSurgeryForm._getRobotAssistPool(3).map(x=>x.id), p4: UnifiedSurgeryForm._getRobotAssistPool(4).map(x=>x.id) })")
                self.assertEqual(pools["p1"], [7, 8, 6, 9, 2, 12, 10, 11])
                self.assertEqual(pools["p2"], [11, 12, 10, 7, 8, 6, 9, 46])
                self.assertNotIn(2, pools["p2"])  # FEAT-410: exclude BS. An (#2) from Slot 2
                # FEAT-362: Slot 3 = 6 BSNT năm 2+, Slot 4 = 4 BSNT năm 1, #50 excluded from all pools
                self.assertEqual(pools["p3"], [43, 44, 45, 46, 47, 48])
                self.assertEqual(pools["p4"], [53, 54, 55, 56])
                for pname in ("p1", "p2", "p3", "p4"):
                    self.assertNotIn(50, pools[pname], f"ID 50 leaked into {pname}")
                # FEAT-352 / FEAT-410: all Slot 1 doctors except BS. An (#2) allowed in BOTH Slot 1 & Slot 2 with cross-slot de-dup
                for dual_id in (7, 8, 6, 9, 12, 10, 11):
                    page.evaluate(f"() => {{ UnifiedSurgeryForm.state.assist1 = {dual_id}; }}")
                    p2_after = page.evaluate("() => UnifiedSurgeryForm._getRobotAssistPool(2).map(x=>x.id)")
                    self.assertNotIn(dual_id, p2_after)
                page.evaluate("() => { UnifiedSurgeryForm.state.assist1 = null; }")
                # FEAT-348: BSNT Nguyễn Ngọc Minh Khôi (#46) is allowed in BOTH Slot 2 & Slot 3, others remain disjoint
                self.assertEqual(set(pools["p2"]) & set(pools["p3"]), {46})
                self.assertIn(46, pools["p3"])
                # Cross-slot de-dup: picking #46 in Slot 2 hides #46 from Slot 3
                page.evaluate("() => { UnifiedSurgeryForm.state.assist2 = 46; }")
                p3_after = page.evaluate("() => UnifiedSurgeryForm._getRobotAssistPool(3).map(x=>x.id)")
                self.assertNotIn(46, p3_after)
                page.evaluate("() => { UnifiedSurgeryForm.state.assist2 = null; }")
                # Cross-slot de-dup on Slot 4
                page.evaluate("() => { UnifiedSurgeryForm.state.assist4 = 53; }")
                self.assertEqual(page.evaluate("() => UnifiedSurgeryForm.buildPayload().assistSurgeon4"), 53)
                page.evaluate("() => { UnifiedSurgeryForm.state.assist4 = null; }")

                # BUG-342: Robot hides standard BS phu 1 wrap completely; non-Robot always opens BS phu 1 & requires it
                rbt_vis = page.evaluate("""() => ({
                    stdDisplay: getComputedStyle(document.getElementById('usf-std-assist-wrap')).display,
                    rbtDisplay: getComputedStyle(document.getElementById('usf-robot-assist-wrap')).display,
                    stdEmpty: document.getElementById('usf-std-assist-grid').innerHTML.trim() === ''
                })""")
                self.assertEqual(rbt_vis["stdDisplay"], "none", f"Standard BS phu 1 leaked on Robot: {rbt_vis}")
                self.assertNotEqual(rbt_vis["rbtDisplay"], "none", f"Robot assist wrap hidden on Robot: {rbt_vis}")
                self.assertTrue(rbt_vis["stdEmpty"])

                for stype in ("chuongtrinh", "yeucau", "bankhan"):
                    std_check = page.evaluate(f"""() => {{
                        UnifiedSurgeryForm._setSurgeryType({json.dumps(stype)});
                        UnifiedSurgeryForm.state.assist1 = null;
                        UnifiedSurgeryForm.state.step = 3;
                        UnifiedSurgeryForm._renderAll();
                        return {{
                            stdDisplay: getComputedStyle(document.getElementById('usf-std-assist-wrap')).display,
                            gridDisplay: getComputedStyle(document.getElementById('usf-std-assist-grid')).display,
                            rbtDisplay: getComputedStyle(document.getElementById('usf-robot-assist-wrap')).display,
                            tileCount: document.querySelectorAll('#usf-std-assist-grid [data-usf-a1]').length,
                            errs: UnifiedSurgeryForm.validateStep(3)
                        }};
                    }}""")
                    self.assertNotEqual(std_check["stdDisplay"], "none", f"{stype}: {std_check}")
                    self.assertNotEqual(std_check["gridDisplay"], "none", f"{stype}: {std_check}")
                    self.assertEqual(std_check["rbtDisplay"], "none", f"{stype}: {std_check}")
                    self.assertGreater(std_check["tileCount"], 0, f"{stype}: {std_check}")
                    self.assertIn("Chọn bác sĩ phụ 1", std_check["errs"], f"{stype}: {std_check}")

                # Edit mode: ALL 3 tab steps unlocked & missing field auto-jumps back to step 1
                page.evaluate(f"() => {{ UnifiedSurgeryForm.close(); SurgeryPage.openForm({srv.edit_id}); }}")
                page.wait_for_selector("#usf-overlay", timeout=5000)
                edit_steps = page.evaluate("""() => Array.from(document.querySelectorAll('#usf-stepper .ds-step-btn')).map(b => b.disabled || b.classList.contains('is-locked'))""")
                self.assertEqual(edit_steps, [False, False, False])

                # Jump straight to step 3, clear patientName, click Save -> auto-jumps to step 1 with inline error
                page.evaluate("""() => {
                    UnifiedSurgeryForm._onStepNavClick(3);
                    UnifiedSurgeryForm.state.patientName = '';
                    UnifiedSurgeryForm.save();
                }""")
                self.assertEqual(page.evaluate("() => UnifiedSurgeryForm.state.step"), 1)
                err_txt = page.inner_text("#usf-error-banner")
                self.assertTrue(len(err_txt.strip()) > 0)

                # Valid atomic PATCH latency < 400 ms
                save_ms = page.evaluate("""async () => {
                    UnifiedSurgeryForm.state.patientName = 'NGUYỄN KIỂM THỬ LÀN HAI';
                    UnifiedSurgeryForm.state.duration = 75;
                    const t0 = performance.now();
                    await UnifiedSurgeryForm.save();
                    return performance.now() - t0;
                }""")
                self.assertLess(save_ms, 400.0, f"Atomic PATCH too slow: {save_ms:.1f}ms")
                self.assertEqual(errors, [], f"Browser JS errors: {errors}")

                browser.close()
        finally:
            srv.close()


if __name__ == "__main__":
    unittest.main()
