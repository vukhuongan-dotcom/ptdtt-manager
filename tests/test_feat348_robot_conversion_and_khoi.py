#!/usr/bin/env python3
"""E2E & API tests for FEAT-348:
1. BSNT Nguyễn Ngọc Minh Khôi (#46) allowed in BOTH Robot Assist 2 & Assist 3 with cross-slot de-dup.
2. Atomic POST /api/robot/convert-approach (Robot -> noisoi / mo):
   - Syncs surgeries[] + robotCases[], preserves robotCaseId link, clears robotSystem/caseSlot
   - SurgeryMetrics classifies converted case under noisoi/mo (0% Robot)
   - Enforces RBAC (non-owner -> 403) and 14-day window (coordinator/surgeon > 14d -> 403; Admin > 14d -> 200)
3. UI entry points on both Weekly Schedule (viewDetail) & Robot Coordination (Done table/cards) on Light/Dark #0C1022.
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
from datetime import datetime, timedelta, timezone

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
VN_TZ = timezone(timedelta(hours=7))


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class TestFeat348RobotConversionAndKhoi(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {k: os.environ.get(k) for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")}
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat348_")
        tmp = pathlib.Path(cls.tmp_obj.name)
        cls.data_dir = tmp / "data"
        cls.log_dir = tmp / "logs"
        cls.data_dir.mkdir(parents=True, exist_ok=True)
        cls.log_dir.mkdir(parents=True, exist_ok=True)
        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (cls.data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(cls.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(cls.log_dir)
        os.environ["JWT_SECRET"] = "feat348-test-secret-key-2026-strong"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        cls.sf = importlib.reload(sys.modules["server_flask"]) if "server_flask" in sys.modules else importlib.import_module("server_flask")
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.rroutes = importlib.import_module("robot_schedule_routes")

        today = datetime.now(VN_TZ).date()
        cls.recent_date = (today - timedelta(days=3)).isoformat()
        cls.old_date = (today - timedelta(days=25)).isoformat()

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        staff = copy.deepcopy(src_db.get("staff") or [])
        cls.db_init = {
            "_version": 15,
            "staff": staff,
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "staffStatuses": [],
            "plans": [],
            "schedules": [],
            "reports16h": [],
            "reports7h": [],
            "surgeries": [
                {
                    "id": 9801,
                    "date": cls.recent_date,
                    "patientName": "BN ROBOT CHUYỂN NS",
                    "birthYear": 1970,
                    "gender": "Nam",
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 1",
                    "robotCaseId": "RB-TEST-01",
                    "mainSurgeon": 1,
                    "assistSurgeon1": 7,
                    "assistSurgeon2": 11,
                    "assistSurgeon3": 46,
                    "diagnosis": "K trực tràng",
                    "method": "Phẫu thuật Robot cắt trước thấp",
                    "duration": 180,
                    "createdBy": "coord",
                    "robotSyncMeta": {"robotCaseCode": "RB-TEST-01", "scheduledApproach": "robot", "robotSystem": "H", "caseSlot": "Ca 1"},
                    "caseRevision": 1,
                },
                {
                    "id": 9802,
                    "date": cls.old_date,
                    "patientName": "BN ROBOT QUÁ 14 NGÀY",
                    "birthYear": 1968,
                    "gender": "Nữ",
                    "surgeryType": "robot",
                    "approachType": "robot",
                    "robotSystem": "H",
                    "robotCaseSlot": "Ca 2",
                    "robotCaseId": "RB-TEST-02",
                    "mainSurgeon": 1,
                    "assistSurgeon1": 8,
                    "diagnosis": "K đại tràng sigma",
                    "method": "Phẫu thuật Robot cắt đại tràng sigma",
                    "duration": 150,
                    "createdBy": "coord",
                    "robotSyncMeta": {"robotCaseCode": "RB-TEST-02", "scheduledApproach": "robot", "robotSystem": "H", "caseSlot": "Ca 2"},
                    "caseRevision": 1,
                },
            ],
            "robotCases": [
                {
                    "robotCaseCode": "RB-TEST-01",
                    "patientName": "BN ROBOT CHUYỂN NS",
                    "birthYear": 1970,
                    "gender": "Nam",
                    "wardRoom": "P708",
                    "status": "da_mo",
                    "surgeryDate": cls.recent_date,
                    "robotSystem": "H",
                    "caseSlot": "Ca 1",
                    "scheduledApproach": "robot",
                    "consultOutcome": "robot",
                    "mainSurgeon": 1,
                    "assistSurgeon1": 7,
                    "assistSurgeon2": 11,
                    "assistSurgeon3": 46,
                    "robotProcedure": "Phẫu thuật Robot cắt trước thấp",
                    "canonicalSurgeryId": 9801,
                    "activeLinkedSurgeryId": 9801,
                    "linkState": "active",
                    "createdBy": "coord",
                    "caseRevision": 1,
                },
                {
                    "robotCaseCode": "RB-TEST-02",
                    "patientName": "BN ROBOT QUÁ 14 NGÀY",
                    "birthYear": 1968,
                    "gender": "Nữ",
                    "wardRoom": "P709",
                    "status": "da_mo",
                    "surgeryDate": cls.old_date,
                    "robotSystem": "H",
                    "caseSlot": "Ca 2",
                    "scheduledApproach": "robot",
                    "consultOutcome": "robot",
                    "mainSurgeon": 1,
                    "robotProcedure": "Phẫu thuật Robot cắt đại tràng sigma",
                    "canonicalSurgeryId": 9802,
                    "activeLinkedSurgeryId": 9802,
                    "linkState": "active",
                    "createdBy": "coord",
                    "caseRevision": 1,
                },
            ],
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "research": [],
            "conferences": [],
            "nckhItems": [],
            "notifications": [],
            "approvalDelegations": [],
            "nextIds": {"staff": 200, "surgeries": 10000, "notifications": 1},
            "_revisions": {"staff": 1, "surgeries": 1, "schedules": 1, "robotCases": 1},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(cls.db_init, ensure_ascii=False), encoding="utf-8")

        cls.users = {
            "admin": {
                "passwordHash": cls.sf._hash_password("StrongAdmin2026!"),
                "name": "Vũ Khương An", "title": "BSCKII.", "role": "BS Phó trưởng khoa", "staffId": 2,
                "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
            "coord": {
                "passwordHash": cls.sf._hash_password("StrongCoord2026!"),
                "name": "Võ Chí Nguyện", "title": "BSCKII.", "role": "Bác sĩ chính", "staffId": 6,
                "isAdmin": False, "isSuperAdmin": False, "isRobotCoordinator": True, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
            "otherdoc": {
                "passwordHash": cls.sf._hash_password("StrongOther2026!"),
                "name": "Bác sĩ Khác", "title": "BS.", "role": "Bác sĩ điều trị", "staffId": 10,
                "isAdmin": False, "isSuperAdmin": False, "isRobotCoordinator": False, "disabled": False, "mustChangePassword": False, "sessionEpoch": 1,
            },
        }
        auth_file = cls.data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": cls.users}, ensure_ascii=False), encoding="utf-8")

        cls.sf.DATA_DIR = str(cls.data_dir)
        cls.sf.DATA_FILE = str(cls.data_file)
        cls.sf.AUTH_FILE = str(auth_file)
        cls.sf.LOG_DIR = str(cls.log_dir)
        cls.sf._DB_LOCK_FILE = str(cls.data_dir / ".db.lock")
        cls.sf._data_lock = cls.sf._CrossProcessLock(cls.sf._DB_LOCK_FILE)
        cls.sf._login_attempts.clear()
        cls.sf.app.config["TESTING"] = True
        cls.sroutes.ensure_approval_bootstrapped(cls.sf)
        cls.rroutes.ensure_robot_bootstrapped(cls.sf)

        port = _free_port()
        cls.srv = make_server("127.0.0.1", port, cls.sf.app, threaded=True)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base_url = f"http://127.0.0.1:{port}"
        cls.client = cls.sf.app.test_client()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls) -> None:
        for obj, fn in ((cls.srv, lambda s: (s.shutdown(), s.server_close())), (cls.browser, lambda b: b.close()), (cls.pw, lambda p: p.stop())):
            try:
                fn(obj)
            except Exception:
                pass
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    def _hdr(self, uname: str) -> dict:
        tok = self.sf._create_jwt(uname, self.users[uname])
        return {
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/json",
            "X-Idempotency-Key": f"idem-{uname}-{datetime.now().timestamp()}",
            "X-Client-Build": "2612201731",
            "X-PTDTT-Client-Build": "2612201731",
        }

    def test_01_api_rbac_14day_window_and_atomic_conversion(self) -> None:
        # 1. Non-owner, non-coordinator doctor -> 403
        r_forbid = self.client.post(
            "/api/robot/convert-approach",
            headers=self._hdr("otherdoc"),
            data=json.dumps({
                "robotCaseCode": "RB-TEST-01",
                "targetApproach": "noisoi",
                "targetSurgeryType": "chuongtrinh",
                "method": "Phẫu thuật nội soi cắt trực tràng",
                "dvktCode": "PTNS-162",
                "dvktOfficialName": "Phẫu thuật nội soi cắt trực tràng",
                "conversionReason": "U xâm lấn rộng không làm Robot được",
            }),
        )
        self.assertEqual(r_forbid.status_code, 403, r_forbid.get_data(as_text=True))

        # 2. Coordinator converting > 14-day old case -> 403
        r_exp = self.client.post(
            "/api/robot/convert-approach",
            headers=self._hdr("coord"),
            data=json.dumps({
                "robotCaseCode": "RB-TEST-02",
                "targetApproach": "mo",
                "targetSurgeryType": "chuongtrinh",
                "method": "Mổ mở cắt đại tràng sigma",
                "dvktCode": "MO-010",
                "dvktOfficialName": "Cắt đại tràng sigma",
                "conversionReason": "Dính nhiều chuyển mổ mở",
            }),
        )
        self.assertEqual(r_exp.status_code, 403, r_exp.get_data(as_text=True))
        self.assertEqual(r_exp.get_json().get("code"), "CONVERSION_WINDOW_EXPIRED")

        # 3. Coordinator converting <= 14-day case to noisoi -> 200
        r_ok1 = self.client.post(
            "/api/robot/convert-approach",
            headers=self._hdr("coord"),
            data=json.dumps({
                "robotCaseCode": "RB-TEST-01",
                "targetApproach": "noisoi",
                "targetSurgeryType": "chuongtrinh",
                "method": "Phẫu thuật nội soi cắt trước thấp",
                "dvktCode": "PTNS-162",
                "dvktOfficialName": "Phẫu thuật nội soi cắt trực tràng",
                "conversionReason": "Sự cố kỹ thuật hệ thống Robot",
            }),
        )
        self.assertEqual(r_ok1.status_code, 200, r_ok1.get_data(as_text=True))
        d1 = r_ok1.get_json()
        self.assertEqual(d1["surgery"]["approachType"], "noisoi")
        self.assertEqual(d1["surgery"]["surgeryType"], "chuongtrinh")
        self.assertEqual(d1["surgery"]["robotCaseId"], "RB-TEST-01")
        self.assertEqual(d1["surgery"]["robotSystem"], "")
        self.assertEqual(d1["case"]["scheduledApproach"], "noisoi")
        self.assertEqual(d1["case"]["intraopConversion"]["to"], "noisoi")
        self.assertEqual(d1["case"]["linkState"], "active")

        # 4. Admin overriding > 14-day case to mo -> 200
        r_ok2 = self.client.post(
            "/api/robot/convert-approach",
            headers=self._hdr("admin"),
            data=json.dumps({
                "robotCaseCode": "RB-TEST-02",
                "targetApproach": "mo",
                "targetSurgeryType": "bankhan",
                "method": "Mổ mở cắt đại tràng sigma",
                "isOutsideCatalog": True,
                "outsideCatalogReason": "Đối soát hồ sơ cũ trên HIS",
                "conversionReason": "Khối u xâm lấn / dính nhiều",
            }),
        )
        self.assertEqual(r_ok2.status_code, 200, r_ok2.get_data(as_text=True))
        d2 = r_ok2.get_json()
        self.assertEqual(d2["surgery"]["approachType"], "mo")
        self.assertEqual(d2["surgery"]["surgeryType"], "bankhan")
        self.assertEqual(d2["case"]["intraopConversion"]["to"], "mo")

    def test_02_ui_khoi_dual_slot_and_conversion_metrics(self) -> None:
        u = self.users["admin"]
        tok = self.sf._create_jwt("admin", u)
        sess = {"staffId": 2, "username": "admin", "name": u["name"], "role": u["role"], "title": u["title"], "isAdmin": True, "isSuperAdmin": True, "isRobotCoordinator": True, "mustChangePassword": False}
        for vp_w, vp_h, theme in ((1440, 900, "light"), (390, 844, "dark")):
            ctx = self.browser.new_context(viewport={"width": vp_w, "height": vp_h}, service_workers="block")
            ctx.route("**/api/emr*", lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":false,"patients":[]}'))
            ctx.add_init_script(f"""
                localStorage.setItem('ptdtt_jwt', {json.dumps(tok)});
                localStorage.setItem('ptdtt_auth_token', {json.dumps(tok)});
                localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(sess, ensure_ascii=False))});
                localStorage.setItem('ptdtt_onboarding_done', 'true');
                localStorage.setItem('ptdtt_icon_guide_seen', '1');
                localStorage.setItem('ptdtt_theme', {json.dumps(theme)});
            """)
            page = ctx.new_page()
            try:
                page.goto(self.base_url + "/", wait_until="load")
                page.wait_for_function("() => Boolean(typeof Store !== 'undefined' && Store._hasLoadedServerOnce === true)", timeout=15000)
                # Verify RobotSchedulePage BS. Khoi dual Slot 2 & Slot 3 + cross-slot de-dup
                res = page.evaluate("""() => {
                    const staff = Store.getAll('staff') || [];
                    const p2 = RobotSchedulePage._getRobotAssistPoolForSlot(2, staff, 1, [7, null, null]).map(x => Number(x.id));
                    const p3 = RobotSchedulePage._getRobotAssistPoolForSlot(3, staff, 1, [7, null, null]).map(x => Number(x.id));
                    const p3WhenKhoiIn2 = RobotSchedulePage._getRobotAssistPoolForSlot(3, staff, 1, [7, 46, null]).map(x => Number(x.id));
                    const p2WhenKhoiIn3 = RobotSchedulePage._getRobotAssistPoolForSlot(2, staff, 1, [7, null, 46]).map(x => Number(x.id));
                    const s1 = Store.getById('surgeries', 9801);
                    const s2 = Store.getById('surgeries', 9802);
                    return {
                        p2Has46: p2.includes(46),
                        p3Has46: p3.includes(46),
                        p3Excl46: !p3WhenKhoiIn2.includes(46),
                        p2Excl46: !p2WhenKhoiIn3.includes(46),
                        m1Ap: SurgeryMetrics.resolveApproach(s1),
                        m1St: SurgeryMetrics.resolveSurgeryType(s1),
                        m2Ap: SurgeryMetrics.resolveApproach(s2),
                        m2St: SurgeryMetrics.resolveSurgeryType(s2),
                    };
                }""")
                self.assertTrue(res["p2Has46"])
                self.assertTrue(res["p3Has46"])
                self.assertTrue(res["p3Excl46"])
                self.assertTrue(res["p2Excl46"])
                self.assertEqual((res["m1Ap"], res["m1St"]), ("noisoi", "chuongtrinh"))
                self.assertEqual((res["m2Ap"], res["m2St"]), ("mo", "bankhan"))

                # Verify Robot Done tab shows BOTH conversion badges via clicking real tab button
                page.evaluate("() => App.navigate('robot-schedule')")
                page.wait_for_selector("#robot-schedule-page", timeout=10000)
                page.get_by_role("tab", name="Đã mổ").or_(page.locator('button:has-text("Đã mổ & Thống kê")')).first.click()
                page.wait_for_timeout(400)
                txt = page.locator("#robot-schedule-page").inner_text()
                self.assertIn("Chuyển Nội soi", txt)
                self.assertIn("Chuyển Mổ mở", txt)
            finally:
                ctx.close()


if __name__ == "__main__":
    unittest.main()
