#!/usr/bin/env python3
"""
FEAT-362: Atomic, permission-preserving update for data/db.json:
1. Mark BS. HV Đặng Cẩm Tú (staff id=50) with excludeFromSchedule=True
   (keeps staff record in staff[] and auth account dctu untouched).
2. Update week 2026-12-21 schedule:
   - trucKhoa: T3_3=55 (replace 50), T4_3=54, T5_3=56, T6_3=53
   - mo: remove id=50, compact T2..T6 slots 0..k, append non-duty PGY-1 BSNT (53..56)
     T2: +53,54,55,56 | T3: +53,54,56 | T4: +53,55,56 | T5: +53,54,55 | T6: +54,55,56
     T7 (Kíp 1): preserve existing non-50 doctors and append 53, 54
3. Bump _revisions.staff and _revisions.schedules if changed.
4. Preserve st_mode / st_uid / st_gid (anti-BUG-358) on atomic os.replace.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import shutil
import tempfile
from typing import Any


WEEK_KEY = "2026-12-21"
EXCLUDED_ID = 50
TRUCKHOA_UPDATES = {
    "T3_3": 55,  # Tình (POD 1) replaces Tú (50)
    "T4_3": 54,  # Khánh Duy (POD 2)
    "T5_3": 56,  # Anh Phương (POD 2)
    "T6_3": 53,  # Hiếu (POD 1)
}
MO_APPEND_BY_DAY = {
    "T2": [53, 54, 55, 56],
    "T3": [53, 54, 56],
    "T4": [53, 55, 56],
    "T5": [53, 54, 55],
    "T6": [54, 55, 56],
    "T7": [53, 54],  # Kíp 1
}


def _atomic_write_json_preserve_meta(path: pathlib.Path, data: dict[str, Any]) -> None:
    st = path.stat()
    orig_mode = st.st_mode & 0o777
    orig_uid, orig_gid = st.st_uid, st.st_gid
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.feat362_", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(raw)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp_name, orig_mode)
        if os.geteuid() == 0:
            os.chown(tmp_name, orig_uid, orig_gid)
        os.replace(tmp_name, path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def _parse_int(val: Any) -> int | None:
    if isinstance(val, bool) or val is None or val == "":
        return None
    try:
        n = int(val)
        return n if n > 0 else None
    except (TypeError, ValueError):
        return None


def apply_changes(db: dict[str, Any]) -> list[str]:
    changes: list[str] = []
    staff_changed = False
    sched_changed = False

    # 1. Mark staff id=50 as excludeFromSchedule=True (keep in staff[])
    for st in db.get("staff") or []:
        if isinstance(st, dict) and _parse_int(st.get("id")) == EXCLUDED_ID:
            if st.get("excludeFromSchedule") is not True:
                st["excludeFromSchedule"] = True
                staff_changed = True
                changes.append("staff[50].excludeFromSchedule = True")
            break

    # 2. Update week 2026-12-21 schedule
    sched = next(
        (sc for sc in (db.get("schedules") or []) if isinstance(sc, dict) and sc.get("weekKey") == WEEK_KEY),
        None,
    )
    if sched is None:
        changes.append(f"WARN: schedule weekKey={WEEK_KEY} not found")
    else:
        positions = sched.setdefault("positions", {})
        tk = positions.setdefault("trucKhoa", {})
        for ck, target_id in TRUCKHOA_UPDATES.items():
            cur = _parse_int(tk.get(ck))
            if cur != target_id:
                tk[ck] = target_id
                sched_changed = True
                changes.append(f"trucKhoa.{ck}: {cur} -> {target_id}")

        # Remove any remaining EXCLUDED_ID from trucKhoa
        for ck in list(tk.keys()):
            if _parse_int(tk.get(ck)) == EXCLUDED_ID:
                del tk[ck]
                sched_changed = True
                changes.append(f"trucKhoa.{ck}: removed {EXCLUDED_ID}")

        mo = positions.setdefault("mo", {})
        for day_key, append_ids in MO_APPEND_BY_DAY.items():
            existing_pairs: list[tuple[int, int]] = []
            for k in list(mo.keys()):
                if k.startswith(f"{day_key}_"):
                    try:
                        slot_idx = int(k.split("_", 1)[1])
                    except ValueError:
                        continue
                    sid = _parse_int(mo.get(k))
                    if sid is not None:
                        existing_pairs.append((slot_idx, sid))
            existing_pairs.sort(key=lambda item: item[0])

            # Preserve exact existing non-excluded doctors in order
            if day_key == "T7":
                # Preserve slot numbers >= 1 for T7 if slot 0 is empty, compacting from min_slot (typically 1)
                start_slot = 1
                kept_ids: list[int] = []
                for _, sid in existing_pairs:
                    if sid != EXCLUDED_ID and sid not in kept_ids:
                        kept_ids.append(sid)
                for aid in append_ids:
                    if aid not in kept_ids:
                        kept_ids.append(aid)
                new_day_map = {f"{day_key}_{start_slot + i}": sid for i, sid in enumerate(kept_ids)}
            else:
                kept_ids = []
                for _, sid in existing_pairs:
                    if sid != EXCLUDED_ID and sid not in kept_ids:
                        kept_ids.append(sid)
                # Ensure no doctor on trucKhoa that day is listed in mo
                tk_today = {
                    _parse_int(v)
                    for k, v in tk.items()
                    if k.startswith(f"{day_key}_") and _parse_int(v) is not None
                }
                kept_ids = [sid for sid in kept_ids if sid not in tk_today]
                for aid in append_ids:
                    if aid not in kept_ids and aid not in tk_today:
                        kept_ids.append(aid)
                new_day_map = {f"{day_key}_{i}": sid for i, sid in enumerate(kept_ids)}

            old_day_map = {k: _parse_int(v) for k, v in mo.items() if k.startswith(f"{day_key}_") and _parse_int(v) is not None}
            if old_day_map != new_day_map:
                for k in list(mo.keys()):
                    if k.startswith(f"{day_key}_"):
                        del mo[k]
                mo.update(new_day_map)
                sched_changed = True
                changes.append(f"mo.{day_key}: {len(old_day_map)} -> {len(new_day_map)} slots ({list(new_day_map.values())})")

        # Scrub EXCLUDED_ID from all other position groups of week 2026-12-21
        for pk, grp in positions.items():
            if pk in ("trucKhoa", "mo") or not isinstance(grp, dict):
                continue
            for ck in list(grp.keys()):
                if _parse_int(grp.get(ck)) == EXCLUDED_ID:
                    del grp[ck]
                    sched_changed = True
                    changes.append(f"{pk}.{ck}: removed {EXCLUDED_ID}")

    revs = db.setdefault("_revisions", {})
    if staff_changed:
        revs["staff"] = int(revs.get("staff", 1) or 1) + 1
    if sched_changed:
        revs["schedules"] = int(revs.get("schedules", 1) or 1) + 1

    return changes


def main() -> int:
    parser = argparse.ArgumentParser(description="FEAT-362 atomic db.json migration")
    parser.add_argument("--db", default="data/db.json", help="Path to db.json")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    db_path = pathlib.Path(args.db).resolve()
    if not db_path.exists():
        raise SystemExit(f"db.json not found: {db_path}")

    st_before = db_path.stat()
    db = json.loads(db_path.read_text(encoding="utf-8"))
    changes = apply_changes(db)

    print(f"Changes ({len(changes)}):")
    for ch in changes:
        print(f"  - {ch}")

    if args.apply and any(not c.startswith("WARN:") for c in changes):
        backup_dir = db_path.parent / "backups"
        backup_dir.mkdir(parents=True, exist_ok=True)
        backup_path = backup_dir / "db_before_feat362_20261221.json"
        if not backup_path.exists():
            shutil.copy2(db_path, backup_path)
            os.chmod(backup_path, st_before.st_mode & 0o777)
            if os.geteuid() == 0:
                os.chown(backup_path, st_before.st_uid, st_before.st_gid)
            print(f"Backup created: {backup_path}")
        _atomic_write_json_preserve_meta(db_path, db)
        st_after = db_path.stat()
        print(
            f"Applied successfully. mode={oct(st_after.st_mode & 0o777)} "
            f"uid={st_after.st_uid} gid={st_after.st_gid}"
        )
    elif args.apply:
        print("No changes needed (idempotent).")
    else:
        print("Dry-run complete (no file modified).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
