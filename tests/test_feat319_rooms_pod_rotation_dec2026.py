#!/usr/bin/env python3
"""
Verification Suite for FEAT-319:
Kỳ luân chuyển Phòng bệnh 3 POD Kỳ 3 (10 tuần: 14/12/2026 – 21/02/2027) — Phương án B1 (2–2–3):
1. All 11 rooms (POD 1: 2, POD 2: 6, POD 3: 3) match exact B1 assignments (7/7 BSNT & BS. HV Tú rotated POD;
   BS. HV Phương kept at P712A/P719 + P712 support; all 11 main surgeons preserved).
2. Playwright Chromium & WebKit (360x800, 390x844, 1280x800) across Light & Dark (#0C1022) themes:
   - #rooms-rotation-cycle-banner visible with '14/12/2026 – 21/02/2027' and '10 tuần', font-size >= 12px.
   - 0px horizontal overflow (scrollWidth <= clientWidth).
   - Exact staff names rendered on each rotated room card and modal detail.
   - RoomsPage._buildExportHtml('14/12/2026') includes '14/12/2026 – 21/02/2027' and all 11 rooms.
   - Zero console errors and zero page errors.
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


EXPECTED_ROTATION = {
    "718": (1, [(2, "chính"), (12, "chính"), (53, "NT1")]),
    "707": (1, [(9, "chính"), (47, "NT"), (55, "NT1")]),
    "705": (2, [(6, "chính"), (48, "NT")]),
    "706": (2, [(8, "chính"), (43, "NT")]),
    "711": (2, [(10, "chính"), (56, "NT1")]),
    "712": (2, [(10, "chính"), (56, "NT1")]),
    "712A": (2, [(6, "chính"), (54, "NT1")]),
    "719": (2, [(8, "chính"), (54, "NT1")]),
    "708": (3, [(4, "chính"), (44, "NT")]),
    "709": (3, [(11, "chính"), (45, "NT")]),
    "710": (3, [(7, "chính"), (46, "NT")]),
}


class TestFeat319RoomsPodRotationDec2026(unittest.TestCase):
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
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat319_")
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
        os.environ["JWT_SECRET"] = "feat319-rooms-rotation-test-secret-2026"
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
            "nextIds": {"staff": 100, "surgeries": 10000, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat319TestPass2026!")
        cls.users = {
            "vkan": {
                "passwordHash": pw_hash,
                "name": "Vũ Khương An",
                "title": "BSCKII.",
                "role": "BS Phó trưởng khoa",
                "staffId": 2,
                "isAdmin": True,
                "isSuperAdmin": True,
                "isRobotCoordinator": True,
                "disabled": False,
                "mustChangePassword": False,
                "sessionEpoch": 1,
            },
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
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }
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
        for b in cls.browsers.values():
            try:
                b.close()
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

    def _login(self) -> tuple[str, dict]:
        client = self.sf.app.test_client()
        r = client.post("/api/auth/login", json={"username": "vkan", "password": "Feat319TestPass2026!"})
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        body = r.get_json()
        return body["token"], body["user"]

    def test_01_rotation_b1_assignments_and_cycle_banner_cross_engine_light_dark(self) -> None:
        tok, user = self._login()
        matrix = [
            ("chromium", 1280, 800, False, "light"),
            ("chromium", 360, 800, True, "dark"),
            ("webkit", 390, 844, True, "light"),
            ("webkit", 390, 844, True, "dark"),
        ]
        expected_card_names = {
            "718": "Nguyễn Duy Lý Đức Hiếu",
            "707": "Nông Đức Tình",
            "705": "Lê Minh Thành",
            "706": "Nguyễn Đức Thiên Phú",
            "711": "Huỳnh Hoàng Dân Anh Phương",
            "712": "Huỳnh Hoàng Dân Anh Phương",
            "712A": "Đoàn Lê Khánh Duy",
            "719": "Đoàn Lê Khánh Duy",
            "708": "Phùng Bùi Tuấn Kiệt",
            "709": "Nguyễn Đức Luân",
            "710": "Nguyễn Ngọc Minh Khôi",
        }

        for engine, width, height, is_mobile, theme in matrix:
            with self.subTest(engine=engine, width=width, height=height, theme=theme):
                ctx = self.browsers[engine].new_context(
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

                    page.goto(self.base_url + "/manifest.json", wait_until="load", timeout=10000)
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
                    page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
                    page.wait_for_selector("#dashboard-page", state="visible", timeout=8000)

                    if is_mobile:
                        page.click("#nav-mobile-more")
                        page.wait_for_selector('#modal-overlay.active .mobile-more-nav-item[data-more-page="rooms"]', state="visible", timeout=5000)
                        page.click('#modal-overlay.active .mobile-more-nav-item[data-more-page="rooms"]')
                    else:
                        page.click("#nav-rooms")
                    page.wait_for_selector("#rooms-page-container", state="visible", timeout=8000)
                    page.wait_for_selector("#rooms-rotation-cycle-banner", state="visible", timeout=5000)

                    # Verify ROOM_ROTATION_CYCLE & exact ROOM_DATA B1 structure
                    room_snapshot = page.evaluate("""() => ({
                        cycle: typeof ROOM_ROTATION_CYCLE !== 'undefined' ? ROOM_ROTATION_CYCLE : null,
                        rooms: typeof ROOM_DATA !== 'undefined' ? ROOM_DATA : [],
                        bannerText: document.getElementById('rooms-rotation-cycle-banner')?.innerText || '',
                        bannerFontPx: parseFloat(getComputedStyle(document.getElementById('rooms-rotation-cycle-banner')).fontSize),
                        overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth
                    })""")

                    self.assertIsNotNone(room_snapshot["cycle"])
                    self.assertEqual(room_snapshot["cycle"]["startDate"], "14/12/2026")
                    self.assertEqual(room_snapshot["cycle"]["endDate"], "21/02/2027")
                    self.assertIn("14/12/2026 – 21/02/2027", room_snapshot["bannerText"])
                    self.assertIn("21/12/2026", room_snapshot["bannerText"])
                    self.assertIn("10 tuần", room_snapshot["bannerText"])
                    self.assertGreaterEqual(room_snapshot["bannerFontPx"], 12.0, room_snapshot)
                    self.assertLessEqual(room_snapshot["overflowPx"], 0, room_snapshot)

                    rooms_list = room_snapshot["rooms"]
                    self.assertEqual(len(rooms_list), 11)
                    by_room = {str(r["room"]): r for r in rooms_list}
                    self.assertEqual(set(by_room.keys()), set(EXPECTED_ROTATION.keys()))
                    for rm, (exp_pod, exp_docs) in EXPECTED_ROTATION.items():
                        rec = by_room[rm]
                        self.assertEqual(rec["pod"], exp_pod, f"Room {rm} POD mismatch")
                        actual_docs = [(int(d["id"]), d["role"]) for d in rec["doctors"]]
                        self.assertEqual(actual_docs, exp_docs, f"Room {rm} doctors mismatch")

                    # Verify DOM card texts match PA-1 POD 2 adjusted assignments
                    for rm, exp_name in expected_card_names.items():
                        card_text = page.locator(f'#rooms-page-container .room-card[data-room="{rm}"]').inner_text()
                        self.assertIn(exp_name, card_text, f"Room {rm} missing {exp_name}: {card_text}")
                    p705_txt = page.locator('#rooms-page-container .room-card[data-room="705"]').inner_text()
                    p706_txt = page.locator('#rooms-page-container .room-card[data-room="706"]').inner_text()
                    p712a_txt = page.locator('#rooms-page-container .room-card[data-room="712A"]').inner_text()
                    p719_txt = page.locator('#rooms-page-container .room-card[data-room="719"]').inner_text()
                    self.assertIn("Võ Chí Nguyện", p705_txt)
                    self.assertIn("Lê Minh Thành", p705_txt)
                    self.assertNotIn("Giao Hữu Trường Quy", p705_txt)
                    self.assertIn("Giao Hữu Trường Quy", p706_txt)
                    self.assertIn("Nguyễn Đức Thiên Phú", p706_txt)
                    self.assertIn("Võ Chí Nguyện", p712a_txt)
                    self.assertIn("Đoàn Lê Khánh Duy", p712a_txt)
                    self.assertIn("Giao Hữu Trường Quy", p719_txt)
                    self.assertIn("Đoàn Lê Khánh Duy", p719_txt)
                    self.assertNotIn("Võ Chí Nguyện", p719_txt)
                    for rm in ("712A", "719"):
                        self.assertNotIn("Lê Minh Thành", page.locator(f'#rooms-page-container .room-card[data-room="{rm}"]').inner_text())
                    for rm in ("705", "712", "712A", "719"):
                        self.assertNotIn(
                            "Nguyễn Minh Nguyên Phương",
                            page.locator(f'#rooms-page-container .room-card[data-room="{rm}"]').inner_text(),
                        )

                    # Open modal detail on P707 -> verify BS Minh Đức + BSNT Sang + BSNT1 Tình (BS Tú departed 21/12)
                    page.click('#rooms-page-container .room-card[data-room="707"]')
                    page.wait_for_selector("#rm-detail-modal", state="visible", timeout=5000)
                    modal_txt = page.locator("#rm-detail-modal").inner_text()
                    self.assertNotIn("Đặng Cẩm Tú", modal_txt)
                    self.assertIn("Trịnh Hoàng Minh Đức", modal_txt)
                    self.assertIn("Hoàng Bá Sang", modal_txt)
                    self.assertIn("Nông Đức Tình", modal_txt)
                    page.evaluate("() => Modal.close(true)")

                    # Verify _buildExportHtml contains cycle string, 21/12 POD 2 note & all 11 rooms
                    export_html = page.evaluate("() => RoomsPage._buildExportHtml('21/12/2026')")
                    self.assertIn("14/12/2026 – 21/02/2027", export_html)
                    self.assertIn("21/12/2026", export_html)
                    self.assertIn("10 tuần", export_html)
                    for rm in EXPECTED_ROTATION:
                        self.assertIn(f'class="room-number">B{rm}<', export_html)

                    self.assertEqual(cerrs, [], f"[{engine} {width} {theme}] Console errors: {cerrs}")
                    self.assertEqual(perrs, [], f"[{engine} {width} {theme}] Page errors: {perrs}")
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
