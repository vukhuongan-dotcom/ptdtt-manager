// ===== RESEARCH / SHCM PAGE (FEAT-356) =====
const SHCM_STATUSES = {
    done: { label: 'Đã trình', color: '#16a34a', bg: '#dcfce7', icon: '✅', svgIcon: 'check-circle' },
    pending: { label: 'Chưa trình', color: '#ea580c', bg: '#fff7ed', icon: '⏳', svgIcon: 'clock' },
    registered: { label: 'Mới đăng ký', color: '#7c3aed', bg: '#f3e8ff', icon: '📝', svgIcon: 'file-text' }
};

const SHCM_EVENT_TYPES = {
    khoa: { label: 'SHCM Khoa', shortLabel: 'SHCM Khoa', badgeClass: 'rsch-ev-khoa' },
    bv: { label: 'SHCM Bệnh viện', shortLabel: 'SHCM BV', badgeClass: 'rsch-ev-bv' },
    clb: { label: 'CLB & Hội nghị', shortLabel: 'CLB / HN', badgeClass: 'rsch-ev-clb' }
};

const SHCM_PRESET_GROUPS = ['BCN Khoa', 'Khoa PTĐTT'];

const ResearchPage = {
    searchQuery: '',
    statusFilter: 'all',
    _lastUndoAction: null,
    _formState: null,

    _ico(name, size = 15) {
        return (typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg(name, size) : '');
    },

    _esc(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    // ===== Pure Local Date Helpers (Zero-UTC-Shift) =====
    _parseIsoDate(iso) {
        if (!iso || typeof iso !== 'string') return null;
        const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return null;
        const y = parseInt(m[1], 10);
        const mo = parseInt(m[2], 10);
        const d = parseInt(m[3], 10);
        const dt = new Date(y, mo - 1, d);
        if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
        return dt;
    },

    _formatIsoDate(dt) {
        if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    },

    _formatDisplayDate(iso) {
        const dt = this._parseIsoDate(iso);
        if (!dt) return '—';
        const pad = n => String(n).padStart(2, '0');
        return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`;
    },

    _parseDisplayToIso(str) {
        if (!str || typeof str !== 'string') return null;
        const m = str.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (!m) return null;
        const d = parseInt(m[1], 10);
        const mo = parseInt(m[2], 10);
        const y = parseInt(m[3], 10);
        const dt = new Date(y, mo - 1, d);
        if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
        return this._formatIsoDate(dt);
    },

    _addDaysIso(iso, days) {
        const dt = this._parseIsoDate(iso);
        if (!dt) return '';
        dt.setDate(dt.getDate() + Number(days || 0));
        return this._formatIsoDate(dt);
    },

    _todayIso() {
        return this._formatIsoDate(new Date());
    },

    _nextMondayIso(fromIso) {
        const dt = this._parseIsoDate(fromIso) || new Date();
        const dow = dt.getDay(); // 0=CN, 1=T2
        const diff = dow === 1 ? 0 : (dow === 0 ? 1 : (8 - dow));
        dt.setDate(dt.getDate() + diff);
        return this._formatIsoDate(dt);
    },

    _getQuickMondayChips(editingId) {
        const all = Store.getAll('shcmSchedule');
        const occupied = new Set(
            all.filter(i => i.id !== editingId && i.presentDate).map(i => i.presentDate)
        );
        const today = this._todayIso();
        let seed = this._nextMondayIso(today);
        const futureDates = all
            .filter(i => i.status !== 'done' && i.presentDate && i.presentDate >= today)
            .map(i => i.presentDate)
            .sort();
        if (futureDates.length > 0) {
            seed = this._nextMondayIso(futureDates[0]);
        }
        const chips = [];
        let cursor = seed;
        let safety = 0;
        // Include up to 2 occupied upcoming Mondays + next free biweekly Mondays, total 5 chips
        while (chips.length < 5 && safety < 20) {
            chips.push({ iso: cursor, label: this._formatDisplayDate(cursor).slice(0, 5), fullLabel: this._formatDisplayDate(cursor), occupied: occupied.has(cursor) });
            cursor = this._addDaysIso(cursor, 14);
            safety++;
        }
        // Also ensure at least one chip after the last scheduled date is visible if all 5 are occupied
        if (chips.every(c => c.occupied) && futureDates.length > 0) {
            const afterLast = this._addDaysIso(this._nextMondayIso(futureDates[futureDates.length - 1]), 14);
            chips[chips.length - 1] = {
                iso: afterLast,
                label: this._formatDisplayDate(afterLast).slice(0, 5),
                fullLabel: this._formatDisplayDate(afterLast),
                occupied: occupied.has(afterLast)
            };
        }
        return chips;
    },

    // ===== Permissions =====
    _canManage() {
        if (typeof Auth !== 'undefined' && typeof Auth.canManageShcm === 'function') {
            return Auth.canManageShcm();
        }
        const s = (typeof Auth !== 'undefined') ? Auth.getSession() : null;
        if (!s) return false;
        const uname = String(s.username || '').toLowerCase();
        return Boolean(s.isSuperAdmin || uname === 'vkan' || uname === 'nphuu' || uname === 'thmduc' || [1, 2, 9].includes(Number(s.staffId)));
    },

    _canEdit() {
        const s = (typeof Auth !== 'undefined') ? Auth.getSession() : null;
        if (!s) return false;
        if (this._canManage() || s.isAdmin || s.isSuperAdmin) return true;
        const staff = Store.getAll('staff').find(st => st.id === s.staffId);
        const role = (staff && staff.role) ? staff.role : (s.role || '');
        return role.includes('Bác sĩ chính') || role.includes('Trưởng khoa') || role.includes('Phó trưởng khoa');
    },

    _canModifyItem(item) {
        if (!item) return this._canEdit();
        if (this._canManage()) return true;
        return this._canEdit() && item.status !== 'done';
    },

    _getSettings() {
        const all = Store.getAll('shcmSettings');
        if (all && all.length > 0) return all[0];
        return { defaultTime: '15:30', defaultDuration: '30m' };
    },

    _getEligibleDoctors() {
        return Store.getAll('staff').filter(s => {
            const role = s.role || '';
            return role.includes('Bác sĩ') || role.includes('Trưởng khoa') || role.includes('Phó trưởng khoa');
        });
    },

    _sortItems(items) {
        return [...(items || [])].sort((a, b) => {
            if (a.presentDate && b.presentDate) {
                const cmp = a.presentDate.localeCompare(b.presentDate);
                if (cmp !== 0) return cmp;
            } else if (a.presentDate || b.presentDate) {
                return a.presentDate ? -1 : 1;
            }
            return (a.id || 0) - (b.id || 0);
        });
    },

    _eventBadgeHtml(eventType) {
        if (!eventType || eventType === 'khoa') return '';
        const meta = SHCM_EVENT_TYPES[eventType];
        if (!meta) return '';
        return `<span class="rsch-ev-badge ${meta.badgeClass}">${this._esc(meta.shortLabel)}</span>`;
    },

    setFilter(status) {
        this.statusFilter = status;
        App.renderCurrentPage();
    },

    handleSearch(q) {
        this.searchQuery = q.trim();
        App.renderCurrentPage();
    },

    clearSearch() {
        this.searchQuery = '';
        App.renderCurrentPage();
    },

    render() {
        const canEdit = this._canEdit();
        const isManager = this._canManage();
        const allItems = this._sortItems(Store.getAll('shcmSchedule'));
        const settings = this._getSettings();

        const doneCount = allItems.filter(i => i.status === 'done').length;
        const pendingCount = allItems.filter(i => i.status === 'pending').length;
        const regCount = allItems.filter(i => i.status === 'registered').length;

        const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
        const qNorm = norm(this.searchQuery);

        const filteredItems = allItems.filter(item => {
            if (this.statusFilter !== 'all' && item.status !== this.statusFilter) return false;
            if (qNorm) {
                const evLabel = (SHCM_EVENT_TYPES[item.eventType] || {}).label || '';
                const matchDoc = norm(item.doctorName).includes(qNorm);
                const matchTitle = norm(item.title).includes(qNorm);
                const matchDate = (item.presentDate && item.presentDate.includes(qNorm)) ||
                    this._formatDisplayDate(item.presentDate).includes(qNorm);
                const matchEv = norm(evLabel).includes(qNorm);
                return matchDoc || matchTitle || matchDate || matchEv;
            }
            return true;
        });

        const nextSession = this._getNextUpcomingSession(allItems);

        return `
        <div id="research-page" class="rsch-page">
        <div class="page-header">
            <div>
                <h1 class="page-title">Sinh hoạt Chuyên môn</h1>
                <p class="page-subtitle">Lịch Sinh hoạt Chuyên môn — Khoa PTĐTT · Bệnh viện Bình Dân</p>
            </div>
            <div class="rsch-header-actions">
                <button class="btn btn-secondary" id="shcm-export-btn" onclick="ResearchPage.exportImage()" aria-label="Xuất hình ảnh lịch sinh hoạt chuyên môn">
                    ${this._ico('camera', 15)} Xuất hình
                </button>
                ${isManager ? `<button class="btn btn-secondary" id="shcm-bulk-shift-btn" onclick="ResearchPage.openBulkShiftModal()" aria-label="Dời lịch hàng loạt các buổi chưa trình">
                    ${this._ico('calendar', 15)} Dời lịch hàng loạt
                </button>` : ''}
                ${canEdit ? `<button class="btn btn-primary" id="shcm-add-btn" onclick="ResearchPage.openForm()" aria-label="${isManager ? 'Thêm bài sinh hoạt chuyên môn mới' : 'Đăng ký bài sinh hoạt chuyên môn mới'}">
                    ${Utils.plusIcon()} ${isManager ? 'Thêm bài SHCM' : 'Đăng ký bài mới'}
                </button>` : ''}
            </div>
            <div class="rsch-mobile-hdr-tools">
                ${canEdit
                    ? `<button type="button" class="rsch-mobile-primary-btn" onclick="ResearchPage.openForm()" aria-label="Thêm bài sinh hoạt chuyên môn mới">＋ Thêm</button>`
                    : `<button type="button" class="rsch-mobile-primary-btn" onclick="ResearchPage.exportImage()" aria-label="Xuất hình lịch sinh hoạt chuyên môn">${this._ico('camera', 14)} Xuất</button>`}
                <button type="button" class="rsch-mobile-more-btn" id="rsch-mobile-more-btn" onclick="ResearchPage.openMobileToolsSheet()" aria-label="Tiện ích sinh hoạt chuyên môn" title="Tiện ích">⋮</button>
            </div>
        </div>

        ${this._lastUndoAction && isManager ? `
        <div class="rsch-undo-banner" id="shcm-undo-banner" role="status">
            <div class="rsch-undo-text">
                <span>${this._ico('clock', 15)}</span>
                <span><strong>Vừa cập nhật:</strong> ${this._esc(this._lastUndoAction.label)}</span>
            </div>
            <div class="rsch-undo-btns">
                <button type="button" class="btn btn-sm btn-primary" id="shcm-undo-btn" onclick="ResearchPage.undoLastAction()">↩ Hoàn tác</button>
                <button type="button" class="btn-icon rsch-undo-dismiss" onclick="ResearchPage.dismissUndo()" aria-label="Đóng thông báo hoàn tác" title="Đóng">✕</button>
            </div>
        </div>` : ''}

        ${nextSession ? `
        <div class="rsch-mobile-next-card">
            <div class="rsch-mnext-top">
                <span class="rsch-mnext-kicker">📌 Buổi SHCM sắp tới</span>
                <span class="rsch-mnext-badge">${nextSession.countdownLabel}</span>
            </div>
            <div class="rsch-mnext-title">${this._eventBadgeHtml(nextSession.item.eventType)}${this._esc(nextSession.item.title || 'Chưa có tên đề tài')}</div>
            <div class="rsch-mnext-meta">
                <span>👨‍⚕️ ${this._esc(nextSession.item.doctorName || '—')}</span>
                <span>📅 ${nextSession.dateLabel} · ⏰ ${settings.defaultTime || '15:30'} (${parseInt(settings.defaultDuration) || 30}p)</span>
            </div>
        </div>` : ''}

        <!-- Stats cards -->
        <div class="rsch-stats">
            <div class="rsch-stat-card ${this.statusFilter==='all'?'active-stat':''}" role="button" tabindex="0" onclick="ResearchPage.setFilter('all')">
                <span class="rsch-stat-val" data-mp-num-key="rsch:all">${allItems.length}</span>
                <span class="rsch-stat-lbl">Tổng bài</span>
            </div>
            <div class="rsch-stat-card rsch-done ${this.statusFilter==='done'?'active-stat':''}" role="button" tabindex="0" onclick="ResearchPage.setFilter('done')">
                <span class="rsch-stat-val" data-mp-num-key="rsch:done">${doneCount}</span>
                <span class="rsch-stat-lbl">Đã trình</span>
            </div>
            <div class="rsch-stat-card rsch-pending ${this.statusFilter==='pending'?'active-stat':''}" role="button" tabindex="0" onclick="ResearchPage.setFilter('pending')">
                <span class="rsch-stat-val" data-mp-num-key="rsch:pending">${pendingCount}</span>
                <span class="rsch-stat-lbl">Chưa trình</span>
            </div>
            <div class="rsch-stat-card rsch-reg ${this.statusFilter==='registered'?'active-stat':''}" role="button" tabindex="0" onclick="ResearchPage.setFilter('registered')">
                <span class="rsch-stat-val" data-mp-num-key="rsch:reg">${regCount}</span>
                <span class="rsch-stat-lbl">Mới đăng ký</span>
            </div>
        </div>

        <!-- Settings (SHCM managers only) -->
        ${isManager ? `<div class="card rsch-settings-card">
            <div class="rsch-settings-row">
                <div class="rsch-settings-group">
                    <span class="rsch-settings-label">⚙️ Giờ mặc định:</span>
                    <input type="time" class="form-input rsch-time-input" id="shcm-default-time" aria-label="Giờ sinh hoạt chuyên môn mặc định" value="${this._esc(settings.defaultTime || '15:30')}">
                </div>
                <div class="rsch-settings-group">
                    <span class="rsch-settings-label">Thời lượng:</span>
                    <input type="number" class="form-input rsch-dur-input" id="shcm-default-dur" aria-label="Thời lượng sinh hoạt chuyên môn mặc định (phút)" value="${parseInt(settings.defaultDuration) || 30}" min="0" max="120" step="5">
                    <span class="rsch-settings-unit">phút</span>
                </div>
                <button class="btn btn-secondary btn-sm" onclick="ResearchPage.saveSettings()" aria-label="Lưu cài đặt giờ sinh hoạt chuyên môn">Lưu</button>
                <span class="rsch-manager-pill" title="BCN Khoa & BS. Trịnh Hoàng Minh Đức có quyền quản trị toàn lịch SHCM">Quản trị SHCM: đã mở khóa</span>
            </div>
        </div>` : ''}

        <!-- Search and Filter Controls -->
        <div class="rsch-controls-bar">
            <div class="rsch-filter-pills">
                <button class="rsch-pill-btn ${this.statusFilter==='all'?'active':''}" onclick="ResearchPage.setFilter('all')">Tất cả (${allItems.length})</button>
                <button class="rsch-pill-btn rsch-pill-done ${this.statusFilter==='done'?'active':''}" onclick="ResearchPage.setFilter('done')">${this._ico('check-circle', 14)} Đã trình (${doneCount})</button>
                <button class="rsch-pill-btn rsch-pill-pending ${this.statusFilter==='pending'?'active':''}" onclick="ResearchPage.setFilter('pending')">${this._ico('clock', 14)} Chưa trình (${pendingCount})</button>
                <button class="rsch-pill-btn rsch-pill-reg ${this.statusFilter==='registered'?'active':''}" onclick="ResearchPage.setFilter('registered')">${this._ico('file-text', 14)} Mới đăng ký (${regCount})</button>
            </div>
            <div class="rsch-search-box">
                <span class="rsch-search-icon">🔍</span>
                <input type="text" class="form-input rsch-search-input" aria-label="Tìm đề tài, bác sĩ hoặc ngày trình sinh hoạt chuyên môn" placeholder="Tìm đề tài, bác sĩ, ngày trình..." value="${this._esc(this.searchQuery)}" oninput="ResearchPage.handleSearch(this.value)">
                ${this.searchQuery ? `<button class="search-clear-btn" onclick="ResearchPage.clearSearch()" title="Xóa tìm kiếm" aria-label="Xóa tìm kiếm">✕</button>` : ''}
            </div>
        </div>

        <!-- Dual-View: Desktop Table (>=768px) & Mobile Cards (<768px) -->
        <div class="card rsch-table-card">
            <div class="rsch-table-header">
                <h3>${this._ico('clipboard', 16)} Lịch Sinh hoạt Chuyên môn tại Khoa</h3>
                <span class="rsch-count-badge">${filteredItems.length} bài</span>
            </div>

            <!-- Desktop View: Table -->
            <div class="rsch-desktop-view">
                <div class="rsch-table-wrap">
                    <table class="rsch-table">
                        <thead>
                            <tr>
                                <th class="rsch-th-stt">STT</th>
                                <th class="rsch-th-doctor">Bác sĩ / Nhóm</th>
                                <th>Tên bài báo cáo</th>
                                <th class="rsch-th-status">Tiến độ</th>
                                <th class="rsch-th-date">Ngày trình</th>
                                ${canEdit ? `<th class="rsch-th-actions ${isManager ? 'rsch-th-actions-wide' : ''}">Thao tác</th>` : ''}
                            </tr>
                        </thead>
                        <tbody>
                            ${filteredItems.length === 0 ? `
                                <tr>
                                    <td colspan="${canEdit ? 6 : 5}" class="rsch-empty-cell">
                                        <div class="rsch-empty-state">
                                            <span>🔍</span> Không tìm thấy bài SHCM nào phù hợp
                                        </div>
                                    </td>
                                </tr>
                            ` : filteredItems.map((item, idx) => {
                                const st = SHCM_STATUSES[item.status] || SHCM_STATUSES.pending;
                                const dateLabel = this._formatDisplayDate(item.presentDate);
                                const isDone = item.status === 'done';
                                const canMod = this._canModifyItem(item);
                                const safeTitle = this._esc(item.title || '');
                                return `<tr class="rsch-row rsch-row-${this._esc(item.status || 'pending')}" data-shcm-id="${item.id}" data-shcm-date="${this._esc(item.presentDate || '')}">
                                    <td class="rsch-stt">${idx + 1}</td>
                                    <td class="rsch-doctor">
                                        <div class="rsch-doc-cell">
                                            ${Utils.renderAvatar({ id: item.doctorId || null, name: item.doctorName || 'BS' }, 'xs', { extraClass: 'rsch-doc-avatar' })}
                                            <span class="rsch-doc-label">${this._esc(item.doctorName || '—')}</span>
                                        </div>
                                    </td>
                                    <td class="rsch-title">${this._eventBadgeHtml(item.eventType)}<span class="rsch-title-text">${safeTitle}</span></td>
                                    <td><span class="rsch-badge rsch-badge-${this._esc(item.status || 'pending')}">${st.icon} ${st.label}</span></td>
                                    <td class="rsch-date">${dateLabel}</td>
                                    ${canEdit ? `<td class="rsch-actions">
                                        ${!canMod ? `
                                            <span class="rsch-locked-pill" title="Bài đã trình đã khoá — Chỉ BCN Khoa hoặc BS phụ trách lịch SHCM mới được sửa/xoá">🔒 Đã khoá</span>
                                        ` : `
                                            <div class="rsch-actions-group">
                                                ${(isManager && !isDone && item.presentDate) ? `
                                                    <button type="button" class="btn-icon rsch-act-insert" data-rsch-insert="${item.id}" onclick="ResearchPage.openInsertAtDate('${this._esc(item.presentDate)}')" title="Chèn bài mới tại ngày ${dateLabel} (dời các bài sau +2 tuần)" aria-label="Chèn bài mới tại ngày ${dateLabel}">${this._ico('plus', 14)}</button>
                                                    <button type="button" class="btn-icon rsch-act-done" data-rsch-mark-done="${item.id}" onclick="ResearchPage.markDoneQuick(${item.id})" title="Đánh dấu Đã trình 1 chạm" aria-label="Đánh dấu đã trình ${safeTitle}">${this._ico('check-circle', 14)}</button>
                                                ` : ''}
                                                <button type="button" class="btn-icon" data-rsch-edit="${item.id}" onclick="ResearchPage.openForm(${item.id})" title="${isDone ? 'Sửa (Quản trị SHCM)' : 'Sửa'}" aria-label="Sửa bài SHCM ${safeTitle}">${this._ico('edit', 14)}</button>
                                                <button type="button" class="btn-icon" data-rsch-delete="${item.id}" onclick="ResearchPage.deleteItem(${item.id})" title="${isDone ? 'Xoá (Quản trị SHCM)' : 'Xoá'}" aria-label="Xoá bài SHCM ${safeTitle}">${this._ico('trash', 14)}</button>
                                            </div>
                                        `}
                                    </td>` : ''}
                                </tr>`;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Mobile View: Modern Cards -->
            <div class="rsch-mobile-cards">
                ${filteredItems.length === 0 ? `
                    <div class="rsch-empty-state">
                        <span>🔍</span> Không tìm thấy bài SHCM nào phù hợp
                    </div>
                ` : filteredItems.map((item, idx) => {
                    const st = SHCM_STATUSES[item.status] || SHCM_STATUSES.pending;
                    const dateLabel = item.presentDate ? this._formatDisplayDate(item.presentDate) : 'Chưa định ngày';
                    const canMod = this._canModifyItem(item);
                    const safeTitle = this._esc(item.title || '');
                    return `
                    <div class="rsch-card-item rsch-card-${this._esc(item.status || 'pending')}" data-shcm-card-id="${item.id}" data-shcm-date="${this._esc(item.presentDate || '')}">
                        <div class="rsch-card-header">
                            <div class="rsch-card-doc-info">
                                ${Utils.renderAvatar({ id: item.doctorId || null, name: item.doctorName || 'BS' }, 'xs', { extraClass: 'rsch-doc-avatar' })}
                                <div class="rsch-doc-text">
                                    <span class="rsch-doc-name">${this._esc(item.doctorName || '—')}</span>
                                    <span class="rsch-card-idx">#${idx + 1}</span>
                                </div>
                            </div>
                            <span class="rsch-badge rsch-badge-${this._esc(item.status || 'pending')}">${st.icon} ${st.label}</span>
                        </div>
                        <div class="rsch-card-title">${this._eventBadgeHtml(item.eventType)}${safeTitle}</div>
                        <div class="rsch-card-footer">
                            <div class="rsch-card-meta">
                                <span class="rsch-card-date">📅 ${dateLabel}</span>
                                <span class="rsch-card-time">⏰ ${this._esc(settings.defaultTime || '15:30')} (${parseInt(settings.defaultDuration) || 30}p)</span>
                            </div>
                            ${canEdit ? `
                            <div class="rsch-card-actions">
                                ${!canMod ? `
                                    <span class="rsch-locked-pill" title="Bài đã trình đã khoá — Chỉ BCN Khoa hoặc BS phụ trách lịch SHCM mới được sửa/xoá">🔒 Đã khoá</span>
                                ` : `
                                    <button type="button" class="rsch-card-more-btn" data-rsch-more="${item.id}" onclick="ResearchPage.openMobileItemActionSheet(${item.id})" aria-label="Thao tác bài SHCM ${safeTitle}">⋮</button>
                                `}
                            </div>
                            ` : ''}
                        </div>
                    </div>
                    `;
                }).join('')}
            </div>
        </div>
        </div>
        `;
    },

    // After render: only safe registered -> pending auto transition (NO silent date shifting/dedup!)
    afterRender() {
        this._autoStatusTransition();
    },

    _autoStatusTransition() {
        if (!this._canManage()) return;
        const now = Date.now();
        const ONE_WEEK = 7 * 24 * 60 * 60 * 1000;
        const items = Store.getAll('shcmSchedule');
        let changed = 0;
        items.forEach(item => {
            if (item.status !== 'registered') return;
            const refDate = item.createdAt ? new Date(item.createdAt).getTime() : NaN;
            if (!Number.isFinite(refDate)) return;
            if (now - refDate >= ONE_WEEK) {
                Store.update('shcmSchedule', item.id, { status: 'pending' });
                changed++;
            }
        });
        if (changed > 0) console.log(`[SHCM] Auto-transitioned ${changed} registered → pending`);
    },

    // ===== Pure Date Planning Engine (Chronological, Never Sorts by ID) =====
    _computeDatePlan({ editingId = 0, targetDate = '', mode = 'single' }) {
        if (!targetDate) return { changes: [], conflicts: [], swapTarget: null, validSwap: false };
        const all = Store.getAll('shcmSchedule');
        const oldItem = editingId ? all.find(i => i.id === editingId) : null;
        const conflicts = all.filter(i => i.id !== editingId && i.presentDate === targetDate);
        const pendingConflict = conflicts.find(i => i.status !== 'done') || null;
        const validSwap = Boolean(
            oldItem &&
            oldItem.presentDate &&
            oldItem.presentDate !== targetDate &&
            conflicts.length === 1 &&
            pendingConflict
        );

        if (mode === 'swap') {
            if (!validSwap) {
                return { changes: [], conflicts, swapTarget: pendingConflict, validSwap: false };
            }
            return {
                changes: [{
                    id: pendingConflict.id,
                    title: pendingConflict.title || '',
                    doctorName: pendingConflict.doctorName || '—',
                    oldDate: pendingConflict.presentDate,
                    newDate: oldItem.presentDate,
                    reason: 'swap'
                }],
                conflicts,
                swapTarget: pendingConflict,
                validSwap: true
            };
        }

        if (mode === 'insert_shift') {
            const candidates = all
                .filter(i => i.id !== editingId && i.status !== 'done' && i.presentDate && i.presentDate >= targetDate)
                .sort((a, b) => a.presentDate.localeCompare(b.presentDate) || (a.id - b.id));
            const changes = [];
            let prevNewDate = targetDate;
            candidates.forEach(item => {
                let nextDate = this._addDaysIso(item.presentDate, 14);
                if (nextDate <= prevNewDate) {
                    nextDate = this._addDaysIso(prevNewDate, 14);
                }
                changes.push({
                    id: item.id,
                    title: item.title || '',
                    doctorName: item.doctorName || '—',
                    oldDate: item.presentDate,
                    newDate: nextDate,
                    reason: 'shift'
                });
                prevNewDate = nextDate;
            });
            return { changes, conflicts, swapTarget: pendingConflict, validSwap };
        }

        return { changes: [], conflicts, swapTarget: pendingConflict, validSwap };
    },

    _computeBulkShiftPlan(fromDate, deltaDays) {
        const delta = parseInt(deltaDays, 10) || 0;
        if (!fromDate || delta === 0) return [];
        const all = Store.getAll('shcmSchedule');
        return all
            .filter(i => i.status !== 'done' && i.presentDate && i.presentDate >= fromDate)
            .sort((a, b) => a.presentDate.localeCompare(b.presentDate) || (a.id - b.id))
            .map(i => ({
                id: i.id,
                title: i.title || '',
                doctorName: i.doctorName || '—',
                oldDate: i.presentDate,
                newDate: this._addDaysIso(i.presentDate, delta)
            }));
    },

    // ===== Undo Snapshot =====
    _saveUndoSnapshot(label) {
        this._lastUndoAction = {
            label,
            timestamp: Date.now(),
            shcm: JSON.parse(JSON.stringify(Store.getAll('shcmSchedule'))),
            plans: JSON.parse(JSON.stringify(Store.getAll('plans').filter(p => p.source === 'shcm')))
        };
    },

    dismissUndo() {
        this._lastUndoAction = null;
        App.renderCurrentPage();
    },

    undoLastAction() {
        if (!this._canManage() || !this._lastUndoAction) return;
        const snap = this._lastUndoAction;
        const currentShcm = Store.getAll('shcmSchedule');
        const snapIds = new Set(snap.shcm.map(i => i.id));

        // Remove items that were newly added after snapshot
        currentShcm.forEach(item => {
            if (!snapIds.has(item.id)) {
                Store.remove('shcmSchedule', item.id);
            }
        });

        // Restore or update existing items from snapshot
        snap.shcm.forEach(oldItem => {
            const cur = Store.getById('shcmSchedule', oldItem.id);
            if (cur) {
                Store.update('shcmSchedule', oldItem.id, { ...oldItem });
            } else {
                Store.add('shcmSchedule', { ...oldItem });
            }
        });

        // Restore linked SHCM plans
        const currentPlans = Store.getAll('plans').filter(p => p.source === 'shcm');
        const snapPlanIds = new Set(snap.plans.map(p => p.id));
        currentPlans.forEach(p => {
            if (!snapPlanIds.has(p.id)) {
                Store.remove('plans', p.id);
            }
        });
        snap.plans.forEach(oldP => {
            const curP = Store.getById('plans', oldP.id);
            if (curP) {
                Store.update('plans', oldP.id, { ...oldP });
            } else {
                Store.add('plans', { ...oldP });
            }
        });

        this._lastUndoAction = null;
        App.renderCurrentPage();
        Toast.success('Đã hoàn tác thao tác lịch SHCM');
    },

    // ===== Presenter Helper =====
    _initPresenterStateFromItem(item) {
        const doctors = this._getEligibleDoctors();
        const byId = new Map(doctors.map(d => [d.id, d]));

        let selectedDoctorIds = [];
        let presenterGroup = '';
        let customPresenters = '';

        if (item) {
            if (Array.isArray(item.doctorIds) && item.doctorIds.length > 0) {
                selectedDoctorIds = item.doctorIds.map(Number).filter(id => byId.has(id));
            }
            if (item.presenterGroup) {
                presenterGroup = item.presenterGroup;
            }
            if (item.customPresenters) {
                customPresenters = item.customPresenters;
            }
            // Fallback parsing for legacy records without doctorIds/presenterGroup/customPresenters
            if (selectedDoctorIds.length === 0 && !presenterGroup && !customPresenters) {
                const rawName = (item.doctorName || '').trim();
                if (SHCM_PRESET_GROUPS.includes(rawName)) {
                    presenterGroup = rawName;
                } else if (rawName && (/[-–—,&]/.test(rawName) || /BSNT|Khách|Khoa/i.test(rawName))) {
                    // Multi-presenter or group/guest legacy string: try matching known doctors by full name substring, otherwise keep verbatim
                    const matchedIds = [];
                    const parts = rawName.split(/\s*(?:[-–—]|,|&)\s*/).map(p => p.trim()).filter(Boolean);
                    const unmatched = [];
                    parts.forEach(part => {
                        const found = doctors.find(d => part.toLowerCase().includes(d.name.toLowerCase()));
                        if (found && !matchedIds.includes(found.id)) {
                            matchedIds.push(found.id);
                        } else {
                            unmatched.push(part);
                        }
                    });
                    if (matchedIds.length > 0) {
                        selectedDoctorIds = matchedIds;
                        customPresenters = unmatched.join(', ');
                    } else {
                        customPresenters = rawName;
                    }
                } else if (item.doctorId && byId.has(Number(item.doctorId))) {
                    selectedDoctorIds = [Number(item.doctorId)];
                } else if (rawName) {
                    customPresenters = rawName;
                }
            }
        }

        return { selectedDoctorIds, presenterGroup, customPresenters };
    },

    _composePresenterSummary() {
        const st = this._formState;
        if (!st) return { doctorId: null, doctorIds: [], presenterGroup: '', customPresenters: '', doctorName: '' };
        const doctors = this._getEligibleDoctors();
        const byId = new Map(doctors.map(d => [d.id, d]));
        const parts = [];
        if (st.presenterGroup) parts.push(st.presenterGroup);
        st.selectedDoctorIds.forEach(id => {
            const doc = byId.get(Number(id));
            if (doc) parts.push(`${doc.title} ${doc.name}`.trim());
        });
        const custom = (st.customPresenters || '').trim();
        if (custom) parts.push(custom);
        return {
            doctorId: st.selectedDoctorIds.length > 0 ? Number(st.selectedDoctorIds[0]) : null,
            doctorIds: [...st.selectedDoctorIds],
            presenterGroup: st.presenterGroup || '',
            customPresenters: custom,
            doctorName: parts.join(', ')
        };
    },

    _renderPresenterChips() {
        const box = document.getElementById('shcm-presenter-chips');
        const preview = document.getElementById('shcm-presenter-preview');
        const st = this._formState;
        if (!box || !st) return;

        const doctors = this._getEligibleDoctors();
        const byId = new Map(doctors.map(d => [d.id, d]));
        const chips = [];

        if (st.presenterGroup) {
            chips.push(`<span class="shcm-chip shcm-chip-group">${this._esc(st.presenterGroup)} <button type="button" class="shcm-chip-x" onclick="ResearchPage._clearGroup()" aria-label="Bỏ nhóm ${this._esc(st.presenterGroup)}">×</button></span>`);
        }
        st.selectedDoctorIds.forEach(id => {
            const doc = byId.get(Number(id));
            if (!doc) return;
            const lbl = `${doc.title} ${doc.name}`.trim();
            chips.push(`<span class="shcm-chip">${this._esc(lbl)} <button type="button" class="shcm-chip-x" onclick="ResearchPage._removeDoctorChip(${doc.id})" aria-label="Bỏ ${this._esc(lbl)}">×</button></span>`);
        });

        box.innerHTML = chips.length > 0
            ? chips.join('')
            : '<span class="shcm-chip-empty">Chưa chọn bác sĩ hoặc nhóm (có thể nhập tên khách mời bên dưới)</span>';

        document.querySelectorAll('[data-shcm-group-btn]').forEach(btn => {
            btn.classList.toggle('is-active', btn.getAttribute('data-shcm-group-btn') === st.presenterGroup);
        });

        if (preview) {
            const summary = this._composePresenterSummary();
            preview.textContent = summary.doctorName ? `Hiển thị: ${summary.doctorName}` : 'Vui lòng chọn ít nhất 1 báo cáo viên hoặc nhóm.';
        }
    },

    _addDoctorFromSelect(sel) {
        if (!this._formState || !sel || !sel.value) return;
        const id = parseInt(sel.value, 10);
        if (id && !this._formState.selectedDoctorIds.includes(id)) {
            this._formState.selectedDoctorIds.push(id);
        }
        sel.value = '';
        this._renderPresenterChips();
    },

    _removeDoctorChip(id) {
        if (!this._formState) return;
        this._formState.selectedDoctorIds = this._formState.selectedDoctorIds.filter(x => x !== Number(id));
        this._renderPresenterChips();
    },

    _toggleGroup(groupName) {
        if (!this._formState) return;
        this._formState.presenterGroup = this._formState.presenterGroup === groupName ? '' : groupName;
        this._renderPresenterChips();
    },

    _clearGroup() {
        if (!this._formState) return;
        this._formState.presenterGroup = '';
        this._renderPresenterChips();
    },

    _onCustomPresentersInput(val) {
        if (!this._formState) return;
        this._formState.customPresenters = val;
        const preview = document.getElementById('shcm-presenter-preview');
        if (preview) {
            const summary = this._composePresenterSummary();
            preview.textContent = summary.doctorName ? `Hiển thị: ${summary.doctorName}` : 'Vui lòng chọn ít nhất 1 báo cáo viên hoặc nhóm.';
        }
    },

    _setEventType(evType) {
        if (!this._formState || !SHCM_EVENT_TYPES[evType]) return;
        this._formState.eventType = evType;
        document.querySelectorAll('[data-shcm-ev-btn]').forEach(btn => {
            btn.classList.toggle('is-active', btn.getAttribute('data-shcm-ev-btn') === evType);
        });
    },

    _setDateMode(mode) {
        if (!this._formState) return;
        if (!this._canManage() && mode !== 'single') return;
        this._formState.mode = mode;
        this._formState.modeUserSelected = true;
        document.querySelectorAll('input[name="shcmDateMode"]').forEach(r => {
            r.checked = (r.value === mode);
            const card = r.closest('.shcm-mode-card');
            if (card) card.classList.toggle('is-active', r.checked);
        });
        this._updateImpactPreview();
    },

    _pickQuickDate(isoDate) {
        const form = document.getElementById('shcm-form');
        if (!form) return;
        const disp = form.presentDateDisplay;
        const native = form.presentDate;
        if (native) native.value = isoDate;
        if (disp) disp.value = this._formatDisplayDate(isoDate);
        document.querySelectorAll('[data-shcm-monday]').forEach(btn => {
            btn.classList.toggle('is-active', btn.getAttribute('data-shcm-monday') === isoDate);
        });
        this._onFormDateChanged();
    },

    _onDisplayDateInput(input) {
        const iso = this._parseDisplayToIso(input.value);
        if (iso && input.form && input.form.presentDate) {
            input.form.presentDate.value = iso;
        }
        this._onFormDateChanged();
    },

    _onNativeDateChange(input) {
        if (input.value && input.form && input.form.presentDateDisplay) {
            input.form.presentDateDisplay.value = this._formatDisplayDate(input.value);
        }
        this._onFormDateChanged();
    },

    _getFormIsoDate() {
        const form = document.getElementById('shcm-form');
        if (!form) return '';
        const dispIso = this._parseDisplayToIso(form.presentDateDisplay?.value || '');
        if (dispIso) return dispIso;
        return form.presentDate?.value || '';
    },

    _onFormDateChanged() {
        if (!this._formState) return;
        const iso = this._getFormIsoDate();
        document.querySelectorAll('[data-shcm-monday]').forEach(btn => {
            btn.classList.toggle('is-active', btn.getAttribute('data-shcm-monday') === iso);
        });
        // Auto-suggest insert_shift if user hasn't manually picked a mode and collides on a manager form
        const planCheck = this._computeDatePlan({ editingId: this._formState.editingId, targetDate: iso, mode: 'single' });
        const swapInput = document.querySelector('input[name="shcmDateMode"][value="swap"]');
        const swapCard = swapInput ? swapInput.closest('.shcm-mode-card') : null;
        if (swapInput && swapCard) {
            swapInput.disabled = !planCheck.validSwap;
            swapCard.classList.toggle('is-disabled', !planCheck.validSwap);
            const swapDesc = swapCard.querySelector('.shcm-mode-desc');
            if (swapDesc) {
                swapDesc.textContent = planCheck.validSwap
                    ? `Đổi chỗ với: ${planCheck.swapTarget.doctorName} (${this._formatDisplayDate(planCheck.swapTarget.presentDate)})`
                    : 'Bật khi sửa bài đã có ngày và ngày mới trùng đúng 1 bài Chưa trình khác.';
            }
            if (!planCheck.validSwap && this._formState.mode === 'swap') {
                this._formState.mode = 'single';
                this._formState.modeUserSelected = false;
            }
        }
        if (this._canManage() && !this._formState.modeUserSelected) {
            const hasPendingConflict = planCheck.conflicts.some(c => c.status !== 'done');
            const desired = hasPendingConflict ? 'insert_shift' : 'single';
            this._formState.mode = desired;
            document.querySelectorAll('input[name="shcmDateMode"]').forEach(r => {
                r.checked = (r.value === desired);
                const card = r.closest('.shcm-mode-card');
                if (card) card.classList.toggle('is-active', r.checked);
            });
        }
        this._updateImpactPreview();
    },

    _updateImpactPreview() {
        const box = document.getElementById('shcm-impact-preview');
        if (!box || !this._formState) return;
        const iso = this._getFormIsoDate();
        if (!iso) {
            box.innerHTML = '<div class="shcm-impact-empty">Chọn ngày trình để xem trước tác động lên lịch.</div>';
            return;
        }

        const mode = this._canManage() ? (this._formState.mode || 'single') : 'single';
        const plan = this._computeDatePlan({ editingId: this._formState.editingId, targetDate: iso, mode });

        if (mode === 'single') {
            if (plan.conflicts.length > 0) {
                const names = plan.conflicts.map(c => `<strong>${this._esc(c.doctorName)}</strong> ("${this._esc(c.title)}")`).join(', ');
                box.innerHTML = `<div class="shcm-impact-warn">⚠️ Ngày <strong>${this._formatDisplayDate(iso)}</strong> đang có bài: ${names}. Ở chế độ <strong>Chỉ lưu bài này</strong>, hệ thống <strong>KHÔNG</strong> tự dời bài nào khác.</div>`;
            } else {
                box.innerHTML = `<div class="shcm-impact-ok">✅ Không trùng ngày và không có bài nào khác bị thay đổi ngày.</div>`;
            }
            return;
        }

        if (mode === 'swap') {
            if (!plan.validSwap || plan.changes.length === 0) {
                box.innerHTML = `<div class="shcm-impact-warn">Chọn ngày đang có đúng 1 bài Chưa trình khác để hoán đổi.</div>`;
                return;
            }
            const ch = plan.changes[0];
            box.innerHTML = `
                <div class="shcm-impact-header">🔁 Xem trước hoán đổi (1 bài bị đổi ngày):</div>
                <table class="shcm-impact-table">
                    <thead><tr><th>Bác sĩ &amp; Đề tài</th><th>Ngày cũ</th><th>Ngày mới</th></tr></thead>
                    <tbody>
                        <tr>
                            <td><strong>${this._esc(ch.doctorName)}</strong><div class="shcm-imp-title">${this._esc(ch.title)}</div></td>
                            <td>${this._formatDisplayDate(ch.oldDate)}</td>
                            <td class="shcm-imp-new">${this._formatDisplayDate(ch.newDate)}</td>
                        </tr>
                    </tbody>
                </table>`;
            return;
        }

        // insert_shift
        if (plan.changes.length === 0) {
            box.innerHTML = `<div class="shcm-impact-ok">✅ Không có bài Chưa trình nào từ ngày <strong>${this._formatDisplayDate(iso)}</strong> trở về sau bị ảnh hưởng.</div>`;
            return;
        }

        box.innerHTML = `
            <div class="shcm-impact-header">📅 Xem trước: Sẽ tự dời <strong>${plan.changes.length}</strong> bài Chưa trình từ ngày ${this._formatDisplayDate(iso)} trở đi (không đụng bài Đã trình):</div>
            <div class="shcm-impact-scroll">
                <table class="shcm-impact-table">
                    <thead><tr><th>Bác sĩ &amp; Đề tài</th><th>Ngày cũ</th><th>Ngày mới</th></tr></thead>
                    <tbody>
                        ${plan.changes.map(ch => `
                            <tr>
                                <td><strong>${this._esc(ch.doctorName)}</strong><div class="shcm-imp-title">${this._esc(ch.title)}</div></td>
                                <td>${this._formatDisplayDate(ch.oldDate)}</td>
                                <td class="shcm-imp-new">${this._formatDisplayDate(ch.newDate)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>`;
    },

    // ===== CRUD =====
    openInsertAtDate(isoDate) {
        if (!this._canManage()) return;
        this.openForm(0, { insertAtDate: isoDate, defaultMode: 'insert_shift' });
    },

    openForm(id = 0, options = {}) {
        if (!this._canEdit()) return;
        const item = id ? Store.getById('shcmSchedule', id) : null;
        const isManager = this._canManage();

        if (item && item.status === 'done' && !isManager) {
            Toast.warning('🔒 Bài đã trình đã bị khoá. Chỉ BCN Khoa hoặc BS phụ trách lịch SHCM mới có quyền chỉnh sửa.');
            return;
        }

        const doctors = this._getEligibleDoctors();
        const pres = this._initPresenterStateFromItem(item);
        const initDate = options.insertAtDate || item?.presentDate || '';
        const initMode = isManager ? (options.defaultMode || 'single') : 'single';
        const initEventType = (item && SHCM_EVENT_TYPES[item.eventType]) ? item.eventType : 'khoa';
        const initStatus = item?.status || (isManager ? 'pending' : 'registered');

        this._formState = {
            editingId: id || 0,
            selectedDoctorIds: pres.selectedDoctorIds,
            presenterGroup: pres.presenterGroup,
            customPresenters: pres.customPresenters,
            eventType: initEventType,
            mode: initMode,
            modeUserSelected: Boolean(options.defaultMode)
        };

        const quickMondays = this._getQuickMondayChips(id || 0);
        const titleText = item
            ? (item.status === 'done' ? 'Sửa bài SHCM (Quản trị SHCM)' : 'Sửa bài SHCM')
            : (options.insertAtDate ? `Chèn bài SHCM tại ngày ${this._formatDisplayDate(options.insertAtDate)}` : (isManager ? 'Thêm bài SHCM' : 'Đăng ký bài SHCM'));

        Modal.open(titleText, `
            <form id="shcm-form" class="shcm-form" onsubmit="ResearchPage.save(event, ${id || 0})">
                ${(item && item.status === 'done') ? `
                    <div class="shcm-banner shcm-banner-warn">
                        <span>🔒</span>
                        <span><strong>Lưu ý:</strong> Bài này đã hoàn thành trình bày (Đã trình). Bạn đang sửa với quyền Quản trị lịch SHCM.</span>
                    </div>
                ` : ''}
                ${options.insertAtDate ? `
                    <div class="shcm-banner shcm-banner-info">
                        <span>📌</span>
                        <span>Đang chèn bài mới tại <strong>${this._formatDisplayDate(options.insertAtDate)}</strong>. Kiểm tra bảng xem trước bên dưới trước khi bấm Lưu.</span>
                    </div>
                ` : ''}

                <div class="form-group">
                    <label class="form-label">Bác sĩ trình bày / Nhóm báo cáo</label>
                    <div id="shcm-presenter-chips" class="shcm-presenter-chips"></div>
                    <div class="shcm-presenter-controls">
                        <select class="form-select shcm-doc-select" id="shcm-doc-add-select" aria-label="Thêm bác sĩ báo cáo" onchange="ResearchPage._addDoctorFromSelect(this)">
                            <option value="">＋ Thêm bác sĩ trong khoa...</option>
                            ${doctors.map(s => `<option value="${s.id}">${this._esc(s.title)} ${this._esc(s.name)}</option>`).join('')}
                        </select>
                        <div class="shcm-quick-groups">
                            ${SHCM_PRESET_GROUPS.map(g => `<button type="button" class="shcm-group-btn" data-shcm-group-btn="${this._esc(g)}" onclick="ResearchPage._toggleGroup('${this._esc(g)}')">${this._esc(g)}</button>`).join('')}
                        </div>
                    </div>
                    <input type="text" class="form-input shcm-custom-input" id="shcm-custom-presenters" name="customPresenters" placeholder="Khách mời / BSNT / Đồng báo cáo khác (tùy chọn, vd: BSNT. Trâm Anh)" value="${this._esc(pres.customPresenters)}" oninput="ResearchPage._onCustomPresentersInput(this.value)">
                    <div id="shcm-presenter-preview" class="shcm-presenter-preview"></div>
                </div>

                <div class="form-group">
                    <label class="form-label" for="shcm-title-input">Tên bài trình bày (hỗ trợ nhiều dòng)</label>
                    <textarea id="shcm-title-input" class="form-textarea form-textarea--medium" name="title" rows="3" required placeholder="Nhập tên bài báo cáo hoặc danh sách nội dung 1., 2.">${this._esc(item?.title || '')}</textarea>
                </div>

                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Phân loại sự kiện</label>
                        <div class="shcm-event-pills">
                            ${Object.entries(SHCM_EVENT_TYPES).map(([k, v]) => `
                                <button type="button" class="shcm-ev-pill ${initEventType === k ? 'is-active' : ''}" data-shcm-ev-btn="${k}" onclick="ResearchPage._setEventType('${k}')">${this._esc(v.shortLabel)}</button>
                            `).join('')}
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="form-label" for="shcm-status-select">Tiến độ</label>
                        <select id="shcm-status-select" class="form-select" name="status">
                            ${Object.entries(SHCM_STATUSES)
                                .filter(([k]) => isManager || k !== 'done')
                                .map(([k, v]) => `<option value="${k}" ${initStatus === k ? 'selected' : ''}>${v.icon} ${v.label}</option>`)
                                .join('')}
                        </select>
                    </div>
                </div>

                <div class="form-group">
                    <label class="form-label" for="shcm-date-display">Ngày trình (dd/mm/yyyy)</label>
                    <div class="shcm-date-input-row">
                        <input id="shcm-date-display" class="form-input shcm-date-display" type="text" name="presentDateDisplay"
                            placeholder="dd/mm/yyyy"
                            pattern="\\d{2}/\\d{2}/\\d{4}"
                            value="${initDate ? this._formatDisplayDate(initDate) : ''}"
                            oninput="ResearchPage._onDisplayDateInput(this)">
                        <input id="shcm-date-native" type="date" name="presentDate" value="${this._esc(initDate)}"
                            class="shcm-date-picker"
                            aria-label="Chọn ngày từ lịch"
                            title="Chọn từ lịch"
                            onchange="ResearchPage._onNativeDateChange(this)">
                    </div>
                    <div class="shcm-quick-mondays">
                        <span class="shcm-qm-lbl">Thứ 2 định kỳ:</span>
                        ${quickMondays.map(c => `
                            <button type="button" class="shcm-monday-chip ${c.iso === initDate ? 'is-active' : ''} ${c.occupied ? 'is-occupied' : 'is-free'}" data-shcm-monday="${c.iso}" onclick="ResearchPage._pickQuickDate('${c.iso}')" title="${c.fullLabel}${c.occupied ? ' (đang có bài)' : ' (trống)'}">
                                ${c.label} <span>${c.occupied ? '· Có bài' : '· Trống'}</span>
                            </button>
                        `).join('')}
                    </div>
                </div>

                ${isManager ? `
                <div class="form-group" id="shcm-mode-section">
                    <label class="form-label">Chế độ xử lý ngày</label>
                    <div class="shcm-mode-grid">
                        <label class="shcm-mode-card ${initMode === 'single' ? 'is-active' : ''}">
                            <input type="radio" name="shcmDateMode" value="single" ${initMode === 'single' ? 'checked' : ''} onchange="ResearchPage._setDateMode('single')">
                            <div>
                                <div class="shcm-mode-title">Chỉ lưu bài này</div>
                                <div class="shcm-mode-desc">Không tự thay đổi ngày của bất kỳ bài nào khác.</div>
                            </div>
                        </label>
                        <label class="shcm-mode-card ${initMode === 'insert_shift' ? 'is-active' : ''}">
                            <input type="radio" name="shcmDateMode" value="insert_shift" ${initMode === 'insert_shift' ? 'checked' : ''} onchange="ResearchPage._setDateMode('insert_shift')">
                            <div>
                                <div class="shcm-mode-title">Chèn &amp; dời bài sau (+2 tuần)</div>
                                <div class="shcm-mode-desc">Sắp theo ngày trình; chỉ đẩy các bài Chưa trình từ ngày này trở về sau.</div>
                            </div>
                        </label>
                        <label class="shcm-mode-card ${initMode === 'swap' ? 'is-active' : ''}">
                            <input type="radio" name="shcmDateMode" value="swap" ${initMode === 'swap' ? 'checked' : ''} onchange="ResearchPage._setDateMode('swap')">
                            <div>
                                <div class="shcm-mode-title">Hoán đổi ngày với bài trùng</div>
                                <div class="shcm-mode-desc">Bật khi sửa bài đã có ngày và ngày mới trùng đúng 1 bài Chưa trình khác.</div>
                            </div>
                        </label>
                    </div>
                </div>
                ` : ''}

                <div id="shcm-impact-preview" class="shcm-impact-box"></div>

                <div class="modal-footer">
                    ${(item && this._canModifyItem(item)) ? `<button type="button" class="btn btn-danger" onclick="ResearchPage.deleteItem(${id});Modal.close()">Xoá</button>` : ''}
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="submit" class="btn btn-primary" id="shcm-save-btn">${item ? 'Cập nhật' : (isManager ? 'Lưu bài SHCM' : 'Đăng ký')}</button>
                </div>
            </form>
        `);

        // Hydrate dynamic preview UI
        this._renderPresenterChips();
        this._onFormDateChanged();
    },

    save(e, id) {
        if (!this._canEdit()) return;
        e.preventDefault();
        const oldItem = id ? Store.getById('shcmSchedule', id) : null;
        const isManager = this._canManage();

        if (oldItem && oldItem.status === 'done' && !isManager) {
            Toast.error('⛔ Bài đã trình đã bị khoá. Chỉ BCN Khoa hoặc BS phụ trách lịch SHCM mới có quyền chỉnh sửa.');
            return;
        }

        const pres = this._composePresenterSummary();
        if (!pres.doctorName) {
            Toast.warning('Vui lòng chọn ít nhất 1 bác sĩ, nhóm (BCN Khoa/Khoa PTĐTT) hoặc nhập tên khách mời.');
            return;
        }

        const f = new FormData(e.target);
        const title = (f.get('title') || '').trim();
        if (!title) {
            Toast.warning('Vui lòng nhập tên bài trình bày.');
            return;
        }

        const displayVal = (f.get('presentDateDisplay') || '').trim();
        const nativeVal = (f.get('presentDate') || '').trim();
        const presentDate = this._parseDisplayToIso(displayVal) || (this._parseIsoDate(nativeVal) ? nativeVal : null);
        if (!presentDate) {
            Toast.warning('Ngày trình chưa hợp lệ (định dạng dd/mm/yyyy).');
            return;
        }

        let status = f.get('status') || (isManager ? 'pending' : 'registered');
        if (!isManager && status === 'done') status = 'pending';

        const eventType = (this._formState && SHCM_EVENT_TYPES[this._formState.eventType]) ? this._formState.eventType : 'khoa';
        const mode = isManager ? (this._formState?.mode || 'single') : 'single';
        const plan = this._computeDatePlan({ editingId: id || 0, targetDate: presentDate, mode });

        if (mode === 'swap' && !plan.validSwap) {
            Toast.warning('Không thể hoán đổi: cần sửa một bài đã có ngày và chọn ngày đang có đúng 1 bài Chưa trình khác.');
            return;
        }

        if (plan.changes.length > 0) {
            const label = mode === 'swap'
                ? `Hoán đổi ngày với "${plan.changes[0].doctorName}"`
                : `Chèn bài "${pres.doctorName}" (${this._formatDisplayDate(presentDate)}) và dời ${plan.changes.length} bài sau`;
            this._saveUndoSnapshot(label);
        }

        const data = {
            doctorId: pres.doctorId,
            doctorIds: pres.doctorIds,
            presenterGroup: pres.presenterGroup,
            customPresenters: pres.customPresenters,
            doctorName: pres.doctorName,
            title,
            status,
            eventType,
            presentDate,
        };
        if (!id) {
            data.createdAt = new Date().toISOString();
        }

        let savedItem = null;
        if (id) {
            Store.update('shcmSchedule', id, data);
            savedItem = Store.getById('shcmSchedule', id);
        } else {
            savedItem = Store.add('shcmSchedule', data);
        }

        // Apply explicit planned shifts / swap (only on user-confirmed mode)
        plan.changes.forEach(ch => {
            Store.update('shcmSchedule', ch.id, { presentDate: ch.newDate });
            const updatedPeer = Store.getById('shcmSchedule', ch.id);
            if (updatedPeer) this._syncPlan(updatedPeer);
        });

        if (savedItem) {
            this._syncPlan(savedItem);
        }

        this._formState = null;
        Modal.close();
        App.renderCurrentPage();
        if (plan.changes.length > 0) {
            Toast.success(mode === 'swap'
                ? 'Đã hoán đổi ngày trình SHCM (có thể bấm Hoàn tác)'
                : `Đã lưu bài SHCM và dời ${plan.changes.length} bài Chưa trình phía sau (+2 tuần)`);
        } else {
            Toast.success(id ? 'Đã cập nhật bài SHCM' : 'Đã thêm bài SHCM mới');
        }
    },

    // ===== Bulk Shift Tool =====
    openBulkShiftModal() {
        if (!this._canManage()) return;
        const allPending = Store.getAll('shcmSchedule')
            .filter(i => i.status !== 'done' && i.presentDate)
            .sort((a, b) => a.presentDate.localeCompare(b.presentDate) || (a.id - b.id));
        const defaultFrom = allPending.length > 0 ? allPending[0].presentDate : this._nextMondayIso(this._todayIso());

        Modal.open('Dời lịch SHCM hàng loạt', `
            <div class="shcm-bulk-form">
                <div class="shcm-banner shcm-banner-info">
                    <span>📅</span>
                    <span>Dùng khi khoa nghỉ lễ, Tết hoặc hội nghị đột xuất. Chỉ ảnh hưởng các bài <strong>Chưa trình / Mới đăng ký</strong> từ ngày chọn trở về sau.</span>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label" for="shcm-bulk-from">Từ ngày (bao gồm ngày này)</label>
                        <input id="shcm-bulk-from" type="date" class="form-input" value="${this._esc(defaultFrom)}" onchange="ResearchPage._updateBulkPreview()">
                    </div>
                    <div class="form-group">
                        <label class="form-label" for="shcm-bulk-delta">Số ngày dời</label>
                        <input id="shcm-bulk-delta" type="number" class="form-input" value="14" step="7" onchange="ResearchPage._updateBulkPreview()" oninput="ResearchPage._updateBulkPreview()">
                    </div>
                </div>
                <div class="shcm-bulk-presets">
                    <button type="button" class="shcm-monday-chip" onclick="ResearchPage._setBulkDelta(-14)">−2 tuần (−14d)</button>
                    <button type="button" class="shcm-monday-chip" onclick="ResearchPage._setBulkDelta(-7)">−1 tuần (−7d)</button>
                    <button type="button" class="shcm-monday-chip" onclick="ResearchPage._setBulkDelta(7)">+1 tuần (+7d)</button>
                    <button type="button" class="shcm-monday-chip is-active" onclick="ResearchPage._setBulkDelta(14)">+2 tuần (+14d)</button>
                </div>
                <div id="shcm-bulk-preview" class="shcm-impact-box"></div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="button" class="btn btn-primary" id="shcm-bulk-apply-btn" onclick="ResearchPage.applyBulkShift()">Áp dụng dời lịch</button>
                </div>
            </div>
        `);
        this._updateBulkPreview();
    },

    _setBulkDelta(days) {
        const el = document.getElementById('shcm-bulk-delta');
        if (el) el.value = String(days);
        document.querySelectorAll('.shcm-bulk-presets .shcm-monday-chip').forEach(btn => {
            btn.classList.toggle('is-active', btn.textContent.includes(`(${days > 0 ? '+' : '−'}${Math.abs(days)}d)`));
        });
        this._updateBulkPreview();
    },

    _updateBulkPreview() {
        const box = document.getElementById('shcm-bulk-preview');
        const applyBtn = document.getElementById('shcm-bulk-apply-btn');
        const fromDate = document.getElementById('shcm-bulk-from')?.value || '';
        const delta = parseInt(document.getElementById('shcm-bulk-delta')?.value || '0', 10) || 0;
        if (!box) return;

        const plan = this._computeBulkShiftPlan(fromDate, delta);
        if (applyBtn) applyBtn.disabled = plan.length === 0;
        if (delta === 0) {
            box.innerHTML = '<div class="shcm-impact-warn">Nhập số ngày khác 0 để xem trước lịch dời.</div>';
            return;
        }
        if (plan.length === 0) {
            box.innerHTML = '<div class="shcm-impact-ok">Không có bài Chưa trình nào từ ngày này trở về sau.</div>';
            return;
        }
        const dirText = delta > 0 ? `đẩy lùi +${delta} ngày` : `kéo sớm ${delta} ngày`;
        box.innerHTML = `
            <div class="shcm-impact-header">Sẽ ${dirText} cho <strong>${plan.length}</strong> bài Chưa trình:</div>
            <div class="shcm-impact-scroll">
                <table class="shcm-impact-table">
                    <thead><tr><th>Bác sĩ &amp; Đề tài</th><th>Ngày cũ</th><th>Ngày mới</th></tr></thead>
                    <tbody>
                        ${plan.map(ch => `
                            <tr>
                                <td><strong>${this._esc(ch.doctorName)}</strong><div class="shcm-imp-title">${this._esc(ch.title)}</div></td>
                                <td>${this._formatDisplayDate(ch.oldDate)}</td>
                                <td class="shcm-imp-new">${this._formatDisplayDate(ch.newDate)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>`;
    },

    applyBulkShift() {
        if (!this._canManage()) return;
        const fromDate = document.getElementById('shcm-bulk-from')?.value || '';
        const delta = parseInt(document.getElementById('shcm-bulk-delta')?.value || '0', 10) || 0;
        const plan = this._computeBulkShiftPlan(fromDate, delta);
        if (plan.length === 0) {
            Toast.info('Không có bài nào cần dời.');
            return;
        }
        const label = `Dời ${plan.length} bài từ ${this._formatDisplayDate(fromDate)} (${delta > 0 ? '+' : ''}${delta} ngày)`;
        this._saveUndoSnapshot(label);

        plan.forEach(ch => {
            Store.update('shcmSchedule', ch.id, { presentDate: ch.newDate });
            const updated = Store.getById('shcmSchedule', ch.id);
            if (updated) this._syncPlan(updated);
        });

        Modal.close();
        App.renderCurrentPage();
        Toast.success(`Đã dời ${plan.length} bài SHCM (${delta > 0 ? '+' : ''}${delta} ngày)`);
    },

    markDoneQuick(id) {
        if (!this._canManage()) return;
        const item = Store.getById('shcmSchedule', id);
        if (!item || item.status === 'done') return;
        this._saveUndoSnapshot(`Đánh dấu Đã trình "${item.doctorName || ''}"`);
        Store.update('shcmSchedule', id, { status: 'done' });
        const updated = Store.getById('shcmSchedule', id);
        if (updated) this._syncPlan(updated);
        App.renderCurrentPage();
        Toast.success('Đã đánh dấu Đã trình (có thể bấm Hoàn tác nếu nhầm)');
    },

    async deleteItem(id) {
        if (!this._canEdit()) return;
        const item = Store.getById('shcmSchedule', id);
        if (!item) return;

        if (!this._canModifyItem(item)) {
            Toast.error('⛔ Bài đã trình đã bị khoá. Chỉ BCN Khoa hoặc BS phụ trách lịch SHCM mới có quyền xoá.');
            return;
        }

        const confirmed = await Confirm.show({
            title: 'Xoá bài SHCM',
            message: `Bạn có chắc chắn muốn xoá bài SHCM "${this._esc(item.title)}"?<br>Hành động này không thể hoàn tác.`,
            icon: '🗑️',
            type: 'danger',
            confirmText: 'Xoá bài',
            cancelText: 'Giữ lại'
        });
        if (!confirmed) return;
        if (item.planId) {
            Store.remove('plans', item.planId);
        }
        Store.remove('shcmSchedule', id);
        Modal.close();
        App.renderCurrentPage();
        Toast.success('Đã xoá bài SHCM');
    },

    // ===== Plan sync =====
    _syncPlan(item) {
        if (!this._canEdit()) return false;
        if (!item || !item.presentDate) return false;
        const settings = this._getSettings();
        const planData = {
            title: `Sinh hoạt chuyên môn BS`,
            date: item.presentDate,
            time: settings.defaultTime,
            duration: settings.defaultDuration,
            type: 'training',
            responsible: item.doctorId !== undefined ? item.doctorId : null,
            location: 'Phòng 7.14',
            note: `${item.doctorName || ''}: ${item.title || ''}`,
            source: 'shcm',
            shcmId: item.id
        };

        if (item.planId) {
            const existing = Store.getById('plans', item.planId);
            if (existing) {
                const unchanged = Object.keys(planData).every(k => existing[k] === planData[k]);
                if (unchanged) return false;
                Store.update('plans', item.planId, planData);
                return true;
            }
        }
        const newPlan = Store.add('plans', planData);
        Store.update('shcmSchedule', item.id, { planId: newPlan.id });
        return true;
    },

    // ===== Settings =====
    saveSettings() {
        if (!this._canManage()) return;
        const time = document.getElementById('shcm-default-time')?.value || '15:30';
        const durVal = parseInt(document.getElementById('shcm-default-dur')?.value, 10) || 30;
        const dur = durVal + 'm';
        const all = Store.getAll('shcmSettings');
        if (all && all.length > 0) {
            Store.update('shcmSettings', all[0].id, { defaultTime: time, defaultDuration: dur });
        } else {
            Store.add('shcmSettings', { defaultTime: time, defaultDuration: dur });
        }
        Toast.success('Đã lưu cài đặt giờ SHCM');
    },

    // ===== File management =====
    async loadFiles() {
        const container = document.getElementById('shcm-files-list');
        if (!container) return;
        try {
            const token = Auth.getToken();
            const resp = await fetch('/api/shcm/files', {
                headers: token ? { 'Authorization': 'Bearer ' + token } : {}
            });
            if (!resp.ok) throw new Error('Failed');
            const data = await resp.json();
            const files = data.files || [];
            const canEdit = this._canEdit();

            if (files.length === 0) {
                container.innerHTML = '<div class="rsch-empty-files">📂 Chưa có tài liệu nào được upload</div>';
                return;
            }

            container.innerHTML = files.map(f => `
                <div class="rsch-file-item">
                    <div class="rsch-file-icon">📄</div>
                    <div class="rsch-file-info">
                        <div class="rsch-file-name">${this._esc(f.name)}</div>
                        <div class="rsch-file-meta">${this._esc(f.size)} · ${this._esc(f.uploaded || '')}</div>
                    </div>
                    <div class="rsch-file-actions">
                        <button type="button" class="btn btn-secondary btn-sm" onclick="ResearchPage.downloadFile('${f.name.replace(/'/g, "\\'")}')" aria-label="Tải tài liệu ${this._esc(f.name)}">${this._ico('download', 14)} Tải</button>
                        ${canEdit ? `<button class="btn btn-danger btn-sm" onclick="ResearchPage.deleteFile('${f.name.replace(/'/g, "\\'")}')" aria-label="Xoá tài liệu ${this._esc(f.name)}">${this._ico('trash', 14)}</button>` : ''}
                    </div>
                </div>
            `).join('');
        } catch (err) {
            container.innerHTML = '<div class="rsch-error-files">Không thể tải danh sách file</div>';
        }
    },

    async downloadFile(filename) {
        try {
            const token = Auth.getToken();
            const resp = await fetch('/api/shcm/download/' + encodeURIComponent(filename), {
                headers: token ? { 'Authorization': 'Bearer ' + token } : {}
            });
            if (!resp.ok) throw new Error('Download failed (' + resp.status + ')');
            const blob = await resp.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                if (a.parentNode) a.parentNode.removeChild(a);
                URL.revokeObjectURL(url);
            }, 300);
        } catch (err) {
            Toast.error('Không thể tải tài liệu SHCM');
        }
    },

    async deleteFile(filename) {
        if (!this._canEdit()) return;
        const confirmed = await Confirm.show({
            title: 'Xoá file',
            message: `Bạn có chắc muốn xoá file <strong>${this._esc(filename)}</strong>?<br>Hành động này không thể hoàn tác.`,
            icon: '🗑️',
            type: 'danger',
            confirmText: 'Xoá file',
            cancelText: 'Giữ lại'
        });
        if (!confirmed) return;
        try {
            const token = Auth.getToken();
            const resp = await fetch('/api/shcm/delete/' + encodeURIComponent(filename), {
                method: 'DELETE',
                headers: token ? { 'Authorization': 'Bearer ' + token } : {}
            });
            if (!resp.ok) throw new Error('Delete failed');
            Toast.success('Đã xoá file');
            this.loadFiles();
        } catch (err) {
            Toast.error('Lỗi xoá file');
        }
    },

    // ===== EXPORT PNG =====
    async exportImage() {
        const btn = document.getElementById('shcm-export-btn');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang xuất...'; }

        try {
            const items = this._sortItems(Store.getAll('shcmSchedule'));
            const settings = this._getSettings();

            if (items.length === 0) {
                Toast.error('Chưa có bài SHCM nào để xuất');
                return;
            }

            const pad = n => String(n).padStart(2, '0');
            const stLabel = (status) => {
                const m = { done: '✅ Đã trình', pending: '⏳ Chưa trình', registered: '📝 Mới đăng ký' };
                return m[status] || status;
            };
            const stColor = (status) => {
                const m = { done: '#16a34a', pending: '#ea580c', registered: '#7c3aed' };
                return m[status] || '#64748b';
            };
            const stBg = (status) => {
                const m = { done: '#dcfce7', pending: '#fff7ed', registered: '#f3e8ff' };
                return m[status] || '#f1f5f9';
            };
            const evTag = (evType) => {
                if (evType === 'bv') return '<span style="display:inline-block;padding:1px 6px;margin-right:6px;border-radius:4px;font-size:10px;font-weight:700;background:#dbeafe;color:#1d4ed8">SHCM BV</span>';
                if (evType === 'clb') return '<span style="display:inline-block;padding:1px 6px;margin-right:6px;border-radius:4px;font-size:10px;font-weight:700;background:#fef3c7;color:#b45309">CLB / HN</span>';
                return '';
            };

            const tableRows = items.map((item, idx) => `
                <tr>
                    <td style="border:1px solid #cbd5e1;padding:10px 8px;text-align:center;font-weight:700;color:#64748b;font-size:13px">${idx + 1}</td>
                    <td style="border:1px solid #cbd5e1;padding:10px 12px;font-weight:600;font-size:13px;color:#1e293b;max-width:210px;line-height:1.35">${this._esc(item.doctorName || '—')}</td>
                    <td style="border:1px solid #cbd5e1;padding:10px 12px;font-size:13px;color:#334155;line-height:1.4">${evTag(item.eventType)}${this._esc(item.title || '—')}</td>
                    <td style="border:1px solid #cbd5e1;padding:10px 8px;text-align:center">
                        <span style="display:inline-block;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:700;background:${stBg(item.status)};color:${stColor(item.status)};border:1px solid ${stColor(item.status)}30">${stLabel(item.status)}</span>
                    </td>
                    <td style="border:1px solid #cbd5e1;padding:10px 8px;text-align:center;font-weight:600;font-size:13px;color:#1e293b">${this._formatDisplayDate(item.presentDate)}</td>
                </tr>
            `).join('');

            const done = items.filter(i => i.status === 'done').length;
            const pending = items.filter(i => i.status === 'pending').length;
            const registered = items.filter(i => i.status === 'registered').length;

            const user = this._esc(Auth.getSession()?.name || Auth.getSession()?.username || 'Hệ thống');
            const now = new Date();
            const timeStr = now.toLocaleTimeString('vi-VN');
            const dateStr = now.toLocaleDateString('vi-VN');

            const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8">
            <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600;700;800&family=Noto+Sans:wght@400;600;700;800&display=swap" rel="stylesheet">
            <style>*{margin:0;padding:0;box-sizing:border-box}body{background:#fff;font-family:'Be Vietnam Pro','Noto Sans',-apple-system,sans-serif}</style>
            </head><body>
            <div id="capture" style="padding:28px;width:960px;background:#fff">
                <div style="text-align:center;margin-bottom:20px">
                    <h2 style="font-size:20px;color:#000;font-weight:800;letter-spacing:normal">LỊCH SINH HOẠT CHUYÊN MÔN</h2>
                    <p data-export-dept-title style="margin:6px 0 0;font-size:14px;color:#334155;font-weight:600;white-space:nowrap">Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân</p>
                    <p style="margin:4px 0 0;font-size:13px;color:#64748b">Giờ SHCM: ${this._esc(settings.defaultTime)} · Thời lượng: ${parseInt(settings.defaultDuration) || 30} phút · Địa điểm: Phòng 7.14</p>
                </div>

                <div style="display:flex;gap:12px;margin-bottom:16px;justify-content:center">
                    <div style="padding:8px 16px;border-radius:8px;background:#f0f9ff;border:1px solid #bae6fd;text-align:center">
                        <div style="font-size:20px;font-weight:800;color:#1D2357">${items.length}</div>
                        <div style="font-size:11px;color:#64748b;font-weight:600">TỔNG BÀI</div>
                    </div>
                    <div style="padding:8px 16px;border-radius:8px;background:#dcfce7;border:1px solid #86efac;text-align:center">
                        <div style="font-size:20px;font-weight:800;color:#16a34a">${done}</div>
                        <div style="font-size:11px;color:#64748b;font-weight:600">ĐÃ TRÌNH</div>
                    </div>
                    <div style="padding:8px 16px;border-radius:8px;background:#fff7ed;border:1px solid #fed7aa;text-align:center">
                        <div style="font-size:20px;font-weight:800;color:#ea580c">${pending}</div>
                        <div style="font-size:11px;color:#64748b;font-weight:600">CHƯA TRÌNH</div>
                    </div>
                    <div style="padding:8px 16px;border-radius:8px;background:#f3e8ff;border:1px solid #d8b4fe;text-align:center">
                        <div style="font-size:20px;font-weight:800;color:#7c3aed">${registered}</div>
                        <div style="font-size:11px;color:#64748b;font-weight:600">MỚI ĐĂNG KÝ</div>
                    </div>
                </div>

                <table style="width:100%;border-collapse:collapse">
                    <thead><tr>
                        <th style="border:1.5px solid #94a3b8;background:#1e293b;color:#fff;padding:10px 8px;text-align:center;width:44px;font-size:12px">STT</th>
                        <th style="border:1.5px solid #94a3b8;background:#1e293b;color:#fff;padding:10px 12px;text-align:left;width:210px;font-size:12px">Bác sĩ / Nhóm</th>
                        <th style="border:1.5px solid #94a3b8;background:#1e293b;color:#fff;padding:10px 12px;text-align:left;font-size:12px">Tên bài trình bày</th>
                        <th style="border:1.5px solid #94a3b8;background:#1e293b;color:#fff;padding:10px 8px;text-align:center;width:110px;font-size:12px">Tiến độ</th>
                        <th style="border:1.5px solid #94a3b8;background:#1e293b;color:#fff;padding:10px 8px;text-align:center;width:100px;font-size:12px">Ngày trình</th>
                    </tr></thead>
                    <tbody>${tableRows}</tbody>
                </table>

                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:11px;color:#94a3b8">
                    <span>Xuất bởi: ${user}</span>
                    <span>Xuất lúc ${timeStr} — ${dateStr}</span>
                </div>
            </div></body></html>`;

            const iframe = document.createElement('iframe');
            iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1060px;height:3600px;border:none;opacity:0;pointer-events:none';
            document.body.appendChild(iframe);

            await new Promise(resolve => { iframe.onload = resolve; iframe.srcdoc = fullHtml; });
            await new Promise(r => setTimeout(r, 500));

            const captureEl = iframe.contentDocument.getElementById('capture');
            await Utils.loadScript('html2canvas');
            const EXPORT_SCALE = Math.max(Math.ceil(2560 / 960), 3);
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
                    windowHeight: captureEl.scrollHeight + 100
                });
            } finally {
                if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                    MotionPrimitives.freezeForExport(false);
                }
            }

            document.body.removeChild(iframe);
            this._addWatermark(canvas);

            const dataUrl = canvas.toDataURL('image/png');
            const dlHeaders = { 'Content-Type': 'application/json' };
            const dlToken = (typeof Auth !== 'undefined') ? Auth.getToken() : null;
            if (dlToken) dlHeaders['Authorization'] = 'Bearer ' + dlToken;
            const resp = await fetch('/api/download-image', {
                method: 'POST',
                headers: dlHeaders,
                body: JSON.stringify({ image: dataUrl, filename: `Lich_SHCM_${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}.png` })
            });
            if (resp.ok) {
                const blob = await resp.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `Lich_SHCM_${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}.png`;
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                await new Promise(r => setTimeout(r, 500));
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            } else {
                throw new Error('Server download failed');
            }

            Toast.success('Đã xuất hình lịch SHCM!');
        } catch (err) {
            console.error('SHCM export error:', err);
            Toast.error('Lỗi xuất hình: ' + err.message);
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = `${this._ico('camera', 15)} Xuất hình`; }
        }
    },

    // ===== MOBILE HELPERS & BOTTOM SHEETS =====
    _getNextUpcomingSession(allItems) {
        const today = this._todayIso();
        const upcoming = (allItems || [])
            .filter(i => i.status !== 'done' && i.presentDate && i.presentDate >= today)
            .sort((a, b) => a.presentDate.localeCompare(b.presentDate));
        if (!upcoming.length) return null;
        const item = upcoming[0];
        const todayMid = this._parseIsoDate(today);
        const targetMid = this._parseIsoDate(item.presentDate);
        const daysUntil = (todayMid && targetMid) ? Math.round((targetMid - todayMid) / 86400000) : 0;
        const countdownLabel = daysUntil <= 0 ? 'Hôm nay' : (daysUntil === 1 ? 'Ngày mai' : `Còn ${daysUntil} ngày`);
        return { item, daysUntil, countdownLabel, dateLabel: this._formatDisplayDate(item.presentDate) };
    },

    openMobileToolsSheet() {
        const isManager = this._canManage();
        Modal.open('Tiện ích SHCM', `
            <div class="rsch-sheet-actions">
                <button type="button" class="rsch-sheet-btn" onclick="Modal.close();ResearchPage.exportImage()">
                    <span>${this._ico('camera', 15)} Xuất hình lịch SHCM</span><span>PNG</span>
                </button>
                ${isManager ? `
                <button type="button" class="rsch-sheet-btn" onclick="Modal.close();ResearchPage.openBulkShiftModal()">
                    <span>${this._ico('calendar', 15)} Dời lịch hàng loạt</span><span>Lễ / Tết</span>
                </button>
                <button type="button" class="rsch-sheet-btn" onclick="Modal.close();ResearchPage.openMobileSettingsSheet()">
                    <span>${this._ico('settings', 15)} Giờ mặc định &amp; Thời lượng</span><span>Cài đặt</span>
                </button>` : ''}
            </div>
        `);
    },

    openMobileSettingsSheet() {
        if (!this._canManage()) return;
        const settings = this._getSettings();
        Modal.open('Cài đặt giờ SHCM mặc định', `
            <div class="rsch-msettings-form">
                <div class="rsch-msettings-field">
                    <label class="rsch-msettings-label" for="shcm-mobile-default-time">⚙️ Giờ mặc định</label>
                    <input type="time" id="shcm-mobile-default-time" class="form-input" value="${this._esc(settings.defaultTime || '15:30')}">
                </div>
                <div class="rsch-msettings-field">
                    <label class="rsch-msettings-label" for="shcm-mobile-default-dur">⏱️ Thời lượng (phút)</label>
                    <input type="number" id="shcm-mobile-default-dur" class="form-input" value="${parseInt(settings.defaultDuration) || 30}" min="0" max="120" step="5">
                </div>
                <div class="modal-footer rsch-msettings-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="button" class="btn btn-primary" onclick="ResearchPage.saveMobileSettings()">${this._ico('save', 15)} Lưu cài đặt</button>
                </div>
            </div>
        `);
    },

    saveMobileSettings() {
        if (!this._canManage()) return;
        const time = document.getElementById('shcm-mobile-default-time')?.value || '15:30';
        const durVal = parseInt(document.getElementById('shcm-mobile-default-dur')?.value, 10) || 30;
        const dur = durVal + 'm';
        const all = Store.getAll('shcmSettings');
        if (all && all.length > 0) {
            Store.update('shcmSettings', all[0].id, { defaultTime: time, defaultDuration: dur });
        } else {
            Store.add('shcmSettings', { defaultTime: time, defaultDuration: dur });
        }
        Modal.close();
        Toast.success('Đã lưu cài đặt giờ SHCM');
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    openMobileItemActionSheet(id) {
        if (!this._canEdit()) return;
        const item = Store.getById('shcmSchedule', id);
        if (!item) return;
        const isManager = this._canManage();
        if (!this._canModifyItem(item)) {
            Toast.warning('Bài đã trình đã khoá — Chỉ BCN Khoa hoặc BS phụ trách lịch SHCM mới được thay đổi');
            return;
        }
        Modal.open(item.title || 'Thao tác bài SHCM', `
            <div class="rsch-sheet-actions">
                <div class="rsch-sheet-section-lbl">Đổi nhanh trạng thái 1 chạm</div>
                <div class="rsch-sheet-status-grid">
                    ${Object.entries(SHCM_STATUSES)
                        .filter(([k]) => isManager || k !== 'done')
                        .map(([key, st]) => `
                        <button type="button" class="rsch-sheet-btn ${item.status === key ? 'is-active' : ''}" data-rsch-quick-status="${key}" onclick="ResearchPage.setQuickStatus(${item.id}, '${key}')">
                            <span>${this._ico(st.svgIcon || 'check-circle', 15)} ${st.label}</span>
                            <span>${item.status === key ? 'Hiện tại' : 'Chọn'}</span>
                        </button>
                    `).join('')}
                </div>
                ${(isManager && item.status !== 'done' && item.presentDate) ? `
                <button type="button" class="rsch-sheet-btn" onclick="Modal.close();ResearchPage.openInsertAtDate('${this._esc(item.presentDate)}')">
                    <span>${this._ico('plus', 15)} Chèn bài mới tại ngày ${this._formatDisplayDate(item.presentDate)}</span><span>+2 tuần</span>
                </button>` : ''}
                <button type="button" class="rsch-sheet-btn" onclick="Modal.close();ResearchPage.openForm(${item.id})">
                    <span>${this._ico('edit', 15)} Sửa chi tiết bài SHCM</span><span>Mở form</span>
                </button>
                <button type="button" class="rsch-sheet-btn is-danger" onclick="Modal.close();ResearchPage.deleteItem(${item.id})">
                    <span>${this._ico('trash', 15)} Xoá bài SHCM</span><span>Xoá</span>
                </button>
            </div>
        `);
    },

    setQuickStatus(id, newStatus) {
        if (!this._canEdit() || !SHCM_STATUSES[newStatus]) return;
        const item = Store.getById('shcmSchedule', id);
        if (!item) return;
        const isManager = this._canManage();
        if (!this._canModifyItem(item) || (!isManager && newStatus === 'done')) {
            Toast.warning('Chỉ BCN Khoa hoặc BS phụ trách lịch SHCM mới được đổi trạng thái này.');
            return;
        }
        Store.update('shcmSchedule', id, { status: newStatus });
        this._syncPlan(Store.getById('shcmSchedule', id));
        Modal.close();
        Toast.success(`Đã cập nhật trạng thái: ${SHCM_STATUSES[newStatus].label}`);
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    _addWatermark(canvas) {
        Utils.applyExportWatermark(canvas);
    }
};
