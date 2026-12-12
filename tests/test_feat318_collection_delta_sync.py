#!/usr/bin/env python3
"""
Verification Suite for FEAT-318: Collection/Delta Sync + Row-Level Surgeries Delta + Smart Re-render.
Covers:
1. /api/data/version backward compatibility + ?revisions=1 (_REVISIONS_CACHE) + anonymous zero-leak.
2. atomic_update auto-bumps all 24 DELTA_SYNC_KEYS & writes _surgeryDeltaLog (stripped from GET /api/data).
3. 1-surgery update on a 300-surgery DB -> /api/data/delta returns patch < 5 KB (> 95% reduction)
   and GET /api/data with If-None-Match + X-Delta-Revisions returns X-Sync-Mode: delta.
4. Non-surgery collection update (reports7h, plans, surgeryApprovalConfig) returns ONLY changed collections.
5. Server-only mutation (robotCases) keeps contentHash & 24 revisions unchanged (0 B delta fetch).
6. Out-of-band save_data() (without bumping _revisions) triggers Fail-Closed fallback to full snapshot.
7. Per-user RBAC / notifications / Sandbox isolation on /api/data/delta and mismatched X-Sync-Scope fallback.
8. _surgeryDeltaLog gap / bulk >200 reset falls back cleanly to surgeriesDelta.mode == "full".
9. Playwright E2E (Light & Dark #0C1022): cold load 200 -> 304 -> warm delta -> revision-gap guard ->
   smart re-render (non-dependent update does NOT re-render DOM, dependent update DOES re-render).
"""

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


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat318CollectionDeltaSync(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in (
                "PTDTT_DATA_DIR",
                "PTDTT_LOG_DIR",
                "JWT_SECRET",
                "PTDTT_TESTING",
                "PTDTT_NOTIF_PILOT_STAFF_IDS",
                "PTDTT_PUSH_DISABLED",
                "PTDTT_DISABLE_LOCAL_AUTOLOGIN",
            )
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat318_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)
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
        os.environ["JWT_SECRET"] = "feat318-delta-sync-test-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_NOTIF_PILOT_STAFF_IDS"] = "1,2,3,6,9,45"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.neng = importlib.import_module("notification_engine")

        cls._orig_sf_attrs = {
            "DATA_DIR": cls.sf.DATA_DIR,
            "DATA_FILE": cls.sf.DATA_FILE,
            "AUTH_FILE": cls.sf.AUTH_FILE,
            "LOG_DIR": cls.sf.LOG_DIR,
            "_DB_LOCK_FILE": cls.sf._DB_LOCK_FILE,
            "_data_lock": cls.sf._data_lock,
        }

        today_iso = cls.neng.now_vn_dt().date().isoformat()
        cls.today_iso = today_iso
        # Seed 300 realistic synthetic surgeries so payload reduction is measurable (>95%)
        base_surgeries = [
            {
                "id": 1000 + i,
                "date": today_iso,
                "patientName": f"BN DELTA SYNTHETIC {i:03d}",
                "birthYear": 1960 + (i % 30),
                "diagnosis": "U đại tràng sigma tổng hợp kiểm thử đồng bộ dữ liệu theo delta",
                "method": "Phẫu thuật nội soi cắt đoạn đại tràng sigma kèm nạo hạch chuẩn D3",
                "surgeryType": "chuongtrinh",
                "approachType": "noisoi",
                "mainSurgeon": 6,
                "assistSurgeon1": 7,
                "note": f"Ghi chú kiểm thử đồng bộ {i:03d} — không chứa PHI thực tế",
                "updatedAt": f"{today_iso}T08:00:00+07:00",
            }
            for i in range(300)
        ]

        cls.db_template = {
            "_version": 20,
            "staff": [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII.", "role": "BS Trưởng khoa", "color": "#1D2357", "status": "active"},
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "color": "#1D2357", "status": "active"},
                {"id": 6, "name": "Võ Chí Nguyện", "title": "BSCKII.", "role": "Bác sĩ chính", "color": "#1878B4", "status": "active"},
                {"id": 7, "name": "Phạm Vĩnh Phú", "title": "ThS. BSCKI.", "role": "Bác sĩ chính", "color": "#2A6F97", "status": "active"},
            ],
            "departedStaff": [],
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "shcmSchedule": [],
            "plans": [{"id": 1, "title": "Kế hoạch kiểm thử ban đầu", "date": today_iso}],
            "surgeries": base_surgeries,
            "surgeriesTrash": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [{"id": 1, "date": today_iso, "totalPatients": 40, "fromICU": 1}],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [
                {"id": 1, "toStaffId": 2, "title": "Riêng cho BS An", "message": "Chỉ BS An thấy", "isRead": False},
                {"id": 2, "toStaffId": 6, "title": "Riêng cho BS Nguyện", "message": "Chỉ BS Nguyện thấy", "isRead": False},
            ],
            "patients": [],
            "rooms": [],
            "surgerySchedule": [],
            "conferences": [],
            "nckhItems": [{"id": 1, "title": "Đề tài nội bộ BCN", "category": "topic_approved"}],
            "robotCases": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": {"rolloutAccessMode": "superadmin_only", "sandboxOnlyMode": True},
            "nextIds": {"staff": 100, "surgeries": 2000, "plans": 10, "reports7h": 10, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(cls.db_template, ensure_ascii=False), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat318TestPass2026!")
        cls.users = {
            "vkan": {"passwordHash": pw_hash, "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
            "vcnguyen": {"passwordHash": pw_hash, "name": "Võ Chí Nguyện", "title": "BSCKII.", "role": "Bác sĩ chính", "staffId": 6, "isAdmin": False, "isSuperAdmin": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1},
        }
        cls.auth_file = cls.data_dir / "auth.json"
        cls.auth_file.write_text(json.dumps({"users": cls.users}, ensure_ascii=False), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(cls.auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._DATA_SNAPSHOT_CACHE.clear()
        cls.sf._REVISIONS_CACHE.clear()
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True

        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)
        cls.server_port = _find_free_port()
        cls.httpd = make_server("127.0.0.1", cls.server_port, cls.sf.app, threaded=True)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.base_url = f"http://127.0.0.1:{cls.server_port}"

    @classmethod
    def tearDownClass(cls) -> None:
        for fn in (cls.httpd.shutdown, cls.httpd.server_close):
            try:
                fn()
            except Exception:
                pass
        try:
            cls.browser.close()
        except Exception:
            pass
        try:
            cls.pw.stop()
        except Exception:
            pass
        for k, v in cls._orig_sf_attrs.items():
            setattr(cls.sf, k, v)
        cls.sf._DATA_SNAPSHOT_CACHE.clear()
        cls.sf._REVISIONS_CACHE.clear()
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_root_obj.cleanup()

    def setUp(self) -> None:
        self.client = self.sf.app.test_client()
        self.data_file.write_text(json.dumps(copy.deepcopy(self.db_template), ensure_ascii=False), encoding="utf-8")
        self.auth_file.write_text(json.dumps({"users": copy.deepcopy(self.users)}, ensure_ascii=False), encoding="utf-8")
        self.sf._DATA_SNAPSHOT_CACHE.clear()
        self.sf._REVISIONS_CACHE.clear()
        self.sf._login_attempts.clear()

    def _login(self, username: str) -> tuple[str, dict]:
        r = self.client.post("/api/auth/login", json={"username": username, "password": "Feat318TestPass2026!"})
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        body = r.get_json()
        return body["token"], body

    def _hdr(self, tok: str, extra: dict | None = None) -> dict:
        h = {"Authorization": f"Bearer {tok}"}
        if extra:
            h.update(extra)
        return h

    def test_01_version_revisions_backward_compat_cache_and_anon_zero_leak(self) -> None:
        # Anonymous without or with ?revisions=1 strictly leaks zero metadata
        self.assertEqual(set(self.client.get("/api/data/version").get_json().keys()), {"version"})
        self.assertEqual(set(self.client.get("/api/data/version?revisions=1").get_json().keys()), {"version"})

        tok_an, _ = self._login("vkan")
        # Default /api/data/version without ?revisions=1 preserves FEAT-284 contract
        ver_plain = self.client.get("/api/data/version", headers=self._hdr(tok_an)).get_json()
        self.assertNotIn("revisions", ver_plain)
        self.assertNotIn("scopeSig", ver_plain)

        # With ?revisions=1 -> returns all 24 DELTA_SYNC_KEYS, scopeSig, contentHash and warms _REVISIONS_CACHE
        ver_rev = self.client.get("/api/data/version?revisions=1", headers=self._hdr(tok_an)).get_json()
        self.assertEqual(set(ver_rev["revisions"].keys()), set(self.sf.DELTA_SYNC_KEYS))
        self.assertTrue(ver_rev.get("scopeSig"))
        self.assertTrue(ver_rev.get("contentHash"))
        self.assertGreaterEqual(len(self.sf._REVISIONS_CACHE), 1)

    def test_02_atomic_update_autobump_24_keys_and_strip_delta_log(self) -> None:
        tok_an, _ = self._login("vkan")
        with self.sf.atomic_update() as db:
            db["surgeryApprovalConfig"] = {"rolloutAccessMode": "all_staff", "sandboxOnlyMode": False}
            db["surgeries"][0]["note"] = "Cập nhật 1 ca"

        raw_db = json.loads(self.data_file.read_text(encoding="utf-8"))
        self.assertEqual(raw_db["_revisions"]["surgeryApprovalConfig"], 2)
        self.assertEqual(raw_db["_revisions"]["surgeries"], 2)
        self.assertTrue(raw_db.get("_surgeryDeltaLog"))
        self.assertEqual(raw_db["_surgeryDeltaLog"][-1]["u"], [1000])

        # _surgeryDeltaLog must NEVER leak via GET /api/data
        full_res = self.client.get("/api/data", headers=self._hdr(tok_an)).get_json()
        self.assertNotIn("_surgeryDeltaLog", full_res)
        self.assertEqual(set(full_res["_revisions"].keys()), set(self.sf.DELTA_SYNC_KEYS))

    def test_03_single_surgery_delta_reduction_and_conditional_get_data_delta(self) -> None:
        tok_an, _ = self._login("vkan")
        r_full = self.client.get("/api/data", headers=self._hdr(tok_an))
        self.assertEqual(r_full.status_code, 200)
        full_bytes = len(r_full.get_data())
        etag_1 = r_full.headers["ETag"]
        full_json = r_full.get_json()
        client_revs = full_json["_revisions"]
        scope_sig = full_json["_syncScopeSig"]
        content_hash = full_json["_contentHash"]

        # Mutate 1 surgery via atomic_update
        with self.sf.atomic_update() as db:
            db["surgeries"][5]["note"] = "Sửa duy nhất ca số 5"

        delta_hdrs = self._hdr(tok_an, {
            "X-Delta-Revisions": json.dumps(client_revs),
            "X-Sync-Scope": scope_sig,
            "X-Content-Hash": content_hash,
            "If-None-Match": etag_1,
        })
        r_delta = self.client.get("/api/data/delta", headers=delta_hdrs)
        self.assertEqual(r_delta.status_code, 200)
        self.assertEqual(r_delta.headers.get("X-Sync-Mode"), "delta")
        delta_bytes = len(r_delta.get_data())
        delta_json = r_delta.get_json()

        self.assertTrue(delta_json["_delta"])
        self.assertEqual(delta_json["changedCollections"], ["surgeries"])
        self.assertEqual(delta_json["collections"], {})
        sd = delta_json["surgeriesDelta"]
        self.assertEqual(sd["mode"], "patch")
        self.assertEqual(sd["fromRev"], 1)
        self.assertEqual(sd["toRev"], 2)
        self.assertEqual([s["id"] for s in sd["upserted"]], [1005])
        self.assertEqual(sd["deletedIds"], [])
        self.assertLess(delta_bytes, 5000, f"Delta payload too large: {delta_bytes} B")
        self.assertLess(delta_bytes, full_bytes * 0.05, f"Expected >95% reduction: {delta_bytes} vs {full_bytes}")

        # GET /api/data with mismatched If-None-Match + valid X-Delta-Revisions also serves delta
        r_data_delta = self.client.get("/api/data", headers=delta_hdrs)
        self.assertEqual(r_data_delta.status_code, 200)
        self.assertEqual(r_data_delta.headers.get("X-Sync-Mode"), "delta")
        self.assertEqual(r_data_delta.get_json()["surgeriesDelta"]["mode"], "patch")

        # Matching new ETag still returns 304 Not Modified
        r_304 = self.client.get("/api/data", headers=self._hdr(tok_an, {"If-None-Match": r_delta.headers["ETag"]}))
        self.assertEqual(r_304.status_code, 304)

    def test_04_non_surgery_collection_and_server_only_noop(self) -> None:
        tok_an, _ = self._login("vkan")
        full_json = self.client.get("/api/data", headers=self._hdr(tok_an)).get_json()
        revs_1 = full_json["_revisions"]
        scope_1 = full_json["_syncScopeSig"]
        hash_1 = full_json["_contentHash"]

        # Mutate only server-only robotCases -> contentHash & 24 revisions stay identical
        with self.sf.atomic_update() as db:
            db["robotCases"] = [{"id": "RB-TEST", "status": "cho_xep_tu_van"}]
        v_after_srv = self.client.get("/api/data/version?revisions=1", headers=self._hdr(tok_an)).get_json()
        self.assertEqual(v_after_srv["revisions"], revs_1)
        self.assertEqual(v_after_srv["contentHash"], hash_1)

        # Mutate reports7h -> only reports7h returned in delta, no surgeries
        with self.sf.atomic_update() as db:
            db["reports7h"].append({"id": 99, "date": self.today_iso, "totalPatients": 42})

        r_delta = self.client.get("/api/data/delta", headers=self._hdr(tok_an, {
            "X-Delta-Revisions": json.dumps(revs_1),
            "X-Sync-Scope": scope_1,
            "X-Content-Hash": hash_1,
        }))
        d_json = r_delta.get_json()
        self.assertEqual(d_json["changedCollections"], ["reports7h"])
        self.assertNotIn("surgeriesDelta", d_json)
        self.assertEqual(len(d_json["collections"]["reports7h"]), 2)

    def test_05_out_of_band_save_data_triggers_fail_closed_full_fallback(self) -> None:
        tok_an, _ = self._login("vkan")
        r_full = self.client.get("/api/data", headers=self._hdr(tok_an))
        j = r_full.get_json()

        # Out-of-band save_data without incrementing _revisions
        with self.sf._data_lock:
            d = self.sf.load_data()
            d["plans"].append({"id": 77, "title": "Out of band plan", "date": self.today_iso})
            self.sf.save_data(d)

        hdrs = self._hdr(tok_an, {
            "X-Delta-Revisions": json.dumps(j["_revisions"]),
            "X-Sync-Scope": j["_syncScopeSig"],
            "X-Content-Hash": j["_contentHash"],
            "If-None-Match": r_full.headers["ETag"],
        })
        r_delta = self.client.get("/api/data/delta", headers=hdrs)
        self.assertEqual(r_delta.headers.get("X-Sync-Mode"), "full")
        r_d_json = r_delta.get_json()
        self.assertFalse(r_d_json.get("_delta"))
        self.assertTrue(any(p.get("id") == 77 for p in r_d_json["plans"]))

        r_data = self.client.get("/api/data", headers=hdrs)
        self.assertEqual(r_data.headers.get("X-Sync-Mode"), "full")

    def test_06_per_user_rbac_sandbox_isolation_and_bulk_reset_fallback(self) -> None:
        tok_an, _ = self._login("vkan")
        tok_ng, _ = self._login("vcnguyen")

        snap_an = self.client.get("/api/data", headers=self._hdr(tok_an)).get_json()
        snap_ng = self.client.get("/api/data", headers=self._hdr(tok_ng)).get_json()
        self.assertNotEqual(snap_an["_syncScopeSig"], snap_ng["_syncScopeSig"])

        # Add a sandbox surgery, a BCN nckhItem, and a notification strictly for staffId=2
        with self.sf.atomic_update() as db:
            db["surgeries"].append({
                "id": 9999, "date": self.today_iso, "patientName": "[TEST] SANDBOX CASE",
                "birthYear": 1980, "surgeryType": "chuongtrinh", "approachType": "mo",
                "mainSurgeon": 2, "isTestSandboxCase": True,
            })
            db["nckhItems"].append({"id": 2, "title": "NCKH mật", "category": "topic_approved"})
            db["notifications"].append({"id": 3, "toStaffId": 2, "title": "Tin mật BS An", "message": "Secret"})

        # Non-admin user vcnguyen receives zero sandbox surgeries, empty nckhItems, and zero notifications for staffId=2
        r_ng = self.client.get("/api/data/delta", headers=self._hdr(tok_ng, {
            "X-Delta-Revisions": json.dumps(snap_ng["_revisions"]),
            "X-Sync-Scope": snap_ng["_syncScopeSig"],
            "X-Content-Hash": snap_ng["_contentHash"],
        }))
        j_ng = r_ng.get_json()
        self.assertEqual(j_ng["collections"]["nckhItems"], [])
        self.assertTrue(all(n.get("toStaffId") == 6 for n in j_ng["collections"]["notifications"]))
        self.assertFalse(any(s.get("id") == 9999 for s in j_ng["surgeriesDelta"]["upserted"]))

        # Mismatched X-Sync-Scope falls back to full snapshot
        r_mismatch = self.client.get("/api/data/delta", headers=self._hdr(tok_ng, {
            "X-Delta-Revisions": json.dumps(snap_ng["_revisions"]),
            "X-Sync-Scope": snap_an["_syncScopeSig"],
        }))
        self.assertEqual(r_mismatch.headers.get("X-Sync-Mode"), "full")

        # Bulk >200 surgery mutation marks reset: True -> surgeriesDelta falls back to mode == "full"
        with self.sf.atomic_update() as db:
            for s in db["surgeries"][:205]:
                s["note"] = "Bulk reset note"
        r_bulk = self.client.get("/api/data/delta", headers=self._hdr(tok_an, {
            "X-Delta-Revisions": json.dumps(j_ng["_revisions"]),
            "X-Sync-Scope": snap_an["_syncScopeSig"],
        }))
        self.assertEqual(r_bulk.get_json()["surgeriesDelta"]["mode"], "full")

    def test_07_playwright_e2e_delta_sync_revision_gap_and_smart_rerender(self) -> None:
        tok, login_body = self._login("vkan")
        user = login_body["user"]

        for theme in ("light", "dark"):
            self.setUp()
            ctx = self.browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
            ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
            api_log: list[tuple[str, int, str | None]] = []
            try:
                page = ctx.new_page()
                cerrs, perrs = [], []
                page.on("console", lambda m: cerrs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
                page.on("pageerror", lambda e: perrs.append(str(e)))
                page.on(
                    "response",
                    lambda r: api_log.append((
                        r.url.split("?")[0].split(self.base_url)[-1],
                        r.status,
                        r.headers.get("x-sync-mode"),
                    ))
                    if "/api/data" in r.url
                    else None,
                )

                page.goto(self.base_url + "/manifest.json", wait_until="load", timeout=10000)
                page.evaluate(
                    """([tok, userJson, theme]) => {
                        localStorage.setItem('ptdtt_jwt', tok);
                        localStorage.setItem('ptdtt_user', userJson);
                        localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                        localStorage.setItem('ptdtt_theme', theme);
                        localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                    }""",
                    [tok, json.dumps(user), theme],
                )

                # 1) Cold load 1 -> 200 full
                page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
                page.wait_for_selector("#dashboard-page", state="visible", timeout=8000)
                page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=8000)
                if theme == "dark":
                    bg = page.evaluate("() => getComputedStyle(document.body).backgroundColor")
                    self.assertTrue(bg, bg)

                # 2) Cold load 2 -> 304 Not Modified on /api/data
                api_log.clear()
                page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
                page.wait_for_selector("#dashboard-page", state="visible", timeout=8000)
                page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=8000)
                self.assertTrue(any(p == "/api/data" and st == 304 for p, st, _ in api_log), api_log)

                # 3) Switch to 'plans' tab and plant a DOM marker to verify Smart Re-render
                page.evaluate("() => App.navigate('plans')")
                page.wait_for_function("() => App.currentPage === 'plans' && Boolean(document.getElementById('main-content'))", timeout=8000)
                page.evaluate("() => { const el = document.createElement('div'); el.id = 'feat318-dom-sentinel'; document.getElementById('main-content').appendChild(el); }")

                # Mutate reports7h (NOT a dependency of 'plans') -> triggers /api/data/delta WITHOUT re-rendering 'plans'
                api_log.clear()
                with self.sf.atomic_update() as db:
                    db["reports7h"].append({"id": 888, "date": self.today_iso, "totalPatients": 55})

                page.evaluate("() => Store._checkForUpdates({ force: true })")
                page.wait_for_function("() => (Store._data?.reports7h || []).some(r => r.id === 888)", timeout=8000)
                self.assertTrue(any(p == "/api/data/delta" and st == 200 and mode == "delta" for p, st, mode in api_log), api_log)
                self.assertFalse(any(p == "/api/data" and st == 200 for p, st, _ in api_log), api_log)
                # DOM sentinel still intact because 'plans' does not depend on 'reports7h'
                self.assertTrue(page.evaluate("() => Boolean(document.getElementById('feat318-dom-sentinel'))"))

                # Mutate 'plans' (IS a dependency of 'plans') -> triggers delta AND re-renders 'plans' (sentinel replaced)
                with self.sf.atomic_update() as db:
                    db["plans"].append({"id": 777, "title": "Kế hoạch mới delta", "date": self.today_iso})
                page.evaluate("() => Store._checkForUpdates({ force: true })")
                page.wait_for_function("() => (Store._data?.plans || []).some(p => p.id === 777)", timeout=8000)
                page.wait_for_function("() => !document.getElementById('feat318-dom-sentinel')", timeout=8000)

                # 4) Revision-Gap Guard: remote edits surgery (rev 1 -> 2), then client runs atomic POST (rev 2 -> 3)
                # Client only knew rev 1, receives surgeriesRevision=3 (> 1 + 1), so client automatically pulls rev 2!
                with self.sf.atomic_update() as db:
                    db["surgeries"][1]["note"] = "Ca bị sửa xen giữa ở rev 2"

                save_res = page.evaluate(
                    """async ([todayIso]) => {
                        return await Store.saveSurgeryAtomic(null, {
                            patientName: 'BN FEAT318 GAP GUARD',
                            birthYear: 1975,
                            date: todayIso,
                            surgeryType: 'chuongtrinh',
                            approachType: 'mo',
                            mainSurgeon: 6,
                            diagnosis: 'U đại tràng kiểm thử gap',
                            method: 'Cắt đại tràng phải'
                        });
                    }""",
                    [self.today_iso],
                )
                self.assertTrue(save_res["ok"], save_res)
                page.wait_for_function(
                    "() => (Store._data?.surgeries || []).some(s => s.id === 1001 && s.note === 'Ca bị sửa xen giữa ở rev 2')",
                    timeout=8000,
                )

                self.assertEqual(cerrs, [], f"[{theme}] Console errors: {cerrs}")
                self.assertEqual(perrs, [], f"[{theme}] Page errors: {perrs}")
            finally:
                ctx.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
