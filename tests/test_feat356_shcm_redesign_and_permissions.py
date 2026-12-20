"""
FEAT-356: SHCM 2025-2027 update, chronological shift/swap engine with preview & undo,
multi-presenter & event types, BS. Minh Duc (staffId=9) SHCM manager RBAC,
PDF sync script idempotency, and Playwright Desktop + Mobile E2E tests.
"""
from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

import importlib.util

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

_SYNC_SPEC = importlib.util.spec_from_file_location(
    "sync_shcm_2026_12_pdf",
    ROOT_DIR / "scripts" / "sync_shcm_2026_12_pdf.py",
)
sync_mod = importlib.util.module_from_spec(_SYNC_SPEC)
_SYNC_SPEC.loader.exec_module(sync_mod)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _build_mock_40_shcm_db() -> tuple[list[dict], list[dict]]:
    """Build realistic 40-item SHCM dataset mirroring live VPS before FEAT-356."""
    shcm = []
    plans = []
    # id=1..15 done
    for i in range(1, 16):
        dt = f"2026-01-{min(i,28):02d}"
        shcm.append({
            "id": i, "presentDate": dt, "status": "done",
            "doctorId": 2, "doctorName": "BS. Vũ Khương An",
            "title": f"Bài cũ {i}", "planId": 83 + i,
        })
        plans.append({
            "id": 83 + i, "source": "shcm", "shcmId": i, "date": dt,
            "type": "training", "title": "Sinh hoạt chuyên môn BS",
            "responsible": 2, "time": "15:30", "duration": "30m",
            "location": "Phòng 7.14", "note": f"BS. Vũ Khương An: Bài cũ {i}",
        })
    # id=16..21 done (including 16 Tổng duyệt Đợt 2, 17 SHCM BV, 19 CLB HMNT)
    specials = [
        (16, "2026-06-01", 2, "Khoa PTĐTT", "Tổng duyệt chuẩn bị cho Hội nghị khoa học thường niên phẫu thuật Đại trực tràng Việt Nam năm 2026 (Đợt 2)"),
        (17, "2026-06-25", 2, "BS. Vũ Khương An", "Can thiệp ngoại khoa trong xuất huyết tiêu hoá từ Ruột non (SHCM BV)"),
        (18, "2026-07-06", 6, "BS. Võ Chí Nguyện - BS. Vũ Khương An - BSNT. Trâm Anh", "Chuẩn bị bệnh nhân mổ chương trình: các phẫu thuật lớn"),
        (19, "2026-07-18", 2, "Khoa PTĐTT", "Sinh hoạt CLB “Hậu môn nhân tạo” Bệnh viện Bình Dân 2026"),
        (20, "2026-08-24", 7, "BS. Phạm Vĩnh Phú", "Thao tác cơ bản tại phòng mổ"),
        (21, "2026-09-07", 11, "BS. Lê Văn Hoan", "Quy trình CODE BLUE"),
    ]
    for sid, dt, did, dname, title in specials:
        shcm.append({"id": sid, "presentDate": dt, "status": "done", "doctorId": did, "doctorName": dname, "title": title, "planId": 83 + sid})
        plans.append({"id": 83 + sid, "source": "shcm", "shcmId": sid, "date": dt, "type": "training", "title": "Sinh hoạt chuyên môn BS", "responsible": did, "time": "15:30", "duration": "30m", "location": "Phòng 7.14", "note": f"{dname}: {title}"})

    # id=22..35 pending (drifted dates matching live VPS pre-sync)
    old_pending = [
        (22, "2026-12-14", 10, "BS. Trần Như Đức", "Xử trí u dưới niêm dạ dày, tá tràng"),
        (23, "2026-12-28", 8, "BS. Giao Hữu Trường Quy", "PTNS điều trị thoát vị bẹn"),
        (24, "2027-01-11", 11, "BS. Lê Văn Hoan", "Kháng sinh dự phòng"),
        (25, "2027-01-25", 12, "BS. Phạm Thị Tuyết Minh", "Giảm đau đa mô thức"),
        (26, "2027-02-15", 11, "BS. Lê Văn Hoan", "Viêm túi thừa đại tràng"),
        (27, "2027-03-01", 6, "BS. Võ Chí Nguyện", "Cập nhật điều trị IBS"),
        (28, "2027-03-15", 11, "BS. Lê Văn Hoan", "Tắc ruột do u đại trực tràng"),
        (29, "2027-03-29", 9, "BS. Trịnh Hoàng Minh Đức", "Tắc mạch máu mạc treo ruột"),
        (30, "2027-04-12", 11, "BS. Lê Văn Hoan", "Ung thư đại trực tràng đồng thời"),
        (31, "2027-04-26", 10, "BS. Trần Như Đức", "ctDNA và quản lý K ĐTT"),
        (32, "2027-05-10", 12, "BS. Phạm Thị Tuyết Minh", "Tư vấn di truyền K ĐTT"),
        (33, "2027-05-24", 8, "BS. Giao Hữu Trường Quy", "Động mạch đại tràng trái"),
        (34, "2027-06-07", 8, "BS. Giao Hữu Trường Quy", "Cắt đại tràng phải"),
        (35, "2027-06-21", 2, "BS. Vũ Khương An", "Sinh lý bệnh lành miệng nối"),
    ]
    for sid, dt, did, dname, title in old_pending:
        shcm.append({"id": sid, "presentDate": dt, "status": "pending", "doctorId": did, "doctorName": dname, "title": title, "planId": 83 + sid})
        plans.append({"id": 83 + sid, "source": "shcm", "shcmId": sid, "date": dt, "type": "training", "title": "Sinh hoạt chuyên môn BS", "responsible": did, "time": "15:30", "duration": "30m", "location": "Phòng 7.14", "note": f"{dname}: {title}"})

    # id=36..40 done (inserted later, higher IDs than pending — the exact trigger for the old bug!)
    later_done = [
        (36, "2026-10-05", 2, "BSCKII Vũ Khương An", "Tổ chức hoạt động truyền thông của khoa"),
        (37, "2026-10-19", 1, "TS. BS Nguyễn Phú Hữu", "Duyệt danh sách báo cáo CISE 2027"),
        (38, "2026-11-02", 1, "BCN Khoa", "Sinh hoạt quy trình duyệt mổ tại khoa"),
        (39, "2026-11-16", 1, "TS. BS Nguyễn Phú Hữu - BS. Vũ Khương An", "1. Phát triển PT Robot; 2. AI-ERAS"),
        (40, "2026-11-30", 1, "TS. BSCKII Nguyễn Phú Hữu", "1. CISE 2027; 2. Quy trình tư vấn robot"),
    ]
    for sid, dt, did, dname, title in later_done:
        shcm.append({"id": sid, "presentDate": dt, "status": "done", "doctorId": did, "doctorName": dname, "title": title, "planId": 83 + sid})
        plans.append({"id": 83 + sid, "source": "shcm", "shcmId": sid, "date": dt, "type": "training", "title": "Sinh hoạt chuyên môn BS", "responsible": did, "time": "15:30", "duration": "30m", "location": "Phòng 7.14", "note": f"{dname}: {title}"})

    return shcm, plans


def _build_fixture_db_and_auth() -> tuple[dict, dict]:
    shcm, plans = _build_mock_40_shcm_db()
    synced_db, _ = sync_mod.sync_db({
        "staff": [
            {"id": 1, "title": "TS. BSCKII", "name": "Nguyễn Phú Hữu", "role": "BS Trưởng khoa", "active": True},
            {"id": 2, "title": "BSCKII", "name": "Vũ Khương An", "role": "BS Phó trưởng khoa", "active": True},
            {"id": 3, "title": "ThS. ĐD", "name": "Nguyễn Thị Ngọc Thùy", "role": "Điều dưỡng trưởng", "active": True},
            {"id": 4, "title": "BSCKII", "name": "Vũ Ngọc Anh Tuấn", "role": "Bác sĩ chính", "active": True},
            {"id": 6, "title": "BSCKII", "name": "Võ Chí Nguyện", "role": "Bác sĩ chính", "active": True},
            {"id": 7, "title": "ThS. BSCKI", "name": "Phạm Vĩnh Phú", "role": "Bác sĩ chính", "active": True},
            {"id": 8, "title": "ThS. BSCKI", "name": "Giao Hữu Trường Quy", "role": "Bác sĩ chính", "active": True},
            {"id": 9, "title": "ThS. BSCKI", "name": "Trịnh Hoàng Minh Đức", "role": "Bác sĩ chính", "active": True},
            {"id": 10, "title": "BSCKI", "name": "Trần Như Đức", "role": "Bác sĩ chính", "active": True},
            {"id": 11, "title": "BSCKI", "name": "Lê Văn Hoan", "role": "Bác sĩ chính", "active": True},
            {"id": 12, "title": "BSCKI", "name": "Phạm Thị Tuyết Minh", "role": "Bác sĩ chính", "active": True},
        ],
        "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
        "shcmSchedule": shcm,
        "plans": plans,
        "schedules": [],
        "surgeries": [],
        "surgerySchedules": [],
        "reports7h": [],
        "reports16h": [],
        "notifications": [],
        "conferences": [],
        "researchTopics": [],
        "nextIds": {"staff": 57, "shcmSettings": 2, "shcmSchedule": 41, "plans": 124},
        "_revisions": {"shcmSchedule": 1, "plans": 1},
    })

    import bcrypt
    def _pw(raw: str) -> str:
        return bcrypt.hashpw(raw.encode("utf-8"), bcrypt.gensalt(rounds=4)).decode("utf-8")

    auth = {
        "users": {
            "vkan": {"username": "vkan", "staffId": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "isAdmin": True, "isSuperAdmin": True, "disabled": False, "passwordHash": _pw("TestPass!123"), "sessionEpoch": 1},
            "thmduc": {"username": "thmduc", "staffId": 9, "name": "Trịnh Hoàng Minh Đức", "title": "ThS. BSCKI", "role": "Bác sĩ chính", "isAdmin": False, "isSuperAdmin": False, "disabled": False, "passwordHash": _pw("TestPass!123"), "sessionEpoch": 1},
            "pvphu": {"username": "pvphu", "staffId": 7, "name": "Phạm Vĩnh Phú", "title": "ThS. BSCKI", "role": "Bác sĩ chính", "isAdmin": False, "isSuperAdmin": False, "disabled": False, "passwordHash": _pw("TestPass!123"), "sessionEpoch": 1},
            "ntnthuy": {"username": "ntnthuy", "staffId": 3, "name": "Nguyễn Thị Ngọc Thùy", "title": "ThS. ĐD", "role": "Điều dưỡng trưởng", "isAdmin": True, "isSuperAdmin": False, "disabled": False, "passwordHash": _pw("TestPass!123"), "sessionEpoch": 1},
        }
    }
    return synced_db, auth


class TestFeat356ShcmSyncScript(unittest.TestCase):
    def test_sync_script_idempotent_and_preserves_history(self) -> None:
        shcm, plans = _build_mock_40_shcm_db()
        base_db = {
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "shcmSchedule": shcm,
            "plans": plans,
            "nextIds": {"shcmSchedule": 41, "plans": 124},
            "_revisions": {"shcmSchedule": 5, "plans": 5},
        }
        updated, changes = sync_mod.sync_db(base_db)
        self.assertGreater(len(changes), 15)
        errors = sync_mod.verify_invariants(updated)
        self.assertEqual(errors, [], f"Invariant errors: {errors}")

        # Running a second time must be 100% idempotent
        updated2, changes2 = sync_mod.sync_db(updated)
        self.assertEqual(changes2, [])
        self.assertEqual(sync_mod.verify_invariants(updated2), [])
        self.assertEqual(updated2["_revisions"]["shcmSchedule"], updated["_revisions"]["shcmSchedule"])

    def test_sync_script_cli_preserves_file_mode_0644(self) -> None:
        """BUG-358 regression guard: atomic mkstemp+replace must preserve 0o644 instead of downgrading to 0o600."""
        import stat
        shcm, plans = _build_mock_40_shcm_db()
        base_db = {
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "shcmSchedule": shcm,
            "plans": plans,
            "nextIds": {"shcmSchedule": 41, "plans": 124},
            "_revisions": {"shcmSchedule": 5, "plans": 5},
        }
        tmp_dir = Path(tempfile.mkdtemp(prefix="ptdtt_bug358_"))
        try:
            db_path = tmp_dir / "db.json"
            db_path.write_text(json.dumps(base_db, ensure_ascii=False), encoding="utf-8")
            os.chmod(db_path, 0o644)
            res = subprocess.run(
                [sys.executable, str(ROOT_DIR / "scripts" / "sync_shcm_2026_12_pdf.py"), "--db", str(db_path), "--apply"],
                capture_output=True, text=True, check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            mode_after = stat.S_IMODE(os.stat(db_path).st_mode)
            self.assertEqual(mode_after, 0o644, f"Expected 0o644 preserved after atomic replace, got {oct(mode_after)}")
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)


class TestFeat356BackendRbacAndE2E(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp_dir = Path(tempfile.mkdtemp(prefix="ptdtt_feat356_"))
        cls.data_dir = cls.tmp_dir / "data"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        db, auth = _build_fixture_db_and_auth()
        (cls.data_dir / "db.json").write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")
        (cls.data_dir / "auth.json").write_text(json.dumps(auth, ensure_ascii=False, indent=2), encoding="utf-8")

        cls._env_patch = {
            "PTDTT_DATA_DIR": str(cls.data_dir),
            "PTDTT_LOG_DIR": str(cls.tmp_dir / "logs"),
            "PTDTT_DISABLE_LOCAL_AUTOLOGIN": "1",
            "JWT_SECRET": "test-feat356-jwt-secret-key-0123456789",
        }
        cls._old_env = {k: os.environ.get(k) for k in cls._env_patch}
        os.environ.update(cls._env_patch)

        import importlib
        import server_flask
        cls.sf = importlib.reload(server_flask)
        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_dir / "db.json")
        cls.sf.DB_FILE = str(cls.data_dir / "db.json")
        cls.sf.AUTH_FILE = str(cls.data_dir / "auth.json")
        cls.sf.app.config["TESTING"] = True

        cls.port = _find_free_port()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        for k, v in cls._old_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(cls.tmp_dir, ignore_errors=True)

    def _login(self, username: str, password: str = "TestPass!123") -> dict:
        c = self.sf.app.test_client()
        r = c.post("/api/auth/login", json={"username": username, "password": password})
        self.assertEqual(r.status_code, 200, f"Login failed for {username}: {r.get_data(as_text=True)}")
        return r.get_json()

    def test_01_backend_rbac_permissions(self) -> None:
        # 1. Verify canManageShcm flags on login & /me
        d_duc = self._login("thmduc")
        d_phu = self._login("pvphu")
        d_thuy = self._login("ntnthuy")
        self.assertTrue(d_duc["user"]["canManageShcm"])
        self.assertFalse(d_phu["user"]["canManageShcm"])
        self.assertFalse(d_thuy["user"]["canManageShcm"])

        c = self.sf.app.test_client()
        client_build = str(max(int(getattr(self.sf, "MIN_CLIENT_BUILD", 1)), 2612202157))
        h_duc = {"Authorization": f"Bearer {d_duc['token']}", "X-Client-Build": client_build}
        h_phu = {"Authorization": f"Bearer {d_phu['token']}", "X-Client-Build": client_build}

        # Verify /api/auth/me exposes canManageShcm consistently
        me_duc = c.get("/api/auth/me", headers=h_duc).get_json()
        self.assertTrue(me_duc["canManageShcm"])

        # Load current shcmSchedule & revision
        full = c.get("/api/data", headers=h_duc).get_json()
        shcm = full["shcmSchedule"]
        revs = full.get("_revisions") or {}
        rev_shcm = revs.get("shcmSchedule", 1)
        plans = full["plans"]
        rev_plans = revs.get("plans", 1)

        # 2. BS thường (pvphu) CANNOT edit done item (403)
        edited_done_phu = json.loads(json.dumps(shcm))
        next(x for x in edited_done_phu if x["id"] == 36)["title"] = "Sửa trái phép"
        r = c.put("/api/data/shcmSchedule", headers=h_phu, json={"items": edited_done_phu, "baseRevision": rev_shcm})
        self.assertEqual(r.status_code, 403)

        # 3. BS thường (pvphu) CANNOT bulk-shift > 1 items (403)
        edited_bulk_phu = json.loads(json.dumps(shcm))
        next(x for x in edited_bulk_phu if x["id"] == 22)["presentDate"] = "2027-01-11"
        next(x for x in edited_bulk_phu if x["id"] == 23)["presentDate"] = "2027-01-25"
        r = c.put("/api/data/shcmSchedule", headers=h_phu, json={"items": edited_bulk_phu, "baseRevision": rev_shcm})
        self.assertEqual(r.status_code, 403)

        # 4. BS thường (pvphu) CAN register 1 new item (200)
        added_phu = json.loads(json.dumps(shcm))
        added_phu.append({"id": 99, "presentDate": "2027-07-19", "status": "registered", "doctorId": 7, "doctorName": "ThS. BSCKI Phạm Vĩnh Phú", "title": "Bài đăng ký thử"})
        r = c.put("/api/data/shcmSchedule", headers=h_phu, json={"items": added_phu, "baseRevision": rev_shcm})
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        rev_shcm = r.get_json().get("revision", r.get_json().get("_revisions", {}).get("shcmSchedule", rev_shcm + 1))

        # 5. BS. Minh Đức (thmduc) CAN edit done item + bulk shift + sync plans (200)
        duc_items = json.loads(json.dumps(added_phu))
        next(x for x in duc_items if x["id"] == 36)["title"] = "Tổ chức truyền thông Khoa (đã đính chính)"
        next(x for x in duc_items if x["id"] == 22)["presentDate"] = "2027-01-11"
        next(x for x in duc_items if x["id"] == 23)["presentDate"] = "2027-01-25"
        r_duc = c.put("/api/data/shcmSchedule", headers=h_duc, json={"items": duc_items, "baseRevision": rev_shcm})
        self.assertEqual(r_duc.status_code, 200, r_duc.get_data(as_text=True))

        # Sync plans for shifted items + BCN Khoa (responsible=None)
        duc_plans = json.loads(json.dumps(plans))
        for p in duc_plans:
            if p.get("shcmId") == 22:
                p["date"] = "2027-01-11"
            if p.get("shcmId") == 23:
                p["date"] = "2027-01-25"
        r_pl = c.put("/api/data/plans", headers=h_duc, json={"items": duc_plans, "baseRevision": rev_plans})
        self.assertEqual(r_pl.status_code, 200, r_pl.get_data(as_text=True))

    def test_02_playwright_desktop_and_mobile_e2e(self) -> None:
        # Reset isolated fixture DB so E2E is completely independent from test_01 mutations
        fresh_db, _ = _build_fixture_db_and_auth()
        (self.data_dir / "db.json").write_text(json.dumps(fresh_db, ensure_ascii=False, indent=2), encoding="utf-8")
        if hasattr(self.sf, "_DATA_SNAPSHOT_CACHE"):
            self.sf._DATA_SNAPSHOT_CACHE.clear()
        d_duc = self._login("thmduc")
        token = d_duc["token"]
        user_json = json.dumps(d_duc["user"], ensure_ascii=False)
        console_errors: list[str] = []
        page_errors: list[str] = []

        # Helper to read current shcmSchedule inside browser
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            page.goto(self.base_url + "/", wait_until="domcontentloaded")
            page.evaluate(
                """([tok, u]) => {
                    localStorage.setItem('ptdtt_jwt', tok);
                    localStorage.setItem('ptdtt_session', JSON.stringify(u));
                    localStorage.setItem('ptdtt_onboarding_done', 'true');
                    localStorage.setItem('ptdtt_cache_ver', '2609281105');
                }""",
                [token, d_duc["user"]],
            )
            page.goto(self.base_url + "/", wait_until="domcontentloaded")
            page.wait_for_function("() => typeof App !== 'undefined' && typeof Store !== 'undefined' && Store.getAll('shcmSchedule').length >= 40", timeout=15000)
            page.evaluate("() => App.navigate('research')")
            page.wait_for_selector("#research-page", timeout=15000)

            # 1) Verify NO silent auto-dedup on render & done item edit button is unlocked for BS. Minh Duc
            edit_done_btn = page.locator('[data-rsch-edit="36"]')
            self.assertEqual(edit_done_btn.count(), 1, "BS. Minh Duc must see unlocked edit button on done item #36")
            self.assertEqual(page.locator("#shcm-bulk-shift-btn").count(), 1)

            # Snapshot before operations
            before_dates = page.evaluate("""() => Object.fromEntries(Store.getAll('shcmSchedule').map(i => [i.id, i.presentDate]))""")

            # 2) Test INSERT_SHIFT at 2027-01-04 via quick row button + multi-chip + custom guest + SHCM BV + Preview + Undo
            page.locator('[data-rsch-insert="22"]').click()
            page.wait_for_selector("#shcm-form", timeout=5000)
            page.select_option("#shcm-doc-add-select", "1")
            page.select_option("#shcm-doc-add-select", "2")
            page.fill("#shcm-custom-presenters", "BSNT. Trâm Anh")
            page.click('[data-shcm-ev-btn="bv"]')
            page.fill("#shcm-title-input", "Bài chèn đột xuất kiểm thử")
            preview_text = page.locator("#shcm-impact-preview").inner_text()
            self.assertIn("14", preview_text, f"Expected 14 pending items shifted in preview, got: {preview_text}")
            self.assertNotIn("Bài cũ", preview_text)
            page.click("#shcm-save-btn")
            page.wait_for_selector("#shcm-undo-banner", timeout=5000)

            after_insert = page.evaluate("""() => ({
                id22: Store.getById('shcmSchedule', 22).presentDate,
                id35: Store.getById('shcmSchedule', 35).presentDate,
                id41: Store.getById('shcmSchedule', 41).presentDate,
                id36: Store.getById('shcmSchedule', 36).presentDate,
                newItem: Store.getAll('shcmSchedule').find(i => i.title === 'Bài chèn đột xuất kiểm thử')
            })""")
            self.assertEqual(after_insert["id41"], "2026-12-21", "Earlier pending item MUST NOT shift")
            self.assertEqual(after_insert["id36"], "2026-10-05", "Done item MUST NOT shift")
            self.assertEqual(after_insert["id22"], "2027-01-18", "id=22 should shift +14d from 2027-01-04")
            self.assertEqual(after_insert["id35"], "2027-07-19", "id=35 should shift +14d from 2027-07-05")
            self.assertEqual(after_insert["newItem"]["eventType"], "bv")
            self.assertIn("BSNT. Trâm Anh", after_insert["newItem"]["doctorName"])

            # Click Undo and verify exact restoration!
            page.click("#shcm-undo-btn")
            page.wait_for_timeout(300)
            after_undo = page.evaluate("""() => Object.fromEntries(Store.getAll('shcmSchedule').map(i => [i.id, i.presentDate]))""")
            self.assertEqual(after_undo, before_dates, "Undo must restore exact original dates and remove inserted item")

            # 3) Test SINGLE mode: edit id=22 date with mode='single', verify 0 other items shift
            page.locator('[data-rsch-edit="22"]').click()
            page.wait_for_selector("#shcm-form", timeout=5000)
            page.evaluate("() => ResearchPage._pickQuickDate('2027-01-18')")
            page.evaluate("() => ResearchPage._setDateMode('single')")
            page.click("#shcm-save-btn")
            page.wait_for_timeout(300)
            after_single = page.evaluate("""() => ({
                id22: Store.getById('shcmSchedule', 22).presentDate,
                id23: Store.getById('shcmSchedule', 23).presentDate,
                id24: Store.getById('shcmSchedule', 24).presentDate,
            })""")
            self.assertEqual(after_single["id22"], "2027-01-18")
            self.assertEqual(after_single["id23"], "2027-01-18", "SINGLE mode must NOT shift id=23")
            self.assertEqual(after_single["id24"], "2027-02-01")
            # Restore id=22 back to 2027-01-04
            page.evaluate("() => { Store.update('shcmSchedule', 22, { presentDate: '2027-01-04' }); App.renderCurrentPage(); }")

            # 4) Test SWAP mode: swap id=22 (2027-01-04) with id=23 (2027-01-18)
            page.locator('[data-rsch-edit="22"]').click()
            page.wait_for_selector("#shcm-form", timeout=5000)
            page.evaluate("() => ResearchPage._pickQuickDate('2027-01-18')")
            page.evaluate("() => ResearchPage._setDateMode('swap')")
            page.click("#shcm-save-btn")
            page.wait_for_timeout(300)
            after_swap = page.evaluate("""() => ({
                id22: Store.getById('shcmSchedule', 22).presentDate,
                id23: Store.getById('shcmSchedule', 23).presentDate,
            })""")
            self.assertEqual(after_swap["id22"], "2027-01-18")
            self.assertEqual(after_swap["id23"], "2027-01-04")
            page.click("#shcm-undo-btn")
            page.wait_for_timeout(200)

            # 5) Test Bulk Shift (+14d from 2027-02-01)
            page.click("#shcm-bulk-shift-btn")
            page.wait_for_selector("#shcm-bulk-from", timeout=5000)
            page.fill("#shcm-bulk-from", "2027-02-01")
            page.click("#shcm-bulk-apply-btn")
            page.wait_for_timeout(300)
            after_bulk = page.evaluate("""() => ({
                id23: Store.getById('shcmSchedule', 23).presentDate,
                id24: Store.getById('shcmSchedule', 24).presentDate,
                id35: Store.getById('shcmSchedule', 35).presentDate,
            })""")
            self.assertEqual(after_bulk["id23"], "2027-01-18", "Before cutoff must NOT shift")
            self.assertEqual(after_bulk["id24"], "2027-02-15", "Cutoff item must shift +14d")
            self.assertEqual(after_bulk["id35"], "2027-07-19", "Last item must shift +14d")
            page.click("#shcm-undo-btn")

            # 6) Check Dark mode (#0C1022) & Mobile 390x844 overflow + touch targets
            page.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(300)
            overflow = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
            self.assertLessEqual(overflow["sw"], overflow["iw"] + 2, f"Mobile horizontal overflow: {overflow}")
            more_box = page.locator('[data-rsch-more="22"]').bounding_box()
            self.assertIsNotNone(more_box)
            self.assertGreaterEqual(more_box["height"], 44)

            browser.close()

        # Filter benign network abort noise if any; fail on JS runtime errors
        real_page_errs = [e for e in page_errors]
        self.assertEqual(real_page_errs, [], f"Page errors: {real_page_errs}")
        js_console_errs = [
            e for e in console_errors
            if "favicon" not in e.lower()
            and "404" not in e
            and "emr.com.vn" not in e.lower()
            and "403 (forbidden)" not in e.lower()
        ]
        self.assertEqual(js_console_errs, [], f"Console errors: {js_console_errs}")


if __name__ == "__main__":
    unittest.main()
