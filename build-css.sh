#!/usr/bin/env bash
# build-css.sh — Bundle và minify an toàn tất cả CSS theo thứ tự cứng
# Chạy từ thư mục gốc project: bash build-css.sh
# Sau khi chạy: commit css/app.bundle.css cùng với index.html + sw.js

set -e

OUT="css/app.bundle.css"
VER="${1:-$(date +%y%m%d%H%M)}"

echo "=== Syncing disease taxonomy SSoT JS ==="
python3 scripts/sync_disease_taxonomy.py

echo "=== Building CSS bundle (version: $VER) ==="

# Thứ tự cứng: variables PHẢI đầu tiên (các file khác dùng CSS vars)
cat \
  css/fonts.css \
  css/tokens.css \
  css/variables.css \
  css/ds/tokens.css \
  css/ds/layout.css \
  css/ds/components.css \
  css/ds/surgery-form.css \
  css/base.css \
  css/sidebar.css \
  css/login.css \
  css/modal.css \
  css/components.css \
  css/toast.css \
  css/search.css \
  css/dashboard.css \
  css/staff.css \
  css/staff-tracking.css \
  css/plans.css \
  css/schedule.css \
  css/surgery.css \
  css/surgery-approval.css \
  css/robot-schedule.css \
  css/surgery-stats.css \
  css/sstats-overview.css \
  css/sstats-doctor.css \
  css/sstats-summary.css \
  css/sstats-disease.css \
  css/sstats-column-verify.css \
  css/rooms.css \
  css/research.css \
  css/conferences.css \
  css/nckh.css \
  css/notifications.css \
  css/charts.css \
  css/onboarding.css \
  css/reports.css \
  css/mobile.css \
  css/motion-primitives.css \
  css/print.css \
  > "$OUT"

python3 - "$OUT" <<'PYEOF'
import gzip, pathlib, sys

def minify_css(css: str) -> str:
    """Tokenizer-based CSS minifier: strips comments & redundant whitespace outside quotes and url(...), preserving calc(...) operators."""
    out = []
    n = len(css)
    i = 0
    in_quote = None
    in_url = False
    last_space = False

    def _trim_prev_space():
        if out and out[-1] == ' ':
            out.pop()

    while i < n:
        ch = css[i]
        if in_quote:
            out.append(ch)
            if ch == '\\' and i + 1 < n:
                i += 1
                out.append(css[i])
            elif ch == in_quote:
                in_quote = None
            i += 1
            last_space = False
            continue

        if in_url:
            if ch in ('"', "'"):
                in_quote = ch
                out.append(ch)
            elif ch == ')':
                in_url = False
                out.append(ch)
            else:
                out.append(ch)
            i += 1
            last_space = False
            continue

        # Detect /* ... */ comment outside quotes and url(...)
        if ch == '/' and i + 1 < n and css[i + 1] == '*':
            end = css.find('*/', i + 2)
            i = n if end == -1 else end + 2
            continue

        if ch in ('"', "'"):
            in_quote = ch
            out.append(ch)
            i += 1
            last_space = False
            continue

        # Detect url( (case-insensitive)
        if ch in ('u', 'U') and css[i:i+4].lower() == 'url(':
            out.append('url(')
            in_url = True
            i += 4
            last_space = False
            continue

        if ch.isspace():
            if out and out[-1] not in ('{', '}', ';', ',', ':'):
                if not last_space:
                    out.append(' ')
                    last_space = True
            i += 1
            continue

        if ch in ('{', '}', ';', ','):
            _trim_prev_space()
            if ch == '}' and out and out[-1] == ';':
                out.pop()
            out.append(ch)
            last_space = False
            i += 1
            continue

        if ch == ':':
            # Keep space before ':' (descendant pseudo selector like 'div :hover'), strip space only AFTER ':'
            out.append(ch)
            last_space = False
            i += 1
            while i < n and css[i].isspace():
                i += 1
            continue

        out.append(ch)
        last_space = False
        i += 1

    _trim_prev_space()
    return ''.join(out)

p = pathlib.Path(sys.argv[1])
raw_bytes = p.read_bytes()
raw_gz = len(gzip.compress(raw_bytes, compresslevel=6))
minified = minify_css(raw_bytes.decode('utf-8'))
min_bytes = minified.encode('utf-8')
min_gz = len(gzip.compress(min_bytes, compresslevel=6))
p.write_bytes(min_bytes)
print(f"CSS_MINIFY: raw {len(raw_bytes)} -> {len(min_bytes)} bytes | gzip-6 {raw_gz} -> {min_gz} bytes")
PYEOF

echo "=== Generating static gzip-9 sidecars (.gz) for Nginx gzip_static ==="
gzip -9 -k -f "$OUT" js/*.js

SIZE=$(wc -c < "$OUT")
echo "✅ Bundle created: $OUT ($SIZE bytes)"
echo "   Files: $(grep -c '@' $OUT || echo 'many') @ rules included"
echo ""
echo "Next steps:"
echo "  1. Test visual regression trên browser"
echo "  2. Nếu OK: update index.html + sw.js, commit với version $VER"
