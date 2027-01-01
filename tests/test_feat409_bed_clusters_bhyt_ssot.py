"""Kiểm chứng SSoT 75 giường bệnh & giám định BHYT (FEAT-409, Zero-PHI)."""

from __future__ import annotations

import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
CATALOG_PATH = REPO_ROOT / "data" / "bed_clusters_bhyt_2026.json"
DOC_PATH = REPO_ROOT / "docs" / "QUY_TAC_CAN_BANG_GIUONG_VA_GIAM_DINH_BHYT_75_GIUONG.md"
ROOMS_JS_PATH = REPO_ROOT / "js" / "rooms.js"
GITIGNORE_PATH = REPO_ROOT / ".gitignore"


def _parse_rooms_js() -> dict[str, int]:
    """Đọc ánh xạ room -> pod trực tiếp từ hằng ROOM_DATA trong js/rooms.js."""
    src = ROOMS_JS_PATH.read_text(encoding="utf-8")
    matches = re.findall(r"\{\s*room:\s*'([^']+)'\s*,\s*pod:\s*(\d+)", src)
    assert matches, "Không parse được ROOM_DATA trong js/rooms.js"
    return {rm: int(pod) for rm, pod in matches}


def test_catalog_structure_and_75_unique_beds() -> None:
    """Danh mục JSON hợp lệ, đúng 5 cụm, 11 phòng, 75 mã giường duy nhất."""
    data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    assert data["total_rooms"] == 11
    assert data["total_beds"] == 75
    assert data["max_concurrent_rows_per_bed"] == 2
    assert len(data["clusters"]) == 5
    assert len(data["rooms"]) == 11
    assert sum(c["capacity"] for c in data["clusters"]) == 75

    all_beds: list[str] = []
    bed_re = re.compile(r"^B\.7\.\d+A?\.\d+$")
    cluster_beds_expected: dict[str, int] = {c["id"]: c["capacity"] for c in data["clusters"]}
    cluster_beds_actual: dict[str, int] = {c["id"]: 0 for c in data["clusters"]}

    for rm in data["rooms"]:
        assert len(rm["valid_beds"]) == rm["bed_count"]
        cluster_beds_actual[rm["cluster_id"]] += rm["bed_count"]
        for bed in rm["valid_beds"]:
            assert bed_re.match(bed), f"Mã giường sai định dạng: {bed}"
            assert bed.startswith(f"{rm['bed_prefix']}.")
            all_beds.append(bed)

    assert cluster_beds_actual == cluster_beds_expected
    assert len(all_beds) == 75
    assert len(set(all_beds)) == 75

    forbidden = set(data["forbidden_bed_examples"])
    assert forbidden.isdisjoint(set(all_beds)), (
        f"Mã cấm nằm trong danh sách hợp lệ: {forbidden & set(all_beds)}"
    )


def test_catalog_rooms_match_rooms_js_pods() -> None:
    """11/11 phòng và số POD phải khớp tuyệt đối với ROOM_DATA trong js/rooms.js."""
    data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    js_rooms = _parse_rooms_js()
    json_rooms = {rm["room"]: int(rm["pod"]) for rm in data["rooms"]}
    assert json_rooms == js_rooms, f"Lệch phòng/POD: {json_rooms} != {js_rooms}"


def test_tariffs_metrics_and_ssot_doc() -> None:
    """Đủ 5 bậc đơn giá K22.*, các mốc chính xác và Zero-PHI."""
    data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    tariff_codes = [t["ma_anh_xa"] for t in data["bhyt_tariffs"]]
    assert tariff_codes == ["K22.NG1", "K22.NG2", "K22.NG3", "K22.NG4", "K22.NO2"]
    prices = [t["unit_price_vnd"] for t in data["bhyt_tariffs"]]
    assert prices == sorted(prices, reverse=True)

    doc_text = DOC_PATH.read_text(encoding="utf-8")
    for token in ("75", "K22.NG1", "K22.NO2", "132.876.370", "155", "30/06/2026"):
        assert token in doc_text, f"Thiếu mốc {token!r} trong SSoT Markdown"

    # Kiểm tra Zero-PHI cơ bản: không có chuỗi giống số thẻ BHYT 20 ký tự / từ khóa thô
    bhyt_card_re = re.compile(r"\b[A-Z]{2}\d{18}\b")
    for path in (CATALOG_PATH, DOC_PATH):
        txt = path.read_text(encoding="utf-8")
        assert not bhyt_card_re.search(txt), f"Phát hiện chuỗi giống thẻ BHYT trong {path}"
        for kw in ("HoTenBN", "MaHoSo", "MaThe"):
            assert kw not in txt, f"Phát hiện từ khóa PHI {kw!r} trong {path}"


def test_gitignore_tracks_catalog_json() -> None:
    """File .gitignore phải có ngoại lệ mở track cho data/bed_clusters_bhyt_2026.json."""
    lines = [ln.strip() for ln in GITIGNORE_PATH.read_text(encoding="utf-8").splitlines()]
    assert "!data/bed_clusters_bhyt_2026.json" in lines
