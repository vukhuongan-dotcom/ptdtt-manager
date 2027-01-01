// ===== SURGERY SCHEDULE PAGE =====
const SURGERY_TYPES = {
    'chuongtrinh': {
        label: 'Chương trình',
        get color() { return Utils.cssVar('--stype-chuongtrinh') || '#1878B4'; },
        get onColor() { return Utils.cssVar('--stype-chuongtrinh-on') || '#FFFFFF'; }
    },
    'yeucau': {
        label: 'Yêu cầu',
        get color() { return Utils.cssVar('--stype-yeucau') || '#FFC107'; },
        get onColor() { return Utils.cssVar('--stype-yeucau-on') || '#111542'; }
    },
    'bankhan': {
        label: 'Bán khẩn',
        get color() { return Utils.cssVar('--stype-bankhan') || '#AC011A'; },
        get onColor() { return Utils.cssVar('--stype-bankhan-on') || '#FFFFFF'; }
    },
    'robot': {
        label: 'Robot',
        get color() { return Utils.cssVar('--stype-robot') || '#333C83'; },
        get onColor() { return Utils.cssVar('--stype-robot-on') || '#FFFFFF'; }
    }
};

// Permanent Contextual Guide for 2-Layer Robot DVKT + Clinical Method Split
const ROBOT_2LAYER_NOTICE_START = '';
const ROBOT_2LAYER_NOTICE_END = '';
const ROBOT_2LAYER_NOTICE_KEY_PREFIX = 'ptdtt_robot_2layer_notice_v261209_dismissed:';

// Priority doctor per day of week (getDay(): 0=Sun, 1=Mon...6=Sat)
// staffId: 1=Hữu, 2=An, 4=Tuấn, 5=Hậu(Bùi Hồng Minh Hậu)
const PRIORITY_DOCTOR_BY_DAY = {
    1: 1,  // Thứ 2: BS Hữu
    2: 4,  // Thứ 3: BS Tuấn
    3: 2,  // Thứ 4: BS An
    4: 1,  // Thứ 5: BS Hữu
    5: 5,  // Thứ 6: BS Hậu
};

const _typePriority = { robot: 0, bankhan: 1, chuongtrinh: 2, yeucau: 3 };

function _robotSlotRank(s) {
    const raw = String((s && (s.robotCaseSlot || (s.robotSyncMeta && s.robotSyncMeta.caseSlot))) || '').trim();
    if (raw === 'Ca 1') return 1;
    if (raw === 'Ca 2') return 2;
    if (raw === 'Ca 3') return 3;
    return (s && s.isFirstCase) ? 1 : 2;
}

// Sort surgeries:
// 1. By surgery type priority: robot > bankhan > chuongtrinh > yeucau
// 2. Within same type: group cases of the same doctor together
//    - Doctor order: has "Ca đầu tiên" (isFirstCase) > priority doctor of the day (PRIORITY_DOCTOR_BY_DAY) > max duration (desc) > total duration (desc) > doctor ID
//    - Within each doctor: isFirstCase first > duration (desc)
function sortSurgeries(surgeries, date) {
    if (!Array.isArray(surgeries) || surgeries.length === 0) return [];

    let dayOfWeek;
    if (date instanceof Date) {
        dayOfWeek = date.getDay();
    } else if (typeof date === 'string' && date.includes('-')) {
        const parts = date.split('T')[0].split('-');
        dayOfWeek = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)).getDay();
    } else {
        dayOfWeek = new Date(date).getDay();
    }

    const priorityDocId = PRIORITY_DOCTOR_BY_DAY[dayOfWeek] || null;

    const isAfter16hCase = (s) => Boolean(s && s.surgeryType === 'yeucau' && s.isAfter16h);
    const inHours = [];
    const after16h = [];
    for (const s of surgeries) {
        if (isAfter16hCase(s)) after16h.push(s);
        else inHours.push(s);
    }

    const sortBucket = (items) => {
        if (!items.length) return [];
        const bucketResult = [];

        // 1. Group surgeries by surgeryType
        const typeGroups = {};
        for (const s of items) {
            const t = s.surgeryType || 'chuongtrinh';
            if (!typeGroups[t]) typeGroups[t] = [];
            typeGroups[t].push(s);
        }

        const sortedTypes = Object.keys(typeGroups).sort((a, b) => {
            return (_typePriority[a] ?? 9) - (_typePriority[b] ?? 9);
        });

        for (const type of sortedTypes) {
            const typeSurgeries = typeGroups[type];

            // 2. Group by doctor (mainSurgeon)
            const docGroups = new Map();
            for (const s of typeSurgeries) {
                const docId = s.mainSurgeon || 0;
                if (!docGroups.has(docId)) docGroups.set(docId, []);
                docGroups.get(docId).push(s);
            }

            // Sort each doctor's cases: for Robot sort by Ca 1/2/3 first; else isFirstCase first, then duration desc
            for (const [docId, cases] of docGroups.entries()) {
                cases.sort((a, b) => {
                    if (type === 'robot') {
                        const ra = _robotSlotRank(a);
                        const rb = _robotSlotRank(b);
                        if (ra !== rb) return ra - rb;
                    }
                    const aFirst = a.isFirstCase ? 0 : 1;
                    const bFirst = b.isFirstCase ? 0 : 1;
                    if (aFirst !== bFirst) return aFirst - bFirst;
                    const aDur = parseInt(a.duration, 10) || 0;
                    const bDur = parseInt(b.duration, 10) || 0;
                    if (bDur !== aDur) return bDur - aDur;
                    return (a.id || 0) - (b.id || 0);
                });
            }

            // 3. Order doctor groups
            const sortedDocs = [...docGroups.keys()].sort((docA, docB) => {
                // Unassigned doctor (0) always goes last
                if (!docA && docB) return 1;
                if (docA && !docB) return -1;

                const casesA = docGroups.get(docA);
                const casesB = docGroups.get(docB);

                if (type === 'robot') {
                    const aMinSlot = Math.min(...casesA.map(c => _robotSlotRank(c)));
                    const bMinSlot = Math.min(...casesB.map(c => _robotSlotRank(c)));
                    if (aMinSlot !== bMinSlot) return aMinSlot - bMinSlot;
                }

                // A doctor with "Ca đầu tiên" (isFirstCase) goes first
                const aHasFirst = casesA.some(c => c.isFirstCase) ? 0 : 1;
                const bHasFirst = casesB.some(c => c.isFirstCase) ? 0 : 1;
                if (aHasFirst !== bHasFirst) return aHasFirst - bHasFirst;

                // Priority doctor of the day (BS chính kíp mổ ngày đó theo ghi nhớ)
                if (priorityDocId) {
                    const aIsPriority = docA === priorityDocId ? 0 : 1;
                    const bIsPriority = docB === priorityDocId ? 0 : 1;
                    if (aIsPriority !== bIsPriority) return aIsPriority - bIsPriority;
                }

                // Doctor with longest single surgery first
                const aMaxDur = Math.max(...casesA.map(c => parseInt(c.duration, 10) || 0));
                const bMaxDur = Math.max(...casesB.map(c => parseInt(c.duration, 10) || 0));
                if (bMaxDur !== aMaxDur) return bMaxDur - aMaxDur;

                // Doctor with larger total duration
                const aTotalDur = casesA.reduce((sum, c) => sum + (parseInt(c.duration, 10) || 0), 0);
                const bTotalDur = casesB.reduce((sum, c) => sum + (parseInt(c.duration, 10) || 0), 0);
                if (bTotalDur !== aTotalDur) return bTotalDur - aTotalDur;

                return (parseInt(docA, 10) || 0) - (parseInt(docB, 10) || 0);
            });

            // 4. Flatten doctor cases into result
            for (const docId of sortedDocs) {
                bucketResult.push(...docGroups.get(docId));
            }
        }
        return bucketResult;
    };

    const result = [...sortBucket(inHours), ...sortBucket(after16h)];

    surgeries.length = 0;
    surgeries.push(...result);
    return surgeries;
}

// Check if a week is locked (more than 7 days since Monday of that week)
// Only super admin can edit locked weeks
function isWeekLocked(weekMondayStr) {
    if (!weekMondayStr) return false;
    const monday = new Date(weekMondayStr + 'T00:00:00');
    const now = new Date();
    const daysSince = (now - monday) / (1000 * 60 * 60 * 24);
    return daysSince > 7;
}

// Check if current user can edit surgery schedule for a given week
function canEditSurgery(weekMondayStr) {
    const session = Auth.getSession();
    if (!session) return false;
    // Super admin can always edit
    if (session.isSuperAdmin) return true;
    // Check week lock
    if (weekMondayStr && isWeekLocked(weekMondayStr)) return false;
    // Admin or doctor can edit current/future weeks
    if (session.isAdmin) return true;
    const role = session.role || '';
    return role.includes('Bác sĩ') || role.includes('Trưởng khoa') || role.includes('Phó trưởng khoa');
}

const SURGERY_APPROACH_META = {
    mo:     { label: 'Mổ mở',   color: '#A90042', onColor: '#FFFFFF' },
    noisoi: { label: 'Nội soi', color: '#34A357', onColor: '#111542' },
    nsth:   { label: 'NSTH',    color: '#7C4CD5', onColor: '#FFFFFF' },
    robot:  { label: 'Robot',   color: '#333C83', onColor: '#FFFFFF' }
};

const SURGERY_FALLBACK_ATTENDING_COLUMNS = {
    1:  { name: 'TS. BSCKII. Nguyễn Phú Hữu', open: 'DB',  lap: 'DB',  robot: true },
    2:  { name: 'BSCKII. Vũ Khương An',       open: 'DB',  lap: 'DB',  robot: false },
    4:  { name: 'BSCKII. Vũ Ngọc Anh Tuấn',   open: 'DB',  lap: 'DB',  robot: false },
    5:  { name: 'BSCKII. Bùi Hồng Minh Hậu',  open: 'DB',  lap: 'DB',  robot: false, positionNote: 'Phó Trưởng phòng Điều hành (P.KHTH)' },
    6:  { name: 'BSCKII. Võ Chí Nguyện',      open: 'I',   lap: 'I',   robot: false },
    7:  { name: 'ThS. BSCKI. Phạm Vĩnh Phú',  open: 'II',  lap: 'II',  robot: false },
    8:  { name: 'ThS. BSCKI. Giao Hữu Trường Quy', open: 'II', lap: 'II', robot: false },
    9:  { name: 'ThS. BSCKI. Trịnh Hoàng Minh Đức', open: 'II', lap: 'II', robot: false },
    10: { name: 'BSCKI. Trần Như Đức',        open: 'III', lap: 'III', robot: false },
    11: { name: 'BSCKI. Lê Văn Hoan',         open: 'III', lap: 'III', robot: false },
    12: { name: 'BSCKI. Phạm Thị Tuyết Minh', open: 'III', lap: 'III', robot: false }
};

const SurgeryPage = {
    currentWeekStart: null,
    _filterDoctor: 'all',
    _filterType: 'all',
    _selectedDayStr: null,
    _mobileViewMode: 'day', // 'day' | 'week'
    _mobileQuickFilter: 'all', // 'all' | 'mine' | 'robot' | 'yeucau'
    _openApprovalAfterSave: false,
    _addNextAfterSave: false,
    _pendingDvktConfirmed: false,
    _pendingGenericDetailConfirmed: false,
    _pendingDialogOutsideReason: '',
    _dvktDialogMatches: [],
    _dvktDialogContext: null,
    _dvktEscHandler: null,
    _outsideGuardEscHandler: null,
    _detailConfirmEscHandler: null,
    _allExpanded: false,
    _expandedCardIds: new Set(),
    _procedureCatalogCache: null,
    _procedureCatalogIndex: null,
    _procedureCatalogPromise: null,
    _catalogHydratedRenderDone: false,
    _acState: { diagnosis: { items: [], activeIdx: -1 }, method: { items: [], activeIdx: -1 } },
    _docPickerTabs: { mainSurgeon: 'khoa', assistSurgeon1: 'khoa' },
    _docPickerQueries: { mainSurgeon: '', assistSurgeon1: '' },
    _formAssistExpanded: false,

    _ico(name, size = 15, extraClass = '') {
        return (typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg(name, size, extraClass) : '');
    },

    init() {
        const today = new Date();
        const day = today.getDay();
        this.currentWeekStart = new Date(today);
        this.currentWeekStart.setDate(today.getDate() - (day === 0 ? 6 : day - 1));
        this.currentWeekStart.setHours(0, 0, 0, 0);
    },

    _jumpToDate(isoDateStr) {
        if (!isoDateStr || typeof isoDateStr !== 'string') return;
        const parts = isoDateStr.split('T')[0].split('-');
        if (parts.length !== 3) return;
        const target = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        if (isNaN(target.getTime())) return;
        const day = target.getDay();
        this.currentWeekStart = new Date(target);
        this.currentWeekStart.setDate(target.getDate() - (day === 0 ? 6 : day - 1));
        this.currentWeekStart.setHours(0, 0, 0, 0);
        this._selectedDayStr = isoDateStr.split('T')[0];
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    jumpToDate(isoDateStr) {
        return this._jumpToDate(isoDateStr);
    },

    getWeekDates() {
        if (!this.currentWeekStart) this.init();
        return Array.from({ length: 7 }, (_, i) => {
            const d = new Date(this.currentWeekStart);
            d.setDate(this.currentWeekStart.getDate() + i);
            return d;
        });
    },

    getWeekKey() {
        if (!this.currentWeekStart) this.init();
        const d = this.currentWeekStart;
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    dateStr(d) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    fmtDate(d) {
        const days = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
        return `${days[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
    },

    getSurgeries() {
        const all = this.getAllSurgeries();
        const weekDates = this.getWeekDates().map(d => this.dateStr(d));
        // FEAT-337: silently exclude legacy [TEST] sandbox records from real schedule views
        return all.filter(s => s && !s.isTestSandboxCase && weekDates.includes(s.date));
    },

    _matchesQuickFilter(s, quickFilter = this._mobileQuickFilter, sessionStaffId = null) {
        const q = quickFilter || 'all';
        if (q === 'all') return true;
        if (q === 'mine') {
            const sid = Number(sessionStaffId != null ? sessionStaffId : (typeof Auth !== 'undefined' && Auth.getSession ? Auth.getSession()?.staffId : 0)) || 0;
            if (!sid) return false;
            return [s.mainSurgeon, s.assistSurgeon1, s.assistSurgeon2, s.assistSurgeon3, s.assistSurgeon4].some(id => Number(id) === sid);
        }
        if (q === 'robot') {
            return s.surgeryType === 'robot' || s.approachType === 'robot' || Boolean(s.robotCaseId);
        }
        if (q === 'yeucau') {
            return s.surgeryType === 'yeucau';
        }
        return true;
    },

    getFilteredSurgeries(dateStr = null, opts = {}) {
        let list = this.getSurgeries();
        if (dateStr) {
            list = list.filter(s => s.date === dateStr);
        }
        if (this._filterDoctor && this._filterDoctor !== 'all') {
            const docId = parseInt(this._filterDoctor);
            list = list.filter(s => s.mainSurgeon === docId);
        }
        if (this._filterType && this._filterType !== 'all') {
            list = list.filter(s => s.surgeryType === this._filterType);
        }
        if (!(opts && opts.ignoreQuickFilter) && this._mobileQuickFilter && this._mobileQuickFilter !== 'all') {
            const sessionStaffId = Number((typeof Auth !== 'undefined' && Auth.getSession ? Auth.getSession()?.staffId : 0) || 0);
            list = list.filter(s => this._matchesQuickFilter(s, this._mobileQuickFilter, sessionStaffId));
        }
        return list;
    },

    getAllSurgeries() {
        // Migration: move old localStorage data into Store (one-time)
        const legacy = localStorage.getItem('ptdtt_surgeries');
        if (legacy) {
            const items = JSON.parse(legacy);
            if (items.length > 0 && (!Store._data.surgeries || Store._data.surgeries.length === 0)) {
                Store._data.surgeries = items;
                Store.saveCollections(['surgeries']);
            }
            localStorage.removeItem('ptdtt_surgeries');
        }
        return Store._data.surgeries || [];
    },

    saveSurgeries(all) {
        Store._data.surgeries = all;
        return Store.saveCollections(['surgeries']);
    },

    setDoctorFilter(docId) {
        this._filterDoctor = docId;
        if (docId && docId !== 'all' && this._mobileQuickFilter === 'mine') {
            this._mobileQuickFilter = 'all';
        }
        if (typeof Telemetry !== 'undefined') Telemetry.track('filter_use', 'filter_surgery');
        App.renderCurrentPage();
    },

    setTypeFilter(typeKey) {
        this._filterType = typeKey;
        if (typeKey && typeKey !== 'all' && (this._mobileQuickFilter === 'robot' || this._mobileQuickFilter === 'yeucau')) {
            this._mobileQuickFilter = 'all';
        }
        if (typeof Telemetry !== 'undefined') Telemetry.track('filter_use', 'filter_surgery');
        App.renderCurrentPage();
    },

    selectDay(dateStr) {
        this._selectedDayStr = dateStr;
        App.renderCurrentPage();
    },

    setMobileViewMode(mode) {
        this._mobileViewMode = mode;
        App.renderCurrentPage();
    },

    setMobileQuickFilter(q) {
        const nextQ = q || 'all';
        this._mobileQuickFilter = nextQ;
        if (nextQ === 'mine') {
            this._filterDoctor = 'all';
        } else if (nextQ === 'robot' || nextQ === 'yeucau') {
            this._filterType = 'all';
        }
        if (typeof Telemetry !== 'undefined') Telemetry.track('filter_use', 'filter_surgery');
        App.renderCurrentPage();
    },

    toggleMyCasesFilter() {
        this.setMobileQuickFilter(this._mobileQuickFilter === 'mine' ? 'all' : 'mine');
    },

    getActiveMobileFilterCount() {
        return (this._filterDoctor !== 'all' ? 1 : 0)
            + (this._filterType !== 'all' ? 1 : 0)
            + (this._allExpanded ? 1 : 0)
            + (this._mobileViewMode === 'week' ? 1 : 0);
    },

    render() {
        if (!this.currentWeekStart) this.init();
        this.closeBadgeLegend();
        const weekKey = this.getWeekKey();
        const locked = isWeekLocked(weekKey);
        const canEdit = canEditSurgery(weekKey);
        const weekDates = this.getWeekDates();
        const surgeries = this.getSurgeries();
        const filteredSurgeries = this.getFilteredSurgeries();
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayStr = this.dateStr(today);

        // Determine selected day for mobile day-view
        if (!this._selectedDayStr || !weekDates.map(d => this.dateStr(d)).includes(this._selectedDayStr)) {
            const hasToday = weekDates.some(d => this.dateStr(d) === todayStr);
            this._selectedDayStr = hasToday ? todayStr : this.dateStr(weekDates[0]);
        }
        const selectedDayStr = this._selectedDayStr;

        const weekLabel = `${weekDates[0].getDate()}/${weekDates[0].getMonth() + 1} — ${weekDates[6].getDate()}/${weekDates[6].getMonth() + 1}/${weekDates[6].getFullYear()}`;

        // Stats (using filtered collection)
        const totalCases = filteredSurgeries.length;
        const totalUnfiltered = surgeries.length;
        const isFiltered = this._filterDoctor !== 'all' || this._filterType !== 'all' || this._mobileQuickFilter !== 'all';
        const todayCases = filteredSurgeries.filter(s => s.date === todayStr).length;
        const overColCount = filteredSurgeries.filter(s => this.evaluateCaseColumnStatus(s).isOverColumn).length;

        // Doctors for filter dropdown
        const allStaff = Store.getAll('staff') || [];
        const doctors = allStaff.filter(s => (s.role || '').toLowerCase().includes('bác sĩ') || (s.role || '').toLowerCase().includes('trưởng khoa') || (s.role || '').toLowerCase().includes('phó trưởng khoa'));
        const showApproval = typeof SurgeryApprovalPage !== 'undefined' && SurgeryApprovalPage.isFeatureVisibleForCurrentUser();
        const mobileFilterCount = this.getActiveMobileFilterCount();

        return `
        <div id="surgery-page" class="surg-page">
        <div class="surgery-sticky-header">
        <div class="page-header">
            <div>
                <h1 class="page-title">Lịch mổ tuần</h1>
                <p class="page-subtitle">Lịch phẫu thuật khoa PT Đại trực tràng</p>
            </div>
            <div class="surg-header-actions">
                ${showApproval ? `<button class="btn btn-secondary" onclick="App.navigate('surgery-approval')" aria-label="Mở Tab Duyệt mổ tại khoa">
                    ${this._ico('clipboard', 15)} Duyệt mổ khoa
                </button>` : ''}
                <button class="btn btn-secondary" onclick="SurgeryPage.openTrashModal()" title="Thùng rác ca mổ đã hủy (Tự động xóa vĩnh viễn sau 7 ngày)" aria-label="Thùng rác ca mổ đã hủy">
                    ${this._ico('trash', 15)} Thùng rác ${Store.cleanSurgeriesTrash(7).length > 0 ? `<span class="badge badge-danger">${Store.cleanSurgeriesTrash(7).length}</span>` : ''}
                </button>
                <button class="btn btn-secondary" onclick="SurgeryPage.exportTomorrowImage()" aria-label="Xuất danh sách ca mổ ngày mai">
                    ${this._ico('camera', 15)} Xuất DS ngày mai
                </button>
                <button class="btn btn-secondary" onclick="SurgeryPage.exportCustomDateImage()" aria-label="Xuất danh sách ca mổ theo ngày">
                    ${this._ico('calendar', 15)} Xuất theo ngày
                </button>
                <button type="button" id="surg-tutorial-btn" class="btn btn-secondary" onclick="if(typeof SurgeryTutorial!=='undefined')SurgeryTutorial.start({force:true})" title="Xem hướng dẫn nhập liệu Lịch mổ tuần (3 bước)" aria-label="Xem hướng dẫn nhập liệu Lịch mổ tuần">
                    ${this._ico('help-circle', 15)} Hướng dẫn
                </button>
                ${canEdit ? `<button class="btn btn-primary" onclick="SurgeryPage.openForm(null, '${selectedDayStr}')" aria-label="Thêm ca phẫu thuật mới">
                    ${Utils.plusIcon()} Thêm ca mổ
                </button>` : ''}
            </div>
            <div class="surg-mobile-hdr-tools">
                ${canEdit ? `<button type="button" class="surg-mobile-primary-btn" onclick="SurgeryPage.openForm(null, '${selectedDayStr}')" aria-label="Thêm ca phẫu thuật mới">＋ Thêm ca</button>` : ''}
                <button type="button" class="surg-mobile-more-btn" id="surg-mobile-more-btn" onclick="SurgeryPage.openMobileToolsSheet()" aria-label="Tiện ích lịch mổ tuần" title="Tiện ích">⋮</button>
            </div>
        </div>

        ${locked ? `<div class="surg-locked-banner">
            ${this._ico('lock', 15)} <strong>Tuần này đã bị khoá</strong> — Dữ liệu lịch mổ sau 1 tuần không thể chỉnh sửa. Chỉ Super Admin mới có thể mở khoá.
        </div>` : ''}

        <div class="surgery-controls">
            <div class="calendar-nav">
                <button class="btn-icon" onclick="SurgeryPage.prevWeek()" aria-label="Xem lịch mổ tuần trước">${Utils.chevronLeft()}</button>
                <span class="calendar-month-label">${weekLabel}</span>
                <button class="btn-icon" onclick="SurgeryPage.nextWeek()" aria-label="Xem lịch mổ tuần sau">${Utils.chevronRight()}</button>
                <button class="btn btn-secondary btn-sm" onclick="SurgeryPage.thisWeek()" aria-label="Xem lịch mổ tuần này">Tuần này</button>
                <button type="button" id="surg-mobile-filter-btn" class="btn btn-secondary btn-sm surg-mobile-filter-btn ${mobileFilterCount > 0 ? 'has-active' : ''}" onclick="SurgeryPage.openMobileFilterSheet()" aria-label="Mở bộ lọc và chế độ xem">
                    ${this._ico('sliders', 15)} Lọc${mobileFilterCount > 0 ? ` (${mobileFilterCount})` : ''}
                </button>
            </div>
            <div class="surgery-filters-bar">
                <button type="button" id="surg-desktop-mine-btn" class="btn btn-secondary btn-sm surg-mine-toggle-btn ${this._mobileQuickFilter === 'mine' ? 'active' : ''}" aria-pressed="${this._mobileQuickFilter === 'mine' ? 'true' : 'false'}" onclick="SurgeryPage.toggleMyCasesFilter()" aria-label="Lọc nhanh các ca mổ của tôi (mổ chính và phụ mổ)">${this._ico('user', 14)} Ca của tôi</button>
                <div class="surgery-filter-group">
                    <label class="surgery-filter-label" for="surg-filter-doc">${this._ico('search', 14)} BS mổ chính:</label>
                    <select id="surg-filter-doc" class="form-select form-select-sm surgery-filter-select" onchange="SurgeryPage.setDoctorFilter(this.value)" aria-label="Lọc theo bác sĩ mổ chính">
                        <option value="all" ${this._filterDoctor === 'all' ? 'selected' : ''}>Tất cả bác sĩ</option>
                        ${doctors.map(d => `<option value="${d.id}" ${String(this._filterDoctor) === String(d.id) ? 'selected' : ''}>${d.name}</option>`).join('')}
                    </select>
                </div>
                <div class="surgery-filter-group">
                    <label class="surgery-filter-label" for="surg-filter-type">${this._ico('filter', 14)} Loại mổ:</label>
                    <select id="surg-filter-type" class="form-select form-select-sm surgery-filter-select" onchange="SurgeryPage.setTypeFilter(this.value)" aria-label="Lọc theo loại phẫu thuật">
                        <option value="all" ${this._filterType === 'all' ? 'selected' : ''}>Tất cả loại mổ</option>
                        ${Object.entries(SURGERY_TYPES).map(([k, t]) => `<option value="${k}" ${this._filterType === k ? 'selected' : ''}>${t.label}</option>`).join('')}
                    </select>
                </div>
                <button class="btn btn-secondary btn-sm" onclick="SurgeryPage.toggleAllCards()" id="surgery-toggle-btn" title="Thu gọn / Mở rộng tất cả" aria-label="Thu gọn hoặc mở rộng tất cả thẻ ca mổ">
                    <span id="surgery-toggle-icon">${this._ico('folder', 14)}</span> <span id="surgery-toggle-text">${this._allExpanded ? 'Thu gọn' : 'Mở rộng'}</span>
                </button>
            </div>
        </div>

        <!-- MOBILE DAY PICKER BAR -->
        <div class="surgery-mobile-day-picker">
            <div class="surgery-mobile-view-toggle">
                <button type="button" class="surg-view-btn ${this._mobileViewMode === 'day' ? 'active' : ''}" onclick="SurgeryPage.setMobileViewMode('day')">
                    ${this._ico('calendar', 14)} Xem theo ngày
                </button>
                <button type="button" class="surg-view-btn ${this._mobileViewMode === 'week' ? 'active' : ''}" onclick="SurgeryPage.setMobileViewMode('week')">
                    ${this._ico('bar-chart', 14)} Xem bảng tuần
                </button>
            </div>
            <div class="surgery-day-pills-row">
                ${weekDates.map(d => {
                    const ds = this.dateStr(d);
                    const isSelected = ds === selectedDayStr;
                    const isToday = ds === todayStr;
                    const daySurgeries = this.getFilteredSurgeries(ds);
                    const dayName = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][d.getDay()];
                    return `
                    <button type="button" class="surgery-day-pill ${isSelected ? 'active' : ''} ${isToday ? 'today' : ''}" onclick="SurgeryPage.selectDay('${ds}')" aria-label="${dayName} ${d.getDate()}/${d.getMonth()+1}, ${daySurgeries.length} ca">
                        <span class="surg-pill-name">${dayName}</span>
                        <span class="surg-pill-date">${d.getDate()}/${d.getMonth()+1}</span>
                        <span class="surg-pill-badge ${daySurgeries.length > 0 ? 'has-cases' : ''}">${daySurgeries.length}</span>
                    </button>`;
                }).join('')}
            </div>
            <div class="surg-mobile-quick-filters" role="group" aria-label="Lọc nhanh ca mổ">
                ${[
                    { key: 'all', label: 'Tất cả' },
                    { key: 'mine', label: `${this._ico('user', 14)} Ca của tôi` },
                    { key: 'robot', label: `${this._ico('bot', 14)} Robot` },
                    { key: 'yeucau', label: `${this._ico('sparkles', 14)} Yêu cầu` }
                ].map(q => `<button type="button" class="surg-qfilter-pill ${this._mobileQuickFilter === q.key ? 'active' : ''}" data-surg-qfilter="${q.key}" onclick="SurgeryPage.setMobileQuickFilter('${q.key}')">${q.label}</button>`).join('')}
                <button type="button" id="surg-mobile-summary-toggle" class="surg-qfilter-pill surg-summary-pill-btn" onclick="SurgeryPage.openMobileSummarySheet()" aria-label="Xem thống kê tổng tuần và chú giải vượt cột">
                    ${this._ico('bar-chart', 14)} Tuần: ${totalCases}${isFiltered ? `/${totalUnfiltered}` : ''} ca
                </button>
                ${overColCount > 0 ? `<button type="button" id="surg-mobile-overcol-pill" class="surg-qfilter-pill surg-overcol-count-pill" onclick="SurgeryPage.openMobileSummarySheet()" aria-label="${overColCount} ca vượt cột — mở tổng kết và chú giải">
                    <span class="surg-overcol-badge is-legend" aria-hidden="true">!</span> ${overColCount} ca vượt cột
                </button>` : ''}
            </div>
        </div>

        <div class="surgery-summary-panel">
            <div class="surgery-summary-chips">
                <span class="surg-sum-group-label">Loại mổ</span>
                ${Object.entries(SURGERY_TYPES).map(([key, t]) => {
                    const cnt = filteredSurgeries.filter(s => s.surgeryType === key).length;
                    return `<div class="surgery-summary-chip">
                                <span class="surgery-summary-dot" style="background:${t.color}"></span>
                                <span class="surgery-summary-label">${t.label}</span>
                                <span class="surgery-summary-count">${cnt}</span>
                            </div>`;
                }).join('')}
                <span class="surg-sum-divider" aria-hidden="true"></span>
                <span class="surg-sum-group-label">Đường mổ</span>
                ${[
                    { key: 'mo', label: 'Mổ mở', color: Utils.cssVar('--surgery-mo') || '#A90042' },
                    { key: 'noisoi', label: 'Nội soi', color: Utils.cssVar('--surgery-noisoi') || '#34A357' },
                    { key: 'nsth', label: 'NSTH', color: Utils.cssVar('--surgery-nsth') || '#7C4CD5' }
                ].map(a => {
                    const cnt = filteredSurgeries.filter(s => s.approachType === a.key).length;
                    return `<div class="surgery-summary-chip">
                                <span class="surgery-summary-dot" style="background:${a.color}"></span>
                                <span class="surgery-summary-label">${a.label}</span>
                                <span class="surgery-summary-count">${cnt}</span>
                            </div>`;
                }).join('')}
                <span class="surg-sum-divider" aria-hidden="true"></span>
                <div class="surgery-summary-chip surgery-summary-total">
                    <span class="surgery-summary-label"><strong>${isFiltered ? 'Tổng đã lọc' : 'Tổng tuần'}</strong></span>
                    <span class="surgery-summary-count"><strong>${totalCases}</strong>${isFiltered ? `<span style="font-size:0.7rem;font-weight:400;opacity:0.75;margin-left:3px;">/${totalUnfiltered}</span>` : ''}</span>
                </div>
            </div>
            <div class="surg-legend-bar">
                ${overColCount > 0 ? `<button type="button" id="surg-overcol-count-pill" class="surg-overcol-count-pill" onclick="SurgeryPage.toggleBadgeLegend(event)" aria-label="${overColCount} ca vượt cột — mở chú giải"><span class="surg-overcol-badge is-legend" aria-hidden="true">!</span> ${overColCount} ca vượt cột</button>` : ''}
                <button type="button" id="surg-legend-btn" class="surg-legend-btn" aria-expanded="false" aria-controls="surg-legend-popover" onclick="SurgeryPage.toggleBadgeLegend(event)">
                    ${this._ico('info', 14)} Chú giải
                </button>
                <div id="surg-legend-popover" class="surg-legend-popover" role="dialog" aria-label="Chú giải badge lịch mổ tuần" hidden>
                    ${this._renderBadgeLegendHtml()}
                </div>
            </div>
        </div>
        </div><!-- end .surgery-sticky-header -->

        <!-- MOBILE DAY FOCUS VIEW (Active when _mobileViewMode === 'day' on mobile) -->
        <div class="surgery-mobile-day-view ${this._mobileViewMode === 'day' ? 'active' : ''}">
            ${(() => {
                const selDateObj = weekDates.find(d => this.dateStr(d) === selectedDayStr) || weekDates[0];
                const rawDaySurgeries = this.getFilteredSurgeries(selectedDayStr, { ignoreQuickFilter: true });
                const daySurgeries = sortSurgeries(this.getFilteredSurgeries(selectedDayStr), selDateObj);
                const dayNameLong = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][selDateObj.getDay()];
                return `
                <div class="surg-day-focus-card card">
                    <div class="surg-day-focus-header">
                        <div>
                            <div class="surg-day-focus-title">${this._ico('calendar', 15)} ${dayNameLong} — ${selDateObj.getDate()}/${selDateObj.getMonth() + 1}/${selDateObj.getFullYear()}</div>
                            <div class="surg-day-focus-subtitle">${daySurgeries.length} ca phẫu thuật ${this._mobileQuickFilter !== 'all' ? `(lọc từ ${rawDaySurgeries.length} ca)` : (this._filterDoctor !== 'all' ? '(đã lọc theo BS)' : '')}</div>
                        </div>
                        ${canEdit ? `<button class="btn btn-primary btn-sm" onclick="SurgeryPage.openForm(null,'${selectedDayStr}')">+ Thêm ca</button>` : ''}
                    </div>
                    <div class="surg-day-focus-list">
                        ${daySurgeries.length ? daySurgeries.map((s, idx) => {
                            const typeInfo = SURGERY_TYPES[s.surgeryType] || SURGERY_TYPES.chuongtrinh;
                            const mainDocName = Utils.getStaffName(s.mainSurgeon);
                            const assistNames = [s.assistSurgeon1, s.assistSurgeon2, s.assistSurgeon3, s.assistSurgeon4]
                                .filter(Boolean)
                                .map(aid => Utils.getStaffName(aid))
                                .filter(Boolean);
                            const assistText = assistNames.length ? assistNames.join(', ') : '';
                            const clinicalText = [s.diagnosis, s.method].filter(Boolean).join(' · ');
                            const robotSysBadge = SurgeryPage._renderRobotSystemSlotBadge(s);
                            return `
                            <div class="surgery-card surgery-expanded surg-mobile-full-card" data-surgery-id="${s.id}" role="button" tabindex="0" onclick="SurgeryPage.viewDetail(${s.id})">
                                <div class="surg-mc-top">
                                    <div class="surg-mc-top-left">
                                        <span class="surgery-card-order">${idx + 1}</span>
                                        <span class="surgery-card-type-tag" style="background:${typeInfo.color};color:${typeInfo.onColor}">${typeInfo.label}</span>
                                        ${SurgeryPage._renderAfter16hBadge(s)}
                                        ${robotSysBadge}
                                        ${SurgeryPage._renderRobotCardDvktBadgeHtml(s)}
                                    </div>
                                </div>
                                <div class="surg-mc-mid">
                                    <div class="surg-mc-patient">${Utils.normalizePatientName(s.patientName)} <span class="surgery-card-yob">${s.birthYear ? `(${s.birthYear})` : ''}</span>${SurgeryPage._renderOverColumnWarningBadge(s)}</div>
                                    ${clinicalText ? `<div class="surg-mc-clinical">${Utils.escapeHtml(clinicalText)}</div>` : ''}
                                </div>
                                <div class="surg-mc-bottom">
                                    <div class="surg-mc-surgeon">${this._ico('stethoscope', 14)} <strong>${mainDocName}</strong>${assistText ? ` · Phụ: ${Utils.escapeHtml(assistText)}` : ''}${s.duration ? ` · ${this._ico('clock', 13)} ${s.duration}p` : ''}</div>
                                    <button type="button" class="surg-card-more-btn" data-surg-more="${s.id}" onclick="event.stopPropagation();SurgeryPage.openMobileCardSheet(${s.id})" aria-label="Thao tác ca mổ ${Utils.escapeHtml(s.patientName || '')}">⋮</button>
                                </div>
                            </div>`;
                        }).join('') : `<div class="surgery-empty">Không có ca mổ phù hợp trong ngày này</div>`}
                    </div>
                </div>`;
            })()}
        </div>

        <div class="surgery-scroll-zone ${this._mobileViewMode === 'day' ? 'mobile-hidden' : ''}">
        <div class="surgery-week-grid">
            ${weekDates.map(d => {
            const ds = this.dateStr(d);
            const isToday = d.getTime() === today.getTime();
            const daySurgeries = sortSurgeries(this.getFilteredSurgeries(ds), d);

            return `
                <div class="surgery-day ${isToday ? 'today' : ''} ${d.getDay() === 0 || d.getDay() === 6 ? 'weekend' : ''}">
                    <div class="surgery-day-header">
                        <span class="surgery-day-name">${this.fmtDate(d)}</span>
                        <span class="surgery-day-count">${daySurgeries.length} ca</span>
                    </div>
                    <div class="surgery-day-body">
                        ${daySurgeries.length ? daySurgeries.map((s, idx) => {
                const typeInfo = SURGERY_TYPES[s.surgeryType] || SURGERY_TYPES.chuongtrinh;
                const approachLabel = (s.surgeryType === 'robot' && s.approachType === 'robot')
                    ? ''
                    : (({ mo: 'Mổ mở', noisoi: 'Nội soi', nsth: 'NSTH', robot: 'Robot' })[s.approachType] || '');
                const isCardExpanded = Boolean(this._allExpanded || (this._expandedCardIds && this._expandedCardIds.has(String(s.id))));
                const desktopRobotSysBadge = SurgeryPage._renderRobotSystemSlotBadge(s);
                return `
                            <div class="surgery-card ${isCardExpanded ? 'surgery-expanded' : 'surgery-compact'}" data-surgery-id="${s.id}" role="button" tabindex="0" onclick="SurgeryPage.toggleCard(this, event)">
                                <div class="surgery-card-compact-row">
                                    <span class="surgery-card-order">${idx + 1}</span>
                                    <span class="surgery-type-dot" style="background:${typeInfo.color}" title="${typeInfo.label}"></span>
                                    <span class="surgery-card-compact-name">${Utils.normalizePatientName(s.patientName)}</span>
                                    <span class="surgery-card-yob">${s.birthYear ? `(${s.birthYear})` : ''}</span>
                                    ${SurgeryPage._renderAfter16hBadge(s)}
                                    ${SurgeryPage._renderOverColumnWarningBadge(s)}
                                </div>
                                ${desktopRobotSysBadge ? `<div class="surg-card-robot-line">${desktopRobotSysBadge}</div>` : ''}
                                <div class="surgery-card-detail">
                                    <div class="surgery-card-meta-row">
                                        <span class="surgery-card-type-tag" style="background:${typeInfo.color};color:${typeInfo.onColor}">${typeInfo.label}</span>
                                        ${approachLabel ? `<span class="surgery-card-approach-tag">${approachLabel}</span>` : ''}
                                        ${SurgeryPage._renderRobotCardDvktBadgeHtml(s)}
                                    </div>
                                    ${s.duration ? `<div class="surg-card-duration">${this._ico('clock', 13)} ${s.duration} phút</div>` : ''}
                                    ${s.diagnosis ? `<div class="surgery-card-diagnosis">${this._ico('clipboard', 13)} ${Utils.escapeHtml(s.diagnosis)}</div>` : ''}
                                    ${s.method ? `<div class="surgery-card-method">${this._ico('activity', 13)} ${Utils.escapeHtml(s.method)}</div>` : ''}
                                    <div class="surgery-card-footer">
                                        <span class="surgery-card-surgeons">${this._ico('stethoscope', 13)} ${Utils.getStaffName(s.mainSurgeon)}${[s.assistSurgeon1, s.assistSurgeon2, s.assistSurgeon3, s.assistSurgeon4].filter(Boolean).length ? ' / Phụ: ' + [s.assistSurgeon1, s.assistSurgeon2, s.assistSurgeon3, s.assistSurgeon4].filter(Boolean).map(aid => Utils.getStaffName(aid)).join(', ') : ''}</span>
                                    </div>
                                    ${canEdit ? `<div class="surg-card-actions">
                                        <button class="btn btn-secondary btn-sm btn-card-action" aria-label="Sửa ca mổ của bệnh nhân ${Utils.normalizePatientName(s.patientName)}" onclick="event.stopPropagation();SurgeryPage.openForm(${s.id})">${this._ico('edit', 13)} Sửa</button>
                                        <button class="btn btn-secondary btn-sm btn-card-action" aria-label="Xem chi tiết ca mổ của bệnh nhân ${Utils.normalizePatientName(s.patientName)}" onclick="event.stopPropagation();SurgeryPage.viewDetail(${s.id})">${this._ico('search', 13)} Chi tiết</button>
                                        <button class="btn btn-secondary btn-sm btn-card-action-danger" aria-label="Xoá ca mổ của bệnh nhân ${Utils.normalizePatientName(s.patientName)}" onclick="event.stopPropagation();SurgeryPage.deleteSurgery(${s.id})">${this._ico('trash', 13)} Xoá</button>
                                    </div>` : `<div class="surg-card-actions-single">
                                        <button class="btn btn-secondary btn-sm btn-card-action" aria-label="Xem chi tiết ca mổ của bệnh nhân ${Utils.normalizePatientName(s.patientName)}" onclick="event.stopPropagation();SurgeryPage.viewDetail(${s.id})">${this._ico('search', 13)} Chi tiết</button>
                                    </div>`}
                                </div>
                            </div>`;
            }).join('') : `<div class="surgery-empty">Không có ca mổ</div>`}
                        ${canEdit ? `<button class="surgery-add-btn" aria-label="Thêm ca mổ mới cho ngày ${this.fmtDate(d)}" onclick="SurgeryPage.openForm(null,'${ds}')">+ Thêm ca</button>` : ''}
                    </div>
                </div>`;
        }).join('')}
        </div>
        </div><!-- end .surgery-scroll-zone -->
        </div>
        `;
    },

    // Navigation
    prevWeek() {
        this.currentWeekStart.setDate(this.currentWeekStart.getDate() - 7);
        App.renderCurrentPage();
    },
    nextWeek() {
        this.currentWeekStart.setDate(this.currentWeekStart.getDate() + 7);
        App.renderCurrentPage();
    },
    thisWeek() {
        this.currentWeekStart = null;
        this.init();
        App.renderCurrentPage();
    },

    // Card expand/collapse
    toggleCard(el, event) {
        event.stopPropagation();
        el.classList.toggle('surgery-compact');
        const expanded = el.classList.toggle('surgery-expanded');
        const sid = el.getAttribute('data-surgery-id');
        if (sid && this._expandedCardIds) {
            if (expanded) this._expandedCardIds.add(String(sid));
            else this._expandedCardIds.delete(String(sid));
        }
    },

    toggleAllCards() {
        const cards = document.querySelectorAll('.surgery-week-grid .surgery-card');
        const allExpanded = cards.length > 0 && [...cards].every(c => c.classList.contains('surgery-expanded'));
        this._allExpanded = !allExpanded;
        if (!this._allExpanded && this._expandedCardIds) {
            this._expandedCardIds.clear();
        }
        cards.forEach(c => {
            if (allExpanded) {
                c.classList.add('surgery-compact');
                c.classList.remove('surgery-expanded');
            } else {
                c.classList.remove('surgery-compact');
                c.classList.add('surgery-expanded');
                const sid = c.getAttribute('data-surgery-id');
                if (sid && this._expandedCardIds) this._expandedCardIds.add(String(sid));
            }
        });
        const icon = document.getElementById('surgery-toggle-icon');
        const text = document.getElementById('surgery-toggle-text');
        if (icon && text) {
            icon.innerHTML = this._ico('folder', 14);
            text.textContent = allExpanded ? 'Mở rộng' : 'Thu gọn';
        }
    },

    // ===== STATS HELPERS =====
    getWeeklyStats() {
        const weekDates = this.getWeekDates().map(d => this.dateStr(d));
        const surgeries = this.getAllSurgeries().filter(s => !s.isTestSandboxCase && weekDates.includes(s.date));
        const stats = { total: surgeries.length };
        Object.keys(SURGERY_TYPES).forEach(k => {
            stats[k] = surgeries.filter(s => s.surgeryType === k).length;
        });
        return stats;
    },

    getDailyStats() {
        const all = this.getAllSurgeries();
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const todaySurgeries = all.filter(s => !s.isTestSandboxCase && s.date === today);
        const stats = { total: todaySurgeries.length };
        Object.keys(SURGERY_TYPES).forEach(k => {
            stats[k] = todaySurgeries.filter(s => s.surgeryType === k).length;
        });
        return stats;
    },

    getMonthlyStats() {
        const all = this.getAllSurgeries();
        const now = new Date();
        const month = now.getMonth();
        const year = now.getFullYear();
        const monthSurgeries = all.filter(s => {
            if (s.isTestSandboxCase) return false;
            const d = new Date(s.date);
            return d.getMonth() === month && d.getFullYear() === year;
        });
        const stats = { total: monthSurgeries.length };
        Object.keys(SURGERY_TYPES).forEach(k => {
            stats[k] = monthSurgeries.filter(s => s.surgeryType === k).length;
        });
        return stats;
    },

    _formatDetailTimestamp(actor) {
        if (!actor) return '—';
        if (typeof actor === 'string') return Utils.escapeHtml(actor.trim() || '—');
        if (typeof actor !== 'object') return '—';
        const name = String(actor.name || actor.username || '').trim();
        const rawAt = actor.at || actor.timestamp || actor.date || '';
        let timeStr = '';
        if (rawAt) {
            const dt = new Date(rawAt);
            if (!Number.isNaN(dt.getTime())) {
                const pad = n => String(n).padStart(2, '0');
                timeStr = `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
            }
        }
        if (!name && !timeStr) return '—';
        if (name && timeStr) return `${Utils.escapeHtml(name)} · <span class="cdm-tabular">${timeStr}</span>`;
        return Utils.escapeHtml(name || timeStr);
    },

    _formatAdmissionSource(src, docName) {
        const key = String(src || '').trim().toLowerCase();
        if (!key) return '—';
        if (key === 'tai_khoa') return 'Tại khoa';
        if (key === 'cap_cuu') return 'Cấp cứu';
        if (key === 'phong_kham') {
            const d = String(docName || '').trim();
            return d ? `Phòng khám · BS cho nhập: ${Utils.escapeHtml(d)}` : 'Phòng khám';
        }
        return Utils.escapeHtml(String(src));
    },

    _formatWardRoom(room) {
        const r = String(room || '').trim();
        if (!r) return '—';
        if (r === 'ngoai_tru' || r.toLowerCase() === 'ngoại trú') return 'Ngoại trú';
        return /^p/i.test(r) ? Utils.escapeHtml(r) : `P.${Utils.escapeHtml(r)}`;
    },

    _buildCaseSummaryText(s, linkedRc = null) {
        if (!s) return '';
        const isRobot = s.approachType === 'robot' || s.surgeryType === 'robot';
        const typeInfo = SURGERY_TYPES[s.surgeryType] || SURGERY_TYPES.chuongtrinh;
        const approachMap = { mo: 'Mổ mở', noisoi: 'Nội soi', nsth: 'Nội soi tiêu hoá', robot: 'Robot' };
        const approachLabel = approachMap[s.approachType] || '—';
        const gender = String(s.gender || s.patientGender || (linkedRc && linkedRc.gender) || '').trim();
        const rInfo = isRobot ? this._getRobotSystemSlotInfo(s) : null;
        const slotTag = isRobot
            ? (rInfo && rInfo.sys ? `${rInfo.sysLabel || (rInfo.sys === 'H' ? 'Hinotori' : 'Da Vinci')}${rInfo.slot ? ' · ' + rInfo.slot : ''}` : (s.robotCaseSlot || 'Robot'))
            : ((s.surgeryType === 'yeucau' && s.isAfter16h) ? '>16g' : (s.isFirstCase ? 'Ca 1 (Đầu giờ)' : ''));

        // Resolve DVKT code + official name
        let dvktLine = '';
        if (isRobot) {
            const rDvkt = this.resolveRobotDvktForCase(s);
            if (rDvkt && rDvkt.dvktEntryId && rDvkt.dvktEntryId !== 'OUTSIDE_CATALOG') {
                const codeStr = rDvkt.dvktCode || (Array.isArray(rDvkt.dvktCodes) && rDvkt.dvktCodes[0]) || s.dvktCode || '';
                dvktLine = [codeStr, rDvkt.dvktOfficialName || ''].filter(Boolean).join(' — ');
            } else if (s.dvktEntryId && String(s.dvktEntryId).toUpperCase() !== 'OUTSIDE_CATALOG' && (s.dvktCode || s.dvktOfficialName)) {
                dvktLine = [s.dvktCode || '', s.dvktOfficialName || s.dvktEntryId].filter(Boolean).join(' — ');
            }
        } else if (s.approachType === 'mo' || s.approachType === 'noisoi') {
            const eidRaw = String(s.dvktEntryId || '').trim();
            if (eidRaw && eidRaw.toUpperCase() !== 'OUTSIDE_CATALOG') {
                const idx = this._getProcedureCatalogIndex();
                const entry = (idx && eidRaw) ? idx.byId.get(eidRaw) : null;
                const codeStr = String(s.dvktCode || (entry && Array.isArray(entry.dvktCodes) && entry.dvktCodes[0]) || '').trim();
                const offName = String(s.dvktOfficialName || (entry && entry.officialName) || '').trim();
                dvktLine = [codeStr, offName].filter(Boolean).join(' — ');
            }
        }

        const assists = [s.assistSurgeon1];
        if (isRobot) assists.push(s.assistSurgeon2, s.assistSurgeon3, s.assistSurgeon4);
        const assistNames = assists
            .map((sid, i) => sid ? `Phụ ${i + 1}: ${Utils.getStaffName(sid) || '—'}` : '')
            .filter(Boolean);

        // Strict Zero-PHI allowlist: NEVER include phone
        const lines = [
            `TÓM TẮT CA MỔ — ${Utils.formatDate(s.date)}`,
            `BN: ${Utils.normalizePatientName(s.patientName || '')}${s.birthYear ? ` (${s.birthYear})` : ''}${gender ? ` · ${gender}` : ''}`,
            `Loại: ${typeInfo.label} · Đường mổ: ${approachLabel}${slotTag ? ` · ${slotTag}` : ''}${s.duration ? ` · ${s.duration} phút` : ''}`,
            `Chẩn đoán: ${String(s.diagnosis || '—').trim()}`,
            `Phương pháp PT: ${String(s.method || '—').trim()}`,
        ];
        if (dvktLine) lines.push(`DVKT: ${dvktLine}`);
        lines.push(`PTV chính: ${s.mainSurgeon ? (Utils.getStaffName(s.mainSurgeon) || '—') : '—'}`);
        if (assistNames.length) lines.push(`Phụ mổ: ${assistNames.join(', ')}`);
        if (s.notes && String(s.notes).trim()) lines.push(`Ghi chú: ${String(s.notes).trim()}`);
        return lines.join('\n');
    },

    async copyCaseSummary(id, btnEl) {
        const s = this.getAllSurgeries().find(x => String(x.id) === String(id));
        if (!s) return;
        const linkedRc = (s.robotCaseId && typeof RobotSchedulePage !== 'undefined' && typeof RobotSchedulePage._findCase === 'function')
            ? RobotSchedulePage._findCase(s.robotCaseId)
            : null;
        const text = this._buildCaseSummaryText(s, linkedRc);
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            const targetBtn = btnEl || document.querySelector(`[data-cdm-copy-surgery="${s.id}"]`);
            if (targetBtn && typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.flashCopied === 'function') {
                MotionPrimitives.flashCopied(targetBtn);
            }
            Toast.success('Đã sao chép tóm tắt ca (không kèm SĐT)');
        } catch (err) {
            Toast.error('Không thể sao chép tự động. Vui lòng thử lại.');
        }
    },

    // View detail / edit
    viewDetail(id) {
        const all = this.getAllSurgeries();
        const s = all.find(x => String(x.id) === String(id));
        if (!s) return;
        const canEdit = canEditSurgery(s.date ? s.date.substring(0, 10) : this.getWeekKey());
        const typeInfo = SURGERY_TYPES[s.surgeryType] || SURGERY_TYPES.chuongtrinh;
        const colEval = this.evaluateCaseColumnStatus(s);
        const isRobot = s.approachType === 'robot' || s.surgeryType === 'robot';
        const approachLabel = ({ mo: 'Mổ mở', noisoi: 'Nội soi', nsth: 'Nội soi tiêu hoá', robot: 'Robot' })[s.approachType] || '—';
        const linkedRc = (s.robotCaseId && typeof RobotSchedulePage !== 'undefined' && typeof RobotSchedulePage._findCase === 'function')
            ? RobotSchedulePage._findCase(s.robotCaseId)
            : null;

        const genderRaw = String(s.gender || s.patientGender || (linkedRc && linkedRc.gender) || '').trim();
        const genderLabel = genderRaw || 'Chưa rõ';
        const genderCls = genderRaw.toLowerCase() === 'nam' ? 'is-male' : (genderRaw.toLowerCase() === 'nữ' ? 'is-female' : 'is-unknown');
        const rInfo = this._getRobotSystemSlotInfo(s);
        const rSysTxt = rInfo.isRobot
            ? (rInfo.sys ? (rInfo.sysLabel || (rInfo.sys === 'H' ? 'Hinotori' : 'Da Vinci')) : 'Chưa chọn máy')
            : '';
        const rFullTxt = rInfo.isRobot ? (rInfo.slot ? `${rSysTxt} · ${rInfo.slot}` : rSysTxt) : '';
        const rCls = rInfo.sys ? `surg-robot-sys-badge--${rInfo.sys.toLowerCase()}` : 'surg-robot-sys-badge--unset';

        const wardRoomVal = s.wardRoom || (linkedRc && linkedRc.wardRoom) || '';
        const admSrcVal = s.admissionSource || (linkedRc && linkedRc.admissionSource) || '';
        const admDocVal = s.admittingDoctorName || (linkedRc && linkedRc.admittingDoctorName) || '';
        const phoneVal = String(s.phone || (linkedRc && linkedRc.phone) || '').trim();
        const safeTel = phoneVal.replace(/[^0-9+]/g, '');

        // Resolve DVKT (with monospace code + official name)
        let dvktLabel = 'Mã DVKT BVBD';
        let dvktValueHtml = '—';
        if (isRobot) {
            dvktLabel = 'Mã DVKT Robot BVBD';
            const rDvkt = this.resolveRobotDvktForCase(s);
            if (rDvkt.dvktEntryId && rDvkt.dvktEntryId !== 'OUTSIDE_CATALOG') {
                const idx = this._getProcedureCatalogIndex();
                const entry = (idx && rDvkt.dvktEntryId) ? idx.byId.get(rDvkt.dvktEntryId) : null;
                const codeStr = String(s.dvktCode || rDvkt.dvktCode || (entry && Array.isArray(entry.dvktCodes) && entry.dvktCodes[0]) || '').trim();
                const codeBadge = codeStr ? `<code class="cdm-code-pill">${Utils.escapeHtml(codeStr)}</code> ` : '';
                dvktValueHtml = `${codeBadge}${Utils.escapeHtml(rDvkt.dvktOfficialName || '')} (${Utils.escapeHtml(rDvkt.procedureClass || 'PT-ĐB')})`;
            } else if (s.dvktEntryId && String(s.dvktEntryId).toUpperCase() !== 'OUTSIDE_CATALOG' && (s.dvktCode || s.dvktOfficialName)) {
                const codeStr = String(s.dvktCode || '').trim();
                const codeBadge = codeStr ? `<code class="cdm-code-pill">${Utils.escapeHtml(codeStr)}</code> ` : '';
                dvktValueHtml = `${codeBadge}${Utils.escapeHtml(s.dvktOfficialName || s.dvktEntryId)} (${Utils.escapeHtml(s.procedureClass || 'PT-ĐB')})`;
            } else {
                dvktValueHtml = '<span class="surg-rbt-dvkt-pill is-pending">Ngoài 8 mã Hinotori · BCN duyệt sau</span>';
            }
        } else if (s.approachType === 'nsth') {
            dvktValueHtml = '<span class="cdm-muted">Nội soi tiêu hóa — không áp dụng danh mục PT</span>';
        } else if ((s.approachType === 'mo' || s.approachType === 'noisoi') && (s.dvktEntryId || s.dvktOfficialName || s.dvktCode)) {
            const eidRaw = String(s.dvktEntryId || '').trim();
            const isOut = eidRaw.toUpperCase() === 'OUTSIDE_CATALOG';
            const idx = this._getProcedureCatalogIndex();
            const entry = (!isOut && idx && eidRaw) ? idx.byId.get(eidRaw) : null;
            const codeStr = String(s.dvktCode || (entry && Array.isArray(entry.dvktCodes) && entry.dvktCodes[0]) || '').trim();
            const offName = String(s.dvktOfficialName || (entry && entry.officialName) || '').trim();
            const cls = String(s.procedureClass || (entry && entry.procedureClass) || '').trim();
            const clsClean = (cls && cls !== 'unclassified') ? cls : '';
            const outReason = String(s.dvktOutsideReason || '').trim();
            if (isOut) {
                dvktValueHtml = `<span class="surg-rbt-dvkt-pill is-pending">Ngoài danh mục BVBD · BCN duyệt sau</span>${outReason ? `<div class="surg-outside-reason-note">Lý do: ${Utils.escapeHtml(outReason)}</div>` : ''}`;
            } else if (offName || codeStr) {
                const codeBadge = codeStr ? `<code class="cdm-code-pill">${Utils.escapeHtml(codeStr)}</code> ` : '';
                dvktValueHtml = `${codeBadge}${Utils.escapeHtml(offName)}${clsClean ? ` (${Utils.escapeHtml(clsClean)})` : ''}`;
            }
        }

        const isApprovalEnabled = (typeof SurgeryApprovalPage !== 'undefined' && SurgeryApprovalPage.isCaseApprovalEnabled(s));
        const hasRobotLink = Boolean(s.robotCaseId);
        const isNsSync = (s.robotSyncMeta && s.robotSyncMeta.scheduledApproach === 'noisoi') || s.approachType === 'noisoi';
        const isXvWait = s.robotSyncMeta && s.robotSyncMeta.inpatientState === 'xuat_vien_cho';
        const rd = (s.robotSyncMeta && s.robotSyncMeta.plannedReadmitDate) ? `${s.robotSyncMeta.plannedReadmitDate.slice(8, 10)}/${s.robotSyncMeta.plannedReadmitDate.slice(5, 7)}` : '';

        // Group 3: robot always shows full block; standard shows only when relevant
        const isAfter16h = s.surgeryType === 'yeucau' && Boolean(s.isAfter16h);
        const showGroup3 = isRobot || Boolean(s.isFirstCase) || isAfter16h || hasRobotLink || isApprovalEnabled;

        // Assist rows (preserve surgery-detail-label compatibility + 2x2 visual grid for Robot)
        const assistRowsHtml = isRobot ? `
            <div class="cdm-team-grid">
                <div class="cdm-row surgery-detail-row cdm-team-cell">
                    <div class="cdm-label surgery-detail-label">BS phụ 1</div>
                    <div class="cdm-value surgery-detail-value">${s.assistSurgeon1 ? Utils.escapeHtml(Utils.getStaffName(s.assistSurgeon1)) : '—'}</div>
                </div>
                <div class="cdm-row surgery-detail-row cdm-team-cell">
                    <div class="cdm-label surgery-detail-label">BS phụ 2</div>
                    <div class="cdm-value surgery-detail-value">${s.assistSurgeon2 ? Utils.escapeHtml(Utils.getStaffName(s.assistSurgeon2)) : '—'}</div>
                </div>
                <div class="cdm-row surgery-detail-row cdm-team-cell">
                    <div class="cdm-label surgery-detail-label">BS phụ 3</div>
                    <div class="cdm-value surgery-detail-value">${s.assistSurgeon3 ? Utils.escapeHtml(Utils.getStaffName(s.assistSurgeon3)) : '—'}</div>
                </div>
                <div class="cdm-row surgery-detail-row cdm-team-cell">
                    <div class="cdm-label surgery-detail-label">BS phụ 4</div>
                    <div class="cdm-value surgery-detail-value">${s.assistSurgeon4 ? Utils.escapeHtml(Utils.getStaffName(s.assistSurgeon4)) : '—'}</div>
                </div>
            </div>
            ${(() => {
                const rSlot = String(s.robotCaseSlot || s.robotSyncMeta?.caseSlot || (s.isFirstCase ? 'Ca 1' : '')).trim();
                const bvWarns = SurgeryPage._getRobotAssistTrucBvWarnings(s.date, rSlot, [s.assistSurgeon1, s.assistSurgeon2, s.assistSurgeon3, s.assistSurgeon4]);
                if (!bvWarns.length) return '';
                const txt = bvWarns.map(w => `Phụ ${w.slot}: ${w.fullName || w.shortName}`).join(', ');
                return `<div class="cdm-row surgery-detail-row surgery-detail-row--warn">
                    <div class="cdm-label surgery-detail-label">Cảnh báo Trực BV</div>
                    <div class="cdm-value surgery-detail-value"><span class="surg-robot-trucbv-badge">⚠️ Trực BV${rSlot ? ` (${Utils.escapeHtml(rSlot)})` : ''}</span> <span style="margin-left:6px;">${Utils.escapeHtml(txt)} đang có lịch Trực BV cùng ngày.</span></div>
                </div>`;
            })()}
        ` : (() => {
            const a1Id = s.assistSurgeon1;
            let a1Html = '—';
            if (a1Id) {
                const extA1 = (Store.getAll('externalDoctors') || []).find(d => Number(d.id) === Number(a1Id));
                const rawName = extA1 ? (extA1.name || Utils.getStaffName(Number(a1Id))) : Utils.getStaffName(a1Id);
                const baseName = Utils.escapeHtml(rawName);
                if (extA1) {
                    const extDept = extA1.department || extA1.specialty || 'Ngoài khoa';
                    a1Html = `${baseName} <span class="cdm-ext-dept" style="color:var(--ds-text-muted);font-weight:500">(${Utils.escapeHtml(extDept)})</span>`;
                } else {
                    a1Html = baseName;
                }
            }
            return `
            <div class="cdm-row surgery-detail-row">
                <div class="cdm-label surgery-detail-label">BS phụ 1</div>
                <div class="cdm-value surgery-detail-value">${a1Html}</div>
            </div>
        `;
        })();

        // Duplicate override fix: support .resolution || .type || .mode
        const dupHtml = s.duplicateOverride ? (() => {
            const ov = s.duplicateOverride;
            const ovType = ov.resolution || ov.type || ov.mode || '';
            const isSamePatient = ['new_episode_same_patient', 'same_admission_multistage', 'same_patient_multicase', 'staged_procedure'].includes(ovType);
            const ovBadge = ovType === 'new_episode_same_patient'
                ? '<span class="badge-duplicate-patient">🔄 Đợt mới (Cùng bệnh nhân — tái nhập viện / đóng HMNT)</span>'
                : isSamePatient
                    ? '<span class="badge-duplicate-patient">⚡ Cùng bệnh nhân (Đợt mới / Mổ nhiều thì)</span>'
                    : '<span class="badge-different-patient">👥 Khác bệnh nhân (Trùng tên)</span>';
            const byName = ov.confirmedBy || (s.createdBy && (s.createdBy.name || s.createdBy.username)) || 'BS';
            return `<div class="cdm-row surgery-detail-row">
                <div class="cdm-label surgery-detail-label">Ghi nhận trùng</div>
                <div class="cdm-value surgery-detail-value">${ovBadge} <span class="cdm-submeta">(Xác nhận bởi ${Utils.escapeHtml(byName)})</span></div>
            </div>`;
        })() : '';

        Modal.open('Chi tiết ca mổ', `
            <div class="surgery-detail cdm-root">
                <div class="cdm-hero">
                    <div class="cdm-hero-top">
                        <div class="cdm-hero-name">${Utils.escapeHtml(Utils.normalizePatientName(s.patientName || ''))}</div>
                        <div class="cdm-hero-meta-inline">
                            <span class="cdm-pill cdm-tabular">NS: ${s.birthYear || '—'}</span>
                            <span class="cdm-pill cdm-gender-pill ${genderCls}">${Utils.escapeHtml(genderLabel)}</span>
                        </div>
                    </div>
                    <div class="cdm-hero-pills">
                        <span class="surgery-type-badge" style="background:${typeInfo.color};color:${typeInfo.onColor}">${typeInfo.label}</span>
                        <span class="cdm-pill">${Utils.escapeHtml(approachLabel)}</span>
                        ${(!isRobot && s.isFirstCase) ? '<span class="cdm-pill is-accent">Ca 1 · Đầu giờ</span>' : ''}
                        ${isAfter16h ? '<span class="cdm-pill surg-after16h-badge" title="Mổ yêu cầu sau 16 giờ">&gt;16g</span>' : ''}
                        ${rInfo.isRobot ? `<span class="surg-robot-sys-badge ${rCls}">🤖 ${Utils.escapeHtml(rFullTxt)}</span>` : ''}
                        ${(isRobot && wardRoomVal) ? `<span class="cdm-pill">🏥 ${this._formatWardRoom(wardRoomVal)}</span>` : ''}
                    </div>
                    <div class="cdm-quick-meta">
                        <div class="cdm-quick-item">
                            <span class="cdm-quick-lbl">Ngày mổ</span>
                            <span class="cdm-quick-val cdm-tabular">${Utils.formatDate(s.date)}</span>
                        </div>
                        <div class="cdm-quick-item">
                            <span class="cdm-quick-lbl">Thời gian cuộc mổ</span>
                            <span class="cdm-quick-val cdm-tabular">${s.duration ? `${s.duration} phút` : '—'}</span>
                        </div>
                    </div>
                </div>

                <div class="cdm-sections">
                    <section class="cdm-card">
                        <h4 class="cdm-card-title">1. Lâm sàng &amp; Mã DVKT BVBD</h4>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Chẩn đoán</div>
                            <div class="cdm-value surgery-detail-value">${Utils.escapeHtml(s.diagnosis || '—')}</div>
                        </div>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Phương pháp PT</div>
                            <div class="cdm-value surgery-detail-value">${Utils.escapeHtml(s.method || '—')}</div>
                        </div>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Xếp loại phẫu thuật</div>
                            <div class="cdm-value surgery-detail-value">${colEval.procClassHtml}</div>
                        </div>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">${dvktLabel}</div>
                            <div class="cdm-value surgery-detail-value">${dvktValueHtml}</div>
                        </div>
                    </section>

                    <section class="cdm-card">
                        <h4 class="cdm-card-title">2. Ê-kíp phẫu thuật &amp; Kiểm soát cột</h4>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">BS mổ chính</div>
                            <div class="cdm-value surgery-detail-value"><span class="surgery-detail-doc-line">${Utils.escapeHtml(Utils.getStaffName(s.mainSurgeon) || '—')}${colEval.surgeonColBadgeHtml}</span></div>
                        </div>
                        ${colEval.isOverColumn ? `<div class="cdm-row surgery-detail-row surgery-detail-row--alert">
                            <div class="cdm-label surgery-detail-label">Cảnh báo vượt cột</div>
                            <div class="cdm-value surgery-detail-value"><div class="surgery-detail-overcol-alert"><span class="surg-overcol-badge" aria-hidden="true">!</span> <span>${Utils.escapeHtml(colEval.reason)}</span></div></div>
                        </div>` : ''}
                        ${assistRowsHtml}
                    </section>

                    ${showGroup3 ? `<section class="cdm-card">
                        <h4 class="cdm-card-title">3. Điều phối, Phòng bệnh &amp; Hành chính</h4>
                        ${(!isRobot && s.isFirstCase) ? `<div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Ca 1 đầu giờ</div>
                            <div class="cdm-value surgery-detail-value"><span class="cdm-pill is-accent">Có · Xếp ưu tiên đầu giờ</span></div>
                        </div>` : ''}
                        ${isAfter16h ? `<div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Khung giờ</div>
                            <div class="cdm-value surgery-detail-value"><span class="surg-after16h-badge">&gt;16g</span> <span class="cdm-submeta">Mổ yêu cầu sau 16 giờ</span></div>
                        </div>` : ''}
                        ${isRobot ? `
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Hệ thống &amp; Ca Robot</div>
                            <div class="cdm-value surgery-detail-value"><span class="surg-robot-sys-badge ${rCls}">🤖 ${Utils.escapeHtml(rFullTxt)}</span></div>
                        </div>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Phòng bệnh</div>
                            <div class="cdm-value surgery-detail-value">${this._formatWardRoom(wardRoomVal)}</div>
                        </div>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Nguồn vào viện</div>
                            <div class="cdm-value surgery-detail-value">${this._formatAdmissionSource(admSrcVal, admDocVal)}</div>
                        </div>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Số điện thoại</div>
                            <div class="cdm-value surgery-detail-value cdm-tabular">${phoneVal ? `${Utils.escapeHtml(phoneVal)}${safeTel ? ` <a class="cdm-tel-link" href="tel:${Utils.escapeHtml(safeTel)}">Gọi</a>` : ''}` : '—'}</div>
                        </div>` : ''}
                        ${hasRobotLink ? `<div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Điều phối Robot / Nội soi</div>
                            <div class="cdm-value surgery-detail-value"><button type="button" class="rbt-weekly-link-badge" onclick="Modal.close();RobotSchedulePage.openFromWeeklySchedule('${Utils.escapeHtml(s.robotCaseId)}')">${isNsSync ? this._ico('activity', 14) + ' ĐP Nội soi' : this._ico('bot', 14)} ${Utils.escapeHtml(s.robotCaseId)}${s.robotSyncMeta?.caseSlot ? ` · ${Utils.escapeHtml(s.robotSyncMeta.caseSlot)}` : ''}</button>${isXvWait ? ` <span class="rbt-badge rbt-badge--amber">${this._ico('bed', 13)} XV chờ${rd ? ` · Nhập ${rd}` : ''}</span>` : ''}</div>
                        </div>` : ''}
                        ${isApprovalEnabled ? `<div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Duyệt mổ tại khoa</div>
                            <div class="cdm-value surgery-detail-value">${SurgeryApprovalPage.renderBadge(s) || 'Miễn trừ dữ liệu lịch sử'}</div>
                        </div>` : ''}
                    </section>` : ''}

                    <section class="cdm-card">
                        <h4 class="cdm-card-title">${showGroup3 ? '4' : '3'}. Ghi chú &amp; Lịch sử nhập liệu</h4>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Ghi chú</div>
                            <div class="cdm-value surgery-detail-value">${s.notes ? `<div class="cdm-note-box">${Utils.escapeHtml(s.notes)}</div>` : '—'}</div>
                        </div>
                        ${s.convertedFromRobot ? `<div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Chuyển đổi từ Robot</div>
                            <div class="cdm-value surgery-detail-value"><span class="rbt-badge ${s.approachType === 'mo' ? 'rbt-badge--red' : 'rbt-badge--ocean'}">${s.approachType === 'mo' ? '🔪 Chuyển Mổ mở' : '🔬 Chuyển Nội soi'}</span> · ${Utils.escapeHtml(s.convertedFromRobot.reason || '')} <span class="cdm-submeta">(${Utils.escapeHtml(s.convertedFromRobot.convertedByName || s.convertedFromRobot.convertedBy || 'BS')})</span></div>
                        </div>` : ''}
                        ${s.rescheduledFrom ? `<div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Lịch sử dời ca</div>
                            <div class="cdm-value surgery-detail-value"><span class="cdm-warn-text">🔄 Dời từ ngày ${Utils.formatDate(s.rescheduledFrom.fromDate)} sang ngày ${Utils.formatDate(s.rescheduledFrom.toDate)}</span> <span class="cdm-submeta">(${Utils.escapeHtml(s.rescheduledFrom.by || 'BS')})</span></div>
                        </div>` : ''}
                        ${dupHtml}
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Người tạo</div>
                            <div class="cdm-value surgery-detail-value">${this._formatDetailTimestamp(s.createdBy)}</div>
                        </div>
                        <div class="cdm-row surgery-detail-row">
                            <div class="cdm-label surgery-detail-label">Cập nhật cuối</div>
                            <div class="cdm-value surgery-detail-value">${this._formatDetailTimestamp(s.updatedBy)}</div>
                        </div>
                    </section>
                </div>
            </div>
            <div class="modal-footer cdm-footer">
                <div class="cdm-footer-secondary">
                    <button type="button" class="btn btn-secondary" data-cdm-copy-surgery="${s.id}" onclick="SurgeryPage.copyCaseSummary(${s.id}, this)">${this._ico('clipboard', 15)} Sao chép tóm tắt</button>
                    ${s.robotCaseId ? `<button type="button" class="btn btn-secondary" onclick="Modal.close();RobotSchedulePage.openFromWeeklySchedule('${Utils.escapeHtml(s.robotCaseId)}')">${this._ico('bot', 15)} Điều phối Robot</button>` : ''}
                    ${(isApprovalEnabled && s.approachType !== 'nsth') ? `<button type="button" class="btn btn-secondary" onclick="Modal.close();SurgeryApprovalPage.openCaseModal(${s.id})">${this._ico('clipboard', 15)} Hồ sơ duyệt mổ</button>` : ''}
                    ${((s.surgeryType === 'robot' || s.approachType === 'robot') && !s.convertedFromRobot && typeof RobotSchedulePage !== 'undefined' && RobotSchedulePage.canConvertRobotCase && RobotSchedulePage.canConvertRobotCase(s)) ? `<button type="button" class="btn btn-secondary" onclick="Modal.close();RobotSchedulePage.openConvertApproachModal({ surgeryId: ${s.id}, robotCaseCode: '${Utils.escapeHtml(s.robotCaseId || '')}' })">🔄 Chuyển đổi PP sau mổ</button>` : ''}
                    ${canEdit ? `<button type="button" class="btn btn-danger" onclick="SurgeryPage.deleteSurgery(${s.id})">Xoá</button>` : ''}
                </div>
                <div class="cdm-footer-primary">
                    ${canEdit ? `<button type="button" class="btn btn-secondary" onclick="Modal.close();SurgeryPage.openForm(${s.id})">Chỉnh sửa</button>` : ''}
                    <button type="button" class="btn btn-primary" onclick="Modal.close()">Đóng</button>
                </div>
            </div>
        `);
    },

    _normSearch(str) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[đĐ]/g, 'd')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
    },

    _ensureProcedureCatalog() {
        if (this._procedureCatalogCache) return Promise.resolve(this._procedureCatalogCache);
        if (this._procedureCatalogPromise) return this._procedureCatalogPromise;
        if (typeof window === 'undefined' || (window.location && window.location.protocol === 'file:')) {
            return Promise.resolve(null);
        }
        const token = (typeof Auth !== 'undefined' && Auth.getToken) ? Auth.getToken() : '';
        if (!token) return Promise.resolve(null);

        this._procedureCatalogPromise = fetch('/api/surgery/procedure-catalog', {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/json'
            }
        })
            .then(resp => (resp.ok ? resp.json() : null))
            .then(data => {
                if (data && Array.isArray(data.procedures)) {
                    this._procedureCatalogCache = {
                        catalogVersion: data.catalogVersion || '',
                        procedures: data.procedures,
                        robotClinicalTemplates: Array.isArray(data.robotClinicalTemplates) ? data.robotClinicalTemplates : [],
                        clinicalProcedureTemplates: Array.isArray(data.clinicalProcedureTemplates) ? data.clinicalProcedureTemplates : [],
                        clinicalDiagnosisTemplates: Array.isArray(data.clinicalDiagnosisTemplates) ? data.clinicalDiagnosisTemplates : [],
                        nsthClinicalTemplates: Array.isArray(data.nsthClinicalTemplates) ? data.nsthClinicalTemplates : [],
                        genericDvktQuickDetails: (data.genericDvktQuickDetails && typeof data.genericDvktQuickDetails === 'object') ? data.genericDvktQuickDetails : {},
                        attendingColumns: data.attendingColumns || {},
                        robotCertifiedStaffIds: Array.isArray(data.robotCertifiedStaffIds) ? data.robotCertifiedStaffIds : [1],
                        overColumnPolicy: data.overColumnPolicy || {},
                        surgicalColumnSchedules: data.surgicalColumnSchedules || null,
                        latestColumnYear: data.latestColumnYear || null,
                        robotSystems: data.robotSystems || null,
                        hinotoriFull6EffectiveFrom: data.hinotoriFull6EffectiveFrom || '2026-12-11',
                        davinciSummary: data.davinciSummary || null
                    };
                    if (typeof StaffPage !== 'undefined' && data.surgicalColumnSchedules && !StaffPage._columnSchedules) {
                        StaffPage._columnSchedules = data.surgicalColumnSchedules;
                    }
                    document.querySelectorAll('[data-rbt-dvkt-host="1"]').forEach(hostEl => {
                        if (typeof hostEl._rbtDvktHydrate === 'function') {
                            try { hostEl._rbtDvktHydrate(); } catch (_) {}
                        }
                    });
                    document.querySelectorAll('[data-std-dvkt-host="1"]').forEach(hostEl => {
                        if (typeof hostEl._stdDvktHydrate === 'function') {
                            try { hostEl._stdDvktHydrate(); } catch (_) {}
                        }
                    });
                    if (document.querySelector('#modal form[data-autosave-key^="surgery-"]')) {
                        this._updateColumnHint();
                        const rGroup = document.getElementById('surg-robot-slot-group');
                        if (rGroup) {
                            const curSys = document.getElementById('surg-inp-robot-system')?.value || '';
                            const curSlot = document.getElementById('surg-inp-robot-slot')?.value || '';
                            rGroup.innerHTML = this._renderFormRobotSystemSlotHtml(null, curSys, curSlot);
                        }
                        this._syncFormRobotSystemSlotVisibility();
                        const activeEl = document.activeElement;
                        if (activeEl && activeEl.name === 'method') {
                            this._onAcInput('method', activeEl);
                        }
                    } else if (document.activeElement && typeof document.activeElement._surgAcRefresh === 'function') {
                        document.activeElement._surgAcRefresh();
                    } else if (!this._catalogHydratedRenderDone && document.querySelector('.surgery-week-grid') && !document.getElementById('surgery-tutorial-overlay') && !(typeof SurgeryTutorial !== 'undefined' && SurgeryTutorial._isOpen)) {
                        this._catalogHydratedRenderDone = true;
                        App.renderCurrentPage();
                    }
                }
                this._procedureCatalogPromise = null;
                return this._procedureCatalogCache;
            })
            .catch(() => {
                this._procedureCatalogPromise = null;
                return null;
            });
        return this._procedureCatalogPromise;
    },

    _getSurgicalColumnSchedules() {
        const schedules = {
            '2026': {
                year: 2026,
                noticeRef: '116/TB-KHTH',
                noticeDate: '2026-10-19',
                regulationRef: 'QĐ 1073/QĐ-BVBD (09/06/2025) & 116/TB-KHTH (19/10/2026)',
                columns: { ...SURGERY_FALLBACK_ATTENDING_COLUMNS }
            }
        };
        const staffRemote = typeof StaffPage !== 'undefined' ? StaffPage._columnSchedules : null;
        const catalogRemote = this._procedureCatalogCache?.surgicalColumnSchedules;
        const remote = staffRemote || catalogRemote;
        if (remote && typeof remote === 'object') {
            Object.entries(remote).forEach(([yr, entry]) => {
                if (entry && typeof entry === 'object' && /^\d{4}$/.test(String(yr))) {
                    schedules[String(yr)] = entry;
                }
            });
        }
        return schedules;
    },

    resolveAttendingColumnForDate(staffId, dateStr) {
        const schedules = this._getSurgicalColumnSchedules();
        const years = Object.keys(schedules)
            .filter(y => /^\d{4}$/.test(y))
            .map(Number)
            .sort((a, b) => a - b);
        const minYear = years[0] || 2026;
        const latestYear = years[years.length - 1] || 2026;
        const parsedYear = parseInt(String(dateStr || '').slice(0, 4), 10);

        if (parsedYear && parsedYear < minYear) {
            return {
                exemptPreBaseline: true,
                caseYear: parsedYear,
                effectiveYear: null,
                minYear,
                col: null,
                fallbackNotice: ''
            };
        }

        let effectiveYear = latestYear;
        let fallbackNotice = '';
        if (parsedYear && schedules[String(parsedYear)]) {
            effectiveYear = parsedYear;
        } else if (parsedYear && parsedYear > latestYear) {
            fallbackNotice = `Năm ${parsedYear} chưa cấu hình xếp cột — áp dụng tạm bảng năm ${latestYear}`;
        }

        const chosen = schedules[String(effectiveYear)] || schedules[String(latestYear)] || {};
        const colsMap = chosen.columns || SURGERY_FALLBACK_ATTENDING_COLUMNS;
        const sidKey = String(staffId || '').trim();
        const col = sidKey ? (colsMap[sidKey] || colsMap[Number(sidKey)] || null) : null;
        return {
            exemptPreBaseline: false,
            caseYear: parsedYear || effectiveYear,
            effectiveYear,
            minYear,
            noticeRef: chosen.noticeRef || '116/TB-KHTH',
            col,
            fallbackNotice
        };
    },

    _getAttendingColumnsMap(isoDateStr) {
        if (isoDateStr) {
            const res = this.resolveAttendingColumnForDate(null, isoDateStr);
            if (res.exemptPreBaseline) return {};
            const schedules = this._getSurgicalColumnSchedules();
            const sched = schedules[String(res.effectiveYear)];
            if (sched && sched.columns) return { ...sched.columns };
        }
        const merged = { ...SURGERY_FALLBACK_ATTENDING_COLUMNS };
        const remote = this._procedureCatalogCache?.attendingColumns;
        if (remote && typeof remote === 'object') {
            Object.entries(remote).forEach(([k, v]) => {
                if (v && typeof v === 'object') merged[k] = v;
            });
        }
        return merged;
    },

    _getRobotCertifiedSet() {
        const ids = this._procedureCatalogCache?.robotCertifiedStaffIds;
        if (Array.isArray(ids) && ids.length) return new Set(ids.map(Number));
        const schedules = this._getSurgicalColumnSchedules();
        const latestYr = String(Object.keys(schedules).sort((a, b) => Number(b) - Number(a))[0] || '2026');
        const cols = schedules[latestYr]?.columns || SURGERY_FALLBACK_ATTENDING_COLUMNS;
        const derived = Object.entries(cols)
            .filter(([, c]) => Boolean(c && c.robot))
            .map(([sid]) => Number(sid));
        return new Set(derived.length ? derived : [1]);
    },

    _formatProcClassDisplay(rawClass) {
        const c = String(rawClass || '').trim();
        if (!c || c === 'unclassified') return '';
        const up = c.toUpperCase();
        if (up === 'PT-ĐB' || up === 'PT-DB' || up === 'DB' || up === 'ĐB') return 'Đặc biệt (PT-ĐB)';
        if (up === 'PT-I' || up === 'I') return 'Loại I (PT-I)';
        if (up === 'PT-II' || up === 'II') return 'Loại II (PT-II)';
        if (up === 'PT-III' || up === 'III') return 'Loại III (PT-III)';
        if (up === 'TT-ĐB' || up === 'TT-DB') return 'Thủ thuật đặc biệt (TT-ĐB)';
        return c;
    },

    _formatColumnShortDisplay(code) {
        const up = String(code || '').trim().toUpperCase();
        if (!up) return '';
        if (up === 'DB' || up === 'ĐB') return 'ĐB';
        return up;
    },

    _getNoticeUsername() {
        try {
            if (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') {
                return Auth.getSession()?.username || 'guest';
            }
        } catch (_) {}
        return 'guest';
    },

    isRobotTwoLayerNoticeDismissed() {
        return false;
    },

    isRobotTwoLayerNoticeActive() {
        return true;
    },

    dismissRobotTwoLayerNotice() {
        // Luôn hiển thị cố định khung hướng dẫn 2 lớp Robot (không ẩn vĩnh viễn)
    },

    renderRobotTwoLayerNoticeHtml(contextKey = 'robot') {
        if (!this.isRobotTwoLayerNoticeActive()) return '';
        return `
            <div class="surg-rbt-update-notice" data-rbt-notice-ctx="${Utils.escapeHtml(contextKey)}" role="status" aria-live="polite">
                <div class="surg-rbt-update-notice-head">
                    <strong class="surg-rbt-update-notice-title">${this._ico('sparkles', 15)} Hướng dẫn: Tách riêng Phương pháp mổ &amp; Mã DVKT Robot BVBD</strong>
                </div>
                <ul class="surg-rbt-update-notice-list">
                    <li>Ô <strong>Phương pháp phẫu thuật</strong> ghi đúng tên kỹ thuật cụ thể (VD: Cắt trước thấp LAR, Cắt đại tràng phải) để giữ đúng hồ sơ chuyên môn và thống kê.</li>
                    <li>Ô <strong>Mã DVKT Robot BVBD</strong> tự ghép 1 trong 8 mã Hinotori (<code>PT-ĐB</code>) theo chẩn đoán hoặc kỹ thuật để tính cột phẫu thuật; ca ngoài 8 mã vẫn lưu bình thường để BCN rà soát tại Duyệt mổ.</li>
                </ul>
            </div>`;
    },

    renderStandardTwoLayerNoticeHtml(contextKey = 'surgery') {
        const stdCount = this.getStandardDvktEntries('').length || 313;
        return `
            <div class="surg-rbt-update-notice" data-std-notice-ctx="${Utils.escapeHtml(contextKey)}" role="status" aria-live="polite">
                <div class="surg-rbt-update-notice-head">
                    <strong class="surg-rbt-update-notice-title">${this._ico('sparkles', 15)} Hướng dẫn: Tách riêng Phương pháp mổ &amp; Mã DVKT BVBD (Mổ mở / Nội soi)</strong>
                </div>
                <ul class="surg-rbt-update-notice-list">
                    <li><strong>Bước 1 — Ghi Phương pháp lâm sàng:</strong> Gõ kỹ thuật cụ thể (VD: Cắt trĩ dao siêu âm, PTNS cắt trước thấp LAR). Với mã DVKT tên chung (trĩ, rò HM, thoát vị bẹn...), hãy chạm chip chi tiết kỹ thuật 1 chạm (hệ thống cũng nhắc mềm lúc Lưu nếu tên còn chung chung).</li>
                    <li><strong>Bước 2 — Chọn 1 trong 5 mã DVKT gợi ý:</strong> Hệ thống <strong>không tự gán</strong> mà gợi ý 5 mã phù hợp nhất — chạm 1 lần vào mã đúng hoặc tìm không dấu trong ${stdCount} mã. Quy ước chuẩn: <strong>Đóng hồi tràng ra da → <code>MO-074</code></strong> (<code>PT-I</code>); <strong>Mổ mở đóng HMNT đại tràng / Hartmann → <code>MO-SUP-01</code></strong> (<code>PT-I</code>).</li>
                    <li><strong>Bước 3 — Xác nhận &amp; Ngoài danh mục:</strong> Khi hiện <strong>Thẻ xanh Đã chọn xong</strong> là hoàn tất. Chỉ dùng <strong>“Ngoài danh mục BVBD”</strong> khi thật sự thiếu trong ${stdCount} mã (sẽ mở bước đối chiếu Top 3 và nhập lý do kỹ thuật 1 dòng, không ghi tên BN).</li>
                </ul>
            </div>`;
    },

    _getProcedureCatalogIndex() {
        const cache = this._procedureCatalogCache;
        const procs = cache && Array.isArray(cache.procedures) ? cache.procedures : null;
        if (!procs || !procs.length) {
            this._procedureCatalogIndex = null;
            return null;
        }
        const cur = this._procedureCatalogIndex;
        if (cur && cur.source === cache && cur.len === procs.length) {
            return cur;
        }
        const byId = new Map();
        const byGroupAndNorm = new Map();
        const byNorm = new Map();
        const fuzzyList = [];
        const robotProcs = [];
        const robotById = new Map();
        const robotByNorm = new Map();
        const robotByCode = new Map();

        for (let i = 0; i < procs.length; i++) {
            const p = procs[i];
            if (!p) continue;
            if (p.catalogEntryId && !byId.has(p.catalogEntryId)) {
                byId.set(p.catalogEntryId, p);
            }
            const normName = this._normSearch(p.officialName || '');
            if (normName) {
                const grp = p.approachGroup || '';
                const gKey = `${grp}\0${normName}`;
                if (!byGroupAndNorm.has(gKey)) byGroupAndNorm.set(gKey, p);
                if (!byNorm.has(normName)) byNorm.set(normName, p);
                if (normName.length >= 8) {
                    fuzzyList.push({ proc: p, approachGroup: grp, normName });
                }
            }
            if (p.approachGroup === 'robot') {
                robotProcs.push(p);
                const rId = String(p.catalogEntryId || '').trim().toUpperCase();
                robotById.set(rId, p);
                if (normName && !robotByNorm.has(normName)) {
                    robotByNorm.set(normName, p);
                }
                if (Array.isArray(p.aliases)) {
                    for (let j = 0; j < p.aliases.length; j++) {
                        const na = this._normSearch(p.aliases[j] || '');
                        if (na && !robotByNorm.has(na)) {
                            robotByNorm.set(na, p);
                        }
                    }
                }
                if (Array.isArray(p.dvktCodes) && p.dvktCodes.length) {
                    const seenCodes = new Set();
                    for (let k = 0; k < p.dvktCodes.length; k++) {
                        const uc = String(p.dvktCodes[k] || '').trim().toUpperCase();
                        if (!uc || seenCodes.has(uc)) continue;
                        seenCodes.add(uc);
                        let list = robotByCode.get(uc);
                        if (!list) {
                            list = [];
                            robotByCode.set(uc, list);
                        }
                        list.push(p);
                    }
                }
            }
        }

        const built = {
            source: cache,
            len: procs.length,
            byId,
            byGroupAndNorm,
            byNorm,
            fuzzyList,
            robotProcs,
            robotById,
            robotByNorm,
            robotByCode,
            resolvedClassByKey: new Map()
        };
        this._procedureCatalogIndex = built;
        return built;
    },

    getRobotHinotoriEntries() {
        const idx = this._getProcedureCatalogIndex();
        return idx ? idx.robotProcs : [];
    },

    getRobotClinicalTemplates() {
        const tpls = this._procedureCatalogCache?.robotClinicalTemplates;
        return Array.isArray(tpls) ? tpls : [];
    },

    _hasKeywordBoundary(foldedText, foldedKw) {
        if (!foldedText || !foldedKw) return false;
        const escaped = foldedKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const rx = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`);
        return rx.test(foldedText);
    },

    _inferRobotEntryIdFromText(rawText, kind = 'method') {
        const folded = this._normSearch(rawText || '');
        if (!folded) return '';
        const templates = this.getRobotClinicalTemplates();
        const kwField = kind === 'diagnosis' ? 'diagKeywords' : 'methodKeywords';

        if (kind === 'method') {
            for (const tpl of templates) {
                const cNorm = this._normSearch(tpl.clinicalName || '');
                if (cNorm && cNorm === folded) return String(tpl.dvktEntryId || '').trim();
            }
        }

        const organRules = [
            ['ROBOT-H05', ['nang ong mat chu', 'nang omc']],
            ['ROBOT-H07', ['duong mat ngoai gan', 'klatskin']],
            ['ROBOT-H06', ['u tuy', 'khoi ta tuy', 'than duoi tuy', 'dau tuy', 'duoi tuy', 'whipple']],
            ['ROBOT-H08', ['sa sinh duc', 'sa tang chau', 'mom nho', 'sacropexy', 'sa tu cung']],
            ['ROBOT-H03', ['thuc quan', 'ivor lewis', 'mckeown']],
            ['ROBOT-H02', ['da day', 'hang vi', 'mon vi', 'tam vi', 'than vi', 'bo cong nho', 'phinh vi', 'hach d2']],
            ['ROBOT-H01', [
                'dai truc trang', 'dai trang', 'truc trang', 'manh trang',
                'sigma', 'cat truoc', 'miles', 'apr', 'lar', 'isr',
                'ong hau mon', 'hau mon nhan tao', 'hoi manh trang', 'goc gan', 'goc lach'
            ]],
            ['ROBOT-H04', ['u gan', 'gan phai', 'gan trai', 'phan thuy gan', 'ha phan thuy', 'ung thu gan', 'hcc']]
        ];

        let bestTplId = '';
        let bestKwLen = 0;
        for (const tpl of templates) {
            const kws = Array.isArray(tpl[kwField]) ? tpl[kwField] : [];
            for (const kw of kws) {
                const kwF = this._normSearch(kw);
                if (!kwF) continue;
                if (this._hasKeywordBoundary(folded, kwF) && kwF.length > bestKwLen) {
                    bestKwLen = kwF.length;
                    bestTplId = String(tpl.dvktEntryId || '').trim();
                }
            }
        }

        let organHit = '';
        for (const [eid, kws] of organRules) {
            if (kws.some(kw => this._hasKeywordBoundary(folded, kw))) {
                organHit = eid;
                break;
            }
        }
        if (!organHit && /(?:^|[^a-z0-9])cat gan(?!(?:\s+toan\s+bo))(?:$|[^a-z0-9])/.test(folded)) {
            organHit = 'ROBOT-H04';
        }

        if (['ROBOT-H05', 'ROBOT-H07', 'ROBOT-H06', 'ROBOT-H08', 'ROBOT-H03', 'ROBOT-H02'].includes(organHit)) {
            return organHit;
        }
        if (bestTplId && (!organHit || bestTplId === organHit)) {
            return bestTplId;
        }
        return organHit || bestTplId;
    },

    resolveRobotDvktForCase(caseObj) {
        const empty = { dvktEntryId: '', dvktCode: '', dvktOfficialName: '', procedureClass: '', source: 'unmatched' };
        if (!caseObj) return empty;
        const idx = this._getProcedureCatalogIndex();
        if (!idx || !idx.robotProcs.length) return empty;
        const { robotById: byId, robotByNorm, robotByCode } = idx;
        const toPayload = (entry, source) => {
            if (!entry) return empty;
            const codes = Array.isArray(entry.dvktCodes) ? entry.dvktCodes : [];
            return {
                dvktEntryId: String(entry.catalogEntryId || '').trim(),
                dvktCode: String(codes[0] || '').trim(),
                dvktOfficialName: String(entry.officialName || '').trim(),
                procedureClass: String(entry.procedureClass || '').trim(),
                source
            };
        };

        const rawExplicit = String(
            caseObj.dvktEntryId
            || caseObj.clinicalClassification?.procedureClass?.confirmedCatalogEntryId
            || ''
        ).trim().toUpperCase();
        if (rawExplicit === 'OUTSIDE_CATALOG') {
            return { dvktEntryId: 'OUTSIDE_CATALOG', dvktCode: '', dvktOfficialName: '', procedureClass: '', source: 'outside' };
        }
        if (rawExplicit && byId.has(rawExplicit)) {
            return toPayload(byId.get(rawExplicit), 'explicit');
        }

        const methodRaw = String(caseObj.method || caseObj.robotProcedure || '').trim();
        const normM = this._normSearch(methodRaw);
        const rawUpper = methodRaw.toUpperCase();
        if (normM) {
            const exact = robotByNorm.get(normM);
            if (exact) return toPayload(exact, 'auto_method');

            const codeHit = rawUpper ? robotByCode.get(rawUpper) : null;
            if (codeHit && codeHit.length === 1) return toPayload(codeHit[0], 'auto_method');

            const inferredM = this._inferRobotEntryIdFromText(methodRaw, 'method');
            if (inferredM && byId.has(inferredM)) {
                return toPayload(byId.get(inferredM), 'auto_method');
            }
        }

        const diagRaw = String(caseObj.diagnosis || '').trim();
        const inferredD = this._inferRobotEntryIdFromText(diagRaw, 'diagnosis');
        if (inferredD && byId.has(inferredD)) {
            return toPayload(byId.get(inferredD), 'auto_diag');
        }
        return empty;
    },

    _renderRobotCardDvktBadgeHtml(s) {
        if (!s || (s.approachType !== 'robot' && s.surgeryType !== 'robot')) return '';
        const rDvkt = this.resolveRobotDvktForCase(s);
        if (rDvkt.dvktEntryId && rDvkt.dvktEntryId !== 'OUTSIDE_CATALOG') {
            return `<span class="surg-rbt-dvkt-pill is-linked" title="${Utils.escapeHtml(rDvkt.dvktOfficialName || '')}">${Utils.escapeHtml(rDvkt.dvktEntryId)} · ${Utils.escapeHtml(rDvkt.procedureClass || 'PT-ĐB')}</span>`;
        }
        return '<span class="surg-rbt-dvkt-pill is-pending">Cần gắn mã DVKT</span>';
    },

    _formatRobotDvktShortOptionLabel(entry) {
        if (!entry) return '';
        const id = String(entry.catalogEntryId || '').trim();
        const off = String(entry.officialName || '');
        const m = off.match(/\[([^\]]+)\]/);
        const organ = m ? m[1] : off;
        const code = Array.isArray(entry.dvktCodes) && entry.dvktCodes[0] ? entry.dvktCodes[0] : '';
        const cls = entry.procedureClass || 'PT-ĐB';
        return `${id} · [${organ}] · ${code} · ${cls}`;
    },

    renderRobotDvktFieldHtml(opts = {}) {
        const {
            selectId = 'surg-rbt-dvkt-select',
            selectedEntryId = '',
            methodText = '',
            diagText = ''
        } = opts || {};
        const entries = this.getRobotHinotoriEntries();
        const resolved = this.resolveRobotDvktForCase({
            approachType: 'robot',
            dvktEntryId: selectedEntryId,
            method: methodText,
            diagnosis: diagText
        });
        const effId = selectedEntryId === 'OUTSIDE_CATALOG'
            ? 'OUTSIDE_CATALOG'
            : (resolved.dvktEntryId || '');
        const selEntry = entries.find(e => e.catalogEntryId === effId);
        const isOutside = effId === 'OUTSIDE_CATALOG' || (!effId && Boolean(String(methodText || '').trim()));
        const badgeHtml = selEntry
            ? `<span class="surg-rbt-dvkt-pill is-linked"><span class="dvkt-code">${Utils.escapeHtml(selEntry.catalogEntryId)}</span> · ${Utils.escapeHtml(selEntry.procedureClass || 'PT-ĐB')}</span>`
            : `<span class="surg-rbt-dvkt-pill is-pending">${isOutside ? 'Ngoài 8 mã · BCN duyệt sau' : 'Chưa ghép mã DVKT'}</span>`;
        const hintHtml = selEntry
            ? `<span class="is-ok">${this._ico('check-circle', 14)} ${Utils.escapeHtml(selEntry.officialName)} (<span class="dvkt-code">${Utils.escapeHtml((selEntry.dvktCodes || [])[0] || '')}</span> · ${Utils.escapeHtml(selEntry.procedureClass || 'PT-ĐB')})</span>`
            : `<span class="is-warn">${isOutside ? `${this._ico('alert-triangle', 14)} Chưa khớp 8 mã Hinotori BVBD — vẫn lưu được bình thường để BCN đối chiếu ở Duyệt mổ.` : 'Gõ chẩn đoán hoặc chọn kỹ thuật phẫu thuật ở trên để tự động ghép mã DVKT.'}</span>`;

        return `
            <div class="surg-rbt-dvkt-box">
                <div class="surg-rbt-dvkt-head">
                    <label class="form-label" for="${Utils.escapeHtml(selectId)}" style="margin:0;">Mã DVKT Robot BVBD (Phân cột phẫu thuật)</label>
                    <span class="surg-rbt-dvkt-badge-slot" data-rbt-dvkt-badge="1">${badgeHtml}</span>
                </div>
                <select id="${Utils.escapeHtml(selectId)}" class="form-input surg-rbt-dvkt-select" data-rbt-dvkt-select="1" ${selectedEntryId ? 'data-user-locked="1"' : ''}>
                    <option value="">— Tự ghép từ chẩn đoán / kỹ thuật (hoặc chọn mã) —</option>
                    ${entries.map(e => `<option value="${Utils.escapeHtml(e.catalogEntryId)}" ${effId === e.catalogEntryId ? 'selected' : ''}>${Utils.escapeHtml(this._formatRobotDvktShortOptionLabel(e))}</option>`).join('')}
                    <option value="OUTSIDE_CATALOG" ${effId === 'OUTSIDE_CATALOG' ? 'selected' : ''}>Ngoài 8 mã Hinotori (BCN duyệt sau — vẫn cho lưu)</option>
                </select>
                <div class="surg-rbt-dvkt-hint" data-rbt-dvkt-hint="1">${hintHtml}</div>
            </div>`;
    },

    readRobotDvktPayload(selectId, methodText = '', diagText = '') {
        const selEl = selectId ? document.getElementById(selectId) : null;
        const val = String(selEl ? selEl.value : '').trim();
        if (val === 'OUTSIDE_CATALOG') {
            return { dvktEntryId: 'OUTSIDE_CATALOG', dvktCode: '', dvktOfficialName: '', procedureClass: '' };
        }
        const resolved = this.resolveRobotDvktForCase({
            approachType: 'robot',
            dvktEntryId: val,
            method: methodText,
            diagnosis: diagText
        });
        return {
            dvktEntryId: resolved.dvktEntryId || '',
            dvktCode: resolved.dvktCode || '',
            dvktOfficialName: resolved.dvktOfficialName || '',
            procedureClass: resolved.procedureClass || ''
        };
    },

    _refreshRobotDvktBadgeAndHint(hostEl, selectEl, methodText = '') {
        if (!hostEl || !selectEl) return;
        const val = String(selectEl.value || '').trim();
        const entries = this.getRobotHinotoriEntries();
        const selEntry = entries.find(e => e.catalogEntryId === val);
        const badgeSlot = hostEl.querySelector('[data-rbt-dvkt-badge="1"]');
        const hintSlot = hostEl.querySelector('[data-rbt-dvkt-hint="1"]');
        const hasMethod = Boolean(String(methodText || '').trim());
        const isOutside = val === 'OUTSIDE_CATALOG' || (!val && hasMethod);
        if (badgeSlot) {
            badgeSlot.innerHTML = selEntry
                ? `<span class="surg-rbt-dvkt-pill is-linked"><span class="dvkt-code">${Utils.escapeHtml(selEntry.catalogEntryId)}</span> · ${Utils.escapeHtml(selEntry.procedureClass || 'PT-ĐB')}</span>`
                : `<span class="surg-rbt-dvkt-pill is-pending">${isOutside ? 'Ngoài 8 mã · BCN duyệt sau' : 'Chưa ghép mã DVKT'}</span>`;
        }
        if (hintSlot) {
            hintSlot.innerHTML = selEntry
                ? `<span class="is-ok">${this._ico('check-circle', 14)} ${Utils.escapeHtml(selEntry.officialName)} (<span class="dvkt-code">${Utils.escapeHtml((selEntry.dvktCodes || [])[0] || '')}</span> · ${Utils.escapeHtml(selEntry.procedureClass || 'PT-ĐB')})</span>`
                : `<span class="is-warn">${isOutside ? `${this._ico('alert-triangle', 14)} Chưa khớp 8 mã Hinotori BVBD — vẫn lưu được bình thường để BCN đối chiếu ở Duyệt mổ.` : 'Gõ chẩn đoán hoặc chọn kỹ thuật phẫu thuật ở trên để tự động ghép mã DVKT.'}</span>`;
        }
    },

    _bindRobotDvktContainerEvents(opts = {}) {
        const {
            hostEl = null,
            noticeHostEl = null,
            noticeContext = 'robot',
            selectId = 'surg-rbt-dvkt-select',
            diagInputEl = null,
            diagStaticText = '',
            methodInputEl = null,
            getApproach = null,
            initDvktId = ''
        } = opts || {};

        if (noticeHostEl && noticeHostEl.dataset.rbtNoticeBound !== '1') {
            noticeHostEl.dataset.rbtNoticeBound = '1';
        }

        const hydrateHost = () => {
            if (!hostEl) return;
            const curSel = hostEl.querySelector('[data-rbt-dvkt-select="1"]');
            const curVal = curSel ? curSel.value : initDvktId;
            const mText = methodInputEl ? methodInputEl.value : '';
            const dText = diagInputEl ? diagInputEl.value : diagStaticText;
            hostEl.innerHTML = this.renderRobotDvktFieldHtml({
                selectId,
                selectedEntryId: curVal,
                methodText: mText,
                diagText: dText
            });
            if (curSel && curSel.dataset.userLocked === '1') {
                const nextSel = hostEl.querySelector('[data-rbt-dvkt-select="1"]');
                if (nextSel) nextSel.dataset.userLocked = '1';
            }
            wireSelect();
        };

        const wireSelect = () => {
            if (!hostEl) return;
            const selectEl = hostEl.querySelector('[data-rbt-dvkt-select="1"]');
            if (!selectEl || selectEl.dataset.rbtDvktSelectBound === '1') return;
            selectEl.dataset.rbtDvktSelectBound = '1';
            selectEl.addEventListener('change', () => {
                selectEl.dataset.userLocked = selectEl.value ? '1' : '';
                if (methodInputEl && selectEl.value && selectEl.value.startsWith('ROBOT-')) {
                    const tpls = this.getRobotClinicalTemplates().filter(t => t.dvktEntryId === selectEl.value);
                    const curM = String(methodInputEl.value || '').trim();
                    if (tpls.length && (!curM || methodInputEl.dataset.autoFilled === '1')) {
                        methodInputEl.value = tpls[0].clinicalName || '';
                        methodInputEl.dataset.autoFilled = '1';
                        methodInputEl.dataset.matchedClass = 'PT-ĐB';
                    }
                    if (typeof methodInputEl._surgAcRefresh === 'function' && document.activeElement === methodInputEl) {
                        methodInputEl._surgAcRefresh();
                    }
                }
                this._refreshRobotDvktBadgeAndHint(hostEl, selectEl, methodInputEl?.value || '');
            });
            this._refreshRobotDvktBadgeAndHint(hostEl, selectEl, methodInputEl?.value || '');
        };

        if (hostEl) {
            hostEl.setAttribute('data-rbt-dvkt-host', '1');
            hostEl._rbtDvktHydrate = hydrateHost;
            hydrateHost();
        }
        if (noticeHostEl) {
            noticeHostEl.innerHTML = this.renderRobotTwoLayerNoticeHtml(noticeContext);
        }

        const syncDvktFromFields = (sourceField, explicitDvktId = '') => {
            if (!hostEl) return;
            const approach = typeof getApproach === 'function' ? getApproach() : 'robot';
            if (approach !== 'robot') return;
            const selectEl = hostEl.querySelector('[data-rbt-dvkt-select="1"]');
            if (!selectEl) return;
            const mText = methodInputEl ? String(methodInputEl.value || '').trim() : '';
            const dText = diagInputEl ? String(diagInputEl.value || '').trim() : String(diagStaticText || '').trim();

            if (explicitDvktId) {
                selectEl.value = explicitDvktId;
                delete selectEl.dataset.userLocked;
                this._refreshRobotDvktBadgeAndHint(hostEl, selectEl, mText);
                return;
            }
            if (sourceField === 'method') {
                if (!mText) {
                    if (selectEl.dataset.userLocked !== '1') {
                        const resD = this.resolveRobotDvktForCase({ approachType: 'robot', diagnosis: dText });
                        selectEl.value = (resD.dvktEntryId && resD.dvktEntryId !== 'OUTSIDE_CATALOG') ? resD.dvktEntryId : '';
                    }
                } else {
                    const resM = this.resolveRobotDvktForCase({ approachType: 'robot', method: mText });
                    if (resM.dvktEntryId && resM.dvktEntryId !== 'OUTSIDE_CATALOG') {
                        if (!(selectEl.dataset.userLocked === '1' && selectEl.value === 'OUTSIDE_CATALOG')) {
                            selectEl.value = resM.dvktEntryId;
                            delete selectEl.dataset.userLocked;
                        }
                    } else if (selectEl.dataset.userLocked !== '1') {
                        const resD = this.resolveRobotDvktForCase({ approachType: 'robot', diagnosis: dText });
                        selectEl.value = (resD.dvktEntryId && resD.dvktEntryId !== 'OUTSIDE_CATALOG') ? resD.dvktEntryId : '';
                    }
                }
                this._refreshRobotDvktBadgeAndHint(hostEl, selectEl, mText);
                return;
            }
            if (sourceField === 'diagnosis' && selectEl.dataset.userLocked !== '1') {
                const resM = mText ? this.resolveRobotDvktForCase({ approachType: 'robot', method: mText }) : null;
                if (resM && resM.dvktEntryId && resM.dvktEntryId !== 'OUTSIDE_CATALOG') {
                    selectEl.value = resM.dvktEntryId;
                } else {
                    const resD = this.resolveRobotDvktForCase({ approachType: 'robot', diagnosis: dText });
                    selectEl.value = (resD.dvktEntryId && resD.dvktEntryId !== 'OUTSIDE_CATALOG') ? resD.dvktEntryId : '';
                }
                this._refreshRobotDvktBadgeAndHint(hostEl, selectEl, mText);
            }
        };

        if (methodInputEl && methodInputEl.dataset.rbtSyncBound !== '1') {
            methodInputEl.dataset.rbtSyncBound = '1';
            methodInputEl.addEventListener('input', (ev) => {
                if (ev.isTrusted) {
                    delete methodInputEl.dataset.autoFilled;
                }
                const pickedEid = methodInputEl.dataset.pickedDvktId || '';
                if (pickedEid) delete methodInputEl.dataset.pickedDvktId;
                syncDvktFromFields('method', pickedEid);
            });
            methodInputEl.addEventListener('change', () => {
                const pickedEid = methodInputEl.dataset.pickedDvktId || '';
                if (pickedEid) delete methodInputEl.dataset.pickedDvktId;
                syncDvktFromFields('method', pickedEid);
            });
        }

        if (diagInputEl && diagInputEl.dataset.rbtSyncBound !== '1') {
            diagInputEl.dataset.rbtSyncBound = '1';
            diagInputEl.addEventListener('input', () => syncDvktFromFields('diagnosis'));
            diagInputEl.addEventListener('change', () => syncDvktFromFields('diagnosis'));
        }

        return { syncDvktFromFields, hydrateHost };
    },

    _syncSurgeryFormRobotDvktHost(existingRec = null) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const dvktHost = document.getElementById('surg-rbt-dvkt-host');
        const noticeHost = document.getElementById('surg-rbt-notice-host');
        if (!form) return;
        const stype = form.querySelector('select[name="surgeryType"]')?.value || '';
        const ap = document.getElementById('surgery-approach')?.value || '';
        const isRobot = (stype === 'robot' || ap === 'robot');
        if (noticeHost) {
            noticeHost.hidden = !isRobot;
            if (isRobot) {
                noticeHost.innerHTML = this.renderRobotTwoLayerNoticeHtml('surgery');
            }
        }
        if (dvktHost) {
            dvktHost.hidden = !isRobot;
            if (isRobot) {
                const diagEl = form.querySelector('input[name="diagnosis"]');
                const methEl = form.querySelector('input[name="method"]');
                const initEid = dvktHost.querySelector('#surg-rbt-dvkt-select')?.value
                    || existingRec?.dvktEntryId
                    || existingRec?.clinicalClassification?.procedureClass?.confirmedCatalogEntryId
                    || '';
                this._bindRobotDvktContainerEvents({
                    hostEl: dvktHost,
                    noticeHostEl: noticeHost,
                    noticeContext: 'surgery',
                    selectId: 'surg-rbt-dvkt-select',
                    diagInputEl: diagEl,
                    methodInputEl: methEl,
                    getApproach: () => (document.getElementById('surgery-approach')?.value || ''),
                    initDvktId: initEid
                });
            }
        }
        this._syncSurgeryFormStandardDvktHost(existingRec);
    },

    getStandardDvktEntries(approachGroup = '') {
        const procs = this._procedureCatalogCache?.procedures;
        if (!Array.isArray(procs) || !procs.length) return [];
        const grp = String(approachGroup || '').trim().toLowerCase();
        if (grp === 'mo' || grp === 'noisoi') {
            return procs.filter(p => p && p.approachGroup === grp);
        }
        return procs.filter(p => p && p.approachGroup !== 'robot');
    },

    getClinicalProcedureTemplates(approachGroup = '') {
        const tpls = this._procedureCatalogCache?.clinicalProcedureTemplates;
        if (!Array.isArray(tpls)) return [];
        const grp = String(approachGroup || '').trim().toLowerCase();
        if (grp === 'mo' || grp === 'noisoi') {
            return tpls.filter(t => t && t.approachGroup === grp);
        }
        return tpls.filter(t => t && t.approachGroup !== 'robot');
    },

    getGenericDvktQuickDetails(dvktEntryId = '') {
        const eid = String(dvktEntryId || '').trim();
        if (!eid) return [];
        const map = this._procedureCatalogCache?.genericDvktQuickDetails;
        if (!map || typeof map !== 'object') return [];
        const list = map[eid];
        return Array.isArray(list) ? list : [];
    },

    _isMalignantClinicalContext(methodText = '', diagText = '') {
        const combined = this._normSearch(`${methodText || ''} ${diagText || ''}`);
        if (!combined) return false;
        return /(?:^|\s)(k|ung thu|carcinoma|ca|nao hach|nao vet hach|hach d2|hach d3|cme|tme)(?=\s|$)/.test(combined);
    },

    resolveStandardDvktForForm(opts = {}) {
        const {
            approachType = '',
            dvktEntryId = ''
        } = opts || {};
        const empty = { dvktEntryId: '', dvktCode: '', dvktOfficialName: '', procedureClass: '', source: 'unmatched' };
        const grp = this._mapApproachToCatalogGroup(approachType);
        if (grp === 'robot' || approachType === 'nsth') return empty;

        const explicit = String(dvktEntryId || '').trim();
        if (!explicit) return empty;
        if (explicit.toUpperCase() === 'OUTSIDE_CATALOG') {
            return { dvktEntryId: 'OUTSIDE_CATALOG', dvktCode: '', dvktOfficialName: '', procedureClass: '', source: 'outside' };
        }

        const idx = this._getProcedureCatalogIndex();
        const procs = this._procedureCatalogCache?.procedures || [];
        const hit = idx ? idx.byId.get(explicit) : procs.find(p => p && p.catalogEntryId === explicit);
        if (!hit || hit.approachGroup === 'robot') return empty;
        const cls = (hit.procedureClass && hit.procedureClass !== 'unclassified') ? hit.procedureClass : '';
        return {
            dvktEntryId: String(hit.catalogEntryId || '').trim(),
            dvktCode: (Array.isArray(hit.dvktCodes) && hit.dvktCodes[0]) ? String(hit.dvktCodes[0]).trim() : '',
            dvktOfficialName: String(hit.officialName || '').trim(),
            procedureClass: cls,
            source: 'explicit'
        };
    },

    _expandClinicalAbbreviations(normStr = '') {
        let s = String(normStr || '').trim();
        if (!s) return '';
        s = s
            .replace(/\bptns\b/g, 'phau thuat noi soi')
            .replace(/\bpt\b/g, 'phau thuat')
            .replace(/\bhmnt\b/g, 'hau mon nhan tao')
            .replace(/\bdts\b/g, 'dai trang sigma')
            .replace(/\blar\b/g, 'cat truoc thap')
            .replace(/\btvb\b/g, 'thoat vi ben')
            .replace(/\bdtdt\b/g, 'dai truc trang')
            .replace(/\b(comdyloma|condiloma|condylom|condylome)\b/g, 'condyloma')
            .replace(/\s+/g, ' ')
            .trim();
        return s;
    },

    _suggestTopStandardDvktScored(methodText = '', diagText = '', approachGroup = '', limit = 5) {
        const grp = this._mapApproachToCatalogGroup(approachGroup) || String(approachGroup || '').trim().toLowerCase();
        if (grp !== 'mo' && grp !== 'noisoi') return [];
        const pool = this.getStandardDvktEntries(grp);
        if (!pool.length) return [];

        const normM = this._expandClinicalAbbreviations(this._normSearch(methodText));
        const normD = this._expandClinicalAbbreviations(this._normSearch(diagText));
        if (!normM && !normD) return [];

        const cap = Math.max(1, Number(limit) || 5);
        const stopWords = new Set(['phau', 'thuat', 'pt', 'ptns', 'va', 'voi', 'bang', 'qua', 'co', 'khong', 'tu', 'cho', 'cua', 'cac', 'mot', 'nhom', 'phuong', 'phap', 'mo', 'noi', 'soi', 'benh', 'nhan']);
        const tokenize = (normStr) => {
            if (!normStr) return [];
            const all = normStr.split(/[^a-z0-9]+/).filter(Boolean);
            const content = all.filter(t => t.length >= 2 && !stopWords.has(t));
            return content.length ? content : all;
        };
        const mTokens = tokenize(normM);
        const dTokens = tokenize(normD);

        const templateBonus = new Map();
        const deprioritizedIds = new Set();
        const tpls = this.getClinicalProcedureTemplates(grp);
        const isMal = this._isMalignantClinicalContext(methodText, diagText);
        const mQuery = normM || normD;
        const combinedNorm = `${normM} ${normD}`.trim();
        for (let i = 0; i < tpls.length; i++) {
            const tpl = tpls[i];
            if (Array.isArray(tpl?.excludeKeywords) && tpl.excludeKeywords.length) {
                let excluded = false;
                for (let e = 0; e < tpl.excludeKeywords.length; e++) {
                    const exKw = this._normSearch(tpl.excludeKeywords[e]);
                    if (exKw && combinedNorm.includes(exKw)) {
                        excluded = true;
                        break;
                    }
                }
                if (excluded) continue;
            }
            const mKws = Array.isArray(tpl?.methodKeywords) ? tpl.methodKeywords : [];
            const dKws = Array.isArray(tpl?.diagKeywords) ? tpl.diagKeywords : [];
            const primaryDiag = normD.includes('/') ? normD.split('/')[0].trim() : normD;
            let bestKwLen = 0;
            let matchedMethod = false;
            let matchedPrimaryDiag = false;
            for (let j = 0; j < mKws.length; j++) {
                const kw = this._normSearch(mKws[j]);
                if (kw && mQuery.includes(kw)) {
                    matchedMethod = true;
                    if (kw.length > bestKwLen) bestKwLen = kw.length;
                }
            }
            if (normD) {
                for (let j = 0; j < dKws.length; j++) {
                    const kw = this._normSearch(dKws[j]);
                    if (kw && normD.includes(kw)) {
                        if (primaryDiag && primaryDiag.includes(kw)) matchedPrimaryDiag = true;
                        if (kw.length > bestKwLen) bestKwLen = kw.length;
                    }
                }
            }
            if (!bestKwLen) continue;
            const lenBoost = Math.min(20, bestKwLen);
            const primaryBase = (!normM || matchedMethod) ? 140 : (matchedPrimaryDiag ? 105 : 75);
            const priId = isMal && tpl.malignancyDvktEntryId ? tpl.malignancyDvktEntryId : tpl.dvktEntryId;
            const secId = isMal && tpl.malignancyDvktEntryId ? tpl.dvktEntryId : tpl.malignancyDvktEntryId;
            if (priId) {
                templateBonus.set(priId, Math.max(templateBonus.get(priId) || 0, primaryBase + lenBoost));
            }
            if (secId && secId !== priId) {
                templateBonus.set(secId, Math.max(templateBonus.get(secId) || 0, (primaryBase - 25) + lenBoost));
            }
            if (Array.isArray(tpl?.deprioritizeIds)) {
                for (let d = 0; d < tpl.deprioritizeIds.length; d++) {
                    deprioritizedIds.add(String(tpl.deprioritizeIds[d] || '').trim());
                }
            }
        }

        const scored = [];
        for (let i = 0; i < pool.length; i++) {
            const p = pool[i];
            const eid = String(p.catalogEntryId || '').trim();
            const pn = this._normSearch(p.officialName || '');
            const aliases = Array.isArray(p.aliases) ? p.aliases : [];
            const aliasNorms = aliases.map(a => this._normSearch(a)).filter(Boolean);
            const aliasStr = aliasNorms.join(' ');
            const codeStr = Array.isArray(p.dvktCodes) ? this._normSearch(p.dvktCodes.join(' ')) : '';
            const idn = this._normSearch(eid);
            const hay = `${idn} ${pn} ${aliasStr} ${codeStr}`.trim();

            let score = 0;
            // Tầng 1: khớp chính xác tên chuẩn / alias
            if (normM && !deprioritizedIds.has(eid) && (pn === normM || aliasNorms.includes(normM))) {
                score += 200;
            }
            // Tầng 2: khớp mẫu lâm sàng theo ngữ cảnh lành/ác
            score += (templateBonus.get(eid) || 0);

            // Tầng 3: tương đồng từ khóa không dấu
            const pTokens = tokenize(pn);
            if (normM) {
                if (hay.includes(normM) || (pn.length >= 8 && normM.includes(pn))) {
                    score += 35;
                }
                if (mTokens.length) {
                    let mHits = 0;
                    for (let j = 0; j < mTokens.length; j++) {
                        if (hay.includes(mTokens[j])) mHits += 1;
                    }
                    if (mHits > 0) {
                        score += (mHits / mTokens.length) * 45 + (mHits / Math.max(1, pTokens.length)) * 15;
                    }
                }
                if (dTokens.length) {
                    let dHits = 0;
                    for (let j = 0; j < dTokens.length; j++) {
                        if (hay.includes(dTokens[j])) dHits += 1;
                    }
                    if (dHits > 0) {
                        score += (dHits / dTokens.length) * 20;
                    }
                }
            } else if (normD) {
                if (hay.includes(normD)) score += 28;
                if (dTokens.length) {
                    let dHits = 0;
                    for (let j = 0; j < dTokens.length; j++) {
                        if (hay.includes(dTokens[j])) dHits += 1;
                    }
                    if (dHits > 0) {
                        score += (dHits / dTokens.length) * 45 + (dHits / Math.max(1, pTokens.length)) * 12;
                    }
                }
            }

            if (deprioritizedIds.has(eid)) {
                score = Math.min(score, 80);
            }

            if (score > 0) {
                scored.push({ p, score });
            }
        }

        if (scored.length) {
            scored.sort((a, b) => (b.score - a.score) || ((a.p.rowIndex || 999) - (b.p.rowIndex || 999)));
            return scored.slice(0, cap).map(x => ({ entry: x.p, score: x.score }));
        }

        const fallback = this._findSimilarDvktProcedures(methodText || diagText, grp, cap, false)
            .filter(p => p && p.approachGroup === grp);
        return fallback.slice(0, cap).map(p => ({ entry: p, score: 10 }));
    },

    _suggestTopStandardDvkt(methodText = '', diagText = '', approachGroup = '', limit = 5) {
        return this._suggestTopStandardDvktScored(methodText, diagText, approachGroup, limit).map(x => x.entry);
    },

    _filterStandardDvktEntries(query = '', approachGroup = '', limit = 12) {
        const pool = this.getStandardDvktEntries(approachGroup);
        if (!pool.length) return [];
        const qNorm = this._normSearch(query);
        const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
        if (!tokens.length) {
            const quickIds = new Set(Object.keys(this._procedureCatalogCache?.genericDvktQuickDetails || {}));
            const prioritized = pool.filter(p => quickIds.has(p.catalogEntryId));
            const rest = pool.filter(p => !quickIds.has(p.catalogEntryId));
            return prioritized.concat(rest).slice(0, limit);
        }
        const scored = [];
        for (let i = 0; i < pool.length; i++) {
            const p = pool[i];
            const pn = this._normSearch(p.officialName || '');
            const idn = this._normSearch(p.catalogEntryId || '');
            const aliasStr = Array.isArray(p.aliases) ? this._normSearch(p.aliases.join(' ')) : '';
            const codeStr = Array.isArray(p.dvktCodes) ? this._normSearch(p.dvktCodes.join(' ')) : '';
            const hay = `${idn} ${pn} ${aliasStr} ${codeStr}`;
            if (!tokens.every(tk => hay.includes(tk))) continue;
            let score = 0;
            if (qNorm && (idn === qNorm || pn === qNorm)) score += 100;
            if (qNorm && (pn.includes(qNorm) || aliasStr.includes(qNorm))) score += 40;
            scored.push({ p, score });
        }
        scored.sort((a, b) => (b.score - a.score) || ((a.p.rowIndex || 999) - (b.p.rowIndex || 999)));
        return scored.slice(0, limit).map(x => x.p);
    },

    renderStandardDvktFieldHtml(opts = {}) {
        const {
            approachType = 'mo',
            selectedEntryId = '',
            methodText = '',
            diagText = '',
            outsideReason = ''
        } = opts || {};
        const stdCount = this.getStandardDvktEntries('').length || 313;
        const resolved = this.resolveStandardDvktForForm({
            approachType,
            dvktEntryId: selectedEntryId,
            method: methodText,
            diagnosis: diagText
        });
        const effId = resolved.dvktEntryId || '';
        const cleanOutsideReason = effId === 'OUTSIDE_CATALOG' ? String(outsideReason || '').trim() : '';
        const stateCls = effId === 'OUTSIDE_CATALOG'
            ? 'is-outside'
            : (effId ? 'is-selected' : 'is-unselected');
        return `
            <div class="surg-rbt-dvkt-box surg-std-dvkt-box ${stateCls}" id="surg-std-dvkt-box">
                <div class="surg-rbt-dvkt-head">
                    <label class="form-label" for="surg-std-dvkt-input" style="margin:0;">Mã DVKT BVBD (Phân cột phẫu thuật)</label>
                    <span class="surg-rbt-dvkt-badge-slot" data-std-dvkt-badge="1"></span>
                </div>
                <input type="hidden" id="surg-std-dvkt-id" name="dvktEntryId" value="${Utils.escapeHtml(effId)}" ${effId ? 'data-user-locked="1"' : ''}>
                <input type="hidden" id="surg-std-dvkt-outside-reason" name="dvktOutsideReason" value="${Utils.escapeHtml(cleanOutsideReason)}">
                <div id="surg-std-dvkt-selected-card" class="surg-std-selected-card" hidden></div>
                <div id="surg-clinical-detail-chips" class="surg-std-detail-chips" hidden></div>
                <div id="surg-std-dvkt-picker" class="surg-std-dvkt-picker" ${effId ? 'hidden' : ''}>
                    <div id="surg-std-dvkt-suggestions" class="surg-std-dvkt-suggestions"></div>
                    <div class="surg-std-dvkt-search-row">
                        <input type="search" id="surg-std-dvkt-input" class="form-input surg-std-dvkt-input" autocomplete="off"
                            placeholder="Không thấy trong 5 gợi ý? Gõ tìm không dấu trong ${stdCount} DVKT BVBD (VD: cat tri, ro hau mon, TAPP, mo thong da day)..."
                            aria-label="Tìm mã DVKT BVBD cho Mổ mở và Nội soi">
                    </div>
                    <div id="surg-std-dvkt-list" class="surg-std-dvkt-list" role="listbox" hidden></div>
                    <div class="surg-std-dvkt-actions">
                        <button type="button" id="surg-std-dvkt-outside-btn" class="surg-std-dvkt-outside-btn surg-std-dvkt-outside-link ${effId === 'OUTSIDE_CATALOG' ? 'is-active' : ''}"
                            aria-pressed="${effId === 'OUTSIDE_CATALOG' ? 'true' : 'false'}">${this._ico('edit', 14)} Ca đặc biệt không có trong ${stdCount} mã? Ngoài danh mục BVBD</button>
                        <button type="button" id="surg-std-dvkt-cancel-change-btn" class="surg-std-dvkt-cancel-btn" hidden>Giữ mã cũ</button>
                        <button type="button" id="surg-std-dvkt-clear-btn" class="surg-std-dvkt-clear-btn" hidden>Bỏ chọn mã</button>
                    </div>
                </div>
                <div class="surg-rbt-dvkt-hint" data-std-dvkt-hint="1"></div>
            </div>`;
    },

    _renderStandardTop5Suggestions(hostEl, approachGroup = '', methodText = '', diagText = '') {
        if (!hostEl) return;
        const suggEl = hostEl.querySelector('#surg-std-dvkt-suggestions');
        if (!suggEl) return;
        const grp = this._mapApproachToCatalogGroup(approachGroup) || String(approachGroup || '').trim().toLowerCase();
        const mTxt = String(methodText || '').trim();
        const dTxt = String(diagText || '').trim();
        if (!mTxt && !dTxt) {
            if (suggEl.dataset.renderedKey === 'empty' && suggEl.children.length > 0) return;
            suggEl.dataset.renderedKey = 'empty';
            suggEl.innerHTML = '<div class="surg-std-sugg-guide">Bước 1: Gõ Chẩn đoán hoặc Phương pháp phẫu thuật ở trên → Hệ thống sẽ gợi ý 5 mã DVKT phù hợp nhất tại đây để bác sĩ chạm chọn.</div>';
            return;
        }
        const top5 = this._suggestTopStandardDvkt(mTxt, dTxt, grp, 5);
        if (!top5.length) {
            if (suggEl.dataset.renderedKey === 'none' && suggEl.children.length > 0) return;
            suggEl.dataset.renderedKey = 'none';
            suggEl.innerHTML = '<div class="surg-std-sugg-guide">Chưa có mã DVKT gợi ý sát từ khóa — hãy gõ tìm không dấu ở ô dưới hoặc bấm “Ngoài danh mục BVBD”.</div>';
            return;
        }
        const curId = String(hostEl.querySelector('#surg-std-dvkt-id')?.value || '').trim();
        const renderKey = `${grp}|${curId}|${top5.map(p => p.catalogEntryId).join(',')}`;
        if (suggEl.dataset.renderedKey === renderKey && suggEl.querySelectorAll('.surg-std-sugg-btn').length === top5.length) {
            return;
        }
        suggEl.dataset.renderedKey = renderKey;
        suggEl.innerHTML = `
            <div class="surg-std-sugg-title">Gợi ý ${top5.length} mã DVKT phù hợp nhất — chạm 1 lần để chọn:</div>
            <div class="surg-std-sugg-list" role="listbox" aria-label="Gợi ý 5 mã DVKT phù hợp nhất">
                ${top5.map((p, idx) => {
                    const cls = (p.procedureClass && p.procedureClass !== 'unclassified') ? p.procedureClass : 'Chưa PL';
                    const isSel = curId === p.catalogEntryId;
                    return `<button type="button" class="surg-std-sugg-btn ${isSel ? 'is-selected' : ''}" role="option" aria-selected="${isSel ? 'true' : 'false'}" data-std-sugg-eid="${Utils.escapeHtml(p.catalogEntryId)}">
                        <span class="surg-std-sugg-rank">${idx + 1}</span>
                        <span class="surg-std-sugg-name">${Utils.escapeHtml(p.officialName || '')}</span>
                        <span class="surg-std-sugg-meta">
                            <span class="surg-rbt-dvkt-pill ${isSel ? 'is-linked' : ''}">${Utils.escapeHtml(p.catalogEntryId)} · ${Utils.escapeHtml(cls)}</span>
                            <span class="surg-std-sugg-pick">${isSel ? 'Đang chọn' : 'Chọn'}</span>
                        </span>
                    </button>`;
                }).join('')}
            </div>`;

        suggEl.querySelectorAll('.surg-std-sugg-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const chosenId = String(btn.dataset.stdSuggEid || '').trim();
                if (!chosenId) return;
                const idInp = hostEl.querySelector('#surg-std-dvkt-id');
                const reasonInp = hostEl.querySelector('#surg-std-dvkt-outside-reason');
                const searchInp = hostEl.querySelector('#surg-std-dvkt-input');
                const listEl = hostEl.querySelector('#surg-std-dvkt-list');
                const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
                const methEl = form ? form.querySelector('input[name="method"]') : null;
                if (idInp) {
                    idInp.value = chosenId;
                    idInp.dataset.userLocked = '1';
                }
                if (reasonInp) reasonInp.value = '';
                delete hostEl.dataset.changeMode;
                delete hostEl.dataset.prevDvktId;
                if (searchInp) searchInp.value = '';
                if (listEl) listEl.hidden = true;
                this._refreshStandardDvktBadgeAndHint(hostEl, chosenId, methEl?.value || '');
                this._updateColumnHint();
            });
        });
    },

    _renderStandardQuickDetailChips(hostEl, dvktEntryId, hideWhenChanging = false) {
        if (!hostEl) return;
        const chipsEl = hostEl.querySelector('#surg-clinical-detail-chips');
        if (!chipsEl) return;
        const chips = hideWhenChanging ? [] : this.getGenericDvktQuickDetails(dvktEntryId);
        if (!chips.length) {
            chipsEl.hidden = true;
            chipsEl.innerHTML = '';
            delete chipsEl.dataset.renderedForId;
            return;
        }
        if (chipsEl.dataset.renderedForId === dvktEntryId && !chipsEl.hidden && chipsEl.children.length > 0) {
            return;
        }
        chipsEl.dataset.renderedForId = dvktEntryId;
        chipsEl.innerHTML = `
            <span class="surg-std-detail-label">Gợi ý chi tiết kỹ thuật 1 chạm (giữ nguyên Mã DVKT):</span>
            <div class="surg-std-detail-chip-row">
                ${chips.map((txt, idx) => `<button type="button" class="surg-detail-chip" data-detail-idx="${idx}">${Utils.escapeHtml(txt)}</button>`).join('')}
            </div>`;
        chipsEl.querySelectorAll('.surg-detail-chip').forEach((btn, idx) => {
            btn.addEventListener('click', () => {
                const chosen = chips[idx] || '';
                if (!chosen) return;
                const idInp = hostEl.querySelector('#surg-std-dvkt-id');
                if (idInp && dvktEntryId) {
                    idInp.value = dvktEntryId;
                    idInp.dataset.userLocked = '1';
                }
                const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
                const methEl = form ? form.querySelector('input[name="method"]') : null;
                if (methEl) {
                    methEl.value = chosen;
                    methEl.dispatchEvent(new Event('change', { bubbles: true }));
                }
                this._hideAutocomplete('method');
                this._refreshStandardDvktBadgeAndHint(hostEl, dvktEntryId, chosen);
                this._updateColumnHint();
            });
        });
        chipsEl.hidden = false;
    },

    _syncGenericDetailEmphasis(hostEl, entry, methodText = '') {
        if (!hostEl) return;
        const chipsEl = hostEl.querySelector('#surg-clinical-detail-chips');
        if (!chipsEl || chipsEl.hidden) {
            chipsEl?.classList.remove('is-needs-detail');
            return;
        }
        const mNorm = this._normSearch(methodText || '');
        const offNorm = this._normSearch(entry?.officialName || '');
        const needsDetail = Boolean(entry && mNorm && offNorm && mNorm === offNorm);
        chipsEl.classList.toggle('is-needs-detail', needsDetail);
    },

    _refreshStandardDvktBadgeAndHint(hostEl, effId = '', methodText = '') {
        if (!hostEl) return;
        const boxEl = hostEl.querySelector('#surg-std-dvkt-box');
        const idInp = hostEl.querySelector('#surg-std-dvkt-id');
        const val = String(effId != null ? effId : (idInp?.value || '')).trim();
        const isChangeMode = hostEl.dataset.changeMode === '1';
        const prevId = String(hostEl.dataset.prevDvktId || '').trim();

        const selCard = hostEl.querySelector('#surg-std-dvkt-selected-card');
        const pickerEl = hostEl.querySelector('#surg-std-dvkt-picker');
        const clearBtn = hostEl.querySelector('#surg-std-dvkt-clear-btn');
        const cancelChangeBtn = hostEl.querySelector('#surg-std-dvkt-cancel-change-btn');
        const outBtn = hostEl.querySelector('#surg-std-dvkt-outside-btn');
        const badgeSlot = hostEl.querySelector('[data-std-dvkt-badge="1"]');
        const hintSlot = hostEl.querySelector('[data-std-dvkt-hint="1"]');

        const isOut = val.toUpperCase() === 'OUTSIDE_CATALOG';
        const idx = this._getProcedureCatalogIndex();
        const entry = (!isOut && val && idx) ? idx.byId.get(val) : (!isOut && val ? (this._procedureCatalogCache?.procedures || []).find(p => p && p.catalogEntryId === val) : null);
        const showSelectedCard = !isChangeMode && (Boolean(entry) || isOut);

        if (boxEl) {
            boxEl.classList.toggle('is-selected', showSelectedCard && Boolean(entry));
            boxEl.classList.toggle('is-outside', showSelectedCard && isOut);
            boxEl.classList.toggle('is-unselected', !showSelectedCard);
        }

        if (selCard) {
            if (showSelectedCard && entry) {
                const clsPart = (entry.procedureClass && entry.procedureClass !== 'unclassified') ? entry.procedureClass : 'Chưa PL';
                const bytCode = (Array.isArray(entry.dvktCodes) && entry.dvktCodes[0]) ? String(entry.dvktCodes[0]).trim() : '';
                selCard.classList.remove('is-outside');
                selCard.innerHTML = `
                    <div class="surg-std-sel-main">
                        <div class="surg-std-sel-status">${this._ico('check-circle', 15)} ĐÃ CHỌN XONG MÃ DVKT PHÂN CỘT</div>
                        <div class="surg-std-sel-name">${Utils.escapeHtml(entry.officialName || '')}</div>
                        <div class="surg-std-sel-meta">
                            <span class="surg-rbt-dvkt-pill is-linked"><span class="dvkt-code">${Utils.escapeHtml(entry.catalogEntryId)}</span>${bytCode ? ` · <span class="dvkt-code">${Utils.escapeHtml(bytCode)}</span>` : ''} · ${Utils.escapeHtml(clsPart)}</span>
                        </div>
                    </div>
                    <button type="button" id="surg-std-dvkt-change-btn" class="surg-std-dvkt-change-btn">${this._ico('edit', 14)} Đổi mã</button>`;
                selCard.hidden = false;
            } else if (showSelectedCard && isOut) {
                const savedOutReason = String(hostEl.querySelector('#surg-std-dvkt-outside-reason')?.value || '').trim();
                selCard.classList.add('is-outside');
                selCard.innerHTML = `
                    <div class="surg-std-sel-main">
                        <div class="surg-std-sel-status">${this._ico('check-circle', 15)} ĐÃ XÁC NHẬN: NGOÀI DANH MỤC BVBD</div>
                        <div class="surg-std-sel-name">Ca ngoài danh mục DVKT BVBD — vẫn lưu bình thường để Ban Chủ nhiệm đối chiếu cột tại Duyệt mổ.</div>
                        ${savedOutReason ? `<div class="surg-outside-reason-note">Lý do kỹ thuật: ${Utils.escapeHtml(savedOutReason)}</div>` : ''}
                    </div>
                    <button type="button" id="surg-std-dvkt-change-btn" class="surg-std-dvkt-change-btn">${this._ico('edit', 14)} Đổi mã</button>`;
                selCard.hidden = false;
            } else {
                selCard.hidden = true;
                selCard.innerHTML = '';
            }

            const changeBtn = selCard.querySelector('#surg-std-dvkt-change-btn');
            if (changeBtn && idInp) {
                changeBtn.addEventListener('click', () => {
                    hostEl.dataset.prevDvktId = idInp.value || '';
                    hostEl.dataset.changeMode = '1';
                    const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
                    const mVal = form?.querySelector('input[name="method"]')?.value || methodText || '';
                    this._refreshStandardDvktBadgeAndHint(hostEl, idInp.value, mVal);
                    setTimeout(() => { hostEl.querySelector('#surg-std-dvkt-input')?.focus(); }, 20);
                });
            }
        }

        if (pickerEl) {
            pickerEl.hidden = showSelectedCard;
        }
        if (cancelChangeBtn) {
            cancelChangeBtn.hidden = !(isChangeMode && prevId);
        }
        if (clearBtn) {
            clearBtn.hidden = !(isChangeMode && Boolean(val));
        }
        if (outBtn) {
            outBtn.classList.toggle('is-active', isOut);
            outBtn.setAttribute('aria-pressed', isOut ? 'true' : 'false');
        }
        if (badgeSlot) {
            if (entry) {
                const cls = (entry.procedureClass && entry.procedureClass !== 'unclassified') ? entry.procedureClass : 'Chưa PL';
                badgeSlot.innerHTML = `<span class="surg-rbt-dvkt-pill is-linked" title="${Utils.escapeHtml(entry.officialName || '')}">✓ Đã chọn · <span class="dvkt-code">${Utils.escapeHtml(entry.catalogEntryId)}</span> · ${Utils.escapeHtml(cls)}</span>`;
            } else if (isOut) {
                badgeSlot.innerHTML = '<span class="surg-rbt-dvkt-pill is-pending">✓ Ngoài danh mục · BCN duyệt sau</span>';
            } else {
                badgeSlot.innerHTML = '<span class="surg-rbt-dvkt-pill is-pending">Chưa chọn mã DVKT</span>';
            }
        }
        if (hintSlot) {
            if (showSelectedCard) {
                hintSlot.innerHTML = '';
            } else if (isChangeMode && (entry || isOut)) {
                const curLabel = entry ? `${entry.catalogEntryId} — ${entry.officialName}` : 'Ngoài danh mục BVBD';
                hintSlot.innerHTML = `<span class="is-warn">${this._ico('alert-triangle', 14)} Đang chọn lại mã (hiện giữ: ${Utils.escapeHtml(curLabel)}). Bấm gợi ý mới, “Ngoài danh mục” hoặc “Giữ mã cũ”.</span>`;
            } else {
                const hasMeth = Boolean(String(methodText || '').trim());
                hintSlot.innerHTML = hasMeth
                    ? `<span class="is-warn">${this._ico('alert-triangle', 14)} Chưa chọn mã DVKT — chạm 1 trong 5 gợi ý phía trên hoặc tìm không dấu trước khi xác nhận Ngoài danh mục.</span>`
                    : '';
            }
        }

        if (!showSelectedCard) {
            const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
            const curAp = document.getElementById('surgery-approach')?.value || hostEl.dataset.lastApproachGroup || 'mo';
            const mTxt = form?.querySelector('input[name="method"]')?.value ?? methodText ?? '';
            const dTxt = form?.querySelector('input[name="diagnosis"]')?.value ?? '';
            this._renderStandardTop5Suggestions(hostEl, curAp, mTxt, dTxt);
        }
        this._renderStandardQuickDetailChips(hostEl, entry ? entry.catalogEntryId : '', !showSelectedCard);
        this._syncGenericDetailEmphasis(hostEl, entry, methodText);
    },

    readStandardDvktPayload(approachType = '', methodText = '', diagText = '') {
        const empty = { dvktEntryId: '', dvktCode: '', dvktOfficialName: '', procedureClass: '', dvktOutsideReason: '' };
        if (approachType !== 'mo' && approachType !== 'noisoi') return empty;
        const idEl = document.getElementById('surg-std-dvkt-id');
        const reasonEl = document.getElementById('surg-std-dvkt-outside-reason');
        let rawVal = String(idEl ? idEl.value : '').trim();
        if (!rawVal && this._pendingDialogDvktId) {
            rawVal = String(this._pendingDialogDvktId).trim();
        }
        const pendingReason = String(this._pendingDialogOutsideReason || '').trim();
        this._pendingDialogDvktId = '';
        this._pendingDialogOutsideReason = '';
        if (!rawVal) return empty;
        if (rawVal.toUpperCase() === 'OUTSIDE_CATALOG') {
            const rVal = String((reasonEl ? reasonEl.value : '') || pendingReason).trim().slice(0, 160);
            return { dvktEntryId: 'OUTSIDE_CATALOG', dvktCode: '', dvktOfficialName: '', procedureClass: '', dvktOutsideReason: rVal };
        }
        const res = this.resolveStandardDvktForForm({
            approachType,
            dvktEntryId: rawVal,
            method: methodText,
            diagnosis: diagText
        });
        return {
            dvktEntryId: res.dvktEntryId || '',
            dvktCode: res.dvktCode || '',
            dvktOfficialName: res.dvktOfficialName || '',
            procedureClass: res.procedureClass || '',
            dvktOutsideReason: ''
        };
    },

    _syncSurgeryFormStandardDvktHost(existingRec = null) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const dvktHost = document.getElementById('surg-std-dvkt-host');
        const noticeHost = document.getElementById('surg-std-notice-host');
        if (!form) return;
        const stype = form.querySelector('select[name="surgeryType"]')?.value || '';
        const ap = document.getElementById('surgery-approach')?.value || '';
        const isStd = (ap === 'mo' || ap === 'noisoi') && stype !== 'robot';

        if (noticeHost) {
            noticeHost.hidden = !isStd;
            noticeHost.innerHTML = isStd ? this.renderStandardTwoLayerNoticeHtml('surgery') : '';
        }
        if (!dvktHost) return;
        dvktHost.hidden = !isStd;
        if (!isStd) return;

        const diagEl = form.querySelector('input[name="diagnosis"]');
        const methEl = form.querySelector('input[name="method"]');
        const grp = ap;

        const bindAndHydrate = () => {
            const curIdEl = dvktHost.querySelector('#surg-std-dvkt-id');
            let curVal = curIdEl ? String(curIdEl.value || '').trim() : '';
            const wasLocked = Boolean(curIdEl && curIdEl.dataset.userLocked === '1');
            const prevGrp = dvktHost.dataset.lastApproachGroup || '';
            const switchedGroup = Boolean(prevGrp && prevGrp !== grp);

            if (switchedGroup && curVal && curVal !== 'OUTSIDE_CATALOG') {
                const idx = this._getProcedureCatalogIndex();
                const curEntry = idx ? idx.byId.get(curVal) : null;
                if (curEntry && curEntry.approachGroup !== grp) {
                    curVal = '';
                    delete dvktHost.dataset.changeMode;
                    delete dvktHost.dataset.prevDvktId;
                }
            }
            const seedExplicit = curVal || existingRec?.dvktEntryId || existingRec?.clinicalClassification?.procedureClass?.confirmedCatalogEntryId || '';
            const methText = methEl ? String(methEl.value || '').trim() : '';
            const diagText = diagEl ? String(diagEl.value || '').trim() : '';
            const prevReasonEl = dvktHost.querySelector('#surg-std-dvkt-outside-reason');
            const seedOutsideReason = prevReasonEl
                ? String(prevReasonEl.value || '').trim()
                : String(existingRec?.dvktOutsideReason || '').trim();

            dvktHost.dataset.lastApproachGroup = grp;
            dvktHost.innerHTML = this.renderStandardDvktFieldHtml({
                approachType: grp,
                selectedEntryId: seedExplicit,
                methodText: methText,
                diagText: diagText,
                outsideReason: seedOutsideReason
            });

            const idInp = dvktHost.querySelector('#surg-std-dvkt-id');
            const reasonInp = dvktHost.querySelector('#surg-std-dvkt-outside-reason');
            if (idInp && wasLocked && !switchedGroup && curVal) {
                idInp.dataset.userLocked = '1';
            }
            const searchInp = dvktHost.querySelector('#surg-std-dvkt-input');
            const listEl = dvktHost.querySelector('#surg-std-dvkt-list');
            const clearBtn = dvktHost.querySelector('#surg-std-dvkt-clear-btn');
            const cancelChangeBtn = dvktHost.querySelector('#surg-std-dvkt-cancel-change-btn');
            const outBtn = dvktHost.querySelector('#surg-std-dvkt-outside-btn');

            const renderFilteredDropdown = (q) => {
                if (!listEl) return;
                const activeGrp = document.getElementById('surgery-approach')?.value || grp;
                const matches = this._filterStandardDvktEntries(q, activeGrp, 12);
                if (!matches.length) {
                    listEl.innerHTML = '<div class="surg-std-dvkt-empty">Không thấy mã khớp — có thể bấm “Ngoài danh mục BVBD”.</div>';
                    listEl.hidden = false;
                    return;
                }
                const curSelId = idInp ? idInp.value : '';
                listEl.innerHTML = matches.map(p => {
                    const cls = (p.procedureClass && p.procedureClass !== 'unclassified') ? p.procedureClass : 'Chưa PL';
                    const isSel = curSelId === p.catalogEntryId;
                    return `<button type="button" class="surg-std-dvkt-opt ${isSel ? 'is-selected' : ''}" role="option" aria-selected="${isSel ? 'true' : 'false'}" data-std-eid="${Utils.escapeHtml(p.catalogEntryId)}">
                        <span class="surg-std-dvkt-opt-name">${Utils.escapeHtml(p.officialName || '')}</span>
                        <span class="surg-rbt-dvkt-pill ${isSel ? 'is-linked' : ''}">${Utils.escapeHtml(p.catalogEntryId)} · ${Utils.escapeHtml(cls)}</span>
                    </button>`;
                }).join('');
                listEl.querySelectorAll('.surg-std-dvkt-opt').forEach(optBtn => {
                    optBtn.addEventListener('mousedown', (ev) => {
                        ev.preventDefault();
                        const chosenId = optBtn.dataset.stdEid || '';
                        if (idInp) {
                            idInp.value = chosenId;
                            idInp.dataset.userLocked = '1';
                        }
                        if (reasonInp) reasonInp.value = '';
                        delete dvktHost.dataset.changeMode;
                        delete dvktHost.dataset.prevDvktId;
                        if (searchInp) searchInp.value = '';
                        listEl.hidden = true;
                        this._refreshStandardDvktBadgeAndHint(dvktHost, chosenId, methEl?.value || '');
                        this._updateColumnHint();
                    });
                });
                listEl.hidden = false;
            };

            if (searchInp) {
                searchInp.addEventListener('focus', () => renderFilteredDropdown(searchInp.value));
                searchInp.addEventListener('input', () => renderFilteredDropdown(searchInp.value));
                searchInp.addEventListener('blur', () => {
                    setTimeout(() => { if (listEl) listEl.hidden = true; }, 160);
                });
            }
            if (cancelChangeBtn && idInp) {
                cancelChangeBtn.addEventListener('click', () => {
                    const restoreId = String(dvktHost.dataset.prevDvktId || idInp.value || '').trim();
                    if (restoreId) {
                        idInp.value = restoreId;
                        idInp.dataset.userLocked = '1';
                    }
                    delete dvktHost.dataset.changeMode;
                    delete dvktHost.dataset.prevDvktId;
                    if (searchInp) searchInp.value = '';
                    if (listEl) listEl.hidden = true;
                    this._refreshStandardDvktBadgeAndHint(dvktHost, idInp.value, methEl?.value || '');
                    this._updateColumnHint();
                });
            }
            if (clearBtn && idInp) {
                clearBtn.addEventListener('click', () => {
                    idInp.value = '';
                    delete idInp.dataset.userLocked;
                    if (reasonInp) reasonInp.value = '';
                    delete dvktHost.dataset.changeMode;
                    delete dvktHost.dataset.prevDvktId;
                    if (searchInp) searchInp.value = '';
                    if (listEl) listEl.hidden = true;
                    this._refreshStandardDvktBadgeAndHint(dvktHost, '', methEl?.value || '');
                    this._updateColumnHint();
                });
            }
            if (outBtn && idInp) {
                outBtn.addEventListener('click', () => {
                    const curAp = document.getElementById('surgery-approach')?.value || grp;
                    this._openOutsideCatalogGuardDialog({
                        source: 'form',
                        rawMethod: methEl ? String(methEl.value || '').trim() : '',
                        diagText: diagEl ? String(diagEl.value || '').trim() : '',
                        approachType: curAp
                    });
                });
            }
            this._refreshStandardDvktBadgeAndHint(dvktHost, idInp ? idInp.value : '', methText);
        };

        dvktHost._stdDvktHydrate = bindAndHydrate;
        if (!dvktHost.querySelector('#surg-std-dvkt-box') || dvktHost.dataset.lastApproachGroup !== grp) {
            bindAndHydrate();
        } else {
            const idInp = dvktHost.querySelector('#surg-std-dvkt-id');
            this._refreshStandardDvktBadgeAndHint(dvktHost, idInp ? idInp.value : '', methEl?.value || '');
        }

        const autoSyncFromInputs = () => {
            const curAp = document.getElementById('surgery-approach')?.value || '';
            const curStype = form.querySelector('select[name="surgeryType"]')?.value || '';
            if ((curAp !== 'mo' && curAp !== 'noisoi') || curStype === 'robot') return;
            if (methEl && methEl.dataset && methEl.dataset.pickedDvktId && !methEl.dataset.pickedDvktId.startsWith('ROBOT-')) {
                delete methEl.dataset.pickedDvktId;
            }
            const idInp = dvktHost.querySelector('#surg-std-dvkt-id');
            if (!idInp) return;
            const mVal = methEl ? methEl.value : '';
            const dVal = diagEl ? diagEl.value : '';
            const hasMeth = Boolean(String(mVal || '').trim());
            const prevHasMeth = dvktHost.dataset.lastHasMethod;
            dvktHost.dataset.lastHasMethod = hasMeth ? '1' : '0';
            if (!idInp.value || dvktHost.dataset.changeMode === '1') {
                this._renderStandardTop5Suggestions(dvktHost, curAp, mVal, dVal);
                if (!idInp.value && prevHasMeth !== dvktHost.dataset.lastHasMethod) {
                    this._refreshStandardDvktBadgeAndHint(dvktHost, '', mVal);
                }
            }
            this._updateColumnHint();
        };

        if (methEl && methEl.dataset.stdSyncBound !== '1') {
            methEl.dataset.stdSyncBound = '1';
            methEl.addEventListener('input', autoSyncFromInputs);
            methEl.addEventListener('change', autoSyncFromInputs);
        }
        if (diagEl && diagEl.dataset.stdSyncBound !== '1') {
            diagEl.dataset.stdSyncBound = '1';
            diagEl.addEventListener('input', autoSyncFromInputs);
            diagEl.addEventListener('change', autoSyncFromInputs);
        }
    },

    resolveProcedureClassForCase(s) {
        if (!s) return '';
        if (s.approachType === 'nsth') return '';
        if (s.approachType === 'robot' || s.surgeryType === 'robot') {
            const ccPc = s.clinicalClassification?.procedureClass || {};
            const verifiedCls = String(ccPc.verifiedClass || '').trim();
            if (verifiedCls && verifiedCls !== 'unclassified') return verifiedCls;
            const explicit = String(s.procedureClass || s.dvktClass || s.matchedClass || '').trim();
            if (explicit && explicit !== 'unclassified') return explicit;
            const confCls = String(ccPc.confirmedClass || '').trim();
            if (confCls && confCls !== 'unclassified') return confCls;
            const rDvkt = this.resolveRobotDvktForCase(s);
            if (rDvkt.dvktEntryId === 'OUTSIDE_CATALOG') return '';
            if (rDvkt.procedureClass && rDvkt.procedureClass !== 'unclassified') return rDvkt.procedureClass;
        }
        const eidRaw = String(s.dvktEntryId || '').trim();
        if (eidRaw.toUpperCase() === 'OUTSIDE_CATALOG') return '';
        const explicit = String(s.procedureClass || s.dvktClass || s.matchedClass || '').trim();
        if (explicit && explicit !== 'unclassified') return explicit;
        if (eidRaw) {
            const idxEarly = this._getProcedureCatalogIndex();
            const entryById = idxEarly
                ? idxEarly.byId.get(eidRaw)
                : (Array.isArray(this._procedureCatalogCache?.procedures) ? this._procedureCatalogCache.procedures.find(p => p && p.catalogEntryId === eidRaw) : null);
            if (entryById && entryById.procedureClass && entryById.procedureClass !== 'unclassified') {
                return entryById.procedureClass;
            }
        }
        const normMethod = this._normSearch(s.method || '');
        if (!normMethod) return '';
        const idx = this._getProcedureCatalogIndex();
        if (!idx) return '';

        const targetGroup = this._mapApproachToCatalogGroup(s.approachType) || '';
        const memoKey = `${targetGroup}\0${normMethod}`;
        if (idx.resolvedClassByKey.has(memoKey)) {
            return idx.resolvedClassByKey.get(memoKey);
        }

        let matched = targetGroup ? idx.byGroupAndNorm.get(`${targetGroup}\0${normMethod}`) : null;
        if (!matched) {
            matched = idx.byNorm.get(normMethod) || null;
        }
        if (!matched && normMethod.length >= 8) {
            const fuzzyList = idx.fuzzyList;
            for (let i = 0; i < fuzzyList.length; i++) {
                const item = fuzzyList[i];
                const appOk = !targetGroup || item.approachGroup === targetGroup || (targetGroup === 'robot' && item.approachGroup === 'noisoi');
                if (appOk && (item.normName.includes(normMethod) || normMethod.includes(item.normName))) {
                    matched = item.proc;
                    break;
                }
            }
        }
        const cls = (matched && matched.procedureClass && matched.procedureClass !== 'unclassified')
            ? matched.procedureClass
            : '';
        if (idx.resolvedClassByKey.size > 4000) idx.resolvedClassByKey.clear();
        idx.resolvedClassByKey.set(memoKey, cls);
        return cls;
    },

    evaluateCaseColumnStatus(s) {
        const res = {
            procClass: '',
            procClassHtml: '<span class="surg-proc-class-muted">Chưa xếp loại (tự do / ngoài danh mục)</span>',
            surgeonColBadgeHtml: '',
            isOverColumn: false,
            reason: '',
            exempt: false
        };
        if (!s) return res;

        const dateRes = this.resolveAttendingColumnForDate(s.mainSurgeon, s.date);
        const col = dateRes.col;
        const yearSuffix = dateRes.effectiveYear ? ` (${dateRes.effectiveYear})` : '';

        if (col && (col.open || col.lap)) {
            const openLbl = this._formatColumnShortDisplay(col.open);
            const lapLbl = this._formatColumnShortDisplay(col.lap);
            const robotBadge = col.robot ? ' · 🤖 Robot' : '';
            let colText = '';
            let badgeGrade = '';
            if (s.approachType === 'mo' && openLbl) {
                colText = `Cột ${openLbl} (Mổ mở)${robotBadge}`;
                badgeGrade = openLbl;
            } else if (s.approachType === 'noisoi' && lapLbl) {
                colText = `Cột ${lapLbl} (Nội soi)${robotBadge}`;
                badgeGrade = lapLbl;
            } else if (openLbl && lapLbl && openLbl === lapLbl) {
                colText = `Cột ${openLbl}${robotBadge}`;
                badgeGrade = openLbl;
            } else {
                colText = `Mở: ${openLbl || '—'} · NS: ${lapLbl || '—'}${robotBadge}`;
                badgeGrade = 'split';
            }
            const colBadgeSuffix = badgeGrade === 'ĐB' ? 'db' : (badgeGrade || 'i').toLowerCase();
            res.surgeonColBadgeHtml = ` <span class="staff-col-badge staff-col-badge--${colBadgeSuffix}" title="Bảng xếp cột ${dateRes.effectiveYear || ''}${dateRes.fallbackNotice ? ' · ' + dateRes.fallbackNotice : ''}">${Utils.escapeHtml(colText)}${Utils.escapeHtml(yearSuffix)}</span>`;
        } else if (s.mainSurgeon && !dateRes.exemptPreBaseline) {
            res.surgeonColBadgeHtml = ' <span class="surg-col-external-tag">Ngoài khoa / Chưa xếp cột</span>';
        }

        if (s.approachType === 'nsth') {
            res.exempt = true;
            res.procClassHtml = '<span class="surg-proc-class-muted">Miễn áp dụng phân cột (NSTH)</span>';
            return res;
        }

        const procClass = this.resolveProcedureClassForCase(s);
        res.procClass = procClass;
        if (procClass) {
            const procDisplay = this._formatProcClassDisplay(procClass);
            const upCls = String(procClass).toUpperCase().trim();
            const isTtDb = (upCls === 'TT-ĐB' || upCls === 'TT-DB');
            const score = this._colRankScore(procClass);
            const clsTag = isTtDb ? 'ttdb' : (score === 4 ? 'db' : score === 3 ? 'i' : score === 2 ? 'ii' : 'iii');
            res.procClassHtml = `<span class="surg-proc-class-badge surg-proc-class-badge--${clsTag}">${Utils.escapeHtml(procDisplay)}</span>`;
        }

        if (dateRes.exemptPreBaseline || !col) {
            if (dateRes.exemptPreBaseline) res.exempt = true;
            return res;
        }

        const robotSet = this._getRobotCertifiedSet();
        if (s.approachType === 'robot') {
            const hasRobotCert = Boolean(col.robot) || robotSet.has(Number(s.mainSurgeon));
            if (!hasRobotCert) {
                res.isOverColumn = true;
                const baseLbl = this._formatColumnShortDisplay(col.lap || col.open);
                res.reason = `Ca mổ Robot nhưng BS mổ chính (${baseLbl ? 'Cột ' + baseLbl : 'chưa có chứng chỉ'}) chưa có chứng chỉ Robot${yearSuffix}`;
                return res;
            }
        }

        if (procClass) {
            const procScore = this._colRankScore(procClass);
            const openScore = this._colRankScore(col.open);
            const lapScore = this._colRankScore(col.lap);
            let surgeonScore = Math.max(openScore, lapScore);
            let colCode = col.open || col.lap || '';
            if (s.approachType === 'mo') {
                surgeonScore = openScore;
                colCode = col.open || '';
            } else if (s.approachType === 'noisoi' || s.approachType === 'robot') {
                surgeonScore = lapScore;
                colCode = col.lap || '';
            }
            if (procScore > 0 && surgeonScore > 0 && procScore > surgeonScore) {
                res.isOverColumn = true;
                const procDisplay = this._formatProcClassDisplay(procClass);
                const colDisplay = this._formatColumnShortDisplay(colCode);
                res.reason = `Xếp loại ${procDisplay} vượt Cột ${colDisplay} của BS mổ chính${yearSuffix}`;
            }
        }
        return res;
    },

    _renderOverColumnWarningBadge(s) {
        const st = this.evaluateCaseColumnStatus(s);
        if (!st.isOverColumn) return '';
        return `<span class="surg-overcol-badge" title="${Utils.escapeHtml(st.reason)}" aria-label="${Utils.escapeHtml(st.reason)}">!</span>`;
    },

    _getSurgeryWeekDays(baseDateStr) {
        let base;
        if (baseDateStr && /^\d{4}-\d{2}-\d{2}/.test(baseDateStr)) {
            const parts = baseDateStr.split('T')[0].split('-');
            base = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        } else {
            base = new Date();
        }
        if (isNaN(base.getTime())) base = new Date();
        const dow = base.getDay();
        const monday = new Date(base);
        monday.setDate(base.getDate() - (dow === 0 ? 6 : dow - 1));
        monday.setHours(0, 0, 0, 0);
        const dayNames = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
        return Array.from({ length: 6 }, (_, idx) => {
            const d = new Date(monday);
            d.setDate(monday.getDate() + idx);
            return {
                iso: this.dateStr(d),
                dayLabel: dayNames[idx],
                dateLabel: `${d.getDate()}/${d.getMonth() + 1}`
            };
        });
    },

    _shortDocLabel(doc, allDocs) {
        if (!doc) return '';
        const rawTitle = String(doc.title || '').trim();
        let shortTitle = rawTitle;
        if (/TS\.\s*BSCKII/i.test(rawTitle)) shortTitle = 'TS.';
        else if (/BSCKII/i.test(rawTitle)) shortTitle = 'CKII.';
        else if (/BSCKI/i.test(rawTitle)) shortTitle = 'CKI.';
        else if (/ThS/i.test(rawTitle)) shortTitle = 'ThS.';
        else if (/BS/i.test(rawTitle)) shortTitle = 'BS.';

        const parts = String(doc.name || '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return shortTitle || '';
        const lastWord = parts[parts.length - 1];
        const normLast = this._normSearch(lastWord);
        const dupCount = Array.isArray(allDocs)
            ? allDocs.filter(other => {
                const op = String(other?.name || '').trim().split(/\s+/).filter(Boolean);
                return op.length && this._normSearch(op[op.length - 1]) === normLast;
            }).length
            : 0;

        let displayName = lastWord;
        if (dupCount > 1 && parts.length >= 2) {
            const initials = parts.slice(0, -1).map(p => p.charAt(0).toUpperCase() + '.').join('');
            displayName = `${initials} ${lastWord}`;
        }
        return shortTitle ? `${shortTitle} ${displayName}` : displayName;
    },

    _getFormDoctorsContext() {
        const staff = Store.getAll('staff').filter(st =>
            st.role && (st.role.includes('Bác sĩ') || st.role.includes('Trưởng khoa') || st.role.includes('Phó trưởng khoa'))
        );
        const mainSurgeonStaff = staff.filter(st => {
            if (typeof SAP_TRAINEE_IDS !== 'undefined' && SAP_TRAINEE_IDS.has(Number(st.id))) return false;
            const rl = String(st.role || '').toLowerCase();
            return !rl.includes('học viên') && !rl.includes('nội trú');
        });
        const extDocs = Store.getAll('externalDoctors') || [];
        return { staff, mainSurgeonStaff, extDocs };
    },

    _renderDocPickerChips(fieldName) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const { staff, mainSurgeonStaff, extDocs } = this._getFormDoctorsContext();
        const khoaDocs = fieldName === 'mainSurgeon' ? mainSurgeonStaff : staff;
        const allDocs = [...khoaDocs, ...extDocs];
        const selectEl = form.querySelector(`select[name="${fieldName}"]`);
        const selectedVal = selectEl ? String(selectEl.value || '') : '';
        const activeTab = (this._docPickerTabs && this._docPickerTabs[fieldName]) || 'khoa';
        const qNorm = this._normSearch((this._docPickerQueries && this._docPickerQueries[fieldName]) || '');

        let listDocs = qNorm
            ? allDocs.filter(d => this._normSearch(`${d.title || ''} ${d.name || ''}`).includes(qNorm))
            : (activeTab === 'ext' ? extDocs : khoaDocs);

        // Render selected indicator pill
        const selBox = document.getElementById(`surg-doc-selected-${fieldName}`);
        const assistHeaderPill = fieldName === 'assistSurgeon1' ? document.getElementById('surg-assist-header-pill') : null;
        const matchedDoc = allDocs.find(d => String(d.id) === selectedVal);
        const pillHtml = matchedDoc
            ? (() => {
                const fullName = Utils.escapeHtml(`${matchedDoc.title ? matchedDoc.title + ' ' : ''}${matchedDoc.name || ''}`.trim());
                return `<span class="surg-doc-picked-pill" title="${fullName}"><span>✓ ${fullName}</span><button type="button" class="surg-doc-clear-btn" onclick="SurgeryPage._clearDocChip('${fieldName}')" aria-label="Bỏ chọn bác sĩ">×</button></span>`;
            })()
            : '';
        if (selBox) {
            selBox.innerHTML = pillHtml || `<span class="surg-doc-picked-empty">Chưa chọn — chạm chip bên dưới</span>`;
        }
        if (assistHeaderPill) {
            assistHeaderPill.innerHTML = pillHtml;
            this._syncAssistToggleLabel();
        }

        // Sync tab pill states
        const pickerEl = document.querySelector(`.surg-doc-picker[data-target="${fieldName}"]`);
        if (pickerEl) {
            pickerEl.querySelectorAll('.surg-doc-tab').forEach(btn => {
                const isActive = !qNorm && btn.dataset.tab === activeTab;
                btn.classList.toggle('active', isActive);
                btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
            });
        }

        const chipsWrap = document.getElementById(`surg-doc-chips-${fieldName}`);
        if (!chipsWrap) return;
        if (!listDocs.length) {
            chipsWrap.innerHTML = `<div class="surg-doc-empty">Không tìm thấy bác sĩ phù hợp</div>`;
            return;
        }
        const isRobotAssistPicker = fieldName === 'assistSurgeon1'
            && form
            && (form.querySelector('select[name="surgeryType"]')?.value === 'robot' || document.getElementById('surgery-approach')?.value === 'robot');
        const pickerDate = isRobotAssistPicker ? String(form.querySelector('input[name="date"]')?.value || '').trim() : '';
        const pickerMainId = isRobotAssistPicker ? parseInt(form.querySelector('select[name="mainSurgeon"]')?.value || '0', 10) : 0;
        const pickerSlot = isRobotAssistPicker
            ? String(document.getElementById('surg-inp-robot-slot')?.value || (document.getElementById('is-first-case')?.checked ? 'Ca 1' : '')).trim()
            : '';
        const pickerConflicts = (isRobotAssistPicker && typeof SchedulePage !== 'undefined' && SchedulePage._getDutyConflictsForDate)
            ? SchedulePage._getDutyConflictsForDate(pickerDate)
            : { trucKhoa: new Set(), trucBV: new Set() };

        chipsWrap.innerHTML = listDocs.map(doc => {
            const isSel = selectedVal && String(doc.id) === selectedVal;
            const oid = parseInt(doc.id, 10);
            let fullName = `${doc.title ? doc.title + ' ' : ''}${doc.name || ''}`.trim();
            let shortLabel = this._shortDocLabel(doc, allDocs);
            let chipDisabled = false;
            if (isRobotAssistPicker) {
                const hardReasons = [];
                if (pickerMainId && oid === pickerMainId) hardReasons.push('PTV chính');
                if (pickerConflicts.trucKhoa.has(oid)) hardReasons.push('Đang trực khoa');
                if (hardReasons.length && !isSel) {
                    chipDisabled = true;
                    fullName += ` (${hardReasons.join(' · ')})`;
                } else if (pickerConflicts.trucBV.has(oid)) {
                    const isWarnSlot = (pickerSlot === 'Ca 2' || pickerSlot === 'Ca 3');
                    fullName += isWarnSlot ? ` (⚠️ Đang Trực BV · ${pickerSlot})` : ' (Trực BV)';
                    if (isWarnSlot) shortLabel += ' ⚠️';
                }
            }
            return `<button type="button" class="surg-doc-chip ${isSel ? 'active' : ''}" data-doc-id="${doc.id}" aria-pressed="${isSel ? 'true' : 'false'}" ${chipDisabled ? 'disabled' : ''} title="${Utils.escapeHtml(fullName)}" onclick="SurgeryPage._selectDocChip('${fieldName}', ${doc.id})">${Utils.escapeHtml(shortLabel)}</button>`;
        }).join('');
    },

    _switchDocTab(fieldName, tab) {
        if (!this._docPickerTabs) this._docPickerTabs = {};
        if (!this._docPickerQueries) this._docPickerQueries = {};
        this._docPickerTabs[fieldName] = tab;
        this._docPickerQueries[fieldName] = '';
        const searchInp = document.querySelector(`.surg-doc-picker[data-target="${fieldName}"] .surg-doc-search`);
        if (searchInp) searchInp.value = '';
        this._renderDocPickerChips(fieldName);
    },

    _filterDocChips(fieldName, val) {
        if (!this._docPickerQueries) this._docPickerQueries = {};
        this._docPickerQueries[fieldName] = val || '';
        this._renderDocPickerChips(fieldName);
    },

    _selectDocChip(fieldName, docId) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const selectEl = form.querySelector(`select[name="${fieldName}"]`);
        if (!selectEl) return;
        const targetVal = String(docId);
        selectEl.value = (String(selectEl.value) === targetVal) ? '' : targetVal;
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        this._renderDocPickerChips(fieldName);
        if (fieldName === 'mainSurgeon') {
            this._updateColumnHint();
            this._refreshRobotExtraAssistOptions();
            this._updateRobotLiveAlerts();
        }
        if (fieldName === 'assistSurgeon1') {
            this._refreshRobotExtraAssistOptions();
            this._updateRobotLiveAlerts();
            if (selectEl.value) this._toggleAssistPicker(false);
        }
    },

    _clearDocChip(fieldName) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const selectEl = form.querySelector(`select[name="${fieldName}"]`);
        if (!selectEl) return;
        selectEl.value = '';
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        this._renderDocPickerChips(fieldName);
        if (fieldName === 'mainSurgeon') {
            this._updateColumnHint();
            this._refreshRobotExtraAssistOptions();
            this._updateRobotLiveAlerts();
        }
        if (fieldName === 'assistSurgeon1') {
            this._refreshRobotExtraAssistOptions();
            this._updateRobotLiveAlerts();
        }
    },

    _syncAssistToggleLabel(isExpanded) {
        const body = document.getElementById('surg-assist-picker-body');
        const toggleBtn = document.getElementById('surg-assist-toggle-btn');
        if (!body || !toggleBtn) return;
        const expanded = (typeof isExpanded === 'boolean') ? isExpanded : !body.classList.contains('is-collapsed-mobile');
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const hasVal = Boolean(form?.querySelector('select[name="assistSurgeon1"]')?.value);
        toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        toggleBtn.innerHTML = expanded
            ? '▾ Thu gọn BS phụ 1'
            : (hasVal ? `${this._ico('edit', 14)} Đổi BS phụ 1` : '＋ Chọn BS phụ 1 (tùy chọn)');
    },

    _toggleAssistPicker(forceOpen) {
        const body = document.getElementById('surg-assist-picker-body');
        const toggleBtn = document.getElementById('surg-assist-toggle-btn');
        if (!body || !toggleBtn) return;
        const nextOpen = (typeof forceOpen === 'boolean') ? forceOpen : body.classList.contains('is-collapsed-mobile');
        this._formAssistExpanded = nextOpen;
        body.classList.toggle('is-collapsed-mobile', !nextOpen);
        this._syncAssistToggleLabel(nextOpen);
    },

    _normalizeRobotSystemCode(val) {
        const rawSys = String(val == null ? '' : val).trim().toUpperCase();
        if (['H', 'H1', 'H2', 'HINOTORI', 'HINOTORI 1', 'HINOTORI 2'].includes(rawSys)) return 'H';
        if (['D', 'DAVINCI', 'DA VINCI'].includes(rawSys)) return 'D';
        return '';
    },

    _getRobotSystemsFromCache() {
        if (this._procedureCatalogCache && this._procedureCatalogCache.robotSystems) {
            return this._procedureCatalogCache.robotSystems;
        }
        if (typeof RobotSchedulePage !== 'undefined' && RobotSchedulePage._bootstrap && RobotSchedulePage._bootstrap.robotSystems) {
            return RobotSchedulePage._bootstrap.robotSystems;
        }
        return {
            H: { code: 'H', label: 'Hinotori', shortLabel: 'H', slotsPerCaseSlot: 2, standardDailySlots: 4, maxDailySlots: 6 },
            D: { code: 'D', label: 'Da Vinci', shortLabel: 'D', slotsPerCaseSlot: 1, standardDailySlots: 3, maxDailySlots: 3 }
        };
    },

    _getRobotSystemSlotInfo(s) {
        if (!s || (s.approachType !== 'robot' && s.surgeryType !== 'robot')) {
            return { isRobot: false, sys: '', sysLabel: '', slot: '' };
        }
        const sys = this._normalizeRobotSystemCode(s.robotSystem || (s.robotSyncMeta && s.robotSyncMeta.robotSystem) || '');
        const sysMetaMap = this._getRobotSystemsFromCache();
        const sysLabel = sys ? ((sysMetaMap[sys] && sysMetaMap[sys].label) || (sys === 'H' ? 'Hinotori' : 'Da Vinci')) : '';
        const rawSlot = String(s.robotCaseSlot || (s.robotSyncMeta && s.robotSyncMeta.caseSlot) || '').trim();
        const slot = ['Ca 1', 'Ca 2', 'Ca 3'].includes(rawSlot) ? rawSlot : '';
        return { isRobot: true, sys, sysLabel, slot };
    },

    _renderAfter16hBadge(s) {
        if (!s || s.surgeryType !== 'yeucau' || !s.isAfter16h) return '';
        return '<span class="surg-after16h-badge" title="Mổ yêu cầu sau 16 giờ">&gt;16g</span>';
    },

    _renderRobotSystemSlotBadge(s) {
        const info = this._getRobotSystemSlotInfo(s);
        if (!info.isRobot) return '';
        if (!info.sys && !info.slot) {
            const sDate = String(s.date || '').trim();
            if (!s.robotCaseId && (!sDate || sDate < '2026-12-01')) return '';
            return `<span class="surg-robot-sys-badge surg-robot-sys-badge--unset" title="Chưa chọn hệ thống Robot">🤖 Chưa chọn máy</span>`;
        }
        const cls = info.sys ? `surg-robot-sys-badge--${info.sys.toLowerCase()}` : 'surg-robot-sys-badge--unset';
        const sysFull = info.sys ? info.sysLabel : 'Chưa chọn máy';
        const sysShort = info.sys || '?';
        const tip = `${sysFull}${info.slot ? ` — ${info.slot}` : ''}`;
        if (!info.sys) {
            const text = info.slot ? `Chưa chọn máy · ${info.slot}` : 'Chưa chọn máy';
            return `<span class="surg-robot-sys-badge ${cls}" title="${Utils.escapeHtml(tip)}">🤖 ${Utils.escapeHtml(text)}</span>`;
        }
        const slotPart = info.slot ? ` · ${info.slot}` : '';
        return `<span class="surg-robot-sys-badge ${cls}" title="${Utils.escapeHtml(tip)}">🤖 <span><span class="surg-robot-lbl-full">${Utils.escapeHtml(sysFull + slotPart)}</span><span class="surg-robot-lbl-short">${Utils.escapeHtml(sysShort + slotPart)}</span></span></span>`;
    },

    _getDavinciSummaryFromCache() {
        if (this._procedureCatalogCache && this._procedureCatalogCache.davinciSummary) {
            return this._procedureCatalogCache.davinciSummary;
        }
        if (typeof RobotSchedulePage !== 'undefined' && RobotSchedulePage._bootstrap && RobotSchedulePage._bootstrap.davinciSummary) {
            return RobotSchedulePage._bootstrap.davinciSummary;
        }
        return { effectiveFrom: '2026-12-01', autoRetireAfter: '', initialHospitalLimit: 17, remainingHospitalSlots: 17, retired: false, isAvailable: true, deptCasesUsed: 0 };
    },

    _isDavinciAvailableForDate(dq, existingRec = null, targetDate = '') {
        const dIso = String(targetDate || '').trim();
        const autoAfter = String((dq && dq.autoRetireAfter) || '').trim();
        const effFrom = (dq && dq.effectiveFrom) || '2026-12-01';
        const wasSameDateExistingD = Boolean(
            existingRec
            && this._normalizeRobotSystemCode(existingRec.robotSystem || existingRec.robotSyncMeta?.robotSystem || '') === 'D'
            && dIso
            && String(existingRec.date || '') === dIso
        );
        if (dIso && autoAfter && dIso > autoAfter) {
            return wasSameDateExistingD;
        }
        if (dq && dq.isAvailable) return true;
        return Boolean(
            existingRec
            && this._normalizeRobotSystemCode(existingRec.robotSystem || existingRec.robotSyncMeta?.robotSystem || '') === 'D'
            && String(existingRec.date || '') >= effFrom
            && (!autoAfter || !dIso || dIso <= autoAfter)
        );
    },

    _effectiveHinotoriStandardSlots(rSysMap, targetDate = '') {
        const dIso = String(targetDate || '').trim();
        const eff6From = (this._procedureCatalogCache && this._procedureCatalogCache.hinotoriFull6EffectiveFrom) || '2026-12-11';
        if (dIso && dIso >= eff6From) return 6;
        const todayIso = (typeof Utils !== 'undefined' && Utils.localDateStr) ? Utils.localDateStr() : new Date().toISOString().slice(0, 10);
        if (!dIso && todayIso >= eff6From) return 6;
        const hMeta = (rSysMap && rSysMap.H) || { standardDailySlots: 4 };
        return Number(hMeta.standardDailySlots || 4) === 6 ? 6 : 4;
    },

    _getRobotAssistTrucBvWarnings(dateIso, slotVal, assistIds) {
        const slotNorm = String(slotVal || '').trim();
        if (slotNorm !== 'Ca 2' && slotNorm !== 'Ca 3') return [];
        if (typeof SchedulePage !== 'undefined' && typeof SchedulePage.getRobotAssistTrucBvWarnings === 'function') {
            return SchedulePage.getRobotAssistTrucBvWarnings(dateIso, slotNorm, assistIds);
        }
        const conflicts = (typeof SchedulePage !== 'undefined' && SchedulePage._getDutyConflictsForDate)
            ? SchedulePage._getDutyConflictsForDate(dateIso)
            : { trucKhoa: new Set(), trucBV: new Set() };
        const res = [];
        (Array.isArray(assistIds) ? assistIds.slice(0, 3) : []).forEach((aid, idx) => {
            const nid = parseInt(aid, 10);
            if (!(nid > 0)) return;
            if (conflicts.trucKhoa.has(nid) || !conflicts.trucBV.has(nid)) return;
            const fullName = (typeof Utils !== 'undefined' && Utils.getStaffName) ? Utils.getStaffName(nid) : `BS #${nid}`;
            res.push({ slot: idx + 1, staffId: nid, shortName: fullName, fullName, dutyType: 'Trực BV', caseSlot: slotNorm });
        });
        return res;
    },

    _renderRobotTrucBvWarningBadge(s) {
        if (!s || (s.approachType !== 'robot' && s.surgeryType !== 'robot')) return '';
        const slotStr = String(s.robotCaseSlot || (s.robotSyncMeta && s.robotSyncMeta.caseSlot) || (s.isFirstCase ? 'Ca 1' : '')).trim();
        const warns = this._getRobotAssistTrucBvWarnings(s.date, slotStr, [s.assistSurgeon1, s.assistSurgeon2, s.assistSurgeon3, s.assistSurgeon4]);
        if (!warns.length) return '';
        const titleTxt = `Lưu ý trùng Trực BV (${slotStr}): ` + warns.map(w => `Phụ ${w.slot}: ${w.fullName || w.shortName}`).join(', ');
        const chipTxt = warns.map(w => `P${w.slot}: ${w.shortName || w.fullName}`).join(', ');
        return `<span class="surg-robot-trucbv-badge" title="${Utils.escapeHtml(titleTxt)}" aria-label="${Utils.escapeHtml(titleTxt)}">⚠️ Trực BV (${Utils.escapeHtml(chipTxt)})</span>`;
    },

    _refreshRobotExtraAssistOptions() {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const stype = form.querySelector('select[name="surgeryType"]')?.value || '';
        const ap = document.getElementById('surgery-approach')?.value || '';
        const isRobot = (stype === 'robot' || ap === 'robot');
        const dateIso = String(form.querySelector('input[name="date"]')?.value || '').trim();
        const mainId = parseInt(form.querySelector('select[name="mainSurgeon"]')?.value || '0', 10);
        const curSlot = String(document.getElementById('surg-inp-robot-slot')?.value || (document.getElementById('is-first-case')?.checked ? 'Ca 1' : '')).trim();
        const isSoftWarnSlot = (curSlot === 'Ca 2' || curSlot === 'Ca 3');
        const conflicts = (isRobot && typeof SchedulePage !== 'undefined' && SchedulePage._getDutyConflictsForDate)
            ? SchedulePage._getDutyConflictsForDate(dateIso)
            : { trucKhoa: new Set(), trucBV: new Set() };
        ['assistSurgeon1', 'assistSurgeon2', 'assistSurgeon3', 'assistSurgeon4'].forEach(fname => {
            const sel = form.querySelector(`select[name="${fname}"]`);
            if (!sel) return;
            Array.from(sel.options).forEach(opt => {
                if (!opt.value) return;
                const oid = parseInt(opt.value, 10);
                if (!opt.dataset.baseLabel) opt.dataset.baseLabel = opt.textContent;
                if (!isRobot) {
                    opt.disabled = false;
                    opt.textContent = opt.dataset.baseLabel;
                    return;
                }
                const hardReasons = [];
                if (mainId && oid === mainId) hardReasons.push('PTV chính');
                if (conflicts.trucKhoa.has(oid)) hardReasons.push('Đang trực khoa');
                const softTags = [];
                if (conflicts.trucBV.has(oid)) {
                    softTags.push(isSoftWarnSlot ? `⚠️ Trực BV · ${curSlot}` : 'Trực BV');
                }
                opt.disabled = hardReasons.length > 0 && !opt.selected;
                const allTags = [...hardReasons, ...softTags];
                opt.textContent = allTags.length ? `${opt.dataset.baseLabel} (${allTags.join(' · ')})` : opt.dataset.baseLabel;
            });
        });
        if (isRobot) {
            this._renderDocPickerChips('assistSurgeon1');
        }
    },

    _onRobotAssistSelectChange() {
        this._updateRobotLiveAlerts();
    },

    _renderFormRobotSystemSlotHtml(existingRec, initSys = '', initSlot = '', targetDate = '') {
        const dq = this._getDavinciSummaryFromCache();
        const rSysMap = this._getRobotSystemsFromCache();
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const dateIso = String(targetDate || form?.querySelector('input[name="date"]')?.value || existingRec?.date || '').trim();
        const hMeta = rSysMap.H || { label: 'Hinotori', standardDailySlots: 4, maxDailySlots: 6 };
        const hStd = this._effectiveHinotoriStandardSlots(rSysMap, dateIso);
        const hMax = Number(hMeta.maxDailySlots || 6);
        const dAvail = this._isDavinciAvailableForDate(dq, existingRec, dateIso);
        let curSys = this._normalizeRobotSystemCode(initSys);
        if (!dAvail && curSys === 'D') {
            curSys = 'H';
        }
        const curSlot = ['Ca 1', 'Ca 2', 'Ca 3'].includes(String(initSlot || '')) ? String(initSlot) : '';
        const hSub = hStd < hMax ? `Chuẩn ${hStd} ca/ngày (tối đa ${hMax} · 2 chỗ/ca)` : `2 máy × 3 ca/ngày (${hMax} ca/ngày)`;
        const autoAfter = String((dq && dq.autoRetireAfter) || '').trim();
        const afterCutoff = Boolean(dateIso && autoAfter && dateIso > autoAfter);
        const systems = [
            { code: 'H', label: 'Hinotori', sub: hSub },
            { code: 'D', label: 'Da Vinci', sub: dAvail ? `Còn ${Number(dq.remainingHospitalSlots ?? 17)}/${Number(dq.initialHospitalLimit ?? 17)} ca` : (afterCutoff ? `Tự động ngưng sau ${autoAfter}` : 'Đã ngưng · Hết dụng cụ'), disabled: !dAvail }
        ];
        const showHinotoriWarn = curSys === 'H' && hStd < hMax && curSlot === 'Ca 3';

        return `<input type="hidden" name="robotSystem" id="surg-inp-robot-system" value="${Utils.escapeHtml(curSys)}">
            <input type="hidden" name="robotCaseSlot" id="surg-inp-robot-slot" value="${Utils.escapeHtml(curSlot)}">
            <div class="surg-robot-slot-card">
                <div class="surg-robot-slot-head">
                    <span class="surg-robot-slot-title">🤖 Hệ thống &amp; Ca mổ Robot</span>
                    <span class="surg-robot-dq-note ${dAvail ? '' : 'is-retired'}">${dAvail ? `Da Vinci còn ${Number(dq.remainingHospitalSlots ?? 17)}/${Number(dq.initialHospitalLimit ?? 17)} ca · Hinotori 6 ca/ngày` : '⛔ Da Vinci đã tạm ngưng hoặc hết dụng cụ — chỉ chọn Hinotori'}</span>
                </div>
                <div class="surg-robot-row">
                    <div>
                        <div class="surg-robot-sublabel">Hệ thống máy <span class="form-required">*</span></div>
                        <div class="surg-robot-chips" role="group" aria-label="Chọn hệ thống Robot">
                            ${systems.map(item => `<button type="button" class="surg-robot-chip surg-robot-chip--${item.code.toLowerCase()} ${curSys === item.code ? 'active' : ''}" data-surg-robot-sys="${item.code}" aria-pressed="${curSys === item.code ? 'true' : 'false'}" ${item.disabled ? 'disabled' : ''} onclick="SurgeryPage._selectRobotSystemChip('${item.code}')"><span>${Utils.escapeHtml(item.label)}</span><small>${Utils.escapeHtml(item.sub)}</small></button>`).join('')}
                        </div>
                    </div>
                    <div>
                        <div class="surg-robot-sublabel">Ca mổ thứ mấy</div>
                        <div class="surg-robot-chips surg-robot-chips--slots" role="group" aria-label="Chọn ca mổ Robot">
                            ${['Ca 1', 'Ca 2', 'Ca 3'].map(sl => `<button type="button" class="surg-robot-chip ${curSlot === sl ? 'active' : ''}" data-surg-robot-slot="${sl}" aria-pressed="${curSlot === sl ? 'true' : 'false'}" onclick="SurgeryPage._selectRobotSlotChip('${sl}')"><span>${sl}</span></button>`).join('')}
                        </div>
                    </div>
                </div>
                <div id="surg-robot-hinotori-warn" class="surg-col-hint is-info" style="margin-top:8px;${showHinotoriWarn ? '' : 'display:none;'}">
                    ℹ️ Lưu ý: <strong>Hinotori</strong> định mức chuẩn ${hStd} ca/ngày (Ca 1–2) — ca tăng cường thứ 5–6 (Ca 3) vẫn được phép chọn (tối đa ${hMax} ca/ngày).
                </div>
                <div id="surg-robot-firstcase-warn" class="surg-col-hint is-info" style="margin-top:8px;display:none;"></div>
                <div id="surg-robot-surgeon-warn" class="surg-col-hint is-warn" role="status" style="margin-top:8px;display:none;"></div>
                <div id="surg-robot-hard-block" class="surg-robot-hard-block" role="alert" style="margin-top:8px;display:none;"></div>
            </div>`;
    },

    _syncFormRobotSystemSlotVisibility(existingRec = null) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const group = document.getElementById('surg-robot-slot-group');
        if (!form || !group) return;
        const stype = form.querySelector('select[name="surgeryType"]')?.value || '';
        const ap = document.getElementById('surgery-approach')?.value || '';
        const isRobot = (stype === 'robot' || ap === 'robot');
        group.hidden = !isRobot;
        if (isRobot) {
            const curSys = document.getElementById('surg-inp-robot-system')?.value || existingRec?.robotSystem || existingRec?.robotSyncMeta?.robotSystem || '';
            const curSlot = document.getElementById('surg-inp-robot-slot')?.value || existingRec?.robotCaseSlot || existingRec?.robotSyncMeta?.caseSlot || '';
            const curDate = form.querySelector('input[name="date"]')?.value || '';
            group.innerHTML = this._renderFormRobotSystemSlotHtml(existingRec, curSys, curSlot, curDate);
        }
        const extraWrap = document.getElementById('surg-robot-extra-assists');
        const lockNote = document.getElementById('surg-assist-robot-lock-note');
        const assistBody = document.getElementById('surg-assist-picker-body');
        const assistToggleBtn = document.getElementById('surg-assist-toggle-btn');
        const canEditRA = (typeof Auth !== 'undefined' && Auth.canEditRobotAssistants());
        if (extraWrap) {
            extraWrap.hidden = !isRobot || !canEditRA;
        }
        if (lockNote) {
            lockNote.hidden = !isRobot || canEditRA;
        }
        if (assistToggleBtn) {
            assistToggleBtn.hidden = isRobot && !canEditRA;
        }
        if (assistBody && isRobot && !canEditRA) {
            assistBody.classList.add('is-collapsed-mobile');
        }
        this._refreshRobotExtraAssistOptions();
        this._syncSurgeryFormRobotDvktHost(existingRec);
        this._updateRobotLiveAlerts();
    },

    _selectRobotSystemChip(sysCode) {
        const normSys = this._normalizeRobotSystemCode(sysCode);
        const inp = document.getElementById('surg-inp-robot-system');
        if (!inp) return;
        inp.value = normSys;
        document.querySelectorAll('#surg-robot-slot-group [data-surg-robot-sys]').forEach(btn => {
            const active = btn.dataset.surgRobotSys === normSys;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        this._updateRobotLiveAlerts();
    },

    _selectRobotSlotChip(slotName) {
        const inp = document.getElementById('surg-inp-robot-slot');
        if (!inp) return;
        const nextVal = (inp.value === slotName) ? '' : slotName;
        inp.value = nextVal;
        document.querySelectorAll('#surg-robot-slot-group [data-surg-robot-slot]').forEach(btn => {
            const active = btn.dataset.surgRobotSlot === nextVal;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        if (nextVal === 'Ca 1') {
            const firstChk = document.getElementById('is-first-case');
            if (firstChk && !firstChk.disabled) firstChk.checked = true;
        }
        this._refreshRobotExtraAssistOptions();
        this._updateRobotLiveAlerts();
    },

    _evaluateRobotLiveAlerts() {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return { hardMsg: '', surgeonWarn: '', hinotoriWarn: '', firstCaseWarn: '', trucBvWarn: '' };
        const stype = form.querySelector('select[name="surgeryType"]')?.value || '';
        const ap = document.getElementById('surgery-approach')?.value || '';
        const isRobot = (stype === 'robot' || ap === 'robot');
        if (!isRobot) return { hardMsg: '', surgeonWarn: '', hinotoriWarn: '', firstCaseWarn: '', trucBvWarn: '' };

        const keyAttr = form.getAttribute('data-autosave-key') || '';
        const editingId = keyAttr.startsWith('surgery-') && !keyAttr.startsWith('surgery-new')
            ? Number(keyAttr.replace('surgery-', '')) || 0
            : 0;
        const dateIso = String(form.querySelector('input[name="date"]')?.value || '').trim();
        const surgeonId = Number(form.querySelector('select[name="mainSurgeon"]')?.value || 0);
        const sysVal = this._normalizeRobotSystemCode(document.getElementById('surg-inp-robot-system')?.value || '');
        const slotVal = String(document.getElementById('surg-inp-robot-slot')?.value || '').trim();

        const rSysMap = this._getRobotSystemsFromCache();
        const hMeta = rSysMap.H || { label: 'Hinotori', slotsPerCaseSlot: 2, standardDailySlots: 4, maxDailySlots: 6 };
        const hStd = this._effectiveHinotoriStandardSlots(rSysMap, dateIso);
        const hMax = Number(hMeta.maxDailySlots || 6);

        const all = (typeof this.getAllSurgeries === 'function')
            ? (this.getAllSurgeries() || [])
            : ((typeof Store !== 'undefined' && typeof Store.getAll === 'function') ? (Store.getAll('surgeries') || []) : []);
        const existingRec = editingId ? all.find(x => Number(x.id) === editingId) : null;
        const sbxInp = form.querySelector('input[name="isTestSandboxCase"]');
        const isSandbox = sbxInp
            ? (sbxInp.type === 'checkbox' ? Boolean(sbxInp.checked) : sbxInp.value === '1')
            : Boolean(existingRec && existingRec.isTestSandboxCase);
        const sameDay = all.filter(s =>
            s
            && s.date === dateIso
            && Number(s.id) !== editingId
            && Boolean(s.isTestSandboxCase) === isSandbox
        );
        const dayRobot = sameDay.filter(s => s.approachType === 'robot' || s.surgeryType === 'robot');

        let surgeonWarn = '';
        if (surgeonId > 0 && slotVal && dateIso) {
            const surgeonHit = dayRobot.find(s => {
                const sSlot = String(s.robotCaseSlot || s.robotSyncMeta?.caseSlot || (s.isFirstCase ? 'Ca 1' : '')).trim();
                return Number(s.mainSurgeon || 0) === surgeonId && sSlot === slotVal;
            });
            if (surgeonHit) {
                const docName = (typeof Utils !== 'undefined' && Utils.getStaffName) ? Utils.getStaffName(surgeonId) : `BS #${surgeonId}`;
                const hInfo = this._getRobotSystemSlotInfo(surgeonHit);
                const otherSysLbl = hInfo.sysLabel || 'Robot';
                const patName = (typeof Utils !== 'undefined' && Utils.normalizePatientName) ? Utils.normalizePatientName(surgeonHit.patientName || '') : (surgeonHit.patientName || '');
                surgeonWarn = `⚠️ <span><strong>Lưu ý trùng ca phẫu thuật viên:</strong> ${Utils.escapeHtml(docName)} đã có ca <strong>${Utils.escapeHtml(otherSysLbl)} · ${Utils.escapeHtml(slotVal)}</strong> (BN ${Utils.escapeHtml(patName)}) trong ngày ${dateIso.split('-').reverse().join('/')}. Chỉ cảnh báo, vẫn cho phép lưu.</span>`;
            }
        }

        let hardMsg = '';
        if (sysVal && dateIso) {
            const sysCases = dayRobot.filter(s => this._normalizeRobotSystemCode(s.robotSystem || s.robotSyncMeta?.robotSystem) === sysVal);
            const maxDay = sysVal === 'H' ? hMax : 3;
            const slotsPerCase = sysVal === 'H' ? 2 : 1;
            const sysLabel = sysVal === 'H' ? 'Hinotori' : 'Da Vinci';
            if (sysCases.length >= maxDay) {
                hardMsg = `⛔ <strong>Đã đủ công suất tối đa:</strong> Hệ thống <strong>${sysLabel}</strong> ngày ${dateIso.split('-').reverse().join('/')} đã đủ ${sysCases.length}/${maxDay} ca tối đa.`;
            } else if (slotVal) {
                const slotCases = sysCases.filter(s => String(s.robotCaseSlot || s.robotSyncMeta?.caseSlot || '').trim() === slotVal);
                if (slotCases.length >= slotsPerCase) {
                    const capTxt = sysVal === 'H' ? '2/2 chỗ song song' : '1/1 chỗ';
                    hardMsg = `⛔ <strong>Khung giờ đã kín (${capTxt}):</strong> ${sysLabel} · ${slotVal} đã đủ ca.`;
                }
            }
        }

        const dayHCount = dayRobot.filter(s => this._normalizeRobotSystemCode(s.robotSystem || s.robotSyncMeta?.robotSystem) === 'H').length;
        const showHinotoriWarn = sysVal === 'H' && hStd < hMax && (slotVal === 'Ca 3' || dayHCount >= hStd);
        const hinotoriWarn = showHinotoriWarn
            ? `ℹ️ Lưu ý: <strong>Hinotori</strong> định mức chuẩn ${hStd} ca/ngày (Ca 1–2) — ca tăng cường thứ 5–6 (Ca 3) vẫn được phép chọn (tối đa ${hMax} ca/ngày).`
            : '';

        let firstCaseWarn = '';
        if (slotVal === 'Ca 1' && surgeonId > 0 && dateIso) {
            const nonRobotFirst = sameDay.find(s =>
                s.approachType !== 'robot'
                && s.surgeryType !== 'robot'
                && s.isFirstCase === true
                && Number(s.mainSurgeon || 0) === surgeonId
            );
            if (nonRobotFirst) {
                const docName = (typeof Utils !== 'undefined' && Utils.getStaffName) ? Utils.getStaffName(surgeonId) : `BS #${surgeonId}`;
                const patName = (typeof Utils !== 'undefined' && Utils.normalizePatientName) ? Utils.normalizePatientName(nonRobotFirst.patientName || '') : (nonRobotFirst.patientName || '');
                firstCaseWarn = `ℹ️ Lưu ý: ${Utils.escapeHtml(docName)} đang có ca mổ không phải Robot đánh dấu <strong>Ca đầu tiên</strong> (BN ${Utils.escapeHtml(patName)}) trong ngày (chỉ cảnh báo, vẫn cho phép lưu).`;
            }
        }

        const a1Val = form.querySelector('select[name="assistSurgeon1"]')?.value || null;
        const a2Val = form.querySelector('select[name="assistSurgeon2"]')?.value || null;
        const a3Val = form.querySelector('select[name="assistSurgeon3"]')?.value || null;
        const a4Val = form.querySelector('select[name="assistSurgeon4"]')?.value || null;
        const trucBvWarns = this._getRobotAssistTrucBvWarnings(dateIso, slotVal, [a1Val, a2Val, a3Val, a4Val]);
        const trucBvWarn = trucBvWarns.length
            ? (typeof SchedulePage !== 'undefined' && SchedulePage.formatRobotTrucBvWarningText
                ? SchedulePage.formatRobotTrucBvWarningText(trucBvWarns, slotVal)
                : `⚠️ <span><strong>Lưu ý trùng lịch Trực BV (${Utils.escapeHtml(slotVal)}):</strong> ${trucBvWarns.map(w => `Phụ ${w.slot} (${Utils.escapeHtml(w.fullName || w.shortName)})`).join(', ')} đang có lịch Trực BV trong ngày — vẫn được phép lưu phân công.</span>`)
            : '';

        return { hardMsg, surgeonWarn, hinotoriWarn, firstCaseWarn, trucBvWarn };
    },

    _updateRobotLiveAlerts() {
        const { hardMsg, surgeonWarn, hinotoriWarn, firstCaseWarn, trucBvWarn } = this._evaluateRobotLiveAlerts();
        this._robotHardBlocked = Boolean(hardMsg);

        const warnEl = document.getElementById('surg-robot-hinotori-warn');
        if (warnEl) {
            if (hinotoriWarn) warnEl.innerHTML = hinotoriWarn;
            warnEl.style.display = hinotoriWarn ? '' : 'none';
        }
        const fcEl = document.getElementById('surg-robot-firstcase-warn');
        if (fcEl) {
            fcEl.innerHTML = firstCaseWarn;
            fcEl.style.display = firstCaseWarn ? '' : 'none';
        }
        const swEl = document.getElementById('surg-robot-surgeon-warn');
        if (swEl) {
            swEl.innerHTML = surgeonWarn;
            swEl.style.display = surgeonWarn ? '' : 'none';
        }
        const tbvEl = document.getElementById('surg-robot-trucbv-warn');
        if (tbvEl) {
            tbvEl.innerHTML = trucBvWarn;
            tbvEl.style.display = trucBvWarn ? '' : 'none';
        }
        const hardEl = document.getElementById('surg-robot-hard-block');
        if (hardEl) {
            hardEl.innerHTML = hardMsg;
            hardEl.style.display = hardMsg ? '' : 'none';
        }
        ['surg-submit-primary-btn', 'surg-submit-add-next-btn', 'surg-submit-open-approval-btn'].forEach(btnId => {
            const btn = document.getElementById(btnId);
            if (btn) btn.disabled = Boolean(hardMsg);
        });
    },

    _updateRobotHinotoriHint() {
        this._updateRobotLiveAlerts();
    },

    _selectSurgeryType(typeKey) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const sel = form.querySelector('select[name="surgeryType"]');
        if (!sel || sel.disabled) return;
        sel.value = typeKey;
        this._onSurgeryTypeChange(sel);
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        this._syncSegmentedControls();
        this._syncFormRobotSystemSlotVisibility();
        this._updateColumnHint();
    },

    _selectApproachType(approachKey) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const sel = document.getElementById('surgery-approach');
        if (!sel || sel.disabled) return;
        sel.value = approachKey;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        this._syncSegmentedControls();
        this._syncFormRobotSystemSlotVisibility();
        this._updateColumnHint();
        const methodInput = form.querySelector('input[name="method"]');
        const methodList = document.getElementById('surg-ac-method');
        if (methodInput && methodList && !methodList.hidden) {
            this._onAcInput('method', methodInput);
        }
    },

    _renderDayChipsForDate(isoDateStr) {
        const wrap = document.getElementById('surg-day-chips');
        if (!wrap) return;
        const days = this._getSurgeryWeekDays(isoDateStr);
        wrap.dataset.weekKey = days[0]?.iso || '';
        wrap.innerHTML = days.map(d => {
            const active = d.iso === isoDateStr;
            return `<button type="button" class="surg-day-chip ${active ? 'active' : ''}" data-date="${d.iso}" aria-pressed="${active ? 'true' : 'false'}" onclick="SurgeryPage._selectSurgeryDateChip('${d.iso}')"><span>${d.dayLabel}</span><small>${d.dateLabel}</small></button>`;
        }).join('');
    },

    _syncDayChips() {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const wrap = document.getElementById('surg-day-chips');
        if (!form || !wrap) return;
        const dateVal = form.querySelector('input[name="date"]')?.value || '';
        const hasChip = dateVal && Boolean(wrap.querySelector(`.surg-day-chip[data-date="${dateVal}"]`));
        if (dateVal && !hasChip) {
            this._renderDayChipsForDate(dateVal);
        } else {
            wrap.querySelectorAll('.surg-day-chip').forEach(btn => {
                const active = btn.dataset.date === dateVal;
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
        }
        const keyAttr = form.getAttribute('data-autosave-key') || '';
        const editingId = keyAttr.startsWith('surgery-') && !keyAttr.startsWith('surgery-new')
            ? Number(keyAttr.replace('surgery-', '')) || 0
            : 0;
        const existingRec = editingId ? (this.getAllSurgeries() || []).find(x => Number(x.id) === editingId) : null;
        this._syncFormRobotSystemSlotVisibility(existingRec);
    },

    _selectSurgeryDateChip(isoDate) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const dateInp = form.querySelector('input[name="date"]');
        if (!dateInp) return;
        dateInp.value = isoDate;
        dateInp.dispatchEvent(new Event('change', { bubbles: true }));
        this._syncDayChips();
    },

    _selectDurationChip(mins) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const durInp = form.querySelector('input[name="duration"]');
        if (!durInp) return;
        durInp.value = String(mins);
        durInp.dispatchEvent(new Event('input', { bubbles: true }));
        durInp.dispatchEvent(new Event('change', { bubbles: true }));
        this._syncDurationChips();
    },

    _syncDurationChips() {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const durVal = String(form.querySelector('input[name="duration"]')?.value || '').trim();
        form.querySelectorAll('.surg-dur-chip').forEach(btn => {
            const active = durVal !== '' && btn.dataset.dur === durVal;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    },

    _syncSegmentedControls() {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        const typeSel = form.querySelector('select[name="surgeryType"]');
        const appSel = document.getElementById('surgery-approach');
        const typeVal = typeSel ? typeSel.value : 'chuongtrinh';
        const appVal = appSel ? appSel.value : '';
        const typeDisabled = Boolean(typeSel && typeSel.disabled);
        const appDisabled = Boolean(appSel && appSel.disabled);

        form.querySelectorAll('.surg-seg-btn[data-surg-type]').forEach(btn => {
            const active = btn.dataset.surgType === typeVal;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            btn.disabled = typeDisabled && !active;
        });

        form.querySelectorAll('.surg-approach-btn[data-approach]').forEach(btn => {
            const active = btn.dataset.approach === appVal;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            btn.disabled = appDisabled && !active;
        });
    },

    _getDiagnosisSuggestions(query) {
        const qNorm = this._normSearch(query);
        const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
        const freq = new Map();
        const all = this.getAllSurgeries();
        for (let i = all.length - 1; i >= 0; i--) {
            const raw = String(all[i]?.diagnosis || '').trim();
            if (!raw || raw.length < 3) continue;
            const key = this._normSearch(raw);
            if (!key) continue;
            if (!freq.has(key)) freq.set(key, { value: raw, count: 0 });
            freq.get(key).count += 1;
        }
        let entries = Array.from(freq.values());
        if (tokens.length) {
            entries = entries.filter(item => {
                const hay = this._normSearch(item.value);
                return tokens.every(tk => hay.includes(tk));
            });
        }
        entries.sort((a, b) => {
            if (qNorm) {
                const aStarts = this._normSearch(a.value).startsWith(qNorm) ? 0 : 1;
                const bStarts = this._normSearch(b.value).startsWith(qNorm) ? 0 : 1;
                if (aStarts !== bStarts) return aStarts - bStarts;
            }
            return b.count - a.count;
        });
        return entries.slice(0, 8).map(e => ({
            value: e.value,
            meta: '',
            procClass: ''
        }));
    },

    _mapApproachToCatalogGroup(approachType) {
        if (approachType === 'robot') return 'robot';
        if (approachType === 'noisoi') return 'noisoi';
        if (approachType === 'mo') return 'mo';
        return '';
    },

    _getMethodSuggestions(query, activeApproach, dvktFilterId = '') {
        const qNorm = this._normSearch(query);
        const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
        const targetGroup = this._mapApproachToCatalogGroup(activeApproach);
        const seen = new Set();
        const items = [];

        const catalogProcs = Array.isArray(this._procedureCatalogCache?.procedures)
            ? this._procedureCatalogCache.procedures
            : [];

        const matchTokens = (text) => {
            if (!tokens.length) return true;
            const hay = this._normSearch(text);
            return tokens.every(tk => hay.includes(tk));
        };

        // 0. For Robot cases, prioritize the 21 clinical procedure templates linked to ROBOT-H01..H08
        if (targetGroup === 'robot') {
            const templates = this.getRobotClinicalTemplates();
            const cleanFilter = String(dvktFilterId || '').trim().toUpperCase();
            const scoredTpls = [];
            for (let idx = 0; idx < templates.length; idx++) {
                const t = templates[idx];
                const cname = String(t.clinicalName || '').trim();
                if (!cname) continue;
                const hay = [
                    cname,
                    t.shortLabel || '',
                    t.dvktEntryId || '',
                    t.dvktCode || '',
                    ...(Array.isArray(t.methodKeywords) ? t.methodKeywords : []),
                    ...(Array.isArray(t.diagKeywords) ? t.diagKeywords : [])
                ].join(' ');
                if (!matchTokens(hay)) continue;
                if (!qNorm && cleanFilter.startsWith('ROBOT-') && t.dvktEntryId !== cleanFilter) {
                    continue;
                }
                const pri = (cleanFilter.startsWith('ROBOT-') && t.dvktEntryId === cleanFilter) ? 0 : 1;
                scoredTpls.push({ t, pri, idx });
            }
            scoredTpls.sort((a, b) => (a.pri - b.pri) || (a.idx - b.idx));
            for (const { t } of scoredTpls) {
                const variants = (Array.isArray(t.variants) && t.variants.length)
                    ? t.variants
                    : [String(t.clinicalName || '').trim()];
                for (const rawName of variants) {
                    const cname = String(rawName || '').trim();
                    if (!cname) continue;
                    const key = this._normSearch(cname);
                    if (seen.has(key)) continue;
                    seen.add(key);
                    items.push({
                        value: cname,
                        meta: `${t.dvktEntryId} · ${t.procedureClass || 'PT-ĐB'}`,
                        procClass: t.procedureClass || 'PT-ĐB',
                        dvktEntryId: t.dvktEntryId || '',
                        dvktCode: t.dvktCode || '',
                        approachGroup: 'robot',
                        fromTemplate: true,
                        priorityBoost: 3
                    });
                }
                if (items.length >= 12) break;
            }
            if (items.length) return items.slice(0, 12);
        }

        // 1. Prioritize BVBD catalog matching activeApproach, preserving PT classification badge
        const tierRank = (p) => {
            if (!targetGroup) return 1;
            if (p.approachGroup === targetGroup) return 0;
            if (targetGroup === 'robot' && p.approachGroup === 'noisoi') return 1;
            return targetGroup === 'robot' ? 2 : 1;
        };
        const sortedCatalog = [...catalogProcs].sort((a, b) => {
            const aTier = tierRank(a);
            const bTier = tierRank(b);
            if (aTier !== bTier) return aTier - bTier;
            return (a.rowIndex || 999) - (b.rowIndex || 999);
        });
        for (const p of sortedCatalog) {
            const name = String(p.officialName || '').trim();
            if (!name) continue;
            const key = this._normSearch(name);
            if (seen.has(key)) continue;
            const aliasText = Array.isArray(p.aliases) ? p.aliases.join(' ') : '';
            const codeText = Array.isArray(p.dvktCodes) ? p.dvktCodes.join(' ') : '';
            if (!matchTokens(`${name} ${p.sheetCode || ''} ${aliasText} ${codeText}`)) continue;
            seen.add(key);
            const cls = (p.procedureClass && p.procedureClass !== 'unclassified') ? p.procedureClass : '';
            const metaLabel = (p.approachGroup === 'robot' && cls) ? `Robot · ${cls}` : cls;
            items.push({
                value: name,
                meta: metaLabel,
                procClass: cls,
                approachGroup: p.approachGroup || '',
                priorityBoost: tierRank(p) === 0 ? 2 : 1
            });
            if (items.length >= 10) break;
        }

        // 2. Complement with historical method strings from surgeries[] without case count
        if (items.length < 10) {
            const freq = new Map();
            const all = this.getAllSurgeries();
            for (let i = all.length - 1; i >= 0; i--) {
                const s = all[i];
                const raw = String(s?.method || '').trim();
                if (!raw || raw.length < 4) continue;
                const key = this._normSearch(raw);
                if (!key || seen.has(key)) continue;
                if (!matchTokens(raw)) continue;
                if (!freq.has(key)) freq.set(key, { value: raw, count: 0, sameApp: 0 });
                const entry = freq.get(key);
                entry.count += 1;
                if (activeApproach && s?.approachType === activeApproach) entry.sameApp += 1;
            }
            const hist = Array.from(freq.values()).sort((a, b) => (b.sameApp - a.sameApp) || (b.count - a.count));
            for (const h of hist) {
                items.push({
                    value: h.value,
                    meta: '',
                    procClass: '',
                    priorityBoost: 0
                });
                if (items.length >= 10) break;
            }
        }
        return items.slice(0, 10);
    },

    _findExactDvktProcedure(methodStr, approachType = '') {
        const procs = this._procedureCatalogCache?.procedures;
        if (!Array.isArray(procs) || !procs.length) return null;
        const norm = this._normSearch(methodStr);
        if (!norm) return null;
        const grp = this._mapApproachToCatalogGroup(approachType);
        if (grp) {
            const hit = procs.find(p => p.approachGroup === grp && this._normSearch(p.officialName) === norm);
            if (hit) return hit;
        }
        return procs.find(p => this._normSearch(p.officialName) === norm) || null;
    },

    _findSimilarDvktProcedures(query, approachType, limit = 5, strictSearch = false) {
        const procs = this._procedureCatalogCache?.procedures;
        if (!Array.isArray(procs) || !procs.length) return [];
        const qNorm = this._normSearch(query);
        const stopWords = new Set(['phau', 'thuat', 'pt', 'ptns', 'va', 'voi', 'bang', 'qua', 'co', 'khong', 'tu', 'cho', 'cua', 'cac', 'mot', 'nhom', 'phuong', 'phap']);
        const allQTokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
        const contentQTokens = allQTokens.filter(t => t.length >= 2 && !stopWords.has(t));
        const qTokens = contentQTokens.length ? contentQTokens : allQTokens;
        const targetGroup = this._mapApproachToCatalogGroup(approachType);

        const scored = [];
        for (const p of procs) {
            const name = String(p.officialName || '').trim();
            if (!name) continue;
            const pn = this._normSearch(name);
            const aliasText = Array.isArray(p.aliases) ? p.aliases.join(' ') : '';
            const codeText = Array.isArray(p.dvktCodes) ? p.dvktCodes.join(' ') : '';
            const hayParts = [pn];
            if (aliasText) hayParts.push(this._normSearch(aliasText));
            if (codeText) hayParts.push(this._normSearch(codeText));
            const hay = hayParts.join(' ');

            if (strictSearch && qTokens.length && !qTokens.every(tk => hay.includes(tk))) {
                continue;
            }

            let score = 0;
            let hits = 0;
            if (targetGroup && p.approachGroup === targetGroup) score += 12;
            else if (targetGroup === 'robot' && p.approachGroup === 'noisoi') score += 6;
            if (qNorm && (hay.includes(qNorm) || (pn.length >= 8 && qNorm.includes(pn)))) {
                score += 35;
            }
            if (qTokens.length) {
                for (const tk of qTokens) {
                    if (hay.includes(tk)) hits += 1;
                }
                if (hits > 0) {
                    const pTokens = pn.split(' ').filter(t => t.length >= 2 && !stopWords.has(t));
                    score += (hits / qTokens.length) * 40 + (hits / Math.max(1, pTokens.length)) * 12;
                }
            }
            scored.push({
                proc: p,
                hits,
                score,
                groupMatch: (targetGroup && (p.approachGroup === targetGroup || (targetGroup === 'robot' && p.approachGroup === 'noisoi'))) ? 1 : 0
            });
        }

        scored.sort((a, b) => {
            if (b.hits !== a.hits && !strictSearch) return b.hits - a.hits;
            if (Math.abs(b.score - a.score) > 0.01) return b.score - a.score;
            if (b.groupMatch !== a.groupMatch) return b.groupMatch - a.groupMatch;
            return (a.proc.rowIndex || 999) - (b.proc.rowIndex || 999);
        });

        return scored.slice(0, limit).map(x => x.proc);
    },

    _renderDvktDialogList(procs) {
        this._dvktDialogMatches = procs || [];
        const listEl = document.getElementById('surg-dvkt-list');
        if (!listEl) return;
        if (!this._dvktDialogMatches.length) {
            listEl.innerHTML = '<div class="surg-dvkt-empty">Không tìm thấy DVKT BVBD khớp từ khóa — bạn có thể xoá bớt từ khóa hoặc bấm &ldquo;Vẫn lưu phương án tự nhập&rdquo;.</div>';
            return;
        }
        listEl.innerHTML = this._dvktDialogMatches.map((p, idx) => {
            const cls = (p.procedureClass && p.procedureClass !== 'unclassified') ? p.procedureClass : '';
            const appLabel = p.approachGroup === 'robot' ? 'Robot' : (p.approachGroup === 'noisoi' ? 'Nội soi' : (p.approachGroup === 'mo' ? 'Mổ mở' : ''));
            return `
                <button type="button" class="surg-dvkt-item" data-dvkt-idx="${idx}" onclick="SurgeryPage._applyDvktAndSave(${idx})">
                    <span class="surg-dvkt-item-name">${Utils.escapeHtml(p.officialName || '')}</span>
                    <span class="surg-dvkt-item-badges">
                        ${cls ? `<span class="surg-dvkt-class-badge">${Utils.escapeHtml(cls)}</span>` : ''}
                        ${appLabel ? `<span class="surg-dvkt-app-tag">${Utils.escapeHtml(appLabel)}</span>` : ''}
                    </span>
                </button>
            `;
        }).join('');
    },

    _showDvktConfirmDialog(rawMethod, approachType, currentId) {
        this._closeDvktConfirmDialog(false);
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const diagText = String(form?.querySelector('input[name="diagnosis"]')?.value || '').trim();
        this._dvktDialogContext = { rawMethod, diagText, approachType, currentId: currentId || 0 };
        const isStdGroup = (approachType === 'mo' || approachType === 'noisoi');
        const initialMatches = isStdGroup
            ? this._suggestTopStandardDvkt(rawMethod, diagText, approachType, 5)
            : this._findSimilarDvktProcedures(rawMethod, approachType, 5, false);
        const stdCount = this.getStandardDvktEntries('').length || 313;

        const overlay = document.createElement('div');
        overlay.id = 'surgery-dvkt-dialog';
        overlay.className = 'surg-dvkt-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'surg-dvkt-title');
        overlay.innerHTML = `
            <div class="surg-dvkt-dialog">
                <div class="surg-dvkt-head">
                    <h4 id="surg-dvkt-title" class="surg-dvkt-title">${this._ico('clipboard', 16)} Chọn 1 trong 5 Mã DVKT BVBD gợi ý để hoàn tất lưu</h4>
                    <p class="surg-dvkt-desc">Hệ thống không tự gán mã DVKT cho Mổ mở / Nội soi để tránh chọn nhầm. Chạm chọn 1 mã phù hợp nhất bên dưới (tên kỹ thuật lâm sàng bạn đã gõ được giữ nguyên 100%) hoặc tìm thêm không dấu trong ${stdCount} mã trước khi dùng Ngoài danh mục BVBD.</p>
                </div>
                <div class="surg-dvkt-current">
                    Phương pháp lâm sàng (giữ nguyên): <strong>${Utils.escapeHtml(rawMethod)}</strong>
                </div>
                <input type="search" id="surg-dvkt-search" class="surg-dvkt-search" placeholder="Tìm nhanh không dấu trong ${stdCount} DVKT BVBD..." aria-label="Tìm trong ${stdCount} dịch vụ kỹ thuật BVBD" oninput="SurgeryPage._filterDvktDialog(this.value)">
                <div id="surg-dvkt-list" class="surg-dvkt-list" role="listbox"></div>
                <div class="surg-dvkt-footer">
                    <button type="button" class="btn btn-secondary" onclick="SurgeryPage._closeDvktConfirmDialog(true)">Quay lại sửa</button>
                    <button type="button" id="surg-dvkt-keep-custom-btn" class="btn btn-ghost surg-dvkt-outside-link" onclick="SurgeryPage._keepCustomMethodAndSave()">Không thấy trong ${stdCount} mã? Ngoài danh mục BVBD (nhập lý do)</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        this._renderDvktDialogList(initialMatches);

        if (this._dvktEscHandler) {
            document.removeEventListener('keydown', this._dvktEscHandler, true);
        }
        this._dvktEscHandler = (ev) => {
            if (ev.key === 'Escape' && document.getElementById('surgery-dvkt-dialog')) {
                ev.preventDefault();
                ev.stopPropagation();
                this._closeDvktConfirmDialog(true);
            }
        };
        document.addEventListener('keydown', this._dvktEscHandler, true);
    },

    _filterDvktDialog(searchStr) {
        const ctx = this._dvktDialogContext || {};
        const q = String(searchStr || '').trim();
        const isStdGroup = (ctx.approachType === 'mo' || ctx.approachType === 'noisoi');
        const matches = q
            ? (isStdGroup
                ? this._filterStandardDvktEntries(q, ctx.approachType, 8)
                : this._findSimilarDvktProcedures(q, ctx.approachType || '', 8, true))
            : (isStdGroup
                ? this._suggestTopStandardDvkt(ctx.rawMethod || '', ctx.diagText || '', ctx.approachType, 5)
                : this._findSimilarDvktProcedures(ctx.rawMethod || '', ctx.approachType || '', 5, false));
        this._renderDvktDialogList(matches);
    },

    _closeDvktConfirmDialog(refocusMethod = false) {
        const dialog = document.getElementById('surgery-dvkt-dialog');
        if (dialog) dialog.remove();
        if (this._dvktEscHandler) {
            document.removeEventListener('keydown', this._dvktEscHandler, true);
            this._dvktEscHandler = null;
        }
        if (refocusMethod) {
            this._openApprovalAfterSave = false;
            this._addNextAfterSave = false;
            setTimeout(() => {
                document.querySelector('#modal form[data-autosave-key^="surgery-"] input[name="method"]')?.focus();
            }, 20);
        }
    },

    _applyDvktAndSave(idx) {
        const proc = this._dvktDialogMatches && this._dvktDialogMatches[idx];
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (proc && form) {
            const eid = String(proc.catalogEntryId || '').trim();
            this._pendingDialogDvktId = eid;
            this._pendingDialogOutsideReason = '';
            const stdIdEl = document.getElementById('surg-std-dvkt-id');
            const reasonEl = document.getElementById('surg-std-dvkt-outside-reason');
            const stdHostEl = document.getElementById('surg-std-dvkt-host');
            const methodInp = form.querySelector('input[name="method"]');
            if (reasonEl) reasonEl.value = '';
            if (stdIdEl) {
                stdIdEl.value = eid;
                stdIdEl.dataset.userLocked = '1';
                this._refreshStandardDvktBadgeAndHint(stdHostEl, eid, methodInp?.value || '');
            }
            if (methodInp) {
                if (proc.procedureClass && proc.procedureClass !== 'unclassified') {
                    methodInp.dataset.matchedClass = proc.procedureClass;
                } else {
                    delete methodInp.dataset.matchedClass;
                }
            }
            this._updateColumnHint();
        }
        this._pendingDvktConfirmed = true;
        this._closeDvktConfirmDialog(false);
        if (form) {
            form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
    },

    _keepCustomMethodAndSave() {
        const ctx = this._dvktDialogContext || {};
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const rawMethod = String(form?.querySelector('input[name="method"]')?.value || ctx.rawMethod || '').trim();
        const diagText = String(form?.querySelector('input[name="diagnosis"]')?.value || ctx.diagText || '').trim();
        const approachType = String(document.getElementById('surgery-approach')?.value || ctx.approachType || 'mo').trim();
        this._openOutsideCatalogGuardDialog({
            source: 'save_dialog',
            rawMethod,
            diagText,
            approachType
        });
    },

    _closeOutsideCatalogGuardDialog() {
        const el = document.getElementById('surgery-outside-confirm-dialog');
        if (el) el.remove();
        if (this._outsideGuardEscHandler) {
            document.removeEventListener('keydown', this._outsideGuardEscHandler, true);
            this._outsideGuardEscHandler = null;
        }
    },

    _openOutsideCatalogGuardDialog(opts = {}) {
        this._closeOutsideCatalogGuardDialog();
        const {
            source = 'form',
            rawMethod = '',
            diagText = '',
            approachType = 'mo'
        } = opts || {};
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const hostEl = document.getElementById('surg-std-dvkt-host');
        const idEl = document.getElementById('surg-std-dvkt-id');
        const reasonEl = document.getElementById('surg-std-dvkt-outside-reason');
        const existingReason = String(reasonEl?.value || this._pendingDialogOutsideReason || '').trim();
        const isStdGroup = (approachType === 'mo' || approachType === 'noisoi');
        const top3 = (isStdGroup && (rawMethod || diagText))
            ? this._suggestTopStandardDvkt(rawMethod, diagText, approachType, 3)
            : [];

        const overlay = document.createElement('div');
        overlay.id = 'surgery-outside-confirm-dialog';
        overlay.className = 'surg-dvkt-overlay surg-outside-guard-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'surg-outside-guard-title');
        overlay.innerHTML = `
            <div class="surg-dvkt-dialog surg-outside-guard-dialog">
                <div class="surg-dvkt-head">
                    <h4 id="surg-outside-guard-title" class="surg-dvkt-title">${this._ico('alert-triangle', 16)} Xác nhận ca Ngoài danh mục DVKT BVBD</h4>
                    <p class="surg-dvkt-desc">Chỉ chọn <strong>Ngoài danh mục</strong> khi thật sự không có mã phù hợp trong ${(this._procedureCatalogCache?.procedures?.length || 322)} DVKT BVBD để tránh sót phân cột Ban Chủ nhiệm.</p>
                </div>
                ${top3.length > 0 ? `
                <div class="surg-outside-top3-box">
                    <div class="surg-outside-top3-title">Hệ thống tìm thấy ${top3.length} mã DVKT sát nhất — chạm 1 lần để chọn lại thay vì Ngoài danh mục:</div>
                    <div class="surg-outside-top3-list">
                        ${top3.map(p => {
                            const cls = (p.procedureClass && p.procedureClass !== 'unclassified') ? p.procedureClass : 'Chưa PL';
                            return `<button type="button" class="surg-outside-top3-btn" data-outside-pick-eid="${Utils.escapeHtml(p.catalogEntryId)}">
                                <span class="surg-outside-top3-name">${Utils.escapeHtml(p.officialName || '')}</span>
                                <span class="surg-rbt-dvkt-pill is-linked">${Utils.escapeHtml(p.catalogEntryId)} · ${Utils.escapeHtml(cls)} · Chọn mã này</span>
                            </button>`;
                        }).join('')}
                    </div>
                </div>` : ''}
                <div class="surg-outside-reason-field">
                    <label class="surg-outside-reason-label" for="surg-outside-reason-input">
                        Lý do kỹ thuật ngoài danh mục <strong>(bắt buộc &ge; 5 ký tự — chỉ ghi lý do kỹ thuật, KHÔNG ghi tên BN)</strong>
                    </label>
                    <input type="text" id="surg-outside-reason-input" class="form-input surg-outside-reason-input" maxlength="160"
                        value="${Utils.escapeHtml(existingReason)}"
                        placeholder="VD: Kỹ thuật phối hợp mới chưa có trong bảng mã BVBD">
                    <div id="surg-outside-reason-err" class="surg-outside-reason-err" hidden>Vui lòng nhập lý do kỹ thuật tối thiểu 5 ký tự (không ghi tên bệnh nhân).</div>
                </div>
                <div class="surg-dvkt-footer">
                    <button type="button" id="surg-outside-confirm-cancel-btn" class="btn btn-secondary">Quay lại</button>
                    <button type="button" id="surg-outside-confirm-submit-btn" class="btn btn-primary">Xác nhận Ngoài danh mục</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        const reasonInput = overlay.querySelector('#surg-outside-reason-input');
        const errEl = overlay.querySelector('#surg-outside-reason-err');

        overlay.querySelectorAll('.surg-outside-top3-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const pickedId = String(btn.dataset.outsidePickEid || '').trim();
                if (!pickedId) return;
                if (reasonEl) reasonEl.value = '';
                this._pendingDialogOutsideReason = '';
                if (idEl) {
                    idEl.value = pickedId;
                    idEl.dataset.userLocked = '1';
                }
                if (hostEl) {
                    delete hostEl.dataset.changeMode;
                    delete hostEl.dataset.prevDvktId;
                    this._refreshStandardDvktBadgeAndHint(hostEl, pickedId, form?.querySelector('input[name="method"]')?.value || rawMethod);
                }
                this._updateColumnHint();
                this._closeOutsideCatalogGuardDialog();
                if (source === 'save_dialog') {
                    this._pendingDialogDvktId = pickedId;
                    this._pendingDvktConfirmed = true;
                    this._closeDvktConfirmDialog(false);
                    if (form) form.dispatchEvent(new Event('submit', { cancelable: true }));
                }
            });
        });

        overlay.querySelector('#surg-outside-confirm-cancel-btn')?.addEventListener('click', () => {
            this._closeOutsideCatalogGuardDialog();
        });

        overlay.querySelector('#surg-outside-confirm-submit-btn')?.addEventListener('click', () => {
            const val = String(reasonInput?.value || '').trim();
            if (val.length < 5) {
                if (errEl) errEl.hidden = false;
                reasonInput?.focus();
                return;
            }
            if (errEl) errEl.hidden = true;
            if (reasonEl) reasonEl.value = val.slice(0, 160);
            if (idEl) {
                idEl.value = 'OUTSIDE_CATALOG';
                idEl.dataset.userLocked = '1';
            }
            if (hostEl) {
                delete hostEl.dataset.changeMode;
                delete hostEl.dataset.prevDvktId;
                const searchInp = hostEl.querySelector('#surg-std-dvkt-input');
                const listEl = hostEl.querySelector('#surg-std-dvkt-list');
                if (searchInp) searchInp.value = '';
                if (listEl) listEl.hidden = true;
                this._refreshStandardDvktBadgeAndHint(hostEl, 'OUTSIDE_CATALOG', form?.querySelector('input[name="method"]')?.value || rawMethod);
            }
            this._updateColumnHint();
            this._closeOutsideCatalogGuardDialog();
            if (source === 'save_dialog') {
                this._pendingDialogDvktId = 'OUTSIDE_CATALOG';
                this._pendingDialogOutsideReason = val.slice(0, 160);
                this._pendingDvktConfirmed = true;
                this._closeDvktConfirmDialog(false);
                if (form) form.dispatchEvent(new Event('submit', { cancelable: true }));
            }
        });

        this._outsideGuardEscHandler = (ev) => {
            if (ev.key === 'Escape' && document.getElementById('surgery-outside-confirm-dialog')) {
                ev.preventDefault();
                ev.stopPropagation();
                this._closeOutsideCatalogGuardDialog();
            }
        };
        document.addEventListener('keydown', this._outsideGuardEscHandler, true);
        setTimeout(() => { reasonInput?.focus(); }, 20);
    },

    _closeGenericDetailConfirmDialog(refocusMethod = false) {
        const el = document.getElementById('surgery-detail-confirm-dialog');
        if (el) el.remove();
        if (this._detailConfirmEscHandler) {
            document.removeEventListener('keydown', this._detailConfirmEscHandler, true);
            this._detailConfirmEscHandler = null;
        }
        if (refocusMethod) {
            this._openApprovalAfterSave = false;
            this._addNextAfterSave = false;
            setTimeout(() => {
                document.querySelector('#modal form[data-autosave-key^="surgery-"] input[name="method"]')?.focus();
            }, 20);
        }
    },

    _showGenericDetailConfirmDialog(stdPayload, quickDetails, rawMethod) {
        this._closeGenericDetailConfirmDialog(false);
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const hostEl = document.getElementById('surg-std-dvkt-host');
        const methInp = form ? form.querySelector('input[name="method"]') : null;
        const details = Array.isArray(quickDetails) ? quickDetails.filter(Boolean) : [];
        if (!details.length) return;

        const overlay = document.createElement('div');
        overlay.id = 'surgery-detail-confirm-dialog';
        overlay.className = 'surg-dvkt-overlay surg-detail-confirm-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'surg-detail-confirm-title');
        overlay.innerHTML = `
            <div class="surg-dvkt-dialog surg-detail-confirm-dialog">
                <div class="surg-dvkt-head">
                    <h4 id="surg-detail-confirm-title" class="surg-dvkt-title">${this._ico('sparkles', 16)} Chọn nhanh chi tiết kỹ thuật lâm sàng (giữ nguyên mã ${Utils.escapeHtml(stdPayload.dvktEntryId || '')})</h4>
                    <p class="surg-dvkt-desc">Ô <strong>Phương pháp phẫu thuật</strong> hiện đang trùng tên DVKT chung (${Utils.escapeHtml(rawMethod)}). Chạm 1 kỹ thuật cụ thể bên dưới để hồ sơ lâm sàng rõ hơn, hoặc bấm <strong>Giữ nguyên tên DVKT &amp; Lưu</strong>.</p>
                </div>
                <div class="surg-detail-confirm-list" role="listbox" aria-label="Gợi ý kỹ thuật lâm sàng cụ thể">
                    ${details.map((txt, idx) => `
                        <button type="button" class="surg-detail-confirm-opt" role="option" data-detail-idx="${idx}">
                            <span class="surg-detail-confirm-opt-text">${Utils.escapeHtml(txt)}</span>
                            <span class="surg-std-sugg-pick">Chọn &amp; Lưu</span>
                        </button>
                    `).join('')}
                </div>
                <div class="surg-dvkt-footer">
                    <button type="button" id="surg-detail-confirm-back-btn" class="btn btn-secondary">Quay lại tự gõ</button>
                    <button type="button" id="surg-detail-confirm-keep-btn" class="btn btn-primary">Giữ nguyên tên DVKT &amp; Lưu</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        overlay.querySelectorAll('.surg-detail-confirm-opt').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.detailIdx);
                const chosen = details[idx] || '';
                if (chosen && methInp) {
                    methInp.value = chosen;
                    methInp.dispatchEvent(new Event('change', { bubbles: true }));
                }
                if (hostEl && stdPayload?.dvktEntryId) {
                    this._refreshStandardDvktBadgeAndHint(hostEl, stdPayload.dvktEntryId, chosen || rawMethod);
                }
                this._pendingGenericDetailConfirmed = true;
                this._closeGenericDetailConfirmDialog(false);
                if (form) form.dispatchEvent(new Event('submit', { cancelable: true }));
            });
        });

        overlay.querySelector('#surg-detail-confirm-keep-btn')?.addEventListener('click', () => {
            this._pendingGenericDetailConfirmed = true;
            this._closeGenericDetailConfirmDialog(false);
            if (form) form.dispatchEvent(new Event('submit', { cancelable: true }));
        });

        overlay.querySelector('#surg-detail-confirm-back-btn')?.addEventListener('click', () => {
            this._closeGenericDetailConfirmDialog(true);
        });

        this._detailConfirmEscHandler = (ev) => {
            if (ev.key === 'Escape' && document.getElementById('surgery-detail-confirm-dialog')) {
                ev.preventDefault();
                ev.stopPropagation();
                this._closeGenericDetailConfirmDialog(true);
            }
        };
        document.addEventListener('keydown', this._detailConfirmEscHandler, true);
    },

    _recommendDvktFromDiagnosis(diagnosisStr, activeApproach, limit = 5, dvktFilterId = '') {
        const procs = this._procedureCatalogCache?.procedures;
        if (!Array.isArray(procs) || !procs.length) return [];

        const rawDiag = String(diagnosisStr || '').trim();
        const dNorm = this._normSearch(rawDiag);
        const targetGroup = this._mapApproachToCatalogGroup(activeApproach);

        if (targetGroup === 'robot') {
            const templates = this.getRobotClinicalTemplates();
            if (templates.length) {
                const cleanFilter = String(dvktFilterId || '').trim().toUpperCase();
                const inferredId = dNorm ? this._inferRobotEntryIdFromText(rawDiag, 'diagnosis') : '';
                const diagStop = new Set(['ung', 'thu', 'benh', 'theo', 'doi', 'da', 'mo', 'hoa', 'tri', 'trang', 'cat', 'tinh', 'ac']);
                const diagTokens = dNorm ? dNorm.split(/[^a-z0-9]+/).filter(t => t.length >= 2 && !diagStop.has(t)) : [];
                const scored = templates.map((t, idx) => {
                    let score = 0;
                    if (cleanFilter.startsWith('ROBOT-') && t.dvktEntryId === cleanFilter) score += 60;
                    if (inferredId && t.dvktEntryId === inferredId) score += 70;
                    const kws = Array.isArray(t.diagKeywords) ? t.diagKeywords : [];
                    for (const kw of kws) {
                        const kwF = this._normSearch(kw);
                        if (kwF && this._hasKeywordBoundary(dNorm, kwF)) score += 35 + Math.min(20, kwF.length);
                    }
                    const cnameF = this._normSearch(t.clinicalName || '');
                    for (const tk of diagTokens) {
                        if (this._hasKeywordBoundary(cnameF, tk)) score += 10;
                    }
                    return { t, score, idx };
                });
                scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
                const positive = scored.filter(x => x.score > 0);
                const cap = Math.max(limit || 5, 8);
                const picked = (positive.length ? positive : scored).slice(0, cap);
                return picked.map(({ t }) => ({
                    value: String(t.clinicalName || '').trim(),
                    meta: `${t.dvktEntryId} · ${t.procedureClass || 'PT-ĐB'}`,
                    procClass: t.procedureClass || 'PT-ĐB',
                    dvktEntryId: t.dvktEntryId || '',
                    dvktCode: t.dvktCode || '',
                    approachGroup: 'robot',
                    fromDiag: true,
                    fromTemplate: true
                }));
            }
        }

        if (!dNorm) return [];
        const isCancer = /(^|\s)(k|ca)\s+|ung\s*thu|carcinoma|sarcoma|u\s*ac|ct[1-4]|pt[1-4]|t[1-4]n[0-3]/i.test(dNorm);

        const isStomaClosure = dNorm.includes('hoi trang ra da')
            || dNorm.includes('hau mon nhan tao')
            || dNorm.includes('hmnt')
            || dNorm.includes('dong hmnt')
            || dNorm.includes('mo thong hoi trang')
            || (dNorm.includes('dong ') && dNorm.includes('ra da'));

        const isHemorrhoid = /(^|[\s,/-])trĩ(\s|$|[,/-])|búi\s*trĩ|trĩ\s*(nội|ngoại|hỗn\s*hợp|tắc\s*mạch|vòng|độ)|^trĩ$/i.test(rawDiag)
            || /\b(longo|milligan|ferguson)\b/i.test(dNorm);

        const isFistula = dNorm.includes('ro hau mon') || dNorm.includes('duong ro');
        const isAbscessHauMon = dNorm.includes('ap xe') && (dNorm.includes('hau mon') || dNorm.includes('canh hau mon'));
        const isInguinalHernia = dNorm.includes('thoat vi ben');
        const isUmbilicalHernia = dNorm.includes('thoat vi ron');
        const isVentralHernia = dNorm.includes('thoat vi thanh bung') || dNorm.includes('thoat vi vet mo');
        const isSigmaOrLeft = dNorm.includes('sigma')
            || dNorm.includes('xich ma')
            || dNorm.includes('dai trang trai')
            || dNorm.includes('goc lach')
            || dNorm.includes('dai trang xuong')
            || dNorm.includes('dai trang chau hong');
        const isRightColon = dNorm.includes('dai trang phai')
            || dNorm.includes('goc gan')
            || dNorm.includes('manh trang')
            || dNorm.includes('dai trang len');
        const isTransverseColon = dNorm.includes('dai trang ngang');
        const isRectal = !isStomaClosure && (dNorm.includes('truc trang') || dNorm.includes('ong hau mon'));
        const isColorectal = isSigmaOrLeft || isRightColon || isTransverseColon || isRectal || dNorm.includes('dai truc trang') || dNorm.includes('dai trang');
        const isEsophagus = dNorm.includes('thuc quan');
        const isLiver = dNorm.includes('u gan') || dNorm.includes('ung thu gan') || dNorm.includes('k gan') || dNorm.includes('cat gan') || dNorm.includes('ung thu bieu mo te bao gan') || dNorm.includes('hcc');
        const isPancreas = dNorm.includes('tuy') || dNorm.includes('u tuy') || dNorm.includes('k tuy');
        const isPelvicFloor = dNorm.includes('sa sinh duc') || dNorm.includes('sa tang chau') || dNorm.includes('sa tu cung') || dNorm.includes('sa truc trang');
        const isAppendix = dNorm.includes('ruot thua');
        const isGastric = dNorm.includes('da day') || dNorm.includes('hang vi') || dNorm.includes('tam vi') || dNorm.includes('mon vi');
        const isGallbladder = dNorm.includes('tui mat') || dNorm.includes('duong mat') || dNorm.includes('ong mat chu');

        // Historical co-occurrence boost mapped strictly onto official BVBD catalog entries
        const histBoostByNorm = new Map();
        const stopWords = new Set(['benh', 'nhan', 'theo', 'doi', 'da', 'mo', 'hien', 'tai', 'viem', 'nhiem', 'do', 'cap', 'man', 'tinh', 'hai', 'ben', 'trai', 'phai', 'giua', 'tren', 'duoi', 'sau', 'truoc', 'kem', 'va', 'voi', 'hoac', 'tai', 'phat', 'giai', 'doan', 'ung', 'thu', 'k']);
        const rawDiagTokens = dNorm.split(/[^a-z0-9]+/).filter(Boolean);
        const contentDiagTokens = rawDiagTokens.filter(t => t.length >= 2 && !stopWords.has(t) && t !== 'tri');

        const catalogNormMap = new Map();
        for (const p of procs) {
            const pn = this._normSearch(p.officialName);
            if (pn) catalogNormMap.set(pn, pn);
        }

        const allSurgeries = this.getAllSurgeries();
        for (let i = allSurgeries.length - 1; i >= 0; i--) {
            const s = allSurgeries[i];
            const sd = this._normSearch(s?.diagnosis);
            const sm = this._normSearch(s?.method);
            if (!sd || !sm) continue;
            const matchedOfficial = catalogNormMap.get(sm);
            if (!matchedOfficial) continue;

            const sameDiag = sd === dNorm
                || (sd.length >= 6 && dNorm.includes(sd))
                || (dNorm.length >= 6 && sd.includes(dNorm))
                || (contentDiagTokens.length >= 2 && contentDiagTokens.every(t => sd.includes(t)));
            if (sameDiag) {
                const prev = histBoostByNorm.get(matchedOfficial) || 0;
                histBoostByNorm.set(matchedOfficial, Math.min(18, prev + 2));
            }
        }

        const scored = [];
        for (const p of procs) {
            const pRaw = String(p.officialName || '').trim();
            if (!pRaw) continue;
            const pn = this._normSearch(pRaw);
            let score = 0;

            if (isStomaClosure) {
                if (pn.includes('dong hau mon nhan tao') || pn.includes('dong hoi trang') || pn.includes('noi ruot')) {
                    score += 65;
                } else if (pn.includes('hau mon nhan tao')) {
                    score += 35;
                } else if (pn.includes('cat truc trang') || pn.includes('cat dai trang')) {
                    score -= 30;
                }
            }

            if (isHemorrhoid) {
                const pIsTri = /(^|[\s,/-])trĩ(\s|$|[,/-])|búi\s*trĩ|trĩ\s*(kinh\s*điển|vòng|tắc\s*mạch)|longo|milligan|ferguson/i.test(pRaw);
                if (pIsTri) {
                    score += 65;
                    if (dNorm.includes('tac mach') && pn.includes('tac mach')) score += 20;
                    if (dNorm.includes('vong') && pn.includes('vong')) score += 15;
                }
            }

            if (isFistula && (pn.includes('ro hau mon') || pn.includes('duong ro'))) {
                score += 65;
                if ((dNorm.includes('phuc tap') || dNorm.includes('cao')) && pn.includes('phuc tap')) score += 15;
                if ((dNorm.includes('don gian') || dNorm.includes('thap')) && pn.includes('don gian')) score += 15;
            }

            if (isAbscessHauMon) {
                if (pn.includes('ap xe')) score += 35;
                if (pn.includes('hau mon')) score += 25;
                if (pn.includes('ro hau mon')) score += 30;
            }

            if (isInguinalHernia && pn.includes('thoat vi ben')) {
                score += 65;
                if (dNorm.includes('tai phat') && pn.includes('tai phat')) score += 15;
            }
            if (isUmbilicalHernia && (pn.includes('thoat vi ron') || pn.includes('thoat vi thanh bung'))) {
                score += 60;
            }
            if (isVentralHernia && (pn.includes('thoat vi thanh bung') || pn.includes('thoat vi vet mo'))) {
                score += 60;
            }

            if (isSigmaOrLeft) {
                if (pn.includes('dai trang chau hong') || pn.includes('dai trang trai') || pn.includes('sigma')) {
                    score += 55;
                    if (isCancer && pn.includes('nao vet hach')) score += 18;
                } else if (pn.includes('dai trang phai') && !pn.includes('dai trang trai')) {
                    score -= 10;
                }
            }

            if (isRightColon) {
                if (pn.includes('dai trang phai') || pn.includes('manh trang')) {
                    score += 55;
                    if (isCancer && pn.includes('nao vet hach')) score += 18;
                } else if (pn.includes('dai trang trai') && !pn.includes('dai trang phai')) {
                    score -= 10;
                }
            }

            if (isTransverseColon && pn.includes('dai trang ngang')) {
                score += 55;
                if (isCancer && pn.includes('nao vet hach')) score += 18;
            }

            if (isRectal && (pn.includes('truc trang') || pn.includes('miles') || pn.includes('ong hau mon'))) {
                score += 55;
                if ((dNorm.includes('thap') || dNorm.includes('ong hau mon')) && (pn.includes('thap') || pn.includes('miles') || pn.includes('ong hau mon'))) {
                    score += 18;
                }
                if (isCancer && pn.includes('nao vet hach')) score += 18;
            }

            if (isAppendix && pn.includes('ruot thua')) {
                score += 65;
                if (dNorm.includes('ap xe') && pn.includes('ap xe')) score += 15;
            }

            if (isGastric && pn.includes('da day')) {
                score += 55;
                if (isCancer && pn.includes('nao vet hach')) score += 18;
                if (dNorm.includes('thung') && pn.includes('thung')) score += 20;
            }

            if (isGallbladder && (pn.includes('tui mat') || pn.includes('duong mat') || pn.includes('ong mat chu'))) {
                score += 45;
            }

            if (targetGroup === 'robot' && p.approachGroup === 'robot') {
                if (isColorectal && pn.includes('dai truc trang')) score += 80;
                if (isGastric && pn.includes('da day')) score += 80;
                if (isEsophagus && pn.includes('thuc quan')) score += 80;
                if (isLiver && pn.includes('cat gan')) score += 80;
                if (isGallbladder && (pn.includes('ong mat chu') || pn.includes('duong mat'))) score += 80;
                if (isPancreas && pn.includes('u tuy')) score += 80;
                if (isPelvicFloor && pn.includes('sa sinh duc')) score += 80;
            }

            // General token overlap (excluding false 'tri' match unless real hemorrhoid)
            if (contentDiagTokens.length) {
                let tkHits = 0;
                for (const tk of contentDiagTokens) {
                    if (pn.includes(tk)) tkHits += 1;
                }
                if (tkHits > 0) {
                    score += (tkHits / contentDiagTokens.length) * 28;
                }
            }

            // Historical co-occurrence boost from Khoa practice
            const hBoost = histBoostByNorm.get(pn) || 0;
            if (hBoost > 0) score += hBoost;

            // Active approach tie-breaker & bonus
            const groupMatch = Boolean(targetGroup && (p.approachGroup === targetGroup || (targetGroup === 'robot' && p.approachGroup === 'noisoi')));
            if (targetGroup && p.approachGroup === targetGroup) score += (targetGroup === 'robot' ? 28 : 20);
            else if (targetGroup === 'robot' && p.approachGroup === 'noisoi') score += 10;

            scored.push({
                proc: p,
                score,
                groupMatch: groupMatch ? 1 : 0,
                rowIndex: p.rowIndex || 999
            });
        }

        scored.sort((a, b) => {
            if (Math.abs(b.score - a.score) > 0.01) return b.score - a.score;
            if (b.groupMatch !== a.groupMatch) return b.groupMatch - a.groupMatch;
            return a.rowIndex - b.rowIndex;
        });

        // Prefer entries with clinical/keyword/history match (score > 20, or fallback if few)
        const relevant = scored.filter(x => x.score > 20);
        const picked = (relevant.length >= limit ? relevant : scored).slice(0, limit);
        return picked.map(({ proc }) => {
            const cls = (proc.procedureClass && proc.procedureClass !== 'unclassified') ? proc.procedureClass : '';
            return {
                value: String(proc.officialName || '').trim(),
                meta: cls,
                procClass: cls,
                approachGroup: proc.approachGroup || '',
                fromDiag: true
            };
        });
    },

    _onAcInput(field, inputEl) {
        if (!inputEl) return;
        const form = inputEl.closest('form');
        const activeApproach = form ? (form.querySelector('#surgery-approach')?.value || '') : '';
        const query = inputEl.value || '';

        if (field === 'diagnosis') {
            const items = this._getDiagnosisSuggestions(query);
            this._showAutocomplete('diagnosis', items, '');
            return;
        }

        const diagVal = String(form?.querySelector('input[name="diagnosis"]')?.value || '').trim();
        const dvktFilterId = activeApproach === 'robot' ? (document.getElementById('surg-rbt-dvkt-select')?.value || '') : '';
        const hasCatalog = Array.isArray(this._procedureCatalogCache?.procedures) && this._procedureCatalogCache.procedures.length > 0;
        let items;
        let headerText = '';
        if (query.trim() === '' && diagVal !== '' && hasCatalog) {
            items = this._recommendDvktFromDiagnosis(diagVal, activeApproach, 5, dvktFilterId);
            if (items.length) {
                headerText = activeApproach === 'robot'
                    ? '💡 Gợi ý kỹ thuật Robot phù hợp chẩn đoán'
                    : '💡 5 DVKT BVBD phù hợp theo chẩn đoán';
            }
        } else {
            items = this._getMethodSuggestions(query, activeApproach, dvktFilterId);
        }
        this._showAutocomplete('method', items, headerText);
        delete inputEl.dataset.matchedClass;
        delete inputEl.dataset.autoFilled;
        this._updateColumnHint();
    },

    _showAutocomplete(field, items, headerText = '') {
        const listEl = document.getElementById(`surg-ac-${field}`);
        if (!listEl) return;
        if (!this._acState) this._acState = { diagnosis: { items: [], activeIdx: -1 }, method: { items: [], activeIdx: -1 } };
        this._acState[field] = { items: items || [], activeIdx: (items && items.length) ? 0 : -1 };
        if (!items || !items.length) {
            listEl.hidden = true;
            listEl.innerHTML = '';
            return;
        }
        const headerHtml = headerText
            ? `<div class="surg-ac-header">${Utils.escapeHtml(headerText)}</div>`
            : '';
        listEl.innerHTML = headerHtml + items.map((item, idx) => `
            <button type="button" class="surg-ac-item ${idx === 0 ? 'is-active' : ''}" role="option" aria-selected="${idx === 0 ? 'true' : 'false'}"
                onmousedown="event.preventDefault(); SurgeryPage._pickAcItem('${field}', ${idx})">
                <span class="surg-ac-text">${Utils.escapeHtml(item.value)}</span>
                ${item.meta ? `<span class="surg-ac-meta ${item.procClass ? 'is-catalog' : ''}">${Utils.escapeHtml(item.meta)}</span>` : ''}
            </button>
        `).join('');
        listEl.hidden = false;
    },

    _hideAutocomplete(field) {
        const listEl = document.getElementById(`surg-ac-${field}`);
        if (listEl) listEl.hidden = true;
        if (this._acState && this._acState[field]) {
            this._acState[field].activeIdx = -1;
        }
    },

    _pickAcItem(field, idx) {
        const state = this._acState && this._acState[field];
        if (!state || !state.items || !state.items[idx]) return;
        const item = state.items[idx];
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        const inp = form ? form.querySelector(`input[name="${field}"]`) : null;
        if (inp) {
            inp.value = item.value;
            if (field === 'method') {
                const curAp = document.getElementById('surgery-approach')?.value || '';
                const curStype = form ? form.querySelector('select[name="surgeryType"]')?.value : '';
                const isStd = (curAp === 'mo' || curAp === 'noisoi') && curStype !== 'robot';
                if (isStd) {
                    delete inp.dataset.matchedClass;
                    delete inp.dataset.pickedDvktId;
                } else {
                    if (item.procClass) inp.dataset.matchedClass = item.procClass;
                    else delete inp.dataset.matchedClass;
                    if (item.dvktEntryId) inp.dataset.pickedDvktId = item.dvktEntryId;
                    else delete inp.dataset.pickedDvktId;
                }
                delete inp.dataset.autoFilled;
            }
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
        this._hideAutocomplete(field);
        if (field === 'method') this._updateColumnHint();
    },

    _onAcKeydown(field, e) {
        const listEl = document.getElementById(`surg-ac-${field}`);
        const isOpen = Boolean(listEl && !listEl.hidden);
        if (!isOpen) return;
        const state = (this._acState && this._acState[field]) || { items: [], activeIdx: -1 };
        const count = state.items.length;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!count) return;
            state.activeIdx = (state.activeIdx + 1) % count;
            this._highlightAcItem(listEl, state.activeIdx);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (!count) return;
            state.activeIdx = (state.activeIdx - 1 + count) % count;
            this._highlightAcItem(listEl, state.activeIdx);
        } else if (e.key === 'Enter') {
            if (count > 0) {
                e.preventDefault();
                e.stopPropagation();
                this._pickAcItem(field, state.activeIdx >= 0 ? state.activeIdx : 0);
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            this._hideAutocomplete(field);
        }
    },

    bindClinicalAutocompletePair(opts = {}) {
        const {
            diagInputId = '',
            methodInputId = '',
            diagStaticText = '',
            dvktHostId = '',
            dvktSelectId = '',
            noticeHostId = '',
            noticeContext = 'robot',
            initDvktId = '',
            getApproach = null
        } = opts || {};

        this._ensureProcedureCatalog();
        const diagEl = diagInputId ? document.getElementById(diagInputId) : null;
        const methodEl = methodInputId ? document.getElementById(methodInputId) : null;
        const dvktHostEl = dvktHostId ? document.getElementById(dvktHostId) : null;
        const noticeHostEl = noticeHostId ? document.getElementById(noticeHostId) : null;

        if (dvktHostEl || noticeHostEl) {
            this._bindRobotDvktContainerEvents({
                hostEl: dvktHostEl,
                noticeHostEl,
                noticeContext,
                selectId: dvktSelectId || `${methodInputId || 'rbt'}-dvkt-select`,
                diagInputEl: diagEl,
                diagStaticText,
                methodInputEl: methodEl,
                getApproach,
                initDvktId
            });
        }

        const attachField = (inputEl, role) => {
            if (!inputEl || inputEl.dataset.surgAcBound === '1') return;
            inputEl.dataset.surgAcBound = '1';
            inputEl.dataset.surgAcRole = role;
            inputEl.setAttribute('autocomplete', 'off');

            let wrap = inputEl.parentElement;
            if (!wrap || !wrap.classList.contains('surg-ac-wrap')) {
                wrap = document.createElement('div');
                wrap.className = 'surg-ac-wrap';
                inputEl.parentNode.insertBefore(wrap, inputEl);
                wrap.appendChild(inputEl);
            }

            let listEl = wrap.querySelector('.surg-ac-list');
            if (!listEl) {
                listEl = document.createElement('div');
                listEl.className = 'surg-ac-list';
                listEl.id = `${inputEl.id || ('surg-ac-' + role)}-ac-list`;
                listEl.setAttribute('role', 'listbox');
                listEl.hidden = true;
                wrap.appendChild(listEl);
            }

            const state = { items: [], activeIdx: -1 };

            const hideList = () => {
                listEl.hidden = true;
                state.activeIdx = -1;
            };

            const highlightAt = (idx) => {
                listEl.querySelectorAll('.surg-ac-item').forEach((el, i) => {
                    const on = i === idx;
                    el.classList.toggle('is-active', on);
                    el.setAttribute('aria-selected', on ? 'true' : 'false');
                    if (on && typeof el.scrollIntoView === 'function') {
                        el.scrollIntoView({ block: 'nearest' });
                    }
                });
            };

            const pickAt = (idx) => {
                const item = state.items[idx];
                if (!item) return;
                inputEl.value = item.value;
                if (role === 'method') {
                    if (item.dvktEntryId) inputEl.dataset.pickedDvktId = item.dvktEntryId;
                    else delete inputEl.dataset.pickedDvktId;
                    delete inputEl.dataset.autoFilled;
                }
                inputEl.dispatchEvent(new Event('input', { bubbles: true }));
                inputEl.dispatchEvent(new Event('change', { bubbles: true }));
                hideList();
            };

            const refresh = () => {
                const query = String(inputEl.value || '');
                let items = [];
                let headerText = '';

                if (role === 'diagnosis') {
                    items = this._getDiagnosisSuggestions(query);
                } else {
                    const approach = (typeof getApproach === 'function' ? getApproach() : '') || 'robot';
                    const diagText = diagInputId
                        ? String(document.getElementById(diagInputId)?.value || '').trim()
                        : String(diagStaticText || '').trim();
                    const activeDvktFilter = (approach === 'robot' && dvktSelectId)
                        ? String(document.getElementById(dvktSelectId)?.value || '').trim()
                        : '';
                    const hasCatalog = Array.isArray(this._procedureCatalogCache?.procedures) && this._procedureCatalogCache.procedures.length > 0;
                    if (query.trim() === '' && diagText !== '' && hasCatalog) {
                        items = this._recommendDvktFromDiagnosis(diagText, approach, 5, activeDvktFilter);
                        if (items.length) {
                            headerText = approach === 'robot'
                                ? '💡 Gợi ý kỹ thuật Robot phù hợp chẩn đoán'
                                : '💡 5 DVKT BVBD phù hợp theo chẩn đoán';
                        }
                    } else {
                        items = this._getMethodSuggestions(query, approach, activeDvktFilter);
                    }
                }

                state.items = items || [];
                state.activeIdx = state.items.length ? 0 : -1;
                if (!state.items.length) {
                    listEl.hidden = true;
                    listEl.innerHTML = '';
                    return;
                }
                const headerHtml = headerText
                    ? `<div class="surg-ac-header">${Utils.escapeHtml(headerText)}</div>`
                    : '';
                listEl.innerHTML = headerHtml + state.items.map((item, idx) => `
                    <button type="button" class="surg-ac-item ${idx === 0 ? 'is-active' : ''}" role="option" aria-selected="${idx === 0 ? 'true' : 'false'}" data-ac-idx="${idx}">
                        <span class="surg-ac-text">${Utils.escapeHtml(item.value)}</span>
                        ${item.meta ? `<span class="surg-ac-meta ${item.procClass ? 'is-catalog' : ''}">${Utils.escapeHtml(item.meta)}</span>` : ''}
                    </button>
                `).join('');
                listEl.querySelectorAll('.surg-ac-item').forEach(btn => {
                    btn.addEventListener('mousedown', (ev) => {
                        ev.preventDefault();
                        pickAt(parseInt(btn.dataset.acIdx, 10));
                    });
                });
                listEl.hidden = false;
            };

            inputEl._surgAcRefresh = refresh;
            inputEl.addEventListener('focus', refresh);
            inputEl.addEventListener('input', refresh);
            inputEl.addEventListener('click', () => {
                if (listEl.hidden) refresh();
            });
            inputEl.addEventListener('blur', () => {
                setTimeout(hideList, 140);
            });
            inputEl.addEventListener('keydown', (ev) => {
                if (listEl.hidden) return;
                const count = state.items.length;
                if (ev.key === 'ArrowDown') {
                    ev.preventDefault();
                    if (!count) return;
                    state.activeIdx = (state.activeIdx + 1) % count;
                    highlightAt(state.activeIdx);
                } else if (ev.key === 'ArrowUp') {
                    ev.preventDefault();
                    if (!count) return;
                    state.activeIdx = (state.activeIdx - 1 + count) % count;
                    highlightAt(state.activeIdx);
                } else if (ev.key === 'Enter') {
                    if (count > 0) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        pickAt(state.activeIdx >= 0 ? state.activeIdx : 0);
                    }
                } else if (ev.key === 'Escape') {
                    ev.preventDefault();
                    ev.stopPropagation();
                    hideList();
                }
            });
        };

        if (diagInputId) attachField(document.getElementById(diagInputId), 'diagnosis');
        if (methodInputId) attachField(document.getElementById(methodInputId), 'method');
    },

    _highlightAcItem(listEl, activeIdx) {
        if (!listEl) return;
        listEl.querySelectorAll('.surg-ac-item').forEach((el, idx) => {
            const on = idx === activeIdx;
            el.classList.toggle('is-active', on);
            el.setAttribute('aria-selected', on ? 'true' : 'false');
            if (on && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ block: 'nearest' });
            }
        });
    },

    _colRankScore(raw) {
        const s = String(raw || '').toUpperCase().replace('PT-', '').replace('ĐB', 'DB').trim();
        if (s === 'DB') return 4;
        if (s === 'I') return 3;
        if (s === 'II') return 2;
        if (s === 'III') return 1;
        return 0;
    },

    _updateColumnHint() {
        const box = document.getElementById('surg-column-hint');
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!box || !form) return;

        const mainIdRaw = form.querySelector('select[name="mainSurgeon"]')?.value || '';
        if (!mainIdRaw) {
            box.style.display = 'none';
            box.className = 'surg-col-hint';
            box.innerHTML = '';
            return;
        }

        const dateVal = form.querySelector('input[name="date"]')?.value || '';
        const dateRes = this.resolveAttendingColumnForDate(mainIdRaw, dateVal);
        if (dateRes.exemptPreBaseline) {
            box.style.display = '';
            box.className = 'surg-col-hint is-info';
            box.innerHTML = `ℹ️ <span>Ca mổ trước năm ${dateRes.minYear} — miễn áp dụng xếp cột BVBD.</span>`;
            return;
        }
        const colsMap = this._getAttendingColumnsMap(dateVal);
        const col = dateRes.col || colsMap[String(mainIdRaw)] || colsMap[Number(mainIdRaw)];
        if (!col) {
            box.style.display = '';
            box.className = 'surg-col-hint is-info';
            box.innerHTML = 'ℹ️ <span>BS ngoài khoa — vui lòng kiểm tra phân quyền liên khoa nếu cần (không chặn lưu lịch).</span>';
            return;
        }

        const { mainSurgeonStaff } = this._getFormDoctorsContext();
        const docObj = mainSurgeonStaff.find(d => String(d.id) === String(mainIdRaw)) || { title: '', name: col.name || '' };
        const shortName = Utils.escapeHtml(this._shortDocLabel(docObj, mainSurgeonStaff) || col.name || 'BS');
        const approachVal = form.querySelector('#surgery-approach')?.value || '';
        const methodInp = form.querySelector('input[name="method"]');
        const methodVal = String(methodInp?.value || '').trim();
        const robotSet = this._getRobotCertifiedSet();

        if (approachVal === 'robot') {
            const hasRobotCert = Boolean(col.robot) || robotSet.has(Number(mainIdRaw));
            box.style.display = '';
            if (hasRobotCert) {
                box.className = 'surg-col-hint is-ok';
                box.innerHTML = `✅ <span><strong>${shortName}</strong> đủ chứng chỉ mổ chính <strong>Robot</strong>.</span>`;
            } else {
                box.className = 'surg-col-hint is-warn';
                box.innerHTML = `⚠️ <span>Lưu ý mềm: <strong>${shortName}</strong> chưa có chứng chỉ mổ chính <strong>Robot</strong> (chỉ cảnh báo, vẫn lưu được).</span>`;
            }
            return;
        }

        // Match DVKT strictly from chosen 2-layer box for mo/noisoi (no silent auto-guess), else fallback for nsth/other
        let matchedClass = '';
        const stdIdVal = String(document.getElementById('surg-std-dvkt-id')?.value || '').trim();
        const catalogProcs = Array.isArray(this._procedureCatalogCache?.procedures)
            ? this._procedureCatalogCache.procedures
            : [];
        if (approachVal === 'mo' || approachVal === 'noisoi') {
            if (stdIdVal && stdIdVal.toUpperCase() !== 'OUTSIDE_CATALOG') {
                const idx = this._getProcedureCatalogIndex();
                const stdEntry = idx ? idx.byId.get(stdIdVal) : catalogProcs.find(p => p && p.catalogEntryId === stdIdVal);
                if (stdEntry && stdEntry.procedureClass && stdEntry.procedureClass !== 'unclassified') {
                    matchedClass = stdEntry.procedureClass;
                }
            }
        } else {
            matchedClass = methodInp?.dataset?.matchedClass || '';
            const normMethod = this._normSearch(methodVal);
            if (!matchedClass && normMethod && catalogProcs.length) {
                const exact = catalogProcs.find(p => this._normSearch(p.officialName) === normMethod);
                if (exact) {
                    matchedClass = exact.procedureClass || '';
                } else if (normMethod.length >= 8) {
                    const fuzzy = catalogProcs.find(p => {
                        const pn = this._normSearch(p.officialName);
                        const appOk = !approachVal || p.approachGroup === approachVal || (approachVal === 'robot' && p.approachGroup === 'noisoi');
                        return appOk && pn.length >= 8 && (pn.includes(normMethod) || normMethod.includes(pn));
                    });
                    if (fuzzy) matchedClass = fuzzy.procedureClass || '';
                }
            }
        }

        if (matchedClass) {
            const upMatched = String(matchedClass).toUpperCase().trim();
            if (upMatched === 'TT-ĐB' || upMatched === 'TT-DB') {
                box.style.display = '';
                box.className = 'surg-col-hint is-ok';
                box.innerHTML = `✅ <span>Thủ thuật đặc biệt (<strong>TT-ĐB</strong>) — không áp trần vượt cột đối với BS điều trị trong khoa.</span>`;
                return;
            }
            const procScore = this._colRankScore(matchedClass);
            const openScore = this._colRankScore(col.open);
            const lapScore = this._colRankScore(col.lap);
            let colCode = col.open || col.lap || '';
            let surgeonScore = Math.max(openScore, lapScore);
            if (approachVal === 'mo') {
                colCode = col.open;
                surgeonScore = openScore;
            } else if (approachVal === 'noisoi' || approachVal === 'nsth') {
                colCode = col.lap;
                surgeonScore = lapScore;
            }

            if (procScore > 0 && surgeonScore > 0) {
                box.style.display = '';
                const safeClass = Utils.escapeHtml(matchedClass);
                const safeCol = Utils.escapeHtml(colCode === 'DB' ? 'ĐB' : colCode);
                if (surgeonScore >= procScore) {
                    box.className = 'surg-col-hint is-ok';
                    box.innerHTML = `✅ <span>Đúng phân cột BVBD: <strong>${safeClass}</strong> · ${shortName} (Cột ${safeCol}).</span>`;
                } else {
                    box.className = 'surg-col-hint is-warn';
                    box.innerHTML = `⚠️ <span>Lưu ý mềm vượt cột: <strong>${safeClass}</strong> vượt Cột ${safeCol} của <strong>${shortName}</strong> — cần duyệt vượt cột khi trình mổ (vẫn lưu lịch được).</span>`;
                }
                return;
            }
        }

        box.style.display = '';
        box.className = 'surg-col-hint is-info';
        const openLbl = col.open === 'DB' ? 'ĐB' : col.open;
        const lapLbl = col.lap === 'DB' ? 'ĐB' : col.lap;
        box.innerHTML = `🏷️ <span>Phân cột <strong>${shortName}</strong>: Mở <strong>${Utils.escapeHtml(openLbl)}</strong> · Nội soi <strong>${Utils.escapeHtml(lapLbl)}</strong>${col.robot ? ' · 🤖 Robot' : ''}</span>`;
    },

    _syncAllFormWidgetsFromInputs() {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;
        this._syncSegmentedControls();
        this._syncDayChips();
        this._syncDurationChips();
        this._renderDocPickerChips('mainSurgeon');
        this._renderDocPickerChips('assistSurgeon1');
        this._syncAssistToggleLabel();

        const notesVal = form.querySelector('textarea[name="notes"]')?.value || '';
        const sbxChecked = Boolean(document.getElementById('surg-is-sandbox-case')?.checked);
        const optDetails = document.getElementById('surg-optional-details');
        if (optDetails && (notesVal.trim() || sbxChecked)) {
            optDetails.open = true;
        }
        this._syncFormRobotSystemSlotVisibility();
        const curRSys = document.getElementById('surg-inp-robot-system')?.value || '';
        if (curRSys) this._selectRobotSystemChip(curRSys);
        const curRSlot = document.getElementById('surg-inp-robot-slot')?.value || '';
        document.querySelectorAll('#surg-robot-slot-group [data-surg-robot-slot]').forEach(btn => {
            const active = btn.dataset.surgRobotSlot === curRSlot;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        this._updateColumnHint();
    },

    // Form
    openForm(id, date, opts = {}) {
        this._openApprovalAfterSave = false;
        this._addNextAfterSave = false;
        this._pendingDvktConfirmed = false;
        this._pendingGenericDetailConfirmed = false;
        this._pendingDialogDvktId = '';
        this._pendingDialogOutsideReason = '';
        if (typeof SurgeryTutorial !== 'undefined') SurgeryTutorial.close({ silent: true });
        const all = this.getAllSurgeries();
        const s = id ? all.find(x => String(x.id) === String(id)) : null;
        if (s && s.isTestSandboxCase) {
            Toast.show('Ca giả lập [TEST] đã ngừng sử dụng trên lịch mổ chính thức.', 'info');
            return;
        }
        const targetWeekKey = s?.date ? s.date.substring(0, 10) : (date ? String(date).substring(0, 10) : this.getWeekKey());
        if (!canEditSurgery(targetWeekKey)) {
            Toast.show('🔒 Tuần này đã bị khoá. Không thể chỉnh sửa.', 'error');
            return;
        }
        if (typeof UnifiedSurgeryForm !== 'undefined' && UnifiedSurgeryForm) {
            const onSaved = (savedId, result) => {
                const savedDate = result?.surgery?.date || result?.date || '';
                if (savedDate) this._jumpToDate(savedDate);
                if (typeof App !== 'undefined' && App.currentPage === 'surgery') {
                    App.renderCurrentPage();
                } else if (typeof this.render === 'function' && document.getElementById('surgery-page')) {
                    const container = document.getElementById('page-content') || document.getElementById('surgery-page').parentElement;
                    if (container) container.innerHTML = this.render();
                }
            };
            const focusStep = (opts && Number(opts.focusStep)) ? Number(opts.focusStep) : 1;
            if (s) {
                UnifiedSurgeryForm.openEdit(s, focusStep, { onSaved });
            } else {
                const defaultDate = date || this._selectedDayStr || new Date().toISOString().split('T')[0];
                // opts.sandbox is intentionally ignored (FEAT-337: zero [TEST] UI)
                UnifiedSurgeryForm.openNew({ defaultDate, onSaved });
            }
            return;
        }
        Toast.show('Không tải được biểu mẫu lịch mổ thống nhất. Vui lòng tải lại trang.', 'error');
    },

    submitAndAddNext(btnEl) {
        const form = btnEl ? btnEl.closest('form') : document.querySelector('#modal form');
        if (!form) return;
        this._addNextAfterSave = true;
        this._openApprovalAfterSave = false;
        if (typeof form.requestSubmit === 'function') {
            form.requestSubmit();
        } else {
            form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
    },

    _onSandboxModeToggle(checkboxEl) {
        const checked = Boolean(checkboxEl && checkboxEl.checked);
        const box = document.getElementById('surg-sandbox-mode-box');
        if (box) {
            box.style.borderColor = checked ? '#d97706' : 'var(--border-default)';
            box.style.background = checked ? 'rgba(245,158,11,0.09)' : 'var(--bg-secondary)';
        }
        const optDetails = document.getElementById('surg-optional-details');
        if (optDetails && checked) optDetails.open = true;
        const primaryBtn = document.getElementById('surg-submit-primary-btn');
        if (primaryBtn) primaryBtn.innerHTML = checked ? `${this._ico('flask', 15)} Lưu lên Lịch mổ` : 'Thêm ca mổ';
        const openAppBtn = document.getElementById('surg-submit-open-approval-btn');
        if (openAppBtn) {
            openAppBtn.style.display = checked ? '' : 'none';
            if (checked) {
                openAppBtn.style.borderColor = '#0284c7';
                openAppBtn.style.color = '#0369a1';
                openAppBtn.style.background = 'rgba(14,165,233,0.1)';
                openAppBtn.style.fontWeight = '600';
            }
        }
        const nameInput = document.querySelector('#modal input[name="patientName"]');
        if (nameInput) nameInput.placeholder = checked ? '[TEST] NGUYỄN VĂN MINH' : 'VD: NGUYỄN VĂN A';
        const dateInput = document.querySelector('#modal input[name="date"]');
        this._initFirstCaseCheckbox(null, dateInput ? dateInput.value : new Date().toISOString().split('T')[0]);
        this._checkAndShowInlineBanner(0);
    },

    submitAndOpenApproval(btnEl) {
        const form = btnEl ? btnEl.closest('form') : document.querySelector('#modal form');
        if (!form) return;
        this._openApprovalAfterSave = true;
        this._addNextAfterSave = false;
        if (typeof form.requestSubmit === 'function') {
            form.requestSubmit();
        } else {
            form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
    },

    fillSampleSandboxForm() {
        const form = document.querySelector('#modal form');
        if (!form) return;
        const optDetails = document.getElementById('surg-optional-details');
        if (optDetails) optDetails.open = true;
        const sbxCheckbox = document.getElementById('surg-is-sandbox-case');
        if (sbxCheckbox && !sbxCheckbox.checked) {
            sbxCheckbox.checked = true;
            this._onSandboxModeToggle(sbxCheckbox);
        }
        const weekDates = this.getWeekDates();
        const thursdayStr = weekDates[3] ? this.dateStr(weekDates[3]) : new Date().toISOString().split('T')[0];
        const session = (typeof Auth !== 'undefined' && Auth.getSession) ? (Auth.getSession() || {}) : {};
        const simId = (typeof App !== 'undefined' && App.isSuperAdmin && App.isSuperAdmin() && typeof SurgeryApprovalPage !== 'undefined')
            ? Number(SurgeryApprovalPage._simulatedStaffId || 0)
            : 0;
        const mySid = simId > 0 ? simId : Number(session.staffId || 0);
        const myStaffObj = Store.getById('staff', mySid);
        const myRoleLc = String((myStaffObj && myStaffObj.role) || session.role || '').toLowerCase();
        const isTrainee = (typeof SAP_TRAINEE_IDS !== 'undefined' && SAP_TRAINEE_IDS.has(mySid))
            || myRoleLc.includes('học viên') || myRoleLc.includes('nội trú');
        const traineeDefaultAttending = { 45: 4, 46: 5, 16: 6, 44: 6, 43: 7, 47: 9, 48: 10, 53: 2, 54: 6, 55: 9, 56: 10 };
        const attendingDefaultTrainee = { 1: 45, 2: 53, 4: 44, 5: 46, 6: 54, 7: 43, 8: 48, 9: 47, 10: 56, 11: 45, 12: 53 };
        const effMainId = isTrainee ? (traineeDefaultAttending[mySid] || 4) : (mySid > 0 && mySid !== 3 ? mySid : 4);
        const effAssistId = isTrainee ? mySid : (attendingDefaultTrainee[effMainId] || 45);
        const isCol3Surgeon = [10, 11, 12].includes(effMainId);
        const uniqTag = String(Date.now()).slice(-4);

        const samples = isCol3Surgeon ? [
            {
                patientName: `[TEST] Lê Hoàng Khôi ${uniqTag}`,
                birthYear: 1981,
                admissionId: `TEST-${effMainId}-${uniqTag}`,
                surgeryType: 'chuongtrinh',
                approachType: 'mo',
                date: thursdayStr,
                duration: 60,
                mainSurgeon: effMainId,
                assistSurgeon1: effAssistId,
                diagnosis: 'Rò hậu môn thấp đơn giản',
                method: 'Phẫu thuật cắt đường rò hậu môn đơn giản',
                notes: 'Ca giả lập tự kiểm thử đúng phân quyền cá nhân (Cột III - PT-III)'
            }
        ] : [
            {
                patientName: `[TEST] Nguyễn Văn Minh ${uniqTag}`,
                birthYear: 1964,
                admissionId: `TEST-${effMainId}-${uniqTag}`,
                surgeryType: 'chuongtrinh',
                approachType: 'noisoi',
                date: thursdayStr,
                duration: 150,
                mainSurgeon: effMainId,
                assistSurgeon1: effAssistId,
                diagnosis: 'Ung thư đại tràng Sigma cT3N1M0',
                method: 'Phẫu thuật nội soi cắt đại tràng Sigma + nạo vét hạch',
                notes: 'Ca giả lập tự kiểm thử đúng phân quyền cá nhân từ Lịch mổ → Tab Duyệt mổ'
            },
            {
                patientName: `[TEST] Trần Thị Thu Hà ${uniqTag}`,
                birthYear: 1968,
                admissionId: `TEST-${effMainId}-${uniqTag}`,
                surgeryType: 'chuongtrinh',
                approachType: 'mo',
                date: thursdayStr,
                duration: 60,
                mainSurgeon: effMainId,
                assistSurgeon1: effAssistId,
                diagnosis: 'Rò hậu môn thấp đơn giản',
                method: 'Phẫu thuật cắt đường rò hậu môn đơn giản',
                notes: 'Ca giả lập tự kiểm thử đúng phân quyền cá nhân từ Lịch mổ → Tab Duyệt mổ'
            }
        ];
        const sample = samples[this._sampleSandboxIdx % samples.length];
        this._sampleSandboxIdx += 1;

        const setVal = (name, val) => {
            const el = form.querySelector(`[name="${name}"]`);
            if (el) el.value = val ?? '';
        };
        setVal('patientName', sample.patientName);
        setVal('birthYear', sample.birthYear);
        setVal('admissionId', sample.admissionId);
        setVal('surgeryType', sample.surgeryType);
        const typeEl = form.querySelector('[name="surgeryType"]');
        if (typeEl) this._onSurgeryTypeChange(typeEl);
        setVal('approachType', sample.approachType);
        setVal('date', sample.date);
        setVal('duration', sample.duration);
        setVal('mainSurgeon', sample.mainSurgeon);
        setVal('assistSurgeon1', sample.assistSurgeon1);
        setVal('diagnosis', sample.diagnosis);
        setVal('method', sample.method);
        setVal('notes', sample.notes);

        this._initFirstCaseCheckbox(null, sample.date);
        this._syncAllFormWidgetsFromInputs();
        this._checkAndShowInlineBanner(0);
    },

    _initFirstCaseCheckbox(s, dateStr) {
        const group = document.getElementById('first-case-group');
        if (!group) return;

        const sbxEl = document.getElementById('surg-is-sandbox-case');
        const isSandbox = s ? Boolean(s.isTestSandboxCase) : Boolean(sbxEl && sbxEl.checked);
        const all = this.getAllSurgeries();
        const existingFirst = all.find(x => x.date === dateStr && Boolean(x.isTestSandboxCase) === isSandbox && x.isFirstCase && (!s || String(x.id) !== String(s?.id)));

        if (existingFirst) {
            const name = Utils.escapeHtml(existingFirst.patientName || '');
            group.innerHTML = `
                <label class="first-case-label-disabled">
                    <input type="checkbox" disabled checked>
                    <span class="first-case-label span">⭐ Ca đầu tiên trong ngày${isSandbox ? ' [TEST]' : ''}</span>
                </label>
                <div class="first-case-warning">⚠️ Đã có ca đầu tiên${isSandbox ? ' [TEST]' : ''}: <strong>${name}</strong></div>
            `;
        } else {
            group.innerHTML = `
                <label class="first-case-label">
                    <input type="checkbox" id="is-first-case" name="isFirstCase" ${s && s.isFirstCase ? 'checked' : ''}>
                    <span class="first-case-label span">⭐ Ca đầu tiên trong ngày${isSandbox ? ' [TEST]' : ''}</span>
                </label>
            `;
        }

        // Re-check when date changes
        const dateInput = document.querySelector('#modal input[name="date"]');
        if (dateInput) {
            dateInput.onchange = () => {
                this._initFirstCaseCheckbox(s, dateInput.value);
                this._syncDayChips();
            };
        }
    },

    // ── Duplicate Detection & Resolution ──
    _normalizePatientName(str) {
        if (!str) return '';
        return str.trim()
            .replace(/^\[test\]\s*/i, '')
            .replace(/\s+/g, ' ')
            .toLowerCase()
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'd')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
    },

    _getMondayOfWeek(dateStr) {
        if (!dateStr) return '';
        const parts = dateStr.split('T')[0].split('-');
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        const day = d.getDay();
        d.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    _getSundayOfWeek(dateStr) {
        if (!dateStr) return '';
        const parts = dateStr.split('T')[0].split('-');
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        const day = d.getDay();
        d.setDate(d.getDate() + (day === 0 ? 0 : 7 - day));
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    _daysBetweenIso(d1, d2) {
        if (!d1 || !d2) return null;
        const p1 = String(d1).split('T')[0].split('-');
        const p2 = String(d2).split('T')[0].split('-');
        if (p1.length !== 3 || p2.length !== 3) return null;
        const t1 = Date.UTC(parseInt(p1[0], 10), parseInt(p1[1], 10) - 1, parseInt(p1[2], 10));
        const t2 = Date.UTC(parseInt(p2[0], 10), parseInt(p2[1], 10) - 1, parseInt(p2[2], 10));
        if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
        return Math.round(Math.abs((t1 - t2) / 86400000));
    },

    _normalizeAdmissionKey(raw) {
        return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    },

    _findDuplicateSurgeries(candidate, currentId) {
        if (!candidate || !candidate.patientName) return [];
        const candName = this._normalizePatientName(candidate.patientName);
        if (!candName) return [];

        const candAdm = this._normalizeAdmissionKey(candidate.admissionId);
        const candYear = candidate.birthYear ? parseInt(candidate.birthYear, 10) : null;
        const candDate = candidate.date || '';
        const monday = this._getMondayOfWeek(candDate);
        const sunday = this._getSundayOfWeek(candDate);

        const all = this.getAllSurgeries();
        const matches = [];
        const candSandbox = Boolean(candidate.isTestSandboxCase);

        for (const s of all) {
            if (currentId && String(s.id) === String(currentId)) continue;
            if (Boolean(s.isTestSandboxCase) !== candSandbox) continue;
            const existName = this._normalizePatientName(s.patientName);
            const existAdm = this._normalizeAdmissionKey(s.admissionId);
            const existYear = s.birthYear ? parseInt(s.birthYear, 10) : null;
            const existDate = s.date || '';
            const gapDays = this._daysBetweenIso(candDate, existDate);

            // Tier 1A: Số nhập viện trùng nhưng KHÁC họ tên bệnh nhân -> Chặn tuyệt đối
            if (candAdm && existAdm && candAdm === existAdm && existName && candName !== existName) {
                matches.push({
                    level: 0,
                    tier: 1,
                    blockMismatch: true,
                    levelLabel: 'Số nhập viện đang thuộc bệnh nhân khác',
                    severity: 'danger',
                    surgery: s,
                    reason: `Số nhập viện (${s.admissionId || existAdm}) đang gắn với người bệnh ${s.patientName}.`
                });
                continue;
            }

            // Tier 1B: Cùng Số nhập viện & cùng bệnh nhân trong vòng <= 60 ngày
            if (candAdm && existAdm && candAdm === existAdm && (gapDays === null || gapDays <= 60)) {
                const sameDay = existDate === candDate;
                matches.push({
                    level: sameDay ? 1 : 2,
                    tier: 1,
                    levelLabel: sameDay ? 'Trùng số nhập viện cùng ngày' : 'Cùng số nhập viện trong đợt điều trị (≤60 ngày)',
                    severity: sameDay ? 'danger' : 'warning',
                    surgery: s,
                    inSameWeek: existDate >= monday && existDate <= sunday,
                    reason: `Cùng số nhập viện (${s.admissionId || existAdm}) với ca ngày ${Utils.formatDate(existDate)}.`
                });
                continue;
            }

            // Tier 2A: Cùng Họ tên + Năm sinh trong vòng <= 365 ngày (đa đợt điều trị / đóng HMNT / trùng tên)
            if (candName === existName && candYear && existYear && candYear === existYear && (gapDays === null || gapDays <= 365)) {
                const sameDay = existDate === candDate;
                matches.push({
                    level: sameDay ? 3 : 4,
                    tier: 2,
                    levelLabel: sameDay ? 'Trùng họ tên và năm sinh cùng ngày' : 'Trùng họ tên và năm sinh (≤365 ngày)',
                    severity: sameDay ? 'danger' : 'warning',
                    surgery: s,
                    inSameWeek: existDate >= monday && existDate <= sunday,
                    reason: `Bệnh nhân cùng họ tên và năm sinh (${existYear}) đã có ca ngày ${Utils.formatDate(existDate)}.`
                });
                continue;
            }

            // Tier 2B: Trùng họ tên thiếu năm sinh trong cùng ngày mổ
            if (candName === existName && (!candYear || !existYear) && existDate === candDate) {
                matches.push({
                    level: 5,
                    tier: 2,
                    levelLabel: 'Trùng họ tên cùng ngày (chưa đủ năm sinh)',
                    severity: 'info',
                    surgery: s,
                    reason: `Trùng họ tên với ca ngày ${Utils.formatDate(candDate)} (chưa đủ năm sinh đối chiếu).`
                });
                continue;
            }
        }

        matches.sort((a, b) => a.level - b.level);
        return matches;
    },

    _bindRealtimeDuplicateCheck(currentId) {
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;

        const checkFn = () => {
            clearTimeout(form._dupTimer);
            form._dupTimer = setTimeout(() => {
                this._checkAndShowInlineBanner(currentId);
            }, 250);
        };

        const inputs = form.querySelectorAll('input[name="patientName"], input[name="birthYear"], input[name="admissionId"]');
        inputs.forEach(input => input.addEventListener('input', checkFn));
        Utils.bindPatientNameUppercaseInput(form.querySelector('input[name="patientName"]'));

        const dateInput = form.querySelector('input[name="date"]');
        if (dateInput) dateInput.addEventListener('change', checkFn);
    },

    _checkAndShowInlineBanner(currentId) {
        const banner = document.getElementById('surgery-duplicate-banner');
        if (!banner) return;
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (!form) return;

        const formData = new FormData(form);
        const candidate = {
            patientName: formData.get('patientName'),
            birthYear: formData.get('birthYear'),
            admissionId: formData.get('admissionId'),
            date: formData.get('date'),
            isTestSandboxCase: Boolean(formData.get('isTestSandboxCase'))
        };

        const matches = this._findDuplicateSurgeries(candidate, currentId);
        if (!matches || matches.length === 0) {
            banner.style.display = 'none';
            banner.innerHTML = '';
            return;
        }

        const top = matches[0];
        const s = top.surgery;
        const safeName = Utils.escapeHtml(s.patientName);
        const safeDate = Utils.formatDate(s.date);
        const safeDoc = Utils.escapeHtml(Utils.getStaffName(s.mainSurgeon) || 'Chưa phân công');
        const safeDiag = Utils.escapeHtml(s.diagnosis || '—');
        const moreCount = matches.length > 1 ? ` <span style="font-weight:400;color:var(--text-secondary)">(và ${matches.length - 1} ca khác)</span>` : '';

        banner.style.display = 'block';
        banner.innerHTML = `
            <div class="dup-banner-title">
                <span>⚠️ ${top.levelLabel}: <strong>${safeName}</strong>${s.birthYear ? ` (${s.birthYear})` : ''}${moreCount}</span>
            </div>
            <div class="dup-banner-details">
                • <strong>Đã lên lịch:</strong> ${safeDate} — <strong>BS:</strong> ${safeDoc}<br>
                • <strong>Chẩn đoán:</strong> ${safeDiag}
            </div>
            <div class="dup-banner-actions">
                <span class="dup-banner-link" onclick="SurgeryPage.viewDetail(${s.id})">🔍 Xem chi tiết ca đã có</span>
            </div>
        `;
    },

    _showDuplicateConfirmDialog(matches, candidateData, currentId) {
        const modal = document.getElementById('modal');
        if (!modal) return;

        const existingDialog = document.getElementById('surgery-duplicate-dialog');
        if (existingDialog) existingDialog.remove();

        const topMatch = matches[0];
        const s = topMatch.surgery;
        const isNew = !currentId || currentId === 0;
        const targetDate = candidateData.date;

        const dialog = document.createElement('div');
        dialog.id = 'surgery-duplicate-dialog';
        dialog.className = 'surgery-duplicate-dialog';

        const safeCandName = Utils.escapeHtml(candidateData.patientName || '');
        const safeCandAdm = Utils.escapeHtml(candidateData.admissionId || '—');
        const safeCandDate = Utils.formatDate(candidateData.date);
        const safeCandDoc = Utils.escapeHtml(Utils.getStaffName(candidateData.mainSurgeon) || '—');
        const safeCandDiag = Utils.escapeHtml(candidateData.diagnosis || '—');

        const safeExistName = Utils.escapeHtml(s.patientName || '');
        const safeExistAdm = Utils.escapeHtml(s.admissionId || '—');
        const safeExistDate = Utils.formatDate(s.date);
        const safeExistDoc = Utils.escapeHtml(Utils.getStaffName(s.mainSurgeon) || '—');
        const safeExistDiag = Utils.escapeHtml(s.diagnosis || '—');

        dialog.innerHTML = `
            <div class="dup-dialog-header">
                <div class="dup-dialog-title">
                    <span>⚠️ Phát hiện ca mổ trùng thông tin (${topMatch.levelLabel})</span>
                </div>
                <div class="dup-dialog-desc">
                    Hệ thống phát hiện thông tin ca mổ bạn đang nhập trùng với ca đã có trong hệ thống. Vui lòng đối chiếu và chọn phương án xử lý:
                </div>
            </div>

            <table class="duplicate-compare-table">
                <thead>
                    <tr>
                        <th style="width:25%;">Thông tin</th>
                        <th style="width:37.5%;" class="dup-col-exist">Ca đã có trên lịch</th>
                        <th style="width:37.5%;" class="dup-col-new">Ca bạn đang nhập</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td><strong>Họ tên & Tuổi</strong></td>
                        <td class="dup-col-exist"><strong>${safeExistName}</strong> ${s.birthYear ? `(${s.birthYear})` : ''}</td>
                        <td class="dup-col-new"><strong>${safeCandName}</strong> ${candidateData.birthYear ? `(${candidateData.birthYear})` : ''}</td>
                    </tr>
                    <tr>
                        <td><strong>Số nhập viện</strong></td>
                        <td class="dup-col-exist">${safeExistAdm}</td>
                        <td class="dup-col-new">${safeCandAdm}</td>
                    </tr>
                    <tr>
                        <td><strong>Ngày mổ</strong></td>
                        <td class="dup-col-exist"><span class="badge" style="background:#fef3c7;color:#b45309">${safeExistDate}</span></td>
                        <td class="dup-col-new"><span class="badge" style="background:#dbeafe;color:#1e40af">${safeCandDate}</span></td>
                    </tr>
                    <tr>
                        <td><strong>BS mổ chính</strong></td>
                        <td class="dup-col-exist">${safeExistDoc}</td>
                        <td class="dup-col-new">${safeCandDoc}</td>
                    </tr>
                    <tr>
                        <td><strong>Chẩn đoán</strong></td>
                        <td class="dup-col-exist">${safeExistDiag}</td>
                        <td class="dup-col-new">${safeCandDiag}</td>
                    </tr>
                </tbody>
            </table>

            <div class="dup-options-box">
                ${topMatch.blockMismatch ? `
                <div style="padding:10px 12px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;color:#991b1b;font-size:0.86rem;line-height:1.45;">
                    ⛔ <strong>Không thể dùng chung Số nhập viện cho hai người bệnh khác nhau.</strong> Vui lòng bấm quay lại để kiểm tra và nhập đúng Số nhập viện trên hồ sơ bệnh án.
                </div>
                ` : `
                <div style="font-weight:700;font-size:0.88rem;margin-bottom:8px;color:var(--text-primary)">👉 Chọn hướng xử lý (1 chạm):</div>

                ${isNew && topMatch.surgery.date !== targetDate ? `
                <div style="margin-bottom:12px;padding:8px 10px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;">
                    <button type="button" class="btn btn-success" style="width:100%;font-weight:600;" onclick="SurgeryPage._rescheduleSurgery(${s.id}, '${targetDate}')">
                        ${this._ico('refresh', 15)} Dời ca cũ sang ngày ${safeCandDate} (Khuyến nghị nếu đổi lịch)
                    </button>
                    <div style="font-size:0.78rem;color:#166534;margin-top:4px;">
                        Chuyển ngày mổ của ca cũ sang ngày ${safeCandDate}, giữ nguyên hồ sơ và không tạo ca trùng.
                    </div>
                </div>
                ` : ''}

                <div style="margin-bottom:10px;">
                    ${topMatch.tier !== 1 ? `
                    <label class="dup-option-item">
                        <input type="radio" name="dupOverrideType" value="new_episode_same_patient" ${topMatch.surgery.date !== targetDate ? 'checked' : ''}>
                        <div>
                            <div class="dup-option-title">🔄 Cùng người bệnh — Đợt điều trị mới (đóng HMNT / tái nhập viện / mổ thì 2 khác đợt)</div>
                            <div class="dup-option-sub">Tạo hồ sơ đợt mổ mới độc lập và liên kết lịch sử đợt trước, không ghi đè ca cũ.</div>
                        </div>
                    </label>
                    ` : ''}
                    <label class="dup-option-item">
                        <input type="radio" name="dupOverrideType" value="same_admission_multistage" ${(topMatch.tier === 1 || topMatch.surgery.date === targetDate) ? 'checked' : ''}>
                        <div>
                            <div class="dup-option-title">⚡ Cùng đợt nằm viện — Mổ nhiều thì / mổ lại</div>
                            <div class="dup-option-sub">Dùng chung mã đợt điều trị hiện tại và gắn nhãn ⚡ Mổ nhiều thì trên lịch mổ.</div>
                        </div>
                    </label>
                    ${topMatch.tier !== 1 ? `
                    <label class="dup-option-item">
                        <input type="radio" name="dupOverrideType" value="different_patient_same_name">
                        <div>
                            <div class="dup-option-title">👥 Hai người bệnh khác nhau — Trùng họ tên & năm sinh</div>
                            <div class="dup-option-sub">Tạo mã đợt độc lập hoàn toàn và gắn nhãn 👥 Trùng tên để phân biệt.</div>
                        </div>
                    </label>
                    ` : ''}
                </div>
                `}
            </div>

            <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:auto;">
                <button type="button" class="btn btn-secondary" onclick="SurgeryPage._closeDuplicateConfirmDialog()">
                    ${this._ico('x', 15)} Quay lại chỉnh sửa
                </button>
                ${topMatch.blockMismatch ? '' : `
                <button type="button" class="btn btn-primary" onclick="SurgeryPage._confirmDuplicateOverride(${currentId || 0}, ${s.id})">
                    ${isNew ? `${this._ico('plus', 15)} Xác nhận & Tạo ca này` : `${this._ico('save', 15)} Xác nhận & Lưu ca này`}
                </button>
                `}
            </div>
        `;

        modal.appendChild(dialog);
    },

    _closeDuplicateConfirmDialog() {
        const dialog = document.getElementById('surgery-duplicate-dialog');
        if (dialog) dialog.remove();
    },

    async _rescheduleSurgery(existingSurgeryId, targetDate) {
        const all = this.getAllSurgeries();
        const idx = all.findIndex(x => String(x.id) === String(existingSurgeryId));
        if (idx === -1) {
            Toast.show('Không tìm thấy ca mổ cũ để dời.', 'error');
            return;
        }

        const existing = all[idx];
        const sourceMonday = this._getMondayOfWeek(existing.date);
        const targetMonday = this._getMondayOfWeek(targetDate);

        if (!canEditSurgery(sourceMonday)) {
            Toast.show('🔒 Tuần nguồn của ca mổ cũ đã bị khoá. Không thể dời ca.', 'error');
            return;
        }
        if (!canEditSurgery(targetMonday)) {
            Toast.show('🔒 Tuần đích đã bị khoá. Không thể dời ca tới tuần này.', 'error');
            return;
        }

        const session = Auth.getSession();
        const actorMeta = session ? {
            username: session.username,
            name: session.name || session.username,
            at: new Date().toISOString()
        } : { username: 'unknown', name: 'Không xác định', at: new Date().toISOString() };

        // Read user inputs from the open form to merge updated fields if entered
        const form = document.querySelector('form[data-autosave-key="surgery-new"], form[data-autosave-key="surgery-0"]');
        let formObj = {};
        if (form) {
            const f = new FormData(form);
            formObj = {
                patientName: f.get('patientName') ? Utils.normalizePatientName(f.get('patientName')) : null,
                birthYear: f.get('birthYear') ? parseInt(f.get('birthYear'), 10) : null,
                admissionId: f.get('admissionId') ? f.get('admissionId').trim() : null,
                duration: f.get('duration') ? parseInt(f.get('duration'), 10) : null,
                mainSurgeon: f.get('mainSurgeon') ? parseInt(f.get('mainSurgeon'), 10) : null,
                assistSurgeon1: f.get('assistSurgeon1') ? parseInt(f.get('assistSurgeon1'), 10) : null,
                diagnosis: f.get('diagnosis') ? f.get('diagnosis').trim() : null,
                method: f.get('method') ? f.get('method').trim() : null,
                notes: f.get('notes') ? f.get('notes').trim() : null,
                isFirstCase: !!f.get('isFirstCase')
            };
        }

        // Check if target date already has another first case
        const targetHasFirst = all.some(x => x.date === targetDate && x.isFirstCase && String(x.id) !== String(existing.id));
        let finalIsFirstCase = formObj.isFirstCase !== undefined ? formObj.isFirstCase : existing.isFirstCase;
        if (targetHasFirst) {
            finalIsFirstCase = false;
        }

        const oldDate = existing.date;
        const isRobotResched = (existing.approachType === 'robot' || existing.surgeryType === 'robot') && oldDate && targetDate && oldDate !== targetDate;
        const patchPayload = {
            ...(formObj.patientName ? { patientName: formObj.patientName } : {}),
            ...(formObj.birthYear ? { birthYear: formObj.birthYear } : {}),
            ...(formObj.admissionId ? { admissionId: formObj.admissionId } : {}),
            ...(formObj.duration ? { duration: formObj.duration } : {}),
            ...(formObj.mainSurgeon ? { mainSurgeon: formObj.mainSurgeon } : {}),
            ...(formObj.assistSurgeon1 ? { assistSurgeon1: formObj.assistSurgeon1 } : {}),
            ...(isRobotResched ? { assistSurgeon1: null, assistSurgeon2: null, assistSurgeon3: null, assistSurgeon4: null } : {}),
            ...(formObj.diagnosis ? { diagnosis: formObj.diagnosis } : {}),
            ...(formObj.method ? { method: formObj.method } : {}),
            ...(formObj.notes ? { notes: formObj.notes } : {}),
            date: targetDate,
            isFirstCase: finalIsFirstCase,
            updatedBy: actorMeta,
            rescheduledFrom: {
                fromDate: oldDate,
                toDate: targetDate,
                at: new Date().toISOString(),
                by: actorMeta.username
            },
            ...(existing.caseRevision != null ? {
                caseRevision: existing.caseRevision,
                expectedCaseRevision: existing.caseRevision
            } : {}),
            ...(existing.robotSyncMeta && typeof existing.robotSyncMeta === 'object' ? {
                robotSyncMeta: existing.robotSyncMeta
            } : {})
        };

        try {
            let syncRes = null;
            const canUseAtomic = typeof Store !== 'undefined'
                && typeof Store.saveSurgeryAtomic === 'function'
                && (typeof navigator === 'undefined' || navigator.onLine !== false)
                && !(Store._dirtyCollections && Store._dirtyCollections.has('surgeries'));
            if (canUseAtomic) {
                syncRes = await Store.saveSurgeryAtomic(existing.id, patchPayload);
                if (!syncRes.ok && !syncRes.transient) {
                    return;
                }
            }
            if (!syncRes || syncRes.transient) {
                all[idx] = {
                    ...existing,
                    ...patchPayload
                };
                syncRes = await this.saveSurgeries(all);
                const syncErrors = Array.isArray(syncRes?.errors) ? syncRes.errors : [];
                const permReject = syncErrors.some(x => {
                    const st = x?.error?.status;
                    const msg = x?.error?.message;
                    return (typeof st === 'number' && st >= 400 && st < 500)
                        || ['Unauthorized', 'StaleClient', 'AbortedByAuthEpoch'].includes(msg);
                });
                if (permReject) return;
            }
            try { Modal.clearDraft('surgery-new'); } catch (_) {}
            try { Modal.clearDraft('surgery-0'); } catch (_) {}
            this._closeDuplicateConfirmDialog();
            try { Modal.close(); } catch (_) {}
            if (targetDate) this._selectedDayStr = targetDate;
            App.renderCurrentPage();

            if (targetHasFirst && (formObj.isFirstCase || existing.isFirstCase)) {
                Toast.show(`Đã dời ca sang ngày ${Utils.formatDate(targetDate)}. Lưu ý: Ngày đích đã có ca đầu tiên nên ca dời không gắn ca đầu ngày.`, 'info');
            } else {
                Toast.show(`Đã dời ca mổ sang ngày ${Utils.formatDate(targetDate)} thành công.`, 'success');
            }
        } catch (err) {
            console.error('[SurgeryPage] _rescheduleSurgery error:', err);
            Toast.error('Không thể dời ca mổ: ' + (err.message || 'Lỗi không xác định'));
        }
    },

    _confirmDuplicateOverride(currentId, matchedWithId) {
        const dialog = document.getElementById('surgery-duplicate-dialog');
        const selectedType = dialog
            ? dialog.querySelector('input[name="dupOverrideType"]:checked')?.value
            : 'new_episode_same_patient';

        const resolution = selectedType || 'new_episode_same_patient';
        const defaultChipMap = {
            new_episode_same_patient: 'stoma_closure_reversal',
            same_admission_multistage: 'planned_two_stage',
            different_patient_same_name: 'same_name_different_person'
        };

        this._pendingOverride = {
            resolution,
            type: resolution,
            matchedWithId,
            reasonChip: defaultChipMap[resolution] || 'planned_two_stage'
        };

        this._pendingDvktConfirmed = true;
        this._pendingGenericDetailConfirmed = true;
        this._closeDuplicateConfirmDialog();

        // Submit form again with override enabled
        const form = document.querySelector('#modal form[data-autosave-key^="surgery-"]');
        if (form) {
            const submitEvent = new Event('submit', { cancelable: true });
            form.dispatchEvent(submitEvent);
        }
    },

    _renderPatientWeeklyBadge(s, weekSurgeries) {
        if (!s || !s.duplicateOverride) return '';
        const ovType = s.duplicateOverride.resolution || s.duplicateOverride.type;
        if (ovType === 'different_patient_same_name') {
            return `<span class="badge-different-patient" title="Bệnh nhân trùng họ tên với ca khác trên lịch">👥 Trùng tên</span>`;
        }
        if (ovType === 'new_episode_same_patient') {
            return `<span class="badge-duplicate-patient" title="Cùng người bệnh — Đợt điều trị mới (đóng HMNT / tái nhập viện)">🔄 Đợt mới</span>`;
        }
        if (ovType === 'same_admission_multistage' || ovType === 'same_patient_multicase') {
            if (!Array.isArray(weekSurgeries)) return `<span class="badge-duplicate-patient" title="Bệnh nhân mổ nhiều thì trong đợt nằm viện">⚡ Mổ nhiều thì</span>`;
            const candName = this._normalizePatientName(s.patientName);
            const candAdm = this._normalizeAdmissionKey(s.admissionId);
            const candYear = s.birthYear ? parseInt(s.birthYear, 10) : null;

            const count = weekSurgeries.filter(x => {
                const existAdm = this._normalizeAdmissionKey(x.admissionId);
                if (candAdm && existAdm && candAdm === existAdm) return true;
                const existName = this._normalizePatientName(x.patientName);
                const existYear = x.birthYear ? parseInt(x.birthYear, 10) : null;
                return candName === existName && candYear && existYear && candYear === existYear;
            }).length;

            if (count >= 2) {
                return `<span class="badge-duplicate-patient" title="Bệnh nhân có ${count} ca mổ trong tuần này">⚡ ${count} ca/tuần</span>`;
            }
            return `<span class="badge-duplicate-patient" title="Bệnh nhân mổ nhiều thì trong đợt nằm viện">⚡ Mổ nhiều thì</span>`;
        }

        return '';
    },

    async save(e, id) {
        e.preventDefault();
        const openApprovalAfter = Boolean(this._openApprovalAfterSave);
        const addNextAfter = Boolean(this._addNextAfterSave && !id);
        this._openApprovalAfterSave = false;
        this._addNextAfterSave = false;
        const form = e.target;
        const submitBtn = form?.querySelector('button[type="submit"]');
        const origBtnHtml = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<span class="fc-spinner" style="display:inline-block;width:14px;height:14px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;animation:spin 0.6s linear infinite;margin-right:6px;vertical-align:middle;"></span> Đang lưu...';
        }

        const restoreBtn = () => {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = origBtnHtml;
            }
        };

        try {
            const f = new FormData(form);
            const surgeryDate = f.get('date') || new Date().toISOString().split('T')[0];
            const targetWeekKey = surgeryDate ? surgeryDate.substring(0, 10) : this.getWeekKey();
            if (!canEditSurgery(targetWeekKey)) {
                Toast.show('🔒 Tuần này đã bị khoá. Không thể chỉnh sửa.', 'error');
                restoreBtn();
                return;
            }

            const all = this.getAllSurgeries();
            const existingRec = id ? all.find(x => String(x.id) === String(id)) : null;
            const isLinkedRobot = Boolean(existingRec && existingRec.robotCaseId);

            // approachType: respect linked Robot vs Laparoscopic approach
            const linkedApproach = isLinkedRobot
                ? ((existingRec.robotSyncMeta && existingRec.robotSyncMeta.scheduledApproach) || existingRec.approachType || 'robot')
                : '';
            const surgeryType = linkedApproach === 'robot' ? 'robot' : f.get('surgeryType');
            const approachType = linkedApproach || (surgeryType === 'robot' ? 'robot' : f.get('approachType'));
            if (!approachType) {
                Toast.warning('Vui lòng chọn đường mổ: Mổ mở / Nội soi / Robot');
                restoreBtn();
                return;
            }
            let robotSystemVal = '';
            let robotCaseSlotVal = '';
            if (approachType === 'robot') {
                robotSystemVal = this._normalizeRobotSystemCode(f.get('robotSystem') || '');
                robotCaseSlotVal = String(f.get('robotCaseSlot') || '').trim();
                if (!['Ca 1', 'Ca 2', 'Ca 3'].includes(robotCaseSlotVal)) {
                    robotCaseSlotVal = '';
                }
                if (!id && !robotSystemVal) {
                    Toast.warning('Vui lòng chọn Hệ thống Robot (Hinotori hoặc Da Vinci).');
                    restoreBtn();
                    return;
                }
                const dq = this._getDavinciSummaryFromCache();
                if (robotSystemVal === 'D' && !this._isDavinciAvailableForDate(dq, existingRec, surgeryDate)) {
                    Toast.error('Hệ thống Da Vinci đã hết dụng cụ hoặc đã tạm ngưng hoạt động. Vui lòng chọn hệ thống Hinotori.');
                    restoreBtn();
                    return;
                }
                const { hardMsg } = this._evaluateRobotLiveAlerts();
                if (hardMsg) {
                    this._updateRobotLiveAlerts();
                    Toast.error('Không thể lưu: hệ thống Robot hoặc khung giờ Ca mổ đã kín chỗ.');
                    restoreBtn();
                    return;
                }
            }

            const rawMethod = String(f.get('method') || '').trim();
            const diagText = String(f.get('diagnosis') || '').trim();
            const hasCatalog = Array.isArray(this._procedureCatalogCache?.procedures) && this._procedureCatalogCache.procedures.length > 0;
            const stdDvktPayload = (approachType === 'mo' || approachType === 'noisoi')
                ? this.readStandardDvktPayload(approachType, rawMethod, diagText)
                : { dvktEntryId: '', dvktCode: '', dvktOfficialName: '', procedureClass: '', dvktOutsideReason: '' };
            const needDvktCheck = !this._pendingDvktConfirmed
                && (approachType === 'mo' || approachType === 'noisoi')
                && Boolean(rawMethod)
                && hasCatalog
                && !stdDvktPayload.dvktEntryId;
            this._pendingDvktConfirmed = false;
            if (needDvktCheck) {
                if (openApprovalAfter) this._openApprovalAfterSave = true;
                if (addNextAfter) this._addNextAfterSave = true;
                restoreBtn();
                this._showDvktConfirmDialog(rawMethod, approachType, id);
                return;
            }
            const quickDetailsForPicked = (stdDvktPayload.dvktEntryId && stdDvktPayload.dvktEntryId !== 'OUTSIDE_CATALOG')
                ? this.getGenericDvktQuickDetails(stdDvktPayload.dvktEntryId)
                : [];
            const needGenericDetailPrompt = !this._pendingGenericDetailConfirmed
                && (approachType === 'mo' || approachType === 'noisoi')
                && hasCatalog
                && Boolean(stdDvktPayload.dvktEntryId)
                && stdDvktPayload.dvktEntryId !== 'OUTSIDE_CATALOG'
                && quickDetailsForPicked.length > 0
                && Boolean(rawMethod)
                && Boolean(stdDvktPayload.dvktOfficialName)
                && this._normSearch(rawMethod) === this._normSearch(stdDvktPayload.dvktOfficialName);
            this._pendingGenericDetailConfirmed = false;
            if (needGenericDetailPrompt) {
                if (openApprovalAfter) this._openApprovalAfterSave = true;
                if (addNextAfter) this._addNextAfterSave = true;
                restoreBtn();
                this._showGenericDetailConfirmDialog(stdDvktPayload, quickDetailsForPicked, rawMethod);
                return;
            }
            const robotDvktPayload = (approachType === 'robot')
                ? this.readRobotDvktPayload('surg-rbt-dvkt-select', rawMethod, diagText)
                : { dvktEntryId: '', dvktCode: '', dvktOfficialName: '', procedureClass: '' };

            // Item 7: Audit trail — who created/updated this record
            const session = Auth.getSession();
            const actorMeta = session ? {
                username: session.username,
                name: session.name || session.username,
                at: new Date().toISOString()
            } : { username: 'unknown', name: 'Không xác định', at: new Date().toISOString() };

            const rawDuration = f.get('duration');
            const durationVal = rawDuration ? (parseInt(rawDuration, 10) || null) : null;
            const isSandboxCase = existingRec
                ? Boolean(existingRec.isTestSandboxCase)
                : Boolean(f.get('isTestSandboxCase') && this.canUseSandboxSchedule());

            const rawProperName = Utils.normalizePatientName(f.get('patientName'));
            const normalizedPatientName = isSandboxCase
                ? (/\[test\]/i.test(rawProperName) ? rawProperName : `[TEST] ${rawProperName}`)
                : rawProperName.replace(/^\[test\]\s*/i, '');

            const canEditRA = (typeof Auth !== 'undefined' && Auth.canEditRobotAssistants());
            const mainSurgVal = f.get('mainSurgeon') ? parseInt(f.get('mainSurgeon'), 10) : null;
            let assist1Val = f.get('assistSurgeon1') ? parseInt(f.get('assistSurgeon1'), 10) : null;
            let assist2Val = null;
            let assist3Val = null;
            let assist4Val = null;
            if (approachType === 'robot') {
                if (canEditRA) {
                    assist2Val = f.get('assistSurgeon2') ? parseInt(f.get('assistSurgeon2'), 10) : null;
                    assist3Val = f.get('assistSurgeon3') ? parseInt(f.get('assistSurgeon3'), 10) : null;
                    assist4Val = f.get('assistSurgeon4') ? parseInt(f.get('assistSurgeon4'), 10) : null;
                } else {
                    assist1Val = existingRec?.assistSurgeon1 ? parseInt(existingRec.assistSurgeon1, 10) : null;
                    assist2Val = existingRec?.assistSurgeon2 ? parseInt(existingRec.assistSurgeon2, 10) : null;
                    assist3Val = existingRec?.assistSurgeon3 ? parseInt(existingRec.assistSurgeon3, 10) : null;
                    assist4Val = existingRec?.assistSurgeon4 ? parseInt(existingRec.assistSurgeon4, 10) : null;
                }
                if (existingRec && existingRec.date && surgeryDate && existingRec.date !== surgeryDate) {
                    assist1Val = null;
                    assist2Val = null;
                    assist3Val = null;
                    assist4Val = null;
                } else if (canEditRA && [assist1Val, assist2Val, assist3Val, assist4Val].some(Boolean)) {
                    const chosenAssists = [assist1Val, assist2Val, assist3Val, assist4Val].filter(Boolean);
                    if (new Set(chosenAssists).size !== chosenAssists.length || (mainSurgVal && chosenAssists.includes(mainSurgVal))) {
                        Toast.error('PTV chính và các BS phụ 1–4 trong cùng ca mổ không được trùng nhau.');
                        restoreBtn();
                        return;
                    }
                    const dutyConflicts = (typeof SchedulePage !== 'undefined' && SchedulePage._getDutyConflictsForDate)
                        ? SchedulePage._getDutyConflictsForDate(surgeryDate)
                        : { trucKhoa: new Set(), trucBV: new Set() };
                    const hitTK = chosenAssists.find(aid => dutyConflicts.trucKhoa.has(aid));
                    if (hitTK) {
                        Toast.error(`${Utils.getStaffName(hitTK)} đang có lịch Trực khoa ngày ${Utils.formatDate(surgeryDate)} — không thể xếp Phụ mổ Robot.`);
                        restoreBtn();
                        return;
                    }
                }
            }
            const trucBvSaveWarns = (approachType === 'robot')
                ? this._getRobotAssistTrucBvWarnings(
                    surgeryDate,
                    robotCaseSlotVal || (!!f.get('isFirstCase') ? 'Ca 1' : ''),
                    [assist1Val, assist2Val, assist3Val, assist4Val]
                )
                : [];

            const candidateData = {
                patientName: normalizedPatientName,
                birthYear: f.get('birthYear') ? parseInt(f.get('birthYear'), 10) : '',
                admissionId: f.get('admissionId') ? f.get('admissionId').trim() : '',
                surgeryType: surgeryType,
                approachType: approachType,
                robotSystem: robotSystemVal,
                robotCaseSlot: robotCaseSlotVal,
                date: surgeryDate,
                duration: durationVal,
                mainSurgeon: mainSurgVal,
                assistSurgeon1: assist1Val,
                ...(approachType === 'robot' ? { assistSurgeon2: assist2Val, assistSurgeon3: assist3Val, assistSurgeon4: assist4Val } : {}),
                diagnosis: f.get('diagnosis') || '',
                method: f.get('method') || '',
                ...(approachType === 'robot'
                    ? robotDvktPayload
                    : ((approachType === 'mo' || approachType === 'noisoi')
                        ? stdDvktPayload
                        : { dvktEntryId: '', dvktCode: '', dvktOfficialName: '', procedureClass: '', dvktOutsideReason: '' })),
                notes: f.get('notes') || '',
                isFirstCase: robotCaseSlotVal ? (robotCaseSlotVal === 'Ca 1') : !!f.get('isFirstCase'),
                ...(isSandboxCase ? { isTestSandboxCase: true } : {})
            };

            // Check for duplicates if not already overridden in this submit cycle
            if (!this._pendingOverride) {
                if (openApprovalAfter) this._openApprovalAfterSave = true;
                if (addNextAfter) this._addNextAfterSave = true;
                const matches = this._findDuplicateSurgeries(candidateData, id);
                if (matches && matches.length > 0) {
                    restoreBtn();
                    this._showDuplicateConfirmDialog(matches, candidateData, id);
                    return;
                }
                this._openApprovalAfterSave = false;
                this._addNextAfterSave = false;
            }

            const data = {
                ...candidateData
            };

            if (this._pendingOverride) {
                data.duplicateOverride = this._pendingOverride;
                this._pendingOverride = null;
            }

            let savedId = id;
            const atomicPayload = {
                ...data,
                ...(id ? {
                    updatedBy: actorMeta,
                    ...(existingRec && existingRec.caseRevision != null ? {
                        caseRevision: existingRec.caseRevision,
                        expectedCaseRevision: existingRec.caseRevision
                    } : {}),
                    ...(existingRec && existingRec.robotSyncMeta && typeof existingRec.robotSyncMeta === 'object' ? {
                        robotSyncMeta: existingRec.robotSyncMeta
                    } : {})
                } : {
                    createdBy: actorMeta
                })
            };

            let syncRes = null;
            let usedAtomic = false;
            const canUseAtomic = typeof Store !== 'undefined'
                && typeof Store.saveSurgeryAtomic === 'function'
                && (typeof navigator === 'undefined' || navigator.onLine !== false)
                && !(Store._dirtyCollections && Store._dirtyCollections.has('surgeries'));

            if (canUseAtomic) {
                syncRes = await Store.saveSurgeryAtomic(id || null, atomicPayload);
                if (!syncRes?.transient) {
                    usedAtomic = true;
                    if (syncRes?.ok && syncRes.result?.surgery?.id != null) {
                        savedId = syncRes.result.surgery.id;
                    }
                }
            }

            if (!usedAtomic) {
                if (id) {
                    const idx = all.findIndex(x => String(x.id) === String(id));
                    if (idx !== -1) {
                        all[idx] = {
                            ...all[idx],
                            ...data,
                            updatedBy: actorMeta   // audit trail: who last edited
                        };
                    } else {
                        data.id = id;
                        data.createdBy = actorMeta;
                        all.push(data);
                    }
                } else {
                    data.id = Date.now();
                    savedId = data.id;
                    data.createdBy = actorMeta;    // audit trail: who created
                    all.push(data);
                }
                syncRes = await this.saveSurgeries(all);
                if (typeof RobotSchedulePage !== 'undefined' && isLinkedRobot) {
                    RobotSchedulePage._bootstrap = null;
                }
            } else if (typeof RobotSchedulePage !== 'undefined' && isLinkedRobot && syncRes?.ok && !syncRes.result?.case) {
                // Non-synced fields updated on linked Robot case: keep cached bootstrap intact
            }

            if (approachType === 'robot' && robotSystemVal === 'D' && !(syncRes?.ok && syncRes.result?.davinciSummary)) {
                this._procedureCatalogCache = null;
                this._procedureCatalogIndex = null;
            }

            const syncErrors = Array.isArray(syncRes?.errors) ? syncRes.errors : [];
            const dupErrEntry = syncErrors.find(x =>
                x?.error?.status === 409 && [
                    'POTENTIAL_DUPLICATE_CONFIRM_REQUIRED',
                    'DUPLICATE_ACTIVE_ADMISSION_CASE',
                    'ADMISSION_ID_PATIENT_MISMATCH'
                ].includes(x?.error?.errorCode || x?.error?.code)
            );
            if (dupErrEntry) {
                if (openApprovalAfter) this._openApprovalAfterSave = true;
                if (addNextAfter) this._addNextAfterSave = true;
                restoreBtn();
                const srvErr = dupErrEntry.error;
                const errCode = srvErr.errorCode || srvErr.code;
                const matchedCase = srvErr.detail?.details?.matchedCase || srvErr.detail?.matchedCase;
                if (matchedCase) {
                    this._showDuplicateConfirmDialog([{
                        level: errCode === 'ADMISSION_ID_PATIENT_MISMATCH' ? 0 : 1,
                        tier: errCode === 'POTENTIAL_DUPLICATE_CONFIRM_REQUIRED' ? 2 : 1,
                        blockMismatch: errCode === 'ADMISSION_ID_PATIENT_MISMATCH',
                        levelLabel: errCode === 'ADMISSION_ID_PATIENT_MISMATCH'
                            ? 'Số nhập viện đang thuộc bệnh nhân khác'
                            : (errCode === 'DUPLICATE_ACTIVE_ADMISSION_CASE' ? 'Cùng số nhập viện đang hoạt động' : 'Trùng họ tên và năm sinh (≤365 ngày)'),
                        surgery: matchedCase
                    }], candidateData, id);
                } else {
                    Toast.warning(srvErr.message || 'Phát hiện hồ sơ trùng trên máy chủ.');
                }
                return;
            }

            const hasPermanentReject = syncErrors.some(x => {
                const st = x?.error?.status;
                const msg = x?.error?.message;
                return (typeof st === 'number' && st >= 400 && st < 500)
                    || ['Unauthorized', 'StaleClient', 'AbortedByAuthEpoch'].includes(msg);
            });
            if (hasPermanentReject) {
                // Server rejected the mutation and Store rolled back _data.surgeries:
                // keep the modal + user's form inputs open and restore submit button.
                restoreBtn();
                return;
            }

            const hasTransientError = syncErrors.length > 0 || syncRes?.ok === false;

            // Clear auto-save draft only after save settled (confirmed 200 or queued offline)
            const formKey = form?.getAttribute('data-autosave-key') || `surgery-${id || 'new'}`;
            try { Modal.clearDraft(formKey); } catch (_) {}
            if (!addNextAfter) {
                try { Modal.close(); } catch (_) {}
            }

            if (isSandboxCase) {
                this._showSandboxOnSchedule = true;
            }

            // Switch selected week & day focus to the surgery's date so the user immediately sees the updated case
            if (surgeryDate) {
                const parts = surgeryDate.split('T')[0].split('-');
                if (parts.length === 3) {
                    const target = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
                    if (!isNaN(target.getTime())) {
                        const day = target.getDay();
                        this.currentWeekStart = new Date(target);
                        this.currentWeekStart.setDate(target.getDate() - (day === 0 ? 6 : day - 1));
                        this.currentWeekStart.setHours(0, 0, 0, 0);
                    }
                }
                this._selectedDayStr = surgeryDate;
            }

            if (hasTransientError) {
                App.renderCurrentPage();
                if (addNextAfter) {
                    this.openForm(null, surgeryDate, { sandbox: isSandboxCase });
                }
                Toast.warning('⚠️ Chưa kết nối được máy chủ — ca mổ tạm lưu trên máy, sẽ tự đồng bộ khi có mạng.');
                return;
            }

            if (openApprovalAfter && typeof SurgeryApprovalPage !== 'undefined') {
                App.navigate('surgery-approval');
                App.renderCurrentPage();
                SurgeryApprovalPage.openCaseModal(savedId, { source: 'schedule' });
                Toast.success(id ? 'Đã cập nhật & mở hồ sơ trên Tab Duyệt mổ' : '🧪 Đã lưu ca giả lập & chuyển sang Tab Duyệt mổ');
            } else if (addNextAfter) {
                App.renderCurrentPage();
                Toast.success(isSandboxCase
                    ? '🧪 Đã lưu ca giả lập — tiếp tục nhập ca tiếp theo'
                    : '✅ Đã lưu ca mổ — tiếp tục nhập ca mới');
                this.openForm(null, surgeryDate, { sandbox: isSandboxCase });
                if (window.innerWidth > 768) {
                    setTimeout(() => {
                        document.querySelector('#modal input[name="patientName"]')?.focus();
                    }, 90);
                }
            } else {
                App.renderCurrentPage();
                if (isSandboxCase) {
                    Toast.success(id
                        ? '🧪 Đã cập nhật ca giả lập [TEST] trên Lịch mổ'
                        : '🧪 Đã thêm ca giả lập [TEST] lên Lịch mổ — Bấm nhãn 📝 Chưa trình trên thẻ ca hoặc mở Tab Duyệt mổ để thực hành!');
                } else {
                    Toast.success(id ? 'Đã cập nhật ca mổ' : 'Đã thêm ca mổ');
                }
            }
            const srvDutyWarns = Array.isArray(syncRes?.result?.dutyWarnings) ? syncRes.result.dutyWarnings : [];
            const effectiveBvWarns = srvDutyWarns.length ? srvDutyWarns : trucBvSaveWarns;
            if (effectiveBvWarns.length) {
                const slotLbl = robotCaseSlotVal || 'Ca 2/3';
                Toast.warning(`⚠️ Đã lưu ca Robot (${slotLbl}) kèm lưu ý trùng lịch Trực BV ngày ${Utils.formatDate(surgeryDate)}.`, 'Trực BV');
            }
            if (approachType === 'robot' && rawMethod && (!robotDvktPayload.dvktEntryId || robotDvktPayload.dvktEntryId === 'OUTSIDE_CATALOG')) {
                Toast.warning('⚠️ Kỹ thuật Robot ngoài 8 mã Hinotori BVBD — vẫn lưu bình thường để BCN rà soát ở Duyệt mổ.', 'Mã DVKT Robot');
            }
        } catch (err) {
            console.error('[SurgeryPage] save error:', err);
            Toast.error('Không thể lưu ca mổ: ' + (err.message || 'Lỗi không xác định'));
            restoreBtn();
        }
    },

    async _callAtomicTrashEndpoint(path, method = 'POST') {
        const token = Auth.getToken();
        const idem = (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? `trash_${crypto.randomUUID()}`
            : `trash_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        const resp = await fetch(path, {
            method,
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
                'X-Client-Build': String(CLIENT_BUILD),
                'Idempotency-Key': idem
            },
            body: method === 'DELETE' ? JSON.stringify({}) : JSON.stringify({})
        });
        let payload = {};
        try { payload = await resp.json(); } catch (_) {}
        if (!resp.ok) {
            throw new Error(payload.error || `Lỗi máy chủ (HTTP ${resp.status})`);
        }
        if (payload.version) Store._serverVersion = payload.version;
        if (payload.revisions && typeof payload.revisions === 'object') {
            Store._serverRevisions = Object.assign(Store._serverRevisions || {}, payload.revisions);
        }
        Store._lastEtag = null;
        return payload;
    },

    async deleteSurgery(id) {
        const all = this.getAllSurgeries();
        const s = all.find(x => String(x.id) === String(id));
        if (!s) return;
        if (s.robotCaseId) {
            if (typeof Modal !== 'undefined' && document.querySelector('.modal-overlay.active')) Modal.close();
            Toast.info(`Ca mổ liên kết Điều phối Robot (${s.robotCaseId}) — vui lòng thực hiện Hoãn mổ / Xuất viện chờ / Xóa tại Tab Điều phối Robot.`);
            if (typeof RobotSchedulePage !== 'undefined') {
                RobotSchedulePage.openFromWeeklySchedule(s.robotCaseId);
            }
            return;
        }
        const targetWeekKey = s.date ? s.date.substring(0, 10) : this.getWeekKey();
        if (!canEditSurgery(targetWeekKey)) { Toast.show('🔒 Tuần này đã bị khoá. Không thể chỉnh sửa.', 'error'); return; }

        const confirmed = await Confirm.show({
            title: 'Hủy / Xóa ca mổ',
            message: `Bạn có chắc chắn muốn hủy ca mổ của BN <strong>${Utils.normalizePatientName(s.patientName)}</strong>?<br>Ca mổ sẽ được chuyển vào <strong>Thùng rác</strong> và tự động xóa vĩnh viễn sau 7 ngày (có thể hoàn tác khôi phục).`,
            icon: '🗑️',
            type: 'danger',
            confirmText: 'Chuyển vào thùng rác',
            cancelText: 'Giữ lại'
        });
        if (!confirmed) return;

        try {
            const res = await this._callAtomicTrashEndpoint(`/api/surgeries/${encodeURIComponent(id)}/trash`, 'POST');
            const nextSurgeries = all.filter(x => String(x.id) !== String(id));
            const nextTrash = (Store._data.surgeriesTrash || []).filter(x => String(x.id) !== String(id));
            if (res.trashed) nextTrash.push(res.trashed);
            Store._data.surgeries = nextSurgeries;
            Store._data.surgeriesTrash = nextTrash;
            if (Store._serverSyncedData) {
                Store._serverSyncedData.surgeries = Store._clone(nextSurgeries);
                Store._serverSyncedData.surgeriesTrash = Store._clone(nextTrash);
            }
            Store._saveLocal();

            if (typeof Modal !== 'undefined' && document.querySelector('.modal-overlay')) Modal.close();
            App.renderCurrentPage();
            Toast.success(`Đã chuyển ca mổ của BN <strong>${Utils.normalizePatientName(s.patientName)}</strong> vào Thùng rác <button class="btn btn-sm btn-secondary" style="margin-left:8px;padding:2px 8px;font-size:0.75rem;" onclick="SurgeryPage.restoreSurgery('${s.id}')">↺ Hoàn tác ngay</button>`);
        } catch (err) {
            Toast.error('Không thể chuyển vào thùng rác: ' + err.message);
        }
    },

    openTrashModal() {
        const trash = Store.cleanSurgeriesTrash(7);
        if (trash.length === 0) {
            Modal.open('Thùng rác ca mổ đã hủy', `
                <div class="empty-state" style="padding:40px;text-align:center;">
                    <div style="margin-bottom:12px;color:var(--text-muted);">${this._ico('trash', 36)}</div>
                    <h3 style="margin-bottom:8px;">Thùng rác trống</h3>
                    <p class="text-secondary" style="font-size:0.9rem;">Không có ca mổ nào bị hủy trong vòng 7 ngày qua.</p>
                </div>
                <div class="modal-footer">
                    <button class="btn btn-secondary" onclick="Modal.close()">Đóng</button>
                </div>
            `);
            return;
        }

        const rowsHtml = trash.map(s => {
            const dateFmt = Utils.formatDate(s.date);
            const delDateFmt = s.deletedAt ? new Date(s.deletedAt).toLocaleString('vi-VN') : '—';
            const mainSurgeonName = s.mainSurgeon ? Store.getStaffName(s.mainSurgeon) : '—';
            const assistSurgeonName = s.assistSurgeon1 ? Store.getStaffName(s.assistSurgeon1) : '';
            const staffInfo = [mainSurgeonName, assistSurgeonName].filter(x => x && x !== '—').join(' & ');
            const delUser = (typeof s.deletedBy === 'string' ? s.deletedBy : s.deletedBy?.name) || 'NĐT';

            return `
                <tr>
                    <td><strong>${dateFmt}</strong></td>
                    <td>
                        <div style="font-weight:600;">${Utils.normalizePatientName(s.patientName || 'Chưa tên')}</div>
                        <div class="text-secondary" style="font-size:0.8rem;">${s.birthYear || ''} ${s.admissionId ? `• ${s.admissionId}` : ''}</div>
                    </td>
                    <td>
                        <div style="font-size:0.85rem;">${s.diagnosis || '—'}</div>
                        <div class="text-secondary" style="font-size:0.8rem;">${s.method || '—'}</div>
                    </td>
                    <td style="font-size:0.85rem;">${staffInfo || '—'}</td>
                    <td>
                        <div style="font-size:0.8rem;">${delDateFmt}</div>
                        <div class="text-secondary" style="font-size:0.8rem;">Bởi: ${delUser}</div>
                    </td>
                    <td style="text-align:right;white-space:nowrap;">
                        <button class="btn btn-secondary btn-sm" onclick="SurgeryPage.restoreSurgery('${s.id}')" title="Hoàn tác khôi phục ca mổ">
                            ↺ Hoàn tác
                        </button>
                        <button class="btn btn-danger btn-sm" onclick="SurgeryPage.permanentlyDeleteSurgery('${s.id}')" title="Xóa vĩnh viễn" aria-label="Xóa vĩnh viễn" style="margin-left:4px;">
                            ${this._ico('trash', 14)}
                        </button>
                    </td>
                </tr>
            `;
        }).join('');

        Modal.open('Thùng rác ca mổ đã hủy (Lưu giữ 7 ngày)', `
            <div style="margin-bottom:12px;font-size:0.85rem;" class="text-secondary">
                💡 Các ca mổ bị hủy được lưu tại đây trong <strong>7 ngày</strong>. Bạn có thể bấm <strong>Hoàn tác</strong> để đưa ca mổ trở lại Lịch mổ. Sau 7 ngày hệ thống sẽ tự động xóa vĩnh viễn.
            </div>
            <div style="max-height:420px;overflow-y:auto;">
                <table class="table" style="width:100%;font-size:0.85rem;">
                    <thead>
                        <tr>
                            <th>Ngày mổ</th>
                            <th>Bệnh nhân</th>
                            <th>Chẩn đoán & PT</th>
                            <th>Kíp mổ</th>
                            <th>Thời gian hủy</th>
                            <th style="text-align:right;">Thao tác</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>
            </div>
            <div class="modal-footer" style="margin-top:16px;">
                <button class="btn btn-secondary" onclick="Modal.close()">Đóng</button>
            </div>
        `);
    },

    async restoreSurgery(id) {
        const trash = Store.cleanSurgeriesTrash(14);
        const item = trash.find(x => String(x.id) === String(id));
        if (!item) return;
        if (item.robotCaseId) {
            if (typeof Modal !== 'undefined' && document.querySelector('.modal-overlay.active')) Modal.close();
            Toast.info(`Ca mổ Robot (${item.robotCaseId}) cần xếp lịch lại qua Tab Điều phối Robot.`);
            if (typeof RobotSchedulePage !== 'undefined') {
                RobotSchedulePage.openFromWeeklySchedule(item.robotCaseId);
            }
            return;
        }

        try {
            const res = await this._callAtomicTrashEndpoint(`/api/surgeries/${encodeURIComponent(id)}/restore`, 'POST');
            const newTrash = (Store._data.surgeriesTrash || []).filter(x => String(x.id) !== String(id));
            const allSurgeries = this.getAllSurgeries().filter(x => String(x.id) !== String(id));
            if (res.restored) allSurgeries.push(res.restored);
            Store._data.surgeriesTrash = newTrash;
            Store._data.surgeries = allSurgeries;
            if (Store._serverSyncedData) {
                Store._serverSyncedData.surgeriesTrash = Store._clone(newTrash);
                Store._serverSyncedData.surgeries = Store._clone(allSurgeries);
            }
            Store._saveLocal();

            Toast.success(`Đã hoàn tác khôi phục ca mổ của BN <strong>${Utils.normalizePatientName(item.patientName)}</strong>`);
            Modal.close();
            App.renderCurrentPage();
        } catch (err) {
            Toast.error('Không thể khôi phục ca mổ: ' + err.message);
        }
    },

    async permanentlyDeleteSurgery(id) {
        const trash = Store.cleanSurgeriesTrash(14);
        const item = trash.find(x => String(x.id) === String(id));
        if (!item) return;
        if (item.robotCaseId) {
            Toast.warning(`Ca mổ Robot (${item.robotCaseId}) được bảo vệ theo quy tắc Zero-RM — vui lòng xử lý tại Tab Điều phối Robot.`);
            if (typeof Modal !== 'undefined' && document.querySelector('.modal-overlay.active')) Modal.close();
            if (typeof RobotSchedulePage !== 'undefined') {
                RobotSchedulePage.openFromWeeklySchedule(item.robotCaseId);
            }
            return;
        }

        const confirmed = await Confirm.show({
            title: 'Xóa vĩnh viễn ca mổ',
            message: `Bạn có chắc chắn muốn XÓA VĨNH VIỄN ca mổ của BN <strong>${Utils.normalizePatientName(item.patientName)}</strong>?<br>Hành động này <strong>không thể hoàn tác</strong>.`,
            icon: '🗑️',
            type: 'danger',
            confirmText: 'Xóa vĩnh viễn',
            cancelText: 'Giữ lại trong thùng rác'
        });
        if (!confirmed) return;

        try {
            await this._callAtomicTrashEndpoint(`/api/surgeries-trash/${encodeURIComponent(id)}`, 'DELETE');
            const newTrash = (Store._data.surgeriesTrash || []).filter(x => String(x.id) !== String(id));
            Store._data.surgeriesTrash = newTrash;
            if (Store._serverSyncedData) {
                Store._serverSyncedData.surgeriesTrash = Store._clone(newTrash);
            }
            Store._saveLocal();
            Toast.success('Đã xóa vĩnh viễn ca mổ khỏi thùng rác');
            this.openTrashModal();
            App.renderCurrentPage();
        } catch (err) {
            Toast.error('Không thể xóa vĩnh viễn: ' + err.message);
        }
    },

    // Auto-select approach when surgery type changes (allows Robot approach under any surgeryType!)
    _onSurgeryTypeChange(sel) {
        const approach = document.getElementById('surgery-approach');
        if (!approach) return;
        if (sel.value === 'robot') {
            approach.value = 'robot';
            approach.disabled = true;
        } else {
            const form = sel.closest('form');
            const isLocked = Boolean(form && form.querySelector('.rbt-dirty-banner'));
            if (!isLocked) approach.disabled = false;
        }
        this._syncSegmentedControls();
        this._syncFormRobotSystemSlotVisibility();
        this._updateColumnHint();
    },

    afterRender() {
        this._ensureProcedureCatalog();
        if (typeof SurgeryTutorial !== 'undefined' && typeof SurgeryTutorial.maybeAutoStart === 'function') {
            SurgeryTutorial.maybeAutoStart();
        }
    },

    // ===== EXPORT SURGERY LIST AS PNG =====
    exportTomorrowImage() {
        const today = new Date();
        const tomorrow = new Date(today);
        tomorrow.setDate(today.getDate() + 1);
        tomorrow.setHours(0, 0, 0, 0);
        this._exportImageForDate(tomorrow);
    },

    exportCustomDateImage() {
        // Show a modal with date picker
        Modal.open('Xuất lịch mổ theo ngày', `
            <div class="export-date-section">
                <label class="form-label">Chọn ngày cần xuất:</label>
                <input class="form-input" type="date" id="export-date-picker" value="${new Date().toISOString().split('T')[0]}" style="font-size:16px;padding:10px">
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                <button type="button" class="btn btn-primary" onclick="SurgeryPage._doCustomExport()">Xuất PNG</button>
            </div>
        `);
    },

    _doCustomExport() {
        const val = document.getElementById('export-date-picker')?.value;
        if (!val) return;
        const parts = val.split('-');
        const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
        d.setHours(0, 0, 0, 0);
        Modal.close();
        this._exportImageForDate(d);
    },

    async _exportImageForDate(targetDate) {
        const ds = this.dateStr(targetDate);
        const surgeries = this.getAllSurgeries();
        const todaySurgeries = sortSurgeries(surgeries.filter(s => !s.isTestSandboxCase && s.date === ds), targetDate);

        const dateLabel = `${targetDate.getDate()}/${targetDate.getMonth() + 1}/${targetDate.getFullYear()}`;
        const dayNames = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
        const dayName = dayNames[targetDate.getDay()];

        // Count by type
        const typeCounts = {};
        Object.keys(SURGERY_TYPES).forEach(k => { typeCounts[k] = todaySurgeries.filter(s => s.surgeryType === k).length; });

        // Build surgery rows - 7-column layout synced with UnifiedSurgeryForm (FEAT-373)
        const showApproval = typeof SurgeryApprovalPage !== 'undefined' && SurgeryApprovalPage.isFeatureVisibleForCurrentUser() && SurgeryApprovalPage.getConfig().sandboxOnlyMode === false;
        const totalCols = showApproval ? 8 : 7;
        let rows = '';
        if (todaySurgeries.length === 0) {
            rows = `<tr><td colspan="${totalCols}" style="text-align:center;padding:24px;color:#333;font-style:italic;font-size:14px">Không có ca mổ hôm nay</td></tr>`;
        } else {
            todaySurgeries.forEach((s, i) => {
                const typeInfo = SURGERY_TYPES[s.surgeryType] || SURGERY_TYPES.chuongtrinh;
                const rInfo = this._getRobotSystemSlotInfo(s);
                const rExportSub = rInfo.isRobot ? [rInfo.sysLabel || rInfo.sys, rInfo.slot].filter(Boolean).join(' · ') : '';
                const linkedRc = (s.robotCaseId && typeof RobotSchedulePage !== 'undefined' && typeof RobotSchedulePage._findCase === 'function')
                    ? RobotSchedulePage._findCase(s.robotCaseId)
                    : null;
                const genderRaw = String(s.gender || s.patientGender || (linkedRc && linkedRc.gender) || '').trim();
                const genderLabel = genderRaw || '—';
                const genderColor = genderRaw.toLowerCase() === 'nam' ? '#1e40af' : (genderRaw.toLowerCase() === 'nữ' ? '#9d174d' : '#64748b');
                const firstCaseBadge = (!rInfo.isRobot && s.isFirstCase)
                    ? `<span style="background:#e0f2fe;color:#0c4a6e;border:1px solid #7dd3fc;padding:1px 6px;border-radius:999px;font-size:10.5px;font-weight:700;white-space:nowrap">Ca đầu</span>`
                    : '';
                const after16hBadge = (s.surgeryType === 'yeucau' && s.isAfter16h)
                    ? `<span style="background:#eef2ff;color:#3730a3;border:1px solid #c7d2fe;padding:1px 6px;border-radius:999px;font-size:10.5px;font-weight:700;white-space:nowrap">&gt;16g</span>`
                    : '';
                const mainSurgeonHtml = `<div style="font-weight:700;color:#0f172a">${Utils.escapeHtml(Utils.getStaffName(s.mainSurgeon) || '—')}</div>`;
                let assistHtml = '';
                if (rInfo.isRobot) {
                    const rAssists = [
                        { tag: 'Phụ 1', id: s.assistSurgeon1 },
                        { tag: 'Phụ 2', id: s.assistSurgeon2 },
                        { tag: 'Phụ 3', id: s.assistSurgeon3 },
                        { tag: 'Phụ 4', id: s.assistSurgeon4 },
                    ].filter(a => Boolean(a.id)).map(a => ({
                        tag: a.tag,
                        name: Utils.getStaffName(a.id) || ''
                    })).filter(a => Boolean(a.name));
                    assistHtml = rAssists.map(a => `<div style="margin-top:2px;font-size:12px;color:#334155;line-height:1.35;white-space:nowrap">${a.tag}: ${Utils.escapeHtml(a.name)}</div>`).join('');
                } else if (s.assistSurgeon1) {
                    assistHtml = `<div style="margin-top:3px;font-size:12px;color:#334155;white-space:nowrap">Phụ: ${Utils.escapeHtml(Utils.getStaffName(s.assistSurgeon1))}</div>`;
                }
                const bgColor = i % 2 === 0 ? '#ffffff' : '#f8fafc';
                const approvalMeta = showApproval ? SurgeryApprovalPage.getScheduleShortBadgeMeta(s) : null;
                const approvalCellHtml = showApproval
                    ? `<td style="padding:12px 8px;text-align:center;font-size:13px;font-weight:700;color:${approvalMeta && approvalMeta.isGreenTickValid ? '#14532d' : '#1e293b'};white-space:nowrap">${approvalMeta && approvalMeta.shortLabel ? Utils.escapeHtml(approvalMeta.icon + ' ' + approvalMeta.shortLabel) : '—'}</td>`
                    : '';
                rows += `<tr style="background:${bgColor};border-bottom:1px solid #cbd5e1">
                    <td style="padding:12px 10px;text-align:center;font-weight:700;color:#000;font-size:14px">${i + 1}</td>
                    <td style="padding:12px 10px;width:245px;min-width:235px;font-size:13.5px;line-height:1.32;letter-spacing:-0.01em;word-break:normal;overflow-wrap:break-word;hyphens:none"><strong style="color:#000">${Utils.escapeHtml(Utils.normalizePatientName(s.patientName || ''))}</strong><div style="margin-top:3px;font-size:12px;color:#475569;font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span>${Utils.escapeHtml(String(s.birthYear || '—'))} · <span style="color:${genderColor}">${Utils.escapeHtml(genderLabel)}</span></span>${firstCaseBadge}${after16hBadge}</div></td>
                    <td style="padding:12px 10px;font-size:13px;color:#0a1628;font-weight:600">${Utils.escapeHtml(s.diagnosis || '—')}</td>
                    <td style="padding:12px 10px;font-size:13px;color:#111;font-style:italic">${Utils.escapeHtml(s.method || '—')}</td>
                    <td style="padding:12px 10px;text-align:center"><span style="background:${typeInfo.color};color:${typeInfo.onColor};padding:4px 12px;border-radius:12px;font-size:12px;font-weight:700;white-space:nowrap">${Utils.escapeHtml(typeInfo.label)}</span>${rExportSub ? `<div style="margin-top:4px;font-size:11px;font-weight:700;color:#1e3a5f;white-space:nowrap">${Utils.escapeHtml(rExportSub)}</div>` : ''}</td>
                    <td style="padding:12px 10px;font-size:13px;color:#111;min-width:235px">${mainSurgeonHtml}${assistHtml}</td>
                    <td style="padding:12px 10px;text-align:center;font-size:13px;color:#000;font-weight:600">${s.duration ? Utils.escapeHtml(String(s.duration)) + 'p' : '—'}</td>
                    ${approvalCellHtml}
                </tr>`;
                // Notes row if exists
                if (s.notes) {
                    rows += `<tr style="background:${bgColor};border-bottom:1px solid #cbd5e1">
                        <td style="padding:0"></td>
                        <td colspan="${totalCols - 1}" style="padding:0 10px 10px;font-size:12px;color:#333"><em>📝 ${Utils.escapeHtml(s.notes)}</em></td>
                    </tr>`;
                }
            });
        }

        // Type summary chips
        let typeChips = '';
        Object.entries(SURGERY_TYPES).forEach(([key, t]) => {
            if (typeCounts[key] > 0) {
                typeChips += `<span style="display:inline-flex;align-items:center;gap:5px;margin-right:16px;font-size:13px;color:#000;font-weight:700">
                    <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${t.color}"></span>
                    ${t.label}: <strong>${typeCounts[key]}</strong>
                </span>`;
            }
        });

        const nowExport = new Date();
        const exportDateLabel = `${nowExport.getDate()}/${nowExport.getMonth() + 1}/${nowExport.getFullYear()}`;
        const exportWidthPx = showApproval ? 1360 : 1240;
        const scopeLegendText = showApproval ? 'Chú giải (Duyệt nội bộ Khoa = Bước 01–04 toàn viện, độc lập HIS): ✅ Đã duyệt · ⏳ Chờ duyệt · 📝 Chưa trình · ↩️ Trả về · ⏸️ Tạm hoãn · ⚡ Ngoại lệ' : '';
        const container = document.createElement('div');
        container.style.cssText = 'position:fixed;left:-9999px;top:0;z-index:-1;';
        container.innerHTML = `
        <div id="surgery-export-target" style="width:${exportWidthPx}px;padding:0;background:#fff;font-family:'Be Vietnam Pro','Noto Sans',-apple-system,BlinkMacSystemFont,sans-serif;color:#0f172a;">
            <!-- Header with dark navy background for high contrast -->
            <div style="background:linear-gradient(135deg,#0f172a 0%,#1e3a5f 100%);padding:24px 36px;display:flex;justify-content:space-between;align-items:center;gap:24px">
                <div style="flex:0 0 auto">
                    <div data-export-dept-title style="font-size:21px;font-weight:800;color:#ffffff;letter-spacing:normal;white-space:nowrap;line-height:1.25">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div>
                    <div style="font-size:14px;color:#cbd5e1;margin-top:3px">Bệnh viện Bình Dân</div>
                </div>
                <div style="text-align:right;min-width:0">
                    <div style="font-size:20px;font-weight:700;color:#ffffff;letter-spacing:normal">LỊCH MỔ NGÀY ${dateLabel}</div>
                    <div style="font-size:14px;color:#93c5fd;font-weight:600">${dayName}</div>
                </div>
            </div>

            <!-- Summary bar -->
            <div style="padding:14px 36px;background:#f0f9ff;border-bottom:2px solid #bae6fd;display:flex;justify-content:space-between;align-items:center">
                <div style="font-size:15px;font-weight:800;color:#000">
                    📋 Tổng số: ${todaySurgeries.length} ca phẫu thuật
                </div>
                <div>${typeChips}</div>
            </div>

            <!-- Table -->
            <div style="padding:0 36px 20px">
                <table style="width:100%;border-collapse:collapse;margin-top:16px">
                    <thead>
                        <tr style="background:#0f172a">
                            <th style="padding:12px 10px;text-align:center;color:#f1f5f9;font-size:13px;font-weight:700;width:40px">STT</th>
                            <th style="padding:12px 10px;text-align:left;color:#f1f5f9;font-size:13px;font-weight:700;width:245px;min-width:235px">BỆNH NHÂN</th>
                            <th style="padding:12px 10px;text-align:left;color:#f1f5f9;font-size:13px;font-weight:700">CHẨN ĐOÁN</th>
                            <th style="padding:12px 10px;text-align:left;color:#f1f5f9;font-size:13px;font-weight:700">PHƯƠNG PHÁP PT</th>
                            <th style="padding:12px 10px;text-align:center;color:#f1f5f9;font-size:13px;font-weight:700;width:105px">LOẠI</th>
                            <th style="padding:12px 10px;text-align:left;color:#f1f5f9;font-size:13px;font-weight:700;min-width:235px">Ê-KÍP MỔ</th>
                            <th style="padding:12px 10px;text-align:center;color:#f1f5f9;font-size:13px;font-weight:700;width:52px">TG</th>
                            ${showApproval ? `<th style="padding:12px 8px;text-align:center;color:#f1f5f9;font-size:13px;font-weight:700;width:130px">DUYỆT KHOA</th>` : ''}
                        </tr>
                    </thead>
                    <tbody>
                        ${rows}
                    </tbody>
                </table>
            </div>

            ${showApproval ? `<div style="padding:8px 36px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11.5px;color:#334155;font-weight:600;">${Utils.escapeHtml(scopeLegendText)}</div>` : ''}

            <!-- Footer -->
            <div style="padding:12px 36px;border-top:2px solid #cbd5e1;display:flex;justify-content:space-between;font-size:12px;color:#333;background:#f8fafc">
                <span>Xuất bởi: ${Utils.escapeHtml(Auth.getSession()?.name || Auth.getSession()?.username || 'Hệ thống')}</span>
                <span>Xuất lúc ${nowExport.toLocaleTimeString('vi-VN')} ngày ${exportDateLabel}</span>
            </div>
        </div>`;
        document.body.appendChild(container);

        const target = container.querySelector('#surgery-export-target');
        await Utils.loadScript('html2canvas');

        // 2K export: tính scale động để output luôn ≥ 2560px wide bất kể số ca
        const TEMPLATE_WIDTH = exportWidthPx;   // px lógic của template
        const TARGET_2K_WIDTH = 2560;  // độ phân giải 2K (2560 × ?) 
        const minScale = Math.ceil(TARGET_2K_WIDTH / TEMPLATE_WIDTH); // = 3 (2640px)
        const EXPORT_SCALE = Math.max(minScale, 3); // luôn ≥ 3 → ≥ 2640px

        if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
            MotionPrimitives.freezeForExport(true);
        }
        html2canvas(target, {
            scale: EXPORT_SCALE,
            useCORS: true,
            backgroundColor: '#ffffff',
            logging: false,
            letterRendering: true,       // render từng ký tự riêng — text sắc nét hơn
            allowTaint: false,
            imageTimeout: 15000,
        }).finally(() => {
            if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                MotionPrimitives.freezeForExport(false);
            }
        }).then(canvasEl => {
            Utils.applyExportWatermark(canvasEl);

            // Xuất PNG (lossless) thay JPEG — không bị artifact nén làm nhòe text
            canvasEl.toBlob(blob => {
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `Lich_mo_${ds.replace(/-/g, '')}.png`;  // PNG thay JPG
                a.click();
                URL.revokeObjectURL(url);
                document.body.removeChild(container);
                Toast.success(`Đã xuất hình lịch mổ (${EXPORT_SCALE}x — ${canvasEl.width}×${canvasEl.height}px)!`);
            }, 'image/png');  // PNG: lossless, không nhòe
        }).catch(err => {
            console.error('Export failed:', err);
            Toast.error('Không thể xuất ảnh. Vui lòng thử lại.');
            document.body.removeChild(container);
        });
    },

    // ===== FEAT-276: MOBILE FILTER & SUMMARY SHEETS =====
    openMobileFilterSheet() {
        const allStaff = Store.getAll('staff') || [];
        const doctors = allStaff.filter(s => (s.role || '').toLowerCase().includes('bác sĩ') || (s.role || '').toLowerCase().includes('trưởng khoa') || (s.role || '').toLowerCase().includes('phó trưởng khoa'));
        Modal.open('Bộ lọc & Chế độ xem', `
            <div class="surg-filter-sheet">
                <div class="form-group">
                    <label class="form-label" for="surg-sheet-filter-doc">🔍 BS mổ chính</label>
                    <select id="surg-sheet-filter-doc" class="form-select surgery-filter-select">
                        <option value="all" ${this._filterDoctor === 'all' ? 'selected' : ''}>Tất cả bác sĩ</option>
                        ${doctors.map(d => `<option value="${d.id}" ${String(this._filterDoctor) === String(d.id) ? 'selected' : ''}>${Utils.escapeHtml(d.name)}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label" for="surg-sheet-filter-type">🏷️ Loại mổ</label>
                    <select id="surg-sheet-filter-type" class="form-select surgery-filter-select">
                        <option value="all" ${this._filterType === 'all' ? 'selected' : ''}>Tất cả loại mổ</option>
                        ${Object.entries(SURGERY_TYPES).map(([k, t]) => `<option value="${k}" ${this._filterType === k ? 'selected' : ''}>${t.label}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group">
                    <span class="form-label">Chế độ hiển thị</span>
                    <div class="surg-sheet-seg" role="group" aria-label="Chế độ xem lịch mổ trên mobile">
                        <button type="button" id="surg-sheet-view-day" class="surg-view-btn ${this._mobileViewMode === 'day' ? 'active' : ''}" onclick="SurgeryPage.setMobileViewMode('day');Modal.close();">
                            ${this._ico('calendar', 15)} Xem theo ngày
                        </button>
                        <button type="button" id="surg-sheet-view-week" class="surg-view-btn ${this._mobileViewMode === 'week' ? 'active' : ''}" onclick="SurgeryPage.setMobileViewMode('week');Modal.close();">
                            ${this._ico('bar-chart', 15)} Xem bảng tuần
                        </button>
                    </div>
                </div>
                <div class="form-group">
                    <button type="button" id="surg-sheet-toggle-cards" class="surg-sheet-btn" onclick="SurgeryPage.toggleAllCards();Modal.close();">
                        <span>${this._ico('folder', 15)} ${this._allExpanded ? 'Thu gọn tất cả thẻ' : 'Mở rộng tất cả thẻ'}</span>
                        <span>${this._allExpanded ? 'Đang mở' : 'Đang gọn'}</span>
                    </button>
                </div>
                <div class="surg-sheet-footer-actions">
                    <button type="button" id="surg-sheet-reset-btn" class="btn btn-secondary" onclick="SurgeryPage.resetMobileFilters()">Xóa lọc</button>
                    <button type="button" id="surg-sheet-apply-btn" class="btn btn-primary" onclick="SurgeryPage.applyMobileFilterSheet()">Áp dụng</button>
                </div>
            </div>
        `);
    },

    applyMobileFilterSheet() {
        const docVal = document.getElementById('surg-sheet-filter-doc')?.value ?? 'all';
        const typeVal = document.getElementById('surg-sheet-filter-type')?.value ?? 'all';
        this._filterDoctor = docVal;
        this._filterType = typeVal;
        if (typeof Telemetry !== 'undefined') Telemetry.track('filter_use', 'filter_surgery');
        Modal.close();
        App.renderCurrentPage();
    },

    resetMobileFilters() {
        this._filterDoctor = 'all';
        this._filterType = 'all';
        this._mobileQuickFilter = 'all';
        this._allExpanded = false;
        this._mobileViewMode = 'day';
        Modal.close();
        App.renderCurrentPage();
    },

    _legendCloseHandlers: null,

    _renderBadgeLegendHtml() {
        const typeItems = Object.entries(SURGERY_TYPES).map(([, t]) => (
            `<span class="surg-legend-type"><span class="surgery-summary-dot" style="background:${t.color}"></span>${t.label}</span>`
        )).join('');
        return `
            <div class="surg-badge-legend">
                <div class="surg-legend-row is-types">
                    <span class="surg-legend-key">${typeItems}</span>
                    <span class="surg-legend-desc">Màu chấm / nhãn loại mổ trên thẻ ca</span>
                </div>
                <div class="surg-legend-row">
                    <span class="surg-legend-key"><span class="surg-overcol-badge is-legend" aria-hidden="true">!</span></span>
                    <span class="surg-legend-desc">Vượt cột: xếp loại PT vượt cột BS mổ chính hoặc mổ Robot chưa đủ chứng chỉ (theo xếp cột năm hiện hành)</span>
                </div>
                <div class="surg-legend-row">
                    <span class="surg-legend-key"><span class="surg-after16h-badge">&gt;16g</span></span>
                    <span class="surg-legend-desc">Mổ yêu cầu sau 16 giờ (PTV chính trực khoa)</span>
                </div>
            </div>
        `;
    },

    closeBadgeLegend() {
        const popover = document.getElementById('surg-legend-popover');
        const btn = document.getElementById('surg-legend-btn');
        if (popover) popover.hidden = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
        if (this._legendCloseHandlers) {
            document.removeEventListener('click', this._legendCloseHandlers.onClick);
            document.removeEventListener('keydown', this._legendCloseHandlers.onKeydown);
            this._legendCloseHandlers = null;
        }
    },

    toggleBadgeLegend(ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const popover = document.getElementById('surg-legend-popover');
        const btn = document.getElementById('surg-legend-btn');
        const panel = popover ? popover.closest('.surgery-summary-panel') : null;
        if (!popover || !panel || window.getComputedStyle(panel).display === 'none') {
            this.openMobileSummarySheet();
            return;
        }
        if (!popover.hidden) {
            this.closeBadgeLegend();
            return;
        }
        popover.hidden = false;
        if (btn) btn.setAttribute('aria-expanded', 'true');
        const onClick = (e) => {
            const bar = popover.closest('.surg-legend-bar');
            if (!bar || !bar.contains(e.target)) {
                this.closeBadgeLegend();
            }
        };
        const onKeydown = (e) => {
            if (e.key === 'Escape') {
                this.closeBadgeLegend();
            }
        };
        this._legendCloseHandlers = { onClick, onKeydown };
        document.addEventListener('click', onClick);
        document.addEventListener('keydown', onKeydown);
    },

    openMobileSummarySheet() {
        const surgeries = this.getSurgeries();
        const filteredSurgeries = this.getFilteredSurgeries();
        const totalCases = filteredSurgeries.length;
        const totalUnfiltered = surgeries.length;
        const isFiltered = this._filterDoctor !== 'all' || this._filterType !== 'all' || this._mobileQuickFilter !== 'all';
        const approachChips = [
            { key: 'mo', label: 'Mổ mở', color: Utils.cssVar('--surgery-mo') || '#A90042' },
            { key: 'noisoi', label: 'Nội soi', color: Utils.cssVar('--surgery-noisoi') || '#34A357' },
            { key: 'nsth', label: 'NSTH', color: Utils.cssVar('--surgery-nsth') || '#7C4CD5' }
        ];
        Modal.open('Tổng kết tuần & Chú giải', `
            <div class="surg-summary-sheet">
                <div class="surg-summary-sheet-total">
                    <span>${isFiltered ? 'Tổng đã lọc' : 'Tổng ca trong tuần'}</span>
                    <strong>${totalCases}${isFiltered ? ` / ${totalUnfiltered}` : ''} ca</strong>
                </div>
                <div class="surg-summary-sheet-grid">
                    <div class="surg-sheet-group-label">Loại mổ</div>
                    ${Object.entries(SURGERY_TYPES).map(([key, t]) => {
                        const cnt = filteredSurgeries.filter(s => s.surgeryType === key).length;
                        return `<div class="surgery-summary-chip">
                            <span class="surgery-summary-dot" style="background:${t.color}"></span>
                            <span class="surgery-summary-label">${t.label}</span>
                            <span class="surgery-summary-count">${cnt}</span>
                        </div>`;
                    }).join('')}
                    <div class="surg-sheet-group-label">Đường mổ</div>
                    ${approachChips.map(a => {
                        const cnt = filteredSurgeries.filter(s => s.approachType === a.key).length;
                        return `<div class="surgery-summary-chip">
                            <span class="surgery-summary-dot" style="background:${a.color}"></span>
                            <span class="surgery-summary-label">${a.label}</span>
                            <span class="surgery-summary-count">${cnt}</span>
                        </div>`;
                    }).join('')}
                </div>
                <div class="surg-sheet-legend">
                    <div class="surg-sheet-legend-title">Chú giải</div>
                    ${this._renderBadgeLegendHtml()}
                </div>
            </div>
        `);
    },

    // ===== FEAT-241: MOBILE TOOLS & CARD SHEETS =====
    openMobileToolsSheet() {
        const showApproval = typeof SurgeryApprovalPage !== 'undefined' && SurgeryApprovalPage.isFeatureVisibleForCurrentUser();
        const trashCount = Store.cleanSurgeriesTrash(7).length;
        Modal.open('Tiện ích Lịch mổ tuần', `
            <div class="surg-sheet-actions">
                <button type="button" id="surg-mobile-menu-tutorial-btn" class="surg-sheet-btn" onclick="Modal.close();if(typeof SurgeryTutorial!=='undefined')SurgeryTutorial.start({force:true})">
                    <span>${this._ico('help-circle', 15)} Hướng dẫn nhập lịch mổ</span><span>3 bước</span>
                </button>
                ${showApproval ? `
                <button type="button" class="surg-sheet-btn" onclick="Modal.close();App.navigate('surgery-approval')">
                    <span>${this._ico('clipboard', 15)} Duyệt mổ tại khoa</span><span>Mở tab</span>
                </button>` : ''}
                <button type="button" class="surg-sheet-btn" onclick="Modal.close();SurgeryPage.exportTomorrowImage()">
                    <span>${this._ico('camera', 15)} Xuất danh sách ngày mai</span><span>PNG 2K</span>
                </button>
                <button type="button" class="surg-sheet-btn" onclick="Modal.close();SurgeryPage.exportCustomDateImage()">
                    <span>${this._ico('calendar', 15)} Xuất lịch mổ theo ngày</span><span>Chọn ngày</span>
                </button>
                <button type="button" class="surg-sheet-btn" onclick="Modal.close();SurgeryPage.openTrashModal()">
                    <span>${this._ico('trash', 15)} Thùng rác ca mổ đã hủy</span><span>${trashCount} ca</span>
                </button>
            </div>
        `);
    },

    openMobileCardSheet(id) {
        const s = this.getAllSurgeries().find(x => Number(x.id) === Number(id));
        if (!s) return;
        const weekKey = this.getWeekKey();
        const canEdit = canEditSurgery(weekKey);
        const showApproval = typeof SurgeryApprovalPage !== 'undefined'
            && SurgeryApprovalPage.isFeatureVisibleForCurrentUser()
            && SurgeryApprovalPage.isCaseApprovalEnabled(s)
            && s.approachType !== 'nsth';
        Modal.open(`${Utils.normalizePatientName(s.patientName || 'Ca phẫu thuật')}`, `
            <div class="surg-sheet-actions">
                <button type="button" class="surg-sheet-btn" onclick="Modal.close();SurgeryPage.viewDetail(${s.id})">
                    <span>${this._ico('search', 15)} Xem chi tiết ca mổ</span><span>Chi tiết</span>
                </button>
                ${showApproval ? `
                <button type="button" class="surg-sheet-btn" onclick="Modal.close();SurgeryApprovalPage.openCaseModal(${s.id})">
                    <span>${this._ico('stethoscope', 15)} Mở hồ sơ duyệt mổ khoa</span><span>Duyệt mổ</span>
                </button>` : ''}
                ${canEdit ? `
                <button type="button" class="surg-sheet-btn" onclick="Modal.close();SurgeryPage.openForm(${s.id})">
                    <span>${this._ico('edit', 15)} Sửa thông tin ca mổ</span><span>Chỉnh sửa</span>
                </button>
                <button type="button" class="surg-sheet-btn is-danger" onclick="Modal.close();SurgeryPage.deleteSurgery(${s.id})">
                    <span>${this._ico('trash', 15)} Đưa vào thùng rác</span><span>Xoá</span>
                </button>` : ''}
            </div>
        `);
    }
};
