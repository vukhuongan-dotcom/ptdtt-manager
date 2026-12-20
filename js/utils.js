// ===== UTILITY FUNCTIONS =====
const Utils = {
    // ─── Lazy-load heavy libraries (script-loader, giữ global behavior) ───
    // CDN URLs tập trung — cập nhật version tại đây khi cần
    _LIBS: {
        html2canvas: '/js/html2canvas.min.js',
        chartjs:     '/js/chart.umd.min.js',
        xlsx:        '/js/xlsx.full.min.js',
    },
    _loadingPromises: {},

    localDateStr(d = new Date()) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    /**
     * Load một script một lần duy nhất. Trả về Promise resolve khi script sẵn sàng.
     * @param {'html2canvas'|'chartjs'|'xlsx'} name - Tên thư viện (key trong _LIBS)
     */
    loadScript(name) {
        // Kiểm tra global đã tồn tại chưa
        const globals = { html2canvas: 'html2canvas', chartjs: 'Chart', xlsx: 'XLSX' };
        if (window[globals[name]]) return Promise.resolve();
        // Dùng cache để tránh load 2 lần song song
        if (this._loadingPromises[name]) return this._loadingPromises[name];
        const src = this._LIBS[name];
        if (!src) return Promise.reject(new Error(`Unknown lib: ${name}`));
        this._loadingPromises[name] = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resolve();
            s.onerror = () => {
                delete this._loadingPromises[name];
                reject(new Error(`Không tải được thư viện: ${name}`));
            };
            document.head.appendChild(s);
        });
        return this._loadingPromises[name];
    },

    cssVar(name) {
        if (typeof document === 'undefined') return '';
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    },

    getInitials(name) {
        return name.split(' ').map(w => w[0]).slice(-2).join('').toUpperCase();
    },

    renderAvatar(staffOrId, size = 'sm', options = {}) {
        const isDeparted = Boolean(options.departed);
        let staff = staffOrId;
        if (typeof staffOrId === 'number' || (typeof staffOrId === 'string' && !isNaN(Number(staffOrId)))) {
            const sid = Number(staffOrId);
            staff = (typeof Store !== 'undefined' && Store.getById)
                ? (Store.getById('staff', sid) || { id: sid, name: Utils.getStaffName(sid), color: Utils.getStaffColor(sid) })
                : { id: sid };
        } else if (!staff && options.name) {
            staff = { name: options.name, color: options.color || '#1D2357' };
        }

        const sid = staff ? (staff.id || staff.staffId) : null;
        const hasPhoto = !isDeparted && sid && (typeof STAFF_PHOTO_IDS !== 'undefined') && STAFF_PHOTO_IDS.has(Number(sid));
        const name = (staff && staff.name) || options.name || '';
        const initials = Utils.getInitials(name || 'NV');
        const color = Utils.safeAvatarColor((staff && staff.color) || options.color || '#1D2357');
        const extraClass = options.extraClass ? ' ' + options.extraClass : '';
        const extraStyle = options.extraStyle ? options.extraStyle : '';

        const pixelSizes = { xs: 24, sm: 34, md: 42, lg: 56 };
        const px = pixelSizes[size] || 34;
        const filterStyle = isDeparted ? 'filter:grayscale(50%);' : '';
        const combinedStyle = extraStyle + (filterStyle ? (extraStyle ? ';' : '') + filterStyle : '');

        const safeName = (name || '').replace(/"/g, '&quot;');
        const fallbackHtml = `<div class="staff-avatar-${size}${isDeparted ? ' departed-avatar' : ''}${extraClass}" style="background:${color}${combinedStyle ? ';' + combinedStyle : ''}">${initials}</div>`;

        if (!hasPhoto) {
            if (options.extraClass && options.extraClass.includes('mobile-user-avatar')) {
                return `<button type="button" class="avatar avatar-${size}${extraClass}" aria-label="Tài khoản ${safeName}" title="${safeName}" style="${combinedStyle}"><div class="staff-avatar-${size}" style="background:${color}">${initials}</div></button>`;
            }
            return fallbackHtml;
        }

        const photoVer = (typeof window !== 'undefined' && window.REQUIRED_VER) ? `?v=${window.REQUIRED_VER}` : '';
        const loadingAttr = (options.lazy === true) ? 'lazy' : 'eager';
        return `<button type="button" class="avatar avatar-${size} avatar-btn${extraClass}" data-staff-id="${sid}" aria-label="Xem ảnh ${safeName}" onclick="event.stopPropagation();var sp=(typeof StaffPage!=='undefined'?StaffPage:window.StaffPage);if(sp&&sp.showPhotoModal){sp.showPhotoModal(${sid}, this);}" style="${combinedStyle}"><img src="img/staff/${sid}.webp${photoVer}" alt="" width="${px}" height="${px}" loading="${loadingAttr}" class="staff-avatar-img" onerror="this.style.display='none';var fb=this.nextElementSibling;if(fb){fb.textContent=fb.dataset.initials||'';fb.style.display='flex';}"><div class="staff-avatar-${size}${isDeparted ? ' departed-avatar' : ''}" data-initials="${initials}" style="display:none;background:${color}"></div></button>`;
    },

    getStaffRoleRank(s) {
        if (!s) return 99;
        const role = s.role || '';
        const title = s.title || '';
        // 1. BCN Khoa (Trưởng khoa -> Phó trưởng khoa -> Điều dưỡng trưởng)
        if (role.includes('Trưởng khoa') && !role.includes('Phó')) return 1;
        if (role.includes('Phó trưởng khoa')) return 2;
        if (role.includes('Điều dưỡng trưởng') || role === 'Điều dưỡng trưởng') return 3;
        // 2. Bác sĩ chính
        if (role.includes('Bác sĩ chính') || role.includes('BS chính')) return 4;
        // 3. BS học viên & BSNT
        if (role.includes('học viên') || role.includes('BSNT') || title === 'BSNT' || title === 'BS. Học viên') return 5;
        // 4. Điều dưỡng
        if ((role.includes('Điều dưỡng') || role.includes('ĐD')) && !role.includes('trưởng')) return 6;
        // 5. Hộ lý
        if (role.includes('Hộ lý') || title === 'HL') return 7;
        // 6. Thư ký y khoa
        if (role.includes('Thư ký') || title === 'TK') return 8;
        return 99;
    },

    sortStaffByRole(list) {
        if (!Array.isArray(list)) return [];
        return [...list].sort((a, b) => {
            const rankA = Utils.getStaffRoleRank(a);
            const rankB = Utils.getStaffRoleRank(b);
            if (rankA !== rankB) return rankA - rankB;
            return (a.id || 0) - (b.id || 0);
        });
    },

    formatDate(dateStr) {
        if (!dateStr) return '—';
        const parts = String(dateStr).split('T')[0].split('-');
        if (parts.length === 3 && parts[0].length === 4) {
            return `${parts[2]}.${parts[1]}.${parts[0]}`;
        }
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return dateStr;
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        return `${day}.${month}.${year}`;
    },

    formatDateShort(dateStr) {
        if (!dateStr) return '—';
        const parts = String(dateStr).split('T')[0].split('-');
        if (parts.length === 3 && parts[0].length === 4) {
            return `${parts[2]}.${parts[1]}`;
        }
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return dateStr;
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        return `${day}.${month}`;
    },

    daysFromNow(dateStr) {
        const d = new Date(dateStr);
        const now = new Date();
        now.setHours(0,0,0,0); d.setHours(0,0,0,0);
        return Math.ceil((d - now) / (1000 * 60 * 60 * 24));
    },

    priorityLabel(p) {
        return { high: 'Cao', medium: 'Trung bình', low: 'Thấp' }[p] || p;
    },

    priorityBadge(p) {
        return { high: 'badge-danger', medium: 'badge-warning', low: 'badge-success' }[p] || '';
    },

    statusLabel(s) {
        return {
            'active': 'Đang điều trị',
            'pre-op': 'Chờ mổ',
            'post-op': 'Sau mổ',
            'discharged': 'Xuất viện',
            'todo': 'Chờ xử lý',
            'doing': 'Đang thực hiện',
            'done': 'Hoàn thành'
        }[s] || s;
    },

    planTypeLabel(t) {
        return {
            meeting: 'Họp khoa',
            consultation: 'Hội chẩn',
            training: 'Đào tạo',
            conference: 'Hội nghị',
            other: 'Khác'
        }[t] || t;
    },

    planTypeBadge(t) {
        return {
            meeting: 'badge-primary',
            consultation: 'badge-accent',
            training: 'badge-success',
            conference: 'badge-warning',
            other: 'badge-info'
        }[t] || '';
    },

    escapeHtml(str) {
        if (!str && str !== 0) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },

    /**
     * Normalize a person's name to Title Case.
     * Handles Vietnamese and ALL-CAPS input correctly.
     * Examples:
     *   "NGUYỄN TẤN MINH" → "Nguyễn Tấn Minh"
     *   "trần thị lan"     → "Trần Thị Lan"
     *   "lê VĂN an"        → "Lê Văn An"
     */
    toProperCase(str) {
        if (!str || typeof str !== 'string') return str;
        const trimmed = str.trim();
        if (!trimmed) return trimmed;
        const hasLower = /\p{Ll}/u.test(trimmed);
        const hasUpper = /\p{Lu}/u.test(trimmed);
        const hasAnnotation = /[(\[\-\/]/.test(trimmed);
        // Preserve ASCII uppercase acronyms/Roman numerals/TNM codes in annotated mixed-case strings (e.g. Cột III, PT-II, HV, TNT, GIST, ESD, NSTH, PP, cT3N1M0)
        const preservedTokens = new Map();
        let idx = 0;
        const working = (hasLower && hasUpper && hasAnnotation)
            ? trimmed.replace(/[A-Za-z][A-Za-z0-9]*/g, (word) => {
                const upperCount = (word.match(/[A-Z]/g) || []).length;
                if (upperCount >= 2 || (/[A-Z]/.test(word) && /\d/.test(word))) {
                    const key = `\uE000${idx++}\uE001`;
                    preservedTokens.set(key, word);
                    return key;
                }
                return word;
            })
            : trimmed;

        let out = working
            .toLowerCase()
            .replace(/(^|[^\p{L}\p{N}\uE000\uE001])([\p{L}])/gu, (_, sep, ch) => sep + ch.toUpperCase())
            .replace(/(^|[^\p{L}\p{N}])(ii|iii|iv|vii|viii|ix|ptns|hmnt|gpb|mri|crm|tme|bcn|eras|icu|test|đb|hm|hv|tnt|gist|esd|nsth|cđha)(?=$|[^\p{L}\p{N}])/giu, (_, pre, tok) => pre + tok.toUpperCase())
            .replace(/(^|[^\p{L}\p{N}])(cột|hạng|loại|độ|pt)([-\s]+)(i|ii|iii|iv|v|đb)(?=$|[^\p{L}\p{N}])/giu, (_, lead, pre, sep, rom) => {
                const normPre = pre.toLowerCase() === 'pt' ? 'PT' : (pre.charAt(0).toUpperCase() + pre.slice(1).toLowerCase());
                return `${lead}${normPre}${sep}${rom.toUpperCase()}`;
            });

        for (const [key, val] of preservedTokens.entries()) {
            out = out.split(key).join(val);
        }
        return out;
    },

    /**
     * Normalize a patient's full name to Vietnamese UPPERCASE (Unicode NFC).
     * Collapses repeated whitespace and preserves Vietnamese diacritics and [TEST] prefixes.
     * Idempotent: normalizePatientName(normalizePatientName(x)) === normalizePatientName(x).
     */
    normalizePatientName(str) {
        if (str === null || str === undefined) return str;
        if (typeof str !== 'string') str = String(str);
        const collapsed = str.trim().replace(/\s+/g, ' ');
        if (!collapsed) return '';
        const nfc = typeof collapsed.normalize === 'function' ? collapsed.normalize('NFC') : collapsed;
        return nfc.toUpperCase();
    },

    /**
     * Bind IME-safe auto-uppercase handler to a patient name text input (SurgiLog pattern).
     * Avoids mutating `.value` during active Vietnamese Telex/VNI composition; finalizes NFC + trim on blur/change.
     */
    bindPatientNameUppercaseInput(el) {
        if (!el || el.dataset.upperBound === '1') return;
        el.dataset.upperBound = '1';

        const enforceUpper = (target) => {
            const raw = target.value;
            if (!raw) return;
            const nfc = typeof raw.normalize === 'function' ? raw.normalize('NFC') : raw;
            const upper = nfc.toUpperCase();
            if (raw !== upper) {
                const start = target.selectionStart;
                const end = target.selectionEnd;
                target.value = upper;
                if (start !== null && end !== null) {
                    try { target.setSelectionRange(start, end); } catch (_) {}
                }
            }
        };

        let isComposing = false;
        el.addEventListener('compositionstart', () => { isComposing = true; });
        el.addEventListener('compositionend', function () {
            isComposing = false;
            enforceUpper(this);
        });
        el.addEventListener('input', function (e) {
            if (!isComposing && (!e || !e.isComposing)) {
                enforceUpper(this);
            }
        });
        const finalize = function () {
            const norm = Utils.normalizePatientName(this.value);
            if (this.value !== norm) this.value = norm;
        };
        el.addEventListener('blur', finalize);
        el.addEventListener('change', finalize);
    },

    getStaffName(id) {
        const s = Store.getById('staff', id);
        if (s) return s.name;
        const ext = (Store.getAll('externalDoctors') || []).find(d => d.id === id);
        return ext ? ext.name : 'N/A';
    },

    safeAvatarColor(color) {
        const raw = String(color || '').trim();
        if (!raw) return '#1D2357';
        const m = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (!m) return raw;
        let hex = m[1];
        if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
        let r = parseInt(hex.slice(0, 2), 16);
        let g = parseInt(hex.slice(2, 4), 16);
        let b = parseInt(hex.slice(4, 6), 16);
        const lum = (rr, gg, bb) => {
            const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
            return 0.2126 * f(rr) + 0.7152 * f(gg) + 0.0722 * f(bb);
        };
        const ratio = (rr, gg, bb) => (1.05) / (lum(rr, gg, bb) + 0.05);
        // Darken bright custom/legacy avatar colors iteratively until WCAG AA (>= 4.7:1 vs #FFFFFF)
        if (ratio(r, g, b) < 4.7) {
            let factor = 0.92;
            for (let i = 0; i < 12; i++) {
                const nr = Math.round(r * factor);
                const ng = Math.round(g * factor);
                const nb = Math.round(b * factor);
                if (ratio(nr, ng, nb) >= 4.7) {
                    return '#' + [nr, ng, nb].map(v => v.toString(16).padStart(2, '0')).join('');
                }
                factor -= 0.06;
            }
            return '#1D2357';
        }
        return '#' + hex.toLowerCase();
    },

    getStaffColor(id) {
        const s = Store.getById('staff', id);
        if (s) return Utils.safeAvatarColor(s.color);
        const ext = (Store.getAll('externalDoctors') || []).find(d => d.id === id);
        return ext ? Utils.safeAvatarColor(ext.color) : '#475569';
    },

    randomColor() {
        const colors = ['#1D2357','#006095','#316A20','#92400E','#A90042','#4F2494','#1878B4','#9A3412','#4338CA'];
        return colors[Math.floor(Math.random() * colors.length)];
    },

    icon(name, size = 16, extraClass = '') {
        if (typeof PTDTTIcons !== 'undefined' && typeof PTDTTIcons.svg === 'function') {
            return PTDTTIcons.svg(name, size, extraClass);
        }
        return '';
    },

    renderSkeleton({ rows = 4, height = 44 } = {}) {
        const count = Math.max(1, Math.min(20, Number(rows) || 4));
        const h = Math.max(16, Math.min(240, Number(height) || 44));
        const widths = ['100%', '94%', '98%', '88%'];
        const items = [];
        for (let i = 0; i < count; i++) {
            const w = widths[i % widths.length];
            items.push(`<div class="ui-skeleton-row" style="height:${h}px;width:${w}"></div>`);
        }
        return `<div class="ui-skeleton" role="status" aria-label="Đang tải dữ liệu">${items.join('')}</div>`;
    },

    renderEmptyState({ icon = 'folder', title = 'Chưa có dữ liệu', hint = '', actionHtml = '' } = {}) {
        const safeTitle = Utils.escapeHtml(title || '');
        const safeHint = hint ? `<p class="ui-empty-hint">${Utils.escapeHtml(hint)}</p>` : '';
        const action = actionHtml ? `<div class="ui-empty-action">${actionHtml}</div>` : '';
        const ico = Utils.icon(icon || 'folder', 26);
        return `<div class="ui-empty-state">${ico ? `<div class="ui-empty-icon">${ico}</div>` : ''}<div class="ui-empty-title">${safeTitle}</div>${safeHint}${action}</div>`;
    },

    renderErrorState({ title = 'Không thể tải dữ liệu', detail = '', retryOnClick = '', retryLabel = 'Thử lại' } = {}) {
        const safeTitle = Utils.escapeHtml(title || 'Không thể tải dữ liệu');
        const safeDetail = detail ? `<p class="ui-error-detail">${Utils.escapeHtml(detail)}</p>` : '';
        const safeRetry = retryOnClick
            ? `<div class="ui-error-actions"><button type="button" class="btn btn-secondary ui-error-retry-btn" onclick="${String(retryOnClick).replace(/"/g, '&quot;')}">${Utils.icon('refresh', 15)} ${Utils.escapeHtml(retryLabel || 'Thử lại')}</button></div>`
            : '';
        const ico = Utils.icon('alert-triangle', 26);
        return `<div class="ui-error-state" role="alert">${ico ? `<div class="ui-error-icon">${ico}</div>` : ''}<div class="ui-error-title">${safeTitle}</div>${safeDetail}${safeRetry}</div>`;
    },

    searchIcon() {
        return Utils.icon('search', 16) || `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`;
    },

    plusIcon() {
        return Utils.icon('plus', 16) || `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
    },

    editIcon() {
        return Utils.icon('edit', 14) || `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`;
    },

    deleteIcon() {
        return Utils.icon('trash', 14) || `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
    },

    chevronLeft() {
        return Utils.icon('chevron-left', 18) || `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>`;
    },

    chevronRight() {
        return Utils.icon('chevron-right', 18) || `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>`;
    },

    applyExportWatermark(canvas, options = {}) {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const w = canvas.width;
        const h = canvas.height;
        const shortSide = Math.min(w, h);
        const diagonal = Math.hypot(w, h);
        const mainText = options.mainText || 'KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG';
        const subText = options.subText || 'Bệnh viện Bình Dân';
        const color = options.color || '15, 23, 42';
        const mainOpacity = options.mainOpacity ?? 0.045;
        const subOpacity = options.subOpacity ?? 0.03;
        const strokeOpacity = options.strokeOpacity ?? 0;

        const mainSize = Math.max(64, Math.min(210, Math.round(shortSide * 0.076)));
        const subSize = Math.max(24, Math.min(78, Math.round(mainSize * 0.46)));
        const stripeStep = Math.max(Math.round(shortSide * 0.29), Math.round(mainSize * 2.4));
        const stripeLimit = Math.max(Math.round(diagonal * 0.55), stripeStep * 1.5);
        const xOffset = Math.round(diagonal * 0.06);

        ctx.save();
        if (typeof ctx.resetTransform === 'function') {
            ctx.resetTransform();
        } else {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
        }
        ctx.translate(w / 2, h / 2);
        ctx.rotate(-Math.atan2(h, w));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        let stripeIndex = 0;
        for (let y = -stripeLimit; y <= stripeLimit; y += stripeStep) {
            const x = stripeIndex % 2 === 0 ? -xOffset : xOffset;

            ctx.font = `800 ${mainSize}px "Noto Sans", Arial, sans-serif`;
            if (strokeOpacity > 0) {
                ctx.strokeStyle = `rgba(${color}, ${strokeOpacity})`;
                ctx.lineWidth = Math.max(1.25, Math.round(mainSize * 0.018));
                ctx.strokeText(mainText, x, y);
            }
            ctx.fillStyle = `rgba(${color}, ${mainOpacity})`;
            ctx.fillText(mainText, x, y);

            ctx.font = `600 ${subSize}px "Noto Sans", Arial, sans-serif`;
            if (strokeOpacity > 0) {
                ctx.strokeStyle = `rgba(${color}, ${Math.max(0.02, strokeOpacity * 0.55)})`;
                ctx.lineWidth = Math.max(1, Math.round(subSize * 0.025));
                ctx.strokeText(subText, x, y + Math.round(mainSize * 0.7));
            }
            ctx.fillStyle = `rgba(${color}, ${subOpacity})`;
            ctx.fillText(subText, x, y + Math.round(mainSize * 0.7));

            stripeIndex += 1;
        }

        ctx.restore();
    }
};

// ===== GLOBAL FORM CONTROLLER (P1) =====
// Centralized form management: validation, error display, loading state, submit lifecycle.
// Usage:
//   FormController.handle(form, {
//     validate: (data) => ({ field: 'Error message' }) | null,
//     onSubmit: async (data) => { ... },
//     onSuccess: (result) => { ... },
//     onError: (err) => { ... },
//     autosaveKey: 'form-key'   // optional
//   });
const FormController = {

    // Attach controller to a form element
    handle(formEl, options = {}) {
        if (!formEl) return;
        const { validate, onSubmit, onSuccess, onError, autosaveKey } = options;

        // Tag for autosave integration
        if (autosaveKey) formEl.dataset.autosaveKey = autosaveKey;

        formEl.addEventListener('submit', async (e) => {
            e.preventDefault();
            this.clearErrors(formEl);

            const raw = new FormData(formEl);
            const data = Object.fromEntries(raw.entries());

            // Client-side validation
            if (validate) {
                const errors = validate(data);
                if (errors && Object.keys(errors).length > 0) {
                    this.showErrors(formEl, errors);
                    // Focus first error field
                    const firstField = Object.keys(errors)[0];
                    const el = formEl.querySelector(`[name="${firstField}"]`);
                    if (el) el.focus();
                    return;
                }
            }

            // Loading state
            this.setLoading(formEl, true);
            try {
                const result = await (onSubmit ? onSubmit(data, raw) : null);
                if (autosaveKey) FormAutoSave.discard(autosaveKey);
                if (onSuccess) onSuccess(result, data);
            } catch (err) {
                console.error('[FormController]', err);
                const msg = err?.message || 'Có lỗi xảy ra. Vui lòng thử lại.';
                this.showGlobalError(formEl, msg);
                if (onError) onError(err);
                Toast.show(msg, 'error');
            } finally {
                this.setLoading(formEl, false);
            }
        });

        // Live validation: clear error on field input
        formEl.addEventListener('input', (e) => {
            const field = e.target.name;
            if (field) this.clearFieldError(formEl, field);
        });
    },

    // Show per-field errors: inserts .fc-error-msg below each field
    showErrors(formEl, errors) {
        Object.entries(errors).forEach(([field, msg]) => {
            const el = formEl.querySelector(`[name="${field}"]`);
            if (!el) return;
            el.classList.add('fc-error');
            el.setAttribute('aria-invalid', 'true');
            el.setAttribute('aria-describedby', `fc-err-${field}`);
            const span = document.createElement('span');
            span.className = 'fc-error-msg';
            span.id = `fc-err-${field}`;
            span.role = 'alert';
            span.textContent = msg;
            el.insertAdjacentElement('afterend', span);
        });
    },

    // Show global error banner inside form
    showGlobalError(formEl, msg) {
        this.clearGlobalError(formEl);
        const div = document.createElement('div');
        div.className = 'fc-global-error';
        div.role = 'alert';
        div.innerHTML = `<span>${Utils.escapeHtml(msg)}</span>`;
        formEl.prepend(div);
    },

    clearErrors(formEl) {
        formEl.querySelectorAll('.fc-error').forEach(el => {
            el.classList.remove('fc-error');
            el.removeAttribute('aria-invalid');
            el.removeAttribute('aria-describedby');
        });
        formEl.querySelectorAll('.fc-error-msg').forEach(el => el.remove());
        this.clearGlobalError(formEl);
    },

    clearFieldError(formEl, field) {
        const el = formEl.querySelector(`[name="${field}"]`);
        if (!el) return;
        el.classList.remove('fc-error');
        el.removeAttribute('aria-invalid');
        const msg = formEl.querySelector(`#fc-err-${field}`);
        if (msg) msg.remove();
    },

    clearGlobalError(formEl) {
        formEl.querySelectorAll('.fc-global-error').forEach(el => el.remove());
    },

    // Disable form + show loading spinner on submit button
    setLoading(formEl, loading) {
        const btn = formEl.querySelector('button[type="submit"], .btn-primary[type="submit"]');
        if (!btn) return;
        btn.disabled = loading;
        if (loading) {
            btn._originalText = btn.innerHTML;
            btn.innerHTML = `<span class="fc-spinner"></span> Đang lưu...`;
        } else if (btn._originalText) {
            btn.innerHTML = btn._originalText;
        }
    },

    // Convenience: extract and coerce FormData to typed object
    getData(formEl) {
        const raw = new FormData(formEl);
        return Object.fromEntries(raw.entries());
    },

    // Common validators
    validators: {
        required: (value, label = 'Trường này') =>
            (!value || !value.toString().trim()) ? `${label} không được để trống` : null,
        minLength: (value, min, label = 'Trường này') =>
            value && value.length < min ? `${label} cần ít nhất ${min} ký tự` : null,
        year: (value, label = 'Năm') => {
            const y = parseInt(value);
            return (isNaN(y) || y < 1900 || y > new Date().getFullYear() + 1)
                ? `${label} không hợp lệ` : null;
        },
        numeric: (value, label = 'Giá trị') =>
            isNaN(parseFloat(value)) ? `${label} phải là số` : null,
    }
};

// ===== FORM AUTO-SAVE (P1) =====
// Saves form state to sessionStorage every 30s to prevent data loss on idle timeout.
// Key format: "formDraft_<formKey>" — set via data-autosave-key on <form>
const FormAutoSave = {
    _timers: {},

    // Start auto-saving a form. formKey identifies the form (e.g. 'surgery-edit-123')
    start(formKey) {
        if (String(formKey || '').toLowerCase().startsWith('robot')) return;
        this.stop(formKey); // clear any existing timer
        this._restore(formKey);
        this._timers[formKey] = setInterval(() => this._save(formKey), 30000);
        // Also save on every input change (debounced)
        const form = document.querySelector(`form[data-autosave-key="${formKey}"]`);
        if (form) {
            form._autosaveHandler = () => this._save(formKey);
            form.addEventListener('input', form._autosaveHandler);
            form.addEventListener('change', form._autosaveHandler);
        }
    },

    stop(formKey) {
        clearInterval(this._timers[formKey]);
        delete this._timers[formKey];
    },

    discard(formKey) {
        this.stop(formKey);
        try { sessionStorage.removeItem(`formDraft_${formKey}`); } catch(e) {}
        const form = document.querySelector(`form[data-autosave-key="${formKey}"]`);
        if (form && form._autosaveHandler) {
            form.removeEventListener('input', form._autosaveHandler);
            form.removeEventListener('change', form._autosaveHandler);
        }
    },

    _save(formKey) {
        if (String(formKey || '').toLowerCase().startsWith('robot')) return;
        const form = document.querySelector(`form[data-autosave-key="${formKey}"]`);
        if (!form) return;
        const data = {};
        form.querySelectorAll('[name]').forEach(el => {
            if (el.type !== 'file') data[el.name] = el.value;
        });
        try {
            sessionStorage.setItem(`formDraft_${formKey}`, JSON.stringify({ ts: Date.now(), data }));
        } catch(e) {}
    },

    _restore(formKey) {
        try {
            const raw = sessionStorage.getItem(`formDraft_${formKey}`);
            if (!raw) return;
            const { ts, data } = JSON.parse(raw);
            // Only restore drafts < 8 hours old
            if (Date.now() - ts > 8 * 3600 * 1000) {
                sessionStorage.removeItem(`formDraft_${formKey}`);
                return;
            }
            setTimeout(() => {
                const form = document.querySelector(`form[data-autosave-key="${formKey}"]`);
                if (!form) return;
                let restored = false;
                Object.entries(data).forEach(([name, value]) => {
                    const el = form.querySelector(`[name="${name}"]`);
                    if (el && value !== undefined && value !== '') {
                        el.value = value;
                        // Trigger change event for dependent selects (e.g. surgeryType)
                        el.dispatchEvent(new Event('change', { bubbles: true }));
                        restored = true;
                    }
                });
                if (restored) Toast.show('Đã khôi phục bản nháp chưa lưu', 'info');
                const modal = document.getElementById('modal');
                const modalBody = document.getElementById('modal-body');
                if (modal) modal.scrollTop = 0;
                if (modalBody) modalBody.scrollTop = 0;
            }, 100);
        } catch(e) {}
    },

    // Call on form submit success to clear the draft
    clear(formKey) { this.discard(formKey); }
};

// ===== MODAL =====
const Modal = {
    _currentFormKey: null,
    _escHandler: null,
    _trapHandler: null,      // U3: focus trap handler
    _triggerElement: null,   // U3: element đã focus trước khi mở modal
    _openFocusTimerId: null,
    _vpSyncActive: false,
    _vvRafId: null,
    _wasKbOpen: false,
    _pendingFocusScroll: false,
    _baseLayoutWidth: 0,
    _baseLayoutHeight: 0,
    _savedScrollY: 0,
    _vvResizeHandler: null,
    _vvScrollHandler: null,
    _winOrientationHandler: null,
    _modalFocusInHandler: null,
    _modalFocusOutHandler: null,
    _overlayTouchMoveHandler: null,

    _getViewportMetrics() {
        const vv = typeof window !== 'undefined' ? window.visualViewport : null;
        if (vv && typeof vv.height === 'number') {
            return {
                width: vv.width || window.innerWidth || 0,
                height: vv.height || window.innerHeight || 0,
                offsetTop: vv.offsetTop || 0,
                offsetLeft: vv.offsetLeft || 0,
                scale: vv.scale || 1
            };
        }
        return {
            width: typeof window !== 'undefined' ? (window.innerWidth || 0) : 0,
            height: typeof window !== 'undefined' ? (window.innerHeight || 0) : 0,
            offsetTop: 0,
            offsetLeft: 0,
            scale: 1
        };
    },

    _isKeyboardEditable(el) {
        if (!el || el.disabled || el.readOnly) return false;
        const modalBody = document.getElementById('modal-body');
        if (!modalBody || !modalBody.contains(el)) return false;
        const tag = String(el.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
        if (tag === 'INPUT') {
            const type = String(el.getAttribute('type') || 'text').toLowerCase();
            return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color', 'hidden'].includes(type);
        }
        return false;
    },

    _ensureFocusedFieldVisible(el) {
        const modalBody = document.getElementById('modal-body');
        if (!modalBody || !el || !modalBody.contains(el)) return;
        const elRect = el.getBoundingClientRect();
        const bodyRect = modalBody.getBoundingClientRect();
        if (bodyRect.height <= 0) return;
        const m = this._getViewportMetrics();
        const vvTop = m.offsetTop || 0;
        const vvBottom = vvTop + (m.height || window.innerHeight || bodyRect.bottom);
        const visibleTop = Math.max(bodyRect.top, vvTop);
        const visibleBottom = Math.min(bodyRect.bottom, vvBottom);
        if (visibleBottom <= visibleTop) return;

        if (elRect.bottom > visibleBottom - 16) {
            modalBody.scrollTop += Math.ceil(elRect.bottom - visibleBottom + 28);
        } else if (elRect.top < visibleTop + 16) {
            modalBody.scrollTop = Math.max(0, modalBody.scrollTop - Math.ceil(visibleTop - elRect.top + 28));
        }
    },

    _syncVisualViewport(reason = '') {
        const overlay = document.getElementById('modal-overlay');
        const modal = document.getElementById('modal');
        if (!overlay || !overlay.classList.contains('active')) return;

        const isDrawer = overlay.classList.contains('sap-drawer-overlay')
            || Boolean(modal && modal.classList.contains('sap-drawer-right'));
        const isDesktop = (typeof window !== 'undefined' ? window.innerWidth : 1024) > 768;

        if (isDrawer || isDesktop) {
            overlay.classList.remove('kb-open');
            overlay.style.removeProperty('--vvh');
            overlay.style.removeProperty('--vv-offset-top');
            this._wasKbOpen = false;
            this._pendingFocusScroll = false;
            return;
        }

        const m = this._getViewportMetrics();
        const curW = window.innerWidth || m.width || 0;
        const docH = Math.max(
            (document.documentElement && document.documentElement.clientHeight) || 0,
            window.innerHeight || 0
        );

        if (!this._baseLayoutHeight || Math.abs(curW - this._baseLayoutWidth) > 40 || reason === 'orientationchange') {
            this._baseLayoutWidth = curW;
            this._baseLayoutHeight = Math.max(docH, m.height || 0);
        } else if (m.scale <= 1.05 && m.height > this._baseLayoutHeight) {
            this._baseLayoutHeight = m.height;
        }

        overlay.style.setProperty('--vvh', `${Math.round(m.height)}px`);
        overlay.style.setProperty('--vv-offset-top', `${Math.max(0, Math.round(m.offsetTop || 0))}px`);

        const kbDelta = Math.max(0, this._baseLayoutHeight - m.height - (m.offsetTop || 0));
        const activeEl = document.activeElement;
        const editableFocused = this._isKeyboardEditable(activeEl);
        const isKbOpen = (m.scale <= 1.05) && (kbDelta > 110 || (editableFocused && kbDelta > 60));

        const justOpenedKb = isKbOpen && !this._wasKbOpen;
        const shouldScrollField = (reason === 'focusin' || this._pendingFocusScroll || justOpenedKb) && editableFocused;

        overlay.classList.toggle('kb-open', isKbOpen);
        this._wasKbOpen = isKbOpen;
        this._pendingFocusScroll = false;

        if (shouldScrollField) {
            this._ensureFocusedFieldVisible(activeEl);
        }
    },

    _scheduleViewportSync(reason = '') {
        if (reason === 'focusin') {
            this._pendingFocusScroll = true;
        }
        if (this._vvRafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._vvRafId);
            this._vvRafId = null;
        }
        if (typeof requestAnimationFrame === 'function') {
            this._vvRafId = requestAnimationFrame(() => {
                this._vvRafId = null;
                this._syncVisualViewport(reason);
            });
        } else {
            this._syncVisualViewport(reason);
        }
    },

    _setupViewportSync() {
        const overlay = document.getElementById('modal-overlay');
        const modal = document.getElementById('modal');
        if (!overlay || !modal) return;

        this._vpSyncActive = true;
        this._wasKbOpen = false;
        this._pendingFocusScroll = false;
        this._baseLayoutWidth = window.innerWidth || 0;
        this._baseLayoutHeight = Math.max(
            (document.documentElement && document.documentElement.clientHeight) || 0,
            window.innerHeight || 0
        );

        this._vvResizeHandler = () => this._scheduleViewportSync('vv-resize');
        this._vvScrollHandler = () => this._scheduleViewportSync('vv-scroll');
        this._winOrientationHandler = () => this._scheduleViewportSync('orientationchange');
        this._modalFocusInHandler = (e) => {
            if (this._isKeyboardEditable(e.target)) {
                this._scheduleViewportSync('focusin');
            }
        };
        this._modalFocusOutHandler = () => this._scheduleViewportSync('focusout');
        this._overlayTouchMoveHandler = (e) => {
            if (e.target === overlay) {
                e.preventDefault();
            }
        };

        if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
            window.visualViewport.addEventListener('resize', this._vvResizeHandler);
            window.visualViewport.addEventListener('scroll', this._vvScrollHandler);
        }
        window.addEventListener('resize', this._vvResizeHandler);
        window.addEventListener('orientationchange', this._winOrientationHandler);
        modal.addEventListener('focusin', this._modalFocusInHandler);
        modal.addEventListener('focusout', this._modalFocusOutHandler);
        overlay.addEventListener('touchmove', this._overlayTouchMoveHandler, { passive: false });

        this._syncVisualViewport('open');
    },

    _teardownViewportSync(opts = {}) {
        const overlay = document.getElementById('modal-overlay');
        const modal = document.getElementById('modal');

        if (this._vvRafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._vvRafId);
            this._vvRafId = null;
        }
        if (this._openFocusTimerId !== null) {
            clearTimeout(this._openFocusTimerId);
            this._openFocusTimerId = null;
        }

        if (window.visualViewport && typeof window.visualViewport.removeEventListener === 'function') {
            if (this._vvResizeHandler) window.visualViewport.removeEventListener('resize', this._vvResizeHandler);
            if (this._vvScrollHandler) window.visualViewport.removeEventListener('scroll', this._vvScrollHandler);
        }
        if (this._vvResizeHandler) window.removeEventListener('resize', this._vvResizeHandler);
        if (this._winOrientationHandler) window.removeEventListener('orientationchange', this._winOrientationHandler);
        if (modal && this._modalFocusInHandler) modal.removeEventListener('focusin', this._modalFocusInHandler);
        if (modal && this._modalFocusOutHandler) modal.removeEventListener('focusout', this._modalFocusOutHandler);
        if (overlay && this._overlayTouchMoveHandler) overlay.removeEventListener('touchmove', this._overlayTouchMoveHandler);

        this._vvResizeHandler = null;
        this._vvScrollHandler = null;
        this._winOrientationHandler = null;
        this._modalFocusInHandler = null;
        this._modalFocusOutHandler = null;
        this._overlayTouchMoveHandler = null;
        this._vpSyncActive = false;
        this._wasKbOpen = false;
        this._pendingFocusScroll = false;

        if (overlay) {
            overlay.classList.remove('kb-open');
            overlay.style.removeProperty('--vvh');
            overlay.style.removeProperty('--vv-offset-top');
        }

        if (!opts.keepScrollLock && document.body) {
            const wasLocked = document.body.classList.contains('modal-open');
            document.body.classList.remove('modal-open');
            if (wasLocked && typeof window.scrollTo === 'function') {
                const curY = window.scrollY || window.pageYOffset || 0;
                if (curY !== this._savedScrollY) {
                    try { window.scrollTo(0, this._savedScrollY); } catch (_) {}
                }
            }
        }
    },

    open(title, bodyHTML) {
        const overlay = document.getElementById('modal-overlay');
        const modal = document.getElementById('modal');
        const modalBody = document.getElementById('modal-body');

        // Idempotent cleanup if opening while another modal is already active
        if (this._vpSyncActive || this._openFocusTimerId !== null) {
            this._teardownViewportSync({ keepScrollLock: true });
        }
        if (modal) modal.classList.remove('sap-modal-xl', 'sap-drawer-right', 'rbt-modal-wide', 'rbt-modal-md', 'rbt-modal-sm', 'surg-modal-wide');
        if (overlay) overlay.classList.remove('sap-drawer-overlay', 'kb-open');

        // Lock background scroll and preserve scrollY on first open
        if (document.body && !document.body.classList.contains('modal-open')) {
            this._savedScrollY = window.scrollY || window.pageYOffset || 0;
            document.body.classList.add('modal-open');
        }

        document.getElementById('modal-title').textContent = title;
        modalBody.innerHTML = bodyHTML;

        // Reset scroll position to top (dòng đầu tiên)
        if (modal) modal.scrollTop = 0;
        if (modalBody) modalBody.scrollTop = 0;

        // U3: Lưu element hiện tại để restore focus khi đóng
        this._triggerElement = document.activeElement;

        overlay.style.removeProperty('display');
        overlay.classList.add('active');
        overlay.setAttribute('aria-hidden', 'false');

        // Setup VisualViewport & keyboard sync
        this._setupViewportSync();

        if (typeof Telemetry !== 'undefined' && typeof Telemetry.track === 'function') {
            const pageKey = (typeof App !== 'undefined' && App.currentPage) ? App.currentPage : '';
            Telemetry.track('modal_open', Telemetry.mapModalTarget(pageKey));
        }

        // P3.3: Esc key — close modal
        if (this._escHandler) document.removeEventListener('keydown', this._escHandler);
        this._escHandler = (e) => {
            if (e.key === 'Escape' && overlay.classList.contains('active')) {
                e.preventDefault();
                this.close();
            }
        };
        document.addEventListener('keydown', this._escHandler);

        // U3: Focus trap — Tab/Shift+Tab vòng trong modal
        if (this._trapHandler) document.removeEventListener('keydown', this._trapHandler);
        this._trapHandler = (e) => {
            if (e.key !== 'Tab' || !overlay.classList.contains('active')) return;
            const m = document.getElementById('modal');
            const focusable = Array.from(
                m.querySelectorAll(
                    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
                )
            ).filter(el => el.offsetParent !== null); // chỉ lấy visible elements
            if (!focusable.length) return;
            const first = focusable[0];
            const last  = focusable[focusable.length - 1];
            if (e.shiftKey) {
                // Shift+Tab: nếu đang ở first thì wrap về last
                if (document.activeElement === first) { e.preventDefault(); last.focus(); }
            } else {
                // Tab: nếu đang ở last thì wrap về first
                if (document.activeElement === last) { e.preventDefault(); first.focus(); }
            }
        };
        document.addEventListener('keydown', this._trapHandler);

        // Move focus & reset scroll về đầu trang sau khi render xong
        this._openFocusTimerId = setTimeout(() => {
            this._openFocusTimerId = null;
            if (!overlay.classList.contains('active')) return;
            if (modal) modal.scrollTop = 0;
            if (modalBody) modalBody.scrollTop = 0;

            const isMobile = window.innerWidth <= 768;
            const form = modalBody.querySelector('form');
            const firstInput = form ? form.querySelector('input:not([type="hidden"]), select, textarea') : null;

            // Auto-save: start if form has data-autosave-key
            if (form && form.dataset.autosaveKey) {
                this._currentFormKey = form.dataset.autosaveKey;
                FormAutoSave.start(this._currentFormKey);
            }

            if (!isMobile && firstInput && (!document.activeElement || !modalBody.contains(document.activeElement))) {
                try { firstInput.focus({ preventScroll: true }); } catch(e) {}
            } else if (isMobile && (!document.activeElement || !modalBody.contains(document.activeElement))) {
                const closeBtn = document.getElementById('modal-close');
                if (closeBtn) try { closeBtn.focus({ preventScroll: true }); } catch(e) {}
            }

            if (modal) modal.scrollTop = 0;
            if (modalBody) modalBody.scrollTop = 0;
            this._syncVisualViewport('post-open');
        }, 50);
    },

    close(force = false) {
        if (!force && typeof RobotSchedulePage !== 'undefined' && typeof RobotSchedulePage.canCloseModal === 'function') {
            try {
                if (!RobotSchedulePage.canCloseModal(false)) return;
            } catch (_) {}
        }
        this._teardownViewportSync({ keepScrollLock: false });
        const modalEl = document.getElementById('modal');
        if (modalEl) modalEl.classList.remove('sap-modal-xl', 'sap-drawer-right', 'rbt-modal-wide', 'rbt-modal-md', 'rbt-modal-sm', 'surg-modal-wide');
        const overlay = document.getElementById('modal-overlay');
        if (overlay) {
            overlay.classList.remove('active', 'sap-drawer-overlay', 'kb-open');
            overlay.setAttribute('aria-hidden', 'true');
        }
        if (typeof SurgeryApprovalPage !== 'undefined' && typeof SurgeryApprovalPage._onModalClosed === 'function') {
            try { SurgeryApprovalPage._onModalClosed(); } catch (_) {}
        }
        if (typeof RobotSchedulePage !== 'undefined' && typeof RobotSchedulePage._onModalClosed === 'function') {
            try { RobotSchedulePage._onModalClosed(); } catch (_) {}
        }
        // Remove any open duplicate or DVKT confirmation sub-dialog
        const dupDialog = document.getElementById('surgery-duplicate-dialog');
        if (dupDialog) {
            try { dupDialog.remove(); } catch (_) {}
        }
        const dvktDialog = document.getElementById('surgery-dvkt-dialog');
        if (dvktDialog) {
            try { dvktDialog.remove(); } catch (_) {}
        }
        // Stop auto-save timer (keep draft — user may reopen)
        if (this._currentFormKey) {
            try { FormAutoSave.stop(this._currentFormKey); } catch (_) {}
            this._currentFormKey = null;
        }
        // Remove Esc handler
        if (this._escHandler) {
            document.removeEventListener('keydown', this._escHandler);
            this._escHandler = null;
        }
        // U3: Remove focus trap handler
        if (this._trapHandler) {
            document.removeEventListener('keydown', this._trapHandler);
            this._trapHandler = null;
        }
        // U3: Restore focus về element trước khi mở modal
        if (this._triggerElement && typeof this._triggerElement.focus === 'function') {
            try { this._triggerElement.focus({ preventScroll: true }); } catch (_) {
                try { this._triggerElement.focus(); } catch (__) {}
            }
            this._triggerElement = null;
        }
    },

    // Call on successful save to discard draft
    clearDraft(formKey) {
        FormAutoSave.discard(formKey);
        this._currentFormKey = null;
    }
};

// ===== TOAST NOTIFICATIONS =====
const Toast = {
    _container: null,
    _queue: [],

    _getContainer() {
        if (!this._container) {
            this._container = document.createElement('div');
            this._container.className = 'toast-container';
            this._container.id = 'toast-container';
            document.body.appendChild(this._container);
        }
        return this._container;
    },

    _iconHtml(type) {
        const map = {
            success: Utils.icon('check', 14) || '✓',
            error: Utils.icon('x', 14) || '✕',
            warning: Utils.icon('alert-triangle', 14) || '!',
            info: Utils.icon('info', 14) || 'i'
        };
        return map[type] || map.info;
    },

    _titles: {
        success: 'Thành công',
        error: 'Lỗi',
        warning: 'Cảnh báo',
        info: 'Thông tin'
    },

    show(message, type = 'info', duration = 4000, title = null) {
        const container = this._getContainer();
        const toast = document.createElement('div');
        toast.className = `toast toast--${type}`;
        toast.style.position = 'relative';

        const displayTitle = title || this._titles[type];

        toast.innerHTML = `
            <div class="toast-icon">${this._iconHtml(type)}</div>
            <div class="toast-body">
                <div class="toast-title">${displayTitle}</div>
                <div class="toast-message">${message}</div>
            </div>
            <button type="button" class="toast-close" aria-label="Đóng thông báo" onclick="this.closest('.toast').remove()">${Utils.icon('x', 14) || '&times;'}</button>
            <div class="toast-progress">
                <div class="toast-progress-bar" style="animation-duration:${duration}ms"></div>
            </div>
        `;

        container.appendChild(toast);

        // Trigger animation
        requestAnimationFrame(() => {
            toast.classList.add('show');
        });

        // Auto remove
        const timer = setTimeout(() => {
            toast.classList.remove('show');
            toast.classList.add('hide');
            setTimeout(() => toast.remove(), 400);
        }, duration);

        // Clear timer if manually closed
        toast.querySelector('.toast-close').addEventListener('click', () => {
            clearTimeout(timer);
        });

        return toast;
    },

    success(message, title) { return this.show(message, 'success', 3500, title); },
    error(message, title) { return this.show(message, 'error', 5000, title); },
    warning(message, title) { return this.show(message, 'warning', 4500, title); },
    info(message, title) { return this.show(message, 'info', 4000, title); }
};

// ===== CONFIRM DIALOG =====
const Confirm = {
    show({ title = 'Xác nhận', message = '', icon = '', type = 'danger', confirmText = 'Xác nhận', cancelText = 'Hủy' } = {}) {
        return new Promise((resolve) => {
            // Remove existing overlay if any
            const existing = document.getElementById('confirm-overlay');
            if (existing) existing.remove();

            const overlay = document.createElement('div');
            overlay.className = 'confirm-overlay';
            overlay.id = 'confirm-overlay';

            const iconClass = type === 'danger' ? 'confirm-icon--danger' :
                              type === 'warning' ? 'confirm-icon--warning' : 'confirm-icon--info';
            const btnClass = type === 'danger' ? 'confirm-btn-danger' : 'confirm-btn-primary';
            const iconHtml = icon
                ? (icon === '🗑️' ? (Utils.icon('trash', 24) || '') : (icon === '⚠' || icon === '⚠️' ? (Utils.icon('alert-triangle', 24) || '') : icon))
                : Utils.icon(type === 'info' ? 'info' : 'alert-triangle', 24);

            overlay.innerHTML = `
                <div class="confirm-dialog">
                    <div class="confirm-icon ${iconClass}">${iconHtml}</div>
                    <div class="confirm-title">${title}</div>
                    <div class="confirm-message">${message}</div>
                    <div class="confirm-actions">
                        <button type="button" class="btn confirm-btn-cancel" id="confirm-cancel">${cancelText}</button>
                        <button type="button" class="btn ${btnClass}" id="confirm-ok">${confirmText}</button>
                    </div>
                </div>
            `;

            document.body.appendChild(overlay);

            // Trigger animation
            requestAnimationFrame(() => overlay.classList.add('show'));

            let finished = false;
            const keyHandler = (e) => {
                if (e.key === 'Escape') finish(false);
                else if (e.key === 'Enter') finish(true);
            };
            const finish = (result) => {
                if (finished) return;
                finished = true;
                document.removeEventListener('keydown', keyHandler);
                overlay.classList.remove('show');
                setTimeout(() => overlay.remove(), 250);
                resolve(result);
            };

            overlay.querySelector('#confirm-cancel').addEventListener('click', () => finish(false));
            overlay.querySelector('#confirm-ok').addEventListener('click', () => finish(true));
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) finish(false);
            });

            document.addEventListener('keydown', keyHandler);
        });
    },

    // Shorthand for delete confirmations
    async delete(itemName) {
        return this.show({
            title: 'Xác nhận xóa',
            message: `Bạn có chắc chắn muốn xóa <strong>${itemName}</strong>?<br>Hành động này không thể hoàn tác.`,
            icon: Utils.icon('trash', 24),
            type: 'danger',
            confirmText: 'Xóa',
            cancelText: 'Giữ lại'
        });
    }
};
