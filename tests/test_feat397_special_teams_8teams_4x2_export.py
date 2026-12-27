#!/usr/bin/env python3
"""
Verification Suite for FEAT-397:
Đổi bố cục ảnh xuất 2K PNG Các tổ đặc trách (StaffPage.exportTeamImage) sang
lưới 4×2 cân đối (width 1360px, data-export-grid-cols="4") khi có 8 tổ; giữ
nguyên 3 cột / 1100px cho 6 tổ; giữ thẳng hàng dọc ảnh Tổ trưởng & tiêu đề 1 dòng.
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


EIGHT_TEAMS = [
    {"id": 1, "order": 1, "icon": "🔬", "name": "Nghiên cứu khoa học & Sáng kiến cải tiến", "leaderId": 2, "members": [2, 7, 9], "note": "Huy động BSNT"},
    {"id": 2, "order": 2, "icon": "📋", "name": "Quản lý chất lượng, Đề án cải tiến & Hồ sơ bệnh án điện tử", "leaderId": 6, "members": [6, 8, 10], "note": ""},
    {"id": 3, "order": 3, "icon": "📅", "name": "Kế hoạch tổng hợp & BHYT", "leaderId": 4, "members": [4, 10, 11], "note": ""},
    {"id": 4, "order": 4, "icon": "🤝", "name": "Công đoàn", "leaderId": 7, "members": [7, 28], "note": ""},
    {"id": 5, "order": 5, "icon": "🎨", "name": "Văn thể mỹ", "leaderId": 12, "members": [12, 36, 35], "note": ""},
    {"id": 7, "order": 6, "icon": "📢", "name": "Truyền thông", "leaderId": 1, "members": [1, 2, 9, 11, 12], "note": "Fanpage & Zalo"},
    {"id": 8, "order": 7, "icon": "🩺", "name": "CLB Hậu môn nhân tạo", "leaderId": 7, "members": [7, 3, 25, 31], "note": "Tư vấn HMNT"},
    {"id": 9, "order": 8, "icon": "📌", "name": "5S", "leaderId": 3, "members": [3, 36, 35, 49, 52, 40], "note": "Sàng lọc, Sắp xếp"},
]


class TestFeat397SpecialTeams8Teams4x2Export(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat397_")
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
        os.environ["JWT_SECRET"] = "feat397-4x2-export-test-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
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
            "departedStaff": [],
            "externalDoctors": [],
            "specialTeams": copy.deepcopy(EIGHT_TEAMS),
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
            "nextIds": {"staff": 200, "specialTeams": 10, "surgeries": 100000, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat397TestPass2026!")
        users = {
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
            }
        }
        cls.auth_file = cls.data_dir / "auth.json"
        cls.auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(cls.auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = threading.RLock()

        cls.port = _find_free_port()
        cls.server = make_server("127.0.0.1", cls.port, cls.sf.app, threaded=True)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.browser.close()
        finally:
            cls.pw.stop()
        cls.server.shutdown()
        cls.thread.join(timeout=5)
        for k, v in cls._orig_sf_attrs.items():
            setattr(cls.sf, k, v)
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    def _api_login(self) -> tuple[str, dict]:
        r = self.sf.app.test_client().post(
            "/api/auth/login",
            json={"username": "vkan", "password": "Feat397TestPass2026!"},
        )
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        b = r.get_json()
        return b["token"], b["user"]

    def test_8_teams_4x2_and_6_teams_3col_fallback(self) -> None:
        tok, user = self._api_login()
        ctx = self.browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
        ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'))
        page = ctx.new_page()
        console_errors: list[str] = []
        page_errors: list[str] = []
        page.on("console", lambda m: console_errors.append(m.text) if (m.type == "error" and "emr.com.vn" not in m.text) else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        try:
            page.goto(self.base_url + "/manifest.json", wait_until="load", timeout=10000)
            page.evaluate(
                """([t, u]) => {
                    localStorage.setItem('ptdtt_jwt', t);
                    localStorage.setItem('ptdtt_user', u);
                    localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                    localStorage.setItem('ptdtt_theme', 'light');
                    localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                    localStorage.setItem('ptdtt_disable_tutorials', '1');
                }""",
                [tok, json.dumps(user)],
            )
            page.goto(self.base_url + "/", wait_until="networkidle", timeout=20000)
            page.wait_for_function(
                "() => typeof Store !== 'undefined' && Store._hasLoadedServerOnce && typeof App !== 'undefined'",
                timeout=20000,
            )
            page.evaluate("() => App.navigate('staff')")
            page.wait_for_function("() => typeof StaffPage !== 'undefined'", timeout=15000)

            # Intercept html2canvas to measure the real rendered #team-export-target
            res8 = page.evaluate(
                r"""async () => {
                    window.__origLoadScript = Utils.loadScript.bind(Utils);
                    Utils.loadScript = async () => {};
                    let snap = null;
                    window.html2canvas = async (el, opts) => {
                        const grid = el.querySelector('[data-export-grid-cols]');
                        const cards = Array.from(grid.children);
                        const rowCounts = {};
                        cards.forEach(c => {
                            const y = Math.round(c.getBoundingClientRect().top);
                            rowCounts[y] = (rowCounts[y] || 0) + 1;
                        });
                        const titleEl = el.querySelector('[data-export-dept-title]');
                        const maxAvatarDelta = Math.max(...cards.map(card => {
                            const avatars = Array.from(card.querySelectorAll('img, div')).filter(n => {
                                const r = n.getBoundingClientRect();
                                return Math.abs(r.width - 36) <= 1 && Math.abs(r.height - 36) <= 1;
                            });
                            if (avatars.length < 2) return 0;
                            const lefts = avatars.map(a => a.getBoundingClientRect().left);
                            return Math.max(...lefts) - Math.min(...lefts);
                        }));
                        snap = {
                            targetWidth: el.getBoundingClientRect().width,
                            gridAttr: grid.getAttribute('data-export-grid-cols'),
                            colCount: getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length,
                            cardCount: cards.length,
                            rowCounts: Object.values(rowCounts),
                            titleHeight: titleEl ? titleEl.getBoundingClientRect().height : 999,
                            maxAvatarDelta,
                            scale: opts ? opts.scale : 0,
                        };
                        const c = document.createElement('canvas');
                        c.width = 1360;
                        c.height = 700;
                        return c;
                    };
                    await StaffPage.exportTeamImage();
                    return snap;
                }"""
            )
            self.assertEqual(res8["gridAttr"], "4", res8)
            self.assertEqual(res8["colCount"], 4, res8)
            self.assertEqual(round(res8["targetWidth"]), 1360, res8)
            self.assertEqual(res8["cardCount"], 8, res8)
            self.assertEqual(sorted(res8["rowCounts"]), [4, 4], res8)
            self.assertLessEqual(res8["titleHeight"], 34.0, res8)
            self.assertLessEqual(res8["maxAvatarDelta"], 0.5, res8)
            self.assertGreaterEqual(res8["scale"] * res8["targetWidth"], 2560, res8)

            # Fallback check: 6 teams -> 3 columns / 1100px
            res6 = page.evaluate(
                r"""async () => {
                    const all = Store.getAll('specialTeams');
                    const origGetAll = Store.getAll.bind(Store);
                    Store.getAll = (k) => k === 'specialTeams' ? all.slice(0, 6) : origGetAll(k);
                    let snap = null;
                    window.html2canvas = async (el, opts) => {
                        const grid = el.querySelector('[data-export-grid-cols]');
                        snap = {
                            targetWidth: el.getBoundingClientRect().width,
                            gridAttr: grid.getAttribute('data-export-grid-cols'),
                            colCount: getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length,
                            cardCount: grid.children.length,
                        };
                        const c = document.createElement('canvas');
                        c.width = 1100;
                        c.height = 700;
                        return c;
                    };
                    try {
                        await StaffPage.exportTeamImage();
                    } finally {
                        Store.getAll = origGetAll;
                    }
                    return snap;
                }"""
            )
            self.assertEqual(res6["gridAttr"], "3", res6)
            self.assertEqual(res6["colCount"], 3, res6)
            self.assertEqual(round(res6["targetWidth"]), 1100, res6)
            self.assertEqual(res6["cardCount"], 6, res6)
        finally:
            ctx.close()

        self.assertEqual(console_errors, [], f"Console errors: {console_errors}")
        self.assertEqual(page_errors, [], f"Page errors: {page_errors}")


if __name__ == "__main__":
    unittest.main()
