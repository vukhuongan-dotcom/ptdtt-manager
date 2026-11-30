#!/usr/bin/env python3
"""Automated E2E & Contract Verification Suite for FEAT-253:
First-Load Speed Optimization Group 1 (Smart SW v1, Cache Policies, CSS Minifier, Nginx Parity).
"""

from __future__ import annotations

import json
import mimetypes
import pathlib
import re
import socket
import subprocess
import sys
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_async(page, expr: str, timeout_s: float = 12.0):
    """Poll an async JS expression using page.evaluate() (since wait_for_function treats Promise objects as truthy)."""
    deadline = time.perf_counter() + timeout_s
    last_err = None
    while time.perf_counter() < deadline:
        try:
            if page.evaluate(expr):
                return
            last_err = None
        except Exception as exc:
            last_err = exc
        page.wait_for_timeout(100)
    raise TimeoutError(f"_wait_async timed out after {timeout_s}s for {expr[:80]} (last_err={last_err})")


class _TestSiteState:
    def __init__(self) -> None:
        self.mode = "prod"  # prod | legacy | build_a | build_b | stalled_sw
        self.force_404_paths: set[str] = set()
        self.api_hits: list[str] = []
        self.real_ver = re.search(
            r"SW_BUILD_VER\s*=\s*'(\d+)'",
            (REPO_ROOT / "index.html").read_text(encoding="utf-8"),
        ).group(1)

    def build_ver(self) -> str:
        if self.mode == "legacy":
            return "2611282010"
        if self.mode == "build_a":
            return "2611301001"
        if self.mode == "build_b":
            return "2611301002"
        return self.real_ver

    def build_tag(self) -> str:
        if self.mode == "build_a":
            return "BUILD_A_MARKER"
        if self.mode == "build_b":
            return "BUILD_B_MARKER"
        if self.mode == "legacy":
            return "LEGACY_MARKER"
        return "PROD_MARKER"


def _make_handler(state: _TestSiteState):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args) -> None:
            return

        def _send(self, code: int, ctype: str, body: bytes, extra_headers: dict[str, str] | None = None) -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length") or 0)
            if length > 0:
                self.rfile.read(length)
            self._send(200, "application/json", b'{"ok":true}')

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path in state.force_404_paths:
                self._send(404, "text/plain; charset=utf-8", b"Not Found")
                return

            if path == "/api/auth/me":
                state.api_hits.append(path)
                self._send(401, "application/json", b'{"error":"Unauthorized"}')
                return

            if path == "/api/data/version":
                state.api_hits.append(path)
                self._send(200, "application/json", b'{"version":1795967628}')
                return

            if path == "/sw.js":
                if state.mode == "legacy":
                    legacy_sw = (
                        "const CACHE_NAME = 'ptdtt-v2611282010';\n"
                        "self.addEventListener('install', e => {\n"
                        "  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(['/', '/index.html', '/js/data.js'])).then(() => self.skipWaiting()));\n"
                        "});\n"
                        "self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });\n"
                        "self.addEventListener('fetch', e => {\n"
                        "  if (e.request.method !== 'GET') return;\n"
                        "  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));\n"
                        "});\n"
                    ).encode("utf-8")
                    self._send(200, "application/javascript; charset=utf-8", legacy_sw)
                    return

                txt = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
                txt = txt.replace(f"const CACHE_VERSION = '{state.real_ver}'", f"const CACHE_VERSION = '{state.build_ver()}'")
                self._send(200, "application/javascript; charset=utf-8", txt.encode("utf-8"))
                return

            if path in ("/", "/index.html"):
                txt = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
                ver = state.build_ver()
                tag = state.build_tag()
                txt = txt.replace(f"var SW_BUILD_VER = '{state.real_ver}'", f"var SW_BUILD_VER = '{ver}'")
                txt = txt.replace(f"?v={state.real_ver}", f"?v={ver}")
                txt = txt.replace("<html lang=\"vi\">", f'<html lang="vi" data-test-build="{tag}">')
                if state.mode == "stalled_sw":
                    # Simulate failed unregister in the same session to verify 1-reload cap
                    txt = txt.replace("r.unregister()", "Promise.resolve(false)")
                self._send(200, "text/html; charset=utf-8", txt.encode("utf-8"))
                return

            if path == "/manifest.json":
                self._send(200, "application/json; charset=utf-8", (REPO_ROOT / "manifest.json").read_bytes())
                return

            if path.startswith("/emr/") or "emr.com.vn" in path:
                self._send(200, "application/json", b'{"patients":[]}')
                return

            rel = path.lstrip("/")
            fs_path = (REPO_ROOT / rel).resolve()
            if not str(fs_path).startswith(str(REPO_ROOT.resolve())) or not fs_path.is_file():
                self._send(404, "text/plain; charset=utf-8", b"Not Found")
                return

            raw = fs_path.read_bytes()
            if path == "/js/data.js" and state.mode in ("build_a", "build_b"):
                raw = f"window.__TEST_BUILD_MARKER = '{state.build_tag()}';\n".encode("utf-8") + raw
            elif path == "/css/app.bundle.css" and state.mode in ("build_a", "build_b"):
                raw = f"/*{state.build_tag()}*/".encode("utf-8") + raw

            ctype, _ = mimetypes.guess_type(str(fs_path))
            if fs_path.suffix == ".js":
                ctype = "application/javascript; charset=utf-8"
            elif fs_path.suffix == ".css":
                ctype = "text/css; charset=utf-8"
            elif fs_path.suffix == ".woff2":
                ctype = "font/woff2"
            self._send(200, ctype or "application/octet-stream", raw)

    return Handler


class TestFeat253FirstLoadPerf(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.state = _TestSiteState()
        port = _find_free_port()
        cls.srv = ThreadingHTTPServer(("127.0.0.1", port), _make_handler(cls.state))
        cls.srv_thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.srv_thread.start()
        cls.base_url = f"http://127.0.0.1:{port}"

        cls.pw = sync_playwright().start()
        cls.browsers = {
            "chromium": cls.pw.chromium.launch(headless=True),
            "webkit": cls.pw.webkit.launch(headless=True),
        }

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.srv.shutdown()
            cls.srv.server_close()
        except Exception:
            pass
        for b in getattr(cls, "browsers", {}).values():
            try:
                b.close()
            except Exception:
                pass
        if getattr(cls, "pw", None):
            try:
                cls.pw.stop()
            except Exception:
                pass

    def test_01_fresh_device_zero_reload_and_smart_marker_after_sw(self) -> None:
        """TC-01: Clean first visit has 0 reloads, interactive login, and sets smart markers after SW handshake."""
        for engine in ("chromium", "webkit"):
            with self.subTest(engine=engine):
                self.state.mode = "prod"
                self.state.force_404_paths.clear()
                ctx = self.browsers[engine].new_context(viewport={"width": 1440, "height": 900}, service_workers="allow")
                page = ctx.new_page()
                navs = []
                cerr = []
                perr = []
                page.on("framenavigated", lambda f: navs.append(f.url) if f == page.main_frame else None)
                page.on("console", lambda m: cerr.append(m.text) if m.type == "error" and "emr.com.vn" not in m.text else None)
                page.on("pageerror", lambda e: perr.append(str(e)))
                try:
                    page.goto(self.base_url + "/", wait_until="load", timeout=15000)
                    page.wait_for_selector("#login-username", state="visible", timeout=8000)
                    page.wait_for_function(
                        "() => localStorage.getItem('ptdtt_sw_smart_v1') === '1' && localStorage.getItem('ptdtt_sw_build') === window.SW_BUILD_VER",
                        timeout=12000,
                    )
                    self.assertEqual(len(navs), 1, f"Expected 1 navigation (0 reload) on {engine}, got {navs}")
                    self.assertEqual(page.evaluate("() => localStorage.getItem('ptdtt_cache_ver')"), "2609281105")
                    meta = page.evaluate(
                        "async () => { const c = navigator.serviceWorker.controller; return c ? await window.__ptdttPingSw(c, 500) : null; }"
                    )
                    self.assertIsNotNone(meta)
                    self.assertEqual(meta["protocol"], "ptdtt-smart-sw-v1")
                    self.assertEqual(meta["build"], self.state.real_ver)
                    self.assertTrue(meta["supportsQueryStrict"])
                    self.assertEqual(perr, [])
                    self.assertEqual(cerr, [])
                finally:
                    ctx.close()

    def test_02_legacy_sw_transition_with_and_without_markers(self) -> None:
        """TC-02: Real legacy SW controlling page transitions cleanly even if localStorage markers were wiped, keeping non-ptdtt caches."""
        for engine in ("chromium", "webkit"):
            for wipe_markers in (False, True):
                with self.subTest(engine=engine, wipe_markers=wipe_markers):
                    self.state.mode = "legacy"
                    ctx = self.browsers[engine].new_context(viewport={"width": 1280, "height": 800}, service_workers="allow")
                    page = ctx.new_page()
                    try:
                        # 1. Install legacy SW + unrelated cache 'other-app-cache'
                        page.goto(self.base_url + "/", wait_until="load", timeout=15000)
                        _wait_async(
                            page,
                            "async () => { if (!navigator.serviceWorker.controller) return false; await caches.open('other-app-cache').then(c => c.put('/keep', new Response('ok'))); return true; }",
                            timeout_s=12.0,
                        )
                        if wipe_markers:
                            page.evaluate("() => localStorage.clear()")

                        # 2. Switch server to new FEAT-253 build and reload into page controlled by legacy SW
                        self.state.mode = "prod"
                        navs = []
                        page.on("framenavigated", lambda f: navs.append(f.url) if f == page.main_frame else None)
                        page.goto(self.base_url + "/", wait_until="load", timeout=15000)
                        # Expect initial goto + exactly 1 cleanup reload, followed by new Smart SW taking over
                        page.wait_for_function(
                            "() => localStorage.getItem('ptdtt_sw_smart_v1') === '1' && localStorage.getItem('ptdtt_sw_build') === window.SW_BUILD_VER",
                            timeout=15000,
                        )
                        page.wait_for_timeout(400)
                        self.assertEqual(len(navs), 2, f"Expected initial + 1 migration reload on {engine} (wipe={wipe_markers}), got {navs}")
                        # Verify non-ptdtt cache was preserved and old ptdtt-v2611282010 was removed
                        cache_keys = page.evaluate("async () => await caches.keys()")
                        self.assertIn("other-app-cache", cache_keys)
                        self.assertNotIn("ptdtt-v2611282010", cache_keys)
                        self.assertIn(f"ptdtt-v{self.state.real_ver}", cache_keys)
                    finally:
                        ctx.close()

    def test_03_interrupted_transition_recovery_and_loop_cap(self) -> None:
        """TC-03: Interrupted transition retries cleanly on next session; stuck unregister caps reloads at 1."""
        self.state.mode = "legacy"
        ctx = self.browsers["chromium"].new_context(viewport={"width": 1280, "height": 800}, service_workers="allow")
        page = ctx.new_page()
        try:
            page.goto(self.base_url + "/", wait_until="load", timeout=15000)
            _wait_async(page, "async () => Boolean(navigator.serviceWorker.controller)", timeout_s=12.0)

            # Force unregister() to fail even if cached legacy '/' HTML is served first
            page.add_init_script("if (typeof ServiceWorkerRegistration !== 'undefined') { ServiceWorkerRegistration.prototype.unregister = () => Promise.resolve(false); }")
            self.state.mode = "prod"
            navs = []
            page.on("framenavigated", lambda f: navs.append(f.url) if f == page.main_frame else None)
            page.goto(self.base_url + "/", wait_until="load", timeout=15000)
            page.wait_for_selector("#sw-reload-banner", timeout=8000)
            page.wait_for_timeout(500)
            self.assertEqual(len(navs), 2, f"Reload loop not capped! navs={navs}")

            # Close interrupted tab and open new session without init_script -> recovers cleanly
            page.close()
            page2 = ctx.new_page()
            page2.goto(self.base_url + "/", wait_until="load", timeout=15000)
            page2.wait_for_function(
                "() => localStorage.getItem('ptdtt_sw_smart_v1') === '1' && localStorage.getItem('ptdtt_sw_build') === window.SW_BUILD_VER",
                timeout=15000,
            )
            page2.close()
        finally:
            ctx.close()

    def test_04_two_open_tabs_across_deploy_a_to_b(self) -> None:
        """TC-04: Two open tabs across A->B deploy keep Tab 1 coherent on A while Tab 2 loads coherent B; SW B waits until A closes."""
        for engine in ("chromium", "webkit"):
            with self.subTest(engine=engine):
                self.state.mode = "build_a"
                ctx = self.browsers[engine].new_context(viewport={"width": 1280, "height": 800}, service_workers="allow")
                tab1 = ctx.new_page()
                try:
                    tab1.goto(self.base_url + "/", wait_until="load", timeout=15000)
                    _wait_async(
                        tab1,
                        "async () => Boolean(navigator.serviceWorker.controller && window.__TEST_BUILD_MARKER === 'BUILD_A_MARKER')",
                        timeout_s=12.0,
                    )
                    tab1_html = tab1.evaluate("() => document.documentElement.getAttribute('data-test-build')")
                    self.assertEqual(tab1_html, "BUILD_A_MARKER")

                    # Deploy B while Tab 1 stays open
                    self.state.mode = "build_b"
                    tab2 = ctx.new_page()
                    tab2.goto(self.base_url + "/", wait_until="load", timeout=15000)
                    tab2.wait_for_function("() => Boolean(window.__TEST_BUILD_MARKER)", timeout=8000)
                    # Wait for SW B to finish installing into `waiting` while Tab 1 keeps SW A alive
                    _wait_async(
                        tab2,
                        "async () => { const r = await navigator.serviceWorker.getRegistration(); return Boolean(r && r.waiting); }",
                        timeout_s=12.0,
                    )

                    t2_info = tab2.evaluate("""async () => {
                        const css = await fetch('/css/app.bundle.css?v=2611301002').then(r => r.text());
                        const keys = await caches.keys();
                        const cacheAKeys = keys.includes('ptdtt-v2611301001')
                            ? await caches.open('ptdtt-v2611301001').then(c => c.keys()).then(rs => rs.map(r => r.url))
                            : [];
                        return {
                            html: document.documentElement.getAttribute('data-test-build'),
                            js: window.__TEST_BUILD_MARKER,
                            cssPrefix: css.slice(0, 24),
                            keys,
                            pollutedA: cacheAKeys.some(u => u.includes('2611301002'))
                        };
                    }""")
                    self.assertEqual(t2_info["html"], "BUILD_B_MARKER")
                    self.assertEqual(t2_info["js"], "BUILD_B_MARKER")
                    self.assertIn("BUILD_B_MARKER", t2_info["cssPrefix"])
                    self.assertIn("ptdtt-v2611301001", t2_info["keys"])
                    self.assertFalse(t2_info["pollutedA"])

                    # Tab 1 stays on Build A cache seamlessly
                    t1_still = tab1.evaluate("async () => { const c = await caches.open('ptdtt-v2611301001'); const r = await c.match('/js/data.js?v=2611301001'); return r ? (await r.text()).slice(0, 50) : ''; }")
                    self.assertIn("BUILD_A_MARKER", t1_still)

                    # Close both tabs -> open Tab 3 -> waiting SW B activates & cleans ptdtt-vA
                    tab1.close()
                    tab2.close()
                    tab3 = ctx.new_page()
                    tab3.goto(self.base_url + "/", wait_until="load", timeout=15000)
                    _wait_async(
                        tab3,
                        "async () => { const m = navigator.serviceWorker.controller ? await window.__ptdttPingSw(navigator.serviceWorker.controller, 400) : null; return Boolean(m && m.build === '2611301002'); }",
                        timeout_s=12.0,
                    )
                    keys_after = tab3.evaluate("async () => await caches.keys()")
                    self.assertIn("ptdtt-v2611301002", keys_after)
                    self.assertNotIn("ptdtt-v2611301001", keys_after)
                    tab3.close()
                finally:
                    ctx.close()

    def test_05_offline_from_build_b_and_rollback_to_a(self) -> None:
        """TC-05: Offline reload serves coherent Build B; rollback B->A keeps existing B tab working while new tab loads A."""
        for engine in ("chromium", "webkit"):
            with self.subTest(engine=engine):
                local_state = _TestSiteState()
                local_state.mode = "build_b"
                p5 = _find_free_port()

                class _ReuseSrv(ThreadingHTTPServer):
                    allow_reuse_address = True

                srv5 = _ReuseSrv(("127.0.0.1", p5), _make_handler(local_state))
                threading.Thread(target=srv5.serve_forever, daemon=True).start()
                u5 = f"http://127.0.0.1:{p5}/"

                ctx = self.browsers[engine].new_context(viewport={"width": 1280, "height": 800}, service_workers="allow")
                page = ctx.new_page()
                srv5_rb = None
                try:
                    page.goto(u5, wait_until="load", timeout=15000)
                    _wait_async(
                        page,
                        "async () => { const m = navigator.serviceWorker.controller ? await window.__ptdttPingSw(navigator.serviceWorker.controller, 400) : null; return Boolean(m && m.build === '2611301002'); }",
                        timeout_s=12.0,
                    )

                    # Shut down server to simulate real network unreachable (consistent across Chromium & WebKit)
                    srv5.shutdown()
                    srv5.server_close()
                    page.reload(wait_until="load", timeout=15000)
                    offline_state = page.evaluate("""() => ({
                        html: document.documentElement.getAttribute('data-test-build'),
                        js: window.__TEST_BUILD_MARKER,
                        hasForm: Boolean(document.getElementById('login-username'))
                    })""")
                    self.assertEqual(offline_state["html"], "BUILD_B_MARKER")
                    self.assertEqual(offline_state["js"], "BUILD_B_MARKER")
                    self.assertTrue(offline_state["hasForm"])

                    # Bring server back up rolled back to Build A on the same origin
                    local_state.mode = "build_a"
                    srv5_rb = _ReuseSrv(("127.0.0.1", p5), _make_handler(local_state))
                    threading.Thread(target=srv5_rb.serve_forever, daemon=True).start()

                    tab_a = ctx.new_page()
                    tab_a.goto(u5, wait_until="load", timeout=15000)
                    tab_a.wait_for_function("() => Boolean(window.__TEST_BUILD_MARKER)", timeout=8000)
                    self.assertEqual(tab_a.evaluate("() => document.documentElement.getAttribute('data-test-build')"), "BUILD_A_MARKER")
                    self.assertEqual(tab_a.evaluate("() => window.__TEST_BUILD_MARKER"), "BUILD_A_MARKER")
                    tab_a.close()
                finally:
                    ctx.close()
                    try:
                        srv5.shutdown()
                        srv5.server_close()
                    except Exception:
                        pass
                    if srv5_rb is not None:
                        try:
                            srv5_rb.shutdown()
                            srv5_rb.server_close()
                        except Exception:
                            pass

    def test_06_api_exclusion_ondemand_libs_and_offline_rejection(self) -> None:
        """TC-06: API never cached; precache excludes heavy vendor/fonts/staff; on-demand script loads offline once cached, rejects cleanly if never cached."""
        for engine in ("chromium", "webkit"):
            with self.subTest(engine=engine):
                self.state.mode = "prod"
                ctx = self.browsers[engine].new_context(viewport={"width": 1280, "height": 800}, service_workers="allow")
                page = ctx.new_page()
                try:
                    page.goto(self.base_url + "/", wait_until="load", timeout=15000)
                    page.wait_for_function(
                        "() => localStorage.getItem('ptdtt_sw_smart_v1') === '1'",
                        timeout=12000,
                    )
                    cached_urls = page.evaluate(
                        f"async () => {{ const c = await caches.open('ptdtt-v{self.state.real_ver}'); const rs = await c.keys(); return rs.map(r => new URL(r.url).pathname); }}"
                    )
                    self.assertFalse(any(u.startswith("/api/") for u in cached_urls))
                    self.assertNotIn("/js/xlsx.full.min.js", cached_urls)
                    self.assertNotIn("/js/html2canvas.min.js", cached_urls)
                    self.assertNotIn("/js/chart.umd.min.js", cached_urls)
                    self.assertFalse(any(u.startswith("/img/staff/") for u in cached_urls))
                    self.assertNotIn("/img/icon-512.png", cached_urls)

                    # Load chartjs while online -> becomes cached -> works offline
                    page.evaluate("async () => await Utils.loadScript('chartjs')")
                    self.assertTrue(page.evaluate("() => typeof Chart !== 'undefined'"))

                    ctx.set_offline(True)
                    # Uncached xlsx while offline MUST reject cleanly (not hang)
                    xlsx_err = page.evaluate("""async () => {
                        try { await Utils.loadScript('xlsx'); return 'OK'; }
                        catch (e) { return e.message || 'ERR'; }
                    }""")
                    self.assertIn("Không tải được", xlsx_err)

                    # Cached chartjs is still in CacheStorage & retrievable offline
                    has_chart_offline = page.evaluate(
                        f"async () => {{ const c = await caches.open('ptdtt-v{self.state.real_ver}'); return Boolean(await c.match('/js/chart.umd.min.js')); }}"
                    )
                    self.assertTrue(has_chart_offline)
                finally:
                    ctx.close()

    def test_07_nginx_cache_policies_and_sw_error_non_caching(self) -> None:
        """TC-07: Verify deploy/nginx.conf route headers/policies and verify SW does not cache 404 responses."""
        nginx_conf = (REPO_ROOT / "deploy" / "nginx.conf").read_text(encoding="utf-8")
        self.assertIn("location = / {", nginx_conf)
        loc_root = nginx_conf.split("location = / {", 1)[1].split("}", 1)[0]
        self.assertIn("root /var/www/ptdtt-manager;", loc_root)
        self.assertIn("try_files /index.html =404;", loc_root)
        for hdr in (
            "Strict-Transport-Security",
            "X-Frame-Options",
            "X-Content-Type-Options",
            "X-XSS-Protection",
            "Referrer-Policy",
            "Cross-Origin-Opener-Policy",
            "Permissions-Policy",
            "Content-Security-Policy",
            "Cache-Control \"no-store, no-cache, must-revalidate\" always",
        ):
            self.assertIn(hdr, loc_root, f"Missing header in location = /: {hdr}")

        # Must NOT mix expires and Cache-Control, and must NOT use `always` on static max-age
        static_block = nginx_conf.split("location ~* ^/(css|js)/", 1)[1].split("location ~* ^/fonts/", 1)[0]
        self.assertNotIn("expires ", static_block)
        self.assertIn('if ($arg_v ~ "^[0-9]{8,14}$")', static_block)
        self.assertIn("add_header Cache-Control $static_cc;", static_block)
        self.assertNotIn("Cache-Control $static_cc always", static_block)

        # Verify SW refuses to cache 404 responses
        self.state.mode = "prod"
        self.state.force_404_paths = {"/js/missing_probe_404.js"}
        ctx = self.browsers["chromium"].new_context(viewport={"width": 1280, "height": 800}, service_workers="allow")
        page = ctx.new_page()
        try:
            page.goto(self.base_url + "/", wait_until="load", timeout=15000)
            page.wait_for_function("() => localStorage.getItem('ptdtt_sw_smart_v1') === '1'", timeout=12000)
            status, cached_404 = page.evaluate(f"""async () => {{
                const r = await fetch('/js/missing_probe_404.js?v={self.state.real_ver}');
                const c = await caches.open('ptdtt-v{self.state.real_ver}');
                const hit = await c.match('/js/missing_probe_404.js?v={self.state.real_ver}');
                return [r.status, Boolean(hit)];
            }}""")
            self.assertEqual(status, 404)
            self.assertFalse(cached_404)
        finally:
            self.state.force_404_paths.clear()
            ctx.close()

    def test_08_css_minifier_tokenizer_preserves_strings_data_uri_and_calc(self) -> None:
        """TC-08: build-css.sh minifier safely preserves quotes, data URIs, and calc() subtraction spaces."""
        sample = (
            "/* top comment */\n"
            ".a { content: \"/* keep me */\"; background: url(\"data:image/svg+xml;utf8,/*keep*/\"); width: calc(100% - 12px); }\n"
            "div :hover { color: #1D2357; }\n"
        )
        # Extract minify_css function cleanly from build-css.sh and test it
        sh_txt = (REPO_ROOT / "build-css.sh").read_text(encoding="utf-8")
        py_block = sh_txt.split("<<'PYEOF'", 1)[1].split("PYEOF", 1)[0]
        fn_src = py_block.split("p = pathlib.Path", 1)[0]
        ns = {}
        exec(fn_src, ns)
        out = ns["minify_css"](sample)
        self.assertNotIn("top comment", out)
        self.assertIn('"/* keep me */"', out)
        self.assertIn('url("data:image/svg+xml;utf8,/*keep*/")', out)
        self.assertIn("calc(100% - 12px)", out)
        self.assertIn("div :hover", out)

        # Also check real app.bundle.css contains calc spacing & valid CSS
        bundle_txt = (REPO_ROOT / "css" / "app.bundle.css").read_text(encoding="utf-8")
        self.assertGreater(len(bundle_txt), 100000)
        self.assertIn("calc(", bundle_txt)


if __name__ == "__main__":
    unittest.main(verbosity=2)
