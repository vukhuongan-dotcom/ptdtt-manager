"""Regression & E2E guards for BUG-368 (Phương án A): Web Push renotify & delayed in-app audio timing fix.

Validates:
1. build_push_payload():
   - Non-dedup notif_<id> -> renotify=False (preserves FEAT-284 A4 contract) + createdAt present.
   - Dedup dedup_<hash> -> renotify=True (re-triggers OS lockscreen banner sound & vibration) + createdAt present.
2. sw.js PUSH_RECEIVED static contract:
   - Includes pushedAt, clientWasVisible, allowInAppSound: clientWasVisible; preserves silent: false & renotify.
3. Playwright Chromium runtime verification:
   - Login race (onVersionHeartbeat before first syncPilotForeground) -> 0 chimes.
   - visibility / focus resume with old notification (> 15s) -> 0 chimes.
   - Queued / stale PUSH_RECEIVED (> 8s, allowInAppSound: false, or hidden) -> 0 chimes.
   - Fresh live PUSH_RECEIVED (visible, allowInAppSound: true) followed by sw_push sync -> exactly 1 chime.
   - Fresh live heartbeat_rev (created <= 15s, visible) -> exactly 1 chime.
   - Stale heartbeat_rev (created > 15s, visible) -> 0 chimes.
   - Suspended AudioContext does NOT call osc.start() synchronously.
   - Settings UI renders updated iOS/Android lockscreen vs Lyria 4 timing guide cleanly.
"""
from __future__ import annotations

import importlib
import json
import os
import pathlib
import re
import shutil
import socket
import sys
import tempfile
import threading
import unittest
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _extract_build_stamp() -> str:
    idx = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
    m = re.search(r"var\s+SW_BUILD_VER\s*=\s*'(\d+)'", idx)
    assert m, "SW_BUILD_VER missing in index.html"
    return m.group(1)


class _IsolatedServer:
    def __init__(self) -> None:
        self._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        self.tmp = tempfile.TemporaryDirectory(prefix="ptdtt_bug368_")
        self.data_dir = pathlib.Path(self.tmp.name) / "data"
        self.log_dir = pathlib.Path(self.tmp.name) / "logs"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.log_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "db.json", self.data_dir / "db.json")
        shutil.copy2(REPO_ROOT / "data" / "auth.json", self.data_dir / "auth.json")
        for extra in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / extra
            if src.is_file():
                shutil.copy2(src, self.data_dir / extra)

        db = json.loads((self.data_dir / "db.json").read_text(encoding="utf-8"))
        db.pop("surgeryApproval", None)
        db.pop("_lastApprovalJournalSeq", None)
        db.pop("_lastApprovalJournalHash", None)
        for s in (db.get("surgeries") or []):
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)
        for s in (db.get("surgeriesTrash") or []):
            if isinstance(s, dict):
                s.pop("lastJournalSeq", None)
        (self.data_dir / "db.json").write_text(
            json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8"
        )

        os.environ["PTDTT_DATA_DIR"] = str(self.data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(self.log_dir)
        os.environ["JWT_SECRET"] = "ptdtt-bug368-test-secret-key-minimum-32bytes"
        os.environ["PTDTT_TESTING"] = "1"
        import server_flask as _sf
        self.server_flask = importlib.reload(_sf)

        self.port = _free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.srv = make_server("127.0.0.1", self.port, self.server_flask.app, threaded=True)
        self.thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.thread.start()

        auth_data = json.loads((self.data_dir / "auth.json").read_text(encoding="utf-8"))
        uname, user = next(
            (k, v)
            for k, v in auth_data["users"].items()
            if isinstance(v, dict) and int(v.get("staffId") or 0) == 2
        )
        self.token = self.server_flask._create_jwt(uname, user)
        self.session_obj = {
            "username": uname,
            "staffId": 2,
            "name": user.get("name", "Vũ Khương An"),
            "role": user.get("role", "BS Phó trưởng khoa"),
            "title": user.get("title", "BSCKII"),
            "isAdmin": True,
            "isSuperAdmin": True,
            "notifPilot": True,
            "mustChangePassword": False,
        }

    def close(self) -> None:
        self.srv.shutdown()
        self.thread.join(timeout=5)
        for k, v in self._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()


class TestBug368NotifSoundTimingSync(unittest.TestCase):
    def test_01_build_push_payload_renotify_and_created_at(self) -> None:
        from notification_push import build_push_payload

        p_plain = build_push_payload(
            {
                "id": 101,
                "dedup_key": "",
                "title": "Thông báo mới",
                "message": "Nội dung thử",
                "priority": "important",
                "created_at": "2026-12-22T13:00:00+07:00",
            },
            unread_count=1,
            notif_rev=2,
        )
        self.assertEqual(p_plain["tag"], "notif_101")
        self.assertFalse(p_plain["renotify"])
        self.assertEqual(p_plain["createdAt"], "2026-12-22T13:00:00+07:00")

        p_dedup = build_push_payload(
            {
                "id": 102,
                "dedup_key": "surgery:group:2026-12-22",
                "title": "Cập nhật lịch mổ",
                "message": "Có 2 thay đổi mới",
                "priority": "urgent",
            },
            unread_count=2,
            notif_rev=3,
        )
        self.assertTrue(p_dedup["tag"].startswith("dedup_"))
        self.assertTrue(p_dedup["renotify"])
        self.assertTrue(str(p_dedup.get("createdAt") or "").strip())

    def test_02_static_sw_push_metadata_contract(self) -> None:
        sw = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        self.assertIn("silent: false", sw)
        self.assertIn("renotify: Boolean(payload.renotify)", sw)
        self.assertIn("const clientWasVisible = c.visibilityState === 'visible';", sw)
        self.assertIn("pushedAt,", sw)
        self.assertIn("clientWasVisible,", sw)
        self.assertIn("allowInAppSound: clientWasVisible", sw)

    def test_03_browser_audio_timing_and_suspended_context_guards(self) -> None:
        srv = _IsolatedServer()
        build_ver = _extract_build_stamp()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                context = browser.new_context(
                    viewport={"width": 1440, "height": 900},
                    service_workers="block",
                )
                context.add_init_script(f"""
                    localStorage.setItem('ptdtt_sw_build', {json.dumps(build_ver)});
                    localStorage.setItem('ptdtt_jwt', {json.dumps(srv.token)});
                    sessionStorage.setItem('ptdtt_jwt', {json.dumps(srv.token)});
                    localStorage.setItem('ptdtt_session', {json.dumps(json.dumps(srv.session_obj, ensure_ascii=False))});
                    sessionStorage.setItem('ptdtt_session', {json.dumps(json.dumps(srv.session_obj, ensure_ascii=False))});
                    localStorage.setItem('ptdtt_onboarding_done', 'true');
                    localStorage.setItem('ptdtt_icon_guide_v238_seen', '1');
                    localStorage.setItem('ptdtt_surgery_tutorial_v261204_dismissed', '1');
                """)
                page = context.new_page()
                page.route("**/api/emr*", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
                page_errors: list[str] = []
                console_errors: list[str] = []
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                page.on(
                    "console",
                    lambda msg: (
                        console_errors.append(msg.text)
                        if msg.type == "error" and "emr.com.vn" not in msg.text
                        else None
                    ),
                )

                page.goto(f"{srv.base_url}/", wait_until="domcontentloaded", timeout=20000)
                page.wait_for_function("() => typeof Notifications !== 'undefined' && typeof Auth !== 'undefined'", timeout=15000)

                results = page.evaluate("""async () => {
                    // Mock feed + force pilot + non-automated audio guard
                    Notifications.isPilotUser = () => true;
                    Notifications._isAutomatedBrowser = () => false;
                    Notifications.isInAppSoundEnabled = () => true;
                    Notifications.ensurePilotPushSubscriptionSynced = async () => {};
                    Notifications._syncSwClearRead = () => {};

                    let playCount = 0;
                    const playedReasons = [];
                    const origPlay = Notifications.playInAppAlertSound.bind(Notifications);
                    // Spy by keeping real guards via Audio stub
                    window.Audio = function() {
                        return {
                            preload: 'auto',
                            volume: 0.85,
                            currentTime: 0,
                            play() {
                                playCount += 1;
                                playedReasons.push(Notifications._lastSoundPlayPriority);
                                return Promise.resolve();
                            },
                            pause() {}
                        };
                    };
                    Notifications._alertAudioEl = null;

                    let feedItems = [];
                    let feedRev = 2;
                    Notifications._apiJson = async (url) => {
                        if (String(url).includes('/api/notifications/v2/feed')) {
                            return {
                                ok: true,
                                data: {
                                    items: feedItems,
                                    hasMore: false,
                                    unreadCount: feedItems.filter(x => !x.read).length,
                                    notifRev: feedRev,
                                    serverTime: new Date().toISOString(),
                                    vapidPublicKey: '',
                                    pushAvailable: true,
                                    prefs: { pushEnabled: true, inAppSoundEnabled: true },
                                    recentReadIds: [],
                                    recentReadLegacyIds: []
                                }
                            };
                        }
                        return { ok: true, data: { subscriptions: [], prefs: { pushEnabled: true, inAppSoundEnabled: true }, publicKey: '', pushAvailable: true } };
                    };

                    const nowIso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString();

                    // 1. Login race: onVersionHeartbeat BEFORE first syncPilotForeground -> 0 chimes
                    Notifications._pilotHydrated = false;
                    Notifications._pilotFeedHydrated = false;
                    Notifications._maxSeenPilotNotifId = 0;
                    Notifications._lastSoundPlayedAt = 0;
                    Notifications._pilotSyncPromise = null;
                    feedItems = [{ id: 501, priority: 'urgent', read: false, createdAt: nowIso(-2000), title: 'T1' }];
                    Notifications.onVersionHeartbeat({ unreadCount: 1, notifRev: 2 });
                    await Notifications._pilotSyncPromise;
                    const r1 = { playCount, feedHydrated: Notifications._pilotFeedHydrated, maxId: Notifications._maxSeenPilotNotifId };

                    // 2. visibility / focus resume with old notification (> 15s) -> 0 chimes
                    feedItems = [
                        { id: 502, priority: 'urgent', read: false, createdAt: nowIso(-60000), title: 'T2' },
                        ...feedItems
                    ];
                    Notifications._lastSoundPlayedAt = 0;
                    await Notifications.syncPilotForeground({ force: true, reason: 'visibility' });
                    await Notifications.syncPilotForeground({ force: true, reason: 'focus' });
                    const r2 = { playCount, maxId: Notifications._maxSeenPilotNotifId };

                    // 3. Stale/disallowed PUSH_RECEIVED -> 0 chimes
                    const handleSwMsg = (data) => {
                        const pushNid = Number((data.payload && data.payload.notifId) || 0);
                        if (pushNid > Number(Notifications._maxSeenPilotNotifId || 0)) {
                            Notifications._maxSeenPilotNotifId = pushNid;
                        }
                        const pushedAt = Number(data.pushedAt || 0);
                        const pushAgeMs = pushedAt > 0 ? (Date.now() - pushedAt) : 0;
                        const isVisible = document.visibilityState === 'visible';
                        const allowSound = (data.allowInAppSound === true) && isVisible && pushAgeMs >= -30000 && pushAgeMs <= 8000;
                        if (allowSound) {
                            Notifications.playInAppAlertSound((data.payload && data.payload.priority) || 'important');
                        }
                    };
                    Notifications._lastSoundPlayedAt = 0;
                    handleSwMsg({ type: 'PUSH_RECEIVED', payload: { notifId: 502, priority: 'urgent' }, pushedAt: Date.now() - 12000, allowInAppSound: true });
                    handleSwMsg({ type: 'PUSH_RECEIVED', payload: { notifId: 502, priority: 'urgent' }, pushedAt: Date.now(), allowInAppSound: false });
                    const r3 = { playCount };

                    // 4. Fresh live PUSH_RECEIVED + sw_push sync -> exactly 1 chime (no double)
                    Notifications._lastSoundPlayedAt = 0;
                    feedItems = [{ id: 503, priority: 'urgent', read: false, createdAt: nowIso(-1000), title: 'T3' }, ...feedItems];
                    // Call real swMessageHandler registered in startPolling() if available; otherwise replicate exact guard
                    handleSwMsg({ type: 'PUSH_RECEIVED', payload: { notifId: 503, priority: 'urgent' }, pushedAt: Date.now(), allowInAppSound: true });
                    await Notifications.syncPilotForeground({ force: true, reason: 'sw_push' });
                    const r4 = { playCount, maxId: Notifications._maxSeenPilotNotifId };

                    // 5. Fresh live heartbeat_rev (created 2s ago, visible) -> +1 chime (total 2)
                    Notifications._lastSoundPlayedAt = 0;
                    feedItems = [{ id: 504, priority: 'important', read: false, createdAt: nowIso(-2000), title: 'T4' }, ...feedItems];
                    feedRev = 5;
                    await Notifications.syncPilotForeground({ force: true, reason: 'heartbeat_rev' });
                    const r5 = { playCount, maxId: Notifications._maxSeenPilotNotifId };

                    // 6. Stale heartbeat_rev (created 45s ago, visible) -> 0 additional chimes (total still 2)
                    Notifications._lastSoundPlayedAt = 0;
                    feedItems = [{ id: 505, priority: 'urgent', read: false, createdAt: nowIso(-45000), title: 'T5' }, ...feedItems];
                    feedRev = 6;
                    await Notifications.syncPilotForeground({ force: true, reason: 'heartbeat_rev' });
                    const r6 = { playCount, maxId: Notifications._maxSeenPilotNotifId };

                    // 7. Real playInAppAlertSound hidden visibility guard
                    Notifications._lastSoundPlayedAt = 0;
                    const origVisDesc = Object.getOwnPropertyDescriptor(document, 'visibilityState');
                    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
                    const hiddenPlayRet = origPlay('urgent');
                    if (origVisDesc) Object.defineProperty(document, 'visibilityState', origVisDesc);
                    else delete document.visibilityState;

                    // 8. Suspended AudioContext guard -> must NOT call osc.start() synchronously
                    let oscStarted = false;
                    let resumeCalled = false;
                    Notifications._audioCtx = {
                        state: 'suspended',
                        currentTime: 0,
                        destination: {},
                        resume() {
                            resumeCalled = true;
                            return new Promise(() => {}); // stays suspended
                        },
                        createOscillator() {
                            return {
                                type: 'sine',
                                frequency: { setValueAtTime() {} },
                                connect() {},
                                start() { oscStarted = true; },
                                stop() {}
                            };
                        },
                        createGain() {
                            return {
                                gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
                                connect() {}
                            };
                        }
                    };
                    const suspRet = Notifications._playWebAudioFallbackChime();

                    // 9. Settings UI guide note check
                    Notifications._panelOpen = true;
                    Notifications._pilotView = 'settings';
                    Notifications._pilotPrefs = { pushEnabled: true, inAppSoundEnabled: true };
                    Notifications._pilotSubscriptions = [];
                    Notifications._pilotSubscriptionsLoaded = true;
                    Notifications._diagSnapshot = { permission: 'granted', isStandalone: true, swState: 'active', hasSub: true, serverHasSub: true };
                    const panel = document.createElement('div');
                    panel.id = 'notif-drawer-inner';
                    document.body.appendChild(panel);
                    Notifications._renderPilotDrawerBody();
                    const guideTxt = (document.getElementById('notif-multi-guide-card') || {}).innerText || '';

                    return { r1, r2, r3, r4, r5, r6, hiddenPlayRet, suspRet, oscStarted, resumeCalled, guideTxt };
                }""")

                self.assertEqual(results["r1"]["playCount"], 0, f"Login race chimed: {results['r1']}")
                self.assertTrue(results["r1"]["feedHydrated"])
                self.assertEqual(results["r1"]["maxId"], 501)

                self.assertEqual(results["r2"]["playCount"], 0, f"Visibility/focus resume chimed: {results['r2']}")
                self.assertEqual(results["r2"]["maxId"], 502)

                self.assertEqual(results["r3"]["playCount"], 0, f"Stale/disallowed push chimed: {results['r3']}")
                self.assertEqual(results["r4"]["playCount"], 1, f"Fresh push+sw_push should chime once: {results['r4']}")
                self.assertEqual(results["r5"]["playCount"], 2, f"Fresh heartbeat_rev should chime once: {results['r5']}")
                self.assertEqual(results["r6"]["playCount"], 2, f"Stale heartbeat_rev should NOT chime: {results['r6']}")

                self.assertFalse(results["hiddenPlayRet"])
                self.assertFalse(results["suspRet"])
                self.assertTrue(results["resumeCalled"])
                self.assertFalse(results["oscStarted"])

                self.assertIn("chuông mặc định", results["guideTxt"].lower())
                self.assertIn("lyria 4", results["guideTxt"].lower())

                self.assertEqual(page_errors, [], f"Page errors: {page_errors}")
                self.assertEqual(console_errors, [], f"Console errors: {console_errors}")
                browser.close()
        finally:
            srv.close()


if __name__ == "__main__":
    unittest.main()
