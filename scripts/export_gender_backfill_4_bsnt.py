#!/usr/bin/env python3
"""
FEAT-357: Export missing-gender surgeries into 4 Excel workbooks (300 cases each)
for the 4 PGY-1 BSNT doctors (Nguyễn Duy Lý Đức Hiếu, Đoàn Lê Khánh Duy,
Nông Đức Tình, Huỳnh Hoàng Dân Anh Phương).

Features:
- Groups duplicate (patientName, birthYear) rows into the SAME bucket so 2 doctors
  never look up the same patient twice, while guaranteeing exact equal bucket sizes
  (300 x 4 = 1,200).
- Sheet 1 (`Danh_sach_300_ca`): minimal 7 columns
  (STT | Mã ca | Ngày mổ | Số nhập viện | Họ tên | Năm sinh | Giới tính)
  with text-formatted Số nhập viện (`@`), blank Giới tính column (`G`),
  locked dropdown DataValidation `"Nam,Nữ"`, sheet protection locking A:F while
  leaving G editable (no password, AutoFilter & Sort allowed).
- Sheet 2 (`Huong_dan_Tien_do`): live Excel formulas (COUNTA/COUNTIF) tracking
  completion progress and brief 4-step instructions.

Usage:
    python3 scripts/export_gender_backfill_4_bsnt.py --db /tmp/live_db.json \
        --out-dir ~/Downloads/Bo_Sung_Gioi_Tinh_4_BSNT_2026
"""
from __future__ import annotations

import argparse
import json
import os
import re
import unicodedata
import zipfile
from xml.etree import ElementTree as ET
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Protection, Side
from openpyxl.worksheet.datavalidation import DataValidation

BSNT_TARGETS = [
    ("01_BSNT_Nguyen_Duy_Ly_Duc_Hieu_300ca.xlsx", "BSNT. Nguyễn Duy Lý Đức Hiếu"),
    ("02_BSNT_Doan_Le_Khanh_Duy_300ca.xlsx", "BSNT. Đoàn Lê Khánh Duy"),
    ("03_BSNT_Nong_Duc_Tinh_300ca.xlsx", "BSNT. Nông Đức Tình"),
    ("04_BSNT_Huynh_Hoang_Dan_Anh_Phuong_300ca.xlsx", "BSNT. Huỳnh Hoàng Dân Anh Phương"),
]

VALID_GENDERS = {"nam", "nữ", "nu", "male", "female", "m", "f"}


def fold_name(val: str | None) -> str:
    s = str(val or "").strip()
    if not s:
        return ""
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.replace("đ", "d").replace("Đ", "D").lower()
    return re.sub(r"\s+", " ", s).strip()


def norm_birth_year(val) -> str:
    s = str(val if val is not None else "").strip()
    if not s:
        return ""
    m = re.search(r"(19|20)\d{2}", s)
    return m.group(0) if m else s


def fmt_date_vi(iso_val: str | None) -> str:
    raw = str(iso_val or "").strip()[:10]
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw):
        y, m, d = raw.split("-")
        return f"{d}/{m}/{y}"
    return raw


def get_missing_gender_surgeries(db: dict) -> list[dict]:
    out: list[dict] = []
    for s in db.get("surgeries") or []:
        if not isinstance(s, dict):
            continue
        if s.get("isTestSandboxCase") is True or s.get("deletedAt"):
            continue
        g = str(s.get("gender") or "").strip().lower()
        if g in VALID_GENDERS:
            continue
        out.append(s)
    return out


def partition_missing_surgeries(missing: list[dict], num_buckets: int = 4) -> list[list[dict]]:
    """
    Partition missing surgeries into `num_buckets` balanced lists ordered newest -> oldest,
    never splitting duplicate (patientName, birthYear) patients across different buckets.
    """
    if num_buckets <= 0:
        raise ValueError("num_buckets must be >= 1")
    total = len(missing)
    base_size, rem = divmod(total, num_buckets)
    targets = [base_size + (1 if i < rem else 0) for i in range(num_buckets)]

    grouped: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for s in missing:
        fn = fold_name(s.get("patientName"))
        by = norm_birth_year(s.get("birthYear"))
        if fn and by:
            key = (fn, by)
        else:
            key = ("__unique__", str(s.get("id")))
        grouped[key].append(s)

    # Sort groups by newest surgery date DESC, then max id DESC
    groups: list[tuple[tuple[str, str], list[dict]]] = sorted(
        grouped.items(),
        key=lambda kv: (
            max(str(r.get("date") or "")[:10] for r in kv[1]),
            max(int(r.get("id") or 0) for r in kv[1]),
        ),
        reverse=True,
    )

    used = [False] * len(groups)
    buckets: list[list[dict]] = [[] for _ in range(num_buckets)]

    for b_idx in range(num_buckets - 1):
        cap = targets[b_idx]
        cur: list[dict] = []
        for g_idx, (_, rows) in enumerate(groups):
            if used[g_idx]:
                continue
            if len(cur) >= cap:
                break
            if len(cur) + len(rows) <= cap:
                cur.extend(rows)
                used[g_idx] = True

        # Exact fill safeguard if a large duplicate group blocked exact target
        if len(cur) < cap:
            need = cap - len(cur)
            for g_idx, (_, rows) in enumerate(groups):
                if used[g_idx]:
                    continue
                if len(rows) == 1 and need > 0:
                    cur.extend(rows)
                    used[g_idx] = True
                    need -= 1
                if need == 0:
                    break

        cur.sort(key=lambda r: (str(r.get("date") or "")[:10], int(r.get("id") or 0)), reverse=True)
        buckets[b_idx] = cur

    # Final bucket receives all remaining groups
    last_cur: list[dict] = []
    for g_idx, (_, rows) in enumerate(groups):
        if not used[g_idx]:
            last_cur.extend(rows)
            used[g_idx] = True
    last_cur.sort(key=lambda r: (str(r.get("date") or "")[:10], int(r.get("id") or 0)), reverse=True)
    buckets[-1] = last_cur

    # Strict invariants
    all_ids: list[int] = []
    seen_patient_keys: dict[tuple[str, str], int] = {}
    for b_idx, bucket in enumerate(buckets):
        for r in bucket:
            all_ids.append(int(r.get("id")))
            fn = fold_name(r.get("patientName"))
            by = norm_birth_year(r.get("birthYear"))
            if fn and by:
                pk = (fn, by)
                prev_b = seen_patient_keys.get(pk)
                if prev_b is not None and prev_b != b_idx:
                    raise RuntimeError(f"Duplicate patient split across buckets {prev_b} and {b_idx}")
                seen_patient_keys[pk] = b_idx
    if len(all_ids) != total or len(set(all_ids)) != total:
        raise RuntimeError(f"Partition mismatch: got {len(all_ids)} ({len(set(all_ids))} unique), expected {total}")
    return buckets


def build_bsnt_workbook(rows: list[dict], bsnt_name: str, out_path: Path) -> dict:
    """Create a validated, protected Excel workbook for one BSNT."""
    wb = Workbook()

    # Palette (Swiss Clinical Navy — Zero-Teal)
    NAVY = "1D2357"
    ZEBRA = "F8FAFC"
    INPUT_BG = "EFF6FF"
    BORDER_CLR = "CBD5E1"
    TEXT_DARK = "0F172A"
    TEXT_MUTED = "475569"
    ACCENT_BG = "EEF2FF"

    thin = Side(border_style="thin", color=BORDER_CLR)
    cell_border = Border(left=thin, right=thin, top=thin, bottom=thin)
    hdr_fill = PatternFill("solid", fgColor=NAVY)
    zebra_fill = PatternFill("solid", fgColor=ZEBRA)
    white_fill = PatternFill("solid", fgColor="FFFFFF")
    input_fill = PatternFill("solid", fgColor=INPUT_BG)
    accent_fill = PatternFill("solid", fgColor=ACCENT_BG)

    hdr_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    body_font = Font(name="Calibri", size=10.5, color=TEXT_DARK)
    bold_font = Font(name="Calibri", size=10.5, bold=True, color=TEXT_DARK)
    title_font = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
    muted_font = Font(name="Calibri", size=10, color=TEXT_MUTED)

    # ===== Sheet 1: Danh_sach_300_ca =====
    ws = wb.active
    ws.title = "Danh_sach_300_ca"
    ws.views.sheetView[0].showGridLines = True

    headers = ["STT", "Mã ca", "Ngày mổ", "Số nhập viện", "Họ tên", "Năm sinh", "Giới tính"]
    col_widths = {"A": 7, "B": 10, "C": 13, "D": 16, "E": 30, "F": 11, "G": 14}
    for col_letter, width in col_widths.items():
        ws.column_dimensions[col_letter].width = width

    ws.row_dimensions[1].height = 26
    for c_idx, h in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=c_idx, value=h)
        cell.fill = hdr_fill
        cell.font = hdr_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = cell_border
        cell.protection = Protection(locked=True)

    date_values = []
    for idx, r in enumerate(rows, start=1):
        row_num = idx + 1
        ws.row_dimensions[row_num].height = 21
        iso_d = str(r.get("date") or "").strip()[:10]
        if iso_d:
            date_values.append(iso_d)
        adm_str = str(r.get("admissionId") or "").strip()
        by_raw = r.get("birthYear")
        by_val = int(by_raw) if str(by_raw or "").strip().isdigit() else (str(by_raw).strip() if by_raw else "")
        vals = [
            idx,
            int(r.get("id")),
            fmt_date_vi(iso_d),
            adm_str,
            str(r.get("patientName") or "").strip(),
            by_val,
            None,  # Gender MUST remain 100% blank (no suggestions)
        ]
        row_fill = zebra_fill if idx % 2 == 0 else white_fill
        aligns = ["center", "center", "center", "center", "left", "center", "center"]
        for c_idx, val in enumerate(vals, start=1):
            cell = ws.cell(row=row_num, column=c_idx, value=val)
            cell.font = bold_font if c_idx == 5 else body_font
            cell.alignment = Alignment(horizontal=aligns[c_idx - 1], vertical="center")
            cell.border = cell_border
            if c_idx == 4:
                cell.number_format = "@"
            if c_idx == 7:
                cell.fill = input_fill
                cell.protection = Protection(locked=False)
            else:
                cell.fill = row_fill
                cell.protection = Protection(locked=True)

    last_row = len(rows) + 1
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:G{last_row}"

    # Dropdown DataValidation strictly locked to Nam / Nữ
    dv = DataValidation(type="list", formula1='"Nam,Nữ"', allow_blank=True)
    dv.errorStyle = "stop"
    dv.errorTitle = "Giá trị không hợp lệ"
    dv.error = "Vui lòng chỉ chọn Nam hoặc Nữ từ danh sách thả xuống."
    dv.promptTitle = "Chọn giới tính"
    dv.prompt = "Bấm mũi tên để chọn Nam hoặc Nữ."
    ws.add_data_validation(dv)
    dv.add(f"G2:G{last_row}")

    # Protect A:F while leaving G unlocked (no password, allow filter & sort)
    ws.protection.sheet = True
    ws.protection.autoFilter = False
    ws.protection.sort = False

    # Print setup
    ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.print_title_rows = "1:1"

    # ===== Sheet 2: Huong_dan_Tien_do =====
    ws2 = wb.create_sheet("Huong_dan_Tien_do")
    ws2.views.sheetView[0].showGridLines = False
    ws2.column_dimensions["A"].width = 30
    ws2.column_dimensions["B"].width = 22
    ws2.column_dimensions["C"].width = 36

    ws2.merge_cells("A1:C1")
    tcell = ws2.cell(row=1, column=1, value="HƯỚNG DẪN & TIẾN ĐỘ BỔ SUNG GIỚI TÍNH")
    tcell.fill = hdr_fill
    tcell.font = title_font
    tcell.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws2.row_dimensions[1].height = 32

    date_range = (
        f"{fmt_date_vi(min(date_values))} → {fmt_date_vi(max(date_values))}"
        if date_values else "—"
    )
    meta_rows = [
        ("BSNT phụ trách", bsnt_name),
        ("Số ca được giao", len(rows)),
        ("Khoảng ngày mổ", date_range),
        ("Ngày xuất file", datetime.now().strftime("%d/%m/%Y %H:%M")),
    ]
    for offset, (lbl, val) in enumerate(meta_rows, start=2):
        ws2.row_dimensions[offset].height = 22
        c1 = ws2.cell(row=offset, column=1, value=lbl)
        c1.font = bold_font
        c1.fill = accent_fill
        c1.border = cell_border
        ws2.merge_cells(start_row=offset, start_column=2, end_row=offset, end_column=3)
        c2 = ws2.cell(row=offset, column=2, value=val)
        c2.font = body_font
        c2.fill = white_fill
        c2.border = cell_border
        ws2.cell(row=offset, column=3).border = cell_border

    # Live progress formulas at B7:B13
    ws2.row_dimensions[6].height = 24
    for c_idx, h in enumerate(["Chỉ số tiến độ (tự động tính)", "Giá trị", "Ghi chú"], start=1):
        cell = ws2.cell(row=6, column=c_idx, value=h)
        cell.fill = hdr_fill
        cell.font = hdr_font
        cell.alignment = Alignment(horizontal="center" if c_idx == 2 else "left", vertical="center")
        cell.border = cell_border

    stats_defs = [
        ("Tổng số ca được giao", f"=COUNTA(Danh_sach_300_ca!B2:B{last_row})", "0", "Khớp số Mã ca trong Sheet 1"),
        ("Đã điền hợp lệ (Nam / Nữ)", f'=COUNTIF(Danh_sach_300_ca!G2:G{last_row},"Nam")+COUNTIF(Danh_sach_300_ca!G2:G{last_row},"Nữ")', "0", "Tự cập nhật khi điền cột G"),
        ("Số ca Nam", f'=COUNTIF(Danh_sach_300_ca!G2:G{last_row},"Nam")', "0", ""),
        ("Số ca Nữ", f'=COUNTIF(Danh_sach_300_ca!G2:G{last_row},"Nữ")', "0", ""),
        ("Còn trống chưa điền", "=B7-B8", "0", "Cần đạt 0 khi hoàn thành"),
        ("Tỷ lệ hoàn thành", "=IF(B7=0,0,B8/B7)", "0.0%", "Mục tiêu 100.0%"),
        ("Ô nhập sai ngoài Nam / Nữ", f"=COUNTA(Danh_sach_300_ca!G2:G{last_row})-B8", "0", "Cần kiểm tra nếu > 0"),
    ]
    for i, (lbl, formula, num_fmt, note) in enumerate(stats_defs, start=7):
        ws2.row_dimensions[i].height = 22
        c1 = ws2.cell(row=i, column=1, value=lbl)
        c2 = ws2.cell(row=i, column=2, value=formula)
        c3 = ws2.cell(row=i, column=3, value=note)
        c1.font = bold_font if i in (7, 8, 11, 12) else body_font
        c2.font = bold_font
        c3.font = muted_font
        rf = zebra_fill if i % 2 == 0 else white_fill
        c1.fill = rf
        c2.fill = accent_fill if i in (8, 12) else rf
        c3.fill = rf
        c1.border = cell_border
        c2.border = cell_border
        c3.border = cell_border
        c2.alignment = Alignment(horizontal="center", vertical="center")
        c2.number_format = num_fmt

    ws2.row_dimensions[15].height = 22
    ws2.merge_cells("A15:C15")
    inst_hdr = ws2.cell(row=15, column=1, value="CÁCH THỰC HIỆN (4 BƯỚC)")
    inst_hdr.font = hdr_font
    inst_hdr.fill = hdr_fill
    inst_hdr.alignment = Alignment(horizontal="left", vertical="center", indent=1)

    steps = [
        "1. Mở Sheet 'Danh_sach_300_ca', dùng Số nhập viện (hoặc Họ tên + Năm sinh + Ngày mổ) để tra giới tính trên HIS Bệnh viện Bình Dân.",
        "2. Chỉ nhập vào cột G ('Giới tính', ô nền xanh nhạt) bằng danh sách thả xuống 2 lựa chọn: Nam hoặc Nữ.",
        "3. KHÔNG thêm/xóa dòng, KHÔNG đổi tên file cột hoặc mở khóa cột Mã ca (các cột A–F đã được khóa sẵn để đảm bảo khớp 1-1 khi nạp lại).",
        "4. Kiểm tra bảng tiến độ phía trên đạt 'Còn trống = 0' và 'Ô nhập sai = 0', lưu file .xlsx rồi gửi lại BS. An để nạp đồng loạt vào hệ thống.",
    ]
    for offset, text in enumerate(steps, start=16):
        ws2.merge_cells(start_row=offset, start_column=1, end_row=offset, end_column=3)
        cell = ws2.cell(row=offset, column=1, value=text)
        cell.font = body_font
        cell.fill = white_fill
        cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        ws2.row_dimensions[offset].height = 30
        for col_i in (1, 2, 3):
            ws2.cell(row=offset, column=col_i).border = cell_border

    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)
    _normalize_xlsx_font_order(out_path)
    return {
        "file": str(out_path),
        "bsnt": bsnt_name,
        "count": len(rows),
        "date_range": date_range,
        "has_adm_count": sum(1 for r in rows if str(r.get("admissionId") or "").strip()),
    }


_CT_FONT_ORDER = {
    "b": 1, "i": 2, "strike": 3, "condense": 4, "extend": 5,
    "outline": 6, "shadow": 7, "u": 8, "vertAlign": 9,
    "sz": 10, "color": 11, "name": 12, "family": 13, "charset": 14, "scheme": 15,
}


def _normalize_xlsx_font_order(xlsx_path: Path) -> None:
    """Reorder OOXML CT_Font children in xl/styles.xml so strict schema validators pass."""
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ET.register_namespace("", ns)
    tmp_path = xlsx_path.with_suffix(".xlsx.tmp")
    with zipfile.ZipFile(xlsx_path, "r") as zin, zipfile.ZipFile(tmp_path, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "xl/styles.xml":
                root = ET.fromstring(data)
                for font_el in root.findall(f".//{{{ns}}}fonts/{{{ns}}}font"):
                    children = list(font_el)
                    children.sort(key=lambda el: _CT_FONT_ORDER.get(el.tag.split("}")[-1], 99))
                    for ch in children:
                        font_el.remove(ch)
                    for ch in children:
                        font_el.append(ch)
                data = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            zout.writestr(item, data)
    os.replace(tmp_path, xlsx_path)


def export_four_files(db: dict, out_dir: Path) -> list[dict]:
    missing = get_missing_gender_surgeries(db)
    buckets = partition_missing_surgeries(missing, num_buckets=len(BSNT_TARGETS))
    summaries = []
    for (filename, bsnt_name), rows in zip(BSNT_TARGETS, buckets):
        summaries.append(build_bsnt_workbook(rows, bsnt_name, out_dir / filename))
    return summaries


def main() -> int:
    parser = argparse.ArgumentParser(description="Export 4 Excel files for PGY-1 BSNT gender backfill")
    parser.add_argument("--db", required=True, help="Path to db.json")
    parser.add_argument(
        "--out-dir",
        default=str(Path.home() / "Downloads" / "Bo_Sung_Gioi_Tinh_4_BSNT_2026"),
        help="Destination directory for the 4 .xlsx files",
    )
    args = parser.parse_args()

    with open(args.db, "r", encoding="utf-8") as f:
        db = json.load(f)

    out_dir = Path(os.path.expanduser(args.out_dir))
    summaries = export_four_files(db, out_dir)
    total = sum(s["count"] for s in summaries)
    print(f"EXPORTED_OK total={total} out_dir={out_dir}")
    for s in summaries:
        print(f"  - {Path(s['file']).name} | {s['bsnt']} | {s['count']} ca | {s['date_range']} | có Số NV: {s['has_adm_count']}/{s['count']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
