#!/bin/bash
# ================================================================
# PTDTT Manager — Daily Backup Script
# Runs daily at 22:30 via cron
# Backup to: 1) Local  2) GitHub (backup branch)  3) Google Drive
# ================================================================
set -euo pipefail

# ── Config (overrideable via env for isolated tests) ──
APP_DIR="${PTDTT_APP_DIR_OVERRIDE:-/var/www/ptdtt-manager}"
BACKUP_DIR="${PTDTT_BACKUP_DIR_OVERRIDE:-/var/backups/ptdtt}"
LOG="${PTDTT_BACKUP_LOG_OVERRIDE:-/var/log/ptdtt/backup.log}"
DATE=$(date '+%Y%m%d_%H%M')
DAY_TAG=$(date '+%Y-%m-%d')

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1"; }

mkdir -p "$BACKUP_DIR" "$BACKUP_DIR/journal_archive"

log "═══════════════════════════════════════"
log "💾 BẮT ĐẦU BACKUP HÀNG NGÀY"
log "═══════════════════════════════════════"

# ════════════════════════════════════
# 1. LOCAL BACKUP (Atomic Snapshot under Shared Lock)
# ════════════════════════════════════
log "1/3 📁 Local backup..."

BACKUP_FILE="$BACKUP_DIR/ptdtt_full_${DATE}.tar.gz"
STAGING_DIR="$(mktemp -d /tmp/ptdtt_backup_stage.XXXXXX)"
cleanup_staging() { rm -rf "$STAGING_DIR" 2>/dev/null || true; }
trap cleanup_staging EXIT

mkdir -p "$STAGING_DIR/data"
LOCK_FILE="$APP_DIR/data/.db.lock"
touch "$LOCK_FILE" 2>/dev/null || true

# Acquire shared lock (flock -s) when available so db.json and surgery_approval_logs.jsonl
# are snapshotted at an exact transactionally consistent boundary (CORE-TC-12).
is_excluded_runtime_file() {
    case "$1" in
        backups|snapshots|journal_archive|.rotation_staging|ptdtt.db|notifications.sqlite3*|*.bak|*.bak_*|db.before-*|db_backup_*) return 0 ;;
        *) return 1 ;;
    esac
}

snapshot_notifications_sqlite() {
    local src_db="$APP_DIR/data/notifications.sqlite3"
    local dst_db="$STAGING_DIR/data/notifications.sqlite3"
    [ -f "$src_db" ] || return 0
    local py_bin="python3"
    if [ -x "$APP_DIR/venv/bin/python3" ]; then
        py_bin="$APP_DIR/venv/bin/python3"
    fi
    "$py_bin" - "$src_db" "$dst_db" << 'PYEOF' 2>/dev/null || true
import sqlite3, sys
src, dst = sys.argv[1], sys.argv[2]
with sqlite3.connect(src, timeout=10.0) as sconn, sqlite3.connect(dst, timeout=10.0) as dconn:
    sconn.backup(dconn)
PYEOF
    chmod 0600 "$dst_db" 2>/dev/null || true
}

copy_runtime_data() {
    shopt -s nullglob
    for path in "$APP_DIR"/data/*; do
        base="${path##*/}"
        is_excluded_runtime_file "$base" && continue
        cp -R "$path" "$STAGING_DIR/data/" 2>/dev/null || true
    done
    shopt -u nullglob
    snapshot_notifications_sqlite
}

copy_audit_logs() {
    shopt -s nullglob
    for lf in "$APP_DIR"/logs/audit_*.jsonl; do
        [ -L "$lf" ] && continue
        [ -f "$lf" ] || continue
        mkdir -p "$STAGING_DIR/logs"
        cp -p "$lf" "$STAGING_DIR/logs/" 2>/dev/null || true
        chmod 0600 "$STAGING_DIR/logs/${lf##*/}" 2>/dev/null || true
    done
    shopt -u nullglob
}

sync_closed_journal_segments() {
    local dst_dir="$1"
    mkdir -p "$dst_dir"
    shopt -s nullglob
    for src_dir in "$APP_DIR/data/journal_archive" "$BACKUP_DIR/journal_archive"; do
        [ -d "$src_dir" ] || continue
        for seg in "$src_dir"/*.seq_*.jsonl.gz "$src_dir"/*.seq_*.jsonl.gz.sha256; do
            local bname="${seg##*/}"
            local dst="$dst_dir/$bname"
            [ "$seg" = "$dst" ] && continue
            if [ ! -f "$dst" ] || ! cmp -s "$seg" "$dst"; then
                cp -p "$seg" "$dst"
                chmod 0600 "$dst" 2>/dev/null || true
            fi
        done
    done
    shopt -u nullglob
}

if command -v flock >/dev/null 2>&1; then
    (
        flock -s -w 15 9 || log "  ⚠️ Không lấy được shared lock sau 15s, tiếp tục snapshot best-effort"
        copy_runtime_data
        copy_audit_logs
        sync_closed_journal_segments "$BACKUP_DIR/journal_archive"
    ) 9>"$LOCK_FILE"
else
    python3 -c '
import fcntl, os, shutil, sys
app_dir, stage_dir, lock_path = sys.argv[1], sys.argv[2], sys.argv[3]
def is_excluded(name: str) -> bool:
    return (
        name in ("backups", "snapshots", "journal_archive", ".rotation_staging", "ptdtt.db")
        or name.startswith((".", "db.before-", "db_backup_", "notifications.sqlite3"))
        or name.endswith(".bak")
        or ".bak_" in name
    )
os.makedirs(os.path.dirname(lock_path), exist_ok=True)
with open(lock_path, "a+") as lf:
    fcntl.flock(lf, fcntl.LOCK_SH)
    try:
        for name in os.listdir(os.path.join(app_dir, "data")):
            if is_excluded(name):
                continue
            src = os.path.join(app_dir, "data", name)
            dst = os.path.join(stage_dir, "data", name)
            if os.path.isdir(src):
                shutil.copytree(src, dst, dirs_exist_ok=True)
            else:
                shutil.copy2(src, dst)
    finally:
        fcntl.flock(lf, fcntl.LOCK_UN)
' "$APP_DIR" "$STAGING_DIR" "$LOCK_FILE"
    copy_audit_logs
    snapshot_notifications_sqlite
    sync_closed_journal_segments "$BACKUP_DIR/journal_archive"
fi

shopt -s nullglob
STAGED_ITEMS=("$STAGING_DIR"/data/*)
shopt -u nullglob
if [ "${#STAGED_ITEMS[@]}" -eq 0 ]; then
    log "  ❌ Không tìm thấy dữ liệu để backup trong $APP_DIR/data"
    exit 1
fi

TAR_SOURCES=(data)
if [ -d "$STAGING_DIR/logs" ]; then
    TAR_SOURCES+=(logs)
fi

if tar -czf "$BACKUP_FILE" -C "$STAGING_DIR" "${TAR_SOURCES[@]}" 2>/dev/null; then
    BACKUP_SIZE=$(du -h "$BACKUP_FILE" 2>/dev/null | cut -f1)
    log "  ✅ Local: $BACKUP_FILE ($BACKUP_SIZE)"
else
    log "  ❌ Tạo archive thất bại"
    exit 1
fi

# Keep only 30 days of local backups
find "$BACKUP_DIR" -name "ptdtt_full_*.tar.gz" -mtime +30 -delete 2>/dev/null
REMAINING=$(ls -1 "$BACKUP_DIR"/ptdtt_full_*.tar.gz 2>/dev/null | wc -l)
log "  📊 Tổng backup local: $REMAINING files"

# ════════════════════════════════════
# 2. GITHUB BACKUP (backup branch)
# ════════════════════════════════════
log "2/3 🐙 GitHub backup..."

# Use worktree to avoid disrupting the running service
BACKUP_WORKTREE="/tmp/ptdtt-backup-worktree"

# BUG-228: the GitHub mirror is best-effort and must never block step 3 (pull_ready),
# which is the only off-site copy. errexit is not active inside an `if` condition,
# so every critical command checks its own status explicitly.
github_backup() {
    cd "$APP_DIR" || return 1

    if ! git show-ref --verify --quiet refs/heads/backup 2>/dev/null; then
        git branch backup 2>/dev/null || true
    fi

    rm -rf "$BACKUP_WORKTREE"
    # BUG-228: a crashed run leaves a stale worktree registration that blocks `worktree add`.
    git worktree prune 2>/dev/null || true

    if ! git worktree add "$BACKUP_WORKTREE" backup 2>/dev/null; then
        # If worktree fails, create backup branch from main
        git branch -D backup 2>/dev/null || true
        git branch backup || return 1
        git worktree add "$BACKUP_WORKTREE" backup || return 1
    fi

    # Copy consistent staged runtime data & closed journal archive segments to backup worktree
    # C5: Exclude binary SQLite notification store (`notifications.sqlite3*`) from Git backup branch
    mkdir -p "$BACKUP_WORKTREE/data" "$BACKUP_WORKTREE/journal_archive" || return 1
    shopt -s nullglob
    for path in "$STAGING_DIR"/data/*; do
        base="${path##*/}"
        case "$base" in
            notifications.sqlite3*) continue ;;
        esac
        cp -R "$path" "$BACKUP_WORKTREE/data/" 2>/dev/null || true
    done
    shopt -u nullglob
    sync_closed_journal_segments "$BACKUP_WORKTREE/journal_archive" || return 1
    mkdir -p "$BACKUP_WORKTREE/logs-snapshot"
    # Only copy latest audit log (not all)
    cp "$APP_DIR/logs/audit_${DAY_TAG}.jsonl" "$BACKUP_WORKTREE/logs-snapshot/" 2>/dev/null || true

    cd "$BACKUP_WORKTREE" || return 1
    git add -A 2>/dev/null || return 1
    if git diff --cached --quiet 2>/dev/null; then
        log "  ℹ️ Không có thay đổi — skip commit"
        return 0
    fi
    # BUG-228: --no-verify because the R45 code hooks call scripts/ that the data-only
    # backup branch does not contain; this commit holds runtime data, not source code.
    git commit --no-verify -m "backup: ${DAY_TAG} daily backup" \
        --author="PTDTT Backup <backup@khoaptdtt.info.vn>" >/dev/null 2>&1 || return 1
    if git push origin backup --force 2>/dev/null; then
        log "  ✅ GitHub: pushed to 'backup' branch"
    else
        log "  ❌ GitHub push failed"
    fi
}

if github_backup; then
    :
else
    log "  ❌ GitHub backup failed — tiếp tục bước 3 (pull_ready)"
fi

# Cleanup worktree (always, so the next run starts clean)
cd "$APP_DIR"
git worktree remove "$BACKUP_WORKTREE" --force 2>/dev/null || rm -rf "$BACKUP_WORKTREE"
git worktree prune 2>/dev/null || true

# ════════════════════════════════════
# 3. STAGE VERIFIED PULL ARTIFACT OUTSIDE WEB ROOT (for authenticated Mac SSH pull)
# ════════════════════════════════════
log "3/3 🔐 Chuẩn bị artifact kéo qua SSH xác thực (ngoài web root)..."

PULL_STAGE_DIR="$BACKUP_DIR/pull_ready"
mkdir -p "$PULL_STAGE_DIR" "$PULL_STAGE_DIR/journal_archive"
chmod 0700 "$PULL_STAGE_DIR" "$PULL_STAGE_DIR/journal_archive"
sync_closed_journal_segments "$PULL_STAGE_DIR/journal_archive"

BACKUP_ENCRYPTION_KEY_FILE="${BACKUP_ENCRYPTION_KEY_FILE:-/etc/ptdtt/backup.key}"
if [ -s "$BACKUP_ENCRYPTION_KEY_FILE" ] && command -v openssl >/dev/null 2>&1; then
    ARTIFACT_EXT="tar.gz.enc"
    STAGE_TMP="$PULL_STAGE_DIR/.latest_backup.${ARTIFACT_EXT}.tmp.$$"
    openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$BACKUP_ENCRYPTION_KEY_FILE" \
        -in "$BACKUP_FILE" -out "$STAGE_TMP"
else
    ARTIFACT_EXT="tar.gz"
    STAGE_TMP="$PULL_STAGE_DIR/.latest_backup.${ARTIFACT_EXT}.tmp.$$"
    cp -p "$BACKUP_FILE" "$STAGE_TMP"
fi
chmod 0600 "$STAGE_TMP"
FINAL_PULL_FILE="$PULL_STAGE_DIR/latest_backup.${ARTIFACT_EXT}"
mv -f "$STAGE_TMP" "$FINAL_PULL_FILE"
sha256sum "$FINAL_PULL_FILE" | awk '{print $1}' > "${FINAL_PULL_FILE}.sha256"
chmod 0600 "${FINAL_PULL_FILE}.sha256"
log "  ✅ Sẵn sàng tại $FINAL_PULL_FILE (kèm .sha256, quyền 0600)"

# ════════════════════════════════════
# Summary
# ════════════════════════════════════
DB_SIZE=$(du -h "$APP_DIR/data/db.json" 2>/dev/null | cut -f1)
log "═══════════════════════════════════════"
log "✅ BACKUP HOÀN TẤT"
log "   DB size: $DB_SIZE | Archive: $BACKUP_SIZE"
log "   Local: $BACKUP_DIR | GitHub: backup branch"
log "═══════════════════════════════════════"
