#!/usr/bin/env python3
"""
Flask Route Handlers for Robotic Surgery Coordination Module v2 (FEAT-243).
Implements the 5-step clinical coordination workflow:
  Step 1: Ward doctors submit lab-ready surgical consults with wardRoom + creator attribution.
  Step 2: Coordinators (vcnguyen, lvhoan) schedule TS. Nguyễn Phú Hữu consult (Date + Sáng/Chiều).
  Step 3: TS. Hữu (or authorized proxy) decides:
          - Robot surgery (Date + Ca 1–Ca 3, max 3/day) -> atomic sync to Weekly Schedule + A5 P.CTXH
          - Laparoscopic surgery (Date + attending surgeon + type) -> atomic 2-way sync (no Robot slot)
          - Considering (re-schedule consult) / Declined surgery (with reason)
  Step 4: Ward doctors track outcomes & record discharge-wait with planned readmission date
          (preserving the booked surgical slot on Weekly Schedule) + 1-tap confirm readmit.
  Step 5: Server-issued Zero-PHI Dual-WAL notifications & idempotent v2 data migration.
"""

import copy
import fcntl
import json
import os
import re
from datetime import datetime, timedelta, timezone

from flask import jsonify, request

from surgery_approval_engine import (
    APPROVAL_METADATA_FIELDS_TO_STRIP,
    CHIEF_STAFF_ID,
    DAVINCI_AUTO_RETIRE_AFTER,
    DEFAULT_ROBOT_CONFIG,
    DEFAULT_ROBOT_CONSULTANT_STAFF_IDS,
    ROBOT_POSTPONE_REASONS,
    ROBOT_REFUSAL_REASONS,
    ROBOT_SLOT_HOLDING_STATUSES,
    ROBOT_SYSTEM_META,
    ROBOT_VALID_SLOTS,
    ROBOT_VALID_SYSTEMS,
    ROBOT_WARD_ROOMS,
    TRAINEE_STAFF_IDS,
    ApprovalEngineError,
    ROBOT_DVKT_FIELDS,
    adjust_davinci_remaining_in_lock,
    allocate_next_surgery_id,
    apply_tier_a_and_schedule_invalidation,
    build_robot_handoff_notifications,
    build_robot_surgery_payload,
    can_edit_robot_assistants,
    can_user_access_sandbox,
    check_robot_slot_conflicts_in_lock,
    compute_robot_assist_truc_bv_warnings,
    effective_hinotori_standard_daily_slots,
    format_doctor_full_name,
    get_approval_config,
    get_davinci_quota_summary,
    get_robot_config,
    initialize_new_surgery_record,
    is_davinci_available,
    is_pos_int,
    is_strict_int,
    is_valid_iso_date,
    load_procedure_catalog,
    mask_phone_vn,
    normalize_patient_name_upper,
    normalize_phone_vn,
    normalize_robot_system,
    notify_robot_assistants_cleared,
    now_vn,
    now_vn_iso,
    parse_iso_dt,
    reconcile_dual_journals_and_db,
    resolve_live_user_fail_closed,
    resolve_robot_case_slot,
    resolve_robot_dvkt_from_catalog,
    resolve_robot_permissions,
    resolve_staff_name_by_id,
    serialize_robot_case_for_user,
    stamp_badge_fields,
    sync_robot_surgeries_to_weekly_schedules,
    validate_robot_assistants_and_conflicts,
)

ROBOT_ALL_STATUSES = {
    "cho_xep_tu_van",
    "da_xep_tu_van",
    "can_nhac",
    "da_xep_robot",
    "da_xep_noisoi",
    "khong_dong_y_mo",
    "hoan_mo",
    "da_mo",
    "da_xoa",
    "archived_deleted",
}

ROBOT_LEGACY_STATUSES = {
    "tu_van",
    "cho_xep_lich",
    "cho_duyet_tien_phau",
    "cho_duyet_luu_vien",
    "cho_mo",
    "xuat_vien_cho",
    "tu_choi",
}

ROBOT_ACTIVE_SCHEDULE_STATUSES = {"da_xep_robot", "da_xep_noisoi"}
ROBOT_INPATIENT_STATES = {"noi_tru", "xuat_vien_cho", "da_nhap_lai"}
ROBOT_VALID_CONSULT_SESSIONS = ("sang", "chieu")
ROBOT_INDICATION_TYPES = ("robot_hoac_noisoi", "uu_tien_robot", "uu_tien_noisoi")
ROBOT_ADMISSION_SOURCES = ("", "cap_cuu", "phong_kham")
ROBOT_ADMITTING_DOCTOR_TYPES = ("", "staff", "external", "manual")

_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


def _atomic_write_json(path: str, payload: dict, *, compact: bool = False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as wf:
        if compact:
            json.dump(payload, wf, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(payload, wf, ensure_ascii=False, indent=2)
        wf.flush()
        os.fsync(wf.fileno())
    os.replace(tmp, path)


def _today_vn_iso() -> str:
    return now_vn().strftime("%Y-%m-%d")


def _fmt_vi_date(iso_str: str) -> str:
    s = str(iso_str or "").strip()
    if len(s) >= 10 and s[4] == "-" and s[7] == "-":
        return f"{s[8:10]}/{s[5:7]}/{s[0:4]}"
    return s or "—"


def _is_robot_surgery(rec: dict) -> bool:
    return isinstance(rec, dict) and (rec.get("approachType") == "robot" or rec.get("surgeryType") == "robot")


def _robot_code_of(rcase: dict) -> str:
    if not isinstance(rcase, dict):
        return ""
    return str(rcase.get("robotCaseCode") or rcase.get("soNV") or "").strip()


def _staff_display_name(db: dict, staff_id, fallback: str = "") -> str:
    if is_pos_int(staff_id):
        sid = int(staff_id)
        for st in (db.get("staff") or []) + (db.get("departedStaff") or []):
            if isinstance(st, dict) and st.get("id") == sid:
                return format_doctor_full_name(st) or str(st.get("name") or "")
    return str(fallback or "").strip()


def _consultant_short_name(db: dict, staff_id, fallback: str = "BS Tư vấn") -> str:
    if is_pos_int(staff_id):
        sid = int(staff_id)
        for st in (db.get("staff") or []) + (db.get("departedStaff") or []):
            if isinstance(st, dict) and st.get("id") == sid:
                parts = [p for p in str(st.get("name") or "").strip().split() if p]
                if parts:
                    prefix = "TS." if sid == CHIEF_STAFF_ID else "BS."
                    return f"{prefix} {parts[-1]}"
    return str(fallback or "BS Tư vấn").strip()


def _build_robot_consultants_catalog(db: dict) -> list:
    cfg = get_robot_config(db)
    cons_ids = cfg.get("consultantStaffIds") or list(DEFAULT_ROBOT_CONSULTANT_STAFF_IDS)
    staff_by_id = {
        int(st["id"]): st
        for st in (db.get("staff") or [])
        if isinstance(st, dict) and is_pos_int(st.get("id"))
    }
    fallback_names = {
        1: ("Nguyễn Phú Hữu", "TS. BSCKII", "BS Trưởng khoa", "TS. Hữu"),
        2: ("Vũ Khương An", "BSCKII", "BS Phó trưởng khoa", "BS. An"),
        5: ("Bùi Hồng Minh Hậu", "BSCKII", "Bác sĩ chính", "BS. Hậu"),
    }
    out = []
    seen = set()
    for raw_id in cons_ids:
        if not is_pos_int(raw_id):
            continue
        sid = int(raw_id)
        if sid in seen:
            continue
        seen.add(sid)
        st = staff_by_id.get(sid)
        if st:
            name = str(st.get("name") or "").strip()
            title = str(st.get("title") or "").strip()
            role = str(st.get("role") or "").strip()
            full_name = format_doctor_full_name(st) or name
            short_name = _consultant_short_name(db, sid, full_name)
        elif sid in fallback_names:
            name, title, role, short_name = fallback_names[sid]
            full_name = f"{title}. {name}".replace("..", ".")
        else:
            continue
        out.append({
            "id": sid,
            "name": name,
            "title": title,
            "fullName": full_name,
            "shortName": short_name,
            "role": role,
        })
    return out


def _resolve_consultant_staff(db: dict, raw_id, *, default_staff_id: int = CHIEF_STAFF_ID) -> tuple:
    cfg = get_robot_config(db)
    allowed_ids = [int(x) for x in (cfg.get("consultantStaffIds") or DEFAULT_ROBOT_CONSULTANT_STAFF_IDS) if is_pos_int(x)]
    if raw_id in ("", None):
        sid = int(default_staff_id) if int(default_staff_id) in allowed_ids else (allowed_ids[0] if allowed_ids else CHIEF_STAFF_ID)
    else:
        if not is_pos_int(raw_id):
            raise ApprovalEngineError(422, "INVALID_ROBOT_CONSULTANT", "Bác sĩ tư vấn Robot được chọn không hợp lệ.")
        sid = int(raw_id)
        if sid not in allowed_ids:
            raise ApprovalEngineError(422, "INVALID_ROBOT_CONSULTANT", "Bác sĩ được chọn không nằm trong danh sách Bác sĩ tư vấn Robot của khoa.")
    full_name = _staff_display_name(db, sid, "TS. BSCKII. Nguyễn Phú Hữu" if sid == CHIEF_STAFF_ID else f"BS #{sid}")
    short_name = _consultant_short_name(db, sid, full_name)
    return sid, full_name, short_name


def _room_label(ward_room: str) -> str:
    wr = str(ward_room or "").strip()
    if not wr:
        return "Chưa rõ phòng"
    if wr == "ngoai_tru":
        return "Ngoại trú"
    return f"Phòng {wr}" if wr.startswith("B") else f"Phòng B{wr}"


def _normalize_ward_room(raw_room, *, required: bool = False) -> str:
    val = str(raw_room or "").strip()
    if not val:
        if required:
            raise ApprovalEngineError(422, "WARD_ROOM_REQUIRED", "Vui lòng chọn Phòng bệnh (B705–B719) hoặc Ngoại trú.")
        return ""
    low = val.lower()
    if low in ("ngoai_tru", "ngoại trú", "ngoai tru"):
        return "ngoai_tru"
    up = val.upper()
    if up in ROBOT_WARD_ROOMS:
        return up
    if f"B{up}" in ROBOT_WARD_ROOMS:
        return f"B{up}"
    raise ApprovalEngineError(
        422,
        "INVALID_WARD_ROOM",
        f"Phòng bệnh phải thuộc khoa ({', '.join(ROBOT_WARD_ROOMS)}).",
    )


def _format_external_doctor_name(ext: dict) -> str:
    name = str(ext.get("name") or "").strip()
    title = str(ext.get("title") or "").strip().rstrip(".")
    if not title:
        return name
    if not name:
        return title
    return f"{title}. {name}"


def _is_eligible_internal_admitting_doctor(st: dict, today_str: str) -> bool:
    if not isinstance(st, dict) or not is_pos_int(st.get("id")):
        return False
    if int(st["id"]) in TRAINEE_STAFF_IDS:
        return False
    if str(st.get("status") or "active").strip().lower() == "inactive":
        return False
    start_d = str(st.get("startDate") or "").strip()
    if start_d and is_valid_iso_date(start_d) and start_d > today_str:
        return False
    role_lc = str(st.get("role") or "").strip().lower()
    if any(bad in role_lc for bad in ("điều dưỡng", "hộ lý", "thư ký", "học viên", "nội trú")):
        return False
    return (
        "bác sĩ chính" in role_lc
        or "bs chính" in role_lc
        or "bs trưởng khoa" in role_lc
        or "bs phó trưởng khoa" in role_lc
    )


def _build_admitting_doctors_catalog(db: dict, today_str: str) -> dict:
    raw_internal = [
        st for st in (db.get("staff") or [])
        if _is_eligible_internal_admitting_doctor(st, today_str)
    ]
    last_counts = {}
    for st in raw_internal:
        parts = [p for p in str(st.get("name") or "").strip().split() if p]
        if parts:
            lw = parts[-1].lower()
            last_counts[lw] = last_counts.get(lw, 0) + 1

    internal = []
    for st in raw_internal:
        sid = int(st["id"])
        name = str(st.get("name") or "").strip()
        title = str(st.get("title") or "").strip()
        role = str(st.get("role") or "").strip()
        parts = [p for p in name.split() if p]
        if sid == CHIEF_STAFF_ID:
            short_name = f"TS. {parts[-1]}" if parts else "TS. Hữu"
        elif parts and (len(parts) >= 2 and (sid in (7, 12) or last_counts.get(parts[-1].lower(), 0) > 1)):
            short_name = f"BS. {' '.join(parts[-2:])}"
        elif parts:
            short_name = f"BS. {parts[-1]}"
        else:
            short_name = name
        internal.append({
            "id": sid,
            "name": name,
            "title": title,
            "fullName": format_doctor_full_name(st) or name,
            "shortName": short_name,
            "role": role,
            "group": "internal",
        })

    external = []
    for d in (db.get("externalDoctors") or []):
        if not isinstance(d, dict) or not is_pos_int(d.get("id")):
            continue
        name = str(d.get("name") or "").strip()
        if not name:
            continue
        title = str(d.get("title") or "").strip()
        external.append({
            "id": int(d["id"]),
            "name": name,
            "title": title,
            "fullName": _format_external_doctor_name(d),
            "department": str(d.get("department") or "").strip(),
            "position": str(d.get("position") or "").strip(),
            "group": "external",
        })
    return {"internal": internal, "external": external}


def _normalize_admission_source_and_doctor(db: dict, body: dict, *, existing_case: dict = None) -> dict:
    raw_src = body["admissionSource"] if "admissionSource" in body else (existing_case or {}).get("admissionSource", "")
    src = str(raw_src or "").strip().lower()
    if src not in ROBOT_ADMISSION_SOURCES:
        raise ApprovalEngineError(
            422,
            "INVALID_ADMISSION_SOURCE",
            "Nguồn bệnh nhân phải là Cấp cứu (cap_cuu), Phòng khám (phong_kham) hoặc để trống.",
        )
    if src != "phong_kham":
        return {
            "admissionSource": src,
            "admittingDoctorType": "",
            "admittingDoctorId": None,
            "admittingDoctorName": "",
        }

    has_doc_keys = any(k in body for k in ("admittingDoctorType", "admittingDoctorId", "admittingDoctorName"))
    if not has_doc_keys and isinstance(existing_case, dict) and existing_case.get("admissionSource") == "phong_kham":
        return {
            "admissionSource": "phong_kham",
            "admittingDoctorType": str(existing_case.get("admittingDoctorType") or "").strip(),
            "admittingDoctorId": existing_case.get("admittingDoctorId"),
            "admittingDoctorName": str(existing_case.get("admittingDoctorName") or "").strip(),
        }

    dtype = str(body.get("admittingDoctorType") or "").strip().lower()
    raw_did = body.get("admittingDoctorId")
    dname = str(body.get("admittingDoctorName") or "").strip()

    if dtype not in ROBOT_ADMITTING_DOCTOR_TYPES:
        raise ApprovalEngineError(422, "INVALID_ADMITTING_DOCTOR_TYPE", "Loại bác sĩ cho nhập không hợp lệ.")
    if dtype == "" and dname:
        dtype = "manual"
    if dtype == "" and raw_did not in ("", None):
        raise ApprovalEngineError(422, "INVALID_ADMITTING_DOCTOR_TYPE", "Vui lòng chọn nhóm Bác sĩ cho nhập hợp lệ.")

    if dtype == "staff":
        if not is_pos_int(raw_did):
            raise ApprovalEngineError(422, "INVALID_ADMITTING_DOCTOR", "Mã Bác sĩ chính cho nhập không hợp lệ.")
        sid = int(raw_did)
        today_str = _today_vn_iso()
        st = next((x for x in (db.get("staff") or []) if isinstance(x, dict) and x.get("id") == sid), None)
        if not st or not _is_eligible_internal_admitting_doctor(st, today_str):
            raise ApprovalEngineError(
                422,
                "INVALID_ADMITTING_DOCTOR",
                "Bác sĩ cho nhập không thuộc danh sách Bác sĩ chính trong khoa.",
            )
        return {
            "admissionSource": "phong_kham",
            "admittingDoctorType": "staff",
            "admittingDoctorId": sid,
            "admittingDoctorName": format_doctor_full_name(st) or str(st.get("name") or "").strip(),
        }

    if dtype == "external":
        if not is_pos_int(raw_did):
            raise ApprovalEngineError(422, "INVALID_ADMITTING_DOCTOR", "Mã Bác sĩ ngoài khoa không hợp lệ.")
        eid = int(raw_did)
        ext = next((x for x in (db.get("externalDoctors") or []) if isinstance(x, dict) and x.get("id") == eid), None)
        if not ext or not str(ext.get("name") or "").strip():
            raise ApprovalEngineError(
                422,
                "INVALID_ADMITTING_DOCTOR",
                "Không tìm thấy Bác sĩ ngoài khoa trong danh sách Nhân sự.",
            )
        return {
            "admissionSource": "phong_kham",
            "admittingDoctorType": "external",
            "admittingDoctorId": eid,
            "admittingDoctorName": _format_external_doctor_name(ext),
        }

    if dtype == "manual":
        if len(dname) < 2:
            raise ApprovalEngineError(
                422,
                "ADMITTING_DOCTOR_NAME_REQUIRED",
                "Vui lòng nhập tên Bác sĩ phòng khám cho nhập (tối thiểu 2 ký tự).",
            )
        if len(dname) > 120:
            raise ApprovalEngineError(422, "INVALID_ADMITTING_DOCTOR", "Tên Bác sĩ cho nhập tối đa 120 ký tự.")
        return {
            "admissionSource": "phong_kham",
            "admittingDoctorType": "manual",
            "admittingDoctorId": None,
            "admittingDoctorName": dname,
        }

    return {
        "admissionSource": "phong_kham",
        "admittingDoctorType": "",
        "admittingDoctorId": None,
        "admittingDoctorName": "",
    }


def _coordinator_staff_ids(db: dict, sf_mod=None) -> list:
    cfg = get_robot_config(db)
    coord_unames = {str(x or "").strip().lower() for x in (cfg.get("coordinators") or []) if str(x or "").strip()}
    out = []
    if sf_mod is not None and hasattr(sf_mod, "_load_auth"):
        users = (sf_mod._load_auth() or {}).get("users") or {}
        for uname in sorted(coord_unames):
            uobj = users.get(uname)
            if isinstance(uobj, dict) and uobj.get("disabled") is not True and is_pos_int(uobj.get("staffId")):
                sid = int(uobj["staffId"])
                if sid not in out:
                    out.append(sid)
    # Fallback well-known coordinators (vcnguyen=6, lvhoan=11) if auth lookup unavailable
    if not out:
        for default_u, default_id in (("vcnguyen", 6), ("lvhoan", 11)):
            if default_u in coord_unames and default_id not in out:
                out.append(default_id)
    return out


def _extended_robot_permissions(real_user: dict, db: dict) -> dict:
    perms = resolve_robot_permissions(real_user, db)
    can_manage = bool(perms.get("canManageRobot"))
    is_bcn = bool(perms.get("isBcn"))
    return {
        **perms,
        "canCreateConsult": bool(perms.get("canCreate")),
        "canDirectCreateCase": can_manage,
        "canLinkExistingSurgery": can_manage,
        "canSoftDelete": can_manage,
        "canArchiveDeleted": can_manage,
        "canConfigureCoordinators": is_bcn,
        "canConfigureDavinciQuota": bool(is_bcn or perms.get("isCoordinator")),
        "canAccessSandbox": can_user_access_sandbox(real_user, db),
        "canPrintPctxh": True,
    }


def _mask_conflict_list(conflicts: list, perms: dict) -> list:
    if not isinstance(conflicts, list):
        return []
    out = []
    can_phone = bool((perms or {}).get("canViewFullPhone"))
    for c in conflicts:
        if not isinstance(c, dict):
            continue
        item = copy.deepcopy(c)
        if "phone" in item and not can_phone:
            item["phone"] = mask_phone_vn(item.get("phone") or "")
            item["phoneMasked"] = bool(item.get("phone"))
        out.append(item)
    return out


def _mask_robot_response_payload(payload: dict, real_user: dict, db: dict) -> dict:
    if not isinstance(payload, dict):
        return payload
    perms = _extended_robot_permissions(real_user, db)
    out = copy.deepcopy(payload)
    if isinstance(out.get("case"), dict):
        out["case"] = serialize_robot_case_for_user(out["case"], real_user, db)
    if isinstance(out.get("serverCase"), dict):
        out["serverCase"] = serialize_robot_case_for_user(out["serverCase"], real_user, db)
    if isinstance(out.get("cases"), list):
        out["cases"] = [serialize_robot_case_for_user(c, real_user, db) for c in out["cases"] if isinstance(c, dict)]
    if isinstance(out.get("conflicts"), list):
        out["conflicts"] = _mask_conflict_list(out["conflicts"], perms)
    if isinstance(out.get("permissions"), dict):
        out["permissions"] = perms
    return out


def _validate_allowed_fields(body: dict, allowed: set):
    ignore = {"_clientBuild"}
    extra = sorted(k for k in body.keys() if k not in allowed and k not in ignore)
    if extra:
        raise ApprovalEngineError(
            422,
            "DISALLOWED_FIELDS",
            f"Yêu cầu chứa trường không được phép cho thao tác này: {', '.join(extra)}.",
            {"disallowedFields": extra},
        )


def _find_robot_case(db: dict, robot_code: str):
    code_norm = str(robot_code or "").strip()
    for rc in (db.get("robotCases") or []):
        if isinstance(rc, dict) and _robot_code_of(rc) == code_norm:
            return rc
    return None


def _next_robot_code(db: dict, is_sandbox: bool = False) -> str:
    yr = now_vn().strftime("%Y")
    prefix = f"RBSBX-{yr}-" if is_sandbox else f"RB-{yr}-"
    max_seq = 0
    for rc in (db.get("robotCases") or []):
        if not isinstance(rc, dict):
            continue
        code = _robot_code_of(rc)
        if code.startswith(prefix):
            tail = code[len(prefix):]
            if tail.isdigit():
                max_seq = max(max_seq, int(tail))
    key_name = "robotCasesSandbox" if is_sandbox else "robotCases"
    next_ids = db.setdefault("nextIds", {})
    raw_next = next_ids.get(key_name, 1)
    cur_next = int(raw_next) if is_pos_int(raw_next) else 1
    seq = max(cur_next, max_seq + 1)
    next_ids[key_name] = seq + 1
    return f"{prefix}{seq:04d}"


def _enforce_case_occ(rcase: dict, body: dict, real_user: dict, db: dict):
    cur_rev = int(rcase.get("caseRevision", 1) or 1)
    exp_rev = body.get("expectedRevision")
    if not is_strict_int(exp_rev):
        raise ApprovalEngineError(
            422,
            "EXPECTED_REVISION_REQUIRED",
            "Thiếu số phiên bản hồ sơ hợp lệ (expectedRevision).",
            {"currentRevision": cur_rev},
        )
    if int(exp_rev) != cur_rev:
        raise ApprovalEngineError(
            409,
            "CASE_REVISION_MISMATCH",
            "Hồ sơ Robot vừa được cập nhật ở phiên hoặc tab khác. Vui lòng tải lại dữ liệu mới nhất.",
            {
                "currentRevision": cur_rev,
                "expectedRevision": int(exp_rev),
                "serverCase": serialize_robot_case_for_user(rcase, real_user, db),
            },
        )
    return cur_rev


def _validate_birth_year(raw_val) -> object:
    if raw_val in ("", None):
        return ""
    if isinstance(raw_val, bool):
        raise ApprovalEngineError(422, "INVALID_BIRTH_YEAR", "Năm sinh phải là số nguyên từ 1900 đến hiện tại.")
    try:
        yr = int(str(raw_val).strip())
    except (ValueError, TypeError):
        raise ApprovalEngineError(422, "INVALID_BIRTH_YEAR", "Năm sinh phải là số nguyên từ 1900 đến hiện tại.")
    max_yr = now_vn().year + 1
    if yr < 1900 or yr > max_yr:
        raise ApprovalEngineError(422, "INVALID_BIRTH_YEAR", f"Năm sinh phải nằm trong khoảng 1900–{max_yr}.")
    return yr


def _validate_gender(raw_gender) -> str:
    txt = str(raw_gender or "").strip()
    if txt in ("", "Nam", "Nữ"):
        return txt
    raise ApprovalEngineError(422, "INVALID_GENDER", "Giới tính chỉ chấp nhận 'Nam', 'Nữ' hoặc để trống.")


def _validate_surgeon_id(db: dict, raw_sid, *, required: bool = False) -> tuple:
    if raw_sid in ("", None):
        if required:
            raise ApprovalEngineError(422, "SURGEON_REQUIRED", "Vui lòng chọn Phẫu thuật viên chính.")
        return None, ""
    if not is_pos_int(raw_sid):
        raise ApprovalEngineError(422, "INVALID_SURGEON", "Mã Phẫu thuật viên chính không hợp lệ.")
    sid = int(raw_sid)
    if sid in TRAINEE_STAFF_IDS:
        raise ApprovalEngineError(422, "INVALID_MAIN_SURGEON", "Bác sĩ học viên / Bác sĩ nội trú chưa xếp cột không được đứng tên BS mổ chính.")
    name = resolve_staff_name_by_id(db, sid)
    if not name:
        raise ApprovalEngineError(422, "INVALID_SURGEON", "Không tìm thấy Phẫu thuật viên trong danh sách nhân sự khoa.")
    return sid, name


def _validate_assist_surgeon(db: dict, raw_sid):
    if raw_sid in ("", None):
        return None
    if not is_pos_int(raw_sid):
        raise ApprovalEngineError(422, "INVALID_ASSISTANT_SURGEON", "Mã BS phụ mổ 1 không hợp lệ.")
    sid = int(raw_sid)
    if not resolve_staff_name_by_id(db, sid):
        raise ApprovalEngineError(422, "INVALID_ASSISTANT_SURGEON", "Không tìm thấy BS phụ mổ 1 trong danh sách nhân sự khoa.")
    return sid


def _validate_expected_timeframe(raw_val) -> str:
    val = str(raw_val or "").strip()
    if not val:
        return ""
    if not is_valid_iso_date(val):
        raise ApprovalEngineError(
            422,
            "INVALID_EXPECTED_DATE",
            "Ngày dự kiến phải chọn trên lịch hợp lệ (YYYY-MM-DD).",
        )
    return val


def _is_active_davinci_quota_case(rcase: dict, eff_from: str) -> bool:
    if not isinstance(rcase, dict) or rcase.get("isTestSandboxCase") is True:
        return False
    if rcase.get("status") not in ("da_xep_robot", "da_mo"):
        return False
    if normalize_robot_system(rcase.get("robotSystem")) != "D":
        return False
    s_date = str(rcase.get("surgeryDate") or "").strip()
    return bool(is_valid_iso_date(s_date) and s_date >= eff_from)


def _format_robot_sys_slot_label(sys_code: str, slot: str) -> str:
    s_sys = normalize_robot_system(sys_code)
    s_slot = str(slot or "").strip()
    if s_sys and s_slot:
        return f"{s_sys} · {s_slot}"
    return s_sys or s_slot or "Chưa chọn máy"


def _validate_schedule_fields(
    body: dict,
    db: dict,
    *,
    existing_case: dict = None,
    require_date_slot: bool = True,
    allow_past_date: bool = False,
    approach: str = "robot",
) -> dict:
    cfg = get_robot_config(db)
    eff_from = str((cfg.get("davinciQuota") or {}).get("effectiveFrom") or "2026-12-01")
    auto_after = str((cfg.get("davinciQuota") or {}).get("autoRetireAfter") or DAVINCI_AUTO_RETIRE_AFTER).strip()
    s_date = str(body["surgeryDate"] if "surgeryDate" in body else (existing_case or {}).get("surgeryDate") or "").strip()
    s_slot = str(body["caseSlot"] if "caseSlot" in body else (existing_case or {}).get("caseSlot") or "").strip()
    raw_sys_in = body["robotSystem"] if "robotSystem" in body else (existing_case or {}).get("robotSystem")
    raw_sys_str = str(raw_sys_in or "").strip()
    s_sys = normalize_robot_system(raw_sys_str)
    s_room = str(
        body["operatingRoom"]
        if "operatingRoom" in body
        else (existing_case or {}).get("operatingRoom") or cfg.get("defaultOperatingRoom") or "PM Robot"
    ).strip() or "PM Robot"
    s_time = str(body["surgeryTime"] if "surgeryTime" in body else (existing_case or {}).get("surgeryTime") or "").strip()
    default_dur = 120 if approach == "noisoi" else (cfg.get("defaultDurationMinutes") or 180)
    raw_dur = body["durationMinutes"] if "durationMinutes" in body else (existing_case or {}).get("durationMinutes") or default_dur

    if approach == "robot":
        if require_date_slot and (not s_date or not s_slot):
            raise ApprovalEngineError(422, "SCHEDULE_DATE_SLOT_REQUIRED", "Vui lòng chọn đầy đủ Ngày mổ dự kiến và Ca mổ (Ca 1–Ca 3, tối đa 3 ca/ngày).")
        if raw_sys_str and not s_sys:
            raise ApprovalEngineError(422, "INVALID_ROBOT_SYSTEM", "Hệ thống Robot phải là Hinotori (H) hoặc Da Vinci (D).")
        if not s_sys:
            existing_sys = normalize_robot_system((existing_case or {}).get("robotSystem"))
            if existing_sys and not (existing_sys == "D" and is_valid_iso_date(s_date) and is_valid_iso_date(auto_after) and s_date > auto_after):
                s_sys = existing_sys
            elif s_date and s_date < eff_from and is_davinci_available(cfg, target_date=s_date):
                s_sys = "D"
            else:
                s_sys = "H"
    else:
        if not s_date:
            raise ApprovalEngineError(422, "SURGERY_DATE_REQUIRED", "Vui lòng chọn Ngày mổ Nội soi dự kiến.")
        s_slot = ""
        s_sys = ""
        s_room = ""

    if s_date:
        if not is_valid_iso_date(s_date):
            raise ApprovalEngineError(422, "INVALID_SURGERY_DATE", "Ngày mổ phải theo định dạng YYYY-MM-DD.")
        if not allow_past_date and s_date < _today_vn_iso():
            raise ApprovalEngineError(422, "SURGERY_DATE_IN_PAST", "Không thể xếp lịch mổ về ngày trong quá khứ.")
    if approach == "robot" and s_slot and s_slot not in ROBOT_VALID_SLOTS:
        raise ApprovalEngineError(422, "INVALID_CASE_SLOT", f"Ca mổ phải là một trong các giá trị: {', '.join(ROBOT_VALID_SLOTS)}.")
    if s_time and not _HHMM_RE.fullmatch(s_time):
        raise ApprovalEngineError(422, "INVALID_SURGERY_TIME", "Giờ mổ dự kiến phải đúng định dạng HH:MM (24 giờ).")
    if isinstance(raw_dur, bool):
        raise ApprovalEngineError(422, "INVALID_DURATION", "Thời lượng mổ dự kiến phải là số phút dương.")
    try:
        dur_int = int(raw_dur)
    except (ValueError, TypeError):
        raise ApprovalEngineError(422, "INVALID_DURATION", "Thời lượng mổ dự kiến phải là số phút hợp lệ.")
    if dur_int < 15 or dur_int > 900:
        raise ApprovalEngineError(422, "INVALID_DURATION", "Thời lượng mổ dự kiến phải trong khoảng 15–900 phút.")

    if approach == "robot":
        valid_rooms = list(cfg.get("robotRooms") or ["PM Robot"])
        if s_room not in valid_rooms:
            raise ApprovalEngineError(422, "INVALID_OPERATING_ROOM", f"Phòng mổ Robot hợp lệ gồm: {', '.join(valid_rooms)}.")
        was_already_d = bool(
            existing_case
            and existing_case.get("status") in ("da_xep_robot", "da_mo")
            and normalize_robot_system(existing_case.get("robotSystem")) == "D"
            and is_valid_iso_date(str(existing_case.get("surgeryDate") or "").strip())
            and str(existing_case.get("surgeryDate") or "").strip() >= eff_from
        )
        old_date_ex = str((existing_case or {}).get("surgeryDate") or "").strip()
        moved_past_retire = bool(
            s_sys == "D"
            and is_valid_iso_date(s_date)
            and is_valid_iso_date(auto_after)
            and s_date > auto_after
            and (not was_already_d or s_date != old_date_ex)
        )
        if s_sys == "D" and (
            moved_past_retire
            or (s_date >= eff_from and not was_already_d and not is_davinci_available(cfg, target_date=s_date))
        ):
            raise ApprovalEngineError(
                422,
                "DAVINCI_RETIRED_OR_EXHAUSTED",
                "Hệ thống Da Vinci đã hết dụng cụ (0 ca còn lại) hoặc đã tạm ngưng hoạt động. Vui lòng chọn hệ thống Hinotori (H).",
            )

    return {
        "surgeryDate": s_date,
        "robotSystem": s_sys,
        "caseSlot": s_slot,
        "operatingRoom": s_room,
        "surgeryTime": s_time,
        "durationMinutes": dur_int,
    }


def _check_conflict_or_override(
    db: dict,
    *,
    candidate: dict,
    exclude_robot_code: str,
    exclude_surgery_id,
    body: dict,
    perms: dict,
    warnings_out: list = None,
):
    blocking, warnings, fp = check_robot_slot_conflicts_in_lock(
        db,
        candidate=candidate,
        exclude_robot_code=exclude_robot_code,
        exclude_surgery_id=exclude_surgery_id,
    )
    if isinstance(warnings_out, list):
        warnings_out.extend(warnings)
    if not blocking:
        return None

    if any(c.get("conflictType") == "ROBOT_DAILY_CAPACITY_EXCEEDED" for c in blocking):
        cand_sys = normalize_robot_system(candidate.get("robotSystem"))
        max_day = 6 if cand_sys == "H" else 3
        sys_lbl = "Hinotori" if cand_sys == "H" else ("Da Vinci" if cand_sys == "D" else "Robot")
        other_hint = "Vui lòng chọn hệ thống khác hoặc ngày khác."
        raise ApprovalEngineError(
            409,
            "ROBOT_DAILY_CAPACITY_EXCEEDED",
            f"Hệ thống {sys_lbl} đã đạt công suất tối đa {max_day} ca/ngày. {other_hint}",
            {
                "conflicts": _mask_conflict_list(blocking, perms),
                "warnings": warnings,
                "conflictFingerprint": fp,
                "canOverrideConflict": False,
            },
        )

    if body.get("confirmConflict") is True:
        if not perms.get("canOverrideConflict"):
            raise ApprovalEngineError(
                403,
                "CONFLICT_OVERRIDE_FORBIDDEN",
                "Chỉ Ban Chủ nhiệm hoặc Điều phối viên Robot mới có quyền xác nhận xếp trùng khung giờ.",
                {
                    "conflicts": _mask_conflict_list(blocking, perms),
                    "conflictFingerprint": fp,
                },
            )
        reason = str(body.get("conflictOverrideReason") or "").strip()
        if len(reason) < 5:
            raise ApprovalEngineError(
                422,
                "CONFLICT_OVERRIDE_REASON_REQUIRED",
                "Vui lòng nhập lý do xác nhận xếp trùng lịch (tối thiểu 5 ký tự).",
                {
                    "conflicts": _mask_conflict_list(blocking, perms),
                    "conflictFingerprint": fp,
                },
            )
        exp_fp = str(body.get("expectedConflictFingerprint") or "").strip()
        if not exp_fp or exp_fp != fp:
            raise ApprovalEngineError(
                409,
                "CONFLICT_FINGERPRINT_MISMATCH",
                "Tình trạng trùng lịch vừa thay đổi trong lúc bạn thao tác. Vui lòng kiểm tra lại danh sách ca trùng.",
                {
                    "conflicts": _mask_conflict_list(blocking, perms),
                    "conflictFingerprint": fp,
                },
            )
        return {
            "at": now_vn_iso(),
            "by": perms.get("username") or "",
            "reason": reason,
            "fingerprint": fp,
            "conflictsCount": len(blocking),
        }

    raise ApprovalEngineError(
        409,
        "SCHEDULE_SLOT_CONFLICT",
        "Khung giờ hoặc hệ thống / phòng mổ Robot đang có ca trùng lịch.",
        {
            "conflicts": _mask_conflict_list(blocking, perms),
            "warnings": warnings,
            "conflictFingerprint": fp,
            "canOverrideConflict": bool(perms.get("canOverrideConflict")),
        },
    )


def _ensure_single_active_surgery_invariant(db: dict, rcase: dict, active_sid: int):
    code = _robot_code_of(rcase)
    surgeries = db.setdefault("surgeries", [])
    trash = db.setdefault("surgeriesTrash", [])
    arch = db.setdefault("surgeriesArchivedInactive", [])

    found_idx = -1
    for i, s in enumerate(surgeries):
        if isinstance(s, dict) and s.get("id") == active_sid:
            found_idx = i
            break
    if found_idx < 0:
        raise ApprovalEngineError(500, "LINKED_SURGERY_INVARIANT_ERROR", "Không tìm thấy ca hoạt động sau khi đồng bộ.")

    kept_surgeries = []
    for s in surgeries:
        if isinstance(s, dict) and s.get("id") != active_sid and str(s.get("robotCaseId") or "").strip() == code:
            s_copy = copy.deepcopy(s)
            s_copy["archivedInactiveAt"] = now_vn_iso()
            s_copy["archivedReason"] = "duplicate_active_link_cleanup"
            arch.append(s_copy)
        else:
            kept_surgeries.append(s)
    db["surgeries"] = kept_surgeries
    db["surgeriesTrash"] = [t for t in trash if not (isinstance(t, dict) and t.get("id") == active_sid)]
    db["surgeriesArchivedInactive"] = [a for a in arch if not (isinstance(a, dict) and a.get("id") == active_sid)]


def _upsert_active_linked_surgery(
    db: dict,
    rcase: dict,
    *,
    catalog: dict,
    cfg: dict,
    actor_username: str,
    event_label: str,
) -> tuple:
    """
    Shared engine upsert when a case enters or updates while in `da_xep_robot` or `da_xep_noisoi`.
    NEVER grants `approval.status = 'approved'`.
    Returns (active_surgery_ref, linked_surgery_op_dict).
    """
    code = _robot_code_of(rcase)
    canon_sid = rcase.get("canonicalSurgeryId")
    surgeries = db.setdefault("surgeries", [])
    trash = db.setdefault("surgeriesTrash", [])
    arch = db.setdefault("surgeriesArchivedInactive", [])

    existing = None
    origin = None
    if is_pos_int(canon_sid):
        for s in surgeries:
            if isinstance(s, dict) and s.get("id") == int(canon_sid):
                existing = s
                origin = "surgeries"
                break
        if existing is None:
            for t in trash:
                if isinstance(t, dict) and t.get("id") == int(canon_sid):
                    existing = t
                    origin = "surgeriesTrash"
                    break
        if existing is None:
            for a in arch:
                if isinstance(a, dict) and a.get("id") == int(canon_sid):
                    existing = a
                    origin = "surgeriesArchivedInactive"
                    break

    if isinstance(existing, dict):
        old_snap = copy.deepcopy(existing)
        merged = build_robot_surgery_payload(rcase, existing_surgery=existing)
        for del_k in ("deletedAt", "deletedBy", "deletedReason", "archivedInactiveAt", "archivedInactiveBy", "archivedReason", "episodeSuperseded"):
            merged.pop(del_k, None)

        if cfg.get("sandboxOnlyMode") is True and merged.get("isTestSandboxCase") is not True:
            for k in APPROVAL_METADATA_FIELDS_TO_STRIP:
                merged.pop(k, None)
        else:
            apply_tier_a_and_schedule_invalidation(merged, old_snap, catalog, db, cfg)
            if origin != "surgeries" and (merged.get("approval") or {}).get("status") == "approved":
                merged["approval"]["status"] = "reapproval_required"
                merged["approval"]["approvedSnapshot"] = None
        if rcase.get("gender"):
            merged["gender"] = rcase["gender"]

        if origin == "surgeries":
            for idx, item in enumerate(surgeries):
                if isinstance(item, dict) and item.get("id") == merged["id"]:
                    surgeries[idx] = merged
                    break
        else:
            db["surgeriesTrash"] = [t for t in trash if not (isinstance(t, dict) and t.get("id") == merged["id"])]
            db["surgeriesArchivedInactive"] = [a for a in arch if not (isinstance(a, dict) and a.get("id") == merged["id"])]
            surgeries.append(merged)
        sid = int(merged["id"])
    else:
        sid = allocate_next_surgery_id(db)
        draft = build_robot_surgery_payload(rcase, existing_surgery=None)
        draft["id"] = sid
        saved_rc_id = draft.get("robotCaseId")
        saved_meta = copy.deepcopy(draft.get("robotSyncMeta"))
        merged = initialize_new_surgery_record(draft, catalog, db)
        merged["id"] = sid
        merged["robotCaseId"] = saved_rc_id
        merged["robotSyncMeta"] = saved_meta
        stamp_badge_fields(merged)
        surgeries.append(merged)

    _ensure_single_active_surgery_invariant(db, rcase, sid)
    rcase["canonicalSurgeryId"] = sid
    rcase["activeLinkedSurgeryId"] = sid
    rcase["linkState"] = "active"
    rcase.setdefault("linkedSurgeryHistory", []).append({
        "surgeryId": sid,
        "episodeId": int(rcase.get("episodeId", 1) or 1),
        "event": event_label,
        "at": now_vn_iso(),
        "by": actor_username,
    })
    revs = db.setdefault("_revisions", {})
    revs["surgeries"] = int(revs.get("surgeries", 1)) + 1
    revs["surgeriesTrash"] = int(revs.get("surgeriesTrash", 1)) + 1
    sync_robot_surgeries_to_weekly_schedules(db)
    return merged, {"op": "upsert_active", "record": copy.deepcopy(merged)}


def _append_or_replace_linked_op(linked_ops: list, op_item: dict | None) -> None:
    if not isinstance(op_item, dict):
        return
    rec = op_item.get("record") if isinstance(op_item.get("record"), dict) else None
    rid = rec.get("id") if isinstance(rec, dict) else None
    if is_pos_int(rid) and op_item.get("op") == "upsert_active":
        for idx, existing in enumerate(linked_ops):
            if (
                isinstance(existing, dict)
                and existing.get("op") == "upsert_active"
                and isinstance(existing.get("record"), dict)
                and existing["record"].get("id") == rid
            ):
                linked_ops[idx] = op_item
                return
    linked_ops.append(op_item)


def _sync_linked_surgery_revision_meta(db: dict, rcase: dict, *, now_iso: str = None):
    """Keeps active surgeries[].robotSyncMeta.robotCaseRevision synchronized with rcase['caseRevision']."""
    if not isinstance(rcase, dict):
        return None
    code = _robot_code_of(rcase)
    cand_id = rcase.get("activeLinkedSurgeryId") or rcase.get("canonicalSurgeryId")
    surg = None
    for s in (db.get("surgeries") or []):
        if not isinstance(s, dict):
            continue
        if is_pos_int(cand_id) and s.get("id") == int(cand_id):
            surg = s
            break
        if code and str(s.get("robotCaseId") or "").strip() == code:
            surg = s
            break
    if not isinstance(surg, dict):
        return None
    target_rev = int(rcase.get("caseRevision", 1) or 1)
    meta = surg.get("robotSyncMeta")
    if not isinstance(meta, dict):
        meta = {}
        surg["robotSyncMeta"] = meta
    if meta.get("robotCaseRevision") == target_rev:
        return None
    meta["robotCaseRevision"] = target_rev
    meta["syncedAt"] = now_iso or now_vn_iso()
    revs = db.setdefault("_revisions", {})
    revs["surgeries"] = int(revs.get("surgeries", 1) or 1) + 1
    return {"op": "upsert_active", "record": copy.deepcopy(surg)}


def _move_active_surgery_to_trash(
    db: dict,
    rcase: dict,
    *,
    actor_username: str,
    deleted_reason: str,
    event_label: str,
):
    code = _robot_code_of(rcase)
    surgeries = db.setdefault("surgeries", [])
    trash = db.setdefault("surgeriesTrash", [])
    target = None
    kept = []
    for s in surgeries:
        if not isinstance(s, dict):
            continue
        is_match = (
            (is_pos_int(rcase.get("activeLinkedSurgeryId")) and s.get("id") == rcase.get("activeLinkedSurgeryId"))
            or (is_pos_int(rcase.get("canonicalSurgeryId")) and s.get("id") == rcase.get("canonicalSurgeryId"))
            or (code and str(s.get("robotCaseId") or "").strip() == code)
        )
        if is_match and target is None:
            target = copy.deepcopy(s)
        elif not is_match:
            kept.append(s)

    rcase["activeLinkedSurgeryId"] = None
    if target is None:
        if is_pos_int(rcase.get("canonicalSurgeryId")):
            rcase["linkState"] = "trashed_link"
        return None

    target["deletedAt"] = now_vn_iso()
    target["deletedBy"] = actor_username
    target["deletedReason"] = deleted_reason
    target["robotCaseId"] = code
    sid = target.get("id")
    db["surgeries"] = kept
    db["surgeriesTrash"] = [t for t in trash if not (isinstance(t, dict) and t.get("id") == sid)]
    db["surgeriesTrash"].append(target)

    rcase["canonicalSurgeryId"] = sid
    rcase["linkState"] = "trashed_link"
    rcase.setdefault("linkedSurgeryHistory", []).append({
        "surgeryId": sid,
        "episodeId": int(rcase.get("episodeId", 1) or 1),
        "event": event_label,
        "reason": deleted_reason,
        "at": now_vn_iso(),
        "by": actor_username,
    })
    revs = db.setdefault("_revisions", {})
    revs["surgeries"] = int(revs.get("surgeries", 1)) + 1
    revs["surgeriesTrash"] = int(revs.get("surgeriesTrash", 1)) + 1
    sync_robot_surgeries_to_weekly_schedules(db)
    return {"op": "move_to_trash", "record": copy.deepcopy(target)}


def _archive_linked_surgery_inactive(
    db: dict,
    rcase: dict,
    *,
    actor_username: str,
    reason: str,
    superseded: bool = False,
):
    code = _robot_code_of(rcase)
    canon_sid = rcase.get("canonicalSurgeryId")
    surgeries = db.setdefault("surgeries", [])
    trash = db.setdefault("surgeriesTrash", [])
    arch = db.setdefault("surgeriesArchivedInactive", [])

    found = None
    for s in surgeries:
        if isinstance(s, dict) and ((is_pos_int(canon_sid) and s.get("id") == canon_sid) or (code and str(s.get("robotCaseId") or "").strip() == code)):
            found = copy.deepcopy(s)
            break
    if found is None:
        for t in trash:
            if isinstance(t, dict) and ((is_pos_int(canon_sid) and t.get("id") == canon_sid) or (code and str(t.get("robotCaseId") or "").strip() == code)):
                found = copy.deepcopy(t)
                break

    if found is None:
        if superseded:
            rcase["episodeId"] = int(rcase.get("episodeId", 1) or 1) + 1
            rcase["canonicalSurgeryId"] = None
            rcase["activeLinkedSurgeryId"] = None
            rcase["linkState"] = "none"
        return None

    sid = found.get("id")
    found["archivedInactiveAt"] = now_vn_iso()
    found["archivedInactiveBy"] = actor_username
    found["archivedReason"] = reason
    if superseded:
        found["episodeSuperseded"] = True
    db["surgeries"] = [s for s in surgeries if not (isinstance(s, dict) and s.get("id") == sid)]
    db["surgeriesTrash"] = [t for t in trash if not (isinstance(t, dict) and t.get("id") == sid)]
    db["surgeriesArchivedInactive"] = [a for a in arch if not (isinstance(a, dict) and a.get("id") == sid)]
    db["surgeriesArchivedInactive"].append(found)

    rcase["activeLinkedSurgeryId"] = None
    rcase.setdefault("linkedSurgeryHistory", []).append({
        "surgeryId": sid,
        "episodeId": int(rcase.get("episodeId", 1) or 1),
        "event": "episode_superseded" if superseded else "archived_inactive",
        "at": now_vn_iso(),
        "by": actor_username,
    })
    if superseded:
        rcase["episodeId"] = int(rcase.get("episodeId", 1) or 1) + 1
        rcase["canonicalSurgeryId"] = None
        rcase["linkState"] = "none"
    else:
        rcase["linkState"] = "inactive_archived"

    revs = db.setdefault("_revisions", {})
    revs["surgeries"] = int(revs.get("surgeries", 1)) + 1
    revs["surgeriesTrash"] = int(revs.get("surgeriesTrash", 1)) + 1
    sync_robot_surgeries_to_weekly_schedules(db)
    return {"op": "archive_inactive", "record": copy.deepcopy(found)}


def _build_wal_spec(
    *,
    action: str,
    rcase: dict,
    rev_before: int,
    rev_after: int,
    linked_ops: list = None,
    config_rec: dict = None,
    summary_extra: dict = None,
    record_ref: dict = None,
    committed_notifications: list = None,
    surgery_id: int = None,
) -> dict:
    code = _robot_code_of(rcase) if isinstance(rcase, dict) else None
    is_sbx = bool(rcase.get("isTestSandboxCase") is True) if isinstance(rcase, dict) else (bool(record_ref.get("isTestSandboxCase") is True) if isinstance(record_ref, dict) else False)
    patch = {"patchKind": "robot_tx"}
    if isinstance(rcase, dict):
        patch["robotCaseRecords"] = [copy.deepcopy(rcase)]
    if linked_ops:
        patch["linkedSurgeryOps"] = copy.deepcopy(linked_ops)
    if isinstance(config_rec, dict):
        patch["robotConfigRecord"] = copy.deepcopy(config_rec)
    summary = {
        "robotCaseCode": code,
        "statusAfter": rcase.get("status") if isinstance(rcase, dict) else None,
        "isTestSandboxCase": is_sbx,
        **(summary_extra or {}),
    }
    out = {
        "action": action,
        "surgeryId": rcase.get("canonicalSurgeryId") if isinstance(rcase, dict) else surgery_id,
        "caseRevBefore": rev_before,
        "caseRevAfter": rev_after,
        "summary": summary,
        "committedStatePatch": patch,
    }
    if isinstance(record_ref, dict):
        out["recordRef"] = record_ref
    if committed_notifications:
        out["committedNotifications"] = copy.deepcopy(committed_notifications)
    return out


def migrate_robot_cases_v2(db: dict, catalog: dict = None, cfg: dict = None, sf_mod=None) -> dict:
    """
    Idempotent v2 migration (FEAT-243):
      - Ensures default coordinators include vcnguyen and lvhoan (when present in auth/staff).
      - Maps legacy robotCases statuses to v2 5-step statuses (`cho_xep_tu_van`, `da_xep_robot`, `khong_dong_y_mo`).
      - Converts legacy `xuat_vien_cho` cases (`RB-2026-0001`, `RB-2026-0002`) into `da_xep_robot`
        with `inpatientState='xuat_vien_cho'` AND restores their linked surgeries from surgeriesTrash
        back to active `surgeries[]` so slots stay reserved & visible on Weekly Schedule.
    Returns dict {changedCases, linkedOps, configRecord, configChanged}.
    """
    changed_cases = []
    linked_ops = []
    config_changed = False
    now_iso = now_vn_iso()

    raw_cfg = (db or {}).get("robotConfig")
    rcfg = get_robot_config(db)
    raw_ver = int(raw_cfg.get("robotConfigSchemaVersion") or 1) if isinstance(raw_cfg, dict) else 0
    if raw_ver < 2:
        auth_users = ((sf_mod._load_auth() or {}).get("users") or {}) if (sf_mod and hasattr(sf_mod, "_load_auth")) else {}
        coords = list(rcfg.get("coordinators") or [])
        for req_u in ("vcnguyen", "lvhoan"):
            if req_u not in coords and (not auth_users or (isinstance(auth_users.get(req_u), dict) and auth_users[req_u].get("disabled") is not True)):
                coords.append(req_u)
        rcfg["coordinators"] = coords
        rcfg["robotConfigSchemaVersion"] = 2
        db["robotConfig"] = rcfg
        config_changed = True
    if raw_ver < 3:
        rcfg["sharedSingleRobotSystem"] = False
        rcfg["robotConfigSchemaVersion"] = 3
        db["robotConfig"] = rcfg
        config_changed = True

    for rc in (db.get("robotCases") or []):
        if not isinstance(rc, dict):
            continue
        if rc.get("status") == "archived_deleted":
            continue
        cur_st = str(rc.get("status") or "").strip()
        needs_mig = int(rc.get("schemaVersion") or 1) < 2 or cur_st in ROBOT_LEGACY_STATUSES
        if not needs_mig:
            continue

        if cur_st in ("tu_van", "cho_xep_lich"):
            rc["status"] = "cho_xep_tu_van"
            rc["consultOutcome"] = "pending"
            rc["inpatientState"] = "noi_tru"
            rc["scheduledApproach"] = ""
        elif cur_st == "tu_choi":
            rc["status"] = "khong_dong_y_mo"
            rc["consultOutcome"] = "khong_mo"
            rc["refusalReason"] = rc.get("refusalReason") or "ly_do_khac"
            rc["inpatientState"] = "noi_tru"
            rc["scheduledApproach"] = ""
        elif cur_st in ("cho_duyet_tien_phau", "cho_duyet_luu_vien", "cho_mo"):
            rc["status"] = "da_xep_robot"
            rc["consultOutcome"] = "robot"
            rc["scheduledApproach"] = "robot"
            rc["scheduledSurgeryType"] = "robot"
            if rc.get("inpatientState") not in ROBOT_INPATIENT_STATES:
                rc["inpatientState"] = "noi_tru"
            if catalog is not None and cfg is not None and is_valid_iso_date(rc.get("surgeryDate")):
                _, s_op = _upsert_active_linked_surgery(
                    db,
                    rc,
                    catalog=catalog,
                    cfg=cfg,
                    actor_username="system:migrate_v2",
                    event_label="robot_migrate_v2_active",
                )
                linked_ops.append(s_op)
        elif cur_st == "xuat_vien_cho":
            rc["status"] = "da_xep_robot"
            rc["consultOutcome"] = "robot"
            rc["scheduledApproach"] = "robot"
            rc["scheduledSurgeryType"] = "robot"
            rc["inpatientState"] = "xuat_vien_cho"
            rc.setdefault("plannedReadmitDate", "")
            if catalog is not None and cfg is not None and is_valid_iso_date(rc.get("surgeryDate")):
                _, s_op = _upsert_active_linked_surgery(
                    db,
                    rc,
                    catalog=catalog,
                    cfg=cfg,
                    actor_username="system:migrate_v2",
                    event_label="robot_migrate_v2_restore_wait",
                )
                linked_ops.append(s_op)
        elif cur_st == "hoan_mo":
            rc.setdefault("consultOutcome", "robot")
            rc.setdefault("scheduledApproach", "robot")
            rc["inpatientState"] = "noi_tru"
        elif cur_st == "da_mo":
            rc.setdefault("consultOutcome", "robot")
            rc.setdefault("scheduledApproach", "robot")
            rc.setdefault("inpatientState", "noi_tru")
        elif cur_st == "can_nhac":
            rc["consultOutcome"] = "can_nhac"
            rc.setdefault("inpatientState", "noi_tru")

        if not rc.get("createdByName"):
            rc["createdByName"] = _staff_display_name(db, rc.get("createdByStaffId"), rc.get("createdByUsername") or "")
        rc.setdefault("labsReadyConfirmed", True)
        rc.setdefault("indicationType", "robot_hoac_noisoi")
        rc.setdefault("consultedByStaffId", CHIEF_STAFF_ID)
        rc.setdefault("consultedByName", _staff_display_name(db, CHIEF_STAFF_ID, "TS. BSCKII. Nguyễn Phú Hữu"))
        rc.setdefault("consultRound", 1)
        rc.setdefault("inpatientState", "noi_tru")
        rc["schemaVersion"] = 2
        rc["migratedV2At"] = now_iso
        rc["caseRevision"] = int(rc.get("caseRevision", 1) or 1) + 1
        rc["updatedAt"] = now_iso
        if rc.get("status") in (ROBOT_ACTIVE_SCHEDULE_STATUSES | {"da_mo"}):
            sync_op = _sync_linked_surgery_revision_meta(db, rc, now_iso=now_iso)
            _append_or_replace_linked_op(linked_ops, sync_op)
        changed_cases.append(copy.deepcopy(rc))

    revs = db.setdefault("_revisions", {})
    if config_changed:
        revs["robotConfig"] = int(revs.get("robotConfig", 1)) + 1
    if changed_cases:
        revs["robotCases"] = int(revs.get("robotCases", 1)) + 1

    return {
        "changedCases": changed_cases,
        "linkedOps": linked_ops,
        "configRecord": copy.deepcopy(db.get("robotConfig")) if config_changed else None,
        "configChanged": config_changed,
    }


def _needs_lazy_rollover(db: dict, today_str: str) -> bool:
    raw_cfg = (db or {}).get("robotConfig")
    robot_cfg = get_robot_config(db)
    if not isinstance(raw_cfg, dict) or int(raw_cfg.get("robotConfigSchemaVersion") or 1) < 3:
        return True
    archive_days = int(robot_cfg.get("trashAutoArchiveDays") or 14)
    now_utc = datetime.now(timezone.utc)
    today_dt = datetime.strptime(today_str, "%Y-%m-%d").date() if is_valid_iso_date(today_str) else None
    existing_dedups = {
        n.get("dedupKey")
        for n in (db.get("notifications") or [])
        if isinstance(n, dict) and n.get("dedupKey")
    }

    for rc in (db.get("robotCases") or []):
        if not isinstance(rc, dict):
            continue
        st = rc.get("status")
        if st != "archived_deleted" and (int(rc.get("schemaVersion") or 1) < 2 or st in ROBOT_LEGACY_STATUSES):
            return True
        if st in ROBOT_ACTIVE_SCHEDULE_STATUSES and is_valid_iso_date(rc.get("surgeryDate")) and rc["surgeryDate"] < today_str:
            return True
        if (
            today_dt is not None
            and st in ROBOT_ACTIVE_SCHEDULE_STATUSES
            and rc.get("inpatientState") == "xuat_vien_cho"
            and is_valid_iso_date(rc.get("plannedReadmitDate"))
        ):
            r_dt = datetime.strptime(rc["plannedReadmitDate"], "%Y-%m-%d").date()
            diff_d = (r_dt - today_dt).days
            code = _robot_code_of(rc)
            if 0 <= diff_d <= 2 and f"readmit:{code}:{rc['plannedReadmitDate']}" not in existing_dedups:
                return True
        if st == "da_xoa":
            dt_del = parse_iso_dt(rc.get("deletedAt"))
            if dt_del is not None and (now_utc - dt_del).total_seconds() > archive_days * 86400:
                return True
    for item in (db.get("surgeriesTrash") or []):
        if isinstance(item, dict) and str(item.get("robotCaseId") or "").strip():
            dt_del = parse_iso_dt(item.get("deletedAt"))
            if dt_del is not None and (now_utc - dt_del).total_seconds() > archive_days * 86400:
                return True
    return False


def _build_lazy_rollover_tx(sf_mod):
    def _apply_lazy_rollover_tx(*, db: dict, body: dict, real_user: dict, actor: dict, catalog: dict, cfg: dict):
        today_str = str(body.get("todayVn") or _today_vn_iso())
        now_iso = now_vn_iso()
        now_utc = datetime.now(timezone.utc)
        robot_cfg = get_robot_config(db)
        archive_days = int(robot_cfg.get("trashAutoArchiveDays") or 14)

        mig = migrate_robot_cases_v2(db, catalog=catalog, cfg=cfg, sf_mod=sf_mod)
        rolled_cases = []
        linked_ops = list(mig["linkedOps"])
        changed_records = list(mig["changedCases"])
        emitted_notifs = []

        rc_by_code = {}
        for rc in (db.get("robotCases") or []):
            if isinstance(rc, dict) and _robot_code_of(rc):
                rc_by_code[_robot_code_of(rc)] = rc

        # 1. Auto-rollover scheduled Robot/Laparoscopic cases -> da_mo ONLY when surgeryDate < today_vn
        for rc in (db.get("robotCases") or []):
            if not isinstance(rc, dict):
                continue
            if rc.get("status") in ROBOT_ACTIVE_SCHEDULE_STATUSES and is_valid_iso_date(rc.get("surgeryDate")) and rc["surgeryDate"] < today_str:
                rc["status"] = "da_mo"
                rc["completionSource"] = "auto_date_rollover"
                rc["rolledOverAt"] = now_iso
                rc["caseRevision"] = int(rc.get("caseRevision", 1) or 1) + 1
                rc["updatedAt"] = now_iso
                rc["updatedBy"] = "system:auto_date_rollover"
                sync_op = _sync_linked_surgery_revision_meta(db, rc, now_iso=now_iso)
                _append_or_replace_linked_op(linked_ops, sync_op)
                rolled_cases.append(_robot_code_of(rc))
                changed_records.append(copy.deepcopy(rc))

        # 2. Idempotent readmission reminders (0..2 days before plannedReadmitDate)
        today_dt = datetime.strptime(today_str, "%Y-%m-%d").date() if is_valid_iso_date(today_str) else None
        if today_dt is not None:
            coord_ids = _coordinator_staff_ids(db, sf_mod)
            for rc in (db.get("robotCases") or []):
                if not isinstance(rc, dict):
                    continue
                if rc.get("status") not in ROBOT_ACTIVE_SCHEDULE_STATUSES:
                    continue
                if rc.get("inpatientState") != "xuat_vien_cho":
                    continue
                p_date = str(rc.get("plannedReadmitDate") or "").strip()
                if not is_valid_iso_date(p_date):
                    continue
                r_dt = datetime.strptime(p_date, "%Y-%m-%d").date()
                diff_d = (r_dt - today_dt).days
                if 0 <= diff_d <= 2:
                    code = _robot_code_of(rc)
                    dkey = f"readmit:{code}:{p_date}"
                    targets = ([rc.get("createdByStaffId")] if is_pos_int(rc.get("createdByStaffId")) else []) + coord_ids
                    msg = f"Nhắc hẹn nhập viện lại ({_fmt_vi_date(p_date)}) chuẩn bị mổ {_fmt_vi_date(rc.get('surgeryDate'))} · {_room_label(rc.get('wardRoom'))} ({code})."
                    notes = build_robot_handoff_notifications(
                        db,
                        rc,
                        actor_staff_id=0,
                        event_id=dkey,
                        notif_type="robot_readmit_reminder",
                        message=msg,
                        recipient_staff_ids=targets,
                        dedup_key=dkey,
                        include_actor=True,
                    )
                    if notes:
                        emitted_notifs.extend(notes)

        if emitted_notifs:
            db.setdefault("notifications", []).extend(copy.deepcopy(emitted_notifs))
            revs_n = db.setdefault("_revisions", {})
            revs_n["notifications"] = int(revs_n.get("notifications", 1)) + 1

        # 3. Archive expired surgeriesTrash with robotCaseId & da_xoa robotCases (> trashAutoArchiveDays)
        trash = db.get("surgeriesTrash") or []
        kept_trash = []
        arch_list = db.setdefault("surgeriesArchivedInactive", [])
        arch_ids = {a.get("id") for a in arch_list if isinstance(a, dict) and is_pos_int(a.get("id"))}
        touched_trash = False
        for item in trash:
            if not isinstance(item, dict):
                continue
            rc_code = str(item.get("robotCaseId") or "").strip()
            if not rc_code:
                kept_trash.append(item)
                continue
            dt_del = parse_iso_dt(item.get("deletedAt"))
            if dt_del is not None and (now_utc - dt_del).total_seconds() > archive_days * 86400:
                arch_item = copy.deepcopy(item)
                arch_item["archivedInactiveAt"] = now_iso
                sid = arch_item.get("id")
                if is_pos_int(sid) and sid not in arch_ids:
                    arch_list.append(arch_item)
                    arch_ids.add(sid)
                linked_ops.append({"op": "archive_inactive", "record": arch_item})
                rc = rc_by_code.get(rc_code)
                if isinstance(rc, dict):
                    if rc.get("status") == "da_xoa":
                        rc["status"] = "archived_deleted"
                        rc["archivedAt"] = now_iso
                    if rc.get("canonicalSurgeryId") == sid:
                        rc["linkState"] = "inactive_archived"
                    rc["caseRevision"] = int(rc.get("caseRevision", 1) or 1) + 1
                    changed_records.append(copy.deepcopy(rc))
                touched_trash = True
            else:
                kept_trash.append(item)

        if touched_trash:
            db["surgeriesTrash"] = kept_trash

        for rc in (db.get("robotCases") or []):
            if isinstance(rc, dict) and rc.get("status") == "da_xoa":
                dt_del = parse_iso_dt(rc.get("deletedAt"))
                if dt_del is not None and (now_utc - dt_del).total_seconds() > archive_days * 86400:
                    rc["status"] = "archived_deleted"
                    rc["archivedAt"] = now_iso
                    rc["caseRevision"] = int(rc.get("caseRevision", 1) or 1) + 1
                    changed_records.append(copy.deepcopy(rc))

        if not changed_records and not linked_ops and not mig["configChanged"] and not emitted_notifs:
            return {
                "httpStatus": 200,
                "skipDbWrite": True,
                "response": {"ok": True, "rolledOverCodes": [], "archivedCount": 0, "migratedCount": 0},
                "wal": None,
            }

        revs = db.setdefault("_revisions", {})
        if changed_records:
            revs["robotCases"] = int(revs.get("robotCases", 1)) + 1
        if touched_trash:
            revs["surgeriesTrash"] = int(revs.get("surgeriesTrash", 1)) + 1

        dedup_rc = {}
        for rc in changed_records:
            dedup_rc[_robot_code_of(rc)] = rc
        rc_list = list(dedup_rc.values())

        return {
            "httpStatus": 200,
            "response": {
                "ok": True,
                "rolledOverCodes": rolled_cases,
                "archivedCount": len([x for x in linked_ops if x.get("op") == "archive_inactive"]),
                "migratedCount": len(mig["changedCases"]),
            },
            "wal": {
                "action": "robot_auto_rollover",
                "surgeryId": None,
                "caseRevBefore": None,
                "caseRevAfter": None,
                "summary": {
                    "rolledOverCodes": rolled_cases,
                    "migratedCount": len(mig["changedCases"]),
                    "reminderCount": len(emitted_notifs),
                    "isTestSandboxCase": False,
                },
                "committedStatePatch": {
                    "patchKind": "robot_tx",
                    "robotCaseRecords": rc_list,
                    "linkedSurgeryOps": linked_ops,
                    **({"robotConfigRecord": mig["configRecord"]} if mig["configRecord"] else {}),
                },
                **({"committedNotifications": copy.deepcopy(emitted_notifs)} if emitted_notifs else {}),
            },
        }
    return _apply_lazy_rollover_tx


def _validate_coordinator_usernames(sf_mod, db: dict, coordinators: list) -> tuple:
    auth = sf_mod._load_auth() or {}
    users = auth.get("users") or {}
    staff_ids = {s.get("id") for s in (db.get("staff") or []) if isinstance(s, dict) and is_pos_int(s.get("id"))}
    cleaned = []
    seen = set()
    invalid = []
    for raw_u in coordinators:
        u = str(raw_u or "").strip().lower()
        if not u or u in seen:
            continue
        u_obj = users.get(u)
        if not isinstance(u_obj, dict) or u_obj.get("disabled") is True:
            invalid.append(u)
            continue
        sid = u_obj.get("staffId")
        if is_pos_int(sid) and staff_ids and int(sid) not in staff_ids:
            invalid.append(u)
            continue
        seen.add(u)
        cleaned.append(u)
    return cleaned, invalid


def ensure_robot_bootstrapped(sf_mod) -> dict:
    """
    Safely initializes robotConfig, robotCases, surgeriesArchivedInactive, _revisions.robotCases,
    and runs idempotent v2 migration under _DB_LOCK_FILE without printing PHI.
    """
    os.makedirs(sf_mod.DATA_DIR, exist_ok=True)
    if not os.path.exists(sf_mod.DATA_FILE):
        _atomic_write_json(sf_mod.DATA_FILE, {}, compact=True)

    lock_fd = open(sf_mod._DB_LOCK_FILE, "a+")
    try:
        fcntl.flock(lock_fd, fcntl.LOCK_EX)
        with open(sf_mod.DATA_FILE, "r", encoding="utf-8") as rf:
            db = json.load(rf)

        journal_rep = reconcile_dual_journals_and_db(db, sf_mod.DATA_DIR)
        changed = journal_rep.get("replayedEvents", 0) > 0 or journal_rep.get("replayedAttributionEvents", 0) > 0

        if not isinstance(db.get("robotConfig"), dict):
            cfg = copy.deepcopy(DEFAULT_ROBOT_CONFIG)
            valid_coords, _ = _validate_coordinator_usernames(sf_mod, db, cfg["coordinators"])
            if valid_coords:
                cfg["coordinators"] = valid_coords
            db["robotConfig"] = cfg
            changed = True
        if not isinstance(db.get("robotCases"), list):
            db["robotCases"] = []
            changed = True
        if not isinstance(db.get("surgeriesArchivedInactive"), list):
            db["surgeriesArchivedInactive"] = []
            changed = True
        revs = db.setdefault("_revisions", {})
        if not is_pos_int(revs.get("robotCases")):
            revs["robotCases"] = 1
            changed = True

        catalog = load_procedure_catalog(sf_mod.DATA_DIR, sf_mod.BASE_DIR)
        ap_cfg = get_approval_config(db)
        mig = migrate_robot_cases_v2(db, catalog=catalog, cfg=ap_cfg, sf_mod=sf_mod)
        if mig["changedCases"] or mig["linkedOps"] or mig["configChanged"]:
            changed = True

        if changed:
            db["_lastModified"] = datetime.now().isoformat()
            _atomic_write_json(sf_mod.DATA_FILE, db, compact=True)

        return {"bootstrapped": changed, "robotCasesCount": len(db.get("robotCases") or []), "migratedV2": len(mig["changedCases"])}
    finally:
        fcntl.flock(lock_fd, fcntl.LOCK_UN)
        lock_fd.close()


def register_robot_schedule_routes(app, sf_mod):
    def _run_wal_tx(**kwargs):
        runner = app.extensions.get("ptdtt_run_domain_wal_tx")
        if not callable(runner):
            raise RuntimeError("ptdtt_run_domain_wal_tx is not registered; register_surgery_approval_routes must run first")
        kwargs.setdefault("enforce_canary_gate", False)
        return runner(**kwargs)

    lazy_rollover_handler = _build_lazy_rollover_tx(sf_mod)

    # ───────────────────────── Bootstrap & Read ─────────────────────────

    @app.route("/api/robot/bootstrap", methods=["GET"])
    def get_robot_bootstrap():
        os.makedirs(sf_mod.DATA_DIR, exist_ok=True)
        if not os.path.exists(sf_mod.DATA_FILE):
            _atomic_write_json(sf_mod.DATA_FILE, {}, compact=True)

        today_str = _today_vn_iso()

        def _build_bootstrap_response(db_live, real_user_live):
            perms = _extended_robot_permissions(real_user_live, db_live)
            allow_sbx = bool(perms.get("canAccessSandbox"))
            raw_cases = db_live.get("robotCases") or []
            visible_cases = []
            linked_sids = set()
            linked_codes = set()
            for rc in raw_cases:
                if not isinstance(rc, dict):
                    continue
                if rc.get("isTestSandboxCase") is not True:
                    if is_pos_int(rc.get("canonicalSurgeryId")):
                        linked_sids.add(int(rc["canonicalSurgeryId"]))
                    if is_pos_int(rc.get("activeLinkedSurgeryId")):
                        linked_sids.add(int(rc["activeLinkedSurgeryId"]))
                    if _robot_code_of(rc):
                        linked_codes.add(_robot_code_of(rc))
                if rc.get("status") == "archived_deleted":
                    continue
                if rc.get("isTestSandboxCase") is True and not allow_sbx:
                    continue
                visible_cases.append(serialize_robot_case_for_user(rc, real_user_live, db_live))

            historical_robot = []
            unlinked_future_robot = []
            for s in (db_live.get("surgeries") or []):
                if not _is_robot_surgery(s):
                    continue
                if s.get("isTestSandboxCase") is True:
                    continue
                sid = s.get("id")
                s_rc_code = str(s.get("robotCaseId") or "").strip()
                if (is_pos_int(sid) and int(sid) in linked_sids) or (s_rc_code and s_rc_code in linked_codes) or s_rc_code:
                    continue
                s_date = str(s.get("date") or "").strip()
                row = {
                    "id": sid,
                    "patientName": s.get("patientName") or "",
                    "birthYear": s.get("birthYear") or "",
                    "gender": s.get("gender") or "",
                    "admissionId": s.get("admissionId") or "",
                    "diagnosis": s.get("diagnosis") or "",
                    "method": s.get("method") or "",
                    "approachType": s.get("approachType") or "",
                    "surgeryType": s.get("surgeryType") or "",
                    "robotSystem": normalize_robot_system(
                        s.get("robotSystem")
                        or ((s.get("robotSyncMeta") or {}).get("robotSystem") if isinstance(s.get("robotSyncMeta"), dict) else "")
                    ),
                    "robotCaseSlot": str(
                        s.get("robotCaseSlot")
                        or ((s.get("robotSyncMeta") or {}).get("caseSlot") if isinstance(s.get("robotSyncMeta"), dict) else "")
                        or ""
                    ).strip(),
                    "mainSurgeon": s.get("mainSurgeon"),
                    "mainSurgeonName": resolve_staff_name_by_id(db_live, s.get("mainSurgeon")),
                    "assistSurgeon1": s.get("assistSurgeon1"),
                    "assistSurgeon2": s.get("assistSurgeon2"),
                    "assistSurgeon3": s.get("assistSurgeon3"),
                    "assistSurgeon4": s.get("assistSurgeon4"),
                    "date": s_date,
                    "surgeryTime": s.get("surgeryTime") or "",
                    "duration": s.get("duration") or 180,
                    "isFirstCase": bool(s.get("isFirstCase")),
                    "approvalStatus": ((s.get("approval") or {}).get("status") if isinstance(s.get("approval"), dict) else None),
                }
                if is_valid_iso_date(s_date) and s_date < today_str:
                    historical_robot.append(row)
                else:
                    unlinked_future_robot.append(row)

            surgeons = [
                {
                    "id": st.get("id"),
                    "name": st.get("name") or "",
                    "role": st.get("role") or "",
                    "title": st.get("title") or "",
                }
                for st in (db_live.get("staff") or [])
                if isinstance(st, dict)
                and is_pos_int(st.get("id"))
                and int(st["id"]) not in TRAINEE_STAFF_IDS
                and (
                    "bác sĩ" in str(st.get("role") or "").lower()
                    or "trưởng khoa" in str(st.get("role") or "").lower()
                    or "phó trưởng khoa" in str(st.get("role") or "").lower()
                )
            ]

            rcfg_now = get_robot_config(db_live)
            staff_accounts = []
            if perms.get("canConfigureCoordinators"):
                auth_data = sf_mod._load_auth() or {}
                users_map = auth_data.get("users") or {}
                coord_set = set(rcfg_now.get("coordinators") or [])
                for uname, uinfo in sorted(users_map.items()):
                    if not isinstance(uinfo, dict) or uinfo.get("disabled") is True:
                        continue
                    role_lc = str(uinfo.get("role") or "").lower()
                    if (
                        "bác sĩ" in role_lc
                        or "bs " in role_lc
                        or role_lc == "bs"
                        or "trưởng" in role_lc
                        or "phó" in role_lc
                        or uinfo.get("isAdmin")
                        or uinfo.get("isSuperAdmin")
                        or uname.lower() in coord_set
                    ):
                        staff_accounts.append({
                            "username": uname,
                            "name": uinfo.get("name") or "",
                            "title": uinfo.get("title") or "",
                            "role": uinfo.get("role") or "",
                            "staffId": uinfo.get("staffId") or 0,
                        })

            my_uname = perms["username"]
            my_cases = [c for c in visible_cases if c.get("createdByUsername") == my_uname and not c.get("isTestSandboxCase")]
            real_vis = [c for c in visible_cases if not c.get("isTestSandboxCase")]
            my_action_counts = {
                "needScheduleConsult": sum(1 for c in real_vis if c.get("status") in ("cho_xep_tu_van", "can_nhac")),
                "needDecideConsult": sum(1 for c in real_vis if c.get("status") == "da_xep_tu_van"),
                "myCasesDecided": sum(1 for c in my_cases if c.get("status") in ("da_xep_robot", "da_xep_noisoi", "khong_dong_y_mo", "can_nhac")),
                "upcomingReadmit": sum(1 for c in real_vis if c.get("status") in ROBOT_ACTIVE_SCHEDULE_STATUSES and c.get("inpatientState") == "xuat_vien_cho"),
            }

            return jsonify({
                "ok": True,
                "todayVn": today_str,
                "permissions": perms,
                "robotConfig": rcfg_now,
                "robotSystems": copy.deepcopy(rcfg_now.get("robotSystems") or ROBOT_SYSTEM_META),
                "davinciSummary": get_davinci_quota_summary(db_live, rcfg_now),
                "cases": visible_cases,
                "myActionCounts": my_action_counts,
                "historicalRobotSurgeries": historical_robot,
                "unlinkedFutureRobotSurgeries": unlinked_future_robot,
                "surgeons": surgeons,
                "consultants": _build_robot_consultants_catalog(db_live),
                "admittingDoctors": _build_admitting_doctors_catalog(db_live, today_str),
                "staffAccounts": staff_accounts,
                "wardRooms": list(ROBOT_WARD_ROOMS),
                "refusalReasons": ROBOT_REFUSAL_REASONS,
                "postponeReasons": ROBOT_POSTPONE_REASONS,
                "validSlots": list(ROBOT_VALID_SLOTS),
                "validSystems": list(ROBOT_VALID_SYSTEMS),
                "robotCasesRevision": int((db_live.get("_revisions") or {}).get("robotCases", 1)),
                "configRevision": int((db_live.get("_revisions") or {}).get("robotConfig", 1)),
                "schedulesRevision": int((db_live.get("_revisions") or {}).get("schedules", 1)),
                "version": sf_mod._get_file_version(),
            }), 200

        lock_fd = open(sf_mod._DB_LOCK_FILE, "a+")
        need_rollover = False
        try:
            fcntl.flock(lock_fd, fcntl.LOCK_EX)
            with open(sf_mod.DATA_FILE, "r", encoding="utf-8") as rf:
                db = json.load(rf)
            reconcile_dual_journals_and_db(db, sf_mod.DATA_DIR)
            real_user = resolve_live_user_fail_closed(
                request.headers.get("Authorization", ""),
                sf_mod._verify_jwt,
                sf_mod.AUTH_FILE,
                db,
                sf_mod._save_auth,
                http_method=request.method,
                request_path=request.path,
            )
            need_rollover = _needs_lazy_rollover(db, today_str)
            if not need_rollover:
                return _build_bootstrap_response(db, real_user)
        except ApprovalEngineError as e:
            return jsonify(e.to_dict()), e.status_code
        finally:
            fcntl.flock(lock_fd, fcntl.LOCK_UN)
            lock_fd.close()

        _run_wal_tx(
            action_key="robot_auto_rollover",
            enforce_canary_gate=False,
            require_build_header=False,
            body_override={"todayVn": today_str},
            handler_fn=lazy_rollover_handler,
        )

        lock_fd = open(sf_mod._DB_LOCK_FILE, "a+")
        try:
            fcntl.flock(lock_fd, fcntl.LOCK_EX)
            with open(sf_mod.DATA_FILE, "r", encoding="utf-8") as rf:
                db = json.load(rf)
            reconcile_dual_journals_and_db(db, sf_mod.DATA_DIR)
            real_user = resolve_live_user_fail_closed(
                request.headers.get("Authorization", ""),
                sf_mod._verify_jwt,
                sf_mod.AUTH_FILE,
                db,
                sf_mod._save_auth,
                http_method=request.method,
                request_path=request.path,
            )
            return _build_bootstrap_response(db, real_user)
        except ApprovalEngineError as e:
            return jsonify(e.to_dict()), e.status_code
        finally:
            fcntl.flock(lock_fd, fcntl.LOCK_UN)
            lock_fd.close()

    # ───────────────────────── Create Cases & Consults ─────────────────────────

    @app.route("/api/robot/cases", methods=["POST"])
    def create_robot_case():
        body_raw = request.get_json(force=True, silent=True) or {}
        action = str(body_raw.get("action") or "create_consult").strip()
        if action not in ("create_consult", "create_case"):
            return jsonify({"error": f"Hành động tạo ca không hợp lệ: {action}.", "code": "INVALID_ACTION"}), 422

        def _tx(*, db, body, real_user, actor, catalog, cfg):
            perms = _extended_robot_permissions(real_user, db)
            is_sbx = bool(body.get("isTestSandboxCase") is True)
            if is_sbx and not perms["canAccessSandbox"]:
                raise ApprovalEngineError(403, "SANDBOX_FORBIDDEN", "Chỉ Super Admin mới được phép tạo ca Robot giả lập [TEST].")

            common_fields = {
                "action",
                "patientName",
                "birthYear",
                "gender",
                "phone",
                "admissionId",
                "diagnosis",
                "robotProcedure",
                "dvktEntryId",
                "dvktCode",
                "dvktOfficialName",
                "procedureClass",
                "mainSurgeonId",
                "assistSurgeon1",
                "assistSurgeon2",
                "assistSurgeon3",
                "assistSurgeon4",
                "wardRoom",
                "labsReadyConfirmed",
                "indicationType",
                "expectedTimeframe",
                "consultNote",
                "consultedByStaffId",
                "note",
                "isTestSandboxCase",
                "admissionSource",
                "admittingDoctorType",
                "admittingDoctorId",
                "admittingDoctorName",
            }
            sched_fields = {
                "surgeryDate",
                "robotSystem",
                "caseSlot",
                "operatingRoom",
                "surgeryTime",
                "durationMinutes",
                "confirmConflict",
                "conflictOverrideReason",
                "expectedConflictFingerprint",
            }
            if action == "create_consult":
                if not perms["canCreateConsult"]:
                    raise ApprovalEngineError(403, "ROBOT_CONSULT_FORBIDDEN", "Chỉ Bác sĩ trong khoa mới có quyền gửi bệnh nhân tư vấn phẫu thuật.")
                _validate_allowed_fields(body, common_fields)
            else:
                if not perms["canDirectCreateCase"]:
                    raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Chỉ Ban Chủ nhiệm hoặc Điều phối viên Robot mới được tạo trực tiếp ca lịch mổ Robot.")
                _validate_allowed_fields(body, common_fields | sched_fields)

            patient_name = normalize_patient_name_upper(str(body.get("patientName") or ""))
            if not patient_name:
                raise ApprovalEngineError(422, "PATIENT_NAME_REQUIRED", "Vui lòng nhập họ tên bệnh nhân.")
            if is_sbx and "[test]" not in patient_name.lower():
                patient_name = f"[TEST] {patient_name}"

            ward_room = _normalize_ward_room(body.get("wardRoom"), required=(action == "create_consult"))
            labs_ok = body.get("labsReadyConfirmed")
            if action == "create_consult" and labs_ok is not True:
                raise ApprovalEngineError(422, "LABS_CONFIRMATION_REQUIRED", "Vui lòng xác nhận bệnh nhân đã đủ xét nghiệm tiền phẫu & có chỉ định PT Nội soi/Robot.")

            ind_type = str(body.get("indicationType") or "robot_hoac_noisoi").strip()
            if ind_type not in ROBOT_INDICATION_TYPES:
                ind_type = "robot_hoac_noisoi"

            birth_year = _validate_birth_year(body.get("birthYear"))
            gender = _validate_gender(body.get("gender"))
            phone = normalize_phone_vn(body.get("phone"), required=False)
            adm_source_info = _normalize_admission_source_and_doctor(db, body)
            admission_id = str(body.get("admissionId") or "").strip()
            diagnosis = str(body.get("diagnosis") or "").strip()
            robot_proc = str(body.get("robotProcedure") or "").strip()
            if action == "create_consult" and not diagnosis:
                raise ApprovalEngineError(422, "DIAGNOSIS_REQUIRED", "Vui lòng nhập chẩn đoán bệnh nhân.")
            dvkt_info = resolve_robot_dvkt_from_catalog(
                catalog,
                dvkt_entry_id=str(body.get("dvktEntryId") or "").strip(),
                method=robot_proc,
                diagnosis=diagnosis,
            )

            raw_sid = body.get("mainSurgeonId")
            if action == "create_consult" and raw_sid in ("", None):
                raw_sid = CHIEF_STAFF_ID
            surgeon_id, surgeon_name = _validate_surgeon_id(db, raw_sid, required=True)
            assist1 = _validate_assist_surgeon(db, body.get("assistSurgeon1"))
            assist2 = _validate_assist_surgeon(db, body.get("assistSurgeon2"))
            assist3 = _validate_assist_surgeon(db, body.get("assistSurgeon3"))
            assist4 = _validate_assist_surgeon(db, body.get("assistSurgeon4"))
            if any(x is not None for x in (assist1, assist2, assist3, assist4)) and not can_edit_robot_assistants(real_user):
                raise ApprovalEngineError(403, "ROBOT_ASSIST_EDITOR_REQUIRED", "Chỉ BS Minh và Ban Chủ nhiệm Khoa mới có quyền phân công Phụ 1–4 ca mổ Robot.")

            code = _next_robot_code(db, is_sandbox=is_sbx)
            now_iso = now_vn_iso()
            uname = perms["username"]
            creator_display = format_doctor_full_name(actor) or _staff_display_name(db, perms["staffId"], uname)
            cons_sid, cons_full, _ = _resolve_consultant_staff(db, body.get("consultedByStaffId"), default_staff_id=CHIEF_STAFF_ID)

            rcase = {
                "schemaVersion": 2,
                "robotCaseCode": code,
                "soNV": code,
                "status": "cho_xep_tu_van",
                "patientName": patient_name,
                "birthYear": birth_year,
                "gender": gender,
                "phone": phone,
                "admissionId": admission_id,
                "wardRoom": ward_room,
                "admissionSource": adm_source_info["admissionSource"],
                "admittingDoctorType": adm_source_info["admittingDoctorType"],
                "admittingDoctorId": adm_source_info["admittingDoctorId"],
                "admittingDoctorName": adm_source_info["admittingDoctorName"],
                "labsReadyConfirmed": bool(labs_ok is not False),
                "indicationType": ind_type,
                "diagnosis": diagnosis,
                "robotProcedure": robot_proc,
                "dvktEntryId": dvkt_info["dvktEntryId"],
                "dvktCode": dvkt_info["dvktCode"],
                "dvktOfficialName": dvkt_info["dvktOfficialName"],
                "procedureClass": dvkt_info["procedureClass"],
                "mainSurgeonId": surgeon_id,
                "mainSurgeonName": surgeon_name,
                "assistSurgeon1": assist1,
                "assistSurgeon2": assist2,
                "assistSurgeon3": assist3,
                "assistSurgeon4": assist4,
                "expectedTimeframe": _validate_expected_timeframe(body.get("expectedTimeframe")),
                "consultDate": "",
                "consultSession": "",
                "consultScheduledAt": None,
                "consultScheduledBy": None,
                "consultScheduledByName": "",
                "consultScheduleNote": "",
                "consultRound": 1,
                "consultOutcome": "pending",
                "consultedByStaffId": cons_sid,
                "consultedByName": cons_full,
                "consultDecidedAt": None,
                "consultDecidedByUsername": None,
                "consultDecidedByName": "",
                "refusalReason": "",
                "consultNote": str(body.get("consultNote") or "").strip(),
                "scheduledApproach": "",
                "scheduledSurgeryType": "",
                "surgeryDate": "",
                "robotSystem": "",
                "caseSlot": "",
                "operatingRoom": get_robot_config(db).get("defaultOperatingRoom") or "PM Robot",
                "surgeryTime": "",
                "durationMinutes": int(get_robot_config(db).get("defaultDurationMinutes") or 180),
                "inpatientState": "noi_tru",
                "plannedReadmitDate": "",
                "note": str(body.get("note") or "").strip(),
                "canonicalSurgeryId": None,
                "activeLinkedSurgeryId": None,
                "episodeId": 1,
                "linkState": "none",
                "linkedSurgeryHistory": [],
                "caseRevision": 1,
                "isTestSandboxCase": is_sbx,
                "createdAt": now_iso,
                "createdByUsername": uname,
                "createdByStaffId": perms["staffId"],
                "createdByName": creator_display,
                "updatedAt": now_iso,
                "updatedBy": uname,
            }

            override_audit = None
            sched_warnings = []
            linked_ops = []
            rec_ref = None
            committed_notifs = []

            if action == "create_consult":
                coord_ids = _coordinator_staff_ids(db, sf_mod)
                msg = f"BN mới tại {_room_label(ward_room)} chờ xếp lịch tư vấn ({code}) — Người gửi: {creator_display}."
                committed_notifs = build_robot_handoff_notifications(
                    db,
                    rcase,
                    actor_staff_id=perms["staffId"],
                    event_id=f"rbt_req:{code}:v1",
                    notif_type="robot_consult_requested",
                    message=msg,
                    recipient_staff_ids=coord_ids,
                )
                if committed_notifs:
                    db.setdefault("notifications", []).extend(copy.deepcopy(committed_notifs))
                    db.setdefault("_revisions", {})["notifications"] = int(db.get("_revisions", {}).get("notifications", 1)) + 1
            else:
                sched = _validate_schedule_fields(body, db, require_date_slot=True, allow_past_date=False, approach="robot")
                if any(x is not None for x in (assist1, assist2, assist3, assist4)):
                    a1, a2, a3, a4 = validate_robot_assistants_and_conflicts(
                        db,
                        surgery_date=sched["surgeryDate"],
                        main_surgeon_id=surgeon_id,
                        assist_ids=[assist1, assist2, assist3, assist4],
                    )
                    rcase["assistSurgeon1"], rcase["assistSurgeon2"], rcase["assistSurgeon3"], rcase["assistSurgeon4"] = a1, a2, a3, a4
                rcase.update(sched)
                override_audit = _check_conflict_or_override(
                    db,
                    candidate=rcase,
                    exclude_robot_code=code,
                    exclude_surgery_id=None,
                    body=body,
                    perms=perms,
                    warnings_out=sched_warnings,
                )
                if override_audit:
                    rcase["conflictOverrideHistory"] = [override_audit]
                rcase["status"] = "da_xep_robot"
                rcase["consultOutcome"] = "robot"
                rcase["scheduledApproach"] = "robot"
                rcase["scheduledSurgeryType"] = "robot"
                rcase["consultDecidedAt"] = now_iso
                rcase["consultDecidedByUsername"] = uname
                rcase["consultDecidedByName"] = creator_display
                db.setdefault("robotCases", []).append(rcase)
                eff_from = str((get_robot_config(db).get("davinciQuota") or {}).get("effectiveFrom") or "2026-12-01")
                if _is_active_davinci_quota_case(rcase, eff_from):
                    adjust_davinci_remaining_in_lock(db, -1)
                rec_ref, s_op = _upsert_active_linked_surgery(
                    db,
                    rcase,
                    catalog=catalog,
                    cfg=cfg,
                    actor_username=uname,
                    event_label="robot_direct_create",
                )
                linked_ops.append(s_op)

            if action == "create_consult":
                db.setdefault("robotCases", []).append(rcase)
            revs = db.setdefault("_revisions", {})
            revs["robotCases"] = int(revs.get("robotCases", 1)) + 1

            return {
                "httpStatus": 201,
                "response": {
                    "ok": True,
                    "case": copy.deepcopy(rcase),
                    "overrideAudit": override_audit,
                    "warnings": sched_warnings,
                    "dutyWarnings": compute_robot_assist_truc_bv_warnings(
                        db,
                        surgery_date=str(rcase.get("surgeryDate") or "").strip(),
                        case_slot=resolve_robot_case_slot(rcase),
                        assist_ids=[rcase.get("assistSurgeon1"), rcase.get("assistSurgeon2"), rcase.get("assistSurgeon3"), rcase.get("assistSurgeon4")],
                    ) if rcase.get("status") == "da_xep_robot" else [],
                    "davinciSummary": get_davinci_quota_summary(db, get_robot_config(db)),
                    "schedulesRevision": int((revs or {}).get("schedules", 1)),
                },
                "wal": _build_wal_spec(
                    action="robot_case_created",
                    rcase=rcase,
                    rev_before=0,
                    rev_after=1,
                    linked_ops=linked_ops,
                    summary_extra={"createAction": action},
                    record_ref=rec_ref,
                    committed_notifications=committed_notifs,
                ),
            }

        return _run_wal_tx(
            action_key=f"robot_{action}",
            response_post_serializer=_mask_robot_response_payload,
            handler_fn=_tx,
        )

    @app.route("/api/robot/cases/link-surgery", methods=["POST"])
    def link_existing_surgery_to_robot():
        def _tx(*, db, body, real_user, actor, catalog, cfg):
            perms = _extended_robot_permissions(real_user, db)
            if not perms["canLinkExistingSurgery"]:
                raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Chỉ Ban Chủ nhiệm hoặc Điều phối viên Robot mới có quyền liên kết ca mổ sẵn có.")

            _validate_allowed_fields(body, {"action", "surgeryId", "phone", "robotSystem", "caseSlot", "operatingRoom", "wardRoom", "note", "expectedSurgeryRevision"})
            act = str(body.get("action") or "link_existing_surgery").strip()
            if act != "link_existing_surgery":
                raise ApprovalEngineError(422, "INVALID_ACTION", "Action phải là link_existing_surgery.")

            sid = body.get("surgeryId")
            if not is_pos_int(sid):
                raise ApprovalEngineError(422, "SURGERY_ID_REQUIRED", "Thiếu mã ca mổ hợp lệ (surgeryId).")
            sid = int(sid)

            surg = next((s for s in (db.get("surgeries") or []) if isinstance(s, dict) and s.get("id") == sid), None)
            if surg is None:
                raise ApprovalEngineError(404, "SURGERY_NOT_FOUND", f"Không tìm thấy ca mổ #{sid} trên Lịch mổ tuần hoạt động.")
            if not _is_robot_surgery(surg):
                raise ApprovalEngineError(422, "NOT_ROBOT_SURGERY", f"Ca mổ #{sid} không phải phẫu thuật Robot.")
            if surg.get("robotCaseId"):
                raise ApprovalEngineError(409, "SURGERY_ALREADY_LINKED", f"Ca mổ #{sid} đã liên kết với hồ sơ Robot {surg['robotCaseId']}.")
            if surg.get("isTestSandboxCase") is True and not perms["canAccessSandbox"]:
                raise ApprovalEngineError(403, "SANDBOX_FORBIDDEN", "Không có quyền liên kết ca sandbox.")

            if "expectedSurgeryRevision" in body and body.get("expectedSurgeryRevision") is not None:
                exp_srev = body.get("expectedSurgeryRevision")
                cur_srev = int(surg.get("caseRevision", 1) or 1)
                if not is_strict_int(exp_srev) or int(exp_srev) != cur_srev:
                    raise ApprovalEngineError(409, "SURGERY_REVISION_MISMATCH", "Ca mổ trên Lịch mổ tuần vừa thay đổi — vui lòng tải lại.")

            existing_link = next(
                (rc for rc in (db.get("robotCases") or []) if isinstance(rc, dict) and rc.get("canonicalSurgeryId") == sid),
                None,
            )
            if existing_link is not None:
                raise ApprovalEngineError(409, "SURGERY_ALREADY_LINKED", f"Ca mổ #{sid} đã tồn tại liên kết {_robot_code_of(existing_link)}.")

            phone = normalize_phone_vn(body.get("phone"), required=False)
            slot = str(body.get("caseSlot") or ("Ca 1" if surg.get("isFirstCase") else "Ca 2")).strip()
            if slot not in ROBOT_VALID_SLOTS:
                raise ApprovalEngineError(422, "INVALID_CASE_SLOT", "Ca mổ không hợp lệ (Ca 1–Ca 3, tối đa 3 ca/ngày).")
            rcfg = get_robot_config(db)
            eff_from = str((rcfg.get("davinciQuota") or {}).get("effectiveFrom") or "2026-12-01")
            auto_after = str((rcfg.get("davinciQuota") or {}).get("autoRetireAfter") or DAVINCI_AUTO_RETIRE_AFTER).strip()
            s_date = str(surg.get("date") or "").strip()
            raw_sys_in = body["robotSystem"] if "robotSystem" in body else (surg.get("robotSystem") or ((surg.get("robotSyncMeta") or {}).get("robotSystem") if isinstance(surg.get("robotSyncMeta"), dict) else ""))
            raw_sys_str = str(raw_sys_in or "").strip()
            r_sys = normalize_robot_system(raw_sys_str)
            if raw_sys_str and not r_sys:
                raise ApprovalEngineError(422, "INVALID_ROBOT_SYSTEM", "Hệ thống Robot phải là Hinotori (H) hoặc Da Vinci (D).")
            if not r_sys:
                r_sys = "D" if (s_date and s_date < eff_from and is_davinci_available(rcfg, target_date=s_date)) else "H"
            was_surg_dq = (
                not bool(surg.get("isTestSandboxCase") is True)
                and normalize_robot_system(surg.get("robotSystem")) == "D"
                and is_valid_iso_date(s_date)
                and s_date >= eff_from
            )
            past_retire = bool(r_sys == "D" and is_valid_iso_date(s_date) and is_valid_iso_date(auto_after) and s_date > auto_after)
            if r_sys == "D" and (past_retire or (is_valid_iso_date(s_date) and s_date >= eff_from and not was_surg_dq and not is_davinci_available(rcfg, target_date=s_date))):
                raise ApprovalEngineError(422, "DAVINCI_RETIRED_OR_EXHAUSTED", "Hệ thống Da Vinci đã hết dụng cụ hoặc đã tạm ngưng hoạt động. Vui lòng chọn hệ thống Hinotori (H).")

            room = str(body.get("operatingRoom") or rcfg.get("defaultOperatingRoom") or "PM Robot").strip()
            ward_room = _normalize_ward_room(body.get("wardRoom"), required=False)

            is_sbx = bool(surg.get("isTestSandboxCase") is True)
            code = _next_robot_code(db, is_sandbox=is_sbx)
            now_iso = now_vn_iso()
            uname = perms["username"]
            actor_name = format_doctor_full_name(actor) or _staff_display_name(db, perms["staffId"], uname)
            today_str = _today_vn_iso()
            is_hist = bool(is_valid_iso_date(s_date) and s_date < today_str)

            surg_dvkt = resolve_robot_dvkt_from_catalog(
                catalog,
                dvkt_entry_id=str(surg.get("dvktEntryId") or "").strip(),
                method=str(surg.get("method") or "").strip(),
                diagnosis=str(surg.get("diagnosis") or "").strip(),
            )
            rcase = {
                "schemaVersion": 2,
                "robotCaseCode": code,
                "soNV": code,
                "status": "da_mo" if is_hist else "da_xep_robot",
                "completionSource": "linked_historical" if is_hist else None,
                "patientName": normalize_patient_name_upper(str(surg.get("patientName") or "")),
                "birthYear": surg.get("birthYear") if is_pos_int(surg.get("birthYear")) else "",
                "gender": str(surg.get("gender") or ""),
                "phone": phone,
                "admissionId": str(surg.get("admissionId") or "").strip(),
                "wardRoom": ward_room,
                "labsReadyConfirmed": True,
                "indicationType": "uu_tien_robot",
                "diagnosis": str(surg.get("diagnosis") or "").strip(),
                "robotProcedure": str(surg.get("method") or "").strip(),
                "dvktEntryId": surg_dvkt["dvktEntryId"],
                "dvktCode": surg_dvkt["dvktCode"],
                "dvktOfficialName": surg_dvkt["dvktOfficialName"],
                "procedureClass": surg_dvkt["procedureClass"],
                "mainSurgeonId": surg.get("mainSurgeon"),
                "mainSurgeonName": resolve_staff_name_by_id(db, surg.get("mainSurgeon")),
                "assistSurgeon1": surg.get("assistSurgeon1") if is_pos_int(surg.get("assistSurgeon1")) else None,
                "assistSurgeon2": surg.get("assistSurgeon2") if is_pos_int(surg.get("assistSurgeon2")) else None,
                "assistSurgeon3": surg.get("assistSurgeon3") if is_pos_int(surg.get("assistSurgeon3")) else None,
                "assistSurgeon4": surg.get("assistSurgeon4") if is_pos_int(surg.get("assistSurgeon4")) else None,
                "consultOutcome": "robot",
                "consultedByStaffId": CHIEF_STAFF_ID,
                "consultedByName": _staff_display_name(db, CHIEF_STAFF_ID, "TS. BSCKII. Nguyễn Phú Hữu"),
                "consultDecidedAt": now_iso,
                "consultDecidedByUsername": uname,
                "consultDecidedByName": actor_name,
                "scheduledApproach": "robot",
                "scheduledSurgeryType": "robot",
                "surgeryDate": s_date,
                "robotSystem": r_sys,
                "caseSlot": slot,
                "operatingRoom": room,
                "surgeryTime": str(surg.get("surgeryTime") or "").strip(),
                "durationMinutes": int(surg.get("duration") or 180),
                "inpatientState": "noi_tru",
                "plannedReadmitDate": "",
                "note": str(body.get("note") or "").strip(),
                "canonicalSurgeryId": sid,
                "activeLinkedSurgeryId": sid,
                "episodeId": 1,
                "linkState": "active",
                "linkedSurgeryHistory": [{
                    "surgeryId": sid,
                    "episodeId": 1,
                    "event": "link_existing_surgery",
                    "at": now_iso,
                    "by": uname,
                }],
                "caseRevision": 1,
                "isTestSandboxCase": is_sbx,
                "createdAt": now_iso,
                "createdByUsername": uname,
                "createdByStaffId": perms["staffId"],
                "createdByName": actor_name,
                "updatedAt": now_iso,
                "updatedBy": uname,
            }

            surg["surgeryType"] = "robot"
            surg["approachType"] = "robot"
            surg["robotCaseId"] = code
            surg["robotSystem"] = r_sys
            surg["robotCaseSlot"] = slot
            surg["isFirstCase"] = (slot == "Ca 1")
            surg["robotSyncMeta"] = {
                "scheduledApproach": "robot",
                "robotSystem": r_sys,
                "operatingRoom": room,
                "caseSlot": slot,
                "wardRoom": ward_room,
                "inpatientState": "noi_tru",
                "plannedReadmitDate": "",
                "consultOutcome": "robot",
                "createdByName": actor_name,
                "robotCaseRevision": 1,
                "syncedAt": now_iso,
            }
            if _is_active_davinci_quota_case(rcase, eff_from) and not was_surg_dq:
                adjust_davinci_remaining_in_lock(db, -1)

            db.setdefault("robotCases", []).append(rcase)
            revs = db.setdefault("_revisions", {})
            revs["robotCases"] = int(revs.get("robotCases", 1)) + 1
            revs["surgeries"] = int(revs.get("surgeries", 1)) + 1
            sync_robot_surgeries_to_weekly_schedules(db)

            return {
                "httpStatus": 201,
                "response": {
                    "ok": True,
                    "case": copy.deepcopy(rcase),
                    "linkedSurgeryId": sid,
                    "davinciSummary": get_davinci_quota_summary(db, get_robot_config(db)),
                    "schedulesRevision": int(revs.get("schedules", 1)),
                },
                "wal": _build_wal_spec(
                    action="robot_linked_existing_surgery",
                    rcase=rcase,
                    rev_before=0,
                    rev_after=1,
                    linked_ops=[{"op": "upsert_active", "record": copy.deepcopy(surg)}],
                    summary_extra={"linkedSurgeryId": sid},
                ),
            }

        return _run_wal_tx(
            action_key="robot_link_existing_surgery",
            response_post_serializer=_mask_robot_response_payload,
            handler_fn=_tx,
        )

    # ───────────────────────── State Transitions & Edits ─────────────────────────

    @app.route("/api/robot/cases/<robot_code>", methods=["PATCH"])
    def update_robot_case(robot_code: str):
        body_raw = request.get_json(force=True, silent=True) or {}
        action = str(body_raw.get("action") or "").strip()

        def _tx(*, db, body, real_user, actor, catalog, cfg):
            perms = _extended_robot_permissions(real_user, db)
            rcase = _find_robot_case(db, robot_code)
            if rcase is None or rcase.get("status") == "archived_deleted":
                raise ApprovalEngineError(404, "ROBOT_CASE_NOT_FOUND", f"Không tìm thấy hồ sơ Robot {robot_code}.")
            if rcase.get("isTestSandboxCase") is True and not perms["canAccessSandbox"]:
                raise ApprovalEngineError(404, "ROBOT_CASE_NOT_FOUND", f"Không tìm thấy hồ sơ Robot {robot_code}.")

            if not action:
                raise ApprovalEngineError(422, "ACTION_REQUIRED", "Thiếu tham số action.")

            rev_before = _enforce_case_occ(rcase, body, real_user, db)
            cur_status = rcase.get("status")
            rcfg_pre = get_robot_config(db)
            eff_from = str((rcfg_pre.get("davinciQuota") or {}).get("effectiveFrom") or "2026-12-01")
            was_in_dq = _is_active_davinci_quota_case(rcase, eff_from)
            was_scheduled_unoperated = (cur_status == "da_xep_robot" and was_in_dq)
            now_iso = now_vn_iso()
            uname = perms["username"]
            actor_name = format_doctor_full_name(actor) or _staff_display_name(db, perms["staffId"], uname)
            code = _robot_code_of(rcase)
            linked_ops = []
            rec_ref = None
            override_audit = None
            sched_warnings = []
            committed_notifs = []

            if action == "schedule_consult":
                _validate_allowed_fields(body, {"action", "expectedRevision", "consultDate", "consultSession", "consultScheduleNote", "consultedByStaffId"})
                if not perms["canScheduleConsult"]:
                    raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Chỉ Bác sĩ tư vấn Robot, Điều phối viên hoặc Ban Chủ nhiệm mới được xếp lịch tư vấn phẫu thuật.")
                if cur_status not in ("cho_xep_tu_van", "da_xep_tu_van", "can_nhac"):
                    raise ApprovalEngineError(409, "INVALID_STATE_TRANSITION", f"Không thể xếp lịch tư vấn từ trạng thái {cur_status}.")
                c_date = str(body.get("consultDate") or "").strip()
                if not is_valid_iso_date(c_date):
                    raise ApprovalEngineError(422, "INVALID_CONSULT_DATE", "Vui lòng chọn Ngày tư vấn hợp lệ trên lịch (YYYY-MM-DD).")
                if c_date < _today_vn_iso() and not perms["isSuperAdmin"]:
                    raise ApprovalEngineError(422, "CONSULT_DATE_IN_PAST", "Không thể xếp lịch tư vấn về ngày trong quá khứ.")
                c_sess = str(body.get("consultSession") or "").strip().lower()
                if c_sess not in ROBOT_VALID_CONSULT_SESSIONS:
                    raise ApprovalEngineError(422, "INVALID_CONSULT_SESSION", "Vui lòng chọn Buổi tư vấn: Sáng hoặc Chiều.")

                raw_cons_id = body.get("consultedByStaffId") if body.get("consultedByStaffId") not in ("", None) else (rcase.get("consultedByStaffId") or CHIEF_STAFF_ID)
                cons_sid, cons_full, cons_short = _resolve_consultant_staff(db, raw_cons_id, default_staff_id=CHIEF_STAFF_ID)

                if cur_status == "can_nhac":
                    rcase["consultRound"] = int(rcase.get("consultRound") or 1) + 1
                rcase["consultedByStaffId"] = cons_sid
                rcase["consultedByName"] = cons_full
                rcase["consultDate"] = c_date
                rcase["consultSession"] = c_sess
                rcase["consultScheduledAt"] = now_iso
                rcase["consultScheduledBy"] = uname
                rcase["consultScheduledByName"] = actor_name
                if "consultScheduleNote" in body:
                    rcase["consultScheduleNote"] = str(body.get("consultScheduleNote") or "").strip()
                rcase["status"] = "da_xep_tu_van"
                rcase["consultOutcome"] = "pending"

                sess_lbl = "Sáng" if c_sess == "sang" else "Chiều"
                targets = [cons_sid]
                if is_pos_int(rcase.get("createdByStaffId")):
                    targets.append(int(rcase["createdByStaffId"]))
                msg = f"Lịch tư vấn {sess_lbl} {_fmt_vi_date(c_date)} với {cons_short} · {_room_label(rcase.get('wardRoom'))} ({code})."
                committed_notifs = build_robot_handoff_notifications(
                    db,
                    rcase,
                    actor_staff_id=perms["staffId"],
                    event_id=f"rbt_csch:{code}:v{rev_before + 1}",
                    notif_type="robot_consult_scheduled",
                    message=msg,
                    recipient_staff_ids=targets,
                )
                wal_action = "robot_consult_scheduled"

            elif action == "decide_consult":
                _validate_allowed_fields(
                    body,
                    {
                        "action",
                        "expectedRevision",
                        "decision",
                        "consultedByStaffId",
                        "surgeryDate",
                        "robotSystem",
                        "caseSlot",
                        "operatingRoom",
                        "surgeryTime",
                        "durationMinutes",
                        "mainSurgeonId",
                        "assistSurgeon1",
                        "assistSurgeon2",
                        "assistSurgeon3",
                        "assistSurgeon4",
                        "scheduledSurgeryType",
                        "robotProcedure",
                        "dvktEntryId",
                        "dvktCode",
                        "dvktOfficialName",
                        "procedureClass",
                        "refusalReason",
                        "consultNote",
                        "confirmConflict",
                        "conflictOverrideReason",
                        "expectedConflictFingerprint",
                    },
                )
                if not perms["canDecideConsult"]:
                    raise ApprovalEngineError(403, "ROBOT_DECIDE_FORBIDDEN", "Chỉ Bác sĩ tư vấn Robot (TS. Hữu, BS. An, BS. Hậu) hoặc Điều phối viên / BCN mới được chốt kết quả tư vấn.")
                if cur_status not in ("cho_xep_tu_van", "da_xep_tu_van", "can_nhac", "khong_dong_y_mo", "hoan_mo"):
                    raise ApprovalEngineError(409, "INVALID_STATE_TRANSITION", f"Không thể chốt kết quả tư vấn khi ca đang ở trạng thái {cur_status}.")

                decision = str(body.get("decision") or "").strip()
                if decision not in ("robot", "noisoi", "khong_mo", "can_nhac"):
                    raise ApprovalEngineError(422, "INVALID_CONSULT_DECISION", "Kết quả tư vấn phải là robot, noisoi, can_nhac hoặc khong_mo.")

                if "consultNote" in body:
                    rcase["consultNote"] = str(body.get("consultNote") or "").strip()
                if "robotProcedure" in body and str(body.get("robotProcedure") or "").strip():
                    rcase["robotProcedure"] = str(body.get("robotProcedure") or "").strip()

                raw_cons_id = body.get("consultedByStaffId")
                if raw_cons_id in ("", None):
                    if is_pos_int(rcase.get("consultedByStaffId")):
                        raw_cons_id = int(rcase["consultedByStaffId"])
                    elif perms.get("isConsultant") and is_pos_int(perms.get("staffId")):
                        raw_cons_id = int(perms["staffId"])
                    else:
                        raw_cons_id = CHIEF_STAFF_ID
                cons_sid, cons_full, cons_short = _resolve_consultant_staff(db, raw_cons_id, default_staff_id=CHIEF_STAFF_ID)
                rcase["consultedByStaffId"] = cons_sid
                rcase["consultedByName"] = cons_full
                rcase["consultDecidedAt"] = now_iso
                rcase["consultDecidedByUsername"] = uname
                rcase["consultDecidedByName"] = actor_name
                rcase["consultOutcome"] = decision
                rcase["caseRevision"] = rev_before + 1
                rcase["updatedAt"] = now_iso
                rcase["updatedBy"] = uname

                targets = []
                if is_pos_int(rcase.get("createdByStaffId")):
                    targets.append(int(rcase["createdByStaffId"]))
                room_lbl = _room_label(rcase.get("wardRoom"))

                if decision == "robot":
                    raw_sid = body.get("mainSurgeonId") if body.get("mainSurgeonId") not in ("", None) else (rcase.get("mainSurgeonId") or CHIEF_STAFF_ID)
                    sid, sname = _validate_surgeon_id(db, raw_sid, required=True)
                    rcase["mainSurgeonId"] = sid
                    rcase["mainSurgeonName"] = sname
                    assist_changed = False
                    for ak in ("assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4"):
                        if ak in body:
                            new_av = _validate_assist_surgeon(db, body.get(ak))
                            old_av = rcase.get(ak) if is_pos_int(rcase.get(ak)) else None
                            if new_av != old_av:
                                assist_changed = True
                            rcase[ak] = new_av
                    if assist_changed and not can_edit_robot_assistants(real_user):
                        raise ApprovalEngineError(403, "ROBOT_ASSIST_EDITOR_REQUIRED", "Chỉ BS Minh và Ban Chủ nhiệm Khoa mới có quyền phân công Phụ 1–4 ca mổ Robot.")

                    sched = _validate_schedule_fields(body, db, existing_case=rcase, require_date_slot=True, allow_past_date=False, approach="robot")
                    if any(is_pos_int(rcase.get(ak)) for ak in ("assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4")):
                        a1, a2, a3, a4 = validate_robot_assistants_and_conflicts(
                            db,
                            surgery_date=sched["surgeryDate"],
                            main_surgeon_id=rcase.get("mainSurgeonId"),
                            assist_ids=[rcase.get("assistSurgeon1"), rcase.get("assistSurgeon2"), rcase.get("assistSurgeon3"), rcase.get("assistSurgeon4")],
                        )
                        rcase["assistSurgeon1"], rcase["assistSurgeon2"], rcase["assistSurgeon3"], rcase["assistSurgeon4"] = a1, a2, a3, a4
                    override_audit = _check_conflict_or_override(
                        db,
                        candidate={**rcase, **sched},
                        exclude_robot_code=code,
                        exclude_surgery_id=rcase.get("canonicalSurgeryId"),
                        body=body,
                        perms=perms,
                        warnings_out=sched_warnings,
                    )
                    rcase.update(sched)
                    if override_audit:
                        rcase.setdefault("conflictOverrideHistory", []).append(override_audit)
                    rcase["status"] = "da_xep_robot"
                    rcase["scheduledApproach"] = "robot"
                    rcase["scheduledSurgeryType"] = "robot"
                    rcase["refusalReason"] = ""
                    dec_dvkt = resolve_robot_dvkt_from_catalog(
                        catalog,
                        dvkt_entry_id=str(body.get("dvktEntryId") if "dvktEntryId" in body else (rcase.get("dvktEntryId") or "")).strip(),
                        method=str(rcase.get("robotProcedure") or "").strip(),
                        diagnosis=str(rcase.get("diagnosis") or "").strip(),
                    )
                    for fk in ROBOT_DVKT_FIELDS:
                        rcase[fk] = dec_dvkt[fk]
                    if rcase.get("inpatientState") not in ROBOT_INPATIENT_STATES:
                        rcase["inpatientState"] = "noi_tru"

                    rec_ref, s_op = _upsert_active_linked_surgery(
                        db,
                        rcase,
                        catalog=catalog,
                        cfg=cfg,
                        actor_username=uname,
                        event_label="robot_decided_robot",
                    )
                    linked_ops.append(s_op)
                    sys_slot_lbl = _format_robot_sys_slot_label(rcase.get("robotSystem"), rcase.get("caseSlot"))
                    msg = f"{cons_short} chốt Mổ Robot {_fmt_vi_date(rcase['surgeryDate'])} ({sys_slot_lbl}) · {room_lbl} ({code})."

                elif decision == "noisoi":
                    raw_sid = body.get("mainSurgeonId")
                    sid, sname = _validate_surgeon_id(db, raw_sid, required=True)
                    rcase["mainSurgeonId"] = sid
                    rcase["mainSurgeonName"] = sname
                    if "assistSurgeon1" in body:
                        rcase["assistSurgeon1"] = _validate_assist_surgeon(db, body.get("assistSurgeon1"))
                    rcase["assistSurgeon2"] = None
                    rcase["assistSurgeon3"] = None
                    rcase["assistSurgeon4"] = None
                    s_type = str(body.get("scheduledSurgeryType") or "chuongtrinh").strip()
                    if s_type not in ("chuongtrinh", "yeucau", "bankhan"):
                        raise ApprovalEngineError(422, "INVALID_SURGERY_TYPE", "Loại phẫu thuật Nội soi phải là chuongtrinh, yeucau hoặc bankhan.")

                    sched = _validate_schedule_fields(body, db, existing_case=rcase, require_date_slot=False, allow_past_date=False, approach="noisoi")
                    rcase.update(sched)
                    rcase["status"] = "da_xep_noisoi"
                    rcase["scheduledApproach"] = "noisoi"
                    rcase["scheduledSurgeryType"] = s_type
                    rcase["refusalReason"] = ""
                    for fk in ROBOT_DVKT_FIELDS:
                        rcase[fk] = ""
                    if rcase.get("inpatientState") not in ROBOT_INPATIENT_STATES:
                        rcase["inpatientState"] = "noi_tru"

                    rec_ref, s_op = _upsert_active_linked_surgery(
                        db,
                        rcase,
                        catalog=catalog,
                        cfg=cfg,
                        actor_username=uname,
                        event_label="robot_decided_laparoscopic",
                    )
                    linked_ops.append(s_op)
                    if sid not in targets:
                        targets.append(sid)
                    msg = f"{cons_short} chốt Chuyển mổ Nội soi {_fmt_vi_date(rcase['surgeryDate'])} (PTV: {sname}) · {room_lbl} ({code})."

                elif decision == "khong_mo":
                    r_code = str(body.get("refusalReason") or "").strip()
                    if r_code not in ROBOT_REFUSAL_REASONS:
                        raise ApprovalEngineError(422, "REFUSAL_REASON_REQUIRED", "Vui lòng chọn lý do bệnh nhân không đồng ý mổ.")
                    rcase["status"] = "khong_dong_y_mo"
                    rcase["refusalReason"] = r_code
                    rcase["scheduledApproach"] = ""
                    rcase["scheduledSurgeryType"] = ""
                    rcase["surgeryDate"] = ""
                    rcase["robotSystem"] = ""
                    rcase["caseSlot"] = ""
                    rcase["inpatientState"] = "noi_tru"
                    rcase["plannedReadmitDate"] = ""
                    t_op = _move_active_surgery_to_trash(
                        db,
                        rcase,
                        actor_username=uname,
                        deleted_reason=f"robot_declined:{r_code}",
                        event_label="robot_decided_declined",
                    )
                    if t_op:
                        linked_ops.append(t_op)
                    msg = f"KQ tư vấn: Không đồng ý mổ ({ROBOT_REFUSAL_REASONS[r_code]}) · {room_lbl} ({code})."

                else:  # can_nhac
                    rcase["status"] = "can_nhac"
                    rcase["scheduledApproach"] = ""
                    rcase["scheduledSurgeryType"] = ""
                    rcase["robotSystem"] = ""
                    rcase["inpatientState"] = "noi_tru"
                    t_op = _move_active_surgery_to_trash(
                        db,
                        rcase,
                        actor_username=uname,
                        deleted_reason="robot_considering_reconsult",
                        event_label="robot_decided_considering",
                    )
                    if t_op:
                        linked_ops.append(t_op)
                    targets.extend(_coordinator_staff_ids(db, sf_mod))
                    msg = f"KQ tư vấn: BN đang cân nhắc, cần xếp lịch tư vấn lại · {room_lbl} ({code})."

                committed_notifs = build_robot_handoff_notifications(
                    db,
                    rcase,
                    actor_staff_id=perms["staffId"],
                    event_id=f"rbt_dec:{code}:v{rev_before + 1}",
                    notif_type="robot_consult_decided",
                    message=msg,
                    recipient_staff_ids=targets,
                )
                wal_action = f"robot_consult_decided_{decision}"

            elif action == "edit_info":
                _validate_allowed_fields(
                    body,
                    {"action", "expectedRevision", "patientName", "birthYear", "gender", "phone", "admissionId", "wardRoom", "admissionSource", "admittingDoctorType", "admittingDoctorId", "admittingDoctorName", "indicationType", "labsReadyConfirmed", "diagnosis", "robotProcedure", "dvktEntryId", "dvktCode", "dvktOfficialName", "procedureClass", "mainSurgeonId", "assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4", "consultedByStaffId", "note", "expectedTimeframe", "consultNote"},
                )
                is_owner = (
                    (rcase.get("createdByUsername") == uname and uname)
                    or (is_pos_int(perms["staffId"]) and rcase.get("mainSurgeonId") == perms["staffId"])
                )
                if cur_status == "da_mo":
                    if not perms["canManageRobot"]:
                        raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Ca đã mổ chỉ Ban Chủ nhiệm hoặc Điều phối viên Robot mới được chỉnh sửa.")
                elif cur_status in ("da_xep_robot", "da_xep_noisoi", "hoan_mo", "khong_dong_y_mo"):
                    if not (perms["canManageRobot"] or is_owner):
                        raise ApprovalEngineError(403, "ROBOT_EDIT_FORBIDDEN", "Chỉ BS phụ trách ca, người gửi hoặc Điều phối viên mới được sửa thông tin ca ở trạng thái này.")
                else:
                    if not (perms["canManageRobot"] or is_owner or perms["canEditInfo"]):
                        raise ApprovalEngineError(403, "ROBOT_EDIT_FORBIDDEN", "Tài khoản không có quyền chỉnh sửa thông tin ca này.")

                if "mainSurgeonId" in body and not perms["canEditSchedule"] and body.get("mainSurgeonId") != rcase.get("mainSurgeonId") and cur_status in ROBOT_ACTIVE_SCHEDULE_STATUSES:
                    raise ApprovalEngineError(403, "ROBOT_SCHEDULE_COORDINATOR_REQUIRED", "Chỉ Điều phối viên hoặc Ban Chủ nhiệm mới được đổi PTV chính sau khi đã xếp lịch mổ.")

                if "patientName" in body:
                    pname = normalize_patient_name_upper(str(body.get("patientName") or ""))
                    if not pname:
                        raise ApprovalEngineError(422, "PATIENT_NAME_REQUIRED", "Họ tên bệnh nhân không được để trống.")
                    if rcase.get("isTestSandboxCase") is True and "[test]" not in pname.lower():
                        pname = f"[TEST] {pname}"
                    rcase["patientName"] = pname
                if "birthYear" in body:
                    rcase["birthYear"] = _validate_birth_year(body.get("birthYear"))
                if "gender" in body:
                    rcase["gender"] = _validate_gender(body.get("gender"))
                if "phone" in body:
                    rcase["phone"] = normalize_phone_vn(body.get("phone"), required=False)
                if "admissionId" in body:
                    rcase["admissionId"] = str(body.get("admissionId") or "").strip()
                if "wardRoom" in body:
                    rcase["wardRoom"] = _normalize_ward_room(body.get("wardRoom"), required=False)
                if any(k in body for k in ("admissionSource", "admittingDoctorType", "admittingDoctorId", "admittingDoctorName")):
                    rcase.update(_normalize_admission_source_and_doctor(db, body, existing_case=rcase))
                if "indicationType" in body and str(body.get("indicationType") or "").strip() in ROBOT_INDICATION_TYPES:
                    rcase["indicationType"] = str(body.get("indicationType")).strip()
                if "labsReadyConfirmed" in body:
                    rcase["labsReadyConfirmed"] = bool(body.get("labsReadyConfirmed"))
                if "diagnosis" in body:
                    rcase["diagnosis"] = str(body.get("diagnosis") or "").strip()
                if "robotProcedure" in body:
                    rcase["robotProcedure"] = str(body.get("robotProcedure") or "").strip()
                if "mainSurgeonId" in body:
                    sid, sname = _validate_surgeon_id(db, body.get("mainSurgeonId"), required=True)
                    rcase["mainSurgeonId"] = sid
                    rcase["mainSurgeonName"] = sname
                is_robot_case_ctx = (cur_status != "da_xep_noisoi" and rcase.get("scheduledApproach") != "noisoi")
                if is_robot_case_ctx:
                    ei_dvkt_id = str(body.get("dvktEntryId") if "dvktEntryId" in body else (rcase.get("dvktEntryId") or "")).strip()
                    ei_dvkt = resolve_robot_dvkt_from_catalog(
                        catalog,
                        dvkt_entry_id=ei_dvkt_id,
                        method=str(rcase.get("robotProcedure") or "").strip(),
                        diagnosis=str(rcase.get("diagnosis") or "").strip(),
                    )
                    for fk in ROBOT_DVKT_FIELDS:
                        rcase[fk] = ei_dvkt[fk]
                else:
                    for fk in ROBOT_DVKT_FIELDS:
                        rcase[fk] = ""
                assist_changed = False
                for ak in ("assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4"):
                    if ak in body:
                        new_av = _validate_assist_surgeon(db, body.get(ak))
                        old_av = rcase.get(ak) if is_pos_int(rcase.get(ak)) else None
                        if new_av != old_av:
                            assist_changed = True
                        rcase[ak] = new_av if (is_robot_case_ctx or ak == "assistSurgeon1") else None
                if not is_robot_case_ctx:
                    rcase["assistSurgeon2"] = None
                    rcase["assistSurgeon3"] = None
                    rcase["assistSurgeon4"] = None
                elif assist_changed and not can_edit_robot_assistants(real_user):
                    raise ApprovalEngineError(403, "ROBOT_ASSIST_EDITOR_REQUIRED", "Chỉ BS Minh và Ban Chủ nhiệm Khoa mới có quyền phân công Phụ 1–4 ca mổ Robot.")
                elif is_valid_iso_date(str(rcase.get("surgeryDate") or "").strip()) and (assist_changed or "mainSurgeonId" in body):
                    if any(is_pos_int(rcase.get(ak)) for ak in ("assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4")):
                        a1, a2, a3, a4 = validate_robot_assistants_and_conflicts(
                            db,
                            surgery_date=str(rcase.get("surgeryDate") or "").strip(),
                            main_surgeon_id=rcase.get("mainSurgeonId"),
                            assist_ids=[rcase.get("assistSurgeon1"), rcase.get("assistSurgeon2"), rcase.get("assistSurgeon3"), rcase.get("assistSurgeon4")],
                        )
                        rcase["assistSurgeon1"], rcase["assistSurgeon2"], rcase["assistSurgeon3"], rcase["assistSurgeon4"] = a1, a2, a3, a4
                if "consultedByStaffId" in body and body.get("consultedByStaffId") not in ("", None):
                    cons_sid, cons_full, _ = _resolve_consultant_staff(db, body.get("consultedByStaffId"), default_staff_id=CHIEF_STAFF_ID)
                    rcase["consultedByStaffId"] = cons_sid
                    rcase["consultedByName"] = cons_full
                if "note" in body:
                    rcase["note"] = str(body.get("note") or "").strip()
                if "expectedTimeframe" in body:
                    rcase["expectedTimeframe"] = _validate_expected_timeframe(body.get("expectedTimeframe"))
                if "consultNote" in body:
                    rcase["consultNote"] = str(body.get("consultNote") or "").strip()

                rcase["caseRevision"] = rev_before + 1
                rcase["updatedAt"] = now_iso
                rcase["updatedBy"] = uname

                if rcase.get("status") in (ROBOT_ACTIVE_SCHEDULE_STATUSES | {"da_mo"}) and is_pos_int(rcase.get("activeLinkedSurgeryId")):
                    rec_ref, s_op = _upsert_active_linked_surgery(
                        db,
                        rcase,
                        catalog=catalog,
                        cfg=cfg,
                        actor_username=uname,
                        event_label="robot_case_info_updated",
                    )
                    linked_ops.append(s_op)
                wal_action = "robot_case_info_updated"

            elif action == "edit_schedule":
                _validate_allowed_fields(
                    body,
                    {"action", "expectedRevision", "surgeryDate", "robotSystem", "caseSlot", "operatingRoom", "surgeryTime", "durationMinutes", "mainSurgeonId", "assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4", "scheduledSurgeryType", "note", "confirmConflict", "conflictOverrideReason", "expectedConflictFingerprint"},
                )
                if not perms["canEditSchedule"]:
                    raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Chỉ Ban Chủ nhiệm, Điều phối viên Robot hoặc BS. Minh mới có quyền điều chỉnh lịch mổ.")
                if cur_status not in ROBOT_ACTIVE_SCHEDULE_STATUSES:
                    raise ApprovalEngineError(409, "INVALID_STATE_TRANSITION", f"Chỉ chỉnh lịch cho ca đã xếp lịch mổ (hiện tại: {cur_status}).")

                approach = "noisoi" if cur_status == "da_xep_noisoi" else "robot"
                old_s_date = str(rcase.get("surgeryDate") or "").strip()
                if "mainSurgeonId" in body:
                    sid, sname = _validate_surgeon_id(db, body.get("mainSurgeonId"), required=True)
                    rcase["mainSurgeonId"] = sid
                    rcase["mainSurgeonName"] = sname
                if approach == "noisoi" and "scheduledSurgeryType" in body:
                    st_val = str(body.get("scheduledSurgeryType") or "").strip()
                    if st_val not in ("chuongtrinh", "yeucau", "bankhan"):
                        raise ApprovalEngineError(422, "INVALID_SURGERY_TYPE", "Loại phẫu thuật Nội soi không hợp lệ.")
                    rcase["scheduledSurgeryType"] = st_val

                sched = _validate_schedule_fields(body, db, existing_case=rcase, require_date_slot=(approach == "robot"), allow_past_date=False, approach=approach)
                date_changed_on_robot = (
                    approach == "robot"
                    and is_valid_iso_date(old_s_date)
                    and is_valid_iso_date(sched["surgeryDate"])
                    and old_s_date != sched["surgeryDate"]
                )
                if date_changed_on_robot:
                    had_prev_assist = any(is_pos_int(rcase.get(ak)) for ak in ("assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4"))
                    rcase["assistSurgeon1"] = None
                    rcase["assistSurgeon2"] = None
                    rcase["assistSurgeon3"] = None
                    rcase["assistSurgeon4"] = None
                    if had_prev_assist:
                        notify_robot_assistants_cleared(
                            db,
                            old_date=old_s_date,
                            new_date=sched["surgeryDate"],
                            robot_code=code,
                            surgery_id=rcase.get("canonicalSurgeryId"),
                        )
                elif approach == "robot":
                    assist_changed = False
                    for ak in ("assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4"):
                        if ak in body:
                            new_av = _validate_assist_surgeon(db, body.get(ak))
                            old_av = rcase.get(ak) if is_pos_int(rcase.get(ak)) else None
                            if new_av != old_av:
                                assist_changed = True
                            rcase[ak] = new_av
                    if assist_changed and not can_edit_robot_assistants(real_user):
                        raise ApprovalEngineError(403, "ROBOT_ASSIST_EDITOR_REQUIRED", "Chỉ BS Minh và Ban Chủ nhiệm Khoa mới có quyền phân công Phụ 1–4 ca mổ Robot.")
                    if (assist_changed or "mainSurgeonId" in body) and any(is_pos_int(rcase.get(ak)) for ak in ("assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4")):
                        a1, a2, a3, a4 = validate_robot_assistants_and_conflicts(
                            db,
                            surgery_date=sched["surgeryDate"],
                            main_surgeon_id=rcase.get("mainSurgeonId"),
                            assist_ids=[rcase.get("assistSurgeon1"), rcase.get("assistSurgeon2"), rcase.get("assistSurgeon3"), rcase.get("assistSurgeon4")],
                        )
                        rcase["assistSurgeon1"], rcase["assistSurgeon2"], rcase["assistSurgeon3"], rcase["assistSurgeon4"] = a1, a2, a3, a4
                else:
                    if "assistSurgeon1" in body:
                        rcase["assistSurgeon1"] = _validate_assist_surgeon(db, body.get("assistSurgeon1"))
                    rcase["assistSurgeon2"] = None
                    rcase["assistSurgeon3"] = None
                    rcase["assistSurgeon4"] = None
                if approach == "robot":
                    override_audit = _check_conflict_or_override(
                        db,
                        candidate={**rcase, **sched, "mainSurgeonId": rcase.get("mainSurgeonId")},
                        exclude_robot_code=code,
                        exclude_surgery_id=rcase.get("canonicalSurgeryId"),
                        body=body,
                        perms=perms,
                        warnings_out=sched_warnings,
                    )
                    if override_audit:
                        rcase.setdefault("conflictOverrideHistory", []).append(override_audit)
                rcase.update(sched)
                if rcase.get("inpatientState") == "xuat_vien_cho" and is_valid_iso_date(rcase.get("plannedReadmitDate")) and rcase["plannedReadmitDate"] > rcase["surgeryDate"]:
                    rcase["plannedReadmitDate"] = rcase["surgeryDate"]
                if "note" in body:
                    rcase["note"] = str(body.get("note") or "").strip()

                rcase["caseRevision"] = rev_before + 1
                rcase["updatedAt"] = now_iso
                rcase["updatedBy"] = uname

                rec_ref, s_op = _upsert_active_linked_surgery(
                    db,
                    rcase,
                    catalog=catalog,
                    cfg=cfg,
                    actor_username=uname,
                    event_label="robot_schedule_updated",
                )
                linked_ops.append(s_op)
                wal_action = "robot_schedule_updated"

            elif action == "discharge_wait":
                _validate_allowed_fields(body, {"action", "expectedRevision", "plannedReadmitDate", "dischargeReason", "note"})
                if not perms["canManageInpatientWait"]:
                    raise ApprovalEngineError(403, "ROBOT_DISCHARGE_FORBIDDEN", "Chỉ Bác sĩ mới có quyền ghi nhận Xuất viện chờ & Hẹn ngày nhập lại.")
                if cur_status not in ROBOT_ACTIVE_SCHEDULE_STATUSES:
                    raise ApprovalEngineError(409, "INVALID_STATE_TRANSITION", f"Chỉ thực hiện Xuất viện chờ cho ca đã xếp lịch mổ (hiện tại: {cur_status}).")
                p_readmit = str(body.get("plannedReadmitDate") or "").strip()
                if not is_valid_iso_date(p_readmit):
                    raise ApprovalEngineError(422, "READMIT_DATE_REQUIRED", "Vui lòng chọn Ngày nhập viện trở lại trên lịch (YYYY-MM-DD).")
                if p_readmit < _today_vn_iso() and not perms["isSuperAdmin"]:
                    raise ApprovalEngineError(422, "READMIT_DATE_IN_PAST", "Ngày nhập viện trở lại không thể ở quá khứ.")
                s_date = str(rcase.get("surgeryDate") or "").strip()
                if is_valid_iso_date(s_date) and p_readmit > s_date:
                    raise ApprovalEngineError(422, "READMIT_AFTER_SURGERY_DATE", f"Ngày nhập viện trở lại ({_fmt_vi_date(p_readmit)}) phải trước hoặc bằng ngày mổ ({_fmt_vi_date(s_date)}).")

                reason = str(body.get("dischargeReason") or "").strip() or "Lịch mổ còn xa — cho xuất viện chờ hẹn nhập lại"
                rcase["inpatientState"] = "xuat_vien_cho"
                rcase["plannedReadmitDate"] = p_readmit
                rcase["dischargeReason"] = reason
                rcase["dischargedWaitAt"] = now_iso
                rcase["dischargedWaitBy"] = uname
                rcase["dischargedWaitByName"] = actor_name
                if "note" in body:
                    rcase["note"] = str(body.get("note") or "").strip()

                rcase["caseRevision"] = rev_before + 1
                rcase["updatedAt"] = now_iso
                rcase["updatedBy"] = uname

                # Slot preservation: keep active record in surgeries[] with updated robotSyncMeta
                rec_ref, s_op = _upsert_active_linked_surgery(
                    db,
                    rcase,
                    catalog=catalog,
                    cfg=cfg,
                    actor_username=uname,
                    event_label="robot_discharged_wait_slot_kept",
                )
                linked_ops.append(s_op)
                wal_action = "robot_discharged_wait"

            elif action == "confirm_readmit":
                _validate_allowed_fields(body, {"action", "expectedRevision", "wardRoom", "note"})
                if not perms["canManageInpatientWait"]:
                    raise ApprovalEngineError(403, "ROBOT_READMIT_FORBIDDEN", "Chỉ Bác sĩ mới có quyền xác nhận bệnh nhân đã nhập viện lại.")
                if cur_status not in ROBOT_ACTIVE_SCHEDULE_STATUSES or rcase.get("inpatientState") != "xuat_vien_cho":
                    raise ApprovalEngineError(409, "INVALID_STATE_TRANSITION", "Chỉ xác nhận nhập lại khi ca đang ở trạng thái Xuất viện chờ.")
                if "wardRoom" in body and str(body.get("wardRoom") or "").strip():
                    rcase["wardRoom"] = _normalize_ward_room(body.get("wardRoom"), required=False)
                if "note" in body:
                    rcase["note"] = str(body.get("note") or "").strip()

                rcase["inpatientState"] = "da_nhap_lai"
                rcase["readmittedAt"] = now_iso
                rcase["readmittedBy"] = uname
                rcase["readmittedByName"] = actor_name
                rcase["caseRevision"] = rev_before + 1
                rcase["updatedAt"] = now_iso
                rcase["updatedBy"] = uname

                rec_ref, s_op = _upsert_active_linked_surgery(
                    db,
                    rcase,
                    catalog=catalog,
                    cfg=cfg,
                    actor_username=uname,
                    event_label="robot_confirmed_readmit",
                )
                linked_ops.append(s_op)
                wal_action = "robot_confirmed_readmit"

            elif action == "postpone":
                _validate_allowed_fields(body, {"action", "expectedRevision", "postponeReasonCode", "postponeReasonNote", "forceLookbackOverride", "note"})
                is_surgeon_owner = is_pos_int(perms["staffId"]) and rcase.get("mainSurgeonId") == perms["staffId"]
                is_creator_owner = bool(uname and rcase.get("createdByUsername") == uname)
                if not (perms["canManageRobot"] or is_surgeon_owner or is_creator_owner or perms["canPostponeOrDischarge"]):
                    raise ApprovalEngineError(403, "ROBOT_POSTPONE_FORBIDDEN", "Tài khoản không có quyền hoãn ca phẫu thuật này.")
                if cur_status not in ("da_xep_robot", "da_xep_noisoi", "da_mo"):
                    raise ApprovalEngineError(409, "INVALID_STATE_TRANSITION", f"Không thể hoãn mổ từ trạng thái {cur_status}.")

                rcode = str(body.get("postponeReasonCode") or "").strip()
                if rcode not in ROBOT_POSTPONE_REASONS:
                    raise ApprovalEngineError(422, "INVALID_POSTPONE_REASON", "Vui lòng chọn lý do hoãn mổ chuẩn trong danh sách 7 lý do.")
                rnote = str(body.get("postponeReasonNote") or "").strip()
                if rcode == "ly_do_khac" and len(rnote) < 3:
                    raise ApprovalEngineError(422, "POSTPONE_NOTE_REQUIRED", "Khi chọn 'Lý do khác', vui lòng ghi cụ thể lý do hoãn (tối thiểu 3 ký tự).")

                robot_cfg = get_robot_config(db)
                lookback_days = int(robot_cfg.get("postponeLookbackDays") or 7)
                if cur_status == "da_mo":
                    s_date = str(rcase.get("surgeryDate") or "").strip()
                    if not is_valid_iso_date(s_date):
                        raise ApprovalEngineError(422, "INVALID_SURGERY_DATE", "Ca thiếu ngày mổ hợp lệ để tính giới hạn hoãn hậu kiểm.")
                    today_dt = datetime.strptime(_today_vn_iso(), "%Y-%m-%d").date()
                    surg_dt = datetime.strptime(s_date, "%Y-%m-%d").date()
                    diff_days = (today_dt - surg_dt).days
                    force_sa = bool(body.get("forceLookbackOverride") is True and perms["isSuperAdmin"])
                    if not force_sa and (diff_days < 0 or diff_days > lookback_days):
                        raise ApprovalEngineError(
                            422,
                            "POSTPONE_LOOKBACK_EXCEEDED",
                            f"Ca đã qua ngày mổ {diff_days} ngày (vượt quá giới hạn {lookback_days} ngày cho phép hoãn mổ hậu kiểm).",
                            {"diffDays": diff_days, "lookbackLimitDays": lookback_days},
                        )

                rcase["previousScheduleSnapshot"] = {
                    "surgeryDate": rcase.get("surgeryDate"),
                    "robotSystem": rcase.get("robotSystem"),
                    "caseSlot": rcase.get("caseSlot"),
                    "operatingRoom": rcase.get("operatingRoom"),
                    "scheduledApproach": rcase.get("scheduledApproach") or ("noisoi" if cur_status == "da_xep_noisoi" else "robot"),
                    "statusBefore": cur_status,
                }
                rcase["status"] = "hoan_mo"
                rcase["inpatientState"] = "noi_tru"
                rcase["postponedAt"] = now_iso
                rcase["postponedBy"] = uname
                rcase["postponedFromStatus"] = cur_status
                rcase["postponeReasonCode"] = rcode
                rcase["postponeReasonLabel"] = ROBOT_POSTPONE_REASONS[rcode]
                rcase["postponeReasonNote"] = rnote
                rcase["completionSource"] = None
                rcase.setdefault("postponeHistory", []).append({
                    "at": now_iso,
                    "by": uname,
                    "fromStatus": cur_status,
                    "reasonCode": rcode,
                    "reasonLabel": ROBOT_POSTPONE_REASONS[rcode],
                    "reasonNote": rnote,
                    "previousDate": rcase.get("surgeryDate"),
                    "previousSlot": rcase.get("caseSlot"),
                })
                if "note" in body:
                    rcase["note"] = str(body.get("note") or "").strip()

                t_op = _move_active_surgery_to_trash(
                    db,
                    rcase,
                    actor_username=uname,
                    deleted_reason=f"robot_postponed:{rcode}",
                    event_label="robot_postponed",
                )
                if t_op:
                    linked_ops.append(t_op)
                wal_action = "robot_postponed"

            elif action == "mark_completed":
                _validate_allowed_fields(body, {"action", "expectedRevision", "note"})
                if not perms["canEditSchedule"]:
                    raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Chỉ Ban Chủ nhiệm hoặc Điều phối viên mới được xác nhận ca đã phẫu thuật.")
                if cur_status not in ROBOT_ACTIVE_SCHEDULE_STATUSES:
                    raise ApprovalEngineError(409, "INVALID_STATE_TRANSITION", f"Chỉ đánh dấu đã mổ từ trạng thái đang xếp lịch (hiện tại: {cur_status}).")
                if "note" in body:
                    rcase["note"] = str(body.get("note") or "").strip()
                rcase["status"] = "da_mo"
                rcase["completionSource"] = "manual_confirm"
                rcase["completedAt"] = now_iso
                rcase["completedBy"] = uname
                wal_action = "robot_marked_completed"

            elif action == "reopen_consult":
                _validate_allowed_fields(body, {"action", "expectedRevision", "note"})
                if not (perms["canScheduleConsult"] or perms["canDecideConsult"]):
                    raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Chỉ Điều phối viên hoặc Ban Chủ nhiệm mới được mở lại bước tư vấn.")
                if cur_status not in ("khong_dong_y_mo", "hoan_mo", "can_nhac"):
                    raise ApprovalEngineError(409, "INVALID_STATE_TRANSITION", f"Không thể mở lại tư vấn từ trạng thái {cur_status}.")
                if "note" in body:
                    rcase["note"] = str(body.get("note") or "").strip()
                rcase["status"] = "cho_xep_tu_van"
                rcase["consultOutcome"] = "pending"
                rcase["inpatientState"] = "noi_tru"
                wal_action = "robot_reopened_consult"

            elif action == "soft_delete":
                _validate_allowed_fields(body, {"action", "expectedRevision", "deleteReason"})
                is_wait_owner = bool(
                    cur_status in ("cho_xep_tu_van", "da_xep_tu_van", "can_nhac")
                    and uname
                    and str(rcase.get("createdByUsername") or "").strip().lower() == uname.lower()
                )
                if not (perms["canSoftDelete"] or is_wait_owner):
                    raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Chỉ Ban Chủ nhiệm, Điều phối viên hoặc Bác sĩ tạo ca chờ tư vấn mới có quyền đưa ca này vào Thùng rác.")
                if cur_status == "da_xoa":
                    raise ApprovalEngineError(409, "ALREADY_IN_TRASH", "Ca này đã nằm trong Thùng rác.")
                rcase["preDeleteStatus"] = cur_status
                rcase["status"] = "da_xoa"
                rcase["deletedAt"] = now_iso
                rcase["deletedBy"] = uname
                rcase["deleteReason"] = str(body.get("deleteReason") or "Đưa vào thùng rác từ Điều phối Robot").strip()
                t_op = _move_active_surgery_to_trash(
                    db,
                    rcase,
                    actor_username=uname,
                    deleted_reason=rcase["deleteReason"],
                    event_label="robot_soft_deleted",
                )
                if t_op:
                    linked_ops.append(t_op)
                wal_action = "robot_soft_deleted"

            elif action == "restore_trash":
                _validate_allowed_fields(body, {"action", "expectedRevision"})
                if not perms["canSoftDelete"]:
                    raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Chỉ Ban Chủ nhiệm hoặc Điều phối viên mới có quyền khôi phục ca từ Thùng rác.")
                if cur_status != "da_xoa":
                    raise ApprovalEngineError(409, "NOT_IN_TRASH", "Ca bệnh không ở trạng thái Thùng rác.")

                prev_st = rcase.get("preDeleteStatus") or "cho_xep_tu_van"
                if prev_st in ("cho_xep_tu_van", "da_xep_tu_van", "can_nhac", "khong_dong_y_mo", "hoan_mo"):
                    rcase["status"] = prev_st
                else:
                    # Anti-collision restore: return previously scheduled cases to consult scheduling rather than silently occupying a slot
                    rcase["status"] = "da_xep_tu_van" if rcase.get("consultDate") else "cho_xep_tu_van"
                    rcase["consultOutcome"] = "pending"
                    rcase["scheduledApproach"] = ""
                    rcase["inpatientState"] = "noi_tru"
                rcase["deletedAt"] = None
                rcase["deletedBy"] = None
                rcase["deleteReason"] = None
                wal_action = "robot_restored_trash"

            else:
                raise ApprovalEngineError(422, "INVALID_ACTION", f"Hành động cập nhật không hợp lệ: {action}.")

            if action in ("decide_consult", "edit_schedule"):
                now_in_dq = _is_active_davinci_quota_case(rcase, eff_from)
                if now_in_dq and not was_in_dq:
                    adjust_davinci_remaining_in_lock(db, -1)
                elif was_in_dq and not now_in_dq:
                    adjust_davinci_remaining_in_lock(db, 1)
            elif action in ("postpone", "soft_delete"):
                now_in_dq = _is_active_davinci_quota_case(rcase, eff_from)
                if was_scheduled_unoperated and not now_in_dq:
                    adjust_davinci_remaining_in_lock(db, 1)

            if committed_notifs:
                db.setdefault("notifications", []).extend(copy.deepcopy(committed_notifs))
                db.setdefault("_revisions", {})["notifications"] = int(db.get("_revisions", {}).get("notifications", 1)) + 1

            rcase["caseRevision"] = rev_before + 1
            rcase["updatedAt"] = now_iso
            rcase["updatedBy"] = uname
            if rcase.get("status") in (ROBOT_ACTIVE_SCHEDULE_STATUSES | {"da_mo"}):
                sync_op = _sync_linked_surgery_revision_meta(db, rcase, now_iso=now_iso)
                _append_or_replace_linked_op(linked_ops, sync_op)
            revs = db.setdefault("_revisions", {})
            revs["robotCases"] = int(revs.get("robotCases", 1)) + 1

            return {
                "httpStatus": 200,
                "response": {
                    "ok": True,
                    "case": copy.deepcopy(rcase),
                    "overrideAudit": override_audit,
                    "warnings": sched_warnings,
                    "dutyWarnings": compute_robot_assist_truc_bv_warnings(
                        db,
                        surgery_date=str(rcase.get("surgeryDate") or "").strip(),
                        case_slot=resolve_robot_case_slot(rcase),
                        assist_ids=[rcase.get("assistSurgeon1"), rcase.get("assistSurgeon2"), rcase.get("assistSurgeon3"), rcase.get("assistSurgeon4")],
                    ) if rcase.get("status") == "da_xep_robot" else [],
                    "davinciSummary": get_davinci_quota_summary(db, get_robot_config(db)),
                    "schedulesRevision": int((revs or {}).get("schedules", 1)),
                },
                "wal": _build_wal_spec(
                    action=wal_action,
                    rcase=rcase,
                    rev_before=rev_before,
                    rev_after=rcase["caseRevision"],
                    linked_ops=linked_ops,
                    summary_extra={"patchAction": action},
                    record_ref=rec_ref,
                    committed_notifications=committed_notifs,
                ),
            }

        return _run_wal_tx(
            action_key=f"robot_patch_{action or 'unknown'}",
            response_post_serializer=_mask_robot_response_payload,
            handler_fn=_tx,
        )

    # ───────────────────────── Zero-RM Soft Archive Delete ─────────────────────────

    @app.route("/api/robot/cases/<robot_code>", methods=["DELETE"])
    def archive_delete_robot_case(robot_code: str):
        body_raw = request.get_json(force=True, silent=True) or {}
        if "expectedRevision" not in body_raw and request.args.get("expectedRevision"):
            try:
                body_raw["expectedRevision"] = int(request.args.get("expectedRevision"))
            except ValueError:
                pass

        def _tx(*, db, body, real_user, actor, catalog, cfg):
            perms = _extended_robot_permissions(real_user, db)
            if not perms["canArchiveDeleted"]:
                raise ApprovalEngineError(403, "ROBOT_COORDINATOR_REQUIRED", "Chỉ Ban Chủ nhiệm hoặc Điều phối viên mới có quyền lưu trữ ẩn hồ sơ từ Thùng rác.")
            _validate_allowed_fields(body, {"action", "expectedRevision"})
            rcase = _find_robot_case(db, robot_code)
            if rcase is None:
                raise ApprovalEngineError(404, "ROBOT_CASE_NOT_FOUND", f"Không tìm thấy hồ sơ Robot {robot_code}.")
            if rcase.get("isTestSandboxCase") is True and not perms["canAccessSandbox"]:
                raise ApprovalEngineError(404, "ROBOT_CASE_NOT_FOUND", f"Không tìm thấy hồ sơ Robot {robot_code}.")
            if rcase.get("status") != "da_xoa":
                raise ApprovalEngineError(409, "MUST_SOFT_DELETE_FIRST", "Cần đưa hồ sơ vào Thùng rác (da_xoa) trước khi lưu trữ ẩn (Zero-RM).")

            rev_before = _enforce_case_occ(rcase, body, real_user, db)
            now_iso = now_vn_iso()
            uname = perms["username"]

            rcase["status"] = "archived_deleted"
            rcase["archivedAt"] = now_iso
            rcase["archivedBy"] = uname
            linked_ops = []
            arch_op = _archive_linked_surgery_inactive(
                db,
                rcase,
                actor_username=uname,
                reason="robot_trash_zero_rm_archive",
                superseded=False,
            )
            if arch_op:
                linked_ops.append(arch_op)

            rcase["caseRevision"] = rev_before + 1
            rcase["updatedAt"] = now_iso
            rcase["updatedBy"] = uname
            if rcase.get("status") in (ROBOT_ACTIVE_SCHEDULE_STATUSES | {"da_mo"}):
                sync_op = _sync_linked_surgery_revision_meta(db, rcase, now_iso=now_iso)
                _append_or_replace_linked_op(linked_ops, sync_op)
            revs = db.setdefault("_revisions", {})
            revs["robotCases"] = int(revs.get("robotCases", 1)) + 1

            return {
                "httpStatus": 200,
                "response": {
                    "ok": True,
                    "archived": True,
                    "robotCaseCode": _robot_code_of(rcase),
                    "case": copy.deepcopy(rcase),
                    "davinciSummary": get_davinci_quota_summary(db, get_robot_config(db)),
                },
                "wal": _build_wal_spec(
                    action="robot_archived_deleted",
                    rcase=rcase,
                    rev_before=rev_before,
                    rev_after=rcase["caseRevision"],
                    linked_ops=linked_ops,
                ),
            }

        return _run_wal_tx(
            action_key="robot_archive_delete",
            body_override=body_raw,
            response_post_serializer=_mask_robot_response_payload,
            handler_fn=_tx,
        )

    # ───────────────────────── Coordinator & Print Config ─────────────────────────

    @app.route("/api/robot/config", methods=["PUT"])
    def update_robot_config():
        def _tx(*, db, body, real_user, actor, catalog, cfg):
            perms = _extended_robot_permissions(real_user, db)
            is_bcn = bool(perms.get("canConfigureCoordinators"))
            can_dq = bool(perms.get("canConfigureDavinciQuota"))
            if not (is_bcn or can_dq):
                raise ApprovalEngineError(403, "ROBOT_BCN_REQUIRED", "Chỉ Ban Chủ nhiệm khoa hoặc Điều phối viên Robot mới có quyền cập nhật cấu hình Robot.")

            _validate_allowed_fields(
                body,
                {
                    "action",
                    "coordinators",
                    "consultantStaffIds",
                    "defaultSchedulerName",
                    "postponeLookbackDays",
                    "trashAutoArchiveDays",
                    "davinciQuota",
                    "hinotoriStandardDailySlots",
                    "expectedConfigRevision",
                },
            )
            bcn_only_keys = {"coordinators", "consultantStaffIds", "defaultSchedulerName", "postponeLookbackDays", "trashAutoArchiveDays"}
            if not is_bcn and any(k in body for k in bcn_only_keys):
                raise ApprovalEngineError(403, "ROBOT_CONFIG_FORBIDDEN", "Chỉ Ban Chủ nhiệm khoa mới có quyền thay đổi nhân sự Điều phối viên, Tư vấn viên hoặc tham số hệ thống.")

            revs = db.setdefault("_revisions", {})
            cur_cfg_rev = int(revs.get("robotConfig", 1) or 1)
            if "expectedConfigRevision" in body and body.get("expectedConfigRevision") is not None:
                exp_cr = body.get("expectedConfigRevision")
                if not is_strict_int(exp_cr) or int(exp_cr) != cur_cfg_rev:
                    raise ApprovalEngineError(409, "CONFIG_REVISION_MISMATCH", "Cấu hình Robot vừa được thay đổi ở phiên khác — vui lòng tải lại.")

            rcfg = get_robot_config(db)
            if "coordinators" in body:
                raw_coords = body.get("coordinators")
                if not isinstance(raw_coords, list):
                    raise ApprovalEngineError(422, "INVALID_COORDINATORS", "Danh sách coordinators phải là mảng tên đăng nhập.")
                cleaned, invalid = _validate_coordinator_usernames(sf_mod, db, raw_coords)
                if invalid:
                    raise ApprovalEngineError(
                        422,
                        "INVALID_COORDINATOR_ACCOUNT",
                        f"Tài khoản điều phối viên không tồn tại hoặc đang bị vô hiệu hóa: {', '.join(invalid)}.",
                        {"invalidAccounts": invalid},
                    )
                rcfg["coordinators"] = cleaned

            if "consultantStaffIds" in body:
                raw_cids = body.get("consultantStaffIds")
                if not isinstance(raw_cids, list) or not raw_cids:
                    raise ApprovalEngineError(422, "INVALID_ROBOT_CONSULTANTS", "Phải chọn ít nhất 1 Bác sĩ tư vấn Robot hợp lệ.")
                today_str = _today_vn_iso()
                staff_by_id = {
                    int(st["id"]): st
                    for st in (db.get("staff") or [])
                    if isinstance(st, dict) and is_pos_int(st.get("id"))
                }
                cleaned_cids = []
                seen_cids = set()
                for raw_cid in raw_cids:
                    if not is_pos_int(raw_cid):
                        raise ApprovalEngineError(422, "INVALID_ROBOT_CONSULTANTS", "Mã Bác sĩ tư vấn Robot không hợp lệ.")
                    cid = int(raw_cid)
                    if cid in seen_cids:
                        continue
                    st = staff_by_id.get(cid)
                    if not st or not _is_eligible_internal_admitting_doctor(st, today_str):
                        raise ApprovalEngineError(422, "INVALID_ROBOT_CONSULTANTS", f"Nhân sự #{cid} không thuộc Bác sĩ chính đang công tác để làm BS tư vấn Robot.")
                    seen_cids.add(cid)
                    cleaned_cids.append(cid)
                if not cleaned_cids:
                    raise ApprovalEngineError(422, "INVALID_ROBOT_CONSULTANTS", "Phải chọn ít nhất 1 Bác sĩ tư vấn Robot hợp lệ.")
                rcfg["consultantStaffIds"] = cleaned_cids

            if "defaultSchedulerName" in body:
                sname = str(body.get("defaultSchedulerName") or "").strip()
                if not sname or len(sname) > 60:
                    raise ApprovalEngineError(422, "INVALID_SCHEDULER_NAME", "Tên người nhận/xếp lịch P.CTXH phải từ 1–60 ký tự.")
                rcfg["defaultSchedulerName"] = sname

            if "postponeLookbackDays" in body:
                try:
                    ld = int(body.get("postponeLookbackDays"))
                except (ValueError, TypeError):
                    raise ApprovalEngineError(422, "INVALID_LOOKBACK_DAYS", "Giới hạn ngày hoãn hậu kiểm phải từ 1–30 ngày.")
                if ld < 1 or ld > 30:
                    raise ApprovalEngineError(422, "INVALID_LOOKBACK_DAYS", "Giới hạn ngày hoãn hậu kiểm phải từ 1–30 ngày.")
                rcfg["postponeLookbackDays"] = ld

            if "trashAutoArchiveDays" in body:
                try:
                    ad = int(body.get("trashAutoArchiveDays"))
                except (ValueError, TypeError):
                    raise ApprovalEngineError(422, "INVALID_ARCHIVE_DAYS", "Số ngày tự động lưu trữ thùng rác phải từ 7–90 ngày.")
                if ad < 7 or ad > 90:
                    raise ApprovalEngineError(422, "INVALID_ARCHIVE_DAYS", "Số ngày tự động lưu trữ thùng rác phải từ 7–90 ngày.")
                rcfg["trashAutoArchiveDays"] = ad

            if "davinciQuota" in body:
                raw_dq = body.get("davinciQuota")
                if not isinstance(raw_dq, dict):
                    raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Thông tin hạn mức Da Vinci phải là đối tượng JSON hợp lệ.")
                cur_dq = copy.deepcopy(rcfg.get("davinciQuota") or {})
                if "effectiveFrom" in raw_dq:
                    eff = str(raw_dq.get("effectiveFrom") or "").strip()
                    if not is_valid_iso_date(eff):
                        raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Ngày áp dụng hạn mức Da Vinci phải đúng định dạng YYYY-MM-DD.")
                    cur_dq["effectiveFrom"] = eff
                if "initialHospitalLimit" in raw_dq:
                    if isinstance(raw_dq.get("initialHospitalLimit"), bool):
                        raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Tổng hạn mức Da Vinci phải là số nguyên 1–100.")
                    try:
                        ilim = int(raw_dq.get("initialHospitalLimit"))
                    except (ValueError, TypeError):
                        raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Tổng hạn mức Da Vinci phải là số nguyên.")
                    if ilim < 1 or ilim > 100:
                        raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Tổng hạn mức Da Vinci phải từ 1–100.")
                    cur_dq["initialHospitalLimit"] = ilim
                if "remainingHospitalSlots" in raw_dq:
                    if isinstance(raw_dq.get("remainingHospitalSlots"), bool):
                        raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Số ca Da Vinci còn lại phải là số nguyên 0–50.")
                    try:
                        rem = int(raw_dq.get("remainingHospitalSlots"))
                    except (ValueError, TypeError):
                        raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Số ca Da Vinci còn lại phải là số nguyên.")
                    if rem < 0 or rem > 50:
                        raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Số ca Da Vinci còn lại toàn viện phải từ 0–50.")
                    cur_dq["remainingHospitalSlots"] = rem
                if "retired" in raw_dq:
                    if not isinstance(raw_dq.get("retired"), bool):
                        raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Trạng thái ngưng Da Vinci (retired) phải là true/false.")
                    cur_dq["retired"] = bool(raw_dq.get("retired"))
                if "retiredNote" in raw_dq:
                    cur_dq["retiredNote"] = str(raw_dq.get("retiredNote") or "").strip()[:200]
                if "autoRetireAfter" in raw_dq:
                    auto_after = str(raw_dq.get("autoRetireAfter") or "").strip()
                    if auto_after and not is_valid_iso_date(auto_after):
                        raise ApprovalEngineError(422, "INVALID_DAVINCI_QUOTA", "Ngày tự động ngưng Da Vinci phải rỗng hoặc đúng định dạng YYYY-MM-DD.")
                    cur_dq["autoRetireAfter"] = auto_after
                rcfg["davinciQuota"] = cur_dq

            if "hinotoriStandardDailySlots" in body:
                raw_h_std = body.get("hinotoriStandardDailySlots")
                if isinstance(raw_h_std, bool):
                    raise ApprovalEngineError(422, "INVALID_HINOTORI_CAPACITY", "Công suất định mức Hinotori phải là 4 hoặc 6 ca/ngày.")
                try:
                    h_std = int(raw_h_std)
                except (ValueError, TypeError):
                    raise ApprovalEngineError(422, "INVALID_HINOTORI_CAPACITY", "Công suất định mức Hinotori phải là 4 hoặc 6 ca/ngày.")
                if h_std not in (4, 6):
                    raise ApprovalEngineError(422, "INVALID_HINOTORI_CAPACITY", "Công suất định mức Hinotori chỉ chấp nhận 4 hoặc 6 ca/ngày.")
                rcfg.setdefault("robotSystems", copy.deepcopy(ROBOT_SYSTEM_META))
                rcfg["robotSystems"].setdefault("H", copy.deepcopy(ROBOT_SYSTEM_META["H"]))
                rcfg["robotSystems"]["H"]["standardDailySlots"] = h_std

            rcfg["robotConfigSchemaVersion"] = 4
            db["robotConfig"] = rcfg
            revs["robotConfig"] = cur_cfg_rev + 1
            dq_summary = get_davinci_quota_summary(db, rcfg)

            return {
                "httpStatus": 200,
                "response": {
                    "ok": True,
                    "robotConfig": copy.deepcopy(rcfg),
                    "robotSystems": copy.deepcopy(rcfg.get("robotSystems") or ROBOT_SYSTEM_META),
                    "davinciSummary": dq_summary,
                    "configRevision": revs["robotConfig"],
                },
                "wal": _build_wal_spec(
                    action="robot_config_updated",
                    rcase=None,
                    rev_before=cur_cfg_rev,
                    rev_after=revs["robotConfig"],
                    config_rec=rcfg,
                    summary_extra={
                        "coordinators": rcfg["coordinators"],
                        "consultantStaffIds": rcfg["consultantStaffIds"],
                        "defaultSchedulerName": rcfg["defaultSchedulerName"],
                        "davinciQuota": rcfg["davinciQuota"],
                        "hinotoriStandardDailySlots": (rcfg.get("robotSystems") or {}).get("H", {}).get("standardDailySlots", 4),
                    },
                ),
            }

        return _run_wal_tx(
            action_key="robot_config_update",
            response_post_serializer=_mask_robot_response_payload,
            handler_fn=_tx,
        )

    # ───────────────────────── FEAT-263: 3-Tab Robot Assistants Sync ─────────────────────────

    @app.route("/api/robot-assistants", methods=["PATCH"])
    def patch_robot_assistants():
        def _tx(*, db, body, real_user, actor, catalog, cfg):
            if not can_edit_robot_assistants(real_user):
                raise ApprovalEngineError(
                    403,
                    "ROBOT_ASSIST_EDITOR_REQUIRED",
                    "Chỉ BS Minh và Ban Chủ nhiệm Khoa mới có quyền phân công Phụ 1–4 ca mổ Robot.",
                )
            _validate_allowed_fields(
                body,
                {"surgeryId", "robotCaseCode", "assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4", "expectedCaseRevision"},
            )

            raw_sid = body.get("surgeryId")
            raw_code = str(body.get("robotCaseCode") or "").strip()
            rcase = _find_robot_case(db, raw_code) if raw_code else None
            surg = None
            surgeries = db.get("surgeries") or []
            if is_pos_int(raw_sid):
                sid_int = int(raw_sid)
                surg = next((s for s in surgeries if isinstance(s, dict) and s.get("id") == sid_int), None)
            elif rcase is not None and is_pos_int(rcase.get("activeLinkedSurgeryId") or rcase.get("canonicalSurgeryId")):
                sid_int = int(rcase.get("activeLinkedSurgeryId") or rcase.get("canonicalSurgeryId"))
                surg = next((s for s in surgeries if isinstance(s, dict) and s.get("id") == sid_int), None)

            if surg is None:
                raise ApprovalEngineError(404, "SURGERY_NOT_FOUND", "Không tìm thấy ca mổ Robot đang hoạt động trên Lịch mổ tuần.")
            perms = _extended_robot_permissions(real_user, db)
            if surg.get("isTestSandboxCase") is True and not perms.get("canAccessSandbox"):
                raise ApprovalEngineError(404, "SURGERY_NOT_FOUND", "Không tìm thấy ca mổ Robot đang hoạt động.")
            if surg.get("approachType") != "robot" and surg.get("surgeryType") != "robot":
                raise ApprovalEngineError(422, "NOT_A_ROBOT_SURGERY", "API này chỉ dùng để phân công Phụ 1–4 cho ca mổ Robot.")

            if rcase is None and str(surg.get("robotCaseId") or "").strip():
                rcase = _find_robot_case(db, str(surg.get("robotCaseId")).strip())

            exp_rev = body.get("expectedCaseRevision")
            rev_before = int(surg.get("caseRevision", 1) or 1)
            if exp_rev is not None:
                if not is_strict_int(exp_rev) or int(exp_rev) != rev_before:
                    raise ApprovalEngineError(
                        409,
                        "CASE_REVISION_MISMATCH",
                        "Dữ liệu ca mổ vừa thay đổi trên hệ thống. Vui lòng tải lại trước khi lưu Phụ mổ.",
                        {"currentCaseRevision": rev_before, "expectedCaseRevision": exp_rev},
                    )

            a1 = _validate_assist_surgeon(db, body.get("assistSurgeon1")) if "assistSurgeon1" in body else (int(surg["assistSurgeon1"]) if is_pos_int(surg.get("assistSurgeon1")) else None)
            a2 = _validate_assist_surgeon(db, body.get("assistSurgeon2")) if "assistSurgeon2" in body else (int(surg["assistSurgeon2"]) if is_pos_int(surg.get("assistSurgeon2")) else None)
            a3 = _validate_assist_surgeon(db, body.get("assistSurgeon3")) if "assistSurgeon3" in body else (int(surg["assistSurgeon3"]) if is_pos_int(surg.get("assistSurgeon3")) else None)
            a4 = _validate_assist_surgeon(db, body.get("assistSurgeon4")) if "assistSurgeon4" in body else (int(surg["assistSurgeon4"]) if is_pos_int(surg.get("assistSurgeon4")) else None)

            s_date = str(surg.get("date") or "").strip()
            a1, a2, a3, a4 = validate_robot_assistants_and_conflicts(
                db,
                surgery_date=s_date,
                main_surgeon_id=surg.get("mainSurgeon"),
                assist_ids=[a1, a2, a3, a4],
            )

            old_assists = [
                int(surg["assistSurgeon1"]) if is_pos_int(surg.get("assistSurgeon1")) else None,
                int(surg["assistSurgeon2"]) if is_pos_int(surg.get("assistSurgeon2")) else None,
                int(surg["assistSurgeon3"]) if is_pos_int(surg.get("assistSurgeon3")) else None,
                int(surg["assistSurgeon4"]) if is_pos_int(surg.get("assistSurgeon4")) else None,
            ]
            surg["assistSurgeon1"] = a1
            surg["assistSurgeon2"] = a2
            surg["assistSurgeon3"] = a3
            surg["assistSurgeon4"] = a4
            rev_after = rev_before + 1
            surg["caseRevision"] = rev_after

            now_iso = now_vn_iso()
            uname = perms["username"]
            revs = db.setdefault("_revisions", {})
            revs["surgeries"] = int(revs.get("surgeries", 1)) + 1

            # C3: Hook existing PATCH /api/robot-assistants to notify Phụ 1–4 (Zero-PHI)
            new_assists = [a1, a2, a3, a4]
            committed_notifs = []
            actor_sid = real_user.get("staffId")
            date_fmt = f"{s_date[8:10]}/{s_date[5:7]}" if is_valid_iso_date(s_date) else (s_date or "—")
            ref_label = raw_code or f"ca #{surg.get('id')}"
            target_rcase = rcase if isinstance(rcase, dict) else {
                "robotCaseCode": str(surg.get("robotCaseId") or "").strip(),
                "canonicalSurgeryId": surg.get("id"),
                "isTestSandboxCase": surg.get("isTestSandboxCase") is True,
            }
            for slot_idx, (old_aid, new_aid) in enumerate(zip(old_assists, new_assists), start=1):
                if new_aid and new_aid != old_aid:
                    notes = build_robot_handoff_notifications(
                        db,
                        target_rcase,
                        actor_staff_id=actor_sid,
                        event_id=f"robot-assist:{surg.get('id')}:r{rev_after}:s{slot_idx}",
                        notif_type="robot_assistants_assigned",
                        message=f"Điều phối Robot ({ref_label}): Bạn được phân công Phụ {slot_idx} ngày {date_fmt}.",
                        recipient_staff_ids=[new_aid],
                    )
                    if notes:
                        committed_notifs.extend(notes)
            for old_aid in old_assists:
                if old_aid and old_aid not in new_assists:
                    notes_rm = build_robot_handoff_notifications(
                        db,
                        target_rcase,
                        actor_staff_id=actor_sid,
                        event_id=f"robot-assist-removed:{surg.get('id')}:r{rev_after}:u{old_aid}",
                        notif_type="robot_assistants_assigned",
                        message=f"Điều phối Robot ({ref_label}): Thay đổi phân công Phụ mổ ngày {date_fmt}.",
                        recipient_staff_ids=[old_aid],
                    )
                    if notes_rm:
                        committed_notifs.extend(notes_rm)
            if committed_notifs:
                db.setdefault("notifications", []).extend(copy.deepcopy(committed_notifs))
                revs["notifications"] = int(revs.get("notifications", 1)) + 1

            if rcase is not None:
                rcase["assistSurgeon1"] = a1
                rcase["assistSurgeon2"] = a2
                rcase["assistSurgeon3"] = a3
                rcase["assistSurgeon4"] = a4
                rcase["caseRevision"] = int(rcase.get("caseRevision", 1) or 1) + 1
                rcase["updatedAt"] = now_iso
                rcase["updatedBy"] = uname
                if isinstance(surg.get("robotSyncMeta"), dict):
                    surg["robotSyncMeta"]["robotCaseRevision"] = rcase["caseRevision"]
                    surg["robotSyncMeta"]["syncedAt"] = now_iso
                revs["robotCases"] = int(revs.get("robotCases", 1)) + 1

            sync_robot_surgeries_to_weekly_schedules(db)
            from surgery_approval_engine import _monday_week_key_of
            wk = _monday_week_key_of(s_date)
            sched_week = next((it for it in (db.get("schedules") or []) if isinstance(it, dict) and it.get("weekKey") == wk), None)

            return {
                "httpStatus": 200,
                "response": {
                    "ok": True,
                    "surgery": copy.deepcopy(surg),
                    "case": copy.deepcopy(rcase) if rcase is not None else None,
                    "scheduleWeek": copy.deepcopy(sched_week),
                    "dutyWarnings": compute_robot_assist_truc_bv_warnings(
                        db,
                        surgery_date=s_date,
                        case_slot=resolve_robot_case_slot(surg) or resolve_robot_case_slot(rcase),
                        assist_ids=[a1, a2, a3, a4],
                    ),
                    "davinciSummary": get_davinci_quota_summary(db, get_robot_config(db)),
                    "surgeriesRevision": revs["surgeries"],
                    "robotCasesRevision": int(revs.get("robotCases", 1)),
                    "schedulesRevision": int(revs.get("schedules", 1)),
                },
                "wal": _build_wal_spec(
                    action="robot_assistants_updated",
                    rcase=rcase,
                    rev_before=rev_before,
                    rev_after=rev_after,
                    linked_ops=[{"op": "upsert_active", "record": copy.deepcopy(surg)}],
                    record_ref=surg,
                    committed_notifications=committed_notifs,
                    surgery_id=surg.get("id"),
                    summary_extra={"surgeryId": surg.get("id"), "assistants": [a1, a2, a3, a4]},
                ),
            }

        return _run_wal_tx(
            action_key="robot_assistants_patch",
            response_post_serializer=_mask_robot_response_payload,
            handler_fn=_tx,
        )

    @app.route("/api/robot-assistants/merge-placeholder", methods=["POST"])
    def merge_robot_placeholder():
        def _tx(*, db, body, real_user, actor, catalog, cfg):
            raise ApprovalEngineError(
                410,
                "ROBOT_PLACEHOLDER_DISABLED",
                "Chức năng ca dự phòng đã ngừng sử dụng; vui lòng phân công Phụ 1–3 trực tiếp trên ca mổ Robot chính thức.",
            )

        return _run_wal_tx(
            action_key="robot_placeholder_merge",
            response_post_serializer=_mask_robot_response_payload,
            handler_fn=_tx,
        )

    @app.route("/api/robot/convert-approach", methods=["POST"])
    def convert_robot_approach():
        """FEAT-348: Atomically convert a scheduled/completed Robot case to Laparoscopic (noisoi) or Open (mo).
        Preserves robotCaseId link for conversion analytics, updates surgeryType/approachType/method/DVKT
        so Surgery Stats counts it under Laparoscopic/Open (0% Robot), and enforces RBAC + 14-day window
        (Admin/SuperAdmin override allowed for older cases).
        """
        def _tx(*, db, body, real_user, actor, catalog, cfg):
            perms = _extended_robot_permissions(real_user, db)
            is_admin = bool(perms.get("isAdmin") or perms.get("isSuperAdmin") or real_user.get("isAdmin") or real_user.get("isSuperAdmin"))
            uname = str(perms.get("username") or "").strip().lower()
            actor_sid = perms.get("staffId")
            actor_name = format_doctor_full_name(actor) or _staff_display_name(db, actor_sid, uname)
            now_iso = now_vn_iso()
            today_d = now_vn().date()
            week_mon_d = today_d - timedelta(days=today_d.weekday())

            raw_code = str(body.get("robotCaseCode") or body.get("robotCaseId") or "").strip()
            raw_sid = body.get("surgeryId")
            sid_int = int(raw_sid) if is_pos_int(raw_sid) else None

            rcase = _find_robot_case(db, raw_code) if raw_code else None
            if rcase is not None and rcase.get("status") == "archived_deleted":
                rcase = None

            srec = None
            surgeries = db.setdefault("surgeries", [])
            if sid_int is not None:
                for s in surgeries:
                    if isinstance(s, dict) and s.get("id") == sid_int:
                        srec = s
                        break
            if srec is None and rcase is not None:
                code_l = _robot_code_of(rcase)
                cid = rcase.get("canonicalSurgeryId") or rcase.get("activeLinkedSurgeryId")
                for s in surgeries:
                    if not isinstance(s, dict):
                        continue
                    if (is_pos_int(cid) and s.get("id") == int(cid)) or (code_l and str(s.get("robotCaseId") or "").strip() == code_l):
                        srec = s
                        break
            if rcase is None and srec is not None:
                link_code = str(srec.get("robotCaseId") or "").strip()
                if link_code:
                    cand = _find_robot_case(db, link_code)
                    if cand is not None and cand.get("status") != "archived_deleted":
                        rcase = cand

            if srec is None and rcase is None:
                raise ApprovalEngineError(404, "CASE_NOT_FOUND", "Không tìm thấy ca mổ Robot cần chuyển đổi.")

            if (srec and srec.get("isTestSandboxCase") is True) or (rcase and rcase.get("isTestSandboxCase") is True):
                if not perms.get("canAccessSandbox"):
                    raise ApprovalEngineError(404, "CASE_NOT_FOUND", "Không tìm thấy ca mổ Robot cần chuyển đổi.")

            # Check case is currently Robot and not already converted
            already_conv = bool(
                (srec and srec.get("convertedFromRobot"))
                or (rcase and rcase.get("intraopConversion"))
            )
            cur_is_robot = bool(
                (srec and _is_robot_surgery(srec))
                or (rcase and (
                    rcase.get("status") == "da_xep_robot"
                    or (rcase.get("status") == "da_mo" and not already_conv and str(rcase.get("scheduledApproach") or "robot") == "robot" and str(rcase.get("consultOutcome") or "robot") != "noisoi")
                ))
            )
            if already_conv or not cur_is_robot:
                raise ApprovalEngineError(409, "NOT_ROBOT_CASE", "Ca mổ này không phải ca Robot hoặc đã được chuyển đổi phương pháp trước đó.")

            # RBAC: Admin/BCN/SuperAdmin/RobotCoordinator/mainSurgeon/createdBy
            main_ids = set()
            creators = set()
            if srec:
                if is_pos_int(srec.get("mainSurgeon")):
                    main_ids.add(int(srec.get("mainSurgeon")))
                if srec.get("createdBy"):
                    creators.add(str(srec.get("createdBy")).strip().lower())
            if rcase:
                if is_pos_int(rcase.get("mainSurgeon")):
                    main_ids.add(int(rcase.get("mainSurgeon")))
                if rcase.get("createdBy"):
                    creators.add(str(rcase.get("createdBy")).strip().lower())
            allowed_actor = (
                is_admin
                or bool(perms.get("canManageRobot"))
                or (is_pos_int(actor_sid) and int(actor_sid) in main_ids)
                or (bool(uname) and uname in creators)
            )
            if not allowed_actor:
                raise ApprovalEngineError(403, "CONVERSION_FORBIDDEN", "Chỉ Ban Chủ nhiệm Khoa, Điều phối Robot, PTV chính hoặc BS tạo ca mới được chuyển đổi phương pháp sau mổ.")

            # 14-day window check (current week Monday OR <= 14 days after surgery date); Admin bypasses
            raw_date = str((srec or {}).get("date") or (rcase or {}).get("surgeryDate") or "").strip()[:10]
            case_d = None
            if is_valid_iso_date(raw_date):
                case_d = datetime.strptime(raw_date, "%Y-%m-%d").date()
            if case_d is not None and not is_admin:
                days_since = (today_d - case_d).days
                if case_d < week_mon_d and days_since > 14:
                    raise ApprovalEngineError(
                        403,
                        "CONVERSION_WINDOW_EXPIRED",
                        "Chỉ được chuyển đổi trong tuần hiện tại hoặc trong vòng 14 ngày sau ngày mổ. Vui lòng liên hệ Ban Chủ nhiệm Khoa để đối soát ca cũ hơn.",
                    )

            # Validate payload
            target_ap = str(body.get("targetApproach") or "").strip().lower()
            if target_ap not in ("noisoi", "mo"):
                raise ApprovalEngineError(422, "INVALID_TARGET_APPROACH", "Vui lòng chọn đường mổ thực tế: Nội soi hoặc Mổ mở.")
            target_stype = str(body.get("targetSurgeryType") or "chuongtrinh").strip().lower()
            if target_stype not in ("chuongtrinh", "yeucau", "bankhan"):
                raise ApprovalEngineError(422, "INVALID_SURGERY_TYPE", "Loại mổ thực tế phải là Chương trình, Yêu cầu hoặc Bán khẩn.")
            method = str(body.get("method") or "").strip()
            if len(method) < 3:
                raise ApprovalEngineError(422, "INVALID_METHOD", "Vui lòng nhập phương pháp phẫu thuật thực tế (tối thiểu 3 ký tự).")
            conv_reason = str(body.get("conversionReason") or body.get("reason") or "").strip()
            if len(conv_reason) < 5:
                raise ApprovalEngineError(422, "INVALID_REASON", "Vui lòng nhập hoặc chọn lý do chuyển đổi phương pháp (tối thiểu 5 ký tự).")

            is_outside = bool(body.get("isOutsideCatalog"))
            dvkt_code = str(body.get("dvktCode") or body.get("procedureCode") or "").strip()
            dvkt_name = str(body.get("dvktOfficialName") or body.get("procedureName") or "").strip()
            dvkt_entry_id = str(body.get("dvktEntryId") or ("OUTSIDE_CATALOG" if is_outside else "")).strip()
            dvkt_class = str(body.get("procedureClass") or body.get("procedureRank") or "").strip()
            outside_reason = str(body.get("outsideCatalogReason") or body.get("dvktOutsideReason") or "").strip()

            if is_outside:
                if len(outside_reason) < 5:
                    raise ApprovalEngineError(422, "OUTSIDE_REASON_REQUIRED", "Khi chọn Ngoài danh mục BVBD, vui lòng nhập lý do tối thiểu 5 ký tự.")
                dvkt_entry_id = "OUTSIDE_CATALOG"
                dvkt_code = "OUTSIDE"
                if not dvkt_name:
                    dvkt_name = method
            else:
                if not dvkt_code or not dvkt_name:
                    raise ApprovalEngineError(422, "DVKT_REQUIRED", "Vui lòng chọn 1 mã DVKT BVBD phù hợp (hoặc chọn Ngoài danh mục kèm lý do).")

            # Optional team & duration overrides
            opt_dur = body.get("duration")
            dur_val = None
            if opt_dur not in (None, ""):
                try:
                    dur_val = int(opt_dur)
                except (TypeError, ValueError):
                    raise ApprovalEngineError(422, "INVALID_DURATION", "Thời lượng mổ phải là số nguyên từ 15 đến 900 phút.")
                if dur_val < 15 or dur_val > 900:
                    raise ApprovalEngineError(422, "INVALID_DURATION", "Thời lượng mổ phải trong khoảng 15–900 phút.")

            team_updates = {}
            for k in ("mainSurgeon", "assistSurgeon1", "assistSurgeon2", "assistSurgeon3", "assistSurgeon4"):
                if k in body:
                    raw_v = body.get(k)
                    if raw_v in (None, ""):
                        team_updates[k] = None
                    elif is_pos_int(raw_v):
                        team_updates[k] = int(raw_v)
                    else:
                        raise ApprovalEngineError(422, "INVALID_TEAM", f"Mã bác sĩ không hợp lệ ở trường {k}.")

            if team_updates:
                merged_team = [
                    team_updates.get("mainSurgeon", (srec or rcase or {}).get("mainSurgeon")),
                    team_updates.get("assistSurgeon1", (srec or rcase or {}).get("assistSurgeon1")),
                    team_updates.get("assistSurgeon2", (srec or rcase or {}).get("assistSurgeon2")),
                    team_updates.get("assistSurgeon3", (srec or rcase or {}).get("assistSurgeon3")),
                    team_updates.get("assistSurgeon4", (srec or rcase or {}).get("assistSurgeon4")),
                ]
                non_empty_team = [int(x) for x in merged_team if is_pos_int(x)]
                if len(non_empty_team) != len(set(non_empty_team)):
                    raise ApprovalEngineError(422, "DUPLICATE_TEAM_MEMBER", "Một bác sĩ không thể giữ 2 vị trí trong cùng ê-kíp mổ.")

            revs = db.setdefault("_revisions", {})
            linked_ops = []
            rev_before = int((rcase or srec or {}).get("caseRevision") or 1)
            code = _robot_code_of(rcase) if rcase is not None else str((srec or {}).get("robotCaseId") or "").strip()

            orig_sys = normalize_robot_system((srec or {}).get("robotSystem") or (rcase or {}).get("robotSystem") or "")
            orig_slot = str((srec or {}).get("robotCaseSlot") or (rcase or {}).get("caseSlot") or "").strip()
            orig_method = str((srec or {}).get("method") or (rcase or {}).get("robotProcedure") or "").strip()

            conv_meta = {
                "from": "robot",
                "to": target_ap,
                "surgeryType": target_stype,
                "robotCaseId": code,
                "originalRobotSystem": orig_sys,
                "originalCaseSlot": orig_slot,
                "originalMethod": orig_method,
                "method": method,
                "dvktCode": dvkt_code,
                "dvktOfficialName": dvkt_name,
                "reason": conv_reason,
                "convertedAt": now_iso,
                "convertedBy": uname,
                "convertedByName": actor_name,
            }

            if srec is not None:
                srec["surgeryType"] = target_stype
                srec["approachType"] = target_ap
                srec["method"] = method
                srec["dvktEntryId"] = dvkt_entry_id
                srec["dvktCode"] = dvkt_code
                srec["dvktOfficialName"] = dvkt_name
                if dvkt_class:
                    srec["procedureClass"] = dvkt_class
                srec["dvktOutsideReason"] = outside_reason if is_outside else ""
                srec["isOutsideCatalog"] = is_outside
                srec["robotSystem"] = ""
                srec["robotCaseSlot"] = ""
                if dur_val is not None:
                    srec["duration"] = dur_val
                for tk, tv in team_updates.items():
                    srec[tk] = tv
                if code and not srec.get("robotCaseId"):
                    srec["robotCaseId"] = code
                if isinstance(srec.get("robotSyncMeta"), dict):
                    srec["robotSyncMeta"]["scheduledApproach"] = target_ap
                    srec["robotSyncMeta"]["robotSystem"] = ""
                    srec["robotSyncMeta"]["caseSlot"] = ""
                srec["convertedFromRobot"] = copy.deepcopy(conv_meta)
                srec["caseRevision"] = int(srec.get("caseRevision") or 1) + 1
                srec["updatedAt"] = now_iso
                srec["updatedBy"] = uname
                revs["surgeries"] = int(revs.get("surgeries", 1)) + 1
                linked_ops.append({"op": "upsert_active", "record": copy.deepcopy(srec)})

            if rcase is not None:
                if rcase.get("status") == "da_mo" or (case_d is not None and case_d <= today_d):
                    rcase["status"] = "da_mo"
                else:
                    rcase["status"] = "da_xep_noisoi" if target_ap == "noisoi" else "da_mo"
                rcase["scheduledApproach"] = target_ap
                rcase["scheduledSurgeryType"] = target_stype
                rcase["consultOutcome"] = target_ap
                rcase["robotSystem"] = ""
                rcase["caseSlot"] = ""
                rcase["robotProcedure"] = method
                rcase["dvktEntryId"] = dvkt_entry_id
                rcase["dvktCode"] = dvkt_code
                rcase["dvktOfficialName"] = dvkt_name
                if dvkt_class:
                    rcase["procedureClass"] = dvkt_class
                rcase["isOutsideCatalog"] = is_outside
                rcase["dvktOutsideReason"] = outside_reason if is_outside else ""
                for tk, tv in team_updates.items():
                    rcase[tk] = tv
                rcase["intraopConversion"] = copy.deepcopy(conv_meta)
                rcase["linkState"] = "active" if srec is not None else rcase.get("linkState", "none")
                rcase["caseRevision"] = int(rcase.get("caseRevision") or 1) + 1
                rcase["updatedAt"] = now_iso
                rcase["updatedBy"] = uname
                revs["robotCases"] = int(revs.get("robotCases", 1)) + 1

            sync_robot_surgeries_to_weekly_schedules(db)
            rev_after = int((rcase or srec or {}).get("caseRevision") or (rev_before + 1))

            return {
                "httpStatus": 200,
                "response": {
                    "ok": True,
                    "surgery": copy.deepcopy(srec) if srec is not None else None,
                    "case": copy.deepcopy(rcase) if rcase is not None else None,
                    "conversion": conv_meta,
                    "revisions": {
                        "surgeries": int(revs.get("surgeries", 1)),
                        "robotCases": int(revs.get("robotCases", 1)),
                    },
                    "davinciSummary": get_davinci_quota_summary(db, get_robot_config(db)),
                },
                "wal": _build_wal_spec(
                    action="robot_converted_approach",
                    rcase=rcase,
                    rev_before=rev_before,
                    rev_after=rev_after,
                    linked_ops=linked_ops,
                    record_ref=rcase or srec,
                    surgery_id=(srec or {}).get("id"),
                    summary_extra={
                        "targetApproach": target_ap,
                        "targetSurgeryType": target_stype,
                        "reason": conv_reason,
                        "dvktCode": dvkt_code,
                    },
                ),
            }

        return _run_wal_tx(
            action_key="robot_convert_approach",
            response_post_serializer=_mask_robot_response_payload,
            handler_fn=_tx,
        )
