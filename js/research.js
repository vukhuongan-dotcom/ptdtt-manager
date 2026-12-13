// ===== RESEARCH / SHCM PAGE =====
const SHCM_STATUSES = {
    done: { label: 'Đã trình', color: '#16a34a', bg: '#dcfce7', icon: '✅', svgIcon: 'check-circle' },
    pending: { label: 'Chưa trình', color: '#ea580c', bg: '#fff7ed', icon: '⏳', svgIcon: 'clock' },
    registered: { label: 'Mới đăng ký', color: '#7c3aed', bg: '#f3e8ff', icon: '📝', svgIcon: 'file-text' }
};

const ResearchPage = {
    searchQuery: '',
    statusFilter: 'all',

    _ico(name, size = 15) {
        return (typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg(name, size) : '');
    },

    _canEdit() {
        const s = Auth.getSession();
        if (!s) return false;
        if (s.isAdmin || s.isSuperAdmin) return true;
        const staff = Store.getAll('staff').find(st => st.id === s.staffId);
        const role = (staff && staff.role) ? staff.role : (s.role || '');
        return role.includes('Bác sĩ') || role.includes('Trưởng khoa') || role.includes('Phó trưởng khoa');
    },

    _getSettings() {
        const all = Store.getAll('shcmSettings');
        if (all && all.length > 0) return all[0];
        return { defaultTime: '15:30', defaultDuration: '30m' };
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
        const isSuperAdmin = (typeof App !== 'undefined' && App.isSuperAdmin) ? App.isSuperAdmin() : false;
        const allItems = Store.getAll('shcmSchedule').sort((a, b) => {
            if (a.presentDate && b.presentDate) return a.presentDate.localeCompare(b.presentDate);
            return a.id - b.id;
        });
        const settings = this._getSettings();

        // Stats counts
        const doneCount = allItems.filter(i => i.status === 'done').length;
        const pendingCount = allItems.filter(i => i.status === 'pending').length;
        const regCount = allItems.filter(i => i.status === 'registered').length;

        // Apply filters & search
        const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
        const qNorm = norm(this.searchQuery);

        const filteredItems = allItems.filter(item => {
            if (this.statusFilter !== 'all' && item.status !== this.statusFilter) return false;
            if (qNorm) {
                const matchDoc = norm(item.doctorName).includes(qNorm);
                const matchTitle = norm(item.title).includes(qNorm);
                const matchDate = item.presentDate && item.presentDate.includes(qNorm);
                return matchDoc || matchTitle || matchDate;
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
                ${canEdit ? `<button class="btn btn-primary" onclick="ResearchPage.openForm()" aria-label="Thêm bài sinh hoạt chuyên môn mới">
                    ${Utils.plusIcon()} Thêm bài SHCM
                </button>` : ''}
            </div>
            <div class="rsch-mobile-hdr-tools">
                ${canEdit
                    ? `<button type="button" class="rsch-mobile-primary-btn" onclick="ResearchPage.openForm()" aria-label="Thêm bài sinh hoạt chuyên môn mới">＋ Thêm</button>`
                    : `<button type="button" class="rsch-mobile-primary-btn" onclick="ResearchPage.exportImage()" aria-label="Xuất hình lịch sinh hoạt chuyên môn">${this._ico('camera', 14)} Xuất</button>`}
                <button type="button" class="rsch-mobile-more-btn" id="rsch-mobile-more-btn" onclick="ResearchPage.openMobileToolsSheet()" aria-label="Tiện ích sinh hoạt chuyên môn" title="Tiện ích">⋮</button>
            </div>
        </div>

        ${nextSession ? `
        <div class="rsch-mobile-next-card">
            <div class="rsch-mnext-top">
                <span class="rsch-mnext-kicker">📌 Buổi SHCM sắp tới</span>
                <span class="rsch-mnext-badge">${nextSession.countdownLabel}</span>
            </div>
            <div class="rsch-mnext-title">${nextSession.item.title || 'Chưa có tên đề tài'}</div>
            <div class="rsch-mnext-meta">
                <span>👨‍⚕️ ${nextSession.item.doctorName || '—'}</span>
                <span>📅 ${nextSession.dateLabel} · ⏰ ${settings.defaultTime || '15:30'} (${parseInt(settings.defaultDuration) || 30}p)</span>
            </div>
        </div>` : ''}

        <!-- Stats cards -->
        <div class="rsch-stats">
            <div class="rsch-stat-card ${this.statusFilter==='all'?'active-stat':''}" role="button" tabindex="0" onclick="ResearchPage.setFilter('all')">
                <span class="rsch-stat-val">${allItems.length}</span>
                <span class="rsch-stat-lbl">Tổng bài</span>
            </div>
            <div class="rsch-stat-card rsch-done ${this.statusFilter==='done'?'active-stat':''}" role="button" tabindex="0" onclick="ResearchPage.setFilter('done')">
                <span class="rsch-stat-val">${doneCount}</span>
                <span class="rsch-stat-lbl">Đã trình</span>
            </div>
            <div class="rsch-stat-card rsch-pending ${this.statusFilter==='pending'?'active-stat':''}" role="button" tabindex="0" onclick="ResearchPage.setFilter('pending')">
                <span class="rsch-stat-val">${pendingCount}</span>
                <span class="rsch-stat-lbl">Chưa trình</span>
            </div>
            <div class="rsch-stat-card rsch-reg ${this.statusFilter==='registered'?'active-stat':''}" role="button" tabindex="0" onclick="ResearchPage.setFilter('registered')">
                <span class="rsch-stat-val">${regCount}</span>
                <span class="rsch-stat-lbl">Mới đăng ký</span>
            </div>
        </div>

        <!-- Settings (admin only) -->
        ${canEdit ? `<div class="card rsch-settings-card">
            <div class="rsch-settings-row">
                <div class="rsch-settings-group">
                    <span class="rsch-settings-label">⚙️ Giờ mặc định:</span>
                    <input type="time" class="form-input rsch-time-input" id="shcm-default-time" aria-label="Giờ sinh hoạt chuyên môn mặc định" value="${settings.defaultTime}">
                </div>
                <div class="rsch-settings-group">
                    <span class="rsch-settings-label">Thời lượng:</span>
                    <input type="number" class="form-input rsch-dur-input" id="shcm-default-dur" aria-label="Thời lượng sinh hoạt chuyên môn mặc định (phút)" value="${parseInt(settings.defaultDuration) || 30}" min="0" max="60" step="5">
                    <span class="rsch-settings-unit">phút</span>
                </div>
                <button class="btn btn-secondary btn-sm" onclick="ResearchPage.saveSettings()" aria-label="Lưu cài đặt giờ sinh hoạt chuyên môn">Lưu</button>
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
                <input type="text" class="form-input rsch-search-input" aria-label="Tìm đề tài, bác sĩ hoặc ngày trình sinh hoạt chuyên môn" placeholder="Tìm đề tài, bác sĩ, ngày trình..." value="${this.searchQuery}" oninput="ResearchPage.handleSearch(this.value)">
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
                                <th class="rsch-th-doctor">Bác sĩ</th>
                                <th>Tên bài báo cáo</th>
                                <th class="rsch-th-status">Tiến độ</th>
                                <th class="rsch-th-date">Ngày trình</th>
                                ${canEdit ? '<th class="rsch-th-actions">Thao tác</th>' : ''}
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
                                const d = item.presentDate ? new Date(item.presentDate) : null;
                                const dateLabel = d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '—';
                                const initials = Utils.getInitials(item.doctorName || 'BS');
                                const isDone = item.status === 'done';
                                return `<tr class="rsch-row rsch-row-${item.status}">
                                    <td class="rsch-stt">${idx + 1}</td>
                                    <td class="rsch-doctor">
                                        <div class="rsch-doc-cell">
                                            ${Utils.renderAvatar({ id: item.doctorId, name: item.doctorName }, 'xs', { extraClass: 'rsch-doc-avatar' })}
                                            <span>${item.doctorName}</span>
                                        </div>
                                    </td>
                                    <td class="rsch-title">${item.title}</td>
                                    <td><span class="rsch-badge rsch-badge-${item.status}">${st.icon} ${st.label}</span></td>
                                    <td class="rsch-date">${dateLabel}</td>
                                    ${canEdit ? `<td class="rsch-actions">
                                        ${(isDone && !isSuperAdmin) ? `
                                            <span class="rsch-locked-pill" title="Bài đã trình đã khoá — Chỉ Super Admin mới được sửa/xoá">🔒 Đã khoá</span>
                                        ` : `
                                            <button class="btn-icon" onclick="ResearchPage.openForm(${item.id})" title="${isDone ? 'Sửa (Super Admin)' : 'Sửa'}" aria-label="Sửa bài SHCM ${(item.title || '').replace(/"/g, '&quot;')}">${this._ico('edit', 14)}</button>
                                            <button class="btn-icon" onclick="ResearchPage.deleteItem(${item.id})" title="${isDone ? 'Xoá (Super Admin)' : 'Xoá'}" aria-label="Xoá bài SHCM ${(item.title || '').replace(/"/g, '&quot;')}">${this._ico('trash', 14)}</button>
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
                    const d = item.presentDate ? new Date(item.presentDate) : null;
                    const dateLabel = d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : 'Chưa định ngày';
                    const initials = Utils.getInitials(item.doctorName || 'BS');
                    const isDone = item.status === 'done';
                    return `
                    <div class="rsch-card-item rsch-card-${item.status}">
                        <div class="rsch-card-header">
                            <div class="rsch-card-doc-info">
                                ${Utils.renderAvatar({ id: item.doctorId, name: item.doctorName }, 'xs', { extraClass: 'rsch-doc-avatar' })}
                                <div class="rsch-doc-text">
                                    <span class="rsch-doc-name">${item.doctorName}</span>
                                    <span class="rsch-card-idx">#${idx + 1}</span>
                                </div>
                            </div>
                            <span class="rsch-badge rsch-badge-${item.status}">${st.icon} ${st.label}</span>
                        </div>
                        <div class="rsch-card-title">${item.title}</div>
                        <div class="rsch-card-footer">
                            <div class="rsch-card-meta">
                                <span class="rsch-card-date">📅 ${dateLabel}</span>
                                <span class="rsch-card-time">⏰ ${settings.defaultTime || '15:30'} (${parseInt(settings.defaultDuration) || 30}p)</span>
                            </div>
                            ${canEdit ? `
                            <div class="rsch-card-actions">
                                ${(isDone && !isSuperAdmin) ? `
                                    <span class="rsch-locked-pill" title="Bài đã trình đã khoá — Chỉ Super Admin mới được sửa/xoá">🔒 Đã khoá</span>
                                ` : `
                                    <button type="button" class="rsch-card-more-btn" data-rsch-more="${item.id}" onclick="ResearchPage.openMobileItemActionSheet(${item.id})" aria-label="Thao tác bài SHCM ${(item.title || '').replace(/"/g, '&quot;')}">⋮</button>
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

    afterRender() {
        this._autoStatusTransition();
        this._autoDedupDates();
        this._syncAllPlans();
    },

    // Auto-transition: registered → pending after 1 week
    _autoStatusTransition() {
        if (!this._canEdit()) return;
        const now = new Date();
        const ONE_WEEK = 7 * 24 * 60 * 60 * 1000;
        const items = Store.getAll('shcmSchedule');
        let changed = 0;
        items.forEach(item => {
            if (item.status !== 'registered') return;
            // Use createdAt if available, otherwise use presentDate as proxy
            const refDate = item.createdAt ? new Date(item.createdAt) : null;
            if (!refDate) return;
            if (now - refDate >= ONE_WEEK) {
                Store.update('shcmSchedule', item.id, { status: 'pending' });
                changed++;
            }
        });
        if (changed > 0) console.log(`[SHCM] Auto-transitioned ${changed} registered → pending`);
    },

    // Auto-dedup: shift items with duplicate dates +14 days (ONLY for pending/registered, never touch done)
    _autoDedupDates() {
        if (!this._canEdit()) return;
        const items = Store.getAll('shcmSchedule')
            .filter(i => i.presentDate && i.status !== 'done')
            .sort((a, b) => a.presentDate.localeCompare(b.presentDate) || a.id - b.id);
        const seen = new Map(); // date → first item id
        let shifted = 0;
        items.forEach(item => {
            if (seen.has(item.presentDate)) {
                // Duplicate — shift this item +14 days from the last item on this date
                const d = new Date(item.presentDate);
                d.setDate(d.getDate() + 14);
                const newDate = d.toISOString().split('T')[0];
                Store.update('shcmSchedule', item.id, { presentDate: newDate });
                if (item.planId) Store.update('plans', item.planId, { date: newDate });
                shifted++;
                seen.set(newDate, item.id); // track the new date too
            } else {
                seen.set(item.presentDate, item.id);
            }
        });
        if (shifted > 0) {
            console.log(`[SHCM] Auto-shifted ${shifted} duplicate-date entries +2 weeks`);
            Toast.info(`Đã tự dời ${shifted} bài trùng ngày (+2 tuần)`);
        }
    },

    // Bulk-sync all SHCM entries → Plans (update existing + create missing)
    _syncAllPlans() {
        if (!this._canEdit()) return;
        const items = Store.getAll('shcmSchedule');
        let synced = 0;
        items.forEach(item => {
            if (!item.presentDate) return;
            if (this._syncPlan(item)) {
                synced++;
            }
        });
        if (synced > 0) {
            console.log(`[SHCM] Synced ${synced} entries to Plans`);
        }
    },

    // ===== CRUD =====
    openForm(id) {
        if (!this._canEdit()) return;
        const item = id ? Store.getById('shcmSchedule', id) : null;
        const isSuperAdmin = (typeof App !== 'undefined' && App.isSuperAdmin) ? App.isSuperAdmin() : false;

        if (item && item.status === 'done' && !isSuperAdmin) {
            Toast.warning('🔒 Bài đã trình đã bị khoá. Chỉ Super Admin mới có quyền chỉnh sửa hoặc xoá.');
            return;
        }

        const staff = Store.getAll('staff').filter(s =>
            s.role.includes('Bác sĩ') || s.role.includes('Trưởng khoa') || s.role.includes('Phó trưởng khoa')
        );

        Modal.open(item ? (item.status === 'done' ? 'Sửa bài SHCM (Super Admin)' : 'Sửa bài SHCM') : 'Thêm bài SHCM', `
            <form onsubmit="ResearchPage.save(event, ${id || 0})">
                ${(item && item.status === 'done') ? `
                    <div class="alert alert-warning mb-12" style="padding:8px 12px;font-size:0.82rem;display:flex;align-items:center;gap:6px;background:rgba(234,179,8,0.12);border:1px solid rgba(234,179,8,0.3);border-radius:8px;color:#d97706;margin-bottom:14px">
                        <span>🔒</span>
                        <span><strong>Lưu ý:</strong> Bài báo cáo này đã hoàn thành trình bày (Đã trình). Bạn đang sửa với quyền Super Admin.</span>
                    </div>
                ` : ''}
                <div class="form-group">
                    <label class="form-label">Bác sĩ trình bày</label>
                    <select class="form-select" name="doctorId" required>
                        <option value="">— Chọn BS —</option>
                        ${staff.map(s => `<option value="${s.id}" ${item?.doctorId === s.id ? 'selected' : ''}>${s.title} ${s.name}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">Tên bài trình bày</label>
                    <textarea class="form-textarea form-textarea--medium" name="title" required>${item?.title || ''}</textarea>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Ngày trình (dd/mm/yyyy)</label>
                        <div class="shcm-date-input-row">
                            <input class="form-input shcm-date-display" type="text" name="presentDateDisplay" 
                                placeholder="dd/mm/yyyy" 
                                pattern="\\d{2}/\\d{2}/\\d{4}" 
                                value="${item?.presentDate ? (() => { const d = new Date(item.presentDate); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear(); })() : ''}"
                                oninput="ResearchPage._checkDateConflict(this.form, ${id || 0})">
                            <input type="date" name="presentDate" value="${item?.presentDate || ''}" 
                                class="shcm-date-picker" 
                                title="Chọn từ lịch" 
                                onchange="const d=new Date(this.value);this.form.presentDateDisplay.value=String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0')+'/'+d.getFullYear();ResearchPage._checkDateConflict(this.form, ${id || 0})">
                        </div>
                        <div id="shcm-date-conflict" class="shcm-date-conflict-warn"></div>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Tiến độ</label>
                        <select class="form-select" name="status">
                            ${Object.entries(SHCM_STATUSES).map(([k, v]) => `<option value="${k}" ${item?.status === k ? 'selected' : ''}>${v.icon} ${v.label}</option>`).join('')}
                        </select>
                    </div>
                </div>
                <div class="modal-footer">
                    ${(item && (!item.status || item.status !== 'done' || isSuperAdmin)) ? `<button type="button" class="btn btn-danger" onclick="ResearchPage.deleteItem(${id});Modal.close()">Xoá</button>` : ''}
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="submit" class="btn btn-primary">${item ? 'Cập nhật' : 'Thêm'}</button>
                </div>
            </form>
        `);
    },

    // Real-time duplicate date check in form
    _checkDateConflict(form, editingId) {
        const warn = document.getElementById('shcm-date-conflict');
        if (!warn) return;
        const displayVal = form.presentDateDisplay?.value?.trim();
        let isoDate = null;
        if (displayVal && /^\d{2}\/\d{2}\/\d{4}$/.test(displayVal)) {
            const [dd, mm, yyyy] = displayVal.split('/');
            isoDate = `${yyyy}-${mm}-${dd}`;
        } else if (form.presentDate?.value) {
            isoDate = form.presentDate.value;
        }
        if (!isoDate) { warn.style.display = 'none'; return; }
        const conflict = Store.getAll('shcmSchedule').find(i =>
            i.presentDate === isoDate && i.id !== editingId
        );
        if (conflict) {
            warn.style.display = 'block';
            warn.innerHTML = `⚠️ Trùng ngày với bài của <strong>${conflict.doctorName}</strong>: "${conflict.title}". Bài trùng sẽ tự dời +2 tuần khi lưu.`;
        } else {
            warn.style.display = 'none';
        }
    },

    save(e, id) {
        if (!this._canEdit()) return;
        e.preventDefault();
        const oldItem = id ? Store.getById('shcmSchedule', id) : null;
        const isSuperAdmin = (typeof App !== 'undefined' && App.isSuperAdmin) ? App.isSuperAdmin() : false;

        if (oldItem && oldItem.status === 'done' && !isSuperAdmin) {
            Toast.error('⛔ Bài đã trình đã bị khoá. Chỉ Super Admin mới có quyền chỉnh sửa.');
            return;
        }

        const f = new FormData(e.target);
        const doctorId = parseInt(f.get('doctorId'));
        const staff = Store.getAll('staff').find(s => s.id === doctorId);
        // Parse date from dd/mm/yyyy text input or native date picker
        let presentDate = null;
        const displayVal = f.get('presentDateDisplay');
        const nativeVal = f.get('presentDate');
        if (displayVal && /^\d{2}\/\d{2}\/\d{4}$/.test(displayVal.trim())) {
            const [dd, mm, yyyy] = displayVal.trim().split('/');
            presentDate = `${yyyy}-${mm}-${dd}`;
        } else if (nativeVal) {
            presentDate = nativeVal;
        }

        const data = {
            doctorId,
            doctorName: staff ? `${staff.title} ${staff.name}` : '',
            title: f.get('title'),
            status: f.get('status'),
            presentDate,
            createdAt: id ? undefined : new Date().toISOString(), // track creation time for auto-status
        };
        // Remove undefined keys (don't overwrite createdAt on edit)
        Object.keys(data).forEach(k => data[k] === undefined && delete data[k]);

        if (id) {
            // Check if date changed — cascade subsequent items
            Store.update('shcmSchedule', id, data);
            if (data.presentDate && oldItem && oldItem.presentDate !== data.presentDate && id >= 12) {
                this._cascadeFrom(id, data.presentDate);
            }
        } else {
            const newItem = Store.add('shcmSchedule', data);
            // Auto-shift: push all subsequent items forward by 2 weeks
            if (data.presentDate) {
                this._shiftSubsequentDates(newItem.id, data.presentDate);
            }
        }

        // Sync to plans
        this._syncPlan(id ? Store.getById('shcmSchedule', id) : Store.getAll('shcmSchedule').slice(-1)[0]);

        Modal.close();
        App.renderCurrentPage();
        Toast.success(id ? 'Đã cập nhật bài SHCM' : 'Đã thêm bài SHCM mới (lịch sau tự dời +2 tuần)');
    },

    // When a date is changed for items #12+, recalculate all subsequent items +14 days each (excluding done items)
    _cascadeFrom(changedId, newDate) {
        const items = Store.getAll('shcmSchedule')
            .filter(i => i.status !== 'done')
            .sort((a, b) => a.id - b.id);

        const idx = items.findIndex(i => i.id === changedId);
        if (idx < 0) return;

        let prevDate = new Date(newDate);
        let cascaded = 0;

        for (let i = idx + 1; i < items.length; i++) {
            const nextDate = new Date(prevDate);
            nextDate.setDate(nextDate.getDate() + 14);
            const newDateStr = nextDate.toISOString().split('T')[0];

            if (items[i].presentDate !== newDateStr) {
                Store.update('shcmSchedule', items[i].id, { presentDate: newDateStr });
                // Also update linked plan
                if (items[i].planId) {
                    Store.update('plans', items[i].planId, { date: newDateStr });
                }
                this._syncPlan(Store.getById('shcmSchedule', items[i].id));
                cascaded++;
            }
            prevDate = nextDate;
        }

        if (cascaded > 0) {
            console.log(`[SHCM] Cascaded ${cascaded} entries from #${changedId} (+2 weeks each)`);
        }
    },

    // Shift all SHCM entries after insertedDate forward by 2 weeks (excluding done items)
    _shiftSubsequentDates(newItemId, insertedDate) {
        const items = Store.getAll('shcmSchedule');
        let shifted = 0;
        items.forEach(item => {
            if (item.id === newItemId) return;
            if (!item.presentDate || item.status === 'done') return;
            if (item.presentDate >= insertedDate) {
                const d = new Date(item.presentDate);
                d.setDate(d.getDate() + 14);
                const newDate = d.toISOString().split('T')[0];
                Store.update('shcmSchedule', item.id, { presentDate: newDate });
                if (item.planId) {
                    Store.update('plans', item.planId, { date: newDate });
                }
                shifted++;
            }
        });
        if (shifted > 0) {
            console.log(`[SHCM] Shifted ${shifted} entries forward by 2 weeks`);
        }
    },

    async deleteItem(id) {
        if (!this._canEdit()) return;
        const item = Store.getById('shcmSchedule', id);
        if (!item) return;
        const isSuperAdmin = (typeof App !== 'undefined' && App.isSuperAdmin) ? App.isSuperAdmin() : false;

        if (item.status === 'done' && !isSuperAdmin) {
            Toast.error('⛔ Bài đã trình đã bị khoá. Chỉ Super Admin mới có quyền xoá.');
            return;
        }

        const confirmed = await Confirm.show({
            title: 'Xoá bài SHCM',
            message: `Bạn có chắc chắn muốn xoá bài SHCM "${item.title}"?<br>Hành động này không thể hoàn tác.`,
            icon: '🗑️',
            type: 'danger',
            confirmText: 'Xoá bài',
            cancelText: 'Giữ lại'
        });
        if (!confirmed) return;
        // Remove linked plan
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
            responsible: item.doctorId,
            location: 'Phòng 7.14',
            note: `${item.doctorName}: ${item.title}`,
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
        const time = document.getElementById('shcm-default-time')?.value || '15:30';
        const durVal = parseInt(document.getElementById('shcm-default-dur')?.value) || 30;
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
                        <div class="rsch-file-name">${f.name}</div>
                        <div class="rsch-file-meta">${f.size} · ${f.uploaded || ''}</div>
                    </div>
                    <div class="rsch-file-actions">
                        <button type="button" class="btn btn-secondary btn-sm" onclick="ResearchPage.downloadFile('${f.name.replace(/'/g, "\\'")}')" aria-label="Tải tài liệu ${f.name.replace(/"/g, '&quot;')}">${this._ico('download', 14)} Tải</button>
                        ${canEdit ? `<button class="btn btn-danger btn-sm" onclick="ResearchPage.deleteFile('${f.name.replace(/'/g, "\\'")}')" aria-label="Xoá tài liệu ${f.name.replace(/"/g, '&quot;')}">${this._ico('trash', 14)}</button>` : ''}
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
            message: `Bạn có chắc muốn xoá file <strong>${filename}</strong>?<br>Hành động này không thể hoàn tác.`,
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

    // ===== EXPORT JPEG =====
    async exportImage() {
        const btn = document.getElementById('shcm-export-btn');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang xuất...'; }

        try {
            const items = Store.getAll('shcmSchedule').sort((a, b) => {
                if (a.presentDate && b.presentDate) return a.presentDate.localeCompare(b.presentDate);
                return a.id - b.id;
            });
            const settings = this._getSettings();

            if (items.length === 0) {
                Toast.error('Chưa có bài SHCM nào để xuất');
                return;
            }

            const pad = n => String(n).padStart(2, '0');
            const fmtDate = (ds) => {
                if (!ds) return '—';
                const d = new Date(ds);
                return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
            };

            // Status label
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

            // Build table rows
            const tableRows = items.map((item, idx) => `
                <tr>
                    <td style="border:1px solid #cbd5e1;padding:10px 8px;text-align:center;font-weight:700;color:#64748b;font-size:13px">${idx + 1}</td>
                    <td style="border:1px solid #cbd5e1;padding:10px 12px;font-weight:600;font-size:13px;color:#1e293b;white-space:nowrap">${item.doctorName || '—'}</td>
                    <td style="border:1px solid #cbd5e1;padding:10px 12px;font-size:13px;color:#334155;line-height:1.4">${item.title || '—'}</td>
                    <td style="border:1px solid #cbd5e1;padding:10px 8px;text-align:center">
                        <span style="display:inline-block;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:700;background:${stBg(item.status)};color:${stColor(item.status)};border:1px solid ${stColor(item.status)}30">${stLabel(item.status)}</span>
                    </td>
                    <td style="border:1px solid #cbd5e1;padding:10px 8px;text-align:center;font-weight:600;font-size:13px;color:#1e293b">${fmtDate(item.presentDate)}</td>
                </tr>
            `).join('');

            // Stats
            const done = items.filter(i => i.status === 'done').length;
            const pending = items.filter(i => i.status === 'pending').length;
            const registered = items.filter(i => i.status === 'registered').length;

            const user = Auth.getSession()?.name || Auth.getSession()?.username || 'Hệ thống';
            const now = new Date();
            const timeStr = now.toLocaleTimeString('vi-VN');
            const dateStr = now.toLocaleDateString('vi-VN');

            const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8">
            <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600;700;800&family=Noto+Sans:wght@400;600;700;800&display=swap" rel="stylesheet">
            <style>*{margin:0;padding:0;box-sizing:border-box}body{background:#fff;font-family:'Be Vietnam Pro','Noto Sans',-apple-system,sans-serif}</style>
            </head><body>
            <div id="capture" style="padding:28px;width:900px;background:#fff">
                <div style="text-align:center;margin-bottom:20px">
                    <h2 style="font-size:20px;color:#000;font-weight:800;letter-spacing:normal">LỊCH SINH HOẠT CHUYÊN MÔN</h2>
                    <p style="margin:6px 0 0;font-size:14px;color:#334155;font-weight:600">Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân</p>
                    <p style="margin:4px 0 0;font-size:13px;color:#64748b">Giờ SHCM: ${settings.defaultTime} · Thời lượng: ${parseInt(settings.defaultDuration) || 30} phút · Địa điểm: Phòng 7.14</p>
                </div>

                <div style="display:flex;gap:12px;margin-bottom:16px;justify-content:center">
                    <div style="padding:8px 16px;border-radius:8px;background:#f0f9ff;border:1px solid #bae6fd;text-align:center">
                        <div style="font-size:20px;font-weight:800;color:var(--primary)">${items.length}</div>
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
                        <th style="border:1.5px solid #94a3b8;background:#1e293b;color:#fff;padding:10px 12px;text-align:left;min-width:140px;font-size:12px">Bác sĩ</th>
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

            // Render in isolated iframe
            const iframe = document.createElement('iframe');
            iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1000px;height:3000px;border:none;opacity:0;pointer-events:none';
            document.body.appendChild(iframe);

            await new Promise(resolve => { iframe.onload = resolve; iframe.srcdoc = fullHtml; });
            await new Promise(r => setTimeout(r, 500));

            const captureEl = iframe.contentDocument.getElementById('capture');
            await Utils.loadScript('html2canvas');
            const EXPORT_SCALE = Math.max(Math.ceil(2560 / 800), 4); // ≥ 3200px (2K+) cho template 800px
            const canvas = await html2canvas(captureEl, {
                scale: EXPORT_SCALE,
                useCORS: true,
                backgroundColor: '#ffffff',
                logging: false,
                letterRendering: true,
                allowTaint: false,
                imageTimeout: 15000,
                windowHeight: captureEl.scrollHeight + 100
            });

            document.body.removeChild(iframe);

            // Add watermark
            this._addWatermark(canvas);

            // Download via server (PNG)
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

    // ===== FEAT-239: MOBILE HELPERS & BOTTOM SHEETS =====
    _getNextUpcomingSession(allItems) {
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const upcoming = (allItems || [])
            .filter(i => i.status !== 'done' && i.presentDate && i.presentDate >= today)
            .sort((a, b) => a.presentDate.localeCompare(b.presentDate));
        if (!upcoming.length) return null;
        const item = upcoming[0];
        const parts = String(item.presentDate).split('-').map(n => parseInt(n, 10));
        const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const targetMid = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
        const daysUntil = Math.round((targetMid - todayMid) / 86400000);
        const countdownLabel = daysUntil <= 0 ? 'Hôm nay' : (daysUntil === 1 ? 'Ngày mai' : `Còn ${daysUntil} ngày`);
        const dateLabel = `${pad(targetMid.getDate())}/${pad(targetMid.getMonth() + 1)}/${targetMid.getFullYear()}`;
        return { item, daysUntil, countdownLabel, dateLabel };
    },

    openMobileToolsSheet() {
        const canEdit = this._canEdit();
        Modal.open('Tiện ích SHCM', `
            <div class="rsch-sheet-actions">
                <button type="button" class="rsch-sheet-btn" onclick="Modal.close();ResearchPage.exportImage()">
                    <span>${this._ico('camera', 15)} Xuất hình lịch SHCM</span><span>PNG</span>
                </button>
                ${canEdit ? `
                <button type="button" class="rsch-sheet-btn" onclick="Modal.close();ResearchPage.openMobileSettingsSheet()">
                    <span>${this._ico('settings', 15)} Giờ mặc định & Thời lượng</span><span>Cài đặt</span>
                </button>` : ''}
            </div>
        `);
    },

    openMobileSettingsSheet() {
        if (!this._canEdit()) return;
        const settings = this._getSettings();
        Modal.open('Cài đặt giờ SHCM mặc định', `
            <div class="rsch-msettings-form">
                <div class="rsch-msettings-field">
                    <label class="rsch-msettings-label" for="shcm-mobile-default-time">⚙️ Giờ mặc định</label>
                    <input type="time" id="shcm-mobile-default-time" class="form-input" value="${settings.defaultTime || '15:30'}">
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
        if (!this._canEdit()) return;
        const time = document.getElementById('shcm-mobile-default-time')?.value || '15:30';
        const durVal = parseInt(document.getElementById('shcm-mobile-default-dur')?.value) || 30;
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
        const isSuperAdmin = (typeof App !== 'undefined' && App.isSuperAdmin) ? App.isSuperAdmin() : false;
        if (item.status === 'done' && !isSuperAdmin) {
            Toast.warning('Bài đã trình đã khoá — Chỉ Super Admin mới được thay đổi');
            return;
        }
        Modal.open(item.title || 'Thao tác bài SHCM', `
            <div class="rsch-sheet-actions">
                <div class="rsch-sheet-section-lbl">Đổi nhanh trạng thái 1 chạm</div>
                <div class="rsch-sheet-status-grid">
                    ${Object.entries(SHCM_STATUSES).map(([key, st]) => `
                        <button type="button" class="rsch-sheet-btn ${item.status === key ? 'is-active' : ''}" data-rsch-quick-status="${key}" onclick="ResearchPage.setQuickStatus(${item.id}, '${key}')">
                            <span>${this._ico(st.svgIcon || 'check-circle', 15)} ${st.label}</span>
                            <span>${item.status === key ? 'Hiện tại' : 'Chọn'}</span>
                        </button>
                    `).join('')}
                </div>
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
        if (!this._canEdit()) return;
        if (!SHCM_STATUSES[newStatus]) return;
        const item = Store.getById('shcmSchedule', id);
        if (!item) return;
        const isSuperAdmin = (typeof App !== 'undefined' && App.isSuperAdmin) ? App.isSuperAdmin() : false;
        if (item.status === 'done' && !isSuperAdmin) {
            Toast.warning('Bài đã trình đã khoá — Chỉ Super Admin mới được thay đổi');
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

    // Watermark (same pattern as SchedulePage)
    _addWatermark(canvas) {
        Utils.applyExportWatermark(canvas);
    }
};
