#!/usr/bin/env python3
"""
Shared Disease Model Engine (SSoT Python) for Khoa PTĐTT — BV Bình Dân.
Reads data/disease_taxonomy_2026.json (identical logic to js/disease-model.js),
classifies surgeries into 2 tiers (ICD-10 Disease Groups x 6 Clinical Axes & Approach),
supports automatic cutoff (--cutoff auto: 11M before 2026-12-31, full 12M once complete),
and guarantees Zero-PHI output.
"""

from __future__ import annotations

import calendar
import json
import re
import statistics
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
TAXONOMY_PATH = ROOT_DIR / "data" / "disease_taxonomy_2026.json"
VN_TZ = timezone(timedelta(hours=7))

CLINICAL_AXIS_LABELS = {
    "colon": "1. Phẫu thuật Đại tràng",
    "rectal": "2. Phẫu thuật Trực tràng",
    "proctology": "3. Hậu môn – Sàn chậu",
    "stoma": "4. Đóng & Mở HMNT",
    "hernia_wall": "5. Thoát vị & Thành bụng",
    "upper_gi_combined": "6. Tiêu hóa trên, Gan mật & Phối hợp",
    "unclassified": "Chưa phân loại trục KT",
}

APPROACH_LABELS = {
    "noisoi": "Phẫu thuật nội soi",
    "robot": "Phẫu thuật Robot",
    "mo": "Mổ mở",
    "nsth": "Tầng sinh môn / NSTH",
    "unknown": "Chưa rõ",
}

SURGERY_TYPE_LABELS = {
    "yeucau": "Dịch vụ theo yêu cầu",
    "chuongtrinh": "Chương trình BHYT",
    "robot": "Phẫu thuật Robot",
    "bankhan": "Bán khẩn / Cấp cứu",
    "unknown": "Chưa rõ",
}


_DEFAULT_TYPO_REPLACEMENTS: list[list[str]] | None = None


def _get_default_typo_replacements() -> list[list[str]]:
    global _DEFAULT_TYPO_REPLACEMENTS
    if _DEFAULT_TYPO_REPLACEMENTS is None:
        try:
            _DEFAULT_TYPO_REPLACEMENTS = load_taxonomy().get("typoReplacements") or []
        except Exception:
            _DEFAULT_TYPO_REPLACEMENTS = []
    return _DEFAULT_TYPO_REPLACEMENTS


def load_taxonomy(path: Path = TAXONOMY_PATH) -> dict[str, Any]:
    with open(path, "r", encoding="utf-8") as rf:
        return json.load(rf)


def normalize_vi(
    text: Any,
    typo_replacements: list[list[str]] | list[tuple[str, str]] | None = None,
) -> str:
    s = str(text or "").strip().lower()
    if not s:
        return ""
    s = s.replace("đ", "d")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    reps = typo_replacements if typo_replacements is not None else _get_default_typo_replacements()
    for pair in reps:
        if isinstance(pair, (list, tuple)) and len(pair) >= 2:
            s = s.replace(str(pair[0]), str(pair[1]))
    s = re.sub(r"\bhartman\b", "hartmann", s)
    return re.sub(r"\s+", " ", s).strip()


def strip_past_history_clauses(
    diag_norm: str,
    split_re: re.Pattern[str] | None,
    clause_re: re.Pattern[str] | None,
) -> str:
    if not diag_norm or not split_re or not clause_re:
        return diag_norm
    parts = split_re.split(diag_norm)
    if len(parts) <= 1:
        return diag_norm
    kept = [p for idx, p in enumerate(parts) if not (idx > 0 and clause_re.search(p))]
    return " / ".join(kept) if kept else diag_norm


def normalize_clinical_nfc(text: Any) -> str:
    s = unicodedata.normalize("NFC", str(text or "")).lower()
    s = re.sub(r"\s+", " ", s)
    s = (
        s.replace("thóat", "thoát")
        .replace("đòng hồi tràng", "đóng hồi tràng")
        .replace("polype", "polyp")
        .replace("polip", "polyp")
        .replace("comdyloma", "condyloma")
        .replace("carcimatosis", "carcinomatosis")
        .replace("apxe", "áp xe")
        .replace("áp-xe", "áp xe")
        .replace("phẫu thật", "phẫu thuật")
        .replace("qua ngả hậu môn", "qua ngã hậu môn")
    )
    s = re.sub(r"\bhartman\b", "hartmann", s)
    return s.strip()


def resolve_approach(s: dict[str, Any]) -> str:
    a = str(s.get("approachType") or "").strip()
    if a in ("mo", "noisoi", "robot", "nsth"):
        return a
    if not a and str(s.get("surgeryType") or "").strip() == "robot":
        return "robot"
    return "unknown"


def resolve_surgery_type(s: dict[str, Any]) -> str:
    t = str(s.get("surgeryType") or "").strip()
    if t in ("yeucau", "chuongtrinh", "bankhan", "robot"):
        return t
    if not t and str(s.get("approachType") or "").strip() == "robot":
        return "robot"
    return "unknown"


def classify_clinical_axis(s: dict[str, Any]) -> str:
    """Mirrors SurgeryStatsPage.classifySurgeryDetail (6 clinical axes)."""
    if not s:
        return "unclassified"
    method = normalize_clinical_nfc(s.get("method"))
    diag = normalize_clinical_nfc(s.get("diagnosis"))
    if not method and not diag:
        return "unclassified"
    text = f"{method} | {diag}"

    is_reversal = any(k in method for k in ("reversal", "tái lập lưu thông", "lập lại lưu thông"))
    has_major_resection = (not is_reversal) and any(
        k in method
        for k in (
            "cắt đại tràng", "cắt trước thấp", "cắt trước", "cắt cực thấp", "cắt trực tràng",
            "miles", "cắt cụt", "lar", "tme", "tatme", "cắt toàn bộ đại tràng", "cắt nửa đại tràng",
            "cắt đoạn đại tràng", "colectomy", "phẫu thuật hartmann", "mổ hartmann", "ptns hartmann", "mổ mở hartmann",
        )
    )

    is_stoma_op = (
        ("đóng" in method and any(k in method for k in ("hồi tràng", "hmnt", "hậu môn nhân tạo", "hậu môn tạm", "đại tràng", "lỗ mở", "ruột", "mổ")))
        or is_reversal
        or ("phẫu thuật đóng" in method and any(k in text for k in ("hmnt", "hồi tràng", "hậu môn nhân tạo", "hậu môn tạm")))
        or ((any(k in method for k in ("mở", "làm", "chuyển lưu"))) and any(k in method for k in ("hồi tràng", "hmnt", "hậu môn nhân tạo", "hậu môn tạm")) and not has_major_resection)
        or any(
            k in method or (k in diag and "phục hồi thành bụng" not in method and "ipom" not in method)
            for k in ("sửa hmnt", "sửa lại hmnt", "sửa hậu môn nhân tạo", "tạo hình hmnt", "tạo hình hậu môn nhân tạo", "chăm sóc hmnt", "đặt lại hmnt", "hạ lưu", "sa hậu môn nhân tạo", "sa hmnt")
        )
    )
    if is_stoma_op and not has_major_resection:
        return "stoma"

    is_rectal_transanal = (
        any(k in method for k in ("qua ngã hậu môn", "tamis", "tem", "esd"))
        and any(k in text for k in ("trực tràng", "lst-ng trực tràng"))
        and not any(k in text for k in ("trĩ", "rò hậu môn", "nứt hậu môn", "sa trực tràng", "sa hậu môn trực tràng", "vách trực tràng âm đạo", "rò âm đạo - trực tràng"))
    )

    is_proctology_op = (not is_rectal_transanal) and (
        any(
            k in method
            for k in (
                "trĩ", "longo", "milligan", "ferguson", "khâu treo trĩ", "thắt trĩ", "triệt mạch trĩ", "thd",
                "rò hậu môn", "fistula", "fistulotomy", "fistulectomy", "lift", "seton", "cột dây thun",
                "mô xơ đường rò", "cắt mô xơ", "cắt đường rò", "nứt kẽ", "nứt hậu môn", "cắt cơ thắt", "cơ thắt trong hậu môn",
                "áp xe hậu môn", "áp xe quanh hậu môn", "áp xe cạnh hậu môn", "áp xe cạnh trái hậu môn", "áp xe cạnh phải hậu môn",
                "polyp hậu môn", "polyp và da thừa", "u nhú hậu môn", "condyloma", "sùi mào gà", "da thừa hậu môn",
                "đốt u sùi", "rò âm đạo - trực tràng", "rò trực tràng", "sa trực tràng", "sa hậu môn trực tràng", "sa sàn chậu",
                "delorme", "altemeier", "thiersch", "rectopexy", "cố định trực tràng", "cố định sàn chậu",
                "cắt polyp qua ngã hậu môn", "cắt u qua ngã hậu môn", "cùng cụt", "rò cùng cụt", "xoang cùng cụt",
                "xoang tổ lông", "xoang lông", "pilonidal", "nang tổ lông", "cắt u mỡ quanh hậu môn", "cắt u mỡ hậu môn",
                "dẫn lưu áp xe hậu môn", "polyp ống hậu môn", "thắt trĩ qua nội soi", "tiêm xơ trĩ", "hẹp hậu môn",
                "tạo hình ống hậu môn", "tạo hình hậu môn", "nong hậu môn", "vách trực tràng âm đạo",
            )
        )
        or (
            any(
                k in diag
                for k in (
                    "trĩ", "rò hậu môn", "rò cạnh hậu môn", "rò cạnh trái hậu môn", "rò cạnh phải hậu môn",
                    "nứt kẽ", "nứt hậu môn", "áp xe quanh hậu môn", "áp xe hậu môn", "áp xe cạnh hậu môn",
                    "áp xe cạnh trái hậu môn", "áp xe cạnh phải hậu môn", "sa trực tràng", "sa hậu môn trực tràng",
                    "sa sàn chậu", "condyloma", "sùi mào gà", "xoang cùng cụt", "rò cùng cụt", "xoang tổ lông",
                    "xoang lông", "nang tổ lông", "polyp ống hậu môn", "polyp hậu môn", "hẹp hậu môn", "rò vùng mông",
                    "u nang mông", "áp xe tầng sinh môn", "u mỡ cạnh trái hậu môn", "u mỡ cạnh phải hậu môn", "u mỡ quanh hậu môn",
                )
            )
            and not has_major_resection
            and not any(k in diag for k in ("k trực tràng", "k đại tràng", "ung thư đại tràng", "ung thư trực tràng", "u ác trực tràng", "u ác đại tràng"))
        )
    )
    if is_proctology_op and not has_major_resection:
        return "proctology"

    is_hernia_op = (
        any(
            k in method
            for k in (
                "thoát vị bẹn", "thoát vị thành bụng", "thoát vị vết mổ", "thoát vị đùi", "thoát vị rốn",
                "thoát vị hoành", "thoát vị khe hoành", "thoát vị hông lưng", "thoát vị cạnh hậu môn nhân tạo", "thoát vị quanh hmnt",
                "phục hồi thành bụng", "phục hồi thành bẹn", "phục hồi rốn", "phục hồi cơ hoành", "phục hồi khe hoành", "phục hồi hông lưng",
                "tapp", "tep", "lichtenstein", "ipom", "shouldice", "bassini",
                "nang ống phúc tinh mạc", "nang nước thừng tinh", "nang thừng tinh", "nang vùng bẹn",
                "u thành bụng", "u mỡ thành bụng", "áp xe thành bụng",
            )
        )
        or (
            any(
                k in diag
                for k in (
                    "thoát vị bẹn", "thoát vị thành bụng", "thoát vị rốn", "thoát vị hoành", "thoát vị khe hoành",
                    "thoát vị vết mổ", "thoát vị đùi", "thoát vị hông lưng", "thoát vị cạnh hậu môn nhân tạo", "thoát vị quanh hmnt",
                    "nang ống phúc tinh mạc", "nang nước thừng tinh", "nang thừng tinh", "nang vùng bẹn", "u thành bụng", "u mỡ thành bụng",
                )
            )
            and not has_major_resection
            and not any(k in diag for k in ("k trực tràng", "k đại tràng", "ung thư đại tràng", "ung thư trực tràng"))
        )
    )
    if is_hernia_op and not has_major_resection:
        return "hernia_wall"

    is_explicit_non_cr = (
        any(
            k in method
            for k in (
                "túi mật", "cholecystectomy", "sỏi mật", "ống mật chủ", "ercp", "nang gan", "cắt gan",
                "cắt dạ dày", "cắt bán phần dưới dạ dày", "khâu lỗ thủng dạ dày", "mở thông dạ dày", "nối vị tràng",
                "cắt ruột non", "cắt đoạn ruột non", "mở hỗng tràng", "mở thông hỗng tràng", "cắt u hỗng tràng",
                "cắt lách", "cắt buồng trứng", "cắt u buồng trứng", "cắt phần phụ", "cắt tử cung", "cắt ruột thừa",
                "esd dạ dày", "esd thực quản", "esd tá tràng", "gỡ dính",
            )
        )
        and not has_major_resection
        and "đại tràng" not in method
        and "trực tràng" not in method
    )
    if is_explicit_non_cr:
        return "upper_gi_combined"

    is_rectal_op = is_rectal_transanal or (
        any(
            k in method
            for k in (
                "cắt trước thấp", "cắt trước cực thấp", "cắt cực thấp", "cắt trước", "lar", "tme", "miles", "apr",
                "cắt cụt trực tràng", "cắt trực tràng", "cắt đoạn trực tràng", "tatme", "tamis", "tem",
                "bảo tồn cơ thắt", "gian cơ thắt", "isr", "pull-through", "pull through", "kraske", "mason",
                "cắt u trực tràng", "phẫu thuật nội soi cắt u trực tràng", "sinh thiết u qua ngã hậu môn",
                "sinh thiết qua ngã hậu môn", "nong miệng nối trực tràng", "cắt polyp trực tràng",
            )
        )
        or (
            any(
                k in diag
                for k in (
                    "k trực tràng", "u ác trực tràng", "u ác của trực tràng", "u ác tính của trực tràng",
                    "u trực tràng", "k ống hậu môn", "carcinoma trực tràng", "ung thư trực tràng",
                    "polyp trực tràng", "u dưới niêm trực tràng", "polyp lớn trực tràng", "u lst-ng trực tràng",
                    "gist trực tràng", "hẹp miệng nối trực tràng", "thủng trực tràng", "dị vật lòng trực tràng", "rò bàng quang trực tràng",
                )
            )
            and any(k in method for k in ("cắt", "nạo hạch", "ptns", "robot", "mổ mở", "phẫu thuật", "esd", "sinh thiết", "nong", "vá lỗ rò", "lấy dị vật", "dẫn lưu"))
            and not any(k in method for k in ("cắt đại tràng phải", "cắt đại tràng trái", "cắt đại tràng sigma", "cắt đại tràng ngang"))
        )
    )
    if is_rectal_op:
        return "rectal"

    is_colon_op = (
        any(
            k in method
            for k in (
                "cắt đại tràng", "đại tràng phải", "đại tràng trái", "đại tràng sigma", "đại tràng ngang",
                "đại tràng góc gan", "đại tràng góc lách", "cắt toàn bộ đại tràng", "cắt gần toàn bộ đại tràng",
                "cắt nửa đại tràng", "cme", "d3", "colectomy", "hemicolectomy", "cắt manh tràng", "cắt đoạn đại tràng",
                "cắt u đại tràng", "cắt polyp đại tràng", "nội soi đại tràng cắt polyp", "manh tràng",
                "phẫu thuật hartmann", "mổ hartmann", "ptns hartmann", "mổ mở hartmann",
                "khâu lỗ thủng đại tràng", "xẻ đại tràng",
            )
        )
        or (
            any(
                k in diag
                for k in (
                    "k đại tràng", "u ác đại tràng", "u ác của đại tràng", "u đại tràng", "k sigma", "u sigma",
                    "k manh tràng", "u manh tràng", "ung thư đại tràng", "viêm túi thừa đại tràng", "thủng túi thừa đại tràng",
                    "xoắn đại tràng", "xoắn sigma", "polyp đại tràng", "dị vật trong lòng đại tràng", "dị vật răng giả xuyên thành đại tràng",
                )
            )
            and any(k in method for k in ("cắt", "nạo hạch", "ptns", "robot", "mổ mở", "phẫu thuật", "esd", "nội soi", "làm lại miệng nối"))
        )
    )
    if is_colon_op:
        return "colon"

    if any(
        k in text
        for k in (
            "túi mật", "cholecystectomy", "sỏi mật", "ống mật chủ", "ercp", "nang gan", "cắt gan",
            "ruột non", "cắt ruột non", "cắt đoạn ruột non", "hồi tràng", "hỗng tràng", "nối ruột", "nối vị tràng", "nối tắt",
            "dạ dày", "cắt dạ dày", "khâu lỗ thủng dạ dày", "mở thông dạ dày", "mở hỗng tràng", "mở thông hỗng tràng",
            "lách", "cắt lách", "tụy", "tá tràng", "thực quản", "tâm vị", "môn vị", "hang vị", "thân vị", "gist",
            "esd dạ dày", "esd thực quản", "esd tá tràng", "cắt u dưới niêm",
            "u mạc treo", "nang mạc treo", "u sau phúc mạc", "u mỡ sau phúc mạc", "nang sau phúc mạc", "sarcoma",
            "nang niệu rốn", "xoang niệu rốn", "dây chằng rốn", "nang buồng trứng", "cắt tử cung", "cắt buồng trứng", "cắt phần phụ", "nang vùng chậu", "nang lớn vùng chậu",
            "ruột thừa", "viêm phúc mạc", "tắc ruột", "gỡ dính", "thủng tạng", "thủng ruột",
            "xuất huyết nội", "xuất huyết tiêu hóa", "khâu cầm máu", "áp xe tồn lưu", "áp xe mạc nối lớn", "áp xe ổ bụng",
            "carcinomatosis", "lao màng bụng", "lao ổ bụng", "lao ruột", "lymphoma ổ bụng", "hạch ổ bụng", "hạch động mạch chủ bụng", "tràn dịch ổ bụng",
        )
    ):
        return "upper_gi_combined"

    return "unclassified"


class CompiledTaxonomy:
    def __init__(self, taxonomy: dict[str, Any]):
        self.raw = taxonomy
        self.age_groups = taxonomy.get("ageGroups") or []
        self.typo_replacements = taxonomy.get("typoReplacements") or []
        split_pat = taxonomy.get("pastHistorySplitPattern")
        clause_pat = taxonomy.get("pastHistoryClausePattern")
        self.past_history_split_re = re.compile(split_pat) if split_pat else None
        self.past_history_clause_re = re.compile(clause_pat) if clause_pat else None
        self.cancer_hist_re = re.compile(taxonomy.get("cancerHistoryPattern") or r"(?:\bk\b|ung thu)")
        self.icd_groups = []
        for grp in taxonomy.get("icdGroups") or []:
            self.icd_groups.append({
                **grp,
                "_patterns": [re.compile(p) for p in (grp.get("patterns") or [])],
                "_diag_patterns": [re.compile(p) for p in (grp.get("diagPatterns") or [])],
                "_method_patterns": [re.compile(p) for p in (grp.get("methodPatterns") or [])],
                "_exclude_diag": [re.compile(p) for p in (grp.get("excludeDiagPatterns") or [])],
                "_exclude_method": [re.compile(p) for p in (grp.get("excludeMethodPatterns") or [])],
                "_exclude_dm": [re.compile(p) for p in (grp.get("excludeDmPatterns") or [])],
            })
        self.grp_by_key = {g["key"]: g for g in self.icd_groups}
        self.condition_rules = []
        for rule in taxonomy.get("conditionRules") or []:
            self.condition_rules.append({
                **rule,
                "_patterns": [re.compile(p) for p in (rule.get("patterns") or [])],
            })


def _age_group_for(age: int | None, age_groups: list[dict[str, Any]]) -> str:
    if age is None:
        return "unknown"
    for g in age_groups:
        if int(g["min"]) <= age <= int(g["max"]):
            return str(g["key"])
    return "unknown"


def resolve_pathology_override(s: dict[str, Any]) -> tuple[str | None, str]:
    raw_gpb = s.get("pathologyResult") or s.get("gpbResult") or s.get("pathology") or s.get("gpb") or ""
    gpb_norm = normalize_vi(raw_gpb)
    if not gpb_norm:
        return None, ""
    if re.search(r"(?:khong (?:thay |co )?(?:te bao )?ac tinh|khong phai ung thu|am tinh voi ac tinh)", gpb_norm):
        return "benign", gpb_norm
    if re.search(r"(?:\bac tinh\b|ung thu|carcinom[a-z]*|adenocarcinoma|\bgist\b|sarcom[a-z]*|lymphom[a-z]*|\bnet\b|u than kinh noi tiet|di can)", gpb_norm):
        return "malignant", gpb_norm
    if re.search(r"(?:lanh tinh|polyp tang san|u tuyen|lipoma|u mo|nang lanh|viem man|viem cap|am tinh)", gpb_norm):
        return "benign", gpb_norm
    return None, gpb_norm


def classify_surgery_disease(s: dict[str, Any], compiled: CompiledTaxonomy, *, ref_year: int = 2026) -> dict[str, Any]:
    diag_norm = normalize_vi(s.get("diagnosis"), compiled.typo_replacements)
    method_norm = normalize_vi(s.get("method"), compiled.typo_replacements)
    dm_norm = f"{diag_norm} | {method_norm}"
    active_diag = strip_past_history_clauses(diag_norm, compiled.past_history_split_re, compiled.past_history_clause_re)
    active_dm_norm = f"{active_diag} | {method_norm}"
    has_cancer_history = bool(self_match := compiled.cancer_hist_re.search(diag_norm))

    matched_grp = None
    for grp in compiled.icd_groups:
        if grp.get("target") == "fallback":
            matched_grp = grp
            break
        diag_pats = grp["_diag_patterns"]
        method_pats = grp["_method_patterns"]
        pats = grp["_patterns"]

        match_diag = any(rx.search(diag_norm) for rx in diag_pats)
        match_method = any(rx.search(method_norm) for rx in method_pats)
        base_match = match_diag or match_method
        if pats:
            target = grp.get("target")
            haystack = diag_norm if target == "diag" else (active_dm_norm if target == "active_dm" else dm_norm)
            if any(rx.search(haystack) for rx in pats):
                base_match = True
        if not base_match:
            continue

        excl_diag = any(rx.search(diag_norm) for rx in grp["_exclude_diag"])
        excl_method = any(rx.search(method_norm) for rx in grp["_exclude_method"])
        excl_dm = any(rx.search(dm_norm) for rx in grp["_exclude_dm"])
        if excl_method or excl_dm:
            continue
        if excl_diag and not match_method:
            continue
        matched_grp = grp
        break
    if matched_grp is None:
        matched_grp = compiled.icd_groups[-1]

    if matched_grp["key"] == "D37_D48":
        gpb_override, gpb_norm = resolve_pathology_override(s)
        if gpb_override == "malignant":
            if re.search(r"(?:gist|sarcom[a-z]*|lymphom[a-z]*)", gpb_norm):
                matched_grp = compiled.grp_by_key.get("C15_C26_OTHER", matched_grp)
            elif re.search(r"(?:truc trang|ong hau mon)", dm_norm):
                matched_grp = compiled.grp_by_key.get("C19_C21", matched_grp)
            elif re.search(r"(?:dai trang|manh trang|sigma|goc gan|goc lach)", dm_norm):
                matched_grp = compiled.grp_by_key.get("C18", matched_grp)
            else:
                matched_grp = compiled.grp_by_key.get("C15_C26_OTHER", matched_grp)
        elif gpb_override == "benign":
            matched_grp = compiled.grp_by_key.get("K21_D12_E66_BENIGN", matched_grp)

    icd_key = matched_grp["key"]
    matched_cond = None
    for rule in compiled.condition_rules:
        if rule.get("icdGroup") != icd_key:
            continue
        if rule.get("requireCancerHistory") and not has_cancer_history:
            continue
        cond_haystack = diag_norm if rule.get("target") == "diag" else dm_norm
        if any(rx.search(cond_haystack) for rx in rule["_patterns"]):
            matched_cond = rule
            break
    if matched_cond is None:
        matched_cond = {"key": icd_key.lower(), "label": matched_grp["label"], "icdCode": matched_grp["icdCode"], "malignancy": matched_grp["malignancy"]}

    by_raw = s.get("birthYear")
    age = None
    try:
        by_int = int(by_raw) if by_raw not in (None, "", 0) else 0
        s_date = str(s.get("date") or "")
        case_year = int(s_date[:4]) if len(s_date) >= 4 and s_date[:4].isdigit() else ref_year
        if 1900 <= by_int <= case_year:
            age = case_year - by_int
    except Exception:
        age = None

    gender = normalize_gender(s.get("gender"))
    return {
        "icdGroup": icd_key,
        "icdCode": matched_grp["icdCode"],
        "icdLabel": matched_grp["label"],
        "shortLabel": matched_grp["shortLabel"],
        "malignancy": matched_grp["malignancy"],
        "conditionKey": matched_cond["key"],
        "conditionLabel": matched_cond["label"],
        "conditionIcdCode": matched_cond.get("icdCode") or matched_grp["icdCode"],
        "hasCancerHistory": has_cancer_history,
        "clinicalAxis": classify_clinical_axis(s),
        "approach": resolve_approach(s),
        "surgeryType": resolve_surgery_type(s),
        "gender": gender,
        "genderLabel": gender_label_for(gender),
        "age": age,
        "ageGroup": _age_group_for(age, compiled.age_groups),
        "date": str(s.get("date") or "")[:10],
    }


def resolve_year_cutoff(year: int = 2026, cutoff_date: str = "auto", *, today_vn: str | None = None) -> dict[str, Any]:
    today = today_vn or datetime.now(VN_TZ).date().isoformat()
    year_start = f"{year}-01-01"
    year_end = f"{year}-12-31"
    if cutoff_date and cutoff_date != "auto":
        eff = str(cutoff_date)[:10]
        m = int(eff[5:7]) if len(eff) >= 7 and eff[:4] == str(year) else 12
        last_day = calendar.monthrange(year, m)[1]
        is_full = (eff >= year_end)
        completed_months = m if eff[8:10] >= f"{last_day:02d}" else max(m - 1, 1)
        return {
            "year": year,
            "startDate": year_start,
            "cutoffDate": eff,
            "isFullYear": is_full,
            "completedMonths": 12 if is_full else completed_months,
            "mode": "full_12m" if is_full else "partial_year",
        }

    # Auto mode: full 12M once today is past Dec 31 of target year; otherwise last completed month
    if today > year_end:
        return {
            "year": year,
            "startDate": year_start,
            "cutoffDate": year_end,
            "isFullYear": True,
            "completedMonths": 12,
            "mode": "full_12m",
        }
    if today < year_start:
        return {
            "year": year,
            "startDate": year_start,
            "cutoffDate": year_start,
            "isFullYear": False,
            "completedMonths": 0,
            "mode": "before_year",
        }
    cur_month = int(today[5:7])
    cur_day = int(today[8:10])
    month_last_day = calendar.monthrange(year, cur_month)[1]
    if cur_month == 12 and cur_day >= 31:
        completed = 12
    elif cur_day >= month_last_day:
        completed = cur_month
    else:
        completed = max(cur_month - 1, 1)
    cutoff_day = calendar.monthrange(year, completed)[1]
    eff_cutoff = f"{year}-{completed:02d}-{cutoff_day:02d}"
    return {
        "year": year,
        "startDate": year_start,
        "cutoffDate": eff_cutoff,
        "isFullYear": (completed == 12),
        "completedMonths": completed,
        "mode": "full_12m" if completed == 12 else f"completed_{completed}m",
    }


def _pct(part: int, whole: int) -> float:
    return round((part * 100.0 / whole), 1) if whole > 0 else 0.0


def normalize_gender(raw_val: Any) -> str:
    g = normalize_vi(raw_val)
    if g in ("nam", "m", "male"):
        return "male"
    if g in ("nu", "f", "female"):
        return "female"
    return "unknown"


def gender_label_for(g_key: str) -> str:
    if g_key == "male":
        return "Nam"
    if g_key == "female":
        return "Nữ"
    return "Chưa rõ"


def _gender_metrics(male: int, female: int, unknown: int) -> dict[str, Any]:
    m = int(male or 0)
    f = int(female or 0)
    u = int(unknown or 0)
    valid = m + f
    total = valid + u
    ratio = round(m / f, 2) if (m > 0 and f > 0) else None
    if ratio is not None:
        ratio_text = f"{ratio:.2f}:1"
    elif m > 0:
        ratio_text = "Chỉ Nam"
    elif f > 0:
        ratio_text = "Chỉ Nữ"
    else:
        ratio_text = "—"
    return {
        "male": m,
        "female": f,
        "unknown": u,
        "genderValidCount": valid,
        "genderCoveragePct": _pct(valid, total),
        "malePct": _pct(m, valid),
        "femalePct": _pct(f, valid),
        "maleFemaleRatio": ratio,
        "maleFemaleRatioText": ratio_text,
    }


def aggregate_disease_model(
    surgeries: list[dict[str, Any]],
    taxonomy: dict[str, Any],
    *,
    year: int = 2026,
    cutoff_date: str = "auto",
    today_vn: str | None = None,
    malignancy_filter: str = "all",
    gender_filter: str = "all",
) -> dict[str, Any]:
    compiled = CompiledTaxonomy(taxonomy)
    cutoff_info = resolve_year_cutoff(year=year, cutoff_date=cutoff_date, today_vn=today_vn)
    start_str = cutoff_info["startDate"]
    end_str = cutoff_info["cutoffDate"]

    clean_all = [s for s in (surgeries or []) if isinstance(s, dict) and not s.get("isTestSandboxCase") and s.get("date")]
    in_range = [s for s in clean_all if start_str <= str(s.get("date") or "")[:10] <= end_str]
    future_in_year = [s for s in clean_all if end_str < str(s.get("date") or "")[:10] <= f"{year}-12-31"]

    prev_year = year - 1
    in_prev_year = [s for s in clean_all if str(s.get("date") or "").startswith(f"{prev_year}-")]

    def _summarize(items: list[dict[str, Any]], ref_y: int) -> dict[str, Any]:
        pairs = [(s, classify_surgery_disease(s, compiled, ref_year=ref_y)) for s in items]
        gender_scoped = pairs if gender_filter == "all" else [(s, c) for s, c in pairs if c["gender"] == gender_filter]
        mal_scoped = pairs if malignancy_filter == "all" else [(s, c) for s, c in pairs if c["malignancy"] == malignancy_filter]
        gender_filter_counts = {
            "all": len(mal_scoped),
            "male": sum(1 for _, c in mal_scoped if c["gender"] == "male"),
            "female": sum(1 for _, c in mal_scoped if c["gender"] == "female"),
            "unknown": sum(1 for _, c in mal_scoped if c["gender"] == "unknown"),
        }
        total_all = len(gender_scoped)
        malignant_all = sum(1 for _, c in gender_scoped if c["malignancy"] == "malignant")
        benign_all = sum(1 for _, c in gender_scoped if c["malignancy"] == "benign")
        suspected_all = sum(1 for _, c in gender_scoped if c["malignancy"] == "suspected")
        malignant_incl_suspected_all = malignant_all + suspected_all
        other_all = sum(1 for _, c in gender_scoped if c["malignancy"] == "other")

        filtered_pairs = gender_scoped if malignancy_filter == "all" else [(s, c) for s, c in gender_scoped if c["malignancy"] == malignancy_filter]
        f_items = [s for s, _ in filtered_pairs]
        classified = [c for _, c in filtered_pairs]

        total = len(classified)
        malignant_count = sum(1 for c in classified if c["malignancy"] == "malignant")
        benign_count = sum(1 for c in classified if c["malignancy"] == "benign")
        suspected_count = sum(1 for c in classified if c["malignancy"] == "suspected")
        malignant_incl_suspected_count = malignant_count + suspected_count
        other_count = sum(1 for c in classified if c["malignancy"] == "other")
        stoma_cancer_hist = sum(1 for c in classified if c["icdGroup"] == "Z43_Z93" and c["hasCancerHistory"])
        male_count = sum(1 for c in classified if c["gender"] == "male")
        female_count = sum(1 for c in classified if c["gender"] == "female")
        unknown_gender_count = sum(1 for c in classified if c["gender"] == "unknown")

        mal_gender_order = [
            ("malignant", "Ác tính xác định"),
            ("suspected", "Nghi ác – chưa GPB"),
            ("benign", "Lành tính"),
            ("other", "Khác"),
        ]
        mal_gender_map: dict[str, dict[str, Any]] = {
            k: {"key": k, "label": lbl, "total": 0, "male": 0, "female": 0, "unknown": 0}
            for k, lbl in mal_gender_order
        }

        ages = [c["age"] for c in classified if c["age"] is not None]
        median_age = round(statistics.median(ages), 1) if ages else None
        mean_age = round(sum(ages) / len(ages), 1) if ages else None

        by_approach = {k: 0 for k in ("noisoi", "robot", "mo", "nsth", "unknown")}
        by_type = {k: 0 for k in ("yeucau", "chuongtrinh", "robot", "bankhan", "unknown")}
        for c in classified:
            by_approach[c["approach"]] = by_approach.get(c["approach"], 0) + 1
            by_type[c["surgeryType"]] = by_type.get(c["surgeryType"], 0) + 1
        mis_total = by_approach["noisoi"] + by_approach["robot"]

        # By ICD Group (preserve taxonomy order, sort non-OTHER desc then OTHER last)
        icd_map: dict[str, dict[str, Any]] = {}
        for grp in taxonomy.get("icdGroups") or []:
            icd_map[grp["key"]] = {
                "key": grp["key"],
                "icdCode": grp["icdCode"],
                "label": grp["label"],
                "shortLabel": grp["shortLabel"],
                "malignancy": grp["malignancy"],
                "count": 0,
                "pct": 0.0,
                "noisoi": 0,
                "robot": 0,
                "mo": 0,
                "nsth": 0,
                "unknownApproach": 0,
                "misCount": 0,
                "misPct": 0.0,
                "male": 0,
                "female": 0,
                "unknown": 0,
                "yeucau": 0,
                "chuongtrinh": 0,
                "ages": [],
                "axes": {ax: 0 for ax in CLINICAL_AXIS_LABELS},
                "cancerHistoryCount": 0,
            }

        cond_map: dict[str, dict[str, Any]] = {}
        age_map: dict[str, dict[str, Any]] = {
            g["key"]: {"key": g["key"], "label": g["label"], "total": 0, "malignant": 0, "benign": 0, "suspected": 0, "other": 0, "male": 0, "female": 0, "unknown": 0}
            for g in (taxonomy.get("ageGroups") or [])
        }
        age_map["unknown"] = {"key": "unknown", "label": "Chưa rõ tuổi", "total": 0, "malignant": 0, "benign": 0, "suspected": 0, "other": 0, "male": 0, "female": 0, "unknown": 0}

        month_map: dict[str, dict[str, Any]] = {}
        unclassified_samples: dict[str, int] = {}

        for raw_s, c in zip(f_items, classified):
            gk = c.get("gender") or normalize_gender(raw_s.get("gender"))
            mg_bucket = mal_gender_map.get(c["malignancy"], mal_gender_map["other"])
            mg_bucket["total"] += 1
            mg_bucket[gk] = mg_bucket.get(gk, 0) + 1

            g = icd_map[c["icdGroup"]]
            g["count"] += 1
            g[gk] = g.get(gk, 0) + 1
            app = c["approach"]
            if app in ("noisoi", "robot", "mo", "nsth"):
                g[app] += 1
            else:
                g["unknownApproach"] += 1
            if app in ("noisoi", "robot"):
                g["misCount"] += 1
            if c["surgeryType"] in ("yeucau", "chuongtrinh"):
                g[c["surgeryType"]] += 1
            if c["age"] is not None:
                g["ages"].append(c["age"])
            g["axes"][c["clinicalAxis"]] = g["axes"].get(c["clinicalAxis"], 0) + 1
            if c["hasCancerHistory"]:
                g["cancerHistoryCount"] += 1

            ck = c["conditionKey"]
            if ck not in cond_map:
                cond_map[ck] = {
                    "key": ck,
                    "label": c["conditionLabel"],
                    "icdGroup": c["icdGroup"],
                    "icdCode": c.get("conditionIcdCode") or c["icdCode"],
                    "malignancy": c["malignancy"],
                    "count": 0,
                    "pct": 0.0,
                    "noisoi": 0,
                    "robot": 0,
                    "mo": 0,
                    "nsth": 0,
                    "misCount": 0,
                    "misPct": 0.0,
                    "male": 0,
                    "female": 0,
                    "unknown": 0,
                    "ages": [],
                }
            cm = cond_map[ck]
            cm["count"] += 1
            cm[gk] = cm.get(gk, 0) + 1
            if app in ("noisoi", "robot", "mo", "nsth"):
                cm[app] += 1
            if app in ("noisoi", "robot"):
                cm["misCount"] += 1
            if c["age"] is not None:
                cm["ages"].append(c["age"])

            ag = age_map.get(c["ageGroup"], age_map["unknown"])
            ag["total"] += 1
            ag[c["malignancy"]] = ag.get(c["malignancy"], 0) + 1
            ag[gk] = ag.get(gk, 0) + 1

            ym = c["date"][:7]
            if ym:
                if ym not in month_map:
                    month_map[ym] = {
                        "monthKey": ym,
                        "monthLabel": f"T{int(ym[5:7])}/{ym[:4]}",
                        "total": 0,
                        "malignant": 0,
                        "benign": 0,
                        "suspected": 0,
                        "other": 0,
                        "misCount": 0,
                        "robot": 0,
                        "noisoi": 0,
                        "mo": 0,
                        "nsth": 0,
                        "male": 0,
                        "female": 0,
                        "unknown": 0,
                    }
                mm = month_map[ym]
                mm["total"] += 1
                mm[c["malignancy"]] = mm.get(c["malignancy"], 0) + 1
                mm[gk] = mm.get(gk, 0) + 1
                if app in ("noisoi", "robot"):
                    mm["misCount"] += 1
                if app in ("noisoi", "robot", "mo", "nsth"):
                    mm[app] += 1

            if c["icdGroup"] == "OTHER":
                dn = normalize_vi(raw_s.get("diagnosis")) or "(trống)"
                unclassified_samples[dn] = unclassified_samples.get(dn, 0) + 1

        by_icd = []
        for k, g in icd_map.items():
            g.update(_gender_metrics(g["male"], g["female"], g["unknown"]))
            g["pct"] = _pct(g["count"], total)
            g["misPct"] = _pct(g["misCount"], g["count"])
            g["meanAge"] = round(sum(g["ages"]) / len(g["ages"]), 1) if g["ages"] else None
            g.pop("ages", None)
            if g["count"] > 0:
                by_icd.append(g)
        by_icd.sort(key=lambda x: (1 if x["key"] == "OTHER" else 0, -x["count"]))

        top_conditions = []
        for ck, cm in cond_map.items():
            cm.update(_gender_metrics(cm["male"], cm["female"], cm["unknown"]))
            cm["pct"] = _pct(cm["count"], total)
            cm["misPct"] = _pct(cm["misCount"], cm["count"])
            cm["meanAge"] = round(sum(cm["ages"]) / len(cm["ages"]), 1) if cm["ages"] else None
            cm.pop("ages", None)
            top_conditions.append(cm)
        top_conditions.sort(key=lambda x: (1 if x["key"] == "other_surgical" else 0, -x["count"]))

        by_month = []
        for ym in sorted(month_map.keys()):
            mm = month_map[ym]
            mm.update(_gender_metrics(mm["male"], mm["female"], mm["unknown"]))
            mm["misPct"] = _pct(mm["misCount"], mm["total"])
            mm["malignantPct"] = _pct(mm["malignant"], mm["total"])
            by_month.append(mm)

        by_age = []
        for g in [*(taxonomy.get("ageGroups") or []), {"key": "unknown", "label": "Chưa rõ tuổi"}]:
            ag = age_map[g["key"]]
            if g["key"] != "unknown" or ag["total"] > 0:
                ag.update(_gender_metrics(ag["male"], ag["female"], ag["unknown"]))
                ag["pct"] = _pct(ag["total"], total)
                ag["malignantPct"] = _pct(ag["malignant"], ag["total"])
                by_age.append(ag)

        by_malignancy_gender = []
        for k, _ in mal_gender_order:
            b = mal_gender_map[k]
            row = {"key": b["key"], "label": b["label"], "total": b["total"]}
            row.update(_gender_metrics(b["male"], b["female"], b["unknown"]))
            by_malignancy_gender.append(row)

        axis_totals = {ax: 0 for ax in CLINICAL_AXIS_LABELS}
        for c in classified:
            axis_totals[c["clinicalAxis"]] = axis_totals.get(c["clinicalAxis"], 0) + 1

        g_top = _gender_metrics(male_count, female_count, unknown_gender_count)
        return {
            "malignancyFilter": malignancy_filter,
            "genderFilter": gender_filter,
            "genderFilterCounts": gender_filter_counts,
            "totalAll": total_all,
            "malignantAll": malignant_all,
            "benignAll": benign_all,
            "suspectedAll": suspected_all,
            "malignantInclSuspectedAll": malignant_incl_suspected_all,
            "malignantInclSuspectedAllPct": _pct(malignant_incl_suspected_all, total_all),
            "otherAll": other_all,
            "total": total,
            "malignantCount": malignant_count,
            "malignantPct": _pct(malignant_count, total),
            "benignCount": benign_count,
            "benignPct": _pct(benign_count, total),
            "suspectedCount": suspected_count,
            "suspectedPct": _pct(suspected_count, total),
            "malignantInclSuspectedCount": malignant_incl_suspected_count,
            "malignantInclSuspectedPct": _pct(malignant_incl_suspected_count, total),
            "otherCount": other_count,
            "otherPct": _pct(other_count, total),
            "classifiedCount": total - other_count,
            "classifiedPct": _pct(total - other_count, total),
            "stomaCancerHistoryCount": stoma_cancer_hist,
            "genderFilledCount": g_top["genderValidCount"],
            "genderCoveragePct": g_top["genderCoveragePct"],
            "maleCount": g_top["male"],
            "femaleCount": g_top["female"],
            "unknownGenderCount": g_top["unknown"],
            "malePct": g_top["malePct"],
            "femalePct": g_top["femalePct"],
            "maleFemaleRatio": g_top["maleFemaleRatio"],
            "maleFemaleRatioText": g_top["maleFemaleRatioText"],
            "byMalignancyGender": by_malignancy_gender,
            "ageValidCount": len(ages),
            "medianAge": median_age,
            "meanAge": mean_age,
            "misCount": mis_total,
            "misPct": _pct(mis_total, total),
            "byApproach": by_approach,
            "byType": by_type,
            "byIcdGroup": by_icd,
            "topConditions": top_conditions,
            "byAgeGroup": by_age,
            "byMonth": by_month,
            "axisTotals": axis_totals,
            "topUnclassified": sorted(unclassified_samples.items(), key=lambda kv: -kv[1])[:15],
        }

    cur_summary = _summarize(in_range, year)
    prev_summary = _summarize(in_prev_year, prev_year) if in_prev_year else None

    completed_months = int(cutoff_info["completedMonths"] or 1)
    projected_full_year = None
    if not cutoff_info["isFullYear"] and cur_summary["total"] > 0 and completed_months > 0:
        projected_full_year = round(cur_summary["total"] * 12.0 / completed_months)

    return {
        "taxonomyVersion": taxonomy.get("version", "2026.5"),
        "cutoffInfo": cutoff_info,
        "scheduledFutureCount": len(future_in_year),
        "projectedFullYearTotal": projected_full_year,
        "current": cur_summary,
        "previousYear": prev_year,
        "previous": prev_summary,
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Test Disease Model coverage (Zero-PHI).")
    parser.add_argument("--db", required=True, help="Path to db.json")
    parser.add_argument("--year", type=int, default=2026)
    parser.add_argument("--cutoff", default="auto")
    args = parser.parse_args()

    with open(args.db, "r", encoding="utf-8") as rf:
        db = json.load(rf)
    tax = load_taxonomy()
    res = aggregate_disease_model(db.get("surgeries") or [], tax, year=args.year, cutoff_date=args.cutoff)
    cur = res["current"]
    print(json.dumps({
        "cutoffInfo": res["cutoffInfo"],
        "scheduledFutureCount": res["scheduledFutureCount"],
        "projectedFullYearTotal": res["projectedFullYearTotal"],
        "total": cur["total"],
        "malignantCount": cur["malignantCount"],
        "malignantPct": cur["malignantPct"],
        "benignCount": cur["benignCount"],
        "benignPct": cur["benignPct"],
        "suspectedCount": cur["suspectedCount"],
        "suspectedPct": cur["suspectedPct"],
        "malignantInclSuspectedCount": cur["malignantInclSuspectedCount"],
        "malignantInclSuspectedPct": cur["malignantInclSuspectedPct"],
        "classifiedPct": cur["classifiedPct"],
        "otherCount": cur["otherCount"],
        "stomaCancerHistoryCount": cur["stomaCancerHistoryCount"],
        "medianAge": cur["medianAge"],
        "meanAge": cur["meanAge"],
        "misCount": cur["misCount"],
        "misPct": cur["misPct"],
        "topUnclassified": cur["topUnclassified"],
        "previousTotal2025": (res["previous"] or {}).get("total", 0),
    }, ensure_ascii=False, indent=2))
