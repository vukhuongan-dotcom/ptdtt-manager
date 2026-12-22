"""Regression & E2E guards for BUG-370: duplicateOverride schema alignment & Step 3 409 interactive recovery.

Validates:
1. Backend Tier 2 duplicate check:
   - Without override -> 409 POTENTIAL_DUPLICATE_CONFIRM_REQUIRED (matchedCase.id == 1791779591169).
   - Bogus override -> still 409 (fail-closed).
   - Legacy cached-client overrides (mode=staged_procedure / mode=different_patient + matchedIds) -> 201 Created,
     canonicalized to new_episode_same_patient / different_patient_same_name.
   - Canonical overrides (new_episode_same_patient, same_admission_multistage, different_patient_same_name) -> 201
     with exact episodeId / priorEpisodeId semantics.
2. Playwright Chromium E2E:
   - Flow A: Historical peer #1791779591169 with empty gender triggers Step 1 banner -> select
     'Đợt mổ mới (tái nhập viện / đóng HMNT)' -> save completes 201 with resolution=new_episode_same_patient.
   - Flow B: Server-only peer (stale client Store) triggers 409 on Step 3 -> #usf-error-banner stays on Step 3
     with NO double period '..' and shows clickable resolution buttons -> clicking 'BN khác trùng tên'
     auto-retries, succeeds 201, closes modal, 0 page/console errors.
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


PEER_ID = 1791779591169
PEER_NAME = "DƯ CHÍ THÀNH"
PEER_BIRTH = 1965
PEER_DATE = "2026-10-13"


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
        self.tmp = tempfile.TemporaryDirectory(prefix="ptdtt_bug370_")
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

        today = datetime.date.today()
        monday = today - datetime.timedelta(days=today.weekday())
        self.target_date = (monday + datetime.timedelta(days=2)).isoformat()

        db = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        db.pop("surgeryApproval", None)
        db.pop("_lastApprovalJournalSeq", None)
        db.pop("_lastApprovalJournalHash", None)
        db["surgeries"] = [
            s for s in (db.get("surgeries") or [])
            if isinstance(s, dict) and s.get("id") != PEER_ID
        ]
        for s in db["surgeries"]:
            s.pop("lastJournalSeq", None)
        for s in (db.get("surgeriesTrash") or []):
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)

        db["surgeries"].append({
            "id": PEER_ID,
            "date": PEER_DATE,
            "patientName": PEER_NAME,
            "birthYear": PEER_BIRTH,
            "gender": "",
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "diagnosis": "Hồi tràng ra da",
            "method": "Mổ mở đóng hồi tràng ra da",
            "dvktEntryId": "MO-074",
            "procedureClass": "PT-I",
            "mainSurgeon": 1,
            "assistSurgeon1": 7,
            "duration": 60,
            "episodeId": "ep-peer-1791779591169",
            "caseRevision": 1,
        })
        (self.data_dir / "db.json").write_text(
            json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8"
        )

        os.environ["PTDTT_DATA_DIR"] = str(self.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(self.log_dir)
        os.environ["JWT_SECRET"] = "ptdtt-bug370-test-secret-key-minimum-32bytes"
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


class TestBug370DuplicateOverrideAnd409Recovery(unittest.TestCase):
    def test_01_backend_tier2_canonical_and_legacy_override_and_fail_closed(self) -> None:
        srv = _IsolatedServer()
        build_ver = _extract_build_stamp()
        try:
            client = srv.server_flask.app.test_client()
            hdrs = {
                "Authorization": f"Bearer {srv.token}",
                "Content-Type": "application/json",
                "X-Client-Build": str(build_ver),
            }
            base = {
                "patientName": PEER_NAME,
                "birthYear": PEER_BIRTH,
                "gender": "Nam",
                "date": srv.target_date,
                "surgeryType": "chuongtrinh",
                "approachType": "mo",
                "diagnosis": "Hồi tràng ra da",
                "method": "Đóng hồi tràng ra da",
                "dvktEntryId": "MO-074",
                "mainSurgeon": 1,
                "assistSurgeon1": 7,
                "duration": 60,
            }

            # 1. Missing override -> 409
            r0 = client.post("/api/surgeries", headers=hdrs, data=json.dumps(base))
            self.assertEqual(r0.status_code, 409)
            self.assertEqual(r0.get_json().get("errorCode"), "POTENTIAL_DUPLICATE_CONFIRM_REQUIRED")
            self.assertEqual(r0.get_json()["matchedCase"]["id"], PEER_ID)

            # 2. Invalid/bogus override -> still 409 fail-closed
            bad = dict(base, duplicateOverride={"mode": "bogus"})
            r_bad = client.post("/api/surgeries", headers=hdrs, data=json.dumps(bad))
            self.assertEqual(r_bad.status_code, 409)
            self.assertEqual(r_bad.get_json().get("errorCode"), "POTENTIAL_DUPLICATE_CONFIRM_REQUIRED")

            # 3. Legacy mode='staged_procedure' -> 201 canonicalized to new_episode_same_patient
            leg1 = dict(base, duplicateOverride={"mode": "staged_procedure", "matchedIds": [PEER_ID], "reason": "Đợt mổ mới"})
            r_l1 = client.post("/api/surgeries", headers=hdrs, data=json.dumps(leg1))
            self.assertEqual(r_l1.status_code, 201, r_l1.get_data(as_text=True))
            ov1 = r_l1.get_json()["surgery"]["duplicateOverride"]
            self.assertEqual(ov1["resolution"], "new_episode_same_patient")
            self.assertEqual(ov1["matchedWithId"], PEER_ID)
            self.assertEqual(r_l1.get_json()["surgery"]["priorEpisodeId"], "ep-peer-1791779591169")

            # 4. Legacy mode='different_patient' -> 201 canonicalized to different_patient_same_name
            leg2 = dict(base, duplicateOverride={"mode": "different_patient", "matchedIds": [PEER_ID], "reason": "BN khác"})
            r_l2 = client.post("/api/surgeries", headers=hdrs, data=json.dumps(leg2))
            self.assertEqual(r_l2.status_code, 201, r_l2.get_data(as_text=True))
            ov2 = r_l2.get_json()["surgery"]["duplicateOverride"]
            self.assertEqual(ov2["resolution"], "different_patient_same_name")
            self.assertEqual(ov2["matchedWithId"], PEER_ID)
            self.assertIsNone(r_l2.get_json()["surgery"].get("priorEpisodeId"))

            # 5. Canonical overrides -> 201
            for res_code, expected_shared in (
                ("new_episode_same_patient", False),
                ("same_admission_multistage", True),
                ("different_patient_same_name", False),
            ):
                p_can = dict(base, duplicateOverride={
                    "resolution": res_code,
                    "matchedWithId": PEER_ID,
                    "reasonChip": "planned_two_stage" if expected_shared else ("stoma_closure_reversal" if res_code == "new_episode_same_patient" else "same_name_different_person"),
                })
                r_c = client.post("/api/surgeries", headers=hdrs, data=json.dumps(p_can))
                self.assertEqual(r_c.status_code, 201, r_c.get_data(as_text=True))
                surg = r_c.get_json()["surgery"]
                self.assertEqual(surg["duplicateOverride"]["resolution"], res_code)
                if expected_shared:
                    self.assertEqual(surg["episodeId"], "ep-peer-1791779591169")
                else:
                    self.assertNotEqual(surg["episodeId"], "ep-peer-1791779591169")
        finally:
            srv.close()

    def test_02_browser_e2e_step1_override_and_step3_409_interactive_recovery(self) -> None:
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
                        if msg.type == "error"
                        and "emr.com.vn" not in msg.text
                        and "status of 409" not in msg.text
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

                # Flow A: Step 1 duplicate banner detects historical peer even with empty gender -> saves 201
                page.evaluate(f"() => SurgeryPage.openForm(null, {json.dumps(srv.target_date)})")
                page.wait_for_selector("#usf-overlay", timeout=5000)
                page.fill("#usf-inp-name", PEER_NAME)
                page.fill("#usf-inp-birth", str(PEER_BIRTH))
                page.wait_for_selector('#usf-dup-banner [data-usf-dup="new_episode_same_patient"]', timeout=3000)
                page.click('#usf-dup-banner [data-usf-dup="new_episode_same_patient"]')
                # Confirmed banner remains visible with reset button
                banner_ok = page.evaluate("() => ({ cls: document.getElementById('usf-dup-banner').className, hidden: document.getElementById('usf-dup-banner').hidden, hasReset: !!document.querySelector('[data-usf-dup=\"reset_choice\"]') })")
                self.assertFalse(banner_ok["hidden"])
                self.assertIn("ds-banner-ok", banner_ok["cls"])
                self.assertTrue(banner_ok["hasReset"])

                page.evaluate("""() => {
                    UnifiedSurgeryForm.state.gender = 'Nam';
                    UnifiedSurgeryForm.state.diagnosis = 'Hồi tràng ra da';
                    UnifiedSurgeryForm.state.approach = 'mo';
                    UnifiedSurgeryForm.state.method = 'Đóng hồi tràng ra da';
                    UnifiedSurgeryForm.state.dvktId = 'MO-074';
                    UnifiedSurgeryForm.state.dvktCode = '03.0218.0074';
                    UnifiedSurgeryForm.state.dvktOfficialName = 'Đóng hồi tràng ra da';
                    UnifiedSurgeryForm.state.dvktClass = 'PT-I';
                    UnifiedSurgeryForm.state.duration = 60;
                    UnifiedSurgeryForm.state.mainSurgeonId = 1;
                    UnifiedSurgeryForm.state.assist1 = 7;
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm._renderAll();
                }""")
                page.click('#usf-foot [data-usf-act="save"]')
                page.wait_for_selector("#usf-overlay", state="detached", timeout=6000)

                saved_a = page.evaluate(f"""() => Store._data.surgeries.filter(s => s.patientName === {json.dumps(PEER_NAME)} && s.id !== {PEER_ID})""")
                self.assertEqual(len(saved_a), 1)
                self.assertEqual(saved_a[0]["duplicateOverride"]["resolution"], "new_episode_same_patient")
                self.assertEqual(saved_a[0]["duplicateOverride"]["matchedWithId"], PEER_ID)

                # Flow B: Simulate stale client (remove peer from client Store only) -> server returns 409 on Step 3
                page.evaluate(f"""() => {{
                    Store._data.surgeries = Store._data.surgeries.filter(s => s.patientName !== {json.dumps(PEER_NAME)});
                    SurgeryPage.openForm(null, {json.dumps(srv.target_date)});
                }}""")
                page.wait_for_selector("#usf-overlay", timeout=5000)
                page.evaluate(f"""() => {{
                    UnifiedSurgeryForm.state.patientName = {json.dumps(PEER_NAME)};
                    UnifiedSurgeryForm.state.birthYear = {json.dumps(str(PEER_BIRTH))};
                    UnifiedSurgeryForm.state.gender = 'Nam';
                    UnifiedSurgeryForm.state.diagnosis = 'Hồi tràng ra da';
                    UnifiedSurgeryForm.state.approach = 'mo';
                    UnifiedSurgeryForm.state.method = 'Đóng hồi tràng ra da';
                    UnifiedSurgeryForm.state.dvktId = 'MO-074';
                    UnifiedSurgeryForm.state.dvktCode = '03.0218.0074';
                    UnifiedSurgeryForm.state.dvktOfficialName = 'Đóng hồi tràng ra da';
                    UnifiedSurgeryForm.state.dvktClass = 'PT-I';
                    UnifiedSurgeryForm.state.duration = 60;
                    UnifiedSurgeryForm.state.mainSurgeonId = 1;
                    UnifiedSurgeryForm.state.assist1 = 7;
                    UnifiedSurgeryForm.state.step = 3;
                    UnifiedSurgeryForm._renderAll();
                }}""")
                page.click('#usf-foot [data-usf-act="save"]')
                page.wait_for_selector('#usf-error-banner [data-usf-srv-dup="different_patient_same_name"]', timeout=5000)
                err_info = page.evaluate("""() => ({
                    step: UnifiedSurgeryForm.state.step,
                    text: document.getElementById('usf-error-banner').innerText,
                    btns: Array.from(document.querySelectorAll('#usf-error-banner [data-usf-srv-dup]')).map(b => b.getAttribute('data-usf-srv-dup'))
                })""")
                self.assertEqual(err_info["step"], 3)
                self.assertNotIn("..", err_info["text"])
                self.assertIn("new_episode_same_patient", err_info["btns"])
                self.assertIn("same_admission_multistage", err_info["btns"])
                self.assertIn("different_patient_same_name", err_info["btns"])

                # 1-tap resolution right on Step 3 auto-retries and saves 201!
                page.click('#usf-error-banner [data-usf-srv-dup="different_patient_same_name"]')
                page.wait_for_selector("#usf-overlay", state="detached", timeout=6000)
                saved_b = page.evaluate(f"""() => Store._data.surgeries.filter(s => s.patientName === {json.dumps(PEER_NAME)} && s.id !== {PEER_ID})""")
                self.assertEqual(len(saved_b), 1)
                self.assertEqual(saved_b[0]["duplicateOverride"]["resolution"], "different_patient_same_name")

                self.assertEqual(page_errors, [], f"Page errors: {page_errors}")
                self.assertEqual(console_errors, [], f"Console errors: {console_errors}")
                browser.close()
        finally:
            srv.close()


if __name__ == "__main__":
    unittest.main()
