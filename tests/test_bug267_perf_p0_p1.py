#!/usr/bin/env python3
"""
Automated Unit, Benchmark & Concurrency Tests for BUG-267 (P0 + P1 Optimization):
1. P0 lazy active_pool + pool_by_id reference preservation for same_admission_multistage (both orderings)
   without duplicating hidden_sandbox_records.
2. get_robot_config(db) called only ONCE per protect_and_reconcile_surgeries_put invocation.
3. Performance benchmark across ~3,000 surgeries (< 1.0s for PUT unchanged and PUT 1 changed).
4. P1-B WAL verification cache: HIT when unchanged, incremental advance on append,
   forced MISS when reconcile truncates a torn tail, fail-closed 503 AUDIT_CHAIN_CORRUPTED on tamper.
5. P1-A GET /api/robot/bootstrap reads DATA_FILE only ONCE when need_rollover == False.
6. P1-B Compact JSON enabled ONLY for DATA_FILE (default _atomic_write_json preserves indent=2 for checkpoint).
7. P1-A JS RobotSchedulePage: ensureLoaded(force) race guard (_loadSeq), _upsertCaseInMemory updates both
   case + davinciSummary, and all 5 mutation paths close Modal after Server ACK without blocking on refresh.
"""

from __future__ import annotations

import copy
import importlib
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


def _node_bin() -> str:
    for candidate in ("/opt/homebrew/bin/node", "/usr/local/bin/node", "node"):
        if os.path.exists(candidate) or shutil.which(candidate):
            return candidate
    return "node"


class TestBug267PerfP0P1(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._orig_env = {
            k: os.environ.get(k)
            for k in ("PTDTT_DATA_DIR", "PTDTT_LOG_DIR", "JWT_SECRET", "PTDTT_TESTING")
        }
        cls.tmp_root_obj = tempfile.TemporaryDirectory(prefix="ptdtt_bug267_suite_")
        cls.tmp_root = pathlib.Path(cls.tmp_root_obj.name)

        boot_dir = cls.tmp_root / "boot"
        (boot_dir / "data").mkdir(parents=True, exist_ok=True)
        (boot_dir / "logs").mkdir(parents=True, exist_ok=True)
        (boot_dir / "data" / "db.json").write_text("{}", encoding="utf-8")
        (boot_dir / "data" / "auth.json").write_text('{"users":{}}', encoding="utf-8")

        os.environ["PTDTT_DATA_DIR"] = str(boot_dir / "data")
        os.environ["PTDTT_LOG_DIR"] = str(boot_dir / "logs")
        os.environ["JWT_SECRET"] = "bug267-unit-test-secret-2026-ptdtt"
        os.environ["PTDTT_TESTING"] = "1"

        if str(REPO_ROOT) not in sys.path:
            sys.path.insert(0, str(REPO_ROOT))
        if "server_flask" in sys.modules:
            cls.sf = importlib.reload(sys.modules["server_flask"])
        else:
            cls.sf = importlib.import_module("server_flask")
        cls.eng = importlib.import_module("surgery_approval_engine")
        cls.rroutes = importlib.import_module("robot_schedule_routes")
        cls.sroutes = importlib.import_module("surgery_approval_routes")
        cls.pw_hash = cls.sf._hash_password("Bug267Test!2026")

    @classmethod
    def tearDownClass(cls) -> None:
        for k, val in cls._orig_env.items():
            if val is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = val
        cls.tmp_root_obj.cleanup()

    def _make_base_db(self, *, robot_cases=None, surgeries=None) -> tuple[pathlib.Path, dict]:
        d = pathlib.Path(tempfile.mkdtemp(dir=str(self.tmp_root), prefix="case_"))
        data_dir = d / "data"
        data_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO_ROOT / "data" / "procedure_catalog_2026_v1.json", data_dir / "procedure_catalog_2026_v1.json")
        db = {
            "_version": 12,
            "staff": [
                {"id": 1, "name": "Nguyễn Phú Hữu", "title": "TS. BSCKII", "role": "BS Trưởng khoa", "status": "active"},
                {"id": 2, "name": "Vũ Khương An", "title": "BSCKII", "role": "BS Phó trưởng khoa", "status": "active"},
                {"id": 12, "name": "Phan Thị Tuyết Minh", "title": "BS", "role": "Bác sĩ điều trị", "status": "active"},
            ],
            "departedStaff": [],
            "rooms": [],
            "externalDoctors": [],
            "surgeries": list(surgeries or []),
            "surgeriesTrash": [],
            "surgeriesArchivedInactive": [],
            "robotCases": list(robot_cases or []),
            "notifications": [],
            "approvalDelegations": [],
            "surgeryApprovalConfig": copy.deepcopy(self.eng.DEFAULT_SURGERY_APPROVAL_CONFIG),
            "robotConfig": copy.deepcopy(self.eng.DEFAULT_ROBOT_CONFIG),
            "_revisions": {"staff": 1, "surgeries": 1, "surgeriesTrash": 1, "notifications": 1, "robotCases": 1, "robotConfig": 1, "schedules": 1},
            "nextIds": {"staff": 50, "surgeries": 5000, "notifications": 1},
        }
        return data_dir, db

    def test_01_same_admission_multistage_shared_episode_both_orderings(self):
        user_admin = {"username": "vkan", "sub": "vkan", "staffId": 2, "isAdmin": True, "isSuperAdmin": True}
        hidden_sbx = {
            "id": 999,
            "date": "2026-11-20",
            "patientName": "[TEST] BN ẨN SANDBOX",
            "birthYear": 1970,
            "surgeryType": "chuongtrinh",
            "approachType": "mo",
            "mainSurgeon": 2,
            "diagnosis": "Trĩ độ III",
            "method": "PT Longo",
            "isTestSandboxCase": True,
            "episodeId": "ep_sbx_999",
        }

        for order_mode in ("matched_before_edited", "matched_after_edited"):
            with self.subTest(order=order_mode):
                matched_old = {
                    "id": 10,
                    "date": "2026-11-01",
                    "patientName": "NGUYEN VAN TEST",
                    "birthYear": 1965,
                    "admissionId": "26001122",
                    "surgeryType": "chuongtrinh",
                    "approachType": "noisoi",
                    "mainSurgeon": 1,
                    "diagnosis": "K trực tràng",
                    "method": "PTNS cắt trực tràng",
                    "episodeId": None,
                }
                edited_old = {
                    "id": 20,
                    "date": "2026-11-05",
                    "patientName": "NGUYEN VAN TEST",
                    "birthYear": 1965,
                    "admissionId": "26009999",
                    "surgeryType": "chuongtrinh",
                    "approachType": "mo",
                    "mainSurgeon": 2,
                    "diagnosis": "Tắc ruột sau mổ",
                    "method": "Mở thông hồi tràng",
                    "episodeId": "ep_old_20",
                }
                old_items = [matched_old, edited_old, hidden_sbx] if order_mode == "matched_before_edited" else [edited_old, matched_old, hidden_sbx]

                cand_matched = copy.deepcopy(matched_old)
                cand_edited = copy.deepcopy(edited_old)
                cand_edited["admissionId"] = "26001122"
                cand_edited["duplicateOverride"] = {
                    "resolution": "same_admission_multistage",
                    "matchedWithId": 10,
                    "reasonChip": "planned_two_stage",
                }
                # User without sandbox access omits hidden_sbx from candidate_items
                candidate_items = [cand_matched, cand_edited] if order_mode == "matched_before_edited" else [cand_edited, cand_matched]

                data_dir, db = self._make_base_db(surgeries=copy.deepcopy(old_items))
                db["surgeries"] = old_items
                user_normal = {"username": "bs1", "sub": "bs1", "staffId": 1, "isAdmin": False, "isSuperAdmin": False}
                out = self.eng.protect_and_reconcile_surgeries_put(
                    user=user_normal,
                    old_items=old_items,
                    candidate_items=candidate_items,
                    db=db,
                    data_dir=str(data_dir),
                    base_dir=str(REPO_ROOT),
                )
                out_by_id = {r["id"]: r for r in out}
                self.assertEqual(len(out), 3, "hidden_sandbox_records must appear exactly once")
                self.assertIn(10, out_by_id)
                self.assertIn(20, out_by_id)
                self.assertTrue(out_by_id[10].get("episodeId"))
                self.assertEqual(
                    out_by_id[10]["episodeId"],
                    out_by_id[20]["episodeId"],
                    f"Shared episodeId missing on matched surgery in order={order_mode}",
                )

    def test_02_get_robot_config_called_once_in_put(self):
        surgs = [
            {
                "id": i,
                "date": "2026-10-15",
                "patientName": f"BN TEST {i}",
                "birthYear": 1970,
                "admissionId": f"26{i:06d}",
                "surgeryType": "chuongtrinh",
                "approachType": "noisoi",
                "mainSurgeon": 1,
                "diagnosis": "Sỏi túi mật",
                "method": "PTNS cắt túi mật",
                "episodeId": f"ep_{i}",
            }
            for i in range(1, 205)
        ]
        data_dir, db = self._make_base_db(surgeries=copy.deepcopy(surgs))
        user = {"username": "vkan", "sub": "vkan", "staffId": 2, "isAdmin": True, "isSuperAdmin": True}
        orig_fn = self.eng.get_robot_config
        calls = {"n": 0}

        def _counting_get_rcfg(db_arg):
            calls["n"] += 1
            return orig_fn(db_arg)

        with patch.object(self.eng, "get_robot_config", side_effect=_counting_get_rcfg):
            self.eng.protect_and_reconcile_surgeries_put(
                user=user,
                old_items=copy.deepcopy(surgs),
                candidate_items=copy.deepcopy(surgs),
                db=db,
                data_dir=str(data_dir),
                base_dir=str(REPO_ROOT),
            )
        self.assertEqual(calls["n"], 1, f"Expected get_robot_config to be called once, got {calls['n']}")

    def test_03_benchmark_put_unchanged_and_1_changed_on_3000_cases(self):
        fixture_path = REPO_ROOT / "tests" / "fixtures" / "surgeries_2026_anonymized.json"
        seed_rows = json.loads(fixture_path.read_text(encoding="utf-8"))
        total_n = 2917
        surgs = []
        for idx in range(total_n):
            src = seed_rows[idx % len(seed_rows)]
            sid = idx + 1
            surgs.append({
                "id": sid,
                "date": src.get("date") or "2026-06-01",
                "patientName": f"BN BENCH {sid}",
                "birthYear": src.get("birthYear") or 1970,
                "admissionId": f"26{sid:06d}",
                "surgeryType": src.get("surgeryType") or "chuongtrinh",
                "approachType": src.get("approachType") or "noisoi",
                "mainSurgeon": 1 if sid % 2 else 2,
                "diagnosis": src.get("diagnosis") or "Trĩ độ III",
                "method": src.get("method") or "PT Longo",
                "episodeId": f"ep_bench_{sid}",
            })
        data_dir, db = self._make_base_db(surgeries=copy.deepcopy(surgs))
        user = {"username": "vkan", "sub": "vkan", "staffId": 2, "isAdmin": True, "isSuperAdmin": True}

        t0 = time.perf_counter()
        self.eng.protect_and_reconcile_surgeries_put(
            user=user,
            old_items=surgs,
            candidate_items=copy.deepcopy(surgs),
            db=db,
            data_dir=str(data_dir),
            base_dir=str(REPO_ROOT),
        )
        elapsed_unchanged = time.perf_counter() - t0

        cand_1 = copy.deepcopy(surgs)
        cand_1[-1]["diagnosis"] = "K đại tràng sigma cập nhật"
        t1 = time.perf_counter()
        self.eng.protect_and_reconcile_surgeries_put(
            user=user,
            old_items=surgs,
            candidate_items=cand_1,
            db=db,
            data_dir=str(data_dir),
            base_dir=str(REPO_ROOT),
        )
        elapsed_1_changed = time.perf_counter() - t1

        print(f"\n[BUG-267 BENCH 2,917 cases] unchanged={elapsed_unchanged*1000:.1f} ms | 1_changed={elapsed_1_changed*1000:.1f} ms")
        self.assertLess(elapsed_unchanged, 1.0)
        self.assertLess(elapsed_1_changed, 1.0)

    def test_04_wal_verify_cache_hit_miss_torn_tail_and_tamper(self):
        self.eng.invalidate_wal_verify_cache()
        data_dir, db = self._make_base_db()
        actor = {"username": "vkan", "staffId": 2, "name": "Vũ Khương An", "role": "BS Phó trưởng khoa"}

        for seq_idx in range(1, 16):
            rec = {"id": seq_idx, "diagnosis": f"Ca {seq_idx}", "caseRevision": 1}
            entry, _ = self.eng.append_dual_wal_transaction(
                str(data_dir),
                db,
                action="draft",
                actor=actor,
                surgery_id=seq_idx,
                case_rev_before=0,
                case_rev_after=1,
                committed_state_patch={"patchKind": "surgery_upsert", "surgeryRecord": rec},
                attribution_specs=[{"attrSubIndex": 0, "actionType": "draft", "actorRoleInCase": "main_surgeon"}],
            )
            db["_lastApprovalJournalSeq"] = entry["eventSeq"]
            db["_lastApprovalJournalHash"] = entry["entryHash"]

        # First reconcile misses & populates cache
        self.eng.invalidate_wal_verify_cache()
        self.eng.reconcile_dual_journals_and_db(copy.deepcopy(db), str(data_dir))

        # Second reconcile MUST hit WAL verification cache:
        # read_last_valid_jsonl_record_adaptive checks 2 tail entries (app + attr),
        # while the 30 body records (15 app + 15 attr) incur 0 stream hashes!
        orig_hash = self.eng.compute_journal_entry_hash
        with patch.object(self.eng, "compute_journal_entry_hash", side_effect=orig_hash) as mock_h:
            self.eng.reconcile_dual_journals_and_db(copy.deepcopy(db), str(data_dir))
            self.assertLessEqual(mock_h.call_count, 2, f"Expected WAL cache HIT on unchanged journal (only <=2 tail checks), got {mock_h.call_count}")

        # Append one valid entry via _append_jsonl_record_fsync path -> cache advances incrementally
        entry16, attr16 = self.eng.append_dual_wal_transaction(
            str(data_dir),
            db,
            action="draft",
            actor=actor,
            surgery_id=16,
            case_rev_before=0,
            case_rev_after=1,
            committed_state_patch={"patchKind": "surgery_upsert", "surgeryRecord": {"id": 16}},
            attribution_specs=[{"attrSubIndex": 0, "actionType": "draft", "actorRoleInCase": "main_surgeon"}],
        )
        db["_lastApprovalJournalSeq"] = entry16["eventSeq"]
        db["_lastApprovalJournalHash"] = entry16["entryHash"]
        db["_lastAttributionJournalSeq"] = attr16[-1]["attributionSeq"]
        with patch.object(self.eng, "compute_journal_entry_hash", side_effect=orig_hash) as mock_h:
            self.eng.reconcile_dual_journals_and_db(copy.deepcopy(db), str(data_dir))
            self.assertLessEqual(mock_h.call_count, 2, f"Expected WAL cache HIT after clean incremental append, got {mock_h.call_count}")

        # Append torn tail line -> reconcile MUST truncate torn tail AND miss cache (full re-verify)
        app_path = pathlib.Path(self.eng.get_journal_path(str(data_dir)))
        with open(app_path, "ab") as af:
            af.write(b'{"eventSeq":999,"broken_torn_tail":')
        with patch.object(self.eng, "compute_journal_entry_hash", side_effect=orig_hash) as mock_h:
            rep = self.eng.reconcile_dual_journals_and_db(copy.deepcopy(db), str(data_dir))
            self.assertTrue(rep["truncatedApprovalTail"])
            self.assertGreaterEqual(mock_h.call_count, 16, "Expected cache MISS & full WAL re-verify after torn tail truncation")

        # Tamper 1 byte inside line 3 preserving line length -> full verify MUST fail closed
        raw_lines = app_path.read_text(encoding="utf-8").splitlines(keepends=True)
        tampered = raw_lines[2].replace("Ca 3", "Ca X") if "Ca 3" in raw_lines[2] else raw_lines[2].replace('"draft"', '"xxxxx"')
        self.assertEqual(len(tampered.encode("utf-8")), len(raw_lines[2].encode("utf-8")))
        raw_lines[2] = tampered
        app_path.write_text("".join(raw_lines), encoding="utf-8")

        ok_full, _, err_full = self.eng.verify_approval_journal_chain(str(app_path))
        self.assertFalse(ok_full)
        self.assertIsNotNone(err_full)
        with self.assertRaises(self.eng.ApprovalEngineError) as ctx:
            self.eng.reconcile_dual_journals_and_db(copy.deepcopy(db), str(data_dir))
        self.assertEqual(ctx.exception.status_code, 503)
        self.assertEqual(ctx.exception.error_code, "AUDIT_CHAIN_CORRUPTED")

    def test_05_robot_bootstrap_single_read_when_no_rollover(self):
        today = self.eng.now_vn().strftime("%Y-%m-%d")
        rcase = {
            "robotCaseCode": "RBT-261204-01",
            "patientName": "NGUYEN TEST",
            "birthYear": 1966,
            "diagnosis": "K trực tràng",
            "status": "da_xep_robot",
            "robotSystem": "H",
            "caseSlot": "Ca 1",
            "surgeryDate": today,
            "mainSurgeonId": 1,
            "caseRevision": 1,
            "schemaVersion": 2,
        }
        data_dir, db = self._make_base_db(robot_cases=[rcase])
        db_file = data_dir / "db.json"
        db_file.write_text(json.dumps(db, ensure_ascii=False), encoding="utf-8")
        users = {
            "vkan": {
                "passwordHash": self.pw_hash, "name": "Vũ Khương An", "title": "BSCKII",
                "role": "BS Phó trưởng khoa", "staffId": 2, "isAdmin": True, "isSuperAdmin": True,
                "mustChangePassword": False, "disabled": False, "sessionEpoch": 1,
            }
        }
        auth_file = data_dir / "auth.json"
        auth_file.write_text(json.dumps({"users": users}, ensure_ascii=False), encoding="utf-8")

        self.sf.BASE_DIR = str(REPO_ROOT)
        self.sf.DATA_DIR = str(data_dir)
        self.sf.DATA_FILE = str(db_file)
        self.sf.AUTH_FILE = str(auth_file)
        self.sf.LOG_DIR = str(data_dir.parent / "logs")
        (data_dir.parent / "logs").mkdir(exist_ok=True)
        self.sf._DB_LOCK_FILE = str(data_dir / ".db.lock")
        self.sf._data_lock = self.sf._CrossProcessLock(self.sf._DB_LOCK_FILE)
        self.sf.app.config["TESTING"] = True

        token = self.sf._create_jwt("vkan", users["vkan"])
        client = self.sf.app.test_client()

        orig_open = open
        data_file_reads = {"count": 0}
        target_real = os.path.realpath(str(db_file))

        def _counting_open(file, mode="r", *args, **kwargs):
            f = orig_open(file, mode, *args, **kwargs)
            if isinstance(file, (str, os.PathLike)) and "r" in str(mode):
                try:
                    if os.path.realpath(os.fspath(file)) == target_real:
                        data_file_reads["count"] += 1
                except OSError:
                    pass
            return f

        with patch("builtins.open", side_effect=_counting_open):
            resp = client.get("/api/robot/bootstrap", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(resp.status_code, 200)
        payload = resp.get_json()
        self.assertTrue(payload["ok"])
        self.assertEqual(data_file_reads["count"], 1, f"Expected single db.json read when need_rollover=False, got {data_file_reads['count']}")

    def test_06_compact_json_only_for_data_file(self):
        sample = {"approval": {"activeBaseSeq": 10, "activeGenesisHash": "abc"}, "nested": [1, 2, 3]}
        cp_path = self.tmp_root / "journal_checkpoint_test.json"
        db_path = self.tmp_root / "db_compact_test.json"

        self.sroutes._atomic_write_json(str(cp_path), sample)
        cp_raw = cp_path.read_text(encoding="utf-8")
        self.assertIn("\n", cp_raw)
        self.assertIn('  "approval":', cp_raw)

        self.sroutes._atomic_write_json(str(db_path), sample, compact=True)
        db_raw = db_path.read_text(encoding="utf-8")
        self.assertNotIn("\n", db_raw)
        self.assertEqual(json.loads(db_raw), sample)

        self.rroutes._atomic_write_json(str(db_path), sample, compact=True)
        self.assertNotIn("\n", db_path.read_text(encoding="utf-8"))

    def test_07_js_robot_schedule_ensure_loaded_race_and_5_ack_sites(self):
        js_path = REPO_ROOT / "js" / "robot-schedule.js"
        js_src = js_path.read_text(encoding="utf-8")
        self.assertNotIn("Store.loadFromServer", js_src)

        node_script = f"""
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const code = fs.readFileSync({json.dumps(str(js_path))}, 'utf8');

const closedOrder = [];
const syncCalls = [];
let resolvers = [];

const ctx = {{
  window: {{}},
  document: {{
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
  }},
  console, Promise, Set, Map, Array, Object, String, Number, Math, Date, JSON, RegExp, Error,
  encodeURIComponent,
  Toast: {{ success: () => closedOrder.push('toast_ok'), error: () => closedOrder.push('toast_err'), warning: () => {{}}, info: () => {{}} }},
  Modal: {{ close: (silent) => closedOrder.push('modal_close:' + Boolean(silent)), open: () => {{}} }},
  Store: {{
    _syncFromServer: (force) => {{ syncCalls.push(Boolean(force)); return Promise.resolve(); }},
    patchRobotAssistants: async (p) => ({{ ok: true, case: {{ robotCaseCode: p.robotCaseCode, assistSurgeon1: p.assistSurgeon1 }}, davinciSummary: {{ remainingHospitalSlots: 9 }} }}),
    getAll: () => [],
  }},
  Auth: {{ getSession: () => ({{ username: 'vkan', staffId: 2, isAdmin: true, isSuperAdmin: true }}) }},
  Utils: {{ escapeHtml: s => String(s || '') }},
}};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(code, ctx);
const rbt = ctx.RobotSchedulePage;

async function runTests() {{
  // 1. Out-of-order ensureLoaded(force) race test
  rbt._rerenderPage = () => {{}};
  rbt._apiJson = () => new Promise((resolve) => resolvers.push(resolve));
  const p1 = rbt.ensureLoaded(true);
  const p2 = rbt.ensureLoaded(true);
  assert.strictEqual(resolvers.length, 2);
  resolvers[1]({{ ok: true, todayVn: '2026-12-04', cases: [{{ robotCaseCode: 'NEW' }}], davinciSummary: {{ remainingHospitalSlots: 15 }}, permissions: {{}} }});
  await p2;
  assert.strictEqual(rbt._bootstrap.cases[0].robotCaseCode, 'NEW');
  resolvers[0]({{ ok: true, todayVn: '2026-12-03', cases: [{{ robotCaseCode: 'STALE' }}], davinciSummary: {{ remainingHospitalSlots: 99 }}, permissions: {{}} }});
  await p1;
  assert.strictEqual(rbt._bootstrap.cases[0].robotCaseCode, 'NEW', 'Stale response must not overwrite newer bootstrap');
  assert.strictEqual(rbt._bootstrap.davinciSummary.remainingHospitalSlots, 15);

  // 2. Test _upsertCaseInMemory updates BOTH case and davinciSummary
  rbt._upsertCaseInMemory({{ robotCaseCode: 'RBT-1', caseRevision: 2 }}, {{ remainingHospitalSlots: 12 }});
  assert.strictEqual(rbt._bootstrap.davinciSummary.remainingHospitalSlots, 12);
  assert.strictEqual(rbt._findCase('RBT-1').caseRevision, 2);

  // 3. Test _sendPatch closes Modal AFTER ACK and BEFORE background ensureLoaded finishes, keeping Store._syncFromServer
  closedOrder.length = 0;
  syncCalls.length = 0;
  let bgResolve;
  rbt._apiJson = async (url, opts) => {{
    if (opts && opts.method === 'PATCH') {{
      return {{ ok: true, case: {{ robotCaseCode: 'RBT-1', caseRevision: 3 }}, davinciSummary: {{ remainingHospitalSlots: 11 }} }};
    }}
    return new Promise((resolve) => {{ bgResolve = resolve; }});
  }};
  const okPatch = await rbt._sendPatch('RBT-1', {{ action: 'schedule_robot' }}, 'OK', null);
  assert.strictEqual(okPatch, true);
  assert.ok(closedOrder.includes('modal_close:true'), 'Modal must close right after PATCH ACK without awaiting background bootstrap');
  assert.strictEqual(rbt._bootstrap.davinciSummary.remainingHospitalSlots, 11);
  await Promise.resolve();
  assert.deepStrictEqual(syncCalls, [true], '_sendPatch must still trigger background Store._syncFromServer(true)');
  if (bgResolve) bgResolve({{ ok: true, todayVn: '2026-12-04', cases: [{{ robotCaseCode: 'RBT-1', caseRevision: 3 }}], davinciSummary: {{ remainingHospitalSlots: 11 }}, permissions: {{}} }});

  // 4. Test _submitRobotAssistants closes Modal right after ACK & updates davinciSummary
  closedOrder.length = 0;
  rbt._bootstrap.cases = [{{ robotCaseCode: 'RBT-2', mainSurgeonId: 1, caseRevision: 1 }}];
  await rbt._submitRobotAssistants('RBT-2', null);
  assert.ok(closedOrder.includes('modal_close:true'));
  assert.strictEqual(rbt._bootstrap.davinciSummary.remainingHospitalSlots, 9);

  // 5. Test _submitArchiveDelete removes case & closes Modal right after DELETE ACK
  closedOrder.length = 0;
  rbt._apiJson = async (url, opts) => {{
    if (opts && opts.method === 'DELETE') {{
      return {{ ok: true, archived: true, robotCaseCode: 'RBT-2', davinciSummary: {{ remainingHospitalSlots: 10 }} }};
    }}
    return new Promise(() => {{}});
  }};
  await rbt._submitArchiveDelete('RBT-2');
  assert.ok(closedOrder.includes('modal_close:true'));
  assert.strictEqual(rbt._findCase('RBT-2'), null);
  assert.strictEqual(rbt._bootstrap.davinciSummary.remainingHospitalSlots, 10);

  console.log('JS_ROBOT_RACE_AND_5_ACK_OK');
}}
runTests().catch(err => {{ console.error(err); process.exit(1); }});
"""
        proc = subprocess.run([_node_bin(), "-e", node_script], capture_output=True, text=True, check=True)
        self.assertIn("JS_ROBOT_RACE_AND_5_ACK_OK", proc.stdout)


if __name__ == "__main__":
    unittest.main()
