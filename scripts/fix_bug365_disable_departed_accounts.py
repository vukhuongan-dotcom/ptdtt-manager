#!/usr/bin/env python3
"""
BUG-365 reconciliation script:
Quét toàn bộ nhân sự trong `departedStaff` (và không còn trong `staff[]`),
tự động khóa mọi tài khoản tương ứng trong `auth.json` đang còn `disabled != True`
hoặc còn `activeFrom`, tăng `sessionEpoch`, sao lưu trước khi ghi và bảo toàn
nguyên quyền sở hữu/mode tệp (`-rw-r--r-- ptdtt:www-data`, chống BUG-358).

Mặc định chạy ở chế độ `--dry-run`. Truyền `--apply` để áp dụng thực tế.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import shutil
import sys

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
BACKUP_NAME = "auth_before_bug365_20261221.json"


def _is_pos_int(value: object) -> bool:
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return value > 0
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip()) > 0
    return False


def reconcile_departed_accounts(data_dir: pathlib.Path, *, apply: bool = False) -> dict:
    db_path = data_dir / "db.json"
    auth_path = data_dir / "auth.json"
    if not db_path.exists() or not auth_path.exists():
        raise FileNotFoundError(f"Thiếu db.json hoặc auth.json trong {data_dir}")

    db_data = json.loads(db_path.read_text(encoding="utf-8"))
    auth_data = json.loads(auth_path.read_text(encoding="utf-8"))

    active_ids = {
        int(r["id"])
        for r in (db_data.get("staff") or [])
        if isinstance(r, dict) and _is_pos_int(r.get("id"))
    }
    departed_ids = {
        int(r["id"])
        for r in (db_data.get("departedStaff") or [])
        if isinstance(r, dict) and _is_pos_int(r.get("id"))
    }
    target_departed_ids = departed_ids - active_ids

    users = auth_data.get("users") or {}
    targets: list[dict] = []
    for uname, u in sorted(users.items()):
        if uname in ("vkan", "guest") or not isinstance(u, dict):
            continue
        if not _is_pos_int(u.get("staffId")):
            continue
        sid = int(u["staffId"])
        if sid not in target_departed_ids:
            continue
        if not u.get("disabled") or u.get("activeFrom"):
            prev_epoch = int(u.get("sessionEpoch", 1) or 1)
            new_epoch = prev_epoch + 1
            targets.append({
                "username": uname,
                "name": u.get("name", ""),
                "staffId": sid,
                "prevDisabled": bool(u.get("disabled", False)),
                "prevActiveFrom": u.get("activeFrom"),
                "prevSessionEpoch": prev_epoch,
                "newSessionEpoch": new_epoch,
            })
            if apply:
                u["disabled"] = True
                u["disabledReason"] = "departed"
                u.pop("activeFrom", None)
                u["sessionEpoch"] = new_epoch

    backup_path = None
    if apply and targets:
        backups_dir = data_dir / "backups"
        backups_dir.mkdir(parents=True, exist_ok=True)
        bp = backups_dir / BACKUP_NAME
        if not bp.exists():
            shutil.copy2(auth_path, bp)
        backup_path = str(bp)

        st = os.stat(auth_path)
        tmp_path = auth_path.with_name(auth_path.name + ".bug365.tmp")
        tmp_path.write_text(json.dumps(auth_data, ensure_ascii=False, indent=2), encoding="utf-8")
        os.chmod(tmp_path, st.st_mode & 0o777)
        try:
            os.chown(tmp_path, st.st_uid, st.st_gid)
        except PermissionError:
            pass
        os.replace(tmp_path, auth_path)

    return {
        "mode": "apply" if apply else "dry-run",
        "data_dir": str(data_dir),
        "departed_count": len(departed_ids),
        "target_departed_only_count": len(target_departed_ids),
        "changed_count": len(targets),
        "targets": targets,
        "backup_path": backup_path,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Disable auth accounts belonging to departed staff (BUG-365)")
    parser.add_argument("--data-dir", default=str(REPO_ROOT / "data"), help="Path to data directory containing db.json and auth.json")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--dry-run", action="store_true", help="Inspect only (default)")
    group.add_argument("--apply", action="store_true", help="Backup and apply changes atomically preserving file mode/owner")
    args = parser.parse_args(argv)

    result = reconcile_departed_accounts(pathlib.Path(args.data_dir), apply=bool(args.apply))
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
