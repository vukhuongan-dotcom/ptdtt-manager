// ===== TEST-MODE TUTORIAL SUPPRESSION (BUG-273) =====
function _isTutorialDisabledByTestFlag() {
    try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem('ptdtt_disable_tutorials') === '1') {
            return true;
        }
        if (typeof window !== 'undefined' && window.location && /(?:^|[?&])noTutorial=1(?:&|$)/.test(window.location.search || '')) {
            return true;
        }
    } catch (_) { /* noop */ }
    return false;
}

// ===== ONBOARDING TOUR =====
const Onboarding = {
    currentStep: 0,
    steps: [
        {
            iconName: 'handshake',
            title: 'Làm Quen Hệ Thống Khoa PT Đại Trực Tràng',
            desc: 'Giao diện được sắp xếp theo tác nghiệp hằng ngày tại khoa: Tổng quan ca bệnh trong ngày, Lịch mổ tuần, Điều phối Robot và Phân công trực.',
            target: '.sidebar-logo',
            position: 'right'
        },
        {
            iconName: 'activity',
            title: 'Lịch Mổ Tuần, Buồng Bệnh & Phân Công',
            desc: 'Mở Lịch mổ tuần để cập nhật ca phẫu thuật trong 7 ngày, theo dõi Báo cáo 7h/16h và đối chiếu lịch trực khoa hằng tuần.',
            target: '[data-page="surgery"]',
            position: 'right'
        },
        {
            iconName: 'search',
            title: 'Tìm Kiếm Nhanh & Mở Lại Hướng Dẫn',
            desc: 'Dùng nút Tìm kiếm để tra nhanh nhân sự, ca mổ, lịch sinh hoạt chuyên môn; bất kỳ lúc nào cần xem lại hướng dẫn, hãy bấm nút Trợ giúp (?).',
            target: '.sidebar-search-btn',
            position: 'right'
        }
    ],

    getSteps() {
        const session = (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') ? Auth.getSession() : null;
        const role = (session?.role || '').toLowerCase();
        const isNurse = role.includes('điều dưỡng') || Number(session?.staffId) === 3;
        const isDoctor = !isNurse && (session?.isAdmin || role.includes('bác sĩ') || role.includes('phó trưởng') || role.includes('trưởng khoa'));
        const roleStep = isDoctor
            ? {
                iconName: 'activity',
                title: 'Tác Nghiệp Phẫu Thuật & Phân Công Hằng Ngày',
                desc: 'Theo dõi Lịch mổ tuần, Điều phối Robot, Duyệt mổ khoa và Báo cáo buồng bệnh 7h/16h; hệ thống cảnh báo khi bác sĩ trùng lịch trực.',
                target: '[data-page="surgery"]',
                position: 'right'
            }
            : (isNurse
                ? {
                    iconName: 'clipboard',
                    title: 'Điểm Danh, Phòng Bệnh & Trực Điều Dưỡng',
                    desc: 'Cập nhật Theo dõi nhân sự hằng ngày, Báo cáo 7h/16h, Sơ đồ phòng bệnh và khối Trực điều dưỡng trong Phân công tuần.',
                    target: '[data-page="reports"]',
                    position: 'right'
                }
                : {
                    iconName: 'bar-chart',
                    title: 'Theo Dõi Lịch Mổ & Công Tác Khoa',
                    desc: 'Xem Tổng quan hằng ngày, Lịch mổ tuần và Lịch sinh hoạt chuyên môn.',
                    target: '[data-page="dashboard"]',
                    position: 'right'
                });
        return [
            {
                iconName: 'handshake',
                title: 'Tổng Quan Khoa PT Đại Trực Tràng',
                desc: 'Màn hình Tổng quan hiển thị quân số đi làm, bệnh nhân nội trú, số ca mổ hôm nay và lịch trực khoa hiện hành.',
                target: '.sidebar-logo',
                position: 'right'
            },
            roleStep,
            {
                iconName: 'search',
                title: 'Tìm Kiếm Nhanh & Nút Xem Lại Hướng Dẫn',
                desc: 'Chạm nút Tìm kiếm để tra nhanh nhân sự, ca mổ và kế hoạch tháng; chạm nút Trợ giúp (?) bất kỳ lúc nào để mở lại hướng dẫn.',
                target: '.sidebar-search-btn',
                position: 'right'
            }
        ];
    },

    // Check if should show onboarding
    shouldShow() {
        if (_isTutorialDisabledByTestFlag()) return false;
        return !localStorage.getItem('ptdtt_onboarding_done');
    },

    // Start the tour
    start() {
        this.steps = this.getSteps();
        this.currentStep = 0;
        this._render();
    },

    close() {
        this.finish();
    },

    // Skip/finish
    finish() {
        localStorage.setItem('ptdtt_onboarding_done', 'true');
        this._cleanup();
    },

    // Go to next step
    next() {
        if (this.currentStep < this.steps.length - 1) {
            this.currentStep++;
            this._render();
        } else {
            this.finish();
            Toast.success('Hoàn thành hướng dẫn! Chúc bạn sử dụng hệ thống hiệu quả.');
        }
    },

    // Go to prev step
    prev() {
        if (this.currentStep > 0) {
            this.currentStep--;
            this._render();
        }
    },

    _render() {
        this._cleanup();
        const step = this.steps[this.currentStep];
        if (!step) return;

        // Find target element
        const target = document.querySelector(step.target);
        const rect = target ? target.getBoundingClientRect() : null;

        // Create overlay
        const overlay = document.createElement('div');
        overlay.id = 'onboarding-overlay';
        overlay.className = 'onboarding-overlay';

        // Spotlight on target
        if (rect) {
            const spotlight = document.createElement('div');
            spotlight.className = 'onboarding-spotlight';
            spotlight.style.top = (rect.top - 6) + 'px';
            spotlight.style.left = (rect.left - 6) + 'px';
            spotlight.style.width = (rect.width + 12) + 'px';
            spotlight.style.height = (rect.height + 12) + 'px';
            overlay.appendChild(spotlight);
        }

        // Tooltip
        const tooltip = document.createElement('div');
        tooltip.className = 'onboarding-tooltip';
        tooltip.innerHTML = `
            <div class="onb-step-icon">${Utils.icon(step.iconName || 'help-circle', 22)}</div>
            <div class="onb-step-title">${step.title}</div>
            <div class="onb-step-desc">${step.desc}</div>
            <div class="onb-progress">
                ${this.steps.map((_, i) => `<div class="onb-progress-dot ${i < this.currentStep ? 'done' : ''} ${i === this.currentStep ? 'active' : ''}"></div>`).join('')}
            </div>
            <div class="onb-step-counter">Bước ${this.currentStep + 1} / ${this.steps.length}</div>
            <div class="onb-actions">
                <button type="button" class="onb-btn onb-btn-skip" onclick="Onboarding.finish()">Bỏ qua</button>
                <div>
                    ${this.currentStep > 0 ? `<button type="button" class="onb-btn onb-btn-prev" onclick="Onboarding.prev()">${Utils.icon('arrow-left', 14)} Trước</button>` : ''}
                    <button type="button" class="onb-btn onb-btn-next" onclick="Onboarding.next()">
                        ${this.currentStep === this.steps.length - 1 ? `${Utils.icon('check', 14)} Hoàn thành` : `Tiếp theo ${Utils.icon('arrow-right', 14)}`}
                    </button>
                </div>
            </div>
        `;

        // Position tooltip
        this._positionTooltip(tooltip, rect, step);

        overlay.appendChild(tooltip);
        document.body.appendChild(overlay);
    },

    _positionTooltip(tooltip, rect, step) {
        if (window.innerWidth <= 768) {
            tooltip.style.left = '12px';
            tooltip.style.right = '12px';
            tooltip.style.width = 'auto';
            tooltip.style.maxWidth = (window.innerWidth - 24) + 'px';
            tooltip.style.bottom = '76px';
            tooltip.style.top = 'auto';
            tooltip.style.transform = 'none';
            return;
        }
        if (rect) {
            const gap = 16;
            if (step.position === 'right') {
                tooltip.style.top = Math.max(12, rect.top - 10) + 'px';
                tooltip.style.left = Math.max(12, rect.right + gap) + 'px';
            } else if (step.position === 'bottom') {
                tooltip.style.top = Math.max(12, rect.bottom + gap) + 'px';
                tooltip.style.left = Math.max(12, rect.left) + 'px';
            }
            requestAnimationFrame(() => {
                const tr = tooltip.getBoundingClientRect();
                if (tr.right > window.innerWidth - 12) {
                    tooltip.style.left = Math.max(12, window.innerWidth - tr.width - 12) + 'px';
                }
                if (tr.left < 12) {
                    tooltip.style.left = '12px';
                }
                if (tr.bottom > window.innerHeight - 12) {
                    tooltip.style.top = Math.max(12, window.innerHeight - tr.height - 12) + 'px';
                }
            });
        } else {
            tooltip.style.top = '50%';
            tooltip.style.left = '50%';
            tooltip.style.transform = 'translate(-50%, -50%)';
        }
    },

    _cleanup() {
        const existing = document.getElementById('onboarding-overlay');
        if (existing) existing.remove();
    }
};

// ===== ICON GUIDE NOTICE (1-WEEK LOGIN ANNOUNCEMENT — FEAT-238) =====
const IconGuideNotice = {
    CAMPAIGN_ID: 'v261121',
    START_AT: '2026-11-21T00:00:00+07:00',
    EXPIRES_AT: '2026-11-28T23:59:59+07:00',
    STORAGE_KEY_GLOBAL: 'ptdtt_icon_guide_v261121_dismissed',
    STORAGE_KEY_PREFIX: 'ptdtt_icon_guide_v261121_dismissed:',
    SESSION_KEY_PREFIX: 'ptdtt_icon_guide_v261121_session:',
    _escHandler: null,

    ITEMS: [
        // Tác nghiệp hằng ngày (8 tab đầu)
        { group: 'daily', page: 'dashboard', name: 'Tổng quan', desc: 'Chỉ số nhanh & lịch trực hôm nay' },
        { group: 'daily', page: 'surgery', name: 'Lịch mổ tuần', desc: 'Lịch phẫu thuật 7 ngày & phân loại ca' },
        { group: 'daily', page: 'robot-schedule', name: 'Điều phối Robot', desc: 'Xếp lịch & quản lý ca mổ Robot' },
        { group: 'daily', page: 'surgery-approval', name: 'Duyệt mổ khoa', desc: 'Trình & phê duyệt hồ sơ tiền phẫu' },
        { group: 'daily', page: 'rooms', name: 'Phòng bệnh', desc: 'Sơ đồ giường & bác sĩ phụ trách' },
        { group: 'daily', page: 'reports', name: 'Báo cáo', desc: 'Sổ giao ban buồng bệnh 7h & 16h' },
        { group: 'daily', page: 'staff-tracking', name: 'Theo dõi NV', desc: 'Chấm công có mặt / vắng mặt hàng ngày' },
        { group: 'daily', page: 'schedule', name: 'Phân công tuần', desc: 'Lịch trực khoa, cấp cứu & công tác tuần' },
        // Quản trị & Học thuật (6 tab sau)
        { group: 'manage', page: 'staff', name: 'Nhân sự', desc: 'Danh bạ & thông tin nhân sự khoa' },
        { group: 'manage', page: 'plans', name: 'Kế hoạch', desc: 'Lịch SHCM & công tác theo tháng' },
        { group: 'manage', page: 'surgery-stats', name: 'Thống kê PT', desc: 'Thống kê ca mổ theo BS & Mô hình bệnh tật (ICD-10, Tuổi, Giới tính)' },
        { group: 'manage', page: 'research', name: 'Sinh hoạt CM', desc: 'Lịch SHCM (nhiều BS/nhóm, chèn & dời lịch có xem trước, Hoàn tác)' },
        { group: 'manage', page: 'conferences', name: 'Hội nghị', desc: 'Hội nghị khoa học & báo cáo viên' },
        { group: 'manage', page: 'nckh', name: 'Nghiên cứu KH', desc: 'Đề tài NCKH & sáng kiến cải tiến' },
    ],

    _getUsername() {
        try {
            if (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') {
                return Auth.getSession()?.username || 'guest';
            }
        } catch (_) { /* noop */ }
        return 'guest';
    },

    isWithinWindow(nowDate) {
        const ts = (nowDate instanceof Date ? nowDate : new Date()).getTime();
        const start = Date.parse(this.START_AT);
        const end = Date.parse(this.EXPIRES_AT);
        return Number.isFinite(ts) && ts >= start && ts <= end;
    },

    isDismissed(username) {
        const user = username || this._getUsername();
        try {
            if (localStorage.getItem(this.STORAGE_KEY_GLOBAL) === '1') return true;
            if (localStorage.getItem(this.STORAGE_KEY_PREFIX + user) === '1') return true;
            if (sessionStorage.getItem(this.SESSION_KEY_PREFIX + user) === '1') return true;
        } catch (_) {
            return false;
        }
        return false;
    },

    clearSessionDismiss(username) {
        const user = username || this._getUsername();
        try {
            sessionStorage.removeItem(this.SESSION_KEY_PREFIX + user);
        } catch (_) { /* noop */ }
    },

    shouldShow(opts = {}) {
        if (_isTutorialDisabledByTestFlag()) return false;
        if (!this.isWithinWindow(opts.now)) return false;
        if (this.isDismissed(opts.username)) return false;
        try {
            if (typeof Auth !== 'undefined' && Auth.getSession()?.mustChangePassword) return false;
            if (typeof Onboarding !== 'undefined' && typeof Onboarding.shouldShow === 'function' && Onboarding.shouldShow()) {
                return false;
            }
        } catch (_) { /* noop */ }
        return true;
    },

    _getVisibleItems() {
        return this.ITEMS.reduce((acc, item) => {
            const navEl = document.getElementById(`nav-${item.page}`);
            if (!navEl) return acc;
            const cs = typeof getComputedStyle === 'function' ? getComputedStyle(navEl) : null;
            if (navEl.style.display === 'none' || (cs && cs.display === 'none' && navEl.getAttribute('data-mobile-pinned') !== '0')) return acc;
            const svg = navEl.querySelector('svg.nav-icon');
            acc.push({ ...item, svgHtml: svg ? svg.outerHTML : '' });
            return acc;
        }, []);
    },

    _renderGroup(label, items) {
        if (!items.length) return '';
        return `
            <div class="ig-group">
                <div class="ig-group-label">${label}</div>
                <div class="ig-grid">
                    ${items.map(it => `
                        <div class="ig-item" data-ig-page="${it.page}">
                            <div class="ig-icon-badge" aria-hidden="true">${it.svgHtml}</div>
                            <div class="ig-text">
                                <div class="ig-name">${it.name}</div>
                                <div class="ig-desc">${it.desc}</div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    },

    open(opts = {}) {
        if (!opts.force && !this.shouldShow(opts)) return false;
        const visibleItems = this._getVisibleItems();
        if (!visibleItems.length) return false;

        this.close({ silent: true });

        const dailyItems = visibleItems.filter(it => it.group === 'daily');
        const manageItems = visibleItems.filter(it => it.group === 'manage');

        const overlay = document.createElement('div');
        overlay.id = 'icon-guide-overlay';
        overlay.className = 'icon-guide-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'ig-modal-title');
        overlay.innerHTML = `
            <div class="ig-dialog">
                <div class="ig-header">
                    <div class="ig-header-main">
                        <span class="ig-badge">MỚI · 21/11 – 28/11</span>
                        <h3 class="ig-title" id="ig-modal-title">Bộ biểu tượng điều hướng mới</h3>
                        <p class="ig-subtitle">Trên điện thoại, thanh đáy hiển thị gọn bằng biểu tượng — nhấn giữ biểu tượng để xem tên mục.</p>
                    </div>
                    <button type="button" class="ig-close-btn" id="ig-close-x" aria-label="Đóng thông báo" onclick="IconGuideNotice.close()">&times;</button>
                </div>
                <div class="ig-body">
                    ${this._renderGroup('Tác nghiệp hằng ngày', dailyItems)}
                    ${this._renderGroup('Quản trị & Học thuật', manageItems)}
                </div>
                <div class="ig-footer">
                    <button type="button" class="ig-btn ig-btn-secondary" id="ig-btn-close" onclick="IconGuideNotice.close()">Đóng</button>
                    <button type="button" class="ig-btn ig-btn-primary" id="ig-btn-dismiss" onclick="IconGuideNotice.dismissPermanently()">Đã hiểu, không hiện lại</button>
                </div>
            </div>
        `;

        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) this.close();
        });

        this._escHandler = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                this.close();
            }
        };
        document.addEventListener('keydown', this._escHandler);

        document.body.appendChild(overlay);
        return true;
    },

    close(opts = {}) {
        if (!opts.silent) {
            try {
                sessionStorage.setItem(this.SESSION_KEY_PREFIX + this._getUsername(), '1');
            } catch (_) { /* noop */ }
        }
        const existing = document.getElementById('icon-guide-overlay');
        if (existing) existing.remove();
        if (this._escHandler) {
            document.removeEventListener('keydown', this._escHandler);
            this._escHandler = null;
        }
    },

    dismissPermanently() {
        const user = this._getUsername();
        try {
            localStorage.setItem(this.STORAGE_KEY_PREFIX + user, '1');
            sessionStorage.setItem(this.SESSION_KEY_PREFIX + user, '1');
        } catch (_) { /* noop */ }
        this.close({ silent: true });
    }
};

// ===== WEEKLY SURGERY SCHEDULE TUTORIAL (FEAT-252 / FEAT-264 · 2-WEEK AUTO-SHOW · ZERO-LOCAL-PHI UI FLAG ONLY) =====
const SurgeryTutorial = {
    CAMPAIGN_ID: 'v261204',
    START_AT: '2026-12-04T00:00:00+07:00',
    EXPIRES_AT: '2026-12-18T23:59:59+07:00',
    STORAGE_KEY_GLOBAL: 'ptdtt_surgery_tutorial_v261204_dismissed',
    STORAGE_KEY_PREFIX: 'ptdtt_surgery_tutorial_v261204_dismissed:',
    SESSION_KEY_PREFIX: 'ptdtt_surgery_tutorial_v261204_session:',
    currentStep: 0,
    _isOpen: false,
    _autoTimer: null,
    _keyHandler: null,
    _repositionHandler: null,
    _stepsCache: [],

    _esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    _getUsername() {
        try {
            if (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') {
                return Auth.getSession()?.username || 'guest';
            }
        } catch (_) { /* noop */ }
        return 'guest';
    },

    isWithinWindow(nowDate) {
        const ts = (nowDate instanceof Date ? nowDate : new Date()).getTime();
        const start = Date.parse(this.START_AT);
        const end = Date.parse(this.EXPIRES_AT);
        return Number.isFinite(ts) && ts >= start && ts <= end;
    },

    isDismissed(username) {
        const user = username || this._getUsername();
        try {
            if (localStorage.getItem(this.STORAGE_KEY_GLOBAL) === '1') return true;
            if (localStorage.getItem(this.STORAGE_KEY_PREFIX + user) === '1') return true;
            if (sessionStorage.getItem(this.SESSION_KEY_PREFIX + user) === '1') return true;
        } catch (_) {
            return false;
        }
        return false;
    },

    clearSessionDismiss(username) {
        const user = username || this._getUsername();
        try {
            sessionStorage.removeItem(this.SESSION_KEY_PREFIX + user);
        } catch (_) { /* noop */ }
    },

    _canEditCurrentWeek() {
        try {
            const weekKey = (typeof SurgeryPage !== 'undefined' && typeof SurgeryPage.getWeekKey === 'function')
                ? SurgeryPage.getWeekKey()
                : null;
            if (typeof canEditSurgery === 'function') {
                return Boolean(canEditSurgery(weekKey));
            }
        } catch (_) { /* noop */ }
        return false;
    },

    shouldAutoShow(opts = {}) {
        if (_isTutorialDisabledByTestFlag()) return false;
        if (typeof App !== 'undefined' && App.currentPage !== 'surgery') return false;
        if (!document.getElementById('surgery-page')) return false;
        if (!opts.ignorePerm && !this._canEditCurrentWeek()) return false;
        if (this.isDismissed(opts.username)) return false;
        try {
            if (typeof Auth !== 'undefined' && Auth.getSession()?.mustChangePassword) return false;
            if (typeof Onboarding !== 'undefined' && typeof Onboarding.shouldShow === 'function' && Onboarding.shouldShow()) {
                return false;
            }
            if (document.getElementById('onboarding-overlay')) return false;
            if (document.getElementById('icon-guide-overlay')) return false;
            if (document.getElementById('surgery-tutorial-overlay')) return false;
            if (document.getElementById('schedule-tutorial-overlay')) return false;
            if (document.getElementById('robot-tutorial-overlay')) return false;
            const modalOverlay = document.getElementById('modal-overlay');
            if (modalOverlay && modalOverlay.classList.contains('active')) return false;
        } catch (_) { /* noop */ }
        return true;
    },

    maybeAutoStart() {
        if (this._autoTimer) {
            clearTimeout(this._autoTimer);
            this._autoTimer = null;
        }
        if (this._isOpen || !this.shouldAutoShow()) return false;
        this._autoTimer = setTimeout(() => {
            this._autoTimer = null;
            if (!this._isOpen && this.shouldAutoShow()) {
                this.start({ auto: true });
            }
        }, 180);
        return true;
    },

    getSteps() {
        return [
            {
                iconName: 'file-text',
                title: 'Bước 1: Bệnh Nhân & Lịch Mổ (Đủ 7 Ngày)',
                desc: 'Bấm "+ Thêm ca mổ" để mở biểu mẫu 3 bước (Thêm mới đi tuần tự; Sửa ca mở khóa cả 3 tab để nhảy tự do). Chọn đủ Thứ 2–CN: ca thường bật công tắc Ca đầu tiên (≤ 1/ngày); ca Robot chọn trực tiếp Thứ tự ca Ca 1 / Ca 2 / Ca 3 (2 phòng Hinotori/ca, Ca 1 tự đánh dấu Ca đầu tiên). Họ tên tự IN HOA tiếng Việt, Năm sinh tự tính Tuổi; không nhập Số nhập viện.',
                targets: ['#surgery-page .surg-header-actions .btn-primary', '#surgery-page .surg-mobile-primary-btn', '#surgery-page .page-header']
            },
            {
                iconName: 'stethoscope',
                title: 'Bước 2: Chẩn Đoán → Phương Pháp → Mã DVKT',
                desc: 'Đi theo luồng thuận tách biệt: chọn hoặc gõ Chẩn đoán (kho 25 chẩn đoán thuần bệnh lý; chỉ hiện gợi ý phương pháp sau khi đã có chẩn đoán) → chọn Phương pháp phẫu thuật đơn lẻ (không lẫn tên bệnh, không gộp bằng dấu /) → chạm 1 trong 5 mã gợi ý Mã DVKT BVBD (Đóng hồi tràng ra da → MO-074; Đóng HMNT đại tràng → MO-SUP-01; NSTH tự ẩn DVKT; Ngoài danh mục cần lý do ≥ 5 ký tự). Bỏ bước Chi tiết kỹ thuật 1 chạm; chỉnh Thời lượng bằng chip hoặc nút −15p/+15p.',
                targets: ['#surg-filter-doc', '#surgery-page .surg-mobile-quick-filters', '#surgery-page .surgery-controls']
            },
            {
                iconName: 'bot',
                title: 'Bước 3: PTV Chính, Robot Hinotori & Lưu Lịch',
                desc: 'Ca thường (Chương trình, Yêu cầu, Bán khẩn) chọn PTV Trong/Ngoài khoa và mở sẵn bắt buộc chọn BS phụ 1; riêng ca Mổ Yêu cầu ẩn 2 công tắc Ca đầu tiên & Mổ sau 16h ở Bước 1 (không xếp làm Ca đầu tiên), cho phép PTV chính trùng ngày Trực khoa và tự động hoàn toàn nhãn nhẹ nhàng >16g theo lịch Trực khoa (trực khoa = >16g & xếp cuối ngày; không trực khoa = bình thường; vẫn chặn cứng Chương trình, Bán khẩn, Robot và toàn bộ BS phụ). Ca Robot ẩn khối BS phụ 1 thường, chỉ dùng Hinotori (2 phòng ≤ 6 ca/ngày, ngưng Da Vinci ca mới), PTV chính hiện hành chỉ TS. BSCKII. Nguyễn Phú Hữu, Phụ 1–4 phân tầng (BS Phú, Quy, Nguyện, Minh Đức, Tuyết Minh, Như Đức, Hoan hỗ trợ cả Phụ 1 & Phụ 2; BS. An chỉ ở Phụ 1; BSNT Minh Khôi hỗ trợ cả Phụ 2 & Phụ 3; Phụ 3 = 6 BSNT năm 2+, Phụ 4 = 4 BSNT năm 1 tùy chọn, chặn chọn trùng) và khóa cứng Trực Khoa. BS. HV Đặng Cẩm Tú chuyển sang vai trò hỗ trợ (ẩn khỏi bộ chọn lịch). Đã tắt chức năng in giấy giới thiệu P.CTXH (A5). Khi lên phòng mổ không làm được Robot, dùng nút "Chuyển đổi PP sau mổ" ngay trong Chi tiết ca / Điều phối Robot (cửa sổ 14 ngày; Ban Chủ nhiệm Khoa có ngoại lệ đối soát ca cũ).',
                targets: ['#surg-tutorial-btn', '#surg-mobile-more-btn', '#surgery-page .surgery-week-grid', '#surgery-page .page-header']
            }
        ];
    },

    _findVisibleTarget(selectors) {
        if (!Array.isArray(selectors)) return null;
        for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
            if (rect.width > 0 && rect.height > 0 && (!cs || (cs.display !== 'none' && cs.visibility !== 'hidden'))) {
                return el;
            }
        }
        return null;
    },

    start(opts = {}) {
        if (this._autoTimer) {
            clearTimeout(this._autoTimer);
            this._autoTimer = null;
        }
        if (!opts.force && !this.shouldAutoShow(opts)) return false;
        if (!document.getElementById('surgery-page')) return false;

        this._stepsCache = this.getSteps();
        this.currentStep = 0;
        this._isOpen = true;
        this._bindGlobalListeners();
        this._renderStep();
        return true;
    },

    goTo(idx) {
        if (!this._isOpen) return;
        const max = Math.max(0, this._stepsCache.length - 1);
        this.currentStep = Math.min(max, Math.max(0, Number(idx) || 0));
        this._renderStep();
    },

    next() {
        if (!this._isOpen) return;
        if (this.currentStep < this._stepsCache.length - 1) {
            this.currentStep++;
            this._renderStep();
        } else {
            this.dismissPermanently();
            if (typeof Toast !== 'undefined' && Toast.success) {
                Toast.success('Đã hoàn thành hướng dẫn nhập Lịch mổ tuần! Bấm "Hướng dẫn" để xem lại bất kỳ lúc nào.');
            }
        }
    },

    prev() {
        if (!this._isOpen) return;
        if (this.currentStep > 0) {
            this.currentStep--;
            this._renderStep();
        }
    },

    close(opts = {}) {
        if (this._autoTimer) {
            clearTimeout(this._autoTimer);
            this._autoTimer = null;
        }
        if (!opts.silent) {
            const user = this._getUsername();
            try {
                localStorage.setItem(this.STORAGE_KEY_PREFIX + user, '1');
                sessionStorage.setItem(this.SESSION_KEY_PREFIX + user, '1');
            } catch (_) { /* noop */ }
        }
        this._isOpen = false;
        this._unbindGlobalListeners();
        const existing = document.getElementById('surgery-tutorial-overlay');
        if (existing) existing.remove();
    },

    dismissPermanently() {
        const user = this._getUsername();
        try {
            localStorage.setItem(this.STORAGE_KEY_PREFIX + user, '1');
            sessionStorage.setItem(this.SESSION_KEY_PREFIX + user, '1');
        } catch (_) { /* noop */ }
        this.close({ silent: true });
    },

    _bindGlobalListeners() {
        this._unbindGlobalListeners();
        this._keyHandler = (e) => {
            if (!this._isOpen) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                this.close();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                this.next();
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                this.prev();
            }
        };
        this._repositionHandler = () => {
            if (this._isOpen) this._positionElements();
        };
        document.addEventListener('keydown', this._keyHandler);
        window.addEventListener('resize', this._repositionHandler);
        window.addEventListener('scroll', this._repositionHandler, { passive: true });
    },

    _unbindGlobalListeners() {
        if (this._keyHandler) {
            document.removeEventListener('keydown', this._keyHandler);
            this._keyHandler = null;
        }
        if (this._repositionHandler) {
            window.removeEventListener('resize', this._repositionHandler);
            window.removeEventListener('scroll', this._repositionHandler);
            this._repositionHandler = null;
        }
    },

    _renderStep() {
        const step = this._stepsCache[this.currentStep];
        if (!step) {
            this.close({ silent: true });
            return;
        }
        const total = this._stepsCache.length;
        const isLast = this.currentStep === total - 1;

        let overlay = document.getElementById('surgery-tutorial-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'surgery-tutorial-overlay';
            overlay.className = 'rbt-tut-overlay surg-tut-overlay';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-labelledby', 'surg-tut-title');
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay || e.target.classList.contains('rbt-tut-backdrop')) {
                    this.close();
                }
            });
            document.body.appendChild(overlay);
        }

        const targetEl = this._findVisibleTarget(step.targets);
        if (targetEl && typeof targetEl.scrollIntoView === 'function') {
            try {
                const tr = targetEl.getBoundingClientRect();
                if (tr.top < 0 || tr.bottom > window.innerHeight) {
                    targetEl.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
                }
            } catch (_) {}
        }

        const dotsHtml = this._stepsCache.map((_, i) => `
            <button type="button"
                class="rbt-tut-dot ${i < this.currentStep ? 'is-done' : ''} ${i === this.currentStep ? 'is-active' : ''}"
                data-surg-tut-dot="${i}"
                aria-label="Chuyển tới bước ${i + 1}"
                onclick="SurgeryTutorial.goTo(${i})"></button>
        `).join('');

        overlay.innerHTML = `
            <div class="rbt-tut-backdrop" aria-hidden="true"></div>
            <div class="rbt-tut-spotlight" id="surg-tut-spotlight" aria-hidden="true"></div>
            <div class="rbt-tut-card" id="surg-tut-card">
                <div class="rbt-tut-card-top">
                    <span class="rbt-tut-badge">HƯỚNG DẪN LỊCH MỔ · Bước ${this.currentStep + 1}/${total}</span>
                    <button type="button" class="rbt-tut-close-x" id="surg-tut-close-x" aria-label="Đóng hướng dẫn" onclick="SurgeryTutorial.close()">&times;</button>
                </div>
                <div class="rbt-tut-heading">
                    <span class="rbt-tut-icon" aria-hidden="true">${Utils.icon(step.iconName || 'help-circle', 20)}</span>
                    <h3 class="rbt-tut-title" id="surg-tut-title">${this._esc(step.title)}</h3>
                </div>
                <p class="rbt-tut-desc">${this._esc(step.desc)}</p>
                <div class="rbt-tut-dots" role="tablist" aria-label="Tiến độ các bước hướng dẫn">${dotsHtml}</div>
                <div class="rbt-tut-footer">
                    <div class="rbt-tut-dismiss-row">
                        <button type="button" class="rbt-tut-btn rbt-tut-btn--ghost" id="surg-tut-close-btn" onclick="SurgeryTutorial.close()">Đóng</button>
                        <button type="button" class="rbt-tut-btn rbt-tut-btn--muted" id="surg-tut-dismiss-btn" onclick="SurgeryTutorial.dismissPermanently()">Đã hiểu, không tự mở lại</button>
                    </div>
                    <div class="rbt-tut-nav-row">
                        ${this.currentStep > 0
                            ? `<button type="button" class="rbt-tut-btn rbt-tut-btn--secondary" id="surg-tut-prev-btn" onclick="SurgeryTutorial.prev()">${Utils.icon('arrow-left', 14)} Trước</button>`
                            : '<span></span>'}
                        <button type="button" class="rbt-tut-btn rbt-tut-btn--primary" id="surg-tut-next-btn" onclick="SurgeryTutorial.next()">
                            ${isLast ? `${Utils.icon('check', 14)} Hoàn tất` : `Tiếp theo ${Utils.icon('arrow-right', 14)}`}
                        </button>
                    </div>
                </div>
            </div>
        `;

        this._positionElements(targetEl);
    },

    _positionElements(explicitTarget) {
        const step = this._stepsCache[this.currentStep];
        const spotlight = document.getElementById('surg-tut-spotlight');
        const card = document.getElementById('surg-tut-card');
        if (!step || !card) return;

        const targetEl = explicitTarget || this._findVisibleTarget(step.targets);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const rect = targetEl ? targetEl.getBoundingClientRect() : null;
        if (vh < 480) {
            card.style.maxHeight = `${Math.max(220, vh - 20)}px`;
            card.style.overflowY = 'auto';
        } else {
            card.style.maxHeight = '';
            card.style.overflowY = '';
        }

        if (spotlight) {
            if (rect && rect.width > 0 && rect.height > 0) {
                const top = Math.max(4, rect.top - 4);
                const left = Math.max(4, rect.left - 4);
                const width = Math.min(vw - left - 4, rect.width + 8);
                const height = Math.min(vh - top - 4, rect.height + 8);
                spotlight.style.display = 'block';
                spotlight.style.top = `${top}px`;
                spotlight.style.left = `${left}px`;
                spotlight.style.width = `${Math.max(24, width)}px`;
                spotlight.style.height = `${Math.max(24, height)}px`;
            } else {
                spotlight.style.display = 'none';
            }
        }

        if (vw <= 768) {
            card.style.left = '12px';
            card.style.right = '12px';
            card.style.width = 'auto';
            card.style.maxWidth = `${Math.max(260, vw - 24)}px`;
            card.style.transform = 'none';
            if (rect && rect.bottom > vh - 260 && rect.top > 250) {
                card.style.top = '12px';
                card.style.bottom = 'auto';
            } else {
                card.style.top = 'auto';
                card.style.bottom = 'calc(12px + env(safe-area-inset-bottom, 0px))';
            }
            return;
        }

        card.style.right = 'auto';
        card.style.bottom = 'auto';
        card.style.width = '420px';
        card.style.maxWidth = `${Math.max(320, vw - 32)}px`;
        card.style.transform = 'none';

        if (!rect) {
            card.style.top = '50%';
            card.style.left = '50%';
            card.style.transform = 'translate(-50%, -50%)';
            return;
        }

        const cRect = card.getBoundingClientRect();
        const cardH = cRect.height || 260;
        const cardW = cRect.width || 420;
        const gap = 14;

        let top = rect.bottom + gap;
        if (top + cardH > vh - 16) {
            const aboveTop = rect.top - cardH - gap;
            top = (aboveTop >= 16 && aboveTop + cardH <= vh - 16)
                ? aboveTop
                : Math.max(16, vh - cardH - 16);
        }
        top = Math.max(16, Math.min(top, vh - cardH - 16));
        let left = Math.min(Math.max(16, rect.left), Math.max(16, vw - cardW - 16));
        card.style.top = `${Math.round(top)}px`;
        card.style.left = `${Math.round(left)}px`;
    }
};

// ===== PERMANENT ROBOT SCHEDULE TUTORIAL (FEAT-243 v3 / FEAT-264 · ZERO-LOCAL-PHI UI FLAG ONLY) =====
const RobotTutorial = {
    STORAGE_KEY_GLOBAL: 'ptdtt_robot_tutorial_v3_dismissed',
    STORAGE_KEY_PREFIX: 'ptdtt_robot_tutorial_v3_dismissed:',
    SESSION_KEY_PREFIX: 'ptdtt_robot_tutorial_v3_session:',
    currentStep: 0,
    _isOpen: false,
    _autoTimer: null,
    _keyHandler: null,
    _repositionHandler: null,
    _stepsCache: [],

    _esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    _getUsername() {
        try {
            if (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') {
                return Auth.getSession()?.username || 'guest';
            }
        } catch (_) { /* noop */ }
        return 'guest';
    },

    isDismissed(username) {
        const user = username || this._getUsername();
        try {
            if (localStorage.getItem(this.STORAGE_KEY_GLOBAL) === '1') return true;
            if (localStorage.getItem(this.STORAGE_KEY_PREFIX + user) === '1') return true;
            if (sessionStorage.getItem(this.SESSION_KEY_PREFIX + user) === '1') return true;
        } catch (_) {
            return false;
        }
        return false;
    },

    clearSessionDismiss(username) {
        const user = username || this._getUsername();
        try {
            sessionStorage.removeItem(this.SESSION_KEY_PREFIX + user);
        } catch (_) { /* noop */ }
    },

    shouldAutoShow(opts = {}) {
        if (_isTutorialDisabledByTestFlag()) return false;
        if (typeof App !== 'undefined' && App.currentPage !== 'robot-schedule') return false;
        if (!document.getElementById('robot-schedule-page')) return false;
        if (typeof RobotSchedulePage === 'undefined' || !RobotSchedulePage._bootstrap) return false;
        if (this.isDismissed(opts.username)) return false;
        try {
            if (typeof Auth !== 'undefined' && Auth.getSession()?.mustChangePassword) return false;
            if (typeof Onboarding !== 'undefined' && typeof Onboarding.shouldShow === 'function' && Onboarding.shouldShow()) {
                return false;
            }
            if (document.getElementById('onboarding-overlay')) return false;
            if (document.getElementById('icon-guide-overlay')) return false;
            if (document.getElementById('surgery-tutorial-overlay')) return false;
            if (document.getElementById('schedule-tutorial-overlay')) return false;
            const modalOverlay = document.getElementById('modal-overlay');
            if (modalOverlay && modalOverlay.classList.contains('active')) return false;
        } catch (_) { /* noop */ }
        return true;
    },

    maybeAutoStart() {
        if (this._autoTimer) {
            clearTimeout(this._autoTimer);
            this._autoTimer = null;
        }
        if (this._isOpen || !this.shouldAutoShow()) return false;
        this._autoTimer = setTimeout(() => {
            this._autoTimer = null;
            if (!this._isOpen && this.shouldAutoShow()) {
                this.start({ auto: true });
            }
        }, 180);
        return true;
    },

    getSteps(perms) {
        const p = perms || (typeof RobotSchedulePage !== 'undefined' && RobotSchedulePage._bootstrap?.permissions) || {};
        const sid = Number(typeof Auth !== 'undefined' && typeof Auth.getSession === 'function' ? Auth.getSession()?.staffId : 0);
        const roleSummary = p.isBcn
            ? 'Ban Chủ nhiệm (Toàn quyền quy trình 5 bước, cấu hình Điều phối & BS tư vấn, phân công Phụ 1–4 & lưu trữ)'
            : (p.isConsultant
                ? 'Bác sĩ tư vấn Robot (TS. Hữu / BS. An / BS. Hậu — Xếp lịch & chốt KQ: Mổ Robot / Chuyển Nội soi / Cân nhắc / Không mổ)'
                : (p.isCoordinator
                    ? 'Điều phối viên Robot (BS Nguyện / BS Hoan: Xếp lịch TV, theo dõi lịch tuần & điều phối Robot/Nội soi)'
                    : (sid === 12
                        ? 'Bác sĩ điều chỉnh lịch Robot & Phụ 1–4 (BS. Tuyết Minh — Đổi thứ tự Ca 1–3, sửa lịch mổ, gán Phụ 1–4 và gửi ca tư vấn)'
                        : (p.canCreateConsult
                            ? 'Bác sĩ khu vực (Gửi ca tư vấn đủ xét nghiệm + Phòng, theo dõi KQ sau TV & cho Xuất viện hẹn nhập lại)'
                            : 'Chỉ xem lịch Robot (Theo dõi lịch mổ tuần; SĐT bệnh nhân tự động ẩn)'))));

        const consultCopy = p.canCreateConsult
            ? 'Bấm "+ Gửi ca tư vấn", chọn nguồn BN (Cấp cứu / Phòng khám — chọn BS hoặc nhập tay), chạm chọn Phòng bệnh, SĐT không bắt buộc và điền đủ xét nghiệm.'
            : 'Chỉ Bác sĩ trong khoa gửi hồ sơ tư vấn mới; ĐD Trưởng và nhân sự khác theo dõi tiến độ.';

        return [
            {
                iconName: 'bot',
                title: 'Quy Trình 5 Bước & Hàng Đợi Việc Của Tôi',
                desc: `Vai trò của bạn: ${roleSummary}. Dùng thanh Việc của tôi và 4 thẻ chỉ số đầu trang để lọc nhanh hàng đợi chờ tư vấn, đã xếp lịch mổ, xuất viện hẹn mổ và đã phẫu thuật.`,
                targets: ['#robot-schedule-page .rbt-header', '#rbt-my-work-bar', '#robot-schedule-page .rbt-kpi-grid']
            },
            {
                iconName: 'stethoscope',
                title: 'Tư Vấn, Xếp Lịch Hinotori & Phụ 1–4 Thống Nhất',
                desc: `${consultCopy} Lịch TV hiển thị ca Sáng/Chiều; khi chốt mổ (Hinotori / chuyển Nội soi) hoặc tạo thẳng ca Robot sẽ mở biểu mẫu 3 bước thống nhất (Hinotori 2 phòng/ca, ≤ 6 ca/ngày, ngưng Da Vinci ca mới, bỏ Số nhập viện). Chọn trực tiếp Thứ tự ca Ca 1 / Ca 2 / Ca 3 ở Bước 1 để đồng bộ cả 3 tab (Lịch mổ tuần, Điều phối Robot, Phân công tuần; Ca 1 tự đánh dấu Ca đầu tiên). PTV chính Robot hiện hành chỉ TS. Hữu; BS Minh có quyền Sửa lịch & đổi thứ tự Ca 1–3, cùng Ban Chủ nhiệm bấm "Phụ 1–4" mở thẳng Bước 3 (BS Phú, Quy, Nguyện, Minh Đức, Tuyết Minh, Như Đức, Hoan chọn được cả Phụ 1 & Phụ 2; BS. An chỉ ở Phụ 1; BSNT Minh Khôi chọn được cả Phụ 2 & Phụ 3; Phụ 3 = 6 BSNT năm 2+, Phụ 4 = 4 BSNT năm 1 tùy chọn, chống trùng). Khi lên phòng mổ không thực hiện được Robot, bấm "Đổi PP thực tế" để chuyển sang Nội soi / Mổ mở đồng bộ 2 chiều sang Lịch mổ tuần & Thống kê (cửa sổ 14 ngày, BCN có ngoại lệ).`,
                targets: ['#robot-schedule-page .rbt-subtabs-wrap', '#robot-schedule-page .rbt-consult-split', '#robot-schedule-page .rbt-header']
            },
            {
                iconName: 'clipboard',
                title: 'Theo Dõi Phòng, Hẹn Nhập Lại & Copy Lịch Zalo',
                desc: 'Chức năng in giấy giới thiệu P.CTXH (A5) trên tab Điều phối Robot đã tắt. Có thể cho xuất viện hẹn nhập lại mà vẫn giữ lịch mổ, hoặc "Copy lịch TV Zalo" (không kèm SĐT); bấm nút Trợ giúp (?) bất kỳ lúc nào để xem lại.',
                targets: ['#robot-schedule-page [data-rbt-action="copy_zalo_consult"]', '#robot-schedule-page [data-rbt-action="open_mobile_menu"]', '#robot-schedule-page .rbt-header']
            }
        ];
    },

    _findVisibleTarget(selectors) {
        if (!Array.isArray(selectors)) return null;
        for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
            if (rect.width > 0 && rect.height > 0 && (!cs || (cs.display !== 'none' && cs.visibility !== 'hidden'))) {
                return el;
            }
        }
        return null;
    },

    start(opts = {}) {
        if (this._autoTimer) {
            clearTimeout(this._autoTimer);
            this._autoTimer = null;
        }
        if (!opts.force && !this.shouldAutoShow(opts)) return false;
        if (!document.getElementById('robot-schedule-page')) return false;

        this._stepsCache = this.getSteps(opts.perms);
        this.currentStep = 0;
        this._isOpen = true;
        this._bindGlobalListeners();
        this._renderStep();
        return true;
    },

    goTo(idx) {
        if (!this._isOpen) return;
        const max = Math.max(0, this._stepsCache.length - 1);
        this.currentStep = Math.min(max, Math.max(0, Number(idx) || 0));
        this._renderStep();
    },

    next() {
        if (!this._isOpen) return;
        if (this.currentStep < this._stepsCache.length - 1) {
            this.currentStep++;
            this._renderStep();
        } else {
            this.dismissPermanently();
            if (typeof Toast !== 'undefined' && Toast.success) {
                Toast.success('Đã hoàn thành hướng dẫn Điều phối Robot! Bấm "Hướng dẫn" để xem lại bất kỳ lúc nào.');
            }
        }
    },

    prev() {
        if (!this._isOpen) return;
        if (this.currentStep > 0) {
            this.currentStep--;
            this._renderStep();
        }
    },

    close(opts = {}) {
        if (this._autoTimer) {
            clearTimeout(this._autoTimer);
            this._autoTimer = null;
        }
        if (!opts.silent) {
            const user = this._getUsername();
            try {
                localStorage.setItem(this.STORAGE_KEY_PREFIX + user, '1');
                sessionStorage.setItem(this.SESSION_KEY_PREFIX + user, '1');
            } catch (_) { /* noop */ }
        }
        this._isOpen = false;
        this._unbindGlobalListeners();
        const existing = document.getElementById('robot-tutorial-overlay');
        if (existing) existing.remove();
    },

    dismissPermanently() {
        const user = this._getUsername();
        try {
            localStorage.setItem(this.STORAGE_KEY_PREFIX + user, '1');
            sessionStorage.setItem(this.SESSION_KEY_PREFIX + user, '1');
        } catch (_) { /* noop */ }
        this.close({ silent: true });
    },

    _bindGlobalListeners() {
        this._unbindGlobalListeners();
        this._keyHandler = (e) => {
            if (!this._isOpen) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                this.close();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                this.next();
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                this.prev();
            }
        };
        this._repositionHandler = () => {
            if (this._isOpen) this._positionElements();
        };
        document.addEventListener('keydown', this._keyHandler);
        window.addEventListener('resize', this._repositionHandler);
        window.addEventListener('scroll', this._repositionHandler, { passive: true });
    },

    _unbindGlobalListeners() {
        if (this._keyHandler) {
            document.removeEventListener('keydown', this._keyHandler);
            this._keyHandler = null;
        }
        if (this._repositionHandler) {
            window.removeEventListener('resize', this._repositionHandler);
            window.removeEventListener('scroll', this._repositionHandler);
            this._repositionHandler = null;
        }
    },

    _renderStep() {
        const step = this._stepsCache[this.currentStep];
        if (!step) {
            this.close({ silent: true });
            return;
        }
        const total = this._stepsCache.length;
        const isLast = this.currentStep === total - 1;

        let overlay = document.getElementById('robot-tutorial-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'robot-tutorial-overlay';
            overlay.className = 'rbt-tut-overlay';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-labelledby', 'rbt-tut-title');
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay || e.target.classList.contains('rbt-tut-backdrop')) {
                    this.close();
                }
            });
            document.body.appendChild(overlay);
        }

        const targetEl = this._findVisibleTarget(step.targets);
        if (targetEl && typeof targetEl.scrollIntoView === 'function') {
            try {
                const tr = targetEl.getBoundingClientRect();
                if (tr.top < 0 || tr.bottom > window.innerHeight) {
                    targetEl.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
                }
            } catch (_) {}
        }

        const dotsHtml = this._stepsCache.map((_, i) => `
            <button type="button"
                class="rbt-tut-dot ${i < this.currentStep ? 'is-done' : ''} ${i === this.currentStep ? 'is-active' : ''}"
                data-rbt-tut-dot="${i}"
                aria-label="Chuyển tới bước ${i + 1}"
                onclick="RobotTutorial.goTo(${i})"></button>
        `).join('');

        overlay.innerHTML = `
            <div class="rbt-tut-backdrop" aria-hidden="true"></div>
            <div class="rbt-tut-spotlight" id="rbt-tut-spotlight" aria-hidden="true"></div>
            <div class="rbt-tut-card" id="rbt-tut-card">
                <div class="rbt-tut-card-top">
                    <span class="rbt-tut-badge">HƯỚNG DẪN MỔ ROBOT · Bước ${this.currentStep + 1}/${total}</span>
                    <button type="button" class="rbt-tut-close-x" id="rbt-tut-close-x" aria-label="Đóng hướng dẫn" onclick="RobotTutorial.close()">&times;</button>
                </div>
                <div class="rbt-tut-heading">
                    <span class="rbt-tut-icon" aria-hidden="true">${Utils.icon(step.iconName || 'help-circle', 20)}</span>
                    <h3 class="rbt-tut-title" id="rbt-tut-title">${this._esc(step.title)}</h3>
                </div>
                <p class="rbt-tut-desc">${this._esc(step.desc)}</p>
                <div class="rbt-tut-dots" role="tablist" aria-label="Tiến độ các bước hướng dẫn">${dotsHtml}</div>
                <div class="rbt-tut-footer">
                    <div class="rbt-tut-dismiss-row">
                        <button type="button" class="rbt-tut-btn rbt-tut-btn--ghost" id="rbt-tut-close-btn" onclick="RobotTutorial.close()">Đóng</button>
                        <button type="button" class="rbt-tut-btn rbt-tut-btn--muted" id="rbt-tut-dismiss-btn" onclick="RobotTutorial.dismissPermanently()">Đã hiểu, không tự mở lại</button>
                    </div>
                    <div class="rbt-tut-nav-row">
                        ${this.currentStep > 0
                            ? `<button type="button" class="rbt-tut-btn rbt-tut-btn--secondary" id="rbt-tut-prev-btn" onclick="RobotTutorial.prev()">${Utils.icon('arrow-left', 14)} Trước</button>`
                            : '<span></span>'}
                        <button type="button" class="rbt-tut-btn rbt-tut-btn--primary" id="rbt-tut-next-btn" onclick="RobotTutorial.next()">
                            ${isLast ? `${Utils.icon('check', 14)} Hoàn tất` : `Tiếp theo ${Utils.icon('arrow-right', 14)}`}
                        </button>
                    </div>
                </div>
            </div>
        `;

        this._positionElements(targetEl);
    },

    _positionElements(explicitTarget) {
        const step = this._stepsCache[this.currentStep];
        const spotlight = document.getElementById('rbt-tut-spotlight');
        const card = document.getElementById('rbt-tut-card');
        if (!step || !card) return;

        const targetEl = explicitTarget || this._findVisibleTarget(step.targets);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const rect = targetEl ? targetEl.getBoundingClientRect() : null;
        if (vh < 480) {
            card.style.maxHeight = `${Math.max(220, vh - 20)}px`;
            card.style.overflowY = 'auto';
        } else {
            card.style.maxHeight = '';
            card.style.overflowY = '';
        }

        if (spotlight) {
            if (rect && rect.width > 0 && rect.height > 0) {
                const top = Math.max(4, rect.top - 4);
                const left = Math.max(4, rect.left - 4);
                const width = Math.min(vw - left - 4, rect.width + 8);
                const height = Math.min(vh - top - 4, rect.height + 8);
                spotlight.style.display = 'block';
                spotlight.style.top = `${top}px`;
                spotlight.style.left = `${left}px`;
                spotlight.style.width = `${Math.max(24, width)}px`;
                spotlight.style.height = `${Math.max(24, height)}px`;
            } else {
                spotlight.style.display = 'none';
            }
        }

        if (vw <= 768) {
            card.style.left = '12px';
            card.style.right = '12px';
            card.style.width = 'auto';
            card.style.maxWidth = `${Math.max(260, vw - 24)}px`;
            card.style.transform = 'none';
            if (rect && rect.bottom > vh - 260 && rect.top > 250) {
                card.style.top = '12px';
                card.style.bottom = 'auto';
            } else {
                card.style.top = 'auto';
                card.style.bottom = 'calc(12px + env(safe-area-inset-bottom, 0px))';
            }
            return;
        }

        card.style.right = 'auto';
        card.style.bottom = 'auto';
        card.style.width = '420px';
        card.style.maxWidth = `${Math.max(320, vw - 32)}px`;
        card.style.transform = 'none';

        if (!rect) {
            card.style.top = '50%';
            card.style.left = '50%';
            card.style.transform = 'translate(-50%, -50%)';
            return;
        }

        const cRect = card.getBoundingClientRect();
        const cardH = cRect.height || 260;
        const cardW = cRect.width || 420;
        const gap = 14;

        let top = rect.bottom + gap;
        if (top + cardH > vh - 16) {
            const aboveTop = rect.top - cardH - gap;
            top = (aboveTop >= 16 && aboveTop + cardH <= vh - 16)
                ? aboveTop
                : Math.max(16, vh - cardH - 16);
        }
        top = Math.max(16, Math.min(top, vh - cardH - 16));
        let left = Math.min(Math.max(16, rect.left), Math.max(16, vw - cardW - 16));
        card.style.top = `${Math.round(top)}px`;
        card.style.left = `${Math.round(left)}px`;
    }
};

// ===== PERMANENT WEEKLY DUTY SCHEDULE TUTORIAL (FEAT-264 / FEAT-265 · BS MINH & BCN AUTO-SHOW · ZERO-LOCAL-PHI) =====
const ScheduleTutorial = {
    STORAGE_KEY_GLOBAL: 'ptdtt_schedule_tutorial_v2_dismissed',
    STORAGE_KEY_PREFIX: 'ptdtt_schedule_tutorial_v2_dismissed:',
    SESSION_KEY_PREFIX: 'ptdtt_schedule_tutorial_v2_session:',
    currentStep: 0,
    _isOpen: false,
    _autoTimer: null,
    _keyHandler: null,
    _repositionHandler: null,
    _stepsCache: [],

    _esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    _getUsername() {
        try {
            if (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') {
                return Auth.getSession()?.username || 'guest';
            }
        } catch (_) { /* noop */ }
        return 'guest';
    },

    isDismissed(username) {
        const user = username || this._getUsername();
        try {
            if (localStorage.getItem(this.STORAGE_KEY_GLOBAL) === '1') return true;
            if (localStorage.getItem(this.STORAGE_KEY_PREFIX + user) === '1') return true;
            if (sessionStorage.getItem(this.SESSION_KEY_PREFIX + user) === '1') return true;
        } catch (_) {
            return false;
        }
        return false;
    },

    clearSessionDismiss(username) {
        const user = username || this._getUsername();
        try {
            sessionStorage.removeItem(this.SESSION_KEY_PREFIX + user);
        } catch (_) { /* noop */ }
    },

    _isAutoTargetUser() {
        try {
            return typeof Auth !== 'undefined' && typeof Auth.canEditRobotAssistants === 'function' && Boolean(Auth.canEditRobotAssistants());
        } catch (_) {
            return false;
        }
    },

    shouldAutoShow(opts = {}) {
        if (_isTutorialDisabledByTestFlag()) return false;
        if (typeof App !== 'undefined' && App.currentPage !== 'schedule') return false;
        if (!document.getElementById('schedule-page')) return false;
        if (!opts.ignorePerm && !this._isAutoTargetUser()) return false;
        if (this.isDismissed(opts.username)) return false;
        try {
            if (typeof Auth !== 'undefined' && Auth.getSession()?.mustChangePassword) return false;
            if (typeof Onboarding !== 'undefined' && typeof Onboarding.shouldShow === 'function' && Onboarding.shouldShow()) {
                return false;
            }
            if (document.getElementById('onboarding-overlay')) return false;
            if (document.getElementById('icon-guide-overlay')) return false;
            if (document.getElementById('robot-tutorial-overlay')) return false;
            if (document.getElementById('surgery-tutorial-overlay')) return false;
            const modalOverlay = document.getElementById('modal-overlay');
            if (modalOverlay && modalOverlay.classList.contains('active')) return false;
        } catch (_) { /* noop */ }
        return true;
    },

    maybeAutoStart() {
        if (this._autoTimer) {
            clearTimeout(this._autoTimer);
            this._autoTimer = null;
        }
        if (this._isOpen || !this.shouldAutoShow()) return false;
        this._autoTimer = setTimeout(() => {
            this._autoTimer = null;
            if (!this._isOpen && this.shouldAutoShow()) {
                this.start({ auto: true });
            }
        }, 180);
        return true;
    },

    getSteps() {
        const session = (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') ? Auth.getSession() : null;
        const sid = Number(session?.staffId || 0);
        const canEditRobot = this._isAutoTargetUser();
        const roleIntro = sid === 12
            ? 'Chào BS. Tuyết Minh — Bạn phụ trách phân công bác sĩ hàng tuần (Mổ 12 ô/ngày, 2 kíp Thứ 7 5 BSNT/kíp) và Phụ 1–4 ca mổ Robot.'
            : (canEditRobot
                ? 'Ban Chủ nhiệm Khoa — Toàn quyền lập lịch phân công tuần (10 BSNT trực 2/ngày, Mổ 12 ô) & điều phối Phụ 1–4 Robot.'
                : (sid === 3
                    ? 'Điều dưỡng Trưởng — Phụ trách khối Trực Đ.D; lưu lịch an toàn, không ghi đè dữ liệu mổ Robot.'
                    : 'Chế độ xem lịch tuần — Theo dõi lịch trực khoa, phòng khám, ca Robot và xuất ảnh.'));

        return [
            {
                iconName: 'calendar',
                title: 'Lập Bảng Phân Công Tuần Theo Vai Trò',
                desc: `${roleIntro} Thanh công cụ dính (sticky) gom điều hướng tuần, nút "Sao chép", "Hoàn tác" và "Lưu lịch" (Ctrl/Cmd+S, tự cảnh báo khi rời trang chưa lưu). Hàng Mổ tự thu gọn ô trống và có nút "+ Thêm hàng"; lịch điều dưỡng tách biệt an toàn.`,
                targets: ['#schedule-page .schedule-nav', '#schedule-page .schedule-table-wrap', '#schedule-page .page-header']
            },
            {
                iconName: 'bot',
                title: 'Bảng Mổ Robot Hinotori & Đối Chiếu Trực',
                desc: 'Bảng cuối trang đồng bộ các ca Robot Hinotori chính thức (2 phòng ≤ 6 ca/ngày, ngưng Da Vinci ca mới; nhãn lịch sử giữ nguyên cho ca cũ). Trùng Trực khoa sẽ khóa cứng không cho chọn; trùng Trực BV hiện cảnh báo vàng nhưng vẫn cho lưu. Trên Phân công tuần, xếp Trực khoa trùng ca mổ trong giờ hoặc phụ mổ sẽ hiện cảnh báo mềm ngược (ca Mổ Yêu cầu đã gắn >16g không bị cảnh báo).',
                targets: ['#schedule-page .robot-surgery-card', '#schedule-page .sched-robot-mobile-summary', '#schedule-page .page-header']
            },
            {
                iconName: 'save',
                title: 'Phân Công Phụ 1–4 (Bước 3), Xuất Ảnh Zalo & Xem Lại Hướng Dẫn',
                desc: 'Bấm "Phụ 1–4" để mở thẳng Bước 3 của biểu mẫu mổ thống nhất (mở khóa đủ 3 tab, phân tầng P1/P2, P3 = 6 BSNT năm 2+, P4 = 4 BSNT năm 1 tùy chọn), bấm "Lưu lịch" và "Robot" để xuất ảnh gửi Zalo. Hướng dẫn chỉ tự mở lần đầu — bấm "Hướng dẫn" (hoặc menu "⋮") để xem lại.',
                targets: ['#sched-tutorial-btn', '#export-robot-btn', '#sched-mobile-more-btn', '#schedule-page .page-header']
            }
        ];
    },

    _findVisibleTarget(selectors) {
        if (!Array.isArray(selectors)) return null;
        for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
            if (rect.width > 0 && rect.height > 0 && (!cs || (cs.display !== 'none' && cs.visibility !== 'hidden'))) {
                return el;
            }
        }
        return null;
    },

    start(opts = {}) {
        if (this._autoTimer) {
            clearTimeout(this._autoTimer);
            this._autoTimer = null;
        }
        if (!opts.force && !this.shouldAutoShow(opts)) return false;
        if (!document.getElementById('schedule-page')) return false;

        this._stepsCache = this.getSteps();
        this.currentStep = 0;
        this._isOpen = true;
        this._bindGlobalListeners();
        this._renderStep();
        return true;
    },

    goTo(idx) {
        if (!this._isOpen) return;
        const max = Math.max(0, this._stepsCache.length - 1);
        this.currentStep = Math.min(max, Math.max(0, Number(idx) || 0));
        this._renderStep();
    },

    next() {
        if (!this._isOpen) return;
        if (this.currentStep < this._stepsCache.length - 1) {
            this.currentStep++;
            this._renderStep();
        } else {
            this.dismissPermanently();
            if (typeof Toast !== 'undefined' && Toast.success) {
                Toast.success('Đã hoàn thành hướng dẫn Phân công tuần! Bấm "Hướng dẫn" để xem lại bất kỳ lúc nào.');
            }
        }
    },

    prev() {
        if (!this._isOpen) return;
        if (this.currentStep > 0) {
            this.currentStep--;
            this._renderStep();
        }
    },

    close(opts = {}) {
        if (this._autoTimer) {
            clearTimeout(this._autoTimer);
            this._autoTimer = null;
        }
        if (!opts.silent) {
            const user = this._getUsername();
            try {
                localStorage.setItem(this.STORAGE_KEY_PREFIX + user, '1');
                sessionStorage.setItem(this.SESSION_KEY_PREFIX + user, '1');
            } catch (_) { /* noop */ }
        }
        this._isOpen = false;
        this._unbindGlobalListeners();
        const existing = document.getElementById('schedule-tutorial-overlay');
        if (existing) existing.remove();
    },

    dismissPermanently() {
        const user = this._getUsername();
        try {
            localStorage.setItem(this.STORAGE_KEY_PREFIX + user, '1');
            sessionStorage.setItem(this.SESSION_KEY_PREFIX + user, '1');
        } catch (_) { /* noop */ }
        this.close({ silent: true });
    },

    _bindGlobalListeners() {
        this._unbindGlobalListeners();
        this._keyHandler = (e) => {
            if (!this._isOpen) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                this.close();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                this.next();
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                this.prev();
            }
        };
        this._repositionHandler = () => {
            if (this._isOpen) this._positionElements();
        };
        document.addEventListener('keydown', this._keyHandler);
        window.addEventListener('resize', this._repositionHandler);
        window.addEventListener('scroll', this._repositionHandler, { passive: true });
    },

    _unbindGlobalListeners() {
        if (this._keyHandler) {
            document.removeEventListener('keydown', this._keyHandler);
            this._keyHandler = null;
        }
        if (this._repositionHandler) {
            window.removeEventListener('resize', this._repositionHandler);
            window.removeEventListener('scroll', this._repositionHandler);
            this._repositionHandler = null;
        }
    },

    _renderStep() {
        const step = this._stepsCache[this.currentStep];
        if (!step) {
            this.close({ silent: true });
            return;
        }
        const total = this._stepsCache.length;
        const isLast = this.currentStep === total - 1;

        let overlay = document.getElementById('schedule-tutorial-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'schedule-tutorial-overlay';
            overlay.className = 'rbt-tut-overlay sched-tut-overlay';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-labelledby', 'sched-tut-title');
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay || e.target.classList.contains('rbt-tut-backdrop')) {
                    this.close();
                }
            });
            document.body.appendChild(overlay);
        }

        const targetEl = this._findVisibleTarget(step.targets);
        if (targetEl && typeof targetEl.scrollIntoView === 'function') {
            try {
                const tr = targetEl.getBoundingClientRect();
                if (tr.top < 0 || tr.bottom > window.innerHeight) {
                    targetEl.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
                }
            } catch (_) {}
        }

        const dotsHtml = this._stepsCache.map((_, i) => `
            <button type="button"
                class="rbt-tut-dot ${i < this.currentStep ? 'is-done' : ''} ${i === this.currentStep ? 'is-active' : ''}"
                data-sched-tut-dot="${i}"
                aria-label="Chuyển tới bước ${i + 1}"
                onclick="ScheduleTutorial.goTo(${i})"></button>
        `).join('');

        overlay.innerHTML = `
            <div class="rbt-tut-backdrop" aria-hidden="true"></div>
            <div class="rbt-tut-spotlight" id="sched-tut-spotlight" aria-hidden="true"></div>
            <div class="rbt-tut-card" id="sched-tut-card">
                <div class="rbt-tut-card-top">
                    <span class="rbt-tut-badge">HƯỚNG DẪN PHÂN CÔNG TUẦN · Bước ${this.currentStep + 1}/${total}</span>
                    <button type="button" class="rbt-tut-close-x" id="sched-tut-close-x" aria-label="Đóng hướng dẫn" onclick="ScheduleTutorial.close()">&times;</button>
                </div>
                <div class="rbt-tut-heading">
                    <span class="rbt-tut-icon" aria-hidden="true">${Utils.icon(step.iconName || 'help-circle', 20)}</span>
                    <h3 class="rbt-tut-title" id="sched-tut-title">${this._esc(step.title)}</h3>
                </div>
                <p class="rbt-tut-desc">${this._esc(step.desc)}</p>
                <div class="rbt-tut-dots" role="tablist" aria-label="Tiến độ các bước hướng dẫn">${dotsHtml}</div>
                <div class="rbt-tut-footer">
                    <div class="rbt-tut-dismiss-row">
                        <button type="button" class="rbt-tut-btn rbt-tut-btn--ghost" id="sched-tut-close-btn" onclick="ScheduleTutorial.close()">Đóng</button>
                        <button type="button" class="rbt-tut-btn rbt-tut-btn--muted" id="sched-tut-dismiss-btn" onclick="ScheduleTutorial.dismissPermanently()">Đã hiểu, không tự mở lại</button>
                    </div>
                    <div class="rbt-tut-nav-row">
                        ${this.currentStep > 0
                            ? `<button type="button" class="rbt-tut-btn rbt-tut-btn--secondary" id="sched-tut-prev-btn" onclick="ScheduleTutorial.prev()">${Utils.icon('arrow-left', 14)} Trước</button>`
                            : '<span></span>'}
                        <button type="button" class="rbt-tut-btn rbt-tut-btn--primary" id="sched-tut-next-btn" onclick="ScheduleTutorial.next()">
                            ${isLast ? `${Utils.icon('check', 14)} Hoàn tất` : `Tiếp theo ${Utils.icon('arrow-right', 14)}`}
                        </button>
                    </div>
                </div>
            </div>
        `;

        this._positionElements(targetEl);
    },

    _positionElements(explicitTarget) {
        const step = this._stepsCache[this.currentStep];
        const spotlight = document.getElementById('sched-tut-spotlight');
        const card = document.getElementById('sched-tut-card');
        if (!step || !card) return;

        const targetEl = explicitTarget || this._findVisibleTarget(step.targets);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const rect = targetEl ? targetEl.getBoundingClientRect() : null;
        if (vh < 480) {
            card.style.maxHeight = `${Math.max(220, vh - 20)}px`;
            card.style.overflowY = 'auto';
        } else {
            card.style.maxHeight = '';
            card.style.overflowY = '';
        }

        if (spotlight) {
            if (rect && rect.width > 0 && rect.height > 0) {
                const top = Math.max(4, rect.top - 4);
                const left = Math.max(4, rect.left - 4);
                const width = Math.min(vw - left - 4, rect.width + 8);
                const height = Math.min(vh - top - 4, rect.height + 8);
                spotlight.style.display = 'block';
                spotlight.style.top = `${top}px`;
                spotlight.style.left = `${left}px`;
                spotlight.style.width = `${Math.max(24, width)}px`;
                spotlight.style.height = `${Math.max(24, height)}px`;
            } else {
                spotlight.style.display = 'none';
            }
        }

        if (vw <= 768) {
            card.style.left = '12px';
            card.style.right = '12px';
            card.style.width = 'auto';
            card.style.maxWidth = `${Math.max(260, vw - 24)}px`;
            card.style.transform = 'none';
            if (rect && rect.bottom > vh - 260 && rect.top > 250) {
                card.style.top = '12px';
                card.style.bottom = 'auto';
            } else {
                card.style.top = 'auto';
                card.style.bottom = 'calc(12px + env(safe-area-inset-bottom, 0px))';
            }
            return;
        }

        card.style.right = 'auto';
        card.style.bottom = 'auto';
        card.style.width = '420px';
        card.style.maxWidth = `${Math.max(320, vw - 32)}px`;
        card.style.transform = 'none';

        if (!rect) {
            card.style.top = '50%';
            card.style.left = '50%';
            card.style.transform = 'translate(-50%, -50%)';
            return;
        }

        const cRect = card.getBoundingClientRect();
        const cardH = cRect.height || 260;
        const cardW = cRect.width || 420;
        const gap = 14;

        let top = rect.bottom + gap;
        if (top + cardH > vh - 16) {
            const aboveTop = rect.top - cardH - gap;
            top = (aboveTop >= 16 && aboveTop + cardH <= vh - 16)
                ? aboveTop
                : Math.max(16, vh - cardH - 16);
        }
        top = Math.max(16, Math.min(top, vh - cardH - 16));
        let left = Math.min(Math.max(16, rect.left), Math.max(16, vw - cardW - 16));
        card.style.top = `${Math.round(top)}px`;
        card.style.left = `${Math.round(left)}px`;
    }
};

if (typeof window !== 'undefined') {
    window.SurgeryTutorial = SurgeryTutorial;
    window.RobotTutorial = RobotTutorial;
    window.ScheduleTutorial = ScheduleTutorial;
}
