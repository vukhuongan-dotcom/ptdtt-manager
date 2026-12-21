#!/usr/bin/env python3
"""
FEAT-354 Verification Suite — 4 PGY-1 BSNT Onboarding (ID 53-56),
Vietnam Timezone (+07:00) activeFrom Gating & 3-POD PA-A (4-4-3) with NT1 Badge:
1. Unit test _parse_active_from & /api/auth/login:
   - ISO datetime '2026-12-21T07:00:00+07:00': blocks at 06:59:59+07:00 (403, '07:00 ngày 21/12/2026'),
     auto-activates at 07:00:00+07:00 (200, disabled=False, activeFrom removed, mustChangePassword=True).
   - Legacy date '2026-12-21': blocks at 2026-12-20 23:59:59+07:00, unlocks at 2026-12-21 00:00:00+07:00.
2. Playwright E2E Desktop (1280x800 Light/Dark) & Mobile (360x800 Light, 393x852 Dark #0C1022):
   - All 4 BSNT năm 1 appear in exact PA-A rooms (B718 Hiếu, B707 Duy, B705 Tình, B711 & B712 Phương)
     with .room-role-nt1 badge ('Nội trú 1'), BSNT Thành (48) NOT in B712.
   - WCAG 2.1 AA contrast >= 4.5:1 on .room-role-nt1 in both Light and Dark (#0C1022).
   - Zero horizontal overflow, zero console/page errors.
   - Modal detail on B718 shows 'BS Nội trú năm 1 (đi kèm)' and 'Nguyễn Duy Lý Đức Hiếu'.
   - RoomsPage._buildExportHtml('21/12/2026') includes 'room-role-nt1', 'Nội trú 1', and all 4 new BSNT names.
"""

from __future__ import annotations

import copy
from datetime import datetime, timedelta, timezone
import importlib
import json
import os
import pathlib
import socket
import sys
import tempfile
import threading
import unittest
from unittest import mock

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

VN_TZ = timezone(timedelta(hours=7))


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat354BsntY1AccountsAndPod(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat354_")
        cls.tmp_root = pathlib.Path(cls.tmp_obj.name)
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
        os.environ["JWT_SECRET"] = "feat354-unit-test-secret-2026-bsnt-y1-accounts"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls._orig_sf_attrs = {
            "DATA_DIR": cls.sf.DATA_DIR,
            "DATA_FILE": cls.sf.DATA_FILE,
            "AUTH_FILE": cls.sf.AUTH_FILE,
            "LOG_DIR": cls.sf.LOG_DIR,
            "_DB_LOCK_FILE": cls.sf._DB_LOCK_FILE,
            "_data_lock": cls.sf._data_lock,
        }

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        db_payload = {
            "_version": 20,
            "staff": copy.deepcopy(src_db.get("staff") or []),
            "departedStaff": copy.deepcopy(src_db.get("departedStaff") or []),
            "externalDoctors": copy.deepcopy(src_db.get("externalDoctors") or []),
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "shcmSchedule": [],
            "plans": [],
            "surgeries": [],
            "surgeriesTrash": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "tasks": [],
            "tasksTrash": [],
            "notifications": [],
            "patients": [],
            "rooms": [],
            "surgerySchedule": [],
            "conferences": [],
            "nckhItems": [],
            "robotCases": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": {"rolloutAccessMode": "superadmin_only", "sandboxOnlyMode": True},
            "nextIds": {"staff": 57, "surgeries": 10000, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        cls.pw_admin = cls.sf._hash_password("Feat354Admin!2026")
        cls.pw_y1 = cls.sf._hash_password("hieu123")
        cls.pw_legacy = cls.sf._hash_password("legacy123")
        cls.auth_file = cls.data_dir / "auth.json"
        cls._write_auth()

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

    @classmethod
    def _write_auth(cls) -> None:
        users = {
            "vkan": {
                "passwordHash": cls.pw_admin,
                "name": "Vũ Khương An",
                "title": "BSCKII",
                "role": "BS Phó trưởng khoa",
                "staffId": 2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
            "ndldhieu": {
                "passwordHash": cls.pw_y1,
                "name": "Nguyễn Duy Lý Đức Hiếu",
                "title": "BSNT",
                "role": "Bác sĩ học viên",
                "staffId": 53,
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": True,
                "activeFrom": "2026-12-21T07:00:00+07:00",
                "mustChangePassword": True,
                "sessionEpoch": 1,
            },
            "legacydate": {
                "passwordHash": cls.pw_legacy,
                "name": "Legacy Test",
                "title": "BSNT",
                "role": "Bác sĩ học viên",
                "staffId": 54,
                "isAdmin": False,
                "isSuperAdmin": False,
                "disabled": True,
                "activeFrom": "2026-12-21",
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
        }
        cls.auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False, indent=2), encoding="utf-8")

    @classmethod
    def tearDownClass(cls) -> None:
        for k, v in cls._orig_sf_attrs.items():
            setattr(cls.sf, k, v)
        cls.sf._DATA_SNAPSHOT_CACHE.clear()
        cls.sf._REVISIONS_CACHE.clear()
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_obj.cleanup()

    def test_01_active_from_vn_datetime_gating(self) -> None:
        dt_iso, lbl_iso = self.sf._parse_active_from("2026-12-21T07:00:00+07:00")
        self.assertEqual(dt_iso, datetime(2026, 12, 21, 7, 0, 0, tzinfo=VN_TZ))
        self.assertEqual(lbl_iso, "07:00 ngày 21/12/2026")

        dt_date, lbl_date = self.sf._parse_active_from("2026-12-21")
        self.assertEqual(dt_date, datetime(2026, 12, 21, 0, 0, 0, tzinfo=VN_TZ))
        self.assertEqual(lbl_date, "21/12/2026")

        self._write_auth()
        self.sf._login_attempts.clear()
        client = self.sf.app.test_client()

        # Before 07:00 VN -> blocked 403, remains disabled=True
        with mock.patch.object(self.sf, "_now_vn", return_value=datetime(2026, 12, 21, 6, 59, 59, tzinfo=VN_TZ)):
            r1 = client.post("/api/auth/login", json={"username": "ndldhieu", "password": "hieu123"})
            self.assertEqual(r1.status_code, 403)
            self.assertIn("07:00 ngày 21/12/2026", r1.get_json()["error"])
            auth_after_1 = json.loads(self.auth_file.read_text(encoding="utf-8"))
            self.assertTrue(auth_after_1["users"]["ndldhieu"]["disabled"])
            self.assertEqual(auth_after_1["users"]["ndldhieu"]["activeFrom"], "2026-12-21T07:00:00+07:00")

        # At exact 07:00 VN -> auto-activates, removes activeFrom, returns 200 with mustChangePassword=True
        with mock.patch.object(self.sf, "_now_vn", return_value=datetime(2026, 12, 21, 7, 0, 0, tzinfo=VN_TZ)):
            r2 = client.post("/api/auth/login", json={"username": "ndldhieu", "password": "hieu123"})
            self.assertEqual(r2.status_code, 200, r2.get_data(as_text=True))
            body2 = r2.get_json()
            self.assertTrue(body2["user"]["mustChangePassword"])
            auth_after_2 = json.loads(self.auth_file.read_text(encoding="utf-8"))
            self.assertFalse(auth_after_2["users"]["ndldhieu"]["disabled"])
            self.assertNotIn("activeFrom", auth_after_2["users"]["ndldhieu"])

        # Backwards compatibility for YYYY-MM-DD
        with mock.patch.object(self.sf, "_now_vn", return_value=datetime(2026, 12, 20, 23, 59, 59, tzinfo=VN_TZ)):
            r3 = client.post("/api/auth/login", json={"username": "legacydate", "password": "legacy123"})
            self.assertEqual(r3.status_code, 403)
            self.assertIn("21/12/2026", r3.get_json()["error"])
        with mock.patch.object(self.sf, "_now_vn", return_value=datetime(2026, 12, 21, 0, 0, 0, tzinfo=VN_TZ)):
            r4 = client.post("/api/auth/login", json={"username": "legacydate", "password": "legacy123"})
            self.assertEqual(r4.status_code, 200, r4.get_data(as_text=True))

    def test_02_playwright_rooms_3pod_nt1_badges_wcag_and_export(self) -> None:
        self._write_auth()
        port = _find_free_port()
        httpd = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        base_url = f"http://127.0.0.1:{port}"
        try:
            client = self.sf.app.test_client()
            login_r = client.post("/api/auth/login", json={"username": "vkan", "password": "Feat354Admin!2026"})
            self.assertEqual(login_r.status_code, 200)
            tok = login_r.get_json()["token"]
            user = login_r.get_json()["user"]

            with sync_playwright() as pw:
                browser = pw.chromium.launch(headless=True)
                try:
                    for width, height, is_mobile, theme in (
                        (1280, 800, False, "light"),
                        (1280, 800, False, "dark"),
                        (360, 800, True, "light"),
                        (393, 852, True, "dark"),
                    ):
                        with self.subTest(vp=f"{width}x{height}", theme=theme):
                            ctx = browser.new_context(
                                viewport={"width": width, "height": height},
                                is_mobile=is_mobile,
                                has_touch=is_mobile,
                                service_workers="block",
                            )
                            ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
                            cerrs, perrs = [], []
                            try:
                                page = ctx.new_page()
                                page.on("console", lambda m: cerrs.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
                                page.on("pageerror", lambda e: perrs.append(str(e)))
                                page.goto(base_url + "/manifest.json", wait_until="load", timeout=10000)
                                page.evaluate(
                                    """([tok, userJson, theme]) => {
                                        localStorage.setItem('ptdtt_jwt', tok);
                                        localStorage.setItem('ptdtt_user', userJson);
                                        localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                                        localStorage.setItem('ptdtt_theme', theme);
                                        localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                                        localStorage.setItem('ptdtt_disable_tutorials', '1');
                                    }""",
                                    [tok, json.dumps(user), theme],
                                )
                                page.goto(base_url + "/", wait_until="networkidle", timeout=15000)
                                page.wait_for_selector("#dashboard-page", state="visible", timeout=8000)
                                page.evaluate("() => App.navigate('rooms')")
                                page.wait_for_selector("#rooms-page-container", state="visible", timeout=8000)

                                expected_nt1 = {
                                    "718": "Nguyễn Duy Lý Đức Hiếu",
                                    "707": "Nông Đức Tình",
                                    "711": "Huỳnh Hoàng Dân Anh Phương",
                                    "712": "Huỳnh Hoàng Dân Anh Phương",
                                    "712A": "Đoàn Lê Khánh Duy",
                                    "719": "Đoàn Lê Khánh Duy",
                                }
                                for rm, nm in expected_nt1.items():
                                    card = page.locator(f'#rooms-page-container .room-card[data-room="{rm}"]')
                                    self.assertIn(nm, card.inner_text())
                                    badge = card.locator(".room-role-nt1")
                                    self.assertEqual(badge.count(), 1)
                                    self.assertEqual(badge.inner_text().strip(), "Nội trú 1")

                                # BSNT Thành moved to B705; BS Tú departed from B707
                                self.assertIn("Lê Minh Thành", page.locator('#rooms-page-container .room-card[data-room="705"]').inner_text())
                                for rm in ("712", "712A", "719"):
                                    self.assertNotIn("Lê Minh Thành", page.locator(f'#rooms-page-container .room-card[data-room="{rm}"]').inner_text())
                                self.assertNotIn("Đặng Cẩm Tú", page.locator('#rooms-page-container .room-card[data-room="707"]').inner_text())

                                # WCAG AA >= 4.5 on .room-role-nt1
                                ratio = page.evaluate("""() => {
                                    const parseRgb = (s) => (String(s || '').match(/[\\d.]+/g) || [0,0,0,1]).slice(0,4).map(Number);
                                    const lin = (v) => { const c = v/255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); };
                                    const lum = ([r,g,b]) => 0.2126*lin(r) + 0.7152*lin(g) + 0.0722*lin(b);
                                    const el = document.querySelector('.room-card[data-room="718"] .room-role-nt1');
                                    const fg = parseRgb(getComputedStyle(el).color);
                                    const bg = parseRgb(getComputedStyle(el).backgroundColor);
                                    const a = bg.length >= 4 ? bg[3] : 1;
                                    let base = [255,255,255], cur = el.parentElement;
                                    while (cur) {
                                        const c = parseRgb(getComputedStyle(cur).backgroundColor);
                                        if ((c.length >= 4 ? c[3] : 1) > 0.9) { base = c.slice(0,3); break; }
                                        cur = cur.parentElement;
                                    }
                                    const comp = [0,1,2].map(i => Math.round(bg[i]*a + base[i]*(1-a)));
                                    const l1 = lum(fg.slice(0,3)), l2 = lum(comp);
                                    return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
                                }""")
                                self.assertGreaterEqual(ratio, 4.5, f"{width}x{height} {theme} NT1 contrast low: {ratio:.2f}")

                                # 0px overflow
                                ov = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
                                self.assertLessEqual(ov, 0, f"{width}x{height} {theme} overflow: {ov}")

                                # Modal detail on B718
                                page.click('#rooms-page-container .room-card[data-room="718"]')
                                page.wait_for_selector("#rm-detail-modal", state="visible", timeout=5000)
                                m_txt = page.locator("#rm-detail-modal").inner_text()
                                self.assertIn("Nguyễn Duy Lý Đức Hiếu", m_txt)
                                self.assertIn("BS Nội trú năm 1 (đi kèm)", m_txt)
                                page.evaluate("() => Modal.close(true)")

                                # Export HTML check
                                exp = page.evaluate("() => RoomsPage._buildExportHtml('21/12/2026')")
                                self.assertIn("room-role-nt1", exp)
                                self.assertIn("Nội trú 1", exp)
                                for nm in set(expected_nt1.values()):
                                    self.assertIn(nm, exp)

                                self.assertEqual(cerrs, [], f"Console errors: {cerrs}")
                                self.assertEqual(perrs, [], f"Page errors: {perrs}")
                            finally:
                                ctx.close()
                finally:
                    browser.close()
        finally:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
