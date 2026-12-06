#!/usr/bin/env python3
"""
Automated Generator for Disease Model 2026 Pack (Zero-PHI):
1. MO_HINH_BENH_TAT_KHOA_PTDTT_NAM_2026.docx (+ PDF via Word Container Bridge)
2. SO_LIEU_MO_HINH_BENH_TAT_KHOA_PTDTT_NAM_2026.xlsx (6 sheets with live Excel formulas)
3. SLIDE_MO_HINH_BENH_TAT_KHOA_PTDTT_NAM_2026.pptx (11 slides 16:9, Slides 1/2/11 #0C1022)

Supports --cutoff auto (11 months until Dec 31, automatically full 12 months once complete).
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

import openpyxl
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Inches, Pt, RGBColor

from pptx import Presentation
from pptx.dml.color import RGBColor as PptxRGB
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches as PptxInches, Pt as PptxPt

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT_DIR / "scripts"))

import disease_model_engine as dme  # noqa: E402

DEFAULT_OUT_DIR = Path(
    "/Users/khuonganvu/Library/CloudStorage/GoogleDrive-vukhuongan@gmail.com/"
    "Drive của tôi/AN/01. CÔNG VIỆC/KHOA PTDTT/02. CHUYÊN MÔN/Mô hình bệnh tật/2026"
)

METHODOLOGY_NOTE_D21 = (
    "Mô hình bệnh tật được xây dựng từ chẩn đoán trước mổ trên Lịch mổ tuần, phân nhóm theo ICD-10 "
    "(QĐ 4469/QĐ-BYT) bằng quy tắc tự động; chưa đối chiếu kết quả giải phẫu bệnh và mã ICD ra viện trên HIS. "
    "Nhóm 'Nghi ác – chưa GPB' là phân loại tạm."
)

BLACK = RGBColor(0x00, 0x00, 0x00)
_TBLPR_ORDER = [
    "tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize", "tblStyleColBandSize",
    "tblW", "jc", "tblCellSpacing", "tblInd", "tblBorders", "shd", "tblLayout", "tblCellMar", "tblLook",
]
_TCPR_ORDER = [
    "cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd", "noWrap", "tcMar",
    "textDirection", "tcFitText", "vAlign", "hideMark",
]


def _sort_xml_children(parent, order: list[str]) -> None:
    rank = {tag: idx for idx, tag in enumerate(order)}
    children = list(parent)
    children.sort(key=lambda el: rank.get(el.tag.split("}")[-1], len(order)))
    for el in children:
        parent.remove(el)
    for el in children:
        parent.append(el)


def _fmt_int(val: Any) -> str:
    if val is None or val == "":
        return "—"
    return f"{int(round(val)):,}".replace(",", ".")


def _fmt_pct(val: Any) -> str:
    if val is None or val == "":
        return "—"
    return f"{float(val):.1f}%".replace(".", ",")


def _fmt_num(val: Any) -> str:
    if val is None or val == "":
        return "—"
    return f"{float(val):.1f}".replace(".", ",")


def _render_charts(summary_pack: dict[str, Any], chart_dir: Path) -> dict[str, Path]:
    plt.rcParams["font.sans-serif"] = ["Arial", "DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False

    cur = summary_pack["current"]
    top12 = cur["topConditions"][:12]
    top_rev = list(reversed(top12))
    labels_top = [f"{c['label'][:42]} ({c['icdCode']})" for c in top_rev]
    vals_top = [c["count"] for c in top_rev]
    pcts_top = [c["pct"] for c in top_rev]

    by_month = cur["byMonth"]
    m_labels = [m["monthLabel"].split("/")[0] for m in by_month]
    m_mal = [m["malignant"] for m in by_month]
    m_sus = [m.get("suspected", 0) for m in by_month]
    m_ben = [m["benign"] + m["other"] for m in by_month]
    m_ben_sus = [b + u for b, u in zip(m_ben, m_sus)]
    m_mis_pct = [m["misPct"] for m in by_month]

    by_age = [a for a in cur["byAgeGroup"] if a["key"] != "unknown"]
    a_labels = [a["label"].replace(" tuổi", "").replace("Từ ", "≥").replace(" trở lên", "").replace("Dưới ", "<") for a in by_age]
    a_mal = [a["malignant"] for a in by_age]
    a_sus = [a.get("suspected", 0) for a in by_age]
    a_ben = [a["benign"] + a["other"] for a in by_age]
    a_ben_sus = [b + u for b, u in zip(a_ben, a_sus)]

    top_icd_mis = [g for g in cur["byIcdGroup"] if g["key"] != "OTHER"][:8]
    icd_rev = list(reversed(top_icd_mis))
    icd_lbl = [g["shortLabel"] for g in icd_rev]
    icd_mis = [g["misPct"] for g in icd_rev]

    paths: dict[str, Path] = {}

    for mode in ("bw", "color"):
        mal_c = "#1A1A1A" if mode == "bw" else "#DC2626"
        unc_c = "#595959" if mode == "bw" else "#D97706"
        ben_c = "#8C8C8C" if mode == "bw" else "#1E3A8A"
        oth_c = "#BDBDBD" if mode == "bw" else "#64748B"
        line_c = "#000000" if mode == "bw" else "#059669"

        # Chart 1: Top 12 conditions
        fig, ax = plt.subplots(figsize=(8.6, 5.0), dpi=300)
        colors_top = [mal_c if c["malignancy"] == "malignant" else (unc_c if c["malignancy"] == "suspected" else (ben_c if c["malignancy"] == "benign" else oth_c)) for c in top_rev]
        bars = ax.barh(labels_top, vals_top, color=colors_top, edgecolor="#000000" if mode == "bw" else "none", linewidth=0.5)
        ax.set_xlim(0, max(vals_top) * 1.24 if vals_top else 10)
        ax.set_xlabel("Số ca phẫu thuật", fontsize=10, fontweight="bold")
        fig.suptitle("Top 12 Mặt Bệnh Phẫu Thuật Năm 2026 (3 Lớp: Ác tính / Nghi ác / Lành tính)", fontsize=11.5, fontweight="bold", x=0.52, y=0.98)
        ax.grid(axis="x", linestyle="--", alpha=0.35)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        for bar, v, p in zip(bars, vals_top, pcts_top):
            ax.text(v + max(vals_top) * 0.018, bar.get_y() + bar.get_height() / 2, f"{v} ca ({p:.1f}%)", va="center", fontsize=8.5, fontweight="bold")
        from matplotlib.patches import Patch
        legend_handles = [Patch(facecolor=mal_c, label="Ác tính xác định"), Patch(facecolor=ben_c, label="Lành tính")]
        if any(c["malignancy"] == "suspected" for c in top_rev):
            legend_handles.insert(1, Patch(facecolor=unc_c, label="Nghi ác – chưa GPB (D37–D48)"))
        ax.legend(handles=legend_handles, loc="lower right", frameon=True, fontsize=8.5)
        plt.tight_layout(rect=[0, 0, 1, 0.94])
        p1 = chart_dir / f"chart1_top_conditions_{mode}.png"
        fig.savefig(p1, dpi=300, bbox_inches="tight", pad_inches=0.1)
        plt.close(fig)
        paths[f"top_{mode}"] = p1

        # Chart 2: Monthly trend + MIS %
        fig, ax1 = plt.subplots(figsize=(8.6, 4.4), dpi=300)
        x = list(range(len(m_labels)))
        ax1.bar(x, m_ben, label="Lành tính / Khác", color=ben_c, edgecolor="#000000" if mode == "bw" else "none", linewidth=0.4)
        if any(m_sus):
            ax1.bar(x, m_sus, bottom=m_ben, label="Nghi ác – chưa GPB (D37–D48)", color=unc_c, edgecolor="#000000" if mode == "bw" else "none", linewidth=0.4)
        ax1.bar(x, m_mal, bottom=m_ben_sus, label="Ác tính xác định", color=mal_c, edgecolor="#000000" if mode == "bw" else "none", linewidth=0.4)
        ax1.set_xticks(x)
        ax1.set_xticklabels(m_labels, fontsize=9.5, fontweight="bold")
        ax1.set_ylabel("Số ca phẫu thuật", fontsize=10, fontweight="bold")
        ax1.set_ylim(0, max([bu + m for bu, m in zip(m_ben_sus, m_mal)], default=10) * 1.24)
        ax1.grid(axis="y", linestyle="--", alpha=0.3)
        ax1.spines["top"].set_visible(False)
        for i, (bu, m) in enumerate(zip(m_ben_sus, m_mal)):
            ax1.text(i, bu + m + 4, str(bu + m), ha="center", va="bottom", fontsize=8, fontweight="bold")

        ax2 = ax1.twinx()
        ax2.plot(x, m_mis_pct, color=line_c, marker="o", linewidth=2.0, linestyle="--" if mode == "bw" else "-", label="Tỷ lệ MIS (%)")
        ax2.set_ylabel("Tỷ lệ xâm lấn tối thiểu MIS (%)", fontsize=9.5, fontweight="bold")
        ax2.set_ylim(0, 80)
        ax2.spines["top"].set_visible(False)

        h1, l1 = ax1.get_legend_handles_labels()
        h2, l2 = ax2.get_legend_handles_labels()
        ax1.legend(h1 + h2, l1 + l2, loc="upper left", ncol=4 if any(m_sus) else 3, frameon=True, fontsize=7.6)
        plt.title("Diễn Biến Ca Phẫu Thuật & Tỷ Lệ Xâm Lấn Tối Thiểu Theo Tháng (2026)", fontsize=11, fontweight="bold", pad=10)
        plt.tight_layout()
        p2 = chart_dir / f"chart2_monthly_{mode}.png"
        fig.savefig(p2, dpi=300, bbox_inches="tight", pad_inches=0.1)
        plt.close(fig)
        paths[f"month_{mode}"] = p2

        # Chart 3: Age distribution & MIS by top 8 ICD-10
        fig, (ax_l, ax_r) = plt.subplots(1, 2, figsize=(9.4, 4.3), dpi=300)
        xa = list(range(len(a_labels)))
        ax_l.bar(xa, a_ben, label="Lành tính", color=ben_c)
        if any(a_sus):
            ax_l.bar(xa, a_sus, bottom=a_ben, label="Nghi ác – chưa GPB (D37–D48)", color=unc_c)
        ax_l.bar(xa, a_mal, bottom=a_ben_sus, label="Ác tính xác định", color=mal_c)
        ax_l.set_xticks(xa)
        ax_l.set_xticklabels(a_labels, fontsize=8.5, fontweight="bold")
        ax_l.set_title("Phân Bố Theo Nhóm Tuổi", fontsize=10.5, fontweight="bold")
        ax_l.set_ylabel("Số ca phẫu thuật", fontsize=9)
        ax_l.grid(axis="y", linestyle="--", alpha=0.3)
        ax_l.spines["top"].set_visible(False)
        ax_l.spines["right"].set_visible(False)
        for i, (bu, m) in enumerate(zip(a_ben_sus, a_mal)):
            ax_l.text(i, bu + m + 5, str(bu + m), ha="center", va="bottom", fontsize=8, fontweight="bold")
        ax_l.legend(loc="upper left", fontsize=7.5)

        bars_mis = ax_r.barh(icd_lbl, icd_mis, color=[mal_c if g["malignancy"] == "malignant" else (unc_c if g["malignancy"] == "suspected" else ben_c) for g in icd_rev])
        ax_r.set_xlim(0, 115)
        ax_r.set_title("Tỷ Lệ MIS (%) Theo Nhóm ICD-10", fontsize=10.0, fontweight="bold")
        ax_r.set_xlabel("Tỷ lệ MIS (%)", fontsize=9)
        ax_r.grid(axis="x", linestyle="--", alpha=0.3)
        ax_r.spines["top"].set_visible(False)
        ax_r.spines["right"].set_visible(False)
        for bar, v in zip(bars_mis, icd_mis):
            ax_r.text(v + 2, bar.get_y() + bar.get_height() / 2, f"{v:.1f}%", va="center", fontsize=8, fontweight="bold")
        plt.tight_layout()
        p3 = chart_dir / f"chart3_age_mis_{mode}.png"
        fig.savefig(p3, dpi=300, bbox_inches="tight", pad_inches=0.1)
        plt.close(fig)
        paths[f"age_mis_{mode}"] = p3

    return paths


# ===== DOCX HELPERS (NĐ 30 TRẮNG ĐEN + OOXML SCHEMA ORDER) =====
def _set_run_font(run, size_pt: float, *, bold: bool = False, italic: bool = False) -> None:
    run.font.name = "Times New Roman"
    rPr = run._r.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        rFonts.set(qn(attr), "Times New Roman")
    run.font.size = Pt(size_pt)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = BLACK


def _set_cell_width(cell, width_dxa: int) -> None:
    cell.width = width_dxa
    tcPr = cell._tc.get_or_add_tcPr()
    for w in tcPr.xpath("w:tcW"):
        tcPr.remove(w)
    tcPr.append(parse_xml(f'<w:tcW {nsdecls("w")} w:w="{width_dxa}" w:type="dxa"/>'))
    _sort_xml_children(tcPr, _TCPR_ORDER)


def _finalize_table_widths(table, col_widths: list[int], total_width_dxa: int = 9360) -> None:
    tblPr = table._tbl.tblPr
    for el_name in ("w:tblW", "w:tblLayout"):
        for el in tblPr.xpath(el_name):
            tblPr.remove(el)
    tblPr.append(parse_xml(f'<w:tblW {nsdecls("w")} w:w="{total_width_dxa}" w:type="dxa"/>'))
    tblPr.append(parse_xml(f'<w:tblLayout {nsdecls("w")} w:type="fixed"/>'))
    _sort_xml_children(tblPr, _TBLPR_ORDER)
    for row in table.rows:
        unique_tcs = []
        for cell in row.cells:
            if cell._tc not in unique_tcs:
                unique_tcs.append(cell._tc)
        if len(unique_tcs) == 1 and len(col_widths) > 1:
            _set_cell_width(row.cells[0], total_width_dxa)
        elif len(row.cells) == len(col_widths):
            for idx, w in enumerate(col_widths):
                _set_cell_width(row.cells[idx], w)


def _lock_row_split_and_header(table, *, has_header: bool = True) -> None:
    for idx, row in enumerate(table.rows):
        trPr = row._tr.get_or_add_trPr()
        if not trPr.xpath("w:cantSplit"):
            trPr.append(parse_xml(f'<w:cantSplit {nsdecls("w")}/>'))
        if has_header and idx == 0 and len(table.rows) >= 2:
            if not trPr.xpath("w:tblHeader"):
                trPr.append(parse_xml(f'<w:tblHeader {nsdecls("w")}/>'))
            for cell in row.cells:
                for p in cell.paragraphs:
                    p.paragraph_format.keep_with_next = True


def _set_cell_shading(cell, fill_hex: str) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    for shd in tcPr.xpath("w:shd"):
        tcPr.remove(shd)
    tcPr.append(parse_xml(f'<w:shd {nsdecls("w")} w:val="clear" w:color="auto" w:fill="{fill_hex}"/>'))
    _sort_xml_children(tcPr, _TCPR_ORDER)


def _set_cell_margins(cell, top: int = 55, bottom: int = 55, left: int = 75, right: int = 75) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    for m in tcPr.xpath("w:tcMar"):
        tcPr.remove(m)
    tcPr.append(
        parse_xml(
            f'<w:tcMar {nsdecls("w")}>'
            f'<w:top w:w="{top}" w:type="dxa"/><w:left w:w="{left}" w:type="dxa"/>'
            f'<w:bottom w:w="{bottom}" w:type="dxa"/><w:right w:w="{right}" w:type="dxa"/>'
            f"</w:tcMar>"
        )
    )
    _sort_xml_children(tcPr, _TCPR_ORDER)


def _set_table_borders(table, *, visible: bool = True) -> None:
    tblPr = table._tbl.tblPr
    for el in tblPr.xpath("w:tblBorders"):
        tblPr.remove(el)
    if visible:
        xml = (
            f'<w:tblBorders {nsdecls("w")}>'
            f'<w:top w:val="single" w:sz="6" w:space="0" w:color="000000"/>'
            f'<w:left w:val="single" w:sz="6" w:space="0" w:color="000000"/>'
            f'<w:bottom w:val="single" w:sz="6" w:space="0" w:color="000000"/>'
            f'<w:right w:val="single" w:sz="6" w:space="0" w:color="000000"/>'
            f'<w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/>'
            f'<w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/>'
            f"</w:tblBorders>"
        )
    else:
        xml = (
            f'<w:tblBorders {nsdecls("w")}>'
            f'<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            f'<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            f'<w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            f'<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            f'<w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            f'<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            f"</w:tblBorders>"
        )
    tblPr.append(parse_xml(xml))
    _sort_xml_children(tblPr, _TBLPR_ORDER)


def _add_page_footer(section) -> None:
    section.different_first_page_header_footer = True
    p = section.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    for kind, val in (("begin", None), ("instr", " PAGE "), ("sep", None), ("text", "2"), ("end", None)):
        r = p.add_run(val if kind == "text" else "")
        _set_run_font(r, 10.0)
        if kind == "begin":
            r._r.append(parse_xml(f'<w:fldChar {nsdecls("w")} w:fldCharType="begin"/>'))
        elif kind == "instr":
            r._r.append(parse_xml(f'<w:instrText {nsdecls("w")} xml:space="preserve"> PAGE </w:instrText>'))
        elif kind == "sep":
            r._r.append(parse_xml(f'<w:fldChar {nsdecls("w")} w:fldCharType="separate"/>'))
        elif kind == "end":
            r._r.append(parse_xml(f'<w:fldChar {nsdecls("w")} w:fldCharType="end"/>'))


def _add_para(container, text: str = "", *, size: float = 14.0, bold: bool = False, italic: bool = False,
              align=WD_ALIGN_PARAGRAPH.JUSTIFY, space_before: float = 0.0, space_after: float = 4.5,
              line_spacing: float = 1.15, first_line_cm: float = 0.0, keep_with_next: bool = False):
    p = container.add_paragraph()
    p.alignment = align
    pf = p.paragraph_format
    pf.space_before = Pt(space_before)
    pf.space_after = Pt(space_after)
    pf.line_spacing = line_spacing
    if first_line_cm:
        pf.first_line_indent = Cm(first_line_cm)
    if keep_with_next:
        pf.keep_with_next = True
    if text:
        r = p.add_run(text)
        _set_run_font(r, size, bold=bold, italic=italic)
    return p


def _add_rich_para(container, segments: list[tuple[str, bool, bool]], *, size: float = 14.0,
                   align=WD_ALIGN_PARAGRAPH.JUSTIFY, space_before: float = 0.0, space_after: float = 4.5,
                   first_line_cm: float = 0.0, keep_with_next: bool = False):
    p = _add_para(container, "", size=size, align=align, space_before=space_before, space_after=space_after,
                  first_line_cm=first_line_cm, keep_with_next=keep_with_next)
    for txt, b, it in segments:
        r = p.add_run(txt)
        _set_run_font(r, size, bold=b, italic=it)
    return p


def _fill_cell(cell, lines: list[tuple[str, bool, bool]], *, size: float = 11.0,
               align=WD_ALIGN_PARAGRAPH.LEFT, keep_with_next: bool = False) -> None:
    for idx, (txt, b, it) in enumerate(lines):
        p = cell.paragraphs[0] if idx == 0 else cell.add_paragraph()
        p.alignment = align
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(1.5 if idx < len(lines) - 1 else 0)
        p.paragraph_format.line_spacing = 1.08
        if keep_with_next:
            p.paragraph_format.keep_with_next = True
        r = p.add_run(txt)
        _set_run_font(r, size, bold=b, italic=it)


def _add_data_table(doc: Document, headers: list[str], rows: list[tuple[list[str], bool]],
                    col_widths: list[int], col_aligns: list[Any]) -> None:
    tbl = doc.add_table(rows=1 + len(rows), cols=len(headers))
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(tbl, visible=True)

    for c_idx, h in enumerate(headers):
        cell = tbl.rows[0].cells[c_idx]
        _set_cell_shading(cell, "EAEAEA")
        _set_cell_margins(cell, top=65, bottom=65, left=60, right=60)
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        _fill_cell(cell, [(ln, True, False) for ln in h.split("\n")], size=11.0, align=WD_ALIGN_PARAGRAPH.CENTER, keep_with_next=True)

    for r_idx, (vals, is_hl) in enumerate(rows, start=1):
        row = tbl.rows[r_idx]
        for c_idx, val in enumerate(vals):
            cell = row.cells[c_idx]
            if is_hl:
                _set_cell_shading(cell, "F2F2F2")
            _set_cell_margins(cell, top=50, bottom=50, left=65, right=65)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            _fill_cell(cell, [(ln, is_hl, False) for ln in str(val).split("\n")], size=11.0, align=col_aligns[c_idx])

    _finalize_table_widths(tbl, col_widths, 9360)
    _lock_row_split_and_header(tbl, has_header=True)


def _generate_docx_and_pdf(summary_pack: dict[str, Any], charts: dict[str, Path], out_dir: Path) -> tuple[Path, Path]:
    docx_path = out_dir / "MO_HINH_BENH_TAT_KHOA_PTDTT_NAM_2026.docx"
    pdf_path = out_dir / "MO_HINH_BENH_TAT_KHOA_PTDTT_NAM_2026.pdf"
    ci = summary_pack["cutoffInfo"]
    cur = summary_pack["current"]
    prev = summary_pack["previous"]
    months_str = "trọn năm 2026 (01/01/2026 - 31/12/2026)" if ci["isFullYear"] else f"{ci['completedMonths']} tháng năm 2026 (01/01/2026 - {ci['cutoffDate'][8:10]}/{ci['cutoffDate'][5:7]}/{ci['year']})"
    subtitle_line = f"(Số liệu thực tế {months_str} trên hệ thống quản trị dữ liệu phẫu thuật Khoa)"

    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Inches(8.27)
    sec.page_height = Inches(11.69)
    sec.left_margin = Inches(1.18)
    sec.right_margin = Inches(0.59)
    sec.top_margin = Inches(0.79)
    sec.bottom_margin = Inches(0.79)
    _add_page_footer(sec)

    # NĐ 30 Header Block
    htbl = doc.add_table(rows=2, cols=2)
    htbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(htbl, visible=False)
    for row in htbl.rows:
        for cell in row.cells:
            _set_cell_margins(cell, top=0, bottom=0, left=0, right=0)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.TOP

    for i, (txt, sz, bld) in enumerate([
        ("SỞ Y TẾ THÀNH PHỐ HỒ CHÍ MINH", 10.5, False),
        ("BỆNH VIỆN BÌNH DÂN", 11.0, True),
        ("KHOA PT ĐẠI TRỰC TRÀNG", 11.0, True),
        ("───────────────", 7.5, True),
    ]):
        p = htbl.rows[0].cells[0].paragraphs[0] if i == 0 else htbl.rows[0].cells[0].add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(1 if i < 3 else 4)
        p.paragraph_format.line_spacing = 1.05
        _set_run_font(p.add_run(txt), sz, bold=bld)

    for i, (txt, sz, bld) in enumerate([
        ("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM", 11.5, True),
        ("Độc lập - Tự do - Hạnh phúc", 13.0, True),
        ("───────────────────────", 7.5, True),
    ]):
        p = htbl.rows[0].cells[1].paragraphs[0] if i == 0 else htbl.rows[0].cells[1].add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(1 if i < 2 else 4)
        p.paragraph_format.line_spacing = 1.05
        _set_run_font(p.add_run(txt), sz, bold=bld)

    p10 = htbl.rows[1].cells[0].paragraphs[0]
    p10.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _set_run_font(p10.add_run("Số:        /BC-PTĐTT"), 12.0)

    from datetime import datetime
    now_d = datetime.now(dme.VN_TZ)
    p11 = htbl.rows[1].cells[1].paragraphs[0]
    p11.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _set_run_font(p11.add_run(f"Thành phố Hồ Chí Minh, ngày {now_d.day:02d} tháng {now_d.month:02d} năm\u00A0{now_d.year}"), 12.0, italic=True)
    _finalize_table_widths(htbl, [3700, 5660], 9360)
    _lock_row_split_and_header(htbl, has_header=False)

    # Title block
    _add_para(doc, "BÁO CÁO CHUYÊN ĐỀ", size=15.0, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=12.0, space_after=2.0, keep_with_next=True)
    _add_para(doc, "MÔ HÌNH BỆNH TẬT PHẪU THUẬT KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG NĂM 2026", size=14.0, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=3.0, keep_with_next=True)
    _add_para(doc, subtitle_line, size=12.0, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6.0, keep_with_next=True)
    _add_rich_para(doc, [("Kính gửi: ", True, True), ("Ban Giám đốc Bệnh viện Bình Dân;", True, False)], size=14.0, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=1.0, keep_with_next=True)
    _add_para(doc, "TS. BSCKII. Nguyễn Phú Hữu, Trưởng khoa Phẫu thuật Đại trực tràng.", size=14.0, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=8.0)

    # I. Phương pháp
    _add_para(doc, "I. PHẠM VI DỮ LIỆU VÀ PHƯƠNG PHÁP PHÂN LOẠI HAI TẦNG", size=14.0, bold=True, align=WD_ALIGN_PARAGRAPH.LEFT, space_before=4.0, space_after=4.0, keep_with_next=True)
    proj_txt = f" (ước thực hiện cả năm đạt khoảng {_fmt_int(summary_pack['projectedFullYearTotal'])} ca)" if summary_pack.get("projectedFullYearTotal") else ""
    _add_para(
        doc,
        f"Báo cáo phân tích toàn bộ {_fmt_int(cur['total'])} ca phẫu thuật thực tế đã thực hiện trong {months_str}{proj_txt}, "
        f"loại trừ các ca giả lập và {summary_pack['scheduledFutureCount']} ca lịch dự kiến sau mốc chốt số liệu. "
        "Tất cả ca phẫu thuật được mã hóa đồng thời theo hai tầng chuẩn y khoa: Tầng 1 phân nhóm bệnh lý theo bảng phân loại quốc tế ICD-10 "
        "(tách rạch ròi nhóm bệnh lý Ác tính xác định, Nghi ác – chưa GPB (D37–D48 — phân loại tạm), Bệnh túi thừa đại tràng (K57) và Lành tính, đồng thời tách riêng nhóm đóng, mở hậu môn nhân tạo mã Z43/K91.4 có gắn cờ tiền sử ung thư đại trực tràng để tránh đếm trùng ca ung thư nguyên phát); "
        "Tầng 2 đối chiếu chéo với 6 Trục năng lực lâm sàng và đường tiếp cận phẫu thuật (Nội soi, Robot, Mổ mở, Tầng sinh môn).",
        first_line_cm=0.8,
    )
    _add_para(
        doc,
        METHODOLOGY_NOTE_D21,
        first_line_cm=0.8,
    )
    _add_para(
        doc,
        f"Về tính hoàn chỉnh dữ liệu nhân khẩu học: Tuổi người bệnh được ghi nhận trên {_fmt_int(cur['ageValidCount'])}/{_fmt_int(cur['total'])} ca ({_fmt_pct(cur['ageValidCount']*100/cur['total'])}); "
        f"riêng trường giới tính trên biểu mẫu hiện hữu chỉ ghi nhận {_fmt_int(cur['genderFilledCount'])}/{_fmt_int(cur['total'])} ca nên báo cáo không dựng biểu đồ cơ cấu giới tính nhằm bảo đảm tính chính xác tuyệt đối.",
        first_line_cm=0.8,
    )

    def _mal_label(m: str) -> str:
        if m == "malignant":
            return "Ác tính"
        if m == "suspected":
            return "Nghi ác\n(chưa GPB)"
        if m == "benign":
            return "Lành tính"
        return "Khác"

    # II. ICD-10
    _add_para(doc, "II. CƠ CẤU MÔ HÌNH BỆNH TẬT THEO NHÓM BỆNH ICD-10", size=14.0, bold=True, align=WD_ALIGN_PARAGRAPH.LEFT, space_before=6.0, space_after=4.0, keep_with_next=True)
    _add_para(
        doc,
        f"Hệ thống phân loại ICD-10 bao phủ {_fmt_int(cur['classifiedCount'])}/{_fmt_int(cur['total'])} ca ({_fmt_pct(cur['classifiedPct'])}). "
        f"Trong đó, nhóm bệnh lý Ác tính xác định (ung thư đường tiêu hóa) chiếm {_fmt_int(cur['malignantCount'])} ca ({_fmt_pct(cur['malignantPct'])}); "
        f"nhóm Nghi ác – chưa GPB (D37–D48) chiếm {_fmt_int(cur.get('suspectedCount', 0))} ca ({_fmt_pct(cur.get('suspectedPct', 0))}); "
        f"tỷ trọng ác tính nếu tính cả nghi ác: {_fmt_pct(cur.get('malignantInclSuspectedPct', 0))} ({_fmt_int(cur.get('malignantInclSuspectedCount', 0))}/{_fmt_int(cur['total'])} ca); "
        f"nhóm bệnh lý Lành tính chiếm {_fmt_int(cur['benignCount'])} ca ({_fmt_pct(cur['benignPct'])}), bao gồm {_fmt_int(cur['stomaCancerHistoryCount'])} ca đóng, tái lập lưu thông hoặc sửa hậu môn nhân tạo ở người bệnh có tiền sử phẫu thuật ung thư đại trực tràng.",
        first_line_cm=0.8,
    )
    _add_para(doc, "Bảng 1. Cơ cấu phẫu thuật theo nhóm bệnh lý ICD-10 năm 2026", size=12.0, bold=True, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=4.0, space_after=4.0, keep_with_next=True)

    t1_rows = []
    for idx, g in enumerate(cur["byIcdGroup"], start=1):
        mal_str = _mal_label(g["malignancy"])
        is_hl = g["malignancy"] == "malignant"
        t1_rows.append(([
            idx, g["icdCode"], g["label"], mal_str,
            _fmt_int(g["count"]), _fmt_pct(g["pct"]),
            _fmt_int(g["noisoi"]), _fmt_int(g["robot"]), _fmt_int(g["mo"]),
            _fmt_pct(g["misPct"]), _fmt_num(g["meanAge"]),
        ], is_hl))
    t1_rows.append(([
        "", "Tổng", "Toàn bộ các nhóm bệnh phân tích", "",
        _fmt_int(cur["total"]), "100,0%",
        _fmt_int(cur["byApproach"]["noisoi"]), _fmt_int(cur["byApproach"]["robot"]), _fmt_int(cur["byApproach"]["mo"]),
        _fmt_pct(cur["misPct"]), _fmt_num(cur["meanAge"]),
    ], True))
    _add_data_table(
        doc,
        ["TT", "ICD-10", "Nhóm bệnh lý", "Tính chất", "Tổng ca", "Tỷ trọng", "Nội soi", "Robot", "Mổ mở", "MIS", "Tuổi\nTB"],
        t1_rows,
        [440, 920, 1820, 960, 680, 820, 700, 700, 680, 840, 800],
        [WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.LEFT, WD_ALIGN_PARAGRAPH.CENTER,
         WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER,
         WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER],
    )
    _add_para(
        doc,
        "Ghi chú: Theo quy ước phân loại chuẩn hóa ngày 06/12/2026 (v2026.5, ICD-10 QĐ 4469/QĐ-BYT), mã Z43/K91.4 chỉ ghi nhận các ca chẩn đoán chính là HMNT hoặc phẫu thuật đóng, tái lập lưu thông, sửa HMNT không kèm cắt u nguyên phát; "
        "các ca cắt triệt căn u/nghi ác đường tiêu hóa (kèm hoặc không kèm mở HMNT bảo vệ) được xếp về nhóm C18, C19–C21 hoặc C15–C26; nhóm Bệnh túi thừa đại tràng (K57) được tách riêng khỏi tiêu hóa trên lành tính; "
        "nhóm D37–D48 (phân loại tạm, chưa có GPB) tập hợp u dưới niêm, u LST, u nghi ác/TD u chưa cắt triệt căn, nghi/TD GIST, TD carcinomatosis/lymphoma, u nhầy ruột thừa, u sau PM/gan/tụy chưa rõ bản chất (loại trừ polyp lành, u nang mạc treo không nghi ác, u mỡ). Các nhóm Ác tính được in nền xám nhạt để phân biệt.",
        size=12.0, italic=True, space_before=4.0, space_after=6.0,
    )

    # III. Top Conditions & Chart 1
    _add_para(doc, "III. CƠ CẤU MẶT BỆNH CHỦ ĐẠO VÀ NHÓM BỆNH ÁC TÍNH - LÀNH TÍNH", size=14.0, bold=True, align=WD_ALIGN_PARAGRAPH.LEFT, space_before=4.0, space_after=4.0, keep_with_next=True)
    _add_para(doc, "Hình 1. Biểu đồ Top 12 mặt bệnh phẫu thuật thường gặp nhất năm 2026", size=12.0, bold=True, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=3.0, keep_with_next=True)
    p_img1 = doc.add_paragraph()
    p_img1.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_img1.add_run().add_picture(str(charts["top_bw"]), width=Inches(6.2))
    _add_para(doc, "Bảng 2. Top 15 mặt bệnh phẫu thuật cụ thể năm 2026", size=12.0, bold=True, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=4.0, space_after=4.0, keep_with_next=True)

    t2_rows = []
    for idx, c in enumerate(cur["topConditions"][:15], start=1):
        t2_rows.append(([
            idx, c["label"], c["icdCode"],
            _mal_label(c["malignancy"]),
            _fmt_int(c["count"]), _fmt_pct(c["pct"]),
            _fmt_int(c["noisoi"]), _fmt_int(c["robot"]), _fmt_int(c["mo"]), _fmt_pct(c["misPct"]),
        ], c["malignancy"] == "malignant"))
    _add_data_table(
        doc,
        ["TT", "Mặt bệnh chuẩn hóa", "Mã ICD-10", "Tính chất", "Số ca", "Tỷ trọng", "Nội soi", "Robot", "Mổ mở", "MIS"],
        t2_rows,
        [420, 2470, 940, 960, 720, 780, 720, 720, 750, 880],
        [WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.LEFT, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER,
         WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER,
         WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER],
    )
    _add_para(
        doc,
        "Ghi chú: Năm mặt bệnh đứng đầu gồm Bệnh trĩ (K64), Rò hậu môn (K60.3-K61), Thoát vị bẹn (K40), Đóng hoặc mở hậu môn nhân tạo sau điều trị ung thư đại trực tràng (Z43/K91.4) và Ung thư trực tràng - đại tràng sigma chiếm tỷ trọng áp đảo trong tổng sản lượng phẫu thuật của Khoa.",
        size=12.0, italic=True, space_before=4.0, space_after=6.0,
    )

    # IV. Age & Monthly Trend + Chart 2 & 3
    _add_para(doc, "IV. PHÂN BỐ NHÂN KHẨU HỌC THEO TUỔI VÀ DIỄN BIẾN THEO THÁNG", size=14.0, bold=True, align=WD_ALIGN_PARAGRAPH.LEFT, space_before=4.0, space_after=4.0, keep_with_next=True)
    _add_para(
        doc,
        f"Tuổi trung vị của người bệnh phẫu thuật đạt {_fmt_num(cur['medianAge'])} tuổi (trung bình {_fmt_num(cur['meanAge'])} tuổi). "
        "Gánh nặng bệnh lý Ác tính tập trung rõ rệt từ nhóm 50 tuổi trở lên, đặc biệt ở nhóm 60-69 tuổi và 70-79 tuổi, trong khi nhóm dưới 40 tuổi chủ yếu là bệnh lý hậu môn lành tính (rò hậu môn, trĩ, condyloma, xoang tổ lông).",
        first_line_cm=0.8,
    )
    _add_para(doc, "Bảng 3. Phân bố cơ cấu Ác tính và Lành tính theo nhóm tuổi", size=12.0, bold=True, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=3.0, space_after=4.0, keep_with_next=True)
    t3_rows = []
    for ag in cur["byAgeGroup"]:
        if ag["key"] == "unknown":
            continue
        t3_rows.append(([
            ag["label"], _fmt_int(ag["total"]), _fmt_pct(ag["pct"]),
            _fmt_int(ag["malignant"]), _fmt_int(ag.get("suspected", 0)), _fmt_int(ag["benign"]), _fmt_pct(ag["malignantPct"]),
        ], False))
    _add_data_table(
        doc,
        ["Nhóm tuổi", "Tổng ca", "Tỷ trọng", "Ác tính (K)", "Nghi ác\n(D37–D48)", "Lành tính", "Tỷ lệ Ác tính\ntrong nhóm"],
        t3_rows,
        [2060, 1140, 1240, 1380, 1040, 1160, 1340],
        [WD_ALIGN_PARAGRAPH.LEFT, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER,
         WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER],
    )
    _add_para(doc, "Hình 2. Phân bố nhóm tuổi và tỷ lệ phẫu thuật xâm lấn tối thiểu theo ICD-10", size=12.0, bold=True, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=5.0, space_after=3.0, keep_with_next=True)
    p_img3 = doc.add_paragraph()
    p_img3.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_img3.add_run().add_picture(str(charts["age_mis_bw"]), width=Inches(6.35))

    _add_para(doc, "Hình 3. Diễn biến ca mổ Ác tính, Lành tính và tỷ lệ xâm lấn tối thiểu theo tháng", size=12.0, bold=True, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=4.0, space_after=3.0, keep_with_next=True)
    p_img2 = doc.add_paragraph()
    p_img2.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_img2.add_run().add_picture(str(charts["month_bw"]), width=Inches(6.2))

    # V. Cross 2-tier + 2025 Comparison
    _add_para(doc, "V. ĐỐI CHIẾU HAI TẦNG (ICD-10 × 6 TRỤC NĂNG LỰC) VÀ SO SÁNH NĂM 2025", size=14.0, bold=True, align=WD_ALIGN_PARAGRAPH.LEFT, space_before=6.0, space_after=4.0, keep_with_next=True)
    _add_para(
        doc,
        f"Tỷ lệ phẫu thuật xâm lấn tối thiểu (Nội soi và Robot) toàn Khoa trong kỳ đạt {_fmt_pct(cur['misPct'])} ({_fmt_int(cur['misCount'])}/{_fmt_int(cur['total'])} ca), "
        f"nhích nhẹ, tương đương mức ghi nhận trên phần mềm năm 2025 ({_fmt_int((prev or {}).get('total', 0))} ca từ 05/03/2025, MIS {_fmt_pct((prev or {}).get('misPct', 0))}). "
        "Lưu ý dữ liệu phần mềm năm 2025 ghi nhận 921 ca (từ thời điểm thành lập Khoa ngày 05/03/2025 chưa bao gồm đầy đủ một số ca sổ giấy đầu kỳ).",
        first_line_cm=0.8,
    )
    _add_para(doc, "Bảng 4. Ma trận đối chiếu Nhóm bệnh ICD-10 theo 6 Trục năng lực lâm sàng", size=12.0, bold=True, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=3.0, space_after=4.0, keep_with_next=True)
    t4_rows = []
    for g in cur["byIcdGroup"]:
        if g["count"] == 0:
            continue
        ax = g["axes"]
        t4_rows.append(([
            g["icdCode"], g["shortLabel"], _fmt_int(g["count"]),
            ax.get("colon", 0) or "—", ax.get("rectal", 0) or "—",
            ax.get("proctology", 0) or "—", ax.get("stoma", 0) or "—",
            ax.get("hernia_wall", 0) or "—", ax.get("upper_gi_combined", 0) or "—",
        ], g["malignancy"] == "malignant"))
    _add_data_table(
        doc,
        ["ICD-10", "Nhóm bệnh", "Tổng", "Đại tràng", "Trực tràng", "Hậu môn", "HMNT", "Thành bụng", "TH trên"],
        t4_rows,
        [980, 2600, 740, 820, 840, 820, 840, 880, 840],
        [WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.LEFT, WD_ALIGN_PARAGRAPH.CENTER,
         WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER,
         WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER, WD_ALIGN_PARAGRAPH.CENTER],
    )
    _add_para(
        doc,
        "Ghi chú: Bảng 4 cho thấy sự phân tách chặt chẽ giữa phẫu thuật triệt căn ung thư (Trục Đại tràng và Trục Trực tràng) với nhóm phẫu thuật phục hồi lưu thông đường tiêu hóa (Trục Hậu môn nhân tạo) dù người bệnh có cùng tiền sử bệnh lý ung thư.",
        size=12.0, italic=True, space_before=4.0, space_after=6.0,
    )

    # VI. Discussion & 2027 Recommendations
    _add_para(doc, "VI. BÀN LUẬN CHUYÊN MÔN VÀ KIẾN NGHỊ ĐỊNH HƯỚNG NĂM 2027", size=14.0, bold=True, align=WD_ALIGN_PARAGRAPH.LEFT, space_before=4.0, space_after=4.0, keep_with_next=True)
    recs = [
        ("1. Đẩy mạnh phẫu thuật Robot Hinotori và nạo hạch chậu bên cho nhóm ung thư đại trực tràng: ",
         "Nhóm ung thư đại trực tràng (C18 và C19-C21) chiếm tỷ trọng chủ lực trong các ca siêu phẫu và đạt tỷ lệ xâm lấn tối thiểu rất cao. Trong năm 2027, cần ưu tiên mở rộng công suất Robot Hinotori để rút ngắn thời gian chờ mổ và chuẩn hóa thường quy nạo hạch chậu bên kết hợp huỳnh quang ICG."),
        ("2. Tối ưu hóa quy trình chăm sóc nhóm Hậu môn nhân tạo (Z43/K91.4) và bệnh lý Hậu môn - Sàn chậu (K64, K60-K61): ",
         "Nhóm bệnh hậu môn lành tính và đóng mở hậu môn nhân tạo chiếm tỷ trọng rất lớn tổng sản lượng mổ. Việc duy trì Câu lạc bộ Hậu môn nhân tạo, mở rộng công nghệ Laser trong điều trị trĩ và rò hậu môn, cũng như nâng tỷ lệ phẫu thuật nội soi TAPP/TEP ở nhóm thoát vị bẹn (K40) sẽ trực tiếp nâng cao hiệu quả điều trị và doanh thu dịch vụ."),
        ("3. Chuẩn hóa dữ liệu đầu vào (Giới tính và Mã ICD-10) trên phần mềm Khoa: ",
         "Bổ sung trường nhập bắt buộc hoặc đồng bộ tự động giới tính người bệnh từ hệ thống bệnh án điện tử và gắn gợi ý mã ICD-10 ngay khi đăng ký lịch mổ tuần để phân tích mô hình bệnh tật năm 2027 đạt độ hoàn chỉnh 100%."),
    ]
    for lead, body in recs:
        _add_rich_para(doc, [(lead, True, False), (body, False, False)], first_line_cm=0.8)

    _add_para(doc, "Trên đây là Báo cáo chuyên đề Mô hình bệnh tật phẫu thuật năm 2026 của Khoa Phẫu thuật Đại trực tràng, kính trình Ban Giám đốc Bệnh viện và Trưởng khoa xem xét, chỉ đạo./.", first_line_cm=0.8, space_before=3.0, space_after=8.0, keep_with_next=True)

    # Signature block (Borderless)
    stbl = doc.add_table(rows=1, cols=2)
    stbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(stbl, visible=False)
    c0, c1 = stbl.rows[0].cells[0], stbl.rows[0].cells[1]
    _set_cell_margins(c0, top=60, bottom=20, left=40, right=40)
    _set_cell_margins(c1, top=60, bottom=20, left=40, right=40)
    _fill_cell(c0, [
        ("Nơi nhận:", True, True),
        ("- Ban Giám đốc Bệnh viện (để báo cáo);", False, False),
        ("- Trưởng khoa Phẫu thuật Đại trực tràng;", False, False),
        ("- Phòng Kế hoạch Tổng hợp, Phòng Quản lý chất lượng;", False, False),
        ("- Lưu: Khoa Phẫu thuật Đại trực tràng.", False, False),
    ], size=11.0, align=WD_ALIGN_PARAGRAPH.LEFT)
    for r in c0.paragraphs[0].runs:
        _set_run_font(r, 11.5, bold=True, italic=True)

    _fill_cell(c1, [
        ("NGƯỜI LẬP BÁO CÁO", True, False),
        ("PHÓ TRƯỞNG KHOA", True, False),
        ("", False, False),
        ("", False, False),
        ("", False, False),
        ("BSCKII. Vũ Khương An", True, False),
    ], size=13.0, align=WD_ALIGN_PARAGRAPH.CENTER)
    for r in c1.paragraphs[-1].runs:
        _set_run_font(r, 14.0, bold=True)

    _finalize_table_widths(stbl, [4500, 4860], 9360)
    _lock_row_split_and_header(stbl, has_header=False)

    doc.save(str(docx_path))

    bridge = Path.home() / "Projects" / "_agents" / "scripts" / "docx_to_pdf.py"
    subprocess.run(["python3", str(bridge), str(docx_path)], check=True)
    return docx_path, pdf_path


# ===== EXCEL WORKBOOK (6 SHEETS, LIVE FORMULAS, ZERO-PHI) =====
def _generate_excel(summary_pack: dict[str, Any], out_dir: Path) -> Path:
    xlsx_path = out_dir / "SO_LIEU_MO_HINH_BENH_TAT_KHOA_PTDTT_NAM_2026.xlsx"
    cur = summary_pack["current"]
    prev = summary_pack["previous"]
    ci = summary_pack["cutoffInfo"]

    wb = openpyxl.Workbook()
    thin = Side(border_style="thin", color="000000")
    border_all = Border(left=thin, right=thin, top=thin, bottom=thin)
    hdr_fill = PatternFill("solid", fgColor="1E3A8A")
    hdr_font = Font(name="Times New Roman", size=11, bold=True, color="FFFFFF")
    body_font = Font(name="Times New Roman", size=11, color="000000")
    bold_font = Font(name="Times New Roman", size=11, bold=True, color="000000")
    mal_fill = PatternFill("solid", fgColor="FEE2E2")
    unc_fill = PatternFill("solid", fgColor="FEF3C7")
    tot_fill = PatternFill("solid", fgColor="E2E8F0")

    def _style_sheet_table(ws, start_row: int, end_row: int, max_col: int, pct_cols: set[int] = set(), int_cols: set[int] = set()) -> None:
        for r in range(start_row, end_row + 1):
            for c in range(1, max_col + 1):
                cell = ws.cell(row=r, column=c)
                cell.border = border_all
                if r == start_row:
                    cell.fill = hdr_fill
                    cell.font = hdr_font
                    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
                else:
                    cell.font = bold_font if r == end_row else body_font
                    if r == end_row:
                        cell.fill = tot_fill
                    cell.alignment = Alignment(horizontal="left" if c in (2, 3) else "center", vertical="center")
                    if c in int_cols and isinstance(cell.value, (int, float)):
                        cell.number_format = "#,##0"
                    if c in pct_cols:
                        cell.number_format = "0.0%"

    # Sheet 1: Tong_Quan_2026_vs_2025
    ws1 = wb.active
    ws1.title = "Tong_Quan_2026_vs_2025"
    ws1["A1"] = "BÁO CÁO SỐ LIỆU MÔ HÌNH BỆNH TẬT PHẪU THUẬT — KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG"
    ws1["A1"].font = Font(name="Times New Roman", size=13, bold=True)
    ws1["A2"] = f"Kỳ dữ liệu: {ci['startDate']} đến {ci['cutoffDate']} ({ci['completedMonths']} tháng)"
    ws1.append([])
    ws1.append(["STT", "Chỉ tiêu tổng hợp", f"Năm {ci['year']} ({ci['completedMonths']} tháng)", f"Năm {summary_pack['previousYear']} (từ 05/03/2025)", "Ghi chú"])
    overview_rows = [
        (1, "Tổng số ca phẫu thuật thực tế", cur["total"], (prev or {}).get("total", 0), "Không tính ca giả lập và lịch tương lai"),
        (2, "Nhóm bệnh Ác tính xác định (Ung thư)", cur["malignantCount"], (prev or {}).get("malignantCount", 0), "C18, C19–C21, C15–C26, C45–C49, C78, C81–C85 (gồm ý định điều trị cắt triệt căn u/nghi ác)"),
        (3, "Nhóm Nghi ác – chưa GPB (D37–D48)", cur.get("suspectedCount", 0), (prev or {}).get("suspectedCount", 0), "Phân loại tạm, chưa có GPB (u dưới niêm, LST, nghi/TD GIST, TD carcinomatosis/lymphoma, u nhầy RT, u chưa cắt triệt căn)"),
        (4, "Tỷ trọng ác tính nếu tính cả nghi ác", "=IF(C5>0,(C6+C7)/C5,0)", "=IF(D5>0,(D6+D7)/D5,0)", f"Gồm {_fmt_int(cur.get('malignantInclSuspectedCount', 0))}/{_fmt_int(cur['total'])} ca ({_fmt_pct(cur.get('malignantInclSuspectedPct', 0))})"),
        (5, "Nhóm bệnh Lành tính", cur["benignCount"], (prev or {}).get("benignCount", 0), "Bao gồm đóng/sửa hậu môn nhân tạo Z43 / K91.4 và K57"),
        (6, "Đóng/mở/sửa HMNT tiền sử ung thư ĐTT", cur["stomaCancerHistoryCount"], (prev or {}).get("stomaCancerHistoryCount", 0), "Ghi nhận riêng, không đếm trùng K nguyên phát"),
        (7, "Chưa phân loại / Ngoài tiêu hóa", cur["otherCount"], (prev or {}).get("otherCount", 0), f"Độ phủ phân loại: {cur['classifiedPct']}%"),
        (8, "Phẫu thuật xâm lấn tối thiểu (Nội soi + Robot)", cur["misCount"], (prev or {}).get("misCount", 0), f"MIS 2026: {cur['misPct']}% vs 2025: {(prev or {}).get('misPct', 0)}%"),
        (9, "Phẫu thuật Robot", cur["byApproach"]["robot"], (prev or {}).get("byApproach", {}).get("robot", 0), "Hinotori & Da Vinci"),
        (10, "Ước thực hiện cả năm 2026 (nếu chưa đủ 12 tháng)", summary_pack.get("projectedFullYearTotal") or cur["total"], "", "Tự động bằng Tổng thực tế khi đủ 12 tháng"),
        (11, "Tuổi trung vị / Trung bình (năm)", f"{cur['medianAge']} / {cur['meanAge']}", f"{(prev or {}).get('medianAge', '—')} / {(prev or {}).get('meanAge', '—')}", f"Giới tính chỉ có {cur['genderFilledCount']}/{cur['total']} ca"),
    ]
    for r in overview_rows:
        ws1.append(list(r))
    _style_sheet_table(ws1, 4, 4 + len(overview_rows), 5, int_cols={3, 4})
    for c_idx in (3, 4):
        ws1.cell(row=8, column=c_idx).number_format = "0.0%"
    ws1.cell(row=4 + len(overview_rows), column=3).fill = PatternFill(fill_type=None)
    r_method = 4 + len(overview_rows) + 2
    ws1.merge_cells(start_row=r_method, start_column=1, end_row=r_method, end_column=5)
    ws1.cell(row=r_method, column=1, value=f"Phương pháp: {METHODOLOGY_NOTE_D21}")
    ws1.cell(row=r_method, column=1).font = Font(name="Times New Roman", size=11, italic=True, color="000000")
    ws1.cell(row=r_method, column=1).alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
    ws1.row_dimensions[r_method].height = 42
    for col, w in zip(range(1, 6), [6, 44, 24, 26, 52]):
        ws1.column_dimensions[get_column_letter(col)].width = w

    # Sheet 2: Mo_Hinh_ICD10
    ws2 = wb.create_sheet("Mo_Hinh_ICD10")
    ws2.append(["STT", "Mã ICD-10", "Nhóm bệnh lý", "Tính chất", "Tổng ca", "Tỷ trọng", "Nội soi", "Robot", "Mổ mở", "TSM/NSTH", "MIS (ca)", "Tỷ lệ MIS", "Tuổi TB"])
    first_r2 = 2
    last_data_r2 = first_r2 + len(cur["byIcdGroup"]) - 1
    tot_r2 = last_data_r2 + 1
    for idx, g in enumerate(cur["byIcdGroup"], start=1):
        rno = first_r2 + idx - 1
        mal_str = "Ác tính xác định" if g["malignancy"] == "malignant" else ("Nghi ác – chưa GPB" if g["malignancy"] == "suspected" else ("Lành tính" if g["malignancy"] == "benign" else "Khác"))
        ws2.append([
            idx, g["icdCode"], g["label"], mal_str,
            g["count"], f"=E{rno}/$E${tot_r2}",
            g["noisoi"], g["robot"], g["mo"], g["nsth"],
            f"=G{rno}+H{rno}", f"=IF(E{rno}>0,K{rno}/E{rno},0)", g["meanAge"] if g["meanAge"] is not None else "",
        ])
    ws2.append([
        "", "TỔNG", "Tổng cộng toàn khoa", "",
        f"=SUM(E{first_r2}:E{last_data_r2})", f"=SUM(F{first_r2}:F{last_data_r2})",
        f"=SUM(G{first_r2}:G{last_data_r2})", f"=SUM(H{first_r2}:H{last_data_r2})",
        f"=SUM(I{first_r2}:I{last_data_r2})", f"=SUM(J{first_r2}:J{last_data_r2})",
        f"=SUM(K{first_r2}:K{last_data_r2})", f"=IF(E{tot_r2}>0,K{tot_r2}/E{tot_r2},0)", cur["meanAge"],
    ])
    _style_sheet_table(ws2, 1, tot_r2, 13, pct_cols={6, 12}, int_cols={5, 7, 8, 9, 10, 11})
    for rno in range(first_r2, last_data_r2 + 1):
        val4 = ws2.cell(rno, 4).value
        if val4 == "Ác tính xác định":
            for c in range(1, 14):
                ws2.cell(rno, c).fill = mal_fill
        elif val4 == "Nghi ác – chưa GPB":
            for c in range(1, 14):
                ws2.cell(rno, c).fill = unc_fill
    for col, w in zip(range(1, 14), [5, 16, 44, 19, 10, 11, 10, 8, 9, 10, 10, 11, 9]):
        ws2.column_dimensions[get_column_letter(col)].width = w
    ws2.freeze_panes = "A2"

    chart = BarChart()
    chart.type = "bar"
    chart.style = 10
    chart.title = "Số ca phẫu thuật theo nhóm bệnh ICD-10"
    data_ref = Reference(ws2, min_col=5, min_row=1, max_row=last_data_r2)
    cats_ref = Reference(ws2, min_col=3, min_row=2, max_row=last_data_r2)
    chart.add_data(data_ref, titles_from_data=True)
    chart.set_categories(cats_ref)
    chart.height = 12
    chart.width = 20
    ws2.add_chart(chart, f"A{tot_r2 + 2}")

    # Sheet 3: Top_Mat_Benh
    ws3 = wb.create_sheet("Top_Mat_Benh")
    ws3.append(["STT", "Mặt bệnh chuẩn hóa", "Mã ICD-10", "Tính chất", "Số ca", "Tỷ trọng", "Nội soi", "Robot", "Mổ mở", "Tỷ lệ MIS", "Tuổi TB"])
    last_r3 = 1 + len(cur["topConditions"])
    tot_r3 = last_r3 + 1
    for idx, c in enumerate(cur["topConditions"], start=1):
        rno = 1 + idx
        mal_str = "Ác tính xác định" if c["malignancy"] == "malignant" else ("Nghi ác – chưa GPB" if c["malignancy"] == "suspected" else ("Lành tính" if c["malignancy"] == "benign" else "Khác"))
        ws3.append([
            idx, c["label"], c["icdCode"], mal_str,
            c["count"], f"=E{rno}/$E${tot_r3}", c["noisoi"], c["robot"], c["mo"],
            f"=IF(E{rno}>0,(G{rno}+H{rno})/E{rno},0)", c["meanAge"] if c["meanAge"] is not None else "",
        ])
    ws3.append(["", "TỔNG", "", "", f"=SUM(E2:E{last_r3})", f"=SUM(F2:F{last_r3})", f"=SUM(G2:G{last_r3})", f"=SUM(H2:H{last_r3})", f"=SUM(I2:I{last_r3})", f"=IF(E{tot_r3}>0,(G{tot_r3}+H{tot_r3})/E{tot_r3},0)", ""])
    _style_sheet_table(ws3, 1, tot_r3, 11, pct_cols={6, 10}, int_cols={5, 7, 8, 9})
    for col, w in zip(range(1, 12), [5, 44, 15, 19, 10, 11, 10, 8, 9, 11, 9]):
        ws3.column_dimensions[get_column_letter(col)].width = w
    ws3.freeze_panes = "A2"

    # Sheet 4: Ma_Tran_ICD10_x_6Truc
    ws4 = wb.create_sheet("Ma_Tran_ICD10_x_6Truc")
    ws4.append(["STT", "Mã ICD-10", "Nhóm bệnh lý", "Tổng", "1. Đại tràng", "2. Trực tràng", "3. Hậu môn", "4. HMNT", "5. Thành bụng", "6. Tiêu hóa trên", "Khác"])
    last_r4 = 1 + len(cur["byIcdGroup"])
    tot_r4 = last_r4 + 1
    for idx, g in enumerate(cur["byIcdGroup"], start=1):
        ax = g["axes"]
        rno = 1 + idx
        ws4.append([
            idx, g["icdCode"], g["label"], f"=SUM(E{rno}:K{rno})",
            ax.get("colon", 0), ax.get("rectal", 0), ax.get("proctology", 0),
            ax.get("stoma", 0), ax.get("hernia_wall", 0), ax.get("upper_gi_combined", 0), ax.get("unclassified", 0),
        ])
    ws4.append(["", "TỔNG", "Tổng cộng", f"=SUM(D2:D{last_r4})", *[f"=SUM({get_column_letter(c)}2:{get_column_letter(c)}{last_r4})" for c in range(5, 12)]])
    _style_sheet_table(ws4, 1, tot_r4, 11, int_cols=set(range(4, 12)))
    for col, w in zip(range(1, 12), [5, 16, 42, 9, 13, 13, 12, 10, 14, 15, 9]):
        ws4.column_dimensions[get_column_letter(col)].width = w
    ws4.freeze_panes = "A2"

    # Sheet 5: Xu_Huong_Thang
    ws5 = wb.create_sheet("Xu_Huong_Thang")
    ws5.append(["Tháng", "Tổng ca", "Ác tính (K)", "Nghi ác – chưa GPB (D37–D48)", "Lành tính", "Khác", "Tỷ lệ Ác tính", "Nội soi", "Robot", "Mổ mở", "TSM/NSTH", "MIS (ca)", "Tỷ lệ MIS"])
    last_r5 = 1 + len(cur["byMonth"])
    tot_r5 = last_r5 + 1
    for idx, m in enumerate(cur["byMonth"], start=1):
        rno = 1 + idx
        ws5.append([
            m["monthLabel"], f"=C{rno}+D{rno}+E{rno}+F{rno}", m["malignant"], m.get("suspected", 0), m["benign"], m["other"],
            f"=IF(B{rno}>0,C{rno}/B{rno},0)", m["noisoi"], m["robot"], m["mo"], m["nsth"],
            f"=H{rno}+I{rno}", f"=IF(B{rno}>0,L{rno}/B{rno},0)",
        ])
    ws5.append(["TỔNG", f"=SUM(B2:B{last_r5})", f"=SUM(C2:C{last_r5})", f"=SUM(D2:D{last_r5})", f"=SUM(E2:E{last_r5})", f"=SUM(F2:F{last_r5})", f"=IF(B{tot_r5}>0,C{tot_r5}/B{tot_r5},0)",
                f"=SUM(H2:H{last_r5})", f"=SUM(I2:I{last_r5})", f"=SUM(J2:J{last_r5})", f"=SUM(K2:K{last_r5})", f"=SUM(L2:L{last_r5})", f"=IF(B{tot_r5}>0,L{tot_r5}/B{tot_r5},0)"])
    _style_sheet_table(ws5, 1, tot_r5, 13, pct_cols={7, 13}, int_cols={2, 3, 4, 5, 6, 8, 9, 10, 11, 12})
    for col, w in zip(range(1, 14), [12, 10, 12, 26, 11, 8, 14, 9, 8, 9, 10, 10, 12]):
        ws5.column_dimensions[get_column_letter(col)].width = w
    ws5.freeze_panes = "A2"

    # Sheet 6: Nhom_Tuoi
    ws6 = wb.create_sheet("Nhom_Tuoi")
    ws6.append(["STT", "Nhóm tuổi", "Tổng ca", "Tỷ trọng", "Ác tính (K)", "Nghi ác – chưa GPB (D37–D48)", "Lành tính", "Khác", "Tỷ lệ Ác tính trong nhóm"])
    last_r6 = 1 + len(cur["byAgeGroup"])
    tot_r6 = last_r6 + 1
    for idx, ag in enumerate(cur["byAgeGroup"], start=1):
        rno = 1 + idx
        ws6.append([idx, ag["label"], f"=E{rno}+F{rno}+G{rno}+H{rno}", f"=C{rno}/$C${tot_r6}", ag["malignant"], ag.get("suspected", 0), ag["benign"], ag["other"], f"=IF(C{rno}>0,E{rno}/C{rno},0)"])
    ws6.append(["", "TỔNG", f"=SUM(C2:C{last_r6})", f"=SUM(D2:D{last_r6})", f"=SUM(E2:E{last_r6})", f"=SUM(F2:F{last_r6})", f"=SUM(G2:G{last_r6})", f"=SUM(H2:H{last_r6})", f"=IF(C{tot_r6}>0,E{tot_r6}/C{tot_r6},0)"])
    _style_sheet_table(ws6, 1, tot_r6, 9, pct_cols={4, 9}, int_cols={3, 5, 6, 7, 8})
    for col, w in zip(range(1, 10), [5, 24, 10, 11, 12, 26, 11, 8, 24]):
        ws6.column_dimensions[get_column_letter(col)].width = w
    ws6.freeze_panes = "A2"

    wb.save(str(xlsx_path))
    # Ensure strict SpreadsheetML <font> child tag ordering for officecli/OOXML validation
    import zipfile
    import xml.etree.ElementTree as ET
    tmp_zip = xlsx_path.with_suffix(".tmp.xlsx")
    font_order = ["b", "i", "strike", "condense", "extend", "outline", "shadow", "u", "vertAlign", "sz", "color", "name", "family", "charset", "scheme"]
    with zipfile.ZipFile(xlsx_path, "r") as zin, zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "xl/styles.xml":
                ET.register_namespace("", "http://schemas.openxmlformats.org/spreadsheetml/2006/main")
                root = ET.fromstring(data)
                for fnt in root.findall(".//{http://schemas.openxmlformats.org/spreadsheetml/2006/main}font"):
                    _sort_xml_children(fnt, font_order)
                data = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            zout.writestr(item, data)
    tmp_zip.replace(xlsx_path)
    return xlsx_path


# ===== PPTX PRESENTATION (11 SLIDES 16:9, SLIDE 1/2/11 #0C1022) =====
def _generate_pptx(summary_pack: dict[str, Any], charts: dict[str, Path], out_dir: Path) -> Path:
    pptx_path = out_dir / "SLIDE_MO_HINH_BENH_TAT_KHOA_PTDTT_NAM_2026.pptx"
    cur = summary_pack["current"]
    prev = summary_pack["previous"]
    ci = summary_pack["cutoffInfo"]
    period_desc = "Trọn năm 2026 (01/01–31/12/2026)" if ci["isFullYear"] else f"{ci['completedMonths']} tháng năm 2026 (01/01–{ci['cutoffDate'][8:10]}/{ci['cutoffDate'][5:7]}/{ci['year']})"

    prs = Presentation()
    prs.slide_width = PptxInches(13.333)
    prs.slide_height = PptxInches(7.5)
    blank = prs.slide_layouts[6]
    # Remove default master/layout date & footer placeholders so no ghost "1/27/13" overlaps custom footers
    for master in prs.slide_masters:
        for shp in list(master.shapes):
            sp_el = shp._element
            sp_el.getparent().remove(sp_el)
    for shp in list(blank.shapes):
        sp_el = shp._element
        sp_el.getparent().remove(sp_el)

    DARK_BG = PptxRGB(0x0C, 0x10, 0x22)
    DARK_CARD = PptxRGB(0x16, 0x1E, 0x3A)
    LIGHT_BG = PptxRGB(0xF8, 0xFA, 0xFC)
    NAVY = PptxRGB(0x1E, 0x3A, 0x8A)
    BLUE = PptxRGB(0x38, 0xBD, 0xF8)
    CRIMSON = PptxRGB(0xDC, 0x26, 0x26)
    GREEN = PptxRGB(0x15, 0x80, 0x3D)
    WHITE = PptxRGB(0xFF, 0xFF, 0xFF)
    SLATE = PptxRGB(0x33, 0x41, 0x55)
    MUTED_LIGHT = PptxRGB(0xCB, 0xD5, 0xE1)

    def _set_bg(slide, color: PptxRGB) -> None:
        fill = slide.background.fill
        fill.solid()
        fill.fore_color.rgb = color

    def _add_text(slide, left, top, width, height, text, *, size=16, bold=False, italic=False, color=SLATE, align=PP_ALIGN.LEFT):
        box = slide.shapes.add_textbox(PptxInches(left), PptxInches(top), PptxInches(width), PptxInches(height))
        tf = box.text_frame
        tf.word_wrap = True
        p = tf.paragraphs[0]
        p.alignment = align
        r = p.add_run()
        r.text = text
        r.font.name = "Arial"
        r.font.size = PptxPt(size)
        r.font.bold = bold
        r.font.italic = italic
        r.font.color.rgb = color
        return box

    def _add_header(slide, title: str, subtitle: str, page_no: int) -> None:
        _set_bg(slide, LIGHT_BG)
        bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, PptxInches(0), PptxInches(0), PptxInches(13.333), PptxInches(0.95))
        bar.fill.solid()
        bar.fill.fore_color.rgb = NAVY
        bar.line.fill.background()
        _add_text(slide, 0.55, 0.14, 11.2, 0.42, title, size=22, bold=True, color=WHITE)
        _add_text(slide, 0.55, 0.54, 11.2, 0.32, subtitle, size=12, color=MUTED_LIGHT)
        _add_text(slide, 12.1, 7.05, 0.9, 0.3, f"{page_no}/11", size=10, color=SLATE, align=PP_ALIGN.RIGHT)
        _add_text(slide, 0.55, 7.05, 9.5, 0.3, f"Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân | {period_desc}", size=10, color=SLATE)

    # Slide 1: Cover (#0C1022)
    s1 = prs.slides.add_slide(blank)
    _set_bg(s1, DARK_BG)
    accent = s1.shapes.add_shape(MSO_SHAPE.RECTANGLE, PptxInches(0.8), PptxInches(1.5), PptxInches(0.12), PptxInches(3.6))
    accent.fill.solid()
    accent.fill.fore_color.rgb = BLUE
    accent.line.fill.background()
    _add_text(s1, 1.15, 1.55, 11.2, 0.45, "BỆNH VIỆN BÌNH DÂN — KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG", size=16, bold=True, color=BLUE)
    _add_text(s1, 1.15, 2.15, 11.2, 1.5, "MÔ HÌNH BỆNH TẬT PHẪU THUẬT\nNĂM 2026", size=40, bold=True, color=WHITE)
    _add_text(s1, 1.15, 3.85, 11.2, 0.65, f"Phân tích 2 tầng (ICD-10 × 6 Trục năng lực) | {period_desc}", size=18, color=MUTED_LIGHT)
    _add_text(s1, 1.15, 5.5, 11.2, 0.85, "Báo cáo chuyên môn: BSCKII. Vũ Khương An (Phó Trưởng khoa)\nChủ trì chuyên môn: TS. BSCKII. Nguyễn Phú Hữu (Trưởng khoa)", size=15, color=WHITE)

    # Slide 2: Executive KPIs (#0C1022)
    s2 = prs.slides.add_slide(blank)
    _set_bg(s2, DARK_BG)
    _add_text(s2, 0.6, 0.45, 12.1, 0.55, "TOÀN CẢNH MÔ HÌNH BỆNH TẬT PHẪU THUẬT 2026", size=26, bold=True, color=WHITE)
    _add_text(s2, 0.6, 1.0, 12.1, 0.35, f"Tổng hợp từ {_fmt_int(cur['total'])} ca phẫu thuật thực tế ({period_desc})", size=14, color=BLUE)
    kpis = [
        ("TỔNG CA PHẪU THUẬT", _fmt_int(cur["total"]), f"MIS: {_fmt_pct(cur['misPct'])} · Robot: {cur['byApproach']['robot']} ca", BLUE),
        ("ÁC TÍNH XÁC ĐỊNH (K)", f"{_fmt_int(cur['malignantCount'])} ({_fmt_pct(cur['malignantPct'])})", f"Nghi ác – chưa GPB: {_fmt_int(cur.get('suspectedCount', 0))} ({_fmt_pct(cur.get('suspectedPct', 0))})", CRIMSON),
        ("NHÓM BỆNH LÀNH TÍNH", f"{_fmt_int(cur['benignCount'])} ({_fmt_pct(cur['benignPct'])})", f"Gồm {_fmt_int(cur['stomaCancerHistoryCount'])} ca HMNT tiền sử ung thư ĐTT", GREEN),
        ("ĐỘ PHỦ ICD-10 & TUỔI", f"{_fmt_pct(cur['classifiedPct'])}", f"Tuổi trung vị {cur['medianAge']} (TB {cur['meanAge']})", BLUE),
    ]
    for i, (lbl, val, sub, col) in enumerate(kpis):
        x0 = 0.6 + i * 3.08
        card = s2.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, PptxInches(x0), PptxInches(1.85), PptxInches(2.88), PptxInches(2.6))
        card.fill.solid()
        card.fill.fore_color.rgb = DARK_CARD
        card.line.color.rgb = col
        card.line.width = PptxPt(1.8)
        _add_text(s2, x0 + 0.18, 2.05, 2.52, 0.4, lbl, size=12, bold=True, color=MUTED_LIGHT)
        _add_text(s2, x0 + 0.18, 2.55, 2.52, 0.8, val, size=23, bold=True, color=WHITE)
        _add_text(s2, x0 + 0.18, 3.55, 2.52, 0.7, sub, size=12, color=col)
    _add_text(s2, 0.6, 5.0, 12.1, 1.85,
              f"• Phân tầng 3 lớp: Ác tính xác định {_fmt_int(cur['malignantCount'])} ({_fmt_pct(cur['malignantPct'])}) | Nghi ác – chưa GPB (D37–D48): {_fmt_int(cur.get('suspectedCount', 0))} ({_fmt_pct(cur.get('suspectedPct', 0))}) | Lành tính: {_fmt_int(cur['benignCount'])} ({_fmt_pct(cur['benignPct'])}) — Tỷ trọng ác tính nếu tính cả nghi ác: {_fmt_pct(cur.get('malignantInclSuspectedPct', 0))} ({_fmt_int(cur.get('malignantInclSuspectedCount', 0))}/{_fmt_int(cur['total'])} ca).\n"
              f"• Tách riêng {_fmt_int(cur['stomaCancerHistoryCount'])} ca đóng/sửa HMNT có tiền sử K vào mã Z43/K91.4; ca cắt u + HMNT bảo vệ giữ nguyên nhóm K.\n"
              f"• Ước tính quy mô cả năm 2026: ~{_fmt_int(summary_pack.get('projectedFullYearTotal') or cur['total'])} ca (tự động chuyển đủ 12 tháng khi qua 31/12/2026).",
              size=13.5, color=MUTED_LIGHT)

    # Slide 3: Methodology & Data Quality
    s3 = prs.slides.add_slide(blank)
    _add_header(s3, "Phương Pháp Phân Loại 2 Tầng & Minh Bạch Dữ Liệu", "1 nguồn chân lý dùng chung cho Web Dashboard, Báo cáo DOCX/PDF và Excel", 3)
    bullets_s3 = [
        ("Phương pháp & Phạm vi phân loại (ICD-10 QĐ 4469/QĐ-BYT):", METHODOLOGY_NOTE_D21),
        ("Quy tắc Ý định điều trị & Mã chuẩn WHO (v2026.5):", "Z43/K91.4 chỉ gán cho đóng/sửa HMNT không cắt u; u/nghi ác cắt triệt căn xếp vào C18/C19–C21/C15–C26; D37–D48 (phân loại tạm, chưa có GPB); tách Bệnh túi thừa đại tràng (K57) và gom Polyp ĐTT (D12/K62.1/K63.5)."),
        ("Đối chiếu 6 Trục Năng Lực & Độ phủ dữ liệu:", f"Liên kết 6 trục PT + 4 đường mổ; đạt {_fmt_pct(cur['classifiedPct'])} mã hóa ICD-10 ({_fmt_int(cur['classifiedCount'])}/{_fmt_int(cur['total'])} ca); tuổi ghi nhận {_fmt_pct(cur['ageValidCount']*100/cur['total'])}; giới tính {_fmt_int(cur['genderFilledCount'])}/{_fmt_int(cur['total'])} ca."),
    ]
    for idx, (h, desc) in enumerate(bullets_s3):
        y0 = 1.25 + idx * 1.8
        box = s3.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, PptxInches(0.6), PptxInches(y0), PptxInches(12.13), PptxInches(1.55))
        box.fill.solid()
        box.fill.fore_color.rgb = WHITE
        box.line.color.rgb = PptxRGB(0xCB, 0xD5, 0xE1)
        _add_text(s3, 0.85, y0 + 0.14, 11.6, 0.35, h, size=16, bold=True, color=NAVY)
        _add_text(s3, 0.85, y0 + 0.52, 11.6, 0.9, desc, size=14, color=SLATE)

    # Slide 4: ICD-10 Summary Table
    s4 = prs.slides.add_slide(blank)
    _add_header(s4, "Cơ Cấu Mô Hình Bệnh Tật Theo Nhóm ICD-10 (Top 10)", "Phân tách Ác tính, Nghi ác (D37–D48) vs Lành tính và tỷ lệ xâm lấn tối thiểu (MIS)", 4)
    top10_icd = cur["byIcdGroup"][:10]
    tbl4 = s4.shapes.add_table(len(top10_icd) + 1, 7, PptxInches(0.55), PptxInches(1.12), PptxInches(12.23), PptxInches(5.35)).table
    hdr4 = ["Mã ICD-10", "Nhóm bệnh lý", "Tính chất", "Tổng ca", "Tỷ trọng", "MIS %", "Tuổi TB"]
    widths4 = [1.80, 4.43, 1.30, 1.15, 1.15, 1.20, 1.20]
    tbl4.rows[0].height = PptxInches(0.42)
    for ci_idx, (ht, w_in) in enumerate(zip(hdr4, widths4)):
        tbl4.columns[ci_idx].width = PptxInches(w_in)
        c = tbl4.cell(0, ci_idx)
        c.margin_top = PptxPt(2)
        c.margin_bottom = PptxPt(2)
        c.fill.solid()
        c.fill.fore_color.rgb = NAVY
        c.text = ht
        c.text_frame.paragraphs[0].font.size = PptxPt(11)
        c.text_frame.paragraphs[0].font.bold = True
        c.text_frame.paragraphs[0].font.color.rgb = WHITE
        c.text_frame.paragraphs[0].alignment = PP_ALIGN.CENTER
    for ri_idx, g in enumerate(top10_icd, start=1):
        tbl4.rows[ri_idx].height = PptxInches(0.44)
        mal_lbl = "Ác tính xác định" if g["malignancy"] == "malignant" else ("Nghi ác – chưa GPB" if g["malignancy"] == "suspected" else ("Lành tính" if g["malignancy"] == "benign" else "Khác"))
        vals = [g["icdCode"], g["shortLabel"], mal_lbl, _fmt_int(g["count"]), _fmt_pct(g["pct"]), _fmt_pct(g["misPct"]), _fmt_num(g["meanAge"])]
        for ci_idx, val in enumerate(vals):
            c = tbl4.cell(ri_idx, ci_idx)
            c.margin_top = PptxPt(2)
            c.margin_bottom = PptxPt(2)
            c.fill.solid()
            c.fill.fore_color.rgb = PptxRGB(0xFE, 0xE2, 0xE2) if g["malignancy"] == "malignant" else (PptxRGB(0xFE, 0xF3, 0xC7) if g["malignancy"] == "suspected" else WHITE)
            c.text = str(val)
            p = c.text_frame.paragraphs[0]
            p.font.size = PptxPt(10.5)
            p.font.bold = (ci_idx in (0, 3) or g["malignancy"] in ("malignant", "suspected"))
            p.font.color.rgb = CRIMSON if (ci_idx == 2 and g["malignancy"] == "malignant") else (PptxRGB(0x92, 0x40, 0x0E) if (ci_idx == 2 and g["malignancy"] == "suspected") else SLATE)
            p.alignment = PP_ALIGN.LEFT if ci_idx == 1 else PP_ALIGN.CENTER

    # Slide 5: Top 12 Chart
    s5 = prs.slides.add_slide(blank)
    _add_header(s5, "Top 12 Mặt Bệnh Phẫu Thuật Thường Gặp Nhất", f"Chuẩn hóa tên chẩn đoán đa biến thể gõ tay trên {_fmt_int(cur['total'])} ca thực tế", 5)
    s5.shapes.add_picture(str(charts["top_color"]), PptxInches(0.55), PptxInches(1.15), width=PptxInches(8.5))
    top5_sum = sum(c["count"] for c in cur["topConditions"][:5])
    _add_text(s5, 9.25, 1.35, 3.6, 5.2,
              f"ĐIỂM NHẤN LÂM SÀNG\n\n"
              f"• Top 5 mặt bệnh dẫn đầu chiếm {top5_sum}/{cur['total']} ca ({_fmt_pct(top5_sum*100/cur['total'])}).\n\n"
              f"• Bệnh trĩ & Rò hậu môn tạo nền tảng sản lượng ngoại khoa lành tính.\n\n"
              f"• Ung thư ĐTT (C18, C19–C21) & Đóng HMNT sau mổ K tạo nên trục ung bướu mũi nhọn.",
              size=14, color=SLATE)

    # Slide 6: Malignant GI Cluster
    s6 = prs.slides.add_slide(blank)
    _add_header(s6, "Cụm Bệnh Lý Ác Tính Đường Tiêu Hóa", f"Ác tính xác định: {_fmt_int(cur['malignantCount'])} ca ({_fmt_pct(cur['malignantPct'])}) · Tỷ trọng ác tính nếu tính cả nghi ác (D37–D48): {_fmt_pct(cur.get('malignantInclSuspectedPct', 0))} ({_fmt_int(cur.get('malignantInclSuspectedCount', 0))} ca)", 6)
    mal_grps = [g for g in cur["byIcdGroup"] if g["malignancy"] == "malignant"]
    for idx, g in enumerate(mal_grps[:3]):
        x0 = 0.6 + idx * 4.1
        box = s6.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, PptxInches(x0), PptxInches(1.45), PptxInches(3.85), PptxInches(4.9))
        box.fill.solid()
        box.fill.fore_color.rgb = WHITE
        box.line.color.rgb = CRIMSON
        box.line.width = PptxPt(1.5)
        _add_text(s6, x0 + 0.2, 1.65, 3.45, 0.4, g["icdCode"], size=16, bold=True, color=CRIMSON)
        _add_text(s6, x0 + 0.2, 2.08, 3.45, 0.7, g["label"], size=15, bold=True, color=NAVY)
        _add_text(s6, x0 + 0.2, 2.9, 3.45, 0.7, f"{_fmt_int(g['count'])} ca ({_fmt_pct(g['pct'])})", size=26, bold=True, color=SLATE)
        _add_text(s6, x0 + 0.2, 3.75, 3.45, 2.2,
                  f"• Nội soi: {_fmt_int(g['noisoi'])} ca\n"
                  f"• Robot: {_fmt_int(g['robot'])} ca\n"
                  f"• Mổ mở: {_fmt_int(g['mo'])} ca\n"
                  f"• Tỷ lệ MIS: {_fmt_pct(g['misPct'])}\n"
                  f"• Tuổi TB: {_fmt_num(g['meanAge'])} tuổi",
                  size=14, color=SLATE)
    if len(mal_grps) > 3:
        extra_txt = " · ".join(
            f"{eg['label']} ({eg['icdCode']}): {_fmt_int(eg['count'])} ca ({_fmt_pct(eg['pct'])})"
            for eg in mal_grps[3:]
        )
        _add_text(s6, 0.6, 6.48, 12.1, 0.42, f"Ghi chú: Ngoài 3 cụm ác tính tiêu hóa chính, Khoa có phối hợp xử trí {extra_txt}.", size=11.5, italic=True, color=SLATE)

    # Slide 7: Benign Cluster
    s7 = prs.slides.add_slide(blank)
    _add_header(s7, "Cụm Bệnh Lý Lành Tính Chủ Đạo", f"Tổng {_fmt_int(cur['benignCount'])} ca ({_fmt_pct(cur['benignPct'])}) — HM-Sàn chậu, HMNT, Thành bụng & Túi mật", 7)
    ben_grps = [g for g in cur["byIcdGroup"] if g["malignancy"] == "benign"][:6]
    for idx, g in enumerate(ben_grps):
        col_i = idx % 3
        row_i = idx // 3
        x0 = 0.6 + col_i * 4.1
        y0 = 1.3 + row_i * 2.75
        box = s7.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, PptxInches(x0), PptxInches(y0), PptxInches(3.85), PptxInches(2.45))
        box.fill.solid()
        box.fill.fore_color.rgb = WHITE
        box.line.color.rgb = NAVY
        _add_text(s7, x0 + 0.18, y0 + 0.15, 3.5, 0.35, f"{g['icdCode']} · {g['shortLabel']}", size=13, bold=True, color=NAVY)
        _add_text(s7, x0 + 0.18, y0 + 0.55, 3.5, 0.55, f"{_fmt_int(g['count'])} ca ({_fmt_pct(g['pct'])})", size=22, bold=True, color=SLATE)
        _add_text(s7, x0 + 0.18, y0 + 1.2, 3.5, 1.05, f"MIS: {_fmt_pct(g['misPct'])} · Tuổi TB: {_fmt_num(g['meanAge'])}\nNội soi: {g['noisoi']} | Mổ mở: {g['mo']} | TSM: {g['nsth']}", size=12, color=SLATE)

    # Slide 8: Monthly Trend & 2025 Compare
    s8 = prs.slides.add_slide(blank)
    _add_header(s8, "Diễn Biến Theo Tháng & Đối Chiếu Năm 2025", f"2026 ({period_desc}): {_fmt_int(cur['total'])} ca (MIS {_fmt_pct(cur['misPct'])}) vs 2025 ({_fmt_int((prev or {}).get('total', 0))} ca từ 05/03, MIS {_fmt_pct((prev or {}).get('misPct', 0))})", 8)
    s8.shapes.add_picture(str(charts["month_color"]), PptxInches(0.65), PptxInches(1.2), width=PptxInches(11.9))

    # Slide 9: Age & MIS Chart
    s9 = prs.slides.add_slide(blank)
    _add_header(s9, "Nhân Khẩu Học Theo Nhóm Tuổi & Tỷ Lệ Xâm Lấn Tối Thiểu", "Nguy cơ ác tính tăng rõ từ 50+ tuổi; MIS dẫn đầu ở nhóm Ung thư ĐTT và Sỏi túi mật", 9)
    s9.shapes.add_picture(str(charts["age_mis_color"]), PptxInches(0.55), PptxInches(1.25), width=PptxInches(12.2))

    # Slide 10: 2-Tier Matrix ICD-10 x 6 Axes
    s10 = prs.slides.add_slide(blank)
    _add_header(s10, "Ma Trận Đối Chiếu 2 Tầng: Nhóm ICD-10 × 6 Trục Năng Lực", "Gắn kết cấu trúc bệnh tật với phân công chuyên môn 6 trục của Khoa", 10)
    m_grps = cur["byIcdGroup"][:9]
    tbl10 = s10.shapes.add_table(len(m_grps) + 1, 8, PptxInches(0.55), PptxInches(1.12), PptxInches(12.23), PptxInches(5.35)).table
    hdr10 = ["Mã ICD-10", "Nhóm bệnh", "ĐT", "TT", "HM", "HMNT", "TV", "TH trên"]
    widths10 = [1.85, 4.30, 1.00, 1.00, 1.00, 1.04, 1.00, 1.04]
    tbl10.rows[0].height = PptxInches(0.45)
    for ci_idx, (ht, w_in) in enumerate(zip(hdr10, widths10)):
        tbl10.columns[ci_idx].width = PptxInches(w_in)
        c = tbl10.cell(0, ci_idx)
        c.margin_top = PptxPt(3)
        c.margin_bottom = PptxPt(3)
        c.fill.solid()
        c.fill.fore_color.rgb = NAVY
        c.text = ht
        c.text_frame.paragraphs[0].font.size = PptxPt(11)
        c.text_frame.paragraphs[0].font.bold = True
        c.text_frame.paragraphs[0].font.color.rgb = WHITE
        c.text_frame.paragraphs[0].alignment = PP_ALIGN.CENTER
    for ri_idx, g in enumerate(m_grps, start=1):
        tbl10.rows[ri_idx].height = PptxInches(0.46)
        ax = g["axes"]
        vals = [g["icdCode"], g["shortLabel"], ax.get("colon", 0) or "—", ax.get("rectal", 0) or "—", ax.get("proctology", 0) or "—", ax.get("stoma", 0) or "—", ax.get("hernia_wall", 0) or "—", ax.get("upper_gi_combined", 0) or "—"]
        for ci_idx, val in enumerate(vals):
            c = tbl10.cell(ri_idx, ci_idx)
            c.margin_top = PptxPt(3)
            c.margin_bottom = PptxPt(3)
            c.fill.solid()
            c.fill.fore_color.rgb = WHITE
            c.text = str(val)
            p = c.text_frame.paragraphs[0]
            p.font.size = PptxPt(10.5)
            p.alignment = PP_ALIGN.LEFT if ci_idx == 1 else PP_ALIGN.CENTER

    # Slide 11: Closing & 2027 Strategy (#0C1022)
    s11 = prs.slides.add_slide(blank)
    _set_bg(s11, DARK_BG)
    _add_text(s11, 0.7, 0.55, 11.9, 0.6, "KIẾN NGHỊ CHIẾN LƯỢC TỪ MÔ HÌNH BỆNH TẬT NĂM 2027", size=26, bold=True, color=WHITE)
    z43_cnt = next((g["count"] for g in cur["byIcdGroup"] if g["key"] == "Z43_Z93"), 0)
    strat = [
        "1. Mở rộng phẫu thuật Robot Hinotori & chuẩn hóa LLND + huỳnh quang ICG cho cụm C18, C19–C21.",
        "2. Phát triển kỹ thuật Laser (LHP/FiLaC) cho nhóm hậu môn lành tính & nâng tỷ lệ TAPP/TEP cho thoát vị bẹn.",
        f"3. Đẩy mạnh chăm sóc toàn diện ERAS & Câu lạc bộ Hậu môn nhân tạo cho nhóm Z43/K91.4 ({_fmt_int(z43_cnt)} ca/{ci['completedMonths']} tháng + ca HMNT bảo vệ kèm cắt u).",
        "4. Chuẩn hóa đồng bộ trường Giới tính & Mã ICD-10 đầu vào trên hệ thống ptdtt-manager cho báo cáo năm 2027.",
    ]
    for i, st in enumerate(strat):
        y0 = 1.55 + i * 1.15
        box = s11.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, PptxInches(0.7), PptxInches(y0), PptxInches(11.9), PptxInches(0.92))
        box.fill.solid()
        box.fill.fore_color.rgb = DARK_CARD
        box.line.color.rgb = BLUE
        _add_text(s11, 0.95, y0 + 0.22, 11.4, 0.55, st, size=15, bold=True, color=WHITE)
    _add_text(s11, 0.7, 6.45, 11.9, 0.55, "Trân trọng cảm ơn! — Khoa Phẫu thuật Đại trực tràng, Bệnh viện Bình Dân", size=16, bold=True, color=BLUE, align=PP_ALIGN.CENTER)

    prs.save(str(pptx_path))
    return pptx_path


def run_cli(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Generate 2026 Disease Model DOCX+PDF+XLSX+PPTX pack (Zero-PHI).")
    parser.add_argument("--db", required=True, help="Path to db.json")
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR), help="Target directory for outputs")
    parser.add_argument("--year", type=int, default=2026)
    parser.add_argument("--cutoff", default="auto")
    args = parser.parse_args(argv)

    db_path = Path(args.db).resolve()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    with open(db_path, "r", encoding="utf-8") as rf:
        db = json.load(rf)
    tax = dme.load_taxonomy()
    summary_pack = dme.aggregate_disease_model(db.get("surgeries") or [], tax, year=args.year, cutoff_date=args.cutoff)

    with tempfile.TemporaryDirectory(prefix="dm_charts_") as td:
        charts = _render_charts(summary_pack, Path(td))
        docx_path, pdf_path = _generate_docx_and_pdf(summary_pack, charts, out_dir)
        xlsx_path = _generate_excel(summary_pack, out_dir)
        pptx_path = _generate_pptx(summary_pack, charts, out_dir)

    print(json.dumps({
        "ok": True,
        "cutoffInfo": summary_pack["cutoffInfo"],
        "total": summary_pack["current"]["total"],
        "classifiedPct": summary_pack["current"]["classifiedPct"],
        "outputs": {
            "docx": str(docx_path),
            "pdf": str(pdf_path),
            "xlsx": str(xlsx_path),
            "pptx": str(pptx_path),
        },
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(run_cli())
