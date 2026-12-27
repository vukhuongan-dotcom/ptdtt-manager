// ===== STAFF PAGE =====
const STAFF_STATUSES = {
    'active': { label: 'Hoạt động', badge: 'badge-success', icon: '🟢', abbr: '' },
    'leave': { label: 'Nghỉ phép', badge: 'badge-warning', icon: '🟡', abbr: 'NP' },
    'sick': { label: 'Bệnh ốm', badge: 'badge-danger', icon: '🔴', abbr: 'B' },
    'business': { label: 'Công tác', badge: 'badge-accent', icon: '🟣', abbr: 'CT' },
    'dayoff': { label: 'Nghỉ bù', badge: 'badge-info', icon: '🔵', abbr: 'NB' }
};

const StaffPage = {
    currentFilter: 'all',
    searchQuery: '',
    activeTab: 'internal', // 'internal' | 'external' | 'departed' | 'teams'
    _mobileSearchOpen: false,
    _selectedColumnYear: null,
    _columnSchedules: null,
    _columnSchedulesLoaded: false,
    _columnSchedulesPromise: null,
    _columnModalYear: null,

    _ico(name, size = 15) {
        return (typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg(name, size) : '');
    },

    _getDefault2026ColumnSchedule() {
        return {
            '2026': {
                year: 2026,
                noticeRef: '116/TB-KHTH',
                noticeDate: '2026-10-19',
                regulationRef: 'QĐ 1073/QĐ-BVBD (09/06/2025) & 116/TB-KHTH (19/10/2026)',
                columns: {
                    '1':  { open: 'DB',  lap: 'DB',  robot: true },
                    '2':  { open: 'DB',  lap: 'DB',  robot: false },
                    '4':  { open: 'DB',  lap: 'DB',  robot: false },
                    '5':  { open: 'DB',  lap: 'DB',  robot: false, positionNote: 'Phó Trưởng phòng Điều hành (P.KHTH)' },
                    '6':  { open: 'I',   lap: 'I',   robot: false },
                    '7':  { open: 'II',  lap: 'II',  robot: false },
                    '8':  { open: 'II',  lap: 'II',  robot: false },
                    '9':  { open: 'II',  lap: 'II',  robot: false },
                    '10': { open: 'III', lap: 'III', robot: false },
                    '11': { open: 'III', lap: 'III', robot: false },
                    '12': { open: 'III', lap: 'III', robot: false }
                }
            }
        };
    },

    _getColumnSchedules() {
        const base = this._getDefault2026ColumnSchedule();
        const catalogRemote = (typeof SurgeryPage !== 'undefined' && SurgeryPage._procedureCatalogCache?.surgicalColumnSchedules)
            ? SurgeryPage._procedureCatalogCache.surgicalColumnSchedules
            : null;
        const remote = this._columnSchedules || catalogRemote;
        if (remote && typeof remote === 'object') {
            Object.entries(remote).forEach(([yr, entry]) => {
                if (entry && typeof entry === 'object') {
                    base[String(yr)] = entry;
                }
            });
        }
        return base;
    },

    _getAvailableColumnYears() {
        const schedules = this._getColumnSchedules();
        return Object.keys(schedules)
            .filter(y => /^\d{4}$/.test(y))
            .sort((a, b) => Number(b) - Number(a));
    },

    _getActiveColumnYear() {
        const years = this._getAvailableColumnYears();
        if (this._selectedColumnYear && years.includes(String(this._selectedColumnYear))) {
            return String(this._selectedColumnYear);
        }
        return years[0] || '2026';
    },

    _canEditSurgicalColumns(session) {
        if (!session) return false;
        if (session.isAdmin) return true;
        return /(trưởng\s*khoa|phó\s*trưởng\s*khoa|bcn|ban\s*chủ\s*nhiệm)/i.test(String(session.role || ''));
    },

    _formatColumnCode(code) {
        const raw = String(code || '').trim().toUpperCase();
        if (!raw) return '';
        if (raw === 'DB' || raw === 'ĐB' || raw === 'DACBIET' || raw === 'ĐẶC BIỆT') return 'ĐB';
        return raw;
    },

    _getStaffColumnEntry(staffId, year) {
        const schedules = this._getColumnSchedules();
        const activeYear = String(year || this._getActiveColumnYear());
        const sched = schedules[activeYear];
        if (!sched || !sched.columns) return null;
        return sched.columns[String(staffId)] || null;
    },

    _renderSurgicalColumnBadge(staffId, year, compact = false) {
        const entry = this._getStaffColumnEntry(staffId, year);
        if (!entry || (!entry.open && !entry.lap)) {
            return compact ? '' : '<span class="staff-col-empty" title="Không tham gia xếp cột phẫu thuật chính">—</span>';
        }
        const openLbl = this._formatColumnCode(entry.open);
        const lapLbl = this._formatColumnCode(entry.lap);
        const robotIcon = entry.robot ? '<span class="staff-col-robot" title="Chứng chỉ mổ chính Robot">🤖</span>' : '';
        if (openLbl && lapLbl && openLbl === lapLbl) {
            const clsSuffix = openLbl === 'ĐB' ? 'db' : openLbl.toLowerCase();
            return `<span class="staff-col-badge staff-col-badge--${clsSuffix}${compact ? ' is-compact' : ''}" title="Mổ mở: ${openLbl} · Nội soi: ${lapLbl}${entry.robot ? ' · Chứng chỉ Robot' : ''}">Cột ${Utils.escapeHtml(openLbl)}${robotIcon}</span>`;
        }
        const text = `Mở: ${openLbl || '—'} · NS: ${lapLbl || '—'}`;
        return `<span class="staff-col-badge staff-col-badge--split${compact ? ' is-compact' : ''}" title="${Utils.escapeHtml(text)}${entry.robot ? ' · Chứng chỉ Robot' : ''}">${Utils.escapeHtml(text)}${robotIcon}</span>`;
    },

    _formatSurgicalColumnExcel(staffId, year) {
        const entry = this._getStaffColumnEntry(staffId, year);
        if (!entry || (!entry.open && !entry.lap)) return '—';
        const openLbl = this._formatColumnCode(entry.open);
        const lapLbl = this._formatColumnCode(entry.lap);
        const robotSuffix = entry.robot ? ' (Robot)' : '';
        if (openLbl && lapLbl && openLbl === lapLbl) {
            return `Cột ${openLbl}${robotSuffix}`;
        }
        return `Mở: ${openLbl || '—'} · NS: ${lapLbl || '—'}${robotSuffix}`;
    },

    _ensureColumnSchedulesLoaded() {
        if (this._columnSchedulesLoaded || this._columnSchedulesPromise) {
            return this._columnSchedulesPromise || Promise.resolve(this._getColumnSchedules());
        }
        const token = typeof Auth !== 'undefined' && typeof Auth.getToken === 'function' ? Auth.getToken() : '';
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        this._columnSchedulesPromise = fetch('/api/staff/surgical-columns', { headers })
            .then(r => (r.ok ? r.json() : null))
            .then(data => {
                this._columnSchedulesLoaded = true;
                this._columnSchedulesPromise = null;
                if (data && data.schedules && typeof data.schedules === 'object') {
                    const prevJson = JSON.stringify(this._columnSchedules || {});
                    this._columnSchedules = data.schedules;
                    if (!this._selectedColumnYear && data.latestYear) {
                        this._selectedColumnYear = String(data.latestYear);
                    }
                    if (typeof SurgeryPage !== 'undefined' && SurgeryPage._procedureCatalogCache) {
                        SurgeryPage._procedureCatalogCache.surgicalColumnSchedules = data.schedules;
                        SurgeryPage._procedureCatalogCache.latestColumnYear = data.latestYear;
                    }
                    if (document.getElementById('staff-page') && JSON.stringify(data.schedules) !== prevJson) {
                        App.renderCurrentPage();
                    }
                }
                return this._getColumnSchedules();
            })
            .catch(() => {
                this._columnSchedulesLoaded = true;
                this._columnSchedulesPromise = null;
                return this._getColumnSchedules();
            });
        return this._columnSchedulesPromise;
    },

    setColumnYear(yearStr) {
        this._selectedColumnYear = String(yearStr || '2026');
        App.renderCurrentPage();
    },

    _syncColumnCacheFromResponse(data) {
        if (!data || !data.schedules) return;
        this._columnSchedules = data.schedules;
        this._columnSchedulesLoaded = true;
        if (data.year) this._selectedColumnYear = String(data.year);
        if (typeof SurgeryPage !== 'undefined') {
            if (SurgeryPage._procedureCatalogCache) {
                SurgeryPage._procedureCatalogCache.surgicalColumnSchedules = data.schedules;
                SurgeryPage._procedureCatalogCache.latestColumnYear = data.latestYear || Number(data.year || 2026);
                if (data.year && Number(data.year) === Number(data.latestYear || data.year)) {
                    const cols = data.schedule?.columns || {};
                    const nextAttending = {};
                    const nextRobot = [];
                    Object.entries(cols).forEach(([sid, c]) => {
                        nextAttending[sid] = { open: c.open, lap: c.lap, robot: Boolean(c.robot), ...(c.positionNote ? { positionNote: c.positionNote } : {}) };
                        if (c.robot) nextRobot.push(Number(sid));
                    });
                    SurgeryPage._procedureCatalogCache.attendingColumns = nextAttending;
                    SurgeryPage._procedureCatalogCache.robotCertifiedStaffIds = nextRobot;
                }
            }
        }
    },

    openSurgicalColumnsModal(yearOverride) {
        const session = Auth.getSession();
        if (!this._canEditSurgicalColumns(session)) {
            Toast.error('Chỉ Ban Chủ nhiệm khoa / Admin mới được cấu hình xếp cột phẫu thuật');
            return;
        }
        const schedules = this._getColumnSchedules();
        const years = this._getAvailableColumnYears();
        const targetYear = String(yearOverride || this._columnModalYear || this._getActiveColumnYear() || years[0] || '2026');
        this._columnModalYear = targetYear;
        const sched = schedules[targetYear] || {
            year: Number(targetYear),
            noticeRef: '',
            noticeDate: `${targetYear}-01-01`,
            regulationRef: 'QĐ 1073/QĐ-BVBD (09/06/2025)',
            columns: {}
        };
        const staffList = (Store.getAll('staff') || []).filter(s => s && s.status !== 'departed' && s.status !== 'retired');
        const doctorCandidates = staffList.filter(s => {
            const roleStr = String(s.role || '');
            const hasCol = Boolean(sched.columns && sched.columns[String(s.id)]);
            return hasCol || /bác sĩ|trưởng khoa|phó trưởng khoa/i.test(roleStr);
        });
        const colOptions = [
            { v: '', l: '—' },
            { v: 'DB', l: 'Đặc biệt (ĐB)' },
            { v: 'I', l: 'Cột I' },
            { v: 'II', l: 'Cột II' },
            { v: 'III', l: 'Cột III' }
        ];

        Modal.open(`Cấu hình Xếp cột Phẫu thuật Năm ${Utils.escapeHtml(targetYear)}`, `
            <form id="staff-col-modal-form" onsubmit="StaffPage.saveSurgicalColumnsModal(event)" class="staff-col-modal-form">
                <div class="staff-col-modal-top">
                    <div class="staff-col-modal-year-group">
                        <label for="staff-modal-col-year">Năm hiệu lực:</label>
                        <select id="staff-modal-col-year" class="form-select staff-col-modal-select" onchange="StaffPage.openSurgicalColumnsModal(this.value)">
                            ${years.concat(years.includes(targetYear) ? [] : [targetYear]).sort((a, b) => Number(b) - Number(a)).map(y =>
                                `<option value="${y}" ${String(y) === targetYear ? 'selected' : ''}>Năm ${y}</option>`
                            ).join('')}
                        </select>
                        <button type="button" class="btn btn-secondary btn-sm" onclick="StaffPage.createNewColumnYear()">+ Tạo năm mới</button>
                    </div>
                    <div class="staff-col-modal-meta-grid">
                        <div class="form-group">
                            <label class="form-label">Số Thông báo</label>
                            <input type="text" class="form-input" name="noticeRef" value="${Utils.escapeHtml(sched.noticeRef || '')}" placeholder="VD: 116/TB-KHTH">
                        </div>
                        <div class="form-group">
                            <label class="form-label">Ngày ban hành</label>
                            <input type="date" class="form-input" name="noticeDate" value="${Utils.escapeHtml(sched.noticeDate || '')}">
                        </div>
                        <div class="form-group staff-col-meta-wide">
                            <label class="form-label">Căn cứ quy chế</label>
                            <input type="text" class="form-input" name="regulationRef" value="${Utils.escapeHtml(sched.regulationRef || '')}" placeholder="QĐ 1073/QĐ-BVBD (09/06/2025)">
                        </div>
                    </div>
                </div>
                <div class="staff-col-matrix-wrap">
                    <table class="staff-col-matrix-table">
                        <thead>
                            <tr>
                                <th>Bác sĩ &amp; Chức danh</th>
                                <th>Chức vụ kiêm nhiệm (nếu có)</th>
                                <th>Mổ mở</th>
                                <th>Mổ nội soi</th>
                                <th class="text-center">🤖 Robot</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${doctorCandidates.map(doc => {
                                const c = (sched.columns && sched.columns[String(doc.id)]) || {};
                                const posVal = c.positionNote !== undefined ? c.positionNote : (doc.positionNote || '');
                                return `
                                <tr data-col-staff-id="${doc.id}">
                                    <td>
                                        <div class="staff-col-doc-name">${Utils.escapeHtml(doc.name || '')}</div>
                                        <div class="staff-col-doc-sub">${Utils.escapeHtml(doc.title || '')}${doc.role ? ` · ${Utils.escapeHtml(doc.role)}` : ''}</div>
                                    </td>
                                    <td>
                                        <input type="text" class="form-input staff-col-pos-input" name="pos_${doc.id}" value="${Utils.escapeHtml(posVal || '')}" placeholder="VD: Phó TP.KHTH">
                                    </td>
                                    <td>
                                        <select class="form-select staff-col-grade-select" name="open_${doc.id}" aria-label="Cột mổ mở ${Utils.escapeHtml(doc.name || '')}">
                                            ${colOptions.map(o => `<option value="${o.v}" ${(c.open || '') === o.v ? 'selected' : ''}>${o.l}</option>`).join('')}
                                        </select>
                                    </td>
                                    <td>
                                        <select class="form-select staff-col-grade-select" name="lap_${doc.id}" aria-label="Cột mổ nội soi ${Utils.escapeHtml(doc.name || '')}">
                                            ${colOptions.map(o => `<option value="${o.v}" ${(c.lap || '') === o.v ? 'selected' : ''}>${o.l}</option>`).join('')}
                                        </select>
                                    </td>
                                    <td class="text-center">
                                        <input type="checkbox" class="staff-col-robot-chk" name="robot_${doc.id}" ${c.robot ? 'checked' : ''} aria-label="Chứng chỉ Robot ${Utils.escapeHtml(doc.name || '')}">
                                    </td>
                                </tr>`;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Đóng</button>
                    <button type="submit" class="btn btn-primary" id="btn-save-surgical-cols">Lưu xếp cột ${Utils.escapeHtml(targetYear)}</button>
                </div>
            </form>
        `);
    },

    createNewColumnYear() {
        const years = this._getAvailableColumnYears().map(Number);
        const suggested = String((years[0] || new Date().getFullYear()) + 1);
        const input = window.prompt('Nhập năm muốn tạo bảng xếp cột mới (4 chữ số):', suggested);
        if (!input) return;
        const yr = input.trim();
        if (!/^\d{4}$/.test(yr) || Number(yr) < 2020 || Number(yr) > 2100) {
            Toast.error('Năm không hợp lệ (2020–2100)');
            return;
        }
        const schedules = this._getColumnSchedules();
        if (!schedules[yr]) {
            const sourceYear = this._columnModalYear || this._getActiveColumnYear() || String(years[0] || '2026');
            const sourceCols = schedules[sourceYear]?.columns || {};
            const clonedCols = {};
            Object.entries(sourceCols).forEach(([k, v]) => {
                clonedCols[k] = { ...v };
            });
            const nextSchedules = {
                ...schedules,
                [yr]: {
                    year: Number(yr),
                    noticeRef: '',
                    noticeDate: `${yr}-01-01`,
                    regulationRef: schedules[sourceYear]?.regulationRef || 'QĐ 1073/QĐ-BVBD (09/06/2025)',
                    columns: clonedCols
                }
            };
            this._columnSchedules = nextSchedules;
        }
        this._columnModalYear = yr;
        this.openSurgicalColumnsModal(yr);
    },

    async saveSurgicalColumnsModal(e) {
        e.preventDefault();
        const form = e.target;
        const year = String(form.querySelector('#staff-modal-col-year')?.value || this._columnModalYear || this._getActiveColumnYear());
        const noticeRef = String(form.querySelector('input[name="noticeRef"]')?.value || '').trim();
        const noticeDate = String(form.querySelector('input[name="noticeDate"]')?.value || '').trim();
        const regulationRef = String(form.querySelector('input[name="regulationRef"]')?.value || '').trim();
        const columns = {};
        form.querySelectorAll('tr[data-col-staff-id]').forEach(tr => {
            const sid = String(tr.getAttribute('data-col-staff-id') || '');
            if (!sid) return;
            const openVal = String(tr.querySelector(`select[name="open_${sid}"]`)?.value || '').trim();
            const lapVal = String(tr.querySelector(`select[name="lap_${sid}"]`)?.value || '').trim();
            const robotVal = Boolean(tr.querySelector(`input[name="robot_${sid}"]`)?.checked);
            const posVal = String(tr.querySelector(`input[name="pos_${sid}"]`)?.value || '').trim();
            if (openVal || lapVal || robotVal || posVal) {
                const entry = { open: openVal, lap: lapVal, robot: robotVal };
                if (posVal) entry.positionNote = posVal;
                columns[sid] = entry;
            }
        });

        const btn = form.querySelector('#btn-save-surgical-cols');
        if (btn) btn.disabled = true;
        try {
            const token = typeof Auth !== 'undefined' && typeof Auth.getToken === 'function' ? Auth.getToken() : '';
            const headers = { 'Content-Type': 'application/json' };
            if (token) headers.Authorization = `Bearer ${token}`;
            const resp = await fetch(`/api/staff/surgical-columns/${encodeURIComponent(year)}`, {
                method: 'PUT',
                headers,
                body: JSON.stringify({ noticeRef, noticeDate, regulationRef, columns })
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || !data.ok) {
                throw new Error(data.error || `HTTP ${resp.status}`);
            }
            this._syncColumnCacheFromResponse(data);
            this._columnModalYear = year;
            Modal.close();
            App.renderCurrentPage();
            Toast.success(`Đã lưu bảng xếp cột phẫu thuật năm ${year}`);
        } catch (err) {
            Toast.error(`Không thể lưu xếp cột: ${err.message || err}`);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    _cleanDialPhone(raw) {
        const clean = String(raw || '').replace(/[^\d+]/g, '');
        return clean.replace(/\+/g, '').length >= 8 ? clean : '';
    },

    toggleMobileSearch() {
        this._mobileSearchOpen = !this._mobileSearchOpen;
        App.renderCurrentPage();
        if (this._mobileSearchOpen) {
            setTimeout(() => {
                const input = document.getElementById('stf-mobile-search-input');
                if (input) input.focus();
            }, 40);
        }
    },

    openMobileAddForTab() {
        if (this.activeTab === 'external') {
            this.openExternalForm();
        } else if (this.activeTab === 'teams') {
            this.openTeamForm();
        } else {
            this.openForm();
        }
    },

    render() {
        const isAdmin = !!(Auth.getSession() && Auth.getSession().isAdmin);
        const searchBarOpen = !!(this._mobileSearchOpen || this.searchQuery);
        return `
        <div id="staff-page" class="stf-page">
        <div class="page-header">
            <div>
                <h1 class="page-title">Nhân sự</h1>
                <p class="page-subtitle">Quản lý nhân viên khoa Phẫu thuật Đại trực tràng</p>
            </div>
            <div class="staff-toolbar">
                ${isAdmin ? `<button class="export-btn" onclick="StaffPage.exportExcel()" title="Xuất danh sách nhân sự">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
                    Xuất Excel
                </button>` : ''}
            </div>
            <div class="stf-mobile-hdr-tools">
                ${(this.activeTab === 'internal' || this.activeTab === 'external') ? `<button type="button" class="stf-mobile-icon-btn ${searchBarOpen ? 'is-active' : ''}" id="stf-mobile-search-btn" onclick="StaffPage.toggleMobileSearch()" aria-label="Tìm kiếm nhân sự" title="Tìm kiếm">${this._ico('search', 18)}</button>` : ''}
                ${(isAdmin && this.activeTab !== 'departed') ? `<button type="button" class="stf-mobile-add-btn" id="stf-mobile-add-btn" onclick="StaffPage.openMobileAddForTab()" aria-label="Thêm nhân sự" title="Thêm mới">＋</button>` : ''}
                <button type="button" class="stf-mobile-icon-btn" id="stf-mobile-more-btn" onclick="StaffPage.openMobileToolsSheet()" aria-label="Tiện ích và phân mục nhân sự" title="Tiện ích">⋮</button>
            </div>
        </div>

        ${(this.activeTab === 'internal' || this.activeTab === 'external') ? `
        <div class="stf-mobile-search-bar ${searchBarOpen ? 'is-open' : ''}">
            <input type="text" id="stf-mobile-search-input" class="stf-mobile-search-input" aria-label="Tìm kiếm nhân sự" placeholder="${this.activeTab === 'external' ? 'Tìm BS ngoài khoa...' : 'Tìm họ tên, SĐT, vai trò...'}" value="${Utils.escapeHtml(this.searchQuery)}" oninput="StaffPage.search(this.value)">
            ${this.searchQuery ? `<button type="button" class="stf-mobile-search-clear" onclick="StaffPage.clearSearch()" aria-label="Xóa tìm kiếm">✕</button>` : ''}
        </div>` : ''}

        <div class="staff-subtabs">
            <button class="staff-subtab ${this.activeTab === 'internal' ? 'active' : ''}" onclick="StaffPage.switchTab('internal')">
                ${this._ico('users', 15)} Nhân viên khoa <span class="staff-subtab-count">${Store.getActiveStaff().length}</span>
            </button>
            <button class="staff-subtab ${this.activeTab === 'external' ? 'active' : ''}" onclick="StaffPage.switchTab('external')">
                ${this._ico('stethoscope', 15)} BS ngoài khoa <span class="staff-subtab-count">${Store.getAll('externalDoctors').length}</span>
            </button>
            <button class="staff-subtab ${this.activeTab === 'departed' ? 'active' : ''}" onclick="StaffPage.switchTab('departed')">
                ${this._ico('upload', 15)} Rời khoa <span class="staff-subtab-count">${(Store.getAll('departedStaff') || []).length}</span>
            </button>
            <button class="staff-subtab ${this.activeTab === 'teams' ? 'active' : ''}" onclick="StaffPage.switchTab('teams')">
                ${this._ico('sliders', 15)} Các tổ đặc trách <span class="staff-subtab-count">${(Store.getAll('specialTeams') || []).length}</span>
            </button>
        </div>

        ${ this.activeTab === 'internal' ? this.renderInternal()
          : this.activeTab === 'external' ? this.renderExternal()
          : this.activeTab === 'teams'    ? this.renderTeams()
          : this.renderDeparted() }
        </div>
        `;
    },

    switchTab(tab) {
        this.activeTab = tab;
        this.searchQuery = '';
        this.currentFilter = 'all';
        this._mobileSearchOpen = false;
        App.renderCurrentPage();
    },

    _renderRoleBadge(role) {
        if (!role) return '';
        if (role.includes('Trưởng khoa') && !role.includes('Phó')) {
            return `<span class="badge badge-chief">👑 ${role}</span>`;
        }
        if (role.includes('Phó trưởng khoa')) {
            return `<span class="badge badge-deputy">👑 ${role}</span>`;
        }
        if (role.includes('Điều dưỡng trưởng')) {
            return `<span class="badge badge-nurse-lead">👑 ${role}</span>`;
        }
        if (role.includes('Bác sĩ chính') || role.includes('BS chính')) {
            return `<span class="badge badge-primary">${role}</span>`;
        }
        if (role.includes('học viên') || role.includes('BSNT')) {
            return `<span class="badge badge-indigo">${role}</span>`;
        }
        if (role.includes('Điều dưỡng') || role.includes('ĐD')) {
            return `<span class="badge badge-teal">${role}</span>`;
        }
        if (role.includes('Hộ lý')) {
            return `<span class="badge badge-amber">${role}</span>`;
        }
        if (role.includes('Thư ký')) {
            return `<span class="badge badge-purple">${role}</span>`;
        }
        return `<span class="badge badge-primary">${role}</span>`;
    },

    clearSearch() {
        this.searchQuery = '';
        App.renderCurrentPage();
    },

    // ===== INTERNAL STAFF TAB =====
    renderInternal() {
        const allStaff = Utils.sortStaffByRole(Store.getAll('staff'));
        const staff = this.getFiltered();
        const session = Auth.getSession();
        const isAdmin = session?.isAdmin;
        const canEditCols = this._canEditSurgicalColumns(session);
        const myStaffId = session?.staffId;
        const today = this._dateStr(new Date());
        const schedules = this._getColumnSchedules();
        const availableYears = this._getAvailableColumnYears();
        const activeYear = this._getActiveColumnYear();
        const activeSched = schedules[activeYear] || {};
        const noticeBadgeText = activeSched.noticeRef ? `${activeSched.noticeRef}` : `Năm ${activeYear}`;

        const roleDefs = [
            { key: 'all', label: 'Tất cả' },
            { key: 'BCN', label: 'BCN khoa' },
            { key: 'Bác sĩ chính', label: 'BS chính' },
            { key: 'học viên', label: 'BS học viên' },
            { key: 'Điều dưỡng', label: 'ĐD' },
            { key: 'Hộ lý', label: 'Hộ lý' },
            { key: 'Thư ký', label: 'Thư ký' }
        ];

        const getCatStaff = (key) => {
            if (key === 'all') return allStaff;
            if (key === 'BCN') return allStaff.filter(s => s.role.includes('Trưởng khoa') || s.role.includes('Phó trưởng khoa') || s.role === 'Điều dưỡng trưởng');
            return allStaff.filter(s => s.role.includes(key));
        };

        return `
        <div class="staff-header-controls">
            <div class="staff-filters-scroll">
                <div class="staff-filters">
                    ${roleDefs.map(r => {
                        const cnt = getCatStaff(r.key).length;
                        return `<button class="filter-btn ${this.currentFilter === r.key ? 'active' : ''}" onclick="StaffPage.setFilter('${r.key}')">${r.label} (${cnt})</button>`;
                    }).join('')}
                </div>
            </div>
            <div class="staff-toolbar-mid">
                <div class="staff-col-year-bar">
                    <label for="staff-col-year-select" class="staff-col-year-lbl">Xếp cột:</label>
                    <select id="staff-col-year-select" class="staff-col-year-select" aria-label="Chọn năm xếp cột phẫu thuật" onchange="StaffPage.setColumnYear(this.value)">
                        ${availableYears.map(y => `<option value="${y}" ${y === activeYear ? 'selected' : ''}>${y}</option>`).join('')}
                    </select>
                    <span class="staff-col-notice-pill" title="${Utils.escapeHtml(activeSched.regulationRef || 'Bảng xếp cột phẫu thuật')}">${Utils.escapeHtml(noticeBadgeText)}</span>
                    ${canEditCols ? `<button type="button" class="btn btn-secondary btn-sm staff-col-config-btn" onclick="StaffPage.openSurgicalColumnsModal('${Utils.escapeHtml(activeYear)}')" title="Cấu hình &amp; tạo năm xếp cột phẫu thuật">${this._ico('clipboard', 14)} Xếp cột</button>` : ''}
                </div>
                <div class="search-box">
                    ${Utils.searchIcon()}
                    <input type="text" aria-label="Tìm kiếm nhân sự" placeholder="Tìm nhân sự, SĐT, vai trò..." value="${this.searchQuery}" oninput="StaffPage.search(this.value)" id="staff-search">
                    ${this.searchQuery ? `<button class="search-clear-btn" onclick="StaffPage.clearSearch()" aria-label="Xóa tìm kiếm" title="Xóa">✕</button>` : ''}
                </div>
                ${isAdmin ? `<button class="btn btn-primary btn-add-staff" onclick="StaffPage.openForm()">
                    ${Utils.plusIcon()} <span>Thêm</span>
                </button>` : ''}
            </div>
        </div>

        <!-- 1. DESKTOP VIEW: Bảng dữ liệu Y tế cao cấp (≥ 768px) -->
        <div class="card staff-table-card staff-desktop-view">
            <table class="staff-table">
                <thead>
                    <tr>
                        <th class="th-name">Họ tên</th>
                        <th class="th-dob">Ngày sinh</th>
                        <th class="th-title">Chức danh</th>
                        <th class="th-role">Vai trò</th>
                        <th class="th-surgical-col">Xếp cột PT (${Utils.escapeHtml(activeYear)})</th>
                        <th class="th-phone">Điện thoại</th>
                        <th class="th-email">Email</th>
                        <th class="th-action">Thao tác</th>
                    </tr>
                </thead>
                <tbody>
                    ${staff.length ? staff.map(s => {
                        const eff = this.getEffectiveStatus(s, today);
                        const colEntry = this._getStaffColumnEntry(s.id, activeYear);
                        const posNote = String(s.positionNote || colEntry?.positionNote || '').trim();
                        return `
                        <tr>
                            <td>
                                <div class="staff-name-cell">
                                    ${Utils.renderAvatar(s, 'sm')}
                                    <div class="staff-name-col">
                                        <span class="staff-fullname">${s.name}</span>
                                        ${posNote ? `<span class="staff-position-sub">${Utils.escapeHtml(posNote)}</span>` : ''}
                                        ${eff.status !== 'active' ? `<span class="staff-status-inline-tag ${eff.status}">${STAFF_STATUSES[eff.status]?.abbr || ''}</span>` : ''}
                                    </div>
                                </div>
                            </td>
                            <td class="td-muted-sm">${s.dob ? Utils.formatDate(s.dob) : '—'}</td>
                            <td class="td-title-cell">${s.title || '—'}</td>
                            <td>${this._renderRoleBadge(s.role)}</td>
                            <td class="td-surgical-col">${this._renderSurgicalColumnBadge(s.id, activeYear, false)}</td>
                            <td>
                                ${s.phone ? `<a href="tel:${s.phone}" class="staff-contact-link phone" title="Gọi ${s.phone}">
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                                    <span>${s.phone}</span>
                                </a>` : '<span class="td-muted">—</span>'}
                            </td>
                            <td>
                                ${s.email ? `<a href="mailto:${s.email}" class="staff-contact-link email" title="Gửi mail ${s.email}">
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                                    <span>${s.email}</span>
                                </a>` : '<span class="td-muted">—</span>'}
                            </td>
                            <td>
                                <div class="staff-actions">
                                    ${isAdmin ? `
                                    <button class="btn-icon" onclick="StaffPage.openForm(${s.id})" title="Sửa" aria-label="Sửa">${Utils.editIcon()}</button>
                                    <button class="btn-icon btn-danger-icon" onclick="StaffPage.delete(${s.id})" title="Chuyển rời khoa" aria-label="Rời khoa">${Utils.deleteIcon()}</button>
                                    ` : (s.id === myStaffId ? `
                                    <button class="btn-icon" onclick="StaffPage.openContactForm(${s.id})" title="Cập nhật SĐT / Email">${Utils.editIcon()}</button>
                                    ` : '')}
                                </div>
                            </td>
                        </tr>`;
                    }).join('') : `<tr><td colspan="8"><div class="empty-state"><p>Không tìm thấy nhân sự</p></div></td></tr>`}
                </tbody>
            </table>
        </div>

        <!-- 2. MOBILE VIEW: Danh sách Thẻ nhân sự Hiện đại (< 768px) -->
        <div class="staff-mobile-cards mobile-only">
            ${staff.length ? staff.map(s => {
                const eff = this.getEffectiveStatus(s, today);
                const dial = this._cleanDialPhone(s.phone);
                const colEntry = this._getStaffColumnEntry(s.id, activeYear);
                const posNote = String(s.positionNote || colEntry?.positionNote || '').trim();
                return `
                <div class="staff-card-item stf-dir-card" role="button" tabindex="0" data-stf-card="${s.id}" onclick="StaffPage.openMobileStaffSheet(${s.id}, 'internal')">
                    <div class="stf-dir-avatar">${Utils.renderAvatar(s, 'md')}</div>
                    <div class="stf-dir-main">
                        <div class="stf-dir-line1">
                            <span class="stf-dir-name">${Utils.escapeHtml(s.name)}</span>
                            ${eff.status !== 'active' ? `<span class="staff-card-status-badge ${eff.status}">${STAFF_STATUSES[eff.status]?.abbr || ''}</span>` : ''}
                        </div>
                        <div class="stf-dir-line2">
                            ${s.title ? `<span class="stf-dir-title">${Utils.escapeHtml(s.title)}</span>` : ''}
                            ${this._renderRoleBadge(s.role)}
                            ${this._renderSurgicalColumnBadge(s.id, activeYear, true)}
                        </div>
                        ${posNote ? `<div class="stf-dir-subtxt">${Utils.escapeHtml(posNote)}</div>` : ''}
                    </div>
                    <div class="stf-dir-actions">
                        ${dial ? `<a href="tel:${dial}" class="stf-call-btn" onclick="event.stopPropagation()" aria-label="Gọi ${Utils.escapeHtml(s.name)}" title="Gọi ${Utils.escapeHtml(s.phone)}">${this._ico('phone', 16)}</a>` : ''}
                        <span class="stf-dir-chevron" aria-hidden="true">›</span>
                    </div>
                </div>`;
            }).join('') : `<div class="empty-state"><p>Không tìm thấy nhân sự</p></div>`}
        </div>
        `;
    },

    // ===== EXTERNAL DOCTORS TAB =====
    renderExternal() {
        const doctors = Store.getAll('externalDoctors') || [];
        const isAdmin = Auth.getSession()?.isAdmin;

        // Apply search filter (diacritic-insensitive)
        let filtered = doctors;
        if (this.searchQuery) {
            const q = this._normalize(this.searchQuery);
            filtered = doctors.filter(d => this._normalize(d.name).includes(q) || this._normalize(d.department || '').includes(q) || this._normalize(d.position || '').includes(q));
        }

        return `
        <div class="staff-header-controls">
            <div class="staff-filters">
                <span class="guest-staff-note">Danh sách bác sĩ ngoài khoa hỗ trợ phẫu thuật (${filtered.length})</span>
            </div>
            <div class="staff-toolbar-mid">
                <div class="search-box">
                    ${Utils.searchIcon()}
                    <input type="text" aria-label="Tìm kiếm bác sĩ ngoài khoa" placeholder="Tìm BS ngoài khoa..." value="${this.searchQuery}" oninput="StaffPage.search(this.value)" id="staff-search">
                    ${this.searchQuery ? `<button class="search-clear-btn" onclick="StaffPage.clearSearch()" aria-label="Xóa tìm kiếm" title="Xóa">✕</button>` : ''}
                </div>
                ${isAdmin ? `<button class="btn btn-primary btn-add-staff" onclick="StaffPage.openExternalForm()">
                    ${Utils.plusIcon()} <span>Thêm BS</span>
                </button>` : ''}
            </div>
        </div>

        <!-- Desktop Table -->
        <div class="card staff-table-card staff-desktop-view">
            <table class="staff-table">
                <thead>
                    <tr>
                        <th class="th-stt">STT</th>
                        <th class="th-name">Họ tên</th>
                        <th class="th-title">Học vị</th>
                        <th class="th-role">Chức vụ</th>
                        <th class="th-dept">Khoa / Phòng</th>
                        <th>Ghi chú</th>
                        ${isAdmin ? '<th class="th-action">Thao tác</th>' : ''}
                    </tr>
                </thead>
                <tbody>
                    ${filtered.length ? filtered.map((d, idx) => `
                    <tr>
                        <td class="td-center-muted">${idx + 1}</td>
                        <td>
                            <div class="staff-name-cell">
                                ${Utils.renderAvatar(d, 'sm', { departed: true })}
                                <span class="staff-fullname">${d.name}</span>
                            </div>
                        </td>
                        <td class="td-title-cell">${d.title || '—'}</td>
                        <td><span class="badge badge-primary">${d.position || '—'}</span></td>
                        <td class="td-secondary">${d.department || '—'}</td>
                        <td class="td-muted-sm">${d.note || '—'}</td>
                        ${isAdmin ? `<td>
                            <div class="staff-actions">
                                <button class="btn-icon" onclick="StaffPage.openExternalForm(${d.id})" title="Sửa">${Utils.editIcon()}</button>
                                <button class="btn-icon btn-danger-icon" onclick="StaffPage.deleteExternal(${d.id})" title="Xoá">${Utils.deleteIcon()}</button>
                            </div>
                        </td>` : ''}
                    </tr>`).join('') : `<tr><td colspan="${isAdmin ? 7 : 6}"><div class="empty-state"><p>Chưa có BS ngoài khoa</p></div></td></tr>`}
                </tbody>
            </table>
        </div>

        <!-- Mobile Cards -->
        <div class="staff-mobile-cards mobile-only">
            ${filtered.length ? filtered.map(d => {
                const dial = this._cleanDialPhone(d.phone);
                const subText = [d.title, d.department || d.position].filter(Boolean).join(' · ') || 'Bác sĩ ngoài khoa';
                return `
            <div class="staff-card-item stf-dir-card" role="button" tabindex="0" data-stf-ext="${d.id}" onclick="StaffPage.openMobileStaffSheet(${d.id}, 'external')">
                <div class="stf-dir-avatar">${Utils.renderAvatar(d, 'md', { departed: true })}</div>
                <div class="stf-dir-main">
                    <div class="stf-dir-line1">
                        <span class="stf-dir-name">${Utils.escapeHtml(d.name)}</span>
                        ${d.position ? `<span class="badge badge-primary">${Utils.escapeHtml(d.position)}</span>` : ''}
                    </div>
                    <div class="stf-dir-line2">
                        <span class="stf-dir-subtxt">${Utils.escapeHtml(subText)}</span>
                    </div>
                </div>
                <div class="stf-dir-actions">
                    ${dial ? `<a href="tel:${dial}" class="stf-call-btn" onclick="event.stopPropagation()" aria-label="Gọi ${Utils.escapeHtml(d.name)}" title="Gọi ${Utils.escapeHtml(d.phone)}">${this._ico('phone', 16)}</a>` : ''}
                    <span class="stf-dir-chevron" aria-hidden="true">›</span>
                </div>
            </div>`;
            }).join('') : `<div class="empty-state"><p>Chưa có BS ngoài khoa</p></div>`}
        </div>
        `;
    },


    // Determine effective status — check per-day entries first, then staff object fallback
    getEffectiveStatus(staff, today) {
        // Priority: per-day staffStatuses entries
        const entries = Store.getAll('staffStatuses') || [];
        const dayEntry = entries.find(e => e.staffId === staff.id && e.date === today);
        if (dayEntry && dayEntry.status !== 'active') {
            // Find the range this belongs to
            const range = this._findStatusRange(staff.id, today, entries);
            return { status: dayEntry.status, fromDate: range.from, toDate: range.to };
        }
        // Fallback: staff object (legacy data)
        if (staff.statusType && staff.statusType !== 'active' && staff.statusFrom && staff.statusTo) {
            if (today >= staff.statusFrom && today <= staff.statusTo) {
                return { status: staff.statusType, fromDate: staff.statusFrom, toDate: staff.statusTo };
            }
        }
        return { status: 'active', fromDate: null, toDate: null };
    },

    // Find contiguous date range for same status
    _findStatusRange(staffId, dateStr, entries) {
        const staffEntries = entries.filter(e => e.staffId === staffId);
        const target = staffEntries.find(e => e.date === dateStr);
        if (!target) return { from: dateStr, to: dateStr };
        const status = target.status;
        let from = dateStr, to = dateStr;
        // Expand backward
        let d = new Date(dateStr);
        while (true) {
            d.setDate(d.getDate() - 1);
            const ds = this._dateStr(d);
            const e = staffEntries.find(x => x.date === ds && x.status === status);
            if (e) from = ds; else break;
        }
        // Expand forward
        d = new Date(dateStr);
        while (true) {
            d.setDate(d.getDate() + 1);
            const ds = this._dateStr(d);
            const e = staffEntries.find(x => x.date === ds && x.status === status);
            if (e) to = ds; else break;
        }
        return { from, to };
    },

    _dateStr(d) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    fmtDate(d) {
        if (!d) return '';
        const parts = d.split('-');
        return `${parts[2]}/${parts[1]}`;
    },

    getFiltered() {
        let staff = Store.getAll('staff');
        if (this.currentFilter === 'BCN') {
            staff = staff.filter(s => s.role.includes('Trưởng khoa') || s.role.includes('Phó trưởng khoa') || s.role === 'Điều dưỡng trưởng');
        } else if (this.currentFilter !== 'all') {
            staff = staff.filter(s => s.role.includes(this.currentFilter));
        }
        if (this.searchQuery) {
            const q = this._normalize(this.searchQuery);
            staff = staff.filter(s => this._normalize(s.name).includes(q) || this._normalize(s.role).includes(q));
        }
        return Utils.sortStaffByRole(staff);
    },

    setFilter(f) { this.currentFilter = f; App.renderCurrentPage(); },

    _composing: false,
    _searchTimer: null,

    search(q) {
        if (this._composing) {
            clearTimeout(this._searchTimer);
            return;
        }
        this.searchQuery = q;
        clearTimeout(this._searchTimer);
        this._searchTimer = setTimeout(() => App.renderCurrentPage(), 300);
    },

    _normalize(str) {
        return str.toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D');
    },

    openStatusForm(id) {
        if (!Auth.getSession()?.isAdmin) return;
        const s = Store.getById('staff', id);
        if (!s) return;
        const today = this._dateStr(new Date());

        // Get existing status entries for this staff
        const entries = (Store.getAll('staffStatuses') || []).filter(e => e.staffId === id && e.status !== 'active');
        // Group consecutive same-status entries into ranges
        const ranges = this._groupStatusRanges(entries);

        const historyHtml = ranges.length ? `
            <div class="status-history-container">
                <label class="form-label">📋 Lịch sử trạng thái</label>
                <div class="status-history-scroll">
                    ${ranges.map(r => {
            return `<div class="status-history-row" style="background:${StaffPage._statusColor(r.status)}15">
                            <div class="status-history-text">
                                <b>${StaffPage._statusLabel(r.status)}</b>
                                <span class="status-history-dates">${StaffPage.fmtDate(r.from)} → ${StaffPage.fmtDate(r.to)}</span>
                                ${r.note ? `<span class="status-history-note">"${r.note}"</span>` : ''}
                            </div>
                            <button type="button" class="btn-icon" onclick="StaffPage.deleteStatusRange(${id},'${r.from}','${r.to}')" title="Xoá">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                            </button>
                        </div>`;
        }).join('')}
                </div>
            </div>` : '';

        Modal.open(`Cập nhật trạng thái — ${s.name}`, `
            <form onsubmit="StaffPage.saveStatus(event, ${id})">
                ${historyHtml}
                <div style="${ranges.length ? 'border-top:1px solid var(--border);padding-top:12px;margin-top:4px' : ''}">
                    <label class="form-label" style="margin-bottom:6px">${ranges.length ? '➕ Thêm trạng thái mới' : 'Trạng thái'}</label>
                    <div class="form-group">
                        <select class="form-select" name="statusType" id="status-type-select" onchange="StaffPage.toggleDateFields()">
                            ${Object.entries(STAFF_STATUSES).map(([key, val]) =>
            `<option value="${key}" ${key === 'active' ? 'selected' : ''}>${val.icon} ${val.label}</option>`
        ).join('')}
                        </select>
                    </div>
                    <div id="status-date-fields" style="display:none">
                        <div class="form-row">
                            <div class="form-group">
                                <label class="form-label">Từ ngày</label>
                                <input class="form-input" type="date" name="statusFrom" value="${today}">
                            </div>
                            <div class="form-group">
                                <label class="form-label">Đến ngày</label>
                                <input class="form-input" type="date" name="statusTo" value="${today}">
                            </div>
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Ghi chú</label>
                        <input class="form-input" name="statusNote" placeholder="Lý do nghỉ, nơi công tác...">
                    </div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="submit" class="btn btn-primary">${ranges.length ? 'Thêm trạng thái' : 'Cập nhật'}</button>
                </div>
            </form>
        `);
    },

    _statusColor(status) {
        const map = { active: '#22c55e', leave: '#eab308', sick: '#ef4444', business: '#a855f7', dayoff: '#3b82f6' };
        return map[status] || '#22c55e';
    },

    // Group per-day entries into contiguous date ranges with same status
    _groupStatusRanges(entries) {
        if (!entries.length) return [];
        const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
        const ranges = [];
        let current = { status: sorted[0].status, from: sorted[0].date, to: sorted[0].date, note: sorted[0].note || '' };
        for (let i = 1; i < sorted.length; i++) {
            const e = sorted[i];
            const prevDate = new Date(current.to);
            prevDate.setDate(prevDate.getDate() + 1);
            const nextDay = this._dateStr(prevDate);
            if (e.status === current.status && e.date === nextDay) {
                current.to = e.date;
            } else {
                ranges.push(current);
                current = { status: e.status, from: e.date, to: e.date, note: e.note || '' };
            }
        }
        ranges.push(current);
        return ranges;
    },

    toggleDateFields() {
        const sel = document.getElementById('status-type-select');
        const fields = document.getElementById('status-date-fields');
        if (sel && fields) {
            fields.style.display = sel.value === 'active' ? 'none' : '';
        }
    },

    // Save status as per-day entries in staffStatuses[]
    saveStatus(e, id) {
        if (!Auth.getSession()?.isAdmin) return;
        e.preventDefault();
        const f = new FormData(e.target);
        const statusType = f.get('statusType');
        const note = f.get('statusNote') || '';
        const today = this._dateStr(new Date());

        if (statusType === 'active') {
            // Clear all per-day entries for this staff
            let entries = [...(Store.getAll('staffStatuses') || [])];
            entries = entries.filter(e => e.staffId !== id);
            Store.replaceCollection('staffStatuses', entries);
            Store.syncStaffLegacyStatus(id, today);
        } else {
            const fromDate = f.get('statusFrom');
            const toDate = f.get('statusTo');
            if (!fromDate || !toDate || fromDate > toDate) {
                Toast.warning('Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc');
                return;
            }

            // Generate per-day entries
            let entries = [...(Store.getAll('staffStatuses') || [])];
            const d = new Date(fromDate);
            const end = new Date(toDate);
            while (d <= end) {
                const ds = this._dateStr(d);
                const idx = entries.findIndex(e => e.staffId === id && e.date === ds);
                const entry = { staffId: id, date: ds, status: statusType, note };
                if (idx !== -1) {
                    entries[idx] = entry;
                } else {
                    entries.push(entry);
                }
                d.setDate(d.getDate() + 1);
            }
            Store.replaceCollection('staffStatuses', entries);
            Store.syncStaffLegacyStatus(id, today);
        }

        Store.saveCollections(['staffStatuses', 'staff']);
        Modal.close();
        App.renderCurrentPage();
        Toast.success('Đã cập nhật trạng thái');
    },

    // Delete a status range
    deleteStatusRange(staffId, fromDate, toDate) {
        let entries = [...(Store.getAll('staffStatuses') || [])];
        entries = entries.filter(e => !(e.staffId === staffId && e.date >= fromDate && e.date <= toDate));
        Store.replaceCollection('staffStatuses', entries);
        Store.syncStaffLegacyStatus(staffId, this._dateStr(new Date()));
        Store.saveCollections(['staffStatuses', 'staff']);
        // Refresh form
        this.openStatusForm(staffId);
        Toast.success('Đã xoá trạng thái');
    },

    openForm(id) {
        if (!Auth.getSession()?.isAdmin) return;
        const s = id ? Store.getById('staff', id) : null;
        const title = s ? 'Chỉnh sửa nhân sự' : 'Thêm nhân sự mới';
        Modal.open(title, `
            <form id="staff-form" onsubmit="StaffPage.save(event, ${id || 0})">
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Họ tên</label>
                        <input class="form-input" name="name" value="${s?.name || ''}" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Ngày sinh</label>
                        <input class="form-input" type="date" name="dob" value="${s?.dob || ''}">
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Giới tính</label>
                        <select class="form-select" name="gender">
                            <option value="">-- Chọn --</option>
                            <option value="Nam" ${s?.gender === 'Nam' ? 'selected' : ''}>Nam</option>
                            <option value="Nữ" ${s?.gender === 'Nữ' ? 'selected' : ''}>Nữ</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Chức danh</label>
                        <input class="form-input" name="title" value="${s?.title || ''}" required placeholder="BS., ThS. BS, CN. ĐD...">
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Vai trò</label>
                        <select class="form-select" name="role">
                            ${'BS Trưởng khoa,BS Phó trưởng khoa,Bác sĩ chính,Bác sĩ học viên,Điều dưỡng trưởng,Điều dưỡng,Hộ lý,Thư ký'.split(',').map(r =>
            `<option value="${r}" ${s?.role === r ? 'selected' : ''}>${r}</option>`
        ).join('')}
                        </select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Điện thoại</label>
                        <input class="form-input" name="phone" value="${s?.phone || ''}" placeholder="0901234567">
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Email</label>
                        <input class="form-input" type="email" name="email" value="${s?.email || ''}" placeholder="nguyenvana@binhdan.vn">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Chức vụ kiêm nhiệm (nếu có)</label>
                        <input class="form-input" name="positionNote" value="${Utils.escapeHtml(s?.positionNote || '')}" placeholder="VD: Phó Trưởng phòng Điều hành (P.KHTH)">
                    </div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="submit" class="btn btn-primary">${s ? 'Cập nhật' : 'Thêm mới'}</button>
                </div>
            </form>
        `);
    },

    save(e, id) {
        if (!Auth.getSession()?.isAdmin) return;
        e.preventDefault();
        const form = new FormData(e.target);
        const data = {
            name: form.get('name'),
            dob: form.get('dob') || '',
            gender: form.get('gender') || '',
            title: form.get('title'),
            role: form.get('role'),
            phone: form.get('phone'),
            email: form.get('email'),
            positionNote: String(form.get('positionNote') || '').trim()
        };

        if (id) {
            // Update existing staff
            Store.update('staff', id, data);
            // Update account info
            Auth.updateAccount(id, data);
            Modal.close();
            App.renderCurrentPage();
        } else {
            // Add new staff
            data.status = 'active';
            data.color = Utils.randomColor();
            data.statusType = 'active';
            const newStaff = Store.add('staff', data);
            // Auto-create account
            const cred = Auth.addAccount(newStaff);
            Modal.close();
            App.renderCurrentPage();
            // Show account info
            Toast.success(`Tài khoản: <strong>${cred.username}</strong><br>Mật khẩu: <strong>${cred.password}</strong>`, 'Đã tạo nhân sự mới');
        }
    },

    async delete(id) {
        if (!Auth.getSession()?.isAdmin) return;
        const s = Store.getById('staff', id);
        if (!s) return;
        const confirmed = await Confirm.show({
            title: 'Chuyển nhân sự rời khoa',
            message: `Bạn có chắc chắn muốn chuyển <strong>${s.name}</strong> vào danh sách rời khoa?<br>Tài khoản đăng nhập sẽ bị vô hiệu hoá.<br><em>Có thể khôi phục sau.</em>`,
            icon: '📤',
            type: 'danger',
            confirmText: 'Chuyển rời khoa',
            cancelText: 'Giữ lại'
        });
        if (confirmed) {
            // Move to departedStaff
            const departed = { ...s, departedDate: this._dateStr(new Date()) };
            if (!Store._data.departedStaff) Store._data.departedStaff = [];
            if (!Store._data.nextIds.departedStaff) Store._data.nextIds.departedStaff = 1;
            if (!Store._data.departedStaff.some(item => String(item.id) === String(s.id))) {
                Store._data.departedStaff.push(departed);
            }

            // Remove from active staff
            Store._data.staff = (Store._data.staff || []).filter(item => String(item.id) !== String(id));
            Store._deletedIds.add(id);

            // Save BOTH staff & departedStaff so server sync persists departedStaff
            Store.saveCollections(['staff', 'departedStaff']);

            // Disable account (server also auto-syncs departedStaff for any isAdmin)
            await Auth.disableAccount(id);
            Modal.close();
            App.renderCurrentPage();
            Toast.success(`Đã chuyển ${s.name} vào danh sách rời khoa`);
        }
    },

    // Restore departed staff back to active
    async restoreStaff(index) {
        if (!Auth.getSession()?.isAdmin) return;
        const departed = Store._data.departedStaff || [];
        if (index < 0 || index >= departed.length) return;
        const s = departed[index];
        const confirmed = await Confirm.show({
            title: 'Khôi phục nhân sự',
            message: `Khôi phục <strong>${s.name}</strong> vào danh sách nhân viên khoa?<br>Tài khoản đăng nhập sẽ được kích hoạt lại.`,
            icon: '♻️',
            type: 'primary',
            confirmText: 'Khôi phục',
            cancelText: 'Huỷ'
        });
        if (confirmed) {
            // Remove departedDate
            const restored = { ...s };
            delete restored.departedDate;
            // Add back to staff
            Store._data.staff.push(restored);
            // Remove from departed
            Store._data.departedStaff.splice(index, 1);
            Store.saveCollections(['staff', 'departedStaff']);
            // Re-enable account (server also auto-syncs staff restore for any isAdmin)
            await Auth.enableAccount(restored.id);
            Auth.refreshAccounts();
            App.renderCurrentPage();
            Toast.success(`Đã khôi phục ${s.name} vào nhân viên khoa`);
        }
    },

    // Permanently delete departed staff
    async deletePermanent(index) {
        if (!Auth.getSession()?.isAdmin) return;
        const departed = Store._data.departedStaff || [];
        if (index < 0 || index >= departed.length) return;
        const s = departed[index];
        const confirmed = await Confirm.show({
            title: 'Xóa vĩnh viễn',
            message: `Xóa vĩnh viễn <strong>${s.name}</strong>?<br>Hành động này không thể hoàn tác!`,
            icon: '🗑️',
            type: 'danger',
            confirmText: 'Xóa vĩnh viễn',
            cancelText: 'Giữ lại'
        });
        if (confirmed) {
            Store._data.departedStaff.splice(index, 1);
            Store.saveCollections(['departedStaff']);
            await Auth.disableAccount(s.id);
            App.renderCurrentPage();
            Toast.success(`Đã xóa vĩnh viễn ${s.name}`);
        }
    },

    // Render departed staff tab
    renderDeparted() {
        const departed = Store._data.departedStaff || [];
        const isAdmin = Auth.getSession()?.isAdmin;

        return `
        <div class="staff-header-controls">
            <div class="staff-filters">
                <span class="guest-staff-note">Nhân sự đã rời khoa (${departed.length}) — có thể khôi phục</span>
            </div>
        </div>

        <!-- Desktop Table -->
        <div class="card staff-table-card staff-desktop-view">
            <table class="staff-table">
                <thead>
                    <tr>
                        <th class="th-stt">STT</th>
                        <th class="th-name">Họ tên</th>
                        <th class="th-title">Chức danh</th>
                        <th class="th-role">Vai trò cũ</th>
                        <th>Ngày rời</th>
                        ${isAdmin ? '<th class="th-action-wide">Thao tác</th>' : ''}
                    </tr>
                </thead>
                <tbody>
                    ${departed.length ? departed.map((s, idx) => `
                    <tr class="departed-row">
                        <td class="departed-td-center">${idx + 1}</td>
                        <td>
                            <div class="staff-name-cell">
                                ${Utils.renderAvatar(s, 'sm', { departed: true })}
                                <span class="staff-fullname">${s.name}</span>
                            </div>
                        </td>
                        <td class="td-title-cell">${s.title || '—'}</td>
                        <td><span class="badge badge-departed">${s.role}</span></td>
                        <td class="td-muted-sm">${s.departedDate || '—'}</td>
                        ${isAdmin ? `<td>
                            <div class="staff-actions" style="gap:4px">
                                <button class="btn btn-sm btn-restore" onclick="StaffPage.restoreStaff(${idx})" title="Khôi phục">${this._ico('recycle', 14)} Khôi phục</button>
                                <button class="btn btn-sm btn-delete-perm" onclick="StaffPage.deletePermanent(${idx})" title="Xóa vĩnh viễn">${this._ico('trash', 14)} Xóa</button>
                            </div>
                        </td>` : ''}
                    </tr>`).join('') : `<tr><td colspan="6"><div class="empty-state"><p>Không có nhân sự rời khoa</p></div></td></tr>`}
                </tbody>
            </table>
        </div>

        <!-- Mobile Cards -->
        <div class="staff-mobile-cards mobile-only">
            ${departed.length ? departed.map((s, idx) => {
                const subText = [s.title, s.role, s.departedDate ? `Rời: ${s.departedDate}` : ''].filter(Boolean).join(' · ');
                return `
            <div class="staff-card-item stf-dir-card departed-card" role="button" tabindex="0" data-stf-dep="${idx}" onclick="StaffPage.openMobileStaffSheet(${idx}, 'departed')">
                <div class="stf-dir-avatar">${Utils.renderAvatar(s, 'md', { departed: true })}</div>
                <div class="stf-dir-main">
                    <div class="stf-dir-line1">
                        <span class="stf-dir-name">${Utils.escapeHtml(s.name)}</span>
                        <span class="badge badge-departed">Rời khoa</span>
                    </div>
                    <div class="stf-dir-line2">
                        <span class="stf-dir-subtxt">${Utils.escapeHtml(subText || 'Nhân sự đã rời khoa')}</span>
                    </div>
                </div>
                <div class="stf-dir-actions">
                    <span class="stf-dir-chevron" aria-hidden="true">›</span>
                </div>
            </div>`;
            }).join('') : `<div class="empty-state"><p>Không có nhân sự rời khoa</p></div>`}
        </div>
        `;
    },

    // ===== SELF-EDIT CONTACT (Phone & Email) =====
    openContactForm(id) {
        const session = Auth.getSession();
        if (!session || session.staffId !== id) return;
        const s = Store.getById('staff', id);
        if (!s) return;
        Modal.open(`Cập nhật liên lạc — ${s.name}`, `
            <form onsubmit="StaffPage.saveContact(event, ${id})">
                <div class="form-group">
                    <label class="form-label">Điện thoại</label>
                    <input class="form-input" name="phone" value="${s.phone || ''}" placeholder="0901234567">
                </div>
                <div class="form-group">
                    <label class="form-label">Email</label>
                    <input class="form-input" type="email" name="email" value="${s.email || ''}" placeholder="nguyenvana@binhdan.vn">
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="submit" class="btn btn-primary">Cập nhật</button>
                </div>
            </form>
        `);
    },

    saveContact(e, id) {
        const session = Auth.getSession();
        if (!session || session.staffId !== id) return;
        e.preventDefault();
        const form = new FormData(e.target);
        Store.update('staff', id, {
            phone: form.get('phone'),
            email: form.get('email')
        });
        Modal.close();
        App.renderCurrentPage();
    },

    // ===== EXTERNAL DOCTOR CRUD =====
    openExternalForm(id) {
        if (!Auth.getSession()?.isAdmin) return;
        const docs = Store.getAll('externalDoctors') || [];
        const d = id ? docs.find(x => x.id === id) : null;
        const title = d ? 'Chỉnh sửa BS ngoài khoa' : 'Thêm BS ngoài khoa';

        Modal.open(title, `
            <form onsubmit="StaffPage.saveExternal(event, ${id || 0})">
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Họ tên</label>
                        <input class="form-input" name="name" value="${d?.name || ''}" required>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Học vị</label>
                        <input class="form-input" name="title" value="${d?.title || ''}" placeholder="BSCKII, ThS,...">
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Chức vụ</label>
                        <input class="form-input" name="position" value="${d?.position || ''}" placeholder="Phó Giám đốc,...">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Khoa / Phòng</label>
                        <input class="form-input" name="department" value="${d?.department || ''}" placeholder="Ngoại Tiêu hoá,...">
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Ghi chú</label>
                    <input class="form-input" name="note" value="${d?.note || ''}" placeholder="Ghi chú thêm...">
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="submit" class="btn btn-primary">${d ? 'Cập nhật' : 'Thêm mới'}</button>
                </div>
            </form>
        `);
    },

    saveExternal(e, id) {
        if (!Auth.getSession()?.isAdmin) return;
        e.preventDefault();
        const form = new FormData(e.target);
        const data = {
            name: form.get('name'),
            title: form.get('title'),
            position: form.get('position'),
            department: form.get('department'),
            note: form.get('note')
        };
        if (id) {
            Store.update('externalDoctors', id, data);
        } else {
            data.color = Utils.randomColor();
            Store.add('externalDoctors', data);
        }
        Modal.close();
        App.renderCurrentPage();
    },

    async deleteExternal(id) {
        if (!Auth.getSession()?.isAdmin) return;
        const docs = Store.getAll('externalDoctors') || [];
        const d = docs.find(x => x.id === id);
        if (!d) return;
        const confirmed = await Confirm.delete(d.name);
        if (confirmed) {
            Store.remove('externalDoctors', id);
            App.renderCurrentPage();
            Toast.success(`Đã xóa BS ngoài khoa ${d.name}`);
        }
    },

    afterRender() {
        this._composing = false; // Reset in case compositionend never fired
        this._ensureColumnSchedulesLoaded();

        const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 768;
        const bindSearch = (el, shouldFocus) => {
            if (!el) return;
            el.addEventListener('compositionstart', () => { this._composing = true; });
            el.addEventListener('compositionend', (e) => {
                this._composing = false;
                this.search(e.target.value);
            });
            if (shouldFocus && this.searchQuery) {
                el.focus();
                el.setSelectionRange(el.value.length, el.value.length);
            }
        };
        bindSearch(document.getElementById('staff-search'), !isMobileViewport);
        bindSearch(document.getElementById('stf-mobile-search-input'), isMobileViewport && this._mobileSearchOpen);
    },

    exportExcel() {
        Utils.loadScript('xlsx')
            .then(() => this._doExportExcel())
            .catch(err => Toast.error('Không tải được thư viện Excel: ' + err.message));
    },

    _doExportExcel() {
        try {
            const wb = XLSX.utils.book_new();
            const staff = Utils.sortStaffByRole(Store.getAll('staff'));
            const external = Store.getAll('externalDoctors') || [];

            // Sheet 1: Internal staff
            const activeYear = this._getActiveColumnYear();
            const headers1 = ['STT', 'Họ tên', 'Ngày sinh', 'Giới tính', 'Chức danh', 'Vai trò', `Xếp cột PT (${activeYear})`, 'Cơ hữu', 'SĐT', 'Email', 'Ghi chú'];
            const data1 = [headers1];
            staff.forEach((s, i) => {
                data1.push([i + 1, s.name, s.dob ? Utils.formatDate(s.dob) : '', s.gender || '', s.title, s.role, this._formatSurgicalColumnExcel(s.id, activeYear), s.cơHữu ? 'Có' : 'Không', s.phone || '', s.email || '', s.note || '']);
            });
            const ws1 = XLSX.utils.aoa_to_sheet(data1);
            ws1['!cols'] = [{ wch: 5 }, { wch: 28 }, { wch: 14 }, { wch: 10 }, { wch: 12 }, { wch: 22 }, { wch: 18 }, { wch: 8 }, { wch: 14 }, { wch: 28 }, { wch: 20 }];
            XLSX.utils.book_append_sheet(wb, ws1, 'Nhan vien khoa');

            // Sheet 2: External doctors
            if (external.length > 0) {
                const headers2 = ['STT', 'Họ tên', 'Chức danh', 'Vị trí', 'Khoa/Phòng', 'Ghi chú'];
                const data2 = [headers2];
                external.forEach((d, i) => {
                    data2.push([i + 1, d.name, d.title, d.position || '', d.department || '', d.note || '']);
                });
                const ws2 = XLSX.utils.aoa_to_sheet(data2);
                ws2['!cols'] = [{ wch: 5 }, { wch: 28 }, { wch: 12 }, { wch: 18 }, { wch: 20 }, { wch: 20 }];
                XLSX.utils.book_append_sheet(wb, ws2, 'BS ngoai khoa');
            }

            // Blob-based download
            const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
            const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'DanhSach_NhanSu_KhoaPTDTT.xlsx';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 200);
            Toast.success('Đã xuất danh sách nhân sự thành công!');
        } catch (e) {
            console.error('Export Excel error:', e);
            Toast.error('Lỗi xuất Excel: ' + e.message);
        }
    },

    // ===== CÁC TỔ ĐẶC TRÁCH =====
    _orderTeamMembers(team, allStaff) {
        const leaderId = team && team.leaderId ? Number(team.leaderId) : null;
        const rawIds = Array.isArray(team?.members) ? team.members.map(Number).filter(n => Number.isFinite(n) && n > 0) : [];
        const uniqueIds = [];
        const seen = new Set();
        if (leaderId && Number.isFinite(leaderId) && allStaff.some(x => Number(x.id) === leaderId)) {
            uniqueIds.push(leaderId);
            seen.add(leaderId);
        }
        for (const id of rawIds) {
            if (!seen.has(id)) {
                uniqueIds.push(id);
                seen.add(id);
            }
        }
        return uniqueIds.map(sid => allStaff.find(x => Number(x.id) === sid)).filter(Boolean);
    },

    renderTeams() {
        const teams = (Store.getAll('specialTeams') || []).sort((a, b) => (a.order || 0) - (b.order || 0));
        const allStaff = Store.getAll('staff');
        const isAdmin = Auth.getSession()?.isAdmin;

        const memberHtml = (team) => {
            const ordered = this._orderTeamMembers(team, allStaff);
            if (!ordered.length) return '<span class="team-member-empty">Chưa có thành viên</span>';
            const leaderId = team.leaderId ? Number(team.leaderId) : null;
            return ordered.map(s => {
                const isLeader = Boolean(leaderId && Number(s.id) === leaderId);
                return `<div class="team-member-item${isLeader ? ' is-leader' : ''}">
                    ${Utils.renderAvatar(s, 'sm')}
                    <div class="team-member-info">
                        <div class="team-member-name-row">
                            <span class="team-member-name">${Utils.escapeHtml(s.name)}</span>
                            ${isLeader ? '<span class="team-leader-badge">Tổ trưởng</span>' : ''}
                        </div>
                        <span class="team-member-title">${Utils.escapeHtml(s.title || '')}</span>
                    </div>
                </div>`;
            }).join('');
        };

        const teamCards = teams.length ? teams.map(t => `
            <div class="team-card" data-team-id="${t.id}">
                <div class="team-card-header">
                    <div class="team-card-title-row">
                        <span class="team-card-icon">${t.icon || '🏷️'}</span>
                        <h3 class="team-card-name">${Utils.escapeHtml(t.name || '').replace(' &amp; ', '<br>&amp; ')}</h3>
                    </div>
                    ${isAdmin ? `<div class="team-card-actions">
                        <button class="btn-icon" onclick="StaffPage.openTeamForm(${t.id})" title="Sửa tổ">${Utils.editIcon()}</button>
                        <button class="btn-icon" onclick="StaffPage.deleteTeam(${t.id})" title="Xoá tổ">${Utils.deleteIcon()}</button>
                    </div>` : ''}
                </div>
                <div class="team-member-list">
                    ${memberHtml(t)}
                </div>
                ${t.note ? `<div class="team-card-note">📝 ${Utils.escapeHtml(t.note)}</div>` : ''}
            </div>
        `).join('') : `<div class="empty-state"><p>Chưa có tổ đặc trách nào</p></div>`;

        const teamMobileCards = teams.length ? teams.map(t => {
            const members = this._orderTeamMembers(t, allStaff);
            const leaderId = t.leaderId ? Number(t.leaderId) : null;
            const leader = leaderId ? (members.find(m => Number(m.id) === leaderId) || null) : null;
            const others = leader ? members.filter(m => Number(m.id) !== Number(leader.id)) : members;
            const namesLine = leader
                ? (`Tổ trưởng: ${leader.name}` + (others.length ? ` · ${others.map(m => m.name).join(', ')}` : ''))
                : (members.length ? members.map(m => m.name).join(', ') : 'Chưa có thành viên');
            const leadPhone = (leader ? this._cleanDialPhone(leader.phone) : '')
                || members.map(m => this._cleanDialPhone(m.phone)).find(Boolean);
            return `
            <div class="staff-card-item stf-dir-card" role="button" tabindex="0" data-stf-team="${t.id}" onclick="StaffPage.openMobileStaffSheet(${t.id}, 'team')">
                <div class="stf-dir-team-icon">${t.icon || '🏷️'}</div>
                <div class="stf-dir-main">
                    <div class="stf-dir-line1">
                        <span class="stf-dir-name">${Utils.escapeHtml(t.name)}</span>
                        <span class="badge badge-primary">${members.length} TV</span>
                    </div>
                    <div class="stf-dir-line2">
                        <span class="stf-dir-subtxt">${Utils.escapeHtml(namesLine)}</span>
                    </div>
                </div>
                <div class="stf-dir-actions">
                    ${leadPhone ? `<a href="tel:${leadPhone}" class="stf-call-btn" onclick="event.stopPropagation()" aria-label="Gọi phụ trách ${Utils.escapeHtml(t.name)}" title="Gọi Tổ trưởng / đầu mối tổ">${this._ico('phone', 16)}</a>` : ''}
                    <span class="stf-dir-chevron" aria-hidden="true">›</span>
                </div>
            </div>`;
        }).join('') : `<div class="empty-state"><p>Chưa có tổ đặc trách nào</p></div>`;

        return `
        <div class="team-page-header">
            <p class="team-page-desc">Các tổ nhân sự đặc trách theo từng mảng công tác của khoa</p>
            <div style="display:flex;gap:8px;align-items:center">
                <button class="btn btn-secondary" onclick="StaffPage.exportTeamImage()" title="Xuất hình danh sách các tổ">
                    ${this._ico('camera', 15)} Xuất hình
                </button>
                ${isAdmin ? `<button class="btn btn-primary" onclick="StaffPage.openTeamForm()">
                    ${Utils.plusIcon()} Thêm tổ
                </button>` : ''}
            </div>
        </div>
        <div class="team-grid staff-desktop-view" id="team-export-grid">${teamCards}</div>
        <div class="staff-mobile-cards mobile-only">${teamMobileCards}</div>
        `;
    },

    openTeamForm(id) {
        if (!Auth.getSession()?.isAdmin) return;
        const teams = Store.getAll('specialTeams') || [];
        const t = id ? teams.find(x => x.id === id) : null;
        const allStaff = Utils.sortStaffByRole(Store.getAll('staff'));
        const memberIds = (t?.members || []).map(Number);
        const currentLeaderId = t?.leaderId ? Number(t.leaderId) : null;

        const leaderOptions = `<option value="">— Chưa chỉ định —</option>` + allStaff.map(s =>
            `<option value="${s.id}" ${currentLeaderId === Number(s.id) ? 'selected' : ''}>${Utils.escapeHtml(s.title)} ${Utils.escapeHtml(s.name)} — ${Utils.escapeHtml(s.role)}</option>`
        ).join('');

        const staffOptions = allStaff.map(s =>
            `<option value="${s.id}" ${memberIds.includes(Number(s.id)) ? 'selected' : ''}>${Utils.escapeHtml(s.title)} ${Utils.escapeHtml(s.name)} — ${Utils.escapeHtml(s.role)}</option>`
        ).join('');

        const ICONS = ['🔬','📋','📅','🤝','🎨','📢','💻','🏥','📊','🔑','⚕️','📌','🩺'];
        const iconOptions = ICONS.map(ic =>
            `<option value="${ic}" ${(t?.icon || '') === ic ? 'selected' : ''}>${ic}</option>`
        ).join('');

        Modal.open(t ? 'Sửa tổ đặc trách' : 'Thêm tổ đặc trách', `
            <form onsubmit="StaffPage.saveTeam(event, ${id || 0})">
                <div class="form-row">
                    <div class="form-group" style="flex:0 0 80px">
                        <label class="form-label">Icon</label>
                        <select class="form-select" name="icon" id="team-icon-sel">${iconOptions}</select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Tên tổ</label>
                        <input class="form-input" name="name" value="${Utils.escapeHtml(t?.name || '')}" required placeholder="VD: Nghiên cứu khoa học">
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Tổ trưởng</label>
                    <select class="form-select" name="leaderId" id="team-leader-sel">${leaderOptions}</select>
                </div>
                <div class="form-group">
                    <label class="form-label">Thành viên <span style="color:var(--text-muted);font-weight:400">(giữ Ctrl/Cmd để chọn nhiều; Tổ trưởng tự động nằm trong tổ)</span></label>
                    <select class="form-select" name="members" id="team-members-sel" multiple size="8" style="height:auto">
                        ${staffOptions}
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">Ghi chú</label>
                    <textarea class="form-input" name="note" rows="4" placeholder="Ghi chú thêm nếu có..." style="resize:vertical">${Utils.escapeHtml(t?.note || '')}</textarea>
                </div>
                <div class="form-group">
                    <label class="form-label">Thứ tự hiển thị</label>
                    <input class="form-input" type="number" name="order" value="${t?.order || (teams.length + 1)}" min="1">
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="submit" class="btn btn-primary">${t ? 'Cập nhật' : 'Thêm tổ'}</button>
                </div>
            </form>
        `);
    },

    saveTeam(e, id) {
        if (!Auth.getSession()?.isAdmin) return;
        e.preventDefault();
        const form = new FormData(e.target);
        const leaderIdRaw = parseInt(form.get('leaderId'), 10);
        const leaderId = Number.isFinite(leaderIdRaw) && leaderIdRaw > 0 ? leaderIdRaw : null;
        const sel = document.getElementById('team-members-sel');
        let memberIds = sel
            ? Array.from(sel.selectedOptions).map(o => parseInt(o.value, 10)).filter(n => Number.isFinite(n) && n > 0)
            : [];
        memberIds = Array.from(new Set(memberIds));
        if (leaderId) {
            memberIds = [leaderId, ...memberIds.filter(x => x !== leaderId)];
        }
        const data = {
            name: String(form.get('name') || '').trim(),
            icon: form.get('icon') || '🏷️',
            leaderId,
            members: memberIds,
            note: form.get('note') || '',
            order: parseInt(form.get('order'), 10) || 1
        };
        if (id) {
            Store.update('specialTeams', id, data);
        } else {
            Store.add('specialTeams', data);
        }
        Store.saveCollections(['specialTeams']);
        Modal.close();
        App.renderCurrentPage();
        Toast.success(id ? 'Đã cập nhật tổ đặc trách' : 'Đã thêm tổ đặc trách mới');
    },

    async _loadExportAvatarDataUrl(staffId) {
        const sid = Number(staffId);
        if (!Number.isFinite(sid) || sid <= 0) return null;
        if (typeof STAFF_PHOTO_IDS === 'undefined' || !STAFF_PHOTO_IDS.has(sid)) return null;
        const photoVer = (typeof window !== 'undefined' && window.REQUIRED_VER) ? `?v=${window.REQUIRED_VER}` : '';
        const url = `img/staff/${sid}.webp${photoVer}`;
        return new Promise((resolve) => {
            let settled = false;
            const finish = (val) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(val);
            };
            const timer = setTimeout(() => finish(null), 5000);
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                try {
                    const nw = img.naturalWidth || img.width;
                    const nh = img.naturalHeight || img.height;
                    if (!nw || !nh) return finish(null);
                    const side = Math.min(nw, nh);
                    const sx = Math.round((nw - side) / 2);
                    const sy = nw === nh ? 0 : Math.round((nh - side) * 0.18);
                    const canvas = document.createElement('canvas');
                    canvas.width = 144;
                    canvas.height = 144;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return finish(null);
                    ctx.drawImage(img, sx, sy, side, side, 0, 0, 144, 144);
                    finish(canvas.toDataURL('image/png'));
                } catch (_err) {
                    finish(null);
                }
            };
            img.onerror = () => finish(null);
            img.src = url;
        });
    },

    async exportTeamImage() {
        const teams = (Store.getAll('specialTeams') || []).sort((a, b) => (a.order || 0) - (b.order || 0));
        const allStaff = Utils.sortStaffByRole(Store.getAll('staff'));
        const session = Auth.getSession();
        const now = new Date();
        const dateLabel = now.toLocaleDateString('vi-VN');
        const timeLabel = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        const userName = Utils.escapeHtml(session?.name || session?.username || 'Hệ thống');
        const distinctStaffCount = new Set(teams.flatMap(t => (t.members || []).map(Number))).size;
        const totalSlots = teams.reduce((sum, t) => sum + (t.members?.length || 0), 0);

        const uniqueIds = Array.from(new Set(teams.flatMap(t => this._orderTeamMembers(t, allStaff).map(s => Number(s.id)))));
        const avatarMap = new Map();
        await Promise.all(uniqueIds.map(async (sid) => {
            const dataUrl = await this._loadExportAvatarDataUrl(sid);
            if (dataUrl) avatarMap.set(sid, dataUrl);
        }));

        // Build card HTML cho từng tổ
        const cardHtml = teams.map(t => {
            const ordered = this._orderTeamMembers(t, allStaff);
            const leaderId = t.leaderId ? Number(t.leaderId) : null;
            const memberRows = ordered.map(s => {
                const isLeader = Boolean(leaderId && Number(s.id) === leaderId);
                const photoUrl = avatarMap.get(Number(s.id));
                const avatarHtml = photoUrl
                    ? `<img src="${photoUrl}" alt="" width="36" height="36" style="width:36px;height:36px;border-radius:50%;object-fit:cover;display:block;flex-shrink:0;border:1.5px solid ${isLeader ? '#93c5fd' : '#cbd5e1'}">`
                    : (() => {
                        const parts = String(s.name || '').trim().split(/\s+/);
                        const initials = parts.length >= 2
                            ? parts[parts.length - 2][0] + parts[parts.length - 1][0]
                            : String(s.name || '').substring(0, 2);
                        const bg = (typeof Utils !== 'undefined' && Utils.safeAvatarColor)
                            ? Utils.safeAvatarColor(s.color || '#1D2357')
                            : (s.color || '#1D2357');
                        return `<div style="width:36px;height:36px;border-radius:50%;background:${bg};display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11px;color:#fff;flex-shrink:0">${Utils.escapeHtml(initials.toUpperCase())}</div>`;
                    })();
                const leaderBadge = isLeader
                    ? `<span style="display:inline-flex;align-items:center;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;white-space:nowrap">Tổ trưởng</span>`
                    : '';
                return `<div style="display:flex;align-items:center;gap:10px;${isLeader ? 'margin:0 -8px 8px -8px;padding:5px 7px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0' : 'margin-bottom:8px'}">
                    ${avatarHtml}
                    <div style="min-width:0">
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                            <span style="font-size:13px;font-weight:600;color:#0f172a;line-height:1.3">${Utils.escapeHtml(s.name)}</span>
                            ${leaderBadge}
                        </div>
                        <div style="font-size:11px;color:#64748b">${Utils.escapeHtml(s.title || '')}</div>
                    </div>
                </div>`;
            }).join('');

            return `<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;break-inside:avoid">
                <div style="background:#e7ecff;border-bottom:1px solid #e2e8f0;padding:14px 16px 10px;display:flex;align-items:flex-start;gap:8px;min-height:64px">
                    <span style="font-size:20px;line-height:1.2;flex-shrink:0">${t.icon || '🏷️'}</span>
                    <div style="font-size:13px;font-weight:700;color:#1d2357;line-height:1.4">${Utils.escapeHtml(t.name || '').replace(' &amp; ', '<br>&amp; ')}</div>
                </div>
                <div style="padding:12px 16px">
                    ${memberRows || '<div style="font-size:12px;color:#94a3b8;font-style:italic">Chưa có thành viên</div>'}
                    ${t.note ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed #e2e8f0;font-size:11px;color:#64748b;white-space:pre-line;line-height:1.4">📝 ${Utils.escapeHtml(t.note)}</div>` : ''}
                </div>
            </div>`;
        }).join('');

        const gridCols = (teams.length === 8 || (teams.length >= 7 && teams.length % 4 === 0)) ? 4 : (teams.length <= 2 ? Math.max(1, teams.length) : 3);
        const exportWidth = gridCols === 4 ? 1360 : 1100;
        const container = document.createElement('div');
        container.style.cssText = 'position:fixed;left:-9999px;top:0;z-index:-1;';
        container.innerHTML = `
        <div id="team-export-target" style="width:${exportWidth}px;padding:0;background:#fff;font-family:'Be Vietnam Pro','Noto Sans',-apple-system,BlinkMacSystemFont,sans-serif;color:#0f172a;">
            <!-- Header -->
            <div style="background:linear-gradient(135deg,#0f172a 0%,#1e3a5f 100%);padding:24px 36px;display:flex;justify-content:space-between;align-items:center;gap:24px">
                <div style="flex:0 0 auto">
                    <div data-export-dept-title style="font-size:21px;font-weight:800;color:#ffffff;letter-spacing:normal;white-space:nowrap;line-height:1.25">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div>
                    <div style="font-size:14px;color:#cbd5e1;margin-top:3px">Bệnh viện Bình Dân</div>
                </div>
                <div style="text-align:right;min-width:0">
                    <div style="font-size:20px;font-weight:700;color:#ffffff;letter-spacing:normal">CÁC TỔ ĐẶC TRÁCH</div>
                    <div style="font-size:14px;color:#93c5fd;font-weight:600">${teams.length} tổ · ${distinctStaffCount} nhân sự (${totalSlots} lượt)</div>
                </div>
            </div>

            <!-- Summary bar -->
            <div style="padding:12px 36px;background:#f0f9ff;border-bottom:2px solid #bae6fd;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
                ${teams.map(t => `<span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:#0f172a;font-weight:600">
                    <span>${t.icon || '🏷️'}</span>${Utils.escapeHtml(String(t.name || '').split('&')[0].trim())}
                </span>`).join('<span style="color:#cbd5e1">·</span>')}
            </div>

            <!-- Cards grid -->
            <div style="padding:20px 36px 24px">
                <div data-export-grid-cols="${gridCols}" style="display:grid;grid-template-columns:repeat(${gridCols},1fr);gap:14px">
                    ${cardHtml}
                </div>
            </div>

            <!-- Footer -->
            <div style="padding:12px 36px;border-top:2px solid #cbd5e1;display:flex;justify-content:space-between;font-size:12px;color:#333;background:#f8fafc">
                <span>Xuất bởi: ${userName}</span>
                <span>Xuất lúc ${timeLabel} ngày ${dateLabel}</span>
            </div>
        </div>`;

        document.body.appendChild(container);
        const target = container.querySelector('#team-export-target');
        const exportImgs = Array.from(target.querySelectorAll('img'));
        await Promise.all(exportImgs.map(img => new Promise((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
                if (typeof img.decode === 'function') {
                    img.decode().then(resolve, resolve);
                } else {
                    resolve();
                }
                return;
            }
            const t = setTimeout(resolve, 2000);
            const done = () => { clearTimeout(t); resolve(); };
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
        })));
        try {
            await Utils.loadScript('html2canvas');
            const EXPORT_SCALE = Math.max(Math.ceil(2560 / exportWidth), 2); // >= 2640px (2K)
            if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                MotionPrimitives.freezeForExport(true);
            }
            let canvasEl;
            try {
                canvasEl = await html2canvas(target, {
                    scale: EXPORT_SCALE,
                    useCORS: true,
                    backgroundColor: '#ffffff',
                    logging: false,
                    letterRendering: true,
                    allowTaint: false,
                    imageTimeout: 15000,
                });
            } finally {
                if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                    MotionPrimitives.freezeForExport(false);
                }
            }
            Utils.applyExportWatermark(canvasEl);
            canvasEl.toBlob(blob => {
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `To_DacTrach_KhoaPTDTT_${dateLabel.replace(/\//g, '-')}.png`;
                a.click();
                URL.revokeObjectURL(url);
                document.body.removeChild(container);
                Toast.success('Đã xuất hình các tổ đặc trách (2K PNG)!');
            }, 'image/png');
        } catch (err) {
            console.error('Export team image failed:', err);
            Toast.error('Không thể xuất ảnh. Vui lòng thử lại.');
            document.body.removeChild(container);
        }
    },

    async deleteTeam(id) {
        if (!Auth.getSession()?.isAdmin) return;
        const teams = Store.getAll('specialTeams') || [];
        const t = teams.find(x => x.id === id);
        if (!t) return;
        const confirmed = await Confirm.show({
            title: 'Xoá tổ đặc trách',
            message: `Xoá tổ <strong>${t.name}</strong>?<br>Hành động này không thể hoàn tác.`,
            icon: '🗑️',
            type: 'danger',
            confirmText: 'Xoá tổ',
            cancelText: 'Giữ lại'
        });
        if (confirmed) {
            Store.remove('specialTeams', id);
            Store.saveCollections(['specialTeams']);
            App.renderCurrentPage();
            Toast.success(`Đã xoá tổ ${t.name}`);
        }
    },

    showPhotoModal(staffId, triggerEl) {
        const id = Number(staffId);
        const isAlbumMode = (typeof App !== 'undefined' && App.currentPage === 'staff');
        
        let albumList = [];
        if (isAlbumMode) {
            const domButtons = Array.from(document.querySelectorAll('#main-content .avatar-btn[data-staff-id]'));
            const seen = new Set();
            domButtons.forEach(btn => {
                const sid = Number(btn.getAttribute('data-staff-id'));
                if (sid && !seen.has(sid)) {
                    seen.add(sid);
                    albumList.push(sid);
                }
            });
        }
        
        let currentIndex = albumList.indexOf(id);
        if (currentIndex === -1) {
            if (isAlbumMode && albumList.length > 0) {
                albumList.unshift(id);
                currentIndex = 0;
            } else {
                albumList = [id];
                currentIndex = 0;
            }
        }
        
        const existing = document.getElementById('staff-photo-modal');
        if (existing) existing.remove();

        const hasNav = isAlbumMode && albumList.length > 1;

        const modalHtml = `
        <div class="staff-photo-modal-backdrop" id="staff-photo-modal" role="dialog" aria-modal="true" aria-labelledby="staff-modal-name">
            <div class="staff-photo-modal-box" id="staff-modal-box">
                <span class="staff-photo-modal-counter" id="staff-modal-counter" aria-live="polite" style="${hasNav ? '' : 'display:none;'}"></span>
                <button type="button" class="staff-photo-modal-close" id="staff-modal-close" aria-label="Đóng (Esc)">✕</button>
                <div class="staff-photo-modal-img-wrap" id="staff-modal-img-wrap">
                    ${hasNav ? `<button type="button" class="staff-photo-modal-nav staff-photo-modal-prev" id="staff-modal-prev" aria-label="Người trước">‹</button>` : ''}
                    <img id="staff-modal-img" alt="" class="staff-photo-modal-img" loading="eager">
                    ${hasNav ? `<button type="button" class="staff-photo-modal-nav staff-photo-modal-next" id="staff-modal-next" aria-label="Người sau">›</button>` : ''}
                </div>
                <div class="staff-photo-modal-info">
                    <h3 class="staff-photo-modal-name" id="staff-modal-name"></h3>
                    <p class="staff-photo-modal-role" id="staff-modal-role"></p>
                    <p class="staff-photo-modal-contact" id="staff-modal-phone" style="display:none;">
                        <span class="staff-contact-icon">📞</span> <a id="staff-modal-phone-link" href=""></a>
                    </p>
                    <p class="staff-photo-modal-contact" id="staff-modal-email" style="display:none;">
                        <span class="staff-contact-icon">✉️</span> <a id="staff-modal-email-link" href=""></a>
                    </p>
                </div>
            </div>
        </div>`;
        
        document.body.insertAdjacentHTML('beforeend', modalHtml);
        const modal = document.getElementById('staff-photo-modal');
        const modalBox = document.getElementById('staff-modal-box');
        const closeBtn = document.getElementById('staff-modal-close');
        const prevBtn = document.getElementById('staff-modal-prev');
        const nextBtn = document.getElementById('staff-modal-next');
        const imgWrap = document.getElementById('staff-modal-img-wrap');
        const imgEl = document.getElementById('staff-modal-img');
        const counterEl = document.getElementById('staff-modal-counter');
        const nameEl = document.getElementById('staff-modal-name');
        const roleEl = document.getElementById('staff-modal-role');
        const phoneEl = document.getElementById('staff-modal-phone');
        const phoneLink = document.getElementById('staff-modal-phone-link');
        const emailEl = document.getElementById('staff-modal-email');
        const emailLink = document.getElementById('staff-modal-email-link');

        const previousActive = triggerEl || document.activeElement;
        closeBtn.focus();

        const updateContent = (index) => {
            const sid = albumList[index];
            const s = (typeof Store !== 'undefined' && Store.getById ? Store.getById('staff', sid) : null)
                   || (typeof DATA !== 'undefined' && DATA.staff ? DATA.staff.find(x => x.id === sid) : null);
            const title = (s && s.title) ? s.title.trim() : '';
            const rawName = (s && s.name) ? s.name.trim() : ('Nhân sự #' + sid);
            const fullName = title ? (title + ' ' + rawName) : rawName;
            const role = (s && s.role) ? s.role.trim() : '';
            const phone = (s && s.phone) ? s.phone.trim() : '';
            const email = (s && s.email) ? s.email.trim() : '';

            nameEl.textContent = fullName;
            roleEl.textContent = role;

            if (phone) {
                phoneLink.textContent = phone;
                phoneLink.setAttribute('href', 'tel:' + phone);
                phoneEl.style.display = 'block';
            } else {
                phoneEl.style.display = 'none';
            }

            if (email) {
                emailLink.textContent = email;
                emailLink.setAttribute('href', 'mailto:' + email);
                emailEl.style.display = 'block';
            } else {
                emailEl.style.display = 'none';
            }

            if (hasNav && counterEl) {
                counterEl.textContent = (index + 1) + ' / ' + albumList.length;
            }

            const dims = (typeof STAFF_PHOTO_DIMS !== 'undefined' && STAFF_PHOTO_DIMS[sid]) ? STAFF_PHOTO_DIMS[sid] : null;
            const fallbackW = dims ? dims.w : 213;
            const fallbackH = dims ? dims.h : 266;

            imgEl.setAttribute('width', fallbackW);
            imgEl.setAttribute('height', fallbackH);
            imgEl.style.maxHeight = `min(70vh, ${fallbackH}px)`;
            imgEl.setAttribute('alt', 'Ảnh chân dung ' + fullName);

            imgEl.onload = () => {
                const nw = imgEl.naturalWidth || fallbackW;
                const nh = imgEl.naturalHeight || fallbackH;
                imgEl.setAttribute('width', nw);
                imgEl.setAttribute('height', nh);
                imgEl.style.maxHeight = `min(70vh, ${nh}px)`;
            };
            const photoVer = (typeof window !== 'undefined' && window.REQUIRED_VER) ? `?v=${window.REQUIRED_VER}` : '';
            imgEl.onerror = () => {
                imgEl.onerror = null;
                imgEl.src = `img/staff/${sid}.webp${photoVer}`;
            };
            imgEl.src = `img/staff/${sid}-lg.webp${photoVer}`;

            if (hasNav) {
                const pIdx = (index - 1 + albumList.length) % albumList.length;
                const nIdx = (index + 1) % albumList.length;
                new Image().src = `img/staff/${albumList[pIdx]}-lg.webp${photoVer}`;
                new Image().src = `img/staff/${albumList[nIdx]}-lg.webp${photoVer}`;
            }
        };

        updateContent(currentIndex);

        const goTo = (newIndex) => {
            currentIndex = (newIndex + albumList.length) % albumList.length;
            if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches && imgWrap) {
                imgWrap.classList.add('fading');
                setTimeout(() => {
                    updateContent(currentIndex);
                    imgWrap.classList.remove('fading');
                }, 120);
            } else {
                updateContent(currentIndex);
            }
        };

        const goToPrev = () => goTo(currentIndex - 1);
        const goToNext = () => goTo(currentIndex + 1);

        if (prevBtn) prevBtn.addEventListener('click', (e) => { e.stopPropagation(); goToPrev(); });
        if (nextBtn) nextBtn.addEventListener('click', (e) => { e.stopPropagation(); goToNext(); });

        const closeModal = () => {
            document.removeEventListener('keydown', handleKeyDown);
            if (modalBox) {
                modalBox.removeEventListener('touchstart', onTouchStart);
                modalBox.removeEventListener('touchend', onTouchEnd);
            }
            modal.classList.add('closing');
            setTimeout(() => {
                if (modal.parentNode) modal.parentNode.removeChild(modal);
                if (previousActive && typeof previousActive.focus === 'function') {
                    previousActive.focus();
                }
            }, 150);
        };

        const handleKeyDown = (e) => {
            if (e.key === 'Escape' || e.key === 'Esc') {
                e.preventDefault();
                closeModal();
            } else if (hasNav && (e.key === 'ArrowLeft' || e.key === 'Left')) {
                e.preventDefault();
                goToPrev();
            } else if (hasNav && (e.key === 'ArrowRight' || e.key === 'Right')) {
                e.preventDefault();
                goToNext();
            } else if (e.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
                if (!focusable.length) return;
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        };

        let touchStartX = 0;
        let touchStartY = 0;
        const onTouchStart = (e) => {
            if (e.touches && e.touches.length === 1) {
                touchStartX = e.touches[0].clientX;
                touchStartY = e.touches[0].clientY;
            }
        };
        const onTouchEnd = (e) => {
            if (!hasNav) return;
            if (e.changedTouches && e.changedTouches.length === 1) {
                const dx = e.changedTouches[0].clientX - touchStartX;
                const dy = e.changedTouches[0].clientY - touchStartY;
                if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
                    if (dx > 0) {
                        goToPrev();
                    } else {
                        goToNext();
                    }
                }
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        if (modalBox) {
            modalBox.addEventListener('touchstart', onTouchStart, { passive: true });
            modalBox.addEventListener('touchend', onTouchEnd, { passive: true });
        }
        closeBtn.addEventListener('click', closeModal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    },

    // ===== FEAT-241: MOBILE TOOLS & DIRECTORY SHEETS =====
    openMobileToolsSheet() {
        const isAdmin = !!(Auth.getSession() && Auth.getSession().isAdmin);
        const internalCount = Store.getActiveStaff().length;
        const externalCount = (Store.getAll('externalDoctors') || []).length;
        const departedCount = (Store.getAll('departedStaff') || []).length;
        const teamsCount = (Store.getAll('specialTeams') || []).length;
        Modal.open('Danh bạ & Tiện ích Nhân sự', `
            <div class="stf-sheet-actions">
                <button type="button" class="stf-sheet-btn ${this.activeTab === 'internal' ? 'is-active' : ''}" onclick="Modal.close();StaffPage.switchTab('internal')">
                    <span>${this._ico('users', 15)} Nhân viên khoa</span><span>${internalCount}</span>
                </button>
                <button type="button" class="stf-sheet-btn ${this.activeTab === 'external' ? 'is-active' : ''}" onclick="Modal.close();StaffPage.switchTab('external')">
                    <span>${this._ico('stethoscope', 15)} BS ngoài khoa</span><span>${externalCount}</span>
                </button>
                <button type="button" class="stf-sheet-btn ${this.activeTab === 'departed' ? 'is-active' : ''}" onclick="Modal.close();StaffPage.switchTab('departed')">
                    <span>${this._ico('upload', 15)} Rời khoa</span><span>${departedCount}</span>
                </button>
                <button type="button" class="stf-sheet-btn ${this.activeTab === 'teams' ? 'is-active' : ''}" onclick="Modal.close();StaffPage.switchTab('teams')">
                    <span>${this._ico('sliders', 15)} Các tổ đặc trách</span><span>${teamsCount}</span>
                </button>
                ${this.activeTab === 'teams' ? `
                <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.exportTeamImage()">
                    <span>${this._ico('camera', 15)} Xuất hình các tổ đặc trách</span><span>PNG</span>
                </button>` : ''}
                ${isAdmin ? `
                <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.exportExcel()">
                    <span>${this._ico('bar-chart', 15)} Xuất danh sách Excel</span><span>.xlsx</span>
                </button>
                <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.openForm()">
                    <span>${this._ico('plus', 15)} Thêm nhân viên khoa</span><span>Mới</span>
                </button>
                <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.openExternalForm()">
                    <span>${this._ico('plus', 15)} Thêm BS ngoài khoa</span><span>Mới</span>
                </button>
                <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.openTeamForm()">
                    <span>${this._ico('plus', 15)} Thêm tổ đặc trách</span><span>Mới</span>
                </button>` : ''}
            </div>
        `);
    },

    openMobileStaffSheet(id, tabType) {
        const session = Auth.getSession();
        const isAdmin = !!(session && session.isAdmin);
        const myStaffId = session ? session.staffId : null;
        if (tabType === 'external') {
            const d = (Store.getAll('externalDoctors') || []).find(x => Number(x.id) === Number(id));
            if (!d) return;
            const dial = this._cleanDialPhone(d.phone);
            const meta = [d.title, d.position, d.department].filter(Boolean).join(' · ');
            Modal.open(Utils.escapeHtml(d.name || 'BS ngoài khoa'), `
                <div class="stf-sheet-meta">
                    ${meta ? `<div>${Utils.escapeHtml(meta)}</div>` : ''}
                    ${d.note ? `<div class="stf-sheet-subnote">📝 ${Utils.escapeHtml(d.note)}</div>` : ''}
                </div>
                <div class="stf-sheet-actions">
                    ${dial ? `<a href="tel:${dial}" class="stf-sheet-btn"><span>${this._ico('phone', 15)} Gọi điện (${Utils.escapeHtml(d.phone)})</span><span>Gọi ngay</span></a>` : ''}
                    ${isAdmin ? `
                    <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.openExternalForm(${d.id})">
                        <span>${this._ico('edit', 15)} Sửa thông tin BS ngoài khoa</span><span>Chỉnh sửa</span>
                    </button>
                    <button type="button" class="stf-sheet-btn is-danger" onclick="Modal.close();StaffPage.deleteExternal(${d.id})">
                        <span>${this._ico('trash', 15)} Xoá BS ngoài khoa</span><span>Xoá</span>
                    </button>` : ''}
                </div>
            `);
            return;
        }
        if (tabType === 'departed') {
            const idx = Number(id);
            const s = (Store._data.departedStaff || [])[idx];
            if (!s) return;
            Modal.open(Utils.escapeHtml(s.name || 'Nhân sự đã rời khoa'), `
                <div class="stf-sheet-meta">
                    <div>${Utils.escapeHtml([s.title, s.role].filter(Boolean).join(' · '))}</div>
                    <div class="stf-sheet-subnote">📅 Ngày rời khoa: ${Utils.escapeHtml(s.departedDate || '—')}</div>
                </div>
                <div class="stf-sheet-actions">
                    ${isAdmin ? `
                    <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.restoreStaff(${idx})">
                        <span>${this._ico('recycle', 15)} Khôi phục vào danh sách khoa</span><span>Khôi phục</span>
                    </button>
                    <button type="button" class="stf-sheet-btn is-danger" onclick="Modal.close();StaffPage.deletePermanent(${idx})">
                        <span>${this._ico('trash', 15)} Xóa vĩnh viễn</span><span>Xoá</span>
                    </button>` : ''}
                </div>
            `);
            return;
        }
        if (tabType === 'team') {
            const t = (Store.getAll('specialTeams') || []).find(x => Number(x.id) === Number(id));
            if (!t) return;
            const allStaff = Store.getAll('staff') || [];
            const memberRows = this._orderTeamMembers(t, allStaff);
            const leaderId = t.leaderId ? Number(t.leaderId) : null;
            Modal.open(`${t.icon || '🏷️'} ${Utils.escapeHtml(t.name || 'Tổ đặc trách')}`, `
                <div class="stf-sheet-meta">
                    <div>${memberRows.length} thành viên</div>
                    ${t.note ? `<div style="white-space:pre-line;margin-top:4px;font-weight:400">${Utils.escapeHtml(t.note)}</div>` : ''}
                </div>
                <div class="stf-sheet-actions">
                    ${memberRows.map(m => {
                        const isLeader = Boolean(leaderId && Number(m.id) === leaderId);
                        const leaderBadge = isLeader ? ' <span class="team-leader-badge">Tổ trưởng</span>' : '';
                        const dial = this._cleanDialPhone(m.phone);
                        return dial
                            ? `<a href="tel:${dial}" class="stf-sheet-btn"><span>${this._ico('user', 15)} ${Utils.escapeHtml(m.name)}${leaderBadge}</span><span>${this._ico('phone', 14)} Gọi</span></a>`
                            : `<div class="stf-sheet-btn is-static"><span>${this._ico('user', 15)} ${Utils.escapeHtml(m.name)}${leaderBadge}</span><span>${Utils.escapeHtml(m.title || '')}</span></div>`;
                    }).join('')}
                    ${isAdmin ? `
                    <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.openTeamForm(${t.id})">
                        <span>${this._ico('edit', 15)} Sửa tổ đặc trách</span><span>Chỉnh sửa</span>
                    </button>
                    <button type="button" class="stf-sheet-btn is-danger" onclick="Modal.close();StaffPage.deleteTeam(${t.id})">
                        <span>${this._ico('trash', 15)} Xoá tổ đặc trách</span><span>Xoá</span>
                    </button>` : ''}
                </div>
            `);
            return;
        }
        const s = Store.getById('staff', Number(id));
        if (!s) return;
        const today = this._dateStr(new Date());
        const eff = this.getEffectiveStatus(s, today);
        const stInfo = STAFF_STATUSES[eff.status] || STAFF_STATUSES.active;
        const dial = this._cleanDialPhone(s.phone);
        const dobText = s.dob ? ` · 🎂 ${Utils.formatDate(s.dob)}` : '';
        Modal.open(Utils.escapeHtml(s.name || 'Hồ sơ nhân sự'), `
            <div class="stf-sheet-meta">
                <div>${Utils.escapeHtml([s.title, s.role].filter(Boolean).join(' · '))}</div>
                <div class="stf-sheet-subnote">${stInfo.icon} ${stInfo.label}${dobText}${eff.note ? ` · ${Utils.escapeHtml(eff.note)}` : ''}</div>
            </div>
            <div class="stf-sheet-actions">
                ${dial ? `<a href="tel:${dial}" class="stf-sheet-btn"><span>${this._ico('phone', 15)} Gọi điện (${Utils.escapeHtml(s.phone)})</span><span>Gọi ngay</span></a>` : ''}
                ${s.email ? `<a href="mailto:${Utils.escapeHtml(s.email)}" class="stf-sheet-btn"><span>${this._ico('file-text', 15)} Gửi Email (${Utils.escapeHtml(s.email)})</span><span>Email</span></a>` : ''}
                ${isAdmin ? `
                <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.openForm(${s.id})">
                    <span>${this._ico('edit', 15)} Sửa hồ sơ nhân sự</span><span>Chỉnh sửa</span>
                </button>
                <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.openStatusForm(${s.id})">
                    <span>${this._ico('stethoscope', 15)} Trạng thái nghỉ / công tác</span><span>Cập nhật</span>
                </button>
                <button type="button" class="stf-sheet-btn is-danger" onclick="Modal.close();StaffPage.delete(${s.id})">
                    <span>${this._ico('upload', 15)} Chuyển sang Rời khoa</span><span>Rời khoa</span>
                </button>` : (s.id === myStaffId ? `
                <button type="button" class="stf-sheet-btn" onclick="Modal.close();StaffPage.openContactForm(${s.id})">
                    <span>${this._ico('phone', 15)} Cập nhật SĐT & Email</span><span>Sửa liên lạc</span>
                </button>` : '')}
            </div>
        `);
    }
};

if (typeof window !== 'undefined') {
    window.StaffPage = StaffPage;
}

