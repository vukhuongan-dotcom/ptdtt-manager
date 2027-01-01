#!/usr/bin/env python3
"""
PTDTT Manager — Flask Production Server
Serves the web app + JSON data API + EMR Proxy.
"""

import os
import json
import hashlib
import re
import uuid
import ssl
import threading
import glob
import shutil
import copy
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlencode
from http.cookiejar import CookieJar
import urllib.request
import urllib.error

from flask import Flask, request, jsonify, send_from_directory, abort, Response, make_response
import base64
import jwt as pyjwt
import bcrypt
import html as html_mod
from functools import wraps
from notification_engine import (
    get_staff_unread_and_rev,
    is_notif_pilot_staff,
    mirror_legacy_notifications_to_store,
)
from notification_push import enqueue_push, recover_pending_pushes_on_startup
from notification_routes import register_notification_routes

# ────────────────────────────── Config ──────────────────────────────
BASE_DIR  = os.path.dirname(os.path.abspath(__file__))
DATA_DIR  = os.environ.get('PTDTT_DATA_DIR') or os.path.join(BASE_DIR, 'data')
DATA_FILE = os.path.join(DATA_DIR, 'db.json')
LOG_DIR   = os.environ.get('PTDTT_LOG_DIR') or os.path.join(BASE_DIR, 'logs')
AUTH_FILE = os.path.join(DATA_DIR, 'auth.json')
JWT_SECRET = os.environ.get('JWT_SECRET')
if not JWT_SECRET:
    raise RuntimeError('JWT_SECRET environment variable is required. Set it in /etc/systemd/system/ptdtt.service or .env')
JWT_EXPIRY_HOURS = int(os.environ.get('JWT_EXPIRY_HOURS', '8'))
PORT      = int(os.environ.get('PORT', 5000))
MIN_CLIENT_BUILD = int(os.environ.get('MIN_CLIENT_BUILD', '2610312158'))
PASSWORD_MIN_LENGTH = int(os.environ.get('PASSWORD_MIN_LENGTH', '10'))
LOGIN_WINDOW_MINUTES = int(os.environ.get('LOGIN_WINDOW_MINUTES', '15'))
LOGIN_MAX_ATTEMPTS = int(os.environ.get('LOGIN_MAX_ATTEMPTS', '5'))
LOGIN_LOCKOUT_MINUTES = int(os.environ.get('LOGIN_LOCKOUT_MINUTES', '15'))

# EMR
EMR_BASE          = 'https://emr.com.vn:83'
EMR_DATA_URL      = f'{EMR_BASE}/DienBienLamSang/Index1'
EMR_LOGIN_URL     = EMR_BASE + '/'
EMR_LOGIN_POST_URL= EMR_BASE + '/'
EMR_USER = os.environ.get('EMR_USER', '')
EMR_PASS = os.environ.get('EMR_PASS', '')
EMR_PROXY_ENABLED = os.environ.get('EMR_PROXY_ENABLED', '1').strip().lower() not in ('0', 'false', 'off', 'no')
EMR_BACKOFF_MAX_SEC = 1800

def _has_emr_credentials() -> bool:
    """Return True only when both EMR_USER and EMR_PASS are non-empty."""
    return bool(str(EMR_USER or '').strip() and str(EMR_PASS or '').strip())

def _resolve_dev_host() -> str:
    """Bind dev Flask server to loopback by default; require PTDTT_DEV_HOST for LAN exposure."""
    return os.environ.get('PTDTT_DEV_HOST', '').strip() or '127.0.0.1'

# Allowlisted collections that admin can write via PUT /api/data/<collection>
WRITE_COLLECTIONS = {
    'staff', 'staffStatuses', 'schedules', 'tasks', 'tasksTrash', 'plans', 'patients',
    'reports7h', 'reports16h', 'shcmSchedule', 'surgerySchedule', 'surgeries', 'surgeriesTrash',
    'notifications', 'rooms', 'departedStaff', 'externalDoctors', 'shcmSettings',
    'conferences', 'nckhItems', 'specialTeams'
}

# FEAT-318: All 24 synchronized collections/dicts tracked by revision & delta sync
DELTA_SYNC_KEYS = tuple(sorted(
    WRITE_COLLECTIONS | {'surgicalColumnSchedules', 'surgeryApprovalConfig', 'approvalDelegations'}
))
_SURGERY_DELTA_LOG_MAX = 250
_SURGERY_DELTA_RESET_THRESHOLD = 200

_REVISIONS_CACHE: dict[tuple, tuple[dict[str, int], str, dict]] = {}
_REVISIONS_CACHE_LOCK = threading.Lock()
_REVISIONS_CACHE_MAX = 16

# ────────────────────────────── Flask App ──────────────────────────────
app = Flask(__name__, static_folder=None)

# Prevent caching on API responses
@app.after_request
def add_no_cache_headers(response):
    response.headers.setdefault('X-Frame-Options', 'DENY')
    response.headers.setdefault('X-Content-Type-Options', 'nosniff')
    response.headers.setdefault('Referrer-Policy', 'same-origin')
    response.headers.setdefault('Cross-Origin-Opener-Policy', 'same-origin')
    response.headers.setdefault('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    # SEC-01: Content Security Policy
    response.headers.setdefault(
        'Content-Security-Policy',
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline'; "
        "style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; "
        "font-src 'self' https://fonts.gstatic.com data:; "
        "img-src 'self' data: blob:; "
        "connect-src 'self'; "
        "frame-ancestors 'none'; "
        "object-src 'none'; "
        "base-uri 'self';"
    )
    if request.path.startswith('/api/'):
        response.headers['Cache-Control'] = 'private, no-store, no-cache, must-revalidate, max-age=0'
        response.headers['Pragma'] = 'no-cache'
        response.headers['Expires'] = '0'
    return response

from surgery_approval_engine import (
    DAVINCI_AUTO_RETIRE_AFTER,
    PROTECTED_APPROVAL_COLLECTIONS,
    ApprovalEngineError,
    can_edit_robot_assistants,
    can_user_access_sandbox,
    filter_db_payload_for_user,
    get_journal_path,
    get_robot_config,
    is_davinci_available,
    is_valid_iso_date,
    normalize_robot_system,
    protect_and_reconcile_surgeries_put,
    reconcile_journal_and_db,
    resolve_live_user_fail_closed,
    resolve_robot_permissions,
    serialize_robot_case_for_user,
    sync_robot_surgeries_to_weekly_schedules,
    validate_robot_assistants_and_conflicts,
)
from surgery_approval_routes import ensure_approval_bootstrapped, register_surgery_approval_routes
from robot_schedule_routes import ensure_robot_bootstrapped, register_robot_schedule_routes

# Cross-process file lock (works across Gunicorn workers)
import fcntl
_DB_LOCK_FILE = os.path.join(DATA_DIR, '.db.lock')

class _CrossProcessLock:
    """Thread-safe + cross-process file lock using threading.RLock + fcntl.flock."""
    def __init__(self, path=None):
        self._path = path
        self._tlock = threading.RLock()
        self._local = threading.local()

    def __enter__(self):
        self._tlock.acquire()
        depth = getattr(self._local, 'depth', 0)
        if depth == 0:
            try:
                lock_path = self._path or _DB_LOCK_FILE
                os.makedirs(os.path.dirname(lock_path), exist_ok=True)
                fd = open(lock_path, 'a+')
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX)
                except Exception:
                    fd.close()
                    raise
                self._local.fd = fd
            except Exception:
                self._tlock.release()
                raise
        self._local.depth = depth + 1
        return self

    def __exit__(self, *args):
        depth = getattr(self._local, 'depth', 0)
        if depth <= 0:
            return
        depth -= 1
        self._local.depth = depth
        try:
            if depth == 0:
                fd = getattr(self._local, 'fd', None)
                self._local.fd = None
                if fd is not None:
                    try:
                        fcntl.flock(fd, fcntl.LOCK_UN)
                    finally:
                        fd.close()
        finally:
            self._tlock.release()

_data_lock = _CrossProcessLock()

# ────────────────────────────── Data helpers ──────────────────────────────
def _ensure_data_dir():
    os.makedirs(DATA_DIR, exist_ok=True)
    if not os.path.exists(DATA_FILE):
        with open(DATA_FILE, 'w', encoding='utf-8') as f:
            json.dump({}, f)

def snapshot_data_file(prefix='put'):
    """Keep rolling point-in-time snapshots before full DB overwrite."""
    if not os.path.exists(DATA_FILE):
        return
    snap_dir = os.path.join(DATA_DIR, 'snapshots')
    os.makedirs(snap_dir, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    snap_path = os.path.join(snap_dir, f'{prefix}-{stamp}.json')
    shutil.copy2(DATA_FILE, snap_path)

    snapshots = sorted(glob.glob(os.path.join(snap_dir, f'{prefix}-*.json')))
    while len(snapshots) > 100:
        old = snapshots.pop(0)
        try:
            os.remove(old)
        except OSError:
            pass

def _client_build():
    raw = request.headers.get('X-Client-Build', '0') if request else '0'
    try:
        return int(raw)
    except (TypeError, ValueError):
        return 0

def _get_file_version():
    """Get file modification time as version string (works across all workers)"""
    try:
        return str(os.path.getmtime(DATA_FILE))
    except Exception:
        return '0'

def load_data():
    _ensure_data_dir()
    with _data_lock:
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)

def save_data(data):
    _ensure_data_dir()
    data['_lastModified'] = datetime.now().isoformat()
    with _data_lock:
        tmp = DATA_FILE + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, DATA_FILE)

def _get_data_stat_sig():
    try:
        st = os.stat(DATA_FILE)
        return (st.st_mtime_ns, st.st_size, st.st_ino)
    except OSError:
        return None


def _extract_delta_revisions(data: dict) -> dict[str, int]:
    revs = (data or {}).get('_revisions')
    if not isinstance(revs, dict):
        revs = {}
    out = {}
    for col in DELTA_SYNC_KEYS:
        try:
            out[col] = int(revs.get(col, 1) or 1)
        except (TypeError, ValueError):
            out[col] = 1
    return out


def _compute_sync_content_hash(data: dict) -> str:
    subset = {}
    for col in DELTA_SYNC_KEYS:
        if col in data:
            subset[col] = data[col]
        elif col in WRITE_COLLECTIONS:
            subset[col] = []
        else:
            subset[col] = {}
    raw = json.dumps(subset, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()[:16]


def _compute_sync_scope_sig(live_user: dict, allow_sbx: bool) -> str:
    seed = (
        f"uid:{(live_user or {}).get('staffId')}:"
        f"adm:{int(bool(_is_admin(live_user or {})))}:"
        f"sa:{int(bool((live_user or {}).get('isSuperAdmin')))}:"
        f"sbx:{int(bool(allow_sbx))}"
    )
    return hashlib.sha256(seed.encode('utf-8')).hexdigest()[:16]


def _store_revisions_cache(stat_sig, revs: dict[str, int], content_hash: str, approval_cfg: dict) -> None:
    if stat_sig is None:
        return
    cache_key = (DATA_FILE, stat_sig)
    with _REVISIONS_CACHE_LOCK:
        stale_keys = [k for k in _REVISIONS_CACHE if k[0] == DATA_FILE and k[1] != stat_sig]
        for sk in stale_keys:
            _REVISIONS_CACHE.pop(sk, None)
        if len(_REVISIONS_CACHE) >= _REVISIONS_CACHE_MAX:
            oldest_key = next(iter(_REVISIONS_CACHE))
            _REVISIONS_CACHE.pop(oldest_key, None)
        _REVISIONS_CACHE[cache_key] = (copy.deepcopy(revs), content_hash, copy.deepcopy(approval_cfg))


def _get_cached_revisions_meta(data: dict | None = None) -> tuple[dict[str, int], str, dict]:
    stat_sig = _get_data_stat_sig()
    if stat_sig is not None:
        cache_key = (DATA_FILE, stat_sig)
        with _REVISIONS_CACHE_LOCK:
            hit = _REVISIONS_CACHE.get(cache_key)
        if hit is not None:
            return hit
    if data is None:
        data = load_data()
        stat_sig = _get_data_stat_sig()
    revs = _extract_delta_revisions(data)
    content_hash = _compute_sync_content_hash(data)
    raw_cfg = data.get('surgeryApprovalConfig')
    approval_cfg = copy.deepcopy(raw_cfg) if isinstance(raw_cfg, dict) else {}
    _store_revisions_cache(stat_sig, revs, content_hash, approval_cfg)
    return revs, content_hash, approval_cfg


def _record_atomic_delta_metadata(raw_before: str | None, after_data: dict) -> None:
    if not raw_before or not isinstance(after_data, dict):
        return
    try:
        before_db = json.loads(raw_before)
    except Exception:
        return
    if not isinstance(before_db, dict):
        return

    before_revs = before_db.get('_revisions') if isinstance(before_db.get('_revisions'), dict) else {}
    revs = after_data.setdefault('_revisions', {})
    for col in DELTA_SYNC_KEYS:
        if before_db.get(col) != after_data.get(col):
            try:
                prev_r = int(before_revs.get(col, 1) or 1)
            except (TypeError, ValueError):
                prev_r = 1
            try:
                cur_r = int(revs.get(col, 1) or 1)
            except (TypeError, ValueError):
                cur_r = 1
            if cur_r <= prev_r:
                revs[col] = prev_r + 1

    try:
        prev_surg_rev = int(before_revs.get('surgeries', 1) or 1)
    except (TypeError, ValueError):
        prev_surg_rev = 1
    try:
        new_surg_rev = int(revs.get('surgeries', 1) or 1)
    except (TypeError, ValueError):
        new_surg_rev = 1

    surg_changed = before_db.get('surgeries') != after_data.get('surgeries')
    if surg_changed or new_surg_rev > prev_surg_rev:
        bmap = {
            s['id']: s
            for s in (before_db.get('surgeries') or [])
            if isinstance(s, dict) and s.get('id') is not None
        }
        amap = {
            s['id']: s
            for s in (after_data.get('surgeries') or [])
            if isinstance(s, dict) and s.get('id') is not None
        }
        upserted_ids = [sid for sid, rec in amap.items() if sid not in bmap or bmap[sid] != rec]
        deleted_ids = [sid for sid in bmap if sid not in amap]

        dlog = after_data.get('_surgeryDeltaLog')
        if not isinstance(dlog, list):
            dlog = []
        dlog = [e for e in dlog if isinstance(e, dict) and int(e.get('rev', 0) or 0) < new_surg_rev]
        if (new_surg_rev - prev_surg_rev) > 1 or (len(upserted_ids) + len(deleted_ids) > _SURGERY_DELTA_RESET_THRESHOLD):
            dlog.append({'rev': new_surg_rev, 'reset': True})
        else:
            dlog.append({'rev': new_surg_rev, 'u': upserted_ids, 'd': deleted_ids})
        if len(dlog) > _SURGERY_DELTA_LOG_MAX:
            dlog = dlog[-_SURGERY_DELTA_LOG_MAX:]
        after_data['_surgeryDeltaLog'] = dlog


class atomic_update:
    """Context manager for atomic read-modify-write on db.json.
    Holds cross-process file lock for the entire duration.
    Usage:
        with atomic_update() as data:
            data['surgeries'] = new_surgeries
    # save_data is called automatically on exit
    """
    def __init__(self):
        self._data = None
        self._raw_before = None
    def __enter__(self):
        _ensure_data_dir()
        self._fd = open(_DB_LOCK_FILE, 'a+')
        fcntl.flock(self._fd, fcntl.LOCK_EX)
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            raw_text = f.read()
        self._raw_before = raw_text
        self._data = json.loads(raw_text)
        return self._data
    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            if exc_type is None and self._data is not None:
                _record_atomic_delta_metadata(self._raw_before, self._data)
                self._data['_lastModified'] = datetime.now().isoformat()
                tmp = DATA_FILE + '.tmp'
                with open(tmp, 'w', encoding='utf-8') as f:
                    json.dump(self._data, f, ensure_ascii=False, separators=(',', ':'))
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp, DATA_FILE)
                stat_sig = _get_data_stat_sig()
                revs = _extract_delta_revisions(self._data)
                content_hash = _compute_sync_content_hash(self._data)
                raw_cfg = self._data.get('surgeryApprovalConfig')
                approval_cfg = copy.deepcopy(raw_cfg) if isinstance(raw_cfg, dict) else {}
                _store_revisions_cache(stat_sig, revs, content_hash, approval_cfg)
        finally:
            fcntl.flock(self._fd, fcntl.LOCK_UN)
            self._fd.close()
        return False

# ────────────────────────────── Audit Logging ──────────────────────────────
def _ensure_log_dir():
    os.makedirs(LOG_DIR, exist_ok=True)
    # Ensure group-write so ptdtt service user can create log files
    try:
        os.chmod(LOG_DIR, 0o775)
    except Exception:
        pass

def audit_log(user, action, details=None):
    """Write an audit log entry (JSON Lines format, daily files)"""
    _ensure_log_dir()
    today = datetime.now().strftime('%Y-%m-%d')
    log_file = os.path.join(LOG_DIR, f'audit_{today}.jsonl')
    entry = {
        'ts': datetime.now().isoformat(),
        'user': user or 'anonymous',
        'action': action,
        'ip': request.remote_addr if request else None,
        'details': details
    }
    try:
        is_new = not os.path.exists(log_file)
        with open(log_file, 'a', encoding='utf-8') as f:
            f.write(json.dumps(entry, ensure_ascii=False) + '\n')
        if is_new:
            try:
                os.chmod(log_file, 0o664)
            except Exception:
                pass
    except Exception as e:
        print(f'[Audit] FAILED to write log: {e}', flush=True)


# Fields to display per collection in diff summaries
_DIFF_LABEL_FIELDS = {
    'surgeries':      ['patientName', 'birthYear', 'date', 'mainSurgeon', 'diagnosis', 'method', 'approachType', 'duration', 'notes'],
    'staff':          ['name', 'role', 'title', 'phone', 'email', 'status'],
    'staffStatuses':  ['staffId', 'date', 'status', 'note'],
    'schedules':      ['weekKey', 'date', 'surgeon', 'notes'],
    'shcmSchedule':   ['date', 'title', 'presenter', 'type', 'location'],
    'plans':          ['title', 'type', 'date', 'status', 'assignee'],
    'tasks':          ['title', 'assignee', 'status', 'dueDate', 'priority'],
    'notifications':  ['title', 'content', 'type'],
    'nckhItems':      ['category', 'title', 'decisionNumber', 'submissionDate', 'year', 'principalInvestigator', 'status', 'note'],
}

def _record_label(rec, collection):
    """Return a short human-readable label for a record."""
    fields = _DIFF_LABEL_FIELDS.get(collection, [])
    parts = [str(rec.get(f, '')) for f in fields[:3] if rec.get(f)]
    return ' — '.join(parts) if parts else f"id={rec.get('id', '?')}"

def diff_collection(old_items, new_items, collection):
    """
    Compare two lists of records (keyed by 'id') and return a structured diff:
    {
      added:   [ {id, label, record} ],
      removed: [ {id, label, record} ],
      changed: [ {id, label, from: {field: old_val}, to: {field: new_val}} ]
    }
    Only includes field-level diff for watched fields, ignores 'updatedBy' noise.
    """
    IGNORE_FIELDS = {'updatedBy', 'createdBy', 'id'}
    watch_fields = set(_DIFF_LABEL_FIELDS.get(collection, []))

    old_map = {r['id']: r for r in old_items if isinstance(r, dict) and 'id' in r}
    new_map = {r['id']: r for r in new_items if isinstance(r, dict) and 'id' in r}

    added, removed, changed = [], [], []

    for rid, rec in new_map.items():
        if rid not in old_map:
            added.append({'id': rid, 'label': _record_label(rec, collection), 'record': rec})

    for rid, rec in old_map.items():
        if rid not in new_map:
            removed.append({'id': rid, 'label': _record_label(rec, collection), 'record': rec})

    for rid in set(old_map) & set(new_map):
        old_r, new_r = old_map[rid], new_map[rid]
        frm, to = {}, {}
        all_keys = (set(old_r) | set(new_r)) - IGNORE_FIELDS
        for k in all_keys:
            # Only track meaningful field changes (watched fields or any non-ignored)
            if watch_fields and k not in watch_fields:
                continue
            ov, nv = old_r.get(k), new_r.get(k)
            if ov != nv:
                frm[k] = ov
                to[k] = nv
        if frm:
            changed.append({
                'id': rid,
                'label': _record_label(new_r, collection),
                'from': frm,
                'to': to
            })

    return {'added': added, 'removed': removed, 'changed': changed}

def _cleanup_old_logs(days=90):
    """Remove audit logs older than N days"""
    _ensure_log_dir()
    cutoff = datetime.now() - timedelta(days=days)
    for f in glob.glob(os.path.join(LOG_DIR, 'audit_*.jsonl')):
        try:
            date_str = os.path.basename(f).replace('audit_', '').replace('.jsonl', '')
            file_date = datetime.strptime(date_str, '%Y-%m-%d')
            if file_date < cutoff:
                os.remove(f)
        except Exception:
            pass

# ────────────────────────────── Auth Middleware ──────────────────────────────
_VN_TZ = timezone(timedelta(hours=7))


def _now_vn():
    return datetime.now(_VN_TZ)


def _parse_active_from(raw_val):
    """Parse activeFrom in Vietnam timezone (+07:00). Supports 'YYYY-MM-DD' and ISO datetime 'YYYY-MM-DDTHH:MM(:SS)(+07:00)'."""
    s = str(raw_val or '').strip()
    if not s:
        raise ValueError('empty activeFrom')
    if len(s) == 10 and s[4] == '-' and s[7] == '-':
        d = date.fromisoformat(s)
        dt = datetime(d.year, d.month, d.day, 0, 0, 0, tzinfo=_VN_TZ)
        return dt, d.strftime('%d/%m/%Y')
    dt = datetime.fromisoformat(s.replace(' ', 'T'))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=_VN_TZ)
    else:
        dt = dt.astimezone(_VN_TZ)
    return dt, f"{dt.strftime('%H:%M')} ngày {dt.strftime('%d/%m/%Y')}"


def _get_current_user():
    """Extract and verify JWT from Authorization header (Fail-Closed).
    Returns payload dict with live user info, or None.
    Sets request._auth_store_error = True if auth.json is missing or corrupted.
    Sets request._session_revoked = True if sessionEpoch changed (password reset/changed)."""
    request._auth_store_error = False
    request._session_revoked = False
    auth_header = request.headers.get('Authorization', '')
    if not auth_header.startswith('Bearer '):
        return None
    payload = _verify_jwt(auth_header[7:])
    if not payload:
        return None
    if not os.path.isfile(AUTH_FILE):
        request._auth_store_error = True
        return None
    try:
        with _auth_lock:
            with open(AUTH_FILE, 'r', encoding='utf-8') as f:
                auth_data = json.load(f)
        if _sanitize_auth_payload(auth_data):
            _save_auth(auth_data)
    except Exception:
        request._auth_store_error = True
        return None

    username = payload.get('sub')
    user = (auth_data.get('users') or {}).get(username) if isinstance(auth_data, dict) else None
    if not isinstance(user, dict):
        return None
    if user.get('disabled'):
        active_from = user.get('activeFrom')
        if active_from:
            try:
                target_dt, _ = _parse_active_from(active_from)
                if _now_vn() >= target_dt:
                    user['disabled'] = False
                    user.pop('activeFrom', None)
                    _save_auth(auth_data)
                else:
                    return None
            except ValueError:
                return None
        else:
            return None

    live_epoch = int(user.get('sessionEpoch', 1) or 1)
    jwt_epoch = payload.get('sessionEpoch')
    if (jwt_epoch is None and live_epoch != 1) or (jwt_epoch is not None and int(jwt_epoch) != live_epoch):
        request._session_revoked = True
        return None

    payload['name'] = user.get('name', payload.get('name', ''))
    payload['title'] = user.get('title', payload.get('title', ''))
    payload['role'] = user.get('role', payload.get('role', ''))
    payload['isAdmin'] = user.get('isAdmin', False)
    payload['isSuperAdmin'] = user.get('isSuperAdmin', False)
    payload['staffId'] = user.get('staffId', payload.get('staffId', 0))
    payload['color'] = user.get('color', payload.get('color', '#6366f1'))
    payload['sessionEpoch'] = live_epoch
    payload['mustChangePassword'] = bool(user.get('mustChangePassword', False))
    return payload

def _auth_store_503_response():
    return jsonify({
        'error': 'Kho tài khoản xác thực tạm thời không truy cập được (Fail-Closed).',
        'code': 'AUTH_STORE_UNAVAILABLE',
        'errorCode': 'AUTH_STORE_UNAVAILABLE',
    }), 503

def _session_revoked_401_response():
    return jsonify({
        'error': 'Mật khẩu tài khoản đã được thay đổi. Vui lòng đăng nhập lại bằng mật khẩu mới.',
        'code': 'SESSION_REVOKED_PASSWORD_CHANGED',
        'errorCode': 'SESSION_REVOKED_PASSWORD_CHANGED',
    }), 401

def _must_change_password_guard(payload):
    if (
        isinstance(payload, dict)
        and payload.get('mustChangePassword') is True
        and request.method in ('POST', 'PUT', 'DELETE', 'PATCH')
        and request.path not in ('/api/auth/password', '/api/auth/logout')
    ):
        return jsonify({
            'error': 'Tài khoản đang sử dụng mật khẩu mặc định — bắt buộc đổi mật khẩu cá nhân trước khi thao tác.',
            'code': 'PASSWORD_CHANGE_REQUIRED',
            'errorCode': 'PASSWORD_CHANGE_REQUIRED',
            'mustChangePassword': True,
        }), 403
    return None

def require_auth(f):
    """Decorator: require valid JWT + active user for this endpoint (Fail-Closed)"""
    @wraps(f)
    def decorated(*args, **kwargs):
        payload = _get_current_user()
        if getattr(request, '_auth_store_error', False):
            return _auth_store_503_response()
        if getattr(request, '_session_revoked', False):
            return _session_revoked_401_response()
        if not payload:
            return jsonify({'error': 'Authentication required'}), 401
        pw_guard = _must_change_password_guard(payload)
        if pw_guard is not None:
            return pw_guard
        request._user = payload  # Attach user info to request
        return f(*args, **kwargs)
    return decorated

def require_admin(f):
    """Decorator: require admin JWT for this endpoint (Fail-Closed)"""
    @wraps(f)
    def decorated(*args, **kwargs):
        payload = _get_current_user()
        if getattr(request, '_auth_store_error', False):
            return _auth_store_503_response()
        if getattr(request, '_session_revoked', False):
            return _session_revoked_401_response()
        if not payload:
            return jsonify({'error': 'Authentication required'}), 401
        if not payload.get('isAdmin') and not payload.get('isSuperAdmin'):
            return jsonify({'error': 'Admin access required'}), 403
        pw_guard = _must_change_password_guard(payload)
        if pw_guard is not None:
            return pw_guard
        request._user = payload
        return f(*args, **kwargs)
    return decorated

def require_superadmin(f):
    """Decorator: require superadmin JWT for this endpoint (Fail-Closed)"""
    @wraps(f)
    def decorated(*args, **kwargs):
        payload = _get_current_user()
        if getattr(request, '_auth_store_error', False):
            return _auth_store_503_response()
        if getattr(request, '_session_revoked', False):
            return _session_revoked_401_response()
        if not payload:
            return jsonify({'error': 'Authentication required'}), 401
        if not payload.get('isSuperAdmin'):
            return jsonify({'error': 'Super admin access required'}), 403
        pw_guard = _must_change_password_guard(payload)
        if pw_guard is not None:
            return pw_guard
        request._user = payload
        return f(*args, **kwargs)
    return decorated

def require_column_verifier(f):
    """Decorator: require admin OR explicit column-verify permission (Fail-Closed)."""
    @wraps(f)
    def decorated(*args, **kwargs):
        payload = _get_current_user()
        if getattr(request, '_auth_store_error', False):
            return _auth_store_503_response()
        if getattr(request, '_session_revoked', False):
            return _session_revoked_401_response()
        if not payload:
            return jsonify({'error': 'Authentication required'}), 401
        if not _can_verify_columns(payload):
            return jsonify({'error': 'Column verification access required'}), 403
        pw_guard = _must_change_password_guard(payload)
        if pw_guard is not None:
            return pw_guard
        request._user = payload
        return f(*args, **kwargs)
    return decorated

# ────────────────────────────── Role & Date Helpers ──────────────────────────────
VN_TZ = timezone(timedelta(hours=7))  # Asia/Ho_Chi_Minh (UTC+7)
_ISO_DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
_WEEK_KEY_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')

def _today_vn():
    return datetime.now(VN_TZ).date()

def _current_week_key_vn():
    today = _today_vn()
    monday = today - timedelta(days=today.weekday())
    return monday.strftime('%Y-%m-%d')

def _is_valid_iso_date(val):
    if not isinstance(val, str) or not _ISO_DATE_RE.fullmatch(val):
        return False
    try:
        datetime.strptime(val, '%Y-%m-%d').date()
        return True
    except ValueError:
        return False

def _is_valid_monday_week_key(wk):
    if not isinstance(wk, str) or not _WEEK_KEY_RE.fullmatch(wk):
        return False
    try:
        dt = datetime.strptime(wk, '%Y-%m-%d').date()
    except ValueError:
        return False
    return dt.weekday() == 0

def is_surgery_week_locked(date_str):
    if not _is_valid_iso_date(date_str):
        return False
    dt = datetime.strptime(date_str, '%Y-%m-%d').date()
    monday = dt - timedelta(days=dt.weekday())
    return (_today_vn() - monday).days > 7

def _is_superadmin(user):
    return bool(user and user.get('isSuperAdmin'))

def _is_admin(user):
    return bool(user and (user.get('isAdmin') or user.get('isSuperAdmin')))

def _is_doctor(user):
    if not user:
        return False
    role = str(user.get('role') or '')
    return ('Bác sĩ' in role) or ('Trưởng khoa' in role) or ('Phó trưởng khoa' in role)

def _can_edit_shcm(user):
    if _is_admin(user):
        return True
    role = str((user or {}).get('role') or '')
    return ('Bác sĩ chính' in role) or ('Trưởng khoa' in role) or ('Phó trưởng khoa' in role)

def _is_shcm_manager(user):
    if not user:
        return False
    if _is_superadmin(user):
        return True
    uname = str(user.get('username') or user.get('sub') or '').strip().lower()
    if uname in ('vkan', 'nphuu', 'thmduc') or user.get('staffId') in (1, 2, 9):
        return True
    role = str(user.get('role') or '')
    if _is_admin(user) and ('Trưởng khoa' in role or 'Phó trưởng khoa' in role or 'Bác sĩ' in role):
        return True
    return False

COLUMN_VERIFIER_STAFF_IDS = {11}
COLUMN_VERIFIER_USERNAMES = {'lvhoan'}

def _can_verify_columns(user):
    if not user:
        return False
    if _is_superadmin(user) or _is_admin(user) or user.get('canVerifyColumns'):
        return True
    try:
        sid = int(user.get('staffId') or 0)
    except (TypeError, ValueError):
        sid = 0
    if sid in COLUMN_VERIFIER_STAFF_IDS:
        return True
    uname = str(user.get('username') or user.get('sub') or '').strip().lower()
    return uname in COLUMN_VERIFIER_USERNAMES

def _is_schedule_editor(user):
    if _is_admin(user):
        return True
    return bool(user and user.get('staffId') in (3, 12))


# ────────────────────────────── Schema, Structural Diff & RBAC ──────────────────────────────
_AUDIT_META_KEYS = {'updatedBy', 'updatedAt'}

class CollectionAuthError(Exception):
    def __init__(self, status_code, message, detail=None):
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.detail = detail or {}

def _is_pos_int(val):
    return isinstance(val, int) and not isinstance(val, bool) and val > 0

def _validate_collection_schema(collection, items):
    if not isinstance(items, list):
        return False, 'Payload items phải là một danh sách (list).'
    seen_ids = set()
    seen_natural = set()

    for idx, r in enumerate(items):
        if not isinstance(r, dict):
            return False, f'Phần tử thứ {idx} trong {collection} phải là object (dict).'

        if collection in ('reports16h', 'reports7h'):
            has_id = 'id' in r and r['id'] is not None
            if has_id:
                if not _is_pos_int(r['id']):
                    return False, f'Bản ghi trong {collection} có id không hợp lệ.'
                if r['id'] in seen_ids:
                    return False, f'Trùng lặp id={r["id"]} trong {collection}.'
                seen_ids.add(r['id'])
            date_val = r.get('date')
            if date_val is not None:
                if not _is_valid_iso_date(date_val):
                    return False, f'Ngày báo cáo "{date_val}" không hợp lệ (YYYY-MM-DD).'
                if date_val in seen_natural:
                    return False, f'Trùng lặp ngày báo cáo "{date_val}" trong {collection}.'
                seen_natural.add(date_val)
            elif not has_id:
                return False, f'Bản ghi trong {collection} phải có trường date (YYYY-MM-DD) hoặc id nguyên dương.'
            continue

        if collection == 'staffStatuses':
            has_id = 'id' in r and r['id'] is not None
            if has_id:
                if not _is_pos_int(r['id']):
                    return False, 'Bản ghi staffStatuses có id không hợp lệ.'
                if r['id'] in seen_ids:
                    return False, f'Trùng lặp id={r["id"]} trong staffStatuses.'
                seen_ids.add(r['id'])
            sid = r.get('staffId')
            dval = r.get('date')
            if sid is not None or dval is not None:
                if not _is_pos_int(sid) or not _is_valid_iso_date(dval):
                    return False, 'Bản ghi staffStatuses phải có staffId nguyên dương và date YYYY-MM-DD.'
                nkey = (sid, dval)
                if nkey in seen_natural:
                    return False, f'Trùng lặp (staffId={sid}, date={dval}) trong staffStatuses.'
                seen_natural.add(nkey)
            elif not has_id:
                return False, 'Bản ghi staffStatuses thiếu khóa định danh.'
            continue

        rid = r.get('id')
        if not _is_pos_int(rid):
            return False, f'Bản ghi trong {collection} thiếu id hoặc id không phải số nguyên dương.'
        if rid in seen_ids:
            return False, f'Trùng lặp id={rid} trong {collection}.'
        seen_ids.add(rid)

        if collection == 'schedules':
            wk = r.get('weekKey')
            if not _is_valid_monday_week_key(wk):
                return False, f'weekKey "{wk}" không hợp lệ (phải là ngày Thứ Hai định dạng YYYY-MM-DD).'
            if wk in seen_natural:
                return False, f'Trùng lặp weekKey="{wk}" trong schedules.'
            seen_natural.add(wk)

        if collection == 'nckhItems':
            cat = r.get('category')
            valid_cats = {'topic_approved', 'topic_accepted', 'initiative_approved', 'initiative_recognized'}
            if cat not in valid_cats:
                return False, f'Bản ghi nckhItems (id={rid}) có category "{cat}" không hợp lệ.'
            title = r.get('title')
            if not isinstance(title, str) or not title.strip():
                return False, f'Bản ghi nckhItems (id={rid}) thiếu tên đề tài / sáng kiến.'
            yr = r.get('year')
            if yr is not None and (isinstance(yr, bool) or not isinstance(yr, int) or yr < 2000 or yr > 2100):
                return False, f'Bản ghi nckhItems (id={rid}) có năm "{yr}" không hợp lệ.'
            for df in ('decisionDate', 'councilDate', 'submissionDate', 'reviewDate'):
                dval = r.get(df)
                if dval not in (None, '') and not _is_valid_iso_date(dval):
                    return False, f'Bản ghi nckhItems (id={rid}) có trường {df}="{dval}" không hợp lệ (YYYY-MM-DD).'
            authors = r.get('authors')
            if authors is not None:
                if not isinstance(authors, list):
                    return False, f'Bản ghi nckhItems (id={rid}) có trường authors không phải danh sách.'
                for a_idx, a_obj in enumerate(authors):
                    if not isinstance(a_obj, dict) or not str(a_obj.get('name') or '').strip():
                        return False, f'Tác giả thứ {a_idx + 1} của nckhItems (id={rid}) thiếu họ tên.'

    return True, None

def _record_primary_key(collection, rec):
    if not isinstance(rec, dict):
        return None
    if collection in ('reports16h', 'reports7h'):
        if rec.get('date'):
            return f"date:{rec['date']}"
        if _is_pos_int(rec.get('id')):
            return f"id:{rec['id']}"
        return None
    if collection == 'staffStatuses':
        if _is_pos_int(rec.get('staffId')) and rec.get('date'):
            return f"ss:{rec['staffId']}:{rec['date']}"
        if _is_pos_int(rec.get('id')):
            return f"id:{rec['id']}"
        return None
    return rec.get('id')

def _changed_field_keys(old_r, new_r):
    all_keys = (set(old_r.keys()) | set(new_r.keys())) - _AUDIT_META_KEYS
    return {k for k in all_keys if old_r.get(k) != new_r.get(k)}

def _compute_auth_diff(old_items, new_items, collection):
    """Full structural diff across all fields (except _AUDIT_META_KEYS) for RBAC and atomic merge."""
    old_map = {}
    for r in (old_items or []):
        pk = _record_primary_key(collection, r)
        if pk is not None:
            old_map[pk] = r

    new_map = {}
    for r in (new_items or []):
        pk = _record_primary_key(collection, r)
        if pk is not None:
            new_map[pk] = r

    added = [new_map[k] for k in new_map if k not in old_map]
    removed = [old_map[k] for k in old_map if k not in new_map]
    modified = []
    unchanged = []

    for k, new_r in new_map.items():
        if k in old_map:
            old_r = old_map[k]
            ckeys = _changed_field_keys(old_r, new_r)
            if ckeys:
                modified.append((old_r, new_r, ckeys))
            else:
                unchanged.append((old_r, new_r))

    return {
        'added': added,
        'removed': removed,
        'modified': modified,
        'unchanged': unchanged,
        'has_changes': bool(added or removed or modified)
    }

def _derive_safe_next_id(collection, effective_items, data):
    max_id = max([int(r['id']) for r in effective_items if isinstance(r, dict) and _is_pos_int(r.get('id'))], default=0)
    if collection == 'staff':
        max_dep = max([int(r['id']) for r in data.get('departedStaff', []) if isinstance(r, dict) and _is_pos_int(r.get('id'))], default=0)
        max_id = max(max_id, max_dep)
    elif collection == 'surgeries':
        for extra_col in ('surgeriesTrash', 'surgeriesArchivedInactive'):
            max_extra = max([int(r['id']) for r in (data.get(extra_col) or []) if isinstance(r, dict) and _is_pos_int(r.get('id'))], default=0)
            max_id = max(max_id, max_extra)
        max_rc = max([int(r['canonicalSurgeryId']) for r in (data.get('robotCases') or []) if isinstance(r, dict) and _is_pos_int(r.get('canonicalSurgeryId'))], default=0)
        max_id = max(max_id, max_rc)
    raw_old = data.get('nextIds', {}).get(collection, 1)
    old_next = int(raw_old) if isinstance(raw_old, int) and not isinstance(raw_old, bool) and raw_old > 0 else 1
    return max(old_next, max_id + 1)

def _atomic_merge_collection(collection, server_items, base_items, new_items, data):
    """Merge client delta (base_items -> new_items) onto server_items inside atomic_update lock (V3-03)."""
    client_delta = _compute_auth_diff(base_items, new_items, collection)
    if not client_delta['has_changes']:
        return copy.deepcopy(server_items), {}

    base_map = {_record_primary_key(collection, r): r for r in base_items if _record_primary_key(collection, r) is not None}
    server_map = {_record_primary_key(collection, r): copy.deepcopy(r) for r in server_items if _record_primary_key(collection, r) is not None}
    server_order = [_record_primary_key(collection, r) for r in server_items if _record_primary_key(collection, r) is not None]

    reassigned_ids = {}
    max_id = _derive_safe_next_id(collection, server_items, data) - 1

    # 1. Check removed records (Delete/Modify check)
    removed_pks = set()
    for old_r in client_delta['removed']:
        pk = _record_primary_key(collection, old_r)
        if pk not in server_map:
            # Already deleted on server — idempotent delete
            continue
        server_r = server_map[pk]
        base_r = base_map.get(pk, old_r)
        if _changed_field_keys(base_r, server_r):
            raise CollectionAuthError(
                409,
                f'Xung đột dữ liệu: Bản ghi ({pk}) đã được người khác cập nhật trên máy chủ trước khi bạn xóa.',
                {
                    'errorCode': 'DATA_CONFLICT',
                    'conflictType': 'DELETED_MODIFIED_RECORD',
                    'recordKey': pk,
                    'serverRecord': server_r
                }
            )
        removed_pks.add(pk)

    # 2. Check modified records (Modify/Delete and Modify/Modify checks)
    for base_r, new_r, client_ckeys in client_delta['modified']:
        pk = _record_primary_key(collection, base_r)
        if pk not in server_map:
            raise CollectionAuthError(
                409,
                f'Xung đột dữ liệu: Bản ghi ({pk}) đã bị xóa trên máy chủ trong lúc bạn đang chỉnh sửa.',
                {
                    'errorCode': 'DATA_CONFLICT',
                    'conflictType': 'MODIFIED_DELETED_RECORD',
                    'recordKey': pk,
                    'clientRecord': new_r
                }
            )
        server_r = server_map[pk]
        if collection == 'surgeries' and server_r.get('robotCaseId'):
            base_sync_rev = (base_r.get('robotSyncMeta') or {}).get('robotCaseRevision') if isinstance(base_r.get('robotSyncMeta'), dict) else None
            srv_sync_rev = (server_r.get('robotSyncMeta') or {}).get('robotCaseRevision') if isinstance(server_r.get('robotSyncMeta'), dict) else None
            new_sync_rev = (new_r.get('robotSyncMeta') or {}).get('robotCaseRevision') if isinstance(new_r.get('robotSyncMeta'), dict) else None
            if (
                base_r.get('caseRevision') != server_r.get('caseRevision')
                or new_r.get('caseRevision') != server_r.get('caseRevision')
                or base_sync_rev != srv_sync_rev
                or new_sync_rev != srv_sync_rev
            ):
                rc_code = str(server_r.get('robotCaseId') or '').strip()
                rc_live = next(
                    (r for r in (data.get('robotCases') or []) if isinstance(r, dict) and str(r.get('robotCaseCode') or r.get('soNV') or '').strip() == rc_code),
                    None,
                )
                live_ctx = getattr(request, '_live_user', None) or (getattr(request, '_user', {}) or {})
                raise ApprovalEngineError(
                    409,
                    'CASE_REVISION_MISMATCH',
                    'Hồ sơ Điều phối Robot vừa thay đổi trên máy chủ. Vui lòng tải lại trước khi lưu.',
                    {
                        'robotCaseCode': rc_code,
                        'currentCaseRevision': srv_sync_rev or server_r.get('caseRevision'),
                        'expectedCaseRevision': new_sync_rev if new_sync_rev is not None else new_r.get('caseRevision'),
                        **({'serverCase': serialize_robot_case_for_user(rc_live, live_ctx, data)} if rc_live else {}),
                    },
                )
        server_ckeys = _changed_field_keys(base_r, server_r)
        overlap = client_ckeys & server_ckeys
        for k in overlap:
            if new_r.get(k) != server_r.get(k):
                raise CollectionAuthError(
                    409,
                    f'Xung đột dữ liệu: Trường "{k}" của bản ghi ({pk}) vừa được người khác sửa trên máy chủ.',
                    {
                        'errorCode': 'DATA_CONFLICT',
                        'conflictType': 'MODIFY_MODIFY_OVERLAP',
                        'recordKey': pk,
                        'field': k,
                        'serverRecord': server_r,
                        'clientRecord': new_r
                    }
                )
        # Disjoint field edits or server unchanged: apply client_ckeys onto server_r
        merged_r = copy.deepcopy(server_r)
        for k in client_ckeys:
            if k in new_r:
                merged_r[k] = copy.deepcopy(new_r[k])
            else:
                merged_r.pop(k, None)
        server_map[pk] = merged_r

    # 3. Check added records (Add/Add check)
    added_records = []
    server_week_keys = {r.get('weekKey'): r for r in server_map.values() if isinstance(r, dict) and r.get('weekKey')}
    for new_r in client_delta['added']:
        rec_copy = copy.deepcopy(new_r)
        pk = _record_primary_key(collection, rec_copy)
        if collection == 'schedules':
            wk = rec_copy.get('weekKey')
            if wk in server_week_keys and _changed_field_keys(server_week_keys[wk], rec_copy) - {'id'}:
                raise CollectionAuthError(
                    409,
                    f'Xung đột dữ liệu: Tuần {wk} vừa được tạo trên máy chủ bởi người dùng khác.',
                    {
                        'errorCode': 'DATA_CONFLICT',
                        'conflictType': 'ADD_ADD_NATURAL_KEY',
                        'recordKey': wk,
                        'serverRecord': server_week_keys[wk],
                        'clientRecord': rec_copy
                    }
                )
            elif wk in server_week_keys:
                continue
        if collection in ('reports16h', 'reports7h', 'staffStatuses'):
            if pk in server_map:
                if _changed_field_keys(server_map[pk], rec_copy):
                    raise CollectionAuthError(
                        409,
                        f'Xung đột dữ liệu: Bản ghi {pk} vừa được tạo trên máy chủ bởi người dùng khác.',
                        {
                            'errorCode': 'DATA_CONFLICT',
                            'conflictType': 'ADD_ADD_NATURAL_KEY',
                            'recordKey': pk,
                            'serverRecord': server_map[pk],
                            'clientRecord': rec_copy
                        }
                    )
                continue
            added_records.append(rec_copy)
            continue

        # ID-based collection: if id collides with a record added on server since base_items, reassign a fresh id
        old_id = rec_copy.get('id')
        if old_id in server_map:
            if _changed_field_keys(server_map[old_id], rec_copy):
                max_id += 1
                rec_copy['id'] = max_id
                reassigned_ids[str(old_id)] = max_id
                added_records.append(rec_copy)
            # If identical record was already added, skip duplicate
        else:
            max_id = max(max_id, int(old_id))
            added_records.append(rec_copy)

    merged_list = [server_map[pk] for pk in server_order if pk not in removed_pks and pk in server_map]
    merged_list.extend(added_records)
    return merged_list, reassigned_ids

def _stamp_audit_fields(user, old_items, candidate_items, collection, *, shallow_unchanged=False):
    """Stamp server-verified updatedBy onto added/modified records and preserve unchanged records' updatedBy."""
    username = (user or {}).get('sub') or 'unknown'
    old_map = {_record_primary_key(collection, r): r for r in (old_items or []) if _record_primary_key(collection, r) is not None}
    stamped = []
    for r in candidate_items:
        pk = _record_primary_key(collection, r)
        if pk in old_map:
            old_r = old_map[pk]
            if _changed_field_keys(old_r, r):
                rec = copy.deepcopy(r)
                rec['updatedBy'] = username
            elif shallow_unchanged:
                if ('updatedBy' in old_r) == ('updatedBy' in r) and old_r.get('updatedBy') == r.get('updatedBy'):
                    rec = r
                else:
                    rec = dict(r)
                    if 'updatedBy' in old_r:
                        rec['updatedBy'] = old_r['updatedBy']
                    else:
                        rec.pop('updatedBy', None)
            else:
                rec = copy.deepcopy(r)
                if 'updatedBy' in old_r:
                    rec['updatedBy'] = old_r['updatedBy']
                else:
                    rec.pop('updatedBy', None)
        else:
            rec = copy.deepcopy(r)
            rec['updatedBy'] = username
        stamped.append(rec)
    return stamped

def _authorize_and_prepare_items(user, collection, old_items, candidate_items, auth_diff, full_data, base_items=None):
    """Enforce record-level, field-level, week-lock, and cross-collection RBAC inside atomic_update."""
    # 1. staff
    if collection == 'staff':
        if _is_admin(user):
            return _stamp_audit_fields(user, old_items, candidate_items, collection)
        my_id = (user or {}).get('staffId')
        if not _is_pos_int(my_id):
            raise CollectionAuthError(403, 'Tài khoản không gắn với hồ sơ nhân sự để tự cập nhật thông tin liên hệ.')
        ref_items = base_items if isinstance(base_items, list) else old_items
        delta = _compute_auth_diff(ref_items, candidate_items, 'staff')
        if delta['added'] or delta['removed']:
            raise CollectionAuthError(403, 'Chỉ Quản trị viên mới có quyền thêm hoặc xóa nhân sự.')
        for old_r, new_r, ckeys in delta['modified']:
            if old_r.get('id') != my_id:
                raise CollectionAuthError(403, 'Bạn chỉ có quyền sửa thông tin liên hệ của chính mình.')
            if not ckeys.issubset({'phone', 'email'}):
                raise CollectionAuthError(403, f'Nhân viên chỉ được tự cập nhật SĐT và Email (không được sửa: {", ".join(sorted(ckeys - {"phone", "email"}))}).')
        # Also verify against live old_items that if new_me is present, no non-contact fields were forged
        new_me = next((r for r in candidate_items if r.get('id') == my_id), None)
        old_me = next((r for r in old_items if r.get('id') == my_id), None)
        if not new_me or not old_me:
            raise CollectionAuthError(403, 'Không tìm thấy hồ sơ nhân sự của bạn.')
        # Patch ONLY phone and email of my_id onto the latest server old_items (safe against stale client snapshots)
        effective = copy.deepcopy(old_items)
        for r in effective:
            if r.get('id') == my_id:
                if 'phone' in new_me:
                    r['phone'] = new_me['phone']
                if 'email' in new_me:
                    r['email'] = new_me['email']
                r['updatedBy'] = user.get('sub', 'unknown')
                break
        return effective

    # 2–6 & 17–21: Admin-only collections
    if collection in ('departedStaff', 'externalDoctors', 'specialTeams', 'staffStatuses', 'conferences',
                      'nckhItems', 'tasksTrash', 'patients', 'rooms', 'surgerySchedule'):
        if not _is_admin(user):
            raise CollectionAuthError(403, f'Chỉ Quản trị viên mới có quyền cập nhật {collection}.')
        return _stamp_audit_fields(user, old_items, candidate_items, collection)

    # 7. schedules
    if collection == 'schedules':
        if not _is_schedule_editor(user):
            raise CollectionAuthError(403, 'Bạn không có quyền chỉnh sửa lịch phân công tuần.')
        if not _is_superadmin(user):
            current_wk = _current_week_key_vn()
            for r in auth_diff['added']:
                if r.get('weekKey', '') < current_wk:
                    raise CollectionAuthError(403, f'Tuần quá khứ ({r.get("weekKey")}) đã khóa. Chỉ Super Admin mới có quyền chỉnh sửa.')
            for r in auth_diff['removed']:
                if r.get('weekKey', '') < current_wk:
                    raise CollectionAuthError(403, f'Tuần quá khứ ({r.get("weekKey")}) đã khóa. Chỉ Super Admin mới có quyền xóa.')
            for old_r, new_r, _ckeys in auth_diff['modified']:
                if old_r.get('weekKey', '') < current_wk or new_r.get('weekKey', '') < current_wk:
                    raise CollectionAuthError(403, f'Tuần quá khứ ({old_r.get("weekKey")}) đã khóa. Chỉ Super Admin mới có quyền chỉnh sửa.')

        old_by_wk = {
            r.get('weekKey'): r
            for r in (old_items or [])
            if isinstance(r, dict) and r.get('weekKey')
        }
        can_edit_ra = can_edit_robot_assistants(user)
        if not can_edit_ra:
            if any(isinstance(r, dict) and r.get('robotAssistIntent') is True for r in candidate_items):
                raise CollectionAuthError(403, 'Chỉ BS Minh và Ban Chủ nhiệm Khoa mới có quyền phân công Phụ 1–3 ca mổ Robot.')
            for new_r in candidate_items:
                if not isinstance(new_r, dict):
                    continue
                new_r.pop('robotAssistIntent', None)
                wk = new_r.get('weekKey', '')
                old_r = old_by_wk.get(wk)
                if old_r is not None:
                    new_r['robotSurgery'] = copy.deepcopy(old_r.get('robotSurgery', []))
                elif wk >= '2026-11-30':
                    new_r['robotSurgery'] = []
        else:
            rcfg = get_robot_config(full_data)
            auto_after = str((rcfg.get('davinciQuota') or {}).get('autoRetireAfter') or DAVINCI_AUTO_RETIRE_AFTER).strip()
            surg_by_id = {
                s.get('id'): s
                for s in (full_data.get('surgeries') or [])
                if isinstance(s, dict) and _is_pos_int(s.get('id'))
            }
            rcase_by_code = {
                str(rc.get('robotCaseCode') or rc.get('soNV') or '').strip(): rc
                for rc in (full_data.get('robotCases') or [])
                if isinstance(rc, dict) and str(rc.get('robotCaseCode') or rc.get('soNV') or '').strip()
            }
            revs_full = full_data.setdefault('_revisions', {})
            uname_now = user.get('username') or user.get('sub') or 'unknown'
            for new_r in candidate_items:
                if not isinstance(new_r, dict):
                    continue
                had_robot_intent = bool(new_r.pop('robotAssistIntent', None))
                wk = new_r.get('weekKey', '')
                if wk < '2026-11-30':
                    continue
                old_r = old_by_wk.get(wk)
                old_entries_list = (old_r.get('robotSurgery') if isinstance((old_r or {}).get('robotSurgery'), list) else [])
                old_by_eid = {str(e.get('entryId') or '').strip(): e for e in old_entries_list if isinstance(e, dict) and e.get('entryId')}
                old_by_sid = {int(e['surgeryId']): e for e in old_entries_list if isinstance(e, dict) and _is_pos_int(e.get('surgeryId'))}
                r_entries = new_r.get('robotSurgery') if isinstance(new_r.get('robotSurgery'), list) else []
                filtered_entries = []
                for entry in r_entries:
                    if not isinstance(entry, dict):
                        continue
                    if entry.get('source') != 'linked':
                        if had_robot_intent:
                            raise ApprovalEngineError(
                                422,
                                'ROBOT_PLACEHOLDER_DISABLED',
                                'Lịch mổ Robot chỉ hiển thị và phân công trực tiếp trên các ca mổ chính thức từ Điều phối Robot / Lịch mổ tuần (không tạo ca dự phòng).',
                            )
                        continue
                    filtered_entries.append(entry)
                    e_day = str(entry.get('day') or '').strip()
                    e_sys = normalize_robot_system(entry.get('robotSystem')) or 'H'
                    old_e = None
                    if entry.get('entryId') and str(entry.get('entryId')).strip() in old_by_eid:
                        old_e = old_by_eid[str(entry.get('entryId')).strip()]
                    elif _is_pos_int(entry.get('surgeryId')) and int(entry['surgeryId']) in old_by_sid:
                        old_e = old_by_sid[int(entry['surgeryId'])]
                    if e_sys == 'D' and is_valid_iso_date(e_day):
                        was_old_d = bool(
                            old_e
                            and normalize_robot_system(old_e.get('robotSystem')) == 'D'
                            and str(old_e.get('day') or '').strip() == e_day
                        )
                        if (is_valid_iso_date(auto_after) and e_day > auto_after and not was_old_d) or (not was_old_d and not is_davinci_available(rcfg, target_date=e_day)):
                            raise ApprovalEngineError(
                                422,
                                'DAVINCI_RETIRED_OR_EXHAUSTED',
                                'Hệ thống Da Vinci đã hết dụng cụ hoặc đã tạm ngưng hoạt động. Vui lòng chọn hệ thống Hinotori (H).',
                            )
                    raw_docs = entry.get('doctors') if isinstance(entry.get('doctors'), list) else [None, None, None, None]
                    if _is_pos_int(entry.get('surgeryId')) and int(entry['surgeryId']) in surg_by_id:
                        surg = surg_by_id[int(entry['surgeryId'])]
                        cur_docs = [
                            int(surg['assistSurgeon1']) if _is_pos_int(surg.get('assistSurgeon1')) else None,
                            int(surg['assistSurgeon2']) if _is_pos_int(surg.get('assistSurgeon2')) else None,
                            int(surg['assistSurgeon3']) if _is_pos_int(surg.get('assistSurgeon3')) else None,
                            int(surg['assistSurgeon4']) if _is_pos_int(surg.get('assistSurgeon4')) else None,
                        ]
                        req_docs = [int(raw_docs[i]) if (i < len(raw_docs) and _is_pos_int(raw_docs[i])) else None for i in range(4)]
                        if req_docs != cur_docs:
                            a1, a2, a3, a4 = validate_robot_assistants_and_conflicts(
                                full_data,
                                surgery_date=str(surg.get('date') or e_day).strip(),
                                main_surgeon_id=surg.get('mainSurgeon'),
                                assist_ids=req_docs,
                                schedule_override=new_r,
                            )
                            surg['assistSurgeon1'], surg['assistSurgeon2'], surg['assistSurgeon3'], surg['assistSurgeon4'] = a1, a2, a3, a4
                            surg['caseRevision'] = int(surg.get('caseRevision', 1) or 1) + 1
                            revs_full['surgeries'] = int(revs_full.get('surgeries', 1) or 1) + 1
                            rc_code = str(surg.get('robotCaseId') or '').strip()
                            if rc_code and rc_code in rcase_by_code:
                                rcase = rcase_by_code[rc_code]
                                rcase['assistSurgeon1'], rcase['assistSurgeon2'], rcase['assistSurgeon3'], rcase['assistSurgeon4'] = a1, a2, a3, a4
                                rcase['caseRevision'] = int(rcase.get('caseRevision', 1) or 1) + 1
                                rcase['updatedAt'] = datetime.now(VN_TZ).isoformat()
                                rcase['updatedBy'] = uname_now
                                if isinstance(surg.get('robotSyncMeta'), dict):
                                    surg['robotSyncMeta']['robotCaseRevision'] = rcase['caseRevision']
                                revs_full['robotCases'] = int(revs_full.get('robotCases', 1) or 1) + 1
                            entry['doctors'] = [a1, a2, a3, a4]
                new_r['robotSurgery'] = filtered_entries

        return _stamp_audit_fields(user, old_items, candidate_items, collection)

    # 8. surgeries
    if collection == 'surgeries':
        if not (_is_admin(user) or _is_doctor(user)):
            raise CollectionAuthError(403, 'Chỉ Bác sĩ và Quản trị viên mới có quyền cập nhật lịch mổ.')
        if not _is_superadmin(user):
            for r in auth_diff['added']:
                if is_surgery_week_locked(r.get('date', '')):
                    raise CollectionAuthError(403, f'Tuần của ngày {r.get("date")} đã khóa (> 7 ngày). Chỉ Super Admin mới có quyền thêm ca.')
            for r in auth_diff['removed']:
                if r.get('isTestSandboxCase') is True:
                    continue
                if is_surgery_week_locked(r.get('date', '')):
                    raise CollectionAuthError(403, f'Tuần của ngày {r.get("date")} đã khóa (> 7 ngày). Chỉ Super Admin mới có quyền xóa ca.')
            for old_r, new_r, _ckeys in auth_diff['modified']:
                if is_surgery_week_locked(old_r.get('date', '')) or is_surgery_week_locked(new_r.get('date', '')):
                    raise CollectionAuthError(403, 'Ca mổ thuộc tuần đã khóa (> 7 ngày). Chỉ Super Admin mới có quyền sửa hoặc dời ngày.')
        stamped_surgeries = _stamp_audit_fields(user, old_items, candidate_items, collection, shallow_unchanged=True)
        return protect_and_reconcile_surgeries_put(
            user=user,
            old_items=old_items,
            candidate_items=stamped_surgeries,
            db=full_data,
            data_dir=DATA_DIR,
            base_dir=BASE_DIR,
        )

    # 9. surgeriesTrash — direct bulk PUT disabled; must use atomic /api/surgeries/<id>/trash & /restore
    if collection == 'surgeriesTrash':
        raise CollectionAuthError(
            403,
            'Vui lòng sử dụng API nguyên tử /api/surgeries/<id>/trash hoặc /restore để bảo toàn trạng thái duyệt mổ.',
            {'errorCode': 'USE_ATOMIC_TRASH_ENDPOINT'}
        )

    # 10. shcmSchedule
    if collection == 'shcmSchedule':
        if not _can_edit_shcm(user):
            raise CollectionAuthError(403, 'Chỉ Bác sĩ chính và Ban Chủ nhiệm mới có quyền chỉnh sửa lịch Sinh hoạt chuyên môn.')
        if not _is_shcm_manager(user):
            for old_r in auth_diff['removed']:
                if old_r.get('status') == 'done':
                    raise CollectionAuthError(403, 'Bài SHCM đã trình bày (done) đã bị khóa. Chỉ Ban Chủ nhiệm Khoa hoặc BS phụ trách lịch SHCM mới có quyền xóa.')
            for old_r, new_r, ckeys in auth_diff['modified']:
                if old_r.get('status') == 'done':
                    raise CollectionAuthError(403, 'Bài SHCM đã trình bày (done) đã bị khóa. Chỉ Ban Chủ nhiệm Khoa hoặc BS phụ trách lịch SHCM mới có quyền chỉnh sửa.')
            if len(auth_diff['modified']) > 1:
                raise CollectionAuthError(403, 'Chỉ Ban Chủ nhiệm Khoa hoặc BS phụ trách lịch SHCM mới có quyền dời lịch hàng loạt.')
        return _stamp_audit_fields(user, old_items, candidate_items, collection)

    # 11. shcmSettings
    if collection == 'shcmSettings':
        if not (_is_shcm_manager(user) or _is_admin(user)):
            raise CollectionAuthError(403, 'Chỉ Ban Chủ nhiệm Khoa hoặc BS phụ trách lịch SHCM mới có quyền cập nhật cài đặt SHCM.')
        return _stamp_audit_fields(user, old_items, candidate_items, collection)

    # 12. plans
    if collection == 'plans':
        if _is_admin(user):
            return _stamp_audit_fields(user, old_items, candidate_items, collection)
        if not _can_edit_shcm(user):
            raise CollectionAuthError(403, 'Bạn không có quyền chỉnh sửa Kế hoạch.')
        # Bác sĩ chính (non-admin): only allowed to add/modify/remove plans strictly linked to shcmSchedule
        shcm_items = full_data.get('shcmSchedule', [])
        shcm_by_id = {s.get('id'): s for s in shcm_items if isinstance(s, dict) and _is_pos_int(s.get('id'))}

        def _is_valid_shcm_plan(p):
            if p.get('source') != 'shcm' or p.get('type') != 'training' or p.get('title') != 'Sinh hoạt chuyên môn BS':
                return False
            shcm_id = p.get('shcmId')
            s = shcm_by_id.get(shcm_id)
            if not s:
                return False
            return p.get('date') == s.get('presentDate') and p.get('responsible') == s.get('doctorId')

        for new_p in auth_diff['added']:
            if not _is_valid_shcm_plan(new_p):
                raise CollectionAuthError(403, 'Bác sĩ chính chỉ được tạo kế hoạch đồng bộ từ lịch Sinh hoạt chuyên môn hợp lệ.')

        for old_p, new_p, _ckeys in auth_diff['modified']:
            if old_p.get('source') != 'shcm' or old_p.get('shcmId') != new_p.get('shcmId'):
                raise CollectionAuthError(403, 'Bác sĩ chính không được chỉnh sửa kế hoạch ngoài Sinh hoạt chuyên môn.')
            if not _is_valid_shcm_plan(new_p):
                raise CollectionAuthError(403, 'Dữ liệu kế hoạch SHCM không khớp với lịch Sinh hoạt chuyên môn hiện hành.')

        for old_p in auth_diff['removed']:
            if old_p.get('source') != 'shcm':
                raise CollectionAuthError(403, 'Bác sĩ chính không được xóa kế hoạch ngoài Sinh hoạt chuyên môn.')
            s = shcm_by_id.get(old_p.get('shcmId'))
            if s and s.get('status') == 'done' and not _is_shcm_manager(user):
                raise CollectionAuthError(403, 'Không được xóa kế hoạch của bài SHCM đã trình bày (done).')

        return _stamp_audit_fields(user, old_items, candidate_items, collection)

    # 13–14. reports16h, reports7h
    if collection in ('reports16h', 'reports7h'):
        if not _is_admin(user) and len(auth_diff['removed']) > 1:
            raise CollectionAuthError(403, 'Chỉ Quản trị viên mới được phép xóa nhiều báo cáo lịch sử.')
        return _stamp_audit_fields(user, old_items, candidate_items, collection)

    # 15. notifications (per-user scoped + strict protection against surgery_approval forgery/tampering)
    if collection == 'notifications':
        my_id = (user or {}).get('staffId')
        allow_sbx = can_user_access_sandbox(user, full_data)
        def _is_visible_mine(rec):
            return isinstance(rec, dict) and rec.get('toStaffId') == my_id and (allow_sbx or rec.get('isTestSandboxCase') is not True)

        old_by_id = {r.get('id'): r for r in (old_items or []) if isinstance(r, dict) and _is_pos_int(r.get('id'))}
        my_old = [r for r in (old_items or []) if _is_visible_mine(r)]
        other_old = [copy.deepcopy(r) for r in (old_items or []) if isinstance(r, dict) and not _is_visible_mine(r)]

        ref_items = base_items if isinstance(base_items, list) else my_old
        ref_ids = {r.get('id') for r in ref_items if isinstance(r, dict)}
        cand_added = []

        def _is_colliding_new_task_reply(rec):
            if not isinstance(rec, dict) or rec.get('id') in ref_ids:
                return False
            if rec.get('fromStaffId') != my_id:
                return False
            if rec.get('type') not in ('task_accepted', 'task_completed'):
                return False
            return True

        # Reject any attempt to touch another user's existing notification ID
        for r in candidate_items:
            rid = r.get('id')
            if rid in old_by_id and not _is_visible_mine(old_by_id[rid]):
                if _is_colliding_new_task_reply(r):
                    cand_added.append(r)
                    continue
                if _changed_field_keys(old_by_id[rid], r):
                    raise CollectionAuthError(
                        403,
                        'Không được sửa thông báo của nhân sự khác.',
                        {'errorCode': 'FORBIDDEN_NOTIFICATION_MUTATION'}
                    )

        ref_mine = [r for r in ref_items if _is_visible_mine(r)]
        cand_mine = [r for r in candidate_items if _is_visible_mine(r) and r.get('id') in old_by_id]
        cand_added.extend(
            r for r in candidate_items
            if isinstance(r, dict) and r.get('id') not in old_by_id
        )

        mine_delta = _compute_auth_diff(ref_mine, cand_mine, 'notifications')
        for old_n, new_n, ckeys in mine_delta['modified']:
            if old_n.get('toStaffId') != my_id:
                raise CollectionAuthError(403, 'Không được sửa thông báo của nhân sự khác.')
            if not ckeys.issubset({'read'}) or new_n.get('read') is not True:
                raise CollectionAuthError(403, 'Chỉ được phép đánh dấu đã đọc thông báo của chính mình.')

        removed_mine_ids = set()
        for old_n in mine_delta['removed']:
            srv_n = old_by_id.get(old_n.get('id'), old_n)
            if srv_n.get('toStaffId') != my_id or not srv_n.get('read'):
                raise CollectionAuthError(403, 'Chỉ được xóa thông báo đã đọc của chính mình.')
            removed_mine_ids.add(srv_n.get('id'))

        tasks_by_id = {t.get('id'): t for t in full_data.get('tasks', []) if isinstance(t, dict) and _is_pos_int(t.get('id'))}
        max_nid = _derive_safe_next_id('notifications', old_items, full_data) - 1
        validated_added = []

        for new_n in cand_added:
            src_type = new_n.get('sourceType')
            ntype = str(new_n.get('type') or '')
            if src_type in ('surgery_approval', 'robot_coordination') or ntype.startswith(('surgery_', 'robot_')):
                raise CollectionAuthError(
                    403,
                    'Thông báo duyệt mổ / điều phối Robot chỉ được phát sinh tự động từ giao dịch máy chủ.',
                    {'errorCode': 'FORBIDDEN_APPROVAL_NOTIFICATION_FORGERY'}
                )
            if not _is_admin(user):
                t = tasks_by_id.get(new_n.get('taskId'))
                if (new_n.get('fromStaffId') != my_id
                        or new_n.get('type') not in ('task_accepted', 'task_completed')
                        or not t or t.get('assignee') != my_id):
                    raise CollectionAuthError(403, 'Nhân viên chỉ được tạo thông báo xác nhận/hoàn thành công việc của chính mình.')
            rec_add = copy.deepcopy(new_n)
            if rec_add.get('id') in old_by_id or any(x.get('id') == rec_add.get('id') for x in validated_added):
                max_nid += 1
                rec_add['id'] = max_nid
            else:
                max_nid = max(max_nid, int(rec_add['id']))
            rec_add['updatedBy'] = (user or {}).get('sub') or 'unknown'
            validated_added.append(rec_add)

        cand_mine_by_id = {r.get('id'): r for r in cand_mine}
        updated_my_old = []
        for srv_n in my_old:
            nid = srv_n.get('id')
            if nid in removed_mine_ids:
                continue
            out_n = copy.deepcopy(srv_n)
            if nid in cand_mine_by_id and cand_mine_by_id[nid].get('read') is True and not out_n.get('read'):
                out_n['read'] = True
                out_n['updatedBy'] = (user or {}).get('sub') or 'unknown'
            updated_my_old.append(out_n)

        return other_old + updated_my_old + validated_added

    # 16. tasks
    if collection == 'tasks':
        if _is_admin(user):
            return _stamp_audit_fields(user, old_items, candidate_items, collection)
        my_id = (user or {}).get('staffId')
        if auth_diff['added'] or auth_diff['removed']:
            raise CollectionAuthError(403, 'Chỉ Quản trị viên mới có quyền tạo hoặc xóa công việc.')
        for old_t, new_t, ckeys in auth_diff['modified']:
            if old_t.get('assignee') != my_id:
                raise CollectionAuthError(403, 'Bạn chỉ được cập nhật trạng thái công việc giao cho chính mình.')
            if not ckeys.issubset({'status', 'completedAt'}):
                raise CollectionAuthError(403, 'Nhân viên chỉ được phép cập nhật trạng thái hoàn thành của công việc.')
        return _stamp_audit_fields(user, old_items, candidate_items, collection)

    raise CollectionAuthError(403, f'Không có quyền ghi vào {collection}.')


# ────────────────────────────── Static files ──────────────────────────────
ALLOWLIST_ROOT_FILES = {'index.html', 'manifest.json', 'sw.js', 'favicon.ico', 'huong_dan_bao_cao.html'}
ALLOWLIST_STATIC_DIRS = {'css', 'js', 'img', 'fonts', 'sounds'}
ALLOWLIST_STATIC_EXTS = {'.css', '.js', '.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico', '.woff', '.woff2', '.ttf', '.wav'}

@app.route('/')
def index():
    return send_from_directory(BASE_DIR, 'index.html')

@app.route('/<path:path>')
def static_files(path):
    if not path or '\x00' in path or '\\' in path:
        abort(404)
    parts = path.split('/')
    for part in parts:
        if part in ('', '.', '..') or part.startswith('.'):
            abort(404)

    base_real = os.path.realpath(BASE_DIR)

    if '/' not in path:
        if path not in ALLOWLIST_ROOT_FILES:
            abort(404)
        candidate = os.path.join(BASE_DIR, path)
        if os.path.islink(candidate):
            abort(404)
        target_real = os.path.realpath(candidate)
        if os.path.dirname(target_real) != base_real or os.path.basename(target_real) != path:
            abort(404)
        if not os.path.isfile(target_real):
            abort(404)
        return send_from_directory(base_real, path)

    top_dir = parts[0]
    if top_dir not in ALLOWLIST_STATIC_DIRS:
        abort(404)

    cur = BASE_DIR
    for part in parts:
        cur = os.path.join(cur, part)
        if os.path.islink(cur):
            abort(404)

    dir_real = os.path.realpath(os.path.join(BASE_DIR, top_dir))
    candidate = os.path.join(BASE_DIR, path)
    target_real = os.path.realpath(candidate)

    if os.path.splitext(target_real)[1].lower() not in ALLOWLIST_STATIC_EXTS:
        abort(404)
    if os.path.commonpath([dir_real, target_real]) != dir_real:
        abort(404)
    if not os.path.isfile(target_real):
        abort(404)

    return send_from_directory(os.path.dirname(target_real), os.path.basename(target_real))


# ────────────────────────────── Data API ──────────────────────────────
_STRIP_DB_FIELDS = {
    'customPasswords', 'customAdmins', 'disabledAccounts', '_recentMutations',
    '_approvalIdempotency', 'surgeryApprovalLogs',
    '_lastApprovalJournalSeq', '_lastApprovalJournalHash',
    '_lastAttributionJournalSeq', '_lastAttributionJournalHash',
    'robotCases', 'robotConfig', 'surgeriesArchivedInactive',
    '_surgeryDeltaLog',
}

_DATA_SNAPSHOT_CACHE: dict[tuple, tuple[str, str]] = {}
_DATA_SNAPSHOT_CACHE_LOCK = threading.Lock()
_DATA_SNAPSHOT_CACHE_MAX = 16


def _get_or_build_full_snapshot(data: dict, live_user: dict, allow_sbx: bool) -> tuple[str, str, str, str, dict[str, int]]:
    revs, content_hash, _ = _get_cached_revisions_meta(data)
    scope_sig = _compute_sync_scope_sig(live_user, allow_sbx)
    stat_sig = _get_data_stat_sig()

    cache_key = None
    cached_hit = None
    if stat_sig is not None:
        cache_key = (
            DATA_FILE,
            stat_sig,
            live_user.get('staffId'),
            bool(_is_admin(live_user)),
            bool(live_user.get('isSuperAdmin')),
            allow_sbx,
        )
        with _DATA_SNAPSHOT_CACHE_LOCK:
            cached_hit = _DATA_SNAPSHOT_CACHE.get(cache_key)

    if cached_hit is not None:
        etag, data_str = cached_hit
        return etag, data_str, scope_sig, content_hash, revs

    safe_data = filter_db_payload_for_user(data, live_user, _STRIP_DB_FIELDS)
    safe_data['_revisions'] = revs
    safe_data['_syncScopeSig'] = scope_sig
    safe_data['_contentHash'] = content_hash

    data_str = json.dumps(safe_data, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    etag_seed = (
        f"uid:{live_user.get('staffId')}:adm:{int(bool(_is_admin(live_user)))}:"
        f"sa:{int(bool(live_user.get('isSuperAdmin')))}:sbx:{int(allow_sbx)}:"
    ) + data_str
    etag = '"' + hashlib.md5(etag_seed.encode('utf-8')).hexdigest() + '"'
    if cache_key is not None:
        with _DATA_SNAPSHOT_CACHE_LOCK:
            stale_keys = [k for k in _DATA_SNAPSHOT_CACHE if k[0] == DATA_FILE and k[1] != stat_sig]
            for sk in stale_keys:
                _DATA_SNAPSHOT_CACHE.pop(sk, None)
            if len(_DATA_SNAPSHOT_CACHE) >= _DATA_SNAPSHOT_CACHE_MAX:
                oldest_key = next(iter(_DATA_SNAPSHOT_CACHE))
                _DATA_SNAPSHOT_CACHE.pop(oldest_key, None)
            _DATA_SNAPSHOT_CACHE[cache_key] = (etag, data_str)
    return etag, data_str, scope_sig, content_hash, revs


def _filter_single_delta_key(key: str, raw_val, data: dict, live_user: dict, allow_sbx: bool):
    filtered = filter_db_payload_for_user(
        {
            key: raw_val,
            'surgeryApprovalConfig': data.get('surgeryApprovalConfig'),
        },
        live_user,
        _STRIP_DB_FIELDS,
    )
    return filtered.get(key, [] if key in WRITE_COLLECTIONS else {})


def _build_surgeries_delta(data: dict, live_user: dict, allow_sbx: bool, from_rev: int | None, to_rev: int) -> dict:
    dlog = data.get('_surgeryDeltaLog') or []
    if (
        isinstance(from_rev, int)
        and from_rev >= 1
        and to_rev > from_rev
        and isinstance(dlog, list)
    ):
        by_rev = {}
        for entry in dlog:
            if isinstance(entry, dict) and entry.get('rev') is not None:
                try:
                    by_rev[int(entry['rev'])] = entry
                except (TypeError, ValueError):
                    continue
        covered = True
        touched_upserts = set()
        touched_deletes = set()
        for r in range(from_rev + 1, to_rev + 1):
            ent = by_rev.get(r)
            if not ent or ent.get('reset'):
                covered = False
                break
            for sid in (ent.get('u') or []):
                touched_upserts.add(sid)
            for sid in (ent.get('d') or []):
                touched_deletes.add(sid)
        if covered:
            current_map = {
                s['id']: s
                for s in (data.get('surgeries') or [])
                if isinstance(s, dict) and s.get('id') is not None
            }
            upserted = []
            for sid in sorted(touched_upserts, key=lambda x: str(x)):
                rec = current_map.get(sid)
                if isinstance(rec, dict) and (allow_sbx or rec.get('isTestSandboxCase') is not True):
                    upserted.append(rec)
                    touched_deletes.discard(sid)
                else:
                    touched_deletes.add(sid)
            return {
                'mode': 'patch',
                'fromRev': from_rev,
                'toRev': to_rev,
                'upserted': upserted,
                'deletedIds': sorted(touched_deletes, key=lambda x: str(x)),
            }

    return {
        'mode': 'full',
        'fromRev': from_rev,
        'toRev': to_rev,
        'items': _filter_single_delta_key('surgeries', data.get('surgeries', []), data, live_user, allow_sbx),
    }


def _build_delta_payload(
    data: dict,
    live_user: dict,
    allow_sbx: bool,
    etag: str,
    scope_sig: str,
    content_hash: str,
    server_revs: dict[str, int],
    client_revs: dict | None,
    client_scope_sig: str | None,
    client_content_hash: str | None = None,
    if_none_match: str | None = None,
    explicit_collections: list[str] | None = None,
) -> dict | None:
    if explicit_collections is not None:
        changed_cols = list(explicit_collections)
    else:
        if not client_scope_sig or client_scope_sig != scope_sig:
            return None
        if not isinstance(client_revs, dict) or not client_revs:
            return None
        changed_cols = []
        for col in DELTA_SYNC_KEYS:
            if col not in client_revs:
                changed_cols.append(col)
                continue
            try:
                cli_r = int(client_revs.get(col))
            except (TypeError, ValueError):
                changed_cols.append(col)
                continue
            if int(server_revs.get(col, 1)) != cli_r:
                changed_cols.append(col)
        if not changed_cols:
            if client_content_hash:
                if client_content_hash != content_hash:
                    return None
            elif if_none_match and if_none_match != etag:
                return None

    collections_out = {}
    for col in changed_cols:
        if col == 'surgeries':
            continue
        default_val = [] if col in WRITE_COLLECTIONS else {}
        collections_out[col] = _filter_single_delta_key(col, data.get(col, default_val), data, live_user, allow_sbx)

    payload = {
        '_delta': True,
        '_syncScopeSig': scope_sig,
        '_contentHash': content_hash,
        '_revisions': server_revs,
        '_lastModified': data.get('_lastModified'),
        'version': _get_file_version(),
        'etag': etag,
        'nextIds': data.get('nextIds', {}),
        'changedCollections': changed_cols,
        'collections': collections_out,
    }
    if 'surgeries' in changed_cols:
        to_rev = int(server_revs.get('surgeries', 1))
        from_rev = None
        if explicit_collections is None and isinstance(client_revs, dict) and 'surgeries' in client_revs:
            try:
                from_rev = int(client_revs['surgeries'])
            except (TypeError, ValueError):
                from_rev = None
        payload['surgeriesDelta'] = _build_surgeries_delta(data, live_user, allow_sbx, from_rev, to_rev)
    return payload


@app.route('/api/data', methods=['GET'])
@require_auth
def get_data():
    """Return the JSON database filtered per authenticated user (Fail-Closed, per-user ETag, optional delta)"""
    data = load_data()
    try:
        live_user = resolve_live_user_fail_closed(
            request.headers.get('Authorization', ''),
            _verify_jwt,
            AUTH_FILE,
            data,
            _save_auth,
        )
    except ApprovalEngineError as e:
        return jsonify(e.to_dict()), e.status_code

    allow_sbx = bool(can_user_access_sandbox(live_user, data))
    etag, data_str, scope_sig, content_hash, server_revs = _get_or_build_full_snapshot(data, live_user, allow_sbx)
    if_none_match = request.headers.get('If-None-Match')

    if if_none_match == etag:
        resp_304 = make_response('', 304)
        resp_304.headers['ETag'] = etag
        resp_304.headers['Vary'] = 'Authorization'
        resp_304.headers['Cache-Control'] = 'private, no-cache, no-store, must-revalidate'
        return resp_304

    raw_delta_revs = request.headers.get('X-Delta-Revisions', '').strip()
    if raw_delta_revs:
        try:
            client_revs = json.loads(raw_delta_revs)
        except Exception:
            client_revs = None
        delta_payload = _build_delta_payload(
            data,
            live_user,
            allow_sbx,
            etag,
            scope_sig,
            content_hash,
            server_revs,
            client_revs,
            request.headers.get('X-Sync-Scope', '').strip(),
            request.headers.get('X-Content-Hash', '').strip() or None,
            if_none_match=if_none_match,
        )
        if delta_payload is not None:
            s_mode = (delta_payload.get('surgeriesDelta') or {}).get('mode')
            if not (s_mode == 'full' and len(delta_payload.get('changedCollections') or []) > 10):
                resp_delta = make_response(json.dumps(delta_payload, ensure_ascii=False, separators=(',', ':')))
                resp_delta.headers['Content-Type'] = 'application/json; charset=utf-8'
                resp_delta.headers['ETag'] = etag
                resp_delta.headers['X-Sync-Mode'] = 'delta'
                resp_delta.headers['Vary'] = 'Authorization'
                resp_delta.headers['Cache-Control'] = 'private, no-cache, no-store, must-revalidate'
                return resp_delta

    resp = make_response(data_str)
    resp.headers['Content-Type'] = 'application/json; charset=utf-8'
    resp.headers['ETag'] = etag
    resp.headers['X-Sync-Mode'] = 'full'
    resp.headers['Vary'] = 'Authorization'
    resp.headers['Cache-Control'] = 'private, no-cache, no-store, must-revalidate'
    return resp


def _classify_dashboard_role_group(staff_id, role_str):
    """Map clinical role into 1 of 4+1 Trang chủ 'Việc của tôi' groups; BCN keeps BS chính role too."""
    try:
        sid = int(staff_id or 0)
    except (TypeError, ValueError):
        sid = 0
    r = str(role_str or '').strip().lower()
    if sid in (1, 2) or 'trưởng khoa' in r or 'phó trưởng khoa' in r or 'ban chủ nhiệm' in r:
        return 'bcn_surgeon'
    if 'điều dưỡng' in r or 'đdt' in r or sid == 3:
        return 'nurse'
    if 'học viên' in r or 'nội trú' in r or 'bsnt' in r:
        return 'trainee'
    if 'bác sĩ' in r or re.search(r'\bbs\b', r):
        return 'surgeon'
    return 'support'


@app.route('/api/dashboard/my-work', methods=['GET'])
@require_auth
def get_dashboard_my_work():
    """Return Zero-PHI numeric/boolean task summary for the current authenticated user's role group."""
    data = load_data()
    try:
        live_user = resolve_live_user_fail_closed(
            request.headers.get('Authorization', ''),
            _verify_jwt,
            AUTH_FILE,
            data,
            _save_auth,
        )
    except ApprovalEngineError as e:
        return jsonify(e.to_dict()), e.status_code

    def _to_pos_int(val):
        try:
            iv = int(val)
            return iv if iv > 0 else 0
        except (TypeError, ValueError):
            return 0

    now_vn = datetime.now(VN_TZ)
    today_vn = now_vn.date()
    today_str = today_vn.strftime('%Y-%m-%d')
    monday_vn = today_vn - timedelta(days=today_vn.weekday())
    sunday_vn = monday_vn + timedelta(days=6)
    monday_str = monday_vn.strftime('%Y-%m-%d')
    sunday_str = sunday_vn.strftime('%Y-%m-%d')

    staff_id = _to_pos_int(live_user.get('staffId'))
    role_str = live_user.get('role') or ''
    if not role_str and staff_id > 0:
        for st in (data.get('staff') or []):
            if isinstance(st, dict) and _to_pos_int(st.get('id')) == staff_id:
                role_str = st.get('role') or ''
                break
    role_group = _classify_dashboard_role_group(staff_id, role_str)

    my_surgeries_today = 0
    my_surgeries_week = 0
    pending_approval_count = 0
    for s in (data.get('surgeries') or []):
        if not isinstance(s, dict) or s.get('isTestSandboxCase'):
            continue
        appr = s.get('approval')
        if isinstance(appr, dict) and appr.get('status') in ('submitted', 'emergency_exception_pending_ack', 'reapproval_required', 'preapproved'):
            pending_approval_count += 1
        s_date = str(s.get('date') or '')[:10]
        if staff_id > 0 and staff_id in (
            _to_pos_int(s.get('mainSurgeon')),
            _to_pos_int(s.get('assistSurgeon1')),
            _to_pos_int(s.get('assistSurgeon2')),
            _to_pos_int(s.get('assistSurgeon3')),
            _to_pos_int(s.get('assistSurgeon4')),
        ):
            if s_date == today_str:
                my_surgeries_today += 1
            if monday_str <= s_date <= sunday_str:
                my_surgeries_week += 1

    robot_consult_queue = 0
    robot_my_consult = 0
    robot_my_scheduled_week = 0
    for rc in (data.get('robotCases') or []):
        if not isinstance(rc, dict) or rc.get('isTestSandboxCase') or rc.get('deletedAt'):
            continue
        st_val = str(rc.get('status') or '')
        cons_id = _to_pos_int(rc.get('consultedByStaffId') or rc.get('consultantStaffId'))
        if st_val in ('cho_xep_tu_van', 'da_xep_tu_van', 'can_nhac'):
            robot_consult_queue += 1
            if staff_id > 0 and cons_id == staff_id:
                robot_my_consult += 1
        elif st_val in ('da_xep_robot', 'da_xep_noisoi'):
            rc_date = str(rc.get('surgeryDate') or '')[:10]
            if staff_id > 0 and monday_str <= rc_date <= sunday_str and staff_id in (
                _to_pos_int(rc.get('mainSurgeonId') or rc.get('mainSurgeon')),
                _to_pos_int(rc.get('assistSurgeon1')),
                _to_pos_int(rc.get('assistSurgeon2')),
                _to_pos_int(rc.get('assistSurgeon3')),
                _to_pos_int(rc.get('assistSurgeon4')),
                cons_id,
            ):
                robot_my_scheduled_week += 1

    report7h_done = any(
        isinstance(r, dict) and str(r.get('date') or '')[:10] == today_str
        for r in (data.get('reports7h') or [])
    )
    report16h_done = any(
        isinstance(r, dict) and str(r.get('date') or '')[:10] == today_str
        for r in (data.get('reports16h') or [])
    )

    resp = jsonify({
        'today': today_str,
        'weekStart': monday_str,
        'weekEnd': sunday_str,
        'roleGroup': role_group,
        'isMondayMorning': bool(today_vn.weekday() == 0 and 6 <= now_vn.hour < 12),
        'isRobotAssistEditor': bool(staff_id in (1, 2, 12)),
        'mySurgeriesToday': my_surgeries_today,
        'mySurgeriesWeek': my_surgeries_week,
        'robotConsultQueueCount': robot_consult_queue,
        'robotMyConsultCount': robot_my_consult,
        'robotMyScheduledWeekCount': robot_my_scheduled_week,
        'pendingApprovalCount': pending_approval_count,
        'report7hDoneToday': bool(report7h_done),
        'report16hDoneToday': bool(report16h_done),
    })
    resp.headers['Vary'] = 'Authorization'
    resp.headers['Cache-Control'] = 'private, no-cache, no-store, must-revalidate'
    return resp

@app.route('/api/data', methods=['PUT'])
@require_superadmin
def put_data():
    """Replace non-protected JSON collections (protected surgery approval collections require /api/admin/disaster-restore)"""
    data = request.get_json(force=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'Invalid database payload'}), 400
    present_protected = sorted(set(data.keys()) & PROTECTED_APPROVAL_COLLECTIONS)
    if present_protected:
        return jsonify({
            'error': 'Các collection thuộc hệ thống Duyệt mổ được bảo vệ chống ghi đè hàng loạt. Vui lòng dùng API chuyên biệt hoặc /api/admin/disaster-restore.',
            'code': 'PROTECTED_COLLECTION_USE_DEDICATED_API',
            'errorCode': 'PROTECTED_COLLECTION_USE_DEDICATED_API',
            'protectedCollections': present_protected,
        }), 403
    user = getattr(request, '_user', {}).get('sub', request.headers.get('X-User', 'unknown'))
    client_build = _client_build()
    if client_build < MIN_CLIENT_BUILD:
        audit_log(user, 'data.put.rejected.stale_client', {'clientBuild': client_build, 'requiredBuild': MIN_CLIENT_BUILD})
        return jsonify({
            'error': 'Client too old. Please reload the page before saving.',
            'errorCode': 'STALE_CLIENT',
            'requiredBuild': MIN_CLIENT_BUILD
        }), 409
    for col in WRITE_COLLECTIONS:
        if col in data:
            ok, err_msg = _validate_collection_schema(col, data[col])
            if not ok:
                return jsonify({'error': err_msg, 'collection': col}), 400
    audit_log(user, 'data.put', {'size': len(json.dumps(data))})
    snapshot_data_file('data-put')
    with atomic_update() as current_db:
        revs = current_db.get('_revisions', {})
        for k, v in data.items():
            if k not in _STRIP_DB_FIELDS and k != 'surgicalColumnSchedules':
                current_db[k] = v
        new_revs = current_db.setdefault('_revisions', {})
        for col in WRITE_COLLECTIONS:
            new_revs[col] = int(revs.get(col, 1)) + 1
            if isinstance(current_db.get(col), list):
                current_db.setdefault('nextIds', {})[col] = _derive_safe_next_id(col, current_db[col], current_db)
        try:
            mirror_legacy_notifications_to_store(DATA_DIR, current_db, enqueue_push=True, push_enqueuer=enqueue_push)
        except Exception as exc_notif:
            print(f'[Notif] ⚠️ put_data mirror warning: {exc_notif}')
    return jsonify({'ok': True, 'version': _get_file_version()})

@app.route('/api/data/version', methods=['GET'])
def get_data_version():
    """Lightweight version check — merges unreadCount + notifRev for Pilot users (C4) and optional revisions (FEAT-318)."""
    out = {'version': _get_file_version()}
    auth_hdr = request.headers.get('Authorization', '')
    if auth_hdr.startswith('Bearer '):
        payload = _get_current_user()
        if payload and not getattr(request, '_auth_store_error', False) and not getattr(request, '_session_revoked', False):
            sid = payload.get('staffId')
            if is_notif_pilot_staff(sid):
                try:
                    unread, nrev = get_staff_unread_and_rev(
                        DATA_DIR,
                        int(sid),
                        allow_sandbox=bool(payload.get('isSuperAdmin')),
                    )
                    out['unreadCount'] = unread
                    out['notifRev'] = nrev
                except Exception:
                    pass
            if request.args.get('revisions') == '1':
                revs, content_hash, approval_cfg = _get_cached_revisions_meta()
                allow_sbx = bool(can_user_access_sandbox(payload, {'surgeryApprovalConfig': approval_cfg}))
                out['revisions'] = revs
                out['scopeSig'] = _compute_sync_scope_sig(payload, allow_sbx)
                out['contentHash'] = content_hash
    return jsonify(out)

@app.route('/api/download-image', methods=['POST'])
@require_auth
def download_image():
    """Receive base64 image data, return as file download with proper filename"""
    body = request.get_json(force=True)
    data_url = body.get('image', '')
    filename = body.get('filename', 'export.jpg')

    # Parse data URL: data:image/jpeg;base64,/9j/4AAQ...
    if ',' in data_url:
        img_data = base64.b64decode(data_url.split(',', 1)[1])
    else:
        return jsonify({'error': 'Invalid image data'}), 400

    return Response(
        img_data,
        mimetype='image/jpeg',
        headers={
            'Content-Disposition': f'attachment; filename="{filename}"',
            'Content-Length': str(len(img_data))
        }
    )


@app.route('/api/data/surgeries', methods=['GET'])
@require_auth
def get_surgeries_filtered():
    """Return surgeries filtered by optional date range (sandbox cases hidden from non-superadmin)."""
    data = load_data()
    try:
        live_user = resolve_live_user_fail_closed(
            request.headers.get('Authorization', ''),
            _verify_jwt,
            AUTH_FILE,
            data,
            _save_auth,
        )
    except ApprovalEngineError as e:
        return jsonify(e.to_dict()), e.status_code

    allow_sbx = can_user_access_sandbox(live_user, data)
    surgeries = [
        s for s in data.get('surgeries', [])
        if isinstance(s, dict) and (allow_sbx or s.get('isTestSandboxCase') is not True)
    ]

    from_date = request.args.get('from')
    to_date = request.args.get('to')

    if from_date or to_date:
        filtered = []
        for s in surgeries:
            d = s.get('date', '')
            if from_date and d < from_date:
                continue
            if to_date and d > to_date:
                continue
            filtered.append(s)
        return jsonify(filtered)

    return jsonify(surgeries)


def _fold_name_vi_gender(raw):
    import unicodedata as _ud
    s = str(raw or '').strip()
    if not s:
        return ''
    s = _ud.normalize('NFD', s)
    s = ''.join(ch for ch in s if _ud.category(ch) != 'Mn')
    s = s.replace('đ', 'd').replace('Đ', 'D').lower()
    return re.sub(r'\s+', ' ', s).strip()


def _norm_birth_year_gender(raw):
    m = re.search(r'\b(19\d{2}|20\d{2})\b', str(raw or ''))
    return m.group(1) if m else ''


def _norm_gender_val(raw):
    v = _fold_name_vi_gender(raw)
    if v in ('nam', 'male', 'm', '1'):
        return 'Nam'
    if v in ('nu', 'female', 'f', '0', '2'):
        return 'Nữ'
    return ''


@app.route('/api/surgeries/gender-backfill/preview-import', methods=['POST'])
@require_admin
def preview_gender_backfill_import():
    """FEAT-349: Preview HIS/EMR Excel/CSV gender matches (conflict-safe, Zero-PHI logs)."""
    body = request.get_json(force=True, silent=True) or {}
    rows = body.get('rows')
    if not isinstance(rows, list):
        return jsonify({'error': 'Dữ liệu rows phải là mảng.'}), 400
    if len(rows) > 25000:
        return jsonify({'error': 'Tối đa 25.000 dòng mỗi lần đối chiếu.'}), 400

    id_sets = {}
    lookup_sets = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        g = _norm_gender_val(row.get('gender'))
        if not g:
            continue
        raw_id = row.get('id') if row.get('id') is not None else row.get('surgeryId')
        parsed_sid = None
        if raw_id is not None and not isinstance(raw_id, bool):
            try:
                cand = int(str(raw_id).strip())
                if cand > 0:
                    parsed_sid = cand
            except (TypeError, ValueError):
                parsed_sid = None
        if parsed_sid is not None:
            id_sets.setdefault(parsed_sid, set()).add(g)
            continue
        fn = _fold_name_vi_gender(row.get('patientName'))
        by = _norm_birth_year_gender(row.get('birthYear'))
        if not fn or not by:
            continue
        lookup_sets.setdefault((fn, by), set()).add(g)

    id_conflict_set = {sid for sid, vs in id_sets.items() if len(vs) > 1}
    id_clean_map = {sid: next(iter(vs)) for sid, vs in id_sets.items() if len(vs) == 1}
    conflict_keys = {k for k, vs in lookup_sets.items() if len(vs) > 1}
    clean_map = {k: next(iter(vs)) for k, vs in lookup_sets.items() if len(vs) == 1}

    data = load_data()
    is_super = bool((getattr(request, '_user', None) or {}).get('isSuperAdmin'))
    surgs = [
        s for s in (data.get('surgeries') or [])
        if isinstance(s, dict) and (is_super or s.get('isTestSandboxCase') is not True)
    ]

    preview_updates = []
    already_has = 0
    conflict_skipped = 0
    unmatched = 0
    matched_by_id = 0
    matched_by_name_year = 0
    for s in surgs:
        cur_g = _norm_gender_val(s.get('gender'))
        if cur_g:
            already_has += 1
            continue
        sid = s.get('id')
        if sid in id_conflict_set:
            conflict_skipped += 1
            continue
        if sid in id_clean_map:
            preview_updates.append({
                'id': sid,
                'date': str(s.get('date') or '')[:10],
                'patientName': s.get('patientName') or '',
                'birthYear': s.get('birthYear') or '',
                'gender': id_clean_map[sid],
            })
            matched_by_id += 1
            continue
        fn = _fold_name_vi_gender(s.get('patientName'))
        by = _norm_birth_year_gender(s.get('birthYear'))
        key = (fn, by)
        if key in conflict_keys:
            conflict_skipped += 1
            continue
        if key in clean_map:
            preview_updates.append({
                'id': sid,
                'date': str(s.get('date') or '')[:10],
                'patientName': s.get('patientName') or '',
                'birthYear': s.get('birthYear') or '',
                'gender': clean_map[key],
            })
            matched_by_name_year += 1
        else:
            unmatched += 1

    return jsonify({
        'ok': True,
        'stats': {
            'totalInputRows': len(rows),
            'matchedMissingCount': len(preview_updates),
            'matchedByIdCount': matched_by_id,
            'matchedByNameYearCount': matched_by_name_year,
            'alreadyHasGenderCount': already_has,
            'conflictSkippedCount': conflict_skipped,
            'unmatchedCount': unmatched,
        },
        'previewUpdates': preview_updates,
    })


@app.route('/api/surgeries/gender-backfill/batch', methods=['POST'])
@require_admin
def apply_gender_backfill_batch():
    """FEAT-349: Atomically apply a validated batch of surgery gender updates with automatic backup."""
    body = request.get_json(force=True, silent=True) or {}
    updates = body.get('updates')
    deferred_ids_raw = body.get('deferredIds') or []
    create_backup = bool(body.get('createBackup', True))
    overwrite = bool(body.get('overwrite', False))
    if not isinstance(updates, list):
        updates = []
    if not isinstance(deferred_ids_raw, list):
        deferred_ids_raw = []
    if not updates and not deferred_ids_raw:
        return jsonify({'error': 'Danh sách updates không hợp lệ.'}), 400
    if len(updates) + len(deferred_ids_raw) > 5000:
        return jsonify({'error': 'Tối đa 5.000 bản ghi mỗi lần lưu.'}), 400

    allowed_sources = {'his_import', 'manual_review', 'robot_sync', 'name_rule_high'}
    clean_updates = {}
    for item in updates:
        if not isinstance(item, dict):
            continue
        try:
            sid = int(item.get('id'))
        except (TypeError, ValueError):
            continue
        g = _norm_gender_val(item.get('gender'))
        src = str(item.get('source') or 'manual_review').strip()
        if sid <= 0 or g not in ('Nam', 'Nữ') or src not in allowed_sources:
            continue
        clean_updates[sid] = (g, src)

    clean_deferred = set()
    for item in deferred_ids_raw:
        try:
            sid = int(item)
        except (TypeError, ValueError):
            continue
        if sid > 0 and sid not in clean_updates:
            clean_deferred.add(sid)

    if not clean_updates and not clean_deferred:
        return jsonify({'error': 'Không có bản ghi hợp lệ để cập nhật.'}), 422

    _ensure_data_dir()
    with _data_lock:
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
        surgs = data.get('surgeries') or []

        to_modify = 0
        for s in surgs:
            if not isinstance(s, dict):
                continue
            sid = s.get('id')
            if sid in clean_updates:
                new_g, _ = clean_updates[sid]
                cur_g = _norm_gender_val(s.get('gender'))
                if not cur_g or (overwrite and cur_g != new_g):
                    to_modify += 1

        if to_modify > 0 and (create_backup or to_modify >= 50):
            bdir = os.path.join(DATA_DIR, 'backups')
            os.makedirs(bdir, exist_ok=True)
            ts = datetime.now().strftime('%Y%m%d_%H%M%S')
            bpath = os.path.join(bdir, f'db_before_gender_batch_{ts}.json')
            tmp_b = bpath + '.tmp'
            with open(tmp_b, 'w', encoding='utf-8') as bf:
                json.dump(data, bf, ensure_ascii=False, separators=(',', ':'))
                bf.flush()
                os.fsync(bf.fileno())
            os.replace(tmp_b, bpath)

        updated_count = 0
        deferred_count = 0
        skipped_count = 0
        remaining_missing = 0
        now_vn_iso = _now_vn().isoformat()
        for s in surgs:
            if not isinstance(s, dict):
                continue
            sid = s.get('id')
            cur_g = _norm_gender_val(s.get('gender'))
            if sid in clean_updates:
                new_g, new_src = clean_updates[sid]
                if not cur_g or (overwrite and cur_g != new_g):
                    s['gender'] = new_g
                    s['genderSource'] = new_src
                    s.pop('genderDeferredAt', None)
                    updated_count += 1
                    cur_g = new_g
                else:
                    skipped_count += 1
            elif sid in clean_deferred and not cur_g:
                s['genderDeferredAt'] = now_vn_iso
                deferred_count += 1
            if not cur_g and s.get('isTestSandboxCase') is not True:
                remaining_missing += 1

        revs = data.setdefault('_revisions', {})
        if updated_count > 0 or deferred_count > 0:
            revs['surgeries'] = int(revs.get('surgeries', 1) or 1) + 1
            data['_lastModified'] = datetime.now().isoformat()
            tmp = DATA_FILE + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as wf:
                json.dump(data, wf, ensure_ascii=False, separators=(',', ':'))
                wf.flush()
                os.fsync(wf.fileno())
            os.replace(tmp, DATA_FILE)

    return jsonify({
        'ok': True,
        'updatedCount': updated_count,
        'deferredCount': deferred_count,
        'skippedCount': skipped_count,
        'remainingMissingCount': remaining_missing,
        'surgeriesRevision': int(revs.get('surgeries', 1) or 1),
    })


def _load_procedure_catalog_by_id():
    """Load BVBD procedure catalog indexed by catalogEntryId (FEAT-401)."""
    candidates = [
        os.path.join(DATA_DIR, 'procedure_catalog_2026_v1.json'),
        os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data', 'procedure_catalog_2026_v1.json'),
    ]
    for path in candidates:
        if os.path.exists(path):
            with open(path, 'r', encoding='utf-8') as f:
                cat = json.load(f)
            return {
                str(p.get('catalogEntryId') or '').strip(): p
                for p in (cat.get('procedures') or [])
                if isinstance(p, dict) and str(p.get('catalogEntryId') or '').strip()
            }
    return {}


@app.route('/api/surgeries/column-verify/batch', methods=['POST'])
@require_column_verifier
def apply_column_verify_batch():
    """FEAT-401: Atomically verify/assign DVKT & procedureClass for surgeries with backup & undo snapshot."""
    body = request.get_json(force=True, silent=True) or {}
    updates = body.get('updates')
    create_backup = bool(body.get('createBackup', False))
    if not isinstance(updates, list) or not updates:
        return jsonify({'error': 'Danh sách updates không hợp lệ.'}), 400
    if len(updates) > 5000:
        return jsonify({'error': 'Tối đa 5.000 bản ghi mỗi lần duyệt.'}), 400

    cat_by_id = _load_procedure_catalog_by_id()
    if not cat_by_id:
        return jsonify({'error': 'Không tải được danh mục DVKT BVBD.'}), 500

    valid_classes = {'PT-ĐB', 'PT-I', 'PT-II', 'PT-III', 'TT-ĐB'}
    allowed_sources = {'batch_cluster', 'single_review', 'outside_catalog', 'manual_edit'}
    user_obj = getattr(request, '_user', {}) or {}
    username = str(user_obj.get('sub') or 'admin')
    actor_name = str(user_obj.get('name') or username)
    now_vn_iso = _now_vn().isoformat()
    raw_batch_id = str(body.get('batchId') or '').strip()
    batch_id = re.sub(r'[^A-Za-z0-9._-]', '', raw_batch_id)[:64] if raw_batch_id else f"cv-{_now_vn().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6]}"

    clean_updates = {}
    for idx, item in enumerate(updates):
        if not isinstance(item, dict):
            return jsonify({'error': f'Phần tử #{idx + 1} không hợp lệ.'}), 422
        try:
            sid = int(item.get('id'))
        except (TypeError, ValueError):
            return jsonify({'error': f'ID ca mổ tại #{idx + 1} không hợp lệ.'}), 422
        if sid <= 0:
            return jsonify({'error': f'ID ca mổ tại #{idx + 1} phải > 0.'}), 422

        eid = str(item.get('dvktEntryId') or '').strip()
        src = str(item.get('source') or 'single_review').strip()
        if src not in allowed_sources:
            src = 'single_review'
        rule_key = str(item.get('ruleKey') or '').strip()[:240]

        if eid.upper() == 'OUTSIDE_CATALOG':
            reason = re.sub(r'\s+', ' ', str(item.get('dvktOutsideReason') or '').strip())[:300]
            if len(reason) < 5:
                return jsonify({'error': 'Lý do Ngoài danh mục phải từ 5 ký tự trở lên.'}), 422
            clean_updates[sid] = {
                'dvktEntryId': 'OUTSIDE_CATALOG',
                'dvktCode': '',
                'dvktOfficialName': '',
                'procedureClass': '',
                'dvktOutsideReason': reason,
                'source': 'outside_catalog' if src == 'single_review' else src,
                'ruleKey': rule_key,
            }
        else:
            entry = cat_by_id.get(eid)
            if not entry:
                return jsonify({'error': f'Mã danh mục DVKT không tồn tại: {eid}.'}), 422
            pcls = str(entry.get('procedureClass') or '').strip()
            if pcls not in valid_classes:
                return jsonify({'error': f'Mã DVKT {eid} chưa có hạng phẫu thuật hợp lệ.'}), 422
            codes = entry.get('dvktCodes') or []
            clean_updates[sid] = {
                'dvktEntryId': eid,
                'dvktCode': str(codes[0]).strip() if codes else '',
                'dvktOfficialName': str(entry.get('officialName') or '').strip(),
                'procedureClass': pcls,
                'dvktOutsideReason': '',
                'source': src,
                'ruleKey': rule_key,
            }

    if not clean_updates:
        return jsonify({'error': 'Không có bản ghi hợp lệ để cập nhật.'}), 422

    cv_fields = ('dvktEntryId', 'dvktCode', 'dvktOfficialName', 'procedureClass', 'dvktOutsideReason', 'columnVerification')
    _ensure_data_dir()
    updated_ids = []
    skipped_count = 0
    source_summary = {}
    with _data_lock:
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
        surgs = data.get('surgeries') or []

        to_modify = 0
        for s in surgs:
            if not isinstance(s, dict):
                continue
            sid = s.get('id')
            if sid in clean_updates:
                to_modify += 1

        if to_modify > 0 and (create_backup or to_modify >= 20):
            bdir = os.path.join(DATA_DIR, 'backups')
            os.makedirs(bdir, exist_ok=True)
            ts = datetime.now().strftime('%Y%m%d_%H%M%S')
            bpath = os.path.join(bdir, f'db_before_column_verify_{ts}.json')
            tmp_b = bpath + '.tmp'
            with open(tmp_b, 'w', encoding='utf-8') as bf:
                json.dump(data, bf, ensure_ascii=False, separators=(',', ':'))
                bf.flush()
                os.fsync(bf.fileno())
            os.chmod(tmp_b, 0o644)
            os.replace(tmp_b, bpath)

        matched_ids = set()
        for s in surgs:
            if not isinstance(s, dict):
                continue
            sid = s.get('id')
            if sid not in clean_updates:
                continue
            matched_ids.add(sid)
            upd = clean_updates[sid]
            prev_snap = {k: copy.deepcopy(s.get(k)) for k in cv_fields}
            # Avoid nesting snapshot chains unboundedly
            if isinstance(prev_snap.get('columnVerification'), dict):
                prev_cv = dict(prev_snap['columnVerification'])
                prev_cv.pop('previousSnapshot', None)
                prev_snap['columnVerification'] = prev_cv
            s['dvktEntryId'] = upd['dvktEntryId']
            s['dvktCode'] = upd['dvktCode']
            s['dvktOfficialName'] = upd['dvktOfficialName']
            s['procedureClass'] = upd['procedureClass']
            s['dvktOutsideReason'] = upd['dvktOutsideReason']
            s['columnVerification'] = {
                'verified': True,
                'verifiedAt': now_vn_iso,
                'verifiedBy': username,
                'verifiedByName': actor_name,
                'source': upd['source'],
                'batchId': batch_id,
                'ruleKey': upd['ruleKey'],
                'previousSnapshot': prev_snap,
            }
            updated_ids.append(sid)
            source_summary[upd['source']] = source_summary.get(upd['source'], 0) + 1

        skipped_count = len(clean_updates) - len(matched_ids)
        revs = data.setdefault('_revisions', {})
        new_rev = int(revs.get('surgeries', 1) or 1)
        if updated_ids:
            new_rev += 1
            revs['surgeries'] = new_rev
            dlog = data.setdefault('_surgeryDeltaLog', [])
            if isinstance(dlog, list):
                dlog.append({'rev': new_rev, 'u': updated_ids, 'd': []})
                if len(dlog) > 200:
                    del dlog[:-200]
            data['_lastModified'] = datetime.now().isoformat()
            tmp = DATA_FILE + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as wf:
                json.dump(data, wf, ensure_ascii=False, separators=(',', ':'))
                wf.flush()
                os.fsync(wf.fileno())
            os.chmod(tmp, 0o644)
            os.replace(tmp, DATA_FILE)

    audit_log(username, 'surgeries.column_verify.batch', {
        'batchId': batch_id,
        'updatedCount': len(updated_ids),
        'skippedCount': skipped_count,
        'sourceSummary': source_summary,
    })
    return jsonify({
        'ok': True,
        'batchId': batch_id,
        'updatedCount': len(updated_ids),
        'skippedCount': skipped_count,
        'surgeriesRevision': new_rev,
    })


@app.route('/api/surgeries/column-verify/undo', methods=['POST'])
@require_column_verifier
def undo_column_verify():
    """FEAT-401: Atomically restore previousSnapshot for a batchId or list of surgeryIds."""
    body = request.get_json(force=True, silent=True) or {}
    batch_id = str(body.get('batchId') or '').strip()
    raw_ids = body.get('surgeryIds') or []
    target_ids = set()
    if isinstance(raw_ids, list):
        for item in raw_ids:
            try:
                sid = int(item)
                if sid > 0:
                    target_ids.add(sid)
            except (TypeError, ValueError):
                continue
    if not batch_id and not target_ids:
        return jsonify({'error': 'Cần cung cấp batchId hoặc danh sách surgeryIds.'}), 400

    user_obj = getattr(request, '_user', {}) or {}
    username = str(user_obj.get('sub') or 'admin')
    cv_fields = ('dvktEntryId', 'dvktCode', 'dvktOfficialName', 'procedureClass', 'dvktOutsideReason', 'columnVerification')

    _ensure_data_dir()
    restored_ids = []
    with _data_lock:
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
        surgs = data.get('surgeries') or []

        for s in surgs:
            if not isinstance(s, dict):
                continue
            sid = s.get('id')
            cv = s.get('columnVerification')
            if not isinstance(cv, dict) or 'previousSnapshot' not in cv:
                continue
            match_batch = bool(batch_id and str(cv.get('batchId') or '') == batch_id)
            match_id = sid in target_ids
            if not (match_batch or match_id):
                continue
            prev_snap = cv.get('previousSnapshot')
            if not isinstance(prev_snap, dict):
                continue
            for k in cv_fields:
                val = prev_snap.get(k)
                if val is None:
                    s.pop(k, None)
                else:
                    s[k] = copy.deepcopy(val)
            restored_ids.append(sid)

        revs = data.setdefault('_revisions', {})
        new_rev = int(revs.get('surgeries', 1) or 1)
        if restored_ids:
            new_rev += 1
            revs['surgeries'] = new_rev
            dlog = data.setdefault('_surgeryDeltaLog', [])
            if isinstance(dlog, list):
                dlog.append({'rev': new_rev, 'u': restored_ids, 'd': []})
                if len(dlog) > 200:
                    del dlog[:-200]
            data['_lastModified'] = datetime.now().isoformat()
            tmp = DATA_FILE + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as wf:
                json.dump(data, wf, ensure_ascii=False, separators=(',', ':'))
                wf.flush()
                os.fsync(wf.fileno())
            os.chmod(tmp, 0o644)
            os.replace(tmp, DATA_FILE)

    audit_log(username, 'surgeries.column_verify.undo', {
        'batchId': batch_id,
        'restoredCount': len(restored_ids),
    })
    return jsonify({
        'ok': True,
        'restoredCount': len(restored_ids),
        'surgeriesRevision': new_rev,
    })


@app.route('/api/data/delta', methods=['GET'])
@require_auth
def get_data_delta():
    """Return incremental collection/row-level delta or full fallback filtered per authenticated user (FEAT-318)."""
    explicit_param = request.args.get('collections')
    explicit_collections = None
    if explicit_param is not None:
        explicit_collections = [c.strip() for c in explicit_param.split(',') if c.strip()]
        unknown = [c for c in explicit_collections if c not in DELTA_SYNC_KEYS]
        if unknown:
            return jsonify({'error': f'Unknown collection(s): {", ".join(unknown)}'}), 400

    data = load_data()
    try:
        live_user = resolve_live_user_fail_closed(
            request.headers.get('Authorization', ''),
            _verify_jwt,
            AUTH_FILE,
            data,
            _save_auth,
        )
    except ApprovalEngineError as e:
        return jsonify(e.to_dict()), e.status_code

    allow_sbx = bool(can_user_access_sandbox(live_user, data))
    etag, data_str, scope_sig, content_hash, server_revs = _get_or_build_full_snapshot(data, live_user, allow_sbx)

    client_revs = None
    raw_delta_revs = request.headers.get('X-Delta-Revisions', '').strip()
    if raw_delta_revs:
        try:
            client_revs = json.loads(raw_delta_revs)
        except Exception:
            client_revs = None

    delta_payload = _build_delta_payload(
        data,
        live_user,
        allow_sbx,
        etag,
        scope_sig,
        content_hash,
        server_revs,
        client_revs,
        request.headers.get('X-Sync-Scope', '').strip(),
        request.headers.get('X-Content-Hash', '').strip() or None,
        if_none_match=request.headers.get('If-None-Match'),
        explicit_collections=explicit_collections,
    )

    if delta_payload is None:
        full_obj = json.loads(data_str)
        full_obj['_delta'] = False
        resp_full = make_response(json.dumps(full_obj, ensure_ascii=False, separators=(',', ':')))
        resp_full.headers['Content-Type'] = 'application/json; charset=utf-8'
        resp_full.headers['ETag'] = etag
        resp_full.headers['X-Sync-Mode'] = 'full'
        resp_full.headers['Vary'] = 'Authorization'
        resp_full.headers['Cache-Control'] = 'private, no-cache, no-store, must-revalidate'
        return resp_full

    resp = make_response(json.dumps(delta_payload, ensure_ascii=False, separators=(',', ':')))
    resp.headers['Content-Type'] = 'application/json; charset=utf-8'
    resp.headers['ETag'] = etag
    resp.headers['X-Sync-Mode'] = 'delta'
    resp.headers['Vary'] = 'Authorization'
    resp.headers['Cache-Control'] = 'private, no-cache, no-store, must-revalidate'
    return resp


@app.route('/api/data/<collection>', methods=['GET'])
@require_auth
def get_collection(collection):
    """Return a single collection (per-user filtered for notifications & sandbox cases)"""
    if collection not in WRITE_COLLECTIONS:
        return jsonify({'error': f'Unknown collection "{collection}"'}), 404
    data = load_data()
    try:
        live_user = resolve_live_user_fail_closed(
            request.headers.get('Authorization', ''),
            _verify_jwt,
            AUTH_FILE,
            data,
            _save_auth,
        )
    except ApprovalEngineError as e:
        return jsonify(e.to_dict()), e.status_code

    allow_sbx = can_user_access_sandbox(live_user, data)
    if collection == 'nckhItems' and not _is_admin(live_user):
        return jsonify({'error': 'Chỉ Ban Chủ nhiệm Khoa mới có quyền truy cập dữ liệu Nghiên cứu khoa học.'}), 403
    raw_items = data.get(collection, [])
    if collection == 'notifications':
        my_id = live_user.get('staffId')
        items = [
            n for n in raw_items
            if isinstance(n, dict) and n.get('toStaffId') == my_id and (allow_sbx or n.get('isTestSandboxCase') is not True)
        ]
    elif collection in ('surgeries', 'surgeriesTrash') and not allow_sbx:
        items = [s for s in raw_items if isinstance(s, dict) and s.get('isTestSandboxCase') is not True]
    else:
        items = raw_items

    if request.args.get('meta') == '1':
        rev = int(data.get('_revisions', {}).get(collection, 1))
        next_id = data.get('nextIds', {}).get(collection)
        return jsonify({'items': items, 'revision': rev, 'nextId': next_id})
    return jsonify(items)

@app.route('/api/data/<collection>', methods=['PUT'])
@require_auth
def put_collection(collection):
    """Replace or atomically merge a single collection (auth + RBAC + revision control enforced)"""
    if collection not in WRITE_COLLECTIONS:
        return jsonify({'error': f'Collection "{collection}" is not writable via API'}), 403
    if collection == 'surgeriesTrash':
        return jsonify({
            'error': 'Vui lòng sử dụng API nguyên tử /api/surgeries/<id>/trash hoặc /restore.',
            'code': 'USE_ATOMIC_TRASH_ENDPOINT',
            'errorCode': 'USE_ATOMIC_TRASH_ENDPOINT',
        }), 403

    user_obj = getattr(request, '_user', {}) or {}
    username = user_obj.get('sub', request.headers.get('X-User', 'unknown'))
    client_build = _client_build()
    if client_build < MIN_CLIENT_BUILD:
        audit_log(username, f'collection.put.rejected.stale_client.{collection}', {'clientBuild': client_build, 'requiredBuild': MIN_CLIENT_BUILD})
        return jsonify({
            'error': 'Client too old. Please reload the page before saving.',
            'code': 'STALE_CLIENT',
            'errorCode': 'STALE_CLIENT',
            'requiredBuild': MIN_CLIENT_BUILD
        }), 409

    payload = request.get_json(force=True, silent=True)
    if payload is None:
        return jsonify({'error': 'Invalid JSON payload'}), 400

    base_revision = None
    base_items = None
    client_mutation_id = None
    force_overwrite_revision = None

    if isinstance(payload, dict) and 'items' in payload:
        items = payload.get('items')
        base_revision = payload.get('baseRevision')
        base_items = payload.get('baseItems')
        client_mutation_id = payload.get('clientMutationId')
        force_overwrite_revision = payload.get('forceOverwriteRevision')
    else:
        items = payload

    ok_schema, schema_err = _validate_collection_schema(collection, items)
    if not ok_schema:
        audit_log(username, f'collection.put.rejected.schema.{collection}', {'error': schema_err})
        return jsonify({'error': schema_err}), 400

    if base_items is not None:
        ok_base, base_err = _validate_collection_schema(collection, base_items)
        if not ok_base:
            return jsonify({'error': f'Invalid baseItems: {base_err}'}), 400

    def _parse_int_rev(val):
        if val is None or isinstance(val, bool):
            return None
        if isinstance(val, int):
            return val
        if isinstance(val, str) and val.strip().isdigit():
            return int(val.strip())
        return None

    parsed_base_rev = _parse_int_rev(base_revision)
    parsed_force_rev = _parse_int_rev(force_overwrite_revision)

    old_items_for_notif = None
    new_items_for_notif = None
    try:
        with atomic_update() as data:
            reconcile_journal_and_db(data, get_journal_path(DATA_DIR))
            live_user = resolve_live_user_fail_closed(
                request.headers.get('Authorization', ''),
                _verify_jwt,
                AUTH_FILE,
                data,
                _save_auth,
            )
            user_obj = live_user
            request._live_user = live_user
            username = live_user.get('sub', username)
            if collection == 'nckhItems' and not _is_admin(live_user):
                raise CollectionAuthError(403, 'Chỉ Ban Chủ nhiệm Khoa mới có quyền cập nhật dữ liệu Nghiên cứu khoa học.')

            old_items = data.get(collection, [])
            if not isinstance(old_items, list):
                old_items = []
            if collection in ('schedules', 'surgeries', 'shcmSchedule', 'plans'):
                old_items_for_notif = copy.deepcopy(old_items)
            revs = data.setdefault('_revisions', {})
            server_rev = int(revs.get(collection, 1))

            # Filter visible server items for per-user / sandbox comparisons
            def _filter_visible(item_list):
                allow_sbx = can_user_access_sandbox(live_user, data)
                if collection == 'nckhItems' and not _is_admin(live_user):
                    return []
                if collection == 'notifications':
                    return [
                        n for n in item_list
                        if isinstance(n, dict)
                        and n.get('toStaffId') == live_user.get('staffId')
                        and (allow_sbx or n.get('isTestSandboxCase') is not True)
                    ]
                if collection == 'surgeries' and not allow_sbx:
                    return [s for s in item_list if isinstance(s, dict) and s.get('isTestSandboxCase') is not True]
                return item_list

            # Step 1: Idempotency check for retried requests (V3-03)
            recent_list = data.setdefault('_recentMutations', {}).setdefault(collection, [])
            if isinstance(client_mutation_id, str) and client_mutation_id.strip():
                for entry in recent_list:
                    if entry.get('id') == client_mutation_id and entry.get('user') == username:
                        return jsonify({
                            'ok': True,
                            'idempotentReplay': True,
                            'version': _get_file_version(),
                            'revision': server_rev,
                            'items': _filter_visible(old_items),
                            'nextId': data.get('nextIds', {}).get(collection),
                            'reassignedIds': entry.get('reassignedIds', {})
                        })

            # Step 2: Revision check & Server-side Atomic Merge (V3-03)
            reassigned_ids = {}
            is_scoped_patch_edit = (collection == 'staff' and not _is_admin(user_obj)) or (collection == 'notifications')
            visible_old_items = _filter_visible(old_items)
            has_diverged = (
                (parsed_base_rev is not None and parsed_base_rev != server_rev)
                or (isinstance(base_items, list) and base_items != visible_old_items)
                or (base_revision is not None and parsed_base_rev is None and base_items is None)
            )

            if is_scoped_patch_edit:
                candidate_items = items
            elif has_diverged:
                if parsed_force_rev is not None and parsed_force_rev == server_rev:
                    candidate_items = items
                elif parsed_force_rev is not None and parsed_force_rev != server_rev:
                    raise CollectionAuthError(
                        409,
                        'Dữ liệu trên máy chủ vừa tiếp tục thay đổi bởi người dùng khác. Vui lòng kiểm tra lại trước khi ghi đè.',
                        {
                            'code': 'DATA_CONFLICT',
                            'errorCode': 'DATA_CONFLICT',
                            'conflictType': 'STALE_FORCE_OVERWRITE',
                            'serverRevision': server_rev,
                            'serverVersion': server_rev,
                            'serverItems': visible_old_items
                        }
                    )
                elif isinstance(base_items, list):
                    candidate_items, reassigned_ids = _atomic_merge_collection(
                        collection, old_items, base_items, items, data
                    )
                else:
                    raise CollectionAuthError(
                        409,
                        'Dữ liệu trên máy chủ đã thay đổi (baseRevision cũ) và thiếu baseItems để hợp nhất tự động.',
                        {
                            'code': 'DATA_CONFLICT',
                            'errorCode': 'DATA_CONFLICT',
                            'conflictType': 'MISSING_BASE_ITEMS',
                            'serverRevision': server_rev,
                            'serverVersion': server_rev,
                            'serverItems': visible_old_items
                        }
                    )
            else:
                candidate_items = items

            # Step 3: Compute Full Structural Diff & Authorize (V3-02, V2-02, V2-03)
            auth_diff = _compute_auth_diff(old_items, candidate_items, collection)
            effective_items = _authorize_and_prepare_items(
                user=user_obj,
                collection=collection,
                old_items=old_items,
                candidate_items=candidate_items,
                auth_diff=auth_diff,
                full_data=data,
                base_items=base_items
            )

            # Recompute final structural diff after _authorize_and_prepare_items
            final_auth_diff = _compute_auth_diff(old_items, effective_items, collection)
            safe_next_id = _derive_safe_next_id(collection, effective_items, data)
            data[collection] = effective_items
            if collection == 'schedules':
                sync_robot_surgeries_to_weekly_schedules(data, bump_revision=False)
                effective_items = data.get('schedules', effective_items)
                final_auth_diff = _compute_auth_diff(old_items, effective_items, collection)
                safe_next_id = _derive_safe_next_id(collection, effective_items, data)
            data.setdefault('nextIds', {})[collection] = safe_next_id

            if final_auth_diff['has_changes']:
                new_rev = server_rev + 1
                revs[collection] = new_rev
                if collection in ('schedules', 'surgeries', 'shcmSchedule', 'plans'):
                    new_items_for_notif = copy.deepcopy(effective_items)
            else:
                new_rev = server_rev
                revs[collection] = server_rev

            if isinstance(client_mutation_id, str) and client_mutation_id.strip():
                recent_list.append({
                    'id': client_mutation_id,
                    'user': username,
                    'revision': new_rev,
                    'reassignedIds': reassigned_ids,
                    'ts': datetime.now(VN_TZ).isoformat()
                })
                if len(recent_list) > 50:
                    del recent_list[:-50]

            response_items = _filter_visible(effective_items)

            # Build audit summary directly from final_auth_diff (avoids a 3rd full O(N) scan in diff_collection)
            try:
                ignore_fields = {'updatedBy', 'createdBy', 'id'}
                watch_fields = set(_DIFF_LABEL_FIELDS.get(collection, []))
                added_s = [
                    {'id': r.get('id'), 'label': _record_label(r, collection), 'record': r}
                    for r in final_auth_diff['added'][:20]
                    if isinstance(r, dict) and 'id' in r
                ]
                removed_s = [
                    {'id': r.get('id'), 'label': _record_label(r, collection), 'record': r}
                    for r in final_auth_diff['removed'][:20]
                    if isinstance(r, dict) and 'id' in r
                ]
                changed_s = []
                for old_r, new_r, ckeys in final_auth_diff['modified']:
                    if not (isinstance(old_r, dict) and isinstance(new_r, dict) and 'id' in old_r and 'id' in new_r):
                        continue
                    frm, to = {}, {}
                    for k in ((set(ckeys) | ((set(old_r) | set(new_r)) & watch_fields)) - ignore_fields):
                        if watch_fields and k not in watch_fields:
                            continue
                        ov, nv = old_r.get(k), new_r.get(k)
                        if ov != nv:
                            frm[k] = ov
                            to[k] = nv
                    if frm:
                        changed_s.append({
                            'id': new_r['id'],
                            'label': _record_label(new_r, collection),
                            'from': frm,
                            'to': to,
                        })
                        if len(changed_s) >= 20:
                            break
                diff_detail = {
                    'count': len(effective_items),
                    'nextId': safe_next_id,
                    'revision': new_rev,
                    'added': len(final_auth_diff['added']),
                    'removed': len(final_auth_diff['removed']),
                    'changed': len(final_auth_diff['modified']),
                    'diff': {
                        'added': added_s,
                        'removed': removed_s,
                        'changed': changed_s,
                    }
                }
            except Exception:
                diff_detail = {'count': len(effective_items), 'nextId': safe_next_id, 'revision': new_rev}

    except ApprovalEngineError as app_err:
        audit_log(username, f'collection.put.rejected.approval.{collection}', {
            'status': app_err.status_code,
            'error': app_err.message,
            'errorCode': app_err.error_code
        })
        return jsonify(app_err.to_dict()), app_err.status_code
    except CollectionAuthError as auth_err:
        payload_err = {'error': auth_err.message}
        if auth_err.detail:
            payload_err.update(auth_err.detail)
            if 'errorCode' in payload_err and 'code' not in payload_err:
                payload_err['code'] = payload_err['errorCode']
            if auth_err.status_code == 409 and 'serverItems' not in payload_err:
                cur_db = load_data()
                srv_rev = int(cur_db.get('_revisions', {}).get(collection, 1))
                raw_srv_items = cur_db.get(collection, [])
                allow_sbx_err = can_user_access_sandbox(user_obj, cur_db)
                if collection == 'notifications':
                    raw_srv_items = [
                        n for n in raw_srv_items
                        if isinstance(n, dict)
                        and n.get('toStaffId') == user_obj.get('staffId')
                        and (allow_sbx_err or n.get('isTestSandboxCase') is not True)
                    ]
                elif collection == 'surgeries' and not allow_sbx_err:
                    raw_srv_items = [s for s in raw_srv_items if isinstance(s, dict) and s.get('isTestSandboxCase') is not True]
                payload_err['serverItems'] = raw_srv_items
                payload_err['serverRevision'] = srv_rev
                payload_err['serverVersion'] = srv_rev
        audit_log(username, f'collection.put.rejected.{collection}', {
            'status': auth_err.status_code,
            'error': auth_err.message,
            'errorCode': payload_err.get('errorCode')
        })
        return jsonify(payload_err), auth_err.status_code

    if final_auth_diff['has_changes'] and collection in ('notifications', 'tasks'):
        try:
            mirror_legacy_notifications_to_store(DATA_DIR, data, enqueue_push=True, push_enqueuer=enqueue_push)
        except Exception as exc_notif:
            print(f'[Notif] ⚠️ put_collection mirror warning: {exc_notif}')

    if final_auth_diff['has_changes'] and collection in ('departedStaff', 'staff'):
        try:
            _sync_auth_for_staff_lifecycle(collection, final_auth_diff, data, username)
        except Exception as exc_auth_sync:
            print(f'[Auth] ⚠️ put_collection lifecycle sync warning ({collection}): {exc_auth_sync}')

    if final_auth_diff['has_changes'] and collection in ('schedules', 'surgeries', 'shcmSchedule', 'plans'):
        try:
            from notification_diff_engine import dispatch_collection_diff_notifications
            dispatch_collection_diff_notifications(
                DATA_DIR,
                data,
                collection=collection,
                old_items=old_items_for_notif or [],
                new_items=new_items_for_notif or [],
                actor_staff_id=user_obj.get('staffId'),
                enqueue_push=True,
                push_enqueuer=enqueue_push,
            )
        except Exception as exc_diff_notif:
            print(f'[Notif] ⚠️ put_collection diff warning ({collection}): {exc_diff_notif}')

    audit_log(username, f'collection.put.{collection}', diff_detail)
    return jsonify({
        'ok': True,
        'version': _get_file_version(),
        'revision': new_rev,
        'items': response_items,
        'nextId': safe_next_id,
        'reassignedIds': reassigned_ids
    })

# ────────────────────────────── Audit API ──────────────────────────────
@app.route('/api/audit', methods=['GET'])
@require_superadmin
def get_audit_logs():
    """Return audit logs (superadmin only, server-enforced)"""
    _ensure_log_dir()
    days = int(request.args.get('days', 7))
    logs = []
    for i in range(days):
        d = (datetime.now() - timedelta(days=i)).strftime('%Y-%m-%d')
        log_file = os.path.join(LOG_DIR, f'audit_{d}.jsonl')
        if os.path.exists(log_file):
            with open(log_file, 'r', encoding='utf-8') as f:
                for line in f:
                    line = line.strip()
                    if line:
                        try:
                            logs.append(json.loads(line))
                        except Exception:
                            pass
    # Sort newest first
    logs.sort(key=lambda x: x.get('ts', ''), reverse=True)
    return jsonify({'logs': logs, 'total': len(logs)})

# ────────────────────────────── Zero-PHI Telemetry API (FEAT-282) ──────────────────────────────
_TELEMETRY_ALLOWED_DEVICE_CLASSES = frozenset({'ios', 'android', 'macos', 'windows', 'other'})
_TELEMETRY_ALLOWED_EVENT_TYPES = frozenset({'tab_view', 'modal_open', 'form_save_ms', 'ui_error', 'filter_use'})
_TELEMETRY_ALLOWED_TARGETS = frozenset({
    'dashboard', 'surgery', 'schedule', 'robot-schedule', 'surgery-approval',
    'surgery-stats', 'staff', 'staff-tracking', 'rooms', 'plans',
    'research', 'conferences', 'nckh', 'reports', 'audit-log',
    'modal_surgery', 'modal_robot', 'modal_approval', 'modal_schedule', 'modal_report', 'modal_other',
    'save_surgery', 'save_robot', 'save_schedule', 'save_approval', 'save_other',
    'filter_surgery', 'filter_schedule', 'filter_robot', 'filter_stats', 'filter_other',
    'js_error', 'module_load_error',
})
_TELEMETRY_MAX_BODY_BYTES = 16384
_TELEMETRY_MAX_EVENTS_PER_BATCH = 50
_TELEMETRY_RATE_LIMIT_MAX = 30
_TELEMETRY_RATE_LIMIT_WINDOW_S = 60
_TELEMETRY_MAX_DURATION_MS = 120000

_telemetry_rl_lock = threading.RLock()
_telemetry_rl_hits = {}
_telemetry_write_lock = threading.RLock()

def _derive_telemetry_role_group(user_payload):
    """Map user JWT claims to an anonymous roleGroup (never store username/staffId/IP)."""
    if not isinstance(user_payload, dict):
        return 'staff'
    if user_payload.get('isSuperAdmin') or user_payload.get('isAdmin'):
        return 'bcn'
    role = str(user_payload.get('role') or '').lower()
    staff_id = user_payload.get('staffId')
    try:
        sid_num = int(staff_id) if staff_id is not None else -1
    except (TypeError, ValueError):
        sid_num = -1
    if sid_num == 12 or 'điều phối' in role:
        return 'robot_admin'
    if 'điều dưỡng' in role or 'dụng cụ' in role or 'hộ lý' in role:
        return 'nurse'
    if 'nội trú' in role or 'học viên' in role:
        return 'resident'
    if 'bác sĩ' in role or 'phẫu thuật' in role or 'bs' in role:
        return 'surgeon'
    return 'staff'

def _telemetry_minute_ts(now=None):
    """Return local ISO-8601 timestamp rounded down to minute precision."""
    dt = now if now is not None else datetime.now().astimezone()
    if dt.tzinfo is None:
        dt = dt.astimezone()
    return dt.replace(second=0, microsecond=0).isoformat()

def _sanitize_telemetry_event(raw, role_group, device_class, ts_minute):
    """Enforce strict 6-field Zero-PHI allowlist on a single event."""
    if not isinstance(raw, dict):
        return None
    ev_type = raw.get('eventType')
    target = raw.get('target')
    if ev_type not in _TELEMETRY_ALLOWED_EVENT_TYPES:
        return None
    if target not in _TELEMETRY_ALLOWED_TARGETS:
        return None
    clean = {
        'ts': ts_minute,
        'roleGroup': role_group,
        'deviceClass': device_class,
        'eventType': ev_type,
        'target': target,
    }
    if 'durationMs' in raw and raw['durationMs'] is not None and not isinstance(raw['durationMs'], bool):
        try:
            dur = int(round(float(raw['durationMs'])))
            clean['durationMs'] = max(0, min(_TELEMETRY_MAX_DURATION_MS, dur))
        except (TypeError, ValueError, OverflowError):
            pass
    return clean

def _check_telemetry_rate_limit(user_key, now_ts=None):
    """In-memory sliding window rate limit (<= 30 req / 60s per authenticated user)."""
    import time as _time
    now_val = float(now_ts if now_ts is not None else _time.monotonic())
    cutoff = now_val - _TELEMETRY_RATE_LIMIT_WINDOW_S
    key = str(user_key or '_anon')
    with _telemetry_rl_lock:
        hits = [t for t in _telemetry_rl_hits.get(key, []) if t > cutoff]
        if len(hits) >= _TELEMETRY_RATE_LIMIT_MAX:
            _telemetry_rl_hits[key] = hits
            return False
        hits.append(now_val)
        _telemetry_rl_hits[key] = hits
        if len(_telemetry_rl_hits) > 512:
            stale = [k for k, v in _telemetry_rl_hits.items() if not v or v[-1] <= cutoff]
            for sk in stale:
                _telemetry_rl_hits.pop(sk, None)
        return True

@app.route('/api/telemetry/beacon', methods=['POST'])
@require_auth
def post_telemetry_beacon():
    """Ingest batched Zero-PHI SPA telemetry (strict 6-field allowlist, JSONL monthly logs)."""
    if request.content_length and request.content_length > _TELEMETRY_MAX_BODY_BYTES:
        return jsonify({'error': 'Payload too large'}), 413
    raw_bytes = request.get_data(cache=False) or b''
    if len(raw_bytes) > _TELEMETRY_MAX_BODY_BYTES:
        return jsonify({'error': 'Payload too large'}), 413

    user_payload = getattr(request, '_user', {}) or {}
    if not _check_telemetry_rate_limit(user_payload.get('sub', '')):
        return jsonify({'error': 'Rate limit exceeded'}), 429

    try:
        body = json.loads(raw_bytes.decode('utf-8')) if raw_bytes else None
    except Exception:
        return jsonify({'error': 'Invalid JSON payload'}), 400
    if not isinstance(body, dict) or not isinstance(body.get('events'), list):
        return jsonify({'error': 'Expected object with events array'}), 400

    raw_dc = body.get('deviceClass')
    device_class = raw_dc if raw_dc in _TELEMETRY_ALLOWED_DEVICE_CLASSES else 'other'
    role_group = _derive_telemetry_role_group(user_payload)
    ts_minute = _telemetry_minute_ts()

    raw_events = body['events']
    dropped = max(0, len(raw_events) - _TELEMETRY_MAX_EVENTS_PER_BATCH)
    accepted_rows = []
    for item in raw_events[:_TELEMETRY_MAX_EVENTS_PER_BATCH]:
        clean = _sanitize_telemetry_event(item, role_group, device_class, ts_minute)
        if clean is None:
            dropped += 1
        else:
            accepted_rows.append(clean)

    if accepted_rows:
        _ensure_log_dir()
        month_key = datetime.now().strftime('%Y-%m')
        log_file = os.path.join(LOG_DIR, f'telemetry_{month_key}.jsonl')
        lines = ''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in accepted_rows)
        with _telemetry_write_lock:
            is_new = not os.path.exists(log_file)
            with open(log_file, 'a', encoding='utf-8') as f:
                f.write(lines)
            if is_new:
                try:
                    os.chmod(log_file, 0o664)
                except Exception:
                    pass

    return jsonify({'ok': True, 'accepted': len(accepted_rows), 'dropped': dropped}), 202

def _percentile_sorted(sorted_vals, pct):
    if not sorted_vals:
        return 0
    if len(sorted_vals) == 1:
        return int(sorted_vals[0])
    idx = int(round((pct / 100.0) * (len(sorted_vals) - 1)))
    idx = max(0, min(len(sorted_vals) - 1, idx))
    return int(sorted_vals[idx])

@app.route('/api/telemetry/summary', methods=['GET'])
@require_admin
def get_telemetry_summary():
    """Return aggregated Zero-PHI SPA usage & latency metrics (admin/BCN only)."""
    try:
        days = int(request.args.get('days', 30))
    except (TypeError, ValueError):
        days = 30
    days = max(1, min(90, days))

    today = datetime.now().date()
    cutoff_date = (today - timedelta(days=days - 1)).strftime('%Y-%m-%d')
    month_keys = sorted({
        (today - timedelta(days=i)).strftime('%Y-%m')
        for i in range(days)
    })

    by_event_type = {}
    by_target = {}
    by_role_group = {}
    by_device_class = {}
    by_day = {}
    latency_samples = {}
    total_events = 0

    for mk in month_keys:
        log_file = os.path.join(LOG_DIR, f'telemetry_{mk}.jsonl')
        if not os.path.exists(log_file):
            continue
        with open(log_file, 'r', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                except Exception:
                    continue
                if not isinstance(rec, dict):
                    continue
                day_str = str(rec.get('ts') or '')[:10]
                if len(day_str) != 10 or day_str < cutoff_date:
                    continue
                total_events += 1
                ev_type = rec.get('eventType') or 'unknown'
                target = rec.get('target') or 'unknown'
                rg = rec.get('roleGroup') or 'staff'
                dc = rec.get('deviceClass') or 'other'

                by_event_type[ev_type] = by_event_type.get(ev_type, 0) + 1
                by_target[target] = by_target.get(target, 0) + 1
                by_role_group[rg] = by_role_group.get(rg, 0) + 1
                by_device_class[dc] = by_device_class.get(dc, 0) + 1
                by_day[day_str] = by_day.get(day_str, 0) + 1

                if ev_type in ('form_save_ms', 'tab_view') and isinstance(rec.get('durationMs'), (int, float)):
                    latency_samples.setdefault(target, []).append(int(rec['durationMs']))

    latency_ms = {}
    for target, vals in latency_samples.items():
        s_vals = sorted(vals)
        latency_ms[target] = {
            'count': len(s_vals),
            'p50': _percentile_sorted(s_vals, 50),
            'p95': _percentile_sorted(s_vals, 95),
            'max': int(s_vals[-1]),
        }

    return jsonify({
        'days': days,
        'totalEvents': total_events,
        'byEventType': by_event_type,
        'byTarget': by_target,
        'byRoleGroup': by_role_group,
        'byDeviceClass': by_device_class,
        'byDay': by_day,
        'latencyMs': latency_ms,
    }), 200

# ────────────────────────────── Auth Helpers ──────────────────────────────
_auth_lock = threading.RLock()
_login_attempt_lock = threading.RLock()
_login_attempts = {}

def _request_ip():
    forwarded = request.headers.get('X-Forwarded-For', '') if request else ''
    if forwarded:
        return forwarded.split(',')[0].strip()
    return request.remote_addr if request else None

def _prune_login_attempts(now=None):
    now = now or datetime.utcnow()
    cutoff = now - timedelta(minutes=LOGIN_WINDOW_MINUTES)
    stale_keys = []
    for key, state in _login_attempts.items():
        locked_until = state.get('lockedUntil')
        window_start = state.get('windowStart', now)
        if locked_until and locked_until > now:
            continue
        if window_start < cutoff:
            stale_keys.append(key)
    for key in stale_keys:
        _login_attempts.pop(key, None)

def _get_login_attempt_state(username, ip):
    key = f'{(username or "").lower()}|{ip or "unknown"}'
    now = datetime.utcnow()
    with _login_attempt_lock:
        _prune_login_attempts(now)
        state = _login_attempts.get(key)
        if not state:
            return {'locked': False, 'retryAfter': 0, 'remaining': LOGIN_MAX_ATTEMPTS}
        locked_until = state.get('lockedUntil')
        if locked_until and locked_until > now:
            retry_after = max(1, int((locked_until - now).total_seconds()))
            return {'locked': True, 'retryAfter': retry_after, 'remaining': 0}
        remaining = max(0, LOGIN_MAX_ATTEMPTS - state.get('count', 0))
        return {'locked': False, 'retryAfter': 0, 'remaining': remaining}

def _record_login_failure(username, ip):
    key = f'{(username or "").lower()}|{ip or "unknown"}'
    now = datetime.utcnow()
    with _login_attempt_lock:
        _prune_login_attempts(now)
        state = _login_attempts.get(key)
        window_start = now
        count = 0
        if state and state.get('windowStart') and state['windowStart'] >= now - timedelta(minutes=LOGIN_WINDOW_MINUTES):
            window_start = state['windowStart']
            count = state.get('count', 0)
        count += 1
        locked_until = None
        if count >= LOGIN_MAX_ATTEMPTS:
            locked_until = now + timedelta(minutes=LOGIN_LOCKOUT_MINUTES)
        _login_attempts[key] = {
            'windowStart': window_start,
            'count': count,
            'lockedUntil': locked_until
        }
        retry_after = max(1, int((locked_until - now).total_seconds())) if locked_until else 0
        return {
            'locked': locked_until is not None,
            'retryAfter': retry_after,
            'remaining': max(0, LOGIN_MAX_ATTEMPTS - count)
        }

def _clear_login_failures(username, ip):
    key = f'{(username or "").lower()}|{ip or "unknown"}'
    with _login_attempt_lock:
        _login_attempts.pop(key, None)

def _validate_password_policy(password, username=''):
    if len(password) < PASSWORD_MIN_LENGTH:
        return f'Mật khẩu phải có ít nhất {PASSWORD_MIN_LENGTH} ký tự'
    if not re.search(r'[A-Za-zÀ-ỹ]', password):
        return 'Mật khẩu phải có ít nhất 1 chữ cái'
    if not re.search(r'\d', password):
        return 'Mật khẩu phải có ít nhất 1 chữ số'
    if username and password.strip().lower() == username.strip().lower():
        return 'Mật khẩu không được trùng với tên đăng nhập'
    return None

def _sanitize_auth_payload(auth):
    changed = False
    users = auth.get('users')
    if not isinstance(users, dict):
        auth['users'] = {}
        users = auth['users']
        changed = True
    for record in users.values():
        if isinstance(record, dict) and 'plaintextPw' in record:
            record.pop('plaintextPw', None)
            changed = True
    return changed

def _purge_legacy_db_auth_fields():
    db_data = load_data()
    changed = False
    for key in ('customPasswords', 'customAdmins', 'disabledAccounts'):
        if key in db_data:
            db_data.pop(key, None)
            changed = True
    if changed:
        save_data(db_data)
        print('[Auth] ✅ Removed legacy auth fields from db.json')

def _load_auth():
    """Load auth data from auth.json"""
    if not os.path.exists(AUTH_FILE):
        return {'users': {}}
    with _auth_lock:
        with open(AUTH_FILE, 'r', encoding='utf-8') as f:
            auth = json.load(f)
    if _sanitize_auth_payload(auth):
        _save_auth(auth)
    return auth

def _save_auth(data):
    """Save auth data to auth.json"""
    _ensure_data_dir()
    with _auth_lock:
        tmp = AUTH_FILE + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        os.replace(tmp, AUTH_FILE)


def _sync_auth_for_staff_lifecycle(collection, final_auth_diff, data, actor_username):
    """Auto-disable departed staff accounts and auto-enable restored staff accounts."""
    if not os.path.exists(AUTH_FILE) or collection not in ('departedStaff', 'staff'):
        return

    def _extract_ids(records):
        ids = set()
        for r in (records or []):
            if isinstance(r, dict) and _is_pos_int(r.get('id')):
                ids.add(int(r['id']))
        return ids

    active_staff_ids = _extract_ids(data.get('staff'))
    departed_ids = _extract_ids(data.get('departedStaff'))
    added_ids = _extract_ids(final_auth_diff.get('added'))
    removed_ids = _extract_ids(final_auth_diff.get('removed'))

    if collection == 'departedStaff':
        ids_to_disable = {sid for sid in (added_ids | removed_ids) if sid not in active_staff_ids}
        ids_to_enable = {sid for sid in removed_ids if sid in active_staff_ids}
        only_if_departed_reason = False
    else:
        ids_to_disable = {sid for sid in removed_ids if sid in departed_ids}
        ids_to_enable = {sid for sid in added_ids if sid not in departed_ids}
        only_if_departed_reason = True

    if not ids_to_disable and not ids_to_enable:
        return

    audit_events = []
    with _auth_lock:
        auth = _load_auth()
        users = auth.get('users')
        if not isinstance(users, dict):
            return
        changed = False
        for uname, u in users.items():
            if uname in ('vkan', 'guest') or not isinstance(u, dict):
                continue
            if not _is_pos_int(u.get('staffId')):
                continue
            sid = int(u['staffId'])
            if sid in ids_to_disable:
                if not u.get('disabled') or u.get('activeFrom'):
                    u['disabled'] = True
                    u['disabledReason'] = 'departed'
                    u.pop('activeFrom', None)
                    new_epoch = int(u.get('sessionEpoch', 1) or 1) + 1
                    u['sessionEpoch'] = new_epoch
                    changed = True
                    audit_events.append((
                        'auth.auto_disable_departed',
                        {'target': uname, 'staffId': sid, 'sessionEpoch': new_epoch, 'collection': collection},
                    ))
            elif sid in ids_to_enable:
                if u.get('disabled') and (not only_if_departed_reason or u.get('disabledReason') == 'departed'):
                    u['disabled'] = False
                    u.pop('disabledReason', None)
                    u.pop('activeFrom', None)
                    changed = True
                    audit_events.append((
                        'auth.auto_enable_restored',
                        {'target': uname, 'staffId': sid, 'collection': collection},
                    ))
        if changed:
            _save_auth(auth)

    for ev, detail in audit_events:
        audit_log(actor_username, ev, detail)

def _hash_password(password):
    """Hash a password with bcrypt"""
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')

def _check_password(password, hashed):
    """Check a password against its bcrypt hash"""
    return bcrypt.checkpw(password.encode('utf-8'), hashed.encode('utf-8'))

def _create_jwt(username, user_data):
    """Create a JWT token for a user"""
    payload = {
        'sub': username,
        'name': user_data.get('name', ''),
        'title': user_data.get('title', ''),
        'role': user_data.get('role', ''),
        'isAdmin': user_data.get('isAdmin', False),
        'isSuperAdmin': user_data.get('isSuperAdmin', False),
        'staffId': user_data.get('staffId', 0),
        'sessionEpoch': int(user_data.get('sessionEpoch', 1) or 1),
        'mustChangePassword': bool(user_data.get('mustChangePassword', False)),
        'exp': datetime.utcnow() + timedelta(hours=JWT_EXPIRY_HOURS),
        'iat': datetime.utcnow()
    }
    return pyjwt.encode(payload, JWT_SECRET, algorithm='HS256')

def _verify_jwt(token):
    """Verify and decode a JWT token"""
    try:
        return pyjwt.decode(token, JWT_SECRET, algorithms=['HS256'])
    except pyjwt.ExpiredSignatureError:
        return None
    except pyjwt.InvalidTokenError:
        return None

def _init_auth_from_db():
    """Initialize auth.json from existing client-side accounts (one-time migration)"""
    auth = _load_auth()
    if auth.get('users') and len(auth['users']) > 0:
        return  # Already initialized

    # Read custom passwords from db.json
    db_data = load_data()
    custom_pw = db_data.get('customPasswords', {})
    custom_admins = db_data.get('customAdmins', {})
    disabled = db_data.get('disabledAccounts', [])

    # Read staff to generate default accounts
    staff = db_data.get('staff', [])
    users = {}

    for s in staff:
        # Generate username same way as client-side Auth.generateUsername
        name = s.get('name', '')
        parts = name.split()
        if len(parts) >= 2:
            username = ''.join(p[0].lower() for p in parts[:-1]) + parts[-1].lower()
            # Remove Vietnamese diacritics
            import unicodedata
            username = ''.join(
                c for c in unicodedata.normalize('NFD', username)
                if unicodedata.category(c) != 'Mn'
            )
            username = username.replace('đ', 'd').replace('Đ', 'D')
        else:
            username = name.lower()

        # Default password = first letter of each word (lowercase, no diacritics) + last word
        default_pw = username  # Simple: same as username for default
        # Use custom password if set
        password = custom_pw.get(username, default_pw)

        is_admin = s.get('role', '').find('Trưởng khoa') >= 0 or \
                   s.get('role', '').find('Phó trưởng khoa') >= 0 or \
                   s.get('role', '') == 'Điều dưỡng trưởng'

        # Apply custom admin status
        if username in custom_admins:
            is_admin = custom_admins[username]

        users[username] = {
            'passwordHash': _hash_password(password),
            'name': s.get('name', ''),
            'role': s.get('role', ''),
            'title': s.get('title', ''),
            'staffId': s.get('id', 0),
            'isAdmin': is_admin,
            'isSuperAdmin': username == 'vkan',
            'disabled': s.get('id', 0) in disabled,
            'color': s.get('color', '#6366f1')
        }

    # Guest account — disabled by default for security
    users['guest'] = {
        'passwordHash': _hash_password(os.urandom(32).hex()),  # Random unguessable password
        'name': 'Khách',
        'role': 'Khách tham quan',
        'title': '',
        'staffId': 0,
        'isAdmin': False,
        'isSuperAdmin': False,
        'disabled': True,  # DISABLED by default
        'color': '#94a3b8'
    }

    auth['users'] = users
    auth['_initialized'] = datetime.now().isoformat()
    _save_auth(auth)
    print(f'[Auth] ✅ Initialized {len(users)} accounts from db.json')

# ────────────────────────────── Auth API ──────────────────────────────
@app.route('/api/auth/login', methods=['POST'])
def auth_login():
    """Authenticate user, return JWT token"""
    body = request.get_json(force=True)
    username = body.get('username', '').strip().lower()
    password = body.get('password', '')
    client_ip = _request_ip()

    attempt_state = _get_login_attempt_state(username, client_ip)
    if attempt_state['locked']:
        audit_log(username, 'auth.login.blocked', {
            'ip': client_ip,
            'retryAfter': attempt_state['retryAfter']
        })
        response = jsonify({
            'error': f'Đăng nhập tạm bị khóa do nhập sai quá nhiều lần. Vui lòng thử lại sau {LOGIN_LOCKOUT_MINUTES} phút.',
            'retryAfter': attempt_state['retryAfter']
        })
        response.headers['Retry-After'] = str(attempt_state['retryAfter'])
        return response, 429

    auth = _load_auth()
    user = auth.get('users', {}).get(username)

    if not user:
        status = _record_login_failure(username, client_ip)
        audit_log(username, 'auth.login.fail', {
            'reason': 'not_found',
            'ip': client_ip,
            'remaining': status['remaining']
        })
        if status['locked']:
            response = jsonify({
                'error': f'Đăng nhập tạm bị khóa do nhập sai quá nhiều lần. Vui lòng thử lại sau {LOGIN_LOCKOUT_MINUTES} phút.',
                'retryAfter': status['retryAfter']
            })
            response.headers['Retry-After'] = str(status['retryAfter'])
            return response, 429
        return jsonify({'error': 'Tài khoản hoặc mật khẩu không đúng'}), 401

    # Check activeUntil expiry
    active_until = user.get('activeUntil')
    if active_until:
        from datetime import datetime
        try:
            if datetime.now() >= datetime.fromisoformat(active_until):
                user['disabled'] = True
                user.pop('activeUntil', None)
                _save_auth(auth)
                audit_log(username, 'auth.login.fail', {'reason': 'account_expired', 'activeUntil': active_until})
                return jsonify({'error': 'Tài khoản đã hết hạn sử dụng vào 08:00 03/08/2026.'}), 403
        except ValueError:
            pass

    if user.get('disabled'):
        # Auto-activate if activeFrom date/time (VN +07:00) has passed
        active_from = user.get('activeFrom')
        if active_from:
            try:
                target_dt, activation_label = _parse_active_from(active_from)
                if _now_vn() >= target_dt:
                    user['disabled'] = False
                    user.pop('activeFrom', None)
                    _save_auth(auth)
                    # Allow login to continue
                else:
                    audit_log(username, 'auth.login.fail', {'reason': 'not_yet_active', 'activeFrom': active_from})
                    return jsonify({'error': f'Tài khoản chưa được kích hoạt. Có hiệu lực từ {activation_label}.'}), 403
            except ValueError:
                audit_log(username, 'auth.login.fail', {'reason': 'disabled'})
                return jsonify({'error': 'Tài khoản đã bị vô hiệu hoá. Liên hệ quản trị viên.'}), 403
        else:
            audit_log(username, 'auth.login.fail', {'reason': 'disabled'})
            return jsonify({'error': 'Tài khoản đã bị vô hiệu hoá. Liên hệ quản trị viên.'}), 403

    if not _check_password(password, user['passwordHash']):
        status = _record_login_failure(username, client_ip)
        audit_log(username, 'auth.login.fail', {
            'reason': 'wrong_password',
            'ip': client_ip,
            'remaining': status['remaining']
        })
        if status['locked']:
            response = jsonify({
                'error': f'Đăng nhập tạm bị khóa do nhập sai quá nhiều lần. Vui lòng thử lại sau {LOGIN_LOCKOUT_MINUTES} phút.',
                'retryAfter': status['retryAfter']
        })
            response.headers['Retry-After'] = str(status['retryAfter'])
            return response, 429
        return jsonify({'error': 'Tài khoản hoặc mật khẩu không đúng'}), 401

    _clear_login_failures(username, client_ip)
    is_default_pw = (password == username) or _check_password(username, user['passwordHash'])
    must_change = bool(user.get('mustChangePassword', False)) or bool(is_default_pw)
    session_epoch = int(user.get('sessionEpoch', 1) or 1)
    if (must_change and user.get('mustChangePassword') is not True) or ('sessionEpoch' not in user):
        user['mustChangePassword'] = must_change
        user['sessionEpoch'] = session_epoch
        _save_auth(auth)

    token = _create_jwt(username, user)
    audit_log(username, 'auth.login.success', {'mustChangePassword': must_change, 'sessionEpoch': session_epoch})
    robot_perms = resolve_robot_permissions({'username': username, **user}, load_data())

    return jsonify({
        'token': token,
        'mustChangePassword': must_change,
        'sessionEpoch': session_epoch,
        'user': {
            'username': username,
            'name': user['name'],
            'role': user['role'],
            'title': user.get('title', ''),
            'staffId': user['staffId'],
            'isAdmin': user['isAdmin'],
            'isSuperAdmin': user.get('isSuperAdmin', False),
            'isRobotCoordinator': bool(robot_perms.get('canManageRobot')),
            'canEditRobotSchedule': bool(robot_perms.get('canEditSchedule')),
            'canManageShcm': _is_shcm_manager(user),
            'canVerifyColumns': _can_verify_columns(user),
            'notifPilot': is_notif_pilot_staff(user['staffId']),
            'color': user.get('color', '#6366f1'),
            'mustChangePassword': must_change,
            'sessionEpoch': session_epoch,
        }
    })

@app.route('/api/auth/logout', methods=['POST'])
def auth_logout():
    """Acknowledge logout and record audit entry if valid token provided."""
    payload = _get_current_user()
    if payload and payload.get('sub'):
        audit_log(payload['sub'], 'auth.logout')
    return jsonify({'ok': True})

@app.route('/api/auth/me', methods=['GET'])
def auth_me():
    """Return current user info — validates JWT + checks user is active server-side"""
    payload = _get_current_user()
    if getattr(request, '_auth_store_error', False):
        return _auth_store_503_response()
    if getattr(request, '_session_revoked', False):
        return _session_revoked_401_response()
    if not payload:
        return jsonify({'error': 'Token expired, invalid, or account disabled'}), 401

    robot_perms = resolve_robot_permissions(payload, load_data())
    return jsonify({
        'username': payload['sub'],
        'name': payload.get('name', ''),
        'title': payload.get('title', ''),
        'role': payload.get('role', ''),
        'isAdmin': payload.get('isAdmin', False),
        'isSuperAdmin': payload.get('isSuperAdmin', False),
        'isRobotCoordinator': bool(robot_perms.get('canManageRobot')),
        'canEditRobotSchedule': bool(robot_perms.get('canEditSchedule')),
        'canManageShcm': _is_shcm_manager(payload),
        'canVerifyColumns': _can_verify_columns(payload),
        'notifPilot': is_notif_pilot_staff(payload.get('staffId', 0)),
        'staffId': payload.get('staffId', 0),
        'color': payload.get('color', '#6366f1'),
        'sessionEpoch': payload.get('sessionEpoch', 1),
        'mustChangePassword': bool(payload.get('mustChangePassword', False)),
    })

@app.route('/api/auth/local-session', methods=['POST'])
def auth_local_session():
    """Issue a local preview SuperAdmin session ONLY for direct loopback requests (never via reverse proxy)."""
    if os.environ.get('PTDTT_DISABLE_LOCAL_AUTOLOGIN') == '1':
        return jsonify({'error': 'Local auto-login disabled'}), 403
    if request.headers.get('X-Forwarded-For') or request.headers.get('X-Real-IP'):
        return jsonify({'error': 'Forbidden outside direct loopback'}), 403
    host_only = (request.host or '').split(':')[0].lower()
    if request.remote_addr not in ('127.0.0.1', '::1') or host_only not in ('localhost', '127.0.0.1'):
        return jsonify({'error': 'Forbidden outside loopback'}), 403

    auth = _load_auth()
    username = 'vkan'
    user = auth.get('users', {}).get(username)
    if not user:
        return jsonify({'error': 'Local admin account not found'}), 404

    token = _create_jwt(username, user)
    return jsonify({
        'token': token,
        'mustChangePassword': bool(user.get('mustChangePassword', False)),
        'sessionEpoch': int(user.get('sessionEpoch', 1) or 1),
        'user': {
            'username': username,
            'name': user.get('name', 'Vũ Khương An'),
            'role': user.get('role', 'Phó trưởng khoa'),
            'title': user.get('title', 'BSCKII.'),
            'staffId': user.get('staffId', 2),
            'isAdmin': user.get('isAdmin', True),
            'isSuperAdmin': user.get('isSuperAdmin', True),
            'canManageShcm': _is_shcm_manager(user),
            'canVerifyColumns': _can_verify_columns(user),
            'notifPilot': is_notif_pilot_staff(user.get('staffId', 2)),
            'color': user.get('color', '#8b5cf6'),
            'mustChangePassword': bool(user.get('mustChangePassword', False)),
            'sessionEpoch': int(user.get('sessionEpoch', 1) or 1),
        }
    })

@app.route('/api/auth/password', methods=['PUT'])
def auth_change_password():
    """Change own password, clear mustChangePassword, increment sessionEpoch to revoke sessions on other devices."""
    payload = _get_current_user()
    if getattr(request, '_auth_store_error', False):
        return _auth_store_503_response()
    if getattr(request, '_session_revoked', False):
        return _session_revoked_401_response()
    if not payload:
        return jsonify({'error': 'Not authenticated or token expired'}), 401

    body = request.get_json(force=True)
    old_pw = body.get('oldPassword', '')
    new_pw = body.get('newPassword', '')

    password_error = _validate_password_policy(new_pw, payload['sub'])
    if password_error:
        return jsonify({'error': password_error, 'code': 'WEAK_PASSWORD', 'errorCode': 'WEAK_PASSWORD'}), 400

    with _auth_lock:
        auth = _load_auth()
        user = auth['users'].get(payload['sub'])
        if not user:
            return jsonify({'error': 'User not found'}), 404

        if not _check_password(old_pw, user['passwordHash']):
            return jsonify({'error': 'Mật khẩu hiện tại không đúng', 'code': 'WRONG_OLD_PASSWORD', 'errorCode': 'WRONG_OLD_PASSWORD'}), 401

        new_epoch = int(user.get('sessionEpoch', 1) or 1) + 1
        user['passwordHash'] = _hash_password(new_pw)
        user['mustChangePassword'] = False
        user['sessionEpoch'] = new_epoch
        user['passwordChangedAt'] = datetime.now(VN_TZ).isoformat()
        user.pop('plaintextPw', None)  # Never store plaintext
        _save_auth(auth)

    fresh_token = _create_jwt(payload['sub'], user)
    audit_log(payload['sub'], 'auth.password.change', {'sessionEpoch': new_epoch})
    return jsonify({
        'ok': True,
        'token': fresh_token,
        'mustChangePassword': False,
        'sessionEpoch': new_epoch,
        'user': {
            'username': payload['sub'],
            'name': user.get('name', ''),
            'role': user.get('role', ''),
            'title': user.get('title', ''),
            'staffId': user.get('staffId', 0),
            'isAdmin': user.get('isAdmin', False),
            'isSuperAdmin': user.get('isSuperAdmin', False),
            'color': user.get('color', '#6366f1'),
            'mustChangePassword': False,
            'sessionEpoch': new_epoch,
        }
    })

@app.route('/api/auth/admin/password', methods=['PUT'])
def auth_admin_change_password():
    """Super admin changes/resets another user's password and revokes their active sessions via sessionEpoch."""
    payload = _get_current_user()
    if getattr(request, '_auth_store_error', False):
        return _auth_store_503_response()
    if getattr(request, '_session_revoked', False):
        return _session_revoked_401_response()
    if not payload or not payload.get('isSuperAdmin'):
        return jsonify({'error': 'Unauthorized'}), 403
    pw_guard = _must_change_password_guard(payload)
    if pw_guard is not None:
        return pw_guard

    body = request.get_json(force=True)
    target_user = str(body.get('username', '')).strip().lower()
    new_pw = body.get('newPassword', '')
    reset_to_default = bool(body.get('resetToDefault', False))

    if reset_to_default:
        new_pw = target_user
    else:
        password_error = _validate_password_policy(new_pw, target_user)
        if password_error:
            return jsonify({'error': password_error}), 400

    with _auth_lock:
        auth = _load_auth()
        user = auth['users'].get(target_user)
        if not user:
            return jsonify({'error': 'User not found'}), 404

        new_epoch = int(user.get('sessionEpoch', 1) or 1) + 1
        user['passwordHash'] = _hash_password(new_pw)
        user['sessionEpoch'] = new_epoch
        user['mustChangePassword'] = True if reset_to_default else bool(body.get('mustChangePassword', True))
        user.pop('plaintextPw', None)  # Never store plaintext
        _save_auth(auth)

    audit_log(payload['sub'], 'auth.admin.password.reset', {
        'target': target_user,
        'sessionEpoch': new_epoch,
        'mustChangePassword': user['mustChangePassword'],
    })
    return jsonify({'ok': True, 'sessionEpoch': new_epoch, 'mustChangePassword': user['mustChangePassword']})

@app.route('/api/auth/admin/toggle', methods=['PUT'])
def auth_admin_toggle():
    """Super admin toggles admin status"""
    auth_header = request.headers.get('Authorization', '')
    if not auth_header.startswith('Bearer '):
        return jsonify({'error': 'Not authenticated'}), 401

    payload = _verify_jwt(auth_header[7:])
    if not payload or not payload.get('isSuperAdmin'):
        return jsonify({'error': 'Unauthorized'}), 403

    body = request.get_json(force=True)
    target_user = body.get('username', '')

    auth = _load_auth()
    user = auth['users'].get(target_user)
    if not user or target_user == 'vkan':
        return jsonify({'error': 'Cannot modify this user'}), 400

    user['isAdmin'] = not user.get('isAdmin', False)
    _save_auth(auth)
    audit_log(payload['sub'], 'auth.admin.toggle', {'target': target_user, 'isAdmin': user['isAdmin']})
    return jsonify({'ok': True, 'isAdmin': user['isAdmin']})

@app.route('/api/auth/admin/disable', methods=['PUT'])
def auth_admin_disable():
    """Super admin disables/enables account"""
    auth_header = request.headers.get('Authorization', '')
    if not auth_header.startswith('Bearer '):
        return jsonify({'error': 'Not authenticated'}), 401

    payload = _verify_jwt(auth_header[7:])
    if not payload or not payload.get('isSuperAdmin'):
        return jsonify({'error': 'Unauthorized'}), 403

    body = request.get_json(force=True)
    target_user = body.get('username', '')
    disabled = bool(body.get('disabled', True))

    with _auth_lock:
        auth = _load_auth()
        user = auth['users'].get(target_user)
        if not user or target_user == 'vkan':
            return jsonify({'error': 'Cannot modify this user'}), 400

        if disabled:
            user['disabled'] = True
            user['disabledReason'] = 'manual'
            user.pop('activeFrom', None)
            new_epoch = int(user.get('sessionEpoch', 1) or 1) + 1
            user['sessionEpoch'] = new_epoch
        else:
            user['disabled'] = False
            user.pop('disabledReason', None)
            user.pop('activeFrom', None)
            new_epoch = int(user.get('sessionEpoch', 1) or 1)
        _save_auth(auth)

    audit_log(payload['sub'], 'auth.admin.disable', {'target': target_user, 'disabled': disabled, 'sessionEpoch': new_epoch})
    return jsonify({'ok': True, 'disabled': disabled, 'sessionEpoch': new_epoch})

@app.route('/api/auth/accounts', methods=['GET'])
def auth_list_accounts():
    """Super admin: list all accounts (no password hashes)"""
    auth_header = request.headers.get('Authorization', '')
    if not auth_header.startswith('Bearer '):
        return jsonify({'error': 'Not authenticated'}), 401

    payload = _verify_jwt(auth_header[7:])
    if not payload or not payload.get('isSuperAdmin'):
        return jsonify({'error': 'Unauthorized'}), 403

    auth = _load_auth()
    accounts = []
    for username, u in auth.get('users', {}).items():
        accounts.append({
            'username': username,
            'name': u.get('name', ''),
            'role': u.get('role', ''),
            'staffId': u.get('staffId', 0),
            'isAdmin': u.get('isAdmin', False),
            'isSuperAdmin': u.get('isSuperAdmin', False),
            'disabled': u.get('disabled', False),
            'color': u.get('color', '#6366f1')
            # plaintextPw removed — never expose passwords via API
        })
    return jsonify({'accounts': accounts})

# ────────────────────────────── EMR Proxy ──────────────────────────────
cookie_jar = CookieJar()
ssl_ctx = ssl.create_default_context()
ssl_ctx.check_hostname = False
ssl_ctx.verify_mode = ssl.CERT_NONE

opener = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(cookie_jar),
    urllib.request.HTTPSHandler(context=ssl_ctx)
)
_emr_logged_in = False

# ── Cache ──
_emr_cache = None          # parsed JSON data
_emr_cache_time = None     # datetime of last successful fetch
_emr_cache_lock = threading.Lock()
EMR_CACHE_TTL = 120        # seconds (2 minutes)
_emr_consecutive_failures = 0
_emr_last_error = None
_emr_current_retry_sec = EMR_CACHE_TTL
_emr_next_retry_at = None

def _compute_emr_backoff_sec(failures: int) -> int:
    """Exponential backoff for unreachable EMR: 120 -> 240 -> 480 -> 960 -> 1800s."""
    f = max(1, int(failures or 1))
    return min(EMR_BACKOFF_MAX_SEC, EMR_CACHE_TTL * (2 ** min(f - 1, 4)))

def _record_emr_result(ok: bool, error_msg: str = None) -> int:
    """Update EMR backoff state under lock and return next sleep interval (seconds)."""
    global _emr_consecutive_failures, _emr_last_error, _emr_current_retry_sec, _emr_next_retry_at
    with _emr_cache_lock:
        if ok:
            _emr_consecutive_failures = 0
            _emr_last_error = None
            _emr_current_retry_sec = EMR_CACHE_TTL
            _emr_next_retry_at = None
            return EMR_CACHE_TTL
        _emr_consecutive_failures += 1
        _emr_last_error = (error_msg or 'EMR unavailable')[:240]
        delay = _compute_emr_backoff_sec(_emr_consecutive_failures)
        _emr_current_retry_sec = delay
        _emr_next_retry_at = datetime.now() + timedelta(seconds=delay)
        return delay

def emr_login():
    global _emr_logged_in
    if not _has_emr_credentials():
        _emr_logged_in = False
        print('[EMR] ⚠️ Skipping login: EMR_USER/EMR_PASS not configured')
        return False
    now = datetime.now().strftime('%H:%M:%S')
    print(f'[{now}] 🔑 EMR login as {EMR_USER}...')
    try:
        req = urllib.request.Request(EMR_LOGIN_URL, headers={
            'User-Agent': 'Mozilla/5.0',
            'Accept': 'text/html',
        })
        resp = opener.open(req, timeout=8)
        html = resp.read().decode('utf-8', errors='replace')

        token_match = re.search(
            r'name="__RequestVerificationToken"\s+value="([^"]+)"', html
        ) or re.search(
            r'value="([^"]+)"\s+name="__RequestVerificationToken"', html
        )
        token = token_match.group(1) if token_match else ''

        post_data = urlencode({
            'MaNguoiDung': EMR_USER,
            'MatMa': EMR_PASS,
            'deviceId': str(uuid.uuid4()),
            'deviceName': 'PTDTT-Server',
            '__RequestVerificationToken': token,
        }).encode('utf-8')

        login_req = urllib.request.Request(EMR_LOGIN_POST_URL, data=post_data, headers={
            'User-Agent': 'Mozilla/5.0',
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            'Referer': EMR_LOGIN_URL,
        })
        opener.open(login_req, timeout=8)
        _emr_logged_in = True
        print(f'[{now}] ✅ EMR login OK')
        return True
    except Exception as e:
        print(f'[{now}] ❌ EMR login fail: {e}')
        _emr_logged_in = False
        return False

def _parse_emr_html(html):
    """Parse EMR HTML table → list of patient dicts (server-side)"""
    patients = []
    # Find all <tr> inside <tbody>
    tbody_match = re.search(r'<tbody[^>]*>(.*?)</tbody>', html, re.DOTALL | re.IGNORECASE)
    if not tbody_match:
        return patients
    tbody = tbody_match.group(1)
    rows = re.findall(r'<tr[^>]*>(.*?)</tr>', tbody, re.DOTALL | re.IGNORECASE)
    for row in rows:
        cells = re.findall(r'<td[^>]*>(.*?)</td>', row, re.DOTALL | re.IGNORECASE)
        if len(cells) < 4:
            continue
        stt = re.sub(r'<[^>]*>', '', cells[0]).strip()
        ma_ho_ten = cells[1]
        ngay_vao = re.sub(r'<[^>]*>', '', cells[2]).strip()
        phong = re.sub(r'<[^>]*>', '', cells[3]).strip()
        # Parse "26014824<br>Lê Mạnh Tuấn"
        parts = re.split(r'<br\s*/?>',  ma_ho_ten, flags=re.IGNORECASE)
        ma_nhap_vien = html_mod.unescape(re.sub(r'<[^>]*>', '', parts[0]).strip()) if parts else ''
        ho_ten = html_mod.unescape(re.sub(r'<[^>]*>', '', parts[1]).strip()) if len(parts) > 1 else ''
        ngay_vao_clean = html_mod.unescape(ngay_vao)
        phong_clean = html_mod.unescape(phong)
        patients.append({
            'stt': int(stt) if stt.isdigit() else 0,
            'maNhapVien': ma_nhap_vien,
            'hoTen': ho_ten,
            'ngayVao': ngay_vao_clean,
            'phong': phong_clean
        })
    return patients

def _build_emr_json(patients):
    """Build structured JSON from patient list"""
    dept = [p for p in patients if 'CC' not in p['phong'].upper()]
    cc = [p for p in patients if 'CC' in p['phong'].upper()]
    by_room = {}
    for p in dept:
        by_room.setdefault(p['phong'], []).append(p)
    return {
        'all': patients,
        'department': dept,
        'cc': cc,
        'byRoom': by_room,
        'totalAll': len(patients),
        'totalDept': len(dept),
        'totalCC': len(cc),
        'fetchTime': datetime.now().isoformat()
    }

def _fetch_emr_html():
    """Raw fetch from EMR, with auto-login retry"""
    global _emr_logged_in
    try:
        req = urllib.request.Request(EMR_DATA_URL, headers={
            'User-Agent': 'Mozilla/5.0',
            'Accept': 'text/html',
        })
        resp = opener.open(req, timeout=8)
        html = resp.read().decode(resp.headers.get_content_charset() or 'utf-8', errors='replace')

        has_data = '<tbody>' in html and '<tr>' in html
        is_login = ('đăng nhập' in html.lower() or 'MaNguoiDung' in html) and not has_data

        if is_login:
            if emr_login():
                req2 = urllib.request.Request(EMR_DATA_URL, headers={
                    'User-Agent': 'Mozilla/5.0',
                    'Accept': 'text/html',
                })
                resp2 = opener.open(req2, timeout=8)
                html = resp2.read().decode(resp2.headers.get_content_charset() or 'utf-8', errors='replace')
                if '<tbody>' not in html:
                    return None, 'Login OK but no data'
            else:
                return None, 'Login failed'
        return html, None
    except Exception as e:
        return None, str(e)

def fetch_emr_data(force=False):
    """Fetch + parse + cache. Returns (json_data, error)"""
    global _emr_cache, _emr_cache_time
    # Return cache if fresh
    if not force and _emr_cache and _emr_cache_time:
        age = (datetime.now() - _emr_cache_time).total_seconds()
        if age < EMR_CACHE_TTL:
            return _emr_cache, None
    # Fetch fresh
    html, error = _fetch_emr_html()
    if error:
        # Return stale cache if available
        if _emr_cache:
            now = datetime.now().strftime('%H:%M:%S')
            print(f'[{now}] ⚠️ EMR fetch error ({error}), returning stale cache')
            return _emr_cache, None
        return None, error
    patients = _parse_emr_html(html)
    data = _build_emr_json(patients)
    with _emr_cache_lock:
        _emr_cache = data
        _emr_cache_time = datetime.now()
    now = datetime.now().strftime('%H:%M:%S')
    print(f'[{now}] ✅ EMR cache updated: {data["totalDept"]} dept, {data["totalCC"]} CC')
    return data, None

def _emr_background_refresh():
    """Background thread: refresh cache every 2 min, keep-alive every 20 min, with exponential backoff."""
    import time
    login_counter = 0
    if not _has_emr_credentials():
        print('[EMR-BG] ⚠️ Stopped: missing EMR_USER/EMR_PASS')
        return
    try:
        ok_init = emr_login()
    except Exception as e:
        ok_init = False
        print(f'[EMR-BG] Initial login error: {e}')
    if not ok_init:
        delay = _record_emr_result(False, 'Initial login failed')
        time.sleep(delay)
    while True:
        try:
            login_counter += 1
            if login_counter >= 10:
                try:
                    emr_login()
                except Exception as e:
                    print(f'[EMR-BG] Keep-alive login error: {e}')
                login_counter = 0
            _, err = fetch_emr_data(force=True)
            if err:
                delay = _record_emr_result(False, err)
                if _emr_consecutive_failures == 1 or _emr_consecutive_failures % 6 == 0:
                    now = datetime.now().strftime('%H:%M:%S')
                    print(f'[{now}] ⚠️ EMR unreachable (failures={_emr_consecutive_failures}, next={delay}s): {err}')
                time.sleep(delay)
            else:
                delay = _record_emr_result(True)
                time.sleep(delay)
        except Exception as e:
            delay = _record_emr_result(False, str(e))
            if _emr_consecutive_failures == 1 or _emr_consecutive_failures % 6 == 0:
                now = datetime.now().strftime('%H:%M:%S')
                print(f'[{now}] ❌ EMR background refresh error (next={delay}s): {e}')
            time.sleep(delay)

@app.route('/api/emr')
@require_auth
def emr_proxy():
    """Non-blocking O(1): strictly read in-memory cache; never block Gunicorn worker threads."""
    with _emr_cache_lock:
        cached = _emr_cache
        retry_sec = _emr_current_retry_sec
    if cached is not None:
        return jsonify(cached), 200
    resp = jsonify({
        'available': False,
        'cached': False,
        'enabled': bool(EMR_PROXY_ENABLED and _has_emr_credentials()),
        'retryAfterSec': retry_sec,
        'message': 'EMR hiện chưa kết nối từ máy chủ ngoài mạng bệnh viện',
    })
    resp.headers['X-EMR-Status'] = 'unavailable'
    return resp, 200

@app.route('/api/emr-status')
@require_admin
def emr_status():
    with _emr_cache_lock:
        cache_time = _emr_cache_time
        cached = _emr_cache is not None
        failures = _emr_consecutive_failures
        retry_sec = _emr_current_retry_sec
        last_err = _emr_last_error
    cache_age = int((datetime.now() - cache_time).total_seconds()) if cache_time else None
    return jsonify({
        'enabled': bool(EMR_PROXY_ENABLED),
        'credentialsConfigured': _has_emr_credentials(),
        'loggedIn': _emr_logged_in,
        'cacheAge': cache_age,
        'cached': cached,
        'consecutiveFailures': failures,
        'retryAfterSec': retry_sec,
        'lastError': last_err,
    })

# ────────────────────────────── SHCM File API ──────────────────────────────
SHCM_DIR = os.path.join(DATA_DIR, 'shcm-files')

def _ensure_shcm_dir():
    os.makedirs(SHCM_DIR, exist_ok=True)

def _format_size(size_bytes):
    if size_bytes < 1024:
        return f"{size_bytes} B"
    elif size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    else:
        return f"{size_bytes / (1024 * 1024):.1f} MB"

def _resolve_safe_shcm_path(filename):
    """Validate and resolve SHCM PDF path safely (no traversal, no symlinks, .pdf only)."""
    _ensure_shcm_dir()
    if not filename or not isinstance(filename, str):
        return None
    if '\x00' in filename or '/' in filename or '\\' in filename:
        return None
    if os.path.basename(filename) != filename:
        return None
    if filename.startswith('.'):
        return None
    if not filename.lower().endswith('.pdf'):
        return None
    candidate = os.path.join(SHCM_DIR, filename)
    if os.path.islink(candidate):
        return None
    base_real = os.path.realpath(SHCM_DIR)
    target_real = os.path.realpath(candidate)
    if os.path.dirname(target_real) != base_real:
        return None
    try:
        if os.path.commonpath([base_real, target_real]) != base_real:
            return None
    except ValueError:
        return None
    if not os.path.isfile(target_real):
        return None
    return target_real

@app.route('/api/shcm/files', methods=['GET'])
@require_auth
def shcm_list_files():
    _ensure_shcm_dir()
    files = []
    for f in sorted(os.listdir(SHCM_DIR)):
        target_real = _resolve_safe_shcm_path(f)
        if target_real:
            stat = os.stat(target_real)
            files.append({
                'name': f,
                'size': _format_size(stat.st_size),
                'sizeBytes': stat.st_size,
                'uploaded': datetime.fromtimestamp(stat.st_mtime).strftime('%d/%m/%Y %H:%M')
            })
    return jsonify({'files': files})

@app.route('/api/shcm/upload', methods=['POST'])
@require_auth
def shcm_upload():
    user = request._user
    audit_log(user.get('sub', '?'), 'shcm_upload_blocked', {
        'message': 'web upload disabled'
    })
    return jsonify({
        'error': 'Upload PDF SHCM từ web đã bị vô hiệu hóa'
    }), 410

@app.route('/api/shcm/download/<path:filename>', methods=['GET'])
@require_auth
def shcm_download(filename):
    target_real = _resolve_safe_shcm_path(filename)
    if not target_real:
        return jsonify({'error': 'File not found'}), 404
    base_real = os.path.realpath(SHCM_DIR)
    safe_name = os.path.basename(target_real)
    return send_from_directory(base_real, safe_name, as_attachment=True)

@app.route('/api/shcm/delete/<path:filename>', methods=['DELETE'])
@require_auth
def shcm_delete(filename):
    user = request._user
    if not _can_edit_shcm(user):
        return jsonify({'error': 'Chỉ Quản trị viên hoặc Bác sĩ mới có quyền xóa tài liệu SHCM'}), 403
    target_real = _resolve_safe_shcm_path(filename)
    if not target_real:
        return jsonify({'error': 'File not found'}), 404
    os.remove(target_real)
    audit_log(user.get('sub', '?'), 'shcm_delete', {'file': os.path.basename(target_real)})
    return jsonify({'success': True})

def _normalize_legacy_db_ids():
    """Normalize historical duplicate/zero IDs in db.json so strict schema validation passes."""
    if not os.path.exists(DATA_FILE):
        return
    with _data_lock:
        db_data = load_data()
        changed = False
        if 'nextId' in db_data:
            db_data.pop('nextId', None)
            changed = True
        next_ids = db_data.get('nextIds')
        if not isinstance(next_ids, dict):
            next_ids = {}
            db_data['nextIds'] = next_ids
            changed = True

        for col in WRITE_COLLECTIONS:
            if col in ('nextIds', 'reports16h', 'reports7h', 'staffStatuses'):
                continue
            items = db_data.get(col)
            if not isinstance(items, list):
                continue
            max_id = max(
                [it.get('id') for it in items if isinstance(it, dict) and isinstance(it.get('id'), int) and not isinstance(it.get('id'), bool) and it.get('id') > 0] + [0]
            )
            seen_ids = set()
            for it in items:
                if not isinstance(it, dict):
                    continue
                rec_id = it.get('id')
                is_valid_int = isinstance(rec_id, int) and not isinstance(rec_id, bool) and rec_id > 0
                if not is_valid_int or rec_id in seen_ids:
                    max_id += 1
                    it['id'] = max_id
                    rec_id = max_id
                    changed = True
                seen_ids.add(rec_id)
            cur_next = next_ids.get(col, 1)
            if not isinstance(cur_next, int) or isinstance(cur_next, bool) or cur_next <= max_id:
                next_ids[col] = max_id + 1
                changed = True

        if changed:
            save_data(db_data)
            print('[DB] ✅ Normalized legacy collection IDs and nextIds counters in db.json')


NCKH_DEFAULT_SEED_ITEMS = [
    {
        'id': 1,
        'category': 'topic_approved',
        'title': 'So sánh kết quả giữa thực hiện miệng nối trong và ngoài ổ bụng trong phẫu thuật nội soi điều trị ung thư đại tràng trái tại Bệnh viện Bình Dân',
        'level': 'cap_co_so',
        'year': 2026,
        'principalInvestigator': 'TS.BS. Nguyễn Phú Hữu',
        'collaborators': ['BS.CKII. Nguyễn Chí Nguyện', 'BS. Giao Hữu Trường Quy'],
        'decisionNumber': '417/QĐ-BVBD',
        'decisionDate': '2026-03-20',
        'councilDate': '2026-03-25',
        'status': 'accepted',
        'linkedRecordId': 3,
        'note': 'Đã nghiệm thu theo Quyết định số 1895/QĐ-BVBD ngày 23/09/2026',
    },
    {
        'id': 2,
        'category': 'topic_approved',
        'title': 'So sánh kết quả sớm phẫu thuật nội soi bảo tồn và không bảo tồn động mạch đại tràng trái trong điều trị ung thư trực tràng',
        'level': 'cap_co_so',
        'year': 2026,
        'principalInvestigator': 'BS.CKII. Nguyễn Phú Hữu',
        'collaborators': ['BS. Giao Hữu Trường Quy', 'BS. Nguyễn Hùng Phúc'],
        'decisionNumber': '2125/QĐ-BVBD',
        'decisionDate': '2025-12-12',
        'councilDate': '2025-12-17',
        'status': 'accepted',
        'linkedRecordId': 4,
        'note': 'Đề tài kế hoạch năm 2026; đã nghiệm thu theo Quyết định số 1896/QĐ-BVBD ngày 23/09/2026',
    },
    {
        'id': 3,
        'category': 'topic_accepted',
        'title': 'So sánh kết quả giữa thực hiện miệng nối trong và ngoài ổ bụng trong phẫu thuật nội soi điều trị ung thư đại tràng trái tại Bệnh viện Bình Dân',
        'level': 'cap_co_so',
        'year': 2026,
        'principalInvestigator': 'TS.BS. Nguyễn Phú Hữu',
        'collaborators': ['BS.CKII. Nguyễn Chí Nguyện', 'BS. Giao Hữu Trường Quy'],
        'decisionNumber': '1895/QĐ-BVBD',
        'decisionDate': '2026-09-23',
        'councilDate': '2026-09-25',
        'rating': 'Đạt',
        'status': 'accepted',
        'linkedRecordId': 1,
        'sourceDecisionNumber': '417/QĐ-BVBD',
        'note': 'Xét duyệt đề cương theo Quyết định số 417/QĐ-BVBD ngày 20/03/2026',
    },
    {
        'id': 4,
        'category': 'topic_accepted',
        'title': 'So sánh kết quả sớm phẫu thuật nội soi bảo tồn và không bảo tồn động mạch đại tràng trái trong điều trị ung thư đại tràng sigma và trực tràng tại Bệnh viện Bình Dân',
        'level': 'cap_co_so',
        'year': 2026,
        'principalInvestigator': 'TS.BS. Nguyễn Phú Hữu',
        'collaborators': [
            'BS. Giao Hữu Trường Quy',
            'BS. Nguyễn Hùng Phúc',
            'BS.CKII. Nguyễn Chí Nguyện',
            'ĐD. Nguyễn Thị Ngọc Thùy',
            'ĐD. Trần Thanh Danh',
        ],
        'decisionNumber': '1896/QĐ-BVBD',
        'decisionDate': '2026-09-23',
        'councilDate': '2026-09-25',
        'rating': 'Đạt',
        'status': 'accepted',
        'linkedRecordId': 2,
        'sourceDecisionNumber': '2125/QĐ-BVBD',
        'note': 'Xét duyệt đề cương theo Quyết định số 2125/QĐ-BVBD ngày 12/12/2025',
    },
    {
        'id': 5,
        'category': 'initiative_approved',
        'title': 'Phiếu thông tin hướng dẫn chăm sóc hậu môn nhân tạo tại nhà',
        'year': 2026,
        'block': 'Khối Tổng quát',
        'department': 'Phẫu Thuật Đại Trực tràng',
        'submissionDate': '',
        'authors': [
            {'name': 'Nguyễn Thị Ngọc Thùy', 'contributionPercent': 20},
            {'name': 'Trần Thanh Danh', 'contributionPercent': 20},
            {'name': 'Bùi Thị Mộng Trinh', 'contributionPercent': 20},
            {'name': 'Nguyễn Thị Huyền', 'contributionPercent': 20},
            {'name': 'Huỳnh Kim Xuân Hằng', 'contributionPercent': 20},
        ],
        'status': 'recognized',
        'linkedRecordId': 7,
        'note': 'Đã được công nhận theo Quyết định số 1905/QĐ-BVBD ngày 25/09/2026',
    },
    {
        'id': 6,
        'category': 'initiative_approved',
        'title': 'Nâng cao hiệu quả, chất lượng chăm sóc hậu môn nhân tạo thông qua việc thành lập câu lạc bộ hậu môn nhân tạo hoạt động tại khoa',
        'year': 2026,
        'block': 'Khối Tổng quát',
        'department': 'Phẫu Thuật Đại Trực tràng',
        'submissionDate': '',
        'authors': [
            {'name': 'Phạm Thị Thanh Thảo', 'contributionPercent': 20},
            {'name': 'Phan Thị Thủy Tiên', 'contributionPercent': 20},
            {'name': 'Phan Thị Cẩm Tiên', 'contributionPercent': 20},
            {'name': 'Nguyễn Như Hiền', 'contributionPercent': 20},
            {'name': 'Lê Thị Thu Trang', 'contributionPercent': 20},
        ],
        'status': 'recognized',
        'linkedRecordId': 8,
        'note': 'Đã được công nhận theo Quyết định số 1905/QĐ-BVBD ngày 25/09/2026',
    },
    {
        'id': 7,
        'category': 'initiative_recognized',
        'title': 'Phiếu thông tin hướng dẫn chăm sóc hậu môn nhân tạo tại nhà',
        'year': 2026,
        'block': 'Khối Tổng quát',
        'department': 'Phẫu Thuật Đại Trực tràng',
        'decisionNumber': '1905/QĐ-BVBD',
        'decisionDate': '2026-09-25',
        'sttInDecision': 4,
        'authors': [
            {'name': 'Nguyễn Thị Ngọc Thùy', 'contributionPercent': 20},
            {'name': 'Trần Thanh Danh', 'contributionPercent': 20},
            {'name': 'Bùi Thị Mộng Trinh', 'contributionPercent': 20},
            {'name': 'Nguyễn Thị Huyền', 'contributionPercent': 20},
            {'name': 'Huỳnh Kim Xuân Hằng', 'contributionPercent': 20},
        ],
        'status': 'recognized',
        'linkedRecordId': 5,
        'note': 'Đính kèm Quyết định 1905/QĐ-BVBD ngày 25/09/2026 của Bệnh viện Bình Dân',
    },
    {
        'id': 8,
        'category': 'initiative_recognized',
        'title': 'Nâng cao hiệu quả, chất lượng chăm sóc hậu môn nhân tạo thông qua việc thành lập câu lạc bộ hậu môn nhân tạo hoạt động tại khoa',
        'year': 2026,
        'block': 'Khối Tổng quát',
        'department': 'Phẫu Thuật Đại Trực tràng',
        'decisionNumber': '1905/QĐ-BVBD',
        'decisionDate': '2026-09-25',
        'sttInDecision': 5,
        'authors': [
            {'name': 'Phạm Thị Thanh Thảo', 'contributionPercent': 20},
            {'name': 'Phan Thị Thủy Tiên', 'contributionPercent': 20},
            {'name': 'Phan Thị Cẩm Tiên', 'contributionPercent': 20},
            {'name': 'Nguyễn Như Hiền', 'contributionPercent': 20},
            {'name': 'Lê Thị Thu Trang', 'contributionPercent': 20},
        ],
        'status': 'recognized',
        'linkedRecordId': 6,
        'note': 'Đính kèm Quyết định 1905/QĐ-BVBD ngày 25/09/2026 của Bệnh viện Bình Dân',
    },
]


def _ensure_nckh_bootstrapped():
    """Idempotently seed initial NCKH & Sáng kiến 2026 records once when 'nckhItems' key is absent."""
    _ensure_data_dir()
    with _data_lock:
        try:
            with open(DATA_FILE, 'r', encoding='utf-8') as f:
                db_data = json.load(f)
        except Exception:
            return
        if not isinstance(db_data, dict):
            return
        if 'nckhItems' in db_data:
            # One-time idempotent migration for seed initiatives (id 5, 6): replace decisionDate-derived reviewDate with submissionDate
            items = db_data.get('nckhItems')
            migrated = False
            if isinstance(items, list):
                for it in items:
                    if (
                        isinstance(it, dict)
                        and it.get('id') in (5, 6)
                        and it.get('category') == 'initiative_approved'
                        and 'submissionDate' not in it
                        and it.get('reviewDate') == '2026-09-25'
                    ):
                        it['submissionDate'] = ''
                        it.pop('reviewDate', None)
                        migrated = True
            if migrated:
                revs = db_data.setdefault('_revisions', {})
                revs['nckhItems'] = int(revs.get('nckhItems', 1)) + 1
                db_data['_lastModified'] = datetime.now().isoformat()
                tmp = DATA_FILE + '.tmp'
                with open(tmp, 'w', encoding='utf-8') as f:
                    json.dump(db_data, f, ensure_ascii=False, separators=(',', ':'))
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp, DATA_FILE)
                print('[DB] ✅ Migrated seed nckhItems (id 5, 6) reviewDate -> submissionDate')
            return
        db_data['nckhItems'] = copy.deepcopy(NCKH_DEFAULT_SEED_ITEMS)
        next_ids = db_data.setdefault('nextIds', {})
        next_ids['nckhItems'] = max((it.get('id', 0) for it in NCKH_DEFAULT_SEED_ITEMS), default=0) + 1
        revs = db_data.setdefault('_revisions', {})
        revs.setdefault('nckhItems', 1)
        db_data['_lastModified'] = datetime.now().isoformat()
        tmp = DATA_FILE + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(db_data, f, ensure_ascii=False, separators=(',', ':'))
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, DATA_FILE)
        print(f'[DB] ✅ Bootstrapped nckhItems with {len(NCKH_DEFAULT_SEED_ITEMS)} initial 2026 records')


# ────────────────────────────── Init ──────────────────────────────
import sys as _sys
register_surgery_approval_routes(app, _sys.modules[__name__])
register_robot_schedule_routes(app, _sys.modules[__name__])
register_notification_routes(app, _sys.modules[__name__])

_ensure_data_dir()
_ensure_log_dir()
_cleanup_old_logs(90)
_normalize_legacy_db_ids()
_ensure_nckh_bootstrapped()
_init_auth_from_db()
_purge_legacy_db_auth_fields()
ensure_approval_bootstrapped(_sys.modules[__name__])
ensure_robot_bootstrapped(_sys.modules[__name__])
try:
    mirror_legacy_notifications_to_store(DATA_DIR, load_data(), enqueue_push=False)
    if os.environ.get('PTDTT_TESTING') != '1':
        recover_pending_pushes_on_startup(DATA_DIR)
except Exception as _exc_notif_boot:
    print(f'[Notif] ⚠️ Bootstrap/recovery warning: {_exc_notif_boot}')

# ── Start EMR background thread (works under both Gunicorn and direct run) ──
_emr_bg_started = False
def _start_emr_background():
    global _emr_bg_started
    if _emr_bg_started or os.environ.get('PTDTT_TESTING') == '1':
        return
    if not EMR_PROXY_ENABLED:
        print('[EMR] Background refresh disabled (EMR_PROXY_ENABLED=0)')
        return
    if not _has_emr_credentials():
        print('[EMR] ⚠️ Background refresh skipped: missing EMR_USER/EMR_PASS')
        return
    _emr_bg_started = True
    threading.Thread(target=_emr_background_refresh, daemon=True).start()
    print('[EMR] Background refresh thread started (every 2 min)')

# Auto-start when module is loaded (Gunicorn worker or direct run)
_start_emr_background()

if __name__ == '__main__':
    dev_host = _resolve_dev_host()
    print(f'\n  🏥 PTDTT Manager Server (Flask)')
    print(f'  ================================')
    print(f'  🌐 http://{dev_host}:{PORT}')
    print(f'  📡 EMR Proxy: /api/emr')
    print(f'  💾 Data API: /api/data')
    print(f'  Ctrl+C to stop\n')
    app.run(host=dev_host, port=PORT, debug=False)
