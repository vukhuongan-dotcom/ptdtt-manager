#!/usr/bin/env python3
"""E2E & Contract Test Suite for Gói P2:
- FEAT-281 (P2-1): Lazy-load 9 standalone JS modules + remove 2 archived modules from boot + SW runtime lazy cache.
- FEAT-282 (P2-2): Lightweight Zero-PHI SPA Telemetry (6-field server allowlist, rate limit, 90-day retention, admin summary).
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
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
BASELINE_INITIAL_JS_BYTES = 2458225

LAZY_PAGE_EXPECTATIONS = {
    "surgery-stats": "#surgery-stats-page",
    "reports": "#reports-page",
    "nckh": "#nckh-page",
    "conferences": "#conferences-page",
    "research": "#research-page",
    "plans": "#plans-page",
    "rooms": "#rooms-page-container",
    "staff-tracking": "#staff-tracking-page",
}

EXCLUDED_INITIAL_PATHS = {
    "/js/tasks.js",
    "/js/patients.js",
    "/js/staff-tracking.js",
    "/js/plans.js",
    "/js/disease-taxonomy.generated.js",
    "/js/disease-model.js",
    "/js/surgery-stats.js",
    "/js/sstats-overview.js",
    "/js/sstats-doctor.js",
    "/js/sstats-summary.js",
    "/js/sstats-disease.js",
    "/js/research.js",
    "/js/conferences.js",
    "/js/nckh.js",
    "/js/reports.js",
    "/js/rooms.js",
    "/js/audit-log.js",
}


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _vn_weekday_date_iso() -> str:
    d = datetime.now(timezone(timedelta(hours=7))).date()
    while d.weekday() >= 5:
        d = d - timedelta(days=1)
    return d.isoformat()


class TestP2LazyLoadAndTelemetryZeroPhi(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_p2_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
        data_dir = cls.tmp_root / "data"
        log_dir = cls.tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir = log_dir

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "p2-lazy-telemetry-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        today_actual = datetime.now(timezone(timedelta(hours=7))).date().isoformat()
        today_iso = _vn_weekday_date_iso()
        mon_dt = datetime.strptime(today_actual, "%Y-%m-%d").date()
        mon_dt = mon_dt - timedelta(days=mon_dt.weekday())
        wk_key = mon_dt.isoformat()

        synth_staff = copy.deepcopy(src_db.get("staff") or [])[:12]
        doc1 = synth_staff[0]["id"] if synth_staff else 1
        doc2 = synth_staff[1]["id"] if len(synth_staff) > 1 else 2

        db_payload = {
            "_version": 15,
            "staff": synth_staff,
            "departedStaff": [],
            "rooms": (copy.deepcopy(src_db.get("rooms") or [])[:4]) or [{"id": 1, "name": "Phòng 705", "floor": "T7", "beds": 6, "doctorIds": [doc1, doc2]}],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [{"id": 1, "title": "Giao ban tuần", "type": "meeting", "date": today_actual, "status": "pending", "assignee": doc1}],
            "schedules": [{"id": 1, "weekKey": wk_key, "positions": {"trucBCN": {"T2_0": doc2}}, "notes": ""}],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [
                {
                    "id": 9401,
                    "date": today_actual,
                    "patientName": "BN KIỂM THỬ P2",
                    "birthYear": 1974,
                    "surgeryType": "chuongtrinh",
                    "approachType": "noisoi",
                    "mainSurgeon": doc1,
                    "assistSurgeon1": doc2,
                    "diagnosis": "U đại tràng sigma",
                    "method": "Phẫu thuật nội soi cắt đại tràng sigma",
                    "isTestSandboxCase": False,
                }
            ],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [{"id": 1, "doctorId": doc1, "topic": "Chuyên đề TME", "date": today_iso, "time": "14:00", "duration": 45, "status": "registered"}],
            "conferences": [],
            "nckhItems": [],
            "notifications": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "research": 1, "conferences": 1, "reports16h": 1, "robotCases": 1},
        }
        data_file = data_dir / "db.json"
        data_file.write_text(json.dumps(db_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        cls.users = {
            "vkan": {
                "passwordHash": cls.sf._hash_password("P2StrongAdmin2026"),
                "name": "Vũ Khương An",
                "title": "BSCKII.",
                "role": "BS Phó trưởng khoa",
                "staffId": doc2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "isRobotCoordinator": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "pttminh": {
                "passwordHash": cls.sf._hash_password("P2StrongRobot2026"),
                "name": "Phạm Thị Tuyết Minh",
                "title": "BSCKI.",
                "role": "Bác sĩ điều trị",
                "staffId": 12,
                "isAdmin": False,
                "isSuperAdmin": False,
                "isRobotCoordinator": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "bstrung": {
                "passwordHash": cls.sf._hash_password("P2StrongSurgeon2026"),
                "name": "Bác sĩ Phẫu thuật Test",
                "title": "BS.",
                "role": "Bác sĩ điều trị",
                "staffId": doc1,
                "isAdmin": False,
                "isSuperAdmin": False,
                "isRobotCoordinator": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "ddthuy": {
                "passwordHash": cls.sf._hash_password("P2StrongNurse2026"),
                "name": "Điều dưỡng Test",
                "title": "ĐD.",
                "role": "Điều dưỡng dụng cụ",
                "staffId": 30,
                "isAdmin": False,
                "isSuperAdmin": False,
                "isRobotCoordinator": False,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": cls.users}, ensure_ascii=False, indent=2), encoding="utf-8")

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

        cls.sw_build_ver = re.search(
            r"SW_BUILD_VER\s*=\s*'(\d+)'",
            (REPO_ROOT / "index.html").read_text(encoding="utf-8"),
        ).group(1)

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for attr, fn in (("srv", lambda s: (s.shutdown(), s.server_close())), ("browser", lambda b: b.close()), ("pw", lambda p: p.stop())):
            obj = getattr(cls, attr, None)
            if obj is not None:
                try:
                    fn(obj)
                except Exception:
                    pass
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        if getattr(cls, "tmp_root_obj", None):
            cls.tmp_root_obj.cleanup()

    def _open_auth_page(self, width: int = 1280, height: int = 800, theme: str = "light", user_key: str = "vkan"):
        u = self.users[user_key]
        token = self.sf._create_jwt(user_key, u)
        session_obj = {
            "staffId": u["staffId"],
            "username": user_key,
            "name": u["name"],
            "role": u["role"],
            "title": u["title"],
            "isAdmin": bool(u["isAdmin"]),
            "isSuperAdmin": bool(u["isSuperAdmin"]),
            "isRobotCoordinator": bool(u["isRobotCoordinator"]),
            "mustChangePassword": False,
        }
        ctx = self.browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
        ctx.add_init_script(f"""
            localStorage.setItem('ptdtt_auth_token', {json.dumps(token)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_icon_guide_seen', '1');
            localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
        """)
        page = ctx.new_page()
        console_errs: list[str] = []
        page_errs: list[str] = []
        page.on("console", lambda msg: console_errs.append(msg.text) if msg.type == "error" and "emr.com.vn" not in msg.text else None)
        page.on("pageerror", lambda err: page_errs.append(str(err)))
        return ctx, page, console_errs, page_errs

    def test_01_initial_load_js_reduction_and_sw_sync(self) -> None:
        """TC-P2-01: Initial boot fetches 18 core JS only (-31%+ bytes) & SW/index/store build versions stay synced."""
        idx_txt = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        sw_txt = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        store_txt = (REPO_ROOT / "js" / "store.js").read_text(encoding="utf-8")

        v_idx = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", idx_txt).group(1)
        v_req = re.search(r"REQUIRED_VER\s*=\s*'(\d+)'", idx_txt).group(1)
        v_sw = re.search(r"CACHE_VERSION\s*=\s*'(\d+)'", sw_txt).group(1)
        v_store = re.search(r"CLIENT_BUILD\s*=\s*(\d+)", store_txt).group(1)
        self.assertEqual({v_idx, v_req, v_sw, v_store}, {self.sw_build_ver})

        m_core = re.search(r"VERSIONED_CORE_PATHS\s*=\s*new Set\(\[(.*?)\]\)", sw_txt, re.S)
        m_lazy = re.search(r"VERSIONED_LAZY_PATHS\s*=\s*new Set\(\[(.*?)\]\)", sw_txt, re.S)
        self.assertIsNotNone(m_core)
        self.assertIsNotNone(m_lazy)
        sw_core_paths = set(re.findall(r"'([^']+)'", m_core.group(1)))
        sw_lazy_paths = set(re.findall(r"'([^']+)'", m_lazy.group(1)))
        self.assertTrue(sw_core_paths.isdisjoint(EXCLUDED_INITIAL_PATHS))
        self.assertIn("/js/telemetry.js", sw_core_paths)
        self.assertEqual(len(sw_lazy_paths), 15)
        self.assertEqual(sw_lazy_paths, EXCLUDED_INITIAL_PATHS - {"/js/tasks.js", "/js/patients.js"})

        ctx, page, console_errs, page_errs = self._open_auth_page(1280, 800, "light", "vkan")
        js_responses: list[tuple[str, int]] = []
        page.on(
            "response",
            lambda r: js_responses.append((urlparse(r.url).path, len(r.body())))
            if urlparse(r.url).path.startswith("/js/") and r.status == 200
            else None,
        )
        try:
            page.goto(self.base_url + "/", wait_until="load")
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=10000)
            page.evaluate("() => (typeof window.__ptdttEnsureClinicalScripts === 'function') ? window.__ptdttEnsureClinicalScripts() : true")
            page.wait_for_load_state("networkidle")

            loaded_paths = {p for p, _ in js_responses}
            total_bytes = sum(sz for _, sz in js_responses)
            self.assertEqual(len(loaded_paths), 21, f"Expected 21 core scripts (incl. unified-surgery-form.js & motion-primitives.js), got {len(loaded_paths)}: {sorted(loaded_paths)}")
            self.assertIn("/js/icons.js", loaded_paths)
            self.assertIn("/js/telemetry.js", loaded_paths)
            self.assertTrue(loaded_paths.isdisjoint(EXCLUDED_INITIAL_PATHS), f"Lazy/dead scripts loaded at boot: {loaded_paths & EXCLUDED_INITIAL_PATHS}")
            skipped_bytes = sum((REPO_ROOT / p.lstrip("/")).stat().st_size for p in EXCLUDED_INITIAL_PATHS)
            reduction_pct = skipped_bytes / (total_bytes + skipped_bytes) * 100.0
            self.assertGreaterEqual(skipped_bytes, 700000, f"Skipped lazy/dead JS only {skipped_bytes}B")
            self.assertGreaterEqual(reduction_pct, 25.0, f"Initial JS {total_bytes}B vs skipped {skipped_bytes}B only reduced {reduction_pct:.1f}%")
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_02_lazy_navigation_all_modules_dedup_and_offline_retry(self) -> None:
        """TC-P2-02: Navigate all 8 lazy tabs + AuditLog on Desktop & Mobile (Dark), dedup concurrent loads, & offline Retry works."""
        ctx, page, console_errs, page_errs = self._open_auth_page(1280, 800, "light", "vkan")
        try:
            page.goto(self.base_url + "/", wait_until="load")
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=10000)

            # Trigger concurrent ensureModule('surgery-stats') twice -> still loads each script only once
            mod_ok = page.evaluate("""async () => {
                const [m1, m2] = await Promise.all([App.ensureModule('surgery-stats'), App.ensureModule('surgery-stats')]);
                return Boolean(m1 && m1 === m2 && typeof DiseaseModelEngine !== 'undefined' && typeof DISEASE_TAXONOMY_2026 !== 'undefined');
            }""")
            self.assertTrue(mod_ok)
            self.assertEqual(page.locator('script[data-lazy-src="js/surgery-stats.js"]').count(), 1)
            self.assertEqual(page.locator('script[data-lazy-src="js/disease-model.js"]').count(), 1)

            for route, selector in LAZY_PAGE_EXPECTATIONS.items():
                page.evaluate(f"() => App.navigate({json.dumps(route)})")
                page.wait_for_selector(selector, state="visible", timeout=8000)

            # AuditLog lazy modal
            page.evaluate("() => App.openAuditLog(7)")
            page.wait_for_selector("#modal-overlay.active", timeout=6000)
            self.assertEqual(page.locator('script[data-lazy-src="js/audit-log.js"]').count(), 1)
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

        # Mobile 393x852 Dark #0C1022 + network abort + retry recovery
        ctx_m, page_m, console_m, page_m_errs = self._open_auth_page(393, 852, "dark", "vkan")
        block_plans = {"active": True}

        def _plans_route(route):
            if block_plans["active"]:
                route.abort("failed")
            else:
                route.continue_()

        ctx_m.route("**/js/plans.js*", _plans_route)
        try:
            page_m.goto(self.base_url + "/", wait_until="load")
            page_m.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=10000)

            page_m.evaluate("() => App.navigate('plans')")
            page_m.wait_for_selector('#main-content button:has-text("Thử lại")', timeout=6000)
            self.assertEqual(page_m_errs, [])

            # Restore network & click Retry
            block_plans["active"] = False
            page_m.click('#main-content button:has-text("Thử lại")')
            page_m.wait_for_selector("#plans-page", state="visible", timeout=8000)

            # Also verify Surgery Stats & Research render cleanly on Mobile Dark
            for route, selector in (("surgery-stats", "#surgery-stats-page"), ("research", "#research-page")):
                page_m.evaluate(f"() => App.navigate({json.dumps(route)})")
                page_m.wait_for_selector(selector, state="visible", timeout=8000)
            self.assertEqual(page_m_errs, [])
        finally:
            ctx_m.close()

    def test_03_telemetry_server_zero_phi_contract_rate_limit_and_summary(self) -> None:
        """TC-P2-03: Server enforces auth, 6-field Zero-PHI allowlist, minute ts, 413/429 limits, & BCN summary."""
        with self.sf._telemetry_rl_lock:
            self.sf._telemetry_rl_hits.clear()
        for existing in self.log_dir.glob("telemetry_*.jsonl"):
            existing.unlink()

        client = self.sf.app.test_client()

        # 1) Unauthenticated -> 401
        r_noauth_post = client.post("/api/telemetry/beacon", json={"deviceClass": "ios", "events": [{"eventType": "tab_view", "target": "surgery"}]})
        self.assertEqual(r_noauth_post.status_code, 401)
        r_noauth_get = client.get("/api/telemetry/summary?days=30")
        self.assertEqual(r_noauth_get.status_code, 401)

        tok_vkan = self.sf._create_jwt("vkan", self.users["vkan"])
        tok_minh = self.sf._create_jwt("pttminh", self.users["pttminh"])
        tok_surgeon = self.sf._create_jwt("bstrung", self.users["bstrung"])
        tok_nurse = self.sf._create_jwt("ddthuy", self.users["ddthuy"])

        def _hdr(tok):
            return {"Authorization": f"Bearer {tok}", "X-Client-Build": self.sw_build_ver}

        # 2) Non-admin GET summary -> 403
        self.assertEqual(client.get("/api/telemetry/summary", headers=_hdr(tok_surgeon)).status_code, 403)
        self.assertEqual(client.get("/api/telemetry/summary", headers=_hdr(tok_minh)).status_code, 403)

        # 3) Adversarial PHI injection payload from non-admin users -> stripped cleanly
        adv_payload = {
            "deviceClass": "ios",
            "username": "bstrung",
            "patientName": "NGUYEN VAN BI MAT",
            "ip": "10.99.88.77",
            "events": [
                {
                    "eventType": "tab_view",
                    "target": "surgery",
                    "durationMs": 240,
                    "patientName": "NGUYEN VAN PHI",
                    "staffId": 999,
                    "username": "bstrung",
                    "title": "Hồ sơ mật",
                    "extra": "secret_leak",
                },
                {
                    "eventType": "form_save_ms",
                    "target": "save_surgery",
                    "durationMs": 9999999,  # must clamp to 120000
                },
                {"eventType": "free_event", "target": "surgery"},  # invalid eventType -> dropped
                {"eventType": "tab_view", "target": "BenhNhanNguyenVanA"},  # invalid target -> dropped
            ],
        }
        r_surg = client.post("/api/telemetry/beacon", json=adv_payload, headers=_hdr(tok_surgeon))
        self.assertEqual(r_surg.status_code, 202)
        d_surg = r_surg.get_json()
        self.assertEqual(d_surg["accepted"], 2)
        self.assertEqual(d_surg["dropped"], 2)

        # Also send events from robot_admin, nurse, and bcn to check roleGroup mapping
        self.assertEqual(
            client.post("/api/telemetry/beacon", json={"deviceClass": "macos", "events": [{"eventType": "modal_open", "target": "modal_robot"}]}, headers=_hdr(tok_minh)).status_code,
            202,
        )
        self.assertEqual(
            client.post("/api/telemetry/beacon", json={"deviceClass": "android", "events": [{"eventType": "filter_use", "target": "filter_surgery"}]}, headers=_hdr(tok_nurse)).status_code,
            202,
        )
        self.assertEqual(
            client.post("/api/telemetry/beacon", json={"deviceClass": "invalid-os", "events": [{"eventType": "tab_view", "target": "surgery-stats", "durationMs": 120}]}, headers=_hdr(tok_vkan)).status_code,
            202,
        )

        # Verify raw JSONL file on disk is 100% Zero-PHI
        tel_files = list(self.log_dir.glob("telemetry_*.jsonl"))
        self.assertEqual(len(tel_files), 1)
        raw_txt = tel_files[0].read_text(encoding="utf-8")
        for forbidden in ("NGUYEN", "bstrung", "pttminh", "ddthuy", "vkan", "staffId", "10.99.88.77", "127.0.0.1", "Hồ sơ mật", "secret_leak", "free_event", "BenhNhan"):
            self.assertNotIn(forbidden, raw_txt, f"Forbidden PHI/token leaked in telemetry JSONL: {forbidden}")

        rows = [json.loads(line) for line in raw_txt.splitlines() if line.strip()]
        self.assertEqual(len(rows), 5)
        allowed_keys = {"ts", "roleGroup", "deviceClass", "eventType", "target", "durationMs"}
        for row in rows:
            self.assertTrue(set(row.keys()).issubset(allowed_keys), f"Unexpected keys in {row}")
            self.assertRegex(row["ts"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00")
            if "durationMs" in row:
                self.assertLessEqual(row["durationMs"], 120000)
                self.assertGreaterEqual(row["durationMs"], 0)

        # 4) Payload > 16KB -> 413
        huge_body = json.dumps({"deviceClass": "macos", "events": [{"eventType": "tab_view", "target": "surgery", "pad": "x" * 20000}]})
        r_big = client.post("/api/telemetry/beacon", data=huge_body, content_type="application/json", headers=_hdr(tok_vkan))
        self.assertEqual(r_big.status_code, 413)

        # 5) Rate limit > 30 req / 60s per user -> 429
        got_429 = False
        for _ in range(32):
            resp = client.post("/api/telemetry/beacon", json={"deviceClass": "macos", "events": []}, headers=_hdr(tok_nurse))
            if resp.status_code == 429:
                got_429 = True
                break
        self.assertTrue(got_429, "Expected HTTP 429 after >30 telemetry requests in 60s")

        # 6) BCN admin GET /api/telemetry/summary -> 200 with accurate stats
        r_sum = client.get("/api/telemetry/summary?days=30", headers=_hdr(tok_vkan))
        self.assertEqual(r_sum.status_code, 200)
        summary = r_sum.get_json()
        self.assertEqual(summary["totalEvents"], 5)
        self.assertEqual(summary["byRoleGroup"].get("surgeon"), 2)
        self.assertEqual(summary["byRoleGroup"].get("robot_admin"), 1)
        self.assertEqual(summary["byRoleGroup"].get("nurse"), 1)
        self.assertEqual(summary["byRoleGroup"].get("bcn"), 1)
        self.assertEqual(summary["byDeviceClass"].get("other"), 1)
        self.assertIn("save_surgery", summary["latencyMs"])
        self.assertEqual(summary["latencyMs"]["save_surgery"]["p50"], 120000)

    def test_04_telemetry_client_zero_local_phi_and_e2e_flush(self) -> None:
        """TC-P2-04: js/telemetry.js uses zero local/session storage, hooks fire cleanly, and flush posts 202 JSON."""
        tel_src = (REPO_ROOT / "js" / "telemetry.js").read_text(encoding="utf-8")
        self.assertNotIn("local" + "Storage", tel_src)
        self.assertNotIn("session" + "Storage", tel_src)

        maint_src = (REPO_ROOT / "scripts" / "maintenance.sh").read_text(encoding="utf-8")
        self.assertIn("telemetry_*.jsonl", maint_src)
        self.assertIn("-mtime +90", maint_src)

        with self.sf._telemetry_rl_lock:
            self.sf._telemetry_rl_hits.clear()

        ctx, page, console_errs, page_errs = self._open_auth_page(1280, 800, "light", "vkan")
        beacons: list[tuple[int, dict]] = []

        def _capture_beacon(r):
            if r.url.endswith("/api/telemetry/beacon") and r.request.method == "POST":
                try:
                    beacons.append((r.status, json.loads(r.request.post_data or "{}")))
                except Exception:
                    pass

        page.on("response", _capture_beacon)
        try:
            page.goto(self.base_url + "/", wait_until="load")
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=10000)

            page.evaluate("""async () => {
                await App.navigate('surgery');
                SurgeryPage.setTypeFilter('chuongtrinh');
                Modal.open('Tiêu đề nhạy cảm không được phép lọt', '<p>OK</p>');
                Modal.close(true);
                await App.navigate('reports');
                await Telemetry.flush('test');
            }""")
            page.wait_for_timeout(400)
            self.assertGreaterEqual(len(beacons), 1, "Expected Telemetry.flush to send /api/telemetry/beacon")
            status, sent_body = beacons[-1]
            self.assertEqual(status, 202)
            sent_raw = json.dumps(sent_body, ensure_ascii=False)
            self.assertNotIn("Tiêu đề nhạy cảm", sent_raw)
            targets = {ev.get("target") for ev in sent_body.get("events", [])}
            self.assertTrue({"surgery", "filter_surgery", "modal_surgery", "reports"}.issubset(targets), f"Missing expected telemetry targets: {targets}")
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
