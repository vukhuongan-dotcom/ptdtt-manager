#!/usr/bin/env python3
"""Contract & regression tests for BUG-272: EMR guard, non-blocking /api/emr, dev host 127.0.0.1, SSoT Nginx/logrotate."""

from __future__ import annotations

import ast
import importlib
import os
import pathlib
import subprocess
import sys
import tempfile
import threading
import time
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


class Bug272EmrDevHostAndOpsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory(prefix="ptdtt_bug272_")
        tmp = pathlib.Path(cls._tmp.name)
        (tmp / "data").mkdir(parents=True, exist_ok=True)
        (tmp / "logs").mkdir(parents=True, exist_ok=True)
        (tmp / "data" / "db.json").write_text("{}", encoding="utf-8")
        (tmp / "data" / "auth.json").write_text(
            '{"users":{"vkan":{"name":"BSCKII. Vũ Khương An","role":"BS Phó trưởng khoa","isAdmin":true,"isSuperAdmin":true,"staffId":2,"sessionEpoch":1,"mustChangePassword":false}}}',
            encoding="utf-8",
        )

        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING", "PTDTT_DEV_HOST", "EMR_USER", "EMR_PASS")
        }
        os.environ["PTDTT_DATA_DIR"] = str(tmp / "data")
        os.environ["PTDTT_LOG_DIR"] = str(tmp / "logs")
        os.environ["JWT_SECRET"] = "bug272-unit-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"
        os.environ["EMR_USER"] = ""
        os.environ["EMR_PASS"] = ""

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in sys.modules:
            cls.sf = importlib.reload(sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")

    @classmethod
    def tearDownClass(cls) -> None:
        for k, v in cls._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        cls._tmp.cleanup()

    def test_01_empty_emr_credentials_never_starts_bg_or_calls_opener(self) -> None:
        sf = self.sf
        orig_user, orig_pass = sf.EMR_USER, sf.EMR_PASS
        orig_started = sf._emr_bg_started
        orig_testing = os.environ.get("PTDTT_TESTING")
        orig_opener = sf.opener
        calls = []

        class SpyOpener:
            def open(self, *args, **kwargs):
                calls.append((args, kwargs))
                raise AssertionError("opener.open must NOT be called when credentials are empty")

        try:
            sf.EMR_USER = ""
            sf.EMR_PASS = ""
            sf._emr_bg_started = False
            os.environ["PTDTT_TESTING"] = "0"
            sf.opener = SpyOpener()

            spawned = []
            orig_thread = sf.threading.Thread
            sf.threading.Thread = lambda *a, **kw: spawned.append((a, kw)) or orig_thread(*a, **kw)
            try:
                sf._start_emr_background()
            finally:
                sf.threading.Thread = orig_thread

            self.assertFalse(sf._emr_bg_started)
            self.assertEqual(spawned, [])
            self.assertFalse(sf.emr_login())
            self.assertEqual(calls, [])
        finally:
            sf.EMR_USER = orig_user
            sf.EMR_PASS = orig_pass
            sf._emr_bg_started = orig_started
            sf.opener = orig_opener
            if orig_testing is None:
                os.environ.pop("PTDTT_TESTING", None)
            else:
                os.environ["PTDTT_TESTING"] = orig_testing

    def test_02_emr_proxy_is_non_blocking_when_cache_empty_and_preserves_cached_schema(self) -> None:
        sf = self.sf
        token = sf._create_jwt("vkan", {"role": "BS Phó trưởng khoa", "isAdmin": True, "isSuperAdmin": True})
        hdrs = {"Authorization": f"Bearer {token}"}
        client = sf.app.test_client()

        orig_cache = sf._emr_cache
        orig_fetch = sf.fetch_emr_data
        fetch_calls = []

        def _forbidden_sync_fetch(*args, **kwargs):
            fetch_calls.append((args, kwargs))
            raise AssertionError("emr_proxy must never call synchronous fetch_emr_data()")

        try:
            sf.fetch_emr_data = _forbidden_sync_fetch
            with sf._emr_cache_lock:
                sf._emr_cache = None

            t0 = time.perf_counter()
            res = client.get("/api/emr", headers=hdrs)
            elapsed_ms = (time.perf_counter() - t0) * 1000
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.headers.get("X-EMR-Status"), "unavailable")
            self.assertLess(elapsed_ms, 100.0)
            data = res.get_json()
            self.assertFalse(data["available"])
            self.assertFalse(data["cached"])
            self.assertGreaterEqual(int(data["retryAfterSec"]), 120)
            self.assertEqual(fetch_calls, [])

            sample = {"all": [], "department": [], "cc": [], "byRoom": {}, "totalAll": 0, "totalDept": 0, "totalCC": 0, "fetchTime": "2026-12-06T00:00:00"}
            with sf._emr_cache_lock:
                sf._emr_cache = sample
            res2 = client.get("/api/emr", headers=hdrs)
            self.assertEqual(res2.status_code, 200)
            self.assertEqual(res2.get_json(), sample)
            self.assertEqual(fetch_calls, [])
        finally:
            sf.fetch_emr_data = orig_fetch
            with sf._emr_cache_lock:
                sf._emr_cache = orig_cache

    def test_03_emr_backoff_progression_and_reset(self) -> None:
        sf = self.sf
        seq = [sf._compute_emr_backoff_sec(i) for i in range(1, 7)]
        self.assertEqual(seq, [120, 240, 480, 960, 1800, 1800])

        try:
            self.assertEqual(sf._record_emr_result(False, "timed out"), 120)
            self.assertEqual(sf._record_emr_result(False, "timed out"), 240)
            self.assertEqual(sf._record_emr_result(True), 120)
            with sf._emr_cache_lock:
                self.assertEqual(sf._emr_consecutive_failures, 0)
        finally:
            sf._record_emr_result(True)

    def test_04_dev_host_defaults_to_loopback_and_honors_env(self) -> None:
        sf = self.sf
        old = os.environ.pop("PTDTT_DEV_HOST", None)
        try:
            self.assertEqual(sf._resolve_dev_host(), "127.0.0.1")
            os.environ["PTDTT_DEV_HOST"] = "0.0.0.0"
            self.assertEqual(sf._resolve_dev_host(), "0.0.0.0")
        finally:
            if old is None:
                os.environ.pop("PTDTT_DEV_HOST", None)
            else:
                os.environ["PTDTT_DEV_HOST"] = old

    def test_05_ssot_nginx_favicon_logrotate_and_js_syntax(self) -> None:
        nginx_txt = (REPO_ROOT / "deploy" / "nginx.conf").read_text(encoding="utf-8")
        self.assertIn("location = /favicon.ico", nginx_txt)
        self.assertIn("alias /var/www/ptdtt-manager/img/favicon.ico;", nginx_txt)
        self.assertIn("Strict-Transport-Security", nginx_txt.split("location = /favicon.ico", 1)[1].split("}", 1)[0])

        lr_txt = (REPO_ROOT / "deploy" / "logrotate-ptdtt").read_text(encoding="utf-8")
        self.assertIn("/var/log/ptdtt/*.log", lr_txt)
        self.assertIn("su ptdtt www-data", lr_txt)
        self.assertIn("systemctl kill -s USR1 ptdtt.service", lr_txt)

        ast.parse((REPO_ROOT / "server_flask.py").read_text(encoding="utf-8"))
        cp = subprocess.run(["node", "--check", str(REPO_ROOT / "js" / "emr.js")], capture_output=True, text=True)
        self.assertEqual(cp.returncode, 0, cp.stderr)


if __name__ == "__main__":
    unittest.main()
