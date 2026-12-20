#!/usr/bin/env python3
"""Tests for FEAT-349: 3-tier surgery gender backfill (migration + API + E2E UI)."""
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
import importlib.util
_SPEC = importlib.util.spec_from_file_location("backfill_surgery_gender_2026", REPO_ROOT / "scripts" / "backfill_surgery_gender_2026.py")
_MOD = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MOD)
run_gender_backfill = _MOD.run_gender_backfill


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat349GenderBackfill(unittest.TestCase):
    def test_01_migration_script_rules_and_idempotency(self) -> None:
        db = {
            "robotCases": [
                {"robotCaseCode": "RB-100", "patientName": "Trần Minh A", "birthYear": 1975, "gender": "Nam"},
            ],
            "surgeries": [
                {"id": 1, "date": "2026-10-01", "patientName": "Trần Minh A", "birthYear": 1975, "robotCaseId": "RB-100", "gender": ""},
                {"id": 2, "date": "2026-09-01", "patientName": "Văn Thị Hoa", "birthYear": 1980, "gender": ""},
                {"id": 3, "date": "2026-08-01", "patientName": "Nguyễn Văn Bình", "birthYear": 1965, "gender": ""},
                {"id": 4, "date": "2025-11-01", "patientName": "Lê Minh An", "birthYear": 1990, "gender": ""},
                {"id": 5, "date": "2026-07-01", "patientName": "Nguyễn Văn C", "birthYear": 1970, "gender": "Nữ"},
            ],
            "_revisions": {"surgeries": 1},
        }
        st1 = run_gender_backfill(db, apply_changes=True)
        self.assertEqual(st1["filledRobotSync"], 1)
        self.assertEqual(st1["filledMidThi"], 1)
        self.assertEqual(st1["filledMidVan"], 1)
        self.assertEqual(st1["remainingMissing"], 1)
        self.assertEqual(db["surgeries"][0]["gender"], "Nam")
        self.assertEqual(db["surgeries"][0]["genderSource"], "robot_sync")
        # Surname "Văn" must NOT override middle name "Thị"
        self.assertEqual(db["surgeries"][1]["gender"], "Nữ")
        self.assertEqual(db["surgeries"][1]["genderSource"], "name_rule_high")
        self.assertEqual(db["surgeries"][2]["gender"], "Nam")
        self.assertEqual(db["surgeries"][3]["gender"], "")
        # Existing gender NEVER overwritten
        self.assertEqual(db["surgeries"][4]["gender"], "Nữ")
        self.assertEqual(db["_revisions"]["surgeries"], 2)

        # Idempotent 2nd run
        st2 = run_gender_backfill(db, apply_changes=True)
        self.assertEqual(st2["totalFilled"], 0)
        self.assertEqual(db["_revisions"]["surgeries"], 2)

    def test_02_api_rbac_preview_conflicts_batch_and_ui(self) -> None:
        orig_env = {k: os.environ.get(k) for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")}
        tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat349_")
        tmp = pathlib.Path(tmp_obj.name)
        data_dir = tmp / "data"
        log_dir = tmp / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (data_dir / rel).write_bytes(src.read_bytes())
        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "feat349-test-secret-key-2026-strong"
        os.environ["PTDTT_TESTING"] = "1"

        sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")
        sroutes = importlib.import_module("surgery_approval_routes")
        rroutes = importlib.import_module("robot_schedule_routes")
        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        db_init = {
            "_version": 15,
            "staff": copy.deepcopy(src_db.get("staff") or [])[:8],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [
                {"id": 9901, "date": "2026-11-10", "patientName": "Lê Minh An", "birthYear": 1982, "gender": "", "diagnosis": "Trĩ", "method": "Cắt trĩ", "mainSurgeon": 1},
                {"id": 9902, "date": "2026-11-11", "patientName": "Phạm Thanh Hà", "birthYear": 1978, "gender": "", "diagnosis": "Rò hậu môn", "method": "Cắt rò", "mainSurgeon": 1},
                {"id": 9903, "date": "2025-10-12", "patientName": "Trùng Tên Khác GT", "birthYear": 1970, "gender": "", "diagnosis": "Thoát vị", "method": "TAPP", "mainSurgeon": 1},
            ],
            "robotCases": [],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [],
            "conferences": [],
            "nckhItems": [],
            "notifications": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "robotCases": 1},
        }
        data_file = data_dir / "db.json"
        data_file.write_text(json.dumps(db_init, ensure_ascii=False), encoding="utf-8")
        users = {
            "admin": {"passwordHash": sf._hash_password("StrongAdmin2026!"), "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "doc": {"passwordHash": sf._hash_password("StrongDoc2026!"), "name": "Bác sĩ Thường", "title": "BS.", "role": "Bác sĩ điều trị", "staffId": 7, "isAdmin": False, "isSuperAdmin": False, "isRobotCoordinator": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")
        sf.DATA_DIR = str(data_dir)
        sf.DATA_FILE = str(data_file)
        sf.AUTH_FILE = str(auth_file)
        sf.LOG_DIR = str(log_dir)
        sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        sf._data_lock = sf._CrossProcessLock(sf._DB_LOCK_FILE)
        sf._login_attempts.clear()
        sf.app.config["TESTING"] = True
        sroutes.ensure_approval_bootstrapped(sf)
        rroutes.ensure_robot_bootstrapped(sf)

        port = _free_port()
        srv = make_server("127.0.0.1", port, sf.app, threaded=True)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base_url = f"http://127.0.0.1:{port}"
        client = sf.app.test_client()
        tok_admin = sf._create_jwt("admin", users["admin"])
        tok_doc = sf._create_jwt("doc", users["doc"])

        try:
            # RBAC: non-admin rejected
            r_no = client.post("/api/surgeries/gender-backfill/preview-import", headers={"Authorization": f"Bearer {tok_doc}", "Content-Type": "application/json"}, data=json.dumps({"rows": []}))
            self.assertEqual(r_no.status_code, 403)
            r_no2 = client.post("/api/surgeries/gender-backfill/batch", headers={"Authorization": f"Bearer {tok_doc}", "Content-Type": "application/json"}, data=json.dumps({"updates": [{"id": 9901, "gender": "Nam"}]}))
            self.assertEqual(r_no2.status_code, 403)

            # Preview-import skips conflicting gender entries
            r_prev = client.post(
                "/api/surgeries/gender-backfill/preview-import",
                headers={"Authorization": f"Bearer {tok_admin}", "Content-Type": "application/json"},
                data=json.dumps({"rows": [
                    {"patientName": "Lê Minh An", "birthYear": "1982", "gender": "Nam"},
                    {"patientName": "Trùng Tên Khác GT", "birthYear": "1970", "gender": "Nam"},
                    {"patientName": "Trùng Tên Khác GT", "birthYear": "1970", "gender": "Nữ"},
                ]}),
            )
            self.assertEqual(r_prev.status_code, 200, r_prev.get_data(as_text=True))
            pjson = r_prev.get_json()
            self.assertEqual(pjson["stats"]["matchedMissingCount"], 1)
            self.assertEqual(pjson["stats"]["conflictSkippedCount"], 1)
            self.assertEqual(pjson["previewUpdates"][0]["id"], 9901)

            # Batch save updates atomically and creates backup
            r_bat = client.post(
                "/api/surgeries/gender-backfill/batch",
                headers={"Authorization": f"Bearer {tok_admin}", "Content-Type": "application/json"},
                data=json.dumps({"updates": [{"id": 9901, "gender": "Nam", "source": "his_import"}], "createBackup": True}),
            )
            self.assertEqual(r_bat.status_code, 200)
            bjson = r_bat.get_json()
            self.assertEqual(bjson["updatedCount"], 1)
            self.assertEqual(bjson["remainingMissingCount"], 2)
            self.assertEqual(bjson["surgeriesRevision"], 2)
            self.assertTrue(any(f.startswith("db_before_gender_batch_") for f in os.listdir(data_dir / "backups")))

            # Playwright E2E UI: Admin sees button (còn 2 ca), shortcuts 1 & 2 work, hides at 0
            sess_a = {"staffId": 2, "username": "admin", "name": "Vũ Khương An", "role": "BS Phó trưởng khoa", "title": "BSCKII.", "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "mustChangePassword": False}
            with sync_playwright() as pw:
                browser = pw.chromium.launch(headless=True)
                ctx = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
                ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
                ctx.add_init_script(f"""
                    localStorage.setItem('ptdtt_jwt', {json.dumps(tok_admin)});
                    localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess_a, ensure_ascii=False))});
                    localStorage.setItem('ptdtt_onboarding_done', 'true');
                    localStorage.setItem('ptdtt_icon_guide_seen', '1');
                    localStorage.setItem('ptdtt_theme', 'dark');
                """)
                page = ctx.new_page()
                page.goto(base_url + "/", wait_until="load")
                page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)
                page.evaluate("() => App.navigate('surgery-stats')")
                btn = page.wait_for_selector("#sstats-gender-backfill-btn", timeout=10000)
                self.assertIn("còn 2 ca", btn.inner_text())
                btn.click()
                page.wait_for_selector("#gb-modal-root", timeout=5000)
                # Filter all years so both 2026 & 2025 appear
                page.select_option("#gb-year", "all")
                page.wait_for_timeout(150)
                # Press '2' for first row (9902 -> Nữ), '1' for second row (9903 -> Nam)
                page.keyboard.press("2")
                page.wait_for_timeout(100)
                page.keyboard.press("1")
                page.wait_for_timeout(100)
                save_btn = page.locator("#gb-save-btn")
                self.assertIn("2 ca", save_btn.inner_text())
                save_btn.click()
                page.wait_for_timeout(400)
                # Button auto-hides when 0 missing
                self.assertEqual(page.locator("#sstats-gender-backfill-btn").count(), 0)
                ctx.close()
                browser.close()
        finally:
            srv.shutdown()
            srv.server_close()
            for k, v in orig_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
            tmp_obj.cleanup()

    def test_02_keyboard_arrow_scroll_m_load_more_and_unsure_button3_defer_to_bottom(self) -> None:
        orig_env = {k: os.environ.get(k) for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")}
        tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat355_")
        tmp_root = pathlib.Path(tmp_obj.name)
        data_dir = tmp_root / "data"
        log_dir = tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)

        surgs = []
        for i in range(70):
            day = 28 - (i % 28)
            month = 12 - (i // 28)
            surgs.append({
                "id": 5000 + i,
                "date": f"2026-{month:02d}-{day:02d}",
                "patientName": f"TRẦN PHÚC ANH {i:02d}",
                "birthYear": 1970 + (i % 30),
                "gender": "",
                "diagnosis": "Trĩ nội độ 3",
                "method": "Longo",
                "approachType": "mo",
                "surgeryType": "chuongtrinh",
            })
        # Ensure newest is 5000 (2026-12-28) and second is 5001 (2026-12-27)
        surgs.sort(key=lambda x: x["date"], reverse=True)
        db_seed = {
            "staff": [{"id": 2, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "active": True}],
            "surgeries": surgs,
            "schedules": [],
            "notifications": [],
        }
        (data_dir / "db.json").write_text(json.dumps(db_seed, ensure_ascii=False), encoding="utf-8")
        (data_dir / "auth.json").write_text('{"users":{}}', encoding="utf-8")
        import shutil
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", data_dir / "procedure_catalog_2026_v1.json")
        shutil.copy2(REPO_ROOT / "data" / "disease_taxonomy_2026.json", data_dir / "disease_taxonomy_2026.json")

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "feat355-unit-test-secret-2026-gender-backfill-ui"
        os.environ["PTDTT_TESTING"] = "1"

        sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")
        pw_hash = sf._hash_password("Feat355!Test2026")
        users = {
            "admin": {"passwordHash": pw_hash, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True, "mustChangePassword": False, "disabled": False, "sessionEpoch": 1},
        }
        (data_dir / "auth.json").write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")
        tok_admin = sf._create_jwt("admin", users["admin"])

        # API check: deferredIds persists genderDeferredAt without touching gender, then clearing works when gender is set
        client = sf.app.test_client()
        r_def = client.post(
            "/api/surgeries/gender-backfill/batch",
            headers={"Authorization": f"Bearer {tok_admin}", "Content-Type": "application/json"},
            data=json.dumps({"updates": [], "deferredIds": [5000]}),
        )
        self.assertEqual(r_def.status_code, 200)
        d_def = r_def.get_json()
        self.assertEqual(d_def["deferredCount"], 1)
        self.assertEqual(d_def["updatedCount"], 0)
        self.assertEqual(d_def["remainingMissingCount"], 70)
        db_mid = json.loads((data_dir / "db.json").read_text(encoding="utf-8"))
        rec_5000 = next(x for x in db_mid["surgeries"] if x["id"] == 5000)
        self.assertTrue(rec_5000.get("genderDeferredAt"))
        self.assertEqual(rec_5000.get("gender"), "")

        # Clear deferred flag on DB so Playwright starts fresh with all 70 non-deferred
        rec_5000.pop("genderDeferredAt", None)
        (data_dir / "db.json").write_text(json.dumps(db_mid, ensure_ascii=False), encoding="utf-8")

        import socket
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as _s:
            _s.bind(("127.0.0.1", 0))
            port = int(_s.getsockname()[1])
        srv = make_server("127.0.0.1", port, sf.app, threaded=True)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base_url = f"http://127.0.0.1:{port}"
        try:
            sess_a = {"staffId": 2, "username": "admin", "name": "Vũ Khương An", "role": "BS Phó trưởng khoa", "title": "BSCKII.", "isAdmin": True, "isSuperAdmin": True, "mustChangePassword": False}
            with sync_playwright() as pw:
                browser = pw.chromium.launch(headless=True)
                for theme in ("light", "dark"):
                    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
                    ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
                    ctx.add_init_script(f"""
                        localStorage.setItem('ptdtt_jwt', {json.dumps(tok_admin)});
                        localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess_a, ensure_ascii=False))});
                        localStorage.setItem('ptdtt_onboarding_done', 'true');
                        localStorage.setItem('ptdtt_icon_guide_seen', '1');
                        localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
                    """)
                    page = ctx.new_page()
                    cerr, perr = [], []
                    page.on("console", lambda m: cerr.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
                    page.on("pageerror", lambda e: perr.append(str(e)))
                    try:
                        page.goto(base_url + "/", wait_until="load")
                        page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)
                        page.evaluate("() => App.navigate('surgery-stats')")
                        page.wait_for_selector("#sstats-gender-backfill-btn", timeout=10000).click()
                        page.wait_for_selector("#gb-modal-root", timeout=5000)

                        if theme == "light":
                            # Initial 60 visible rows + [M] button
                            self.assertEqual(page.locator(".sstats-gb-row").count(), 60)
                            self.assertIn("[M]", page.inner_text("#gb-more-btn"))

                            # ArrowDown moves focus and auto-scrolls list
                            for _ in range(12):
                                page.keyboard.press("ArrowDown")
                            scroll_after_down = page.evaluate("() => document.getElementById('gb-list').scrollTop")
                            focus_idx = page.evaluate("() => Number(document.querySelector('.sstats-gb-row.is-focus')?.dataset.gbIdx || -1)")
                            self.assertEqual(focus_idx, 12)
                            self.assertGreater(scroll_after_down, 0)

                            # ArrowUp moves focus back up
                            page.keyboard.press("ArrowUp")
                            focus_idx_up = page.evaluate("() => Number(document.querySelector('.sstats-gb-row.is-focus')?.dataset.gbIdx || -1)")
                            self.assertEqual(focus_idx_up, 11)

                            # 'M' loads more rows (60 -> 70) and removes #gb-more-btn
                            page.keyboard.press("m")
                            page.wait_for_timeout(120)
                            self.assertEqual(page.locator(".sstats-gb-row").count(), 70)
                            self.assertEqual(page.locator("#gb-more-btn").count(), 0)

                            # Move to top, press '3' (Không chắc) on newest row, '1' (Nam) on second row
                            for _ in range(12):
                                page.keyboard.press("ArrowUp")
                            first_id = int(page.locator(".sstats-gb-row").nth(0).get_attribute("data-gb-id"))
                            second_id = int(page.locator(".sstats-gb-row").nth(1).get_attribute("data-gb-id"))
                            page.keyboard.press("3")
                            page.wait_for_timeout(80)
                            page.keyboard.press("1")
                            page.wait_for_timeout(80)

                            # Check WCAG AA contrast on selected unsure button before save
                            ratio = page.evaluate("""() => {
                                const parseRgb = (s) => (String(s || '').match(/[\\d.]+/g) || [0,0,0,1]).slice(0,4).map(Number);
                                const lin = (v) => { const c = v/255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); };
                                const lum = ([r,g,b]) => 0.2126*lin(r) + 0.7152*lin(g) + 0.0722*lin(b);
                                const el = document.querySelector('.sstats-gb-choice.is-unsure.is-selected');
                                const fg = parseRgb(getComputedStyle(el).color);
                                const bg = parseRgb(getComputedStyle(el).backgroundColor);
                                const l1 = lum(fg.slice(0,3)), l2 = lum(bg.slice(0,3));
                                return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
                            }""")
                            self.assertGreaterEqual(ratio, 4.5)

                            # Save batch -> second_id removed, first_id moves to VERY LAST row with deferred tag!
                            self.assertIn("2 ca", page.inner_text("#gb-save-btn"))
                            self.assertIn("1 không chắc", page.inner_text("#gb-save-btn"))
                            page.click("#gb-save-btn")
                            page.wait_for_timeout(400)
                            page.keyboard.press("m")
                            page.wait_for_timeout(120)
                            row_ids = page.evaluate("() => [...document.querySelectorAll('.sstats-gb-row')].map(el => Number(el.dataset.gbId))")
                            self.assertNotIn(second_id, row_ids)
                            self.assertEqual(row_ids[-1], first_id)
                            self.assertEqual(page.locator(".sstats-gb-row").last.locator(".sstats-gb-deferred-tag").count(), 1)

                            # Re-opening preserves bottom-of-list order
                            page.click("#gb-close-btn")
                            page.wait_for_timeout(150)
                            page.click("#sstats-gender-backfill-btn")
                            page.wait_for_selector("#gb-modal-root", timeout=5000)
                            page.keyboard.press("M")
                            page.wait_for_timeout(120)
                            reopen_ids = page.evaluate("() => [...document.querySelectorAll('.sstats-gb-row')].map(el => Number(el.dataset.gbId))")
                            self.assertEqual(reopen_ids[-1], first_id)
                        else:
                            # Dark theme WCAG AA contrast check on button 3 selected
                            page.keyboard.press("3")
                            page.wait_for_timeout(80)
                            ratio_dark = page.evaluate("""() => {
                                const parseRgb = (s) => (String(s || '').match(/[\\d.]+/g) || [0,0,0,1]).slice(0,4).map(Number);
                                const lin = (v) => { const c = v/255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); };
                                const lum = ([r,g,b]) => 0.2126*lin(r) + 0.7152*lin(g) + 0.0722*lin(b);
                                const el = document.querySelector('.sstats-gb-choice.is-unsure.is-selected');
                                const fg = parseRgb(getComputedStyle(el).color);
                                const bg = parseRgb(getComputedStyle(el).backgroundColor);
                                const l1 = lum(fg.slice(0,3)), l2 = lum(bg.slice(0,3));
                                return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
                            }""")
                            self.assertGreaterEqual(ratio_dark, 4.5)

                        self.assertEqual(cerr, [])
                        self.assertEqual(perr, [])
                    finally:
                        ctx.close()
                browser.close()
        finally:
            srv.shutdown()
            srv.server_close()
            for k, v in orig_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
            tmp_obj.cleanup()

    def test_04_id_match_multifile_and_4bsnt_exporter(self) -> None:
        """FEAT-357: 4-bucket exporter (no duplicate split, locked A:F, dropdown Nam/Nữ, live formulas), ID-first preview-import & conflict block, Playwright 4-file upload."""
        from openpyxl import load_workbook

        exp_spec = importlib.util.spec_from_file_location(
            "export_gender_backfill_4_bsnt",
            REPO_ROOT / "scripts" / "export_gender_backfill_4_bsnt.py",
        )
        exp_mod = importlib.util.module_from_spec(exp_spec)
        exp_spec.loader.exec_module(exp_mod)

        # Build 12 missing surgeries: includes duplicate (name, birthYear) pair & 1 missing birthYear
        mock_surgs = [
            {"id": 5001, "date": "2026-12-10", "admissionId": "00123456", "patientName": "Trùng Tên A", "birthYear": 1980, "gender": "", "diagnosis": "Trĩ", "method": "Cắt trĩ", "mainSurgeon": 1},
            {"id": 5002, "date": "2026-12-09", "admissionId": "00123457", "patientName": "Trùng Tên A", "birthYear": 1980, "gender": "", "diagnosis": "Rò", "method": "Cắt rò", "mainSurgeon": 1},
            {"id": 5003, "date": "2026-12-08", "admissionId": "00123458", "patientName": "Thiếu Năm Sinh", "birthYear": "", "gender": "", "diagnosis": "Polyp", "method": "Cắt polyp", "mainSurgeon": 1},
        ]
        for idx in range(9):
            mock_surgs.append({
                "id": 5010 + idx,
                "date": f"2026-11-{20 - idx:02d}",
                "admissionId": f"26000{idx}",
                "patientName": f"Bệnh Nhân Mẫu {idx + 1}",
                "birthYear": 1970 + idx,
                "gender": "",
                "diagnosis": "Khám",
                "method": "PT",
                "mainSurgeon": 1,
            })

        # Verify partition invariants (no split duplicate patients, exact 3 per bucket)
        buckets = exp_mod.partition_missing_surgeries(mock_surgs, num_buckets=4)
        self.assertEqual([len(b) for b in buckets], [3, 3, 3, 3])
        dup_bucket_indices = {bi for bi, b in enumerate(buckets) for r in b if r["id"] in (5001, 5002)}
        self.assertEqual(len(dup_bucket_indices), 1, "Duplicate patient must stay in a single BSNT bucket")

        orig_env = {k: os.environ.get(k) for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")}
        tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat357_")
        tmp = pathlib.Path(tmp_obj.name)
        data_dir = tmp / "data"
        log_dir = tmp / "logs"
        out_dir = tmp / "out_xlsx"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "feat357-test-secret-key-2026-strong"
        os.environ["PTDTT_TESTING"] = "1"

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        db_init = {
            "_version": 15,
            "staff": copy.deepcopy(src_db.get("staff") or [])[:6],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "surgeries": mock_surgs,
            "robotCases": [],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [],
            "conferences": [],
            "nckhItems": [],
            "notifications": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "robotCases": 1},
        }
        (data_dir / "db.json").write_text(json.dumps(db_init, ensure_ascii=False), encoding="utf-8")

        # Export 4 workbooks and verify structure + fill simulated answers
        summaries = exp_mod.export_four_files(db_init, out_dir)
        self.assertEqual(len(summaries), 4)
        xlsx_files = [pathlib.Path(s["file"]) for s in summaries]
        for xf in xlsx_files:
            wb = load_workbook(xf, data_only=False)
            self.assertEqual(wb.sheetnames, ["Danh_sach_300_ca", "Huong_dan_Tien_do"])
            ws = wb["Danh_sach_300_ca"]
            self.assertTrue(ws.protection.sheet)
            self.assertTrue(ws.cell(2, 1).protection.locked)
            self.assertFalse(ws.cell(2, 7).protection.locked)
            self.assertEqual(ws.cell(2, 7).value, None)
            dvs = list(ws.data_validations.dataValidation)
            self.assertEqual(dvs[0].formula1, '"Nam,Nữ"')
            ws2 = wb["Huong_dan_Tien_do"]
            self.assertTrue(str(ws2.cell(7, 2).value).startswith("=COUNTA("))
            self.assertTrue(str(ws2.cell(8, 2).value).startswith("=COUNTIF("))
            # Fill simulated values on temp files for Playwright multi-file upload
            for r in range(2, ws.max_row + 1):
                sid = int(ws.cell(r, 2).value)
                ws.cell(r, 7, value="Nữ" if sid == 5003 else "Nam")
            wb.save(xf)

        sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")
        pw_hash = sf._hash_password("Feat357Pass!99")
        auth = {"users": {"vkan": {"passwordHash": pw_hash, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1}}}
        (data_dir / "auth.json").write_text(json.dumps(auth, ensure_ascii=False), encoding="utf-8")

        port = _free_port()
        srv = make_server("127.0.0.1", port, sf.app, threaded=True)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            tok = sf._create_jwt("vkan", auth["users"]["vkan"])
            hdr = {"Authorization": f"Bearer {tok}"}
            client = sf.app.test_client()

            # 1) API preview-import: exact ID match including missing birthYear & conflict guard on same ID
            r_api = client.post("/api/surgeries/gender-backfill/preview-import", headers=hdr, json={
                "rows": [
                    {"id": 5001, "patientName": "Trùng Tên A", "birthYear": "1980", "gender": "Nam"},
                    {"id": 5001, "patientName": "Trùng Tên A", "birthYear": "1980", "gender": "Nữ"},  # conflict on id 5001
                    {"id": 5002, "patientName": "Trùng Tên A", "birthYear": "1980", "gender": "Nam"},
                    {"id": 5003, "patientName": "Thiếu Năm Sinh", "birthYear": "", "gender": "Nữ"},
                    {"patientName": "Bệnh Nhân Mẫu 1", "birthYear": "1970", "gender": "Nữ"},  # legacy HIS fallback
                ]
            })
            self.assertEqual(r_api.status_code, 200)
            st = r_api.get_json()["stats"]
            self.assertEqual(st["matchedByIdCount"], 2)
            self.assertEqual(st["matchedByNameYearCount"], 1)
            self.assertEqual(st["conflictSkippedCount"], 1)
            self.assertEqual(st["matchedMissingCount"], 3)

            # 2) Playwright E2E: select ALL 4 .xlsx files simultaneously in Import tab -> 12/12 matched & saved
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                ctx = browser.new_context(viewport={"width": 1280, "height": 860})
                page = ctx.new_page()
                page.goto(f"http://127.0.0.1:{port}/", wait_until="domcontentloaded")
                page.evaluate(
                    """([t, u]) => {
                        localStorage.setItem('ptdtt_jwt', t);
                        localStorage.setItem('ptdtt_session', JSON.stringify(u));
                        localStorage.setItem('ptdtt_onboarding_done', 'true');
                    }""",
                    [tok, {"username": "vkan", "staffId": 2, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "isAdmin": True, "isSuperAdmin": True}],
                )
                page.goto(f"http://127.0.0.1:{port}/", wait_until="domcontentloaded")
                page.wait_for_selector("#nav-surgery-stats", timeout=15000)
                page.click("#nav-surgery-stats")
                page.wait_for_selector("#sstats-gender-backfill-btn", timeout=15000)
                page.click("#sstats-gender-backfill-btn")
                page.wait_for_selector("#gb-tab-import", timeout=5000)
                page.click("#gb-tab-import")
                page.locator("#gb-file-input").set_input_files([str(f) for f in xlsx_files])
                page.wait_for_selector("#gb-import-result .sstats-gb-stat-grid", timeout=10000)
                res_txt = page.inner_text("#gb-import-result")
                self.assertIn("Đã đọc 4 file", res_txt)
                self.assertIn("12 dòng", res_txt)
                self.assertIn("Khớp theo Mã ca: 12", res_txt)
                self.assertIn("12 ca", page.inner_text("#gb-save-btn"))
                page.click("#gb-save-btn")
                page.wait_for_timeout(500)
                self.assertEqual(page.locator("#sstats-gender-backfill-btn").count(), 0, "Button must hide once 12/12 filled")
                browser.close()
        finally:
            srv.shutdown()
            srv.server_close()
            for k, v in orig_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
            tmp_obj.cleanup()


if __name__ == "__main__":
    unittest.main()
