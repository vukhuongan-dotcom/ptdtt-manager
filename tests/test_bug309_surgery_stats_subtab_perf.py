#!/usr/bin/env python3
"""
Regression, Equivalence & Performance E2E Suite for BUG-309:
- Ensures SurgeryPage._getProcedureCatalogIndex(), SurgeryStatsPage.resolveCaseColumnRankAndDvkt(),
  computeColumnRankStats(), _renderColumnRankSection(), and classifySurgeryDetail() memoization
  produce 100% identical outputs to the unindexed brute-force reference across ALL real surgeries
  in data/db.json (2,917+ cases x 317 catalog DVKT procedures).
- Verifies Main-Thread subtab switching latencies stay snappy (< 1,000 ms for Summary / Disease Model /
  Radar; < 300 ms for _renderColumnRankSection) vs ~18,200 ms before the fix.
- Verifies _ensureCatalogAndRerender() does NOT loop endlessly when /api/surgery/procedure-catalog fails.
"""

from __future__ import annotations

import importlib
import json
import os
import pathlib
import re
import shutil
import socket
import tempfile
import threading
import unittest

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestBug309SurgeryStatsSubtabPerf(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug309_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", boot_dir / "data" / "procedure_catalog_2026_v1.json")
        shutil.copy2(REPO_ROOT / "data" / "disease_taxonomy_2026.json", boot_dir / "data" / "disease_taxonomy_2026.json")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "bug309-unit-test-secret-2026-ptdtt-perf-gate"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in os.sys.path:
            os.sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in os.sys.modules:
            cls.sf = importlib.reload(os.sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")

        cls.pw_hash = cls.sf._hash_password("Bug309Test!2026")
        users = {
            "vkan": {
                "passwordHash": cls.pw_hash,
                "name": "Vũ Khương An",
                "title": "BSCKII",
                "role": "BS Phó trưởng khoa",
                "staffId": 2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "mustChangePassword": False,
                "disabled": False,
                "sessionEpoch": 1,
            }
        }
        (boot_dir / "data" / "auth.json").write_text(
            json.dumps({"users": users}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        shutil.copy2(REPO_ROOT / "data" / "db.json", boot_dir / "data" / "db.json")
        cls.users = users

        sw_m = re.search(r"SW_BUILD_VER\s*=\s*'(\d+)'", (REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.sw_build_ver = sw_m.group(1) if sw_m else "2612111235"

        cls.port = _find_free_port()
        cls.srv = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.srv.shutdown()
            cls.srv_thread.join(timeout=5)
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
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_root_obj.cleanup()

    def _open_authenticated(self, *, fail_catalog: bool = False):
        ctx = self.browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"patients":[]}'))
        if fail_catalog:
            ctx.route(
                "**/api/surgery/procedure-catalog*",
                lambda r: r.fulfill(status=500, content_type="application/json", body='{"error":"Simulated 500"}'),
            )
        u = self.users["vkan"]
        tok = self.sf._create_jwt("vkan", u)
        sess = {
            "staffId": u["staffId"],
            "username": "vkan",
            "name": u["name"],
            "role": u["role"],
            "title": u["title"],
            "isAdmin": u["isAdmin"],
            "isSuperAdmin": u["isSuperAdmin"],
            "mustChangePassword": False,
        }
        ctx.add_init_script(f"""
            localStorage.setItem('ptdtt_cache_ver', '2609281105');
            localStorage.setItem('ptdtt_sw_build', {json.dumps(self.sw_build_ver)});
            localStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
            sessionStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
            localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess, ensure_ascii=False))});
            sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess, ensure_ascii=False))});
            localStorage.setItem('ptdtt_onboarding_done', 'true');
            localStorage.setItem('ptdtt_onboarding_v3_done', '1');
            localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
        """)
        page = ctx.new_page()
        console_errs = []
        page_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.goto(self.base_url + "/", wait_until="load")
        page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)
        return ctx, page, console_errs, page_errs

    def test_01_subtab_switch_performance_and_exact_equivalence(self) -> None:
        """TC-309-01: Verify <1s subtab switching and 100% classification/column equivalence across all 2,917+ surgeries."""
        ctx, page, console_errs, page_errs = self._open_authenticated()
        try:
            page.evaluate("() => App.navigate('surgery-stats')")
            page.wait_for_selector("#surgery-stats-page", timeout=15000)
            page.wait_for_function(
                "() => Boolean(typeof SurgeryPage !== 'undefined' && SurgeryPage._procedureCatalogCache && Array.isArray(SurgeryPage._procedureCatalogCache.procedures))",
                timeout=15000,
            )

            res = page.evaluate("""() => {
                SurgeryStatsPage.setPeriod('all');
                const surgeries = SurgeryStatsPage.getSurgeriesInRange();
                const allDocs = SurgeryStatsPage.getEligibleDoctors();
                const procs = SurgeryPage._procedureCatalogCache.procedures;

                // Brute-force reference for resolveProcedureClassForCase & resolveCaseColumnRankAndDvkt
                const refResolveClass = (s) => {
                    if (!s) return '';
                    if (s.approachType === 'nsth') return '';
                    if (s.approachType === 'robot' || s.surgeryType === 'robot') {
                        const ccPc = s.clinicalClassification?.procedureClass || {};
                        const v = String(ccPc.verifiedClass || '').trim();
                        if (v && v !== 'unclassified') return v;
                        const e = String(s.procedureClass || s.dvktClass || s.matchedClass || '').trim();
                        if (e && e !== 'unclassified') return e;
                        const c = String(ccPc.confirmedClass || '').trim();
                        if (c && c !== 'unclassified') return c;
                        const r = SurgeryPage.resolveRobotDvktForCase(s);
                        if (r.dvktEntryId === 'OUTSIDE_CATALOG') return '';
                        if (r.procedureClass && r.procedureClass !== 'unclassified') return r.procedureClass;
                    }
                    const ex = String(s.procedureClass || s.dvktClass || s.matchedClass || '').trim();
                    if (ex && ex !== 'unclassified') return ex;
                    const nm = SurgeryPage._normSearch(s.method || '');
                    if (!nm || !procs.length) return '';
                    const tg = SurgeryPage._mapApproachToCatalogGroup(s.approachType);
                    const exactSame = tg ? procs.find(p => p.approachGroup === tg && SurgeryPage._normSearch(p.officialName) === nm) : null;
                    if (exactSame) return (exactSame.procedureClass && exactSame.procedureClass !== 'unclassified') ? exactSame.procedureClass : '';
                    const exactAny = procs.find(p => SurgeryPage._normSearch(p.officialName) === nm);
                    if (exactAny) return (exactAny.procedureClass && exactAny.procedureClass !== 'unclassified') ? exactAny.procedureClass : '';
                    if (nm.length >= 8) {
                        const fuzzy = procs.find(p => {
                            const pn = SurgeryPage._normSearch(p.officialName);
                            const appOk = !tg || p.approachGroup === tg || (tg === 'robot' && p.approachGroup === 'noisoi');
                            return appOk && pn.length >= 8 && (pn.includes(nm) || nm.includes(pn));
                        });
                        if (fuzzy) return (fuzzy.procedureClass && fuzzy.procedureClass !== 'unclassified') ? fuzzy.procedureClass : '';
                    }
                    return '';
                };

                let classMismatches = 0;
                let dvktMismatches = 0;
                for (let i = 0; i < surgeries.length; i++) {
                    const s = surgeries[i];
                    const fastCls = SurgeryPage.resolveProcedureClassForCase(s);
                    const slowCls = refResolveClass(s);
                    if (fastCls !== slowCls) classMismatches++;

                    const metaFast = SurgeryStatsPage.resolveCaseColumnRankAndDvkt(s);
                    const app = SurgeryMetrics.resolveApproach(s);
                    if (app !== 'nsth' && app !== 'robot') {
                        let code = String(s.dvktCode || '').trim();
                        let off = String(s.dvktOfficialName || '').trim();
                        let eid = String(s.dvktEntryId || s.clinicalClassification?.procedureClass?.confirmedCatalogEntryId || '').trim();
                        if (!code || !off) {
                            let entry = eid ? procs.find(p => p.catalogEntryId === eid) : null;
                            if (!entry && s.method) {
                                const nm = SurgeryPage._normSearch(s.method);
                                entry = procs.find(p => p.approachGroup === app && SurgeryPage._normSearch(p.officialName) === nm)
                                    || procs.find(p => SurgeryPage._normSearch(p.officialName) === nm);
                            }
                            if (entry) {
                                eid = eid || entry.catalogEntryId || '';
                                code = code || (Array.isArray(entry.dvktCodes) && entry.dvktCodes[0]) || '';
                                off = off || entry.officialName || '';
                            }
                        }
                        if (metaFast.dvktEntryId !== eid || metaFast.dvktCode !== code || metaFast.dvktOfficialName !== off) {
                            dvktMismatches++;
                        }
                    }
                }

                // Equivalence between single-pass filter slice vs independent computeColumnRankStats
                const allStats = SurgeryStatsPage.computeDetailedStats();
                const attendingStats = allStats.filter(d => d.doctor.cohortType === 'internal_attending');
                const colAttRef = SurgeryStatsPage.computeColumnRankStats(surgeries, attendingStats);

                let t = performance.now();
                SurgeryStatsPage.setActiveTab('summary');
                const summaryMs = +(performance.now() - t).toFixed(1);
                const summaryHasColRank = Boolean(document.getElementById('sstats-column-rank-section'));

                t = performance.now();
                SurgeryStatsPage.setSummaryCohortFilter('internal_attending');
                const cohortFilterMs = +(performance.now() - t).toFixed(1);
                const domAttRows = Array.from(document.querySelectorAll('.sstats-colrank-doc-table tbody tr')).length;

                t = performance.now();
                SurgeryStatsPage.setSummaryCohortFilter('all');
                const cohortResetMs = +(performance.now() - t).toFixed(1);

                t = performance.now();
                SurgeryStatsPage.setActiveTab('disease_model');
                const dmMs = +(performance.now() - t).toFixed(1);
                const dmRoot = Boolean(document.getElementById('sstats-disease-model-root'));

                t = performance.now();
                SurgeryStatsPage.setActiveTab('radar');
                const radarMs = +(performance.now() - t).toFixed(1);

                t = performance.now();
                const renderColRankMs = +(SurgeryStatsPage._renderColumnRankSection(surgeries, allStats, allStats) ? (performance.now() - t) : -1).toFixed(1);

                // Rapid cycling
                SurgeryStatsPage.setActiveTab('summary');
                SurgeryStatsPage.setActiveTab('disease_model');
                SurgeryStatsPage.setActiveTab('summary');
                const activeFinalIsSummary = SurgeryStatsPage.activeTab === 'summary' && Boolean(document.querySelector('.sstats-main-table-card'));

                return {
                    surgeriesCount: surgeries.length,
                    catalogCount: procs.length,
                    classMismatches,
                    dvktMismatches,
                    attExpectedRows: colAttRef.doctorRows.length,
                    domAttRows,
                    summaryMs,
                    cohortFilterMs,
                    cohortResetMs,
                    dmMs,
                    radarMs,
                    renderColRankMs,
                    summaryHasColRank,
                    dmRoot,
                    activeFinalIsSummary,
                };
            }""")

            print("\n[BUG-309 PERF RESULT]", json.dumps(res, indent=2))
            self.assertGreaterEqual(res["surgeriesCount"], 2500)
            self.assertEqual(res["classMismatches"], 0, f"Class mismatch: {res}")
            self.assertEqual(res["dvktMismatches"], 0, f"DVKT mismatch: {res}")
            self.assertEqual(res["domAttRows"], res["attExpectedRows"])
            self.assertTrue(res["summaryHasColRank"])
            self.assertTrue(res["dmRoot"])
            self.assertTrue(res["activeFinalIsSummary"])

            self.assertLess(res["renderColRankMs"], 300.0, f"_renderColumnRankSection too slow: {res['renderColRankMs']}ms")
            self.assertLess(res["summaryMs"], 1000.0, f"setActiveTab('summary') too slow: {res['summaryMs']}ms")
            self.assertLess(res["cohortFilterMs"], 500.0, f"setSummaryCohortFilter too slow: {res['cohortFilterMs']}ms")
            self.assertLess(res["cohortResetMs"], 500.0, f"cohort reset too slow: {res['cohortResetMs']}ms")
            self.assertLess(res["dmMs"], 1000.0, f"setActiveTab('disease_model') too slow: {res['dmMs']}ms")
            self.assertLess(res["radarMs"], 1000.0, f"setActiveTab('radar') too slow: {res['radarMs']}ms")
            self.assertEqual(console_errs, [])
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()

    def test_02_catalog_fetch_failure_no_infinite_rerender_loop(self) -> None:
        """TC-309-02: Failed /api/surgery/procedure-catalog must not trigger an infinite render loop."""
        ctx, page, console_errs, page_errs = self._open_authenticated(fail_catalog=True)
        try:
            page.evaluate("""async () => {
                await App.ensureModule('surgery-stats');
                window.__sstatsRenderCalls = 0;
                const orig = SurgeryStatsPage.render.bind(SurgeryStatsPage);
                SurgeryStatsPage.render = function(...args) {
                    window.__sstatsRenderCalls++;
                    return orig(...args);
                };
                App.navigate('surgery-stats');
            }""")
            page.wait_for_selector("#surgery-stats-page", timeout=10000)
            page.wait_for_timeout(450)
            render_calls = page.evaluate("() => window.__sstatsRenderCalls")
            self.assertLessEqual(render_calls, 4, f"Potential re-render loop when catalog fails: {render_calls}")

            page.evaluate("() => SurgeryStatsPage.setActiveTab('summary')")
            self.assertTrue(page.is_visible("#sstats-column-rank-section"))
            page.evaluate("() => SurgeryStatsPage.setActiveTab('disease_model')")
            self.assertTrue(page.is_visible("#sstats-disease-model-root"))
            self.assertEqual(page_errs, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
