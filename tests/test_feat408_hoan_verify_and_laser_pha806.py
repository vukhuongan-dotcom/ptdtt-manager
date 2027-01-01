"""FEAT-408: Scoped column-verify access for BS. Le Van Hoan (#11),
PHA806 (MO-SUP-02, TT-ĐB) laser catalog, JS/approval engine rules,
and Playwright Desktop+Mobile Light/Dark QA.
"""

from __future__ import annotations

import importlib
import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import jwt as pyjwt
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


class TestFeat408HoanVerifyAndLaserPha806(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat408_")
        cls.tmp_root = pathlib.Path(cls.tmp_obj.name)
        cls.data_dir = cls.tmp_root / "data"
        cls.log_dir = cls.tmp_root / "log"
        cls.data_dir.mkdir(parents=True)
        cls.log_dir.mkdir(parents=True)
        (cls.data_dir / "backups").mkdir(parents=True)

        sample_db = {
            "staff": [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "Trưởng khoa", "excludeFromSchedule": False},
                {"id": 10, "name": "Trần Như Đức", "title": "BSCKI", "role": "Bác sĩ chính", "excludeFromSchedule": False},
                {"id": 11, "name": "Lê Văn Hoan", "title": "BSCKI", "role": "Bác sĩ chính", "excludeFromSchedule": False},
                {"id": 16, "name": "BSNT Test", "title": "BSNT", "role": "Bác sĩ học viên", "excludeFromSchedule": False},
            ],
            "departedStaff": [],
            "externalDoctors": [],
            "surgeries": [
                {
                    "id": 9001,
                    "date": "2026-12-20",
                    "patientName": "BN TEST A",
                    "gender": "Nam",
                    "birthYear": 1980,
                    "approachType": "mo",
                    "surgeryType": "yeucau",
                    "mainSurgeon": 11,
                    "diagnosis": "Trĩ độ III",
                    "method": "Phẫu thuật tạo hình mô trĩ bằng laser",
                },
                {
                    "id": 9002,
                    "date": "2026-12-21",
                    "patientName": "BN TEST B",
                    "gender": "Nữ",
                    "birthYear": 1985,
                    "approachType": "mo",
                    "surgeryType": "chuongtrinh",
                    "mainSurgeon": 11,
                    "diagnosis": "Rò hậu môn",
                    "method": "Phẫu thuật đóng đường rò hậu môn bằng laser",
                },
            ],
            "robotCases": [],
            "schedules": [],
            "reports7h": [],
            "reports16h": [],
            "plans": [],
            "shcmSchedule": [],
            "conferences": [],
            "nckhItems": [],
            "_revisions": {"surgeries": 1},
        }
        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                shutil.copy2(src, cls.data_dir / rel)

        (cls.data_dir / "db.json").write_text(json.dumps(sample_db, ensure_ascii=False), encoding="utf-8")

        cls.secret = "test-secret-feat408-isolated-ephemeral"
        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = cls.secret
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        import server_flask as sf_mod
        cls.sf = importlib.reload(sf_mod)
        import surgery_approval_engine as sae_mod
        cls.sae = sae_mod

        cls.port = _free_port()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        _wait_server(cls.base_url)

        cls.hoan_token = cls._make_legacy_token("lvhoan", "Lê Văn Hoan", 11)
        cls.duc_token = cls._make_legacy_token("tnduc", "Trần Như Đức", 10)

    @classmethod
    def tearDownClass(cls) -> None:
        if hasattr(cls, "server"):
            cls.server.shutdown()
            cls.server.server_close()
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    @classmethod
    def _make_legacy_token(cls, sub: str, name: str, staff_id: int) -> str:
        now = int(time.time())
        return pyjwt.encode(
            {
                "sub": sub,
                "name": name,
                "role": "Bác sĩ chính",
                "title": "BSCKI",
                "staffId": staff_id,
                "isAdmin": False,
                "isSuperAdmin": False,
                "sessionEpoch": 1,
                "iat": now,
                "exp": now + 3600,
            },
            cls.secret,
            algorithm="HS256",
        )

    def _http_json(self, method: str, path: str, token: str | None = None, body: dict | None = None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        req = Request(self.base_url + path, data=data, headers=headers, method=method)
        try:
            with urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except HTTPError as err:
            raw = err.read().decode("utf-8", errors="replace")
            try:
                parsed = json.loads(raw)
            except Exception:
                parsed = {"raw": raw}
            return err.code, parsed

    def test_01_catalog_and_templates(self) -> None:
        cat = json.loads((REPO_ROOT / "data" / "procedure_catalog_2026_v1.json").read_text(encoding="utf-8"))
        procs = cat["procedures"]
        self.assertEqual(len(procs), 322)
        entry = next((p for p in procs if p.get("catalogEntryId") == "MO-SUP-02"), None)
        self.assertIsNotNone(entry)
        self.assertEqual(entry["dvktCodes"], ["PHA806"])
        self.assertEqual(entry["procedureClass"], "TT-ĐB")
        self.assertEqual(entry["priceBHYT"], 0)
        self.assertEqual(entry["priceDV"], 10706000)

        t_lhp = next((t for t in cat["clinicalProcedureTemplates"] if t.get("id") == "STD-MO-01C"), None)
        t_filac = next((t for t in cat["clinicalProcedureTemplates"] if t.get("id") == "STD-MO-07B"), None)
        self.assertEqual(t_lhp["dvktEntryId"], "MO-SUP-02")
        self.assertEqual(t_filac["dvktEntryId"], "MO-SUP-02")
        self.assertIn("lazer", t_lhp["methodKeywords"])
        self.assertIn("filac", t_filac["methodKeywords"])

    def test_02_approval_engine_ttdb_rules(self) -> None:
        cat = json.loads((REPO_ROOT / "data" / "procedure_catalog_2026_v1.json").read_text(encoding="utf-8"))
        db = {"staff": [{"id": 11, "name": "Lê Văn Hoan"}, {"id": 16, "name": "BSNT"}], "externalDoctors": []}
        att = self.sae.evaluate_column_compliance(
            cat, db,
            main_surgeon_id=11,
            approach_type="mo",
            surgery_date="2026-12-20",
            confirmed_catalog_id="MO-SUP-02",
            confirmed_class="TT-ĐB",
        )
        self.assertEqual(att["systemCheck"], "within_column")
        self.assertEqual(att["columnStepDelta"], 0)

        tr = self.sae.evaluate_column_compliance(
            cat, db,
            main_surgeon_id=16,
            approach_type="mo",
            surgery_date="2026-12-20",
            confirmed_catalog_id="MO-SUP-02",
            confirmed_class="TT-ĐB",
        )
        self.assertEqual(tr["systemCheck"], "invalid_trainee_main_surgeon")

    def test_03_backend_scoped_auth_and_batch_undo(self) -> None:
        st, me_hoan = self._http_json("GET", "/api/auth/me", token=self.hoan_token)
        self.assertEqual(st, 200)
        self.assertTrue(me_hoan["canVerifyColumns"])
        self.assertFalse(me_hoan["isAdmin"])

        st, me_duc = self._http_json("GET", "/api/auth/me", token=self.duc_token)
        self.assertEqual(st, 200)
        self.assertFalse(me_duc["canVerifyColumns"])

        # Regular attending denied column-verify batch
        st, _ = self._http_json(
            "POST",
            "/api/surgeries/column-verify/batch",
            token=self.duc_token,
            body={"updates": [{"id": 9001, "dvktEntryId": "MO-SUP-02", "source": "single_review"}]},
        )
        self.assertEqual(st, 403)

        # lvhoan denied general admin endpoint
        st, _ = self._http_json("GET", "/api/telemetry/summary", token=self.hoan_token)
        self.assertEqual(st, 403)

        # lvhoan can apply batch with MO-SUP-02 (TT-ĐB)
        st, res = self._http_json(
            "POST",
            "/api/surgeries/column-verify/batch",
            token=self.hoan_token,
            body={
                "batchId": "cv-test-pha806",
                "updates": [
                    {"id": 9001, "dvktEntryId": "MO-SUP-02", "source": "batch_cluster"},
                    {"id": 9002, "dvktEntryId": "MO-SUP-02", "source": "batch_cluster"},
                ],
            },
        )
        self.assertEqual(st, 200, res)
        self.assertEqual(res.get("updatedCount"), 2)

        db_after = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        for row in db_after["surgeries"]:
            self.assertEqual(row["dvktEntryId"], "MO-SUP-02")
            self.assertEqual(row["dvktCode"], "PHA806")
            self.assertEqual(row["procedureClass"], "TT-ĐB")

        # lvhoan can undo
        st, undo_res = self._http_json(
            "POST",
            "/api/surgeries/column-verify/undo",
            token=self.hoan_token,
            body={"batchId": "cv-test-pha806"},
        )
        self.assertEqual(st, 200, undo_res)
        db_restored = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        for row in db_restored["surgeries"]:
            self.assertIn(row.get("dvktEntryId"), (None, ""))

    def test_04_js_ttdb_no_overcol_and_laser_top1(self) -> None:
        script = r"""
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = process.argv[1];
const cat = JSON.parse(fs.readFileSync(path.join(root, 'data/procedure_catalog_2026_v1.json'), 'utf8'));

const sandbox = {
  console,
  Utils: { escapeHtml: s => String(s == null ? '' : s) },
  Store: { getAll: () => [], get: () => null },
  Auth: { getSession: () => ({ staffId: 11, username: 'lvhoan', isAdmin: false }) },
  App: { isAdmin: () => false },
  SurgeryMetrics: { resolveApproach: s => s.approachType || 'mo' },
  document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} },
  window: {},
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  setTimeout, clearTimeout, setInterval, clearInterval,
};
vm.createContext(sandbox);

for (const rel of ['js/surgery.js', 'js/surgery-stats.js', 'js/sstats-summary.js', 'js/sstats-column-verify.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), sandbox, { filename: rel });
}

sandbox.__cat408 = cat;
vm.runInContext(`
  SurgeryPage._procedureCatalogCache = __cat408;
  const ev = SurgeryPage.evaluateCaseColumnStatus({
    id: 1,
    date: '2026-12-20',
    approachType: 'mo',
    mainSurgeon: 11,
    dvktEntryId: 'MO-SUP-02',
    dvktCode: 'PHA806',
    procedureClass: 'TT-ĐB',
  });
  if (ev.isOverColumn !== false) throw new Error('Expected isOverColumn=false for TT-ĐB, got ' + JSON.stringify(ev));
  if (!ev.procClassHtml.includes('surg-proc-class-badge--ttdb')) throw new Error('Missing ttdb badge: ' + ev.procClassHtml);

  const lhpSugg = SurgeryPage._suggestTopStandardDvkt('Phẫu thuật tạo hình mô trĩ bằng laser', 'Trĩ độ III', 'mo', 5);
  if (!lhpSugg.length || lhpSugg[0].catalogEntryId !== 'MO-SUP-02') {
    throw new Error('Expected MO-SUP-02 Top-1 for LHP, got ' + JSON.stringify(lhpSugg.slice(0, 3)));
  }
  const filacSugg = SurgeryPage._suggestTopStandardDvkt('Phẫu thuật đóng đường rò hậu môn bằng laser', 'Rò hậu môn', 'mo', 5);
  if (!filacSugg.length || filacSugg[0].catalogEntryId !== 'MO-SUP-02') {
    throw new Error('Expected MO-SUP-02 Top-1 for FiLaC, got ' + JSON.stringify(filacSugg.slice(0, 3)));
  }

  const buckets = SurgeryStatsPage.COLUMN_RANK_BUCKETS;
  if (!buckets.includes('TT-ĐB')) throw new Error('COLUMN_RANK_BUCKETS missing TT-ĐB');
  if (SurgeryStatsPage._normalizeRankBucket('TT-ĐB') !== 'TT-ĐB') throw new Error('normalizeRankBucket failed');
  if (SurgeryStatsPage._rankSlug('TT-ĐB') !== 'ttdb') throw new Error('rankSlug failed');
  if (buckets.indexOf('TT-ĐB') !== buckets.indexOf('PT-III') + 1) throw new Error('TT-ĐB should sit right after PT-III');
  console.log('JS_FEAT408_OK');
`, sandbox);
"""
        proc = subprocess.run(["node", "-e", script, str(REPO_ROOT)], capture_output=True, text=True, timeout=20)
        self.assertEqual(proc.returncode, 0, f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}")
        self.assertIn("JS_FEAT408_OK", proc.stdout)

    def test_05_playwright_lvhoan_scoped_ui_desktop_and_mobile(self) -> None:
        errors: list[str] = []
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for vp_name, vp, theme in [
                ("desktop-light", {"width": 1280, "height": 800}, "light"),
                ("mobile-dark", {"width": 390, "height": 844}, "dark"),
            ]:
                ctx = browser.new_context(viewport=vp)
                ctx.add_init_script(
                    f"""(() => {{
                        localStorage.setItem('ptdtt_jwt', {json.dumps(self.hoan_token)});
                        localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
                        localStorage.setItem('ptdtt_disable_tutorials', '1');
                        localStorage.setItem('ptdtt_onboarding_done', 'true');
                        localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
                        localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                        localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed', '1');
                        localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');
                        if (document.documentElement) document.documentElement.setAttribute('data-theme', {json.dumps(theme)});
                    }})();"""
                )
                page = ctx.new_page()
                page.on("pageerror", lambda e, n=vp_name: errors.append(f"{n}:pageerror:{e}"))
                page.goto(self.base_url + "/", wait_until="domcontentloaded")
                page.wait_for_selector("#main-content", timeout=15000)
                page.wait_for_function("() => typeof App !== 'undefined' && typeof Auth !== 'undefined' && Auth.canVerifyColumns()", timeout=15000)
                page.wait_for_timeout(300)

                nav_info = page.evaluate("""() => {
                    const el = document.getElementById('nav-surgery-stats');
                    return {
                        exists: Boolean(el),
                        display: el ? el.style.display : null,
                        text: el ? el.textContent.trim() : null,
                    };
                }""")
                self.assertTrue(nav_info["exists"], f"{vp_name}: missing #nav-surgery-stats")
                self.assertNotEqual(nav_info["display"], "none", f"{vp_name}: nav hidden for lvhoan")
                self.assertEqual(nav_info["text"], "Xác minh cột", f"{vp_name}: wrong nav label {nav_info}")

                page.evaluate("() => App.navigate('surgery-stats')")
                page.wait_for_selector("#sstats-column-verify-root", timeout=15000)

                tabs = page.evaluate("""() => {
                    return Array.from(document.querySelectorAll('.sstats-view-tab')).map(t => t.dataset.sstatsTab);
                }""")
                self.assertEqual(tabs, ["column_verify"], f"{vp_name}: expected only column_verify tab, got {tabs}")

                # Trying to switch to overview must stay locked to column_verify
                page.evaluate("() => SurgeryStatsPage.setActiveTab('overview')")
                active_tab = page.evaluate("() => SurgeryStatsPage.activeTab")
                self.assertEqual(active_tab, "column_verify", f"{vp_name}: escaped verifier-only lock!")

                # Confirm no horizontal overflow on mobile
                if vp["width"] <= 420:
                    ov = page.evaluate("() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1")
                    self.assertFalse(ov, f"{vp_name}: horizontal overflow detected")

                ctx.close()
            browser.close()
        self.assertEqual(errors, [], f"Playwright page errors: {errors}")


if __name__ == "__main__":
    unittest.main()
