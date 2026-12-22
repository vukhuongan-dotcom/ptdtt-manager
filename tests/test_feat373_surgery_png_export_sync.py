"""Contract & Playwright verification for Surgery daily PNG export sync (FEAT-373)."""
from __future__ import annotations

import datetime
import importlib
import json
import os
import pathlib
import shutil
import socket
import sys
import tempfile
import threading
import time
import unittest
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent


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


class TestFeat373SurgeryPngExportSync(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat373_")
        tmp_path = pathlib.Path(cls.tmp_root_obj.name)
        data_dir = tmp_path / "data"
        log_dir = tmp_path / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)

        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                shutil.copy2(src, data_dir / rel)

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        synth_staff = (src_db.get("staff") or [])[:15]
        # Ensure we have at least 5 distinct staff IDs for Robot P1-P4
        cls.s_ids = [s["id"] for s in synth_staff[:6]]
        cls.s_names = {s["id"]: s.get("name", "") for s in synth_staff[:6]}

        synth_db = {
            "_version": 15,
            "staff": synth_staff,
            "departedStaff": [],
            "rooms": (src_db.get("rooms") or [])[:4],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [
                {
                    "id": 37301,
                    "date": "2026-12-29",
                    "patientName": "LÊ VĂN ROBOT",
                    "birthYear": 1962,
                    "gender": "Nam",
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "isFirstCase": True,
                    "duration": 180,
                    "diagnosis": "K trực tràng cao <img src=x onerror=alert(1)>",
                    "method": "Phẫu thuật Robot LAR",
                    "mainSurgeon": cls.s_ids[0],
                    "assistSurgeon1": cls.s_ids[1],
                    "assistSurgeon2": cls.s_ids[2],
                    "assistSurgeon3": cls.s_ids[3],
                    "assistSurgeon4": cls.s_ids[4],
                    "notes": "Ghi chú <b>test</b>",
                    "isTestSandboxCase": False,
                },
                {
                    "id": 37302,
                    "date": "2026-12-29",
                    "patientName": "TRẦN THỊ ĐẦU GIỜ",
                    "birthYear": 1982,
                    "gender": "Nữ",
                    "surgeryType": "chuongtrinh",
                    "approachType": "noisoi",
                    "isFirstCase": True,
                    "duration": 90,
                    "diagnosis": "Sỏi túi mật",
                    "method": "PTNS cắt túi mật",
                    "mainSurgeon": cls.s_ids[0],
                    "assistSurgeon1": cls.s_ids[1],
                    "isTestSandboxCase": False,
                },
                {
                    "id": 37303,
                    "date": "2026-12-29",
                    "patientName": "NGUYỄN CHƯA RÕ",
                    "birthYear": 1955,
                    "gender": "",
                    "surgeryType": "yeucau",
                    "approachType": "mo",
                    "isFirstCase": False,
                    "duration": 60,
                    "diagnosis": "Thoát vị bẹn phải",
                    "method": "Lichtenstein",
                    "mainSurgeon": cls.s_ids[1],
                    "admissionId": "LEGACY-99999",
                    "isTestSandboxCase": False,
                },
            ],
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
            "robotConsults": [],
        }
        (data_dir / "db.json").write_text(json.dumps(synth_db, ensure_ascii=False), encoding="utf-8")
        src_auth = json.loads((REPO_ROOT / "data" / "auth.json").read_text(encoding="utf-8"))
        (data_dir / "auth.json").write_text(json.dumps(src_auth, ensure_ascii=False), encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "feat373-png-export-secret-2026-32b"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        importlib.import_module("surgery_approval_routes")
        importlib.import_module("robot_schedule_routes")

        cls.users = src_auth.get("users", {})
        cls.user_key = "vkan" if "vkan" in cls.users else next(iter(cls.users.keys()))
        cls.token = cls.sf._create_jwt(cls.user_key, cls.users[cls.user_key])

        cls.port = _free_port()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.srv_thread = threading.Thread(
            target=lambda: cls.sf.app.run(
                host="127.0.0.1", port=cls.port, debug=False, use_reloader=False, threaded=True
            ),
            daemon=True,
        )
        cls.srv_thread.start()
        _wait_server(cls.base_url)

    @classmethod
    def tearDownClass(cls) -> None:
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        if getattr(cls, "tmp_root_obj", None):
            cls.tmp_root_obj.cleanup()

    def test_01_static_contract_no_google_fonts_no_so_nv_button_png(self) -> None:
        src = (REPO_ROOT / "js" / "surgery.js").read_text(encoding="utf-8")
        self.assertIn("Xuất PNG</button>", src)
        self.assertNotIn("Xuất JPEG</button>", src)
        fn_start = src.index("async _exportImageForDate(targetDate)")
        fn_end = src.index("openMobileFilterSheet()", fn_start)
        fn_body = src[fn_start:fn_end]
        self.assertNotIn("fonts.googleapis.com", fn_body)
        self.assertNotIn("SỐ NV", fn_body)
        self.assertNotIn("#67e8f9", fn_body)
        self.assertIn("#93c5fd", fn_body)
        self.assertIn("data-export-dept-title", fn_body)
        self.assertIn("white-space:nowrap", fn_body)

    def test_02_playwright_7col_and_8col_export_dom(self) -> None:
        u = self.users[self.user_key]
        session_obj = {
            "staffId": u.get("staffId"),
            "username": self.user_key,
            "name": u.get("name", "Vũ Khương An"),
            "role": u.get("role", "admin"),
            "title": u.get("title", ""),
            "isAdmin": bool(u.get("isAdmin", True)),
            "isSuperAdmin": bool(u.get("isSuperAdmin", True)),
            "isRobotCoordinator": bool(u.get("isRobotCoordinator", False)),
            "mustChangePassword": False,
        }
        now = datetime.datetime.now()
        today_label = f"{now.day}/{now.month}/{now.year}"

        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
            ctx.route(
                "**/api/emr*",
                lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'),
            )
            ctx.add_init_script(
                f"""
                localStorage.setItem('ptdtt_auth_token', {json.dumps(self.token)});
                localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(session_obj, ensure_ascii=False))});
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_icon_guide_seen', '1');
                """
            )
            page = ctx.new_page()
            try:
                page.goto(self.base_url + "/", wait_until="load")
                page.wait_for_function(
                    "() => Boolean(typeof SurgeryPage !== 'undefined' && typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)",
                    timeout=15000,
                )

                # Capture both approval-hidden (7 cols) and approval-shown (8 cols)
                snap = page.evaluate(
                    """async () => {
                        Utils.loadScript = () => Promise.resolve();
                        let res = {};
                        const run = async (showApp) => {
                            const origVis = SurgeryApprovalPage.isFeatureVisibleForCurrentUser;
                            const origCfg = SurgeryApprovalPage.getConfig;
                            SurgeryApprovalPage.isFeatureVisibleForCurrentUser = () => showApp;
                            SurgeryApprovalPage.getConfig = () => ({ sandboxOnlyMode: false });
                            let captured = null;
                            window.html2canvas = async (el) => {
                                const ths = Array.from(el.querySelectorAll('thead th')).map(t => t.textContent.trim());
                                const strongs = Array.from(el.querySelectorAll('tbody tr strong')).map(s => s.textContent.trim());
                                const deptTitle = el.querySelector('[data-export-dept-title]');
                                const dtRects = deptTitle ? Array.from((() => {
                                    const r = document.createRange(); r.selectNodeContents(deptTitle); return r.getClientRects();
                                })()).filter(x => x.width > 0.5 && x.height > 0.5) : [];
                                const dtLines = [];
                                dtRects.forEach(r => { if (!dtLines.some(y => Math.abs(y - r.top) < 3)) dtLines.push(r.top); });
                                captured = {
                                    ths,
                                    html: el.innerHTML,
                                    text: el.textContent || '',
                                    strongs,
                                    imgCount: el.querySelectorAll('tbody img').length,
                                    bCount: el.querySelectorAll('tbody em b').length,
                                    overflow: el.scrollWidth > el.clientWidth + 1,
                                    deptLineCount: dtLines.length || 1,
                                };
                                const cv = document.createElement('canvas'); cv.width = 10; cv.height = 10;
                                return cv;
                            };
                            await SurgeryPage._exportImageForDate(new Date(2026, 11, 29));
                            SurgeryApprovalPage.isFeatureVisibleForCurrentUser = origVis;
                            SurgeryApprovalPage.getConfig = origCfg;
                            return captured;
                        };
                        res.cols7 = await run(false);
                        res.cols8 = await run(true);
                        return res;
                    }"""
                )

                c7 = snap["cols7"]
                c8 = snap["cols8"]
                self.assertEqual(len(c7["ths"]), 7, c7["ths"])
                self.assertEqual(c7["ths"], ["STT", "BỆNH NHÂN", "CHẨN ĐOÁN", "PHƯƠNG PHÁP PT", "LOẠI", "Ê-KÍP MỔ", "TG"])
                self.assertEqual(len(c8["ths"]), 8, c8["ths"])
                self.assertEqual(c8["ths"][-1], "DUYỆT KHOA")

                # No SỐ NV, no legacy admissionId leaked, no external fonts, no teal
                self.assertNotIn("SỐ NV", c7["text"])
                self.assertNotIn("LEGACY-99999", c7["text"])
                self.assertNotIn("fonts.googleapis.com", c7["html"])
                self.assertNotIn("#67e8f9", c7["html"])

                # Only patient names use <strong> inside tbody tr (preserves test_feat254)
                self.assertEqual(
                    c7["strongs"],
                    ["LÊ VĂN ROBOT", "TRẦN THỊ ĐẦU GIỜ", "NGUYỄN CHƯA RÕ"],
                )

                # Gender & Year merged below patient name
                self.assertIn("1962 · Nam", c7["text"])
                self.assertIn("1982 · Nữ", c7["text"])
                self.assertIn("1955 · —", c7["text"])

                # Ca đầu pill renders ONLY once (non-Robot first case, NOT Robot case)
                self.assertEqual(c7["text"].count("Ca đầu"), 1)
                self.assertIn("Hinotori · Ca 1", c7["text"])

                # Robot Phụ 1 - Phụ 4 each on its own single unbroken line (FEAT-374) & non-Robot Phụ:
                p1 = self.s_names[self.s_ids[1]]
                p2 = self.s_names[self.s_ids[2]]
                p3 = self.s_names[self.s_ids[3]]
                p4 = self.s_names[self.s_ids[4]]
                self.assertIn(f"Phụ 1: {p1}", c7["text"])
                self.assertIn(f"Phụ 2: {p2}", c7["text"])
                self.assertIn(f"Phụ 3: {p3}", c7["text"])
                self.assertIn(f"Phụ 4: {p4}", c7["text"])
                self.assertNotIn(f"P1: {p1}", c7["text"])
                self.assertNotIn(f"P3: {p3}", c7["text"])
                self.assertIn(f"white-space:nowrap\">Phụ 1: {p1}</div>", c7["html"])
                self.assertIn(f"white-space:nowrap\">Phụ 2: {p2}</div>", c7["html"])
                self.assertIn(f"white-space:nowrap\">Phụ 3: {p3}</div>", c7["html"])
                self.assertIn(f"white-space:nowrap\">Phụ 4: {p4}</div>", c7["html"])
                self.assertIn(f"Phụ: {p1}", c7["text"])

                # Footer shows today's export date (not future surgery date 29/12/2026)
                self.assertIn(f"ngày {today_label}", c7["text"])
                self.assertNotIn("Xuất lúc", c7["text"].split("ngày 29/12/2026")[1] if "ngày 29/12/2026" in c7["text"] else "")
                self.assertIn("LỊCH MỔ NGÀY 29/12/2026", c7["text"])

                # XSS escaped & geometry clean
                self.assertEqual(c7["imgCount"], 0)
                self.assertEqual(c7["bCount"], 0)
                self.assertIn("&lt;img src=x onerror=alert(1)&gt;", c7["html"])
                self.assertFalse(c7["overflow"])
                self.assertEqual(c7["deptLineCount"], 1)
            finally:
                ctx.close()
                browser.close()


if __name__ == "__main__":
    unittest.main()
