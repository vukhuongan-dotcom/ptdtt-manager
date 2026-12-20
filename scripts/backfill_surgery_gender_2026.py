#!/usr/bin/env python3
"""Deterministic, idempotent, Zero-PHI gender backfill migration (FEAT-349).

Rules (strict priority, NEVER overwrites non-empty gender in ('Nam', 'Nữ')):
  - Tier 1A (`robot_sync`): match `robotCaseId` or conflict-free `(norm_name, birthYear)` in `db["robotCases"]`.
  - Tier 2 (`name_rule_high`): inspect ONLY middle tokens `tokens[1:-1]` (never surname `tokens[0]`):
      * `"thi"` in mid -> "Nữ" (checked FIRST so "Văn Thị ..." -> "Nữ")
      * elif `"van"` in mid -> "Nam"
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import pathlib
import re
import shutil
import unicodedata


def fold_name(raw: str) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.replace("đ", "d").replace("Đ", "D").lower()
    return re.sub(r"\s+", " ", s).strip()


def norm_birth_year(raw) -> str:
    m = re.search(r"\b(19\d{2}|20\d{2})\b", str(raw or ""))
    return m.group(1) if m else ""


def norm_gender(raw) -> str:
    val = fold_name(raw)
    if val in ("nam", "male", "m", "1"):
        return "Nam"
    if val in ("nu", "female", "f", "0", "2"):
        return "Nữ"
    return ""


def run_gender_backfill(db: dict, *, apply_changes: bool = False) -> dict:
    surgs = db.get("surgeries") or []
    rcases = db.get("robotCases") or []

    # Build conflict-free robotCases lookup
    rc_by_code: dict[str, str] = {}
    rc_nb_sets: dict[tuple[str, str], set[str]] = collections.defaultdict(set)
    for rc in rcases:
        if not isinstance(rc, dict):
            continue
        g = norm_gender(rc.get("gender"))
        if not g:
            continue
        code = str(rc.get("robotCaseCode") or rc.get("soNV") or "").strip()
        if code:
            rc_by_code[code] = g
        fn = fold_name(rc.get("patientName") or "")
        by = norm_birth_year(rc.get("birthYear"))
        if fn and by:
            rc_nb_sets[(fn, by)].add(g)
    rc_by_nb = {k: next(iter(vs)) for k, vs in rc_nb_sets.items() if len(vs) == 1}

    stats = {
        "total": len(surgs),
        "alreadyHadGender": 0,
        "filledRobotSync": 0,
        "filledMidThi": 0,
        "filledMidVan": 0,
        "remainingMissing": 0,
        "remainingByYear": {},
    }
    rem_by_year: collections.Counter[str] = collections.Counter()

    for s in surgs:
        if not isinstance(s, dict):
            continue
        cur_g = norm_gender(s.get("gender"))
        if cur_g:
            stats["alreadyHadGender"] += 1
            continue

        matched_g = ""
        matched_src = ""
        rcid = str(s.get("robotCaseId") or "").strip()
        fn = fold_name(s.get("patientName") or "")
        by = norm_birth_year(s.get("birthYear"))

        if rcid and rcid in rc_by_code:
            matched_g = rc_by_code[rcid]
            matched_src = "robot_sync"
        elif fn and by and (fn, by) in rc_by_nb:
            matched_g = rc_by_nb[(fn, by)]
            matched_src = "robot_sync"
        else:
            tokens = fn.split()
            mid = tokens[1:-1] if len(tokens) >= 3 else []
            if "thi" in mid:
                matched_g = "Nữ"
                matched_src = "name_rule_high"
                stats["filledMidThi"] += 1
            elif "van" in mid:
                matched_g = "Nam"
                matched_src = "name_rule_high"
                stats["filledMidVan"] += 1

        if matched_g:
            if matched_src == "robot_sync":
                stats["filledRobotSync"] += 1
            if apply_changes:
                s["gender"] = matched_g
                s["genderSource"] = matched_src
        else:
            stats["remainingMissing"] += 1
            yr = str(s.get("date") or "")[:4] or "unknown"
            rem_by_year[yr] += 1

    total_filled = stats["filledRobotSync"] + stats["filledMidThi"] + stats["filledMidVan"]
    stats["totalFilled"] = total_filled
    stats["remainingByYear"] = dict(sorted(rem_by_year.items()))

    if apply_changes and total_filled > 0:
        revs = db.setdefault("_revisions", {})
        revs["surgeries"] = int(revs.get("surgeries", 1) or 1) + 1

    return stats


def _atomic_write_json(path: pathlib.Path, data: dict) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as wf:
        json.dump(data, wf, ensure_ascii=False, separators=(",", ":"))
        wf.flush()
        os.fsync(wf.fileno())
    os.replace(tmp, path)


def main() -> None:
    ap = argparse.ArgumentParser(description="Backfill surgery gender (Tier 1A robotCases + Tier 2 mid-name Thị/Văn).")
    ap.add_argument("--db-path", required=True, help="Path to db.json")
    ap.add_argument("--backup-path", default="", help="Path for atomic pre-migration backup")
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    db_path = pathlib.Path(args.db_path)
    db = json.loads(db_path.read_text(encoding="utf-8"))

    if args.apply:
        if args.backup_path:
            bp = pathlib.Path(args.backup_path)
            bp.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(db_path, bp)
        stats = run_gender_backfill(db, apply_changes=True)
        if stats["totalFilled"] > 0:
            _atomic_write_json(db_path, db)
        print(json.dumps({"mode": "apply", "backup": args.backup_path, **stats}, ensure_ascii=False))
    else:
        stats = run_gender_backfill(db, apply_changes=False)
        print(json.dumps({"mode": "dry-run", **stats}, ensure_ascii=False))


if __name__ == "__main__":
    main()
