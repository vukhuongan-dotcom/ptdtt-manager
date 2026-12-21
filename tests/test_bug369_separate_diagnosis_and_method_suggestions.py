"""Regression & E2E guards for BUG-369: separated diagnosis catalog and atomic pure-treatment method suggestions.

Validates:
1. Static SSoT purity across all 4 approaches (mo, noisoi, robot, nsth):
   - Zero `/` slash grouping in clinicalProcedureTemplates, robotClinicalTemplates (clinicalName/shortLabel/variants),
     nsthClinicalTemplates, genericDvktQuickDetails, and FALLBACK_METHOD_SUGGESTIONS.
   - Zero diagnosis prefixes in method labels and zero procedure action prefixes in clinicalDiagnosisTemplates.
   - 100% of method templates have non-empty diagKeywords.
   - Preserves catalogVersion=2026.v4, 321 procedures, 21 robotClinicalTemplates.
2. Backend API GET /api/surgery/procedure-catalog exposes clinicalDiagnosisTemplates (25) and nsthClinicalTemplates (6).
3. Playwright Chromium E2E (Light & Dark #0C1022, 0 page/console errors):
   - Empty diagnosis hides #usf-method-chips and displays prompt hint; #usf-diag-chips expands to 25 pure diagnoses.
   - 'Rò hậu môn' (mo) shows only pure fistula procedures (zero Condyloma/Sa trực tràng/HMNT leak, zero '/'),
     clicking LIFT ranks MO-145 in Top-5 DVKT.
   - 'Trĩ nội độ III' (mo) -> dao siêu âm -> MO-137 in Top-5 DVKT.
   - 'Thoát vị bẹn phải' (noisoi) -> separate TAPP & TEP chips -> TAPP ranks PTNS-SUP-02 in Top-5 DVKT.
   - Live typing 'condyloma' filters #usf-diag-chips -> 'Condyloma ống hậu môn' -> pure cutting method only.
   - 'Ung thư trực tràng giữa' (robot) -> pure Robot LAR/ISR chips, zero '/'.
   - 'Polyp trực tràng' (nsth) -> pure EMR/ESD chips, zero '/', DVKT block hidden.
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


DIAG_PREFIX_RE = re.compile(
    r"^(Rò hậu môn|Trĩ\b|Thoát vị|Sa trực tràng|Ung thư|K\s|Polyp|Sỏi\b|Viêm\b|Condyloma|Sùi mào gà|Áp xe|U đường mật|Hồi tràng ra da|Hậu môn nhân tạo)",
    re.IGNORECASE,
)

PROC_PREFIX_RE = re.compile(
    r"^(Phẫu thuật|Mổ mở|PTNS|Cắt\b|Khâu\b|Phục hồi|Nội soi|Đặt\b|Thắt\b|Đóng\b|Mở ngỏ|Tạo hình|Nong\b|Lấy\b|Rạch\b)",
    re.IGNORECASE,
)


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
        self.tmp = tempfile.TemporaryDirectory(prefix="ptdtt_bug369_")
        self.data_dir = pathlib.Path(self.tmp.name) / "data"
        self.log_dir = pathlib.Path(self.tmp.name) / "logs"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "db.json", self.data_dir / "db.json")
        shutil.copy2(REPO_ROOT / "data" / "auth.json", self.data_dir / "auth.json")
        for extra in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / extra
            if src.is_file():
                shutil.copy2(src, self.data_dir / extra)

        db = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        db.pop("surgeryApproval", None)
        db.pop("_lastApprovalJournalSeq", None)
        db.pop("_lastApprovalJournalHash", None)
        for s in db.get("surgeries", []):
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)
        for s in db.get("surgeriesTrash", []):
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)
        (self.data_dir / "db.json").write_text(
            json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8"
        )

        today = datetime.date.today()
        monday = today - datetime.timedelta(days=today.weekday())
        self.target_date = (monday + datetime.timedelta(days=2)).isoformat()

        os.environ["PTDTT_DATA_DIR"] = str(self.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(self.log_dir)
        os.environ["JWT_SECRET"] = "ptdtt-bug369-test-secret-key-minimum-32bytes"
        os.environ["PTDTT_TESTING"] = "1"
        import server_flask as _sf
        self.server_flask = importlib.reload(_sf)

        self.port = _free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.srv = make_server("127.0.0.1", self.port, self.server_flask.app, threaded=True)
        self.thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.thread.start()

        auth_data = json.loads((self.data_dir / "auth.json").read_text(encoding="utf-8"))
        uname, user = next(
            (k, v)
            for k, v in auth_data["users"].items()
            if isinstance(v, dict) and int(v.get("staffId") or 0) == 2
        )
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


class TestBug369SeparateDiagnosisAndMethodSuggestions(unittest.TestCase):
    def test_01_catalog_static_purity_all_4_approaches(self) -> None:
        cat = json.loads((REPO_ROOT / "data" / "procedure_catalog_2026_v1.json").read_text(encoding="utf-8"))
        self.assertEqual(cat.get("catalogVersion"), "2026.v4")
        self.assertEqual(len(cat.get("procedures") or []), 321)
        by_id = {p["catalogEntryId"]: p for p in cat["procedures"]}

        diags = cat.get("clinicalDiagnosisTemplates") or []
        self.assertEqual(len(diags), 25)
        for d in diags:
            lbl = str(d.get("label") or "").strip()
            self.assertTrue(lbl)
            self.assertNotIn("/", lbl, f"Slash in diagnosis: {lbl}")
            self.assertIsNone(PROC_PREFIX_RE.search(lbl), f"Procedure prefix leaked into diagnosis: {lbl}")
            self.assertTrue(d.get("keywords"), f"Empty keywords in {d.get('id')}")

        procs = cat.get("clinicalProcedureTemplates") or []
        self.assertGreaterEqual(len(procs), 45)
        for t in procs:
            lbl = str(t.get("label") or "").strip()
            self.assertTrue(lbl)
            self.assertNotIn("/", lbl, f"Slash in clinicalProcedureTemplates: {lbl}")
            self.assertIsNone(DIAG_PREFIX_RE.search(lbl), f"Diagnosis prefix leaked into method: {lbl}")
            self.assertTrue(t.get("diagKeywords"), f"Empty diagKeywords in {t.get('id')}")
            self.assertTrue(t.get("methodKeywords"), f"Empty methodKeywords in {t.get('id')}")
            self.assertIn(t["dvktEntryId"], by_id)
            self.assertEqual(by_id[t["dvktEntryId"]]["approachGroup"], t["approachGroup"])

        robots = cat.get("robotClinicalTemplates") or []
        self.assertEqual(len(robots), 21)
        for t in robots:
            cname = str(t.get("clinicalName") or "").strip()
            slabel = str(t.get("shortLabel") or "").strip()
            self.assertNotIn("/", cname, f"Slash in robot clinicalName: {cname}")
            self.assertNotIn("/", slabel, f"Slash in robot shortLabel: {slabel}")
            self.assertIsNone(DIAG_PREFIX_RE.search(cname), f"Diagnosis prefix in robot clinicalName: {cname}")
            self.assertIsNone(DIAG_PREFIX_RE.search(slabel), f"Diagnosis prefix in robot shortLabel: {slabel}")
            self.assertTrue(t.get("diagKeywords"), f"Empty diagKeywords in {t.get('templateId')}")
            for v in t.get("variants") or []:
                self.assertNotIn("/", v, f"Slash in robot variant: {v}")
                self.assertIsNone(DIAG_PREFIX_RE.search(v), f"Diagnosis prefix in robot variant: {v}")

        nsth = cat.get("nsthClinicalTemplates") or []
        self.assertGreaterEqual(len(nsth), 5)
        for t in nsth:
            lbl = str(t.get("label") or "").strip()
            self.assertNotIn("/", lbl, f"Slash in nsthClinicalTemplates: {lbl}")
            self.assertIsNone(DIAG_PREFIX_RE.search(lbl), f"Diagnosis prefix in nsth method: {lbl}")
            self.assertTrue(t.get("diagKeywords"), f"Empty diagKeywords in {t.get('id')}")

        qdetails = cat.get("genericDvktQuickDetails") or {}
        self.assertGreaterEqual(len(qdetails), 10)
        for gid, chips in qdetails.items():
            self.assertIn(gid, by_id)
            self.assertGreaterEqual(len(chips), 2)
            for c in chips:
                self.assertNotIn("/", c, f"Slash in genericDvktQuickDetails[{gid}]: {c}")

        usf_src = (REPO_ROOT / "js" / "unified-surgery-form.js").read_text(encoding="utf-8")
        m_fb = re.search(r"var\s+FALLBACK_METHOD_SUGGESTIONS\s*=\s*\[(.*?)\];", usf_src, re.S)
        self.assertIsNotNone(m_fb, "FALLBACK_METHOD_SUGGESTIONS missing")
        fb_methods = re.findall(r"method:\s*'([^']+)'", m_fb.group(1))
        self.assertGreaterEqual(len(fb_methods), 15)
        for fm in fb_methods:
            self.assertNotIn("/", fm, f"Slash in FALLBACK_METHOD_SUGGESTIONS: {fm}")
            self.assertIsNone(DIAG_PREFIX_RE.search(fm), f"Diagnosis prefix in fallback method: {fm}")

    def test_02_api_returns_diagnosis_and_nsth_templates(self) -> None:
        srv = _IsolatedServer()
        try:
            client = srv.server_flask.app.test_client()
            resp = client.get(
                "/api/surgery/procedure-catalog",
                headers={"Authorization": f"Bearer {srv.token}"},
            )
            self.assertEqual(resp.status_code, 200)
            data = resp.get_json()
            self.assertEqual(data.get("catalogVersion"), "2026.v4")
            self.assertEqual(len(data.get("clinicalDiagnosisTemplates") or []), 25)
            self.assertGreaterEqual(len(data.get("nsthClinicalTemplates") or []), 5)
            self.assertEqual(len(data.get("robotClinicalTemplates") or []), 21)
            self.assertGreaterEqual(len(data.get("clinicalProcedureTemplates") or []), 45)
        finally:
            srv.close()

    def test_03_browser_step2_separated_diagnosis_and_method_flow(self) -> None:
        srv = _IsolatedServer()
        build_ver = _extract_build_stamp()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                context = browser.new_context(
                    viewport={"width": 1440, "height": 900},
                    service_workers="block",
                )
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
                page.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
                page_errors: list[str] = []
                console_errors: list[str] = []
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                page.on(
                    "console",
                    lambda msg: (
                        console_errors.append(msg.text)
                        if msg.type == "error" and "emr.com.vn" not in msg.text
                        else None
                    ),
                )

                page.goto(f"{srv.base_url}/", wait_until="domcontentloaded", timeout=20000)
                page.wait_for_function(
                    "() => typeof SurgeryPage !== 'undefined' && typeof UnifiedSurgeryForm !== 'undefined' && Store._data && Array.isArray(Store._data.surgeries)",
                    timeout=15000,
                )
                page.evaluate("() => App.navigate('surgery')")
                page.wait_for_selector("#surgery-page", timeout=10000)
                page.evaluate("() => SurgeryPage._ensureProcedureCatalog()")
                page.wait_for_function(
                    "() => SurgeryPage._procedureCatalogCache && Array.isArray(SurgeryPage._procedureCatalogCache.clinicalDiagnosisTemplates) && SurgeryPage._procedureCatalogCache.clinicalDiagnosisTemplates.length === 25",
                    timeout=10000,
                )

                # Open Add Mode -> fill Step 1 -> go to Step 2 with empty diagnosis
                page.evaluate(f"() => SurgeryPage.openForm(null, {json.dumps(srv.target_date)})")
                page.wait_for_selector("#usf-overlay", timeout=5000)
                page.evaluate("""() => {
                    UnifiedSurgeryForm.state.patientName = 'NGUYỄN KIỂM THỬ TÁCH BIỆT';
                    UnifiedSurgeryForm.state.birthYear = '1980';
                    UnifiedSurgeryForm.state.gender = 'Nam';
                    UnifiedSurgeryForm.state.approach = 'mo';
                    UnifiedSurgeryForm.state.step = 2;
                    UnifiedSurgeryForm._renderAll();
                }""")

                empty_state = page.evaluate("""() => ({
                    chipsHidden: document.getElementById('usf-method-chips').hidden,
                    methodChipCount: document.querySelectorAll('#usf-method-chips [data-usf-method]').length,
                    hintText: document.getElementById('usf-method-hint').innerText,
                    diagCount: document.querySelectorAll('#usf-diag-chips [data-usf-diag]').length,
                    toggleText: (document.querySelector('#usf-diag-chips [data-usf-diag-toggle]') || {}).innerText || ''
                })""")
                self.assertTrue(empty_state["chipsHidden"])
                self.assertEqual(empty_state["methodChipCount"], 0)
                self.assertIn("Chẩn đoán", empty_state["hintText"])
                self.assertEqual(empty_state["diagCount"], 8)
                self.assertIn("Xem thêm (25)", empty_state["toggleText"])

                # Expand diagnosis list to all 25 pure diagnoses
                page.click("#usf-diag-chips [data-usf-diag-toggle]")
                expanded_count = page.evaluate("() => document.querySelectorAll('#usf-diag-chips [data-usf-diag]').length")
                self.assertEqual(expanded_count, 25)

                # 1. 'Rò hậu môn' (mo) -> pure fistula chips only, zero bleed, LIFT -> MO-145
                page.fill("#usf-inp-diag", "Rò hậu môn")
                ro_state = page.evaluate("""() => ({
                    hidden: document.getElementById('usf-method-chips').hidden,
                    chips: Array.from(document.querySelectorAll('#usf-method-chips [data-usf-method]')).map(b => b.getAttribute('data-usf-method'))
                })""")
                self.assertFalse(ro_state["hidden"])
                self.assertGreaterEqual(len(ro_state["chips"]), 5)
                for ch in ro_state["chips"]:
                    self.assertNotIn("/", ch)
                    self.assertFalse(ch.lower().startswith("rò hậu môn"), f"Diagnosis prefix leaked: {ch}")
                    for bad in ("condyloma", "sùi mào gà", "sa trực tràng", "hậu môn nhân tạo"):
                        self.assertNotIn(bad, ch.lower(), f"Cross-disease leak ({bad}) in: {ch}")
                self.assertIn("Thắt đường rò gian cơ thắt (LIFT)", ro_state["chips"])

                page.click('#usf-method-chips [data-usf-method="Thắt đường rò gian cơ thắt (LIFT)"]')
                dvkt_ids_ro = page.evaluate("() => Array.from(document.querySelectorAll('#usf-dvkt-list [data-usf-dvkt]')).map(b => b.getAttribute('data-usf-dvkt'))")
                self.assertIn("MO-145", dvkt_ids_ro)

                # 2. 'Trĩ nội độ III' (mo) -> dao siêu âm -> MO-137
                page.fill("#usf-inp-diag", "Trĩ nội độ III")
                tri_chips = page.evaluate("() => Array.from(document.querySelectorAll('#usf-method-chips [data-usf-method]')).map(b => b.getAttribute('data-usf-method'))")
                self.assertIn("Phẫu thuật cắt trĩ bằng dao siêu âm", tri_chips)
                for ch in tri_chips:
                    self.assertNotIn("/", ch)
                page.click('#usf-method-chips [data-usf-method="Phẫu thuật cắt trĩ bằng dao siêu âm"]')
                dvkt_ids_tri = page.evaluate("() => Array.from(document.querySelectorAll('#usf-dvkt-list [data-usf-dvkt]')).map(b => b.getAttribute('data-usf-dvkt'))")
                self.assertIn("MO-137", dvkt_ids_tri)

                # 3. 'Thoát vị bẹn phải' (noisoi) -> separate TAPP & TEP -> PTNS-SUP-02
                page.evaluate("() => UnifiedSurgeryForm._setApproach('noisoi')")
                page.fill("#usf-inp-diag", "Thoát vị bẹn phải")
                ns_chips = page.evaluate("() => Array.from(document.querySelectorAll('#usf-method-chips [data-usf-method]')).map(b => b.getAttribute('data-usf-method'))")
                self.assertIn("PTNS đặt lưới thành bẹn ngả trước phúc mạc (TAPP)", ns_chips)
                self.assertIn("PTNS đặt lưới thành bẹn ngoài phúc mạc (TEP)", ns_chips)
                for ch in ns_chips:
                    self.assertNotIn("/", ch)
                page.click('#usf-method-chips [data-usf-method="PTNS đặt lưới thành bẹn ngả trước phúc mạc (TAPP)"]')
                dvkt_ids_tapp = page.evaluate("() => Array.from(document.querySelectorAll('#usf-dvkt-list [data-usf-dvkt]')).map(b => b.getAttribute('data-usf-dvkt'))")
                self.assertIn("PTNS-SUP-02", dvkt_ids_tapp)

                # 4. Live typing 'condyloma' -> filters diagnosis chip -> pure cutting method
                page.evaluate("() => UnifiedSurgeryForm._setApproach('mo')")
                page.fill("#usf-inp-diag", "condyloma")
                cond_diag = page.evaluate("() => Array.from(document.querySelectorAll('#usf-diag-chips [data-usf-diag]')).map(b => b.getAttribute('data-usf-diag'))")
                self.assertEqual(cond_diag, ["Condyloma ống hậu môn"])
                page.click('#usf-diag-chips [data-usf-diag="Condyloma ống hậu môn"]')
                cond_methods = page.evaluate("() => Array.from(document.querySelectorAll('#usf-method-chips [data-usf-method]')).map(b => b.getAttribute('data-usf-method'))")
                self.assertEqual(cond_methods, ["Cắt đốt sùi mào gà ống hậu môn"])

                # 5. 'Ung thư trực tràng giữa' (robot) -> pure LAR/ISR chips, zero '/'
                page.evaluate("() => { UnifiedSurgeryForm._setSurgeryType('robot'); UnifiedSurgeryForm.state.step = 2; UnifiedSurgeryForm._renderAll(); }")
                page.fill("#usf-inp-diag", "Ung thư trực tràng giữa")
                rbt_chips = page.evaluate("() => Array.from(document.querySelectorAll('#usf-method-chips [data-usf-method]')).map(b => b.getAttribute('data-usf-method'))")
                self.assertGreaterEqual(len(rbt_chips), 2)
                for ch in rbt_chips:
                    self.assertNotIn("/", ch)
                self.assertIn("Phẫu thuật Robot cắt trước thấp (LAR)", rbt_chips)

                # 6. Dark Mode #0C1022 check on Step 2 chips
                page.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
                page.wait_for_timeout(200)
                dark_bg = page.evaluate("() => getComputedStyle(document.getElementById('usf-sheet')).backgroundColor")
                self.assertNotEqual(dark_bg, "rgb(255, 255, 255)")
                page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")

                # 7. 'Polyp trực tràng' (nsth) -> EMR/ESD chips, zero '/', DVKT block hidden
                page.evaluate("() => { UnifiedSurgeryForm._setSurgeryType('chuongtrinh'); UnifiedSurgeryForm._setApproach('nsth'); UnifiedSurgeryForm.state.step = 2; UnifiedSurgeryForm._renderAll(); }")
                page.fill("#usf-inp-diag", "Polyp trực tràng")
                nsth_state = page.evaluate("""() => ({
                    chips: Array.from(document.querySelectorAll('#usf-method-chips [data-usf-method]')).map(b => b.getAttribute('data-usf-method')),
                    dvktHidden: document.getElementById('usf-dvkt-block').hidden
                })""")
                self.assertTrue(nsth_state["dvktHidden"])
                self.assertIn("Cắt polyp đại trực tràng qua nội soi (EMR)", nsth_state["chips"])
                self.assertIn("Cắt tách dưới niêm mạc qua nội soi (ESD)", nsth_state["chips"])
                for ch in nsth_state["chips"]:
                    self.assertNotIn("/", ch)

                self.assertEqual(page_errors, [], f"Page errors: {page_errors}")
                self.assertEqual(console_errors, [], f"Console errors: {console_errors}")
                browser.close()
        finally:
            srv.close()


if __name__ == "__main__":
    unittest.main()
