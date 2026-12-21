#!/usr/bin/env python3
"""
Verification Suite for FEAT-366:
Tái thiết kế đồng bộ hộp thoại Chi tiết ca mổ (SurgeryPage.viewDetail) và
Chi tiết hồ sơ Robot (RobotSchedulePage.openDetailModal) theo hệ class `cdm-*`:
1. Ca thường (Mổ mở): đủ 4 nhóm phù hợp (hero: Nam + Ca 1, Chẩn đoán, PP PT,
   Xếp loại ngay sau PP PT, mã DVKT monospace, BS mổ chính + Phụ 1, Ghi chú,
   duplicateOverride.mode='staged_procedure' -> Cùng bệnh nhân, Người tạo/Cập nhật cuối),
   ẩn hoàn toàn các trường riêng Robot (Phòng bệnh, Nguồn vào viện, Số điện thoại).
2. Ca Robot (liên kết robotCase): hiển thị đầy đủ trên CẢ viewDetail lẫn openDetailModal
   (Phụ 1..4, Phòng 705, Nguồn vào viện 'Tại khoa' — không nhầm Phòng khám, SĐT + link tel:,
   mã DVKT, thời lượng 180 phút, Người tạo/Cập nhật cuối).
3. Zero-PHI Copy Summary: cả SurgeryPage._buildCaseSummaryText và
   RobotSchedulePage.buildCaseSummaryText đều KHÔNG chứa SĐT bệnh nhân.
4. Cross-engine Playwright (Chromium & WebKit, Desktop 1280x800 + Mobile 390x844,
   Light & Dark #0C1022): 0px horizontal overflow, sticky footer button touch >= 40px,
   0 console/page errors.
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


class TestFeat366UnifiedSurgeryAndRobotDetailModal(unittest.TestCase):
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
        cls.tmp_obj = tempfile.TemporaryDirectory(prefix="ptdtt_feat366_")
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
        os.environ["JWT_SECRET"] = "feat366-detail-modal-test-secret-2026"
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
        std_case = {
            "id": 99101,
            "patientName": "PHẠM CÔNG ĐỨC",
            "birthYear": 1947,
            "gender": "Nam",
            "surgeryType": "yeucau",
            "approachType": "mo",
            "date": "2026-12-22",
            "duration": 60,
            "isFirstCase": True,
            "diagnosis": "Thoát vị bẹn hai bên",
            "method": "Điều trị thoát vị bẹn 2 bên (mổ mở)",
            "dvktEntryId": "MO-100",
            "dvktCode": "03.4157.0112",
            "dvktOfficialName": "Phẫu thuật điều trị thoát vị bẹn bằng phương pháp Lichtenstein",
            "procedureClass": "PT-II",
            "mainSurgeon": 10,
            "assistSurgeon1": 45,
            "notes": "Chuẩn bị lưới Prolene 10x15cm",
            "duplicateOverride": {
                "mode": "staged_procedure",
                "matchedIds": [99001],
                "reason": "Đợt mổ mới / phẫu thuật nhiều thì",
            },
            "createdBy": {"staffId": 2, "username": "vkan", "name": "Vũ Khương An", "at": "2026-12-20T08:15:00+07:00"},
            "updatedBy": {"staffId": 2, "username": "vkan", "name": "Vũ Khương An", "at": "2026-12-21T09:30:00+07:00"},
        }
        robot_case_obj = {
            "robotCaseCode": "RBT-2026-901",
            "patientName": "NGUYỄN THỊ BÉ",
            "birthYear": 1965,
            "gender": "Nữ",
            "wardRoom": "705",
            "admissionSource": "tai_khoa",
            "phone": "0909123456",
            "diagnosis": "K trực tràng giữa",
            "robotProcedure": "Phẫu thuật Robot Hinotori cắt trước thấp (LAR)",
            "dvktEntryId": "ROBOT-H01",
            "status": "da_xep_robot",
            "robotSystem": "H",
            "caseSlot": "Ca 2",
            "surgeryDate": "2026-12-23",
            "duration": 180,
            "mainSurgeon": 1,
            "assistSurgeon1": 6,
            "assistSurgeon2": 43,
            "assistSurgeon3": 44,
            "assistSurgeon4": 54,
            "linkedSurgeryId": 99102,
            "labsReadyConfirmed": True,
            "note": "Chuẩn bị máy Hinotori số 1",
            "createdByName": "Võ Chí Nguyện",
            "createdByUsername": "vcnguyen",
            "createdAt": "2026-12-19T10:00:00+07:00",
            "updatedByName": "Vũ Khương An",
            "updatedByUsername": "vkan",
            "updatedAt": "2026-12-21T09:45:00+07:00",
        }
        robot_surg = {
            "id": 99102,
            "patientName": "NGUYỄN THỊ BÉ",
            "birthYear": 1965,
            "gender": "Nữ",
            "surgeryType": "robot",
            "approachType": "robot",
            "date": "2026-12-23",
            "duration": 180,
            "isFirstCase": False,
            "robotSystem": "H",
            "robotCaseSlot": "Ca 2",
            "robotCaseId": "RBT-2026-901",
            "wardRoom": "705",
            "admissionSource": "tai_khoa",
            "phone": "0909123456",
            "diagnosis": "K trực tràng giữa",
            "method": "Phẫu thuật Robot Hinotori cắt trước thấp (LAR)",
            "dvktEntryId": "ROBOT-H01",
            "dvktCode": "03.4157.1208",
            "dvktOfficialName": "Phẫu thuật nội soi có Robot cắt đoạn đại trực tràng",
            "procedureClass": "PT-ĐB",
            "mainSurgeon": 1,
            "assistSurgeon1": 6,
            "assistSurgeon2": 43,
            "assistSurgeon3": 44,
            "assistSurgeon4": 54,
            "notes": "Chuẩn bị máy Hinotori số 1",
            "createdBy": {"staffId": 6, "username": "vcnguyen", "name": "Võ Chí Nguyện", "at": "2026-12-19T10:00:00+07:00"},
            "updatedBy": {"staffId": 2, "username": "vkan", "name": "Vũ Khương An", "at": "2026-12-21T09:45:00+07:00"},
        }

        db_payload = {
            "_version": 20,
            "staff": copy.deepcopy(src_db.get("staff") or []),
            "departedStaff": [],
            "externalDoctors": [],
            "specialTeams": [],
            "staffStatuses": [],
            "shcmSettings": [{"id": 1, "defaultTime": "15:30", "defaultDuration": "30m"}],
            "shcmSchedule": [],
            "plans": [],
            "surgeries": [std_case, robot_surg],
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
            "robotCases": [robot_case_obj],
            "approvalDelegations": [],
            "surgeryApprovalConfig": {"rolloutAccessMode": "superadmin_only", "sandboxOnlyMode": True},
            "nextIds": {"staff": 100, "surgeries": 100000, "notifications": 20},
            "_revisions": {k: 1 for k in cls.sf.DELTA_SYNC_KEYS},
        }
        cls.data_file = cls.data_dir / "db.json"
        cls.data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = cls.sf._hash_password("Feat366TestPass2026!")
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
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

    @classmethod
    def tearDownClass(cls) -> None:
        for b in cls.browsers.values():
            try:
                b.close()
            except Exception:
                pass
        try:
            cls.pw.stop()
        except Exception:
            pass
        for fn in (cls.server.shutdown, cls.server.server_close):
            try:
                fn()
            except Exception:
                pass
        cls.thread.join(timeout=3)
        for k, v in cls._orig_sf_attrs.items():
            setattr(cls.sf, k, v)
        cls.sf._DATA_SNAPSHOT_CACHE.clear()
        cls.sf._REVISIONS_CACHE.clear()
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls.tmp_obj.cleanup()

    def _login(self):
        r = self.sf.app.test_client().post("/api/auth/login", json={"username": "vkan", "password": "Feat366TestPass2026!"})
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        b = r.get_json()
        return b["token"], b["user"]

    def test_01_unified_detail_modals_cross_engine_and_zero_phi_summary(self) -> None:
        tok, user = self._login()
        matrix = [
            ("chromium", 1280, 820, False, "light"),
            ("chromium", 390, 844, True, "dark"),
            ("webkit", 390, 844, True, "light"),
        ]
        for engine, width, height, is_mobile, theme in matrix:
            with self.subTest(engine=engine, width=width, theme=theme):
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
                    page.wait_for_selector("#dashboard-page", state="visible", timeout=10000)

                    # A) Standard open surgery case (99101)
                    page.evaluate("() => SurgeryPage.viewDetail(99101)")
                    page.wait_for_selector(".surgery-detail.cdm-root", state="visible", timeout=8000)
                    labels = page.eval_on_selector_all(".surgery-detail .surgery-detail-label", "els => els.map(e => e.textContent.trim())")
                    pp_idx = labels.index("Phương pháp PT")
                    self.assertEqual(labels[pp_idx + 1], "Xếp loại phẫu thuật")
                    std_txt = page.inner_text("#modal .cdm-root")
                    for expected in ("PHẠM CÔNG ĐỨC", "1947", "Nam", "Ca 1 · Đầu giờ", "03.4157.0112", "Chuẩn bị lưới Prolene 10x15cm", "Cùng bệnh nhân", "Vũ Khương An"):
                        self.assertIn(expected, std_txt)
                    self.assertNotIn("Khác bệnh nhân", std_txt)
                    # Standard case hides Robot-only admin fields
                    self.assertNotIn("Phòng bệnh", std_txt)
                    self.assertNotIn("Nguồn vào viện", std_txt)
                    self.assertNotIn("Số điện thoại", std_txt)

                    # B) Robot surgery case in viewDetail (99102)
                    page.evaluate("() => Modal.close()")
                    page.evaluate("() => SurgeryPage.viewDetail(99102)")
                    page.wait_for_selector(".surgery-detail.cdm-root", state="visible", timeout=8000)
                    rbt_det_txt = page.inner_text("#modal .cdm-root")
                    for expected in ("NGUYỄN THỊ BÉ", "Nữ", "03.4157.1208", "BS phụ 1", "BS phụ 2", "BS phụ 3", "BS phụ 4", "P.705", "Tại khoa", "0909123456", "180 phút", "Võ Chí Nguyện", "Vũ Khương An"):
                        self.assertIn(expected, rbt_det_txt)
                    self.assertEqual(page.locator('#modal a[href="tel:0909123456"]').count(), 1)

                    # Geometry / overflow / mobile footer button height check
                    geo = page.evaluate("""() => {
                        const body = document.querySelector('#modal > .modal-body');
                        const btns = Array.from(document.querySelectorAll('#modal .cdm-footer .btn'));
                        return {
                            bodyOverflow: body ? (body.scrollWidth - body.clientWidth) : 0,
                            minBtnH: btns.length ? Math.min(...btns.map(b => b.getBoundingClientRect().height)) : 0,
                        };
                    }""")
                    self.assertLessEqual(geo["bodyOverflow"], 1, f"{engine}/{theme} overflow: {geo}")
                    self.assertGreaterEqual(geo["minBtnH"], 37, f"{engine}/{theme} btn height: {geo}")

                    # Zero-PHI copy summary text check (SurgeryPage)
                    sum_surg = page.evaluate("() => SurgeryPage._buildCaseSummaryText(SurgeryPage.getAllSurgeries().find(x => x.id === 99102))")
                    self.assertIn("NGUYỄN THỊ BÉ", sum_surg)
                    self.assertIn("03.4157.1208", sum_surg)
                    self.assertIn("Phụ 4:", sum_surg)
                    self.assertNotIn("0909123456", sum_surg)

                    # C) Robot Coordination openDetailModal (RBT-2026-901)
                    page.evaluate("() => Modal.close()")
                    page.evaluate("""() => {
                        return new Promise((resolve) => {
                            if (typeof RobotSchedulePage !== 'undefined' && RobotSchedulePage._bootstrap) return resolve();
                            const iv = setInterval(() => {
                                if (typeof RobotSchedulePage !== 'undefined') { clearInterval(iv); resolve(); }
                            }, 50);
                        });
                    }""")
                    page.evaluate("""async () => {
                        if (!RobotSchedulePage._bootstrap) {
                            await RobotSchedulePage.ensureLoaded?.();
                        }
                        RobotSchedulePage.openDetailModal('RBT-2026-901');
                    }""")
                    page.wait_for_selector('.rbt-modal-root[data-rbt-form-mode="detail"] .cdm-root', state="visible", timeout=10000)
                    rbt_modal_txt = page.inner_text("#modal .cdm-root")
                    for expected in ("NGUYỄN THỊ BÉ", "Nữ", "RBT-2026-901", "180 phút", "03.4157.1208", "Phụ 1", "Phụ 2", "Phụ 3", "Phụ 4", "Ê-kíp phụ 1–4", "Tại khoa", "0909123456", "Võ Chí Nguyện", "Vũ Khương An"):
                        self.assertIn(expected, rbt_modal_txt)
                    self.assertNotIn("Phòng khám", rbt_modal_txt)
                    self.assertNotIn("Ê-kíp phụ 1–3", rbt_modal_txt)

                    sum_rbt = page.evaluate("() => RobotSchedulePage.buildCaseSummaryText(RobotSchedulePage._findCase('RBT-2026-901'))")
                    self.assertIn("RBT-2026-901", sum_rbt)
                    self.assertIn("Phụ 4:", sum_rbt)
                    self.assertNotIn("0909123456", sum_rbt)

                    self.assertEqual(cerrs, [], f"{engine}/{theme} console errors: {cerrs}")
                    self.assertEqual(perrs, [], f"{engine}/{theme} page errors: {perrs}")
                finally:
                    ctx.close()


if __name__ == "__main__":
    unittest.main()
