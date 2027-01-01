"""End-to-end API + Playwright verification for FEAT-401:
Admin-only Tab 5 'Xác minh cột' in SurgeryStats + atomic batch/undo APIs +
separate 'Ngoài danh mục' row on Summary Column Rank table.
"""
from __future__ import annotations

import datetime
import importlib
import json
import os
import pathlib
import shutil
import socket
import stat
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


class TestFeat401ColumnVerificationTab(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat401_")
        cls.tmp_root = pathlib.Path(cls.tmp_obj.name)
        cls.data_dir = cls.tmp_root / "data"
        cls.log_dir = cls.tmp_root / "logs"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                shutil.copy2(src, cls.data_dir / rel)

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        base_day = datetime.date.today() - datetime.timedelta(days=10)
        def _d(offset: int) -> str:
            return (base_day - datetime.timedelta(days=offset)).isoformat()
        synth_surgeries = [
            # Non-sensitive clear clusters (should go to Queue 1)
            {"id": 401001, "date": _d(0), "patientName": "BN MAU A1", "birthYear": 1975, "gender": "Nam", "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Trĩ nội độ III", "method": "Phẫu thuật cắt trĩ bằng dao siêu âm", "mainSurgeon": 2, "assistSurgeon1": 9},
            {"id": 401002, "date": _d(1), "patientName": "BN MAU A2", "birthYear": 1980, "gender": "Nữ", "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Trĩ hỗn hợp", "method": "PT cắt trĩ bằng dao siêu âm", "mainSurgeon": 2, "assistSurgeon1": 9},
            {"id": 401003, "date": _d(2), "patientName": "BN MAU A3", "birthYear": 1970, "gender": "Nam", "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "Sỏi túi mật", "method": "PTNS cắt túi mật", "mainSurgeon": 6, "assistSurgeon1": 10},
            # Sensitive cases (must NEVER appear in Queue 1 — MUST go to Queue 2)
            {"id": 401010, "date": _d(3), "patientName": "BN RO 1", "birthYear": 1988, "gender": "Nam", "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Rò hậu môn phức tạp", "method": "Phẫu thuật cắt mô xơ đường rò", "mainSurgeon": 4, "assistSurgeon1": 10},
            {"id": 401011, "date": _d(4), "patientName": "BN TV 1", "birthYear": 1962, "gender": "Nam", "surgeryType": "yeucau", "approachType": "mo", "diagnosis": "Thoát vị bẹn trái nghẹt", "method": "Phẫu thuật Lichtenstein", "mainSurgeon": 6, "assistSurgeon1": 11},
            {"id": 401012, "date": _d(5), "patientName": "BN PH 1", "birthYear": 1968, "gender": "Nữ", "surgeryType": "chuongtrinh", "approachType": "noisoi", "diagnosis": "K trực tràng giữa", "method": "PTNS cắt trước thấp + mở hồi tràng ra da", "mainSurgeon": 1, "assistSurgeon1": 7},
            # Existing OUTSIDE_CATALOG case (must appear in 'Ngoài danh mục' row, NOT 'Chưa xếp loại')
            {"id": 401020, "date": _d(6), "patientName": "BN OUT 1", "birthYear": 1965, "gender": "Nam", "surgeryType": "chuongtrinh", "approachType": "mo", "diagnosis": "Thủ thuật đặc thù", "method": "Kỹ thuật đặc biệt ngoài danh mục", "mainSurgeon": 2, "assistSurgeon1": 9, "dvktEntryId": "OUTSIDE_CATALOG", "dvktOutsideReason": "Ngoài 322 DVKT BVBD"},
        ]

        synth_db = {
            "_version": 15,
            "staff": src_db.get("staff", []),
            "departedStaff": src_db.get("departedStaff", []),
            "rooms": [],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "surgeries": synth_surgeries,
            "surgeriesTrash": [],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [],
            "conferences": [],
            "nckhItems": [],
            "shcmSchedule": [],
            "shcmSettings": {},
            "patients": [],
            "specialTeams": [],
            "robotCases": [],
        }
        (cls.data_dir / "db.json").write_text(json.dumps(synth_db, ensure_ascii=False), encoding="utf-8")

        cls.jwt_secret = "feat401-column-verify-test-secret-2026-32bytes"
        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = cls.jwt_secret
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.port = _free_port()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        _wait_server(cls.base_url)

        now = datetime.datetime.now(datetime.timezone.utc)
        cls.admin_token = pyjwt.encode(
            {"sub": "vkan", "name": "BSCKII. Vũ Khương An", "role": "BS Phó trưởng khoa", "isAdmin": True, "isSuperAdmin": True, "staffId": 2, "sessionEpoch": 1, "exp": now + datetime.timedelta(hours=2), "iat": now},
            cls.jwt_secret,
            algorithm="HS256",
        )
        cls.staff_token = pyjwt.encode(
            {"sub": "tnduc", "name": "BSCKI. Trần Như Đức", "role": "Bác sĩ chính", "isAdmin": False, "isSuperAdmin": False, "staffId": 10, "sessionEpoch": 1, "exp": now + datetime.timedelta(hours=2), "iat": now},
            cls.jwt_secret,
            algorithm="HS256",
        )

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.server.shutdown()
            cls.server.server_close()
        except Exception:
            pass
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    def _api(self, method: str, path: str, token: str, body: dict | None = None) -> tuple[int, dict]:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
        req = Request(self.base_url + path, data=raw, method=method)
        req.add_header("Authorization", f"Bearer {token}")
        if raw is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urlopen(req, timeout=15) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))

    def _open_page(self, browser, width: int, height: int, token: str, theme: str = "light"):
        ctx = browser.new_context(viewport={"width": width, "height": height})
        ctx.add_init_script(
            f"""(() => {{
                localStorage.setItem('ptdtt_jwt', {json.dumps(token)});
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
        console_errors: list[str] = []
        page_errors: list[str] = []
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" and "emr.com.vn" not in m.text else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.goto(self.base_url, wait_until="networkidle")
        page.wait_for_selector("#main-content", timeout=15000)
        page.evaluate("(t) => document.documentElement.setAttribute('data-theme', t)", theme)
        return ctx, page, console_errors, page_errors

    def test_01_api_rbac_validation_batch_and_undo(self) -> None:
        # Non-admin denied
        st, _ = self._api("POST", "/api/surgeries/column-verify/batch", self.staff_token, {"updates": [{"id": 401001, "dvktEntryId": "MO-137"}]})
        self.assertEqual(st, 403)
        st, _ = self._api("POST", "/api/surgeries/column-verify/undo", self.staff_token, {"surgeryIds": [401001]})
        self.assertEqual(st, 403)

        # Invalid DVKT & short outside reason rejected
        st, _ = self._api("POST", "/api/surgeries/column-verify/batch", self.admin_token, {"updates": [{"id": 401001, "dvktEntryId": "BAD-999"}]})
        self.assertEqual(st, 422)
        st, _ = self._api("POST", "/api/surgeries/column-verify/batch", self.admin_token, {"updates": [{"id": 401001, "dvktEntryId": "OUTSIDE_CATALOG", "dvktOutsideReason": "abc"}]})
        self.assertEqual(st, 422)

        # Valid batch apply with backup
        st, res = self._api("POST", "/api/surgeries/column-verify/batch", self.admin_token, {
            "createBackup": True,
            "updates": [
                {"id": 401001, "dvktEntryId": "MO-137", "source": "batch_cluster", "ruleKey": "mo::cat tri bang dao sieu am"},
                {"id": 401002, "dvktEntryId": "MO-137", "source": "batch_cluster", "ruleKey": "mo::cat tri bang dao sieu am"},
            ],
        })
        self.assertEqual(st, 200)
        self.assertEqual(res["updatedCount"], 2)
        batch_id = res["batchId"]
        mode = stat.S_IMODE((self.data_dir / "db.json").stat().st_mode)
        self.assertEqual(mode, 0o644)
        backups = list((self.data_dir / "backups").glob("db_before_column_verify_*.json"))
        self.assertGreaterEqual(len(backups), 1)

        db_after = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        s1 = next(x for x in db_after["surgeries"] if x["id"] == 401001)
        self.assertEqual(s1["dvktEntryId"], "MO-137")
        self.assertTrue(s1["columnVerification"]["verified"])
        self.assertEqual(s1["columnVerification"]["batchId"], batch_id)

        # Undo batch restores exact previous state
        st, ures = self._api("POST", "/api/surgeries/column-verify/undo", self.admin_token, {"batchId": batch_id})
        self.assertEqual(st, 200)
        self.assertEqual(ures["restoredCount"], 2)
        db_restored = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        s1_r = next(x for x in db_restored["surgeries"] if x["id"] == 401001)
        self.assertIsNone(s1_r.get("dvktEntryId"))
        self.assertIsNone(s1_r.get("columnVerification"))

    def test_02_playwright_admin_nonadmin_3queues_summary_split_and_toggle(self) -> None:
        shot_dir = pathlib.Path(os.environ["FEAT401_SHOT_DIR"]) if os.environ.get("FEAT401_SHOT_DIR") else None
        if shot_dir:
            shot_dir.mkdir(parents=True, exist_ok=True)

        with sync_playwright() as p:
            browser = p.chromium.launch()

            # Non-admin is blocked from surgery-stats page and never sees Tab 5
            ctx_u, pg_u, errs_u, perrs_u = self._open_page(browser, 1440, 860, self.staff_token, "light")
            pg_u.evaluate("() => App.navigate('surgery-stats')")
            pg_u.wait_for_timeout(400)
            self.assertEqual(pg_u.locator("#surgery-stats-page").count(), 0)
            self.assertEqual(pg_u.locator("#sstats-tab-column-verify").count(), 0)
            self.assertEqual(perrs_u, [])
            self.assertEqual(errs_u, [])
            ctx_u.close()

            # Admin full flow on Light & Dark + Mobile
            ctx, page, errs, perrs = self._open_page(browser, 1440, 860, self.admin_token, "light")
            page.evaluate("() => App.navigate('surgery-stats')")
            page.wait_for_selector("#sstats-tab-column-verify", timeout=15000)
            page.wait_for_timeout(400)

            # Summary tab: 'Ngoài danh mục' row separate from 'Chưa xếp loại' + CTA visible
            page.evaluate("() => { SurgeryStatsPage.setPeriod('all'); SurgeryStatsPage.setActiveTab('summary'); }")
            page.wait_for_selector("#sstats-column-rank-section", timeout=15000)
            page.wait_for_timeout(300)
            dept_txt = page.locator(".sstats-colrank-dept-table").inner_text()
            self.assertIn("Ngoài danh mục", dept_txt)
            self.assertIn("Chưa xếp loại", dept_txt)
            self.assertTrue(page.locator("#sstats-colrank-verify-cta").is_visible())
            if shot_dir:
                page.screenshot(path=str(shot_dir / "feat401_summary_light.png"))

            # Click CTA -> Tab 5 Queue 1
            page.click("#sstats-colrank-verify-cta")
            page.wait_for_selector("#sstats-column-verify-root", timeout=15000)
            page.wait_for_timeout(300)

            # Verify sensitive cases NEVER enter Queue 1
            q1_text = page.locator(".sstats-cv-list").inner_text()
            self.assertNotIn("đường rò", q1_text.lower())
            self.assertNotIn("lichtenstein", q1_text.lower())
            self.assertNotIn("mở hồi tràng ra da", q1_text.lower())
            if shot_dir:
                page.screenshot(path=str(shot_dir / "feat401_queue1_light.png"))

            # Dark mode check on Queue 1
            page.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
            page.wait_for_timeout(200)
            if shot_dir:
                page.screenshot(path=str(shot_dir / "feat401_queue1_dark.png"))
            page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")

            # Queue 2: sensitive cases visible + hotkey '1' saves
            page.click("#sstats-cv-q-single")
            page.wait_for_timeout(250)
            q2_text = page.locator(".sstats-cv-list").inner_text()
            self.assertIn("Rò hậu môn", q2_text)
            self.assertIn("Thoát vị", q2_text)
            self.assertIn("Phối hợp nhiều PP", q2_text)
            if shot_dir:
                page.screenshot(path=str(shot_dir / "feat401_queue2_light.png"))

            # Dark mode check on Queue 2
            page.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
            page.wait_for_timeout(200)
            if shot_dir:
                page.screenshot(path=str(shot_dir / "feat401_queue2_dark.png"))

            # Approve Queue 1 cluster -> moves to Queue 3 -> undo batch restores it
            page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")
            page.click("#sstats-cv-q-batch")
            page.wait_for_selector(".sstats-cv-approve-one", timeout=10000)
            # FEAT-402: Verify cluster Outside Catalog button & bulkbar Outside Catalog button
            self.assertGreaterEqual(page.locator(".sstats-cv-cluster-outside-btn").count(), 1)
            self.assertTrue(page.locator("#sstats-cv-outside-selected-btn").is_visible())
            self.assertTrue(page.locator("#sstats-cv-outside-selected-btn").is_disabled())
            page.locator(".sstats-cv-cluster-outside-btn").first.click()
            page.wait_for_selector(".sstats-cv-modal-context", timeout=10000)
            page.locator(".sstats-cv-reason-chips button").first.click()
            page.click("#sstats-cv-outside-save-btn")
            page.wait_for_timeout(800)
            page.click("#sstats-cv-q-verified")
            page.wait_for_selector(".sstats-cv-undo-btn", timeout=10000)
            q3_outside_txt = page.locator(".sstats-cv-list").inner_text()
            self.assertIn("Ngoài danh mục BVBD", q3_outside_txt)
            page.locator(".sstats-cv-undo-btn").first.click()
            page.wait_for_timeout(800)
            page.click("#sstats-cv-q-batch")
            page.wait_for_selector(".sstats-cv-approve-one", timeout=10000)
            # Checkbox enables bulk Outside Catalog button
            page.locator(".sstats-cv-cluster-card input[type='checkbox']").first.check()
            page.wait_for_timeout(200)
            self.assertTrue(page.locator("#sstats-cv-outside-selected-btn").is_enabled())
            page.locator(".sstats-cv-cluster-card input[type='checkbox']").first.uncheck()
            page.wait_for_timeout(200)

            page.locator(".sstats-cv-approve-one").first.click()
            page.wait_for_timeout(800)
            page.click("#sstats-cv-q-verified")
            page.wait_for_selector(".sstats-cv-undo-btn", timeout=10000)
            page.locator(".sstats-cv-undo-btn").first.click()
            page.wait_for_timeout(800)
            page.click("#sstats-cv-q-batch")
            page.wait_for_selector(".sstats-cv-approve-one", timeout=10000)

            # FEAT-403: Condyloma / u sui variants must all suggest MO-154 (PT-II, CA0888) as top #1
            cond_top1 = page.evaluate("""() => {
                const cases = [
                    ['Phẫu thuật cắt đốt condyloma hậu môn', 'Condyloma hậu môn'],
                    ['Phẫu thuật cắt u nhú ống hậu môn (condylome)', 'Condyloma hậu môn'],
                    ['Cắt đốt Comdyloma', 'Comdyloma hậu môn'],
                    ['Phẫu thuật đốt sùi hậu môn', 'Condyloma hậu môn'],
                ];
                return cases.map(([m, d]) => {
                    const top = SurgeryPage._suggestTopStandardDvktScored(m, d, 'mo', 1);
                    return top && top[0] && top[0].entry ? top[0].entry.catalogEntryId : null;
                });
            }""")
            self.assertEqual(cond_top1, ["MO-154", "MO-154", "MO-154", "MO-154"])

            # FEAT-404: Ileostomy closure variants must suggest MO-074 (PT-I); colon HMNT stays MO-SUP-01
            ileo_top1 = page.evaluate("""() => {
                const cases = [
                    ['Mổ mở đóng hậu môn nhân tạo hồi tràng', 'Hậu môn nhân tạo hồi tràng/ K trực tràng đã mổ'],
                    ['Mổ mở đóng HMNT hồi tràng', 'Hồi tràng ra da/ K trực tràng đã mổ'],
                    ['Mổ mở đóng hậu môn nhân tạo', 'Hồi tràng ra da / K trực tràng đã mổ'],
                    ['Đóng mở thông ruột non', 'hậu môn nhân tạo hồi tràng/ K trực tràng đã mổ'],
                    ['Mổ mở đóng hậu môn nhân tạo', 'Hậu môn nhân tạo đại tràng sigma'],
                ];
                return cases.map(([m, d]) => {
                    const top = SurgeryPage._suggestTopStandardDvktScored(m, d, 'mo', 1);
                    return top && top[0] && top[0].entry ? top[0].entry.catalogEntryId : null;
                });
            }""")
            self.assertEqual(ileo_top1, ["MO-074", "MO-074", "MO-074", "MO-074", "MO-SUP-01"])

            # Toggle COLUMN_VERIFY_ENABLED = false hides tab & falls back cleanly
            page.evaluate("() => { SurgeryStatsPage.COLUMN_VERIFY_ENABLED = false; App.renderCurrentPage(); }")
            page.wait_for_timeout(200)
            self.assertEqual(page.locator("#sstats-tab-column-verify").count(), 0)
            self.assertEqual(page.evaluate("() => SurgeryStatsPage.activeTab"), "overview")
            self.assertEqual(perrs, [])
            self.assertEqual(errs, [])
            ctx.close()

            # Mobile 390x844 check (5 tabs 1 row, 0px horizontal overflow)
            ctx_m, pg_m, errs_m, perrs_m = self._open_page(browser, 390, 844, self.admin_token, "dark")
            pg_m.evaluate("() => App.navigate('surgery-stats')")
            pg_m.wait_for_selector("#sstats-tab-column-verify", timeout=15000)
            pg_m.wait_for_timeout(300)
            m_info = pg_m.evaluate("""() => {
                const tabs = Array.from(document.querySelectorAll('.sstats-view-tab'));
                const rs = tabs.map(t => t.getBoundingClientRect());
                return {
                    count: tabs.length,
                    sameRow: rs.every(r => Math.abs(r.top - rs[0].top) <= 4),
                    minH: Math.min(...rs.map(r => r.height)),
                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                };
            }""")
            self.assertEqual(m_info["count"], 5)
            self.assertTrue(m_info["sameRow"], f"5 tabs wrapped on 390px: {m_info}")
            self.assertGreaterEqual(m_info["minH"], 44.0)
            self.assertLessEqual(m_info["overflow"], 1)
            self.assertEqual(perrs_m, [])
            self.assertEqual(errs_m, [])
            ctx_m.close()

            browser.close()

    def test_03_bug405_quota_exceeded_and_stale_etag_self_heal(self) -> None:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True)
            delta_headers_seen: list[str | None] = []

            def _on_req(req):
                if "/api/data" in req.url and "/version" not in req.url and "/surgeries" not in req.url:
                    delta_headers_seen.append(req.headers.get("x-delta-revisions"))

            ctx.add_init_script(
                f"""(() => {{
                    localStorage.setItem('ptdtt_jwt', {json.dumps(self.admin_token)});
                    localStorage.setItem('ptdtt_theme', 'dark');
                    localStorage.setItem('ptdtt_disable_tutorials', '1');
                    localStorage.setItem('ptdtt_onboarding_done', 'true');
                    localStorage.setItem('ptdtt_icon_guide_v261121_dismissed', '1');
                    localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                    localStorage.setItem('ptdtt_robot_tutorial_v3_dismissed', '1');
                    localStorage.setItem('ptdtt_schedule_tutorial_v2_dismissed', '1');
                    // Simulate iOS Safari split-brain: empty ptdtt_manager + orphaned high-rev ETag
                    localStorage.setItem('ptdtt_manager', JSON.stringify({{ surgeries: [] }}));
                    localStorage.setItem('ptdtt_data_etag_v1', JSON.stringify({{
                        ownerKey: 'vkan:2',
                        etag: '"dead-splitbrain"',
                        scopeSig: 'fake-scope',
                        contentHash: 'fake-hash',
                        revisions: {{ surgeries: 9999 }}
                    }}));
                    // Simulate Safari 5 MiB QuotaExceededError when persisting STORE_KEY
                    const origSetItem = Storage.prototype.setItem;
                    Storage.prototype.setItem = function(key, val) {{
                        if (key === 'ptdtt_manager') {{
                            const err = new DOMException('QuotaExceededError', 'QuotaExceededError');
                            throw err;
                        }}
                        return origSetItem.call(this, key, val);
                    }};
                }})();"""
            )
            page = ctx.new_page()
            page.on("request", _on_req)
            page_errors: list[str] = []
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.goto(self.base_url, wait_until="networkidle")
            page.wait_for_selector("#main-content", timeout=15000)
            page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)

            page.evaluate("() => App.navigate('surgery-stats')")
            page.wait_for_selector("#sstats-tab-column-verify", timeout=15000)
            page.click("#sstats-tab-column-verify")
            page.wait_for_selector("#sstats-column-verify-root", timeout=15000)
            page.wait_for_timeout(400)

            state = page.evaluate("""() => ({
                totalSurgs: (Store._data.surgeries || []).length,
                pendingText: document.getElementById('sstats-cv-pending-total')?.innerText || '',
                pctText: document.querySelector('.sstats-cv-pct-pill')?.innerText || '',
                etagInStorage: localStorage.getItem('ptdtt_data_etag_v1'),
                storeInStorage: localStorage.getItem('ptdtt_manager'),
            })""")
            self.assertEqual(delta_headers_seen[0] if delta_headers_seen else None, None, f"Should not send stale X-Delta-Revisions: {delta_headers_seen}")
            self.assertGreater(state["totalSurgs"], 0)
            self.assertNotEqual(state["pendingText"].strip(), "0")
            self.assertNotEqual(state["pctText"].strip(), "100.0%")
            self.assertIsNone(state["etagInStorage"], "Orphaned ETag must be removed when ptdtt_manager fails quota")
            self.assertIsNone(state["storeInStorage"], "Stale partial ptdtt_manager must be removed on QuotaExceededError")
            self.assertEqual(page_errors, [])
            ctx.close()
            browser.close()


if __name__ == "__main__":
    unittest.main()
