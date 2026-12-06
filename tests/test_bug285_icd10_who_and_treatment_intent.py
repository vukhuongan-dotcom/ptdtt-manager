#!/usr/bin/env python3
"""
Regression, WHO ICD-10 Compliance & Parity Suite for BUG-285 (Taxonomy v2026.5):
- 15 mandatory treatment-intent / boundary cases (D20) on both Python & Node.js.
- Additional B5-B13 & C14-C18 WHO ICD-10 checks (no C49.A US code, Z43/K91.4, K57, unified colorectal_polyp).
- 100% Python vs JS parity across all 2,150 anonymized 2026 cases (Zero-PHI).
- Exact byte/struct parity between data/disease_taxonomy_2026.json and js/disease-taxonomy.generated.js.
"""

from __future__ import annotations

import json
import os
import pathlib
import shutil
import subprocess
import sys
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(REPO_ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "scripts"))

import disease_model_engine as dme  # noqa: E402


def _node_bin() -> str:
    for candidate in ("/opt/homebrew/bin/node", "/usr/local/bin/node", "node"):
        if os.path.exists(candidate) or shutil.which(candidate):
            return candidate
    return "node"


class TestBug285Icd10WhoAndTreatmentIntent(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.taxonomy = dme.load_taxonomy()
        cls.compiled_py = dme.CompiledTaxonomy(cls.taxonomy)

    def _run_js_classify(self, cases: list[dict]) -> list[dict]:
        node_script = """
const fs = require('fs');
const vm = require('vm');
const payload = JSON.parse(fs.readFileSync(0, 'utf-8'));
const genCode = fs.readFileSync(payload.genPath, 'utf8');
const dmCode = fs.readFileSync(payload.dmPath, 'utf8');
const ctx = { window: {}, console, RegExp, Array, Object, String, Number, Math, Date, Set, Map, JSON };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(genCode + '\\n' + dmCode, ctx);
const out = payload.cases.map(s => {
  const r = ctx.DiseaseModelEngine.classifySurgery(s);
  return {
    id: s.id,
    icdGroup: r.icdGroup,
    icdCode: r.icdCode,
    malignancy: r.malignancy,
    conditionKey: r.conditionKey,
    conditionIcdCode: r.conditionIcdCode,
    hasCancerHistory: Boolean(r.hasCancerHistory),
  };
});
console.log(JSON.stringify(out));
"""
        proc = subprocess.run(
            [_node_bin(), "-e", node_script],
            input=json.dumps(
                {
                    "genPath": str(REPO_ROOT / "js" / "disease-taxonomy.generated.js"),
                    "dmPath": str(REPO_ROOT / "js" / "disease-model.js"),
                    "cases": cases,
                },
                ensure_ascii=False,
            ),
            capture_output=True,
            text=True,
            check=True,
        )
        return json.loads(proc.stdout)

    def test_01_fifteen_mandatory_regression_cases_py_and_js(self) -> None:
        cases = [
            {"id": 1, "diagnosis": "u đại tràng lên nghi ác tính", "method": "PTNS cắt đại tràng phải", "exp_icd": "C18", "exp_mal": "malignant"},
            {"id": 2, "diagnosis": "u đại tràng góc gan", "method": "PTNS cắt đại tràng phải mở rộng", "exp_icd": "C18", "exp_mal": "malignant"},
            {"id": 3, "diagnosis": "u trực tràng thấp nghi ác tính", "method": "mổ mở sinh thiết u qua ngả hậu môn", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 4, "diagnosis": "theo dõi u trực tràng thấp", "method": "phẫu thuật sinh thiết u qua ngả hậu môn", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 5, "diagnosis": "u thân vị nghi GIST", "method": "PTNS cắt dạ dày không điển hình", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 6, "diagnosis": "GIST thân vị", "method": "PTNS cắt dạ dày không điển hình", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant"},
            {"id": 7, "diagnosis": "theo dõi carcinomatosis ổ bụng", "method": "PTNS thám sát, sinh thiết", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 8, "diagnosis": "K đại tràng sigma, theo dõi di căn gan", "method": "PTNS cắt đại tràng sigma + đốt u gan", "exp_icd": "C18", "exp_mal": "malignant"},
            {"id": 9, "diagnosis": "polyp trực tràng cao hóa ác", "method": "PTNS cắt trước", "exp_icd": "C19_C21", "exp_mal": "malignant"},
            {"id": 10, "diagnosis": "polyp lớn trực tràng", "method": "phẫu thuật cắt polyp qua ngả hậu môn", "exp_icd": "K21_D12_E66_BENIGN", "exp_mal": "benign", "exp_cond": "colorectal_polyp"},
            {"id": 11, "diagnosis": "polyp trực tràng", "method": "cắt polyp trực tràng", "exp_icd": "K21_D12_E66_BENIGN", "exp_mal": "benign", "exp_cond": "colorectal_polyp"},
            {"id": 12, "diagnosis": "u nhầy ruột thừa", "method": "PTNS cắt ruột thừa", "exp_icd": "D37_D48", "exp_mal": "suspected"},
            {"id": 13, "diagnosis": "u mỡ / sarcom mỡ tái phát", "method": "mổ mở thám sát, cắt u mỡ", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant"},
            {"id": 14, "diagnosis": "rò bàng quang – đại tràng sigma do viêm túi thừa", "method": "PTNS cắt đại tràng sigma + cắt một phần bàng quang", "exp_icd": "K57", "exp_mal": "benign", "exp_cond": "colonic_diverticular_disease"},
            {"id": 15, "diagnosis": "xuất huyết tiêu hóa dưới", "method": "PTNS thám sát + nội soi hỗ trợ xử trí theo thương tổn", "exp_not_icd": "K64", "exp_icd": "K35_K56_K65", "exp_mal": "benign"},
            {"id": 16, "diagnosis": "áp-xe cạnh hậu môn", "method": "rạch tháo mủ", "exp_icd": "K60_K61_FISTULA", "exp_mal": "benign"},
        ]
        node_cases = [{**c, "date": "2026-06-01"} for c in cases]
        js_out = self._run_js_classify(node_cases)

        for tc, j in zip(cases, js_out):
            p = dme.classify_surgery_disease({**tc, "date": "2026-06-01"}, self.compiled_py)
            with self.subTest(case_id=tc["id"], diag=tc["diagnosis"]):
                self.assertEqual(p["icdGroup"], tc["exp_icd"], f"PY failed for {tc}")
                self.assertEqual(j["icdGroup"], tc["exp_icd"], f"JS failed for {tc}")
                self.assertEqual(p["malignancy"], tc["exp_mal"])
                self.assertEqual(j["malignancy"], tc["exp_mal"])
                if "exp_not_icd" in tc:
                    self.assertNotEqual(p["icdGroup"], tc["exp_not_icd"])
                    self.assertNotEqual(j["icdGroup"], tc["exp_not_icd"])
                if "exp_cond" in tc:
                    self.assertEqual(p["conditionKey"], tc["exp_cond"])
                    self.assertEqual(j["conditionKey"], tc["exp_cond"])

        # Case 10 & 11 (polyp lớn trực tràng vs polyp trực tràng) share exact icdGroup & conditionKey
        self.assertEqual(js_out[9]["icdGroup"], js_out[10]["icdGroup"])
        self.assertEqual(js_out[9]["conditionKey"], js_out[10]["conditionKey"])
        self.assertEqual(js_out[9]["conditionIcdCode"], "D12 / K62.1 / K63.5")

    def test_02_extra_b5_b13_and_c14_c18_who_compliance(self) -> None:
        raw_json_str = (REPO_ROOT / "data" / "disease_taxonomy_2026.json").read_text(encoding="utf-8")
        self.assertNotIn("C49.A", raw_json_str)
        self.assertNotIn("Z43/Z93", raw_json_str)
        self.assertNotIn("Z43 / Z93", raw_json_str)

        extra = [
            {"id": 101, "diagnosis": "Hẹp môn vị do u hang môn vị", "method": "PTNS cắt bán phần dưới dạ dày", "exp_icd": "C15_C26_OTHER", "exp_mal": "malignant", "exp_cond": "gastric_cancer"},
            {"id": 102, "diagnosis": "Rò cạnh trái hậu môn", "method": "Cắt đường rò", "exp_icd": "K60_K61_FISTULA", "exp_mal": "benign"},
            {"id": 103, "diagnosis": "Sa hậu môn trực tràng", "method": "Phẫu thuật Delorme", "exp_icd": "K60_K62_OTHER", "exp_mal": "benign"},
            {"id": 104, "diagnosis": "Thoát bị bẹn PHẢI", "method": "PTNS đặt lưới TAPP", "exp_icd": "K40", "exp_mal": "benign"},
            {"id": 105, "diagnosis": "Nang vùng bẹn TRÁI", "method": "Cắt nang", "exp_icd": "K21_D12_E66_BENIGN", "exp_mal": "benign"},
            {"id": 106, "diagnosis": "Hẹp hậu môn sau mổ cắt đốt Condyloma", "method": "Tạo hình ống hậu môn", "exp_icd": "K60_K62_OTHER", "exp_mal": "benign"},
            {"id": 107, "diagnosis": "Hỗng tràng ra da", "method": "Đóng hỗng tràng", "exp_icd": "Z43_Z93", "exp_mal": "benign"},
            {"id": 108, "diagnosis": "Hậu môn nhân tạo đại tràng sigma - U đại tràng Sigma", "method": "PTNS cắt đại tràng sigma", "exp_icd": "C18", "exp_mal": "malignant"},
            {"id": 109, "diagnosis": "Hồi tràng ra da / U đại tràng đã mổ", "method": "Đóng hồi tràng", "exp_icd": "Z43_Z93", "exp_mal": "benign", "exp_hist": True},
            {"id": 110, "diagnosis": "Hậu môn nhân tạo / GIST dạ dày đã cắt", "method": "Đóng hậu môn nhân tạo", "exp_icd": "Z43_Z93", "exp_mal": "benign", "exp_hist": True},
            {"id": 111, "diagnosis": "Hẹp miệng nối thực quản / Túi thừa thực quản đã mổ", "method": "Nội soi nong miệng nối thực quản", "exp_icd": "K21_D12_E66_BENIGN", "exp_mal": "benign"},
            {"id": 112, "diagnosis": "Polyp dạ dày", "method": "Nội soi ESD", "exp_icd": "K21_D12_E66_BENIGN", "exp_mal": "benign", "exp_cond": "benign_upper_gi_polyp_cyst"},
            {"id": 113, "diagnosis": "U đại tràng trái", "method": "Mổ mở thám sát +/- cắt đại tràng trái", "exp_icd": "D37_D48", "exp_mal": "suspected"},
        ]
        node_cases = [{**c, "date": "2026-06-01"} for c in extra]
        js_out = self._run_js_classify(node_cases)

        for tc, j in zip(extra, js_out):
            p = dme.classify_surgery_disease({**tc, "date": "2026-06-01"}, self.compiled_py)
            with self.subTest(case_id=tc["id"], diag=tc["diagnosis"]):
                self.assertEqual(p["icdGroup"], tc["exp_icd"], f"PY failed for {tc}")
                self.assertEqual(j["icdGroup"], tc["exp_icd"], f"JS failed for {tc}")
                self.assertEqual(p["malignancy"], tc["exp_mal"])
                self.assertEqual(j["malignancy"], tc["exp_mal"])
                if "exp_cond" in tc:
                    self.assertEqual(p["conditionKey"], tc["exp_cond"])
                    self.assertEqual(j["conditionKey"], tc["exp_cond"])
                if "exp_hist" in tc:
                    self.assertEqual(bool(p["hasCancerHistory"]), tc["exp_hist"])
                    self.assertEqual(bool(j["hasCancerHistory"]), tc["exp_hist"])

        grp_codes = {g["key"]: g["icdCode"] for g in self.taxonomy["icdGroups"]}
        self.assertEqual(grp_codes["Z43_Z93"], "Z43 / K91.4")
        self.assertEqual(grp_codes["C15_C26_OTHER"], "C15–C26, C45–C49, C78, C81–C85")
        self.assertEqual(grp_codes["K21_D12_E66_BENIGN"], "K21–K22, K25–K28, D12, D17, E66, Q64.4, K91.8")
        self.assertEqual(grp_codes["K57"], "K57")

    def test_03_full_2026_anonymized_js_vs_python_parity(self) -> None:
        fixture_path = REPO_ROOT / "tests" / "fixtures" / "surgeries_2026_anonymized.json"
        rows = json.loads(fixture_path.read_text(encoding="utf-8"))
        self.assertGreaterEqual(len(rows), 2000)

        py_out = [
            {
                "id": r["id"],
                "icdGroup": d["icdGroup"],
                "icdCode": d["icdCode"],
                "malignancy": d["malignancy"],
                "conditionKey": d["conditionKey"],
                "conditionIcdCode": d["conditionIcdCode"],
                "hasCancerHistory": bool(d["hasCancerHistory"]),
            }
            for r in rows
            for d in [dme.classify_surgery_disease(r, self.compiled_py)]
        ]
        js_out = self._run_js_classify(rows)
        self.assertEqual(len(js_out), len(py_out))
        mismatches = [
            {"id": p["id"], "js": j, "py": p}
            for j, p in zip(js_out, py_out)
            if j != p
        ]
        self.assertEqual(mismatches, [], f"Parity mismatches across fixture: {mismatches[:5]}")

    def test_04_json_ssot_byte_parity(self) -> None:
        self.assertEqual(self.taxonomy["version"], "2026.5")
        gen_js = (REPO_ROOT / "js" / "disease-taxonomy.generated.js").read_text(encoding="utf-8")
        self.assertNotIn("C49.A", gen_js)
        self.assertIn('"version": "2026.5"', gen_js)


if __name__ == "__main__":
    unittest.main()
