#!/usr/bin/env python3
"""
Verification Suite for BUG-303: _CrossProcessLock thread-safety & re-entrancy under concurrent threads.
"""

from __future__ import annotations

import importlib
import json
import os
import pathlib
import sys
import tempfile
import threading
import time
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


class TestBug303CrossProcessLockThreadSafety(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls._tmp_env = tempfile.TemporaryDirectory(prefix="ptdtt_bug303_env_")
        root = pathlib.Path(cls._tmp_env.name)
        data_dir = root / "data"
        log_dir = root / "logs"
        data_dir.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        (data_dir / "db.json").write_text(json.dumps({"_version": 20, "staff": []}), encoding="utf-8")
        for rel in ("procedure_catalog_2026_v1.json", "disease_taxonomy_2026.json"):
            src = REPO_ROOT / "data" / rel
            if src.exists():
                (data_dir / rel).write_bytes(src.read_bytes())

        os.environ["PTDTT_DATA_DIR"] = str(data_dir)
        os.environ["PTDTT_LOG_DIR"] = str(log_dir)
        os.environ["JWT_SECRET"] = "bug303-lock-thread-safety-secret-2026"
        os.environ["PTDTT_TESTING"] = "1"
        cls.sf = (
            importlib.reload(sys.modules["server_flask"])
            if "server_flask" in sys.modules
            else importlib.import_module("server_flask")
        )

    @classmethod
    def tearDownClass(cls) -> None:
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls._tmp_env.cleanup()

    def test_01_concurrent_16_threads_no_fd_race_and_mutual_exclusion(self) -> None:
        with tempfile.TemporaryDirectory(prefix="ptdtt_bug303_") as tmp:
            lock_path = str(pathlib.Path(tmp) / ".db.lock")
            lock = self.sf._CrossProcessLock(lock_path)

            active = 0
            max_active = 0
            acquisitions = 0
            errors: list[BaseException] = []
            start_barrier = threading.Barrier(16)

            def _worker() -> None:
                nonlocal active, max_active, acquisitions
                try:
                    start_barrier.wait(timeout=5)
                    for _ in range(60):
                        with lock:
                            active += 1
                            if active > max_active:
                                max_active = active
                            acquisitions += 1
                            time.sleep(0.0002)
                            active -= 1
                except BaseException as exc:  # pragma: no cover - asserted empty below
                    errors.append(exc)

            threads = [threading.Thread(target=_worker) for _ in range(16)]
            for t in threads:
                t.start()
            for t in threads:
                t.join(timeout=20)

            self.assertEqual(errors, [])
            self.assertEqual(acquisitions, 16 * 60)
            self.assertEqual(max_active, 1)
            self.assertEqual(active, 0)

    def test_02_reentrant_nested_lock_same_thread_and_unlock_on_outer_exit(self) -> None:
        with tempfile.TemporaryDirectory(prefix="ptdtt_bug303_re_") as tmp:
            lock_path = str(pathlib.Path(tmp) / ".db.lock")
            lock = self.sf._CrossProcessLock(lock_path)

            with lock:
                with lock:
                    self.assertIsNotNone(getattr(lock._local, "fd", None))
                    self.assertEqual(getattr(lock._local, "depth", 0), 2)
                self.assertIsNotNone(getattr(lock._local, "fd", None))
                self.assertEqual(getattr(lock._local, "depth", 0), 1)
            self.assertIsNone(getattr(lock._local, "fd", None))
            self.assertEqual(getattr(lock._local, "depth", 0), 0)

            # Confirm another thread can acquire cleanly right after outer exit
            acquired_in_other = threading.Event()

            def _other() -> None:
                with lock:
                    acquired_in_other.set()

            t = threading.Thread(target=_other)
            t.start()
            t.join(timeout=5)
            self.assertTrue(acquired_in_other.is_set())


if __name__ == "__main__":
    unittest.main(verbosity=2)
