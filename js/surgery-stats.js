// ===== SURGERY STATISTICS & SURGEON DASHBOARD PAGE =====
const SurgeryStatsPage = {
    period: 'all', // week | month | quarter | year | all (default all for comprehensive profile)
    offset: 0, // 0 = current, -1 = previous, 1 = next, etc.
    activeTab: 'radar', // 'radar' (Dashboard BS & Radar) | 'summary' (Tổng hợp toàn khoa) | 'disease_model' (Mô hình bệnh tật)
    dmMalignancyFilter: 'all', // 'all' | 'malignant' | 'suspected' | 'benign'
    dmGenderFilter: 'all', // 'all' | 'male' | 'female' | 'unknown'
    dmSelectedIcd: null,
    dmMobileSection: 'icd', // 'icd' | 'charts' | 'monthly'
    dmSearch: '',
    dmSort: 'count', // 'count' | 'mis' | 'robot'
    _dmSheetState: null,
    _dmLastSummary: null,
    expandedDoctor: null, // id of the doctor whose detail is shown in summary table
    primaryDoctorId: 'dept_total', // Default: Toàn khoa (Tổng số ca tuyệt đối)
    compareDoctorId: 'none', // Default: Luôn để trống (Không so sánh)
    roleScope: 'main', // 'main' (Mổ chính) | 'assist' (Phụ mổ) | 'all' (Tất cả tham gia)
    radarScaleMode: 'pct', // 'pct' (Theo tỷ trọng %) | 'count' (Theo số ca tuyệt đối)
    showAllLogbookCases: false, // false = 100 cases, true = all cases
    logbookSearch: '', // search query
    logbookFilterAxis: 'all', // 'all' | 'colon' | 'rectal' | 'proctology' | 'stoma' | 'hernia_wall' | 'upper_gi_combined' | 'unclassified'
    logbookFilterSubAxis: 'all',
    logbookFilterApproach: 'all', // 'all' | 'noisoi' | 'mo' | 'robot' | 'nsth'
    logbookFilterType: 'all', // 'all' | 'chuongtrinh' | 'yeucau' | 'bankhan' | 'robot'
    summaryCohortFilter: 'all', // 'all' | 'internal_attending' | 'internal_trainee' | 'external'
    _mobileCompareOpen: false,
    _classifyDetailCache: new Map(),
    _catalogRerenderPending: false,

    _ico(name, size = 15, extraClass = '') {
        return (typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg(name, size, extraClass) : '');
    },

    _ensureCatalogAndRerender() {
        if (typeof SurgeryPage === 'undefined' || typeof SurgeryPage._ensureProcedureCatalog !== 'function') return;
        if (SurgeryPage._procedureCatalogCache || this._catalogRerenderPending) return;
        this._catalogRerenderPending = true;
        SurgeryPage._ensureProcedureCatalog()
            .then((cat) => {
                this._catalogRerenderPending = false;
                if (cat && typeof App !== 'undefined' && App.currentPage === 'surgery-stats' && App.renderCurrentPage) {
                    App.renderCurrentPage();
                }
            })
            .catch(() => {
                this._catalogRerenderPending = false;
            });
    },

    setSummaryCohortFilter(filter) {
        this.summaryCohortFilter = filter || 'all';
        this.expandedDoctor = null;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    toggleShowAllCases() {
        this.showAllLogbookCases = !this.showAllLogbookCases;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    setRoleScope(scope) {
        this.roleScope = scope;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    setRadarScaleMode(mode) {
        this.radarScaleMode = mode;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    setLogbookSearch(val) {
        this.logbookSearch = val;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
            const input = document.getElementById('sstats-logbook-search-input');
            if (input && typeof input.focus === 'function') {
                input.focus();
                const len = (input.value || '').length;
                if (typeof input.setSelectionRange === 'function') {
                    input.setSelectionRange(len, len);
                }
            }
        }
    },

    setLogbookFilterAxis(axis) {
        this.logbookFilterAxis = axis;
        this.logbookFilterSubAxis = 'all';
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
            const el = document.getElementById('sstats-logbook-section');
            if (el && axis !== 'all') {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }
    },

    setLogbookFilterSubAxis(subAxis) {
        this.logbookFilterSubAxis = subAxis;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    setLogbookFilterApproach(app) {
        this.logbookFilterApproach = app;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    setLogbookFilterType(type) {
        this.logbookFilterType = type;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    resetLogbookFilters() {
        this.logbookSearch = '';
        this.logbookFilterAxis = 'all';
        this.logbookFilterSubAxis = 'all';
        this.logbookFilterApproach = 'all';
        this.logbookFilterType = 'all';
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    // 6 Trục Năng Lực Lâm Sàng Chuẩn Hóa Khoa PTĐTT — BV Bình Dân (2026)
    // 100% Tiếng Việt chuẩn lâm sàng, không hiển thị tiếng Anh trong ngoặc
    CLINICAL_AXES: {
        colon: {
            id: 'colon',
            label: '1. Phẫu thuật Đại tràng',
            sublabel: 'Cắt ĐT Sigma, ĐT Phải, ĐT Trái, Toàn bộ ĐT',
            get color() { return Utils.cssVar('--chart-2') || '#3492D3'; },
            icon: '🩺',
            desc: 'Cắt đại tràng phải, trái, sigma, toàn phần, CME/D3, làm lại miệng nối'
        },
        rectal: {
            id: 'rectal',
            label: '2. Phẫu thuật Trực tràng',
            sublabel: 'Cắt trước / LAR, Miles / APR, Cắt u tại chỗ',
            get color() { return Utils.cssVar('--chart-1') || '#333C83'; },
            icon: '🎯',
            desc: 'Cắt trước thấp LAR, TME, Miles, TaTME, cắt u qua ngả hậu môn, TAMIS'
        },
        proctology: {
            id: 'proctology',
            label: '3. Hậu môn – Sàn chậu',
            sublabel: 'Trĩ, Rò / Áp xe, Nứt kẽ, Sa sàn chậu',
            get color() { return Utils.cssVar('--chart-3') || '#41822E'; },
            icon: '🩹',
            desc: 'Trĩ Longo/Milligan-Morgan, Rò hậu môn / LIFT / Seton, Nứt kẽ, Áp xe, Sa sàn chậu'
        },
        stoma: {
            id: 'stoma',
            label: '4. Đóng & Mở Hậu môn nhân tạo',
            sublabel: 'Đóng HMNT / Hồi tràng, Mở / Sửa HMNT',
            get color() { return Utils.cssVar('--chart-5') || '#EC3E6D'; },
            icon: '🔄',
            desc: 'Đóng hồi tràng ra da, tái lập lưu thông ruột, mở / sửa HMNT'
        },
        hernia_wall: {
            id: 'hernia_wall',
            label: '5. Thoát vị & Phục hồi Thành bụng',
            sublabel: 'Thoát vị bẹn TAPP/TEP, Mổ mở, Thoát vị vết mổ / rốn',
            get color() { return Utils.cssVar('--chart-4') || '#D97706'; },
            icon: '🛡️',
            desc: 'Thoát vị bẹn TAPP/TEP, Lichtenstein, thoát vị thành bụng, vết mổ, rốn, khe hoành'
        },
        upper_gi_combined: {
            id: 'upper_gi_combined',
            label: '6. Tiêu hóa trên, Gan mật & Phối hợp',
            sublabel: 'Dạ dày, Ruột non, Túi mật, Cấp cứu bụng',
            get color() { return Utils.cssVar('--chart-6') || '#1878B4'; },
            icon: '🔬',
            desc: 'Dạ dày, GIST, ruột non, cắt túi mật, đường mật, ruột thừa, cấp cứu bụng, thám sát phúc mạc'
        }
    },

    UNCLASSIFIED_AXIS: {
        id: 'unclassified',
        label: '⚠️ Chưa phân loại / Ngoại khoa khác cần rà soát',
        sublabel: 'Thủ thuật ngoài tiêu hóa, bướu mỡ, tiết niệu, cần rà soát',
        color: '#94a3b8',
        icon: '⚠️',
        desc: 'Các bản ghi thủ thuật ngoài tiêu hóa/thành bụng hoặc thiếu thông tin'
    },

    SUB_AXIS_MAP: {
        colon: {
            colon_sigmoid: 'Cắt ĐT Sigma',
            colon_right: 'Cắt ĐT Phải / Manh tràng',
            colon_left: 'Cắt ĐT Trái',
            colon_other_combined: 'Cắt toàn bộ ĐT / ESD / Khác'
        },
        rectal: {
            rectal_lar_tme: 'Cắt trước / LAR / TME',
            rectal_miles_apr: 'Phẫu thuật Miles / APR',
            rectal_local_other: 'Cắt u/polyp TT qua ngả HM / Khác'
        },
        proctology: {
            procto_hemorrhoid: 'Trĩ Longo / Milligan-Morgan / Laser',
            procto_fistula_abscess: 'Rò hậu môn / Áp xe / LIFT / Seton',
            procto_other_pelvic: 'Nứt / Hẹp HM / Sa sàn chậu / Khác'
        },
        stoma: {
            stoma_reversal: 'Đóng HMNT / Đóng hồi tràng / Tái lập lưu thông',
            stoma_creation_revision: 'Mở / Làm / Sửa / Tạo hình HMNT'
        },
        hernia_wall: {
            hernia_inguinal_open: 'Thoát vị bẹn mổ mở',
            hernia_inguinal_mis: 'Thoát vị bẹn PTNS TAPP/TEP',
            hernia_ventral_diaphragm_other: 'Thoát vị thành bụng / vết mổ / rốn / khe hoành'
        },
        upper_gi_combined: {
            upper_gi_stomach_smallbowel: 'Dạ dày – Ruột non – GIST',
            upper_gi_biliary: 'Túi mật – Đường mật – Gan',
            upper_gi_acute_combined: 'Ruột thừa – Cấp cứu bụng – Thám sát'
        },
        unclassified: {
            unclassified_other: 'Thủ thuật ngoài tiêu hóa / thành bụng',
            unclassified_empty: 'Bản ghi thiếu thông tin'
        }
    },

    getSubAxisLabel(axisKey, subKey) {
        if (!subKey) return '—';
        if (axisKey && this.SUB_AXIS_MAP[axisKey] && this.SUB_AXIS_MAP[axisKey][subKey]) {
            return this.SUB_AXIS_MAP[axisKey][subKey];
        }
        for (const map of Object.values(this.SUB_AXIS_MAP)) {
            if (map && map[subKey]) return map[subKey];
        }
        return subKey;
    },

    // Helper: chuẩn hóa ID bác sĩ sang chuỗi hoặc null
    normId(id) {
        if (id === null || id === undefined) return null;
        const s = String(id).trim();
        return s === '' ? null : s;
    },

    // Filter: BCN khoa + Bác sĩ chính + Bác sĩ học viên (BSNT) + External doctors + Departed
    getEligibleDoctors() {
        const staff = Store.getAll('staff') || [];
        const internal = staff.filter(s =>
            (s.role && (s.role.includes('Bác sĩ') || s.role.includes('BS') || s.role.includes('Trưởng khoa') || s.role.includes('Phó trưởng khoa'))) &&
            !s.role.includes('Điều dưỡng')
        ).map(d => {
            const role = d.role || '';
            const isTrainee = role.includes('học viên') || role.includes('BSNT');
            return {
                ...d,
                name: d.name || d.code || `BS #${d.id}`,
                cohortType: isTrainee ? 'internal_trainee' : 'internal_attending',
                isExternal: false,
                isDeparted: false
            };
        });

        const external = (Store.getAll('externalDoctors') || []).map(d => ({
            ...d,
            name: d.name || d.code || `BS #${d.id}`,
            role: d.position || d.role || 'BS ngoài khoa',
            cohortType: 'external',
            isExternal: true,
            isDeparted: false
        }));

        const departed = (Store.getAll('departedStaff') || []).map(d => ({
            ...d,
            name: d.name || d.code || `BS #${d.id}`,
            role: 'Đã chuyển/nghỉ',
            cohortType: 'historical_departed',
            isExternal: false,
            isDeparted: true
        }));

        return [...internal, ...external, ...departed];
    },

    // Get date range for current period + offset
    getDateRange() {
        if (this.period === 'all') {
            return this._getAllTimeRange();
        }

        const now = new Date();
        let start, end;

        if (this.period === 'week') {
            const day = now.getDay();
            start = new Date(now);
            start.setDate(now.getDate() - (day === 0 ? 6 : day - 1) + (this.offset * 7));
            start.setHours(0, 0, 0, 0);
            end = new Date(start);
            end.setDate(start.getDate() + 6);
            end.setHours(23, 59, 59, 999);
        } else if (this.period === 'month') {
            const targetMonth = now.getMonth() + this.offset;
            start = new Date(now.getFullYear(), targetMonth, 1);
            end = new Date(now.getFullYear(), targetMonth + 1, 0, 23, 59, 59, 999);
        } else if (this.period === 'quarter') {
            const currentQ = Math.floor(now.getMonth() / 3);
            const baseMonth = currentQ * 3 + this.offset * 3;
            start = new Date(now.getFullYear(), baseMonth, 1);
            end = new Date(now.getFullYear(), baseMonth + 3, 0, 23, 59, 59, 999);
        } else if (this.period === 'year') {
            const targetYear = now.getFullYear() + this.offset;
            start = new Date(targetYear, 0, 1);
            end = new Date(targetYear, 11, 31, 23, 59, 59, 999);
        }

        return { start, end };
    },

    _getAllTimeRange() {
        const all = SurgeryPage.getAllSurgeries() || [];
        const now = new Date();
        const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        if (all.length === 0) {
            return { start: new Date(now.getFullYear(), 0, 1), end: todayEnd };
        }
        // Thống kê toàn bộ chỉ tính tới ngày hiện tại, không tính xa hơn
        const todayStr = this.getTodayStr();
        const pastSurgeries = all.filter(s => s && s.date && s.date <= todayStr);
        if (pastSurgeries.length === 0) {
            return { start: new Date(now.getFullYear(), 0, 1), end: todayEnd };
        }
        const sortedDates = pastSurgeries.map(s => s.date).sort();
        const [sy, sm, sd] = sortedDates[0].split('-').map(Number);
        const start = new Date(sy || now.getFullYear(), (sm || 1) - 1, sd || 1, 0, 0, 0, 0);
        const end = todayEnd;
        return { start, end };
    },

    getTodayStr() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    },

    formatDateStr(d) {
        if (!d || typeof d.getFullYear !== 'function' || isNaN(d.getTime())) return '';
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    },

    getPeriodLabel() {
        if (this.period === 'all') {
            const { start, end } = this._getAllTimeRange();
            const fmt = d => `${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()}`;
            return `Toàn bộ (${fmt(start)} — ${fmt(end)})`;
        }

        const { start, end } = this.getDateRange();

        if (this.period === 'week') {
            return `Tuần ${start.getDate()}/${start.getMonth()+1} — ${end.getDate()}/${end.getMonth()+1}/${end.getFullYear()}`;
        } else if (this.period === 'month') {
            return `Tháng ${start.getMonth()+1}/${start.getFullYear()}`;
        } else if (this.period === 'quarter') {
            const q = Math.floor(start.getMonth() / 3) + 1;
            return `Quý ${q}/${start.getFullYear()}`;
        } else {
            return `Năm ${start.getFullYear()}`;
        }
    },

    getSurgeriesInRange() {
        const all = SurgeryPage.getAllSurgeries() || [];
        const todayStr = this.getTodayStr();
        if (this.period === 'all') {
            return all.filter(s => s && s.date && s.date <= todayStr);
        }
        const { start, end } = this.getDateRange();
        const startStr = this.formatDateStr(start);
        const endStr = this.formatDateStr(end);
        const effectiveEndStr = (endStr > todayStr) ? todayStr : endStr;
        return all.filter(s => s && s.date && s.date >= startStr && s.date <= effectiveEndStr);
    },

    getScheduledFutureCount() {
        const all = SurgeryPage.getAllSurgeries() || [];
        const todayStr = this.getTodayStr();
        if (this.period === 'all') {
            return all.filter(s => s && s.date && s.date > todayStr).length;
        }
        const { start, end } = this.getDateRange();
        const endStr = this.formatDateStr(end);
        return all.filter(s => s && s.date && s.date > todayStr && s.date <= endStr).length;
    },

    getPatientRoom(patientName) { // eslint-disable-line no-unused-vars
        return '—';
    },

    // ===== THUẬT TOÁN PHÂN LOẠI 6 TRỤC NĂNG LỰC LÂM SÀNG PHẪU THUẬT (CLASSIFIER v2.0) =====
    normalizeClinicalText(str) {
        return String(str || '')
            .normalize('NFC')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .replace(/thóat/g, 'thoát')
            .replace(/đòng hồi tràng/g, 'đóng hồi tràng')
            .replace(/hartman\b/g, 'hartmann')
            .replace(/polype|polip/g, 'polyp')
            .replace(/comdyloma/g, 'condyloma')
            .replace(/carcimatosis/g, 'carcinomatosis')
            .replace(/apxe|áp-xe/g, 'áp xe')
            .replace(/phẫu thật/g, 'phẫu thuật')
            .replace(/qua ngả hậu môn/g, 'qua ngã hậu môn')
            .trim();
    },

    /**
     * Phân loại chi tiết ca mổ thành { axis, subAxis, tags }
     * Thứ tự ưu tiên tất định P0 -> P7, phân hoạch nghiêm ngặt 6 trục + unclassified
     */
    classifySurgeryDetail(s) {
        if (!s) return { axis: 'unclassified', subAxis: 'unclassified_empty', tags: [] };
        const cache = this._classifyDetailCache || (this._classifyDetailCache = new Map());
        const key = `${s.approachType || ''}\0${s.method || ''}\0${s.diagnosis || ''}`;
        const hit = cache.get(key);
        if (hit) return hit;
        const res = this._classifySurgeryDetailUncached(s);
        if (cache.size > 8000) cache.clear();
        cache.set(key, res);
        return res;
    },

    _classifySurgeryDetailUncached(s) {
        if (!s) return { axis: 'unclassified', subAxis: 'unclassified_empty', tags: [] };
        const method = this.normalizeClinicalText(s.method);
        const diag = this.normalizeClinicalText(s.diagnosis);
        if (!method && !diag) {
            return { axis: 'unclassified', subAxis: 'unclassified_empty', tags: [] };
        }
        const text = `${method} | ${diag}`;
        const tags = [];

        // Secondary/concurrent procedure tags (non-exclusive)
        if (['hmnt', 'hậu môn nhân tạo', 'hậu môn tạm', 'hồi tràng ra da', 'đóng hồi tràng', 'mở hồi tràng', 'hartmann reversal', 'tái lập lưu thông'].some(k => text.includes(k))) {
            tags.push('tag_stoma');
        }
        if (['thoát vị', 'hernia', 'tapp', 'tep', 'lichtenstein', 'ipom', 'phục hồi thành bụng', 'phục hồi thành bẹn', 'phục hồi khe hoành'].some(k => text.includes(k))) {
            tags.push('tag_hernia');
        }
        if (['túi mật', 'cholecystectomy', 'sỏi mật', 'ống mật chủ'].some(k => text.includes(k))) {
            tags.push('tag_biliary');
        }
        if (['ruột thừa', 'appendectomy'].some(k => text.includes(k))) {
            tags.push('tag_appendix');
        }

        const isReversalOp = method.includes('reversal') || method.includes('tái lập lưu thông') || method.includes('lập lại lưu thông');
        const hasMajorResection = !isReversalOp && [
            'cắt đại tràng', 'cắt trước thấp', 'cắt trước', 'cắt cực thấp', 'cắt trực tràng', 'miles', 'cắt cụt',
            'lar', 'tme', 'tatme', 'cắt toàn bộ đại tràng', 'cắt nửa đại tràng', 'cắt đoạn đại tràng', 'colectomy',
            'phẫu thuật hartmann', 'mổ hartmann', 'ptns hartmann', 'mổ mở hartmann'
        ].some(k => method.includes(k));

        // Priority 1: Trục 4 — Đóng & Mở Hậu môn nhân tạo (stoma)
        const isStomaOp = (
            (method.includes('đóng') && ['hồi tràng', 'hmnt', 'hậu môn nhân tạo', 'hậu môn tạm', 'đại tràng', 'lỗ mở', 'ruột', 'mổ'].some(k => method.includes(k))) ||
            isReversalOp ||
            (method.includes('phẫu thuật đóng') && ['hmnt', 'hồi tràng', 'hậu môn nhân tạo', 'hậu môn tạm'].some(k => text.includes(k))) ||
            ((method.includes('mở') || method.includes('làm') || method.includes('chuyển lưu')) &&
             ['hồi tràng', 'hmnt', 'hậu môn nhân tạo', 'hậu môn tạm'].some(k => method.includes(k)) && !hasMajorResection) ||
            ['sửa hmnt', 'sửa lại hmnt', 'sửa hậu môn nhân tạo', 'tạo hình hmnt', 'tạo hình hậu môn nhân tạo', 'chăm sóc hmnt', 'đặt lại hmnt', 'hạ lưu', 'sa hậu môn nhân tạo', 'sa hmnt'].some(k => method.includes(k) || (diag.includes(k) && !method.includes('phục hồi thành bụng') && !method.includes('ipom')))
        );

        if (isStomaOp && !hasMajorResection) {
            const isRev = method.includes('đóng') || isReversalOp;
            return { axis: 'stoma', subAxis: isRev ? 'stoma_reversal' : 'stoma_creation_revision', tags };
        }

        // Transanal excision/biopsy of rectal tumor/polyp -> belongs to Rectal (Axis 2), not Proctology (Axis 3)
        const isRectalLesionTransanal =
            ['qua ngã hậu môn', 'tamis', 'tem', 'esd'].some(k => method.includes(k)) &&
            ['trực tràng', 'lst-ng trực tràng'].some(k => text.includes(k)) &&
            !['trĩ', 'rò hậu môn', 'nứt hậu môn', 'sa trực tràng', 'sa hậu môn trực tràng', 'vách trực tràng âm đạo', 'rò âm đạo - trực tràng'].some(k => text.includes(k));

        // Priority 2: Trục 3 — Hậu môn – Sàn chậu (proctology)
        const isProctologyOp = !isRectalLesionTransanal && (
            [
                'trĩ', 'longo', 'milligan', 'ferguson', 'khâu treo trĩ', 'thắt trĩ', 'triệt mạch trĩ', 'thd',
                'rò hậu môn', 'fistula', 'fistulotomy', 'fistulectomy', 'lift', 'seton', 'cột dây thun',
                'mô xơ đường rò', 'cắt mô xơ', 'cắt đường rò', 'nứt kẽ', 'nứt hậu môn', 'cắt cơ thắt', 'cơ thắt trong hậu môn',
                'áp xe hậu môn', 'áp xe quanh hậu môn', 'áp xe cạnh hậu môn', 'áp xe cạnh trái hậu môn', 'áp xe cạnh phải hậu môn',
                'polyp hậu môn', 'polyp và da thừa', 'u nhú hậu môn', 'condyloma',
                'sùi mào gà', 'da thừa hậu môn', 'đốt u sùi', 'rò âm đạo - trực tràng', 'rò trực tràng',
                'sa trực tràng', 'sa hậu môn trực tràng', 'sa sàn chậu', 'delorme', 'altemeier', 'thiersch', 'rectopexy', 'cố định trực tràng', 'cố định sàn chậu',
                'cắt polyp qua ngã hậu môn', 'cắt u qua ngã hậu môn',
                'cùng cụt', 'rò cùng cụt', 'xoang cùng cụt', 'xoang tổ lông', 'xoang lông', 'pilonidal', 'nang tổ lông',
                'cắt u mỡ quanh hậu môn', 'cắt u mỡ hậu môn', 'dẫn lưu áp xe hậu môn', 'polyp ống hậu môn',
                'thắt trĩ qua nội soi', 'tiêm xơ trĩ', 'hẹp hậu môn', 'tạo hình ống hậu môn', 'tạo hình hậu môn', 'nong hậu môn', 'vách trực tràng âm đạo'
            ].some(k => method.includes(k)) ||
            (
                [
                    'trĩ', 'rò hậu môn', 'rò cạnh hậu môn', 'rò cạnh trái hậu môn', 'rò cạnh phải hậu môn',
                    'nứt kẽ', 'nứt hậu môn', 'áp xe quanh hậu môn', 'áp xe hậu môn', 'áp xe cạnh hậu môn', 'áp xe cạnh trái hậu môn', 'áp xe cạnh phải hậu môn',
                    'sa trực tràng', 'sa hậu môn trực tràng', 'sa sàn chậu', 'condyloma', 'sùi mào gà',
                    'xoang cùng cụt', 'rò cùng cụt', 'xoang tổ lông', 'xoang lông', 'nang tổ lông', 'polyp ống hậu môn', 'polyp hậu môn',
                    'hẹp hậu môn', 'rò vùng mông', 'u nang mông', 'áp xe tầng sinh môn', 'u mỡ cạnh trái hậu môn', 'u mỡ cạnh phải hậu môn', 'u mỡ quanh hậu môn'
                ].some(k => diag.includes(k)) &&
                !hasMajorResection &&
                !['k trực tràng', 'k đại tràng', 'ung thư đại tràng', 'ung thư trực tràng', 'u ác trực tràng', 'u ác đại tràng'].some(k => diag.includes(k))
            )
        );

        if (isProctologyOp && !hasMajorResection) {
            let subAxis = 'procto_other_pelvic';
            if (['trĩ', 'longo', 'milligan', 'ferguson', 'thd'].some(k => text.includes(k))) {
                subAxis = 'procto_hemorrhoid';
            } else if (['rò hậu môn', 'rò cạnh', 'áp xe', 'lift', 'seton', 'fistul'].some(k => text.includes(k))) {
                subAxis = 'procto_fistula_abscess';
            }
            return { axis: 'proctology', subAxis, tags };
        }

        // Priority 3: Trục 5 — Thoát vị & Phục hồi Thành bụng (hernia_wall)
        const isHerniaWallOp = (
            [
                'thoát vị bẹn', 'thoát vị thành bụng', 'thoát vị vết mổ', 'thoát vị đùi', 'thoát vị rốn',
                'thoát vị hoành', 'thoát vị khe hoành', 'thoát vị hông lưng', 'thoát vị cạnh hậu môn nhân tạo', 'thoát vị quanh hmnt',
                'phục hồi thành bụng', 'phục hồi thành bẹn', 'phục hồi rốn', 'phục hồi cơ hoành', 'phục hồi khe hoành', 'phục hồi hông lưng',
                'tapp', 'tep', 'lichtenstein', 'ipom', 'shouldice', 'bassini',
                'nang ống phúc tinh mạc', 'nang nước thừng tinh', 'nang thừng tinh', 'nang vùng bẹn',
                'u thành bụng', 'u mỡ thành bụng', 'áp xe thành bụng'
            ].some(k => method.includes(k)) ||
            (
                [
                    'thoát vị bẹn', 'thoát vị thành bụng', 'thoát vị rốn', 'thoát vị hoành', 'thoát vị khe hoành',
                    'thoát vị vết mổ', 'thoát vị đùi', 'thoát vị hông lưng', 'thoát vị cạnh hậu môn nhân tạo', 'thoát vị quanh hmnt',
                    'nang ống phúc tinh mạc', 'nang nước thừng tinh', 'nang thừng tinh', 'nang vùng bẹn', 'u thành bụng', 'u mỡ thành bụng'
                ].some(k => diag.includes(k)) &&
                !hasMajorResection &&
                !['k trực tràng', 'k đại tràng', 'ung thư đại tràng', 'ung thư trực tràng'].some(k => diag.includes(k))
            )
        );

        if (isHerniaWallOp && !hasMajorResection) {
            let subAxis = 'hernia_ventral_diaphragm_other';
            const isInguinal = ['bẹn', 'đùi', 'tapp', 'tep', 'lichtenstein', 'phúc tinh mạc', 'thừng tinh'].some(k => text.includes(k));
            if (isInguinal && (['tapp', 'tep', 'ptns', 'nội soi', 'robot'].some(k => method.includes(k)) || (s.approachType === 'noisoi' || s.approachType === 'robot'))) {
                subAxis = 'hernia_inguinal_mis';
            } else if (isInguinal) {
                subAxis = 'hernia_inguinal_open';
            }
            return { axis: 'hernia_wall', subAxis, tags };
        }

        // Method-First Guard for Explicit Upper GI / Biliary / Adnexal Procedures
        const isExplicitNonColorectalMethod = [
            'túi mật', 'cholecystectomy', 'sỏi mật', 'ống mật chủ', 'ercp', 'nang gan', 'cắt gan',
            'cắt dạ dày', 'cắt bán phần dưới dạ dày', 'khâu lỗ thủng dạ dày', 'mở thông dạ dày', 'nối vị tràng',
            'cắt ruột non', 'cắt đoạn ruột non', 'mở hỗng tràng', 'mở thông hỗng tràng', 'cắt u hỗng tràng',
            'cắt lách', 'cắt buồng trứng', 'cắt u buồng trứng', 'cắt phần phụ', 'cắt tử cung', 'cắt ruột thừa',
            'esd dạ dày', 'esd thực quản', 'esd tá tràng', 'gỡ dính'
        ].some(k => method.includes(k)) && !hasMajorResection && !method.includes('đại tràng') && !method.includes('trực tràng');

        if (isExplicitNonColorectalMethod) {
            let subAxis = 'upper_gi_acute_combined';
            if (['túi mật', 'cholecystectomy', 'sỏi mật', 'ống mật chủ', 'ercp', 'nang gan', 'cắt gan'].some(k => text.includes(k))) {
                subAxis = 'upper_gi_biliary';
            } else if (['dạ dày', 'tá tràng', 'thực quản', 'tâm vị', 'môn vị', 'hang vị', 'thân vị', 'ruột non', 'hỗng tràng', 'hồi tràng', 'gist', 'nối vị tràng'].some(k => text.includes(k))) {
                subAxis = 'upper_gi_stomach_smallbowel';
            }
            return { axis: 'upper_gi_combined', subAxis, tags };
        }

        // Priority 4: Trục 2 — Phẫu thuật Trực tràng (rectal)
        const isRectalOp = isRectalLesionTransanal || (
            [
                'cắt trước thấp', 'cắt trước cực thấp', 'cắt cực thấp', 'cắt trước', 'lar', 'tme', 'miles', 'apr',
                'cắt cụt trực tràng', 'cắt trực tràng', 'cắt đoạn trực tràng',
                'tatme', 'tamis', 'tem', 'bảo tồn cơ thắt', 'gian cơ thắt', 'isr', 'pull-through', 'pull through',
                'kraske', 'mason', 'cắt u trực tràng', 'phẫu thuật nội soi cắt u trực tràng', 'sinh thiết u qua ngã hậu môn',
                'sinh thiết qua ngã hậu môn', 'nong miệng nối trực tràng', 'cắt polyp trực tràng'
            ].some(k => method.includes(k)) ||
            (
                [
                    'k trực tràng', 'u ác trực tràng', 'u ác của trực tràng', 'u ác tính của trực tràng',
                    'u trực tràng', 'k ống hậu môn', 'carcinoma trực tràng', 'ung thư trực tràng',
                    'polyp trực tràng', 'u dưới niêm trực tràng', 'polyp lớn trực tràng', 'u lst-ng trực tràng',
                    'gist trực tràng', 'hẹp miệng nối trực tràng', 'thủng trực tràng', 'dị vật lòng trực tràng', 'rò bàng quang trực tràng'
                ].some(k => diag.includes(k)) &&
                ['cắt', 'nạo hạch', 'ptns', 'robot', 'mổ mở', 'phẫu thuật', 'esd', 'sinh thiết', 'nong', 'vá lỗ rò', 'lấy dị vật', 'dẫn lưu'].some(k => method.includes(k)) &&
                !['cắt đại tràng phải', 'cắt đại tràng trái', 'cắt đại tràng sigma', 'cắt đại tràng ngang'].some(k => method.includes(k))
            )
        );

        if (isRectalOp) {
            let subAxis = 'rectal_local_other';
            if (['miles', 'apr', 'cắt cụt trực tràng'].some(k => method.includes(k))) {
                subAxis = 'rectal_miles_apr';
            } else if (['cắt trước', 'cắt trực tràng', 'cắt đoạn trực tràng', 'lar', 'tme', 'tatme', 'pull-through', 'pull through', 'isr'].some(k => method.includes(k))) {
                subAxis = 'rectal_lar_tme';
            }
            return { axis: 'rectal', subAxis, tags };
        }

        // Priority 5: Trục 1 — Phẫu thuật Đại tràng (colon)
        const isColonOp = (
            [
                'cắt đại tràng', 'đại tràng phải', 'đại tràng trái', 'đại tràng sigma', 'đại tràng ngang',
                'đại tràng góc gan', 'đại tràng góc lách', 'cắt toàn bộ đại tràng', 'cắt gần toàn bộ đại tràng',
                'cắt nửa đại tràng', 'cme', 'd3', 'colectomy', 'hemicolectomy', 'cắt manh tràng', 'cắt đoạn đại tràng',
                'cắt u đại tràng', 'cắt polyp đại tràng', 'nội soi đại tràng cắt polyp', 'manh tràng',
                'phẫu thuật hartmann', 'mổ hartmann', 'ptns hartmann', 'mổ mở hartmann',
                'khâu lỗ thủng đại tràng', 'xẻ đại tràng'
            ].some(k => method.includes(k)) ||
            (
                [
                    'k đại tràng', 'u ác đại tràng', 'u ác của đại tràng', 'u đại tràng', 'k sigma', 'u sigma',
                    'k manh tràng', 'u manh tràng', 'ung thư đại tràng', 'viêm túi thừa đại tràng', 'thủng túi thừa đại tràng',
                    'xoắn đại tràng', 'xoắn sigma', 'polyp đại tràng', 'dị vật trong lòng đại tràng', 'dị vật răng giả xuyên thành đại tràng'
                ].some(k => diag.includes(k)) &&
                ['cắt', 'nạo hạch', 'ptns', 'robot', 'mổ mở', 'phẫu thuật', 'esd', 'nội soi', 'làm lại miệng nối'].some(k => method.includes(k))
            )
        );

        if (isColonOp) {
            let subAxis = 'colon_other_combined';
            if (['đại tràng phải', 'đại tràng (p)', 'manh tràng', 'đại tràng lên', 'góc gan'].some(k => text.includes(k))) {
                subAxis = 'colon_right';
            } else if (['sigma', 'chậu hông'].some(k => text.includes(k))) {
                subAxis = 'colon_sigmoid';
            } else if (['đại tràng trái', 'đại tràng (t)', 'đại tràng xuống', 'góc lách'].some(k => text.includes(k))) {
                subAxis = 'colon_left';
            }
            return { axis: 'colon', subAxis, tags };
        }

        // Priority 6: Trục 6 — Tiêu hóa trên, Gan mật & Phối hợp (upper_gi_combined)
        const isUpperGiBiliaryCombinedOp = (
            [
                'túi mật', 'cholecystectomy', 'sỏi mật', 'ống mật chủ', 'ercp', 'nang gan', 'cắt gan',
                'ruột non', 'cắt ruột non', 'cắt đoạn ruột non', 'hồi tràng', 'hỗng tràng', 'nối ruột', 'nối vị tràng', 'nối tắt',
                'dạ dày', 'cắt dạ dày', 'khâu lỗ thủng dạ dày', 'mở thông dạ dày', 'mở hỗng tràng', 'mở thông hỗng tràng',
                'lách', 'cắt lách', 'tụy', 'tá tràng', 'thực quản', 'tâm vị', 'môn vị', 'hang vị', 'thân vị', 'gist',
                'esd dạ dày', 'esd thực quản', 'esd tá tràng', 'cắt u dưới niêm',
                'u mạc treo', 'nang mạc treo', 'u sau phúc mạc', 'u mỡ sau phúc mạc', 'nang sau phúc mạc', 'sarcoma',
                'nang niệu rốn', 'xoang niệu rốn', 'dây chằng rốn', 'nang buồng trứng', 'cắt tử cung', 'cắt buồng trứng', 'cắt phần phụ', 'nang vùng chậu', 'nang lớn vùng chậu',
                'ruột thừa', 'viêm phúc mạc', 'tắc ruột', 'gỡ dính', 'thủng tạng', 'thủng ruột',
                'xuất huyết nội', 'xuất huyết tiêu hóa', 'khâu cầm máu', 'áp xe tồn lưu', 'áp xe mạc nối lớn', 'áp xe ổ bụng',
                'carcinomatosis', 'lao màng bụng', 'lao ổ bụng', 'lao ruột', 'lymphoma ổ bụng', 'hạch ổ bụng', 'hạch động mạch chủ bụng', 'tràn dịch ổ bụng'
            ].some(k => text.includes(k))
        );

        if (isUpperGiBiliaryCombinedOp) {
            let subAxis = 'upper_gi_acute_combined';
            if (['túi mật', 'cholecystectomy', 'sỏi mật', 'ống mật chủ', 'ercp', 'nang gan', 'cắt gan'].some(k => text.includes(k)) &&
                !['dạ dày', 'tá tràng', 'thực quản', 'ruột non', 'hỗng tràng', 'hồi tràng'].some(k => text.includes(k))) {
                subAxis = 'upper_gi_biliary';
            } else if (['dạ dày', 'tá tràng', 'thực quản', 'tâm vị', 'môn vị', 'hang vị', 'thân vị', 'ruột non', 'hỗng tràng', 'hồi tràng', 'gist', 'nối vị tràng'].some(k => text.includes(k))) {
                subAxis = 'upper_gi_stomach_smallbowel';
            }
            return { axis: 'upper_gi_combined', subAxis, tags };
        }

        // Priority 7: Chưa phân loại / Cần rà soát ngoại khoa khác (unclassified)
        return { axis: 'unclassified', subAxis: 'unclassified_other', tags };
    },

    classifySurgery(s) {
        const detail = this.classifySurgeryDetail(s);
        return detail ? detail.axis : 'unclassified';
    },

    classifyOncology(s, detail) {
        const m = this.normalizeClinicalText(s && s.method);
        const d = this.normalizeClinicalText(s && s.diagnosis);
        const text = `${m} | ${d}`;
        const hasMalignancy = /\bk\b|\bk\s|ung thư|u ác|carcinom|adenocarcinom|sarcoma|lymphoma|gist|krukenberg|hóa ác/.test(text);
        if (!hasMalignancy) {
            return { hasMalignancyMention: false, isActiveOncologyProcedure: false, isColorectalOncologyResection: false };
        }
        const cls = detail || this.classifySurgeryDetail(s);
        const isStomaReversal = cls.subAxis === 'stoma_reversal';
        const isActiveOncologyProcedure = !isStomaReversal;
        const isColorectalOncologyResection =
            isActiveOncologyProcedure &&
            (cls.axis === 'colon' || cls.axis === 'rectal') &&
            ['cắt', 'miles', 'apr', 'lar', 'tme', 'tatme', 'hartmann', 'pull-through', 'pull through', 'isr', 'tamis', 'esd'].some(k => m.includes(k));
        return { hasMalignancyMention: true, isActiveOncologyProcedure, isColorectalOncologyResection };
    },
    // Tính toán hồ sơ năng lực chi tiết của 1 bác sĩ hoặc bình quân khoa / BS
    computeSurgeonProfile(doctorId, surgeries, roleScope = this.roleScope || 'main') {
        if (!doctorId || doctorId === 'none') {
            return null;
        }

        const normDocId = this.normId(doctorId);
        const allSurgeries = surgeries || [];
        const allDocs = this.getEligibleDoctors();
        const axisKeys = Object.keys(this.CLINICAL_AXES);

        let cases = [];
        let docInfo = null;
        const isDeptTotal = (normDocId === 'dept_total');
        const isDeptAvg = (normDocId === 'dept_avg');

        let mainCount = 0;
        let assistOnlyCount = 0;
        let participatedCount = 0;

        if (isDeptTotal) {
            cases = allSurgeries;
            mainCount = cases.length;
            assistOnlyCount = 0;
            participatedCount = cases.length;
            docInfo = {
                id: 'dept_total',
                name: 'Toàn Khoa',
                role: 'Tổng khối lượng phẫu thuật toàn khoa',
                shortName: 'Toàn Khoa',
                color: Utils.cssVar('--primary-fill') || '#1D2357',
                isDeptTotal: true,
                totalRawCases: cases.length
            };
        } else if (isDeptAvg) {
            // Mẫu số C_bench: các BS cơ hữu chính thức (internal_attending) có ít nhất 1 ca mổ chính trong kỳ
            const attendingDocs = allDocs.filter(d => d.cohortType === 'internal_attending');
            const activeAttending = attendingDocs.filter(d => {
                const dId = this.normId(d.id);
                return allSurgeries.some(s => this.normId(s.mainSurgeon) === dId);
            });
            const M = activeAttending.length;
            const activeAttendingIds = new Set(activeAttending.map(d => this.normId(d.id)));

            // Tập tử số S_bench: các ca mổ chính do BS trong C_bench thực hiện (loại trừ external mổ chính)
            cases = allSurgeries.filter(s => activeAttendingIds.has(this.normId(s.mainSurgeon)));

            // Tính tổng số ca phụ mổ khử trùng của các BS trong C_bench
            let totalBenchAssistOnly = 0;
            activeAttending.forEach(d => {
                const dId = this.normId(d.id);
                const assistOnly = allSurgeries.filter(s =>
                    this.normId(s.mainSurgeon) !== dId &&
                    (this.normId(s.assistSurgeon1) === dId || this.normId(s.assistSurgeon2) === dId || this.normId(s.assistSurgeon3) === dId)
                ).length;
                totalBenchAssistOnly += assistOnly;
            });

            mainCount = M > 0 ? Number((cases.length / M).toFixed(1)) : 0;
            assistOnlyCount = M > 0 ? Number((totalBenchAssistOnly / M).toFixed(1)) : 0;
            participatedCount = Number((mainCount + assistOnlyCount).toFixed(1));

            docInfo = {
                id: 'dept_avg',
                name: 'Bình quân BS chính',
                role: `TB trên ${M}/${attendingDocs.length} BS chính cơ hữu có ca trong kỳ`,
                shortName: 'Bình quân',
                color: Utils.cssVar('--accent') || '#1878B4',
                isDeptAvg: true,
                activeSurgeonsCount: M,
                totalAttendingCount: attendingDocs.length,
                totalBenchCases: cases.length
            };
        } else {
            // Cá nhân 1 bác sĩ
            const foundDoc = allDocs.find(d => this.normId(d.id) === normDocId);
            docInfo = foundDoc || {
                id: doctorId,
                name: 'Bác sĩ ' + doctorId,
                role: 'Phẫu thuật viên',
                color: Utils.cssVar('--primary-fill') || '#1D2357'
            };
            const docName = (docInfo && docInfo.name) ? docInfo.name : 'Bác sĩ';
            docInfo.shortName = docName.split(' ').pop();

            const dId = normDocId;
            const myMainCases = allSurgeries.filter(s => this.normId(s.mainSurgeon) === dId);
            const myAssistOnlyCases = allSurgeries.filter(s =>
                this.normId(s.mainSurgeon) !== dId &&
                (this.normId(s.assistSurgeon1) === dId || this.normId(s.assistSurgeon2) === dId || this.normId(s.assistSurgeon3) === dId)
            );
            const myParticipatedCases = allSurgeries.filter(s =>
                this.normId(s.mainSurgeon) === dId ||
                this.normId(s.assistSurgeon1) === dId ||
                this.normId(s.assistSurgeon2) === dId ||
                this.normId(s.assistSurgeon3) === dId
            );

            mainCount = myMainCases.length;
            assistOnlyCount = myAssistOnlyCases.length;
            participatedCount = mainCount + assistOnlyCount;

            if (roleScope === 'assist') {
                cases = myAssistOnlyCases;
            } else if (roleScope === 'all') {
                cases = myParticipatedCases;
            } else {
                cases = myMainCases;
            }
        }

        // Phân loại 6 trục + unclassified
        const axisCounts = {};
        const axisDetails = {};
        const subAxisCounts = {};
        axisKeys.forEach(k => {
            axisCounts[k] = 0;
            axisDetails[k] = [];
            if (this.SUB_AXIS_MAP[k]) {
                Object.keys(this.SUB_AXIS_MAP[k]).forEach(sk => { subAxisCounts[sk] = 0; });
            }
        });
        if (this.SUB_AXIS_MAP.unclassified) {
            Object.keys(this.SUB_AXIS_MAP.unclassified).forEach(sk => { subAxisCounts[sk] = 0; });
        }
        let unclassifiedCount = 0;
        const unclassifiedDetails = [];

        cases.forEach(s => {
            const detail = this.classifySurgeryDetail(s);
            const ax = detail.axis;
            if (ax === 'unclassified') {
                unclassifiedCount++;
                unclassifiedDetails.push(s);
            } else if (axisCounts[ax] !== undefined) {
                axisCounts[ax]++;
                axisDetails[ax].push(s);
            }
            if (detail.subAxis) {
                subAxisCounts[detail.subAxis] = (subAxisCounts[detail.subAxis] || 0) + 1;
            }
        });

        const rawSubAxisCounts = { ...subAxisCounts };
        const M = (isDeptAvg && docInfo && docInfo.activeSurgeonsCount > 0) ? docInfo.activeSurgeonsCount : 1;
        const scaleCount = (val) => isDeptAvg ? Number((val / M).toFixed(1)) : val;

        // Nếu là dept_avg, chuyển đổi các số đếm thành bình quân trên M bác sĩ
        if (isDeptAvg && M > 0) {
            axisKeys.forEach(k => {
                axisCounts[k] = scaleCount(axisCounts[k]);
            });
            unclassifiedCount = scaleCount(unclassifiedCount);
            Object.keys(subAxisCounts).forEach(sk => {
                subAxisCounts[sk] = scaleCount(subAxisCounts[sk]);
            });
        }

        const total = isDeptAvg ? mainCount : cases.length;
        const totalRaw = cases.length;

        // Tỷ trọng % theo từng trục
        const axisPct = {};
        axisKeys.forEach(k => {
            axisPct[k] = totalRaw > 0 ? Number(((axisDetails[k].length / totalRaw) * 100).toFixed(1)) : 0;
        });
        const unclassifiedPct = totalRaw > 0 ? Number(((unclassifiedDetails.length / totalRaw) * 100).toFixed(1)) : 0;

        // Thống kê tiếp cận (MIS) & loại mổ qua SurgeryMetrics
        const misStats = (typeof SurgeryMetrics !== 'undefined')
            ? SurgeryMetrics.calculateMIS(cases)
            : { misCases: 0, mo: 0, noisoi: 0, robot: 0, nsth: 0, unknown: 0, misPct: 0, openPct: 0, noisoiPct: 0, robotPct: 0, nsthPct: 0, unknownPct: 0 };
        const typeBreakdown = (typeof SurgeryMetrics !== 'undefined')
            ? SurgeryMetrics.calculateTypeBreakdown(cases)
            : { yeucau: 0, chuongtrinh: 0, bankhan: 0, robot: 0, unknown: 0, yeucauPct: 0, chuongtrinhPct: 0, bankhanPct: 0, robotPct: 0, unknownPct: 0 };

        const electiveReq = scaleCount(typeBreakdown.yeucau);
        const electiveRoutine = scaleCount(typeBreakdown.chuongtrinh);
        const urgent = scaleCount(typeBreakdown.bankhan);
        const typeRobot = scaleCount(typeBreakdown.robot);

        const misCasesScaled = scaleCount(misStats.misCases);
        const openCasesScaled = scaleCount(misStats.mo);
        const robotCasesScaled = scaleCount(misStats.robot);
        const noisoiCasesScaled = scaleCount(misStats.noisoi);
        const nsthCasesScaled = scaleCount(misStats.nsth);

        const misDetails = {
            ...misStats,
            misCases: misCasesScaled,
            mo: openCasesScaled,
            noisoi: noisoiCasesScaled,
            robot: robotCasesScaled,
            nsth: nsthCasesScaled,
            raw: misStats
        };

        // Hàm thống kê phân phối thời lượng chuẩn xác (khớp audit_reproducible.cjs)
        const summarizeDurArray = (arr) => {
            if (!arr || arr.length === 0) {
                return { n: 0, mean: 0, meanInt: 0, median: 0, p25: 0, p75: 0, min: 0, max: 0 };
            }
            const sorted = [...arr].sort((a, b) => a - b);
            const n = sorted.length;
            const sum = sorted.reduce((a, b) => a + b, 0);
            const mean = Number((sum / n).toFixed(1));
            const meanInt = Math.round(sum / n);
            const q = (p) => sorted[Math.min(n - 1, Math.max(0, Math.floor(p * (n - 1))))];
            return { n, mean, meanInt, median: q(0.5), p25: q(0.25), p75: q(0.75), min: sorted[0], max: sorted[n - 1] };
        };

        // Thống kê thời lượng mổ ghi nhận (n_dur / N) + median / IQR
        const withDur = cases.filter(s => s && parseInt(s.duration, 10) > 0);
        const validDurCount = withDur.length;
        const validDurCoveragePct = totalRaw > 0 ? Number((validDurCount / totalRaw * 100).toFixed(1)) : 0;
        const allDurVals = withDur.map(s => parseInt(s.duration, 10));
        const totalDurMinutes = allDurVals.reduce((sum, v) => sum + v, 0);
        const overallDist = summarizeDurArray(allDurVals);
        const meanDur = overallDist.meanInt;
        const meanDurExact = overallDist.mean;
        const medianDur = overallDist.median;
        const totalDurHours = Number((scaleCount(totalDurMinutes) / 60).toFixed(1));
        const iqrDur = validDurCount > 0
            ? { q1: overallDist.p25, q3: overallDist.p75, text: `${overallDist.p25}–${overallDist.p75}p` }
            : { q1: 0, q3: 0, text: '—' };

        // Thời lượng phân tầng ĐT-TT (Axis 1+2), TV-HMNT (Axis 4+5) và HM-Sàn chậu (Axis 3)
        const colorectalDurs = [];
        const herniaStomaDurs = [];
        const proctoDurs = [];
        withDur.forEach(s => {
            const ax = this.classifySurgery(s);
            const dVal = parseInt(s.duration, 10);
            if (ax === 'colon' || ax === 'rectal') colorectalDurs.push(dVal);
            else if (ax === 'stoma' || ax === 'hernia_wall') herniaStomaDurs.push(dVal);
            else if (ax === 'proctology') proctoDurs.push(dVal);
        });

        const colorectalDist = summarizeDurArray(colorectalDurs);
        const herniaStomaDist = summarizeDurArray(herniaStomaDurs);
        const proctoDist = summarizeDurArray(proctoDurs);

        const colorectalMeanDur = colorectalDist.mean;
        const proctoMeanDur = proctoDist.mean;

        const stratifiedDur = {
            colorectal: { count: colorectalDist.n, meanDur: colorectalDist.mean, median: colorectalDist.median, p25: colorectalDist.p25, p75: colorectalDist.p75 },
            herniaStoma: { count: herniaStomaDist.n, meanDur: herniaStomaDist.mean, median: herniaStomaDist.median, p25: herniaStomaDist.p25, p75: herniaStomaDist.p75 },
            proctology: { count: proctoDist.n, meanDur: proctoDist.mean, median: proctoDist.median, p25: proctoDist.p25, p75: proctoDist.p75 }
        };

        // Thống kê ung thư
        let oncologyResectionsRaw = 0;
        let activeOncologyCountRaw = 0;
        cases.forEach(s => {
            const onco = this.classifyOncology(s);
            if (onco.isColorectalOncologyResection) oncologyResectionsRaw++;
            if (onco.isActiveOncologyProcedure) activeOncologyCountRaw++;
        });
        const oncologyResections = scaleCount(oncologyResectionsRaw);
        const activeOncologyCount = scaleCount(activeOncologyCountRaw);

        return {
            doctor: docInfo,
            isBenchmark: isDeptAvg,
            benchmarkDocCount: isDeptAvg ? (docInfo ? docInfo.activeSurgeonsCount : 0) : 0,
            total,
            totalRaw,
            mainCount,
            assistOnlyCount,
            assistTotal: assistOnlyCount,
            participatedCount,
            roleScope,
            cases: cases.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
            axisCounts,
            axisPct,
            axisDetails,
            subAxisCounts,
            rawSubAxisCounts,
            unclassifiedCount,
            unclassifiedRawCount: unclassifiedDetails.length,
            unclassifiedPct,
            unclassifiedDetails,
            misDetails,
            misCases: misCasesScaled,
            openCases: openCasesScaled,
            robotCases: robotCasesScaled,
            robotCount: robotCasesScaled,
            noisoiCases: noisoiCasesScaled,
            nsthCases: nsthCasesScaled,
            misPct: misStats.misPct,
            openPct: misStats.openPct,
            noisoiPct: misStats.noisoiPct,
            robotPct: misStats.robotPct,
            nsthPct: misStats.nsthPct,
            electiveReq,
            electiveRoutine,
            urgent,
            typeRobot,
            rawTypeBreakdown: typeBreakdown,
            yeucauPct: typeBreakdown.yeucauPct,
            chuongtrinhPct: typeBreakdown.chuongtrinhPct,
            bankhanPct: typeBreakdown.bankhanPct,
            typeRobotPct: typeBreakdown.robotPct,
            validDurCount,
            validDurCoveragePct,
            totalDurHours,
            meanDur,
            meanDurExact,
            medianDur,
            iqrDur,
            colorectalMeanDur,
            proctoMeanDur,
            stratifiedDur,
            oncologyResections,
            activeOncologyCount,
            oncologyResectionsRaw,
            activeOncologyCountRaw,
            oncologyResectionPct: totalRaw > 0 ? Number((oncologyResectionsRaw / totalRaw * 100).toFixed(1)) : 0,
            activeOncologyPct: totalRaw > 0 ? Number((activeOncologyCountRaw / totalRaw * 100).toFixed(1)) : 0
        };
    },

    // Compute detailed stats grouped by doctor (for summary table)
    computeDetailedStats() {
        const doctors = this.getEligibleDoctors();
        this._ensureCatalogAndRerender();

        const surgeries = this.getSurgeriesInRange();
        const types = Object.keys(SURGERY_TYPES);

        return doctors.map(doc => {
            const dId = this.normId(doc.id);
            const mainCases = surgeries.filter(s => this.normId(s.mainSurgeon) === dId);
            const assistCases = surgeries.filter(s =>
                this.normId(s.mainSurgeon) !== dId &&
                (this.normId(s.assistSurgeon1) === dId || this.normId(s.assistSurgeon2) === dId || this.normId(s.assistSurgeon3) === dId)
            );
            const participatedCount = mainCases.length + assistCases.length;

            const byType = {};
            types.forEach(t => {
                byType[t] = mainCases.filter(s => (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveSurgeryType(s) === t : s.surgeryType === t).length;
            });

            const isCore = doc.cohortType === 'internal_attending';

            return {
                doctor: doc,
                cases: mainCases.sort((a, b) => (a.date || '').localeCompare(b.date || '')),
                assistCases: assistCases.sort((a, b) => (a.date || '').localeCompare(b.date || '')),
                assistTotal: assistCases.length,
                total: mainCases.length,
                participatedCount,
                isCore,
                byType
            };
        }).filter(d => {
            // Luôn hiển thị đầy đủ 100% BCN và Bác sĩ chính của khoa (dù 0 ca)
            if (d.isCore) return true;
            // Với BS học viên và BS ngoài khoa: chỉ hiển thị nếu có tham gia mổ chính hoặc phụ mổ
            return d.total > 0 || d.assistTotal > 0;
        }).sort((a, b) => {
            // Xếp theo tổng ca mổ chính giảm dần
            if (b.total !== a.total) return b.total - a.total;
            // Nếu cùng số ca mổ chính: xếp theo số ca phụ mổ giảm dần
            if (b.assistTotal !== a.assistTotal) return b.assistTotal - a.assistTotal;
            return (a.doctor.id || 0) - (b.doctor.id || 0);
        });
    },

    _renderDoctorOptions(selectedId, allDocs) {
        const coreDocs = allDocs.filter(d => d.cohortType === 'internal_attending');
        const residentDocs = allDocs.filter(d => d.cohortType === 'internal_trainee');
        const extDocs = allDocs.filter(d => d.cohortType === 'external');
        const departedDocs = allDocs.filter(d => d.cohortType === 'historical_departed');

        const normSel = this.normId(selectedId);
        let html = '';
        if (coreDocs.length > 0) {
            html += `<optgroup label="🩺 BCN & Bác sĩ chính cơ hữu">
                ${coreDocs.map(d => `<option value="${d.id}" ${this.normId(d.id) === normSel ? 'selected' : ''}>${d.name} (${d.role})</option>`).join('')}
            </optgroup>`;
        }
        if (residentDocs.length > 0) {
            html += `<optgroup label="👨‍⚕️ Bác sĩ học viên (BSNT)">
                ${residentDocs.map(d => `<option value="${d.id}" ${this.normId(d.id) === normSel ? 'selected' : ''}>${d.name} (${d.role})</option>`).join('')}
            </optgroup>`;
        }
        if (extDocs.length > 0) {
            html += `<optgroup label="🏥 Bác sĩ phối hợp ngoài khoa">
                ${extDocs.map(d => `<option value="${d.id}" ${this.normId(d.id) === normSel ? 'selected' : ''}>${d.name} (${d.role})</option>`).join('')}
            </optgroup>`;
        }
        if (departedDocs.length > 0) {
            html += `<optgroup label="📋 Nhân sự lịch sử đã chuyển/nghỉ">
                ${departedDocs.map(d => `<option value="${d.id}" ${this.normId(d.id) === normSel ? 'selected' : ''}>${d.name} (${d.role})</option>`).join('')}
            </optgroup>`;
        }
        return html;
    },

    // ===== MAIN RENDER =====
    render() {
        if (typeof App !== 'undefined' && typeof App.isAdmin === 'function' && !App.isAdmin()) {
            return `
            <div class="card sstats-empty-state-card" style="padding: 60px 20px; text-align: center;">
                <div class="sstats-empty-icon" style="font-size: 2.5rem; margin-bottom: 12px;">🔒</div>
                <h3 style="margin-bottom: 8px; color: var(--text-primary); font-size: 1.1rem; font-weight: 700;">Khu Vực Quản Trị Phẫu Thuật</h3>
                <p style="color: var(--text-muted); font-size: 0.85rem;">Phân hệ Thống Kê Phẫu Thuật & Dashboard Bác Sĩ chỉ dành riêng cho Quản trị viên (Admin/BCN Khoa).</p>
            </div>`;
        }

        this._ensureCatalogAndRerender();

        const surgeries = this.getSurgeriesInRange();
        const allDocs = this.getEligibleDoctors();
        const isAllPeriod = this.period === 'all';

        return `
        <div id="surgery-stats-page" class="sstats-page">
        <div class="page-header sstats-header">
            <div>
                <h1 class="page-title">Thống Kê Phẫu Thuật & Hồ Sơ Bác Sĩ</h1>
                <p class="page-subtitle">Phân tích năng lực lâm sàng & Cơ cấu phẫu thuật 6 trục — ${this.getPeriodLabel()}</p>
            </div>
            <div class="sstats-header-actions">
                ${(() => {
                    const sess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
                    const missCnt = (sess && sess.isAdmin) ? this._getMissingGenderSurgeries().length : 0;
                    return missCnt > 0 ? `<button id="sstats-gender-backfill-btn" type="button" class="export-btn sstats-gender-btn" onclick="SurgeryStatsPage.openGenderBackfillModal()" title="Bổ sung giới tính cho các ca mổ cũ (2025–2026)">👤 Bổ sung giới tính (còn ${missCnt} ca)</button>` : '';
                })()}
                ${this.activeTab === 'radar' ? `
                <button id="sstats-export-profile-btn" class="export-btn btn-export-profile" onclick="SurgeryStatsPage.exportProfileImage()" title="Xuất hình ảnh hồ sơ năng lực phẫu thuật viên (2K/Retina)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                    Xuất hồ sơ bác sĩ
                </button>` : ''}
                ${(this.activeTab === 'summary' && (() => { const s = Auth.getSession(); return (s && s.isAdmin); })()) ? `
                <button id="sstats-export-attending-btn" type="button" class="export-btn btn-export-attending" onclick="SurgeryStatsPage.exportAttendingSummaryImage()" title="Xuất hình ảnh báo cáo số ca tổng hợp của 11 Bác sĩ chính Khoa theo khung thời gian đang chọn (PNG 2K)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                    Xuất hình báo cáo BS chính
                </button>
                <button class="export-btn" onclick="SurgeryStatsPage.exportExcel()" title="Xuất sổ tổng hợp ca mổ toàn khoa (Excel)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
                    Xuất sổ tổng hợp ca mổ toàn khoa
                </button>` : ''}
                ${this.activeTab === 'disease_model' ? `
                <button id="sstats-dm-export-excel-btn" class="export-btn" onclick="SurgeryStatsPage.exportDiseaseModelExcel()" title="Xuất Excel Mô hình Bệnh tật theo khung thời gian đang chọn">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
                    Xuất Excel Mô hình bệnh tật
                </button>
                <button id="sstats-dm-print-btn" class="export-btn btn-secondary" onclick="window.print()" title="In / Xuất PDF màn hình Mô hình Bệnh tật">
                    ${this._ico('printer', 15)} In / PDF
                </button>` : ''}
            </div>
            <div class="sstats-mobile-hdr-tools">
                <button type="button" class="sstats-mobile-more-btn" id="sstats-mobile-more-btn" onclick="SurgeryStatsPage.openMobileToolsSheet()" aria-label="Tiện ích thống kê phẫu thuật" title="Tiện ích">⋮</button>
            </div>
        </div>

        <!-- ===== TAB SWITCHER: RADAR DASHBOARD vs TỔNG HỢP vs MÔ HÌNH BỆNH TẬT ===== -->
        <div class="sstats-view-tabs-container">
            <div class="sstats-view-tabs">
                <button class="sstats-view-tab ${this.activeTab === 'radar' ? 'active' : ''}" onclick="SurgeryStatsPage.setActiveTab('radar')">
                    <span class="sstats-tab-icon">${this._ico('target', 15)}</span><span class="sstats-tab-label-desktop"> Hồ sơ &amp; So sánh Bác sĩ (Radar 6 Trục)</span><span class="sstats-tab-label-mobile">Radar BS</span>
                </button>
                <button class="sstats-view-tab ${this.activeTab === 'summary' ? 'active' : ''}" onclick="SurgeryStatsPage.setActiveTab('summary')">
                    <span class="sstats-tab-icon">${this._ico('clipboard', 15)}</span><span class="sstats-tab-label-desktop"> Bảng Tổng Hợp Toàn Khoa</span><span class="sstats-tab-label-mobile">Tổng hợp</span>
                </button>
                <button id="sstats-tab-disease-model" class="sstats-view-tab ${this.activeTab === 'disease_model' ? 'active' : ''}" onclick="SurgeryStatsPage.setActiveTab('disease_model')">
                    <span class="sstats-tab-icon">${this._ico('activity', 15)}</span><span class="sstats-tab-label-desktop"> Mô hình bệnh tật</span><span class="sstats-tab-label-mobile">Bệnh tật</span>
                </button>
            </div>
        </div>

        <!-- Period selector -->
        <div class="sstats-controls">
            <div class="sstats-period-tabs">
                ${['week','month','quarter','year','all'].map(p => `
                    <button class="sstats-period-btn ${this.period === p ? 'active' : ''}" onclick="SurgeryStatsPage.setPeriod('${p}')">
                        ${{week:'Tuần',month:'Tháng',quarter:'Quý',year:'Năm',all:'Toàn bộ'}[p]}
                    </button>
                `).join('')}
            </div>
        </div>

        ${!isAllPeriod ? `
        <div class="sstats-nav">
            <button class="btn-icon" onclick="SurgeryStatsPage.prevPeriod()" title="Kỳ trước" aria-label="Kỳ trước">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <span class="sstats-nav-label">${this.getPeriodLabel()}</span>
            <button class="btn-icon" onclick="SurgeryStatsPage.nextPeriod()" title="Kỳ sau" aria-label="Kỳ sau">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
            ${this.offset !== 0 ? `<button class="btn btn-secondary btn-sm" onclick="SurgeryStatsPage.resetPeriod()">Hiện tại</button>` : ''}
        </div>
        ` : ''}

        ${this.activeTab === 'radar'
            ? this._renderRadarDashboard(surgeries, allDocs)
            : (this.activeTab === 'disease_model'
                ? this._renderDiseaseModelTab(surgeries)
                : this._renderSummaryTable(surgeries, allDocs))}
        </div>
        `;
    },

    // ===== RENDER TAB 1: RADAR DASHBOARD & SO SÁNH 2 BÁC SĨ =====
    _renderRadarDashboard(surgeries, allDocs) {
        if (!surgeries || surgeries.length === 0) {
            const todayStr = this.getTodayStr();
            const allSurgeries = (SurgeryPage.getAllSurgeries() || []).filter(s => s && s.date && String(s.date).slice(0, 10) <= todayStr);
            return `
            <div class="card sstats-empty-state-card" style="padding: 40px 20px; text-align: center;">
                <div class="sstats-empty-icon" style="font-size: 2.5rem; margin-bottom: 12px;">📋</div>
                <h3 style="margin-bottom: 8px; color: var(--text-primary); font-size: 1.05rem;">Chưa có ca phẫu thuật nào trong ${this.getPeriodLabel()}</h3>
                <p style="color: var(--text-muted); font-size: 0.85rem; margin-bottom: 16px;">Tổng số ca trong toàn bộ hệ thống: <strong>${allSurgeries.length} ca</strong></p>
                ${this.period !== 'all' ? `
                    <button class="btn btn-primary" onclick="SurgeryStatsPage.setPeriod('all')">Xem toàn bộ lịch sử (${allSurgeries.length} ca)</button>
                ` : ''}
            </div>`;
        }

        const session = Auth.getSession();
        const isAdmin = session ? (session.isAdmin || App.isAdmin()) : false;
        const currentUserId = session ? (session.staffId || session.id || 2) : 2;

        // RBAC: If not admin and primary is 'self', default to self
        if (!isAdmin && this.primaryDoctorId === 'self') {
            const matchSelf = allDocs.find(d => d.id === currentUserId);
            if (matchSelf) this.primaryDoctorId = currentUserId;
        }

        const p1 = this.computeSurgeonProfile(this.primaryDoctorId, surgeries, this.roleScope);
        const p2 = this.compareDoctorId !== 'none' ? this.computeSurgeonProfile(this.compareDoctorId, surgeries, this.roleScope) : null;
        const hasCompare = !!p2;

        const name1 = (p1 && p1.doctor && p1.doctor.name) || 'Bác sĩ 1';
        const name2 = (p2 && p2.doctor && p2.doctor.name) || 'Bác sĩ 2';
        const shortName1 = name1.split(' ').pop();
        const shortName2 = name2.split(' ').pop();

        const totalDiff = hasCompare ? (p1.total - p2.total) : 0;
        const totalPctDiff = (hasCompare && p2.total > 0) ? Math.round(((totalDiff / p2.total) * 100) * 10) / 10 : 0;
        const futureCount = this.getScheduledFutureCount();

        return `
        ${futureCount > 0 ? `
        <div class="sstats-future-notice">
            <span class="sstats-future-icon">⏳</span>
            <span>Có <strong>${futureCount} ca mổ dự kiến</strong> (ngày mổ sau hôm nay) được ghi nhận trong hệ thống nhưng không tính vào số liệu hoàn thành.</span>
        </div>
        ` : ''}

        <!-- DOCTOR SELECTOR ROW -->
        ${(() => { const showCompareMobile = hasCompare || this._mobileCompareOpen; return `
        <div class="card sstats-doctor-selector-card">
            <div class="sstats-selector-header">
                <div>
                    <h3 class="sstats-selector-title">${this._ico('users', 16)} Thiết Lập Hồ Sơ &amp; Đối Chuẩn Phẫu Thuật Viên</h3>
                    <p class="sstats-selector-subtitle">Phân loại 6 trục năng lực — Khoa PTĐTT, BV Bình Dân (2026) <i>(Tham khảo Cleveland Clinic DDSI / ASCRS)</i></p>
                </div>
            </div>
            
            <div class="sstats-selector-row">
                <!-- DOCTOR 1 SELECTOR (NAVY) -->
                <div class="sstats-doc-box sstats-doc-box-primary">
                    <div class="sstats-doc-box-badge" style="background:var(--primary-fill)">Bác sĩ 1 (Màu Xanh Navy)</div>
                    <div class="sstats-doc-box-controls">
                        <select class="form-control sstats-doc-select" aria-label="Chọn bác sĩ chính (Bác sĩ 1)" onchange="SurgeryStatsPage.setPrimaryDoctor(this.value)">
                            <option value="dept_total" ${this.primaryDoctorId === 'dept_total' ? 'selected' : ''}>
                                📊 Toàn Khoa (Tổng số ca)
                            </option>
                            <option value="dept_avg" ${this.primaryDoctorId === 'dept_avg' ? 'selected' : ''}>
                                🎯 Đối chuẩn Trung bình Khoa (Bác sĩ cơ hữu)
                            </option>
                            ${this._renderDoctorOptions(this.primaryDoctorId, allDocs)}
                        </select>
                    </div>
                </div>

                <button type="button" class="btn btn-secondary btn-sm sstats-mobile-compare-toggle ${showCompareMobile ? 'is-open' : ''}" data-sstats-compare-toggle="1" onclick="SurgeryStatsPage.toggleMobileCompare()">
                    ${showCompareMobile ? `${this._ico('x', 14)} Ẩn BS 2 (so sánh)` : `${this._ico('plus', 14)} So sánh với BS 2`}
                </button>

                <div class="sstats-vs-badge ${hasCompare ? '' : 'disabled'} ${showCompareMobile ? '' : 'is-mobile-collapsed'}">${hasCompare ? 'VS' : '—'}</div>

                <!-- DOCTOR 2 SELECTOR (CRIMSON / DANGER) -->
                <div class="sstats-doc-box sstats-doc-box-compare ${hasCompare ? '' : 'is-none'} ${showCompareMobile ? '' : 'is-mobile-collapsed'}">
                    <div class="sstats-doc-box-badge" style="background:${hasCompare ? 'var(--state-danger)' : 'var(--slate-700)'};color:#ffffff">
                        ${hasCompare ? 'Bác sĩ 2 (Màu Đỏ Rose)' : 'Bác sĩ 2 (Để trống)'}
                    </div>
                    <div class="sstats-doc-box-controls">
                        <select class="form-control sstats-doc-select" aria-label="Chọn bác sĩ đối chiếu (Bác sĩ 2)" onchange="SurgeryStatsPage.setCompareDoctor(this.value)">
                            <option value="none" ${this.compareDoctorId === 'none' ? 'selected' : ''}>🚫 Để trống (Không so sánh)</option>
                            <option value="dept_avg" ${this.compareDoctorId === 'dept_avg' ? 'selected' : ''}>🎯 Đối chuẩn Trung bình Khoa (Bác sĩ cơ hữu)</option>
                            <option value="dept_total" ${this.compareDoctorId === 'dept_total' ? 'selected' : ''}>📊 Toàn Khoa (Tổng số ca)</option>
                            ${this._renderDoctorOptions(this.compareDoctorId, allDocs)}
                        </select>
                    </div>
                </div>
            </div>`; })()}

            <!-- ROLE SCOPE SELECTOR -->
            <div class="sstats-role-scope-bar">
                ${(p1.doctor.id !== 'dept_total' && p1.doctor.id !== 'dept_avg') ? `
                <span class="sstats-role-scope-title">Vai trò thống kê:</span>
                <div class="sstats-role-scope-tabs">
                    <button class="sstats-role-scope-btn ${this.roleScope === 'main' ? 'active' : ''}" onclick="SurgeryStatsPage.setRoleScope('main')">
                        Mổ chính (${p1.mainCount || p1.total})
                    </button>
                    <button class="sstats-role-scope-btn ${this.roleScope === 'assist' ? 'active' : ''}" onclick="SurgeryStatsPage.setRoleScope('assist')">
                        Phụ mổ (${p1.assistOnlyCount || 0})
                    </button>
                    <button class="sstats-role-scope-btn ${this.roleScope === 'all' ? 'active' : ''}" onclick="SurgeryStatsPage.setRoleScope('all')">
                        Tất cả tham gia (${p1.participatedCount || p1.total})
                    </button>
                </div>
                ` : `
                <span class="sstats-role-scope-title">Phạm vi thống kê:</span>
                <span class="sstats-role-scope-badge">
                    ${p1.doctor.id === 'dept_avg' ? `Đối chuẩn trung bình ${p1.benchmarkDocCount || 0} BS cơ hữu mổ chính (${p1.total.toFixed(1)} ca/BS)` : 'Toàn khoa (Tính theo ca mổ chính)'}
                </span>
                `}
            </div>
        </div>

        <!-- KPI METRICS (SIDE-BY-SIDE OR SINGLE) -->
        <div class="sstats-compare-kpi-grid ${hasCompare ? '' : 'is-single'}">
            <!-- KPI 1: Tổng ca mổ -->
            <div class="card sstats-compare-kpi-card">
                <div class="sstats-kpi-header">
                    <span class="sstats-kpi-icon">🎯</span>
                    <span class="sstats-kpi-title">${p1.doctor.id === 'dept_avg' ? 'Trung bình ca / BS cơ hữu' : (p1.doctor.id === 'dept_total' ? 'Tổng ca mổ toàn khoa' : (this.roleScope === 'assist' ? 'Tổng ca phụ mổ' : (this.roleScope === 'all' ? 'Tổng ca tham gia' : 'Tổng ca mổ chính')))}</span>
                </div>
                ${hasCompare ? `
                <div class="sstats-kpi-values">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.doctor.id === 'dept_avg' ? p1.total.toFixed(1) : p1.total}</span>
                        <span class="sstats-kpi-sub">${shortName1}</span>
                    </div>
                    <div class="sstats-kpi-divider"></div>
                    <div class="sstats-kpi-val sstats-val-compare">
                        <span class="sstats-kpi-num">${p2.doctor.id === 'dept_avg' ? p2.total.toFixed(1) : p2.total}</span>
                        <span class="sstats-kpi-sub">${shortName2}</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta ${totalDiff >= 0 ? 'positive' : 'negative'}">
                    ${totalDiff >= 0 ? `▲ +${totalDiff.toFixed(1).replace(/\.0$/, '')}` : `▼ ${totalDiff.toFixed(1).replace(/\.0$/, '')}`} ca (${totalPctDiff >= 0 ? `+${totalPctDiff.toFixed(1)}%` : `${totalPctDiff.toFixed(1)}%`})
                </div>
                ` : `
                <div class="sstats-kpi-values single-val">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.doctor.id === 'dept_avg' ? p1.total.toFixed(1) : `<span data-mp-num-key="sstats:cmp-total-p1">${p1.total}</span>`}</span>
                        ${(p1.doctor.id === 'dept_avg' || p1.doctor.id === 'dept_total') ? `<span class="sstats-kpi-sub">${p1.doctor.id === 'dept_avg' ? `Trung bình ${p1.benchmarkDocCount || 0} BS cơ hữu mổ chính` : `Toàn Khoa (${p1.total} ca)`}</span>` : ''}
                    </div>
                </div>
                <div class="sstats-kpi-delta neutral">
                    ${p1.doctor.id === 'dept_avg' ? 'Đối chuẩn trung bình năng lực nội bộ' : (p1.doctor.id === 'dept_total' ? 'Tổng khối lượng mổ toàn khoa' : 'Khối lượng phẫu thuật hoàn thành')}
                </div>
                `}
            </div>

            <!-- KPI 2: Tỷ lệ Nội soi (MIS) -->
            <div class="card sstats-compare-kpi-card">
                <div class="sstats-kpi-header">
                    <span class="sstats-kpi-icon">🔬</span>
                    <span class="sstats-kpi-title">Tỷ lệ Xâm lấn tối thiểu (MIS)</span>
                </div>
                ${hasCompare ? `
                <div class="sstats-kpi-values">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.misPct.toFixed(1)}%</span>
                        <span class="sstats-kpi-sub">${p1.misCases} ca (NS: ${p1.noisoiCases} · Rb: ${p1.robotCases})</span>
                    </div>
                    <div class="sstats-kpi-divider"></div>
                    <div class="sstats-kpi-val sstats-val-compare">
                        <span class="sstats-kpi-num">${p2.misPct.toFixed(1)}%</span>
                        <span class="sstats-kpi-sub">${p2.misCases} ca (NS: ${p2.noisoiCases} · Rb: ${p2.robotCases})</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta ${p1.misPct >= p2.misPct ? 'positive' : 'negative'}">
                    ${p1.misPct >= p2.misPct ? `▲ +${(p1.misPct - p2.misPct).toFixed(1)}%` : `▼ -${(p2.misPct - p1.misPct).toFixed(1)}%`}
                </div>
                ` : `
                <div class="sstats-kpi-values single-val">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.misPct.toFixed(1)}%</span>
                        <span class="sstats-kpi-sub">${p1.misCases} ca (Nội soi: ${p1.noisoiCases} · Robot: ${p1.robotCases})</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta positive">
                    Mổ mở: ${p1.openCases} ca (${p1.openPct.toFixed(1)}%) · NSTH: ${p1.nsthCases} ca
                </div>
                `}
            </div>

            <!-- KPI 3: Thời lượng phẫu thuật ghi nhận -->
            <div class="card sstats-compare-kpi-card">
                <div class="sstats-kpi-header">
                    <span class="sstats-kpi-icon">⏱️</span>
                    <span class="sstats-kpi-title">Thời lượng phẫu thuật ghi nhận</span>
                </div>
                ${hasCompare ? `
                <div class="sstats-kpi-values">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.validDurCount > 0 ? `${p1.medianDur || p1.meanDur}p` : '—'}</span>
                        <span class="sstats-kpi-sub">${shortName1} (Mẫu ${p1.validDurCount}/${p1.totalRaw})</span>
                    </div>
                    <div class="sstats-kpi-divider"></div>
                    <div class="sstats-kpi-val sstats-val-compare">
                        <span class="sstats-kpi-num">${p2.validDurCount > 0 ? `${p2.medianDur || p2.meanDur}p` : '—'}</span>
                        <span class="sstats-kpi-sub">${shortName2} (Mẫu ${p2.validDurCount}/${p2.totalRaw})</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta neutral">
                    Trung vị [IQR: ${p1.validDurCount > 0 ? `${p1.iqrDur.q1}–${p1.iqrDur.q3}p` : '—'}] vs [${p2.validDurCount > 0 ? `${p2.iqrDur.q1}–${p2.iqrDur.q3}p` : '—'}]
                </div>
                ` : `
                <div class="sstats-kpi-values single-val">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.validDurCount > 0 ? `${p1.medianDur || p1.meanDur}p` : '—'}</span>
                        <span class="sstats-kpi-sub">${p1.validDurCount > 0 ? `Trung vị [IQR: ${p1.iqrDur.q1}–${p1.iqrDur.q3}p] · TB: ${p1.meanDur}p · Mẫu: ${p1.validDurCount}/${p1.totalRaw} (${p1.validDurCoveragePct}%)` : `Mẫu: 0/${p1.totalRaw} (0%)`}</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta neutral">
                    ĐT-TT: ${p1.colorectalMeanDur > 0 ? `${p1.colorectalMeanDur}p` : '—'} (TV: ${p1.stratifiedDur && p1.stratifiedDur.colorectal && p1.stratifiedDur.colorectal.median ? `${p1.stratifiedDur.colorectal.median}p` : '—'}) · HM-Sàn chậu: ${p1.proctoMeanDur > 0 ? `${p1.proctoMeanDur}p` : '—'} (TV: ${p1.stratifiedDur && p1.stratifiedDur.proctology && p1.stratifiedDur.proctology.median ? `${p1.stratifiedDur.proctology.median}p` : '—'})
                </div>
                `}
            </div>

            <!-- KPI 4: Cơ cấu Phân loại & Robot -->
            <div class="card sstats-compare-kpi-card">
                <div class="sstats-kpi-header">
                    <span class="sstats-kpi-icon">📋</span>
                    <span class="sstats-kpi-title">Cơ cấu Phân loại & Robot</span>
                </div>
                ${hasCompare ? `
                <div class="sstats-kpi-values">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.yeucauPct.toFixed(0)}%</span>
                        <span class="sstats-kpi-sub">YC: ${p1.electiveReq} · Robot: ${p1.typeRobot || 0}</span>
                    </div>
                    <div class="sstats-kpi-divider"></div>
                    <div class="sstats-kpi-val sstats-val-compare">
                        <span class="sstats-kpi-num">${p2.yeucauPct.toFixed(0)}%</span>
                        <span class="sstats-kpi-sub">YC: ${p2.electiveReq} · Robot: ${p2.typeRobot || 0}</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta neutral">
                    C.Trình: ${p1.electiveRoutine} vs ${p2.electiveRoutine} · Bán khẩn: ${p1.urgent} vs ${p2.urgent}
                </div>
                ` : `
                <div class="sstats-kpi-values single-val">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.yeucauPct.toFixed(0)}%</span>
                        <span class="sstats-kpi-sub">Yêu cầu: ${p1.electiveReq} ca · Chương trình: ${p1.electiveRoutine} ca</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta neutral">
                    Loại Robot: ${p1.typeRobot || 0} ca · Bán khẩn: ${p1.urgent} ca · K ĐT-TT: ${p1.oncologyResections || 0} ca (${p1.oncologyResectionPct || 0}%)
                </div>
                `}
            </div>
        </div>

        <!-- MAIN DASHBOARD SPLIT: RADAR SVG (LEFT) + COMPARATIVE MATRIX (RIGHT) -->
        <div class="sstats-radar-layout-grid">
            <!-- CỘT TRÁI: DUAL RADAR CHART -->
            <div class="card sstats-radar-card">
                <div class="sstats-radar-header">
                    <div>
                        <h3 class="sstats-radar-title">${this._ico('target', 16)} Biểu Đồ Radar Cơ Cấu Phẫu Thuật 6 Trục</h3>
                        <p class="sstats-radar-subtitle">
                            ${hasCompare ? 'So sánh trực quan năng lực & khối lượng lâm sàng giữa 2 phẫu thuật viên' : 'Hồ sơ phân bố cơ cấu chuyên môn phẫu thuật viên'}
                        </p>
                    </div>
                    <div class="sstats-radar-scale-toggle">
                        <button class="sstats-radar-scale-btn ${this.radarScaleMode === 'pct' ? 'active' : ''}" 
                                onclick="SurgeryStatsPage.setRadarScaleMode('pct')" 
                                title="Xem theo tỷ trọng % cơ cấu">% Cơ cấu</button>
                        <button class="sstats-radar-scale-btn ${this.radarScaleMode === 'count' ? 'active' : ''}" 
                                onclick="SurgeryStatsPage.setRadarScaleMode('count')" 
                                title="Xem theo số lượng ca mổ">Số ca</button>
                    </div>
                </div>

                <div class="sstats-radar-legend">
                    <div class="sstats-legend-item">
                        <span class="sstats-legend-dot" style="background:var(--primary-fill)"></span>
                        <span class="sstats-legend-text"><strong>${name1}</strong> (${p1.doctor.id === 'dept_avg' ? `${p1.total.toFixed(1)} ca/BS` : `${p1.total} ca`})</span>
                    </div>
                    ${hasCompare ? `
                    <div class="sstats-legend-item">
                        <span class="sstats-legend-dot" style="background:var(--state-danger)"></span>
                        <span class="sstats-legend-text"><strong>${name2}</strong> (${p2.doctor.id === 'dept_avg' ? `${p2.total.toFixed(1)} ca/BS` : `${p2.total} ca`})</span>
                    </div>
                    ` : ''}
                </div>

                <!-- SVG RADAR ENGINE -->
                <div class="sstats-radar-canvas-container">
                    ${this._renderRadarSVG(p1, p2, { mode: this.radarScaleMode })}
                </div>

                <!-- TÓM TẮT CƠ CẤU KỸ THUẬT & PHÂN LOẠI PHẪU THUẬT (LẤP ĐẦY CÂN ĐỐI CỘT TRÁI) -->
                <div class="sstats-radar-breakdown-panel">
                    <div class="sstats-rb-section">
                        <div class="sstats-rb-header">
                            <span class="sstats-rb-title">🔬 Cơ cấu Đường tiếp cận (${shortName1})</span>
                            <span class="sstats-rb-summary">MIS: <strong>${p1.misPct.toFixed(1)}%</strong> (${p1.misCases} ca)</span>
                        </div>
                        <div class="sstats-rb-bar-stack" role="img" aria-label="Thanh tỷ lệ đường tiếp cận phẫu thuật">
                            <div class="sstats-rb-seg" style="width:${p1.total > 0 ? ((p1.noisoiCases / p1.total) * 100).toFixed(1) : 0}%;background:#16a34a" title="Nội soi: ${p1.noisoiCases} ca"></div>
                            <div class="sstats-rb-seg" style="width:${p1.total > 0 ? ((p1.robotCases / p1.total) * 100).toFixed(1) : 0}%;background:#333C83" title="Robot: ${p1.robotCases} ca"></div>
                            <div class="sstats-rb-seg" style="width:${p1.openPct.toFixed(1)}%;background:#be123c" title="Mổ mở: ${p1.openCases} ca"></div>
                            <div class="sstats-rb-seg" style="width:${p1.total > 0 ? ((p1.nsthCases / p1.total) * 100).toFixed(1) : 0}%;background:#7c3aed" title="NSTH: ${p1.nsthCases} ca"></div>
                        </div>
                        <div class="sstats-rb-pills-grid">
                            <div class="sstats-rb-pill"><span class="sstats-rb-dot" style="background:#16a34a"></span><span>Nội soi: <strong>${p1.noisoiCases}</strong> ca (${p1.total > 0 ? ((p1.noisoiCases / p1.total) * 100).toFixed(1) : '0.0'}%)</span></div>
                            <div class="sstats-rb-pill"><span class="sstats-rb-dot" style="background:#333C83"></span><span>Robot: <strong>${p1.robotCases}</strong> ca (${p1.total > 0 ? ((p1.robotCases / p1.total) * 100).toFixed(1) : '0.0'}%)</span></div>
                            <div class="sstats-rb-pill"><span class="sstats-rb-dot" style="background:#be123c"></span><span>Mổ mở: <strong>${p1.openCases}</strong> ca (${p1.openPct.toFixed(1)}%)</span></div>
                            <div class="sstats-rb-pill"><span class="sstats-rb-dot" style="background:#7c3aed"></span><span>NSTH: <strong>${p1.nsthCases}</strong> ca (${p1.total > 0 ? ((p1.nsthCases / p1.total) * 100).toFixed(1) : '0.0'}%)</span></div>
                        </div>
                    </div>

                    <div class="sstats-rb-section">
                        <div class="sstats-rb-header">
                            <span class="sstats-rb-title">📋 Cơ cấu Phân loại & Phẫu thuật Ung thư</span>
                            <span class="sstats-rb-summary">K ĐT-TT: <strong>${p1.oncologyResections || 0}</strong> ca (${p1.oncologyResectionPct || 0}%)</span>
                        </div>
                        <div class="sstats-rb-bar-stack" role="img" aria-label="Thanh tỷ lệ phân loại phẫu thuật">
                            <div class="sstats-rb-seg" style="width:${p1.yeucauPct.toFixed(1)}%;background:#d97706" title="Mổ Yêu cầu: ${p1.electiveReq} ca"></div>
                            <div class="sstats-rb-seg" style="width:${p1.total > 0 ? ((p1.electiveRoutine / p1.total) * 100).toFixed(1) : 0}%;background:#0284c7" title="Mổ Chương trình: ${p1.electiveRoutine} ca"></div>
                            <div class="sstats-rb-seg" style="width:${p1.total > 0 ? ((p1.urgent / p1.total) * 100).toFixed(1) : 0}%;background:#dc2626" title="Mổ Bán khẩn: ${p1.urgent} ca"></div>
                            <div class="sstats-rb-seg" style="width:${p1.total > 0 ? (((p1.typeRobot || 0) / p1.total) * 100).toFixed(1) : 0}%;background:#333C83" title="Loại Robot: ${p1.typeRobot || 0} ca"></div>
                        </div>
                        <div class="sstats-rb-pills-grid">
                            <div class="sstats-rb-pill"><span class="sstats-rb-dot" style="background:#d97706"></span><span>Mổ Yêu cầu: <strong>${p1.electiveReq}</strong> ca (${p1.yeucauPct.toFixed(1)}%)</span></div>
                            <div class="sstats-rb-pill"><span class="sstats-rb-dot" style="background:#0284c7"></span><span>Chương trình: <strong>${p1.electiveRoutine}</strong> ca (${p1.total > 0 ? ((p1.electiveRoutine / p1.total) * 100).toFixed(1) : '0.0'}%)</span></div>
                            <div class="sstats-rb-pill"><span class="sstats-rb-dot" style="background:#dc2626"></span><span>Bán khẩn: <strong>${p1.urgent}</strong> ca (${p1.total > 0 ? ((p1.urgent / p1.total) * 100).toFixed(1) : '0.0'}%)</span></div>
                            <div class="sstats-rb-pill"><span class="sstats-rb-dot" style="background:#333C83"></span><span>Loại Robot: <strong>${p1.typeRobot || 0}</strong> ca · K: <strong>${p1.oncologyResections || 0}</strong></span></div>
                        </div>
                    </div>
                </div>

                <!-- CLINICAL DISCLAIMER -->
                <div class="sstats-clinical-disclaimer">
                    ⚠️ <em>Chỉ số số lượng ca mổ và thời gian phẫu thuật phụ thuộc vào phân công lịch mổ, cơ cấu ca khó/phức tạp và tính chất cấp cứu; dùng phục vụ tự đánh giá chuyên môn và quản lý chất lượng.</em>
                </div>
            </div>

            <!-- CỘT PHẢI: BẢNG MA TRẬN ĐỐI CHUẨN 6 TRỤC -->
            <div class="card sstats-matrix-card">
                <div class="sstats-matrix-header">
                    <h3 class="sstats-matrix-title">${this._ico('bar-chart', 16)} Bảng Phân Tích Cơ Cấu 6 Trục Lâm Sàng</h3>
                    <span class="sstats-matrix-hint">Nhấn vào trục để lọc nhật ký</span>
                </div>

                <div class="sstats-matrix-table-container">
                    <table class="sstats-matrix-table">
                        <thead>
                            <tr>
                                <th>
                                    <div class="sstats-axis-top-row sstats-axis-thead-row">
                                        <span>Trục Năng Lực Lâm Sàng</span>
                                        <span>
                                            ${hasCompare
                                                ? `<span style="color:var(--primary)">${shortName1}</span> vs <span style="color:var(--state-danger)">${shortName2}</span>`
                                                : `Số ca (${shortName1}) · Tỷ trọng`}
                                        </span>
                                    </div>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            ${Object.keys(this.CLINICAL_AXES).map(k => {
                                const ax = this.CLINICAL_AXES[k];
                                const c1 = p1.axisCounts[k] || 0;
                                const pct1 = p1.axisPct[k] || 0;
                                const c2 = p2 ? (p2.axisCounts[k] || 0) : 0;
                                const pct2 = p2 ? (p2.axisPct[k] || 0) : 0;
                                const delta = Math.round((pct1 - pct2) * 10) / 10;
                                const isActiveAxis = this.logbookFilterAxis === k;
                                const subBreakdown = this.SUB_AXIS_MAP[k] || {};
                                const subEntries = Object.entries(subBreakdown);
                                return `
                                <tr class="sstats-matrix-tr-clickable ${isActiveAxis ? 'is-active-axis' : ''}" 
                                    onclick="SurgeryStatsPage.setLogbookFilterAxis('${isActiveAxis ? 'all' : k}')" 
                                    title="Nhấp để ${isActiveAxis ? 'xóa lọc nhóm này' : `lọc danh sách ca mổ nhóm ${ax.label}`}">
                                    <td class="sstats-matrix-axis-cell">
                                        <div class="sstats-axis-top-row ${hasCompare ? 'is-compare-row' : ''}">
                                            <div class="sstats-axis-name">
                                                <span class="sstats-axis-icon" style="background:${ax.color}18;color:${ax.color}">${ax.icon}</span>
                                                <strong class="sstats-axis-title-strong">${ax.label} ${isActiveAxis ? '🔍' : ''}</strong>
                                            </div>
                                            ${hasCompare ? `
                                            <div class="sstats-axis-metrics-right is-compare">
                                                <span class="sstats-matrix-num" style="color:var(--primary)">
                                                    <strong>${c1}</strong> ca <span class="sstats-matrix-pct">(${pct1.toFixed(1)}%)</span>
                                                </span>
                                                <span class="sstats-axis-vs-inline">vs</span>
                                                <span class="sstats-matrix-num" style="color:var(--state-danger)">
                                                    <strong>${c2}</strong> ca <span class="sstats-matrix-pct">(${pct2.toFixed(1)}%)</span>
                                                </span>
                                                <span class="sstats-delta-badge ${delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'zero'}">
                                                    ${delta > 0 ? `+${delta.toFixed(1)}%` : delta < 0 ? `${delta.toFixed(1)}%` : '0.0%'}
                                                </span>
                                            </div>
                                            ` : `
                                            <div class="sstats-axis-metrics-right">
                                                <span class="sstats-matrix-num" style="color:var(--primary)"><strong>${c1}</strong> ca</span>
                                                <span class="sstats-axis-pct-badge" style="background:${ax.color}18;color:${ax.color};border:1px solid ${ax.color}35"><strong>${pct1.toFixed(1)}%</strong></span>
                                            </div>
                                            `}
                                        </div>
                                        <div class="sstats-axis-bar-track">
                                            <div class="sstats-axis-bar-fill" style="width:${Math.min(100, pct1)}%;background:${ax.color}"></div>
                                        </div>
                                        <div class="sstats-axis-sub-breakdown">
                                            ${subEntries.map(([subKey, subLabel]) => `<span class="sstats-subaxis-chip">${subLabel}: <strong>${p1.subAxisCounts[subKey] || 0}</strong></span>`).join('')}
                                        </div>
                                    </td>
                                </tr>`;
                            }).join('')}
                            ${(p1.unclassifiedCount > 0 || (p2 && p2.unclassifiedCount > 0)) ? (() => {
                                const u1 = p1.unclassifiedCount || 0;
                                const upct1 = p1.unclassifiedPct || 0;
                                const u2 = p2 ? (p2.unclassifiedCount || 0) : 0;
                                const upct2 = p2 ? (p2.unclassifiedPct || 0) : 0;
                                const udelta = Math.round((upct1 - upct2) * 10) / 10;
                                const isUnclassActive = this.logbookFilterAxis === 'unclassified';
                                return `
                                <tr class="sstats-matrix-tr-clickable sstats-unclassified-tr ${isUnclassActive ? 'is-active-axis' : ''}"
                                    onclick="SurgeryStatsPage.setLogbookFilterAxis('${isUnclassActive ? 'all' : 'unclassified'}')"
                                    title="Nhấp để ${isUnclassActive ? 'xóa lọc nhóm này' : 'lọc danh sách các ca chưa phân loại hoặc ngoại khoa khác'}">
                                    <td class="sstats-matrix-axis-cell">
                                        <div class="sstats-axis-top-row ${hasCompare ? 'is-compare-row' : ''}">
                                            <div class="sstats-axis-name">
                                                <span class="sstats-axis-icon" style="background:var(--ds-warn-bg);color:var(--ds-warn-text)">⚠️</span>
                                                <div>
                                                    <strong class="sstats-axis-title-strong" style="color:var(--ds-warn-text)">Chưa phân loại / Ngoại khoa khác ${isUnclassActive ? '🔍' : ''}</strong>
                                                    <div class="sstats-axis-sub">Cần rà soát chẩn đoán và phương pháp mổ</div>
                                                </div>
                                            </div>
                                            ${hasCompare ? `
                                            <div class="sstats-axis-metrics-right is-compare">
                                                <span class="sstats-matrix-num" style="color:var(--primary)">
                                                    <strong>${u1}</strong> ca <span class="sstats-matrix-pct">(${upct1.toFixed(1)}%)</span>
                                                </span>
                                                <span class="sstats-axis-vs-inline">vs</span>
                                                <span class="sstats-matrix-num" style="color:var(--state-danger)">
                                                    <strong>${u2}</strong> ca <span class="sstats-matrix-pct">(${upct2.toFixed(1)}%)</span>
                                                </span>
                                                <span class="sstats-delta-badge zero">
                                                    ${udelta > 0 ? `+${udelta.toFixed(1)}%` : udelta < 0 ? `${udelta.toFixed(1)}%` : '0.0%'}
                                                </span>
                                            </div>
                                            ` : `
                                            <div class="sstats-axis-metrics-right">
                                                <span class="sstats-matrix-num" style="color:var(--primary)"><strong>${u1}</strong> ca</span>
                                                <span class="sstats-axis-pct-badge" style="background:var(--ds-warn-bg);color:var(--ds-warn-text);border:1px solid var(--ds-warn-border)"><strong>${upct1.toFixed(1)}%</strong></span>
                                            </div>
                                            `}
                                        </div>
                                    </td>
                                </tr>`;
                            })() : ''}
                        </tbody>
                        <tfoot>
                            <tr class="sstats-matrix-total-row">
                                <td>
                                    <div class="sstats-axis-top-row ${hasCompare ? 'is-compare-row' : ''}">
                                        <strong style="font-size:0.98rem">TỔNG CỘNG TOÀN BỘ</strong>
                                        ${hasCompare ? `
                                        <div class="sstats-axis-metrics-right is-compare">
                                            <span style="color:var(--primary);font-weight:800;font-size:1rem">${p1.doctor.id === 'dept_avg' ? `${p1.total.toFixed(1)} ca` : `${p1.total} ca`}</span>
                                            <span class="sstats-axis-vs-inline">vs</span>
                                            <span style="color:var(--state-danger);font-weight:800;font-size:1rem">${p2.doctor.id === 'dept_avg' ? `${p2.total.toFixed(1)} ca` : `${p2.total} ca`}</span>
                                            <span class="sstats-delta-badge ${totalDiff >= 0 ? 'pos' : 'neg'}" title="${totalDiff >= 0 ? `+${totalDiff.toFixed(1)}` : totalDiff.toFixed(1)} ca">
                                                ${totalPctDiff >= 0 ? `+${totalPctDiff.toFixed(1)}%` : `${totalPctDiff.toFixed(1)}%`}
                                            </span>
                                        </div>
                                        ` : `
                                        <div class="sstats-axis-metrics-right">
                                            <span style="color:var(--primary);font-weight:800;font-size:1.05rem">${p1.doctor.id === 'dept_avg' ? `${p1.total.toFixed(1)} ca` : `${p1.total} ca`}</span>
                                            <span class="sstats-axis-pct-badge" style="background:var(--primary-a10);color:var(--primary);border:1px solid var(--primary-a20)"><strong>100%</strong></span>
                                        </div>
                                        `}
                                    </div>
                                </td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
                <div class="sstats-matrix-footer-note">
                    Phân loại năng lực lâm sàng chuyên sâu Khoa Phẫu thuật Đại trực tràng (Chuẩn Cleveland Clinic DDSI / ASCRS)
                </div>
            </div>
        </div>

        <!-- BẢNG NHẬT KÝ PHẪU THUẬT CỦA BÁC SĨ ĐƯỢC CHỌN -->
        ${(() => {
            // Lọc danh sách ca phẫu thuật
            let filteredCases = p1.cases;
            const isFiltered = (this.logbookFilterAxis !== 'all') || 
                               (this.logbookFilterSubAxis !== 'all') ||
                               (this.logbookFilterApproach !== 'all') || 
                               (this.logbookFilterType !== 'all') || 
                               (this.logbookSearch && this.logbookSearch.trim().length > 0);

            if (this.logbookFilterAxis === 'unclassified') {
                filteredCases = filteredCases.filter(s => this.classifySurgery(s) === 'unclassified');
            } else if (this.logbookFilterAxis !== 'all') {
                filteredCases = filteredCases.filter(s => this.classifySurgery(s) === this.logbookFilterAxis);
            }

            if (this.logbookFilterSubAxis && this.logbookFilterSubAxis !== 'all') {
                filteredCases = filteredCases.filter(s => {
                    const d = this.classifySurgeryDetail(s);
                    return d.subAxis === this.logbookFilterSubAxis;
                });
            }

            if (this.logbookFilterApproach !== 'all') {
                filteredCases = filteredCases.filter(s => SurgeryMetrics.resolveApproach(s) === this.logbookFilterApproach);
            }

            if (this.logbookFilterType !== 'all') {
                filteredCases = filteredCases.filter(s => SurgeryMetrics.resolveSurgeryType(s) === this.logbookFilterType);
            }

            if (this.logbookSearch && this.logbookSearch.trim()) {
                const q = this.logbookSearch.trim().toLowerCase();
                filteredCases = filteredCases.filter(s => 
                    (s.patientName || '').toLowerCase().includes(q) ||
                    (s.diagnosis || '').toLowerCase().includes(q) ||
                    (s.method || '').toLowerCase().includes(q) ||
                    String(s.birthYear || '').includes(q) ||
                    (s.notes || '').toLowerCase().includes(q)
                );
            }

            const displayCases = this.showAllLogbookCases ? filteredCases : filteredCases.slice(0, 100);
            const activeFilterCount = (this.logbookFilterAxis !== 'all' ? 1 : 0)
                + (this.logbookFilterSubAxis !== 'all' ? 1 : 0)
                + (this.logbookFilterApproach !== 'all' ? 1 : 0)
                + (this.logbookFilterType !== 'all' ? 1 : 0);

            return `
            <div class="card sstats-logbook-card" id="sstats-logbook-section">
                <div class="sstats-logbook-header">
                    <div>
                        <h3 class="sstats-logbook-title">${this._ico('book-open', 16)} Nhật Ký Phẫu Thuật Chi Tiết — ${name1} (${p1.doctor.id === 'dept_avg' ? `${p1.total.toFixed(1)} ca` : `${p1.total} ca`})</h3>
                        <p class="sstats-logbook-subtitle">${(p1.doctor.id === 'dept_total' || p1.doctor.id === 'dept_avg') ? `Danh sách toàn bộ ca phẫu thuật của toàn khoa trong khoảng thời gian đã chọn` : `Danh sách ca phẫu thuật của BS mổ chính trong khoảng thời gian đã chọn`}</p>
                    </div>
                </div>

                <!-- THANH BỘ LỌC TÌM KIẾM NHANH (FILTER TOOLBAR) -->
                <div class="sstats-filter-toolbar">
                    <div class="sstats-filter-search-row">
                        <div class="sstats-filter-search-box">
                            <span class="sstats-filter-search-icon">🔍</span>
                            <input type="text" 
                                   id="sstats-logbook-search-input" 
                                   class="form-control sstats-filter-search-input" 
                                   aria-label="Tìm kiếm sổ tay phẫu thuật"
                                   placeholder="Tìm tên BN, năm sinh, chẩn đoán, PP mổ..." 
                                   value="${(this.logbookSearch || '').replace(/"/g, '&quot;')}" 
                                   oninput="SurgeryStatsPage.setLogbookSearch(this.value)">
                            ${this.logbookSearch ? `
                                <button class="sstats-clear-search-btn" onclick="SurgeryStatsPage.setLogbookSearch('')" aria-label="Xóa tìm kiếm" title="Xóa tìm kiếm">${this._ico('x', 13)}</button>
                            ` : ''}
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm sstats-mobile-logbook-filter-btn ${activeFilterCount > 0 ? 'has-filters' : ''}" id="sstats-mobile-logbook-filter-btn" onclick="SurgeryStatsPage.openMobileLogbookFilterSheet(${p1.unclassifiedCount || 0})">
                            ${this._ico('sliders', 14)} Bộ lọc${activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                        </button>
                    </div>
                    <div class="sstats-filter-controls">
                        <select class="form-control sstats-filter-select" aria-label="Lọc theo nhóm Radar 6 trục" onchange="SurgeryStatsPage.setLogbookFilterAxis(this.value)">
                            <option value="all">🎯 Tất cả nhóm Radar (6 trục)</option>
                            ${Object.entries(this.CLINICAL_AXES).map(([k, ax]) => `
                                <option value="${k}" ${this.logbookFilterAxis === k ? 'selected' : ''}>${ax.icon} ${ax.label}</option>
                            `).join('')}
                            ${(p1.unclassifiedCount > 0) ? `
                                <option value="unclassified" ${this.logbookFilterAxis === 'unclassified' ? 'selected' : ''}>⚠️ Chưa phân loại (${p1.unclassifiedCount})</option>
                            ` : ''}
                        </select>

                        ${(this.logbookFilterAxis !== 'all' && this.SUB_AXIS_MAP[this.logbookFilterAxis]) ? `
                        <select class="form-control sstats-filter-select" aria-label="Lọc theo phân nhóm con" onchange="SurgeryStatsPage.setLogbookFilterSubAxis(this.value)">
                            <option value="all">Tất cả phân nhóm con</option>
                            ${Object.entries(this.SUB_AXIS_MAP[this.logbookFilterAxis]).map(([subKey, subName]) => `
                                <option value="${subKey}" ${this.logbookFilterSubAxis === subKey ? 'selected' : ''}>${subName}</option>
                            `).join('')}
                        </select>
                        ` : ''}

                        <select class="form-control sstats-filter-select" aria-label="Lọc theo đường mổ" onchange="SurgeryStatsPage.setLogbookFilterApproach(this.value)">
                            <option value="all">🔪 Tất cả đường mổ</option>
                            <option value="noisoi" ${this.logbookFilterApproach === 'noisoi' ? 'selected' : ''}>🔬 Nội soi</option>
                            <option value="mo" ${this.logbookFilterApproach === 'mo' ? 'selected' : ''}>🔪 Mổ mở</option>
                            <option value="robot" ${this.logbookFilterApproach === 'robot' ? 'selected' : ''}>🤖 Robot</option>
                            <option value="nsth" ${this.logbookFilterApproach === 'nsth' ? 'selected' : ''}>⚡ NSTH</option>
                        </select>

                        <select class="form-control sstats-filter-select" aria-label="Lọc theo loại phẫu thuật" onchange="SurgeryStatsPage.setLogbookFilterType(this.value)">
                            <option value="all">📋 Tất cả loại PT</option>
                            <option value="chuongtrinh" ${this.logbookFilterType === 'chuongtrinh' ? 'selected' : ''}>📅 Chương trình</option>
                            <option value="yeucau" ${this.logbookFilterType === 'yeucau' ? 'selected' : ''}>⭐ Yêu cầu</option>
                            <option value="bankhan" ${this.logbookFilterType === 'bankhan' ? 'selected' : ''}>🚨 Bán khẩn</option>
                            <option value="robot" ${this.logbookFilterType === 'robot' ? 'selected' : ''}>🤖 Robot</option>
                        </select>

                        ${isFiltered ? `
                            <button class="btn btn-secondary btn-sm sstats-reset-filters-btn" onclick="SurgeryStatsPage.resetLogbookFilters()" title="Xóa tất cả bộ lọc">
                                ${this._ico('x', 13)} Đặt lại (${filteredCases.length})
                            </button>
                        ` : ''}
                    </div>
                </div>

                <div class="sstats-logbook-table-container">
                    ${filteredCases.length === 0 ? `
                        <div class="sstats-empty-filter-state">
                            <div style="font-size: 2rem; margin-bottom: 8px;">🔍</div>
                            <h4 style="margin: 0 0 6px 0; font-size: 0.95rem; color: var(--text-primary);">Không tìm thấy ca phẫu thuật phù hợp</h4>
                            <p style="margin: 0 0 12px 0; font-size: 0.8rem; color: var(--text-muted);">
                                Vui lòng thử từ khóa tìm kiếm khác hoặc thay đổi các tiêu chí lọc.
                            </p>
                            <button class="btn btn-secondary btn-sm" onclick="SurgeryStatsPage.resetLogbookFilters()">
                                ${this._ico('x', 13)} Xóa tất cả bộ lọc
                            </button>
                        </div>
                    ` : `
                        <div class="sstats-desktop-logbook-table">
                        <table class="sstats-table">
                            <thead>
                                <tr>
                                    <th class="sstats-th-stt">STT</th>
                                    <th>Ngày mổ</th>
                                    <th>Họ tên BN</th>
                                    <th>Năm sinh</th>
                                    <th>Chẩn đoán</th>
                                    <th>PP Phẫu thuật</th>
                                    <th>Hạng PT</th>
                                    <th>Nhóm Radar</th>
                                    <th>Phân nhóm con</th>
                                    <th>Đường mổ</th>
                                    <th>Loại PT</th>
                                    <th>BS mổ chính</th>
                                    <th>TG mổ</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${displayCases.map((s, idx) => {
                                    const axis = this.classifySurgery(s);
                                    const axisInfo = (axis === 'unclassified') ? this.UNCLASSIFIED_AXIS : this.CLINICAL_AXES[axis];
                                    const detail = this.classifySurgeryDetail(s);
                                    const subAxisName = this.getSubAxisLabel(axis, detail.subAxis);
                                    const resolvedType = SurgeryMetrics.resolveSurgeryType(s);
                                    const typeInfo = SURGERY_TYPES[resolvedType] || (resolvedType === 'robot' ? { label: 'Robot', color: 'var(--surgery-robot, #333C83)' } : SURGERY_TYPES.chuongtrinh);
                                    const resolvedApproach = SurgeryMetrics.resolveApproach(s);
                                    const rankMeta = this.resolveCaseColumnRankAndDvkt(s);
                                    const rankSlug = this._rankSlug(rankMeta.rankBucket);
                                    const approachMap = { mo: 'Mổ mở', noisoi: 'Nội soi', nsth: 'NSTH', robot: 'Robot', unknown: 'Chưa rõ' };
                                    const doc = allDocs.find(d => this.normId(d.id) === this.normId(s.mainSurgeon));
                                    const docName = doc ? doc.name : (s.mainSurgeon ? `BS #${s.mainSurgeon}` : '—');
                                    const durStr = s.duration ? `${s.duration}p` : '—';
                                    const dateStr = Utils.formatDate(s.date);
                                    return `
                                    <tr onclick="SurgeryPage.viewDetail(${s.id})" class="sstats-detail-tr-clickable" title="Xem chi tiết ca mổ">
                                        <td class="sstats-td-stt">${idx + 1}</td>
                                        <td>${dateStr}</td>
                                        <td><strong>${s.patientName ? Utils.escapeHtml(Utils.normalizePatientName(s.patientName)) : (s.id ? 'BN #' + s.id : '—')}</strong></td>
                                        <td>${s.birthYear || '—'}</td>
                                        <td class="sstats-td-text">${s.diagnosis || '—'}</td>
                                        <td class="sstats-td-text">${s.method || '—'}</td>
                                        <td><span class="sstats-rank-pill is-${rankSlug}" title="${Utils.escapeHtml([rankMeta.dvktCode, rankMeta.dvktOfficialName].filter(Boolean).join(' — '))}">${Utils.escapeHtml(rankMeta.rankBucket)}</span></td>
                                        <td><span class="sstats-radar-tag" style="background:${axisInfo.color}18;color:${axisInfo.color};border:1px solid ${axisInfo.color}40">${axisInfo.icon} ${axisInfo.label}</span></td>
                                        <td class="sstats-td-text" style="font-size:0.78rem;color:var(--text-secondary)">${subAxisName}</td>
                                        <td><span class="approach-tag approach-${resolvedApproach}">${approachMap[resolvedApproach] || resolvedApproach}</span></td>
                                        <td><span class="surgery-type-badge" style="background:${typeInfo.color};color:${typeInfo.onColor || 'var(--on-primary, #fff)'}">${typeInfo.label}</span></td>
                                        <td style="font-size:0.8rem;font-weight:600;color:var(--text-primary)">${docName}</td>
                                        <td style="font-size:0.8rem;text-align:right">${durStr}</td>
                                    </tr>`;
                                }).join('')}
                            </tbody>
                        </table>
                        </div>
                        ${this._renderMobileLogbookCards(displayCases, allDocs)}
                        <div class="sstats-logbook-footer">
                            <span class="sstats-more-hint">
                                ${this.showAllLogbookCases 
                                    ? `Đang hiển thị toàn bộ ${filteredCases.length} ca phẫu thuật ${isFiltered ? `(đã lọc từ ${p1.cases.length} ca gốc)` : ''}` 
                                    : `Đang hiển thị ${Math.min(100, filteredCases.length)} / ${filteredCases.length} ca phẫu thuật ${isFiltered ? `(đã lọc từ ${p1.cases.length} ca gốc)` : 'gần nhất'}`}
                            </span>
                            ${filteredCases.length > 100 ? `
                                <button class="btn btn-secondary btn-sm sstats-expand-btn" onclick="SurgeryStatsPage.toggleShowAllCases()">
                                    ${this.showAllLogbookCases ? `${this._ico('chevron-down', 14)} Thu gọn về 100 ca gần nhất` : `${this._ico('book-open', 14)} Xem toàn bộ ${filteredCases.length} ca`}
                                </button>
                            ` : ''}
                        </div>
                    `}
                </div>
            </div>`;
        })()}
        </div>`;
    },

    // ===== SVG RADAR CHART GENERATOR =====
    _renderRadarSVG(p1, p2, options = {}) {
        const width = 540;
        const height = 390;
        const cx = width / 2;
        const cy = height / 2 + 2;
        const radius = 102;
        const axisKeys = Object.keys(this.CLINICAL_AXES);
        const numAxes = axisKeys.length;
        const hasCompare = !!p2;
        const mode = options.mode || this.radarScaleMode || 'pct';
        const isPct = (mode === 'pct');
        const exportMode = !!options.exportMode;

        // Determine max scale (percentage ceiling {50%, 75%, 100%} or count scale multiple of 4)
        let maxScale = 50;
        if (isPct) {
            const maxPct1 = Math.max(0, ...axisKeys.map(k => (p1 && p1.axisPct && p1.axisPct[k]) || 0));
            const maxPct2 = hasCompare ? Math.max(0, ...axisKeys.map(k => (p2 && p2.axisPct && p2.axisPct[k]) || 0)) : 0;
            const maxPct = Math.max(maxPct1, maxPct2);
            if (maxPct <= 50) maxScale = 50;
            else if (maxPct <= 75) maxScale = 75;
            else maxScale = 100;
        } else {
            const maxVal1 = Math.max(0, ...axisKeys.map(k => (p1 && p1.axisCounts && p1.axisCounts[k]) || 0));
            const maxVal2 = hasCompare ? Math.max(0, ...axisKeys.map(k => (p2 && p2.axisCounts && p2.axisCounts[k]) || 0)) : 0;
            const maxVal = Math.max(maxVal1, maxVal2);
            maxScale = Math.max(4, Math.ceil(maxVal / 4) * 4);
        }

        // Calculate angle coordinates
        const angleSlice = (Math.PI * 2) / numAxes;
        const getCoord = (value, index, max) => {
            const angle = index * angleSlice - Math.PI / 2;
            const safeMax = max > 0 ? max : 1;
            const r = Math.min(radius, (Math.max(0, value) / safeMax) * radius);
            return {
                x: cx + r * Math.cos(angle),
                y: cy + r * Math.sin(angle)
            };
        };

        const borderColor = exportMode ? '#cbd5e1' : 'var(--border, #cbd5e1)';
        const textPrimaryColor = exportMode ? '#0f172a' : 'var(--text-primary, #0f172a)';
        const textMutedColor = exportMode ? '#64748b' : 'var(--text-muted, #64748b)';
        const p1Color = exportMode ? '#1D2357' : (Utils.cssVar('--primary') || '#1D2357');
        const p2Color = exportMode ? '#CB242D' : (Utils.cssVar('--state-danger') || '#CB242D');
        const p1Accent = exportMode ? '#1878B4' : (Utils.cssVar('--accent') || '#1878B4');

        // 4 concentric hexagonal rings [25%, 50%, 75%, 100% of maxScale]
        const levels = [0.25, 0.50, 0.75, 1.00];
        let gridSVG = '';
        let scaleLabelsSVG = '';
        const haloColor = exportMode ? '#ffffff' : 'var(--bg-secondary, #ffffff)';
        levels.forEach((lvl, lvlIdx) => {
            const pts = [];
            for (let i = 0; i < numAxes; i++) {
                const angle = i * angleSlice - Math.PI / 2;
                const r = lvl * radius;
                pts.push(`${cx + r * Math.cos(angle)},${cy + r * Math.sin(angle)}`);
            }
            gridSVG += `<polygon points="${pts.join(' ')}" class="sstats-radar-grid" stroke="${borderColor}" stroke-dasharray="${lvlIdx === levels.length - 1 ? 'none' : '2,3'}" fill="none" stroke-width="1.2" />`;
            // Scale label rendered above polygon with clean halo
            const rawRingVal = lvl * maxScale;
            const labelVal = isPct
                ? `${Number.isInteger(rawRingVal) ? rawRingVal : rawRingVal.toFixed(1)}%`
                : Math.round(rawRingVal);
            scaleLabelsSVG += `<text x="${cx + 7}" y="${cy - lvl * radius + 11}" class="sstats-radar-grid-label" fill="${textMutedColor}" font-size="10.5" font-weight="700" style="paint-order:stroke;stroke:${haloColor};stroke-width:3px;stroke-linejoin:round;">${labelVal}</text>`;
        });

        // Axis spokes & labels (smart non-clipping positions inside 540x390 viewBox)
        let spokesSVG = '';
        let labelsSVG = '';
        const labelPositions = [
            { lx: cx,       ly: 34,  anchor: 'middle' }, // 0: Top (Đại tràng)
            { lx: cx + 132, ly: 82,  anchor: 'middle' }, // 1: Top-Right (Trực tràng)
            { lx: cx + 132, ly: 312, anchor: 'middle' }, // 2: Bottom-Right (Hậu môn – Sàn chậu)
            { lx: cx,       ly: 360, anchor: 'middle' }, // 3: Bottom (Đóng & Mở HMNT)
            { lx: cx - 128, ly: 312, anchor: 'middle' }, // 4: Bottom-Left (Thoát vị & Phục hồi Thành bụng)
            { lx: cx - 128, ly: 82,  anchor: 'middle' }  // 5: Top-Left (Tiêu hóa trên, Gan mật & Phối hợp)
        ];

        axisKeys.forEach((k, i) => {
            const ax = this.CLINICAL_AXES[k];
            const endCoord = getCoord(maxScale, i, maxScale);
            spokesSVG += `<line x1="${cx}" y1="${cy}" x2="${endCoord.x}" y2="${endCoord.y}" stroke="${borderColor}" stroke-width="1.3" />`;

            const pos = labelPositions[i] || { lx: cx, ly: cy, anchor: 'middle' };
            const lx = pos.lx;
            const ly = pos.ly;
            const anchor = pos.anchor;

            const c1 = (p1 && p1.axisCounts && p1.axisCounts[k]) || 0;
            const pct1 = (p1 && p1.axisPct && p1.axisPct[k]) || 0;
            const c2 = p2 ? ((p2.axisCounts && p2.axisCounts[k]) || 0) : 0;
            const pct2 = p2 ? ((p2.axisPct && p2.axisPct[k]) || 0) : 0;

            labelsSVG += `
            <g class="sstats-radar-axis-label-group">
                <text x="${lx}" y="${ly - 6}" text-anchor="${anchor}" class="sstats-radar-axis-title" fill="${textPrimaryColor}" font-size="13" font-weight="700">
                    ${ax.label}
                </text>
                <text x="${lx}" y="${ly + 11}" text-anchor="${anchor}" class="sstats-radar-axis-values" font-size="12">
                    ${hasCompare 
                        ? (isPct 
                            ? `<tspan fill="${p1Color}" font-weight="700">${pct1.toFixed(0)}%</tspan> <tspan fill="${textMutedColor}">vs</tspan> <tspan fill="${p2Color}" font-weight="700">${pct2.toFixed(0)}%</tspan>`
                            : `<tspan fill="${p1Color}" font-weight="700">${c1}</tspan> <tspan fill="${textMutedColor}">vs</tspan> <tspan fill="${p2Color}" font-weight="700">${c2}</tspan>`)
                        : (isPct
                            ? `<tspan fill="${p1Color}" font-weight="700">${pct1.toFixed(1)}%</tspan> <tspan fill="${textMutedColor}">(${c1} ca)</tspan>`
                            : `<tspan fill="${p1Color}" font-weight="700">${c1} ca</tspan> <tspan fill="${textMutedColor}">(${pct1.toFixed(0)}%)</tspan>`)}
                </text>
            </g>`;
        });

        // Polygon 1 (Doctor 1 - Navy)
        const poly1Pts = [];
        const poly1Dots = [];
        axisKeys.forEach((k, i) => {
            const val = isPct ? ((p1 && p1.axisPct && p1.axisPct[k]) || 0) : ((p1 && p1.axisCounts && p1.axisCounts[k]) || 0);
            const pt = getCoord(val, i, maxScale);
            poly1Pts.push(`${pt.x},${pt.y}`);
            poly1Dots.push(`<circle cx="${pt.x}" cy="${pt.y}" r="4.5" fill="${p1Color}" stroke="#ffffff" stroke-width="1.5" class="sstats-radar-dot" data-axis="${k}" data-doc="1" />`);
        });

        // Polygon 2 (Doctor 2 - Crimson / Danger - Only if hasCompare)
        const poly2Pts = [];
        const poly2Dots = [];
        if (hasCompare) {
            axisKeys.forEach((k, i) => {
                const val = isPct ? ((p2.axisPct && p2.axisPct[k]) || 0) : ((p2.axisCounts && p2.axisCounts[k]) || 0);
                const pt = getCoord(val, i, maxScale);
                poly2Pts.push(`${pt.x},${pt.y}`);
                poly2Dots.push(`<circle cx="${pt.x}" cy="${pt.y}" r="4" fill="${p2Color}" stroke="#ffffff" stroke-width="1.5" class="sstats-radar-dot" data-axis="${k}" data-doc="2" />`);
            });
        }

        return `
        <svg viewBox="0 0 ${width} ${height}" class="sstats-radar-svg" data-max-scale="${maxScale}" data-mode="${mode}" xmlns="http://www.w3.org/2000/svg">
            <defs>
                <linearGradient id="p1Grad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="${p1Color}" stop-opacity="0.35" />
                    <stop offset="100%" stop-color="${p1Accent}" stop-opacity="0.15" />
                </linearGradient>
                ${hasCompare ? `
                <linearGradient id="p2Grad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="${p2Color}" stop-opacity="0.30" />
                    <stop offset="100%" stop-color="#f43f5e" stop-opacity="0.12" />
                </linearGradient>
                ` : ''}
                <filter id="radarGlow" x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow dx="0" dy="2" stdDeviation="3" flood-opacity="0.15" />
                </filter>
            </defs>

            <!-- Background Grid Web -->
            ${gridSVG}
            ${spokesSVG}

            <!-- Doctor 2 Polygon (Crimson / Danger - Underneath) -->
            ${hasCompare ? `
            <polygon points="${poly2Pts.join(' ')}" fill="url(#p2Grad)" stroke="${p2Color}" stroke-width="2.2" stroke-dasharray="4,3" class="sstats-polygon-p2" filter="url(#radarGlow)" />
            ${poly2Dots.join('')}
            ` : ''}

            <!-- Doctor 1 Polygon (Navy - On Top) -->
            <polygon points="${poly1Pts.join(' ')}" fill="url(#p1Grad)" stroke="${p1Color}" stroke-width="2.5" class="sstats-polygon-p1" filter="url(#radarGlow)" />
            ${poly1Dots.join('')}

            <!-- Scale Ring Labels & Axis Labels -->
            ${scaleLabelsSVG}
            ${labelsSVG}
        </svg>`;
    },

    // ===== RENDER TAB 2: TRADITIONAL SUMMARY TABLE =====
    _renderSummaryTable(surgeries, allDocs) {
        const allStats = this.computeDetailedStats();
        const totalAll = surgeries.length;
        const types = Object.keys(SURGERY_TYPES);

        // Grand totals by type using canonical resolver
        const grandByType = {};
        types.forEach(t => {
            grandByType[t] = surgeries.filter(s => (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveSurgeryType(s) === t : s.surgeryType === t).length;
        });

        const APPROACH_TYPES = {
            mo: {
                label: 'Mổ mở',
                get color() { return Utils.cssVar('--surgery-mo') || '#A90042'; },
                get onColor() { return Utils.cssVar('--surgery-mo-on') || '#FFFFFF'; }
            },
            noisoi: {
                label: 'Nội soi',
                get color() { return Utils.cssVar('--surgery-noisoi') || '#34A357'; },
                get onColor() { return Utils.cssVar('--surgery-noisoi-on') || '#111542'; }
            },
            nsth: {
                label: 'NSTH',
                get color() { return Utils.cssVar('--surgery-nsth') || '#7C4CD5'; },
                get onColor() { return Utils.cssVar('--surgery-nsth-on') || '#FFFFFF'; }
            },
            robot: {
                label: 'Robot',
                get color() { return Utils.cssVar('--surgery-robot') || '#333C83'; },
                get onColor() { return Utils.cssVar('--surgery-robot-on') || '#FFFFFF'; }
            }
        };
        const grandByApproach = {};
        Object.keys(APPROACH_TYPES).forEach(a => {
            grandByApproach[a] = surgeries.filter(s => (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveApproach(s) === a : s.approachType === a).length;
        });

        const docsList = allDocs || this.getEligibleDoctors();
        const attendingTotal = docsList.filter(d => d.cohortType === 'internal_attending').length;
        const attendingActive = allStats.filter(d => d.doctor.cohortType === 'internal_attending' && (d.total > 0 || d.assistTotal > 0)).length;
        const traineeTotal = docsList.filter(d => d.cohortType === 'internal_trainee').length;
        const traineeActive = allStats.filter(d => d.doctor.cohortType === 'internal_trainee' && (d.total > 0 || d.assistTotal > 0)).length;
        const externalTotal = docsList.filter(d => d.cohortType === 'external').length;
        const externalActive = allStats.filter(d => d.doctor.cohortType === 'external' && (d.total > 0 || d.assistTotal > 0)).length;
        const departedActive = allStats.filter(d => d.doctor.cohortType === 'historical_departed' && (d.total > 0 || d.assistTotal > 0)).length;
        const activeDirectoryCount = attendingActive + traineeActive + externalActive;
        const catalogTotal = attendingTotal + traineeTotal + externalTotal;

        const cohortFilter = this.summaryCohortFilter || 'all';
        const displayedStats = cohortFilter === 'all'
            ? allStats
            : allStats.filter(d => d.doctor.cohortType === cohortFilter);

        return `
        <div class="sstats-summary-cards">
            <div class="sstats-summary-card sstats-total">
                <div class="sstats-summary-value">${totalAll}</div>
                <div class="sstats-summary-label">Tổng ca PT</div>
            </div>
            ${types.map(t => {
                const info = SURGERY_TYPES[t];
                const isDark = document.documentElement && document.documentElement.getAttribute('data-theme') === 'dark';
                const valColor = (t === 'yeucau' && !isDark) ? '#9B6200' : info.color;
                return `<div class="sstats-summary-card">
                    <div class="sstats-summary-value" style="color:${valColor}">${grandByType[t]}</div>
                    <div class="sstats-summary-label">${info.label}</div>
                </div>`;
            }).join('')}
            ${Object.entries(APPROACH_TYPES).map(([k, info]) => {
                return `<div class="sstats-summary-card">
                    <div class="sstats-summary-value" style="color:${info.color}">${grandByApproach[k]}</div>
                    <div class="sstats-summary-label">${info.label}</div>
                </div>`;
            }).join('')}
        </div>

        ${totalAll === 0 ? `
            <div class="card sstats-empty-state-card">
                <div class="sstats-empty-icon">📋</div>
                <p>Chưa có ca phẫu thuật nào trong ${this.getPeriodLabel()}</p>
            </div>
        ` : `
            <!-- ===== SUMMARY TABLE ===== -->
            <div class="card sstats-main-table-card">
                <div class="sstats-main-table-header">
                    <div>
                        <h3>${this._ico('stethoscope', 16)} Bảng tổng hợp năng lực phẫu thuật theo Bác sĩ</h3>
                        <span class="sstats-main-table-hint">Nhấn vào tên BS để xem chi tiết ca mổ chính & phụ mổ</span>
                    </div>
                    <div class="sstats-cohort-filter-bar" role="tablist" aria-label="Lọc nhóm bác sĩ">
                        <button class="sstats-cohort-filter-btn ${cohortFilter === 'all' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('all')">
                            Tất cả có ca (${activeDirectoryCount}) / Danh bạ (${catalogTotal})${departedActive > 0 ? ` (+${departedActive} lịch sử)` : ''}
                        </button>
                        <button class="sstats-cohort-filter-btn ${cohortFilter === 'internal_attending' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('internal_attending')">
                            ${this._ico('building', 14)} BS Cơ hữu Khoa (${attendingActive}/${attendingTotal})
                        </button>
                        <button class="sstats-cohort-filter-btn ${cohortFilter === 'internal_trainee' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('internal_trainee')">
                            ${this._ico('user-check', 14)} BS Học viên (${traineeActive}/${traineeTotal})
                        </button>
                        <button class="sstats-cohort-filter-btn ${cohortFilter === 'external' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('external')">
                            ${this._ico('handshake', 14)} BS Phối hợp ngoài khoa (${externalActive}/${externalTotal})
                        </button>
                        ${departedActive > 0 ? `
                        <button class="sstats-cohort-filter-btn ${cohortFilter === 'historical_departed' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('historical_departed')">
                            ${this._ico('clock', 14)} Đã chuyển/nghỉ (${departedActive})
                        </button>
                        ` : ''}
                    </div>
                </div>
                <div class="sstats-desktop-summary-table">
                <table class="sstats-table">
                    <thead>
                        <tr>
                            <th class="sstats-th-stt">STT</th>
                            <th class="sstats-th-name">Bác sĩ phẫu thuật</th>
                            ${types.map(t => `<th class="sstats-th-num">${SURGERY_TYPES[t].label}</th>`).join('')}
                            <th class="sstats-th-num sstats-th-assist" title="Số ca tham gia phụ mổ">Mổ phụ</th>
                            <th class="sstats-th-num sstats-th-total">Tổng MC</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${displayedStats.map((docStat, idx) => {
                            const isExpanded = this.normId(this.expandedDoctor) === this.normId(docStat.doctor.id);
                            const extBadge = docStat.doctor.isExternal ? `<span class="badge" style="background:var(--ds-bg-subtle);color:var(--ds-text-secondary);font-size:0.7rem;padding:2px 6px;margin-left:6px;border-radius:4px">Ngoài khoa</span>` : '';
                            return `
                        <tr class="sstats-summary-row ${isExpanded ? 'sstats-row-active' : ''}" 
                            onclick="SurgeryStatsPage.toggleDoctor('${docStat.doctor.id}')">
                            <td class="sstats-td-stt">${idx + 1}</td>
                            <td>
                                <div class="sstats-td-name">
                                    ${Utils.renderAvatar ? Utils.renderAvatar(docStat.doctor, 'sm', { extraClass: 'sstats-doc-avatar' }) : ''}
                                    <div>
                                        <div class="sstats-doc-name">${docStat.doctor.name} ${extBadge}</div>
                                        <div class="sstats-doc-role">${docStat.doctor.role}</div>
                                    </div>
                                    <svg class="sstats-expand-icon ${isExpanded ? 'expanded' : ''}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
                                </div>
                            </td>
                            ${types.map(t => `<td class="sstats-td-num ${docStat.byType[t] === 0 ? 'zero' : ''}">${docStat.byType[t]}</td>`).join('')}
                            <td class="sstats-td-num sstats-td-assist ${docStat.assistTotal > 0 ? 'has-assist' : 'zero'}">${docStat.assistTotal}</td>
                            <td class="sstats-td-num sstats-td-total">${docStat.total}</td>
                        </tr>
                        ${isExpanded ? `
                        <tr class="sstats-detail-row">
                            <td colspan="${types.length + 4}" style="padding:0">
                                ${this._renderDoctorDetail(docStat)}
                            </td>
                        </tr>` : ''}`;
                        }).join('')}
                    </tbody>
                    <tfoot>
                        <tr class="sstats-footer-row">
                            <td colspan="2" class="sstats-td-footer-label">TỔNG CỘNG</td>
                            ${types.map(t => `<td class="sstats-td-num sstats-td-num-bold">${grandByType[t]}</td>`).join('')}
                            <td class="sstats-td-num sstats-td-num-bold" style="color:#6366f1">${allStats.reduce((sum, d) => sum + d.assistTotal, 0)}</td>
                            <td class="sstats-td-num sstats-td-total sstats-td-total-grand">${totalAll}</td>
                        </tr>
                    </tfoot>
                </table>
                </div>
                ${this._renderMobileRankingCards(displayedStats, types, grandByType, allStats, totalAll)}
            </div>
            ${this._renderColumnRankSection(surgeries, allStats, displayedStats)}
        `}
        `;
    },

    // Render expanded detail for a specific doctor
    _renderDoctorDetail(docStat) {
        if (docStat.total === 0 && docStat.assistTotal === 0) {
            return `
            <div class="sstats-detail-panel" style="padding: 20px; text-align: center; color: var(--text-muted);">
                <p style="margin: 0; font-size: 0.9rem;">Bác sĩ không có ca mổ chính hoặc phụ mổ trong ${this.getPeriodLabel()}</p>
            </div>`;
        }

        if (docStat.total === 0 && docStat.assistTotal > 0) {
            return `
            <div class="sstats-detail-panel">
                <div class="sstats-detail-header">
                    <div class="sstats-detail-title">
                        <strong>${docStat.doctor.name}</strong> — Không có ca mổ chính · <span style="color:#6366f1;font-weight:700">Phụ mổ: ${docStat.assistTotal} ca</span>
                    </div>
                </div>
                <table class="sstats-detail-table">
                    <thead>
                        <tr>
                            <th class="sstats-detail-th-stt">STT</th>
                            <th class="sstats-detail-th-name">Họ tên BN</th>
                            <th>Năm sinh</th>
                            <th class="sstats-detail-th-diagnosis">Chẩn đoán trước mổ</th>
                            <th class="sstats-detail-th-method">PP phẫu thuật</th>
                            <th>Ngày mổ</th>
                            <th>Loại PT</th>
                            <th>BS mổ chính</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${docStat.assistCases.map((s, idx) => {
                            const rType = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveSurgeryType(s) : s.surgeryType;
                            const typeInfo = SURGERY_TYPES[rType] || SURGERY_TYPES.chuongtrinh;
                            const mainDoc = Utils.getStaffName(s.mainSurgeon);
                            const dateStr = Utils.formatDate(s.date);
                            return `
                        <tr onclick="SurgeryPage.viewDetail(${s.id})" class="sstats-detail-tr-clickable" title="Xem chi tiết">
                            <td class="sstats-detail-td-stt">${idx + 1}</td>
                            <td><strong>${s.patientName ? Utils.escapeHtml(Utils.normalizePatientName(s.patientName)) : (s.id ? 'BN #' + s.id : '—')}</strong></td>
                            <td>${s.birthYear || '—'}</td>
                            <td class="sstats-detail-td-text">${s.diagnosis || '—'}</td>
                            <td class="sstats-detail-td-text">${s.method || '—'}</td>
                            <td>${dateStr}</td>
                            <td><span class="surgery-type-badge" style="background:${typeInfo.color};color:${typeInfo.onColor || 'var(--on-primary, #fff)'}">${typeInfo.label}</span></td>
                            <td><strong style="color:var(--text-primary)">${mainDoc}</strong></td>
                        </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>`;
        }

        return `
        <div class="sstats-detail-panel">
            <div class="sstats-detail-header">
                <div class="sstats-detail-title">
                    <strong>${docStat.doctor.name}</strong> — ${docStat.total} ca mổ chính${docStat.assistTotal > 0 ? ` · <span style="color:#6366f1;font-weight:700">${docStat.assistTotal} ca phụ mổ</span>` : ''}
                </div>
                <div class="sstats-detail-chips">
                    ${Object.keys(SURGERY_TYPES).map(t => {
                        if (docStat.byType[t] <= 0) return '';
                        const st = SURGERY_TYPES[t];
                        const bg = t === 'yeucau' ? st.color : `${st.color}20`;
                        const fg = t === 'yeucau' ? st.onColor : st.color;
                        return `<span class="sstats-type-chip" style="background:${bg};color:${fg};font-weight:600">${st.label}: ${docStat.byType[t]}</span>`;
                    }).join('')}
                    ${docStat.assistTotal > 0 ? `<span class="sstats-type-chip" style="background:#6366f120;color:#6366f1">Phụ mổ: ${docStat.assistTotal}</span>` : ''}
                </div>
            </div>
            <table class="sstats-detail-table">
                <thead>
                    <tr>
                        <th class="sstats-detail-th-stt">STT</th>
                        <th class="sstats-detail-th-name">Họ tên BN</th>
                        <th>Năm sinh</th>
                        <th class="sstats-detail-th-diagnosis">Chẩn đoán trước mổ</th>
                        <th class="sstats-detail-th-method">PP phẫu thuật</th>
                        <th>Ngày mổ</th>
                        <th>Loại PT</th>
                    </tr>
                </thead>
                <tbody>
                    ${docStat.cases.map((s, idx) => {
                        const rType = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveSurgeryType(s) : s.surgeryType;
                        const typeInfo = SURGERY_TYPES[rType] || SURGERY_TYPES.chuongtrinh;
                        const dateStr = Utils.formatDate(s.date);
                        return `
                    <tr onclick="SurgeryPage.viewDetail(${s.id})" class="sstats-detail-tr-clickable" title="Xem chi tiết">
                        <td class="sstats-detail-td-stt">${idx + 1}</td>
                        <td><strong>${s.patientName ? Utils.escapeHtml(Utils.normalizePatientName(s.patientName)) : (s.id ? 'BN #' + s.id : '—')}</strong></td>
                        <td>${s.birthYear || '—'}</td>
                        <td class="sstats-detail-td-text">${s.diagnosis || '—'}</td>
                        <td class="sstats-detail-td-text">${s.method || '—'}</td>
                        <td>${dateStr}</td>
                        <td><span class="surgery-type-badge" style="background:${typeInfo.color};color:${typeInfo.onColor || 'var(--on-primary, #fff)'}">${typeInfo.label}</span></td>
                    </tr>`;
                    }).join('')}
                </tbody>
            </table>

            ${docStat.assistTotal > 0 ? `
            <div style="margin-top: 18px; padding-top: 14px; border-top: 1px dashed var(--border);">
                <div style="font-weight: 700; font-size: 0.88rem; color: #6366f1; margin-bottom: 8px; display: flex; align-items: center; gap: 6px;">
                    <span>🤝 Ca tham gia phụ mổ (${docStat.assistTotal} ca)</span>
                </div>
                <table class="sstats-detail-table">
                    <thead>
                        <tr>
                            <th class="sstats-detail-th-stt">STT</th>
                            <th class="sstats-detail-th-name">Họ tên BN</th>
                            <th>Năm sinh</th>
                            <th class="sstats-detail-th-diagnosis">Chẩn đoán trước mổ</th>
                            <th class="sstats-detail-th-method">PP phẫu thuật</th>
                            <th>Ngày mổ</th>
                            <th>Loại PT</th>
                            <th>BS mổ chính</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${docStat.assistCases.map((s, aIdx) => {
                            const rType = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveSurgeryType(s) : s.surgeryType;
                            const typeInfo = SURGERY_TYPES[rType] || SURGERY_TYPES.chuongtrinh;
                            const mainDoc = Utils.getStaffName(s.mainSurgeon);
                            const dateStr = Utils.formatDate(s.date);
                            return `
                        <tr onclick="SurgeryPage.viewDetail(${s.id})" class="sstats-detail-tr-clickable" title="Xem chi tiết">
                            <td class="sstats-detail-td-stt">${aIdx + 1}</td>
                            <td><strong>${s.patientName ? Utils.escapeHtml(Utils.normalizePatientName(s.patientName)) : (s.id ? 'BN #' + s.id : '—')}</strong></td>
                            <td>${s.birthYear || '—'}</td>
                            <td class="sstats-detail-td-text">${s.diagnosis || '—'}</td>
                            <td class="sstats-detail-td-text">${s.method || '—'}</td>
                            <td>${dateStr}</td>
                            <td><span class="surgery-type-badge" style="background:${typeInfo.color};color:${typeInfo.onColor || 'var(--on-primary, #fff)'}">${typeInfo.label}</span></td>
                            <td><strong style="color:var(--text-primary)">${mainDoc}</strong></td>
                        </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>` : ''}
        </div>`;
    },

    setActiveTab(tab) {
        if (this.activeTab !== tab && tab !== 'disease_model') {
            this.dmSearch = '';
        }
        this.activeTab = tab;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    setDiseaseMalignancyFilter(val) {
        this.dmMalignancyFilter = val || 'all';
        this.dmSelectedIcd = null;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    setDiseaseGenderFilter(val) {
        this.dmGenderFilter = val || 'all';
        this.dmSelectedIcd = null;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    _dmGenderBadgeHtml(gKey) {
        if (gKey === 'male') return '<span class="sstats-dm-gender-badge is-male">Nam</span>';
        if (gKey === 'female') return '<span class="sstats-dm-gender-badge is-female">Nữ</span>';
        return '<span class="sstats-dm-gender-badge is-unknown">—</span>';
    },

    toggleDiseaseIcdDrilldown(icdKey) {
        this.dmSelectedIcd = (this.dmSelectedIcd === icdKey) ? null : icdKey;
        App.renderCurrentPage();
    },

    _normalizeVnText(str) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[đĐ]/g, 'd')
            .toLowerCase()
            .trim();
    },

    _dmMalClass(m) {
        return m === 'malignant' ? 'is-malignant' : (m === 'benign' ? 'is-benign' : (m === 'suspected' ? 'is-suspected' : 'is-other'));
    },

    _dmMalShortText(m) {
        return m === 'malignant' ? 'Ác tính' : (m === 'benign' ? 'Lành tính' : (m === 'suspected' ? 'Nghi ác' : 'Khác'));
    },

    _dmRenderAxisChipsHtml(axes) {
        if (!axes) return '';
        return `
            ${axes.colon ? `<span>ĐT:${axes.colon}</span>` : ''}
            ${axes.rectal ? `<span>TT:${axes.rectal}</span>` : ''}
            ${axes.proctology ? `<span>HM:${axes.proctology}</span>` : ''}
            ${axes.stoma ? `<span>HMNT:${axes.stoma}</span>` : ''}
            ${axes.hernia_wall ? `<span>TV:${axes.hernia_wall}</span>` : ''}
            ${axes.upper_gi_combined ? `<span>TH trên:${axes.upper_gi_combined}</span>` : ''}
        `;
    },

    setDiseaseMobileSection(sec) {
        this.dmMobileSection = sec || 'icd';
        App.renderCurrentPage();
    },

    setDiseaseMobileSort(sort) {
        this.dmSort = sort || 'count';
        const listEl = document.getElementById('sstats-dm-mobile-icd-list');
        if (!listEl || !this._dmLastSummary) {
            App.renderCurrentPage();
            return;
        }
        document.querySelectorAll('.sstats-dm-sort-chip[data-dm-sort]').forEach(btn => {
            const isAct = btn.getAttribute('data-dm-sort') === this.dmSort;
            btn.classList.toggle('active', isAct);
            btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        });
        listEl.innerHTML = this._renderDiseaseMobileIcdListHtml(this._dmLastSummary.byIcdGroup || []);
    },

    onDiseaseMobileSearchInput(val) {
        this.dmSearch = String(val || '');
        const clearBtn = document.getElementById('sstats-dm-mobile-search-clear');
        if (clearBtn) clearBtn.style.display = this.dmSearch.trim() ? 'inline-flex' : 'none';
        const listEl = document.getElementById('sstats-dm-mobile-icd-list');
        if (listEl && this._dmLastSummary) {
            listEl.innerHTML = this._renderDiseaseMobileIcdListHtml(this._dmLastSummary.byIcdGroup || []);
        }
    },

    clearDiseaseMobileSearch() {
        this.dmSearch = '';
        const inp = document.getElementById('sstats-dm-mobile-search');
        if (inp) {
            inp.value = '';
            try { inp.focus(); } catch (_) {}
        }
        const clearBtn = document.getElementById('sstats-dm-mobile-search-clear');
        if (clearBtn) clearBtn.style.display = 'none';
        const listEl = document.getElementById('sstats-dm-mobile-icd-list');
        if (listEl && this._dmLastSummary) {
            listEl.innerHTML = this._renderDiseaseMobileIcdListHtml(this._dmLastSummary.byIcdGroup || []);
        }
    },

    _getFilteredSortedMobileIcdGroups(groups) {
        const list = Array.isArray(groups) ? [...groups] : [];
        const q = this._normalizeVnText(this.dmSearch);
        const filtered = q
            ? list.filter(g => this._normalizeVnText(`${g.icdCode || ''} ${g.label || ''} ${g.key || ''}`).includes(q))
            : list;
        if (this.dmSort === 'mis') {
            filtered.sort((a, b) => (b.misPct - a.misPct) || (b.count - a.count));
        } else if (this.dmSort === 'robot') {
            filtered.sort((a, b) => (b.robot - a.robot) || (b.count - a.count));
        }
        return filtered;
    },

    _renderDiseaseMobileIcdListHtml(groups) {
        const items = this._getFilteredSortedMobileIcdGroups(groups);
        if (items.length === 0) {
            return `
            <div class="sstats-dm-mobile-empty">
                <div>Không tìm thấy nhóm bệnh phù hợp.</div>
                ${this.dmSearch ? `<button type="button" class="btn btn-secondary btn-sm sstats-dm-mobile-reset-btn" onclick="SurgeryStatsPage.clearDiseaseMobileSearch()">${this._ico('x', 13)} Xóa tìm kiếm</button>` : ''}
            </div>`;
        }
        return items.map((g, idx) => {
            const safeKey = Utils.escapeHtml(String(g.key || '')).replace(/'/g, '&#39;');
            const mCls = this._dmMalClass(g.malignancy);
            const mShort = this._dmMalShortText(g.malignancy);
            const misBarW = Math.max(0, Math.min(100, Number(g.misPct) || 0));
            return `
            <div class="sstats-dm-icd-card ${mCls}" role="button" tabindex="0" data-icd-key="${Utils.escapeHtml(g.key)}" onclick="SurgeryStatsPage.openDiseaseCasesSheet('icd', '${safeKey}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();SurgeryStatsPage.openDiseaseCasesSheet('icd', '${safeKey}');}">
                <div class="sstats-dm-icd-card-top">
                    <div class="sstats-dm-icd-card-id">
                        <span class="sstats-dm-icd-rank">#${idx + 1}</span>
                        <span class="sstats-dm-code">${Utils.escapeHtml(g.icdCode)}</span>
                        <span class="sstats-dm-badge ${mCls}">${mShort}</span>
                    </div>
                    <div class="sstats-dm-icd-card-count">
                        <strong>${g.count} ca</strong> <span>(${g.pct}%)</span>
                    </div>
                </div>
                <div class="sstats-dm-icd-card-title">${Utils.escapeHtml(g.label)}</div>
                <div class="sstats-dm-axis-chips">
                    ${this._dmRenderAxisChipsHtml(g.axes)}
                </div>
                <div class="sstats-dm-icd-metrics">
                    <div class="sstats-dm-icd-metric"><span>Nội soi</span><strong>${g.noisoi}</strong></div>
                    <div class="sstats-dm-icd-metric"><span>Robot</span><strong>${g.robot}</strong></div>
                    <div class="sstats-dm-icd-metric"><span>Mổ mở</span><strong>${g.mo}</strong></div>
                    <div class="sstats-dm-icd-metric is-mis"><span>MIS %</span><strong>${g.misPct}%</strong></div>
                </div>
                <div class="sstats-dm-mis-track" aria-hidden="true">
                    <div class="sstats-dm-mis-fill" style="width:${misBarW}%"></div>
                </div>
                <div class="sstats-dm-icd-card-foot">
                    <span>Tuổi TB: <strong>${g.meanAge ?? '—'}</strong>${(g.genderValidCount || 0) > 0 ? ` · Nam/Nữ: <strong>${g.male}/${g.female}</strong> (${g.malePct}% N)` : ''}</span>
                    <span class="sstats-dm-icd-card-cta">Xem danh sách ca ›</span>
                </div>
            </div>`;
        }).join('');
    },

    _renderDiseaseMobileMonthCards(byMonth) {
        return `
        <div class="sstats-dm-mobile-monthly-list">
            ${(byMonth || []).map(m => {
                const tot = Math.max(m.total || 0, 1);
                const malW = Math.round(((m.malignant || 0) * 100) / tot);
                const susW = Math.round(((m.suspected || 0) * 100) / tot);
                const benW = Math.round(((m.benign || 0) * 100) / tot);
                const othW = Math.max(0, 100 - malW - susW - benW);
                return `
                <div class="sstats-dm-month-card">
                    <div class="sstats-dm-month-top">
                        <strong class="sstats-dm-month-title">${Utils.escapeHtml(m.monthLabel)}</strong>
                        <div class="sstats-dm-month-right">
                            <span class="sstats-dm-month-total">${m.total} ca</span>
                            <span class="sstats-dm-month-mis">MIS ${m.misPct}%</span>
                        </div>
                    </div>
                    <div class="sstats-dm-age-track">
                        ${malW > 0 ? `<div class="sstats-dm-age-seg is-malignant" style="width:${malW}%"></div>` : ''}
                        ${susW > 0 ? `<div class="sstats-dm-age-seg is-suspected" style="width:${susW}%"></div>` : ''}
                        ${benW > 0 ? `<div class="sstats-dm-age-seg is-benign" style="width:${benW}%"></div>` : ''}
                        ${othW > 0 ? `<div class="sstats-dm-age-seg is-other" style="width:${othW}%"></div>` : ''}
                    </div>
                    <div class="sstats-dm-month-chips">
                        <span class="sstats-dm-mchip is-mal">Ác tính: <strong>${m.malignant}</strong> (${m.malignantPct}%)</span>
                        ${m.suspected > 0 ? `<span class="sstats-dm-mchip is-sus">Nghi ác: <strong>${m.suspected}</strong></span>` : ''}
                        <span class="sstats-dm-mchip">Lành: <strong>${m.benign}</strong></span>
                        <span class="sstats-dm-mchip is-male">Nam: <strong>${m.male || 0}</strong></span>
                        <span class="sstats-dm-mchip is-female">Nữ: <strong>${m.female || 0}</strong></span>
                        <span class="sstats-dm-mchip">Nội soi: <strong>${m.noisoi}</strong></span>
                        <span class="sstats-dm-mchip">Robot: <strong>${m.robot}</strong></span>
                        <span class="sstats-dm-mchip">Mổ mở: <strong>${m.mo}</strong></span>
                    </div>
                </div>`;
            }).join('')}
        </div>`;
    },

    openDiseaseCasesSheet(mode, key) {
        if (typeof DiseaseModelEngine === 'undefined' || typeof Modal === 'undefined') return;
        let summary = this._dmLastSummary;
        if (!summary) {
            this._ensureCatalogAndRerender();

        const surgeries = this.getSurgeriesInRange();
            summary = DiseaseModelEngine.aggregate(surgeries, {
                malignancyFilter: this.dmMalignancyFilter,
                genderFilter: this.dmGenderFilter,
                axisClassifier: rec => this.classifySurgery(rec)
            });
            this._dmLastSummary = summary;
        }
        const item = mode === 'condition'
            ? (summary.topConditions || []).find(c => c.key === key)
            : (summary.byIcdGroup || []).find(g => g.key === key);
        if (!item) return;

        const cases = [...(item.cases || [])].sort((a, b) =>
            String((b.cls && b.cls.date) || '').localeCompare(String((a.cls && a.cls.date) || ''))
        );
        this._dmSheetState = {
            mode,
            key,
            item,
            cases,
            search: '',
            limit: 30
        };
        const title = `${item.icdCode ? item.icdCode + ' — ' : ''}${item.label}`;
        Modal.open(title, this._renderDiseaseSheetHtml());
    },

    onDiseaseSheetSearch(val) {
        if (!this._dmSheetState) return;
        this._dmSheetState.search = String(val || '');
        this._dmSheetState.limit = 30;
        const listEl = document.getElementById('sstats-dm-sheet-list');
        if (listEl) listEl.innerHTML = this._renderDiseaseSheetListHtml();
    },

    loadMoreDiseaseSheetCases() {
        if (!this._dmSheetState) return;
        this._dmSheetState.limit = (this._dmSheetState.limit || 30) + 30;
        const listEl = document.getElementById('sstats-dm-sheet-list');
        if (listEl) listEl.innerHTML = this._renderDiseaseSheetListHtml();
    },

    _renderDiseaseSheetHtml() {
        const st = this._dmSheetState;
        if (!st || !st.item) return '';
        const item = st.item;
        const mCls = this._dmMalClass(item.malignancy);
        const mShort = this._dmMalShortText(item.malignancy);
        return `
        <div id="sstats-dm-cases-sheet" class="sstats-dm-cases-sheet">
            <div class="sstats-dm-sheet-summary">
                <div class="sstats-dm-sheet-sum-top">
                    <span class="sstats-dm-badge ${mCls}">${mShort}</span>
                    <strong>${item.count} ca (${item.pct}%)</strong>
                    <span class="sstats-dm-sheet-age">Tuổi TB: <strong>${item.meanAge ?? '—'}</strong></span>
                </div>
                <div class="sstats-dm-sheet-chips">
                    <span>Nội soi: <strong>${item.noisoi || 0}</strong></span>
                    <span>Robot: <strong>${item.robot || 0}</strong></span>
                    <span>Mổ mở: <strong>${item.mo || 0}</strong></span>
                    <span>MIS: <strong>${item.misPct || 0}%</strong></span>
                    <span>Nam/Nữ: <strong>${item.male || 0}/${item.female || 0}</strong> (${(item.genderValidCount || 0) > 0 ? Utils.escapeHtml(item.maleFemaleRatioText) : '—'})</span>
                </div>
                ${item.axes ? `<div class="sstats-dm-axis-chips">${this._dmRenderAxisChipsHtml(item.axes)}</div>` : ''}
            </div>
            <div class="sstats-dm-sheet-search-wrap">
                <input id="sstats-dm-sheet-search" type="search" class="form-control sstats-dm-sheet-search" placeholder="Tìm họ tên BN, chẩn đoán, phương pháp..." value="${Utils.escapeHtml(st.search || '')}" oninput="SurgeryStatsPage.onDiseaseSheetSearch(this.value)" aria-label="Tìm ca bệnh trong nhóm">
            </div>
            <div id="sstats-dm-sheet-list" class="sstats-dm-sheet-list">
                ${this._renderDiseaseSheetListHtml()}
            </div>
            <div class="modal-footer sstats-mfilter-footer">
                <button type="button" class="btn btn-secondary" onclick="Modal.close()">← Đóng</button>
            </div>
        </div>`;
    },

    _renderDiseaseSheetListHtml() {
        const st = this._dmSheetState;
        if (!st) return '';
        const approachMap = { noisoi: 'Nội soi', robot: 'Robot', mo: 'Mổ mở', nsth: 'TSM/NSTH', unknown: '—' };
        const q = this._normalizeVnText(st.search);
        const matched = q
            ? st.cases.filter(({ raw, cls }) => {
                const appLabel = approachMap[cls && cls.approach] || '';
                const text = `${raw && raw.patientName ? raw.patientName : ''} ${raw && raw.diagnosis ? raw.diagnosis : ''} ${raw && raw.method ? raw.method : ''} ${raw && raw.date ? raw.date : ''} ${appLabel} ${cls && cls.genderLabel ? cls.genderLabel : ''}`;
                return this._normalizeVnText(text).includes(q);
            })
            : st.cases;

        if (matched.length === 0) {
            return `<div class="sstats-dm-mobile-empty">Không có ca bệnh khớp từ khóa tìm kiếm.</div>`;
        }
        const shown = matched.slice(0, st.limit || 30);
        const rem = matched.length - shown.length;
        return `
        <div class="sstats-dm-sheet-count">Hiển thị ${shown.length}/${matched.length} ca${q ? ` (khớp từ khóa)` : ''}</div>
        <div class="sstats-dm-sheet-cards">
            ${shown.map(({ raw, cls }) => {
                const appKey = (cls && cls.approach) || 'unknown';
                const appLabel = approachMap[appKey] || '—';
                const ptName = raw && raw.patientName
                    ? Utils.escapeHtml(Utils.normalizePatientName(raw.patientName))
                    : ('BN #' + (raw ? raw.id : ''));
                return `
                <div class="sstats-dm-case-card" role="button" tabindex="0" onclick="SurgeryPage.viewDetail(${raw.id})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();SurgeryPage.viewDetail(${raw.id});}">
                    <div class="sstats-dm-case-top">
                        <span class="sstats-dm-case-date">${Utils.formatDate(raw.date)}</span>
                        <span class="approach-tag approach-${appKey}">${appLabel}</span>
                    </div>
                    <div class="sstats-dm-case-patient">${ptName} ${raw.birthYear ? `<span class="sstats-dm-case-byear">(${raw.birthYear})</span>` : ''} ${this._dmGenderBadgeHtml(cls && cls.gender)}</div>
                    <div class="sstats-dm-case-diag">${Utils.escapeHtml(raw.diagnosis || '—')}</div>
                    <div class="sstats-dm-case-method">${Utils.escapeHtml(raw.method || '—')}</div>
                </div>`;
            }).join('')}
        </div>
        ${rem > 0 ? `<button type="button" class="btn btn-secondary sstats-dm-load-more-btn" onclick="SurgeryStatsPage.loadMoreDiseaseSheetCases()">Xem thêm ${Math.min(30, rem)} ca (còn ${rem} ca)</button>` : ''}`;
    },

    exportDiseaseModelExcel() {
        if (typeof DiseaseModelEngine === 'undefined') {
            Toast.error('Chưa nạp bộ phân loại Mô hình Bệnh tật.');
            return;
        }
        Utils.loadScript('xlsx')
            .then(() => {
                this._ensureCatalogAndRerender();

        const surgeries = this.getSurgeriesInRange();
                const summary = DiseaseModelEngine.aggregate(surgeries, {
                    malignancyFilter: this.dmMalignancyFilter,
                    genderFilter: this.dmGenderFilter,
                    axisClassifier: rec => this.classifySurgery(rec)
                });
                DiseaseModelEngine.exportExcelWorkbook(summary, this.getPeriodLabel());
                Toast.success('Đã xuất file Excel Mô hình bệnh tật');
            })
            .catch(err => Toast.error('Không tải được thư viện Excel: ' + err.message));
    },

    _renderDiseaseModelTab(surgeries) {
        if (typeof DiseaseModelEngine === 'undefined') {
            return `<div class="card" style="padding:24px;text-align:center;">Đang nạp bộ phân tích Mô hình Bệnh tật...</div>`;
        }
        if (!surgeries || surgeries.length === 0) {
            return `
            <div class="card sstats-empty-state-card" style="padding: 40px 20px; text-align: center;">
                <div class="sstats-empty-icon" style="font-size: 2.5rem; margin-bottom: 12px;">🏥</div>
                <h3 style="margin-bottom: 8px; color: var(--text-primary); font-size: 1.05rem;">Chưa có ca phẫu thuật nào trong ${this.getPeriodLabel()}</h3>
                <p style="color: var(--text-muted); font-size: 0.85rem; margin-bottom: 16px;">Thử chuyển sang khung thời gian khác để xem phân tích Mô hình Bệnh tật.</p>
                ${this.period !== 'all' ? `<button class="btn btn-primary" onclick="SurgeryStatsPage.setPeriod('all')">Xem toàn bộ lịch sử</button>` : ''}
            </div>`;
        }

        const summary = DiseaseModelEngine.aggregate(surgeries, {
            malignancyFilter: this.dmMalignancyFilter,
            genderFilter: this.dmGenderFilter,
            axisClassifier: rec => this.classifySurgery(rec)
        });
        this._dmLastSummary = summary;
        const gfc = summary.genderFilterCounts || { all: summary.totalAll, male: 0, female: 0, unknown: 0 };
        const _dmSess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        const isAdminUser = Boolean((_dmSess && _dmSess.isAdmin) || (typeof App !== 'undefined' && typeof App.isAdmin === 'function' && App.isAdmin()));
        const malGenderRows = (summary.byMalignancyGender || []).filter(r => r.total > 0);
        const maxAgeGender = Math.max(1, ...(summary.byAgeGroup || []).flatMap(a => [a.male || 0, a.female || 0]));
        const futureCount = this.getScheduledFutureCount();
        const top12 = (summary.topConditions || []).slice(0, 12);
        const maxCondCount = top12.length ? Math.max(...top12.map(c => c.count), 1) : 1;
        const maxAgeCount = (summary.byAgeGroup || []).length ? Math.max(...summary.byAgeGroup.map(a => a.total), 1) : 1;

        const malClass = (m) => this._dmMalClass(m);
        const malText = (m) => m === 'malignant' ? 'Ác tính xác định' : (m === 'benign' ? 'Lành tính' : (m === 'suspected' ? 'Nghi ác – chưa GPB' : 'Khác'));

        const appTotal = Math.max(summary.total, 1);
        const appItems = [
            { key: 'noisoi', label: 'Nội soi', count: summary.byApproach.noisoi || 0, cls: 'is-lap' },
            { key: 'robot', label: 'Robot', count: summary.byApproach.robot || 0, cls: 'is-robot' },
            { key: 'mo', label: 'Mổ mở', count: summary.byApproach.mo || 0, cls: 'is-open' },
            { key: 'nsth', label: 'TSM / NSTH', count: summary.byApproach.nsth || 0, cls: 'is-nsth' }
        ];

        const hasMonthly = (summary.byMonth || []).length >= 2;
        const effMobileSec = (this.dmMobileSection === 'monthly' && !hasMonthly) ? 'icd' : (this.dmMobileSection || 'icd');

        const selectedGrp = this.dmSelectedIcd
            ? (summary.byIcdGroup || []).find(g => g.key === this.dmSelectedIcd)
            : null;
        const drillCases = selectedGrp
            ? [...selectedGrp.cases].sort((a, b) => String(b.cls.date || '').localeCompare(String(a.cls.date || ''))).slice(0, 50)
            : [];

        return `
        <div id="sstats-disease-model-root" class="sstats-dm-root" data-mobile-section="${effMobileSec}">
            <!-- Bar thông tin khung thời gian + lọc Ác tính / Lành tính -->
            <div class="card sstats-dm-toolbar">
                <div class="sstats-dm-toolbar-meta">
                    <div class="sstats-dm-toolbar-title">
                        🏥 Phân tích Mô hình Bệnh tật 2 Tầng (ICD-10 × 6 Trục) — <strong>${Utils.escapeHtml(this.getPeriodLabel())}</strong>
                    </div>
                    <div class="sstats-dm-toolbar-sub">
                        Phân loại tự động từ chẩn đoán trước mổ trên ${summary.totalAll} ca thực tế theo ICD-10 (QĐ 4469/QĐ-BYT), chưa đối chiếu GPB/ICD ra viện HIS${futureCount > 0 ? ` · Không tính ${futureCount} ca dự kiến sau hôm nay` : ''} · <strong>Nhóm Nghi ác – chưa GPB (D37–D48) là phân loại tạm</strong><span class="sstats-dm-desktop-only-inline"> · Độ phủ giới tính: ${summary.genderFilledCount}/${summary.total} ca (${summary.genderCoveragePct}%)</span>
                    </div>
                </div>
                <div class="sstats-dm-filter-stack">
                    <div class="sstats-dm-filter-pills" role="group" aria-label="Lọc theo tính chất bệnh">
                        <button type="button" class="sstats-dm-pill ${this.dmMalignancyFilter === 'all' ? 'active' : ''}" data-dm-filter="all" onclick="SurgeryStatsPage.setDiseaseMalignancyFilter('all')">Tất cả (${summary.totalAll})</button>
                        <button type="button" class="sstats-dm-pill ${this.dmMalignancyFilter === 'malignant' ? 'active' : ''}" data-dm-filter="malignant" onclick="SurgeryStatsPage.setDiseaseMalignancyFilter('malignant')">${this._ico('alert-triangle', 14)} Ác tính xác định (${summary.malignantAll})</button>
                        ${summary.suspectedAll > 0 ? `<button type="button" class="sstats-dm-pill is-suspected-pill ${this.dmMalignancyFilter === 'suspected' ? 'active' : ''}" data-dm-filter="suspected" onclick="SurgeryStatsPage.setDiseaseMalignancyFilter('suspected')">${this._ico('help-circle', 14)} Nghi ác – chưa GPB (${summary.suspectedAll})</button>` : ''}
                        <button type="button" class="sstats-dm-pill ${this.dmMalignancyFilter === 'benign' ? 'active' : ''}" data-dm-filter="benign" onclick="SurgeryStatsPage.setDiseaseMalignancyFilter('benign')">${this._ico('check-circle', 14)} Lành tính (${summary.benignAll})</button>
                    </div>
                    <div class="sstats-dm-filter-pills sstats-dm-gender-pills" role="group" aria-label="Lọc theo giới tính">
                        <button type="button" class="sstats-dm-pill is-gender-pill ${this.dmGenderFilter === 'all' ? 'active' : ''}" data-dm-gender-filter="all" onclick="SurgeryStatsPage.setDiseaseGenderFilter('all')">Giới tính: Tất cả (${gfc.all})</button>
                        <button type="button" class="sstats-dm-pill is-gender-pill is-male ${this.dmGenderFilter === 'male' ? 'active' : ''}" data-dm-gender-filter="male" onclick="SurgeryStatsPage.setDiseaseGenderFilter('male')">Nam (${gfc.male})</button>
                        <button type="button" class="sstats-dm-pill is-gender-pill is-female ${this.dmGenderFilter === 'female' ? 'active' : ''}" data-dm-gender-filter="female" onclick="SurgeryStatsPage.setDiseaseGenderFilter('female')">Nữ (${gfc.female})</button>
                        ${(gfc.unknown > 0 || this.dmGenderFilter === 'unknown') ? `<button type="button" class="sstats-dm-pill is-gender-pill is-unknown ${this.dmGenderFilter === 'unknown' ? 'active' : ''}" data-dm-gender-filter="unknown" onclick="SurgeryStatsPage.setDiseaseGenderFilter('unknown')">Chưa rõ (${gfc.unknown})</button>` : ''}
                    </div>
                </div>
            </div>

            <!-- 5 KPI Cards -->
            <div class="sstats-dm-kpi-grid">
                <div class="card sstats-dm-kpi-card">
                    <div class="sstats-dm-kpi-label">Tổng số ca phân tích</div>
                    <div class="sstats-dm-kpi-value" id="sstats-dm-kpi-total" data-mp-num-key="sstats:dm-total">${summary.total.toLocaleString('vi-VN')}</div>
                    <div class="sstats-dm-kpi-sub">MIS: <strong>${summary.misPct}%</strong> (${summary.misCount} ca · Robot: ${summary.byApproach.robot || 0})</div>
                </div>
                <div class="card sstats-dm-kpi-card is-malignant">
                    <div class="sstats-dm-kpi-label">Ác tính xác định (Ung thư)</div>
                    <div class="sstats-dm-kpi-value"><span data-mp-num-key="sstats:dm-mal">${summary.malignantCount.toLocaleString('vi-VN')}</span> <span class="sstats-dm-kpi-pct">(${summary.malignantPct}%)</span></div>
                    <div class="sstats-dm-kpi-sub" id="sstats-dm-mal-incl-suspected">Nghi ác – chưa GPB (phân loại tạm): <strong>${summary.suspectedCount}</strong> (${summary.suspectedPct}%) · Tỷ trọng ác tính nếu tính cả nghi ác: <strong>${summary.malignantInclSuspectedPct}%</strong> (${summary.malignantInclSuspectedCount} ca)</div>
                </div>
                <div class="card sstats-dm-kpi-card is-benign">
                    <div class="sstats-dm-kpi-label">Bệnh lý Lành tính</div>
                    <div class="sstats-dm-kpi-value"><span data-mp-num-key="sstats:dm-ben">${summary.benignCount.toLocaleString('vi-VN')}</span> <span class="sstats-dm-kpi-pct">(${summary.benignPct}%)</span></div>
                    <div class="sstats-dm-kpi-sub">Gồm ${summary.stomaCancerHistoryCount} ca đóng/mở HMNT tiền sử ung thư</div>
                </div>
                <div class="card sstats-dm-kpi-card">
                    <div class="sstats-dm-kpi-label">Tuổi trung vị &amp; Độ phủ ICD-10</div>
                    <div class="sstats-dm-kpi-value">${summary.medianAge != null ? summary.medianAge + ' tuổi' : '—'}</div>
                    <div class="sstats-dm-kpi-sub">Tuổi TB: <strong>${summary.meanAge != null ? summary.meanAge : '—'}</strong> · Độ phủ mã bệnh: <strong>${summary.classifiedPct}%</strong></div>
                </div>
                <div class="card sstats-dm-kpi-card is-gender" id="sstats-dm-kpi-gender">
                    <div class="sstats-dm-kpi-label">Cơ cấu Giới tính (n_valid)</div>
                    <div class="sstats-dm-kpi-value sstats-dm-kpi-gender-val">${summary.genderFilledCount > 0 ? `<span class="sstats-dm-g-male-txt">Nam ${summary.malePct}%</span> <span class="sstats-dm-g-sep">/</span> <span class="sstats-dm-g-female-txt">Nữ ${summary.femalePct}%</span>` : '<span class="sstats-dm-g-empty">Chưa có dữ liệu</span>'}</div>
                    <div class="sstats-dm-gender-mini-bar" aria-hidden="true">
                        ${summary.genderFilledCount > 0 ? `<div class="sstats-dm-gseg is-male" style="width:${summary.malePct}%"></div><div class="sstats-dm-gseg is-female" style="width:${summary.femalePct}%"></div>` : ''}
                    </div>
                    <div class="sstats-dm-kpi-sub">Nam: <strong>${summary.maleCount}</strong> · Nữ: <strong>${summary.femaleCount}</strong> · Tỷ số: <strong>${Utils.escapeHtml(summary.maleFemaleRatioText)}</strong> · Độ phủ: <strong>${summary.genderFilledCount}/${summary.total}</strong> (${summary.genderCoveragePct}%${summary.unknownGenderCount > 0 ? `, chưa rõ ${summary.unknownGenderCount}` : ''})</div>
                    ${(isAdminUser && summary.unknownGenderCount > 0) ? `<button type="button" id="sstats-dm-gender-backfill-btn" class="sstats-dm-backfill-link" onclick="SurgeryStatsPage.openGenderBackfillModal()">Bổ sung ${summary.unknownGenderCount} ca thiếu giới tính</button>` : ''}
                </div>
            </div>

            <!-- Mobile-only: Đường tiếp cận phẫu thuật gọn (2x2) + Thanh 3 Phân đoạn 1 hàng -->
            <div class="card sstats-dm-mobile-only sstats-dm-mobile-approach-card">
                <div class="sstats-dm-mobile-approach-hdr">
                    <span>Đường tiếp cận phẫu thuật (${summary.total} ca)</span>
                    <span class="sstats-dm-mobile-mis-pill">MIS ${summary.misPct}%</span>
                </div>
                <div class="sstats-dm-approach-strip">
                    ${appItems.map(it => {
                        const w = ((it.count * 100) / appTotal).toFixed(1);
                        return it.count > 0 ? `<div class="sstats-dm-app-seg ${it.cls}" style="width:${w}%" title="${it.label}: ${it.count} ca (${w}%)"></div>` : '';
                    }).join('')}
                </div>
                <div class="sstats-dm-mobile-approach-legend">
                    ${appItems.map(it => {
                        const w = ((it.count * 100) / appTotal).toFixed(1);
                        return `<span><i class="sstats-dm-dot ${it.cls}"></i>${it.label}: <strong>${it.count}</strong> (${w}%)</span>`;
                    }).join('')}
                </div>
            </div>

            <div class="sstats-dm-mobile-only sstats-dm-mobile-segbar ${hasMonthly ? '' : 'is-2col'}" role="tablist" aria-label="Phân đoạn Mô hình Bệnh tật">
                <button type="button" role="tab" aria-selected="${effMobileSec === 'icd' ? 'true' : 'false'}" class="sstats-dm-mobile-segbtn ${effMobileSec === 'icd' ? 'active' : ''}" data-dm-section="icd" onclick="SurgeryStatsPage.setDiseaseMobileSection('icd')">Nhóm ICD-10 (${(summary.byIcdGroup || []).length})</button>
                <button type="button" role="tab" aria-selected="${effMobileSec === 'charts' ? 'true' : 'false'}" class="sstats-dm-mobile-segbtn ${effMobileSec === 'charts' ? 'active' : ''}" data-dm-section="charts" onclick="SurgeryStatsPage.setDiseaseMobileSection('charts')">Top bệnh &amp; Tuổi–GT</button>
                ${hasMonthly ? `<button type="button" role="tab" aria-selected="${effMobileSec === 'monthly' ? 'true' : 'false'}" class="sstats-dm-mobile-segbtn ${effMobileSec === 'monthly' ? 'active' : ''}" data-dm-section="monthly" onclick="SurgeryStatsPage.setDiseaseMobileSection('monthly')">Theo tháng</button>` : ''}
            </div>

            <!-- Gender Stratification Grid: Gender x Malignancy + Age x Gender Pyramid -->
            <div class="sstats-dm-gender-grid" data-dm-mobile-sec="charts">
                <div class="card sstats-dm-panel" id="sstats-dm-gender-mal-panel">
                    <div class="sstats-dm-panel-hdr">
                        <h3>Cơ Cấu Giới Tính × Tính Chất Bệnh</h3>
                        <div class="sstats-dm-legend">
                            <span><i class="sstats-dm-dot is-male"></i>Nam</span>
                            <span><i class="sstats-dm-dot is-female"></i>Nữ</span>
                            <span class="sstats-dm-legend-note">(% trên n_valid)</span>
                        </div>
                    </div>
                    ${summary.genderFilledCount === 0
                        ? `<div class="sstats-dm-gender-empty">Chưa có dữ liệu giới tính trong tập lọc này${summary.unknownGenderCount > 0 ? ` (${summary.unknownGenderCount} ca chưa rõ)` : ''}.</div>`
                        : `<div class="sstats-dm-gender-mal-list">
                            ${malGenderRows.map(r => `
                            <div class="sstats-dm-gender-mal-row">
                                <div class="sstats-dm-gender-mal-top">
                                    <span class="sstats-dm-badge ${malClass(r.key)}">${Utils.escapeHtml(r.label)}</span>
                                    <span class="sstats-dm-gender-mal-ratio">Tỷ số Nam:Nữ: <strong>${Utils.escapeHtml(r.maleFemaleRatioText)}</strong> <span class="sstats-dm-muted">(n=${r.genderValidCount}/${r.total})</span></span>
                                </div>
                                <div class="sstats-dm-gender-split-track" title="Nam: ${r.male} (${r.malePct}%) · Nữ: ${r.female} (${r.femalePct}%) · Chưa rõ: ${r.unknown}">
                                    ${r.genderValidCount > 0 ? `<div class="sstats-dm-gseg is-male" style="width:${r.malePct}%"></div><div class="sstats-dm-gseg is-female" style="width:${r.femalePct}%"></div>` : ''}
                                </div>
                                <div class="sstats-dm-gender-mal-sub">Nam: <strong>${r.male}</strong> (${r.malePct}%) · Nữ: <strong>${r.female}</strong> (${r.femalePct}%)${r.unknown > 0 ? ` · Chưa rõ: ${r.unknown}` : ''}</div>
                            </div>`).join('')}
                        </div>`}
                </div>

                <div class="card sstats-dm-panel" id="sstats-dm-age-gender-panel">
                    <div class="sstats-dm-panel-hdr">
                        <h3>Tháp Tuổi × Giới Tính</h3>
                        <div class="sstats-dm-legend">
                            <span><i class="sstats-dm-dot is-male"></i>Nam (trái)</span>
                            <span><i class="sstats-dm-dot is-female"></i>Nữ (phải)</span>
                        </div>
                    </div>
                    ${summary.genderFilledCount === 0
                        ? `<div class="sstats-dm-gender-empty">Chưa có dữ liệu giới tính trong tập lọc này.</div>`
                        : `<div class="sstats-dm-pyramid">
                            ${(summary.byAgeGroup || []).map(ag => {
                                const mw = Math.round(((ag.male || 0) * 100) / maxAgeGender);
                                const fw = Math.round(((ag.female || 0) * 100) / maxAgeGender);
                                return `
                                <div class="sstats-dm-pyramid-row" title="Nam: ${ag.male || 0} (${ag.malePct || 0}%) · Nữ: ${ag.female || 0} (${ag.femalePct || 0}%) · Chưa rõ: ${ag.unknown || 0}">
                                    <div class="sstats-dm-pyr-left">
                                        <span class="sstats-dm-pyr-num">${ag.male || 0}</span>
                                        <div class="sstats-dm-pyr-track is-left">${mw > 0 ? `<div class="sstats-dm-pyr-bar is-male" style="width:${mw}%"></div>` : ''}</div>
                                    </div>
                                    <div class="sstats-dm-pyr-age">${Utils.escapeHtml(ag.label)}</div>
                                    <div class="sstats-dm-pyr-right">
                                        <div class="sstats-dm-pyr-track is-right">${fw > 0 ? `<div class="sstats-dm-pyr-bar is-female" style="width:${fw}%"></div>` : ''}</div>
                                        <span class="sstats-dm-pyr-num">${ag.female || 0}</span>
                                    </div>
                                </div>`;
                            }).join('')}
                        </div>`}
                </div>
            </div>

            <!-- Charts Grid: Top 12 Mat benh + Nhom tuoi & Duong mo -->
            <div class="sstats-dm-charts-grid" data-dm-mobile-sec="charts">
                <div class="card sstats-dm-panel">
                    <div class="sstats-dm-panel-hdr">
                        <h3>Top 12 Mặt Bệnh Phẫu Thuật Chuẩn Hóa</h3>
                        <span class="sstats-dm-panel-hint sstats-dm-mobile-only">Chạm mặt bệnh để xem danh sách ca</span>
                        <div class="sstats-dm-legend">
                            <span><i class="sstats-dm-dot is-malignant"></i>Ác tính xác định</span>
                            ${summary.suspectedCount > 0 ? '<span><i class="sstats-dm-dot is-suspected"></i>Nghi ác – chưa GPB</span>' : ''}
                            <span><i class="sstats-dm-dot is-benign"></i>Lành tính</span>
                        </div>
                    </div>
                    <div class="sstats-dm-bars">
                        ${top12.map((c, idx) => {
                            const wPct = Math.max(Math.round((c.count * 100) / maxCondCount), 3);
                            const safeCondKey = Utils.escapeHtml(String(c.key || '')).replace(/'/g, '&#39;');
                            return `
                            <div class="sstats-dm-bar-row" role="button" tabindex="0" data-condition-key="${Utils.escapeHtml(c.key)}" onclick="if(window.innerWidth<=768)SurgeryStatsPage.openDiseaseCasesSheet('condition','${safeCondKey}')">
                                <div class="sstats-dm-bar-meta">
                                    <span class="sstats-dm-bar-name">${idx + 1}. ${Utils.escapeHtml(c.label)} <span class="sstats-dm-code">${Utils.escapeHtml(c.icdCode)}</span></span>
                                    <span class="sstats-dm-bar-right">${(c.genderValidCount || 0) > 0 ? `<span class="sstats-dm-bar-gender" title="Nam: ${c.male} (${c.malePct}%) · Nữ: ${c.female} (${c.femalePct}%) · Tỷ số Nam:Nữ: ${Utils.escapeHtml(c.maleFemaleRatioText)} · Chưa rõ: ${c.unknown}">N ${c.malePct}%</span>` : ''}<span class="sstats-dm-bar-num">${c.count} ca (${c.pct}%)</span><span class="sstats-dm-mobile-chevron" aria-hidden="true">›</span></span>
                                </div>
                                <div class="sstats-dm-bar-track">
                                    <div class="sstats-dm-bar-fill ${malClass(c.malignancy)}" style="width:${wPct}%"></div>
                                </div>
                            </div>`;
                        }).join('')}
                    </div>
                </div>

                <div class="card sstats-dm-panel">
                    <div class="sstats-dm-panel-hdr">
                        <h3>Phân Bố Nhóm Tuổi &amp; Đường Mổ</h3>
                        <div class="sstats-dm-legend">
                            <span><i class="sstats-dm-dot is-malignant"></i>Ác tính xác định</span>
                            ${summary.suspectedCount > 0 ? '<span><i class="sstats-dm-dot is-suspected"></i>Nghi ác – chưa GPB</span>' : ''}
                            <span><i class="sstats-dm-dot is-benign"></i>Lành tính</span>
                        </div>
                    </div>
                    <div class="sstats-dm-age-list">
                        ${(summary.byAgeGroup || []).map(ag => {
                            const malW = Math.round((ag.malignant * 100) / maxAgeCount);
                            const susW = Math.round(((ag.suspected || 0) * 100) / maxAgeCount);
                            const benW = Math.round((ag.benign * 100) / maxAgeCount);
                            const othW = Math.max(0, Math.round((ag.other * 100) / maxAgeCount));
                            return `
                            <div class="sstats-dm-age-row">
                                <div class="sstats-dm-age-label">${Utils.escapeHtml(ag.label)}</div>
                                <div class="sstats-dm-age-track" title="Ác tính xác định: ${ag.malignant} · Nghi ác – chưa GPB: ${ag.suspected || 0} · Lành tính: ${ag.benign}">
                                    ${malW > 0 ? `<div class="sstats-dm-age-seg is-malignant" style="width:${malW}%"></div>` : ''}
                                    ${susW > 0 ? `<div class="sstats-dm-age-seg is-suspected" style="width:${susW}%"></div>` : ''}
                                    ${benW > 0 ? `<div class="sstats-dm-age-seg is-benign" style="width:${benW}%"></div>` : ''}
                                    ${othW > 0 ? `<div class="sstats-dm-age-seg is-other" style="width:${othW}%"></div>` : ''}
                                </div>
                                <div class="sstats-dm-age-val">${ag.total} (${ag.pct}%)</div>
                                <div class="sstats-dm-mobile-age-detail">Ác: ${ag.malignant}${ag.suspected ? ` · Nghi: ${ag.suspected}` : ''} · Lành: ${ag.benign}</div>
                            </div>`;
                        }).join('')}
                    </div>

                    <div class="sstats-dm-approach-box sstats-dm-desktop-only">
                        <div class="sstats-dm-approach-title">Cơ cấu đường tiếp cận phẫu thuật (${summary.total} ca)</div>
                        <div class="sstats-dm-approach-strip">
                            ${appItems.map(it => {
                                const w = ((it.count * 100) / appTotal).toFixed(1);
                                return it.count > 0 ? `<div class="sstats-dm-app-seg ${it.cls}" style="width:${w}%" title="${it.label}: ${it.count} ca (${w}%)"></div>` : '';
                            }).join('')}
                        </div>
                        <div class="sstats-dm-approach-legend">
                            ${appItems.map(it => {
                                const w = ((it.count * 100) / appTotal).toFixed(1);
                                return `<span><i class="sstats-dm-dot ${it.cls}"></i>${it.label}: <strong>${it.count}</strong> (${w}%)</span>`;
                            }).join('')}
                        </div>
                    </div>
                </div>
            </div>

            <!-- 2-Tier Matrix Table: ICD-10 x 6 Clinical Axes & MIS -->
            <div class="card sstats-dm-panel" data-dm-mobile-sec="icd">
                <div class="sstats-dm-panel-hdr">
                    <h3>Ma Trận 2 Tầng: Nhóm Bệnh ICD-10 × Đường Mổ &amp; 6 Trục Năng Lực</h3>
                    <span class="sstats-dm-panel-hint sstats-dm-desktop-only">Bấm vào từng dòng nhóm bệnh để xem danh sách ca</span>
                    <span class="sstats-dm-panel-hint sstats-dm-mobile-only">Chạm vào thẻ nhóm bệnh để xem danh sách ca</span>
                </div>
                <div class="sstats-dm-mobile-only sstats-dm-mobile-icd-wrap">
                    <div class="sstats-dm-mobile-controls">
                        <div class="sstats-dm-mobile-search-box">
                            <input id="sstats-dm-mobile-search" type="search" class="form-control sstats-dm-mobile-search" placeholder="Tìm mã ICD hoặc tên nhóm bệnh..." value="${Utils.escapeHtml(this.dmSearch)}" oninput="SurgeryStatsPage.onDiseaseMobileSearchInput(this.value)" aria-label="Tìm nhóm bệnh ICD-10">
                            <button type="button" id="sstats-dm-mobile-search-clear" class="sstats-dm-mobile-search-clear" style="${this.dmSearch ? '' : 'display:none;'}" onclick="SurgeryStatsPage.clearDiseaseMobileSearch()" aria-label="Xóa tìm kiếm">${this._ico('x', 13)}</button>
                        </div>
                        <div class="sstats-dm-sort-bar" role="group" aria-label="Sắp xếp nhóm bệnh">
                            <button type="button" class="sstats-dm-sort-chip ${this.dmSort === 'count' ? 'active' : ''}" data-dm-sort="count" aria-pressed="${this.dmSort === 'count' ? 'true' : 'false'}" onclick="SurgeryStatsPage.setDiseaseMobileSort('count')">Số ca ↓</button>
                            <button type="button" class="sstats-dm-sort-chip ${this.dmSort === 'mis' ? 'active' : ''}" data-dm-sort="mis" aria-pressed="${this.dmSort === 'mis' ? 'true' : 'false'}" onclick="SurgeryStatsPage.setDiseaseMobileSort('mis')">MIS % ↓</button>
                            <button type="button" class="sstats-dm-sort-chip ${this.dmSort === 'robot' ? 'active' : ''}" data-dm-sort="robot" aria-pressed="${this.dmSort === 'robot' ? 'true' : 'false'}" onclick="SurgeryStatsPage.setDiseaseMobileSort('robot')">Robot ↓</button>
                        </div>
                    </div>
                    <div id="sstats-dm-mobile-icd-list" class="sstats-dm-mobile-icd-list">
                        ${this._renderDiseaseMobileIcdListHtml(summary.byIcdGroup || [])}
                    </div>
                </div>
                <div class="sstats-table-responsive sstats-dm-desktop-only">
                    <table class="sstats-table sstats-dm-table sstats-dm-icd-table">
                        <thead>
                            <tr>
                                <th class="sstats-th-stt">STT</th>
                                <th>Mã ICD-10</th>
                                <th>Nhóm bệnh lý</th>
                                <th>Tính chất</th>
                                <th>Tổng ca</th>
                                <th>Tỷ trọng</th>
                                <th>Nội soi</th>
                                <th>Robot</th>
                                <th>Mổ mở</th>
                                <th>MIS %</th>
                                <th>Nam / Nữ</th>
                                <th>Tuổi TB</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${(summary.byIcdGroup || []).map((g, idx) => {
                                const isSel = this.dmSelectedIcd === g.key;
                                return `
                                <tr class="sstats-dm-icd-row ${isSel ? 'is-selected' : ''}" data-icd-key="${Utils.escapeHtml(g.key)}" onclick="SurgeryStatsPage.toggleDiseaseIcdDrilldown('${Utils.escapeHtml(g.key)}')" tabindex="0" role="button">
                                    <td class="sstats-td-stt">${idx + 1}</td>
                                    <td><span class="sstats-dm-code">${Utils.escapeHtml(g.icdCode)}</span></td>
                                    <td class="sstats-dm-td-label">
                                        <div><strong>${Utils.escapeHtml(g.label)}</strong></div>
                                        <div class="sstats-dm-axis-chips">
                                            ${g.axes.colon ? `<span>ĐT:${g.axes.colon}</span>` : ''}
                                            ${g.axes.rectal ? `<span>TT:${g.axes.rectal}</span>` : ''}
                                            ${g.axes.proctology ? `<span>HM:${g.axes.proctology}</span>` : ''}
                                            ${g.axes.stoma ? `<span>HMNT:${g.axes.stoma}</span>` : ''}
                                            ${g.axes.hernia_wall ? `<span>TV:${g.axes.hernia_wall}</span>` : ''}
                                            ${g.axes.upper_gi_combined ? `<span>TH trên:${g.axes.upper_gi_combined}</span>` : ''}
                                        </div>
                                    </td>
                                    <td><span class="sstats-dm-badge ${malClass(g.malignancy)}">${malText(g.malignancy)}</span></td>
                                    <td><strong>${g.count}</strong></td>
                                    <td>${g.pct}%</td>
                                    <td>${g.noisoi}</td>
                                    <td>${g.robot}</td>
                                    <td>${g.mo}</td>
                                    <td><strong>${g.misPct}%</strong></td>
                                    ${(g.genderValidCount || 0) > 0
                                        ? `<td title="Nam: ${g.male} (${g.malePct}%) · Nữ: ${g.female} (${g.femalePct}%) · Tỷ số: ${Utils.escapeHtml(g.maleFemaleRatioText)} · Chưa rõ: ${g.unknown}"><span class="sstats-dm-cell-mf"><span class="is-m">${g.male}</span>/<span class="is-f">${g.female}</span></span></td>`
                                        : `<td title="Chưa có giới tính (${g.unknown || 0} ca chưa rõ)">—</td>`}
                                    <td>${g.meanAge ?? '—'}</td>
                                </tr>
                                ${isSel ? `
                                <tr id="sstats-dm-drilldown-row" class="sstats-dm-drilldown-row">
                                    <td colspan="12">
                                        <div class="sstats-dm-drilldown-box">
                                            <div class="sstats-dm-drilldown-hdr">
                                                <strong>📋 Danh sách ca thuộc nhóm ${Utils.escapeHtml(g.icdCode)} — ${Utils.escapeHtml(g.label)} (${g.count} ca${g.count > 50 ? ', hiển thị 50 ca gần nhất' : ''})</strong>
                                                <button type="button" class="btn btn-secondary btn-sm" onclick="event.stopPropagation();SurgeryStatsPage.toggleDiseaseIcdDrilldown('${Utils.escapeHtml(g.key)}')">Thu gọn</button>
                                            </div>
                                            <div class="sstats-table-responsive">
                                                <table class="sstats-table sstats-dm-subtable">
                                                    <thead>
                                                        <tr>
                                                            <th>Ngày mổ</th>
                                                            <th>Họ tên BN</th>
                                                            <th>Năm sinh</th>
                                                            <th>Giới tính</th>
                                                            <th>Chẩn đoán</th>
                                                            <th>Phương pháp phẫu thuật</th>
                                                            <th>Đường mổ</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        ${drillCases.map(({ raw, cls }) => `
                                                        <tr onclick="event.stopPropagation();SurgeryPage.viewDetail(${raw.id})" class="sstats-detail-tr-clickable">
                                                            <td>${Utils.formatDate(raw.date)}</td>
                                                            <td><strong>${raw.patientName ? Utils.escapeHtml(Utils.normalizePatientName(raw.patientName)) : ('BN #' + raw.id)}</strong></td>
                                                            <td>${raw.birthYear || '—'}</td>
                                                            <td>${this._dmGenderBadgeHtml(cls.gender)}</td>
                                                            <td>${Utils.escapeHtml(raw.diagnosis || '—')}</td>
                                                            <td>${Utils.escapeHtml(raw.method || '—')}</td>
                                                            <td>${({ noisoi: 'Nội soi', robot: 'Robot', mo: 'Mổ mở', nsth: 'TSM/NSTH', unknown: '—' })[cls.approach] || '—'}</td>
                                                        </tr>`).join('')}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    </td>
                                </tr>` : ''}`;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </div>

            ${hasMonthly ? `
            <!-- Monthly Trend Table -->
            <div class="card sstats-dm-panel" data-dm-mobile-sec="monthly">
                <div class="sstats-dm-panel-hdr">
                    <h3>Xu Hướng Mô Hình Bệnh Tật Theo Tháng</h3>
                </div>
                <div class="sstats-dm-mobile-only">
                    ${this._renderDiseaseMobileMonthCards(summary.byMonth)}
                </div>
                <div class="sstats-table-responsive sstats-dm-desktop-only">
                    <table class="sstats-table sstats-dm-table">
                        <thead>
                            <tr>
                                <th>Tháng</th>
                                <th>Tổng ca</th>
                                <th>Ác tính (K)</th>
                                <th>Tỷ lệ Ác tính</th>
                                <th>Lành tính</th>
                                <th>Nội soi</th>
                                <th>Robot</th>
                                <th>Mổ mở</th>
                                <th>Nam</th>
                                <th>Nữ</th>
                                <th>% Nam</th>
                                <th>Tỷ lệ MIS</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${summary.byMonth.map(m => `
                            <tr>
                                <td><strong>${Utils.escapeHtml(m.monthLabel)}</strong></td>
                                <td><strong>${m.total}</strong></td>
                                <td>${m.malignant}</td>
                                <td>${m.malignantPct}%</td>
                                <td>${m.benign}</td>
                                <td>${m.noisoi}</td>
                                <td>${m.robot}</td>
                                <td>${m.mo}</td>
                                <td class="sstats-dm-g-male-txt">${m.male || 0}</td>
                                <td class="sstats-dm-g-female-txt">${m.female || 0}</td>
                                <td>${(m.genderValidCount || 0) > 0 ? m.malePct + '%' : '—'}</td>
                                <td><strong>${m.misPct}%</strong></td>
                            </tr>`).join('')}
                        </tbody>
                    </table>
                </div>
            </div>` : ''}
        </div>`;
    },

    setPrimaryDoctor(docId) {
        this.primaryDoctorId = docId;
        App.renderCurrentPage();
    },

    setCompareDoctor(docId) {
        this.compareDoctorId = docId;
        App.renderCurrentPage();
    },

    toggleDoctor(id) {
        this.expandedDoctor = this.normId(this.expandedDoctor) === this.normId(id) ? null : id;
        App.renderCurrentPage();
    },

    setPeriod(p) {
        this.period = p;
        this.offset = 0;
        this.expandedDoctor = null;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    prevPeriod() {
        this.offset--;
        this.expandedDoctor = null;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    nextPeriod() {
        this.offset++;
        this.expandedDoctor = null;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    resetPeriod() {
        this.offset = 0;
        this.expandedDoctor = null;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    afterRender() {},

    exportExcel() {
        const ensureCat = (typeof SurgeryPage !== 'undefined' && typeof SurgeryPage._ensureProcedureCatalog === 'function')
            ? SurgeryPage._ensureProcedureCatalog().catch(() => null)
            : Promise.resolve(null);
        Promise.all([Utils.loadScript('xlsx'), ensureCat])
            .then(() => this._doExportExcel())
            .catch(err => Toast.error('Không tải được thư viện Excel: ' + err.message));
    },

    COLUMN_RANK_BUCKETS: ['PT-ĐB', 'PT-I', 'PT-II', 'PT-III', 'NSTH', 'Chưa xếp loại'],

    _rankSlug(rankBucket) {
        if (rankBucket === 'PT-ĐB') return 'db';
        if (rankBucket === 'PT-I') return 'i';
        if (rankBucket === 'PT-II') return 'ii';
        if (rankBucket === 'PT-III') return 'iii';
        if (rankBucket === 'NSTH') return 'nsth';
        return 'unclassified';
    },

    _normalizeRankBucket(rawCls) {
        const s = String(rawCls || '').trim().toUpperCase();
        if (s === 'PT-ĐB' || s === 'DB' || s === 'ĐB') return 'PT-ĐB';
        if (s === 'PT-I' || s === 'I') return 'PT-I';
        if (s === 'PT-II' || s === 'II') return 'PT-II';
        if (s === 'PT-III' || s === 'III') return 'PT-III';
        if (s === 'NSTH') return 'NSTH';
        return 'Chưa xếp loại';
    },

    resolveCaseColumnRankAndDvkt(s) {
        const empty = { rankBucket: 'Chưa xếp loại', dvktCode: '', dvktOfficialName: '', dvktEntryId: '' };
        if (!s) return empty;
        const app = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveApproach(s) : String(s.approachType || '').toLowerCase();
        if (app === 'nsth') {
            return {
                rankBucket: 'NSTH',
                dvktCode: String(s.dvktCode || '').trim(),
                dvktOfficialName: String(s.dvktOfficialName || 'Nội soi tiêu hóa / thủ thuật').trim(),
                dvktEntryId: String(s.dvktEntryId || '').trim()
            };
        }

        const sp = (typeof SurgeryPage !== 'undefined') ? SurgeryPage : null;
        const rawClass = (sp && typeof sp.resolveProcedureClassForCase === 'function')
            ? sp.resolveProcedureClassForCase(s)
            : (s.procedureClass || '');
        const rankBucket = this._normalizeRankBucket(rawClass);

        if (app === 'robot') {
            const rDvkt = (sp && typeof sp.resolveRobotDvktForCase === 'function') ? sp.resolveRobotDvktForCase(s) : null;
            return {
                rankBucket,
                dvktEntryId: (rDvkt && rDvkt.dvktEntryId) || String(s.dvktEntryId || '').trim(),
                dvktCode: (rDvkt && rDvkt.dvktCode) || String(s.dvktCode || '').trim(),
                dvktOfficialName: (rDvkt && rDvkt.dvktOfficialName) || String(s.dvktOfficialName || '').trim()
            };
        }

        let dvktCode = String(s.dvktCode || '').trim();
        let dvktOfficialName = String(s.dvktOfficialName || '').trim();
        let dvktEntryId = String(s.dvktEntryId || s.clinicalClassification?.procedureClass?.confirmedCatalogEntryId || '').trim();
        if (dvktEntryId.toUpperCase() === 'OUTSIDE_CATALOG') {
            return {
                rankBucket: 'Chưa xếp loại',
                dvktCode: '',
                dvktOfficialName: '',
                dvktEntryId: 'OUTSIDE_CATALOG'
            };
        }
        const idx = (sp && typeof sp._getProcedureCatalogIndex === 'function') ? sp._getProcedureCatalogIndex() : null;
        let resolvedRankBucket = rankBucket;
        if (idx && (s.dvktEntryId || !dvktCode || !dvktOfficialName)) {
            let entry = dvktEntryId ? idx.byId.get(dvktEntryId) : null;
            if (!entry && !dvktEntryId && s.method && typeof sp._normSearch === 'function') {
                const nm = sp._normSearch(s.method);
                entry = idx.byGroupAndNorm.get(`${app}\0${nm}`) || idx.byNorm.get(nm) || null;
            }
            if (entry) {
                dvktEntryId = dvktEntryId || entry.catalogEntryId || '';
                dvktCode = dvktCode || (Array.isArray(entry.dvktCodes) && entry.dvktCodes[0]) || '';
                dvktOfficialName = dvktOfficialName || entry.officialName || '';
                if (s.dvktEntryId && resolvedRankBucket === 'Chưa xếp loại' && entry.procedureClass && entry.procedureClass !== 'unclassified') {
                    resolvedRankBucket = this._normalizeRankBucket(entry.procedureClass);
                }
            }
        } else if (!idx) {
            const procs = sp?._procedureCatalogCache?.procedures;
            if (Array.isArray(procs) && procs.length && (s.dvktEntryId || !dvktCode || !dvktOfficialName)) {
                let entry = dvktEntryId ? procs.find(p => p.catalogEntryId === dvktEntryId) : null;
                if (!entry && !dvktEntryId && s.method && typeof sp._normSearch === 'function') {
                    const nm = sp._normSearch(s.method);
                    entry = procs.find(p => p.approachGroup === app && sp._normSearch(p.officialName) === nm)
                        || procs.find(p => sp._normSearch(p.officialName) === nm);
                }
                if (entry) {
                    dvktEntryId = dvktEntryId || entry.catalogEntryId || '';
                    dvktCode = dvktCode || (Array.isArray(entry.dvktCodes) && entry.dvktCodes[0]) || '';
                    dvktOfficialName = dvktOfficialName || entry.officialName || '';
                    if (s.dvktEntryId && resolvedRankBucket === 'Chưa xếp loại' && entry.procedureClass && entry.procedureClass !== 'unclassified') {
                        resolvedRankBucket = this._normalizeRankBucket(entry.procedureClass);
                    }
                }
            }
        }
        return { rankBucket: resolvedRankBucket, dvktCode, dvktOfficialName, dvktEntryId };
    },

    _getSurgeonColumnShortLabel(docId, todayIso = '') {
        const sp = (typeof SurgeryPage !== 'undefined') ? SurgeryPage : null;
        if (!sp || typeof sp.resolveAttendingColumnForDate !== 'function') return '—';
        const dIso = todayIso || new Date().toISOString().slice(0, 10);
        const res = sp.resolveAttendingColumnForDate(docId, dIso);
        const col = res?.col;
        if (!col || (!col.open && !col.lap)) return '—';
        const o = sp._formatColumnShortDisplay ? sp._formatColumnShortDisplay(col.open) : (col.open || '');
        const l = sp._formatColumnShortDisplay ? sp._formatColumnShortDisplay(col.lap) : (col.lap || '');
        const rTag = col.robot ? ' · Robot' : '';
        if (o && l && o === l) return `Cột ${o}${rTag}`;
        return `M:${o || '—'} / NS:${l || '—'}${rTag}`;
    },

    computeColumnRankStats(surgeries, docStatsList) {
        const buckets = this.COLUMN_RANK_BUCKETS;
        const deptMap = {};
        buckets.forEach(b => {
            deptMap[b] = { rank: b, total: 0, pct: 0, mo: 0, noisoi: 0, robot: 0, other: 0 };
        });

        const resolvedByCase = new Map();
        const getMeta = (c) => {
            let m = resolvedByCase.get(c);
            if (!m) {
                m = this.resolveCaseColumnRankAndDvkt(c);
                resolvedByCase.set(c, m);
            }
            return m;
        };

        for (const s of (surgeries || [])) {
            const meta = getMeta(s);
            const row = deptMap[meta.rankBucket] || deptMap['Chưa xếp loại'];
            const app = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveApproach(s) : String(s?.approachType || '').toLowerCase();
            row.total += 1;
            if (app === 'mo') row.mo += 1;
            else if (app === 'noisoi') row.noisoi += 1;
            else if (app === 'robot') row.robot += 1;
            else row.other += 1;
        }
        const grandTotal = (surgeries || []).length;
        const deptRows = buckets.map(b => {
            const r = deptMap[b];
            r.pct = grandTotal > 0 ? Math.round((r.total / grandTotal) * 1000) / 10 : 0;
            return r;
        });

        const todayIso = new Date().toISOString().slice(0, 10);
        const doctorRows = (docStatsList || []).map(d => {
            const counts = {};
            buckets.forEach(b => { counts[b] = 0; });
            for (const c of (d.cases || [])) {
                const meta = getMeta(c);
                counts[meta.rankBucket] = (counts[meta.rankBucket] || 0) + 1;
            }
            const tot = d.total || 0;
            const highCount = (counts['PT-ĐB'] || 0) + (counts['PT-I'] || 0);
            return {
                doctor: d.doctor,
                colLabel: this._getSurgeonColumnShortLabel(d.doctor.id, todayIso),
                total: tot,
                counts,
                highPct: tot > 0 ? Math.round((highCount / tot) * 1000) / 10 : 0
            };
        });

        return { deptRows, grandTotal, doctorRows };
    },

    openColumnRankDrilldown(rankBucket, doctorId = 'all') {
        const surgeries = this.getSurgeriesInRange();
        const filtered = surgeries.filter(s => {
            if (doctorId !== 'all' && this.normId(s.mainSurgeon) !== this.normId(doctorId)) return false;
            if (rankBucket === 'ALL') return true;
            return this.resolveCaseColumnRankAndDvkt(s).rankBucket === rankBucket;
        }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

        const allDocs = this.getEligibleDoctors();
        const docObj = doctorId !== 'all' ? allDocs.find(d => this.normId(d.id) === this.normId(doctorId)) : null;
        const titleScope = docObj ? docObj.name : 'Toàn khoa';
        const modalHtml = `
            <div class="sstats-colrank-drill-meta">
                <span><strong>Hạng PT:</strong> ${Utils.escapeHtml(rankBucket)}</span>
                <span><strong>Phạm vi:</strong> ${Utils.escapeHtml(titleScope)}</span>
                <span><strong>Số ca:</strong> ${filtered.length}</span>
            </div>
            <div class="sstats-colrank-drill-list">
                ${filtered.length ? filtered.map(s => {
                    const meta = this.resolveCaseColumnRankAndDvkt(s);
                    const pName = s.patientName ? Utils.normalizePatientName(s.patientName) : `#${s.id}`;
                    return `<button type="button" class="sstats-colrank-drill-item" onclick="SurgeryPage.viewDetail(${s.id})">
                        <div class="sstats-colrank-drill-top">
                            <strong>${Utils.escapeHtml(pName)}</strong>
                            <span>${Utils.escapeHtml(Utils.formatDate(s.date))}</span>
                        </div>
                        <div class="sstats-colrank-drill-sub">${Utils.escapeHtml([s.diagnosis, s.method].filter(Boolean).join(' · ') || '—')}</div>
                        ${(meta.dvktCode || meta.dvktOfficialName) ? `<div class="sstats-colrank-drill-dvkt">DVKT: ${Utils.escapeHtml([meta.dvktCode, meta.dvktOfficialName].filter(Boolean).join(' — '))}</div>` : ''}
                    </button>`;
                }).join('') : '<div style="padding:16px;text-align:center;color:var(--text-muted);">Không có ca phù hợp.</div>'}
            </div>`;
        if (typeof Modal !== 'undefined' && typeof Modal.open === 'function') {
            Modal.open(`Phân hạng ${rankBucket} — ${titleScope}`, modalHtml);
        }
    },

    _renderColumnRankSection(surgeries, allStats, displayedStats) {
        const allCol = this.computeColumnRankStats(surgeries, allStats);
        const rowByDocId = new Map(allCol.doctorRows.map(r => [this.normId(r.doctor.id), r]));
        const visDoctorRows = (displayedStats === allStats)
            ? allCol.doctorRows
            : (displayedStats || []).map(d => rowByDocId.get(this.normId(d.doctor.id))).filter(Boolean);
        const buckets = this.COLUMN_RANK_BUCKETS;
        const approachGrand = {
            mo: allCol.deptRows.reduce((a, r) => a + r.mo, 0),
            noisoi: allCol.deptRows.reduce((a, r) => a + r.noisoi, 0),
            robot: allCol.deptRows.reduce((a, r) => a + r.robot, 0)
        };
        const matrixTotals = {};
        buckets.forEach(b => {
            matrixTotals[b] = visDoctorRows.reduce((acc, r) => acc + (r.counts[b] || 0), 0);
        });
        const visGrandTotal = visDoctorRows.reduce((acc, r) => acc + r.total, 0);
        const visHighTotal = (matrixTotals['PT-ĐB'] || 0) + (matrixTotals['PT-I'] || 0);
        const visHighPct = visGrandTotal > 0 ? Math.round((visHighTotal / visGrandTotal) * 1000) / 10 : 0;

        return `
        <div id="sstats-column-rank-section" class="card sstats-colrank-card">
            <div class="sstats-main-table-header">
                <div>
                    <h3>${this._ico('award', 18)} Phân hạng Cột Phẫu Thuật (Theo Danh mục DVKT BVBD)</h3>
                    <span class="sstats-main-table-hint">Tổng hợp 100% ca trong kỳ (tự động giải mã ca Robot 2026 qua Runtime Auto-Resolve) — Chạm vào số liệu để đối chiếu ca</span>
                </div>
            </div>

            <div class="sstats-colrank-block">
                <h4 class="sstats-colrank-subtitle">Bảng 1 · Cơ cấu Hạng / Cột Phẫu Thuật Toàn Khoa</h4>
                <div class="sstats-colrank-table-wrap">
                    <table class="sstats-table sstats-colrank-dept-table">
                        <thead>
                            <tr>
                                <th>Hạng phẫu thuật</th>
                                <th class="sstats-th-num">Tổng ca</th>
                                <th class="sstats-th-num">Tỷ lệ %</th>
                                <th class="sstats-th-num">Mổ mở</th>
                                <th class="sstats-th-num">Nội soi</th>
                                <th class="sstats-th-num">Robot</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${allCol.deptRows.map(r => {
                                const slug = this._rankSlug(r.rank);
                                return `<tr>
                                    <td><span class="sstats-rank-pill is-${slug}">${Utils.escapeHtml(r.rank)}</span></td>
                                    <td class="sstats-td-num">${r.total > 0 ? `<button type="button" class="sstats-colrank-num-btn" onclick="SurgeryStatsPage.openColumnRankDrilldown('${Utils.escapeHtml(r.rank)}','all')">${r.total}</button>` : '0'}</td>
                                    <td class="sstats-td-num">${r.pct.toFixed(1)}%</td>
                                    <td class="sstats-td-num">${r.mo}</td>
                                    <td class="sstats-td-num">${r.noisoi}</td>
                                    <td class="sstats-td-num">${r.robot}</td>
                                </tr>`;
                            }).join('')}
                        </tbody>
                        <tfoot>
                            <tr class="sstats-footer-row">
                                <td class="sstats-td-footer-label">TỔNG CỘNG</td>
                                <td class="sstats-td-num sstats-td-total-grand">${allCol.grandTotal}</td>
                                <td class="sstats-td-num sstats-td-num-bold">${allCol.grandTotal > 0 ? '100.0%' : '0.0%'}</td>
                                <td class="sstats-td-num sstats-td-num-bold">${approachGrand.mo}</td>
                                <td class="sstats-td-num sstats-td-num-bold">${approachGrand.noisoi}</td>
                                <td class="sstats-td-num sstats-td-num-bold">${approachGrand.robot}</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>

            <div class="sstats-colrank-block" style="margin-top:18px;">
                <h4 class="sstats-colrank-subtitle">Bảng 2 · Ma Trận Cột Phẫu Thuật Theo Bác Sĩ Mổ Chính</h4>
                <div class="sstats-colrank-table-wrap">
                    <table class="sstats-table sstats-colrank-doc-table">
                        <thead>
                            <tr>
                                <th class="sstats-th-stt">STT</th>
                                <th class="sstats-th-name">Bác sĩ mổ chính</th>
                                <th>Cột BS</th>
                                <th class="sstats-th-num">Tổng ca</th>
                                ${buckets.map(b => `<th class="sstats-th-num">${Utils.escapeHtml(b)}</th>`).join('')}
                                <th class="sstats-th-num">% PT-ĐB+I</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${visDoctorRows.map((row, idx) => `<tr>
                                <td class="sstats-td-stt">${idx + 1}</td>
                                <td><strong>${Utils.escapeHtml(row.doctor.name)}</strong></td>
                                <td class="sstats-colrank-colcell">${Utils.escapeHtml(row.colLabel)}</td>
                                <td class="sstats-td-num sstats-td-num-bold">${row.total}</td>
                                ${buckets.map(b => {
                                    const cnt = row.counts[b] || 0;
                                    return `<td class="sstats-td-num ${cnt === 0 ? 'zero' : ''}">${cnt > 0 ? `<button type="button" class="sstats-colrank-num-btn" onclick="SurgeryStatsPage.openColumnRankDrilldown('${Utils.escapeHtml(b)}','${Utils.escapeHtml(String(row.doctor.id))}')">${cnt}</button>` : '0'}</td>`;
                                }).join('')}
                                <td class="sstats-td-num sstats-td-num-bold">${row.highPct.toFixed(1)}%</td>
                            </tr>`).join('')}
                        </tbody>
                        <tfoot>
                            <tr class="sstats-footer-row">
                                <td colspan="3" class="sstats-td-footer-label">TỔNG CỘNG (nhóm đang lọc)</td>
                                <td class="sstats-td-num sstats-td-total-grand">${visGrandTotal}</td>
                                ${buckets.map(b => `<td class="sstats-td-num sstats-td-num-bold">${matrixTotals[b]}</td>`).join('')}
                                <td class="sstats-td-num sstats-td-num-bold">${visHighPct.toFixed(1)}%</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>
        </div>`;
    },

    _doExportExcel() {
        try {
            const allStats = this.computeDetailedStats();
            this._ensureCatalogAndRerender();

        const surgeries = this.getSurgeriesInRange();
            const types = Object.keys(SURGERY_TYPES);
            const approaches = ['mo', 'noisoi', 'robot', 'nsth'];
            const approachLabels = { mo: 'Mổ mở', noisoi: 'Nội soi', robot: 'Robot', nsth: 'NSTH' };
            const periodLabel = this.getPeriodLabel();
            const wb = XLSX.utils.book_new();

            // Sheet 1: Summary by doctor
            const summaryHeaders = ['STT', 'Bác sĩ phẫu thuật', 'Chức vụ', ...types.map(t => SURGERY_TYPES[t].label), ...approaches.map(a => approachLabels[a]), 'Mổ phụ', 'Tổng MC'];
            const summaryData = [summaryHeaders];
            allStats.forEach((d, i) => {
                const approachCounts = approaches.map(a => d.cases.filter(s => SurgeryMetrics.resolveApproach(s) === a).length);
                summaryData.push([i+1, d.doctor.name, d.doctor.role, ...types.map(t => d.byType[t]), ...approachCounts, d.assistTotal, d.total]);
            });
            const grandByType = {};
            types.forEach(t => { grandByType[t] = surgeries.filter(s => SurgeryMetrics.resolveSurgeryType(s) === t).length; });
            const grandByApproach = approaches.map(a => surgeries.filter(s => SurgeryMetrics.resolveApproach(s) === a).length);
            const grandAssist = allStats.reduce((sum, d) => sum + d.assistTotal, 0);
            summaryData.push(['', 'TỔNG CỘNG', '', ...types.map(t => grandByType[t]), ...grandByApproach, grandAssist, surgeries.length]);

            const ws1 = XLSX.utils.aoa_to_sheet(summaryData);
            ws1['!cols'] = [{wch:5},{wch:25},{wch:20},...types.map(()=>({wch:12})),...approaches.map(()=>({wch:10})),{wch:10},{wch:10}];
            XLSX.utils.book_append_sheet(wb, ws1, 'Tong hop');

            // Sheet 2: Detail all surgeries
            const detailHeaders = ['STT', 'Ngày mổ', 'Họ tên BN', 'Năm sinh', 'Chẩn đoán', 'PP phẫu thuật', 'Hang PT', 'Ma DVKT', 'Ten DVKT BVBD', 'Nhóm Radar', 'Phân nhóm con', 'Loại PT', 'Đường mổ', 'BS mổ chính', 'BS phụ 1', 'BS phụ 2', 'BS phụ 3', 'Thời lượng (phút)'];
            const detailData = [detailHeaders];
            const allDocs = this.getEligibleDoctors();
            const approachMap = { mo: 'Mổ mở', noisoi: 'Nội soi', nsth: 'NSTH', robot: 'Robot', unknown: 'Chưa rõ' };
            const resolveDocName = (rawId) => {
                if (!rawId) return '';
                const d = allDocs.find(x => this.normId(x.id) === this.normId(rawId));
                if (d) return d.name;
                return (typeof Utils !== 'undefined' && Utils.getStaffName) ? (Utils.getStaffName(rawId) || `BS #${rawId}`) : `BS #${rawId}`;
            };
            surgeries.sort((a,b) => a.date.localeCompare(b.date)).forEach((s, i) => {
                const doc = allDocs.find(d => this.normId(d.id) === this.normId(s.mainSurgeon));
                const rankMeta = this.resolveCaseColumnRankAndDvkt(s);
                const axisKey = this.classifySurgery(s);
                const axisInfo = (axisKey === 'unclassified') ? this.UNCLASSIFIED_AXIS : (this.CLINICAL_AXES[axisKey] || { label: axisKey });
                const detail = this.classifySurgeryDetail(s);
                const subAxisName = this.getSubAxisLabel(axisKey, detail.subAxis);
                const resolvedType = SurgeryMetrics.resolveSurgeryType(s);
                const typeInfo = SURGERY_TYPES[resolvedType] || (resolvedType === 'robot' ? { label: 'Robot' } : { label: resolvedType });
                const resolvedApproach = SurgeryMetrics.resolveApproach(s);
                const dateStr = Utils.formatDate(s.date);
                detailData.push([i+1, dateStr, Utils.normalizePatientName(s.patientName || ''), s.birthYear||'', s.diagnosis||'', s.method||'', rankMeta.rankBucket, rankMeta.dvktCode, rankMeta.dvktOfficialName, axisInfo.label, subAxisName, typeInfo.label, approachMap[resolvedApproach]||resolvedApproach, doc ? doc.name : (s.mainSurgeon ? `BS #${s.mainSurgeon}` : ''), resolveDocName(s.assistSurgeon1), resolveDocName(s.assistSurgeon2), resolveDocName(s.assistSurgeon3), s.duration || '']);
            });
            const ws2 = XLSX.utils.aoa_to_sheet(detailData);
            ws2['!cols'] = [{wch:5},{wch:12},{wch:30},{wch:10},{wch:30},{wch:35},{wch:14},{wch:16},{wch:44},{wch:24},{wch:26},{wch:14},{wch:14},{wch:22},{wch:20},{wch:20},{wch:20},{wch:16}];
            XLSX.utils.book_append_sheet(wb, ws2, 'Chi tiet');

            // Sheet 3: Cơ cấu 6 trục lâm sàng
            const axisKeys = Object.keys(this.CLINICAL_AXES);
            const axisHeaders = ['STT', 'Bác sĩ phẫu thuật', ...axisKeys.map(k => this.CLINICAL_AXES[k].label), 'Chưa phân loại', 'Tổng cộng'];
            const axisData = [axisHeaders];
            allStats.forEach((d, i) => {
                const prof = this.computeSurgeonProfile(d.doctor.id, surgeries, 'main');
                const rowCounts = axisKeys.map(k => prof.axisCounts[k] || 0);
                const unclass = prof.unclassifiedCount || 0;
                axisData.push([i+1, d.doctor.name, ...rowCounts, unclass, prof.total]);
            });
            const deptProf = this.computeSurgeonProfile('dept_total', surgeries, 'main');
            const grandAxisCounts = axisKeys.map(k => deptProf.axisCounts[k] || 0);
            axisData.push(['', 'TỔNG CỘNG TOÀN KHOA', ...grandAxisCounts, deptProf.unclassifiedCount || 0, deptProf.total]);
            const ws3 = XLSX.utils.aoa_to_sheet(axisData);
            ws3['!cols'] = [{wch:5},{wch:25},...axisKeys.map(()=>({wch:24})),{wch:18},{wch:12}];
            XLSX.utils.book_append_sheet(wb, ws3, 'Co cau 6 truc');

            // Sheet 4: Phân hạng Cột Phẫu Thuật (Toàn khoa + Theo BS mổ chính)
            const colStats = this.computeColumnRankStats(surgeries, allStats);
            const buckets = this.COLUMN_RANK_BUCKETS;
            const sheet4Rows = [
                ['BẢNG 1: CƠ CẤU HẠNG / CỘT PHẪU THUẬT TOÀN KHOA', '', '', '', '', ''],
                ['Hạng PT', 'Tổng ca', 'Tỷ lệ (%)', 'Mổ mở', 'Nội soi', 'Robot'],
            ];
            colStats.deptRows.forEach(r => {
                sheet4Rows.push([r.rank, r.total, Number(r.pct.toFixed(1)), r.mo, r.noisoi, r.robot]);
            });
            sheet4Rows.push([
                'TỔNG CỘNG',
                colStats.grandTotal,
                colStats.grandTotal > 0 ? 100.0 : 0.0,
                colStats.deptRows.reduce((a, r) => a + r.mo, 0),
                colStats.deptRows.reduce((a, r) => a + r.noisoi, 0),
                colStats.deptRows.reduce((a, r) => a + r.robot, 0)
            ]);
            sheet4Rows.push([]);
            sheet4Rows.push(['BẢNG 2: MA TRẬN CỘT PHẪU THUẬT THEO BÁC SĨ MỔ CHÍNH']);
            sheet4Rows.push(['STT', 'Bác sĩ phẫu thuật', 'Cột BS', 'Tổng ca', ...buckets, 'Tỷ lệ PT-ĐB+I (%)']);
            colStats.doctorRows.forEach((r, idx) => {
                sheet4Rows.push([idx + 1, r.doctor.name, r.colLabel, r.total, ...buckets.map(b => r.counts[b] || 0), Number(r.highPct.toFixed(1))]);
            });
            const grandMatrix = buckets.map(b => colStats.doctorRows.reduce((a, r) => a + (r.counts[b] || 0), 0));
            const grandHigh = (grandMatrix[0] || 0) + (grandMatrix[1] || 0);
            sheet4Rows.push([
                '',
                'TỔNG CỘNG',
                '',
                colStats.grandTotal,
                ...grandMatrix,
                colStats.grandTotal > 0 ? Number(((grandHigh / colStats.grandTotal) * 100).toFixed(1)) : 0.0
            ]);
            const ws4 = XLSX.utils.aoa_to_sheet(sheet4Rows);
            ws4['!cols'] = [{wch:22},{wch:28},{wch:18},{wch:12},...buckets.map(()=>({wch:14})),{wch:18}];
            XLSX.utils.book_append_sheet(wb, ws4, 'Phan hang cot PT');

            // Blob-based download
            const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
            const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const url = URL.createObjectURL(blob);
            const safeLabel = periodLabel.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').replace(/[^a-zA-Z0-9_\-]/g, '_');
            const a = document.createElement('a');
            a.href = url;
            a.download = 'ThongKe_PT_' + safeLabel + '.xlsx';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 200);
            Toast.success('Đã xuất file Excel thành công!');
        } catch (e) {
            console.error('Export Excel error:', e);
            Toast.error('Lỗi xuất Excel: ' + e.message);
        }
    },

    // ===== BUILD 2-PAGE STACKED HTML FOR DOCTOR PROFILE EXPORT =====
    _buildProfileExportHtml(surgeries) {
        const isIndividualDoctor = this.primaryDoctorId !== 'dept_total' && this.primaryDoctorId !== 'dept_avg';
        const scopesToRender = isIndividualDoctor ? ['main', 'assist'] : [this.roleScope || 'main'];
        const isTwoPage = scopesToRender.length === 2;

        const p1Main = this.computeSurgeonProfile(this.primaryDoctorId, surgeries, scopesToRender[0]);
        if (!p1Main) return null;

        const periodLabel = this.getPeriodLabel();
        const session = (typeof Auth !== 'undefined' && Auth.getSession && Auth.getSession()) ? Auth.getSession() : null;
        const user = (session && (session.name || session.username)) ? (session.name || session.username) : 'BS. Quản trị';
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
        const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
        const axisKeys = Object.keys(this.CLINICAL_AXES);

        const pagesHtml = scopesToRender.map((scope, pageIdx) => {
            const p1 = this.computeSurgeonProfile(this.primaryDoctorId, surgeries, scope);
            const p2 = this.compareDoctorId !== 'none' ? this.computeSurgeonProfile(this.compareDoctorId, surgeries, scope) : null;
            const hasCompare = !!p2;

            const name1 = (p1.doctor && p1.doctor.name) || 'Bác sĩ';
            const name2 = (p2 && p2.doctor && p2.doctor.name) || 'Bác sĩ so sánh';
            const shortName1 = name1.split(' ').pop();
            const shortName2 = name2.split(' ').pop();

            const totalDiff = hasCompare ? (p1.total - p2.total) : 0;
            const totalPctDiff = (hasCompare && p2.total > 0) ? Math.round(((totalDiff / p2.total) * 100) * 10) / 10 : 0;

            const scopeRoleLabel = scope === 'assist' ? 'Phẫu thuật viên Phụ mổ' : (scope === 'all' ? 'Tất cả ca tham gia' : 'Phẫu thuật viên Mổ chính');
            const scopeShortBadge = scope === 'assist' ? 'Vai trò: Phụ mổ' : (scope === 'all' ? 'Vai trò: Tham gia' : 'Vai trò: Mổ chính');
            const kpi1Title = p1.doctor.id === 'dept_avg'
                ? 'Trung bình ca / BS cơ hữu'
                : (p1.doctor.id === 'dept_total'
                    ? 'Tổng ca mổ toàn khoa'
                    : (scope === 'assist' ? 'Tổng ca phụ mổ' : (scope === 'all' ? 'Tổng ca tham gia' : 'Tổng ca mổ chính')));

            const radarSVGString = this._renderRadarSVG(p1, p2, { mode: this.radarScaleMode, exportMode: true });

            // Left Radar Summary Grid (6 axes compact 3x2 cards)
            const radarSummaryGridHtml = axisKeys.map(k => {
                const ax = this.CLINICAL_AXES[k];
                const c1 = p1.axisCounts[k] || 0;
                const pct1 = p1.axisPct[k] || 0;
                const shortTitle = ax.label.replace(/^\d+\.\s*/, '').replace(/^Phẫu thuật\s+/i, '');
                return `
                <div class="radar-sum-item">
                    <div class="radar-sum-top">
                        <span class="radar-sum-name">${ax.icon} ${shortTitle}</span>
                        <span class="radar-sum-pct" style="color:${ax.color || '#1D2357'};">${pct1.toFixed(1)}%</span>
                    </div>
                    <div class="radar-sum-val">${c1} ca</div>
                </div>`;
            }).join('');

            // Right Full-Width Axis Blocks
            let axisBlocksHtml = axisKeys.map(k => {
                const ax = this.CLINICAL_AXES[k];
                const c1 = p1.axisCounts[k] || 0;
                const pct1 = p1.axisPct[k] || 0;
                const c2 = p2 ? (p2.axisCounts[k] || 0) : 0;
                const pct2 = p2 ? (p2.axisPct[k] || 0) : 0;
                const delta = Math.round((pct1 - pct2) * 10) / 10;
                const subBreakdown = this.SUB_AXIS_MAP[k] || {};
                const subEntries = Object.entries(subBreakdown);

                const subChipsHtml = subEntries.map(([subKey, subLabel]) => {
                    const sc1 = p1.subAxisCounts[subKey] || 0;
                    const sc2 = p2 ? (p2.subAxisCounts[subKey] || 0) : 0;
                    return `
                    <div class="sub-chip ${sc1 > 0 ? 'has-val' : 'is-zero'}">
                        <span class="sub-chip-label">${subLabel}</span>
                        <span class="sub-chip-val">${sc1}${hasCompare ? ` <small style="color:#64748b;font-weight:600;">vs ${sc2}</small>` : ''}</span>
                    </div>`;
                }).join('');

                return `
                <div class="axis-block">
                    <div class="axis-block-top">
                        <div class="axis-title-wrap">
                            <span class="axis-icon">${ax.icon}</span>
                            <span class="axis-title">${ax.label}</span>
                        </div>
                        <div class="axis-metrics">
                            ${hasCompare ? `
                                <span class="axis-count-p1">${c1} ca (${pct1.toFixed(1)}%)</span>
                                <span class="axis-vs">vs</span>
                                <span class="axis-count-p2">${c2} ca (${pct2.toFixed(1)}%)</span>
                                <span class="axis-delta-pill" style="background:${delta > 0 ? '#ecfdf5' : delta < 0 ? '#fff1f2' : '#f1f5f9'};color:${delta > 0 ? '#059669' : delta < 0 ? '#CB242D' : '#64748b'};">
                                    ${delta > 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`}
                                </span>
                            ` : `
                                <span class="axis-count-single">${c1} <small>ca</small></span>
                                <span class="axis-pct-badge" style="color:${ax.color || '#1D2357'};border-color:${ax.color || '#1D2357'}33;background:${ax.color || '#1D2357'}12;">${pct1.toFixed(1)}%</span>
                            `}
                        </div>
                    </div>
                    <div class="axis-bar-track">
                        <div class="axis-bar-fill" style="width:${Math.min(100, pct1)}%;background:${ax.color || '#1D2357'};"></div>
                    </div>
                    <div class="sub-grid">
                        ${subChipsHtml}
                    </div>
                </div>`;
            }).join('');

            if (p1.unclassifiedCount > 0 || (p2 && p2.unclassifiedCount > 0)) {
                const u1 = p1.unclassifiedCount || 0;
                const upct1 = p1.unclassifiedPct || 0;
                axisBlocksHtml += `
                <div class="axis-block" style="background:#fffbeb;border-color:#fde68a;">
                    <div class="axis-block-top">
                        <div class="axis-title-wrap">
                            <span class="axis-icon">⚠️</span>
                            <span class="axis-title" style="color:#b45309;">Chưa phân loại / Ngoại khoa khác</span>
                        </div>
                        <div class="axis-metrics">
                            <span class="axis-count-single" style="color:#b45309;">${u1} <small>ca</small></span>
                            <span class="axis-pct-badge" style="color:#b45309;border-color:#fde68a;background:#fef3c7;">${upct1.toFixed(1)}%</span>
                        </div>
                    </div>
                </div>`;
            }

            const totalCases = Math.max(1, p1.totalRaw || p1.total || 1);
            const noisoiPct = ((p1.noisoiCases || 0) / totalCases) * 100;
            const robotPct = ((p1.robotCases || 0) / totalCases) * 100;
            const openPct = ((p1.openCases || 0) / totalCases) * 100;
            const nsthPct = ((p1.nsthCases || 0) / totalCases) * 100;

            return `
            <div class="profile-export-page" data-page="${pageIdx + 1}" data-scope="${scope}">
                <!-- HEADER WITH DARK NAVY GRADIENT -->
                <div style="background:linear-gradient(135deg,#0f172a 0%,#1e3a5f 100%);padding:20px 30px;display:flex;justify-content:space-between;align-items:center;gap:24px;">
                    <div style="flex:0 0 auto;">
                        <div data-export-dept-title style="font-size:19px;font-weight:800;color:#ffffff;letter-spacing:normal;white-space:nowrap;line-height:1.25;">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div>
                        <div style="font-size:12.5px;color:#cbd5e1;margin-top:3px;">Bệnh viện Bình Dân · TP. Hồ Chí Minh</div>
                    </div>
                    <div style="text-align:right;min-width:0;">
                        <div style="font-size:19px;font-weight:800;color:#ffffff;letter-spacing:normal;">HỒ SƠ NĂNG LỰC PHẪU THUẬT</div>
                        <div style="font-size:12.5px;color:#67e8f9;font-weight:700;margin-top:3px;">
                            ${isTwoPage ? `TRANG ${pageIdx + 1}/2 · ${scopeRoleLabel.toUpperCase()}` : `Cơ cấu &amp; Đối chuẩn 6 Trục Lâm sàng (${scopeRoleLabel})`}
                        </div>
                    </div>
                </div>

                <!-- SUB-HEADER / METADATA INFO BAR -->
                <div style="padding:11px 30px;background:#f0f9ff;border-bottom:2px solid #bae6fd;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
                    <div style="font-size:13.5px;color:#0f172a;">
                        Phẫu thuật viên: <strong style="color:#1D2357;font-size:15px;">${name1}</strong> <span style="font-size:12px;color:#64748b;">(${p1.doctor.role})</span>
                        <span style="display:inline-block;margin-left:8px;padding:2px 9px;border-radius:12px;font-size:11.5px;font-weight:700;background:${scope === 'assist' ? '#eff6ff' : '#ecfdf5'};color:${scope === 'assist' ? '#1d4ed8' : '#047857'};border:1px solid ${scope === 'assist' ? '#bfdbfe' : '#a7f3d0'};">${scopeShortBadge}</span>
                        ${hasCompare ? ` <span style="margin:0 6px;padding:2px 7px;background:#e2e8f0;border-radius:10px;font-size:11px;font-weight:700;color:#475569;">VS</span> Đối chuẩn: <strong style="color:#CB242D;font-size:15px;">${name2}</strong> <span style="font-size:12px;color:#64748b;">(${p2.doctor.role})</span>` : ''}
                    </div>
                    <div style="font-size:13px;color:#334155;font-weight:600;">
                        📅 Kỳ thống kê: <span style="color:#1D2357;">${periodLabel}</span> · Tổng (${scope === 'assist' ? 'Phụ mổ' : 'Mổ chính'}): <strong style="color:#0f172a;font-size:14px;">${p1.doctor.id === 'dept_avg' ? `${p1.total.toFixed(1)} ca` : `${p1.total} ca`}</strong>
                    </div>
                </div>

                <div style="padding: 20px 26px;">
                    <!-- 4 KPI CARDS -->
                    <div class="kpi-grid">
                        <!-- KPI 1: Only shows big total number + footer tag for individual doctors -->
                        <div class="kpi-card">
                            <div class="kpi-card-header">🎯 ${kpi1Title}</div>
                            <div class="kpi-val" style="font-size:28px;margin:4px 0 2px;">${p1.doctor.id === 'dept_avg' ? p1.total.toFixed(1) : p1.total}</div>
                            ${hasCompare
                                ? `<div class="kpi-sub">${shortName1}: ${p1.total} vs ${shortName2}: ${p2.total}</div>`
                                : (p1.doctor.id === 'dept_avg'
                                    ? `<div class="kpi-sub">Trung bình ${p1.benchmarkDocCount || 0} BS cơ hữu mổ chính</div>`
                                    : (p1.doctor.id === 'dept_total'
                                        ? `<div class="kpi-sub">Toàn Khoa (${p1.total} ca)</div>`
                                        : ''))}
                            <div class="kpi-tag">${p1.doctor.id === 'dept_avg' ? 'Chuẩn đối sánh nội bộ khoa' : (p1.doctor.id === 'dept_total' ? 'Tổng khối lượng mổ toàn khoa' : 'Khối lượng phẫu thuật hoàn thành')}</div>
                        </div>

                        <!-- KPI 2 -->
                        <div class="kpi-card">
                            <div class="kpi-card-header">🔬 Tỷ lệ Xâm lấn tối thiểu (MIS)</div>
                            <div class="kpi-val">${p1.misPct.toFixed(1)}%</div>
                            <div class="kpi-sub">${p1.misCases} ca (Nội soi: ${p1.noisoiCases} · Robot: ${p1.robotCases})</div>
                            <div class="kpi-tag">Mổ mở: ${p1.openCases} ca (${p1.openPct.toFixed(1)}%) · NSTH: ${p1.nsthCases} ca</div>
                        </div>

                        <!-- KPI 3 -->
                        <div class="kpi-card">
                            <div class="kpi-card-header">⏱️ Thời lượng phẫu thuật ghi nhận</div>
                            <div class="kpi-val">${p1.validDurCount > 0 ? `${p1.medianDur || p1.meanDur}p` : '—'}</div>
                            <div class="kpi-sub">${p1.validDurCount > 0 ? `Trung vị [IQR: ${p1.iqrDur.q1}–${p1.iqrDur.q3}p] · Mẫu: ${p1.validDurCount}/${p1.totalRaw} (${p1.validDurCoveragePct}%)` : `Mẫu: 0/${p1.totalRaw} (0%)`}</div>
                            <div class="kpi-tag">ĐT-TT: ${p1.colorectalMeanDur > 0 ? `${p1.colorectalMeanDur}p` : '—'} · HM-Sàn chậu: ${p1.proctoMeanDur > 0 ? `${p1.proctoMeanDur}p` : '—'}</div>
                        </div>

                        <!-- KPI 4 -->
                        <div class="kpi-card">
                            <div class="kpi-card-header">📋 Cơ cấu Phân loại &amp; Robot</div>
                            <div class="kpi-val">${p1.yeucauPct.toFixed(0)}%</div>
                            <div class="kpi-sub">Yêu cầu: ${p1.electiveReq} ca · Chương trình: ${p1.electiveRoutine} ca</div>
                            <div class="kpi-tag">Loại Robot: ${p1.typeRobot || 0} ca · Bán khẩn: ${p1.urgent} ca · K ĐT-TT: ${p1.oncologyResections || 0} ca</div>
                        </div>
                    </div>

                    <!-- 2 COLUMNS: RADAR (LEFT) + FULL-WIDTH AXIS MATRIX (RIGHT) -->
                    <div class="main-split">
                        <!-- LEFT: RADAR + BREAKDOWN PANEL -->
                        <div class="sub-card">
                            <div>
                                <div class="sub-card-title">
                                    <span>🎯 Biểu Đồ Radar 6 Trục (${scope === 'assist' ? 'Phụ mổ' : 'Mổ chính'})</span>
                                </div>
                                <div class="sub-card-desc">Hồ sơ phân bố cơ cấu chuyên môn phẫu thuật viên</div>
                                <div class="legend-pill">
                                    <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#1D2357;vertical-align:middle;margin-right:5px;"></span><span style="vertical-align:middle;">${name1} (${p1.doctor.id === 'dept_avg' ? `${p1.total.toFixed(1)} ca/BS` : `${p1.total} ca`})</span>${hasCompare ? ` · <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#CB242D;vertical-align:middle;margin:0 5px;"></span><span style="vertical-align:middle;">${name2} (${p2.doctor.id === 'dept_avg' ? `${p2.total.toFixed(1)} ca/BS` : `${p2.total} ca`})</span>` : ''}
                                </div>
                            </div>

                            <div class="radar-box">
                                ${radarSVGString}
                            </div>

                            <!-- 6-Axis Summary Grid & Method Breakdown -->
                            <div class="radar-breakdown-panel">
                                <div class="radar-summary-grid">
                                    ${radarSummaryGridHtml}
                                </div>
                                <div class="radar-method-box">
                                    <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;font-weight:700;color:#1e293b;margin-bottom:5px;">
                                        <span>🔬 Cơ cấu phương pháp tiếp cận</span>
                                        <span style="color:#1D2357;">MIS: ${(noisoiPct + robotPct).toFixed(1)}%</span>
                                    </div>
                                    <div style="display:flex;height:8px;border-radius:999px;overflow:hidden;background:#e2e8f0;margin-bottom:6px;">
                                        <span style="width:${noisoiPct}%;background:#0284c7;"></span>
                                        <span style="width:${robotPct}%;background:#7c3aed;"></span>
                                        <span style="width:${openPct}%;background:#d97706;"></span>
                                        <span style="width:${nsthPct}%;background:#059669;"></span>
                                    </div>
                                    <div style="display:flex;flex-wrap:wrap;gap:6px 12px;font-size:11px;color:#334155;margin-bottom:6px;">
                                        <span><b style="color:#0284c7;">●</b> Nội soi: <strong>${p1.noisoiCases || 0}</strong></span>
                                        <span><b style="color:#7c3aed;">●</b> Robot: <strong>${p1.robotCases || 0}</strong></span>
                                        <span><b style="color:#d97706;">●</b> Mổ mở: <strong>${p1.openCases || 0}</strong></span>
                                        <span><b style="color:#059669;">●</b> NSTH: <strong>${p1.nsthCases || 0}</strong></span>
                                    </div>
                                    <div style="display:flex;flex-wrap:wrap;gap:5px;padding-top:6px;border-top:1px dashed #cbd5e1;font-size:11px;color:#334155;">
                                        <span style="background:#ffffff;border:1px solid #cbd5e1;border-radius:5px;padding:2px 7px;">Yêu cầu: <strong>${p1.electiveReq || 0}</strong></span>
                                        <span style="background:#ffffff;border:1px solid #cbd5e1;border-radius:5px;padding:2px 7px;">Chương trình: <strong>${p1.electiveRoutine || 0}</strong></span>
                                        <span style="background:#ffffff;border:1px solid #cbd5e1;border-radius:5px;padding:2px 7px;">Bán khẩn: <strong>${p1.urgent || 0}</strong></span>
                                        <span style="background:#ffffff;border:1px solid #cbd5e1;border-radius:5px;padding:2px 7px;">Khẩn cấp: <strong>${p1.emergency || 0}</strong></span>
                                    </div>
                                </div>
                            </div>

                            <div class="disclaimer-box">
                                ⚠️ <em>Chỉ số số lượng ca mổ và thời gian phẫu thuật phụ thuộc vào phân công lịch mổ, cơ cấu ca khó/phức tạp và tính chất cấp cứu; dùng phục vụ tự đánh giá chuyên môn và quản lý chất lượng.</em>
                            </div>
                        </div>

                        <!-- RIGHT: FULL-WIDTH AXIS MATRIX -->
                        <div class="sub-card">
                            <div>
                                <div class="sub-card-title">
                                    <span>📊 Bảng Phân Tích Cơ Cấu 6 Trục</span>
                                    <span style="font-size:11px;font-weight:600;color:#64748b;">Khoa PTĐTT — BV Bình Dân</span>
                                </div>
                                <div class="sub-card-desc">Chi tiết số lượng &amp; Tỷ trọng từng nhóm phẫu thuật (${scope === 'assist' ? 'Vai trò Phụ mổ' : 'Vai trò Mổ chính'})</div>
                                <div class="axis-list">
                                    ${axisBlocksHtml}
                                </div>
                            </div>

                            <div>
                                <div class="matrix-total-banner">
                                    <span>TỔNG CỘNG (${scope === 'assist' ? 'PHỤ MỔ' : 'MỔ CHÍNH'})</span>
                                    <span>${p1.doctor.id === 'dept_avg' ? `${p1.total.toFixed(1)} ca` : `${p1.total} ca`} (100%)</span>
                                </div>
                                <div style="font-size: 10.5px; color: #64748b; margin-top: 8px; text-align: right;">
                                    Phân loại năng lực lâm sàng chuyên sâu Khoa Phẫu thuật Đại trực tràng (Chuẩn Cleveland Clinic DDSI / ASCRS)
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- FOOTER -->
                    <div class="export-footer">
                        <span>Hệ thống Quản trị Lâm sàng Khoa Phẫu Thuật Đại Trực Tràng — Bệnh viện Bình Dân${isTwoPage ? ` · Trang ${pageIdx + 1}/2 (${scope === 'assist' ? 'Hồ sơ Phụ mổ' : 'Hồ sơ Mổ chính'})` : ''}</span>
                        <span>Xuất bởi: <strong>${user}</strong> · Lúc ${timeStr} — ${dateStr}</span>
                    </div>
                </div>
            </div>`;
        }).join('<div class="page-break-divider"><span>✂️ TRANG 2/2 — HỒ SƠ NĂNG LỰC PHẪU THUẬT VIÊN PHỤ MỔ</span></div>');

        const fullHtml = `<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="utf-8">
    <title>Hồ Sơ Năng Lực & Cơ Cấu Phẫu Thuật 6 Trục</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&family=Noto+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
    <style>
        :root { --primary: #1D2357; --state-danger: #CB242D; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: 'Be Vietnam Pro', 'Noto Sans', -apple-system, BlinkMacSystemFont, sans-serif;
            background: #f1f5f9;
            color: #0f172a;
            padding: 0;
            margin: 0;
            width: 1140px;
            -webkit-font-smoothing: antialiased;
        }
        .capture-card {
            background: #f1f5f9;
            width: 1140px;
            margin: 0 auto;
        }
        .profile-export-page {
            background: #ffffff;
            width: 1140px;
            border: 1px solid #cbd5e1;
            overflow: hidden;
        }
        .page-break-divider {
            height: 34px;
            background: #e2e8f0;
            border-top: 2px dashed #94a3b8;
            border-bottom: 2px dashed #94a3b8;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 11px;
            font-weight: 800;
            color: #475569;
            letter-spacing: 0.06em;
        }
        .kpi-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 12px;
            margin-bottom: 18px;
        }
        .kpi-card {
            background: #ffffff;
            border: 1px solid #cbd5e1;
            border-radius: 12px;
            padding: 13px 15px;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
        }
        .kpi-card-header {
            font-size: 11.5px;
            font-weight: 800;
            color: #334155;
            text-transform: uppercase;
            margin-bottom: 4px;
        }
        .kpi-val {
            font-size: 25px;
            font-weight: 800;
            color: #1D2357;
            line-height: 1.1;
        }
        .kpi-sub {
            font-size: 11.5px;
            font-weight: 600;
            color: #334155;
            margin-top: 3px;
        }
        .kpi-tag {
            display: inline-block;
            margin-top: 6px;
            padding: 3px 8px;
            border-radius: 6px;
            font-size: 10.5px;
            font-weight: 700;
            background: #ecfeff;
            color: #1D2357;
            border: 1px solid #a5f3fc;
        }
        .main-split {
            display: grid;
            grid-template-columns: 49% 51%;
            gap: 16px;
            align-items: stretch;
        }
        .sub-card {
            background: #ffffff;
            border: 1px solid #cbd5e1;
            border-radius: 12px;
            padding: 15px 16px;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
        }
        .sub-card-title {
            font-size: 14px;
            font-weight: 800;
            color: #0f172a;
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 2px;
        }
        .sub-card-desc {
            font-size: 11.5px;
            color: #64748b;
            margin-bottom: 8px;
        }
        .legend-pill {
            display: inline-block;
            padding: 4px 12px;
            background: #ecfeff;
            border: 1px solid #a5f3fc;
            border-radius: 16px;
            font-size: 11.5px;
            font-weight: 700;
            color: #1D2357;
            margin-bottom: 6px;
        }
        .radar-box {
            display: flex;
            justify-content: center;
            align-items: center;
            margin: 2px 0;
        }
        .radar-box svg {
            width: 100%;
            max-width: 510px;
            height: auto;
        }
        .radar-breakdown-panel {
            display: flex;
            flex-direction: column;
            gap: 8px;
            margin-top: 6px;
            padding-top: 8px;
            border-top: 1px dashed #cbd5e1;
        }
        .radar-summary-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 6px;
        }
        .radar-sum-item {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 7px;
            padding: 5px 9px;
            min-width: 0;
        }
        .radar-sum-top {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 6px;
            font-size: 11px;
            font-weight: 700;
            color: #334155;
        }
        .radar-sum-name {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            min-width: 0;
        }
        .radar-sum-pct {
            font-weight: 800;
            font-size: 11.5px;
            flex-shrink: 0;
        }
        .radar-sum-val {
            font-size: 12px;
            font-weight: 800;
            color: #0f172a;
            margin-top: 1px;
        }
        .radar-method-box {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 8px 10px;
        }
        .disclaimer-box {
            background: #fffbeb;
            border: 1px solid #fde68a;
            border-radius: 8px;
            padding: 6px 10px;
            font-size: 10px;
            color: #b45309;
            line-height: 1.35;
            margin-top: 8px;
        }
        .axis-list {
            display: flex;
            flex-direction: column;
            gap: 7px;
        }
        .axis-block {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 9px;
            padding: 7px 10px;
        }
        .axis-block-top {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
        }
        .axis-title-wrap {
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .axis-icon {
            font-size: 15px;
        }
        .axis-title {
            font-size: 13px;
            font-weight: 800;
            color: #0f172a;
        }
        .axis-metrics {
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .axis-count-single {
            font-size: 14px;
            font-weight: 800;
            color: #1D2357;
        }
        .axis-count-single small {
            font-size: 11px;
            font-weight: 600;
            color: #64748b;
        }
        .axis-pct-badge {
            display: inline-block;
            padding: 1px 7px;
            border-radius: 10px;
            font-size: 11.5px;
            font-weight: 800;
            border: 1px solid #cbd5e1;
        }
        .axis-count-p1 { font-size: 12px; font-weight: 800; color: #1D2357; }
        .axis-vs { font-size: 10.5px; color: #64748b; }
        .axis-count-p2 { font-size: 12px; font-weight: 800; color: #CB242D; }
        .axis-delta-pill {
            display: inline-block;
            padding: 1px 6px;
            border-radius: 8px;
            font-size: 10.5px;
            font-weight: 800;
        }
        .axis-bar-track {
            width: 100%;
            height: 4px;
            background: #e2e8f0;
            border-radius: 999px;
            overflow: hidden;
            margin: 4px 0 5px;
        }
        .axis-bar-fill {
            height: 100%;
            border-radius: 999px;
        }
        .sub-grid {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 4px 6px;
        }
        .sub-chip {
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 5px;
            padding: 3px 7px;
            font-size: 11px;
            color: #334155;
        }
        .sub-chip.has-val {
            border-color: #cbd5e1;
            font-weight: 600;
            color: #0f172a;
        }
        .sub-chip.is-zero {
            opacity: 0.68;
        }
        .sub-chip-val {
            font-size: 12px;
            font-weight: 800;
            color: #1D2357;
            margin-left: 6px;
        }
        .sub-chip.is-zero .sub-chip-val {
            color: #64748b;
            font-weight: 600;
        }
        .matrix-total-banner {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-top: 8px;
            padding: 8px 12px;
            border-radius: 8px;
            background: #f8fafc;
            border-top: 2px solid #1D2357;
            font-size: 12.5px;
            font-weight: 800;
            color: #0f172a;
        }
        .export-footer {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-top: 14px;
            padding-top: 8px;
            border-top: 1px solid #e2e8f0;
            font-size: 10.5px;
            color: #64748b;
        }
    </style>
</head>
<body>
    <div id="capture" class="capture-card">
        ${pagesHtml}
    </div>
</body>
</html>`;

        return { fullHtml, p1Main, isTwoPage, periodLabel, now };
    },

    // ===== EXPORT DOCTOR PROFILE AS HIGH-RES 2-PAGE IMAGE (RETINA QUALITY) =====
    async exportProfileImage() {
        const btns = document.querySelectorAll('.btn-export-profile');
        btns.forEach(b => { b.disabled = true; b.innerHTML = '⏳ Đang tạo ảnh...'; });

        try {
            Toast.info('🖼️ Đang tạo hình ảnh hồ sơ bác sĩ (2 trang: Mổ chính & Phụ mổ)...');

            this._ensureCatalogAndRerender();

        const surgeries = this.getSurgeriesInRange();
            const built = this._buildProfileExportHtml(surgeries);

            if (!built || !built.p1Main) {
                Toast.error('Không tìm thấy dữ liệu hồ sơ bác sĩ.');
                btns.forEach(b => { b.disabled = false; b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg> Xuất hồ sơ bác sĩ'; });
                return;
            }

            const { fullHtml, p1Main, isTwoPage, periodLabel, now } = built;
            const pad = n => String(n).padStart(2, '0');

            // Create off-screen iframe tall enough for 2 stacked pages
            const iframe = document.createElement('iframe');
            iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1200px;height:4800px;border:none;opacity:0;pointer-events:none';
            document.body.appendChild(iframe);

            await new Promise(resolve => { iframe.onload = resolve; iframe.srcdoc = fullHtml; });
            await new Promise(r => setTimeout(r, 650));

            const captureEl = iframe.contentDocument.getElementById('capture');
            await Utils.loadScript('html2canvas');
            const EXPORT_SCALE = isTwoPage ? 2 : 2.5;
            if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                MotionPrimitives.freezeForExport(true);
            }
            let canvas;
            try {
                canvas = await html2canvas(captureEl, {
                    scale: EXPORT_SCALE,
                    useCORS: true,
                    backgroundColor: '#ffffff',
                    logging: false,
                    letterRendering: true,
                    allowTaint: false,
                    imageTimeout: 15000,
                    windowWidth: 1160,
                    windowHeight: captureEl.scrollHeight + 100
                });
            } finally {
                if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                    MotionPrimitives.freezeForExport(false);
                }
            }

            document.body.removeChild(iframe);

            // Standard Watermark across entire canvas
            this._addProfileWatermark(canvas);

            const safeName = (p1Main.doctor.name || 'HoSoBacSi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').replace(/[^a-zA-Z0-9_\-]/g, '_');
            const safePeriod = periodLabel.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').replace(/[^a-zA-Z0-9_\-]/g, '_');
            const filename = `HoSo_BS_${safeName}_${safePeriod}_${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}.png`;

            // Download via server or direct fallback
            const dataUrl = canvas.toDataURL('image/png');
            const dlHeaders = { 'Content-Type': 'application/json' };
            const dlToken = (typeof Auth !== 'undefined') ? Auth.getToken() : null;
            if (dlToken) dlHeaders['Authorization'] = 'Bearer ' + dlToken;

            try {
                const resp = await fetch('/api/download-image', {
                    method: 'POST',
                    headers: dlHeaders,
                    body: JSON.stringify({ image: dataUrl, filename: filename })
                });

                if (resp.ok) {
                    const blob = await resp.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = filename;
                    a.style.display = 'none';
                    document.body.appendChild(a);
                    a.click();
                    await new Promise(r => setTimeout(r, 500));
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    Toast.success('✅ Đã xuất hồ sơ bác sĩ (2 trang: Mổ chính & Phụ mổ) thành công!');
                    return;
                }
            } catch (e) {
                console.warn('Fallback to direct download:', e);
            }

            // Direct download fallback
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = filename;
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => document.body.removeChild(a), 500);
            Toast.success('✅ Đã xuất hồ sơ bác sĩ (2 trang: Mổ chính & Phụ mổ) thành công!');
        } catch (err) {
            console.error('Export profile image error:', err);
            Toast.error('Lỗi khi xuất ảnh hồ sơ: ' + (err.message || err));
        } finally {
            btns.forEach(b => { 
                b.disabled = false; 
                b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg> Xuất hồ sơ bác sĩ'; 
            });
        }
    },

    _addProfileWatermark(canvas) {
        try {
            if (typeof Utils !== 'undefined' && typeof Utils.applyExportWatermark === 'function') {
                Utils.applyExportWatermark(canvas);
            }
        } catch (e) {
            console.warn('Watermark error:', e);
        }
    },

    // ===== FEAT-311: XUẤT HÌNH BÁO CÁO SỐ CA TỔNG HỢP BÁC SĨ CHÍNH CỦA KHOA =====
    _buildAttendingSummaryExportData() {
        const surgeries = this.getSurgeriesInRange() || [];
        const allStats = this.computeDetailedStats() || [];
        const attendingStats = allStats.filter(d => d && d.isCore);
        const colRank = this.computeColumnRankStats(surgeries, attendingStats);
        const colRowByDocId = new Map(
            (colRank.doctorRows || []).map(r => [this.normId(r.doctor && r.doctor.id), r])
        );

        const buckets = Array.isArray(this.COLUMN_RANK_BUCKETS)
            ? [...this.COLUMN_RANK_BUCKETS]
            : ['PT-ĐB', 'PT-I', 'PT-II', 'PT-III', 'NSTH', 'Chưa xếp loại'];
        const typeKeys = ['chuongtrinh', 'yeucau', 'bankhan', 'robot'];
        const approachKeys = ['mo', 'noisoi', 'robot', 'nsth'];

        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const fmtVnDate = d => (!d || typeof d.getFullYear !== 'function' || isNaN(d.getTime()))
            ? ''
            : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

        const range = this.getDateRange();
        const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        const effectiveEnd = (this.period !== 'all' && range && range.end && range.end > todayEnd)
            ? todayEnd
            : (range ? range.end : null);
        const startFmt = fmtVnDate(range ? range.start : null);
        const endFmt = fmtVnDate(effectiveEnd);
        const dateRangeText = (startFmt && endFmt) ? `Từ ${startFmt} đến ${endFmt}` : '';

        const totalByType = { chuongtrinh: 0, yeucau: 0, bankhan: 0, robot: 0, unknown: 0 };
        const totalByApproach = { mo: 0, noisoi: 0, robot: 0, nsth: 0, unknown: 0 };
        const totalColCounts = {};
        buckets.forEach(b => { totalColCounts[b] = 0; });

        let attendingMainTotal = 0;
        let attendingAssistTotal = 0;
        let attendingActiveCount = 0;

        const rows = attendingStats.map(docStat => {
            const cases = Array.isArray(docStat.cases) ? docStat.cases : [];
            const byType = { chuongtrinh: 0, yeucau: 0, bankhan: 0, robot: 0, unknown: 0 };
            const byApproach = { mo: 0, noisoi: 0, robot: 0, nsth: 0, unknown: 0 };

            for (const c of cases) {
                const tKey = (typeof SurgeryMetrics !== 'undefined')
                    ? SurgeryMetrics.resolveSurgeryType(c)
                    : (String(c && c.surgeryType || '').trim() || 'unknown');
                if (Object.prototype.hasOwnProperty.call(byType, tKey)) byType[tKey] += 1;
                else byType.unknown += 1;

                const aKey = (typeof SurgeryMetrics !== 'undefined')
                    ? SurgeryMetrics.resolveApproach(c)
                    : (String(c && c.approachType || '').trim() || 'unknown');
                if (Object.prototype.hasOwnProperty.call(byApproach, aKey)) byApproach[aKey] += 1;
                else byApproach.unknown += 1;
            }

            const docIdNorm = this.normId(docStat.doctor && docStat.doctor.id);
            const colRow = colRowByDocId.get(docIdNorm);
            const colCounts = {};
            buckets.forEach(b => {
                const cnt = (colRow && colRow.counts && Number(colRow.counts[b])) ? Number(colRow.counts[b]) : 0;
                colCounts[b] = cnt;
                totalColCounts[b] += cnt;
            });

            const total = Number(docStat.total) || 0;
            const assistTotal = Number(docStat.assistTotal) || 0;
            attendingMainTotal += total;
            attendingAssistTotal += assistTotal;
            if (total > 0 || assistTotal > 0) attendingActiveCount += 1;

            typeKeys.forEach(t => { totalByType[t] += byType[t]; });
            totalByType.unknown += byType.unknown;
            approachKeys.forEach(a => { totalByApproach[a] += byApproach[a]; });
            totalByApproach.unknown += byApproach.unknown;

            return {
                doctor: {
                    id: docStat.doctor && docStat.doctor.id,
                    name: (docStat.doctor && docStat.doctor.name) || '—',
                    role: (docStat.doctor && docStat.doctor.role) || 'BS chính'
                },
                byType,
                byApproach,
                assistTotal,
                total,
                pct: 0,
                colLabel: (colRow && colRow.colLabel) || '—',
                colCounts,
                highPct: (colRow && Number.isFinite(colRow.highPct)) ? colRow.highPct : 0
            };
        });

        rows.forEach(r => {
            r.pct = attendingMainTotal > 0 ? Math.round((r.total / attendingMainTotal) * 1000) / 10 : 0;
        });

        const misTotal = totalByApproach.noisoi + totalByApproach.robot;
        const misPct = attendingMainTotal > 0 ? Math.round((misTotal / attendingMainTotal) * 1000) / 10 : 0;
        const colHighTotal = (totalColCounts['PT-ĐB'] || 0) + (totalColCounts['PT-I'] || 0);
        const colHighPct = attendingMainTotal > 0 ? Math.round((colHighTotal / attendingMainTotal) * 1000) / 10 : 0;
        const deptMainTotal = surgeries.length;
        const nonAttendingMainTotal = Math.max(0, deptMainTotal - attendingMainTotal);
        const futureCount = typeof this.getScheduledFutureCount === 'function' ? this.getScheduledFutureCount() : 0;

        const session = (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') ? Auth.getSession() : null;
        const exporterName = (session && (session.name || session.username)) || 'Ban Chủ nhiệm Khoa';

        return {
            period: this.period,
            periodLabel: this.getPeriodLabel(),
            dateRangeText,
            startFmt,
            endFmt,
            exportDateFmt: fmtVnDate(now),
            exportTimeStr: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
            exporterName,
            buckets,
            rows,
            totals: {
                attendingCount: rows.length,
                attendingActiveCount,
                attendingMainTotal,
                attendingAssistTotal,
                deptMainTotal,
                nonAttendingMainTotal,
                futureCount,
                byType: totalByType,
                byApproach: totalByApproach,
                misTotal,
                misPct,
                colCounts: totalColCounts,
                colHighTotal,
                colHighPct
            }
        };
    },

    _buildAttendingSummaryExportHtml(data, opts = {}) {
        const d = data || this._buildAttendingSummaryExportData();
        const t = d.totals || {};
        const esc = s => (typeof Utils !== 'undefined' && typeof Utils.escapeHtml === 'function')
            ? Utils.escapeHtml(String(s ?? ''))
            : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

        const rawOrigin = (opts && opts.origin !== undefined)
            ? String(opts.origin || '')
            : ((typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null')
                ? window.location.origin
                : '');
        const baseHref = rawOrigin ? rawOrigin.replace(/\/+$/, '') + '/' : '';
        const fontsCssHref = `${baseHref}css/fonts.css`;
        const logoSrc = `${baseHref}img/logo-khoa.jpg`;

        const fmtCell = (val, bold = false) => {
            const num = Number(val) || 0;
            if (num === 0) return '<span style="color:#94a3b8;font-weight:400;">0</span>';
            return bold ? `<strong style="color:#1D2357;">${num}</strong>` : `${num}`;
        };

        const table1RowsHtml = (d.rows || []).map((row, idx) => `
            <tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
                <td class="c-stt">${idx + 1}</td>
                <td class="c-doc">
                    <div class="doc-name">${esc(row.doctor.name)}</div>
                    <div class="doc-role">${esc(row.doctor.role)}</div>
                </td>
                <td class="c-num">${fmtCell(row.byType.chuongtrinh)}</td>
                <td class="c-num">${fmtCell(row.byType.yeucau)}</td>
                <td class="c-num">${fmtCell(row.byType.bankhan)}</td>
                <td class="c-num">${fmtCell(row.byType.robot)}</td>
                <td class="c-num app-col">${fmtCell(row.byApproach.mo)}</td>
                <td class="c-num app-col">${fmtCell(row.byApproach.noisoi)}</td>
                <td class="c-num app-col">${fmtCell(row.byApproach.robot)}</td>
                <td class="c-num app-col">${fmtCell(row.byApproach.nsth)}</td>
                <td class="c-num" style="color:${row.assistTotal > 0 ? '#333C83' : '#94a3b8'};font-weight:${row.assistTotal > 0 ? '600' : '400'};">${row.assistTotal}</td>
                <td class="c-total">${row.total}</td>
                <td class="c-pct">${row.pct.toFixed(1)}%</td>
            </tr>`).join('');

        const table2RowsHtml = (d.rows || []).map((row, idx) => `
            <tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
                <td class="c-stt">${idx + 1}</td>
                <td class="c-doc-compact">
                    <span class="doc-name-inline">${esc(row.doctor.name)}</span>
                </td>
                <td class="c-colcode">${esc(row.colLabel)}</td>
                <td class="c-total">${row.total}</td>
                ${(d.buckets || []).map(b => `<td class="c-num">${fmtCell(row.colCounts[b])}</td>`).join('')}
                <td class="c-pct" style="font-weight:700;color:${row.highPct > 0 ? '#1D2357' : '#94a3b8'};">${row.highPct.toFixed(1)}%</td>
            </tr>`).join('');

        const reconcileParts = [];
        reconcileParts.push(
            `Tổng nhóm <strong>${t.attendingCount} BS chính cơ hữu</strong> (gồm ${t.attendingActiveCount}/${t.attendingCount} BS có ca): <strong>${t.attendingMainTotal}</strong> ca mổ chính`
        );
        if (t.nonAttendingMainTotal > 0) {
            reconcileParts.push(
                `Toàn Khoa trong kỳ: <strong>${t.deptMainTotal}</strong> ca (gồm thêm <strong>${t.nonAttendingMainTotal}</strong> ca do BS học viên / BS ngoài khoa mổ chính)`
            );
        } else {
            reconcileParts.push(`Khớp 100% tổng toàn Khoa trong kỳ (<strong>${t.deptMainTotal}</strong> ca)`);
        }
        if ((t.byApproach && t.byApproach.unknown > 0) || (t.byType && t.byType.unknown > 0)) {
            reconcileParts.push(`Chưa phân loại: đường mổ ${t.byApproach.unknown || 0} · loại PT ${t.byType.unknown || 0}`);
        }
        if (t.futureCount > 0) {
            reconcileParts.push(`Không tính <strong>${t.futureCount}</strong> ca dự kiến sau ngày ${esc(d.exportDateFmt)}`);
        }
        const emptyNoticeHtml = t.attendingMainTotal === 0
            ? `<div style="margin-top:8px;padding:8px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;font-size:12px;font-weight:600;color:#9b6200;">Chưa có ca phẫu thuật hoàn thành trong khung thời gian đã chọn (vẫn hiển thị đủ ${t.attendingCount} BS chính cơ hữu Khoa).</div>`
            : '';

        return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
${baseHref ? `<base href="${esc(baseHref)}">` : ''}
<link rel="stylesheet" href="${esc(fontsCssHref)}">
<style>
    * { box-sizing: border-box; margin: 0; padding: 0; letter-spacing: normal; }
    body {
        font-family: 'Be Vietnam Pro', 'Noto Sans', -apple-system, BlinkMacSystemFont, sans-serif;
        background: #ffffff;
        color: #0f172a;
        -webkit-font-smoothing: antialiased;
    }
    #capture {
        width: 1160px;
        background: #ffffff;
        color: #0f172a;
        overflow: hidden;
    }
    .exp-banner {
        background: linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%);
        padding: 18px 28px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
    }
    .exp-brand {
        display: flex;
        align-items: center;
        gap: 14px;
        flex: 0 0 auto;
    }
    .exp-logo-frame {
        width: 58px;
        height: 58px;
        background: #ffffff;
        border-radius: 10px;
        padding: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
    }
    .exp-logo-frame img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        display: block;
    }
    .exp-org-title {
        font-size: 18px;
        font-weight: 700;
        color: #ffffff;
        line-height: 1.25;
        letter-spacing: normal;
        white-space: nowrap;
    }
    .exp-org-sub {
        font-size: 12.5px;
        font-weight: 500;
        color: #cbd5e1;
        margin-top: 3px;
    }
    .exp-report-right {
        text-align: right;
        min-width: 0;
    }
    .exp-report-title {
        font-size: 18px;
        font-weight: 700;
        color: #ffffff;
        line-height: 1.25;
        letter-spacing: normal;
    }
    .exp-report-sub {
        font-size: 12.5px;
        font-weight: 600;
        color: #e2e8f0;
        margin-top: 4px;
    }
    .exp-meta-bar {
        padding: 10px 28px;
        background: #eff6ff;
        border-bottom: 2px solid #dbeafe;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        font-size: 12.5px;
        color: #1e293b;
    }
    .exp-meta-badge {
        display: inline-block;
        padding: 2px 9px;
        border-radius: 999px;
        background: #1D2357;
        color: #ffffff;
        font-size: 11px;
        font-weight: 600;
        margin-left: 8px;
    }
    .exp-body {
        padding: 14px 24px 12px;
    }
    .kpi-row {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 10px;
        margin-bottom: 14px;
    }
    .kpi-box {
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-top: 3px solid #1D2357;
        border-radius: 8px;
        padding: 9px 11px;
    }
    .kpi-box.is-mis { border-top-color: #34A357; }
    .kpi-box.is-robot { border-top-color: #333C83; }
    .kpi-box.is-rank { border-top-color: #1878B4; }
    .kpi-box.is-assist { border-top-color: #7C4CD5; }
    .kpi-lbl {
        font-size: 11px;
        font-weight: 600;
        color: #475569;
        margin-bottom: 3px;
    }
    .kpi-num {
        font-size: 20px;
        font-weight: 700;
        color: #1D2357;
        line-height: 1.15;
    }
    .kpi-sub {
        font-size: 11px;
        color: #64748b;
        margin-top: 3px;
        line-height: 1.25;
    }
    .section-card {
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        overflow: hidden;
        background: #ffffff;
        margin-bottom: 12px;
    }
    .section-hdr {
        background: #f1f5f9;
        border-bottom: 1px solid #cbd5e1;
        padding: 8px 14px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
    }
    .section-title {
        font-size: 12.5px;
        font-weight: 700;
        color: #1D2357;
        letter-spacing: normal;
    }
    .section-legend {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
    }
    .pill-app {
        display: inline-block;
        padding: 2px 7px;
        border-radius: 5px;
        font-size: 10.5px;
        font-weight: 700;
    }
    table.rep-tbl {
        width: 100%;
        border-collapse: collapse;
        table-layout: fixed;
    }
    table.rep-tbl th,
    table.rep-tbl td {
        border: 1px solid #e2e8f0;
        padding: 5.5px 6px;
        font-size: 11.5px;
        vertical-align: middle;
    }
    table.rep-tbl thead th {
        background: #1D2357;
        color: #ffffff;
        font-weight: 700;
        text-align: center;
        font-size: 11px;
        letter-spacing: normal;
    }
    table.rep-tbl thead th.th-group-type {
        background: #1878B4;
        color: #ffffff;
    }
    table.rep-tbl thead th.th-group-app {
        background: #333C83;
        color: #ffffff;
    }
    table.rep-tbl thead th.th-sub {
        background: #f8fafc;
        color: #0f172a;
        font-size: 11px;
        border-bottom: 2px solid #cbd5e1;
    }
    table.rep-tbl thead th.th-mo { border-top: 3px solid #A90042; color: #A90042; }
    table.rep-tbl thead th.th-noisoi { border-top: 3px solid #34A357; color: #111542; background: #f0fdf4; }
    table.rep-tbl thead th.th-robot { border-top: 3px solid #333C83; color: #333C83; }
    table.rep-tbl thead th.th-nsth { border-top: 3px solid #7C4CD5; color: #5b21b6; }
    table.rep-tbl thead th.th-ct { color: #1878B4; }
    table.rep-tbl thead th.th-yc { color: #9B6200; }
    table.rep-tbl thead th.th-bk { color: #AC011A; }
    table.rep-tbl thead th.th-trob { color: #333C83; }
    .c-stt { width: 38px; text-align: center; color: #64748b; font-weight: 600; }
    .c-doc { width: 235px; text-align: left; }
    .c-doc-compact { width: 225px; text-align: left; }
    .doc-name { font-size: 12px; font-weight: 700; color: #0f172a; line-height: 1.25; }
    .doc-name-inline { font-size: 11.5px; font-weight: 700; color: #0f172a; }
    .doc-role { font-size: 10.5px; color: #64748b; line-height: 1.2; margin-top: 1px; }
    .c-colcode { width: 135px; text-align: left; font-size: 11px; font-weight: 600; color: #334155; }
    .c-num { text-align: center; font-variant-numeric: tabular-nums; color: #1e293b; }
    .c-num.app-col { background: rgba(241, 245, 249, 0.35); }
    .c-total { width: 68px; text-align: center; font-weight: 700; color: #1D2357; background: #eff6ff; font-variant-numeric: tabular-nums; }
    .c-pct { width: 68px; text-align: center; font-variant-numeric: tabular-nums; color: #334155; font-weight: 600; }
    table.rep-tbl tfoot td {
        background: #dbeafe;
        color: #1D2357;
        font-weight: 700;
        border-top: 2px solid #1D2357;
        padding: 7px 6px;
        font-size: 11.5px;
    }
    table.rep-tbl tfoot td.c-total {
        background: #1D2357;
        color: #ffffff;
        font-size: 12.5px;
    }
    .reconcile-note {
        padding: 7px 12px;
        background: #f8fafc;
        border-top: 1px solid #e2e8f0;
        font-size: 11px;
        color: #334155;
        line-height: 1.4;
    }
    .exp-footer {
        padding: 10px 28px;
        background: #f8fafc;
        border-top: 2px solid #cbd5e1;
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 11px;
        color: #475569;
    }
</style>
</head>
<body>
<div id="capture">
    <div class="exp-banner">
        <div class="exp-brand">
            <div class="exp-logo-frame">
                <img src="${esc(logoSrc)}" alt="Logo Khoa Phẫu thuật Đại trực tràng">
            </div>
            <div>
                <div class="exp-org-title" data-export-dept-title>KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div>
                <div class="exp-org-sub">Bệnh viện Bình Dân · TP. Hồ Chí Minh</div>
            </div>
        </div>
        <div class="exp-report-right">
            <div class="exp-report-title">BÁO CÁO TỔNG HỢP SỐ CA PHẪU THUẬT</div>
            <div class="exp-report-sub">Nhóm Bác sĩ chính cơ hữu Khoa (${t.attendingCount} BS) · ${esc(d.periodLabel)}</div>
        </div>
    </div>

    <div class="exp-meta-bar">
        <div>
            <strong>Khung thời gian:</strong> <span style="color:#1D2357;font-weight:700;">${esc(d.periodLabel)}</span>
            ${d.dateRangeText ? ` · <span>${esc(d.dateRangeText)}</span>` : ''}
            <span class="exp-meta-badge">Đủ ${t.attendingCount} BS chính cơ hữu Khoa</span>
        </div>
        <div>
            <strong>Mổ chính nhóm BS chính:</strong> <span style="color:#1D2357;font-weight:700;">${t.attendingMainTotal} ca</span>
            · <strong>Toàn Khoa:</strong> ${t.deptMainTotal} ca
        </div>
    </div>

    <div class="exp-body">
        <div class="kpi-row">
            <div class="kpi-box">
                <div class="kpi-lbl">Tổng MC nhóm BS chính</div>
                <div class="kpi-num">${t.attendingMainTotal}</div>
                <div class="kpi-sub">CT: ${t.byType.chuongtrinh} · YC: ${t.byType.yeucau} · BK: ${t.byType.bankhan}</div>
            </div>
            <div class="kpi-box is-mis">
                <div class="kpi-lbl">Xâm lấn tối thiểu (MIS)</div>
                <div class="kpi-num" style="color:#15803d;">${t.misPct.toFixed(1)}%</div>
                <div class="kpi-sub">Nội soi: ${t.byApproach.noisoi} · Robot: ${t.byApproach.robot}</div>
            </div>
            <div class="kpi-box is-robot">
                <div class="kpi-lbl">Phẫu thuật Robot</div>
                <div class="kpi-num" style="color:#333C83;">${t.byApproach.robot}</div>
                <div class="kpi-sub">Mở: ${t.byApproach.mo} · NSTH: ${t.byApproach.nsth}</div>
            </div>
            <div class="kpi-box is-rank">
                <div class="kpi-lbl">Hạng cao PT-ĐB + PT-I</div>
                <div class="kpi-num" style="color:#1878B4;">${t.colHighPct.toFixed(1)}%</div>
                <div class="kpi-sub">${t.colHighTotal} ca (ĐB: ${t.colCounts['PT-ĐB'] || 0} · I: ${t.colCounts['PT-I'] || 0})</div>
            </div>
            <div class="kpi-box is-assist">
                <div class="kpi-lbl">Tổng lượt Phụ mổ</div>
                <div class="kpi-num" style="color:#7C4CD5;">${t.attendingAssistTotal}</div>
                <div class="kpi-sub">${t.attendingActiveCount} / ${t.attendingCount} BS có hoạt động PT</div>
            </div>
        </div>

        <div class="section-card">
            <div class="section-hdr">
                <div class="section-title">BẢNG 1 · TỔNG HỢP SỐ CA THEO BÁC SĨ CHÍNH CƠ HỮU KHOA (${t.attendingCount} BS)</div>
                <div class="section-legend">
                    <span class="pill-app" style="background:#A90042;color:#ffffff;">Mổ mở: ${t.byApproach.mo}</span>
                    <span class="pill-app" style="background:#34A357;color:#111542;">Nội soi: ${t.byApproach.noisoi}</span>
                    <span class="pill-app" style="background:#333C83;color:#ffffff;">Robot: ${t.byApproach.robot}</span>
                    <span class="pill-app" style="background:#7C4CD5;color:#ffffff;">NSTH: ${t.byApproach.nsth}</span>
                </div>
            </div>
            <table class="rep-tbl">
                <thead>
                    <tr>
                        <th rowspan="2" class="c-stt">STT</th>
                        <th rowspan="2" class="c-doc" style="text-align:left;padding-left:10px;">Bác sĩ phẫu thuật</th>
                        <th colspan="4" class="th-group-type">LOẠI PHẪU THUẬT</th>
                        <th colspan="4" class="th-group-app">ĐƯỜNG PHẪU THUẬT (4 NHÓM)</th>
                        <th rowspan="2" style="width:60px;">Mổ phụ</th>
                        <th rowspan="2" style="width:68px;">Tổng MC</th>
                        <th rowspan="2" style="width:68px;">Tỷ lệ %</th>
                    </tr>
                    <tr>
                        <th class="th-sub th-ct" style="width:48px;">CT</th>
                        <th class="th-sub th-yc" style="width:48px;">YC</th>
                        <th class="th-sub th-bk" style="width:48px;">BK</th>
                        <th class="th-sub th-trob" style="width:52px;">Robot</th>
                        <th class="th-sub th-mo" style="width:50px;">Mở</th>
                        <th class="th-sub th-noisoi" style="width:58px;">Nội soi</th>
                        <th class="th-sub th-robot" style="width:52px;">Robot</th>
                        <th class="th-sub th-nsth" style="width:52px;">NSTH</th>
                    </tr>
                </thead>
                <tbody>
                    ${table1RowsHtml}
                </tbody>
                <tfoot>
                    <tr>
                        <td colspan="2" style="text-align:left;padding-left:10px;">TỔNG NHÓM BS CHÍNH KHOA (${t.attendingCount} BS)</td>
                        <td class="c-num">${t.byType.chuongtrinh}</td>
                        <td class="c-num">${t.byType.yeucau}</td>
                        <td class="c-num">${t.byType.bankhan}</td>
                        <td class="c-num">${t.byType.robot}</td>
                        <td class="c-num">${t.byApproach.mo}</td>
                        <td class="c-num">${t.byApproach.noisoi}</td>
                        <td class="c-num">${t.byApproach.robot}</td>
                        <td class="c-num">${t.byApproach.nsth}</td>
                        <td class="c-num">${t.attendingAssistTotal}</td>
                        <td class="c-total">${t.attendingMainTotal}</td>
                        <td class="c-pct">${t.attendingMainTotal > 0 ? '100.0%' : '0.0%'}</td>
                    </tr>
                </tfoot>
            </table>
            <div class="reconcile-note">
                ${reconcileParts.join(' · ')}
                ${emptyNoticeHtml}
            </div>
        </div>

        <div class="section-card" style="margin-bottom:0;">
            <div class="section-hdr">
                <div class="section-title">BẢNG 2 · MA TRẬN PHÂN HẠNG CỘT PHẪU THUẬT (${t.attendingCount} BÁC SĨ CHÍNH)</div>
                <span style="font-size:11px;color:#475569;font-weight:600;">Chuẩn Danh mục DVKT BVBD · Hạng ĐB + PT-I đạt ${t.colHighPct.toFixed(1)}%</span>
            </div>
            <table class="rep-tbl">
                <thead>
                    <tr>
                        <th class="c-stt">STT</th>
                        <th class="c-doc-compact" style="text-align:left;padding-left:10px;">Bác sĩ mổ chính</th>
                        <th class="c-colcode" style="text-align:left;padding-left:8px;">Cột BS</th>
                        <th style="width:68px;">Tổng MC</th>
                        <th style="width:66px;">PT-ĐB</th>
                        <th style="width:60px;">PT-I</th>
                        <th style="width:64px;">PT-II</th>
                        <th style="width:66px;">PT-III</th>
                        <th style="width:62px;">NSTH</th>
                        <th style="width:74px;">Chưa XL</th>
                        <th style="width:74px;">% ĐB+I</th>
                    </tr>
                </thead>
                <tbody>
                    ${table2RowsHtml}
                </tbody>
                <tfoot>
                    <tr>
                        <td colspan="3" style="text-align:left;padding-left:10px;">TỔNG NHÓM BS CHÍNH KHOA (${t.attendingCount} BS)</td>
                        <td class="c-total">${t.attendingMainTotal}</td>
                        ${(d.buckets || []).map(b => `<td class="c-num">${t.colCounts[b] || 0}</td>`).join('')}
                        <td class="c-pct">${t.colHighPct.toFixed(1)}%</td>
                    </tr>
                </tfoot>
            </table>
        </div>
    </div>

    <div class="exp-footer">
        <span>Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân · Báo cáo tổng hợp (Zero-PHI)</span>
        <span>Người xuất: <strong>${esc(d.exporterName)}</strong> · Xuất lúc ${esc(d.exportTimeStr)} ngày ${esc(d.exportDateFmt)}</span>
    </div>
</div>
</body>
</html>`;
    },

    async exportAttendingSummaryImage() {
        const session = (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') ? Auth.getSession() : null;
        if (!session || !session.isAdmin) {
            if (typeof Toast !== 'undefined') Toast.error('Chức năng xuất hình báo cáo BS chính chỉ dành cho Admin / BCN.');
            return;
        }

        const btn = document.getElementById('sstats-export-attending-btn');
        const origHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '⏳ Đang xuất hình...';
        }

        let iframe = null;
        try {
            if (typeof Toast !== 'undefined') {
                Toast.info('🖼️ Đang tạo hình ảnh báo cáo số ca tổng hợp Bác sĩ chính (2K PNG)...');
            }

            if (typeof SurgeryPage !== 'undefined' && typeof SurgeryPage._ensureProcedureCatalog === 'function' && !SurgeryPage._procedureCatalogCache) {
                try {
                    await SurgeryPage._ensureProcedureCatalog();
                } catch (_) {}
            }

            const data = this._buildAttendingSummaryExportData();
            const fullHtml = this._buildAttendingSummaryExportHtml(data);

            iframe = document.createElement('iframe');
            iframe.setAttribute('data-sstats-export-iframe', 'attending-summary');
            iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1200px;height:3200px;border:none;opacity:0;pointer-events:none';
            document.body.appendChild(iframe);

            await new Promise((resolve) => {
                let done = false;
                const finish = () => {
                    if (!done) {
                        done = true;
                        resolve();
                    }
                };
                iframe.onload = finish;
                iframe.srcdoc = fullHtml;
                setTimeout(finish, 1500);
            });

            const doc = iframe.contentDocument;
            if (!doc) throw new Error('Không khởi tạo được khung dựng báo cáo.');

            if (doc.fonts && doc.fonts.ready) {
                await Promise.race([
                    doc.fonts.ready.catch(() => {}),
                    new Promise(r => setTimeout(r, 2000))
                ]);
            }

            const imgs = Array.from(doc.querySelectorAll('img'));
            if (imgs.length > 0) {
                await Promise.race([
                    Promise.all(imgs.map(img => img.complete
                        ? Promise.resolve()
                        : new Promise(res => {
                            img.addEventListener('load', res, { once: true });
                            img.addEventListener('error', res, { once: true });
                        }))),
                    new Promise(r => setTimeout(r, 3000))
                ]);
            }
            await new Promise(r => setTimeout(r, 120));

            const captureEl = doc.getElementById('capture');
            if (!captureEl) throw new Error('Không tìm thấy vùng chụp báo cáo.');

            await Utils.loadScript('html2canvas');
            if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                MotionPrimitives.freezeForExport(true);
            }
            let canvas;
            try {
                canvas = await html2canvas(captureEl, {
                    scale: 2,
                    useCORS: true,
                    backgroundColor: '#ffffff',
                    logging: false,
                    allowTaint: false,
                    imageTimeout: 15000,
                    windowWidth: 1160,
                    windowHeight: captureEl.scrollHeight + 80
                });
            } finally {
                if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                    MotionPrimitives.freezeForExport(false);
                }
            }

            this._addProfileWatermark(canvas);

            const now = new Date();
            const pad = n => String(n).padStart(2, '0');
            const safePeriod = String(data.periodLabel || 'TongHop')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[đĐ]/g, 'd')
                .replace(/[^a-zA-Z0-9_\-]+/g, '_')
                .replace(/^_+|_+$/g, '');
            const filename = `BaoCao_BS_Chinh_PTDTT_${safePeriod || 'TongHop'}_${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}.png`;

            const dataUrl = canvas.toDataURL('image/png');
            const dlHeaders = { 'Content-Type': 'application/json' };
            const dlToken = (typeof Auth !== 'undefined' && typeof Auth.getToken === 'function') ? Auth.getToken() : null;
            if (dlToken) dlHeaders['Authorization'] = 'Bearer ' + dlToken;

            let downloaded = false;
            try {
                const resp = await fetch('/api/download-image', {
                    method: 'POST',
                    headers: dlHeaders,
                    body: JSON.stringify({ image: dataUrl, filename })
                });
                if (resp.ok) {
                    const blob = await resp.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = filename;
                    a.style.display = 'none';
                    document.body.appendChild(a);
                    a.click();
                    await new Promise(r => setTimeout(r, 300));
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    downloaded = true;
                }
            } catch (dlErr) {
                console.warn('Fallback to direct PNG download:', dlErr);
            }

            if (!downloaded) {
                const a = document.createElement('a');
                a.href = dataUrl;
                a.download = filename;
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                setTimeout(() => {
                    if (a.parentNode) a.parentNode.removeChild(a);
                }, 300);
            }

            if (typeof Toast !== 'undefined') {
                Toast.success(`✅ Đã xuất hình báo cáo BS chính (${canvas.width}×${canvas.height}px)!`);
            }
        } catch (err) {
            console.error('Export attending summary image error:', err);
            if (typeof Toast !== 'undefined') {
                Toast.error('Lỗi khi xuất hình báo cáo BS chính: ' + (err && err.message ? err.message : err));
            }
        } finally {
            if (iframe && iframe.parentNode) {
                iframe.parentNode.removeChild(iframe);
            }
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }
        }
    },

    // ===== FEAT-239: MOBILE HELPERS & BOTTOM SHEETS =====
    toggleMobileCompare() {
        const show = this.compareDoctorId !== 'none' || this._mobileCompareOpen;
        if (show) {
            this._mobileCompareOpen = false;
            if (this.compareDoctorId !== 'none') {
                this.compareDoctorId = 'none';
            }
        } else {
            this._mobileCompareOpen = true;
        }
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    openMobileToolsSheet() {
        const s = Auth.getSession();
        const isAdmin = s && s.isAdmin;
        const canExportProfile = this.activeTab === 'radar';
        const missCnt = isAdmin ? this._getMissingGenderSurgeries().length : 0;
        Modal.open('Tiện ích Thống kê PT', `
            <div class="sstats-sheet-actions">
                ${missCnt > 0 ? `
                <button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.openGenderBackfillModal()">
                    <span>👤 Bổ sung giới tính</span><span>Còn ${missCnt} ca</span>
                </button>` : ''}
                <button type="button" class="sstats-sheet-btn ${this.activeTab === 'radar' ? 'is-active' : ''}" onclick="Modal.close();SurgeryStatsPage.setActiveTab('radar')">
                    <span>${this._ico('target', 15)} Hồ sơ &amp; Radar 6 trục</span><span>${this.activeTab === 'radar' ? 'Đang xem' : 'Chuyển'}</span>
                </button>
                <button type="button" class="sstats-sheet-btn ${this.activeTab === 'summary' ? 'is-active' : ''}" onclick="Modal.close();SurgeryStatsPage.setActiveTab('summary')">
                    <span>${this._ico('clipboard', 15)} Bảng tổng hợp toàn khoa</span><span>${this.activeTab === 'summary' ? 'Đang xem' : 'Chuyển'}</span>
                </button>
                <button type="button" class="sstats-sheet-btn ${this.activeTab === 'disease_model' ? 'is-active' : ''}" onclick="Modal.close();SurgeryStatsPage.setActiveTab('disease_model')">
                    <span>${this._ico('activity', 15)} Mô hình bệnh tật</span><span>${this.activeTab === 'disease_model' ? 'Đang xem' : 'Chuyển'}</span>
                </button>
                ${canExportProfile ? `
                <button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportProfileImage()">
                    <span>${this._ico('camera', 15)} Xuất hồ sơ bác sĩ (2K PNG)</span><span>Tải về</span>
                </button>` : ''}
                ${this.activeTab === 'disease_model' ? `
                <button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportDiseaseModelExcel()">
                    <span>${this._ico('download', 15)} Xuất Excel Mô hình bệnh tật</span><span>Tải về</span>
                </button>
                <button type="button" class="sstats-sheet-btn" onclick="Modal.close();setTimeout(() => window.print(), 180)">
                    <span>${this._ico('printer', 15)} In / Xuất PDF Mô hình bệnh tật</span><span>In</span>
                </button>` : ''}
                ${isAdmin ? `
                <button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportAttendingSummaryImage()">
                    <span>${this._ico('camera', 15)} Xuất hình báo cáo BS chính (2K PNG)</span><span>Tải về</span>
                </button>
                <button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportExcel()">
                    <span>${this._ico('download', 15)} Xuất sổ tổng hợp ca mổ (Excel)</span><span>Tải về</span>
                </button>` : ''}
            </div>
        `);
    },

    _renderMobileRankingCards(displayedStats, types, grandByType, allStats, totalAll) {
        return `
        <div class="sstats-mobile-ranking-list">
            ${displayedStats.map((docStat, idx) => {
                const extBadge = docStat.doctor.isExternal ? '<span class="sstats-rk-ext">Ngoài khoa</span>' : '';
                return `
                <div class="sstats-ranking-card" role="button" tabindex="0" data-sstats-doc="${docStat.doctor.id}" onclick="SurgeryStatsPage.openMobileDoctorDetailSheet('${docStat.doctor.id}')">
                    <div class="sstats-rk-hdr">
                        <span class="sstats-rk-rank">#${idx + 1}</span>
                        ${Utils.renderAvatar ? Utils.renderAvatar(docStat.doctor, 'sm', { extraClass: 'sstats-doc-avatar' }) : ''}
                        <div class="sstats-rk-info">
                            <div class="sstats-rk-name">${docStat.doctor.name} ${extBadge}</div>
                            <div class="sstats-rk-role">${docStat.doctor.role || ''}</div>
                        </div>
                        <div class="sstats-rk-nums">
                            <span class="sstats-rk-main">${docStat.total} MC</span>
                            ${docStat.assistTotal > 0 ? `<span class="sstats-rk-assist">+${docStat.assistTotal} phụ</span>` : ''}
                        </div>
                    </div>
                    <div class="sstats-rk-chips">
                        ${types.map(t => {
                            const cnt = docStat.byType[t] || 0;
                            if (cnt === 0) return '';
                            const st = SURGERY_TYPES[t];
                            const bg = t === 'yeucau' ? st.color : `${st.color}1F`;
                            const fg = t === 'yeucau' ? st.onColor : st.color;
                            return `<span class="sstats-rk-chip" style="background:${bg};color:${fg}">${st.label}: ${cnt}</span>`;
                        }).join('')}
                    </div>
                </div>`;
            }).join('')}
            <div class="sstats-ranking-total-card">
                <div class="sstats-rk-tot-hdr">
                    <span>TỔNG CỘNG TOÀN KHOA</span>
                    <strong>${totalAll} ca MC · ${allStats.reduce((s, d) => s + d.assistTotal, 0)} ca phụ</strong>
                </div>
                <div class="sstats-rk-chips">
                    ${types.map(t => `<span class="sstats-rk-chip">${SURGERY_TYPES[t].label}: <strong>${grandByType[t]}</strong></span>`).join('')}
                </div>
            </div>
        </div>`;
    },

    openMobileDoctorDetailSheet(docId) {
        const allStats = this.computeDetailedStats();
        const docStat = allStats.find(d => this.normId(d.doctor.id) === this.normId(docId));
        if (!docStat) return;
        Modal.open(`${docStat.doctor.name} (${docStat.total} MC)`, `
            <div class="sstats-mobile-doc-sheet">
                ${this._renderDoctorDetail(docStat)}
            </div>
        `);
    },

    _renderMobileLogbookCards(displayCases, allDocs) {
        return `
        <div class="sstats-mobile-logbook-cards">
            ${displayCases.map((s, idx) => {
                const axis = this.classifySurgery(s);
                const axisInfo = (axis === 'unclassified') ? this.UNCLASSIFIED_AXIS : this.CLINICAL_AXES[axis];
                const resolvedType = SurgeryMetrics.resolveSurgeryType(s);
                const typeInfo = SURGERY_TYPES[resolvedType] || (resolvedType === 'robot' ? { label: 'Robot', color: 'var(--surgery-robot, #333C83)' } : SURGERY_TYPES.chuongtrinh);
                const resolvedApproach = SurgeryMetrics.resolveApproach(s);
                const approachMap = { mo: 'Mổ mở', noisoi: 'Nội soi', nsth: 'NSTH', robot: 'Robot', unknown: 'Chưa rõ' };
                const doc = allDocs.find(d => this.normId(d.id) === this.normId(s.mainSurgeon));
                const docName = doc ? doc.name : (s.mainSurgeon ? `BS #${s.mainSurgeon}` : '—');
                const dateStr = Utils.formatDate(s.date);
                const durStr = s.duration ? `${s.duration}p` : '—';
                return `
                <div class="sstats-case-card" role="button" tabindex="0" onclick="SurgeryPage.viewDetail(${s.id})">
                    <div class="sstats-cc-top">
                        <span class="sstats-cc-idx">#${idx + 1} · ${dateStr}</span>
                        <span class="surgery-type-badge" style="background:${typeInfo.color};color:${typeInfo.onColor || '#fff'}">${typeInfo.label}</span>
                    </div>
                    <div class="sstats-cc-patient">${s.patientName ? Utils.escapeHtml(Utils.normalizePatientName(s.patientName)) : (s.id ? 'BN #' + s.id : '—')} <span class="sstats-cc-byear">${s.birthYear ? `(${s.birthYear})` : ''}</span></div>
                    <div class="sstats-cc-diag">${s.diagnosis || '—'}</div>
                    <div class="sstats-cc-method">${s.method || '—'}</div>
                    <div class="sstats-cc-chips">
                        <span class="sstats-radar-tag" style="background:${axisInfo.color}18;color:${axisInfo.color};border:1px solid ${axisInfo.color}40">${axisInfo.icon} ${axisInfo.label}</span>
                        <span class="approach-tag approach-${resolvedApproach}">${approachMap[resolvedApproach] || resolvedApproach}</span>
                    </div>
                    <div class="sstats-cc-meta">
                        <span>🔪 ${docName}</span>
                        <span>⏱️ ${durStr}</span>
                    </div>
                </div>`;
            }).join('')}
        </div>`;
    },

    _renderSubAxisOptionsHtml(axis, currentSubAxis) {
        if (!axis || axis === 'all' || !this.SUB_AXIS_MAP[axis]) return '';
        return `
            <div class="sstats-mfilter-field">
                <label class="sstats-mfilter-label" for="sstats-mfilter-subaxis">Phân nhóm con</label>
                <select id="sstats-mfilter-subaxis" class="form-control sstats-mfilter-select">
                    <option value="all">Tất cả phân nhóm con</option>
                    ${Object.entries(this.SUB_AXIS_MAP[axis]).map(([subKey, subName]) => `
                        <option value="${subKey}" ${currentSubAxis === subKey ? 'selected' : ''}>${subName}</option>
                    `).join('')}
                </select>
            </div>
        `;
    },

    _onMobileLogbookAxisChange(axis) {
        const wrap = document.getElementById('sstats-mfilter-subaxis-wrap');
        if (!wrap) return;
        wrap.innerHTML = this._renderSubAxisOptionsHtml(axis, 'all');
    },

    openMobileLogbookFilterSheet(unclassifiedCount = 0) {
        Modal.open('Bộ lọc Nhật ký Phẫu thuật', `
            <div class="sstats-mfilter-form">
                <div class="sstats-mfilter-field">
                    <label class="sstats-mfilter-label" for="sstats-mfilter-axis">Nhóm Radar 6 trục</label>
                    <select id="sstats-mfilter-axis" class="form-control sstats-mfilter-select" onchange="SurgeryStatsPage._onMobileLogbookAxisChange(this.value)">
                        <option value="all">🎯 Tất cả nhóm Radar (6 trục)</option>
                        ${Object.entries(this.CLINICAL_AXES).map(([k, ax]) => `
                            <option value="${k}" ${this.logbookFilterAxis === k ? 'selected' : ''}>${ax.icon} ${ax.label}</option>
                        `).join('')}
                        ${unclassifiedCount > 0 ? `
                            <option value="unclassified" ${this.logbookFilterAxis === 'unclassified' ? 'selected' : ''}>⚠️ Chưa phân loại (${unclassifiedCount})</option>
                        ` : ''}
                    </select>
                </div>
                <div id="sstats-mfilter-subaxis-wrap">
                    ${this._renderSubAxisOptionsHtml(this.logbookFilterAxis, this.logbookFilterSubAxis)}
                </div>
                <div class="sstats-mfilter-field">
                    <label class="sstats-mfilter-label" for="sstats-mfilter-approach">Đường mổ</label>
                    <select id="sstats-mfilter-approach" class="form-control sstats-mfilter-select">
                        <option value="all">🔪 Tất cả đường mổ</option>
                        <option value="noisoi" ${this.logbookFilterApproach === 'noisoi' ? 'selected' : ''}>🔬 Nội soi</option>
                        <option value="mo" ${this.logbookFilterApproach === 'mo' ? 'selected' : ''}>🔪 Mổ mở</option>
                        <option value="robot" ${this.logbookFilterApproach === 'robot' ? 'selected' : ''}>🤖 Robot</option>
                        <option value="nsth" ${this.logbookFilterApproach === 'nsth' ? 'selected' : ''}>⚡ NSTH</option>
                    </select>
                </div>
                <div class="sstats-mfilter-field">
                    <label class="sstats-mfilter-label" for="sstats-mfilter-type">Loại phẫu thuật</label>
                    <select id="sstats-mfilter-type" class="form-control sstats-mfilter-select">
                        <option value="all">📋 Tất cả loại PT</option>
                        <option value="chuongtrinh" ${this.logbookFilterType === 'chuongtrinh' ? 'selected' : ''}>📅 Chương trình</option>
                        <option value="yeucau" ${this.logbookFilterType === 'yeucau' ? 'selected' : ''}>⭐ Yêu cầu</option>
                        <option value="bankhan" ${this.logbookFilterType === 'bankhan' ? 'selected' : ''}>🚨 Bán khẩn</option>
                        <option value="robot" ${this.logbookFilterType === 'robot' ? 'selected' : ''}>🤖 Robot</option>
                    </select>
                </div>
                <div class="modal-footer sstats-mfilter-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close();SurgeryStatsPage.resetLogbookFilters()">${this._ico('x', 14)} Đặt lại</button>
                    <button type="button" class="btn btn-primary" onclick="SurgeryStatsPage.applyMobileLogbookFilterSheet()">${this._ico('check', 14)} Áp dụng</button>
                </div>
            </div>
        `);
    },

    applyMobileLogbookFilterSheet() {
        const axisEl = document.getElementById('sstats-mfilter-axis');
        const subEl = document.getElementById('sstats-mfilter-subaxis');
        const appEl = document.getElementById('sstats-mfilter-approach');
        const typeEl = document.getElementById('sstats-mfilter-type');
        this.logbookFilterAxis = axisEl ? axisEl.value : 'all';
        this.logbookFilterSubAxis = (subEl && this.SUB_AXIS_MAP[this.logbookFilterAxis]) ? subEl.value : 'all';
        this.logbookFilterApproach = appEl ? appEl.value : 'all';
        this.logbookFilterType = typeEl ? typeEl.value : 'all';
        Modal.close();
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    // ===== FEAT-349: 3-TIER GENDER BACKFILL MODAL (ADMIN ONLY) =====
    _getMissingGenderSurgeries() {
        const all = (typeof Store !== 'undefined' && Store.getAll) ? (Store.getAll('surgeries') || []) : [];
        return all.filter(s => s && s.isTestSandboxCase !== true && !String(s.gender || '').trim());
    },

    _suggestGenderSoft(patientName) {
        const fold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
        const toks = fold(patientName).split(' ').filter(Boolean);
        if (!toks.length) return '';
        const mid = toks.length >= 3 ? toks.slice(1, -1) : [];
        const given = toks[toks.length - 1];
        if (mid.includes('thi')) return 'Nữ';
        if (mid.includes('van')) return 'Nam';
        const femGiven = new Set(['hoa','lan','mai','hue','cuc','hong','dao','thuy','thao','nga','ngoc','yen','nhung','tram','trang','vy','nhi','ly','thu','ha','hanh','hien','huong','loan','lien','oanh','dung','huyen','diep','van','quynh','tuyet','suong','duyen','my','chi','thuong','phuong','trinh','nhu','uyen','tuoi','tham','gam','luyen','be','nu','tien','kieu','xuan','cam']);
        const maleGiven = new Set(['hung','dung','tuan','minh','nam','phong','quan','duc','huy','hoang','long','hai','son','tung','viet','dat','khoa','khoi','tri','trung','cuong','kien','thang','thinh','loc','phat','tai','tien','toan','nghia','hieu','thanh','phu','quy','nguyen','vinh','tinh','tai','tan','lap','hiep','thai','sang','vu','phuc','duy','khanh','khang','bao','binh','duc','cong','cuong','dai','giang','ha','hau','hoa','huu','lam','loi','luc','manh','quang','quoc','thien','thuan','truong','tuan','tung','tu']);
        const femMid = new Set(['ngoc','thu','thanh','bich','kim','my','phuong','tuyet','hong','thuy','nhu','hoai','kieu','thien','truc','ngan','diem','le','xuan']);
        const maleMid = new Set(['dinh','quoc','huu','duc','xuan','manh','trong','tien','cong','tuan','minh','quang','gia','hoang','anh','hai','sy','the','tan','dac','duy','nhat','phuoc','khac','viet','ngoc']);
        if (femGiven.has(given) && !maleGiven.has(given)) return 'Nữ';
        if (maleGiven.has(given) && !femGiven.has(given)) return 'Nam';
        if (mid.some(m => femMid.has(m)) && !mid.some(m => maleMid.has(m))) return 'Nữ';
        if (mid.some(m => maleMid.has(m)) && !mid.some(m => femMid.has(m))) return 'Nam';
        return '';
    },

    _cleanupGenderKeyHandler() {
        if (this._gbKeyHandler && typeof document !== 'undefined') {
            document.removeEventListener('keydown', this._gbKeyHandler);
            this._gbKeyHandler = null;
        }
    },

    openGenderBackfillModal() {
        const sess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        if (!sess || !sess.isAdmin) {
            if (typeof Toast !== 'undefined') Toast.warning('Chỉ Admin / Ban Chủ nhiệm Khoa mới có quyền bổ sung giới tính hàng loạt.');
            return;
        }
        this._cleanupGenderKeyHandler();

        const esc = (v) => (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(v) : String(v == null ? '' : v);
        const fold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
        const state = {
            tab: 'quick',
            year: '2026',
            hintFilter: 'all',
            search: '',
            drafts: new Map(),
            deferredDrafts: new Set(),
            focusIdx: 0,
            importStats: null,
            importUpdates: [],
            limit: 60
        };

        const getAllReal = () => ((typeof Store !== 'undefined' && Store.getAll) ? (Store.getAll('surgeries') || []) : []).filter(s => s && s.isTestSandboxCase !== true);
        const getFiltered = () => {
            const miss = this._getMissingGenderSurgeries();
            const q = fold(state.search);
            return miss.filter(s => {
                if (state.year !== 'all' && String(s.date || '').slice(0, 4) !== state.year) return false;
                const hint = this._suggestGenderSoft(s.patientName);
                if (state.hintFilter === 'hinted' && !hint) return false;
                if (state.hintFilter === 'neutral' && hint) return false;
                if (q && !fold([s.patientName, s.birthYear, s.diagnosis, s.method].join(' ')).includes(q)) return false;
                return true;
            }).sort((a, b) => {
                const aDef = a.genderDeferredAt ? 1 : 0;
                const bDef = b.genderDeferredAt ? 1 : 0;
                if (aDef !== bDef) return aDef - bDef;
                if (aDef && bDef) {
                    const cmpDef = String(a.genderDeferredAt).localeCompare(String(b.genderDeferredAt));
                    if (cmpDef !== 0) return cmpDef;
                }
                return String(b.date || '').localeCompare(String(a.date || ''));
            });
        };

        Modal.open('👤 Bổ sung giới tính cho các ca mổ cũ (2025–2026)', `
            <div id="gb-modal-root" class="sstats-gb-root">
                <div class="sstats-gb-tabs" role="tablist">
                    <button type="button" role="tab" class="sstats-gb-tab is-active" id="gb-tab-quick">Rà soát nhanh 1 chạm</button>
                    <button type="button" role="tab" class="sstats-gb-tab" id="gb-tab-import">Nạp Excel / CSV HIS</button>
                </div>
                <div id="gb-progress" class="sstats-gb-progress"></div>
                <div id="gb-panel-quick">
                    <div class="sstats-gb-filters">
                        <select id="gb-year" class="form-select" aria-label="Lọc theo năm">
                            <option value="2026">Năm 2026</option>
                            <option value="2025">Năm 2025</option>
                            <option value="all">Tất cả năm</option>
                        </select>
                        <select id="gb-hint" class="form-select" aria-label="Lọc theo gợi ý">
                            <option value="all">Tất cả ca thiếu</option>
                            <option value="hinted">Có gợi ý rõ</option>
                            <option value="neutral">Tên trung tính</option>
                        </select>
                        <input id="gb-search" type="search" class="form-input" placeholder="Tìm họ tên, năm sinh, chẩn đoán..." />
                    </div>
                    <p class="sstats-gb-shortcut">Phím tắt: <strong>1</strong> = Nam · <strong>2</strong> = Nữ · <strong>3</strong> = Không chắc · <strong>↑/↓</strong> chuyển dòng · <strong>M</strong> mở thêm danh sách · <strong>Enter</strong> chấp nhận gợi ý (không tự lưu khi chưa bấm Lưu đợt).</p>
                    <div id="gb-list" class="sstats-gb-list"></div>
                </div>
                <div id="gb-panel-import" hidden>
                    <div class="sstats-gb-import-box">
                        <label class="form-label" for="gb-file-input">Chọn 1 hoặc nhiều file Excel (.xlsx, .xls) / CSV (có thể chọn cùng lúc cả 4 file của 4 BSNT hoặc file HIS/EMR)</label>
                        <input id="gb-file-input" type="file" accept=".xlsx,.xls,.csv" multiple class="form-input" />
                        <p class="sstats-gb-shortcut">Tự nhận diện cột <strong>Mã ca</strong> (khớp 1-1 chính xác kể cả trùng tên hoặc thiếu năm sinh) hoặc <strong>Họ tên + Năm sinh + Giới tính</strong>. Đọc hoàn toàn trên trình duyệt, tự bỏ qua ca xung đột.</p>
                    </div>
                    <div id="gb-import-result"></div>
                </div>
                <div id="gb-error" class="sstats-gb-err" role="alert" hidden></div>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" id="gb-close-btn">Đóng</button>
                <button type="button" class="btn btn-primary" id="gb-save-btn">Lưu đợt (0 ca)</button>
            </div>
        `);

        const renderProgress = () => {
            const all = getAllReal();
            const miss = all.filter(s => !String(s.gender || '').trim()).length;
            const done = all.length - miss;
            const pct = all.length ? Math.round((done / all.length) * 100) : 100;
            const el = document.getElementById('gb-progress');
            if (el) {
                el.innerHTML = `<div class="sstats-gb-prog-top"><span>Đã có giới tính: <strong>${done}/${all.length} ca</strong> (${pct}%)</span><span id="gb-rem-label">Còn thiếu: <strong>${miss} ca</strong></span></div><div class="sstats-gb-prog-bar"><span style="width:${pct}%"></span></div>`;
            }
            const saveBtn = document.getElementById('gb-save-btn');
            if (saveBtn) {
                if (state.tab === 'quick') {
                    const pendingTotal = state.drafts.size + state.deferredDrafts.size;
                    const unsureSuffix = state.deferredDrafts.size > 0 ? ` (${state.deferredDrafts.size} không chắc)` : '';
                    saveBtn.textContent = `Lưu đợt (${pendingTotal} ca)${unsureSuffix}`;
                    saveBtn.disabled = pendingTotal === 0;
                } else {
                    saveBtn.textContent = `Áp dụng đối chiếu (${state.importUpdates.length} ca)`;
                    saveBtn.disabled = state.importUpdates.length === 0;
                }
            }
        };

        const renderList = (opts = {}) => {
            const listEl = document.getElementById('gb-list');
            if (!listEl) return;
            const prevScrollTop = listEl.scrollTop;
            const rows = getFiltered();
            if (!rows.length) {
                listEl.innerHTML = `<div class="sstats-gb-empty">🎉 Không còn ca nào thiếu giới tính theo bộ lọc hiện tại.</div>`;
                renderProgress();
                return;
            }
            const visible = rows.slice(0, state.limit);
            if (state.focusIdx >= visible.length) state.focusIdx = visible.length - 1;
            if (state.focusIdx < 0) state.focusIdx = 0;
            listEl.innerHTML = visible.map((s, idx) => {
                const hint = this._suggestGenderSoft(s.patientName);
                const sidNum = Number(s.id);
                const draft = state.drafts.get(sidNum) || '';
                const isUnsure = state.deferredDrafts.has(sidNum);
                const wasDeferred = Boolean(s.genderDeferredAt);
                const isFocus = idx === state.focusIdx;
                return `<div class="sstats-gb-row ${isFocus ? 'is-focus' : ''} ${draft ? 'is-drafted' : ''} ${isUnsure ? 'is-unsure-draft' : ''} ${wasDeferred ? 'is-deferred-row' : ''}" data-gb-idx="${idx}" data-gb-id="${s.id}">
                    <div class="sstats-gb-row-main">
                        <div class="sstats-gb-row-name"><strong>${esc(s.patientName || '')}</strong> ${s.birthYear ? `(${esc(s.birthYear)})` : ''} <span class="sstats-gb-date">${esc(String(s.date || '').slice(0, 10))}</span></div>
                        <div class="sstats-gb-row-sub">${esc([s.diagnosis, s.method].filter(Boolean).join(' · ') || '—')}${hint ? ` <span class="sstats-gb-hint">Gợi ý: ${hint}</span>` : ''}${wasDeferred ? ` <span class="sstats-gb-deferred-tag">Không chắc · cuối DS</span>` : ''}</div>
                    </div>
                    <div class="sstats-gb-row-btns">
                        <button type="button" class="sstats-gb-choice ${draft === 'Nam' ? 'is-selected' : ''}" data-gb-pick="Nam" data-gb-id="${s.id}">Nam (1)</button>
                        <button type="button" class="sstats-gb-choice is-nu ${draft === 'Nữ' ? 'is-selected' : ''}" data-gb-pick="Nữ" data-gb-id="${s.id}">Nữ (2)</button>
                        <button type="button" class="sstats-gb-choice is-unsure ${isUnsure ? 'is-selected' : ''}" data-gb-pick="unsure" data-gb-id="${s.id}">Không chắc (3)</button>
                    </div>
                </div>`;
            }).join('') + (rows.length > visible.length ? `<button type="button" class="btn btn-secondary sstats-gb-more" id="gb-more-btn">Xem thêm (${rows.length - visible.length} ca nữa) [M]</button>` : '');

            listEl.scrollTop = prevScrollTop;
            if (opts && opts.scrollToFocus) {
                const focusEl = listEl.querySelector('.sstats-gb-row.is-focus');
                if (focusEl && typeof focusEl.scrollIntoView === 'function') {
                    focusEl.scrollIntoView({ block: 'nearest', behavior: 'auto' });
                }
            }

            listEl.querySelectorAll('.sstats-gb-row').forEach(r => {
                r.onclick = (ev) => {
                    if (ev.target.closest('button')) return;
                    state.focusIdx = Number(r.dataset.gbIdx || 0);
                    renderList({ scrollToFocus: true });
                };
            });
            listEl.querySelectorAll('[data-gb-pick]').forEach(btn => {
                btn.onclick = () => {
                    const id = Number(btn.dataset.gbId);
                    const g = btn.dataset.gbPick;
                    if (g === 'unsure') {
                        state.drafts.delete(id);
                        if (state.deferredDrafts.has(id)) state.deferredDrafts.delete(id);
                        else state.deferredDrafts.add(id);
                    } else {
                        state.deferredDrafts.delete(id);
                        if (state.drafts.get(id) === g) state.drafts.delete(id);
                        else state.drafts.set(id, g);
                    }
                    const idx = visible.findIndex(x => Number(x.id) === id);
                    if (idx >= 0) state.focusIdx = Math.min(idx + 1, visible.length - 1);
                    renderList({ scrollToFocus: true });
                };
            });
            const moreBtn = document.getElementById('gb-more-btn');
            if (moreBtn) moreBtn.onclick = () => { state.limit += 60; renderList({ scrollToFocus: false }); };
            renderProgress();
        };

        const setTab = (tab) => {
            state.tab = tab;
            document.getElementById('gb-tab-quick')?.classList.toggle('is-active', tab === 'quick');
            document.getElementById('gb-tab-import')?.classList.toggle('is-active', tab === 'import');
            const pq = document.getElementById('gb-panel-quick');
            const pi = document.getElementById('gb-panel-import');
            if (pq) pq.hidden = tab !== 'quick';
            if (pi) pi.hidden = tab !== 'import';
            renderProgress();
        };

        const showErr = (msg) => {
            const el = document.getElementById('gb-error');
            if (!el) return;
            el.textContent = msg || '';
            el.hidden = !msg;
        };

        const submitBatch = async (updates, source, deferredIds = []) => {
            showErr('');
            const saveBtn = document.getElementById('gb-save-btn');
            if (saveBtn) saveBtn.disabled = true;
            try {
                const tok = (typeof Auth !== 'undefined' && Auth.getToken) ? Auth.getToken() : '';
                const resp = await fetch('/api/surgeries/gender-backfill/batch', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
                    body: JSON.stringify({
                        updates: (updates || []).map(u => ({ id: u.id, gender: u.gender, source: u.source || source })),
                        deferredIds: deferredIds || [],
                        createBackup: true
                    })
                });
                const data = await resp.json().catch(() => ({}));
                if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
                const mapUp = new Map((updates || []).map(u => [Number(u.id), u.gender]));
                const defSet = new Set((deferredIds || []).map(Number));
                const defIso = new Date().toISOString();
                if (typeof Store !== 'undefined' && Store._data && Array.isArray(Store._data.surgeries)) {
                    Store._data.surgeries.forEach(s => {
                        if (!s) return;
                        const sidNum = Number(s.id);
                        if (mapUp.has(sidNum)) {
                            s.gender = mapUp.get(sidNum);
                            s.genderSource = source;
                            delete s.genderDeferredAt;
                        } else if (defSet.has(sidNum) && !String(s.gender || '').trim()) {
                            s.genderDeferredAt = defIso;
                        }
                    });
                }
                state.drafts.clear();
                state.deferredDrafts.clear();
                state.focusIdx = 0;
                state.importUpdates = [];
                state.importStats = null;
                this._dmLastSummary = null;
                const upCnt = Number(data.updatedCount || 0);
                const defCnt = Number(data.deferredCount || 0);
                const remCnt = Number(data.remainingMissingCount || 0);
                if (typeof Toast !== 'undefined') {
                    if (upCnt > 0 && defCnt > 0) {
                        Toast.success(`Đã cập nhật giới tính ${upCnt} ca & đẩy ${defCnt} ca không chắc xuống cuối danh sách (còn ${remCnt} ca thiếu).`);
                    } else if (defCnt > 0) {
                        Toast.success(`Đã chuyển ${defCnt} ca không chắc xuống cuối danh sách (còn ${remCnt} ca thiếu).`);
                    } else {
                        Toast.success(`Đã cập nhật giới tính cho ${upCnt} ca mổ (còn ${remCnt} ca thiếu).`);
                    }
                }
                if (typeof App !== 'undefined' && App.renderCurrentPage) App.renderCurrentPage();
                if (remCnt === 0) {
                    this._cleanupGenderKeyHandler();
                    Modal.close();
                } else {
                    const ir = document.getElementById('gb-import-result');
                    if (ir && state.tab === 'import') ir.innerHTML = `<div class="sstats-gb-empty">✅ Đã áp dụng đối chiếu thành công (${upCnt} ca).</div>`;
                    const fi = document.getElementById('gb-file-input');
                    if (fi && state.tab === 'import') fi.value = '';
                    renderList({ scrollToFocus: true });
                }
            } catch (err) {
                showErr(err.message || 'Không thể lưu giới tính.');
                if (saveBtn) saveBtn.disabled = false;
            }
        };

        document.getElementById('gb-tab-quick')?.addEventListener('click', () => setTab('quick'));
        document.getElementById('gb-tab-import')?.addEventListener('click', () => setTab('import'));
        document.getElementById('gb-year')?.addEventListener('change', (e) => { state.year = e.target.value; state.focusIdx = 0; try { e.target.blur(); } catch (_) {} renderList({ scrollToFocus: true }); });
        document.getElementById('gb-hint')?.addEventListener('change', (e) => { state.hintFilter = e.target.value; state.focusIdx = 0; try { e.target.blur(); } catch (_) {} renderList({ scrollToFocus: true }); });
        document.getElementById('gb-search')?.addEventListener('input', (e) => { state.search = e.target.value; state.focusIdx = 0; renderList({ scrollToFocus: false }); });
        document.getElementById('gb-close-btn')?.addEventListener('click', () => { this._cleanupGenderKeyHandler(); Modal.close(); });
        document.getElementById('gb-save-btn')?.addEventListener('click', () => {
            if (state.tab === 'quick') {
                const updates = Array.from(state.drafts.entries()).map(([id, gender]) => ({ id, gender, source: 'manual_review' }));
                const deferredIds = Array.from(state.deferredDrafts.values()).map(Number).filter(id => id > 0);
                if (updates.length || deferredIds.length) submitBatch(updates, 'manual_review', deferredIds);
            } else if (state.importUpdates.length) {
                submitBatch(state.importUpdates, 'his_import', []);
            }
        });

        const fileInp = document.getElementById('gb-file-input');
        if (fileInp) {
            fileInp.onchange = async () => {
                showErr('');
                const files = Array.from(fileInp.files || []);
                if (!files.length) return;
                if (typeof XLSX === 'undefined' && typeof Utils !== 'undefined' && typeof Utils.loadScript === 'function') {
                    try { await Utils.loadScript('xlsx'); } catch (_) {}
                }
                if (typeof XLSX === 'undefined') return showErr('Thư viện đọc Excel chưa sẵn sàng. Vui lòng tải lại trang.');
                const findHeaderCols = (aoa) => {
                    const maxScan = Math.min(aoa.length, 5);
                    for (let rIdx = 0; rIdx < maxScan; rIdx++) {
                        const hdr = (aoa[rIdx] || []).map(h => fold(h).replace(/\s+/g, ' ').trim());
                        const cId = hdr.findIndex(h => h === 'id' || h === 'ma ca' || h === 'id ca' || h === 'surgeryid' || h === 'surgery_id' || h.includes('ma ca') || h.includes('id ca'));
                        const cName = hdr.findIndex(h => ['ho ten', 'ho va ten', 'ten benh nhan', 'patient', 'name'].some(p => h.includes(p)));
                        const cYear = hdr.findIndex(h => ['nam sinh', 'ngay sinh', 'dob', 'birth'].some(p => h.includes(p)));
                        const cGen = hdr.findIndex(h => ['gioi tinh', 'phai', 'gender', 'sex'].some(p => h.includes(p)));
                        if (cGen >= 0 && (cId >= 0 || (cName >= 0 && cYear >= 0))) {
                            return { rIdx, cId, cName, cYear, cGen };
                        }
                    }
                    return null;
                };
                try {
                    const allRows = [];
                    const badFiles = [];
                    for (const f of files) {
                        const buf = await f.arrayBuffer();
                        const wb = XLSX.read(buf, { type: 'array' });
                        const sheetOrder = [...wb.SheetNames].sort((a, b) => (a === 'Danh_sach_300_ca' ? -1 : (b === 'Danh_sach_300_ca' ? 1 : 0)));
                        let foundSheet = null;
                        for (const sname of sheetOrder) {
                            const ws = wb.Sheets[sname];
                            if (!ws) continue;
                            const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
                            const cols = findHeaderCols(aoa);
                            if (cols) {
                                foundSheet = { aoa, cols };
                                break;
                            }
                        }
                        if (!foundSheet) {
                            badFiles.push(f.name);
                            continue;
                        }
                        const { aoa, cols } = foundSheet;
                        for (let i = cols.rIdx + 1; i < aoa.length; i++) {
                            const r = aoa[i] || [];
                            const gender = String(r[cols.cGen] || '').trim();
                            if (!gender) continue;
                            const rawId = cols.cId >= 0 ? String(r[cols.cId] || '').trim() : '';
                            const parsedId = /^\d+$/.test(rawId) ? Number(rawId) : 0;
                            const patientName = cols.cName >= 0 ? String(r[cols.cName] || '').trim() : '';
                            const birthYear = cols.cYear >= 0 ? String(r[cols.cYear] || '').trim() : '';
                            if (parsedId > 0) {
                                allRows.push({ id: parsedId, patientName, birthYear, gender });
                            } else if (patientName && birthYear) {
                                allRows.push({ patientName, birthYear, gender });
                            }
                        }
                    }
                    if (badFiles.length && !allRows.length) {
                        return showErr(`Không nhận diện được cột (Mã ca hoặc Họ tên + Năm sinh, Giới tính) trong: ${badFiles.join(', ')}`);
                    }
                    if (!allRows.length) {
                        return showErr('Không tìm thấy dòng nào đã điền Giới tính (Nam/Nữ) trong các file đã chọn.');
                    }
                    const tok = (typeof Auth !== 'undefined' && Auth.getToken) ? Auth.getToken() : '';
                    const resp = await fetch('/api/surgeries/gender-backfill/preview-import', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
                        body: JSON.stringify({ rows: allRows })
                    });
                    const data = await resp.json().catch(() => ({}));
                    if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
                    state.importStats = data.stats;
                    state.importUpdates = data.previewUpdates || [];
                    const ir = document.getElementById('gb-import-result');
                    if (ir) {
                        const st = data.stats;
                        const modeHint = (st.matchedByIdCount || 0) > 0
                            ? ` · Khớp theo Mã ca: <strong>${st.matchedByIdCount}</strong>${(st.matchedByNameYearCount || 0) > 0 ? ` · Theo Tên+NS: <strong>${st.matchedByNameYearCount}</strong>` : ''}`
                            : '';
                        const badWarn = badFiles.length ? `<div class="sstats-gb-shortcut">⚠️ Bỏ qua file sai cấu trúc: ${esc(badFiles.join(', '))}</div>` : '';
                        ir.innerHTML = `<div class="sstats-gb-shortcut">Đã đọc <strong>${files.length} file</strong> · <strong>${allRows.length} dòng</strong> đã điền giới tính${modeHint}.</div>${badWarn}<div class="sstats-gb-stat-grid">
                            <div><strong>${st.matchedMissingCount}</strong><span>Khớp mới</span></div>
                            <div><strong>${st.alreadyHasGenderCount}</strong><span>Đã có sẵn</span></div>
                            <div><strong>${st.conflictSkippedCount}</strong><span>Xung đột (bỏ qua)</span></div>
                            <div><strong>${st.unmatchedCount}</strong><span>Không khớp</span></div>
                        </div>
                        <div class="sstats-gb-preview">${state.importUpdates.slice(0, 15).map(u => `<div>${esc(u.date)} · <strong>${esc(u.patientName)}</strong> (${esc(u.birthYear || '—')}) → <strong>${esc(u.gender)}</strong></div>`).join('')}${state.importUpdates.length > 15 ? `<div>… và ${state.importUpdates.length - 15} ca khác</div>` : ''}</div>`;
                    }
                    renderProgress();
                } catch (err) {
                    showErr(err.message || 'Không thể đọc hoặc đối chiếu file Excel.');
                }
            };
        }

        this._gbKeyHandler = (e) => {
            if (!document.getElementById('gb-modal-root')) {
                this._cleanupGenderKeyHandler();
                return;
            }
            if (state.tab !== 'quick') return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const target = e.target;
            const tag = (target && target.tagName) ? target.tagName.toLowerCase() : '';
            if (target && target.id === 'gb-search' && e.key === 'ArrowDown') {
                e.preventDefault();
                try { target.blur(); } catch (_) {}
                state.focusIdx = 0;
                renderList({ scrollToFocus: true });
                return;
            }
            if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
            const rows = getFiltered();
            if (!rows.length) return;
            const visibleLen = Math.min(rows.length, state.limit);
            if (e.key === 'm' || e.key === 'M') {
                if (rows.length > visibleLen) {
                    e.preventDefault();
                    state.limit += 60;
                    renderList({ scrollToFocus: true });
                }
                return;
            }
            const cur = rows[Math.min(state.focusIdx, visibleLen - 1)];
            const curId = Number(cur.id);
            if (e.key === '1') {
                e.preventDefault();
                state.deferredDrafts.delete(curId);
                state.drafts.set(curId, 'Nam');
                state.focusIdx = Math.min(state.focusIdx + 1, visibleLen - 1);
                renderList({ scrollToFocus: true });
            } else if (e.key === '2') {
                e.preventDefault();
                state.deferredDrafts.delete(curId);
                state.drafts.set(curId, 'Nữ');
                state.focusIdx = Math.min(state.focusIdx + 1, visibleLen - 1);
                renderList({ scrollToFocus: true });
            } else if (e.key === '3') {
                e.preventDefault();
                state.drafts.delete(curId);
                state.deferredDrafts.add(curId);
                state.focusIdx = Math.min(state.focusIdx + 1, visibleLen - 1);
                renderList({ scrollToFocus: true });
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                state.focusIdx = Math.min(state.focusIdx + 1, visibleLen - 1);
                renderList({ scrollToFocus: true });
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                state.focusIdx = Math.max(state.focusIdx - 1, 0);
                renderList({ scrollToFocus: true });
            } else if (e.key === 'Enter') {
                const hint = this._suggestGenderSoft(cur.patientName);
                if (hint) {
                    e.preventDefault();
                    state.deferredDrafts.delete(curId);
                    state.drafts.set(curId, hint);
                    state.focusIdx = Math.min(state.focusIdx + 1, visibleLen - 1);
                    renderList({ scrollToFocus: true });
                }
            }
        };
        document.addEventListener('keydown', this._gbKeyHandler);

        renderList();
    }
};

if (typeof window !== 'undefined') {
    window.SurgeryStatsPage = SurgeryStatsPage;
}
