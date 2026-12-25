#!/usr/bin/env python3
"""
Regression & Feature Test Suite for FEAT-388:
Tinh gọn 7 xuống 6 tổ đặc trách, cân bằng tải kiêm nhiệm (Công đoàn 2 người:
BS. Phạm Vĩnh Phú & ĐD. Trần Thanh Danh), bổ sung trường Tổ trưởng (leaderId),
badge Tổ trưởng trên Desktop/Mobile/Sheet/2K PNG và sửa thiếu icon 📢.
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

SIX_TEAMS = [
    {
        "id": 1,
        "order": 1,
        "name": "Nghiên cứu khoa học & Sáng kiến cải tiến",
        "icon": "🔬",
        "leaderId": 2,
        "members": [2, 7, 9],
        "note": "Huy động BSNT hỗ trợ theo từng đề tài và đợt nghiên cứu",
    },
    {
        "id": 2,
        "order": 2,
        "name": "Quản lý chất lượng, Đề án cải tiến & Hồ sơ bệnh án điện tử",
        "icon": "📋",
        "leaderId": 6,
        "members": [6, 8, 10],
        "note": "Gộp Tổ QLCL và HSBA điện tử · BS. Như Đức đầu mối HSBA điện tử & cải tiến · ĐDT. Thùy phối hợp mảng Điều dưỡng",
    },
    {
        "id": 3,
        "order": 3,
        "name": "Kế hoạch tổng hợp & BHYT",
        "icon": "📅",
        "leaderId": 4,
        "members": [4, 10, 11],
        "note": "Kế hoạch hoạt động khoa, quy trình chuyên môn & công tác BHYT",
    },
    {
        "id": 4,
        "order": 4,
        "name": "Công đoàn",
        "icon": "🤝",
        "leaderId": 7,
        "members": [7, 28],
        "note": "Chăm lo đời sống, chế độ công đoàn viên & hoạt động kết nối nội bộ",
    },
    {
        "id": 5,
        "order": 5,
        "name": "Văn thể mỹ",
        "icon": "🎨",
        "leaderId": 12,
        "members": [12, 36, 35],
        "note": "Phong trào văn nghệ, thể thao và tổ chức sự kiện nội bộ khoa",
    },
    {
        "id": 7,
        "order": 6,
        "name": "Truyền thông",
        "icon": "📢",
        "leaderId": 9,
        "members": [9, 1, 2, 12, 11, 3, 31, 25],
        "note": "Phân công nhiệm vụ:\n• Tổng phụ trách: TS. Hữu\n• Quản lý nội dung: BS. An\n• Tổ trưởng & Fanpage: BS. Minh Đức\n• Zalo: BS. Tuyết Minh, BS. Hoan\n• CLB HMNT: ĐDT. Thùy, ĐD. Hằng, ĐD. Quan",
    },
]

EXPECTED_LEADERS_BY_ORDER = [
    "Vũ Khương An",
    "Võ Chí Nguyện",
    "Vũ Ngọc Anh Tuấn",
    "Phạm Vĩnh Phú",
    "Phạm Thị Tuyết Minh",
    "Trịnh Hoàng Minh Đức",
]


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _clean_phone(raw: str) -> str:
    return "".join(ch for ch in str(raw or "") if ch.isdigit() or ch == "+")


class TestFeat388SpecialTeamsLeaderAnd6Teams(unittest.TestCase):
    def setUp(self) -> None:
        self._orig_env = {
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
        self._tmp = tempfile.TemporaryDirectory(prefix="ptdtt_feat388_")
        tmp_root = pathlib.Path(self._tmp.name)
        data_dir = tmp_root / "data"
        log_dir = tmp_root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "feat388-special-teams-test-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["PTDTT_PUSH_DISABLED"] = "1"
        os.environ["PTDTT_DISABLE_LOCAL_AUTOLOGIN"] = "1"

        self.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )
        self._orig_sf_attrs = {
            "DATA_DIR": self.sf.DATA_DIR,
            "DATA_FILE": self.sf.DATA_FILE,
            "AUTH_FILE": self.sf.AUTH_FILE,
            "LOG_DIR": self.sf.LOG_DIR,
            "_DB_LOCK_FILE": self.sf._DB_LOCK_FILE,
            "_data_lock": self.sf._data_lock,
        }

        src_db = json.loads((REPO_ROOT / "data" / "db.json").read_text(encoding="utf-8"))
        staff = copy.deepcopy(src_db.get("staff") or [])
        self.staff_by_id = {int(s["id"]): s for s in staff if "id" in s}

        db_payload = {
            "_version": 20,
            "staff": staff,
            "departedStaff": copy.deepcopy(src_db.get("departedStaff") or []),
            "externalDoctors": [],
            "specialTeams": copy.deepcopy(SIX_TEAMS),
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
            "_revisions": {k: 1 for k in self.sf.DELTA_SYNC_KEYS},
        }
        data_file = data_dir / "db.json"
        data_file.write_text(json.dumps(db_payload, ensure_ascii=False), encoding="utf-8")

        pw_hash = self.sf._hash_password("Feat388TestPass2026!")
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
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

        self.sf.DATA_DIR = str(data_dir)
        self.sf.DATA_FILE = str(data_file)
        self.sf.AUTH_FILE = str(auth_file)
        self.sf.LOG_DIR = str(log_dir)
        self.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        self.sf._data_lock = threading.RLock()

        port = _find_free_port()
        self.server = make_server("127.0.0.1", port, self.sf.app, threaded=True)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{port}"

    def tearDown(self) -> None:
        if getattr(self, "server", None):
            self.server.shutdown()
            self.thread.join(timeout=5)
        if getattr(self, "_orig_sf_attrs", None):
            for k, v in self._orig_sf_attrs.items():
                setattr(self.sf, k, v)
        if getattr(self, "_orig_env", None):
            for k, v in self._orig_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
        self._tmp.cleanup()

    def _login_and_open_teams(self, page, *, dark: bool = False) -> tuple[list[str], list[str]]:
        console_errors: list[str] = []
        page_errors: list[str] = []
        page.on(
            "console",
            lambda msg: console_errors.append(msg.text)
            if (msg.type == "error" and "emr.com.vn" not in msg.text)
            else None,
        )
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        login_resp = self.sf.app.test_client().post(
            "/api/auth/login",
            json={"username": "vkan", "password": "Feat388TestPass2026!"},
        )
        self.assertEqual(login_resp.status_code, 200, login_resp.get_data(as_text=True))
        login_body = login_resp.get_json()
        tok, user = login_body["token"], login_body["user"]

        page.goto(self.base_url + "/manifest.json", wait_until="load", timeout=10000)
        page.evaluate(
            """([tok, userJson, theme]) => {
                localStorage.setItem('ptdtt_jwt', tok);
                localStorage.setItem('ptdtt_user', userJson);
                localStorage.setItem('ptdtt_lastActivity', String(Date.now()));
                localStorage.setItem('ptdtt_onboarding_v3_done', '1');
                localStorage.setItem('ptdtt_disable_tutorials', '1');
                localStorage.setItem('ptdtt_theme', theme);
            }""",
            [tok, json.dumps(user), "dark" if dark else "light"],
        )
        page.goto(self.base_url + "/", wait_until="networkidle", timeout=15000)
        page.wait_for_function("() => typeof StaffPage !== 'undefined' && typeof App !== 'undefined'", timeout=15000)
        page.evaluate(
            """() => {
                StaffPage.activeTab = 'teams';
                App.navigate('staff');
            }"""
        )
        page.wait_for_selector("#team-export-grid .team-card", state="attached", timeout=10000)
        return console_errors, page_errors

    def test_desktop_light_dark_form_and_export_png(self) -> None:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            for theme in ("light", "dark"):
                ctx = browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
                ctx.route(
                    "**/api/emr*",
                    lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'),
                )
                page = ctx.new_page()
                console_errors, page_errors = self._login_and_open_teams(page, dark=(theme == "dark"))

                if theme == "dark":
                    bg = page.evaluate("() => getComputedStyle(document.documentElement).getPropertyValue('--ds-bg-canvas').trim() || getComputedStyle(document.body).backgroundColor")
                    self.assertTrue(bg, "Dark theme token should resolve")

                info = page.evaluate(
                    """() => {
                        const cards = Array.from(document.querySelectorAll('#team-export-grid .team-card'));
                        return cards.map(c => {
                            const items = Array.from(c.querySelectorAll('.team-member-item'));
                            const first = items[0];
                            const badge = first ? first.querySelector('.team-leader-badge') : null;
                            const firstAv = first ? first.querySelector('.avatar, [class^="staff-avatar-"]') : null;
                            const firstLeft = firstAv ? firstAv.getBoundingClientRect().left : null;
                            let maxAvatarLeftDelta = 0;
                            for (let i = 1; i < items.length; i++) {
                                const av = items[i].querySelector('.avatar, [class^="staff-avatar-"]');
                                if (firstLeft !== null && av) {
                                    maxAvatarLeftDelta = Math.max(maxAvatarLeftDelta, Math.abs(av.getBoundingClientRect().left - firstLeft));
                                }
                            }
                            return {
                                id: c.getAttribute('data-team-id'),
                                memberCount: items.length,
                                firstIsLeader: first ? first.classList.contains('is-leader') : false,
                                firstName: first ? (first.querySelector('.team-member-name')?.textContent || '').trim() : '',
                                badgeText: badge ? badge.textContent.trim() : '',
                                badgesInCard: c.querySelectorAll('.team-leader-badge').length,
                                name: (c.querySelector('.team-card-name')?.textContent || '').trim(),
                                maxAvatarLeftDelta,
                            };
                        });
                    }"""
                )
                self.assertEqual(len(info), 6, f"[{theme}] expected 6 team cards, got {len(info)}")
                self.assertEqual([x["firstName"] for x in info], EXPECTED_LEADERS_BY_ORDER, f"[{theme}] leader order mismatch: {info}")
                for row in info:
                    self.assertTrue(row["firstIsLeader"], f"[{theme}] first member must have .is-leader: {row}")
                    self.assertEqual(row["badgeText"], "Tổ trưởng", f"[{theme}] badge text mismatch: {row}")
                    self.assertEqual(row["badgesInCard"], 1, f"[{theme}] expected 1 leader badge per card: {row}")
                    self.assertLessEqual(row["maxAvatarLeftDelta"], 0.5, f"[{theme}] leader avatar misaligned vertically in card {row['id']}: delta={row['maxAvatarLeftDelta']}px")
                cong_doan = next(x for x in info if x["id"] == "4")
                self.assertEqual(cong_doan["memberCount"], 2, "Tổ Công đoàn must have 2 members (Phú & Danh)")

                if theme == "light":
                    # Check openTeamForm(7) preserves 📢 icon and preselects leaderId=9
                    page.evaluate("() => StaffPage.openTeamForm(7)")
                    page.wait_for_selector("#team-icon-sel", state="visible", timeout=5000)
                    form_vals = page.evaluate(
                        """() => ({
                            icon: document.getElementById('team-icon-sel').value,
                            leaderId: document.getElementById('team-leader-sel').value,
                        })"""
                    )
                    self.assertEqual(form_vals["icon"], "📢", "openTeamForm(7) must keep 📢 icon")
                    self.assertEqual(form_vals["leaderId"], "9", "openTeamForm(7) must preselect leaderId=9")
                    page.evaluate("() => Modal.close()")

                    # Check saveTeam() auto-includes leaderId in members even if unselected
                    saved = page.evaluate(
                        """() => {
                            const origUpdate = Store.update.bind(Store);
                            const origSave = Store.saveCollections.bind(Store);
                            let captured = null;
                            Store.update = (col, id, data) => { if (col === 'specialTeams') captured = { id, data }; };
                            Store.saveCollections = () => {};
                            StaffPage.openTeamForm(4);
                            const leaderSel = document.getElementById('team-leader-sel');
                            const memSel = document.getElementById('team-members-sel');
                            leaderSel.value = '7';
                            Array.from(memSel.options).forEach(o => { o.selected = (o.value === '28'); });
                            const formEl = leaderSel.closest('form');
                            StaffPage.saveTeam({ preventDefault: () => {}, target: formEl }, 4);
                            Store.update = origUpdate;
                            Store.saveCollections = origSave;
                            return captured;
                        }"""
                    )
                    self.assertIsNotNone(saved)
                    self.assertEqual(saved["data"]["leaderId"], 7)
                    self.assertEqual(saved["data"]["members"], [7, 28])

                    # Check exportTeamImage() DOM with mocked html2canvas
                    export_res = page.evaluate(
                        """async () => {
                            const origLoad = Utils.loadScript.bind(Utils);
                            const origH2C = window.html2canvas;
                            let captured = null;
                            Utils.loadScript = async (name) => { if (name === 'html2canvas') return; return origLoad(name); };
                            window.html2canvas = async (target) => {
                                const dept = target.querySelector('[data-export-dept-title]');
                                const range = document.createRange();
                                range.selectNodeContents(dept);
                                const rects = Array.from(range.getClientRects()).filter(r => r.width > 1 && r.height > 1);
                                const tops = [];
                                for (const r of rects) {
                                    if (!tops.some(t => Math.abs(t - r.top) < 4)) tops.push(r.top);
                                }
                                const html = target.outerHTML;
                                const dataImgs = Array.from(target.querySelectorAll('img[src^="data:image/png;base64,"]'));
                                const exportCards = Array.from(target.querySelectorAll('[style*="break-inside:avoid"]'));
                                let maxExportAvatarDelta = 0;
                                for (const card of exportCards) {
                                    const imgs = Array.from(card.querySelectorAll('img[src^="data:image/png;base64,"]'));
                                    if (imgs.length >= 2) {
                                        const baseLeft = imgs[0].getBoundingClientRect().left;
                                        for (let i = 1; i < imgs.length; i++) {
                                            maxExportAvatarDelta = Math.max(maxExportAvatarDelta, Math.abs(imgs[i].getBoundingClientRect().left - baseLeft));
                                        }
                                    }
                                }
                                captured = {
                                    html,
                                    cardCount: exportCards.length,
                                    leaderBadgeCount: (html.match(/>Tổ trưởng</g) || []).length,
                                    subtitle: target.textContent.includes('6 tổ · 16 nhân sự (22 lượt)'),
                                    deptLineCount: tops.length,
                                    deptScrollWidth: dept.scrollWidth,
                                    deptClientWidth: dept.clientWidth,
                                    hasExternalGoogleFonts: html.includes('fonts.googleapis.com'),
                                    dataImgCount: dataImgs.length,
                                    allImgsReady: dataImgs.every(im => im.complete && im.naturalWidth === 144),
                                    maxExportAvatarDelta,
                                };
                                const realCanvas = document.createElement('canvas');
                                realCanvas.width = 1100;
                                realCanvas.height = 700;
                                return realCanvas;
                            };
                            await StaffPage.exportTeamImage();
                            Utils.loadScript = origLoad;
                            window.html2canvas = origH2C;
                            return captured;
                        }"""
                    )
                    self.assertIsNotNone(export_res)
                    self.assertEqual(export_res["cardCount"], 6, "Export PNG must contain 6 cards")
                    self.assertEqual(export_res["leaderBadgeCount"], 6, "Export PNG must contain 6 Tổ trưởng badges")
                    self.assertTrue(export_res["subtitle"], "Export PNG header must say '6 tổ · 16 nhân sự (22 lượt)'")
                    self.assertEqual(export_res["deptLineCount"], 1, "Dept title must stay on 1 line in export PNG")
                    self.assertLessEqual(export_res["deptScrollWidth"], export_res["deptClientWidth"] + 1)
                    self.assertFalse(export_res["hasExternalGoogleFonts"], "Export PNG should not depend on external Google Fonts")
                    self.assertEqual(export_res["dataImgCount"], 22, "Export PNG must embed all 22 staff portrait data URLs")
                    self.assertTrue(export_res["allImgsReady"], "All embedded staff portrait images must be decoded at 144x144")
                    self.assertLessEqual(export_res["maxExportAvatarDelta"], 0.5, f"Export PNG leader avatar misaligned vertically: delta={export_res['maxExportAvatarDelta']}px")

                    # Check fallback initials when a member is missing from STAFF_PHOTO_IDS
                    fb_res = page.evaluate(
                        r"""async () => {
                            const origLoad = Utils.loadScript.bind(Utils);
                            const origH2C = window.html2canvas;
                            const hadId = STAFF_PHOTO_IDS.has(28);
                            STAFF_PHOTO_IDS.delete(28);
                            let res = null;
                            Utils.loadScript = async (name) => { if (name === 'html2canvas') return; return origLoad(name); };
                            window.html2canvas = async (target) => {
                                const dataImgs = Array.from(target.querySelectorAll('img[src^="data:image/png;base64,"]'));
                                const html = target.outerHTML;
                                res = {
                                    dataImgCount: dataImgs.length,
                                    hasFallbackTD: />TD<\/div>/.test(html),
                                };
                                const realCanvas = document.createElement('canvas');
                                realCanvas.width = 1100;
                                realCanvas.height = 700;
                                return realCanvas;
                            };
                            await StaffPage.exportTeamImage();
                            if (hadId) STAFF_PHOTO_IDS.add(28);
                            Utils.loadScript = origLoad;
                            window.html2canvas = origH2C;
                            return res;
                        }"""
                    )
                    self.assertEqual(fb_res["dataImgCount"], 21, "Fallback case must keep 21 photos when 1 member has no photo")
                    self.assertTrue(fb_res["hasFallbackTD"], "Fallback initials 'TD' must render for member #28 without photo")

                self.assertEqual(page_errors, [], f"[{theme}] page errors: {page_errors}")
                self.assertEqual(console_errors, [], f"[{theme}] console errors: {console_errors}")
                ctx.close()
            browser.close()

    def test_mobile_cards_and_sheet(self) -> None:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            ctx = browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
            ctx.route(
                "**/api/emr*",
                lambda r: r.fulfill(status=200, content_type="application/json", body='{"available":true,"patients":[]}'),
            )
            page = ctx.new_page()
            console_errors, page_errors = self._login_and_open_teams(page, dark=False)

            cards = page.evaluate(
                """() => Array.from(document.querySelectorAll('.staff-mobile-cards .stf-dir-card')).map(c => ({
                    teamId: c.getAttribute('data-stf-team'),
                    subtxt: (c.querySelector('.stf-dir-subtxt')?.textContent || '').trim(),
                    telHref: c.querySelector('.stf-call-btn')?.getAttribute('href') || '',
                    countBadge: (c.querySelector('.badge')?.textContent || '').trim(),
                }))"""
            )
            self.assertEqual(len(cards), 6, f"Expected 6 mobile cards, got {len(cards)}")
            for idx, c in enumerate(cards):
                self.assertTrue(
                    c["subtxt"].startswith(f"Tổ trưởng: {EXPECTED_LEADERS_BY_ORDER[idx]}"),
                    f"Mobile card {idx} subtxt mismatch: {c}",
                )
            cd_card = next(c for c in cards if c["teamId"] == "4")
            self.assertEqual(cd_card["countBadge"], "2 TV")
            expected_phu_phone = _clean_phone(self.staff_by_id.get(7, {}).get("phone", ""))
            if expected_phu_phone:
                self.assertEqual(cd_card["telHref"], f"tel:{expected_phu_phone}")

            # Open mobile sheet for Công đoàn and verify leader badge is first row
            page.evaluate("() => StaffPage.openMobileStaffSheet(4, 'team')")
            page.wait_for_selector(".stf-sheet-actions", state="visible", timeout=5000)
            sheet = page.evaluate(
                """() => {
                    const firstBtn = document.querySelector('.stf-sheet-actions .stf-sheet-btn');
                    const badges = document.querySelectorAll('.stf-sheet-actions .team-leader-badge');
                    return {
                        firstText: firstBtn ? firstBtn.textContent.trim() : '',
                        badgeCount: badges.length,
                        badgeText: badges[0] ? badges[0].textContent.trim() : '',
                    };
                }"""
            )
            self.assertIn("Phạm Vĩnh Phú", sheet["firstText"])
            self.assertEqual(sheet["badgeCount"], 1)
            self.assertEqual(sheet["badgeText"], "Tổ trưởng")

            self.assertEqual(page_errors, [], f"Mobile page errors: {page_errors}")
            self.assertEqual(console_errors, [], f"Mobile console errors: {console_errors}")
            ctx.close()
            browser.close()


if __name__ == "__main__":
    unittest.main()
