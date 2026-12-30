// ===== WEEKLY SCHEDULE PAGE =====
const SCHEDULE_POSITIONS = [
    { key: 'trucKhoa', label: 'Trực khoa', slots: 4, staffFilter: 'bs', color: '#1878B4' },
    { key: 'sieuAm', label: 'Siêu âm', slots: 1, staffFilter: 'bs', color: '#8b5cf6' },
    { key: 'pkB023', label: 'P. Khám B023', slots: 2, slotLabels: ['Sáng', 'Chiều'], staffFilter: 'bs', color: '#f59e0b' },
    { key: 'pkB020', label: 'P. Khám B020', slots: 2, slotLabels: ['Sáng', 'Chiều'], staffFilter: 'bs', color: '#ec4899' },
    { key: 'pkK001', label: 'P. Khám K001', slots: 2, slotLabels: ['Sáng', 'Chiều'], staffFilter: 'bs', color: '#10b981' },
    { key: 'mo', label: 'Mổ', slots: 12, staffFilter: 'bs', color: '#ef4444' },
    { key: 'trucBCN', label: 'Trực BCN khoa', slots: 1, staffFilter: 'bcn', color: '#1878B4' },
    { key: 'trucBV', label: 'Trực BV', slots: 3, staffFilter: 'bs', color: '#3b82f6' },
    { key: 'trucDD', label: 'Trực Đ.D', slots: 3, staffFilter: 'dd', color: '#f97316' },
    { key: 'trucHL', label: 'Trực Hộ lý', slots: 1, staffFilter: 'hl', color: '#84cc16' },
];

const DAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const DAY_LABELS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const CLINIC_POSITION_KEYS = new Set(['pkB023', 'pkB020', 'pkK001']);
// Display grouping only — keep SCHEDULE_POSITIONS untouched for PNG export & conflict logic (FEAT-375)
const SCHEDULE_DISPLAY_GROUPS = [
    { key: 'duty', label: 'Khối Trực Bác sĩ', posKeys: ['trucKhoa', 'trucBCN', 'trucBV'] },
    { key: 'clinic', label: 'Phòng khám & Siêu âm', posKeys: ['sieuAm', 'pkB023', 'pkB020', 'pkK001'] },
    { key: 'surgery', label: 'Khối Phẫu thuật (Mổ)', posKeys: ['mo'] },
    { key: 'nursing', label: 'Điều dưỡng & Hộ lý', posKeys: ['trucDD', 'trucHL'] },
];
const SCHEDULE_NOTE_TYPES = [
    { key: 'leave', label: 'Nghỉ phép', shortLabel: 'Nghỉ phép', icon: '🏖️', svgIcon: 'calendar', defaultAbsence: true },
    { key: 'school', label: 'Về trường / Dạy / Thi', shortLabel: 'Về trường', icon: '🎓', svgIcon: 'book-open', defaultAbsence: true },
    { key: 'business', label: 'Công tác / Hội nghị', shortLabel: 'Công tác', icon: '✈️', svgIcon: 'external-link', defaultAbsence: true },
    { key: 'khth', label: 'Phòng KHTH', shortLabel: 'KHTH', icon: '🏢', svgIcon: 'building', defaultAbsence: true },
    { key: 'busy', label: 'Bận việc riêng', shortLabel: 'Bận', icon: '⏰', svgIcon: 'clock', defaultAbsence: true },
    { key: 'swap', label: 'Đổi trực / Trực thay', shortLabel: 'Đổi trực', icon: '🔄', svgIcon: 'refresh', defaultAbsence: false },
    { key: 'other', label: 'Ghi chú khác', shortLabel: 'Ghi chú', icon: '📌', svgIcon: 'file-text', defaultAbsence: false },
];

const SchedulePage = {
    _ico(name, size = 15) {
        return (typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg(name, size) : '');
    },
    weekOffset: 0,
    _selectedMobileDayIdx: null,
    _mobileViewMode: 'day', // 'day' | 'table'
    _myOnlyFilter: false,
    _mobileRobotExpanded: false,
    _desktopRobotCollapsed: false,
    _statusStripCollapsed: true,
    _mobileEmptyPosExpanded: false,
    _moExtraSlotsByWeek: {},
    _beforeUnloadBound: false,
    _isDirtyByWeek: {},
    _dirtyNotesByWeek: {},
    _notesStripCollapsed: false,
    _noteModalDraft: null,
    _suppressMobileDayRefresh: false,

    toggleStatusStrip() {
        this._statusStripCollapsed = !this._statusStripCollapsed;
        const body = document.getElementById('sched-status-strip-body');
        const btn = document.getElementById('sched-status-strip-toggle');
        if (body) body.classList.toggle('is-collapsed', this._statusStripCollapsed);
        if (!this._statusStripCollapsed && body && typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.animateReveal === 'function') {
            MotionPrimitives.animateReveal(body);
        }
        if (btn) {
            btn.setAttribute('aria-expanded', this._statusStripCollapsed ? 'false' : 'true');
            btn.textContent = this._statusStripCollapsed ? '▾ Chi tiết' : '▴ Thu gọn';
        }
    },

    openStatusStrip() {
        this._statusStripCollapsed = false;
        const body = document.getElementById('sched-status-strip-body');
        const btn = document.getElementById('sched-status-strip-toggle');
        if (body) {
            body.classList.remove('is-collapsed');
            if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.animateReveal === 'function') {
                MotionPrimitives.animateReveal(body);
            }
        }
        if (btn) {
            btn.setAttribute('aria-expanded', 'true');
            btn.textContent = '▴ Thu gọn';
        }
        document.getElementById('sched-status-strip')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    },

    toggleDesktopRobotSection() {
        this._desktopRobotCollapsed = !this._desktopRobotCollapsed;
        const body = document.getElementById('sched-robot-body-wrap');
        const btn = document.getElementById('sched-robot-desktop-toggle');
        if (body) body.classList.toggle('is-desktop-collapsed', this._desktopRobotCollapsed);
        if (btn) {
            btn.setAttribute('aria-expanded', this._desktopRobotCollapsed ? 'false' : 'true');
            btn.textContent = this._desktopRobotCollapsed ? '▾ Mở rộng' : '▴ Thu gọn';
        }
    },

    toggleMobileEmptyPositions() {
        this._mobileEmptyPosExpanded = !this._mobileEmptyPosExpanded;
        App.renderCurrentPage();
    },

    expandMoSlotRow() {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this._moExtraSlotsByWeek) this._moExtraSlotsByWeek = {};
        const curRows = document.querySelectorAll('tr[data-group="mo"]:not(.schedule-row-collapsed)').length;
        const nextVisible = Math.min(12, Math.max(curRows + 1, (this._moExtraSlotsByWeek[weekKey] || 0) + 1));
        this._moExtraSlotsByWeek[weekKey] = nextVisible;
        this._applyMoVisibleCount(weekKey, nextVisible);
    },

    _applyMoVisibleCount(weekKey, visibleCount) {
        const clamped = Math.min(12, Math.max(2, visibleCount));
        if (!this._moExtraSlotsByWeek) this._moExtraSlotsByWeek = {};
        this._moExtraSlotsByWeek[weekKey] = clamped;
        const moRows = document.querySelectorAll('tr[data-group="mo"]');
        moRows.forEach(tr => {
            const slotIdx = parseInt(tr.dataset.slot, 10);
            if (Number.isFinite(slotIdx)) {
                tr.classList.toggle('schedule-row-collapsed', slotIdx >= clamped);
            }
        });
        const labelTd = document.querySelector('td.schedule-pos-label[data-pos-label="mo"]');
        if (labelTd) labelTd.rowSpan = clamped;
        const addBtn = document.getElementById('sched-mo-add-row-btn');
        if (addBtn) {
            if (clamped >= 12) {
                addBtn.hidden = true;
            } else {
                addBtn.hidden = false;
                addBtn.textContent = `+ Thêm hàng (${clamped}/12)`;
            }
        }
    },

    _getSavedPositionsSnapshot(weekKey, schedule) {
        const snap = {};
        SCHEDULE_POSITIONS.forEach(pos => {
            snap[pos.key] = {};
            const baseData = schedule?.positions?.[pos.key] || {};
            for (let slot = 0; slot < pos.slots; slot++) {
                DAYS.forEach(d => {
                    const cellKey = `${d}_${slot}`;
                    const val = (baseData && cellKey in baseData)
                        ? baseData[cellKey]
                        : (this._shouldFallbackToDefaultPos(schedule, pos.key) ? this.getDefaultCellVal(pos.key, cellKey, weekKey) : '');
                    if (val) snap[pos.key][cellKey] = parseInt(val, 10);
                });
            }
        });
        return snap;
    },

    _getDirtyCellKeys(weekKey, schedule, effectivePositions) {
        const dirtySet = new Set();
        if (!this._isDirtyByWeek || !this._isDirtyByWeek[weekKey]) return dirtySet;
        const saved = this._getSavedPositionsSnapshot(weekKey, schedule);
        SCHEDULE_POSITIONS.forEach(pos => {
            for (let slot = 0; slot < pos.slots; slot++) {
                DAYS.forEach(d => {
                    const cellKey = `${d}_${slot}`;
                    const curVal = effectivePositions?.[pos.key]?.[cellKey] ? String(effectivePositions[pos.key][cellKey]) : '';
                    const oldVal = saved?.[pos.key]?.[cellKey] ? String(saved[pos.key][cellKey]) : '';
                    if (curVal !== oldVal) dirtySet.add(`${pos.key}::${cellKey}`);
                });
            }
        });
        return dirtySet;
    },

    _countDirtyCells(weekKey) {
        if (!this._isDirtyByWeek || !this._isDirtyByWeek[weekKey]) return 0;
        const schedule = this.getScheduleData(weekKey);
        const curPos = (this._lastKnownPositionsByWeek && this._lastKnownPositionsByWeek[weekKey]) || {};
        const count = this._getDirtyCellKeys(weekKey, schedule, curPos).size;
        if (count > 0) return count;
        if (this._dirtyNotesByWeek && this._dirtyNotesByWeek[weekKey]) return 1;
        return 0;
    },

    canEditCurrentWeek() {
        const dates = this.getWeekDates(this.weekOffset);
        return this.canEditSchedule(this.getWeekKey(dates));
    },

    hasUnsavedChanges(targetWeekKey = null) {
        const wk = targetWeekKey || this.getWeekKey(this.getWeekDates(this.weekOffset));
        return this.canEditSchedule(wk) && this._countDirtyCells(wk) > 0;
    },

    _updateDirtyIndicators(weekKey) {
        const count = this._countDirtyCells(weekKey);
        const dirtyBadge = document.getElementById('sched-dirty-badge');
        if (dirtyBadge) {
            if (count > 0) {
                dirtyBadge.textContent = `Có ${count} thay đổi chưa lưu`;
                dirtyBadge.hidden = false;
            } else {
                dirtyBadge.textContent = '';
                dirtyBadge.hidden = true;
            }
        }
        const schedule = this.getScheduleData(weekKey);
        const curPos = (this._lastKnownPositionsByWeek && this._lastKnownPositionsByWeek[weekKey]) || {};
        const dirtySet = this._getDirtyCellKeys(weekKey, schedule, curPos);
        document.querySelectorAll('.schedule-select').forEach(sel => {
            const td = sel.closest('td.schedule-cell');
            if (td) {
                td.classList.toggle('is-dirty-cell', dirtySet.has(`${sel.dataset.pos}::${sel.dataset.cell}`));
            }
        });
        this._updateMobileDirtyUI(weekKey);
    },

    _updateStatusStripSummary(weekKey, conflicts, noteItems) {
        const absCount = (noteItems || []).filter(it => it && it.isAbsence !== false).length;
        const confCount = Array.isArray(conflicts) ? conflicts.length : 0;
        const sumEl = document.getElementById('sched-status-summary');
        if (sumEl) {
            const parts = [`${absCount} ghi chú vắng`, `${confCount} xung đột`];
            sumEl.textContent = parts.join(' · ');
        }
        const toolbarPill = document.getElementById('sched-toolbar-conflict-pill');
        if (toolbarPill) {
            if (confCount > 0) {
                const hasHard = conflicts.some(c => c.isHardBlock);
                toolbarPill.textContent = hasHard ? `🛑 ${confCount} xung đột` : `⚠ ${confCount} cảnh báo`;
                toolbarPill.className = `sched-toolbar-conflict-pill ${hasHard ? 'is-hard' : 'is-soft'}`;
                toolbarPill.hidden = false;
            } else {
                toolbarPill.hidden = true;
            }
        }
    },

    confirmLeaveIfDirty(actionLabel, onProceed, onCancel = null) {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.hasUnsavedChanges(weekKey)) {
            if (typeof onProceed === 'function') onProceed();
            return;
        }
        const count = this._countDirtyCells(weekKey);
        const self = this;
        Modal.open(
            'Có thay đổi chưa lưu',
            `<div class="sched-unsaved-modal">
                <p>Đang có <strong>${count} thay đổi chưa lưu</strong> ở tuần hiện tại. Bạn muốn làm gì trước khi ${this._escapeNoteHtml(actionLabel || 'rời trang')}?</p>
            </div>
            <div class="modal-footer sched-unsaved-footer">
                <button type="button" class="btn btn-secondary" id="sched-unsaved-cancel-btn">Ở lại</button>
                <button type="button" class="btn btn-secondary" id="sched-unsaved-keep-btn">Tiếp tục, giữ nháp</button>
                <button type="button" class="btn btn-primary" id="sched-unsaved-save-btn">Lưu &amp; tiếp tục</button>
            </div>`
        );
        const cancelBtn = document.getElementById('sched-unsaved-cancel-btn');
        const keepBtn = document.getElementById('sched-unsaved-keep-btn');
        const saveBtn = document.getElementById('sched-unsaved-save-btn');
        if (cancelBtn) cancelBtn.onclick = () => { Modal.close(); if (typeof onCancel === 'function') onCancel(); };
        if (keepBtn) keepBtn.onclick = () => { Modal.close(); if (typeof onProceed === 'function') onProceed(); };
        if (saveBtn) saveBtn.onclick = async () => {
            Modal.close();
            await self.saveSchedule();
            if (!self.hasUnsavedChanges(weekKey) && typeof onProceed === 'function') {
                onProceed();
            }
        };
    },

    // Staff with schedule editing permission (in addition to admins)
    _scheduleEditors: [3, 12], // staffId 3 = Nguyễn Thị Ngọc Thùy (ĐD Trưởng), 12 = Phạm Thị Tuyết Minh

    selectMobileDay(idx) {
        this._selectedMobileDayIdx = parseInt(idx);
        this._myOnlyFilter = false;
        this._mobileViewMode = 'day';
        App.renderCurrentPage();
    },

    setMobileViewMode(mode) {
        this._mobileViewMode = mode;
        this._myOnlyFilter = false;
        App.renderCurrentPage();
    },

    toggleMyScheduleFilter() {
        this._myOnlyFilter = !this._myOnlyFilter;
        if (this._myOnlyFilter) {
            this._mobileViewMode = 'day';
        }
        App.renderCurrentPage();
    },

    toggleMobileRobotSection() {
        this._mobileRobotExpanded = !this._mobileRobotExpanded;
        App.renderCurrentPage();
    },

    // Permission check for editing Robot Surgery assistants (Phụ 1–3) & placeholders
    // ONLY BS Minh (staffId: 12) and BCN Khoa (never ĐD Trưởng staffId: 3)
    canEditRobotAssistants(targetWeekKey) {
        if (typeof Auth === 'undefined' || !Auth.canEditRobotAssistants()) return false;
        const session = Auth.getSession();
        if (session?.isSuperAdmin) return true;
        return !this.isWeekLocked(targetWeekKey);
    },

    canEditSchedule(targetWeekKey) {
        const session = Auth.getSession();
        if (!session) return false;
        const uname = String(session.username || '').trim().toLowerCase();
        const hasEditPermission = session.isAdmin || this._scheduleEditors.includes(Number(session.staffId)) || uname === 'pttminh';
        if (!hasEditPermission) return false;

        // Super Admin (vkan) có quyền chỉnh sửa tất cả các tuần
        if (session.isSuperAdmin) return true;

        // Tự động tính weekKey nếu chưa truyền vào
        let weekKey = targetWeekKey;
        if (!weekKey) {
            const dates = this.getWeekDates(this.weekOffset);
            weekKey = this.getWeekKey(dates);
        }

        const currentWeekKey = this.getWeekKey(this.getWeekDates(0));
        // Chỉ khóa không cho sửa các tuần đã kết thúc trong quá khứ (weekKey < currentWeekKey) ngoại trừ Super Admin
        if (weekKey < currentWeekKey) {
            return false;
        }

        return true;
    },

    isWeekLocked(targetWeekKey) {
        let weekKey = targetWeekKey;
        if (!weekKey) {
            const dates = this.getWeekDates(this.weekOffset);
            weekKey = this.getWeekKey(dates);
        }
        const currentWeekKey = this.getWeekKey(this.getWeekDates(0));
        return weekKey < currentWeekKey;
    },

    // Timezone-safe YYYY-MM-DD formatter (avoids UTC shift from toISOString)
    _localDateStr(d) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    getWeekDates(offset) {
        const now = new Date();
        const day = now.getDay();
        const monday = new Date(now);
        monday.setDate(now.getDate() - (day === 0 ? 6 : day - 1) + (offset * 7));
        const dates = [];
        for (let i = 0; i < 7; i++) {
            const d = new Date(monday);
            d.setDate(monday.getDate() + i);
            dates.push(d);
        }
        return dates;
    },

    getWeekKey(dates) {
        return this._localDateStr(dates[0]);
    },

    jumpToWeekKey(targetWeekKey, targetDateStr = null) {
        let baseIso = String(targetWeekKey || '').trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(baseIso) && targetDateStr) {
            baseIso = String(targetDateStr || '').trim().slice(0, 10);
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(baseIso)) return;
        const p = baseIso.split('-').map(Number);
        const tgt = new Date(p[0], p[1] - 1, p[2]);
        if (Number.isNaN(tgt.getTime())) return;
        const tgtDay = tgt.getDay();
        const tgtMonday = new Date(tgt);
        tgtMonday.setDate(tgt.getDate() - (tgtDay === 0 ? 6 : tgtDay - 1));
        tgtMonday.setHours(0, 0, 0, 0);

        const curMonday = this.getWeekDates(0)[0];
        curMonday.setHours(0, 0, 0, 0);
        const diffWeeks = Math.round((tgtMonday.getTime() - curMonday.getTime()) / (7 * 24 * 3600 * 1000));
        this.weekOffset = diffWeeks;

        if (targetDateStr && /^\d{4}-\d{2}-\d{2}$/.test(String(targetDateStr).trim().slice(0, 10))) {
            const dp = String(targetDateStr).trim().slice(0, 10).split('-').map(Number);
            const dt = new Date(dp[0], dp[1] - 1, dp[2]);
            if (!Number.isNaN(dt.getTime())) {
                const d = dt.getDay();
                this._selectedMobileDayIdx = (d === 0 ? 6 : d - 1);
            }
        }
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    getScheduleData(weekKey) {
        const all = Store.getAll('schedules');
        if (!Array.isArray(all)) return null;
        return all.find(s => s.weekKey === weekKey) || null;
    },

    _buildFixedPositionsForWeek(weekKey) {
        const wk = String(weekKey || '');
        const isPostOct26 = Boolean(wk && wk >= '2026-10-26');
        const tkT5 = isPostOct26 ? 7 : 8;     // >= 2026-10-26: BS Vĩnh Phú (7) trực T5; trước đó: BS Quy (8)
        const tkT6 = isPostOct26 ? 8 : 7;     // >= 2026-10-26: BS Quy (8) trực T6; trước đó: BS Vĩnh Phú (7)
        const pkB020T2 = isPostOct26 ? 8 : 7; // >= 2026-10-26: BS Quy (8) khám B020 T2
        const pkK001T6 = isPostOct26 ? 7 : 8; // >= 2026-10-26: BS Vĩnh Phú (7) khám K001 T6
        const pkK001T2Morning = (wk && wk >= '2027-01-04') ? 9 : 2; // >= 2027-01-04: BS Minh Đức (9) khám K001 T2 nguyên ngày

        const fixed = {
            trucKhoa: { T5_0: tkT5, T6_0: tkT6 },
            sieuAm: { T5_0: tkT5, T6_0: tkT6 },
            pkB023: {
                T2_0: 5, T2_1: 5,
                T3_0: 1, T3_1: 1,
                T4_0: 4, T4_1: 4,
                T5_0: 2, T5_1: 2,
                T6_0: 6, T6_1: 6
            },
            pkB020: { T2_0: pkB020T2, T2_1: pkB020T2, T3_0: 2 },
            pkK001: { T2_0: pkK001T2Morning, T2_1: 9, T6_0: pkK001T6, T6_1: pkK001T6 },
        };

        if (wk >= '2026-08-03') {
            fixed.trucBCN = { T2_0: 2, T3_0: 1, T4_0: 1, T5_0: 2, T6_0: 1, T7_0: 1, CN_0: 2 };
            if (wk >= '2026-12-21') {
                // FEAT-362: Bỏ BS. HV Tú (50) sang hỗ trợ; đủ 10 BSNT = 2 BSNT/ngày T2–T6 (0 trùng POD trong ngày)
                fixed.trucKhoa = {
                    T2_0: 4, T3_0: 9, T4_0: 6, T5_0: tkT5, T6_0: tkT6,
                    T2_2: 46, T3_2: 44, T4_2: 47, T5_2: 45, T6_2: 43,
                    T2_3: 48, T3_3: 55, T4_3: 54, T5_3: 56, T6_3: 53
                };
            } else {
                fixed.trucKhoa = {
                    T2_0: 4, T3_0: 9, T4_0: 6, T5_0: tkT5, T6_0: tkT6,
                    T2_2: 46, T3_2: 44, T4_2: 16, T5_2: 45, T6_2: 43,
                    T2_3: 48, T3_3: 50, T4_3: 47
                };
            }
            fixed.sieuAm = { T2_0: 4, T3_0: 9, T4_0: 6, T5_0: tkT5, T6_0: tkT6 };

            const monday = new Date((wk || '2026-08-03') + 'T00:00:00');
            const baseMonday = new Date('2026-08-03T00:00:00');
            const diffWeeks = Math.round((monday - baseMonday) / (7 * 24 * 3600 * 1000));
            const isKip1 = (Math.abs(diffWeeks) % 2 === 0);
            if (wk >= '2026-12-21') {
                // FEAT-362: Chia đều 4 BSNT năm 1 vào 2 kíp Thứ 7 (5 BSNT/kíp)
                fixed.mo = {
                    T2_0: 1, T3_0: 4, T4_0: 2, T5_0: 1, T6_0: 5,
                    ...(isKip1
                        ? { T7_1: 46, T7_2: 45, T7_3: 48, T7_4: 53, T7_5: 54 }
                        : { T7_1: 44, T7_2: 43, T7_3: 47, T7_4: 55, T7_5: 56 })
                };
            } else {
                fixed.mo = {
                    T2_0: 1, T3_0: 4, T4_0: 2, T5_0: 1, T6_0: 5,
                    ...(isKip1
                        ? { T7_1: 46, T7_2: 45, T7_3: 48 }
                        : { T7_1: 44, T7_2: 43, T7_3: 47 })
                };
            }
        }
        return fixed;
    },

    _shouldFallbackToDefaultPos(schedule, posKey) {
        if (!schedule || !schedule.positions || typeof schedule.positions !== 'object') return true;
        const hasAnySavedCell = Object.values(schedule.positions).some(
            grp => grp && typeof grp === 'object' && Object.keys(grp).length > 0
        );
        if (!hasAnySavedCell) return true;
        const fixedDoctorGroups = ['trucKhoa', 'sieuAm', 'pkB023', 'pkB020', 'pkK001', 'mo', 'trucBCN'];
        if (!fixedDoctorGroups.includes(posKey)) return false;
        const curGrp = schedule.positions[posKey];
        if (curGrp && typeof curGrp === 'object' && Object.keys(curGrp).length > 0) return false;
        const hasAnyCoreDoctorGroup = ['pkB023', 'pkB020', 'pkK001', 'mo', 'trucBCN'].some(
            k => schedule.positions[k] && typeof schedule.positions[k] === 'object' && Object.keys(schedule.positions[k]).length > 0
        );
        return !hasAnyCoreDoctorGroup;
    },

    getDefaultCellVal(posKey, cellKey, weekKey) {
        const fixed = this._buildFixedPositionsForWeek(weekKey);
        const grp = fixed[posKey];
        if (grp && Object.prototype.hasOwnProperty.call(grp, cellKey)) {
            return grp[cellKey];
        }
        return '';
    },

    getStaffOptions(filterType) {
        const staff = Store.getAll('staff');
        switch (filterType) {
            case 'bs':
                return staff.filter(s =>
                    s && s.excludeFromSchedule !== true && Number(s.id) !== 50 &&
                    (s.role.includes('Bác sĩ') || s.role.includes('Trưởng khoa') || s.role.includes('Phó trưởng khoa'))
                );
            case 'bcn':
                return staff.filter(s =>
                    s.role.includes('Trưởng khoa') || s.role.includes('Phó trưởng khoa') || s.role === 'Điều dưỡng trưởng'
                );
            case 'dd':
                return staff.filter(s =>
                    s.role.includes('Điều dưỡng') || s.role === 'Điều dưỡng trưởng'
                );
            case 'hl':
                return staff.filter(s =>
                    s.role.includes('Hộ lý')
                );
            default:
                return staff;
        }
    },

    // Build short name map: detects duplicates and adds middle-name prefix
    _shortNameCache: null,
    // Custom short names for specific staff
    _customShortNames: { 2: 'An', 5: 'BHM.Hậu', 9: 'M.Đức', 10: 'N.Đức', 23: 'LM.Hậu', 27: 'C.Tiên', 29: 'T.Tiên' },
    _buildShortNames() {
        const staff = Store.getAll('staff');
        const lastNames = {};
        staff.forEach(s => {
            const parts = s.name.trim().split(/\s+/);
            const last = parts[parts.length - 1];
            if (!lastNames[last]) lastNames[last] = [];
            lastNames[last].push(s);
        });
        const map = {};
        Object.entries(lastNames).forEach(([last, people]) => {
            if (people.length === 1) {
                map[people[0].id] = last;
            } else {
                people.forEach(s => {
                    // Use custom name if defined
                    if (this._customShortNames[s.id]) {
                        map[s.id] = this._customShortNames[s.id];
                    } else {
                        const parts = s.name.trim().split(/\s+/);
                        if (parts.length >= 3) {
                            const mid = parts[parts.length - 2];
                            map[s.id] = `${mid.charAt(0)}. ${last}`;
                        } else if (parts.length === 2) {
                            map[s.id] = `${parts[0].charAt(0)}. ${last}`;
                        } else {
                            map[s.id] = last;
                        }
                    }
                });
            }
        });
        this._shortNameCache = map;
    },

    getShortName(staffId) {
        if (!this._shortNameCache) this._buildShortNames();
        return this._shortNameCache[staffId] || '';
    },

    _getNoteTypeMeta(typeKey) {
        return SCHEDULE_NOTE_TYPES.find(t => t.key === typeKey) || SCHEDULE_NOTE_TYPES[SCHEDULE_NOTE_TYPES.length - 1];
    },

    _escapeNoteHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    },

    _isLegacyFreeNotesWeek(weekKey) {
        return Boolean(weekKey && String(weekKey) < '2026-11-30');
    },

    _getEffectiveNotesState(weekKey, schedule) {
        const dirty = this._dirtyNotesByWeek?.[weekKey];
        if (dirty) {
            return {
                noteItems: Array.isArray(dirty.noteItems) ? JSON.parse(JSON.stringify(dirty.noteItems)) : [],
                freeNotes: typeof dirty.freeNotes === 'string' ? dirty.freeNotes : '',
            };
        }
        if (schedule && Array.isArray(schedule.noteItems)) {
            return {
                noteItems: JSON.parse(JSON.stringify(schedule.noteItems)),
                freeNotes: typeof schedule.freeNotes === 'string' ? schedule.freeNotes : '',
            };
        }
        return {
            noteItems: [],
            freeNotes: schedule?.notes ? String(schedule.notes) : '',
        };
    },

    _setDirtyNotesState(weekKey, nextState) {
        if (!this._dirtyNotesByWeek) this._dirtyNotesByWeek = {};
        this._dirtyNotesByWeek[weekKey] = {
            noteItems: Array.isArray(nextState?.noteItems) ? JSON.parse(JSON.stringify(nextState.noteItems)) : [],
            freeNotes: typeof nextState?.freeNotes === 'string' ? nextState.freeNotes : '',
        };
        if (!this._isDirtyByWeek) this._isDirtyByWeek = {};
        this._isDirtyByWeek[weekKey] = true;
        this._updateMobileDirtyUI(weekKey);
    },

    _normalizeNoteDays(days) {
        const set = new Set(Array.isArray(days) ? days.filter(d => DAYS.includes(d)) : []);
        return DAYS.filter(d => set.has(d));
    },

    _formatDaysLabel(days, shortForm = false) {
        const ordered = this._normalizeNoteDays(days);
        if (!ordered.length) return '';
        const idxList = ordered.map(d => DAYS.indexOf(d));
        const groups = [];
        let runStart = idxList[0];
        let runPrev = idxList[0];
        for (let i = 1; i < idxList.length; i++) {
            if (idxList[i] === runPrev + 1) {
                runPrev = idxList[i];
            } else {
                groups.push([runStart, runPrev]);
                runStart = idxList[i];
                runPrev = idxList[i];
            }
        }
        groups.push([runStart, runPrev]);

        const labelAt = (idx) => (shortForm ? DAYS[idx] : DAY_LABELS[idx]);
        return groups.map(([a, b]) => {
            if (b - a >= 2) return `${labelAt(a)}–${labelAt(b)}`;
            if (b - a === 1) return `${labelAt(a)}, ${labelAt(b)}`;
            return labelAt(a);
        }).join(', ');
    },

    _formatNoteTimeRange(days, session = 'all', shortForm = false) {
        const dStr = this._formatDaysLabel(days, shortForm);
        if (!dStr) return '';
        if (session === 'sang') return `${shortForm ? 'Sáng ' : 'Sáng '}${dStr}`;
        if (session === 'chieu') return `${shortForm ? 'Chiều ' : 'Chiều '}${dStr}`;
        return dStr;
    },

    _formatStaffListForNote(staffIds) {
        const staffList = Store.getAll('staff') || [];
        const names = (Array.isArray(staffIds) ? staffIds : []).map(id => {
            const sid = parseInt(id, 10);
            const st = staffList.find(x => Number(x.id) === sid);
            const shortN = this.getShortName(sid) || (st?.name ? st.name.split(' ').slice(-1)[0] : `#${sid}`);
            const roleStr = String(st?.role || '').toLowerCase();
            const titleStr = String(st?.title || '').trim();
            if (titleStr.toUpperCase().includes('TS') && !titleStr.toUpperCase().includes('BSNT')) {
                return `${titleStr.replace(/\.$/, '')}. ${shortN}`;
            }
            if (roleStr.includes('nội trú') || titleStr.toUpperCase().includes('BSNT')) {
                return `BSNT. ${shortN}`;
            }
            if (roleStr.includes('bác sĩ') || roleStr.includes('trưởng khoa')) {
                return `BS. ${shortN}`;
            }
            if (roleStr.includes('điều dưỡng')) return `ĐD. ${shortN}`;
            if (roleStr.includes('hộ lý')) return `HL. ${shortN}`;
            return shortN;
        });
        return names.filter(Boolean).join(', ');
    },

    _compileScheduleNotes(noteItems, freeNotes) {
        const lines = [];
        (Array.isArray(noteItems) ? noteItems : []).forEach(item => {
            if (!item || !Array.isArray(item.staffIds) || !item.staffIds.length) return;
            const meta = this._getNoteTypeMeta(item.type);
            const who = this._formatStaffListForNote(item.staffIds);
            const when = this._formatNoteTimeRange(item.days, item.session || 'all', false);
            const detail = String(item.detail || '').trim();
            const head = `• ${who} — ${meta.label}${when ? ` (${when})` : ''}`;
            lines.push(detail ? `${head}: ${detail}` : head);
        });
        const free = String(freeNotes || '').trim();
        if (free) {
            if (lines.length) lines.push(free);
            else lines.push(free);
        }
        return lines.join('\n').trim();
    },

    _getDutySession(posKey, slot) {
        if (CLINIC_POSITION_KEYS.has(posKey)) {
            return String(slot) === '0' ? 'sang' : 'chieu';
        }
        return 'all';
    },

    _doesAbsenceMatchDuty(noteSession, dutySession) {
        const ns = noteSession || 'all';
        const ds = dutySession || 'all';
        if (ns === 'all') return { matches: true, partialNote: '' };
        if (ds === 'all') {
            return { matches: true, partialNote: ns === 'sang' ? 'bận Sáng' : 'bận Chiều' };
        }
        if (ns === ds) return { matches: true, partialNote: '' };
        return { matches: false, partialNote: '' };
    },

    _getAbsenceHintsForStaff(staffId, dayKey, posKey, slot, noteItems = []) {
        const sid = parseInt(staffId, 10);
        if (!sid || !Array.isArray(noteItems) || !noteItems.length) return [];
        const dutySession = this._getDutySession(posKey, slot);
        const out = [];
        noteItems.forEach(item => {
            if (!item || item.isAbsence === false) return;
            if (!Array.isArray(item.staffIds) || !item.staffIds.map(Number).includes(sid)) return;
            if (!Array.isArray(item.days) || !item.days.includes(dayKey)) return;
            const m = this._doesAbsenceMatchDuty(item.session || 'all', dutySession);
            if (!m.matches) return;
            const meta = this._getNoteTypeMeta(item.type);
            const sessSuffix = item.session === 'sang' ? ' S' : (item.session === 'chieu' ? ' C' : '');
            const sessFull = item.session === 'sang' ? ' (Sáng)' : (item.session === 'chieu' ? ' (Chiều)' : '');
            out.push({
                noteId: item.id,
                type: item.type,
                icon: meta.icon,
                shortTag: `${meta.shortLabel}${sessSuffix}`,
                fullTag: `${meta.label}${sessFull}`,
                partialNote: m.partialNote,
                detail: String(item.detail || '').trim(),
            });
        });
        return out;
    },

    _formatSelectOptionLabel(sid, dayKey, posKey, slot, conflicts, noteItems, fullName = false) {
        let baseName = this.getShortName(sid);
        if (fullName) {
            const st = (Store.getAll('staff') || []).find(x => Number(x.id) === Number(sid));
            if (st) baseName = `${st.title ? st.title + ' ' : ''}${st.name}`;
        }
        const stConfs = (conflicts || []).filter(
            c => c.day === dayKey && Number(c.staffId) === Number(sid) && c.duties.some(dt => dt.cellKey === `${dayKey}_${slot}` && dt.posKey === posKey)
        );
        const absHints = this._getAbsenceHintsForStaff(sid, dayKey, posKey, slot, noteItems);
        const absTag = absHints.length > 0 ? ` [${fullName ? absHints[0].fullTag : absHints[0].shortTag}]` : '';
        let symbol = '';
        if (stConfs.some(c => c.isHardBlock)) symbol = ' 🛑';
        else if (stConfs.some(c => c.kind === 'absent_note_violation')) symbol = ' ⚠';
        else if (stConfs.length > 0) symbol = '*';
        return `${baseName}${absTag}${symbol}`;
    },

    checkScheduleConflicts(positions, noteItems = [], weekKeyOverride = null) {
        if (!positions) return [];
        const days = DAYS;
        const dayNames = { T2: 'Thứ 2', T3: 'Thứ 3', T4: 'Thứ 4', T5: 'Thứ 5', T6: 'Thứ 6', T7: 'Thứ 7', CN: 'Chủ nhật' };
        const effWeekKey = (weekKeyOverride && /^\d{4}-\d{2}-\d{2}$/.test(String(weekKeyOverride)))
            ? String(weekKeyOverride)
            : ((typeof this.getWeekKey === 'function' && typeof this.getWeekDates === 'function')
                ? this.getWeekKey(this.getWeekDates(this.weekOffset || 0))
                : '');
        const dayIsoByKey = {};
        if (effWeekKey && /^\d{4}-\d{2}-\d{2}$/.test(effWeekKey)) {
            const parts = effWeekKey.split('-').map(n => parseInt(n, 10));
            days.forEach((dk, idx) => {
                const dObj = new Date(parts[0], parts[1] - 1, parts[2] + idx);
                const yy = dObj.getFullYear();
                const mm = String(dObj.getMonth() + 1).padStart(2, '0');
                const dd = String(dObj.getDate()).padStart(2, '0');
                dayIsoByKey[dk] = `${yy}-${mm}-${dd}`;
            });
        }
        const allSurgeries = (typeof Store !== 'undefined' && typeof Store.getSurgeries === 'function')
            ? (Store.getSurgeries() || [])
            : ((typeof Store !== 'undefined' && Store.data && Array.isArray(Store.data.surgeries))
                ? Store.data.surgeries
                : ((typeof SurgeryPage !== 'undefined' && typeof SurgeryPage.getAllSurgeries === 'function')
                    ? (SurgeryPage.getAllSurgeries() || [])
                    : []));
        const surgeriesByDate = {};
        for (const s of allSurgeries) {
            if (!s || s.isTestSandboxCase || !s.date) continue;
            const sd = String(s.date).split('T')[0];
            if (!surgeriesByDate[sd]) surgeriesByDate[sd] = [];
            surgeriesByDate[sd].push(s);
        }
        const posLabels = {
            trucKhoa: 'Trực Khoa',
            sieuAm: 'Siêu âm',
            pkB023: 'P.Khám B023',
            pkB020: 'P.Khám B020',
            pkK001: 'P.Khám K001',
            mo: 'Lịch Mổ',
            trucBCN: 'Trực BCN khoa',
            trucBV: 'Trực Bệnh viện',
            trucDD: 'Trực Đ.D',
            trucHL: 'Trực Hộ lý'
        };
        const formatDutyShort = (posKey, slot) => {
            const lbl = posLabels[posKey] || posKey;
            if (CLINIC_POSITION_KEYS.has(posKey)) {
                return `${lbl} (${String(slot) === '0' ? 'Sáng' : 'Chiều'})`;
            }
            if (posKey === 'mo') return `${lbl} (Kíp #${parseInt(slot, 10) + 1})`;
            if (posKey === 'trucKhoa') return `Trực Khoa (#${parseInt(slot, 10) + 1})`;
            const posMeta = SCHEDULE_POSITIONS.find(p => p.key === posKey);
            return (posMeta && posMeta.slots > 1) ? `${lbl} (#${parseInt(slot, 10) + 1})` : lbl;
        };

        const conflicts = [];

        days.forEach((d) => {
            const staffDuties = {};

            Object.keys(posLabels).forEach(posKey => {
                const cells = positions[posKey] || {};
                Object.keys(cells).forEach(cellKey => {
                    if (cellKey.indexOf(`${d}_`) === 0) {
                        const val = cells[cellKey];
                        if (val && !isNaN(val)) {
                            const sid = parseInt(val, 10);
                            if (sid > 0) {
                                const slot = cellKey.split('_')[1] || '0';
                                if (!staffDuties[sid]) staffDuties[sid] = [];
                                staffDuties[sid].push({
                                    posKey,
                                    posLabel: posLabels[posKey],
                                    shortLabel: formatDutyShort(posKey, slot),
                                    slot,
                                    cellKey,
                                    session: this._getDutySession(posKey, slot),
                                });
                            }
                        }
                    }
                });
            });

            Object.keys(staffDuties).forEach(sidStr => {
                const sid = parseInt(sidStr, 10);
                const duties = staffDuties[sid];
                const staffName = this.getShortName(sid);

                // Quy tắc 1 (Chặn cứng): Trực Khoa <-> Lịch Mổ
                const tkDuties = duties.filter(x => x.posKey === 'trucKhoa');
                const moDuties = duties.filter(x => x.posKey === 'mo');
                if (tkDuties.length > 0 && moDuties.length > 0) {
                    const targetDuties = [...tkDuties, ...moDuties];
                    conflicts.push({
                        kind: 'truc_khoa_mo',
                        ruleLabel: 'Trực Khoa trùng Lịch Mổ',
                        day: d,
                        dayName: dayNames[d],
                        staffId: sid,
                        staffName,
                        duties: targetDuties,
                        isHardBlock: true,
                        details: targetDuties.map(x => x.shortLabel).join(' & '),
                    });
                }

                // Quy tắc 2 (Chặn cứng): Trùng >= 2 Phòng khám cùng buổi (Sáng hoặc Chiều)
                ['sang', 'chieu'].forEach(sess => {
                    const clinicSameSess = duties.filter(x => CLINIC_POSITION_KEYS.has(x.posKey) && x.session === sess);
                    if (clinicSameSess.length >= 2) {
                        conflicts.push({
                            kind: 'dup_clinic_session',
                            ruleLabel: 'Trùng 2 Phòng khám cùng buổi',
                            day: d,
                            dayName: dayNames[d],
                            staffId: sid,
                            staffName,
                            duties: clinicSameSess,
                            isHardBlock: true,
                            details: clinicSameSess.map(x => x.shortLabel).join(' & '),
                        });
                    }
                });

                // Quy tắc 3 (Chặn cứng): Trùng >= 2 ô trong cùng 1 vị trí cùng ngày (trừ PK khác buổi Sáng/Chiều)
                const byPos = {};
                duties.forEach(x => {
                    if (CLINIC_POSITION_KEYS.has(x.posKey)) return;
                    if (!byPos[x.posKey]) byPos[x.posKey] = [];
                    byPos[x.posKey].push(x);
                });
                Object.values(byPos).forEach(group => {
                    if (group.length >= 2) {
                        conflicts.push({
                            kind: 'dup_same_position',
                            ruleLabel: 'Trùng nhiều ô cùng vị trí',
                            day: d,
                            dayName: dayNames[d],
                            staffId: sid,
                            staffName,
                            duties: group,
                            isHardBlock: true,
                            details: group.map(x => x.shortLabel).join(' & '),
                        });
                    }
                });

                // Quy tắc 4 (Cảnh báo mềm *): Trực BV <-> Lịch Mổ
                const bvDuties = duties.filter(x => x.posKey === 'trucBV');
                if (bvDuties.length > 0 && moDuties.length > 0) {
                    const targetDuties = [...bvDuties, ...moDuties];
                    conflicts.push({
                        kind: 'truc_bv_mo',
                        ruleLabel: 'Trực BV trùng Lịch Mổ (*)',
                        day: d,
                        dayName: dayNames[d],
                        staffId: sid,
                        staffName,
                        duties: targetDuties,
                        isHardBlock: false,
                        details: targetDuties.map(x => x.shortLabel).join(' & '),
                    });
                }

                // Quy tắc 6 (Cảnh báo mềm ngược): BS Trực Khoa đang có ca mổ trong giờ hoặc phụ mổ trong Lịch mổ tuần
                const dayIso = dayIsoByKey[d];
                const daySurgs = (tkDuties.length > 0 && dayIso) ? (surgeriesByDate[dayIso] || []) : [];
                if (tkDuties.length > 0 && daySurgs.length > 0) {
                    const hitReasons = [];
                    let hasNonAfter16hYc = false;
                    for (const s of daySurgs) {
                        const sType = String(s.surgeryType || 'chuongtrinh').toLowerCase();
                        const isMain = Number(s.mainSurgeon) === sid;
                        const isAssist = [s.assistSurgeon1, s.assistSurgeon2, s.assistSurgeon3, s.assistSurgeon4]
                            .some(aid => Number(aid) === sid);
                        const isAllowedYcAfter16h = (isMain && sType === 'yeucau' && Boolean(s.isAfter16h));
                        if (isMain && !isAllowedYcAfter16h) {
                            if (sType === 'yeucau') hasNonAfter16hYc = true;
                            const lbl = (typeof SURGERY_TYPES !== 'undefined' && SURGERY_TYPES[sType]) ? SURGERY_TYPES[sType].label : sType;
                            hitReasons.push(`PTV chính ca ${lbl}${sType === 'yeucau' ? ' (chưa gắn >16g)' : ''}`);
                        } else if (isAssist) {
                            const lbl = (typeof SURGERY_TYPES !== 'undefined' && SURGERY_TYPES[sType]) ? SURGERY_TYPES[sType].label : sType;
                            hitReasons.push(`BS phụ ca ${lbl}`);
                        }
                    }
                    if (hitReasons.length > 0) {
                        const hint = hasNonAfter16hYc ? ' — nếu mổ sau 16h hãy gắn nhãn >16g ở Lịch mổ tuần.' : '';
                        conflicts.push({
                            kind: 'truc_khoa_surgery_conflict',
                            ruleLabel: 'Trực Khoa trùng Ca mổ trong giờ',
                            day: d,
                            dayName: dayNames[d],
                            staffId: sid,
                            staffName,
                            duties: tkDuties,
                            isHardBlock: false,
                            details: `${tkDuties.map(x => x.shortLabel).join(' & ')} — đã có ${hitReasons.length} ca (${hitReasons.slice(0, 2).join('; ')}${hitReasons.length > 2 ? '; ...' : ''})${hint}`,
                        });
                    }
                }

                // Quy tắc 5 (Cảnh báo mềm nổi bật): Vắng mặt theo Thẻ Ghi chú nhưng còn tên ở vị trí lịch
                if (Array.isArray(noteItems) && noteItems.length > 0) {
                    duties.forEach(duty => {
                        const hints = this._getAbsenceHintsForStaff(sid, d, duty.posKey, duty.slot, noteItems);
                        if (!hints.length) return;
                        const reasonParts = hints.map(h =>
                            `${h.fullTag}${h.partialNote ? ` (${h.partialNote})` : ''}${h.detail ? ': ' + h.detail : ''}`
                        );
                        conflicts.push({
                            kind: 'absent_note_violation',
                            ruleLabel: 'Nhân sự vắng theo Ghi chú',
                            day: d,
                            dayName: dayNames[d],
                            staffId: sid,
                            staffName,
                            noteIds: hints.map(h => h.noteId),
                            duties: [duty],
                            isHardBlock: false,
                            details: `${duty.shortLabel} — đang ${reasonParts.join('; ')}`,
                        });
                    });
                }
            });
        });

        return conflicts;
    },

    render() {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        const isAdmin = this.canEditSchedule(weekKey);
        const isLocked = this.isWeekLocked(weekKey);
        const session = Auth.getSession();
        const isSuperAdmin = session?.isSuperAdmin || false;

        const schedule = this.getScheduleData(weekKey);
        const today = this._localDateStr(new Date());
        const selfStaffId = session?.staffId ? parseInt(session.staffId, 10) : null;
        const isDirty = !!(this._isDirtyByWeek && this._isDirtyByWeek[weekKey]);
        const dirtyPositions = (isDirty && this._lastKnownPositionsByWeek && this._lastKnownPositionsByWeek[weekKey])
            ? this._lastKnownPositionsByWeek[weekKey]
            : null;

        const startStr = dates[0].toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const endStr = dates[6].toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

        const effectivePositions = {};
        SCHEDULE_POSITIONS.forEach(pos => {
            effectivePositions[pos.key] = {};
            const baseData = schedule?.positions?.[pos.key] || {};
            const dirtyData = dirtyPositions?.[pos.key] || null;
            for (let slot = 0; slot < pos.slots; slot++) {
                DAYS.forEach((d, dayIdx) => {
                    const cellKey = `${d}_${slot}`;
                    let val;
                    if (dirtyPositions) {
                        val = (dirtyData && cellKey in dirtyData) ? dirtyData[cellKey] : '';
                    } else {
                        val = (baseData && cellKey in baseData) ? baseData[cellKey] : (this._shouldFallbackToDefaultPos(schedule, pos.key) ? this.getDefaultCellVal(pos.key, cellKey, weekKey) : '');
                    }
                    if (val) effectivePositions[pos.key][cellKey] = parseInt(val);
                });
            }
        });

        const notesState = this._getEffectiveNotesState(weekKey, schedule);
        const activeConflicts = this.checkScheduleConflicts(effectivePositions, notesState.noteItems, weekKey);
        const dirtyCellSet = this._getDirtyCellKeys(weekKey, schedule, effectivePositions);
        const dirtyCount = isDirty ? (dirtyCellSet.size || (this._dirtyNotesByWeek?.[weekKey] ? 1 : 0)) : 0;
        const absNotesCount = (notesState.noteItems || []).filter(it => it && it.isAbsence !== false).length;
        const todayIdx = dates.findIndex(d => this._localDateStr(d) === today);
        const hasHardConflict = activeConflicts.some(c => c.isHardBlock);

        // Self assignment check across T2–CN
        const myShiftsByDay = DAYS.map((dayKey, dayIdx) => {
            if (!selfStaffId) return [];
            const items = [];
            SCHEDULE_POSITIONS.forEach(pos => {
                const posData = effectivePositions[pos.key] || {};
                const matchedSlots = [];
                for (let slot = 0; slot < pos.slots; slot++) {
                    const cellKey = `${dayKey}_${slot}`;
                    if (parseInt(posData[cellKey], 10) === selfStaffId) {
                        const slotLbl = pos.slotLabels ? pos.slotLabels[slot] : (pos.slots > 1 ? `#${slot + 1}` : '');
                        matchedSlots.push(slotLbl);
                    }
                }
                if (matchedSlots.length > 0) {
                    items.push({ pos, matchedSlots });
                }
            });
            return items;
        });

        // Selected mobile day index
        if (this._selectedMobileDayIdx === null || this._selectedMobileDayIdx < 0 || this._selectedMobileDayIdx > 6) {
            const todayIdx = dates.findIndex(d => this._localDateStr(d) === today);
            this._selectedMobileDayIdx = todayIdx !== -1 ? todayIdx : 0;
        }
        const selectedMobileDayIdx = this._selectedMobileDayIdx;

        const currentUndoStack = this._getUndoStack(weekKey);
        const undoCount = currentUndoStack.length;

        const renderDayCardBodyHtml = () => {
            if (this._myOnlyFilter) {
                const myDaysCount = myShiftsByDay.filter(arr => arr.length > 0).length;
                if (!selfStaffId || myDaysCount === 0) {
                    return `
                    <div class="card schedule-day-card">
                        <div class="schedule-day-card-header">
                            <div>
                                <div class="schedule-day-card-title">👤 Lịch của tôi (${startStr} – ${endStr})</div>
                                <div class="schedule-day-card-sub">Tổng hợp vị trí mang tên ${session?.name || 'bạn'} trong tuần</div>
                            </div>
                        </div>
                        <div class="schedule-day-card-body">
                            <p class="text-muted" style="text-align:center;padding:18px 8px;margin:0;font-size:0.86rem">Tuần này chưa có vị trí phân công nào mang tên bạn.</p>
                        </div>
                    </div>`;
                }
                return `
                <div class="card schedule-day-card">
                    <div class="schedule-day-card-header">
                        <div>
                            <div class="schedule-day-card-title">👤 Lịch của tôi (${myDaysCount} ngày có lịch)</div>
                            <div class="schedule-day-card-sub">${session?.name || ''} · ${startStr} – ${endStr}</div>
                        </div>
                    </div>
                    <div class="schedule-day-card-body">
                        ${dates.map((d, dIdx) => {
                            const list = myShiftsByDay[dIdx] || [];
                            if (!list.length) return '';
                            const isTodayD = this._localDateStr(d) === today;
                            return `
                            <div class="sched-my-day-group ${isTodayD ? 'is-today' : ''}">
                                <div class="sched-my-day-hdr">
                                    <span>📅 ${DAY_LABELS[dIdx]} (${d.getDate()}/${d.getMonth() + 1})</span>
                                    ${isTodayD ? '<span class="sched-my-today-badge">Hôm nay</span>' : ''}
                                </div>
                                <div class="sched-my-day-items">
                                    ${list.map(({ pos, matchedSlots }) => `
                                        <div class="sched-my-pos-row" style="border-left:3px solid ${pos.color}" ${isAdmin ? `role="button" tabindex="0" onclick="SchedulePage.openMobileDutyPicker('${pos.key}', ${dIdx})"` : ''}>
                                            <span class="sched-my-pos-name">${pos.label}</span>
                                            <span class="sched-my-pos-slots">${matchedSlots.filter(Boolean).join(', ') || 'Phân công'}</span>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>`;
                        }).join('')}
                    </div>
                </div>`;
            }

            const selDate = dates[selectedMobileDayIdx] || dates[0];
            const dayKey = DAYS[selectedMobileDayIdx] || DAYS[0];
            const dayLabel = DAY_LABELS[selectedMobileDayIdx] || DAY_LABELS[0];
            const isToday = this._localDateStr(selDate) === today;
            const dayAbsenceItems = (notesState.noteItems || []).filter(
                item => item && item.isAbsence !== false && Array.isArray(item.days) && item.days.includes(dayKey)
            );
            return `
            <div class="card schedule-day-card">
                <div class="schedule-day-card-header ${isToday ? 'today' : ''}">
                    <div>
                        <div class="schedule-day-card-title">📅 ${dayLabel} — ${selDate.getDate()}/${selDate.getMonth() + 1}/${selDate.getFullYear()}</div>
                        <div class="schedule-day-card-sub">${isAdmin ? 'Chạm vào từng vị trí bên dưới để chọn/đổi nhân sự' : (isToday ? '⭐️ Hôm nay' : 'Phân công nhân sự theo vị trí')}</div>
                    </div>
                </div>
                ${dayAbsenceItems.length > 0 ? `
                <div class="sched-day-absence-strip">
                    <span class="sched-day-abs-lbl">📌 Vắng hôm nay:</span>
                    ${dayAbsenceItems.map(item => {
                        const meta = this._getNoteTypeMeta(item.type);
                        const sessTag = item.session === 'sang' ? ' (Sáng)' : (item.session === 'chieu' ? ' (Chiều)' : '');
                        return `<span class="sched-day-abs-pill">${meta.icon} ${this._escapeNoteHtml(this._formatStaffListForNote(item.staffIds))} · ${meta.shortLabel}${sessTag}</span>`;
                    }).join('')}
                </div>` : ''}
                <div class="schedule-day-card-body">
                    ${(() => {
                        const built = SCHEDULE_POSITIONS.map(pos => {
                            const posData = effectivePositions[pos.key] || {};
                            const assignedStaff = [];
                            for (let slot = 0; slot < pos.slots; slot++) {
                                const cellKey = `${dayKey}_${slot}`;
                                const staffId = posData[cellKey];
                                if (staffId) {
                                    const staffName = this.getShortName(staffId);
                                    const label = pos.slotLabels ? pos.slotLabels[slot] : (slot === 0 && pos.key === 'mo' ? 'Ca đầu' : `#${slot + 1}`);
                                    const cellConfs = activeConflicts.filter(c => c.day === dayKey && parseInt(c.staffId, 10) === parseInt(staffId, 10) && c.duties.some(dt => dt.posKey === pos.key && dt.cellKey === cellKey));
                                    const cellConf = cellConfs.sort((a, b) => (b.isHardBlock ? 1 : 0) - (a.isHardBlock ? 1 : 0))[0] || null;
                                    const confSym = cellConf ? (cellConf.isHardBlock ? ' 🛑' : (cellConf.kind === 'absent_note_violation' ? ' ⚠' : '*')) : '';
                                    assignedStaff.push({
                                        staffId,
                                        staffName,
                                        label,
                                        slot,
                                        isSelf: !!(selfStaffId && parseInt(staffId, 10) === selfStaffId),
                                        confSymbol: confSym,
                                        confCls: cellConf ? (cellConf.isHardBlock ? ' is-hard' : ' is-soft') : '',
                                    });
                                }
                            }
                            const editAttrs = isAdmin
                                ? `role="button" tabindex="0" data-sched-pos="${pos.key}" onclick="SchedulePage.openMobileDutyPicker('${pos.key}', ${selectedMobileDayIdx})"`
                                : '';
                            const html = `
                            <div class="schedule-day-duty-item ${isAdmin ? 'is-editable' : ''} ${assignedStaff.length === 0 ? 'is-empty-pos' : ''}" style="border-left: 3px solid ${pos.color}" ${editAttrs}>
                                <div class="schedule-day-duty-top">
                                    <div class="schedule-day-duty-name">
                                        <span class="schedule-duty-dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${pos.color};margin-right:6px;flex-shrink:0;"></span>
                                        <span>${pos.label}</span>
                                    </div>
                                    ${isAdmin ? '<span class="sched-duty-edit-hint" aria-hidden="true">✏️</span>' : ''}
                                </div>
                                <div class="schedule-day-duty-assigned">
                                    ${assignedStaff.length ? assignedStaff.map(a => `
                                        <span class="schedule-duty-pill ${a.isSelf ? 'sched-pill-self' : ''}${a.confCls}">
                                            ${pos.slotLabels ? `<strong class="sched-slot-prefix">${a.label}:</strong> ` : ''}<strong>${a.staffName}${a.confSymbol}</strong>
                                        </span>
                                    `).join('') : '<span class="text-muted" style="font-size:0.78rem">— Chưa phân công —</span>'}
                                </div>
                            </div>`;
                            return { empty: assignedStaff.length === 0, html };
                        });
                        if (isAdmin) return built.map(b => b.html).join('');
                        const filled = built.filter(b => !b.empty);
                        const empties = built.filter(b => b.empty);
                        const toggleHtml = empties.length > 0
                            ? `<button type="button" class="sched-mobile-empty-toggle" id="sched-mobile-empty-toggle" onclick="SchedulePage.toggleMobileEmptyPositions()" aria-expanded="${this._mobileEmptyPosExpanded ? 'true' : 'false'}">${empties.length} vị trí chưa phân công ${this._mobileEmptyPosExpanded ? '▴' : '▾'}</button>${this._mobileEmptyPosExpanded ? empties.map(b => b.html).join('') : ''}`
                            : '';
                        return (filled.length ? filled.map(b => b.html).join('') : '<p class="text-muted" style="text-align:center;padding:12px 8px;margin:0;font-size:0.84rem">Chưa có phân công trong ngày này.</p>') + toggleHtml;
                    })()}
                </div>
            </div>`;
        };

        return `
        <div id="schedule-page" class="sched-page">
        <div class="page-header">
            <div>
                <h1 class="page-title">Lịch phân công tuần</h1>
                <p class="page-subtitle">
                    Khoa Phẫu thuật Đại trực tràng — ${startStr} – ${endStr}
                    ${isLocked ? `<span class="schedule-locked-badge" style="margin-left:8px;padding:3px 8px;border-radius:4px;font-size:0.75rem;font-weight:600;background:${isSuperAdmin ? 'rgba(234,179,8,0.15)' : 'rgba(239,68,68,0.12)'};color:${isSuperAdmin ? '#d97706' : '#dc2626'};border:1px solid ${isSuperAdmin ? 'rgba(234,179,8,0.3)' : 'rgba(239,68,68,0.3)'}">🔒 Lịch tuần đã khóa ${isSuperAdmin ? '(Super Admin đang mở quyền)' : '(Chỉ Super Admin mới được sửa)'}</span>` : ''}
                </p>
            </div>
            <div class="sched-mobile-hdr-tools">
                ${isAdmin ? `
                <button type="button" class="sched-mobile-hdr-btn" id="mobile-undo-schedule-btn" onclick="SchedulePage.undo()" aria-label="Hoàn tác thao tác chỉnh sửa" ${undoCount > 0 ? '' : 'disabled'}>${this._ico('refresh', 15)}${undoCount > 0 ? ` <span>${undoCount}</span>` : ''}</button>
                <button type="button" class="sched-mobile-hdr-btn is-save ${isDirty ? 'is-dirty' : ''}" id="mobile-save-schedule-btn" onclick="SchedulePage.saveSchedule()" aria-label="Lưu lịch phân công tuần">${this._ico('save', 14)} Lưu${isDirty ? '<span class="sched-dirty-dot" aria-hidden="true"></span>' : ''}</button>
                ` : ''}
                <button type="button" class="sched-mobile-more-btn" id="sched-mobile-more-btn" onclick="SchedulePage.openMobileToolsSheet()" aria-label="Tiện ích lịch phân công" title="Tiện ích">⋮</button>
            </div>
        </div>

        <div class="sched-toolbar" id="sched-toolbar" role="region" aria-label="Thanh điều hướng và thao tác lịch tuần">
            <div class="schedule-nav">
                <button class="btn-icon" onclick="SchedulePage.prevWeek()" aria-label="Xem lịch tuần trước">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
                </button>
                <span class="schedule-week-label">${startStr} — ${endStr}</span>
                <button class="btn-icon" onclick="SchedulePage.nextWeek()" aria-label="Xem lịch tuần sau">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
                </button>
                <button class="btn btn-secondary btn-sm" onclick="SchedulePage.thisWeek()" aria-label="Xem lịch tuần hiện tại">Tuần này</button>
            </div>
            <div class="schedule-header-actions">
                <div class="schedule-primary-actions">
                    <span id="sched-dirty-badge" class="sched-dirty-badge" ${dirtyCount > 0 ? '' : 'hidden'}>${dirtyCount > 0 ? `Có ${dirtyCount} thay đổi chưa lưu` : ''}</span>
                    <button type="button" id="sched-toolbar-conflict-pill" class="sched-toolbar-conflict-pill ${hasHardConflict ? 'is-hard' : 'is-soft'}" onclick="SchedulePage.openStatusStrip()" ${activeConflicts.length > 0 ? '' : 'hidden'}>${activeConflicts.length > 0 ? `${hasHardConflict ? '🛑' : '⚠'} ${activeConflicts.length} ${hasHardConflict ? 'xung đột' : 'cảnh báo'}` : ''}</button>
                    ${isAdmin ? `
                    <button class="btn btn-secondary btn-sm" onclick="SchedulePage.undo()" id="undo-schedule-btn" aria-label="Hoàn tác thao tác chỉnh sửa" ${(undoCount > 0) ? '' : 'disabled style="opacity:0.5;cursor:not-allowed"'}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>
                        Hoàn tác ${(undoCount > 0) ? `(${undoCount})` : ''}
                    </button>
                    <button class="btn btn-primary btn-sm" id="save-schedule-btn" onclick="SchedulePage.saveSchedule()" title="Lưu lịch (Ctrl/Cmd+S)" aria-label="Lưu lịch phân công tuần">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                        Lưu lịch
                    </button>` : ''}
                </div>
                <div class="schedule-secondary-actions">
                    <button class="btn btn-secondary btn-sm" onclick="SchedulePage.exportRobotImage()" id="export-robot-btn" aria-label="Xuất lịch mổ robot">
                        ${this._ico('bot', 15)} Robot
                    </button>
                    <button class="btn btn-secondary btn-sm" onclick="SchedulePage.exportPDF()" id="export-pdf-btn" aria-label="Xuất lịch phân công tuần">
                        ${this._ico('file-text', 15)} Xuất tuần
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" id="sched-tutorial-btn" onclick="if(typeof ScheduleTutorial!=='undefined')ScheduleTutorial.start({force:true})" title="Xem hướng dẫn lập Lịch phân công tuần (3 bước)" aria-label="Xem hướng dẫn lập Lịch phân công tuần">
                        ${this._ico('help-circle', 15)} Hướng dẫn
                    </button>
                    ${isAdmin ? `
                    <button class="btn btn-secondary btn-sm" onclick="SchedulePage.copyFromPrevWeek()" aria-label="Sao chép phân công từ tuần trước">
                        ${this._ico('copy', 15)} Sao chép
                    </button>
                    <button class="btn btn-danger btn-sm" onclick="SchedulePage.clearSchedule()" aria-label="Xoá phân công tuần này">
                        ${this._ico('trash', 15)} Xoá
                    </button>` : ''}
                </div>
            </div>
        </div>

        <div class="sched-status-strip card" id="sched-status-strip">
            <div class="sched-status-strip-bar">
                <div class="sched-status-strip-left">
                    <span class="sched-status-strip-dot ${activeConflicts.length > 0 ? (hasHardConflict ? 'is-hard' : 'is-soft') : 'is-ok'}" aria-hidden="true"></span>
                    <span id="sched-status-summary" class="sched-status-summary">${absNotesCount} ghi chú vắng · ${activeConflicts.length} xung đột</span>
                </div>
                <div class="sched-status-strip-right">
                    <button type="button" class="btn btn-secondary btn-sm sched-status-toggle-btn" id="sched-status-strip-toggle" onclick="SchedulePage.toggleStatusStrip()" aria-expanded="${!this._statusStripCollapsed}">${this._statusStripCollapsed ? '▾ Chi tiết' : '▴ Thu gọn'}</button>
                </div>
            </div>
            <div id="sched-status-strip-body" class="sched-status-strip-body ${this._statusStripCollapsed ? 'is-collapsed' : ''}">
                <div id="sched-conflict-host">${activeConflicts.length > 0 ? this._renderConflictBannerHtml(activeConflicts, isAdmin) : ''}</div>
                ${this._renderNotesQuickStrip(weekKey, notesState, activeConflicts, isAdmin)}
            </div>
        </div>

        <!-- MOBILE DAY PICKER BAR -->
        <div class="schedule-mobile-day-picker">
            <div class="schedule-mobile-view-toggle">
                <button type="button" class="sched-view-btn ${this._mobileViewMode === 'day' && !this._myOnlyFilter ? 'active' : ''}" onclick="SchedulePage.setMobileViewMode('day')">
                    ${this._ico('calendar', 14)} Theo ngày
                </button>
                <button type="button" class="sched-view-btn ${this._myOnlyFilter ? 'active' : ''}" data-sched-my-filter="1" onclick="SchedulePage.toggleMyScheduleFilter()">
                    ${this._ico('user', 14)} Lịch của tôi
                </button>
                <button type="button" class="sched-view-btn ${this._mobileViewMode === 'table' && !this._myOnlyFilter ? 'active' : ''}" onclick="SchedulePage.setMobileViewMode('table')">
                    ${this._ico('bar-chart', 14)} Bảng tuần
                </button>
            </div>
            <div class="schedule-day-pills-row">
                ${dates.map((d, i) => {
                    const isSelected = i === selectedMobileDayIdx && !this._myOnlyFilter;
                    const dateStr = this._localDateStr(d);
                    const isToday = dateStr === today;
                    const hasMyDuty = (myShiftsByDay[i] || []).length > 0;
                    return `
                    <button type="button" class="schedule-day-pill ${isSelected ? 'active' : ''} ${isToday ? 'today' : ''} ${hasMyDuty ? 'has-my-duty' : ''}" onclick="SchedulePage.selectMobileDay(${i})" aria-label="${DAY_LABELS[i]} ${d.getDate()}/${d.getMonth()+1}">
                        <span class="sched-pill-name">${DAYS[i]}</span>
                        <span class="sched-pill-date">${d.getDate()}/${d.getMonth()+1}</span>
                        ${hasMyDuty ? '<span class="sched-my-dot" aria-hidden="true"></span>' : ''}
                    </button>`;
                }).join('')}
            </div>
        </div>

        <!-- MOBILE DAY CARD VIEW -->
        <div id="schedule-mobile-day-view" class="schedule-mobile-day-view ${this._mobileViewMode === 'day' ? 'active' : ''}">
            ${renderDayCardBodyHtml()}
        </div>

        <div class="schedule-table-wrap ${this._mobileViewMode === 'day' ? 'mobile-hidden' : ''}">
            <table class="schedule-table">
                <thead>
                    <tr>
                        <th class="schedule-pos-header">Vị trí</th>
                        ${dates.map((d, i) => {
            const dateStr = SchedulePage._localDateStr(d);
            const isToday = dateStr === today;
            const dayNum = d.getDate();
            return `<th class="schedule-day-header ${isToday ? 'today' : ''} ${i >= 5 ? 'weekend' : ''}">
                                <span class="schedule-day-name">${DAY_LABELS[i]}</span>
                                <span class="schedule-day-date">${dayNum}/${d.getMonth() + 1}</span>
                            </th>`;
        }).join('')}
                    </tr>
                </thead>
                <tbody>
                    ${SCHEDULE_DISPLAY_GROUPS.map(grp => {
                        const groupHeader = `<tr class="schedule-group-header" data-display-group="${grp.key}"><td colspan="8">${grp.label}</td></tr>`;
                        const groupRows = grp.posKeys.map(pk => {
                            const pos = SCHEDULE_POSITIONS.find(p => p.key === pk);
                            return pos ? this.renderPositionRow(pos, dates, schedule, isAdmin, weekKey, activeConflicts, dirtyPositions, notesState.noteItems, todayIdx, dirtyCellSet) : '';
                        }).join('');
                        return groupHeader + groupRows;
                    }).join('')}
                </tbody>
            </table>
        </div>

        ${this._isLegacyFreeNotesWeek(weekKey) ? this._renderNotesFullSection(weekKey, notesState, activeConflicts, isAdmin) : ''}

        ${this.renderRobotSection(schedule, dates, isAdmin)}
        </div>
        `;
    },

    _renderConflictBannerInnerHtml(conflicts, isAdmin = false) {
        const hardCount = conflicts.filter(c => c.isHardBlock).length;
        const absCount = conflicts.filter(c => c.kind === 'absent_note_violation').length;
        const bvCount = conflicts.filter(c => c.kind === 'truc_bv_mo').length;
        const surgCount = conflicts.filter(c => c.kind === 'truc_khoa_surgery_conflict').length;
        const itemsHtml = conflicts.map(c => {
            const tagHtml = c.isHardBlock
                ? '<strong style="color:#b91c1c">[CẤM LƯU 🛑]</strong>'
                : (c.kind === 'absent_note_violation'
                    ? '<strong style="color:#c2410c">[VẮNG MẶT ⚠]</strong>'
                    : (c.kind === 'truc_khoa_surgery_conflict'
                        ? '<span style="color:#3730a3">[TRÙNG CA MỔ *]</span>'
                        : '<span style="color:#b45309">[CẢNH BÁO *]</span>'));
            const clearBtns = isAdmin
                ? (c.duties || []).map(dt => `
                    <button type="button" class="sched-conflict-clear-btn" data-clear-pos="${dt.posKey}" data-clear-cell="${dt.cellKey}" onclick="SchedulePage.quickClearConflictCell('${dt.posKey}', '${dt.cellKey}')" title="Gỡ ${this._escapeNoteHtml(c.staffName)} khỏi ${this._escapeNoteHtml(dt.shortLabel)}">✕ Gỡ ${this._escapeNoteHtml(dt.shortLabel)}</button>
                `).join('')
                : '';
            return `
                <li class="sched-conflict-item ${c.isHardBlock ? 'is-hard' : 'is-soft'}">
                    <div class="sched-conflict-item-main">
                        <strong>${c.dayName}:</strong> <span style="font-weight:700">${this._escapeNoteHtml(c.staffName)}</span> — <em>${this._escapeNoteHtml(c.details)}</em> ${tagHtml}
                    </div>
                    ${clearBtns ? `<div class="sched-conflict-item-actions">${clearBtns}</div>` : ''}
                </li>
            `;
        }).join('');

        let subMsg = '';
        if (hardCount > 0) {
            subMsg = `🛑 Có ${hardCount} vi phạm quy chế CẤM LƯU (Trực Khoa ↔ Mổ / Trùng 2 PK cùng buổi / Trùng 2 ô cùng vị trí). Vui lòng điều chỉnh hoặc bấm Gỡ trước khi lưu!`;
        } else if (absCount > 0 && bvCount > 0) {
            subMsg = `⚠️ Có ${absCount} trường hợp trùng lịch vắng theo Ghi chú và ${bvCount} trường hợp Trực BV trùng Mổ (*). Hệ thống sẽ hỏi xác nhận trước khi lưu.`;
        } else if (absCount > 0) {
            subMsg = `⚠️ Phát hiện nhân sự đang vắng theo Ghi chú nhưng còn tên ở vị trí lịch. Có thể bấm "✕ Gỡ" ngay tại đây hoặc xác nhận giữ nguyên khi Lưu.`;
        } else if (surgCount > 0) {
            subMsg = `⚠️ Có ${surgCount} trường hợp Trực Khoa trùng ca mổ trong giờ / phụ mổ trên Lịch mổ tuần (ca Yêu cầu đã gắn >16g không bị cảnh báo).`;
        } else {
            subMsg = '⚠️ Trực BV trùng với Lịch mổ: Đã đánh dấu (*) cảnh báo nhưng vẫn cho phép lưu lịch.';
        }

        return `
            <div class="schedule-alert-icon">${hardCount > 0 ? '🛑' : '⚠️'}</div>
            <div class="schedule-alert-content">
                <div class="schedule-alert-title">CẢNH BÁO VI PHẠM & XUNG ĐỘT LỊCH (${conflicts.length} TRƯỜNG HỢP):</div>
                <ul class="schedule-alert-list">${itemsHtml}</ul>
                <div class="schedule-alert-sub">${subMsg}</div>
            </div>
        `;
    },

    _renderConflictBannerHtml(conflicts, isAdmin = false) {
        if (!Array.isArray(conflicts) || conflicts.length === 0) return '';
        return `<div class="schedule-conflict-banner">${this._renderConflictBannerInnerHtml(conflicts, isAdmin)}</div>`;
    },

    toggleNotesStrip() {
        this._notesStripCollapsed = !this._notesStripCollapsed;
        App.renderCurrentPage();
    },

    _countViolationsForNote(noteItem, activeConflicts) {
        if (!noteItem || !Array.isArray(activeConflicts) || !activeConflicts.length) return 0;
        let count = 0;
        activeConflicts.forEach(c => {
            if (c.kind !== 'absent_note_violation') return;
            if (Array.isArray(c.noteIds) && c.noteIds.includes(noteItem.id)) {
                count++;
                return;
            }
            if (Array.isArray(noteItem.staffIds) && noteItem.staffIds.map(Number).includes(Number(c.staffId))
                && Array.isArray(noteItem.days) && noteItem.days.includes(c.day)) {
                count++;
            }
        });
        return count;
    },

    _renderNotesQuickStrip(weekKey, notesState, activeConflicts, isAdmin) {
        const items = notesState?.noteItems || [];
        const freeText = String(notesState?.freeNotes || '').trim();
        const absItems = items.filter(it => it && it.isAbsence !== false);
        const totalViols = activeConflicts.filter(c => c.kind === 'absent_note_violation').length;
        const collapsed = !!this._notesStripCollapsed;
        const isLegacyWeek = this._isLegacyFreeNotesWeek(weekKey);

        return `
        <div class="sched-notes-strip card" id="sched-notes-strip">
            <div class="sched-notes-strip-hdr">
                <div class="sched-notes-strip-title-wrap">
                    <span class="sched-notes-strip-title">📝 Ghi chú & Nhân sự vắng (${items.length})</span>
                    ${absItems.length > 0 ? `<span class="sched-notes-strip-badge">${absItems.length} thẻ vắng</span>` : ''}
                    ${totalViols > 0 ? `<span class="sched-notes-strip-badge is-warn">⚠ ${totalViols} xung đột</span>` : ''}
                </div>
                <div class="sched-notes-strip-actions">
                    ${!isLegacyWeek && (items.length > 0 || freeText) ? `<button type="button" class="btn btn-secondary btn-sm sched-copy-notes-btn" id="sched-copy-notes-btn" onclick="SchedulePage.copyCompiledNotes()" title="Chép văn bản ghi chú" aria-label="Chép văn bản ghi chú">${this._ico('copy', 14)} Chép</button>` : ''}
                    ${isAdmin ? `<button type="button" id="sched-add-note-top-btn" class="btn btn-primary btn-sm sched-add-note-btn" onclick="SchedulePage.openNoteItemModal()">+ Thêm ghi chú</button>` : ''}
                    <button type="button" class="btn btn-secondary btn-sm sched-strip-toggle-btn" onclick="SchedulePage.toggleNotesStrip()" aria-expanded="${!collapsed}">${collapsed ? '▾ Mở' : '▴ Thu gọn'}</button>
                </div>
            </div>
            ${!collapsed ? `
            <div class="sched-notes-strip-body">
                ${items.length > 0 ? `
                <div class="sched-notes-strip-chips">
                    ${items.map(it => {
                        const meta = this._getNoteTypeMeta(it.type);
                        const who = this._formatStaffListForNote(it.staffIds);
                        const when = this._formatNoteTimeRange(it.days, it.session || 'all', true);
                        const vCount = this._countViolationsForNote(it, activeConflicts);
                        const detailText = String(it.detail || '').trim();
                        const clickAttr = isAdmin
                            ? `onclick="SchedulePage.openNoteItemModal('${this._escapeNoteHtml(it.id)}')"`
                            : (isLegacyWeek ? `onclick="document.getElementById('schedule-notes-section')?.scrollIntoView({behavior:'smooth'})"` : '');
                        const readonlyClass = !isAdmin && !isLegacyWeek ? ' is-readonly' : '';
                        return `<button type="button" class="sched-note-chip is-${meta.key}${vCount > 0 ? ' has-violation' : ''}${readonlyClass}" data-note-id="${this._escapeNoteHtml(it.id)}" ${clickAttr} title="${this._escapeNoteHtml(who + ' — ' + meta.label + ' (' + when + ')' + (detailText ? ': ' + detailText : ''))}">
                            <span class="sched-note-chip-icon">${this._ico(meta.svgIcon || 'file-text', 13)}</span>
                            <span class="sched-note-chip-text"><strong>${this._escapeNoteHtml(who)}</strong> · ${meta.shortLabel}${when ? ` (${when})` : ''}${detailText ? `<span class="sched-note-chip-detail">: ${this._escapeNoteHtml(detailText)}</span>` : ''}</span>
                            ${vCount > 0 ? `<span class="sched-chip-viol-badge">${this._ico('alert-triangle', 12)} ${vCount}</span>` : ''}
                        </button>`;
                    }).join('')}
                </div>` : ''}
                ${freeText && items.length === 0 ? `<p class="sched-notes-strip-preview">${this._escapeNoteHtml(freeText.split('\n')[0])}${freeText.includes('\n') ? ' …' : ''}</p>` : ''}
                ${items.length === 0 && !freeText ? `<p class="sched-notes-strip-empty">Chưa có ghi chú hay lịch vắng nào trong tuần này.${isAdmin ? ' Bấm <strong>+ Thêm ghi chú</strong> để đánh dấu nghỉ phép, công tác hoặc dạy học nhanh.' : ''}</p>` : ''}
            </div>` : ''}
        </div>`;
    },

    _renderNotesFullSection(weekKey, notesState, activeConflicts, isAdmin) {
        const items = notesState?.noteItems || [];
        const freeNotes = notesState?.freeNotes || '';
        return `
        <div class="schedule-notes card schedule-notes--mt" id="schedule-notes-section">
            <div class="sched-notes-header">
                <h3 class="schedule-notes-heading">${this._ico('file-text', 16)} Ghi chú &amp; Lịch vắng tuần này</h3>
                <div class="sched-notes-actions">
                    <button type="button" class="btn btn-secondary btn-sm" id="sched-copy-notes-btn" onclick="SchedulePage.copyCompiledNotes()">${this._ico('copy', 14)} Chép văn bản</button>
                    ${isAdmin ? `<button type="button" class="btn btn-primary btn-sm" id="sched-add-note-btn" onclick="SchedulePage.openNoteItemModal()">+ Thêm thẻ ghi chú</button>` : ''}
                </div>
            </div>
            ${items.length > 0 ? `
            <div class="sched-notes-list">
                ${items.map(it => {
                    const meta = this._getNoteTypeMeta(it.type);
                    const who = this._formatStaffListForNote(it.staffIds);
                    const when = this._formatNoteTimeRange(it.days, it.session || 'all', false);
                    const vCount = this._countViolationsForNote(it, activeConflicts);
                    return `
                    <div class="sched-note-card is-${meta.key}${vCount > 0 ? ' has-violation' : ''}" data-note-id="${this._escapeNoteHtml(it.id)}">
                        <div class="sched-note-card-main">
                            <div class="sched-note-card-top">
                                <span class="sched-note-type-pill is-${meta.key}">${meta.icon} ${meta.label}</span>
                                <span class="sched-note-card-when">${this._escapeNoteHtml(when || 'Chưa chọn ngày')}</span>
                                ${it.isAbsence === false ? '<span class="sched-note-info-pill">Không báo vắng</span>' : ''}
                                ${vCount > 0 ? `<span class="sched-chip-viol-badge">⚠ Còn ${vCount} vị trí trùng lịch</span>` : ''}
                            </div>
                            <div class="sched-note-card-who">${this._escapeNoteHtml(who)}</div>
                            ${it.detail ? `<div class="sched-note-card-detail">${this._escapeNoteHtml(it.detail)}</div>` : ''}
                        </div>
                        ${isAdmin ? `
                        <div class="sched-note-card-actions">
                            <button type="button" class="btn btn-secondary btn-sm" onclick="SchedulePage.openNoteItemModal('${this._escapeNoteHtml(it.id)}')" aria-label="Sửa ghi chú">${this._ico('edit', 14)} Sửa</button>
                            <button type="button" class="btn btn-danger btn-sm" onclick="SchedulePage.deleteNoteItem('${this._escapeNoteHtml(it.id)}')" aria-label="Xoá ghi chú">${this._ico('trash', 14)} Xoá</button>
                        </div>` : ''}
                    </div>`;
                }).join('')}
            </div>` : ''}
            <div class="sched-free-notes-wrap">
                <label class="sched-free-notes-label" for="schedule-notes">Ghi chú bổ sung (tự do)</label>
                ${isAdmin
                    ? `<textarea class="form-textarea schedule-notes-textarea" id="schedule-notes" aria-label="Ghi chú lịch phân công tuần" placeholder="Nhập thêm lưu ý chung tuần này (tùy chọn)..." oninput="SchedulePage.onFreeNotesInput(this.value)">${this._escapeNoteHtml(freeNotes)}</textarea>`
                    : `<p class="schedule-notes-readonly">${freeNotes ? this._escapeNoteHtml(freeNotes).replace(/\n/g, '<br>') : (items.length ? '—' : 'Không có ghi chú')}</p>`
                }
            </div>
        </div>`;
    },

    onFreeNotesInput(value) {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.canEditSchedule(weekKey)) return;
        const schedule = this.getScheduleData(weekKey);
        const cur = this._getEffectiveNotesState(weekKey, schedule);
        cur.freeNotes = String(value || '');
        this._setDirtyNotesState(weekKey, cur);
    },

    async copyCompiledNotes() {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        const schedule = this.getScheduleData(weekKey);
        const cur = this._getEffectiveNotesState(weekKey, schedule);
        const notesEl = document.getElementById('schedule-notes');
        if (notesEl) cur.freeNotes = notesEl.value || '';
        const text = this._compileScheduleNotes(cur.noteItems, cur.freeNotes);
        if (!text) {
            Toast.info('Tuần này chưa có nội dung ghi chú để sao chép.');
            return;
        }
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.left = '-9999px';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            const copyBtn = (document.activeElement && document.activeElement.tagName === 'BUTTON') ? document.activeElement : null;
            if (copyBtn && typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.flashCopied === 'function') {
                MotionPrimitives.flashCopied(copyBtn);
            }
            Toast.success('Đã chép nội dung ghi chú tuần!');
        } catch (_) {
            Toast.info('Không thể truy cập clipboard — bạn có thể chọn và sao chép trực tiếp.');
        }
    },

    _getOrderedNoteStaffList() {
        const all = Store.getAll('staff') || [];
        const score = (s) => {
            const r = String(s?.role || '').toLowerCase();
            if (r.includes('trưởng khoa') || r.includes('phó trưởng khoa')) return 1;
            if (r.includes('nội trú')) return 3;
            if (r.includes('bác sĩ')) return 2;
            if (r.includes('điều dưỡng')) return 4;
            return 5;
        };
        return [...all].sort((a, b) => score(a) - score(b) || (Number(a.id) - Number(b.id)));
    },

    openNoteItemModal(editId = null) {
        if (typeof ScheduleTutorial !== 'undefined') ScheduleTutorial.close({ silent: true });
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.canEditSchedule(weekKey)) {
            Toast.warning('🔒 Lịch tuần này đã khóa hoặc bạn không có quyền chỉnh sửa.');
            return;
        }
        const schedule = this.getScheduleData(weekKey);
        const notesState = this._getEffectiveNotesState(weekKey, schedule);
        const existing = editId ? (notesState.noteItems || []).find(it => it.id === editId) : null;

        this._noteModalDraft = existing
            ? {
                editId: existing.id,
                type: existing.type || 'leave',
                staffIds: [...(existing.staffIds || []).map(Number)],
                days: this._normalizeNoteDays(existing.days),
                session: existing.session || 'all',
                detail: existing.detail || '',
                isAbsence: existing.isAbsence !== false,
            }
            : {
                editId: null,
                type: 'leave',
                staffIds: [],
                days: [],
                session: 'all',
                detail: '',
                isAbsence: true,
            };

        Modal.open(existing ? '✏️ Sửa thẻ ghi chú' : '📝 Thêm thẻ ghi chú & lịch vắng', this._renderNoteModalBody(dates));
    },

    _renderNoteModalBody(dates) {
        const d = this._noteModalDraft || { type: 'leave', staffIds: [], days: [], session: 'all', detail: '', isAbsence: true };
        const staffList = this._getOrderedNoteStaffList();
        const selectedSet = new Set((d.staffIds || []).map(Number));
        const daysSet = new Set(d.days || []);

        return `
        <div class="sched-nm-body" id="sched-note-modal-body">
            <div class="sched-nm-group">
                <label class="sched-nm-label">1. Loại ghi chú</label>
                <div class="sched-nm-type-grid">
                    ${SCHEDULE_NOTE_TYPES.map(t => `
                        <button type="button" class="sched-nm-pill ${d.type === t.key ? 'is-active' : ''}" data-note-type="${t.key}" onclick="SchedulePage._selectNoteModalType('${t.key}')">
                            <span>${this._ico(t.svgIcon || 'file-text', 14)}</span> <span>${t.label}</span>
                        </button>
                    `).join('')}
                </div>
            </div>

            <div class="sched-nm-group">
                <div class="sched-nm-label-row">
                    <label class="sched-nm-label" for="sched-nm-staff-search">2. Nhân sự (<span id="sched-nm-staff-count">${selectedSet.size}</span> đã chọn)</label>
                    <button type="button" class="btn btn-secondary btn-sm" onclick="SchedulePage._clearNoteModalStaff()">✕ Bỏ chọn</button>
                </div>
                <input type="search" id="sched-nm-staff-search" class="form-input sched-nm-search" placeholder="🔍 Tìm nhanh tên bác sĩ / điều dưỡng..." oninput="SchedulePage._filterNoteModalStaff(this.value)">
                <div class="sched-nm-staff-grid" id="sched-nm-staff-grid">
                    ${staffList.map(s => {
                        const sid = Number(s.id);
                        const active = selectedSet.has(sid);
                        const lbl = `${s.title ? s.title + ' ' : ''}${s.name}`;
                        return `<button type="button" class="sched-nm-staff-chip ${active ? 'is-selected' : ''}" data-staff-id="${sid}" data-staff-name="${this._escapeNoteHtml(lbl)}" onclick="SchedulePage._toggleNoteModalStaff(${sid}, this)" aria-pressed="${active ? 'true' : 'false'}">${this._escapeNoteHtml(this.getShortName(sid) || s.name)}<span class="sched-nm-full-hint"> · ${this._escapeNoteHtml(s.name)}</span></button>`;
                    }).join('')}
                </div>
            </div>

            <div class="sched-nm-group">
                <div class="sched-nm-label-row">
                    <label class="sched-nm-label">3. Ngày áp dụng</label>
                    <div class="sched-nm-presets">
                        <button type="button" class="btn btn-secondary btn-sm" id="sched-nm-preset-t2t6" onclick="SchedulePage._setNoteModalDayPreset('t2t6')">T2–T6</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="sched-nm-preset-all" onclick="SchedulePage._setNoteModalDayPreset('all')">Cả tuần</button>
                        <button type="button" class="btn btn-secondary btn-sm" onclick="SchedulePage._setNoteModalDayPreset('none')">Xoá</button>
                    </div>
                </div>
                <div class="sched-nm-days-row">
                    ${DAYS.map((dk, idx) => {
                        const dt = dates?.[idx];
                        const dateTxt = dt ? `${dt.getDate()}/${dt.getMonth() + 1}` : '';
                        const active = daysSet.has(dk);
                        return `<button type="button" class="sched-nm-day-btn ${active ? 'is-selected' : ''}" data-note-day="${dk}" onclick="SchedulePage._toggleNoteModalDay('${dk}', this)" aria-pressed="${active ? 'true' : 'false'}">
                            <strong>${dk}</strong>${dateTxt ? `<span>${dateTxt}</span>` : ''}
                        </button>`;
                    }).join('')}
                </div>
            </div>

            <div class="sched-nm-group">
                <label class="sched-nm-label">4. Buổi áp dụng</label>
                <div class="sched-nm-session-row">
                    ${[
                        { key: 'all', label: 'Cả ngày' },
                        { key: 'sang', label: 'Chỉ Sáng' },
                        { key: 'chieu', label: 'Chỉ Chiều' },
                    ].map(opt => `
                        <button type="button" class="sched-nm-sess-btn ${d.session === opt.key ? 'is-active' : ''}" data-note-session="${opt.key}" onclick="SchedulePage._selectNoteModalSession('${opt.key}')">${opt.label}</button>
                    `).join('')}
                </div>
            </div>

            <div class="sched-nm-group">
                <label class="sched-nm-label" for="sched-nm-detail">5. Chi tiết ngắn (tuỳ chọn)</label>
                <input type="text" id="sched-nm-detail" class="form-input" value="${this._escapeNoteHtml(d.detail || '')}" placeholder="VD: Hội nghị Cần Thơ, gác thi ĐHYD, trực thay BS Tuấn..." oninput="if(SchedulePage._noteModalDraft)SchedulePage._noteModalDraft.detail=this.value">
            </div>

            <label class="sched-nm-checkbox-row">
                <input type="checkbox" id="sched-nm-absence" ${d.isAbsence !== false ? 'checked' : ''} onchange="if(SchedulePage._noteModalDraft)SchedulePage._noteModalDraft.isAbsence=this.checked">
                <span>⚠️ Cảnh báo nếu nhân sự này vẫn còn tên trong bảng lịch cùng ngày & buổi</span>
            </label>

            <div class="modal-footer sched-nm-footer">
                ${d.editId ? `<button type="button" class="btn btn-danger btn-sm" id="sched-nm-delete-btn" onclick="SchedulePage.deleteNoteItemFromModal('${this._escapeNoteHtml(d.editId)}')">${this._ico('trash', 14)} Xoá thẻ</button>` : '<span></span>'}
                <div class="sched-nm-footer-right">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="button" class="btn btn-primary" id="sched-nm-save-btn" onclick="SchedulePage.saveNoteItemModal()">${this._ico('save', 14)} Lưu thẻ</button>
                </div>
            </div>
        </div>`;
    },

    _selectNoteModalType(typeKey) {
        if (!this._noteModalDraft) return;
        const meta = this._getNoteTypeMeta(typeKey);
        this._noteModalDraft.type = meta.key;
        this._noteModalDraft.isAbsence = meta.defaultAbsence;
        document.querySelectorAll('.sched-nm-pill[data-note-type]').forEach(btn => {
            btn.classList.toggle('is-active', btn.dataset.noteType === meta.key);
        });
        const cb = document.getElementById('sched-nm-absence');
        if (cb) cb.checked = !!meta.defaultAbsence;
    },

    _toggleNoteModalStaff(staffId, btnEl) {
        if (!this._noteModalDraft) return;
        const sid = Number(staffId);
        const idx = this._noteModalDraft.staffIds.indexOf(sid);
        if (idx >= 0) this._noteModalDraft.staffIds.splice(idx, 1);
        else this._noteModalDraft.staffIds.push(sid);
        const isSel = idx < 0;
        if (btnEl) {
            btnEl.classList.toggle('is-selected', isSel);
            btnEl.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        }
        const cntEl = document.getElementById('sched-nm-staff-count');
        if (cntEl) cntEl.textContent = String(this._noteModalDraft.staffIds.length);
    },

    _clearNoteModalStaff() {
        if (!this._noteModalDraft) return;
        this._noteModalDraft.staffIds = [];
        document.querySelectorAll('.sched-nm-staff-chip').forEach(btn => {
            btn.classList.remove('is-selected');
            btn.setAttribute('aria-pressed', 'false');
        });
        const cntEl = document.getElementById('sched-nm-staff-count');
        if (cntEl) cntEl.textContent = '0';
    },

    _filterNoteModalStaff(query) {
        const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
        const q = norm(query);
        document.querySelectorAll('.sched-nm-staff-chip').forEach(btn => {
            const hay = norm((btn.dataset.staffName || '') + ' ' + (btn.textContent || ''));
            const show = !q || hay.includes(q) || btn.classList.contains('is-selected');
            btn.style.display = show ? '' : 'none';
        });
    },

    _toggleNoteModalDay(dayKey, btnEl) {
        if (!this._noteModalDraft) return;
        const set = new Set(this._noteModalDraft.days || []);
        if (set.has(dayKey)) set.delete(dayKey);
        else set.add(dayKey);
        this._noteModalDraft.days = this._normalizeNoteDays([...set]);
        if (btnEl) {
            const isSel = set.has(dayKey);
            btnEl.classList.toggle('is-selected', isSel);
            btnEl.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        }
    },

    _setNoteModalDayPreset(preset) {
        if (!this._noteModalDraft) return;
        if (preset === 't2t6') this._noteModalDraft.days = ['T2', 'T3', 'T4', 'T5', 'T6'];
        else if (preset === 'all') this._noteModalDraft.days = [...DAYS];
        else this._noteModalDraft.days = [];
        const set = new Set(this._noteModalDraft.days);
        document.querySelectorAll('.sched-nm-day-btn[data-note-day]').forEach(btn => {
            const active = set.has(btn.dataset.noteDay);
            btn.classList.toggle('is-selected', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    },

    _selectNoteModalSession(sessKey) {
        if (!this._noteModalDraft) return;
        this._noteModalDraft.session = ['all', 'sang', 'chieu'].includes(sessKey) ? sessKey : 'all';
        document.querySelectorAll('.sched-nm-sess-btn[data-note-session]').forEach(btn => {
            btn.classList.toggle('is-active', btn.dataset.noteSession === this._noteModalDraft.session);
        });
    },

    _collectPositionsForWeek(weekKey, schedule) {
        const positions = {};
        const selects = document.querySelectorAll('.schedule-select');
        if (selects.length > 0) {
            selects.forEach(sel => {
                const p = sel.dataset.pos;
                const c = sel.dataset.cell;
                if (!positions[p]) positions[p] = {};
                if (sel.value) positions[p][c] = parseInt(sel.value, 10);
            });
            return positions;
        }
        if (this._lastKnownPositionsByWeek?.[weekKey]) {
            return JSON.parse(JSON.stringify(this._lastKnownPositionsByWeek[weekKey]));
        }
        return schedule?.positions ? JSON.parse(JSON.stringify(schedule.positions)) : {};
    },

    saveNoteItemModal() {
        const draft = this._noteModalDraft;
        if (!draft) return;
        if (!draft.staffIds || draft.staffIds.length === 0) {
            Toast.warning('Vui lòng chọn ít nhất 1 nhân sự.');
            return;
        }
        if (!draft.days || draft.days.length === 0) {
            Toast.warning('Vui lòng chọn ít nhất 1 ngày trong tuần.');
            return;
        }
        const detailInp = document.getElementById('sched-nm-detail');
        const absCb = document.getElementById('sched-nm-absence');
        if (detailInp) draft.detail = detailInp.value.trim();
        if (absCb) draft.isAbsence = !!absCb.checked;

        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        const schedule = this.getScheduleData(weekKey);
        const currentNotesEl = document.getElementById('schedule-notes');

        this.pushUndoState();

        const curState = this._getEffectiveNotesState(weekKey, schedule);
        if (currentNotesEl) curState.freeNotes = currentNotesEl.value || '';

        const item = {
            id: draft.editId || `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            staffIds: [...new Set(draft.staffIds.map(Number))],
            type: draft.type || 'leave',
            days: this._normalizeNoteDays(draft.days),
            session: draft.session || 'all',
            detail: String(draft.detail || '').trim(),
            isAbsence: !!draft.isAbsence,
        };

        const idx = curState.noteItems.findIndex(x => x && x.id === item.id);
        if (idx >= 0) curState.noteItems[idx] = item;
        else curState.noteItems.push(item);

        // Preserve any uncommitted grid selections across re-render
        const livePositions = this._collectPositionsForWeek(weekKey, schedule);
        if (!this._lastKnownPositionsByWeek) this._lastKnownPositionsByWeek = {};
        this._lastKnownPositionsByWeek[weekKey] = livePositions;

        this._setDirtyNotesState(weekKey, curState);
        this._noteModalDraft = null;
        Modal.close();
        App.renderCurrentPage();

        const conflicts = this.checkScheduleConflicts(livePositions, curState.noteItems, weekKey);
        const absViol = conflicts.filter(c => c.kind === 'absent_note_violation');
        if (absViol.length > 0) {
            Toast.warning(`⚠️ Phát hiện ${absViol.length} vị trí trong bảng đang trùng với lịch vắng — bấm "✕ Gỡ" trên cảnh báo để xóa nhanh!`);
        } else {
            Toast.success('Đã cập nhật thẻ ghi chú (bấm "Lưu lịch" để ghi lên máy chủ).');
        }
    },

    deleteNoteItem(noteId) {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.canEditSchedule(weekKey)) return;
        const schedule = this.getScheduleData(weekKey);
        const currentNotesEl = document.getElementById('schedule-notes');

        this.pushUndoState();
        const curState = this._getEffectiveNotesState(weekKey, schedule);
        if (currentNotesEl) curState.freeNotes = currentNotesEl.value || '';
        curState.noteItems = (curState.noteItems || []).filter(it => it && it.id !== noteId);

        const livePositions = this._collectPositionsForWeek(weekKey, schedule);
        if (!this._lastKnownPositionsByWeek) this._lastKnownPositionsByWeek = {};
        this._lastKnownPositionsByWeek[weekKey] = livePositions;

        this._setDirtyNotesState(weekKey, curState);
        App.renderCurrentPage();
        Toast.info('Đã xoá thẻ ghi chú.');
    },

    deleteNoteItemFromModal(noteId) {
        this._noteModalDraft = null;
        Modal.close();
        this.deleteNoteItem(noteId);
    },

    quickClearConflictCell(posKey, cellKey) {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.canEditSchedule(weekKey)) return;
        const sel = document.querySelector(`.schedule-select[data-pos="${posKey}"][data-cell="${cellKey}"]`);
        if (!sel || !sel.value) return;
        sel.value = '';
        this.onCellChange(sel);
        if (window.innerWidth <= 768 && this._mobileViewMode === 'day') {
            App.renderCurrentPage();
        }
        Toast.info('Đã gỡ nhân sự khỏi ô vị trí vi phạm.');
    },

    renderPositionRow(pos, dates, schedule, isAdmin, weekKey, activeConflicts = [], dirtyPositions = null, noteItems = [], todayIdx = -1, dirtyCellSet = null) {
        const staffOptions = this.getStaffOptions(pos.staffFilter);
        const data = schedule?.positions?.[pos.key] || {};
        const dirtyData = dirtyPositions?.[pos.key] || null;
        const getCellVal = (cellKey) => dirtyPositions
            ? ((dirtyData && cellKey in dirtyData) ? dirtyData[cellKey] : '')
            : ((data && cellKey in data) ? data[cellKey] : (this._shouldFallbackToDefaultPos(schedule, pos.key) ? this.getDefaultCellVal(pos.key, cellKey, weekKey) : ''));

        // Determine visible slots for Mổ (editor) and readonly users (FEAT-375)
        let visibleMoSlots = pos.slots;
        let slotsToRender = [];
        if (isAdmin && pos.key === 'mo') {
            let maxFilled = -1;
            for (let s = 0; s < pos.slots; s++) {
                if (DAYS.some(d => Boolean(getCellVal(`${d}_${s}`)))) maxFilled = s;
            }
            const extra = (this._moExtraSlotsByWeek && this._moExtraSlotsByWeek[weekKey]) || 0;
            visibleMoSlots = Math.min(pos.slots, Math.max(2, maxFilled + 2, extra));
            for (let s = 0; s < pos.slots; s++) slotsToRender.push(s);
        } else if (!isAdmin) {
            for (let s = 0; s < pos.slots; s++) {
                if (DAYS.some(d => Boolean(getCellVal(`${d}_${s}`)))) slotsToRender.push(s);
            }
            if (slotsToRender.length === 0) slotsToRender = [0];
        } else {
            for (let s = 0; s < pos.slots; s++) slotsToRender.push(s);
        }

        const labelRowSpan = (isAdmin && pos.key === 'mo') ? visibleMoSlots : slotsToRender.length;

        let rows = '';
        slotsToRender.forEach((slot, renderIdx) => {
            const isCollapsedRow = (isAdmin && pos.key === 'mo' && slot >= visibleMoSlots);
            rows += `<tr class="${renderIdx === 0 ? 'schedule-pos-first' : 'schedule-pos-sub'}${isCollapsedRow ? ' schedule-row-collapsed' : ''}" data-group="${pos.key}" data-slot="${slot}">`;

            // Position label (only on first rendered slot, rowspan)
            if (renderIdx === 0) {
                const moAddBtnHtml = (isAdmin && pos.key === 'mo')
                    ? `<button type="button" id="sched-mo-add-row-btn" class="sched-mo-add-btn" onclick="SchedulePage.expandMoSlotRow()" ${visibleMoSlots >= pos.slots ? 'hidden' : ''}>+ Thêm hàng (${visibleMoSlots}/${pos.slots})</button>`
                    : '';
                rows += `<td class="schedule-pos-label schedule-pos-label--colored" data-pos-label="${pos.key}" rowspan="${labelRowSpan}" style="border-left:3px solid ${pos.color}">
                    <span class="schedule-pos-name">${pos.label}</span>
                    ${pos.slotLabels ? '' : (pos.slots > 1 ? `<span class="schedule-pos-slots">${pos.slots} vị trí</span>` : '')}
                    ${moAddBtnHtml}
                </td>`;
            }

            // Each day
            const isLeadSlot = slot === 0 && (pos.key === 'trucKhoa' || pos.key === 'mo');
            dates.forEach((d, dayIdx) => {
                const dayKey = DAYS[dayIdx];
                const cellKey = `${dayKey}_${slot}`;
                const val = getCellVal(cellKey);
                const slotLabel = pos.slotLabels ? pos.slotLabels[slot] : '';
                const leadClass = isLeadSlot ? ' schedule-lead-slot' : '';
                const todayClass = dayIdx === todayIdx ? ' is-today' : '';
                const dirtyClass = (dirtyCellSet && dirtyCellSet.has(`${pos.key}::${cellKey}`)) ? ' is-dirty-cell' : '';

                const cellConfs = activeConflicts.filter(c => c.duties.some(dt => dt.posKey === pos.key && dt.cellKey === cellKey));
                const cellConf = cellConfs.sort((a, b) => (b.isHardBlock ? 1 : 0) - (a.isHardBlock ? 1 : 0))[0] || null;
                const isHardCell = cellConf?.isHardBlock;
                const isSoftCell = cellConf && !cellConf.isHardBlock;
                const conflictCls = isHardCell ? ' schedule-select--conflict-block' : (isSoftCell ? ' schedule-select--conflict' : '');
                const cellTitle = cellConf ? `${cellConf.staffName}: ${cellConf.details}` : '';

                if (isAdmin) {
                    const selectAriaLabel = `${pos.label}${slotLabel ? ' ' + slotLabel : ''} - ${DAY_LABELS[dayIdx]}`;
                    rows += `<td class="schedule-cell ${dayIdx >= 5 ? 'weekend' : ''}${leadClass}${todayClass}${dirtyClass}">
                        ${slotLabel ? `<span class="schedule-slot-label">${slotLabel}</span>` : ''}
                        <select class="schedule-select${conflictCls}" data-pos="${pos.key}" data-cell="${cellKey}" aria-label="${selectAriaLabel}"${cellTitle ? ` title="${this._escapeNoteHtml(cellTitle)}"` : ''} onchange="SchedulePage.onCellChange(this)">
                            <option value="">—</option>
                            ${staffOptions.map(s => {
                                const optText = this._formatSelectOptionLabel(s.id, dayKey, pos.key, slot, activeConflicts, noteItems, false);
                                return `<option value="${s.id}" ${val == s.id ? 'selected' : ''}>${this._escapeNoteHtml(optText)}</option>`;
                            }).join('')}
                        </select>
                    </td>`;
                } else {
                    const baseName = val ? this.getShortName(parseInt(val)) : '';
                    let name = baseName;
                    let confClass = '';
                    if (val && cellConf) {
                        confClass = isHardCell ? ' schedule-name--conflict-block' : ' schedule-name--conflict';
                        const sym = isHardCell ? ' 🛑' : (cellConf.kind === 'absent_note_violation' ? ' ⚠' : '*');
                        name = `${baseName}${sym}`;
                    }
                    rows += `<td class="schedule-cell ${dayIdx >= 5 ? 'weekend' : ''} readonly${leadClass}${todayClass}"${cellTitle ? ` title="${this._escapeNoteHtml(cellTitle)}"` : ''}>
                        ${slotLabel && baseName ? `<span class="schedule-slot-label">${slotLabel}</span>` : ''}
                        ${baseName ? `<span class="schedule-name${confClass}">${name}</span>` : '<span class="schedule-name is-empty" aria-hidden="true"></span>'}
                    </td>`;
                }
            });

            rows += '</tr>';
        });
        return rows;
    },

    _undoStacksByWeek: {},
    _lastKnownPositionsByWeek: {},

    _getUndoStack(weekKey) {
        if (!this._undoStacksByWeek) this._undoStacksByWeek = {};
        if (!this._undoStacksByWeek[weekKey]) this._undoStacksByWeek[weekKey] = [];
        return this._undoStacksByWeek[weekKey];
    },

    pushUndoState() {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        const stack = this._getUndoStack(weekKey);
        const schedule = this.getScheduleData(weekKey);
        
        let positions = {};
        if (this._lastKnownPositionsByWeek && this._lastKnownPositionsByWeek[weekKey]) {
            positions = JSON.parse(JSON.stringify(this._lastKnownPositionsByWeek[weekKey]));
        } else if (schedule?.positions) {
            positions = JSON.parse(JSON.stringify(schedule.positions));
        } else {
            const selects = document.querySelectorAll('.schedule-select');
            if (selects.length > 0) {
                selects.forEach(sel => {
                    const pos = sel.dataset.pos;
                    const cell = sel.dataset.cell;
                    if (!positions[pos]) positions[pos] = {};
                    if (sel.value) positions[pos][cell] = parseInt(sel.value);
                });
            }
        }

        const curNotes = this._getEffectiveNotesState(weekKey, schedule);
        const notesEl = document.getElementById('schedule-notes');
        const freeNotes = notesEl ? notesEl.value : curNotes.freeNotes;
        const noteItems = curNotes.noteItems || [];
        const notes = this._compileScheduleNotes(noteItems, freeNotes);
        const robotSurgery = schedule?.robotSurgery ? JSON.parse(JSON.stringify(schedule.robotSurgery)) : [];

        const lastState = stack[stack.length - 1];
        if (
            lastState
            && JSON.stringify(lastState.positions) === JSON.stringify(positions)
            && JSON.stringify(lastState.noteItems || []) === JSON.stringify(noteItems)
            && (lastState.freeNotes ?? lastState.notes ?? '') === freeNotes
        ) {
            return;
        }

        stack.push({
            weekKey,
            positions,
            notes,
            noteItems,
            freeNotes,
            robotSurgery
        });
        if (stack.length > 30) stack.shift();
        this._updateUndoButton(weekKey);
    },

    _updateUndoButton(targetWeekKey) {
        const btn = document.getElementById('undo-schedule-btn');
        if (!btn) return;
        const dates = this.getWeekDates(this.weekOffset);
        const currentWeekKey = targetWeekKey || this.getWeekKey(dates);
        const stack = this._getUndoStack(currentWeekKey);
        const count = stack.length;
        btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg> Hoàn tác ${count > 0 ? `(${count})` : ''}`;
        if (count > 0) {
            btn.removeAttribute('disabled');
            btn.style.opacity = '1';
            btn.style.cursor = 'pointer';
        } else {
            btn.setAttribute('disabled', 'true');
            btn.style.opacity = '0.5';
            btn.style.cursor = 'not-allowed';
        }
        const mobileBtn = document.getElementById('mobile-undo-schedule-btn');
        if (mobileBtn) {
            mobileBtn.innerHTML = count > 0 ? `↩️ <span>${count}</span>` : '↩️';
            if (count > 0) mobileBtn.removeAttribute('disabled');
            else mobileBtn.setAttribute('disabled', 'true');
        }
    },

    _updateMobileDirtyUI(weekKey) {
        if (!this._isDirtyByWeek) this._isDirtyByWeek = {};
        const isDirty = !!this._isDirtyByWeek[weekKey];
        const mobileSave = document.getElementById('mobile-save-schedule-btn');
        if (mobileSave) {
            mobileSave.classList.toggle('is-dirty', isDirty);
            mobileSave.innerHTML = `${this._ico('save', 14)} Lưu${isDirty ? '<span class="sched-dirty-dot" aria-hidden="true"></span>' : ''}`;
        }
    },

    openMobileToolsSheet() {
        if (typeof ScheduleTutorial !== 'undefined') ScheduleTutorial.close({ silent: true });
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        const isAdmin = this.canEditSchedule(weekKey);
        Modal.open('Tiện ích Lịch Phân Công', `
            <div class="sched-sheet-actions">
                <button type="button" id="sched-mobile-menu-tutorial-btn" class="sched-sheet-btn" onclick="Modal.close();if(typeof ScheduleTutorial!=='undefined')ScheduleTutorial.start({force:true})">
                    <span>${this._ico('help-circle', 15)} Hướng dẫn phân công tuần</span>
                    <span>6 bước</span>
                </button>
                <button type="button" class="sched-sheet-btn" onclick="Modal.close();SchedulePage.exportPDF()">
                    <span>${this._ico('file-text', 15)} Xuất ảnh Lịch phân công tuần</span>
                    <span>PNG</span>
                </button>
                <button type="button" class="sched-sheet-btn" onclick="Modal.close();SchedulePage.exportRobotImage()">
                    <span>${this._ico('bot', 15)} Xuất ảnh Lịch phụ mổ Robot</span>
                    <span>PNG</span>
                </button>
                ${isAdmin ? `
                <button type="button" class="sched-sheet-btn" onclick="Modal.close();setTimeout(()=>SchedulePage.copyFromPrevWeek(),0)">
                    <span>${this._ico('copy', 15)} Sao chép lịch từ tuần trước</span>
                    <span>Tuần trước</span>
                </button>
                <button type="button" class="sched-sheet-btn is-danger" onclick="Modal.close();setTimeout(()=>SchedulePage.clearSchedule(),0)">
                    <span>${this._ico('trash', 15)} Xoá các vị trí linh hoạt tuần này</span>
                    <span>Xoá</span>
                </button>` : ''}
            </div>
        `);
    },

    openMobileDutyPicker(posKey, dayIdx) {
        if (typeof ScheduleTutorial !== 'undefined') ScheduleTutorial.close({ silent: true });
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.canEditSchedule(weekKey)) {
            Toast.warning('🔒 Lịch tuần này đã khóa hoặc bạn không có quyền chỉnh sửa.');
            return;
        }
        const pos = SCHEDULE_POSITIONS.find(p => p.key === posKey);
        if (!pos) return;
        const safeDayIdx = Math.max(0, Math.min(6, parseInt(dayIdx, 10) || 0));
        const dayKey = DAYS[safeDayIdx];
        const selDate = dates[safeDayIdx];
        const dayLabel = DAY_LABELS[safeDayIdx];
        const staffOptions = this.getStaffOptions(pos.staffFilter);

        const currentPositions = {};
        document.querySelectorAll('.schedule-select').forEach(sel => {
            const p = sel.dataset.pos;
            const c = sel.dataset.cell;
            if (!currentPositions[p]) currentPositions[p] = {};
            if (sel.value) currentPositions[p][c] = parseInt(sel.value, 10);
        });
        const schedule = this.getScheduleData(weekKey);
        const notesState = this._getEffectiveNotesState(weekKey, schedule);
        const conflicts = this.checkScheduleConflicts(currentPositions, notesState.noteItems, weekKey);

        const slotsHtml = [];
        for (let slot = 0; slot < pos.slots; slot++) {
            const cellKey = `${dayKey}_${slot}`;
            const curVal = currentPositions[pos.key]?.[cellKey] || '';
            const slotTitle = pos.slotLabels ? pos.slotLabels[slot] : `Vị trí #${slot + 1}`;
            slotsHtml.push(`
                <div class="sched-picker-slot-row">
                    <div class="sched-picker-slot-hdr">
                        <span class="sched-picker-slot-title">${slotTitle}</span>
                        <button type="button" class="sched-picker-clear-btn" onclick="const s=document.getElementById('sched-picker-slot-${slot}');if(s){s.value='';}">✕ Trống</button>
                    </div>
                    <select id="sched-picker-slot-${slot}" class="form-select sched-picker-select" data-slot="${slot}" aria-label="${pos.label} ${slotTitle}">
                        <option value="">— Chưa phân công —</option>
                        ${staffOptions.map(s => {
                            const labelTxt = this._formatSelectOptionLabel(s.id, dayKey, pos.key, slot, conflicts, notesState.noteItems, true);
                            return `<option value="${s.id}" ${parseInt(curVal, 10) === s.id ? 'selected' : ''}>${this._escapeNoteHtml(labelTxt)}</option>`;
                        }).join('')}
                    </select>
                </div>
            `);
        }

        Modal.open(`${pos.label} — ${dayLabel} (${selDate.getDate()}/${selDate.getMonth() + 1})`, `
            <div class="sched-duty-picker">
                <input type="search" id="sched-picker-search" class="form-input sched-picker-search" placeholder="🔍 Tìm nhanh bác sĩ / điều dưỡng..." aria-label="Tìm nhân sự" oninput="SchedulePage._filterPickerOptions(this.value)">
                <div class="sched-picker-slots">
                    ${slotsHtml.join('')}
                </div>
                <div class="modal-footer sched-picker-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="button" class="btn btn-primary" id="sched-picker-apply-btn" onclick="SchedulePage.applyMobileDutyPicker('${pos.key}', ${safeDayIdx})">✓ Áp dụng</button>
                </div>
            </div>
        `);
    },

    _filterPickerOptions(query) {
        const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
        const q = norm(query);
        document.querySelectorAll('.sched-picker-select').forEach(sel => {
            Array.from(sel.options).forEach(opt => {
                if (!opt.value) {
                    opt.hidden = false;
                    return;
                }
                const match = !q || norm(opt.textContent).includes(q);
                opt.hidden = !match && !opt.selected;
            });
        });
    },

    applyMobileDutyPicker(posKey, dayIdx) {
        const pos = SCHEDULE_POSITIONS.find(p => p.key === posKey);
        if (!pos) return;
        const safeDayIdx = Math.max(0, Math.min(6, parseInt(dayIdx, 10) || 0));
        const dayKey = DAYS[safeDayIdx];
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);

        this._suppressMobileDayRefresh = true;
        let changedCount = 0;
        try {
            for (let slot = 0; slot < pos.slots; slot++) {
                const pickerSel = document.getElementById(`sched-picker-slot-${slot}`);
                const tableSel = document.querySelector(`.schedule-select[data-pos="${posKey}"][data-cell="${dayKey}_${slot}"]`);
                if (!pickerSel || !tableSel) continue;
                if (tableSel.value !== pickerSel.value) {
                    tableSel.value = pickerSel.value;
                    this.onCellChange(tableSel);
                    changedCount++;
                }
            }
        } finally {
            this._suppressMobileDayRefresh = false;
        }
        Modal.close();
        if (changedCount > 0) {
            if (!this._isDirtyByWeek) this._isDirtyByWeek = {};
            this._isDirtyByWeek[weekKey] = true;
            this._selectedMobileDayIdx = safeDayIdx;
            App.renderCurrentPage();
        }
    },

    async undo() {
        const dates = this.getWeekDates(this.weekOffset);
        const currentWeekKey = this.getWeekKey(dates);
        const stack = this._getUndoStack(currentWeekKey);

        if (!stack || stack.length === 0) {
            Toast.info('Không có thao tác nào để hoàn tác cho tuần này.');
            return;
        }

        // Peek state without popping yet (R5-F02)
        const state = stack[stack.length - 1];

        // Safety Guard: Assert state.weekKey strictly matches currentWeekKey
        if (state.weekKey !== currentWeekKey) {
            console.warn(`[SchedulePage] Undo weekKey mismatch! Expected ${currentWeekKey}, got ${state.weekKey}`);
            Toast.error('Lỗi an toàn: Trạng thái hoàn tác không khớp với tuần hiện tại.');
            this._updateUndoButton(currentWeekKey);
            return;
        }

        const saved = await this._upsertSchedule(currentWeekKey, dates, {
            positions: state.positions,
            notes: state.notes,
            noteItems: state.noteItems || [],
            freeNotes: typeof state.freeNotes === 'string' ? state.freeNotes : (state.notes || ''),
            robotSurgery: state.robotSurgery
        });

        if (!saved?.ok) {
            Toast.error('Lỗi khi hoàn tác lịch phân công.');
            this._updateUndoButton(currentWeekKey);
            return;
        }

        // ONLY pop state and update cache AFTER save succeeds! (R5-F02)
        stack.pop();

        if (!this._lastKnownPositionsByWeek) this._lastKnownPositionsByWeek = {};
        this._lastKnownPositionsByWeek[currentWeekKey] = state.positions ? JSON.parse(JSON.stringify(state.positions)) : {};
        if (this._dirtyNotesByWeek) delete this._dirtyNotesByWeek[currentWeekKey];
        if (!this._isDirtyByWeek) this._isDirtyByWeek = {};
        this._isDirtyByWeek[currentWeekKey] = false;

        App.renderCurrentPage();
        Toast.info('Đã hoàn tác thao tác vừa rồi!', 'Hoàn tác');
    },

    onCellChange(el) {
        if (typeof ScheduleTutorial !== 'undefined' && ScheduleTutorial._isOpen) {
            ScheduleTutorial.close({ silent: true });
        }
        this.pushUndoState();
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this._isDirtyByWeek) this._isDirtyByWeek = {};
        this._isDirtyByWeek[weekKey] = true;
        const pos = el.dataset.pos;
        const cell = el.dataset.cell;

        // Auto-sync between trucKhoa (slot 0) and sieuAm
        if (cell && cell.endsWith('_0')) {
            const dayCode = cell.split('_')[0];
            const targetCell = `${dayCode}_0`;
            let partnerPos = null;

            if (pos === 'trucKhoa') partnerPos = 'sieuAm';
            else if (pos === 'sieuAm') partnerPos = 'trucKhoa';

            if (partnerPos) {
                const partnerSelect = document.querySelector(`.schedule-select[data-pos="${partnerPos}"][data-cell="${targetCell}"]`);
                if (partnerSelect && partnerSelect.value !== el.value) {
                    partnerSelect.value = el.value;
                    if (el.value) partnerSelect.classList.add('has-value');
                    else partnerSelect.classList.remove('has-value');
                }
            }
        }

        if (el.value) {
            el.classList.add('has-value');
        } else {
            el.classList.remove('has-value');
        }

        const currentPositions = {};
        document.querySelectorAll('.schedule-select').forEach(sel => {
            const p = sel.dataset.pos;
            const c = sel.dataset.cell;
            if (!currentPositions[p]) currentPositions[p] = {};
            if (sel.value) currentPositions[p][c] = parseInt(sel.value);
        });
        if (!this._lastKnownPositionsByWeek) this._lastKnownPositionsByWeek = {};
        this._lastKnownPositionsByWeek[weekKey] = currentPositions;

        const schedule = this.getScheduleData(weekKey);
        const notesState = this._getEffectiveNotesState(weekKey, schedule);
        const noteItems = notesState.noteItems || [];
        const conflicts = this.checkScheduleConflicts(currentPositions, noteItems, weekKey);
        const isAdmin = this.canEditSchedule(weekKey);

        document.querySelectorAll('.schedule-select').forEach(sel => {
            const p = sel.dataset.pos;
            const c = sel.dataset.cell;
            const [dayCode, slotStr] = c.split('_');
            const cellConfs = conflicts.filter(cf => cf.duties.some(d => d.posKey === p && d.cellKey === c));
            const cellConf = cellConfs.sort((a, b) => (b.isHardBlock ? 1 : 0) - (a.isHardBlock ? 1 : 0))[0] || null;

            sel.classList.remove('schedule-select--conflict', 'schedule-select--conflict-block');
            if (cellConf) {
                sel.classList.add(cellConf.isHardBlock ? 'schedule-select--conflict-block' : 'schedule-select--conflict');
                sel.title = `${cellConf.staffName}: ${cellConf.details}`;
            } else {
                sel.removeAttribute('title');
            }

            Array.from(sel.options).forEach(opt => {
                if (!opt.value) return;
                const sid = parseInt(opt.value, 10);
                opt.textContent = this._formatSelectOptionLabel(sid, dayCode, p, slotStr, conflicts, noteItems, false);
            });
        });

        const conflictHost = document.getElementById('sched-conflict-host');
        if (conflicts.length > 0) {
            const html = this._renderConflictBannerHtml(conflicts, isAdmin);
            if (conflictHost) {
                conflictHost.innerHTML = html;
                if (this._statusStripCollapsed) {
                    this.toggleStatusStrip();
                }
            } else {
                let bannerEl = document.querySelector('.schedule-conflict-banner');
                if (bannerEl) {
                    bannerEl.innerHTML = this._renderConflictBannerInnerHtml(conflicts, isAdmin);
                    bannerEl.style.display = 'flex';
                }
            }

            const currentCell = el.dataset.cell;
            const currentPos = el.dataset.pos;
            const matchedConfs = conflicts.filter(c => c.duties.some(d => d.posKey === currentPos && d.cellKey === currentCell));
            const matchedConf = matchedConfs.sort((a, b) => (b.isHardBlock ? 1 : 0) - (a.isHardBlock ? 1 : 0))[0] || null;
            if (matchedConf && el.value) {
                if (matchedConf.isHardBlock) {
                    Toast.error(`🛑 ${matchedConf.ruleLabel || 'VI PHẠM QUY CHẾ'}: ${matchedConf.staffName} (${matchedConf.dayName}). Vui lòng sửa lại vì không thể lưu!`);
                } else if (matchedConf.kind === 'absent_note_violation') {
                    Toast.warning(`⚠️ ${matchedConf.staffName} (${matchedConf.dayName}): ${matchedConf.details}`);
                } else {
                    Toast.warning(`⚠️ TRỰC BV TRÙNG LỊCH MỔ (*): ${matchedConf.staffName} (${matchedConf.dayName}). Cảnh báo dấu (*) nhưng vẫn cho phép lưu.`);
                }
            }
        } else if (conflictHost) {
            conflictHost.innerHTML = '';
        } else {
            const bannerEl = document.querySelector('.schedule-conflict-banner');
            if (bannerEl) bannerEl.style.display = 'none';
        }

        // Auto-reveal next row when filling the last visible row of Mổ
        if (pos === 'mo' && el.value && cell) {
            const slotIdx = parseInt(cell.split('_')[1], 10);
            const curVisible = document.querySelectorAll('tr[data-group="mo"]:not(.schedule-row-collapsed)').length;
            if (Number.isFinite(slotIdx) && slotIdx >= curVisible - 1 && curVisible < 12) {
                this._applyMoVisibleCount(weekKey, slotIdx + 2);
            }
        }

        this._updateStatusStripSummary(weekKey, conflicts, noteItems);
        this._updateDirtyIndicators(weekKey);
    },

    _upsertSchedule(weekKey, dates, updates) {
        const schedules = [...Store.getAll('schedules')];
        const existing = schedules.findIndex(s => s.weekKey === weekKey);
        if (!Store._data.nextIds) Store._data.nextIds = {};
        if (!Number.isFinite(Store._data.nextIds.schedules)) {
            Store._data.nextIds.schedules = Math.max(0, ...schedules.map(s => s?.id || 0)) + 1;
        }

        if (existing >= 0) {
            schedules[existing] = { ...schedules[existing], ...updates };
        } else {
            schedules.push({
                id: Store._data.nextIds.schedules++,
                weekKey,
                startDate: this._localDateStr(dates[0]),
                endDate: this._localDateStr(dates[6]),
                positions: {},
                robotSurgery: [],
                notes: '',
                ...updates
            });
        }

        Store.replaceCollection('schedules', schedules);
        return Store.saveCollections(['schedules']);
    },

    showConflictModal(conflicts, isBlock = false) {
        const hasClinicDup = conflicts.some(c => c.kind === 'dup_clinic_session');
        const hasSamePosDup = conflicts.some(c => c.kind === 'dup_same_position');
        const hasTkMo = conflicts.some(c => c.kind === 'truc_khoa_mo');
        const modalTitle = isBlock
            ? (hasTkMo && !hasClinicDup && !hasSamePosDup
                ? '🛑 Vi phạm Quy chế: Trực Khoa trùng Lịch Mổ'
                : '🛑 Vi phạm Quy tắc Phân công Lịch tuần')
            : '⚠️ Cảnh báo Xung đột & Lịch Vắng';
        const introText = isBlock
            ? `Phát hiện <strong>${conflicts.length} vi phạm CẤM LƯU</strong> (Trực Khoa ↔ Lịch Mổ, Trùng 2 Phòng khám cùng buổi, hoặc Trùng nhiều ô cùng vị trí). Vui lòng điều chỉnh hoặc bấm <strong>✕ Gỡ</strong> từng ô trước khi lưu.`
            : `Hệ thống ghi nhận <strong>${conflicts.length} trường hợp cần lưu ý</strong> (Trực BV trùng Mổ * hoặc nhân sự vắng theo Ghi chú).`;

        Modal.open(modalTitle, `
            <div style="padding:4px 0">
                <div style="color:${isBlock ? 'var(--danger,#dc2626)' : 'var(--warning-dark,#b45309)'};font-weight:700;font-size:0.92rem;margin-bottom:12px;display:flex;align-items:center;gap:6px">
                    <span>${isBlock ? '🛑 KHÔNG THỂ LƯU LỊCH PHÂN CÔNG' : '⚠️ PHÁT HIỆN CẢNH BÁO PHÂN CÔNG'}</span>
                </div>
                <p style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:14px;line-height:1.5">${introText}</p>
                <div style="background:var(--bg-tertiary);border:1px solid var(--border);border-radius:10px;padding:14px 16px;max-height:280px;overflow-y:auto">
                    ${conflicts.map(c => {
                        const badgeText = c.isHardBlock
                            ? `🛑 ${c.ruleLabel || 'Cấm lưu'}`
                            : (c.kind === 'absent_note_violation'
                                ? '⚠ Vắng theo Ghi chú'
                                : (c.kind === 'truc_khoa_surgery_conflict' ? 'Trùng ca mổ trong giờ' : 'Trùng mổ/trực *'));
                        const clearBtns = (c.duties || []).map(dt => `
                            <button type="button" class="sched-conflict-clear-btn" onclick="Modal.close();SchedulePage.quickClearConflictCell('${dt.posKey}', '${dt.cellKey}')">✕ Gỡ ${this._escapeNoteHtml(dt.shortLabel)}</button>
                        `).join('');
                        return `
                        <div style="margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid var(--border-light)">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                                <span style="font-weight:700;color:var(--primary)">📅 ${c.dayName}</span>
                                <span style="background:${c.isHardBlock ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)'};color:${c.isHardBlock ? '#dc2626' : '#b45309'};font-size:0.75rem;font-weight:700;padding:2px 8px;border-radius:12px">${badgeText}</span>
                            </div>
                            <div style="font-weight:700;font-size:0.9rem;color:var(--text-primary);margin:4px 0 2px 0">${this._escapeNoteHtml(c.staffName)}${c.isHardBlock ? ' 🛑' : (c.kind === 'absent_note_violation' ? ' ⚠' : '*')}</div>
                            <div style="font-size:0.82rem;color:${c.isHardBlock ? '#dc2626' : '#b45309'};line-height:1.4">👉 ${this._escapeNoteHtml(c.details)}</div>
                            ${clearBtns ? `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px">${clearBtns}</div>` : ''}
                        </div>`;
                    }).join('')}
                </div>
                <div class="modal-footer" style="margin-top:16px">
                    <button class="btn btn-primary" onclick="Modal.close()">${isBlock ? 'Đã hiểu & Sửa lại' : 'Đã hiểu'}</button>
                </div>
            </div>
        `);
    },

    async saveSchedule() {
        if (typeof ScheduleTutorial !== 'undefined' && ScheduleTutorial._isOpen) {
            ScheduleTutorial.close({ silent: true });
        }
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.canEditSchedule(weekKey)) {
            Toast.warning('🔒 Lịch tuần này đã kết thúc & khóa. Chỉ Super Admin mới được phép chỉnh sửa.');
            return;
        }

        const schedule = this.getScheduleData(weekKey);
        const positions = this._collectPositionsForWeek(weekKey, schedule);
        const notesState = this._getEffectiveNotesState(weekKey, schedule);
        const notesEl = document.getElementById('schedule-notes');
        if (notesEl) notesState.freeNotes = notesEl.value || '';

        const conflicts = this.checkScheduleConflicts(positions, notesState.noteItems, weekKey);
        const hardBlocks = conflicts.filter(c => c.isHardBlock);
        const softWarnings = conflicts.filter(c => !c.isHardBlock);

        // 1. HARD BLOCKS: Stop saving immediately!
        if (hardBlocks.length > 0) {
            Toast.error(`❌ Không thể lưu lịch! Phát hiện ${hardBlocks.length} vi phạm quy chế phân công.`);
            this.showConflictModal(hardBlocks, true);
            return;
        }

        // 2. SOFT WARNINGS: Absence violations & Trực BV <-> Mổ -> Ask confirmation, ALLOW SAVING!
        let confirmMsg = 'Xác nhận lưu lịch phân công tuần này?<br>Dữ liệu hiện tại trên bảng sẽ được ghi nhận.';
        if (softWarnings.length > 0) {
            confirmMsg = `⚠️ <strong>Phát hiện ${softWarnings.length} cảnh báo cần xác nhận trước khi lưu:</strong><br>` +
                `<ul style="text-align:left;font-size:0.82rem;margin:8px 0;padding-left:20px;color:var(--warning-dark,#b45309)">` +
                softWarnings.map(c => `<li><strong>${c.dayName}:</strong> ${this._escapeNoteHtml(c.staffName)} (${this._escapeNoteHtml(c.details)})</li>`).join('') +
                `</ul>Bạn có chắc chắn vẫn muốn lưu lịch phân công này không?`;
        }

        const confirmed = await Confirm.show({
            title: softWarnings.length > 0 ? `⚠️ Lưu lịch (${softWarnings.length} cảnh báo)` : 'Lưu lịch phân công',
            message: confirmMsg,
            icon: softWarnings.length > 0 ? '⚠️' : '💾',
            type: softWarnings.length > 0 ? 'warning' : 'info',
            confirmText: 'Lưu lịch ngay',
            cancelText: 'Huỷ'
        });
        if (!confirmed) return;

        const notes = this._compileScheduleNotes(notesState.noteItems, notesState.freeNotes);
        const robotSurgery = this._collectRobotData();

        const saved = await this._upsertSchedule(weekKey, dates, {
            positions,
            notes,
            noteItems: notesState.noteItems,
            freeNotes: notesState.freeNotes,
            robotSurgery
        });
        if (!saved?.ok) {
            return Toast.error(saved?.errors?.[0]?.message || 'Chưa lưu được lịch phân công. Vui lòng thử lại.');
        }

        if (!this._isDirtyByWeek) this._isDirtyByWeek = {};
        this._isDirtyByWeek[weekKey] = false;
        if (this._dirtyNotesByWeek) delete this._dirtyNotesByWeek[weekKey];
        if (this._lastKnownPositionsByWeek) delete this._lastKnownPositionsByWeek[weekKey];
        App.renderCurrentPage();

        if (softWarnings.length > 0) {
            Toast.warning(`⚠️ Đã lưu lịch phân công (ghi nhận ${softWarnings.length} cảnh báo).`);
        } else {
            Toast.success('Đã lưu lịch phân công tuần thành công!', 'Lưu lịch');
        }
    },

    async clearSchedule() {
        if (typeof ScheduleTutorial !== 'undefined') ScheduleTutorial.close({ silent: true });
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.canEditSchedule(weekKey)) {
            Toast.warning('🔒 Lịch tuần này đã kết thúc & khóa. Chỉ Super Admin mới được phép chỉnh sửa.');
            return;
        }
        const confirmed = await Confirm.show({
            title: 'Xoá lịch phân công tuần',
            message: 'Xoá các vị trí linh hoạt trên lịch tuần này?<br>Các <strong>vị trí trực khoa cố định và lịch mổ Thứ 7</strong> sẽ được giữ nguyên.',
            icon: '⚠️',
            type: 'warning',
            confirmText: 'Xoá các vị trí linh hoạt',
            cancelText: 'Giữ lại'
        });
        if (!confirmed) return;

        this.pushUndoState();

        const clearedPositions = weekKey >= '2026-08-03'
            ? this._buildFixedPositionsForWeek(weekKey)
            : {};

        const keepRobot = weekKey >= '2026-11-30'
            ? (this.getScheduleData(weekKey)?.robotSurgery || [])
            : [];
        const saved = await this._upsertSchedule(weekKey, dates, { positions: clearedPositions, notes: '', noteItems: [], freeNotes: '', robotSurgery: keepRobot });
        if (!saved?.ok) {
            return Toast.error(saved?.errors?.[0]?.message || 'Chưa xoá được lịch phân công. Vui lòng thử lại.');
        }
        if (!this._isDirtyByWeek) this._isDirtyByWeek = {};
        this._isDirtyByWeek[weekKey] = false;
        if (this._dirtyNotesByWeek) delete this._dirtyNotesByWeek[weekKey];
        if (this._lastKnownPositionsByWeek) delete this._lastKnownPositionsByWeek[weekKey];
        App.renderCurrentPage();
        Toast.success('Đã xoá các vị trí linh hoạt (giữ nguyên vị trí cố định).', 'Xoá lịch');
    },

    prevWeek() { this.confirmLeaveIfDirty('chuyển sang tuần trước', () => { this.weekOffset--; this._statusStripCollapsed = true; App.renderCurrentPage(); }); },
    nextWeek() { this.confirmLeaveIfDirty('chuyển sang tuần sau', () => { this.weekOffset++; this._statusStripCollapsed = true; App.renderCurrentPage(); }); },
    thisWeek() { this.confirmLeaveIfDirty('chuyển về tuần hiện tại', () => { this.weekOffset = 0; this._statusStripCollapsed = true; App.renderCurrentPage(); }); },

    // ===== ROBOT SURGERY SECTION =====
    _getDutyConflictsForDate(dateIso) {
        const res = { trucKhoa: new Set(), trucBV: new Set() };
        if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return res;
        const dObj = new Date(dateIso + 'T00:00:00');
        const dow = dObj.getDay();
        const diff = dow === 0 ? 6 : dow - 1;
        const mon = new Date(dObj);
        mon.setDate(dObj.getDate() - diff);
        const wk = this._localDateStr(mon);
        const dayKey = DAYS[diff] || 'T2';
        const sched = this.getScheduleData(wk);
        const posTK = sched?.positions?.trucKhoa || {};
        const posBV = sched?.positions?.trucBV || {};
        const hasTkData = Object.keys(posTK).length > 0;
        for (let slot = 0; slot < 4; slot++) {
            const ck = `${dayKey}_${slot}`;
            const raw = (ck in posTK) ? posTK[ck] : ((!sched || !hasTkData) ? this.getDefaultCellVal('trucKhoa', ck, wk) : '');
            const sid = parseInt(raw, 10);
            if (sid > 0) res.trucKhoa.add(sid);
        }
        for (let slot = 0; slot < 3; slot++) {
            const ck = `${dayKey}_${slot}`;
            const sid = parseInt(posBV[ck], 10);
            if (sid > 0) res.trucBV.add(sid);
        }
        return res;
    },

    getRobotAssistTrucBvWarnings(dateIso, caseSlot, assistIds) {
        const slotNorm = String(caseSlot || '').trim();
        if (slotNorm !== 'Ca 2' && slotNorm !== 'Ca 3') return [];
        const conflicts = this._getDutyConflictsForDate(dateIso);
        const list = Array.isArray(assistIds) ? assistIds.slice(0, 3) : [];
        const warnings = [];
        list.forEach((aid, idx) => {
            const nid = parseInt(aid, 10);
            if (!(nid > 0)) return;
            if (conflicts.trucKhoa.has(nid) || !conflicts.trucBV.has(nid)) return;
            const shortName = this.getShortName(nid);
            const fullName = (typeof Utils !== 'undefined' && Utils.getStaffName) ? Utils.getStaffName(nid) : shortName;
            warnings.push({
                slot: idx + 1,
                staffId: nid,
                shortName,
                fullName,
                dutyType: 'Trực BV',
                caseSlot: slotNorm
            });
        });
        return warnings;
    },

    formatRobotTrucBvWarningText(warnings, caseSlot) {
        if (!Array.isArray(warnings) || !warnings.length) return '';
        const slotNorm = String(caseSlot || '').trim() || 'Ca 2/3';
        const items = warnings.map(w => `Phụ ${w.slot} (${Utils.escapeHtml(w.fullName || w.shortName)})`).join(', ');
        return `⚠️ <span><strong>Lưu ý trùng lịch Trực BV (${Utils.escapeHtml(slotNorm)}):</strong> ${items} đang có lịch <strong>Trực BV</strong> trong ngày — vẫn được phép lưu phân công.</span>`;
    },

    _isDavinciAvailableOnDate(dateIso) {
        const dIso = String(dateIso || '').trim();
        const dq = (typeof RobotSchedulePage !== 'undefined' && RobotSchedulePage._bootstrap?.davinciSummary)
            || (typeof SurgeryPage !== 'undefined' && SurgeryPage._procedureCatalogCache?.davinciSummary);
        const autoAfter = String((dq && dq.autoRetireAfter) || '').trim();
        if (dIso && autoAfter && dIso > autoAfter) return false;
        if (dq && dq.isAvailable === false) return false;
        return true;
    },

    _fetchRobotConsultSummary(force = false) {
        const now = Date.now();
        if (!force && this._robotConsultCache && (now - this._robotConsultCache.ts < 30000)) {
            return;
        }
        if (this._robotConsultFetching) return;
        const token = (typeof Auth !== 'undefined') ? Auth.getToken() : null;
        if (!token) return;
        this._robotConsultFetching = true;
        Store._api('/api/robot/bootstrap').then(r => r.json()).then(data => {
            const realCases = (data?.cases || []).filter(c => c && !c.isTestSandboxCase);
            const needCount = realCases.filter(c => ['cho_xep_tu_van', 'can_nhac'].includes(c.status)).length;
            const schedCount = realCases.filter(c => c.status === 'da_xep_tu_van').length;
            this._robotConsultCache = { ts: Date.now(), needCount, schedCount, total: needCount + schedCount };
            const el = document.getElementById('sched-robot-consult-chip');
            if (el) {
                el.innerHTML = `${this._ico('stethoscope', 14)} Tư vấn Robot: ${needCount + schedCount} ca`;
                el.hidden = false;
            }
        }).catch(() => {}).finally(() => {
            this._robotConsultFetching = false;
        });
    },

    _resolveWeekRobotRows(schedule, weekKey, dates) {
        const isLegacy = !weekKey || weekKey < '2026-11-30';
        const rawEntries = Array.isArray(schedule?.robotSurgery) ? schedule.robotSurgery : [];
        if (isLegacy) {
            return {
                isLegacy: true,
                rows: rawEntries.map((e, idx) => ({ ...e, _origIdx: idx, source: 'legacy' })),
                linkedSurgeries: []
            };
        }

        const weekDaySet = new Set((dates || []).map(d => this._localDateStr(d)));
        const allSurgeries = (Store.getAll('surgeries') || []).filter(s =>
            s && !s.isTestSandboxCase && (s.approachType === 'robot' || s.surgeryType === 'robot') && weekDaySet.has(String(s.date || '').trim())
        );
        const linkedRows = allSurgeries.map(s => {
            const meta = (s.robotSyncMeta && typeof s.robotSyncMeta === 'object') ? s.robotSyncMeta : {};
            const rSys = String(s.robotSystem || meta.robotSystem || 'H').toUpperCase() === 'D' ? 'D' : 'H';
            const slotStr = String(s.robotCaseSlot || meta.caseSlot || (s.isFirstCase ? 'Ca 1' : 'Ca 2')).trim();
            const m = slotStr.match(/(\d+)/);
            const sess = m ? Math.min(3, Math.max(1, parseInt(m[1], 10))) : 1;
            return {
                entryId: `surg-${s.id}`,
                source: 'linked',
                surgeryId: s.id,
                robotCaseId: s.robotCaseId || '',
                day: String(s.date || '').trim(),
                robotSystem: rSys,
                caseSlot: slotStr || `Ca ${sess}`,
                session: sess,
                patientName: s.patientName || '',
                birthYear: s.birthYear || '',
                diagnosis: s.diagnosis || '',
                method: s.method || '',
                dvktEntryId: s.dvktEntryId || '',
                dvktCode: s.dvktCode || '',
                procedureClass: s.procedureClass || '',
                mainSurgeon: s.mainSurgeon || null,
                caseRevision: Number(s.caseRevision || 1),
                doctors: [
                    s.assistSurgeon1 ? parseInt(s.assistSurgeon1, 10) : null,
                    s.assistSurgeon2 ? parseInt(s.assistSurgeon2, 10) : null,
                    s.assistSurgeon3 ? parseInt(s.assistSurgeon3, 10) : null,
                    s.assistSurgeon4 ? parseInt(s.assistSurgeon4, 10) : null
                ]
            };
        });

        const rows = [...linkedRows].sort((a, b) => {
            const dc = String(a.day || '').localeCompare(String(b.day || ''));
            if (dc !== 0) return dc;
            if ((a.session || 1) !== (b.session || 1)) return (a.session || 1) - (b.session || 1);
            const sc = String(a.robotSystem || '').localeCompare(String(b.robotSystem || ''));
            if (sc !== 0) return sc;
            return String(a.entryId || '').localeCompare(String(b.entryId || ''));
        });

        return { isLegacy: false, rows, linkedSurgeries: linkedRows };
    },

    renderRobotSection(schedule, dates, _isScheduleAdmin) {
        const weekKey = this.getWeekKey(dates);
        const resolved = this._resolveWeekRobotRows(schedule, weekKey, dates);
        const allRobotEntries = resolved.rows;
        const canEditRobot = resolved.isLegacy ? this.canEditSchedule(weekKey) : this.canEditRobotAssistants(weekKey);
        const today = this._localDateStr(new Date());

        if (!resolved.isLegacy) {
            this._fetchRobotConsultSummary();
        }

        let selectedIdx = this._selectedMobileDayIdx;
        if (selectedIdx === null || selectedIdx < 0 || selectedIdx > 6) {
            const todayIdx = dates.findIndex(d => SchedulePage._localDateStr(d) === today);
            selectedIdx = todayIdx !== -1 ? todayIdx : 0;
        }

        const selectedDate = dates[selectedIdx] || dates[0];
        const selectedDateStr = this._localDateStr(selectedDate);

        // BUG-280: Luôn hiển thị đầy đủ 100% ca mổ Robot cả tuần trên cả Desktop & Mobile (không lọc 1 ngày hôm nay)
        const displayedEntries = allRobotEntries;
        const countBadgeText = `Tuần: ${allRobotEntries.length} ca`;

        const badgeClass = displayedEntries.length ? 'robot-badge-active' : 'badge-subtle';
        const consultChipHtml = !resolved.isLegacy
            ? `<button type="button" id="sched-robot-consult-chip" class="btn btn-secondary btn-sm sched-robot-consult-chip" onclick="App.navigate('robot-schedule')" ${this._robotConsultCache ? '' : 'hidden'}>${this._ico('stethoscope', 14)} Tư vấn Robot: ${this._robotConsultCache ? this._robotConsultCache.total : 0} ca</button>`
            : '';

        const canEditRobotSched = !resolved.isLegacy && canEditRobot && typeof Auth !== 'undefined' && typeof Auth.canEditRobotSchedule === 'function' && Auth.canEditRobotSchedule();
        const fmtSysCaBadge = (entry) => {
            if (resolved.isLegacy) return `<span class="badge badge-info">Ca ${entry.session}</span>`;
            const sys = entry.robotSystem === 'D' ? 'Da Vinci (D · lịch sử)' : 'Hinotori (H)';
            const slotTxt = entry.caseSlot || `Ca ${entry.session || 1}`;
            const label = `${sys} · ${slotTxt}`;
            const cls = entry.robotSystem === 'D' ? 'sched-rbt-sys--d' : 'sched-rbt-sys--h';
            if (canEditRobotSched) {
                return `<button type="button" class="sched-rbt-sys-pill ${cls} is-clickable" onclick="SchedulePage.openRobotScheduleEditModal(${entry.surgeryId})" title="Bấm để đổi thứ tự Ca 1–3 hoặc sửa lịch mổ">${Utils.escapeHtml(label)}</button>`;
            }
            return `<span class="sched-rbt-sys-pill ${cls}">${Utils.escapeHtml(label)}</span>`;
        };

        const renderEntryActions = (entry) => {
            if (!canEditRobot) return '';
            if (resolved.isLegacy) {
                return `<div class="flex items-center justify-center gap-4">
                    <button class="btn-icon" onclick="SchedulePage.openRobotForm(${entry._origIdx})" title="Chỉnh sửa ca mổ">${Utils.editIcon()}</button>
                    <button class="btn-icon text-danger" onclick="SchedulePage.removeRobotEntry(${entry._origIdx})" title="Xoá ca mổ">${Utils.deleteIcon()}</button>
                </div>`;
            }
            return `<button type="button" class="btn btn-primary btn-sm sched-rbt-assist-btn" onclick="SchedulePage.openRobotAssistModal(${entry.surgeryId})" title="Phân công BS phụ 1–4">${Utils.editIcon()} Phụ 1–4</button>`;
        };

        const renderCardsHtml = () => {
            if (!displayedEntries.length) {
                return `
                <div class="robot-empty-card">
                    <div class="robot-empty-icon">🏖️</div>
                    <div class="robot-empty-text">
                        Chưa có ca mổ Robot chính thức tuần này (tự động đồng bộ từ Điều phối Robot &amp; Lịch mổ tuần)
                    </div>
                    ${(resolved.isLegacy && canEditRobot) ? `
                    <button class="btn btn-outline btn-sm mt-8" onclick="SchedulePage.openRobotForm(null, '${selectedDateStr}')">
                        ${Utils.plusIcon()} Thêm ca mổ Robot
                    </button>` : ''}
                </div>`;
            }

            const mobileAssistEditAttrs = (entry) => (canEditRobot && !resolved.isLegacy)
                ? `role="button" tabindex="0" onclick="SchedulePage.openRobotAssistModal(${entry.surgeryId})" title="Chạm để phân công BS phụ 1–4"`
                : '';

            return `
            <div class="robot-mobile-cards">
                ${displayedEntries.map((entry) => {
                    const dayDate = new Date(entry.day + 'T00:00:00');
                    const dayIdx = dates.findIndex(d => SchedulePage._localDateStr(d) === entry.day);
                    const dayLabel = dayIdx >= 0 ? DAY_LABELS[dayIdx] : '';
                    const dNum = String(dayDate.getDate()).padStart(2, '0');
                    const dMonth = String(dayDate.getMonth() + 1).padStart(2, '0');
                    const dateFormatted = `${dayLabel}, ${dNum}.${dMonth}.${dayDate.getFullYear()}`;

                    const doc0Name = entry.doctors?.[0] ? this.getShortName(entry.doctors[0]) : '—';
                    const doc1Name = entry.doctors?.[1] ? this.getShortName(entry.doctors[1]) : '—';
                    const doc2Name = entry.doctors?.[2] ? this.getShortName(entry.doctors[2]) : '—';
                    const doc3Name = entry.doctors?.[3] ? this.getShortName(entry.doctors[3]) : '—';
                    const dvktMini = (typeof SurgeryPage !== 'undefined' && SurgeryPage._renderRobotCardDvktBadgeHtml)
                        ? ` ${SurgeryPage._renderRobotCardDvktBadgeHtml({ ...entry, approachType: 'robot' })}`
                        : '';
                    const clinicalInfo = `<div class="sched-rbt-mobile-clinical">
                            <div><strong>${Utils.escapeHtml(Utils.normalizePatientName(entry.patientName || ''))}</strong>${entry.birthYear ? ` (${entry.birthYear})` : ''}</div>
                            <div class="sched-rbt-mobile-sub">${Utils.escapeHtml([entry.diagnosis, entry.method].filter(Boolean).join(' · ') || '—')}${dvktMini}</div>
                            <div class="sched-rbt-mobile-sub">PTV: <strong>${entry.mainSurgeon ? Utils.escapeHtml(this.getShortName(entry.mainSurgeon)) : '—'}</strong></div>
                        </div>`;

                    const trucBvWarns = !resolved.isLegacy
                        ? this.getRobotAssistTrucBvWarnings(entry.day, entry.caseSlot || `Ca ${entry.session || 1}`, entry.doctors || [])
                        : [];
                    const trucBvBadge = trucBvWarns.length
                        ? `<span class="surg-robot-trucbv-badge" title="${Utils.escapeHtml(`Trực BV (${entry.caseSlot || 'Ca ' + entry.session}): ` + trucBvWarns.map(w => `Phụ ${w.slot}: ${w.fullName}`).join(', '))}">⚠️ Trực BV</span>`
                        : '';

                    return `
                    <div class="robot-card-item">
                        <div class="robot-card-top">
                            <div class="flex items-center gap-8 flex-wrap">
                                ${fmtSysCaBadge(entry)}
                                ${trucBvBadge}
                                <span class="robot-card-date">📅 <strong>${dateFormatted}</strong></span>
                            </div>
                            ${canEditRobot ? `<div class="robot-card-actions">${renderEntryActions(entry)}</div>` : ''}
                        </div>
                        ${clinicalInfo}
                        <div class="robot-team-grid ${canEditRobot && !resolved.isLegacy ? 'sched-rbt-assist-cell is-editable' : ''}" ${mobileAssistEditAttrs(entry)}>
                            <div class="robot-team-slot">
                                <span class="robot-slot-role">Phụ 1</span>
                                <span class="robot-slot-name">${doc0Name}</span>
                            </div>
                            <div class="robot-team-slot">
                                <span class="robot-slot-role">Phụ 2</span>
                                <span class="robot-slot-name">${doc1Name}</span>
                            </div>
                            <div class="robot-team-slot">
                                <span class="robot-slot-role">Phụ 3</span>
                                <span class="robot-slot-name">${doc2Name}</span>
                            </div>
                            <div class="robot-team-slot">
                                <span class="robot-slot-role">Phụ 4</span>
                                <span class="robot-slot-name">${doc3Name}</span>
                            </div>
                        </div>
                    </div>`;
                }).join('')}
            </div>`;
        };

        const renderTableHtml = () => {
            if (resolved.isLegacy) {
                return `
                <div class="robot-table-wrap">
                    <table class="schedule-table robot-table">
                        <thead>
                            <tr>
                                <th class="robot-th-day">Ngày mổ</th>
                                <th class="robot-th-session" style="text-align:center;width:80px">Ca</th>
                                <th>BS phụ 1</th>
                                <th>BS phụ 2</th>
                                <th>BS phụ 3</th>
                                ${canEditRobot ? '<th class="robot-th-action" style="text-align:center;width:110px">Thao tác</th>' : ''}
                            </tr>
                        </thead>
                        <tbody id="robot-tbody">
                            ${displayedEntries.length ? displayedEntries.map((entry) => {
                                const dayDate = new Date(entry.day + 'T00:00:00');
                                const dayIdx = dates.findIndex(d => SchedulePage._localDateStr(d) === entry.day);
                                const dayLabel = dayIdx >= 0 ? DAY_LABELS[dayIdx] : '';
                                const dNum = String(dayDate.getDate()).padStart(2, '0');
                                const dMonth = String(dayDate.getMonth() + 1).padStart(2, '0');
                                const dateFormatted = `${dayLabel}, ${dNum}.${dMonth}.${dayDate.getFullYear()}`;
                                const doc0Name = entry.doctors?.[0] ? this.getShortName(entry.doctors[0]) : '—';
                                const doc1Name = entry.doctors?.[1] ? this.getShortName(entry.doctors[1]) : '—';
                                const doc2Name = entry.doctors?.[2] ? this.getShortName(entry.doctors[2]) : '—';
                                return `<tr>
                                    <td><strong>${dateFormatted}</strong></td>
                                    <td style="text-align:center"><span class="badge badge-info">Ca ${entry.session}</span></td>
                                    <td>${doc0Name}</td>
                                    <td>${doc1Name}</td>
                                    <td>${doc2Name}</td>
                                    ${canEditRobot ? `<td style="text-align:center">${renderEntryActions(entry)}</td>` : ''}
                                </tr>`;
                            }).join('') : `<tr><td colspan="${canEditRobot ? 6 : 5}" class="robot-empty-cell" style="text-align:center;padding:24px;color:var(--text-secondary)">Chưa có lịch mổ Robot tuần này</td></tr>`}
                        </tbody>
                    </table>
                </div>`;
            }

            const emptyColspan = canEditRobot ? 10 : 9;
            return `
            <div class="robot-table-wrap">
                <table class="schedule-table robot-table robot-table--synced">
                    <thead>
                        <tr>
                            <th class="robot-th-day">Ngày mổ</th>
                            <th>Hệ thống &amp; Ca</th>
                            <th>Bệnh nhân (NS)</th>
                            <th>Chẩn đoán / PP mổ</th>
                            <th>PTV chính</th>
                            <th>Phụ 1</th>
                            <th>Phụ 2</th>
                            <th>Phụ 3</th>
                            <th>Phụ 4</th>
                            ${canEditRobot ? '<th class="robot-th-action" style="text-align:center;width:125px">Thao tác</th>' : ''}
                        </tr>
                    </thead>
                    <tbody id="robot-tbody">
                        ${displayedEntries.length ? displayedEntries.map((entry) => {
                            const dayDate = new Date(entry.day + 'T00:00:00');
                            const dayIdx = dates.findIndex(d => SchedulePage._localDateStr(d) === entry.day);
                            const dayLabel = dayIdx >= 0 ? DAY_LABELS[dayIdx] : '';
                            const dNum = String(dayDate.getDate()).padStart(2, '0');
                            const dMonth = String(dayDate.getMonth() + 1).padStart(2, '0');
                            const dateFormatted = `${dayLabel}, ${dNum}.${dMonth}.${dayDate.getFullYear()}`;
                            const doc0Name = entry.doctors?.[0] ? this.getShortName(entry.doctors[0]) : '—';
                            const doc1Name = entry.doctors?.[1] ? this.getShortName(entry.doctors[1]) : '—';
                            const doc2Name = entry.doctors?.[2] ? this.getShortName(entry.doctors[2]) : '—';
                            const doc3Name = entry.doctors?.[3] ? this.getShortName(entry.doctors[3]) : '—';
                            const patCell = `<strong>${Utils.escapeHtml(Utils.normalizePatientName(entry.patientName || ''))}</strong>${entry.birthYear ? ` <span class="text-muted">(${entry.birthYear})</span>` : ''}`;
                            const dvktMini = (typeof SurgeryPage !== 'undefined' && SurgeryPage._renderRobotCardDvktBadgeHtml)
                                ? ` ${SurgeryPage._renderRobotCardDvktBadgeHtml({ ...entry, approachType: 'robot' })}`
                                : '';
                            const clinCell = `${entry.diagnosis ? `<div>${Utils.escapeHtml(entry.diagnosis)}</div>` : ''}${entry.method ? `<div class="text-muted" style="font-size:0.82rem">${Utils.escapeHtml(entry.method)}${dvktMini}</div>` : (!entry.diagnosis ? '—' : (dvktMini ? `<div>${dvktMini}</div>` : ''))}`;
                            const mainCell = entry.mainSurgeon ? `<strong>${Utils.escapeHtml(this.getShortName(entry.mainSurgeon))}</strong>` : '—';
                            const assistTdAttrs = canEditRobot
                                ? `class="sched-rbt-assist-cell is-editable" role="button" tabindex="0" onclick="SchedulePage.openRobotAssistModal(${entry.surgeryId})" title="Bấm để phân công BS phụ 1–4"`
                                : '';
                            const rowTrucBvWarns = this.getRobotAssistTrucBvWarnings(entry.day, entry.caseSlot || `Ca ${entry.session || 1}`, entry.doctors || []);
                            const rowTrucBvBadge = rowTrucBvWarns.length
                                ? `<div style="margin-top:4px;"><span class="surg-robot-trucbv-badge" title="${Utils.escapeHtml(`Trực BV (${entry.caseSlot || 'Ca ' + entry.session}): ` + rowTrucBvWarns.map(w => `Phụ ${w.slot}: ${w.fullName}`).join(', '))}">⚠️ Trực BV (${Utils.escapeHtml(rowTrucBvWarns.map(w => `P${w.slot}: ${w.shortName}`).join(', '))})</span></div>`
                                : '';
                            return `<tr class="sched-rbt-row--linked" data-robot-entry-id="${Utils.escapeHtml(entry.entryId)}">
                                <td><strong>${dateFormatted}</strong></td>
                                <td>${fmtSysCaBadge(entry)}${rowTrucBvBadge}</td>
                                <td>${patCell}</td>
                                <td>${clinCell}</td>
                                <td>${mainCell}</td>
                                <td ${assistTdAttrs}>${doc0Name}</td>
                                <td ${assistTdAttrs}>${doc1Name}</td>
                                <td ${assistTdAttrs}>${doc2Name}</td>
                                <td ${assistTdAttrs}>${doc3Name}</td>
                                ${canEditRobot ? `<td class="robot-td-action" style="text-align:center">${renderEntryActions(entry)}</td>` : ''}
                            </tr>`;
                        }).join('') : `<tr><td colspan="${emptyColspan}" class="robot-empty-cell" style="text-align:center;padding:24px;color:var(--text-secondary)">Chưa có ca mổ Robot chính thức tuần này (tự động đồng bộ từ Điều phối Robot &amp; Lịch mổ tuần)</td></tr>`}
                    </tbody>
                </table>
            </div>`;
        };

        const robotCardCls = this._mobileRobotExpanded ? 'is-mobile-expanded' : 'is-mobile-collapsed';

        return `
        <div class="sched-robot-mobile-summary">
            <div class="sched-robot-sum-left">
                <span class="sched-robot-sum-title">🤖 Mổ Robot tuần này: <strong>${allRobotEntries.length} ca</strong></span>
                <span class="sched-robot-sum-sub">${allRobotEntries.length ? (canEditRobot ? `Hiển thị đủ ${allRobotEntries.length} ca cả tuần · Bấm Xem nhanh để phân công` : `Hiển thị đủ ${allRobotEntries.length} ca cả tuần`) : 'Chưa có ca Robot tuần này · Mở Tab Robot →'}</span>
            </div>
            <div class="sched-robot-sum-actions">
                <button type="button" class="btn btn-secondary btn-sm sched-robot-toggle-btn" onclick="SchedulePage.toggleMobileRobotSection()">
                    ${this._mobileRobotExpanded ? 'Thu gọn' : 'Xem nhanh'}
                </button>
                <button type="button" class="btn btn-primary btn-sm sched-robot-goto-btn" onclick="App.navigate('robot-schedule')">
                    Tab Robot →
                </button>
            </div>
        </div>
        <div class="card robot-surgery-card robot-surgery-card--mt ${robotCardCls}">
            <div class="flex justify-between items-center robot-card-header mb-12 flex-wrap gap-8">
                <div class="flex items-center gap-8 flex-wrap">
                    <h3 class="robot-card-title">${this._ico('bot', 16)} ${resolved.isLegacy ? 'Lịch phụ mổ Robot' : 'Lịch mổ Robot &amp; Ê-kíp phụ'}</h3>
                    <span class="badge robot-card-header-badge ${badgeClass}">${countBadgeText}</span>
                    ${consultChipHtml}
                </div>
                ${(resolved.isLegacy && canEditRobot) ? `<button class="btn btn-primary btn-sm" onclick="SchedulePage.openRobotForm(null, '${selectedDateStr}')">
                    ${Utils.plusIcon()} Thêm ca mổ Robot
                </button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm sched-robot-desktop-toggle" id="sched-robot-desktop-toggle" onclick="SchedulePage.toggleDesktopRobotSection()" aria-expanded="${!this._desktopRobotCollapsed}">${this._desktopRobotCollapsed ? '▾ Mở rộng' : '▴ Thu gọn'}</button>
            </div>
            <div id="sched-robot-body-wrap" class="sched-robot-body-wrap ${this._desktopRobotCollapsed ? 'is-desktop-collapsed' : ''}">
                ${renderCardsHtml()}
                ${renderTableHtml()}
            </div>
        </div>`;
    },

    _buildRobotDoctorOptionsHtml(dateIso, mainSurgeonId, selectedVal, caseSlot = '') {
        const bsOptions = this.getStaffOptions('bs');
        const conflicts = this._getDutyConflictsForDate(dateIso);
        const mainInt = mainSurgeonId ? parseInt(mainSurgeonId, 10) : 0;
        const slotNorm = String(caseSlot || '').trim();
        const isSoftWarnSlot = (slotNorm === 'Ca 2' || slotNorm === 'Ca 3');
        return `<option value="">— Chọn bác sĩ phụ mổ —</option>` + bsOptions.map(s => {
            const sid = parseInt(s.id, 10);
            const hardReasons = [];
            if (mainInt && sid === mainInt) hardReasons.push('PTV chính');
            if (conflicts.trucKhoa.has(sid)) hardReasons.push('Đang trực khoa');
            const softTags = [];
            if (conflicts.trucBV.has(sid)) {
                softTags.push(isSoftWarnSlot ? `⚠️ Trực BV · ${slotNorm}` : 'Trực BV');
            }
            const isSelected = String(selectedVal || '') === String(s.id);
            const disabledAttr = (hardReasons.length && !isSelected) ? 'disabled' : '';
            const allTags = [...hardReasons, ...softTags];
            const suffix = allTags.length ? ` (${allTags.join(' · ')})` : '';
            return `<option value="${s.id}" ${isSelected ? 'selected' : ''} ${disabledAttr}>${this.getShortName(s.id)} — ${s.name}${suffix}</option>`;
        }).join('');
    },

    _updateScheduleRobotAssistWarn(dateIso, caseSlot) {
        const box = document.getElementById('sched-rbt-ast-trucbv-warn');
        if (!box) return;
        const ids = [0, 1, 2].map(i => document.getElementById(`robot-doc-${i}`)?.value || null);
        const warns = this.getRobotAssistTrucBvWarnings(dateIso, caseSlot, ids);
        const msg = this.formatRobotTrucBvWarningText(warns, caseSlot);
        box.innerHTML = msg;
        box.style.display = msg ? '' : 'none';
    },

    _refreshRobotAssistSelectsForDay(dayIso, mainSurgeonId = null) {
        [0, 1, 2].forEach(slotIdx => {
            const sel = document.getElementById(`robot-doc-${slotIdx}`);
            if (!sel) return;
            const cur = sel.value;
            sel.innerHTML = this._buildRobotDoctorOptionsHtml(dayIso, mainSurgeonId, cur);
        });
        const sysSel = document.getElementById('robot-sys-select');
        const hintEl = document.getElementById('robot-davinci-cutoff-hint');
        if (sysSel) {
            const dOpt = sysSel.querySelector('option[value="D"]');
            const dAvail = this._isDavinciAvailableOnDate(dayIso);
            if (dOpt) {
                dOpt.disabled = !dAvail;
                dOpt.textContent = dAvail ? 'Da Vinci (D)' : 'Da Vinci (D) — Đã ngưng / Hết dụng cụ';
            }
            if (!dAvail && sysSel.value === 'D') {
                sysSel.value = 'H';
            }
            if (hintEl) {
                hintEl.hidden = dAvail;
            }
        }
    },

    openRobotScheduleEditModal(surgeryId) {
        if (typeof Auth === 'undefined' || typeof Auth.canEditRobotSchedule !== 'function' || !Auth.canEditRobotSchedule()) {
            Toast.warning('Chỉ BCN Khoa, Điều phối viên Robot hoặc BS. Minh mới có quyền điều chỉnh lịch / thứ tự ca Robot.');
            return;
        }
        const s = Store.getById('surgeries', surgeryId);
        if (!s) {
            Toast.error('Không tìm thấy ca mổ Robot.');
            return;
        }
        if (typeof UnifiedSurgeryForm !== 'undefined' && typeof UnifiedSurgeryForm.openEdit === 'function') {
            UnifiedSurgeryForm.openEdit(s, 1, {
                onSaved: () => {
                    if (typeof App !== 'undefined' && App.renderCurrentPage) App.renderCurrentPage();
                }
            });
            return;
        }
        if (typeof RobotSchedulePage !== 'undefined' && RobotSchedulePage.openEditScheduleModal && s.robotCaseId) {
            RobotSchedulePage.openEditScheduleModal(s.robotCaseId);
        }
    },

    openRobotAssistModal(surgeryId) {
        if (typeof ScheduleTutorial !== 'undefined') ScheduleTutorial.close({ silent: true });
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.canEditRobotAssistants(weekKey)) {
            Toast.warning('Chỉ BS Minh và Ban Chủ nhiệm Khoa mới có quyền phân công Phụ 1–4 ca mổ Robot.');
            return;
        }
        const s = Store.getById('surgeries', surgeryId);
        if (!s) {
            Toast.error('Không tìm thấy ca mổ Robot.');
            return;
        }
        if (typeof UnifiedSurgeryForm !== 'undefined' && typeof UnifiedSurgeryForm.openAssistants === 'function') {
            UnifiedSurgeryForm.openAssistants(s, {
                onSaved: () => {
                    if (typeof App !== 'undefined' && App.renderCurrentPage) App.renderCurrentPage();
                }
            });
            return;
        }
        const rSys = (s.robotSystem || s.robotSyncMeta?.robotSystem || 'H') === 'D' ? 'Da Vinci (D · lịch sử)' : 'Hinotori (H)';
        const slotStr = s.robotCaseSlot || s.robotSyncMeta?.caseSlot || '';
        const mainName = s.mainSurgeon ? Utils.getStaffName(s.mainSurgeon) : '—';
        const clinicalLine = [s.diagnosis, s.method].filter(Boolean).join(' · ') || '—';

        const renderSelect = (slotIdx, fieldKey, label) => {
            const curVal = s[fieldKey] || '';
            return `<div class="form-group mb-12">
                <label class="form-label" style="font-weight:600;font-size:0.85rem">${label}</label>
                <select class="form-select" id="robot-doc-${slotIdx}" onchange="SchedulePage._updateScheduleRobotAssistWarn('${Utils.escapeHtml(s.date || '')}', '${Utils.escapeHtml(slotStr)}')">
                    ${this._buildRobotDoctorOptionsHtml(s.date, s.mainSurgeon, curVal, slotStr)}
                </select>
            </div>`;
        };

        const html = `
            <form id="robot-assist-form" onsubmit="SchedulePage.saveRobotAssistModal(event, ${s.id})">
                <div class="card p-12 mb-12" style="background:var(--bg-subtle);border:1px solid var(--border);border-radius:10px">
                    <div style="font-weight:700;font-size:0.95rem">${Utils.escapeHtml(Utils.normalizePatientName(s.patientName || ''))}${s.birthYear ? ` (${s.birthYear})` : ''}</div>
                    <div style="font-size:0.84rem;color:var(--text-secondary);margin-top:4px">${Utils.escapeHtml(clinicalLine)}</div>
                    <div style="font-size:0.84rem;margin-top:6px">📅 ${Utils.formatDate(s.date)} · <strong>${rSys}${slotStr ? ` · ${Utils.escapeHtml(slotStr)}` : ''}</strong> · PTV: <strong>${Utils.escapeHtml(mainName)}</strong></div>
                </div>
                <div class="card p-12 bg-subtle mb-16" style="border:1px solid var(--border);border-radius:10px">
                    <div class="form-section-title mb-10" style="font-weight:700;font-size:0.88rem;color:var(--primary)">Phân công Ê-kíp Phụ 1–4 (chặn Trực khoa · cảnh báo Trực BV)</div>
                    ${renderSelect(0, 'assistSurgeon1', 'Bác sĩ phụ 1')}
                    ${renderSelect(1, 'assistSurgeon2', 'Bác sĩ phụ 2')}
                    ${renderSelect(2, 'assistSurgeon3', 'Bác sĩ phụ 3 (BSNT năm 2+)')}
                    ${renderSelect(3, 'assistSurgeon4', 'Bác sĩ phụ 4 (BSNT năm 1 — tùy chọn)')}
                    <div id="sched-rbt-ast-trucbv-warn" class="surg-col-hint is-warn" role="status" style="margin-top:10px;display:none;"></div>
                </div>
                <div class="modal-footer flex justify-end gap-8">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Hủy</button>
                    <button type="submit" class="btn btn-primary" id="robot-assist-save-btn">${this._ico('save', 15)} Lưu Phụ 1–4</button>
                </div>
            </form>`;
        Modal.open('🤖 Phân công BS Phụ mổ Robot', html);
        this._updateScheduleRobotAssistWarn(s.date || '', slotStr);
    },

    async saveRobotAssistModal(e, surgeryId) {
        e.preventDefault();
        const s = Store.getById('surgeries', surgeryId);
        if (!s) return;
        const d0 = document.getElementById('robot-doc-0')?.value ? parseInt(document.getElementById('robot-doc-0').value, 10) : null;
        const d1 = document.getElementById('robot-doc-1')?.value ? parseInt(document.getElementById('robot-doc-1').value, 10) : null;
        const d2 = document.getElementById('robot-doc-2')?.value ? parseInt(document.getElementById('robot-doc-2').value, 10) : null;
        const d3 = document.getElementById('robot-doc-3')?.value ? parseInt(document.getElementById('robot-doc-3').value, 10) : null;
        const chosen = [d0, d1, d2, d3].filter(Boolean);
        if (new Set(chosen).size !== chosen.length || (s.mainSurgeon && chosen.includes(parseInt(s.mainSurgeon, 10)))) {
            Toast.error('PTV chính và các BS phụ 1–4 trong cùng ca mổ không được trùng nhau.');
            return;
        }
        const btn = document.getElementById('robot-assist-save-btn');
        if (btn) btn.disabled = true;
        try {
            const res = await Store.patchRobotAssistants({
                surgeryId: s.id,
                robotCaseCode: s.robotCaseId || '',
                assistSurgeon1: d0,
                assistSurgeon2: d1,
                assistSurgeon3: d2,
                assistSurgeon4: d3,
                expectedCaseRevision: Number(s.caseRevision || 1)
            });
            const slotStr = s.robotCaseSlot || s.robotSyncMeta?.caseSlot || (s.isFirstCase ? 'Ca 1' : '');
            const bvWarns = (Array.isArray(res?.dutyWarnings) && res.dutyWarnings.length)
                ? res.dutyWarnings
                : this.getRobotAssistTrucBvWarnings(s.date, slotStr, [d0, d1, d2, d3]);
            Modal.close();
            Toast.success('Đã cập nhật Phụ 1–4 đồng bộ cả 3 tab!', 'Lịch Robot');
            if (bvWarns.length) {
                Toast.warning(`⚠️ Lưu ý (${slotStr}): có BS phụ đang trùng lịch Trực BV ngày ${Utils.formatDate(s.date)}.`, 'Trực BV');
            }
            App.renderCurrentPage();
        } catch (err) {
            if (err?.status === 409 || err?.code === 'CASE_REVISION_MISMATCH' || err?.errorCode === 'CASE_REVISION_MISMATCH') {
                try {
                    await Store._syncFromServer(true);
                    App.renderCurrentPage();
                } catch (_) {}
                Toast.warning('Dữ liệu ca mổ vừa thay đổi từ phiên khác. Hệ thống đã tải bản mới — vui lòng bấm Lưu lại.');
            } else {
                Toast.error(err?.message || 'Không thể lưu phân công Phụ 1–4.');
            }
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    openRobotForm(editIdx = null, defaultDayStr = null) {
        if (typeof ScheduleTutorial !== 'undefined') ScheduleTutorial.close({ silent: true });
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        const isLegacy = !weekKey || weekKey < '2026-11-30';
        if (!isLegacy) {
            Toast.info('Lịch mổ Robot chỉ phân công trực tiếp trên ca mổ chính thức từ Điều phối Robot / Lịch mổ tuần.');
            return;
        }
        if (!this.canEditSchedule(weekKey)) return;
        const schedule = this.getScheduleData(weekKey);
        const robotEntries = schedule?.robotSurgery ? [...schedule.robotSurgery] : [];

        const isEdit = editIdx !== null && editIdx >= 0 && editIdx < robotEntries.length;
        let initialDay = this._localDateStr(dates[0]);
        if (defaultDayStr) {
            initialDay = defaultDayStr;
        } else if (this._selectedMobileDayIdx !== null && dates[this._selectedMobileDayIdx]) {
            initialDay = this._localDateStr(dates[this._selectedMobileDayIdx]);
        }

        const entry = isEdit ? robotEntries[editIdx] : {
            day: initialDay,
            robotSystem: this._isDavinciAvailableOnDate(initialDay) ? 'H' : 'H',
            session: 1,
            note: '',
            doctors: [null, null, null]
        };
        const curSys = String(entry.robotSystem || 'H').toUpperCase() === 'D' ? 'D' : 'H';
        const dAvailInit = this._isDavinciAvailableOnDate(entry.day);

        const dayOptionsHtml = dates.map((d, i) => {
            const dStr = this._localDateStr(d);
            const label = `${DAY_LABELS[i]}, ${String(d.getDate()).padStart(2,'0')}.${String(d.getMonth() + 1).padStart(2,'0')}.${d.getFullYear()}`;
            return `<option value="${dStr}" ${entry.day === dStr ? 'selected' : ''}>${label}</option>`;
        }).join('');

        const sessionOptionsHtml = [1, 2, 3].map(sess => {
            return `<option value="${sess}" ${entry.session == sess ? 'selected' : ''}>Ca ${sess}</option>`;
        }).join('');

        const renderDocSelect = (slotIndex, labelText) => {
            const currentDocId = entry.doctors?.[slotIndex] || '';
            return `
            <div class="form-group mb-12">
                <label class="form-label" style="font-weight:600;font-size:0.85rem">${labelText}</label>
                <select class="form-select" id="robot-doc-${slotIndex}">
                    ${this._buildRobotDoctorOptionsHtml(entry.day, null, currentDocId)}
                </select>
            </div>`;
        };

        const formHtml = `
            <form id="robot-form" onsubmit="SchedulePage.saveRobotForm(event, ${isEdit ? editIdx : 'null'})">
                <div class="grid grid-2 gap-12 mb-12">
                    <div class="form-group">
                        <label class="form-label" style="font-weight:600">📅 Ngày mổ</label>
                        <select class="form-select" id="robot-day-select" required onchange="SchedulePage._refreshRobotAssistSelectsForDay(this.value)">
                            ${dayOptionsHtml}
                        </select>
                    </div>
                    <div class="form-group">
                        <label class="form-label" style="font-weight:600">⏰ Ca mổ</label>
                        <select class="form-select" id="robot-session-select" required>
                            ${sessionOptionsHtml}
                        </select>
                    </div>
                </div>
                ${!isLegacy ? `
                <div class="form-group mb-12">
                    <label class="form-label" style="font-weight:600">🤖 Hệ thống Robot</label>
                    <select class="form-select" id="robot-sys-select">
                        <option value="H" ${curSys === 'H' || !dAvailInit ? 'selected' : ''}>Hinotori (H)</option>
                        <option value="D" ${curSys === 'D' && dAvailInit ? 'selected' : ''} ${dAvailInit ? '' : 'disabled'}>${dAvailInit ? 'Da Vinci (D)' : 'Da Vinci (D) — Đã ngưng / Hết dụng cụ'}</option>
                    </select>
                    <div id="robot-davinci-cutoff-hint" class="text-muted" style="font-size:0.78rem;margin-top:4px" ${dAvailInit ? 'hidden' : ''}>ℹ️ Hệ thống Da Vinci hiện đang tạm ngưng hoặc hết dụng cụ, chỉ chọn Hinotori (H).</div>
                </div>
                <div class="form-group mb-12">
                    <label class="form-label" style="font-weight:600">📝 Ghi chú ca dự phòng (tùy chọn)</label>
                    <input type="text" class="form-input" id="robot-note-input" value="${Utils.escapeHtml(entry.note || '')}" placeholder="VD: Dự kiến ca 2 chiều thứ Tư...">
                </div>` : ''}

                <div class="card p-12 bg-subtle mb-16" style="border:1px solid var(--border);border-radius:10px">
                    <div class="form-section-title mb-10" style="font-weight:700;font-size:0.88rem;color:var(--primary)">👨‍⚕️ Ê-kíp Bác sĩ Phụ mổ Robot</div>
                    ${renderDocSelect(0, 'Bác sĩ phụ 1')}
                    ${renderDocSelect(1, 'Bác sĩ phụ 2')}
                    ${renderDocSelect(2, 'Bác sĩ phụ 3')}
                </div>

                <div class="modal-footer flex justify-end gap-8">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Hủy</button>
                    <button type="submit" class="btn btn-primary">
                        ${this._ico('save', 15)} ${isEdit ? 'Cập nhật ca mổ Robot' : 'Lưu ca mổ Robot'}
                    </button>
                </div>
            </form>
        `;

        Modal.open(isEdit ? '🤖 Chỉnh sửa ca mổ Robot' : '🤖 Thêm ca mổ Robot mới', formHtml);
    },

    async saveRobotForm(e, editIdx = null) {
        e.preventDefault();
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        const isLegacy = !weekKey || weekKey < '2026-11-30';
        if (!isLegacy) {
            return Toast.info('Lịch mổ Robot chỉ phân công trực tiếp trên ca mổ chính thức từ Điều phối Robot / Lịch mổ tuần.');
        }
        const schedule = this.getScheduleData(weekKey);
        const robotEntries = schedule?.robotSurgery ? [...schedule.robotSurgery] : [];

        const day = document.getElementById('robot-day-select')?.value;
        const session = parseInt(document.getElementById('robot-session-select')?.value || '1', 10);
        const doc0 = document.getElementById('robot-doc-0')?.value ? parseInt(document.getElementById('robot-doc-0').value, 10) : null;
        const doc1 = document.getElementById('robot-doc-1')?.value ? parseInt(document.getElementById('robot-doc-1').value, 10) : null;
        const doc2 = document.getElementById('robot-doc-2')?.value ? parseInt(document.getElementById('robot-doc-2').value, 10) : null;

        const chosen = [doc0, doc1, doc2].filter(Boolean);
        if (new Set(chosen).size !== chosen.length) {
            return Toast.error('Các BS phụ 1–3 trong cùng ca mổ không được trùng nhau.');
        }

        const newEntry = { day, session, doctors: [doc0, doc1, doc2] };

        if (editIdx !== null && editIdx >= 0 && editIdx < robotEntries.length) {
            robotEntries[editIdx] = newEntry;
        } else {
            robotEntries.push(newEntry);
        }

        const saved = await this._upsertSchedule(weekKey, dates, { robotSurgery: robotEntries, robotAssistIntent: true });
        if (!saved?.ok) {
            return Toast.error(saved?.errors?.[0]?.message || 'Lỗi khi lưu ca mổ Robot.');
        }

        Modal.close();
        Toast.success(editIdx !== null ? 'Đã cập nhật ca mổ Robot!' : 'Đã thêm ca mổ Robot!', 'Lịch Robot');
        App.renderCurrentPage();
    },

    async removeRobotEntry(idx) {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        const isLegacy = !weekKey || weekKey < '2026-11-30';
        if (!isLegacy) {
            return Toast.info('Không xóa ca Robot chính thức tại đây; vui lòng thao tác trên Điều phối Robot / Lịch mổ tuần.');
        }
        if (!this.canEditSchedule(weekKey)) return;
        const confirmed = await Confirm.show({
            title: 'Xoá ca mổ Robot',
            message: 'Bạn có chắc chắn muốn xoá ca mổ Robot này?',
            icon: '⚠️',
            type: 'warning',
            confirmText: 'Xoá ca mổ',
            cancelText: 'Huỷ'
        });
        if (!confirmed) return;

        const schedule = this.getScheduleData(weekKey);
        if (!schedule?.robotSurgery) return;

        const robotSurgery = [...schedule.robotSurgery];
        robotSurgery.splice(idx, 1);

        const saved = await this._upsertSchedule(weekKey, dates, { robotSurgery, robotAssistIntent: true });
        if (!saved?.ok) return Toast.error(saved?.errors?.[0]?.message || 'Chưa lưu được lịch Robot.');
        Toast.info('Đã xoá ca mổ Robot.', 'Lịch Robot');
        App.renderCurrentPage();
    },

    _saveRobotToSchedule(weekKey, dates, robotSurgery) {
        return this._upsertSchedule(weekKey, dates, { robotSurgery });
    },

    _collectRobotData() {
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        const schedule = this.getScheduleData(weekKey);
        return schedule?.robotSurgery ? JSON.parse(JSON.stringify(schedule.robotSurgery)) : [];
    },

    async copyFromPrevWeek() {
        if (typeof ScheduleTutorial !== 'undefined') ScheduleTutorial.close({ silent: true });
        const dates = this.getWeekDates(this.weekOffset);
        const weekKey = this.getWeekKey(dates);
        if (!this.canEditSchedule(weekKey)) {
            Toast.warning('🔒 Lịch tuần này đã kết thúc & khóa. Chỉ Super Admin mới được phép chỉnh sửa.');
            return;
        }

        const prevDates = this.getWeekDates(this.weekOffset - 1);
        const prevKey = this.getWeekKey(prevDates);
        const allSchedules = Store.getAll('schedules');
        const prevSchedule = allSchedules.find(s => s.weekKey === prevKey);

        if (!prevSchedule || !prevSchedule.positions) {
            const prevStart = prevDates[0].toLocaleDateString('vi-VN');
            const prevEnd = prevDates[6].toLocaleDateString('vi-VN');
            Toast.warning(`Không có dữ liệu lịch tuần trước (${prevStart} – ${prevEnd}) để sao chép.`);
            return;
        }

        const confirmed = await Confirm.show({
            title: 'Sao chép lịch tuần trước',
            message: 'Sao chép các vị trí linh hoạt từ tuần trước vào tuần này?<br>Các <strong>vị trí trực khoa cố định, phòng khám, lịch mổ Thứ 7, lịch trực Điều dưỡng/Hộ lý và thẻ ghi chú đã có của tuần này</strong> được giữ nguyên; <strong>không sao chép ghi chú nghỉ phép tuần cũ</strong>.',
            icon: '📋',
            type: 'warning',
            confirmText: 'Sao chép lịch',
            cancelText: 'Huỷ'
        });
        if (!confirmed) return;

        this.pushUndoState();

        const existingSchedule = this.getScheduleData(weekKey);
        const existingNotesState = this._getEffectiveNotesState(weekKey, existingSchedule);
        const copiedNoteItems = Array.isArray(existingNotesState.noteItems) ? existingNotesState.noteItems : [];
        const copiedFreeNotes = typeof existingNotesState.freeNotes === 'string' ? existingNotesState.freeNotes : '';
        const copiedNotes = this._compileScheduleNotes(copiedNoteItems, copiedFreeNotes);

        const copiedPositions = JSON.parse(JSON.stringify(prevSchedule.positions));
        const copiedRobot = weekKey >= '2026-11-30'
            ? (existingSchedule?.robotSurgery || [])
            : (prevSchedule.robotSurgery ? JSON.parse(JSON.stringify(prevSchedule.robotSurgery)) : []);

        // Giữ nguyên lịch trực Điều dưỡng & Hộ lý hiện có của tuần đích (không sao chép từ tuần cũ, không xóa của ĐD Trưởng)
        if (weekKey >= '2026-08-10') {
            copiedPositions.trucDD = existingSchedule?.positions?.trucDD ? JSON.parse(JSON.stringify(existingSchedule.positions.trucDD)) : {};
            copiedPositions.trucHL = existingSchedule?.positions?.trucHL ? JSON.parse(JSON.stringify(existingSchedule.positions.trucHL)) : {};
        }

        // FEAT-362: Loại bỏ nhân sự hỗ trợ (excludeFromSchedule / BS Tú id=50) khi sao chép lịch từ tuần trước
        const excludedIds = new Set([50]);
        (Store.getAll('staff') || []).forEach(st => {
            if (st && st.excludeFromSchedule === true) excludedIds.add(Number(st.id));
        });
        Object.keys(copiedPositions).forEach(pk => {
            const grp = copiedPositions[pk];
            if (!grp || typeof grp !== 'object') return;
            Object.keys(grp).forEach(ck => {
                if (excludedIds.has(parseInt(grp[ck], 10))) delete grp[ck];
            });
        });

        // Bảo vệ & áp dụng đồng bộ các vị trí cố định qua SSoT _buildFixedPositionsForWeek(weekKey)
        if (weekKey >= '2026-08-03') {
            const fixed = this._buildFixedPositionsForWeek(weekKey);
            copiedPositions.trucBCN = { ...(fixed.trucBCN || {}) };
            copiedPositions.trucKhoa = { ...(copiedPositions.trucKhoa || {}), ...(fixed.trucKhoa || {}) };
            copiedPositions.sieuAm = { ...(fixed.sieuAm || {}) };
            copiedPositions.pkB023 = { ...(fixed.pkB023 || {}) };
            copiedPositions.pkB020 = { ...(fixed.pkB020 || {}) };
            copiedPositions.pkK001 = { ...(fixed.pkK001 || {}) };

            if (!copiedPositions.mo) copiedPositions.mo = {};
            Object.keys(copiedPositions.mo).forEach(k => {
                if (k.startsWith('T7_')) delete copiedPositions.mo[k];
            });
            Object.assign(copiedPositions.mo, fixed.mo || {});

            // Gỡ các ô mổ linh hoạt (slot >= 1 T2–T6) nếu BS đó trùng Trực khoa cố định cùng ngày (vd BS Phú trực T5)
            DAYS.slice(0, 5).forEach(dayKey => {
                const tkSet = new Set();
                for (let sl = 0; sl < 4; sl++) {
                    const sid = parseInt(copiedPositions.trucKhoa[`${dayKey}_${sl}`], 10);
                    if (sid > 0) tkSet.add(sid);
                }
                for (let sl = 1; sl < 12; sl++) {
                    const ck = `${dayKey}_${sl}`;
                    const mid = parseInt(copiedPositions.mo[ck], 10);
                    if (mid > 0 && tkSet.has(mid)) {
                        delete copiedPositions.mo[ck];
                    }
                }
            });
        }

        const saved = await this._upsertSchedule(weekKey, dates, { positions: copiedPositions, notes: copiedNotes, noteItems: copiedNoteItems, freeNotes: copiedFreeNotes, robotSurgery: copiedRobot });
        if (!saved?.ok) {
            return Toast.error(saved?.errors?.[0]?.message || 'Chưa sao chép được lịch tuần.');
        }

        if (!this._isDirtyByWeek) this._isDirtyByWeek = {};
        this._isDirtyByWeek[weekKey] = false;
        if (this._dirtyNotesByWeek) delete this._dirtyNotesByWeek[weekKey];
        if (this._lastKnownPositionsByWeek) delete this._lastKnownPositionsByWeek[weekKey];

        // Re-render to show copied data
        App.renderCurrentPage();
        const copyBtn = document.querySelector('#schedule-page button[onclick*="copyFromPrevWeek"]');
        if (copyBtn && typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.flashCopied === 'function') {
            MotionPrimitives.flashCopied(copyBtn);
        }
        Toast.success('Đã sao chép lịch tuần trước thành công!', 'Sao chép lịch');
    },

    afterRender() {
        // Reset name cache (staff may have changed)
        this._shortNameCache = null;
        // Mark selects that have values
        document.querySelectorAll('.schedule-select').forEach(sel => {
            if (sel.value) sel.classList.add('has-value');
        });
        if (!this._beforeUnloadBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            this._beforeUnloadBound = true;
            window.addEventListener('beforeunload', (e) => {
                if (typeof App !== 'undefined' && App.currentPage === 'schedule' && SchedulePage.hasUnsavedChanges()) {
                    e.preventDefault();
                    e.returnValue = '';
                }
            });
        }
        if (typeof ScheduleTutorial !== 'undefined' && typeof ScheduleTutorial.maybeAutoStart === 'function') {
            ScheduleTutorial.maybeAutoStart();
        }
    },

    // ===== PDF EXPORT =====
    async exportPDF() {
        const btn = document.getElementById('export-pdf-btn');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang xuất...'; }

        // Temporarily disable confirm/alert to prevent html2canvas triggering dialogs
        const origConfirm = window.confirm;
        const origAlert = window.alert;
        window.confirm = () => false;

        try {
            const dates = this.getWeekDates(this.weekOffset);
            const weekKey = this.getWeekKey(dates);
            const schedule = this.getScheduleData(weekKey);
            const staff = Store.getAll('staff');

            // Build standalone HTML page for iframe rendering
            const tableRows = [];
            SCHEDULE_POSITIONS.forEach(pos => {
                for (let slot = 0; slot < pos.slots; slot++) {
                    let row = '<tr>';
                    if (slot === 0) {
                        row += `<td rowspan="${pos.slots}" style="border:1.5px solid #94a3b8;padding:8px 10px;background:${pos.color}15;font-weight:700;color:${pos.color};vertical-align:middle;font-size:13px">${pos.label}</td>`;
                    }
                    dates.forEach((d, dayIdx) => {
                        const dayKey = DAYS[dayIdx];
                        const cellKey = `${dayKey}_${slot}`;
                        const posData = schedule?.positions?.[pos.key];
                        const staffId = (posData && cellKey in posData) ? posData[cellKey] : (this._shouldFallbackToDefaultPos(schedule, pos.key) ? this.getDefaultCellVal(pos.key, cellKey, weekKey) : '');
                        let name = '';
                        if (staffId) {
                            const member = staff.find(s => s.id === parseInt(staffId));
                            if (member) name = this.getShortName(member.id) || member.name.split(' ').pop();
                        }
                        const bg = dayIdx >= 5 ? '#fffbeb' : '#fff';
                        row += `<td style="border:1px solid #cbd5e1;padding:7px 8px;text-align:center;background:${bg};font-size:13px;color:#000;font-weight:600">${name}</td>`;
                    });
                    row += '</tr>';
                    tableRows.push(row);
                }
            });

            const notesState = this._getEffectiveNotesState(weekKey, schedule);
            const notes = this._compileScheduleNotes(notesState.noteItems, notesState.freeNotes);
            const dateRange = `${dates[0].toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })} – ${dates[6].toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;

            const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8">
            <style>*{margin:0;padding:0;box-sizing:border-box}body{background:#fff;font-family:Arial,Helvetica,sans-serif}</style>
            </head><body>
            <div id="capture" style="padding:28px;width:1120px;background:#fff">
                <div style="text-align:center;margin-bottom:18px">
                    <h2 style="font-size:22px;color:#000;font-weight:800">LỊCH PHÂN CÔNG TUẦN</h2>
                    <p data-export-dept-title style="margin:6px 0 0;font-size:14px;color:#222;font-weight:600;white-space:nowrap">Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân</p>
                    <p style="margin:3px 0 0;font-size:15px;color:#000;font-weight:800">${dateRange}</p>
                </div>
                <table style="width:100%;border-collapse:collapse;font-size:13px">
                    <thead><tr>
                        <th style="border:1.5px solid #94a3b8;background:#1e293b;color:#fff;padding:10px 8px;text-align:left;width:120px;font-size:13px;font-weight:700">Vị trí</th>
                        ${dates.map((d, i) => `<th style="border:1.5px solid #94a3b8;background:${i >= 5 ? '#fef3c7' : '#e2e8f0'};padding:10px 6px;text-align:center">
                            <div style="font-weight:700;font-size:13px;color:#000">${DAY_LABELS[i]}</div>
                            <div style="color:#111;font-size:13px;font-weight:700">${d.getDate()}/${d.getMonth() + 1}</div>
                        </th>`).join('')}
                    </tr></thead>
                    <tbody>
                        ${tableRows.join('')}
                        <tr><td colspan="8" style="border:1.5px solid #94a3b8;padding:10px 12px;font-size:12px;color:#111;font-weight:500;vertical-align:top"><strong>Ghi chú:</strong><br>${notes ? notes.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>') : '—'}</td></tr>
                    </tbody>
                </table>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:11px;color:#333">
                    <span>Xuất bởi: ${Auth.getSession()?.name || Auth.getSession()?.username || 'Hệ thống'}</span>
                    <span>Xuất lúc ${new Date().toLocaleTimeString('vi-VN')} — ${new Date().toLocaleDateString('vi-VN')}</span>
                </div>
            </div></body></html>`;

            // Render in isolated iframe (prevents interaction with live DOM)
            const iframe = document.createElement('iframe');
            iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1200px;height:3000px;border:none;opacity:0;pointer-events:none';
            document.body.appendChild(iframe);

            await new Promise((resolve) => {
                iframe.onload = resolve;
                iframe.srcdoc = fullHtml;
            });

            // Wait for fonts/styles to settle
            await new Promise(r => setTimeout(r, 500));

            const captureEl = iframe.contentDocument.getElementById('capture');
            await Utils.loadScript('html2canvas');
            const EXPORT_SCALE = Math.max(Math.ceil(2560 / 1400), 2); // ≥ 2800px (2K) cho template ~1400px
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

            // Add watermark to schedule canvas
            this._addWatermark(canvas);

            // Helper: download image via server
            const downloadImage = async (canvasEl, fname) => {
                const dataUrl = canvasEl.toDataURL('image/png');
                const dlHeaders = { 'Content-Type': 'application/json' };
                const dlToken = (typeof Auth !== 'undefined') ? Auth.getToken() : null;
                if (dlToken) dlHeaders['Authorization'] = 'Bearer ' + dlToken;
                const resp = await fetch('/api/download-image', {
                    method: 'POST',
                    headers: dlHeaders,
                    body: JSON.stringify({ image: dataUrl, filename: fname })
                });
                if (resp.ok) {
                    const blob = await resp.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = fname;
                    a.style.display = 'none';
                    document.body.appendChild(a);
                    a.click();
                    await new Promise(r => setTimeout(r, 500));
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                } else {
                    throw new Error('Server download failed: ' + resp.status);
                }
            };

            // Build filenames
            const pad = n => String(n).padStart(2, '0');
            const d0 = dates[0], d6 = dates[6];
            const startFmt = `${pad(d0.getDate())}-${pad(d0.getMonth() + 1)}`;
            const endFmt = `${pad(d6.getDate())}-${pad(d6.getMonth() + 1)}-${d6.getFullYear()}`;

            // Download schedule image only
            const scheduleFilename = `Phan_cong_tuan_${startFmt}_${endFmt}.png`;
            await downloadImage(canvas, scheduleFilename);
            Toast.success('Đã xuất ảnh lịch phân công tuần thành công!');

        } catch (err) {
            console.error('Export error:', err);
            window.alert = origAlert;
            Toast.error('Lỗi khi xuất ảnh. Vui lòng thử lại.');
        } finally {
            window.confirm = origConfirm;
            window.alert = origAlert;
            if (btn) { btn.disabled = false; btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 18 15 15"/></svg> Xuất lịch tuần`; }
        }
    },

    async exportRobotImage() {
        const btn = document.getElementById('export-robot-btn');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang xuất...'; }

        const origConfirm = window.confirm;
        const origAlert = window.alert;
        window.confirm = () => false;

        try {
            const dates = this.getWeekDates(this.weekOffset);
            const weekKey = this.getWeekKey(dates);
            const schedule = this.getScheduleData(weekKey);
            const resolved = this._resolveWeekRobotRows(schedule, weekKey, dates);
            const robotEntries = resolved.rows;

            if (robotEntries.length === 0) {
                Toast.warning('Chưa có lịch mổ Robot tuần này để xuất.');
                return;
            }

            const dateRange = `${dates[0].toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })} – ${dates[6].toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
            const escH = (v) => Utils.escapeHtml(v == null ? '' : String(v));
            const capWidth = resolved.isLegacy ? 800 : 1240;
            const ROBOT_SCALE = resolved.isLegacy ? Math.max(Math.ceil(2560 / 800), 4) : 2;

            let robotHtml;
            if (resolved.isLegacy) {
                const robotRows = robotEntries.map(entry => {
                    const dayDate = new Date(entry.day + 'T00:00:00');
                    const dayIdx = dates.findIndex(d => SchedulePage._localDateStr(d) === entry.day);
                    const dayLabel = dayIdx >= 0 ? DAY_LABELS[dayIdx] : '';
                    const docs = [0, 1, 2].map(slot => entry.doctors?.[slot] ? (this.getShortName(entry.doctors[slot]) || '—') : '—');
                    return `<tr>
                        <td style="border:1px solid #cbd5e1;padding:8px 12px;font-size:12px;color:#334155">${dayLabel}, ${dayDate.getDate()}/${dayDate.getMonth() + 1}</td>
                        <td style="border:1px solid #cbd5e1;padding:8px 12px;font-size:12px;color:#334155;text-align:center">Ca ${entry.session}</td>
                        <td style="border:1px solid #cbd5e1;padding:8px 12px;font-size:12px;color:#334155;text-align:center">${escH(docs[0])}</td>
                        <td style="border:1px solid #cbd5e1;padding:8px 12px;font-size:12px;color:#334155;text-align:center">${escH(docs[1])}</td>
                        <td style="border:1px solid #cbd5e1;padding:8px 12px;font-size:12px;color:#334155;text-align:center">${escH(docs[2])}</td>
                    </tr>`;
                }).join('');
                robotHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>*{margin:0;padding:0;box-sizing:border-box}body{background:#fff;font-family:Arial,Helvetica,sans-serif}</style></head><body>
                <div id="capture" style="padding:28px;width:800px;background:#fff">
                    <div style="text-align:center;margin-bottom:18px">
                        <h2 style="font-size:20px;color:#1e293b">LỊCH PHỤ MỔ ROBOT</h2>
                        <p data-export-dept-title style="margin:6px 0 0;font-size:14px;color:#64748b;white-space:nowrap">Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân</p>
                        <p style="margin:3px 0 0;font-size:14px;color:#334155;font-weight:600">${escH(dateRange)}</p>
                    </div>
                    <table style="width:100%;border-collapse:collapse;font-size:12px">
                        <thead><tr>
                            <th style="border:1.5px solid #94a3b8;background:#1e293b;color:#fff;padding:10px 12px;text-align:left">Ngày mổ</th>
                            <th style="border:1.5px solid #94a3b8;background:#1e293b;color:#fff;padding:10px 8px;text-align:center;width:70px">Ca</th>
                            <th style="border:1.5px solid #94a3b8;background:#e2e8f0;padding:10px 8px;text-align:center">BS phụ 1</th>
                            <th style="border:1.5px solid #94a3b8;background:#e2e8f0;padding:10px 8px;text-align:center">BS phụ 2</th>
                            <th style="border:1.5px solid #94a3b8;background:#e2e8f0;padding:10px 8px;text-align:center">BS phụ 3</th>
                        </tr></thead>
                        <tbody>${robotRows}</tbody>
                    </table>
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:10px;color:#94a3b8">
                        <span>Xuất bởi: ${escH(Auth.getSession()?.name || Auth.getSession()?.username || 'Hệ thống')}</span>
                        <span>Xuất lúc ${new Date().toLocaleTimeString('vi-VN')} — ${new Date().toLocaleDateString('vi-VN')}</span>
                    </div>
                </div></body></html>`;
            } else {
                const robotRows = robotEntries.map((entry, idx) => {
                    const dayDate = new Date(entry.day + 'T00:00:00');
                    const dayIdx = dates.findIndex(d => SchedulePage._localDateStr(d) === entry.day);
                    const dayLabel = dayIdx >= 0 ? DAY_LABELS[dayIdx] : '';
                    const docs = [0, 1, 2, 3].map(slot => entry.doctors?.[slot] ? (this.getShortName(entry.doctors[slot]) || '—') : '—');
                    const sysBase = entry.robotSystem === 'D' ? 'Da Vinci (D · lịch sử)' : 'Hinotori (H)';
                    const slotTxt = entry.caseSlot || `Ca ${entry.session || 1}`;
                    const sysLabel = `${sysBase} · ${slotTxt}`;
                    const sysBg = entry.robotSystem === 'D' ? '#FEF3C7' : '#DBEAFE';
                    const sysColor = entry.robotSystem === 'D' ? '#92400E' : '#1E40AF';
                    const patHtml = `<strong>${escH(Utils.normalizePatientName(entry.patientName || ''))}</strong>${entry.birthYear ? ` (${escH(entry.birthYear)})` : ''}`;
                    const clinHtml = `${entry.diagnosis ? `<div style="font-weight:600;color:#0f172a">${escH(entry.diagnosis)}</div>` : ''}${entry.method ? `<div style="color:#475569;margin-top:2px">${escH(entry.method)}</div>` : ''}`;
                    const mainDoc = entry.mainSurgeon ? (this.getShortName(entry.mainSurgeon) || '—') : '—';
                    const rowBg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
                    return `<tr style="background:${rowBg}">
                        <td style="border:1px solid #cbd5e1;padding:9px 10px;font-size:12px;color:#0f172a;font-weight:700;white-space:nowrap">${escH(dayLabel)}, ${String(dayDate.getDate()).padStart(2,'0')}/${String(dayDate.getMonth() + 1).padStart(2,'0')}</td>
                        <td style="border:1px solid #cbd5e1;padding:9px 8px;font-size:11.5px;text-align:center;white-space:nowrap"><span style="display:inline-block;padding:3px 8px;border-radius:999px;background:${sysBg};color:${sysColor};font-weight:700">${escH(sysLabel)}</span></td>
                        <td style="border:1px solid #cbd5e1;padding:9px 10px;font-size:12px;color:#0f172a">${patHtml}</td>
                        <td style="border:1px solid #cbd5e1;padding:9px 10px;font-size:11.5px;line-height:1.4">${clinHtml}</td>
                        <td style="border:1px solid #cbd5e1;padding:9px 8px;font-size:12px;font-weight:700;color:#1D2357;text-align:center">${escH(mainDoc)}</td>
                        <td style="border:1px solid #cbd5e1;padding:9px 8px;font-size:12px;font-weight:600;color:#0f172a;text-align:center">${escH(docs[0])}</td>
                        <td style="border:1px solid #cbd5e1;padding:9px 8px;font-size:12px;font-weight:600;color:#0f172a;text-align:center">${escH(docs[1])}</td>
                        <td style="border:1px solid #cbd5e1;padding:9px 8px;font-size:12px;font-weight:600;color:#0f172a;text-align:center">${escH(docs[2])}</td>
                        <td style="border:1px solid #cbd5e1;padding:9px 8px;font-size:12px;font-weight:600;color:#0f172a;text-align:center">${escH(docs[3])}</td>
                    </tr>`;
                }).join('');
                robotHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>*{margin:0;padding:0;box-sizing:border-box}body{background:#fff;font-family:Arial,Helvetica,sans-serif}</style></head><body>
                <div id="capture" style="padding:28px;width:1240px;background:#ffffff">
                    <div style="background:linear-gradient(135deg,#0C1022 0%,#1D2357 100%);color:#ffffff;padding:18px 22px;border-radius:12px;display:flex;justify-content:space-between;align-items:center;gap:20px;margin-bottom:16px">
                        <div style="flex:0 0 auto">
                            <h2 style="font-size:20px;font-weight:800;letter-spacing:0.3px">LỊCH MỔ ROBOT &amp; Ê-KÍP PHẪU THUẬT</h2>
                            <p data-export-dept-title style="margin:4px 0 0;font-size:13px;color:#cbd5e1;white-space:nowrap">Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân</p>
                        </div>
                        <div style="background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.28);padding:8px 14px;border-radius:8px;font-size:13px;font-weight:700;white-space:nowrap;flex-shrink:0">
                            Tuần: ${escH(dateRange)} · ${robotEntries.length} ca
                        </div>
                    </div>
                    <table style="width:100%;border-collapse:collapse;font-size:12px">
                        <thead><tr>
                            <th style="border:1.5px solid #94a3b8;background:#0C1022;color:#fff;padding:10px;text-align:left;width:105px">Ngày mổ</th>
                            <th style="border:1.5px solid #94a3b8;background:#0C1022;color:#fff;padding:10px 8px;text-align:center;width:155px">Hệ thống &amp; Ca</th>
                            <th style="border:1.5px solid #94a3b8;background:#0C1022;color:#fff;padding:10px;text-align:left;width:175px">Bệnh nhân (NS)</th>
                            <th style="border:1.5px solid #94a3b8;background:#0C1022;color:#fff;padding:10px;text-align:left">Chẩn đoán / PP mổ</th>
                            <th style="border:1.5px solid #94a3b8;background:#1D2357;color:#fff;padding:10px 8px;text-align:center;width:90px">PTV chính</th>
                            <th style="border:1.5px solid #94a3b8;background:#e2e8f0;color:#0f172a;padding:10px 8px;text-align:center;width:85px">Phụ 1</th>
                            <th style="border:1.5px solid #94a3b8;background:#e2e8f0;color:#0f172a;padding:10px 8px;text-align:center;width:85px">Phụ 2</th>
                            <th style="border:1.5px solid #94a3b8;background:#e2e8f0;color:#0f172a;padding:10px 8px;text-align:center;width:85px">Phụ 3</th>
                            <th style="border:1.5px solid #94a3b8;background:#e2e8f0;color:#0f172a;padding:10px 8px;text-align:center;width:85px">Phụ 4</th>
                        </tr></thead>
                        <tbody>${robotRows}</tbody>
                    </table>
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:11px;color:#64748b">
                        <span>Xuất bởi: ${escH(Auth.getSession()?.name || Auth.getSession()?.username || 'Hệ thống')}</span>
                        <span>Lưu hành nội bộ Khoa PTĐTT · Xuất lúc ${new Date().toLocaleTimeString('vi-VN')} — ${new Date().toLocaleDateString('vi-VN')}</span>
                    </div>
                </div></body></html>`;
            }

            const iframe = document.createElement('iframe');
            iframe.style.cssText = `position:fixed;top:-9999px;left:-9999px;width:${capWidth + 100}px;height:1500px;border:none;opacity:0;pointer-events:none`;
            document.body.appendChild(iframe);
            await new Promise(resolve => { iframe.onload = resolve; iframe.srcdoc = robotHtml; });
            await new Promise(r => setTimeout(r, 500));

            await Utils.loadScript('html2canvas');
            const robotCanvas = await html2canvas(iframe.contentDocument.getElementById('capture'), {
                scale: ROBOT_SCALE,
                useCORS: true,
                backgroundColor: '#ffffff',
                logging: false,
                letterRendering: true,
                allowTaint: false,
                imageTimeout: 15000,
                windowWidth: capWidth + 40,
                windowHeight: iframe.contentDocument.getElementById('capture').scrollHeight + 100
            });
            document.body.removeChild(iframe);

            this._addWatermark(robotCanvas);

            const pad = n => String(n).padStart(2, '0');
            const d0 = dates[0], d6 = dates[6];
            const startFmt = `${pad(d0.getDate())}-${pad(d0.getMonth() + 1)}`;
            const endFmt = `${pad(d6.getDate())}-${pad(d6.getMonth() + 1)}-${d6.getFullYear()}`;
            const robotFilename = `Lich_mo_robot_${startFmt}_${endFmt}.png`;

            const dataUrl = robotCanvas.toDataURL('image/png');
            const dlHeaders = { 'Content-Type': 'application/json' };
            const dlToken = (typeof Auth !== 'undefined') ? Auth.getToken() : null;
            if (dlToken) dlHeaders['Authorization'] = 'Bearer ' + dlToken;
            const resp = await fetch('/api/download-image', {
                method: 'POST',
                headers: dlHeaders,
                body: JSON.stringify({ image: dataUrl, filename: robotFilename })
            });
            if (resp.ok) {
                const blob = await resp.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = robotFilename;
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                await new Promise(r => setTimeout(r, 500));
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                Toast.success('Đã xuất ảnh lịch mổ Robot thành công!');
            } else {
                throw new Error('Server download failed: ' + resp.status);
            }
        } catch (err) {
            console.error('Export Robot Image error:', err);
            Toast.error('Lỗi khi xuất ảnh lịch mổ Robot.');
        } finally {
            window.confirm = origConfirm;
            window.alert = origAlert;
            if (btn) { btn.disabled = false; btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 18 15 15"/></svg> Xuất lịch mổ robot`; }
        }
    },

    // Add watermark to any canvas (used for schedule + robot surgery exports)
    _addWatermark(canvas) {
        Utils.applyExportWatermark(canvas);
    }
};
