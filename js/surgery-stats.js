// ===== SURGERY STATISTICS & SURGEON DASHBOARD PAGE (CORE) =====
// Split into Core + 4 Tab Modules in Pha 0 (FEAT-377).
const SurgeryStatsPage = {
    period: 'year', // week | month | quarter | year | all | custom

    GENDER_BACKFILL_ENABLED: false, // FEAT-396: Tắt chức năng bổ sung giới tính hàng loạt sau khi phủ 100% ca thực

    COLUMN_VERIFY_ENABLED: true, // FEAT-401: Tab Xác minh phân loại cột (Admin-only, tắt gọn sau khi phủ 100%)

    offset: 0, // 0 = current, -1 = previous, 1 = next, etc.

    activeTab: 'overview', // 'overview' | 'radar' | 'summary' | 'disease_model' | 'column_verify'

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

    customStart: '',
    customEnd: '',
    _exportMenuOpen: false,
    _trendChartInstance: null,
    _chartJsPromise: null,
    _drillState: null,
    _exportOutsideHandler: null,
    _exportKeyHandler: null,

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

    normId(id) {
        if (id === null || id === undefined) return null;
        const s = String(id).trim();
        return s === '' ? null : s;
    },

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

    getDateRange() {
        if (this.period === 'all') {
            return this._getAllTimeRange();
        }
        if (this.period === 'custom') {
            const todayStr = this.getTodayStr();
            const rawStart = String(this.customStart || '').slice(0, 10);
            const rawEnd = String(this.customEnd || '').slice(0, 10);
            const validStart = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : todayStr.slice(0, 4) + '-01-01';
            const validEnd = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : todayStr;
            const sIso = validStart <= validEnd ? validStart : validEnd;
            const eIso = validStart <= validEnd ? validEnd : validStart;
            const [sy, sm, sd] = sIso.split('-').map(Number);
            const [ey, em, ed] = eIso.split('-').map(Number);
            return {
                start: new Date(sy, (sm || 1) - 1, sd || 1, 0, 0, 0, 0),
                end: new Date(ey, (em || 1) - 1, ed || 1, 23, 59, 59, 999)
            };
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
        } else {
            return this._getAllTimeRange();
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
        const fmt = d => `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
        if (this.period === 'all') {
            const { start, end } = this._getAllTimeRange();
            return `Toàn bộ (${fmt(start)} — ${fmt(end)})`;
        }

        const { start, end } = this.getDateRange();

        if (this.period === 'custom') {
            return `${fmt(start)} — ${fmt(end)}`;
        } else if (this.period === 'week') {
            return `Tuần ${start.getDate()}/${start.getMonth() + 1} — ${end.getDate()}/${end.getMonth() + 1}/${end.getFullYear()}`;
        } else if (this.period === 'month') {
            return `Tháng ${start.getMonth() + 1}/${start.getFullYear()}`;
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

    _canVerifyColumnsForSession(sess) {
        const s = sess || ((typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null);
        if (!s) return false;
        if (s.isAdmin || s.isSuperAdmin) return true;
        if (typeof Auth !== 'undefined' && typeof Auth.canVerifyColumns === 'function') {
            return Boolean(Auth.canVerifyColumns());
        }
        return Boolean(s.canVerifyColumns || Number(s.staffId) === 11 || String(s.username || '').toLowerCase() === 'lvhoan');
    },

    render() {
        const sess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        const isAdmin = Boolean((typeof App !== 'undefined' && typeof App.isAdmin === 'function' && App.isAdmin()) || (sess && sess.isAdmin));
        const canVerifyCol = Boolean(this.COLUMN_VERIFY_ENABLED && this._canVerifyColumnsForSession(sess));
        if (!isAdmin && !canVerifyCol) {
            return `
            <div class="card sstats-empty-state-card" style="padding: 60px 20px; text-align: center;">
                <div class="sstats-empty-icon" style="font-size: 2.5rem; margin-bottom: 12px;">🔒</div>
                <h3 style="margin-bottom: 8px; color: var(--text-primary); font-size: 1.1rem; font-weight: 700;">Khu Vực Quản Trị Phẫu Thuật</h3>
                <p style="color: var(--text-muted); font-size: 0.85rem;">Phân hệ Thống Kê Phẫu Thuật & Dashboard Bác Sĩ chỉ dành riêng cho Quản trị viên (Admin/BCN Khoa).</p>
            </div>`;
        }

        this._ensureCatalogAndRerender();
        this._destroyOverviewCharts();

        const surgeries = this.getSurgeriesInRange();
        const allDocs = this.getEligibleDoctors();
        const isAllPeriod = this.period === 'all';
        const isCustomPeriod = this.period === 'custom';
        const isVerifierOnly = !isAdmin && canVerifyCol;
        if (isVerifierOnly) {
            this.activeTab = 'column_verify';
        } else if (!canVerifyCol && this.activeTab === 'column_verify') {
            this.activeTab = 'overview';
        }
        const missCnt = isAdmin ? this._getMissingGenderSurgeries().length : 0;
        const cvPendingCnt = (canVerifyCol && typeof this._cvGetPendingCountFast === 'function') ? this._cvGetPendingCountFast() : null;
        const esc = (v) => (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(v) : String(v == null ? '' : v);
        const exportFnName = '_exportItems_' + this.activeTab;
        const exportItemsHtml = (!isVerifierOnly && typeof this[exportFnName] === 'function') ? (this[exportFnName]() || '') : '';
        const tabFnName = '_renderTab_' + this.activeTab;
        const tabContentHtml = (typeof this[tabFnName] === 'function') ? this[tabFnName](surgeries, allDocs) : '';

        const tabDefs = isVerifierOnly
            ? [{ key: 'column_verify', id: 'sstats-tab-column-verify', icon: 'check-circle', desktop: 'Xác minh cột', mobile: 'Xác minh', badge: cvPendingCnt }]
            : [
                { key: 'overview', id: '', icon: 'bar-chart', desktop: 'Tổng quan khoa', mobile: 'Tổng quan' },
                { key: 'radar', id: '', icon: 'target', desktop: 'Hồ sơ & So sánh Bác sĩ', mobile: 'Bác sĩ' },
                { key: 'summary', id: '', icon: 'clipboard', desktop: 'Bảng tổng hợp & Xếp cột', mobile: 'Tổng hợp' },
                { key: 'disease_model', id: 'sstats-tab-disease-model', icon: 'activity', desktop: 'Mô hình bệnh tật', mobile: 'Bệnh tật' }
            ];
        if (!isVerifierOnly && canVerifyCol) {
            tabDefs.push({ key: 'column_verify', id: 'sstats-tab-column-verify', icon: 'check-circle', desktop: 'Xác minh cột', mobile: 'Xác minh', badge: cvPendingCnt });
        }

        const customRange = isCustomPeriod ? this.getDateRange() : null;
        const customStartVal = this.customStart || (customRange ? this.formatDateStr(customRange.start) : '');
        const customEndVal = this.customEnd || (customRange ? this.formatDateStr(customRange.end) : '');

        return `
        <div id="surgery-stats-page" class="sstats-page">
        <div class="page-header sstats-header">
            <div>
                <h1 class="page-title">${isVerifierOnly ? 'Xác Minh Phân Loại Cột Phẫu Thuật' : 'Thống Kê Phẫu Thuật & Hồ Sơ Bác Sĩ'}</h1>
                <p class="page-subtitle">${isVerifierOnly ? 'Chuẩn hóa mã DVKT BVBD cho các ca Mổ mở & Nội soi trong khoa' : `Phân tích năng lực lâm sàng & Cơ cấu phẫu thuật 6 trục — ${esc(this.getPeriodLabel())}`}</p>
            </div>
            <div class="sstats-header-actions">
                ${(this.GENDER_BACKFILL_ENABLED && missCnt > 0) ? `<button id="sstats-gender-backfill-btn" type="button" class="export-btn sstats-gender-btn" onclick="SurgeryStatsPage.openGenderBackfillModal()" title="Bổ sung giới tính cho các ca mổ cũ (2025–2026)">👤 Bổ sung giới tính (còn ${missCnt} ca)</button>` : ''}
                ${exportItemsHtml ? `
                <div id="sstats-export-menu-wrap" class="sstats-export-menu-wrap">
                    <button id="sstats-export-menu-btn" type="button" class="export-btn sstats-export-menu-btn" aria-haspopup="menu" aria-expanded="${this._exportMenuOpen ? 'true' : 'false'}" onclick="SurgeryStatsPage.toggleExportMenu(event)">Xuất báo cáo ▾</button>
                    <div id="sstats-export-menu" class="sstats-export-menu" role="menu" ${this._exportMenuOpen ? '' : 'hidden'}>${exportItemsHtml}</div>
                </div>` : ''}
            </div>
            <div class="sstats-mobile-hdr-tools">
                <button type="button" class="sstats-mobile-more-btn" id="sstats-mobile-more-btn" onclick="SurgeryStatsPage.openMobileToolsSheet()" aria-label="Tiện ích thống kê phẫu thuật" title="Tiện ích">⋮</button>
            </div>
        </div>

        <!-- ===== 4-TAB SWITCHER ===== -->
        <div class="sstats-view-tabs-container">
            <div class="sstats-view-tabs" role="tablist" aria-label="Chế độ xem thống kê phẫu thuật">
                ${tabDefs.map(t => `
                <button type="button" role="tab" aria-selected="${this.activeTab === t.key ? 'true' : 'false'}" ${t.id ? `id="${t.id}"` : ''} class="sstats-view-tab ${this.activeTab === t.key ? 'active' : ''}" data-sstats-tab="${t.key}" onclick="SurgeryStatsPage.setActiveTab('${t.key}')">
                    <span class="sstats-tab-icon">${this._ico(t.icon, 15)}</span><span class="sstats-tab-label-desktop">${esc(t.desktop)}</span><span class="sstats-tab-label-mobile">${esc(t.mobile)}</span>${(t.badge != null && t.badge > 0) ? `<span class="sstats-tab-badge">${t.badge}</span>` : ''}
                </button>`).join('')}
            </div>
        </div>

        ${this.activeTab === 'column_verify' ? '' : `
        <!-- Period selector -->
        <div class="sstats-controls">
            <div class="sstats-period-tabs">
                ${['week', 'month', 'quarter', 'year', 'all', 'custom'].map(p => `
                    <button type="button" class="sstats-period-btn ${this.period === p ? 'active' : ''}" data-sstats-period="${p}" onclick="SurgeryStatsPage.setPeriod('${p}')">
                        ${{ week: 'Tuần', month: 'Tháng', quarter: 'Quý', year: 'Năm', all: 'Toàn bộ', custom: 'Tùy chọn' }[p]}
                    </button>
                `).join('')}
            </div>
        </div>

        ${isCustomPeriod ? `
        <div class="sstats-custom-range-bar" id="sstats-custom-range-bar">
            <label class="sstats-custom-range-field">
                <span>Từ ngày</span>
                <input type="date" id="sstats-custom-start" class="sstats-custom-date-input" value="${esc(customStartVal)}" onchange="SurgeryStatsPage.setCustomDateRange(this.value, document.getElementById('sstats-custom-end')?.value || '')">
            </label>
            <label class="sstats-custom-range-field">
                <span>Đến ngày</span>
                <input type="date" id="sstats-custom-end" class="sstats-custom-date-input" value="${esc(customEndVal)}" onchange="SurgeryStatsPage.setCustomDateRange(document.getElementById('sstats-custom-start')?.value || '', this.value)">
            </label>
            <span class="sstats-custom-range-label">${esc(this.getPeriodLabel())}</span>
        </div>
        ` : (!isAllPeriod ? `
        <div class="sstats-nav">
            <button type="button" class="btn-icon" onclick="SurgeryStatsPage.prevPeriod()" title="Kỳ trước" aria-label="Kỳ trước">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <span class="sstats-nav-label">${esc(this.getPeriodLabel())}</span>
            <button type="button" class="btn-icon" onclick="SurgeryStatsPage.nextPeriod()" title="Kỳ sau" aria-label="Kỳ sau">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
            ${this.offset !== 0 ? `<button type="button" class="btn btn-secondary btn-sm" onclick="SurgeryStatsPage.resetPeriod()">Hiện tại</button>` : ''}
        </div>
        ` : '')}`}

        ${tabContentHtml}
        </div>
        `;
    },

    setActiveTab(tab) {
        const sess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        const isAdmin = Boolean((typeof App !== 'undefined' && typeof App.isAdmin === 'function' && App.isAdmin()) || (sess && sess.isAdmin));
        const canVerifyCol = Boolean(this.COLUMN_VERIFY_ENABLED && this._canVerifyColumnsForSession(sess));
        const valid = (!isAdmin && canVerifyCol)
            ? ['column_verify']
            : (canVerifyCol
                ? ['overview', 'radar', 'summary', 'disease_model', 'column_verify']
                : ['overview', 'radar', 'summary', 'disease_model']);
        const nextTab = valid.includes(tab) ? tab : valid[0];
        this._destroyOverviewCharts();
        this.closeExportMenu();
        if (nextTab !== 'column_verify' && typeof this._unbindCvKeyHandler === 'function') {
            this._unbindCvKeyHandler();
        }
        if (this.activeTab !== nextTab && nextTab !== 'disease_model') {
            this.dmSearch = '';
        }
        this.activeTab = nextTab;
        this.logbookExpanded = false;
        this.dmIcdExpanded = false;
        this.dmMonthlyExpanded = false;
        this._dmLastSummary = null;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    setPeriod(p) {
        const valid = ['week', 'month', 'quarter', 'year', 'all', 'custom'];
        this.period = valid.includes(p) ? p : 'year';
        this.offset = 0;
        if (this.period === 'custom') {
            const todayStr = this.getTodayStr();
            if (!this.customStart) this.customStart = todayStr.slice(0, 4) + '-01-01';
            if (!this.customEnd) this.customEnd = todayStr;
        }
        this.expandedDoctor = null;
        this.logbookExpanded = false;
        this.dmIcdExpanded = false;
        this.dmMonthlyExpanded = false;
        this._dmLastSummary = null;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    prevPeriod() {
        this.offset--;
        this.expandedDoctor = null;
        this.logbookExpanded = false;
        this.dmIcdExpanded = false;
        this.dmMonthlyExpanded = false;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    nextPeriod() {
        this.offset++;
        this.expandedDoctor = null;
        this.logbookExpanded = false;
        this.dmIcdExpanded = false;
        this.dmMonthlyExpanded = false;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    resetPeriod() {
        this.offset = 0;
        this.expandedDoctor = null;
        this.logbookExpanded = false;
        this.dmIcdExpanded = false;
        this.dmMonthlyExpanded = false;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    afterRender() {
        const fnName = '_afterRenderTab_' + this.activeTab;
        if (typeof this[fnName] === 'function') {
            this[fnName]();
        }
        if (this._exportMenuOpen) {
            this._bindExportMenuDismiss();
        } else {
            this._unbindExportMenuDismiss();
        }
        if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.syncHighlights === 'function') {
            MotionPrimitives.syncHighlights(document.getElementById('surgery-stats-page'), false);
        }
    },

    COLUMN_RANK_BUCKETS: ['PT-ĐB', 'PT-I', 'PT-II', 'PT-III', 'TT-ĐB', 'NSTH', 'Ngoài danh mục', 'Chưa xếp loại'],

    openMobileToolsSheet() {
        const s = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        const isAdmin = Boolean(s && s.isAdmin);
        const canVerifyCol = Boolean(this.COLUMN_VERIFY_ENABLED && this._canVerifyColumnsForSession(s));
        const missCnt = isAdmin ? this._getMissingGenderSurgeries().length : 0;
        const activeTab = (!isAdmin && canVerifyCol) ? 'column_verify' : this.activeTab;
        const tabLinks = (!isAdmin && canVerifyCol)
            ? [{ key: 'column_verify', icon: 'check-circle', label: 'Xác minh cột' }]
            : [
                { key: 'overview', icon: 'bar-chart', label: 'Tổng quan khoa' },
                { key: 'radar', icon: 'target', label: 'Hồ sơ & So sánh Bác sĩ' },
                { key: 'summary', icon: 'clipboard', label: 'Bảng tổng hợp & Xếp cột' },
                { key: 'disease_model', icon: 'activity', label: 'Mô hình bệnh tật' }
            ];
        if (isAdmin && canVerifyCol) {
            tabLinks.push({ key: 'column_verify', icon: 'check-circle', label: 'Xác minh cột' });
        }
        const exportActions = [];
        if (activeTab === 'overview') {
            if (isAdmin) {
                exportActions.push(`<button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportAttendingSummaryImage()">
                    <span>${this._ico('camera', 15)} Xuất hình báo cáo BS chính (2K PNG)</span><span>Tải về</span>
                </button>`);
                exportActions.push(`<button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportExcel()">
                    <span>${this._ico('download', 15)} Xuất Excel tổng hợp toàn khoa</span><span>Tải về</span>
                </button>`);
            }
            exportActions.push(`<button type="button" class="sstats-sheet-btn" onclick="Modal.close();setTimeout(() => window.print(), 180)">
                <span>${this._ico('printer', 15)} In / PDF</span><span>In</span>
            </button>`);
        } else if (activeTab === 'radar') {
            const isIndividual = this.primaryDoctorId !== 'dept_total' && this.primaryDoctorId !== 'dept_avg';
            if (isIndividual) {
                exportActions.push(`<button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportProfileSummaryImage()">
                    <span>${this._ico('camera', 15)} Ảnh tóm tắt (Zalo · 2160×2700)</span><span>Tải về</span>
                </button>`);
            }
            exportActions.push(`<button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportProfileImage('appendix')">
                <span>${this._ico('printer', 15)} Phụ lục chi tiết (A4 PNG)</span><span>Tải về</span>
            </button>`);
        } else if (activeTab === 'summary' && isAdmin) {
            exportActions.push(`<button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportAttendingSummaryImage()">
                <span>${this._ico('camera', 15)} Xuất hình báo cáo BS chính (2K PNG)</span><span>Tải về</span>
            </button>`);
            exportActions.push(`<button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportExcel()">
                <span>${this._ico('download', 15)} Xuất sổ tổng hợp ca mổ (Excel)</span><span>Tải về</span>
            </button>`);
        } else if (activeTab === 'disease_model') {
            exportActions.push(`<button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.exportDiseaseModelExcel()">
                <span>${this._ico('download', 15)} Xuất Excel Mô hình bệnh tật</span><span>Tải về</span>
            </button>`);
            exportActions.push(`<button type="button" class="sstats-sheet-btn" onclick="Modal.close();setTimeout(() => window.print(), 180)">
                <span>${this._ico('printer', 15)} In / Xuất PDF Mô hình bệnh tật</span><span>In</span>
            </button>`);
        }
        Modal.open('Tiện ích Thống kê PT', `
            <div class="sstats-sheet-actions">
                ${(this.GENDER_BACKFILL_ENABLED && missCnt > 0) ? `
                <button type="button" class="sstats-sheet-btn" onclick="Modal.close();SurgeryStatsPage.openGenderBackfillModal()">
                    <span>👤 Bổ sung giới tính</span><span>Còn ${missCnt} ca</span>
                </button>` : ''}
                ${tabLinks.map(t => `
                <button type="button" class="sstats-sheet-btn ${activeTab === t.key ? 'is-active' : ''}" onclick="Modal.close();SurgeryStatsPage.setActiveTab('${t.key}')">
                    <span>${this._ico(t.icon, 15)} ${t.label}</span><span>${activeTab === t.key ? 'Đang xem' : 'Chuyển'}</span>
                </button>`).join('')}
                ${exportActions.join('')}
            </div>
        `);
    },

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
        if (!this.GENDER_BACKFILL_ENABLED) {
            if (typeof Toast !== 'undefined') Toast.info('Chức năng bổ sung giới tính hàng loạt đã tắt (dữ liệu đã đạt 100%).');
            return;
        }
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
    },

    setCustomDateRange(startIso, endIso) {
        const todayStr = this.getTodayStr();
        const s = /^\d{4}-\d{2}-\d{2}$/.test(String(startIso || '').slice(0, 10)) ? String(startIso).slice(0, 10) : (this.customStart || todayStr.slice(0, 4) + '-01-01');
        const e = /^\d{4}-\d{2}-\d{2}$/.test(String(endIso || '').slice(0, 10)) ? String(endIso).slice(0, 10) : (this.customEnd || todayStr);
        if (s <= e) {
            this.customStart = s;
            this.customEnd = e;
        } else {
            this.customStart = e;
            this.customEnd = s;
        }
        this.period = 'custom';
        this.offset = 0;
        this.expandedDoctor = null;
        this.logbookExpanded = false;
        this.dmIcdExpanded = false;
        this.dmMonthlyExpanded = false;
        this._dmLastSummary = null;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    getPrevDateRange() {
        if (this.period === 'all') return null;
        const range = this.getDateRange();
        if (!range || !range.start || !range.end) return null;
        const startStr = this.formatDateStr(range.start);
        const endStr = this.formatDateStr(range.end);
        const todayStr = this.getTodayStr();
        if (!startStr || !endStr) return null;

        const effectiveEndStr = (endStr > todayStr) ? todayStr : endStr;
        if (effectiveEndStr < startStr) return null;

        const toUtcMs = (iso) => {
            const [y, m, d] = iso.split('-').map(Number);
            return Date.UTC(y, (m || 1) - 1, d || 1);
        };
        const elapsedDays = Math.round((toUtcMs(effectiveEndStr) - toUtcMs(startStr)) / 86400000) + 1;
        const isInProgress = endStr > todayStr;

        const addDays = (d, n) => {
            const r = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 0, 0, 0, 0);
            return r;
        };

        let prevStart, prevEnd;
        if (this.period === 'week') {
            prevStart = addDays(range.start, -7);
            prevEnd = addDays(prevStart, elapsedDays - 1);
        } else if (this.period === 'month') {
            prevStart = new Date(range.start.getFullYear(), range.start.getMonth() - 1, 1, 0, 0, 0, 0);
            const prevMonthEnd = new Date(range.start.getFullYear(), range.start.getMonth(), 0, 23, 59, 59, 999);
            if (isInProgress) {
                const elapsedEnd = addDays(prevStart, elapsedDays - 1);
                prevEnd = elapsedEnd < prevMonthEnd ? elapsedEnd : prevMonthEnd;
            } else {
                prevEnd = prevMonthEnd;
            }
        } else if (this.period === 'quarter') {
            prevStart = new Date(range.start.getFullYear(), range.start.getMonth() - 3, 1, 0, 0, 0, 0);
            const prevQEnd = new Date(range.start.getFullYear(), range.start.getMonth(), 0, 23, 59, 59, 999);
            if (isInProgress) {
                const elapsedEnd = addDays(prevStart, elapsedDays - 1);
                prevEnd = elapsedEnd < prevQEnd ? elapsedEnd : prevQEnd;
            } else {
                prevEnd = prevQEnd;
            }
        } else if (this.period === 'year') {
            prevStart = new Date(range.start.getFullYear() - 1, 0, 1, 0, 0, 0, 0);
            const prevYEnd = new Date(range.start.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
            if (isInProgress) {
                const elapsedEnd = addDays(prevStart, elapsedDays - 1);
                prevEnd = elapsedEnd < prevYEnd ? elapsedEnd : prevYEnd;
            } else {
                prevEnd = prevYEnd;
            }
        } else if (this.period === 'custom') {
            prevEnd = addDays(range.start, -1);
            prevStart = addDays(prevEnd, -(elapsedDays - 1));
        } else {
            return null;
        }

        prevEnd = new Date(prevEnd.getFullYear(), prevEnd.getMonth(), prevEnd.getDate(), 23, 59, 59, 999);
        return {
            start: prevStart,
            end: prevEnd,
            startStr: this.formatDateStr(prevStart),
            endStr: this.formatDateStr(prevEnd),
            elapsedDays,
            isInProgress
        };
    },

    getPrevPeriodSurgeries() {
        const prev = this.getPrevDateRange();
        if (!prev) return [];
        const all = (typeof SurgeryPage !== 'undefined' && SurgeryPage.getAllSurgeries) ? (SurgeryPage.getAllSurgeries() || []) : [];
        return all.filter(s => {
            if (!s || !s.date) return false;
            const ds = String(s.date).slice(0, 10);
            return ds >= prev.startStr && ds <= prev.endStr;
        });
    },

    toggleExportMenu(e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        this._exportMenuOpen = !this._exportMenuOpen;
        const menu = (typeof document !== 'undefined') ? document.getElementById('sstats-export-menu') : null;
        const btn = (typeof document !== 'undefined') ? document.getElementById('sstats-export-menu-btn') : null;
        if (menu) menu.hidden = !this._exportMenuOpen;
        if (btn) btn.setAttribute('aria-expanded', this._exportMenuOpen ? 'true' : 'false');
        if (this._exportMenuOpen) {
            this._bindExportMenuDismiss();
        } else {
            this._unbindExportMenuDismiss();
        }
    },

    closeExportMenu() {
        if (!this._exportMenuOpen) return;
        this._exportMenuOpen = false;
        const menu = (typeof document !== 'undefined') ? document.getElementById('sstats-export-menu') : null;
        const btn = (typeof document !== 'undefined') ? document.getElementById('sstats-export-menu-btn') : null;
        if (menu) menu.hidden = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
        this._unbindExportMenuDismiss();
    },

    _bindExportMenuDismiss() {
        this._unbindExportMenuDismiss();
        if (typeof document === 'undefined' || !document.addEventListener) return;
        this._exportOutsideHandler = (ev) => {
            const wrap = document.getElementById('sstats-export-menu-wrap');
            if (wrap && ev.target && wrap.contains(ev.target)) return;
            this.closeExportMenu();
        };
        this._exportKeyHandler = (ev) => {
            if (ev.key === 'Escape') this.closeExportMenu();
        };
        document.addEventListener('click', this._exportOutsideHandler);
        document.addEventListener('keydown', this._exportKeyHandler);
    },

    _unbindExportMenuDismiss() {
        if (typeof document === 'undefined' || !document.removeEventListener) return;
        if (this._exportOutsideHandler) {
            document.removeEventListener('click', this._exportOutsideHandler);
            this._exportOutsideHandler = null;
        }
        if (this._exportKeyHandler) {
            document.removeEventListener('keydown', this._exportKeyHandler);
            this._exportKeyHandler = null;
        }
    },

    _ensureChartJs() {
        if (typeof Chart !== 'undefined') return Promise.resolve(Chart);
        if (this._chartJsPromise) return this._chartJsPromise;
        if (typeof document === 'undefined' || !document.createElement || !document.head) {
            return Promise.reject(new Error('Chart.js unavailable in non-DOM environment'));
        }
        this._chartJsPromise = new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-lazy-src="/js/chart.umd.min.js"]');
            if (existing && existing.dataset.loaded === '1' && typeof Chart !== 'undefined') {
                resolve(Chart);
                return;
            }
            const el = existing || document.createElement('script');
            if (!existing) {
                el.src = '/js/chart.umd.min.js';
                el.async = true;
                el.setAttribute('data-lazy-src', '/js/chart.umd.min.js');
            }
            const onLoad = () => {
                el.dataset.loaded = '1';
                resolve(typeof Chart !== 'undefined' ? Chart : null);
            };
            const onErr = () => {
                this._chartJsPromise = null;
                if (!existing && el.remove) el.remove();
                reject(new Error('Không tải được Chart.js (/js/chart.umd.min.js)'));
            };
            if (el.addEventListener) {
                el.addEventListener('load', onLoad, { once: true });
                el.addEventListener('error', onErr, { once: true });
            } else {
                el.onload = onLoad;
                el.onerror = onErr;
            }
            if (!existing) document.head.appendChild(el);
        });
        return this._chartJsPromise;
    },

    _destroyOverviewCharts() {
        if (this._trendChartInstance && typeof this._trendChartInstance.destroy === 'function') {
            try { this._trendChartInstance.destroy(); } catch (_) { /* noop */ }
        }
        this._trendChartInstance = null;
    },

    openCaseListSheet({ title = 'Danh sách ca mổ', subtitle = '', cases = [] } = {}) {
        const list = Array.isArray(cases) ? cases : [];
        this._drillState = {
            title: String(title || 'Danh sách ca mổ'),
            subtitle: String(subtitle || ''),
            cases: list,
            search: '',
            limit: 50
        };
        const esc = (v) => (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(v) : String(v == null ? '' : v);
        const bodyHtml = `
        <div class="sstats-drill-sheet" id="sstats-drill-sheet">
            ${this._drillState.subtitle ? `<p class="sstats-drill-sub">${esc(this._drillState.subtitle)}</p>` : ''}
            <div class="sstats-drill-search-row">
                <input type="search" id="sstats-drill-search" class="sstats-drill-search-input" placeholder="Tìm tên BN, chẩn đoán, PP mổ, PTV..." value="" oninput="SurgeryStatsPage.onDrillSearch(this.value)" autocomplete="off">
                <span class="sstats-drill-count" id="sstats-drill-count">${list.length} ca</span>
            </div>
            <div class="sstats-drill-list" id="sstats-drill-list">
                ${this._renderDrillListHtml()}
            </div>
        </div>`;
        if (typeof Modal !== 'undefined' && typeof Modal.open === 'function') {
            Modal.open(esc(this._drillState.title), bodyHtml);
        }
    },

    onDrillSearch(val) {
        if (!this._drillState) return;
        this._drillState.search = String(val || '');
        this._drillState.limit = 50;
        const listEl = (typeof document !== 'undefined') ? document.getElementById('sstats-drill-list') : null;
        if (listEl) listEl.innerHTML = this._renderDrillListHtml();
    },

    loadMoreDrillCases() {
        if (!this._drillState) return;
        this._drillState.limit = (this._drillState.limit || 50) + 50;
        const listEl = (typeof document !== 'undefined') ? document.getElementById('sstats-drill-list') : null;
        if (listEl) listEl.innerHTML = this._renderDrillListHtml();
    },

    _renderDrillListHtml() {
        const st = this._drillState;
        if (!st) return '';
        const esc = (v) => (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(v) : String(v == null ? '' : v);
        const fold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
        const q = fold(st.search.trim());
        const approachLabels = { noisoi: 'Nội soi', robot: 'Robot', mo: 'Mổ mở', nsth: 'NSTH', unknown: 'Khác' };
        const matched = q ? st.cases.filter(s => {
            const docName = (typeof Utils !== 'undefined' && Utils.getStaffName) ? (Utils.getStaffName(s.mainSurgeon) || '') : '';
            const hay = fold(`${s.patientName || ''} ${s.diagnosis || ''} ${s.method || ''} ${docName} ${s.date || ''}`);
            return hay.includes(q);
        }) : st.cases;

        const cntEl = (typeof document !== 'undefined') ? document.getElementById('sstats-drill-count') : null;
        if (cntEl) cntEl.textContent = `${matched.length} ca`;

        if (matched.length === 0) {
            return `<div class="sstats-drill-empty">Không có ca mổ phù hợp bộ lọc.</div>`;
        }
        const visible = matched.slice(0, st.limit || 50);
        const remain = matched.length - visible.length;
        const rowsHtml = visible.map((s, idx) => {
            const app = (typeof SurgeryMetrics !== 'undefined' && SurgeryMetrics.resolveApproach) ? SurgeryMetrics.resolveApproach(s) : String(s.approachType || 'unknown').toLowerCase();
            const appLbl = approachLabels[app] || 'Khác';
            const docName = (typeof Utils !== 'undefined' && Utils.getStaffName) ? (Utils.getStaffName(s.mainSurgeon) || '—') : '—';
            const dStr = s.date ? ((typeof Utils !== 'undefined' && Utils.formatDate) ? Utils.formatDate(s.date) : String(s.date).slice(0, 10)) : '—';
            const byear = s.birthYear ? ` (${esc(s.birthYear)})` : '';
            const gender = s.gender ? ` · ${esc(s.gender)}` : '';
            const dur = (s.duration != null && Number(s.duration) > 0) ? `${Number(s.duration)} phút` : '—';
            return `
            <div class="sstats-drill-item">
                <div class="sstats-drill-item-top">
                    <span class="sstats-drill-idx">#${idx + 1} · ${esc(dStr)}</span>
                    <span class="approach-tag approach-${esc(app)}">${esc(appLbl)}</span>
                </div>
                <div class="sstats-drill-patient">${esc(s.patientName || '—')}${byear}${gender}</div>
                <div class="sstats-drill-diag"><strong>CĐ:</strong> ${esc(s.diagnosis || '—')}</div>
                <div class="sstats-drill-method"><strong>PP:</strong> ${esc(s.method || '—')}</div>
                <div class="sstats-drill-meta">
                    <span>PTV chính: <strong>${esc(docName)}</strong></span>
                    <span>Thời lượng: <strong>${esc(dur)}</strong></span>
                </div>
            </div>`;
        }).join('');
        const moreBtn = remain > 0
            ? `<button type="button" id="sstats-drill-load-more" class="btn btn-secondary sstats-drill-more-btn" onclick="SurgeryStatsPage.loadMoreDrillCases()">Xem thêm ${Math.min(50, remain)} ca (còn ${remain} ca)</button>`
            : '';
        return `${rowsHtml}${moreBtn}`;
    },
};

if (typeof window !== 'undefined') {
    window.SurgeryStatsPage = SurgeryStatsPage;
}
if (typeof globalThis !== 'undefined') {
    globalThis.SurgeryStatsPage = SurgeryStatsPage;
}
