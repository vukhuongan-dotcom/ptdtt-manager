#!/usr/bin/env bash
# rebuild_static_gzip.sh — Rebuild static .gz sidecars for Nginx gzip_static on PTDTT Manager
# Prevents stale .gz sidecar cache poisoning (BUG-382).
# Usage: bash scripts/rebuild_static_gzip.sh

set -euo pipefail

APP_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_ROOT"

TARGETS=()

if [ -f "css/app.bundle.css" ]; then
    TARGETS+=("css/app.bundle.css")
fi

# Rebuild any other css/*.css that already has a .gz sidecar
for gz in css/*.css.gz; do
    [ -e "$gz" ] || continue
    src="${gz%.gz}"
    if [ -f "$src" ] && [ "$src" != "css/app.bundle.css" ]; then
        TARGETS+=("$src")
    fi
done

# Rebuild all js/*.js
for src in js/*.js; do
    [ -f "$src" ] || continue
    TARGETS+=("$src")
done

if [ "${#TARGETS[@]}" -eq 0 ]; then
    echo "ERROR: No CSS/JS files found under $APP_ROOT" >&2
    exit 1
fi

echo "=== Rebuilding ${#TARGETS[@]} static gzip-9 sidecars ==="
for src in "${TARGETS[@]}"; do
    gzip -9 -k -f "$src"
done

# Also remove any orphaned *.gz in css/ or js/ whose source file no longer exists? No (Zero-RM) — only verify parity of existing .gz pairs.
echo "=== Verifying SHA-256 parity across 100% css/*.gz and js/*.gz ==="
python3 - <<'PYEOF'
import hashlib, pathlib, subprocess, sys

checked = 0
mismatches = []
for folder in ("css", "js"):
    pdir = pathlib.Path(folder)
    if not pdir.is_dir():
        continue
    for gz in sorted(pdir.glob("*.gz")):
        src = pdir / gz.name[:-3]
        if not src.is_file():
            continue
        raw_hash = hashlib.sha256(src.read_bytes()).hexdigest()
        dec = subprocess.run(["gzip", "-dc", str(gz)], capture_output=True, check=True)
        gz_hash = hashlib.sha256(dec.stdout).hexdigest()
        checked += 1
        if raw_hash != gz_hash:
            mismatches.append((str(src), raw_hash[:12], gz_hash[:12]))

if mismatches:
    print(f"FAIL: {len(mismatches)} gzip parity mismatch(es):", file=sys.stderr)
    for item in mismatches:
        print(f"  {item[0]}: raw={item[1]} gz={item[2]}", file=sys.stderr)
    sys.exit(1)

print(f"PASS: Verified SHA-256 parity for {checked} static .gz sidecars.")
PYEOF

if [ "$(id -u)" -eq 0 ] && id ptdtt >/dev/null 2>&1; then
    for src in "${TARGETS[@]}"; do
        if [ -f "${src}.gz" ]; then
            chown ptdtt:www-data "${src}.gz"
        fi
    done
    echo "Updated ownership to ptdtt:www-data for rebuilt .gz sidecars."
fi
