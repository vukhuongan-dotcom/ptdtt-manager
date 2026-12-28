// ===== SURGERY STATS — TAB 2: HỒ SƠ & SO SÁNH BÁC SĨ (DOCTOR/RADAR MODULE) =====
// Extracted verbatim from js/surgery-stats.js in Pha 0 (FEAT-377).
(function() {
    if (typeof SurgeryStatsPage === 'undefined') return;

    Object.assign(SurgeryStatsPage, {
    logbookPage: 1,
    logbookPageSize: 25,
    logbookExpanded: false,
    _radarDrillCache: null,

    _esc(val) {
        return (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(val) : String(val == null ? '' : val);
    },

    _normalizeDegreeText(text) {
        return String(text || '')
            .replace(/\bBSCK2\b/gi, 'BSCKII')
            .replace(/\bBSCK1\b/gi, 'BSCKI')
            .replace(/\bCK2\b/gi, 'CKII')
            .replace(/\bCK1\b/gi, 'CKI')
            .trim();
    },

    _getSurgeonRobotInfo(doc, profile) {
        const sid = doc ? Number(doc.id) : NaN;
        let certified = Boolean(doc && (doc.robotCertified || doc.isRobotCertified));
        if (!certified && Number.isFinite(sid) && typeof SurgeryPage !== 'undefined' && typeof SurgeryPage._getRobotCertifiedSet === 'function') {
            try {
                certified = SurgeryPage._getRobotCertifiedSet().has(sid);
            } catch (_) {
                certified = false;
            }
        }
        const robotCases = profile ? (Number(profile.robotCases) || 0) : 0;
        const typeRobot = profile ? (Number(profile.typeRobot) || 0) : 0;
        return { certified, robotCases, typeRobot };
    },

    _renderDoctorHeroCard(p1, p2, allDocs, colLabel) {
        const esc = (v) => this._esc(v);
        const doc = p1.doctor || {};
        const isDeptTotal = doc.id === 'dept_total';
        const isDeptAvg = doc.id === 'dept_avg';
        const periodLabel = this.getPeriodLabel();
        const hasCompare = !!(p2 && p2.doctor);

        if (isDeptTotal || isDeptAvg) {
            const attendingCount = allDocs.filter(d => d.cohortType === 'internal_attending').length;
            const traineeCount = allDocs.filter(d => d.cohortType === 'internal_trainee').length;
            const externalCount = allDocs.filter(d => d.cohortType === 'external').length;
            const eligibleTotal = allDocs.filter(d => !d.isDeparted).length;
            const heroTitle = isDeptTotal
                ? 'Toàn Khoa Phẫu Thuật Đại Trực Tràng'
                : 'Đối Chuẩn Trung Bình Khoa';
            const heroSub = isDeptAvg
                ? `Chuẩn đối sánh trên ${p1.benchmarkDocCount || 0}/${attendingCount} bác sĩ cơ hữu có ca mổ chính trong kỳ`
                : `Tổng hợp khối lượng và cơ cấu 6 trục năng lực lâm sàng từ ${eligibleTotal} bác sĩ đủ điều kiện`;
            const iconName = isDeptTotal ? 'bar-chart' : 'target';
            return `
            <section class="sstats-doc-hero is-dept" aria-label="Tóm tắt hồ sơ toàn khoa">
                <div class="sstats-doc-hero-main">
                    <div class="sstats-doc-hero-emblem" aria-hidden="true">${this._ico(iconName, 26)}</div>
                    <div class="sstats-doc-hero-info">
                        <div class="sstats-doc-hero-name-row">
                            <h2 class="sstats-doc-hero-name">${esc(heroTitle)}</h2>
                            <span class="sstats-doc-hero-pill is-period">${esc(periodLabel)}</span>
                        </div>
                        <p class="sstats-doc-hero-sub">${esc(heroSub)}</p>
                        <div class="sstats-doc-hero-pills">
                            <span class="sstats-doc-hero-pill is-rank">${attendingCount} BS cơ hữu</span>
                            ${traineeCount > 0 ? `<span class="sstats-doc-hero-pill">${traineeCount} BS học viên / BSNT</span>` : ''}
                            ${externalCount > 0 ? `<span class="sstats-doc-hero-pill">${externalCount} BS ngoài khoa</span>` : ''}
                            ${hasCompare ? `<span class="sstats-doc-hero-pill is-compare">Đang so sánh: ${esc(p2.doctor.name || '')}</span>` : ''}
                        </div>
                    </div>
                </div>
                <div class="sstats-doc-hero-stat">
                    <span class="sstats-doc-hero-stat-label">${isDeptAvg ? 'Trung bình / BS' : 'Tổng ca hoàn thành'}</span>
                    <strong class="sstats-doc-hero-stat-val">${isDeptAvg ? p1.total.toFixed(1) : p1.total}</strong>
                    <span class="sstats-doc-hero-stat-meta">${p1.misPct.toFixed(1)}% MIS · ${p1.robotCases || 0} ca Robot</span>
                </div>
            </section>`;
        }

        const sid = Number(doc.id);
        const rawName = doc.name || `Bác sĩ #${doc.id}`;
        const degreeRaw = this._normalizeDegreeText(doc.degree || '');
        const normName = this._normalizeDegreeText(rawName);
        const displayTitle = (degreeRaw && !normName.toUpperCase().includes(degreeRaw.toUpperCase()))
            ? `${degreeRaw}. ${normName}`
            : normName;
        const initials = (typeof Utils !== 'undefined' && Utils.getInitials)
            ? Utils.getInitials(rawName)
            : rawName.split(/\s+/).filter(Boolean).slice(-2).map(w => w[0]).join('').toUpperCase();
        const avatarBg = (typeof Utils !== 'undefined' && Utils.safeAvatarColor)
            ? Utils.safeAvatarColor(doc.color || '#1D2357')
            : '#1D2357';
        const hasPhoto = !doc.isDeparted && !doc.isExternal && Number.isFinite(sid)
            && (typeof STAFF_PHOTO_IDS !== 'undefined') && STAFF_PHOTO_IDS.has(sid);
        const photoVer = (typeof window !== 'undefined' && window.REQUIRED_VER) ? `?v=${encodeURIComponent(window.REQUIRED_VER)}` : '';
        const avatarHtml = hasPhoto
            ? `<div class="sstats-doc-hero-avatar">
                   <img src="img/staff/${sid}.webp${photoVer}" alt="${esc(displayTitle)}" width="64" height="64" loading="eager" class="sstats-doc-hero-img" onerror="this.style.display='none';var fb=this.nextElementSibling;if(fb){fb.style.display='flex';}">
                   <span class="sstats-doc-hero-fallback" style="display:none;background:${avatarBg}" aria-hidden="true">${esc(initials)}</span>
               </div>`
            : `<div class="sstats-doc-hero-avatar">
                   <span class="sstats-doc-hero-fallback${doc.isDeparted ? ' is-departed' : ''}" style="background:${avatarBg}" aria-hidden="true">${esc(initials)}</span>
               </div>`;

        const cleanColLabel = (colLabel && colLabel !== '—') ? String(colLabel).trim() : '';
        const robotInfo = this._getSurgeonRobotInfo(doc, p1);
        const hasRobotCol = cleanColLabel.toLowerCase().includes('robot');
        const showRobotPill = robotInfo.certified || hasRobotCol || robotInfo.robotCases > 0 || robotInfo.typeRobot > 0;
        const robotLabel = (robotInfo.certified || hasRobotCol)
            ? `Robot · Chứng nhận${robotInfo.robotCases > 0 ? ` (${robotInfo.robotCases} ca)` : ''}`
            : `Robot: ${robotInfo.robotCases || robotInfo.typeRobot} ca`;
        const scopeLabel = this.roleScope === 'assist' ? 'Phụ mổ' : (this.roleScope === 'all' ? 'Tất cả tham gia' : 'Mổ chính');
        const roleLabel = doc.role || (doc.isExternal ? 'Bác sĩ ngoài khoa' : 'Phẫu thuật viên');

        return `
        <section class="sstats-doc-hero" aria-label="Hồ sơ phẫu thuật viên">
            <div class="sstats-doc-hero-main">
                ${avatarHtml}
                <div class="sstats-doc-hero-info">
                    <div class="sstats-doc-hero-name-row">
                        <h2 class="sstats-doc-hero-name">${esc(displayTitle)}</h2>
                        <span class="sstats-doc-hero-pill is-period">${esc(periodLabel)}</span>
                    </div>
                    <p class="sstats-doc-hero-sub">${esc(roleLabel)}</p>
                    <div class="sstats-doc-hero-pills">
                        ${cleanColLabel ? `<span class="sstats-doc-hero-pill is-rank">${esc(cleanColLabel)}</span>` : ''}
                        ${showRobotPill ? `<span class="sstats-doc-hero-pill is-robot">${this._ico('award', 13)} ${esc(robotLabel)}</span>` : ''}
                        ${doc.isExternal ? '<span class="sstats-doc-hero-pill is-warn">BS ngoài khoa</span>' : ''}
                        ${doc.isDeparted ? '<span class="sstats-doc-hero-pill is-muted">Đã chuyển / nghỉ</span>' : ''}
                        <span class="sstats-doc-hero-pill">Vai trò: ${esc(scopeLabel)}</span>
                        ${hasCompare ? `<span class="sstats-doc-hero-pill is-compare">Đang so sánh: ${esc(p2.doctor.name || '')}</span>` : ''}
                    </div>
                </div>
            </div>
            <div class="sstats-doc-hero-stat">
                <span class="sstats-doc-hero-stat-label">${esc(scopeLabel)}</span>
                <strong class="sstats-doc-hero-stat-val">${p1.total}</strong>
                <span class="sstats-doc-hero-stat-meta">${p1.misPct.toFixed(1)}% MIS · Phụ: ${p1.assistOnlyCount || 0}</span>
            </div>
        </section>`;
    },

    openRadarDrill(key) {
        const entry = this._radarDrillCache && this._radarDrillCache[key];
        if (!entry || typeof this.openCaseListSheet !== 'function') return;
        this.openCaseListSheet(entry);
    },

    setLogbookPage(page) {
        const p = Math.max(1, parseInt(page, 10) || 1);
        this.logbookPage = p;
        this.showAllLogbookCases = false;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
            const el = document.getElementById('sstats-logbook-section');
            if (el && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }
    },

    setLogbookPageSize(size) {
        const n = parseInt(size, 10);
        this.logbookPageSize = [25, 50, 100].includes(n) ? n : 25;
        this.logbookPage = 1;
        this.showAllLogbookCases = false;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    _renderTab_radar(surgeries, allDocs) {
        return this._renderRadarDashboard(surgeries, allDocs);
    },

    _afterRenderTab_radar() {},

    _exportItems_radar() {
        const isIndividual = this.primaryDoctorId !== 'dept_total' && this.primaryDoctorId !== 'dept_avg';
        const summaryBtn = isIndividual
            ? `<button id="sstats-export-profile-summary-btn" type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();SurgeryStatsPage.exportProfileSummaryImage()" title="Xuất ảnh tóm tắt hồ sơ bác sĩ dọc 4:5 (2160×2700) gửi Zalo">
            ${this._ico('camera', 15)}<span>Ảnh tóm tắt (Zalo)</span>
        </button>`
            : '';
        return `${summaryBtn}<button id="sstats-export-profile-btn" type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();SurgeryStatsPage.exportProfileImage('appendix')" title="Xuất phụ lục chi tiết hồ sơ phẫu thuật viên khổ A4 (2480×3508)">
            ${this._ico('printer', 15)}<span>Phụ lục chi tiết (in A4)</span>
        </button>`;
    },

    toggleLogbookExpanded(forceState) {
        this.logbookExpanded = (typeof forceState === 'boolean') ? forceState : !this.logbookExpanded;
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
        this.logbookPage = 1;
        this.logbookExpanded = false;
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
        this.logbookPage = 1;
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
        this.logbookPage = 1;
        if (axis !== 'all') {
            this.logbookExpanded = true;
        }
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
        this.logbookPage = 1;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    setLogbookFilterApproach(app) {
        this.logbookFilterApproach = app;
        this.logbookPage = 1;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    setLogbookFilterType(type) {
        this.logbookFilterType = type;
        this.logbookPage = 1;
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
        this.logbookPage = 1;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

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

        const esc = (v) => this._esc(v);
        const name1 = (p1 && p1.doctor && p1.doctor.name) || 'Bác sĩ 1';
        const name2 = (p2 && p2.doctor && p2.doctor.name) || 'Bác sĩ 2';
        const shortName1 = name1.split(' ').pop();
        const shortName2 = name2.split(' ').pop();
        const periodLabel = this.getPeriodLabel();

        const totalDiff = hasCompare ? (p1.total - p2.total) : 0;
        const totalPctDiff = (hasCompare && p2.total > 0) ? Math.round(((totalDiff / p2.total) * 100) * 10) / 10 : 0;
        const futureCount = this.getScheduledFutureCount();

        const isIndividual = p1.doctor.id !== 'dept_total' && p1.doctor.id !== 'dept_avg';
        const colLabel = (isIndividual && typeof this._getSurgeonColumnShortLabel === 'function')
            ? this._getSurgeonColumnShortLabel(p1.doctor.id)
            : '';

        // Cache exact drill-down case sets for KPI cards and 6-axis matrix rows
        const p1Cases = Array.isArray(p1.cases) ? p1.cases : [];
        const p1MisList = p1Cases.filter(s => {
            const a = SurgeryMetrics.resolveApproach(s);
            return a === 'noisoi' || a === 'robot';
        });
        const p1DurList = p1Cases.filter(s => s && parseInt(s.duration, 10) > 0);
        const p1ReqRobotList = p1Cases.filter(s => {
            const t = SurgeryMetrics.resolveSurgeryType(s);
            return t === 'yeucau' || t === 'robot';
        });
        const scopeText = p1.doctor.id === 'dept_avg'
            ? 'Nhóm BS cơ hữu mổ chính'
            : (p1.doctor.id === 'dept_total' ? 'Toàn khoa (mổ chính)' : (this.roleScope === 'assist' ? 'Phụ mổ' : (this.roleScope === 'all' ? 'Tất cả tham gia' : 'Mổ chính')));
        const drillCache = {
            kpi_total: {
                title: `Tổng ca phẫu thuật — ${name1}`,
                subtitle: `${periodLabel} · ${scopeText} · ${p1Cases.length} ca`,
                cases: p1Cases
            },
            kpi_mis: {
                title: `Ca Xâm lấn tối thiểu (MIS) — ${name1}`,
                subtitle: `${periodLabel} · Nội soi + Robot · ${p1MisList.length} ca (${p1.misPct.toFixed(1)}%)`,
                cases: p1MisList
            },
            kpi_dur: {
                title: `Ca có ghi nhận thời lượng — ${name1}`,
                subtitle: `${periodLabel} · Mẫu ${p1DurList.length}/${p1.totalRaw} · Trung vị ${p1.validDurCount > 0 ? `${p1.medianDur || p1.meanDur} phút` : '—'}`,
                cases: p1DurList
            },
            kpi_type: {
                title: `Ca Yêu cầu & Robot — ${name1}`,
                subtitle: `${periodLabel} · Yêu cầu: ${p1.rawTypeBreakdown ? p1.rawTypeBreakdown.yeucau : p1.electiveReq} · Robot: ${p1.rawTypeBreakdown ? p1.rawTypeBreakdown.robot : (p1.typeRobot || 0)}`,
                cases: p1ReqRobotList
            },
            axis_unclassified: {
                title: `Chưa phân loại / Ngoại khoa khác — ${name1}`,
                subtitle: `${periodLabel} · ${scopeText} · ${(p1.unclassifiedDetails || []).length} ca`,
                cases: p1.unclassifiedDetails || []
            }
        };
        Object.keys(this.CLINICAL_AXES).forEach(k => {
            const axCases = (p1.axisDetails && Array.isArray(p1.axisDetails[k])) ? p1.axisDetails[k] : [];
            drillCache[`axis_${k}`] = {
                title: `${this.CLINICAL_AXES[k].label} — ${name1}`,
                subtitle: `${periodLabel} · ${scopeText} · ${axCases.length} ca (${(p1.axisPct[k] || 0).toFixed(1)}%)`,
                cases: axCases
            };
        });
        this._radarDrillCache = drillCache;

        const kpiKeyHandler = (key) => `if(event.key==='Enter'||event.key===' '){event.preventDefault();SurgeryStatsPage.openRadarDrill('${key}');}`;

        return `
        ${futureCount > 0 ? `
        <div class="sstats-future-notice">
            <span class="sstats-future-icon">⏳</span>
            <span>Có <strong>${futureCount} ca mổ dự kiến</strong> (ngày mổ sau hôm nay) được ghi nhận trong hệ thống nhưng không tính vào số liệu hoàn thành.</span>
        </div>
        ` : ''}

        <!-- SURGEON PROFILE HERO CARD -->
        ${this._renderDoctorHeroCard(p1, p2, allDocs, colLabel)}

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
                    <div class="sstats-doc-box-badge is-primary-badge">Bác sĩ 1 (Màu Xanh Navy)</div>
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
                    <div class="sstats-doc-box-badge ${hasCompare ? 'is-compare-active' : 'is-compare-empty'}">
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
                ${isIndividual ? `
                <span class="sstats-role-scope-title">Vai trò thống kê:</span>
                <div class="sstats-role-scope-tabs">
                    <button type="button" class="sstats-role-scope-btn ${this.roleScope === 'main' ? 'active' : ''}" onclick="SurgeryStatsPage.setRoleScope('main')">
                        Mổ chính (${p1.mainCount || p1.total})
                    </button>
                    <button type="button" class="sstats-role-scope-btn ${this.roleScope === 'assist' ? 'active' : ''}" onclick="SurgeryStatsPage.setRoleScope('assist')">
                        Phụ mổ (${p1.assistOnlyCount || 0})
                    </button>
                    <button type="button" class="sstats-role-scope-btn ${this.roleScope === 'all' ? 'active' : ''}" onclick="SurgeryStatsPage.setRoleScope('all')">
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

        <!-- KPI METRICS (SIDE-BY-SIDE OR SINGLE) — CLICK TO DRILL DOWN -->
        <div class="sstats-compare-kpi-grid ${hasCompare ? '' : 'is-single'}">
            <!-- KPI 1: Tổng ca mổ -->
            <div class="card sstats-compare-kpi-card is-drillable" role="button" tabindex="0" onclick="SurgeryStatsPage.openRadarDrill('kpi_total')" onkeydown="${kpiKeyHandler('kpi_total')}" title="Nhấn để xem danh sách ${p1Cases.length} ca">
                <div class="sstats-kpi-header">
                    <span class="sstats-kpi-icon">🎯</span>
                    <span class="sstats-kpi-title">${p1.doctor.id === 'dept_avg' ? 'Trung bình ca / BS cơ hữu' : (p1.doctor.id === 'dept_total' ? 'Tổng ca mổ toàn khoa' : (this.roleScope === 'assist' ? 'Tổng ca phụ mổ' : (this.roleScope === 'all' ? 'Tổng ca tham gia' : 'Tổng ca mổ chính')))}</span>
                    <span class="sstats-kpi-drill-hint" aria-hidden="true">↗</span>
                </div>
                ${hasCompare ? `
                <div class="sstats-kpi-values">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num" data-mp-num-key="sstats:cmp-total-p1" data-mp-value="${p1.total}" data-mp-decimals="${p1.doctor.id === 'dept_avg' ? 1 : 0}">${p1.doctor.id === 'dept_avg' ? p1.total.toFixed(1) : p1.total}</span>
                        <span class="sstats-kpi-sub">${esc(shortName1)}</span>
                    </div>
                    <div class="sstats-kpi-divider"></div>
                    <div class="sstats-kpi-val sstats-val-compare">
                        <span class="sstats-kpi-num" data-mp-num-key="sstats:cmp-total-p2" data-mp-value="${p2.total}" data-mp-decimals="${p2.doctor.id === 'dept_avg' ? 1 : 0}">${p2.doctor.id === 'dept_avg' ? p2.total.toFixed(1) : p2.total}</span>
                        <span class="sstats-kpi-sub">${esc(shortName2)}</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta ${totalDiff >= 0 ? 'positive' : 'negative'}">
                    ${totalDiff >= 0 ? `▲ +${totalDiff.toFixed(1).replace(/\.0$/, '')}` : `▼ ${totalDiff.toFixed(1).replace(/\.0$/, '')}`} ca (${totalPctDiff >= 0 ? `+${totalPctDiff.toFixed(1)}%` : `${totalPctDiff.toFixed(1)}%`})
                </div>
                ` : `
                <div class="sstats-kpi-values single-val">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num" data-mp-num-key="sstats:cmp-total-p1" data-mp-value="${p1.total}" data-mp-decimals="${p1.doctor.id === 'dept_avg' ? 1 : 0}">${p1.doctor.id === 'dept_avg' ? p1.total.toFixed(1) : p1.total}</span>
                        ${(p1.doctor.id === 'dept_avg' || p1.doctor.id === 'dept_total') ? `<span class="sstats-kpi-sub">${p1.doctor.id === 'dept_avg' ? `Trung bình ${p1.benchmarkDocCount || 0} BS cơ hữu mổ chính` : `Toàn Khoa (${p1.total} ca)`}</span>` : ''}
                    </div>
                </div>
                <div class="sstats-kpi-delta neutral">
                    ${p1.doctor.id === 'dept_avg' ? 'Đối chuẩn trung bình năng lực nội bộ' : (p1.doctor.id === 'dept_total' ? 'Tổng khối lượng mổ toàn khoa' : 'Khối lượng phẫu thuật hoàn thành')}
                </div>
                `}
            </div>

            <!-- KPI 2: Tỷ lệ Nội soi (MIS) -->
            <div class="card sstats-compare-kpi-card is-drillable" role="button" tabindex="0" onclick="SurgeryStatsPage.openRadarDrill('kpi_mis')" onkeydown="${kpiKeyHandler('kpi_mis')}" title="Nhấn để xem danh sách ${p1MisList.length} ca MIS">
                <div class="sstats-kpi-header">
                    <span class="sstats-kpi-icon">🔬</span>
                    <span class="sstats-kpi-title">Tỷ lệ Xâm lấn tối thiểu (MIS)</span>
                    <span class="sstats-kpi-drill-hint" aria-hidden="true">↗</span>
                </div>
                ${hasCompare ? `
                <div class="sstats-kpi-values">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num" data-mp-num-key="sstats:cmp-mis-p1" data-mp-value="${p1.misPct.toFixed(1)}" data-mp-decimals="1" data-mp-suffix="%">${p1.misPct.toFixed(1)}%</span>
                        <span class="sstats-kpi-sub">${p1.misCases} ca (NS: ${p1.noisoiCases} · Rb: ${p1.robotCases})</span>
                    </div>
                    <div class="sstats-kpi-divider"></div>
                    <div class="sstats-kpi-val sstats-val-compare">
                        <span class="sstats-kpi-num" data-mp-num-key="sstats:cmp-mis-p2" data-mp-value="${p2.misPct.toFixed(1)}" data-mp-decimals="1" data-mp-suffix="%">${p2.misPct.toFixed(1)}%</span>
                        <span class="sstats-kpi-sub">${p2.misCases} ca (NS: ${p2.noisoiCases} · Rb: ${p2.robotCases})</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta ${p1.misPct >= p2.misPct ? 'positive' : 'negative'}">
                    ${p1.misPct >= p2.misPct ? `▲ +${(p1.misPct - p2.misPct).toFixed(1)}%` : `▼ -${(p2.misPct - p1.misPct).toFixed(1)}%`}
                </div>
                ` : `
                <div class="sstats-kpi-values single-val">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num" data-mp-num-key="sstats:cmp-mis-p1" data-mp-value="${p1.misPct.toFixed(1)}" data-mp-decimals="1" data-mp-suffix="%">${p1.misPct.toFixed(1)}%</span>
                        <span class="sstats-kpi-sub">${p1.misCases} ca (Nội soi: ${p1.noisoiCases} · Robot: ${p1.robotCases})</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta positive">
                    Mổ mở: ${p1.openCases} ca (${p1.openPct.toFixed(1)}%) · NSTH: ${p1.nsthCases} ca
                </div>
                `}
            </div>

            <!-- KPI 3: Thời lượng phẫu thuật ghi nhận -->
            <div class="card sstats-compare-kpi-card is-drillable" role="button" tabindex="0" onclick="SurgeryStatsPage.openRadarDrill('kpi_dur')" onkeydown="${kpiKeyHandler('kpi_dur')}" title="Nhấn để xem danh sách ${p1DurList.length} ca có ghi nhận thời lượng">
                <div class="sstats-kpi-header">
                    <span class="sstats-kpi-icon">⏱️</span>
                    <span class="sstats-kpi-title">Thời lượng phẫu thuật ghi nhận</span>
                    <span class="sstats-kpi-drill-hint" aria-hidden="true">↗</span>
                </div>
                ${hasCompare ? `
                <div class="sstats-kpi-values">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.validDurCount > 0 ? `<span data-mp-num-key="sstats:cmp-dur-p1" data-mp-value="${p1.medianDur || p1.meanDur}" data-mp-suffix="p">${p1.medianDur || p1.meanDur}p</span>` : '—'}</span>
                        <span class="sstats-kpi-sub">${esc(shortName1)} (Mẫu ${p1.validDurCount}/${p1.totalRaw})</span>
                    </div>
                    <div class="sstats-kpi-divider"></div>
                    <div class="sstats-kpi-val sstats-val-compare">
                        <span class="sstats-kpi-num">${p2.validDurCount > 0 ? `<span data-mp-num-key="sstats:cmp-dur-p2" data-mp-value="${p2.medianDur || p2.meanDur}" data-mp-suffix="p">${p2.medianDur || p2.meanDur}p</span>` : '—'}</span>
                        <span class="sstats-kpi-sub">${esc(shortName2)} (Mẫu ${p2.validDurCount}/${p2.totalRaw})</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta neutral">
                    Trung vị [IQR: ${p1.validDurCount > 0 ? `${p1.iqrDur.q1}–${p1.iqrDur.q3}p` : '—'}] vs [${p2.validDurCount > 0 ? `${p2.iqrDur.q1}–${p2.iqrDur.q3}p` : '—'}]
                </div>
                ` : `
                <div class="sstats-kpi-values single-val">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num">${p1.validDurCount > 0 ? `<span data-mp-num-key="sstats:cmp-dur-p1" data-mp-value="${p1.medianDur || p1.meanDur}" data-mp-suffix="p">${p1.medianDur || p1.meanDur}p</span>` : '—'}</span>
                        <span class="sstats-kpi-sub">${p1.validDurCount > 0 ? `Trung vị [IQR: ${p1.iqrDur.q1}–${p1.iqrDur.q3}p] · TB: ${p1.meanDur}p · Mẫu: ${p1.validDurCount}/${p1.totalRaw} (${p1.validDurCoveragePct}%)` : `Mẫu: 0/${p1.totalRaw} (0%)`}</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta neutral">
                    ĐT-TT: ${p1.colorectalMeanDur > 0 ? `${p1.colorectalMeanDur}p` : '—'} (TV: ${p1.stratifiedDur && p1.stratifiedDur.colorectal && p1.stratifiedDur.colorectal.median ? `${p1.stratifiedDur.colorectal.median}p` : '—'}) · HM-Sàn chậu: ${p1.proctoMeanDur > 0 ? `${p1.proctoMeanDur}p` : '—'} (TV: ${p1.stratifiedDur && p1.stratifiedDur.proctology && p1.stratifiedDur.proctology.median ? `${p1.stratifiedDur.proctology.median}p` : '—'})
                </div>
                `}
            </div>

            <!-- KPI 4: Cơ cấu Phân loại & Robot -->
            <div class="card sstats-compare-kpi-card is-drillable" role="button" tabindex="0" onclick="SurgeryStatsPage.openRadarDrill('kpi_type')" onkeydown="${kpiKeyHandler('kpi_type')}" title="Nhấn để xem danh sách ${p1ReqRobotList.length} ca Yêu cầu &amp; Robot">
                <div class="sstats-kpi-header">
                    <span class="sstats-kpi-icon">📋</span>
                    <span class="sstats-kpi-title">Cơ cấu Phân loại &amp; Robot</span>
                    <span class="sstats-kpi-drill-hint" aria-hidden="true">↗</span>
                </div>
                ${hasCompare ? `
                <div class="sstats-kpi-values">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num" data-mp-num-key="sstats:cmp-yc-p1" data-mp-value="${p1.yeucauPct.toFixed(0)}" data-mp-suffix="%">${p1.yeucauPct.toFixed(0)}%</span>
                        <span class="sstats-kpi-sub">YC: ${p1.electiveReq} · Robot: ${p1.typeRobot || 0}</span>
                    </div>
                    <div class="sstats-kpi-divider"></div>
                    <div class="sstats-kpi-val sstats-val-compare">
                        <span class="sstats-kpi-num" data-mp-num-key="sstats:cmp-yc-p2" data-mp-value="${p2.yeucauPct.toFixed(0)}" data-mp-suffix="%">${p2.yeucauPct.toFixed(0)}%</span>
                        <span class="sstats-kpi-sub">YC: ${p2.electiveReq} · Robot: ${p2.typeRobot || 0}</span>
                    </div>
                </div>
                <div class="sstats-kpi-delta neutral">
                    C.Trình: ${p1.electiveRoutine} vs ${p2.electiveRoutine} · Bán khẩn: ${p1.urgent} vs ${p2.urgent}
                </div>
                ` : `
                <div class="sstats-kpi-values single-val">
                    <div class="sstats-kpi-val sstats-val-primary">
                        <span class="sstats-kpi-num" data-mp-num-key="sstats:cmp-yc-p1" data-mp-value="${p1.yeucauPct.toFixed(0)}" data-mp-suffix="%">${p1.yeucauPct.toFixed(0)}%</span>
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
                        <span class="sstats-legend-text"><strong>${esc(name1)}</strong> (${p1.doctor.id === 'dept_avg' ? `${p1.total.toFixed(1)} ca/BS` : `${p1.total} ca`})</span>
                    </div>
                    ${hasCompare ? `
                    <div class="sstats-legend-item">
                        <span class="sstats-legend-dot" style="background:var(--state-danger)"></span>
                        <span class="sstats-legend-text"><strong>${esc(name2)}</strong> (${p2.doctor.id === 'dept_avg' ? `${p2.total.toFixed(1)} ca/BS` : `${p2.total} ca`})</span>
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
                    <span class="sstats-matrix-hint">Nhấn vào trục để xem danh sách ca</span>
                </div>

                <div class="sstats-matrix-table-container sstats-matrix-scroll-wrap">
                    <table class="sstats-matrix-table">
                        <thead>
                            <tr>
                                <th>
                                    <div class="sstats-axis-top-row sstats-axis-thead-row">
                                        <span>Trục Năng Lực Lâm Sàng</span>
                                        <span>
                                            ${hasCompare
                                                ? `<span style="color:var(--primary)">${esc(shortName1)}</span> vs <span style="color:var(--state-danger)">${esc(shortName2)}</span>`
                                                : `Số ca (${esc(shortName1)}) · Tỷ trọng`}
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
                                const drillKey = `axis_${k}`;
                                return `
                                <tr class="sstats-matrix-tr-clickable ${isActiveAxis ? 'is-active-axis' : ''}" 
                                    role="button" tabindex="0"
                                    onclick="SurgeryStatsPage.openRadarDrill('${drillKey}')"
                                    onkeydown="${kpiKeyHandler(drillKey)}"
                                    title="Nhấp để xem danh sách ca mổ nhóm ${esc(ax.label)}">
                                    <td class="sstats-matrix-axis-cell">
                                        <div class="sstats-axis-top-row ${hasCompare ? 'is-compare-row' : ''}">
                                            <div class="sstats-axis-name">
                                                <span class="sstats-axis-icon" style="background:${ax.color}18;color:${ax.color}">${ax.icon}</span>
                                                <strong class="sstats-axis-title-strong">${esc(ax.label)} ${isActiveAxis ? '🔍' : ''}</strong>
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
                                            ${subEntries.map(([subKey, subLabel]) => `<span class="sstats-subaxis-chip">${esc(subLabel)}: <strong>${p1.subAxisCounts[subKey] || 0}</strong></span>`).join('')}
                                        </div>
                                        <div class="sstats-axis-row-actions">
                                            <button type="button" class="sstats-axis-filter-chip ${isActiveAxis ? 'is-active' : ''}" onclick="event.stopPropagation();SurgeryStatsPage.setLogbookFilterAxis('${isActiveAxis ? 'all' : k}')">${isActiveAxis ? 'Bỏ lọc nhật ký' : 'Lọc nhật ký'}</button>
                                            <span class="sstats-axis-drill-cue">Xem ca ↗</span>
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
                                    role="button" tabindex="0"
                                    onclick="SurgeryStatsPage.openRadarDrill('axis_unclassified')"
                                    onkeydown="${kpiKeyHandler('axis_unclassified')}"
                                    title="Nhấp để xem danh sách các ca chưa phân loại hoặc ngoại khoa khác">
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
                                        <div class="sstats-axis-row-actions">
                                            <button type="button" class="sstats-axis-filter-chip ${isUnclassActive ? 'is-active' : ''}" onclick="event.stopPropagation();SurgeryStatsPage.setLogbookFilterAxis('${isUnclassActive ? 'all' : 'unclassified'}')">${isUnclassActive ? 'Bỏ lọc nhật ký' : 'Lọc nhật ký'}</button>
                                            <span class="sstats-axis-drill-cue">Xem ca ↗</span>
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

            const totalFiltered = filteredCases.length;
            const rawPageSize = Number(this.logbookPageSize);
            const pageSize = [25, 50, 100].includes(rawPageSize) ? rawPageSize : 25;
            const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
            const currentPage = Math.min(Math.max(1, parseInt(this.logbookPage, 10) || 1), totalPages);
            this.logbookPage = currentPage;
            const startIdx = this.showAllLogbookCases ? 0 : (currentPage - 1) * pageSize;
            const endIdx = this.showAllLogbookCases ? totalFiltered : Math.min(startIdx + pageSize, totalFiltered);
            const displayCases = this.showAllLogbookCases ? filteredCases : filteredCases.slice(startIdx, endIdx);
            const isExpanded = Boolean(this.logbookExpanded);
            const activeFilterCount = (this.logbookFilterAxis !== 'all' ? 1 : 0)
                + (this.logbookFilterSubAxis !== 'all' ? 1 : 0)
                + (this.logbookFilterApproach !== 'all' ? 1 : 0)
                + (this.logbookFilterType !== 'all' ? 1 : 0);

            return `
            <div class="card sstats-logbook-card ${isExpanded ? 'is-expanded' : 'is-collapsed'}" id="sstats-logbook-section">
                <button type="button" id="sstats-logbook-toggle-btn" class="sstats-logbook-toggle-header" aria-expanded="${isExpanded ? 'true' : 'false'}" aria-controls="sstats-logbook-body" onclick="SurgeryStatsPage.toggleLogbookExpanded()">
                    <span class="sstats-logbook-header-main">
                        <span class="sstats-logbook-title">${this._ico('book-open', 16)} Nhật Ký Phẫu Thuật Chi Tiết — ${esc(name1)} (${p1.doctor.id === 'dept_avg' ? `${p1.total.toFixed(1)} ca` : `${p1.total} ca`})</span>
                        <span class="sstats-logbook-subtitle">${isExpanded ? ((p1.doctor.id === 'dept_total' || p1.doctor.id === 'dept_avg') ? `Danh sách toàn bộ ca phẫu thuật của toàn khoa trong khoảng thời gian đã chọn` : `Danh sách ca phẫu thuật của BS mổ chính trong khoảng thời gian đã chọn`) : `Nhấn để mở danh sách chi tiết và bộ lọc tìm kiếm ca phẫu thuật`}</span>
                    </span>
                    <span class="sstats-logbook-toggle-actions">
                        ${(!isExpanded && isFiltered) ? `<span class="sstats-logbook-filter-pill">Đang lọc: ${totalFiltered}/${p1.cases.length}</span>` : ''}
                        <span class="sstats-logbook-toggle-pill">${isExpanded ? 'Thu gọn' : 'Mở rộng'} ${this._ico('chevron-down', 15)}</span>
                    </span>
                </button>

                ${isExpanded ? `
                <div id="sstats-logbook-body" class="sstats-logbook-body" data-mp-reveal="true">
                <!-- THANH BỘ LỌC TÌM KIẾM NHANH (STICKY DESKTOP FILTER TOOLBAR) -->
                <div class="sstats-filter-toolbar sstats-logbook-sticky-bar">
                    <div class="sstats-filter-search-row">
                        <div class="sstats-filter-search-box">
                            <span class="sstats-filter-search-icon">🔍</span>
                            <input type="text" 
                                   id="sstats-logbook-search-input" 
                                   class="form-control sstats-filter-search-input" 
                                   aria-label="Tìm kiếm sổ tay phẫu thuật"
                                   placeholder="Tìm tên BN, năm sinh, chẩn đoán, PP mổ..." 
                                   value="${esc(this.logbookSearch || '')}" 
                                   oninput="SurgeryStatsPage.setLogbookSearch(this.value)">
                            ${this.logbookSearch ? `
                                <button type="button" class="sstats-clear-search-btn" onclick="SurgeryStatsPage.setLogbookSearch('')" aria-label="Xóa tìm kiếm" title="Xóa tìm kiếm">${this._ico('x', 13)}</button>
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
                                <option value="${k}" ${this.logbookFilterAxis === k ? 'selected' : ''}>${ax.icon} ${esc(ax.label)}</option>
                            `).join('')}
                            ${(p1.unclassifiedCount > 0) ? `
                                <option value="unclassified" ${this.logbookFilterAxis === 'unclassified' ? 'selected' : ''}>⚠️ Chưa phân loại (${p1.unclassifiedCount})</option>
                            ` : ''}
                        </select>

                        ${(this.logbookFilterAxis !== 'all' && this.SUB_AXIS_MAP[this.logbookFilterAxis]) ? `
                        <select class="form-control sstats-filter-select" aria-label="Lọc theo phân nhóm con" onchange="SurgeryStatsPage.setLogbookFilterSubAxis(this.value)">
                            <option value="all">Tất cả phân nhóm con</option>
                            ${Object.entries(this.SUB_AXIS_MAP[this.logbookFilterAxis]).map(([subKey, subName]) => `
                                <option value="${subKey}" ${this.logbookFilterSubAxis === subKey ? 'selected' : ''}>${esc(subName)}</option>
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
                            <button type="button" class="btn btn-secondary btn-sm sstats-reset-filters-btn" onclick="SurgeryStatsPage.resetLogbookFilters()" title="Xóa tất cả bộ lọc">
                                ${this._ico('x', 13)} Đặt lại (${totalFiltered})
                            </button>
                        ` : ''}
                    </div>
                </div>

                <div class="sstats-logbook-table-container">
                    ${totalFiltered === 0 ? `
                        <div class="sstats-empty-filter-state">
                            <div style="font-size: 2rem; margin-bottom: 8px;">🔍</div>
                            <h4 style="margin: 0 0 6px 0; font-size: 0.95rem; color: var(--text-primary);">Không tìm thấy ca phẫu thuật phù hợp</h4>
                            <p style="margin: 0 0 12px 0; font-size: 0.8rem; color: var(--text-muted);">
                                Vui lòng thử từ khóa tìm kiếm khác hoặc thay đổi các tiêu chí lọc.
                            </p>
                            <button type="button" class="btn btn-secondary btn-sm" onclick="SurgeryStatsPage.resetLogbookFilters()">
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
                                    <tr onclick="SurgeryPage.viewDetail(${Number(s.id)})" class="sstats-detail-tr-clickable" title="Xem chi tiết ca mổ">
                                        <td class="sstats-td-stt">${startIdx + idx + 1}</td>
                                        <td>${esc(dateStr)}</td>
                                        <td><strong>${s.patientName ? esc(Utils.normalizePatientName(s.patientName)) : (s.id ? 'BN #' + esc(s.id) : '—')}</strong></td>
                                        <td>${s.birthYear ? esc(s.birthYear) : '—'}</td>
                                        <td class="sstats-td-text">${esc(s.diagnosis || '—')}</td>
                                        <td class="sstats-td-text">${esc(s.method || '—')}</td>
                                        <td><span class="sstats-rank-pill is-${esc(rankSlug)}" title="${esc([rankMeta.dvktCode, rankMeta.dvktOfficialName].filter(Boolean).join(' — '))}">${esc(rankMeta.rankBucket)}</span></td>
                                        <td><span class="sstats-radar-tag" style="background:${axisInfo.color}18;color:${axisInfo.color};border:1px solid ${axisInfo.color}40">${axisInfo.icon} ${esc(axisInfo.label)}</span></td>
                                        <td class="sstats-td-text" style="font-size:0.78rem;color:var(--text-secondary)">${esc(subAxisName)}</td>
                                        <td><span class="approach-tag approach-${esc(resolvedApproach)}">${esc(approachMap[resolvedApproach] || resolvedApproach)}</span></td>
                                        <td><span class="surgery-type-badge" style="background:${typeInfo.color};color:${typeInfo.onColor || 'var(--on-primary, #fff)'}">${esc(typeInfo.label)}</span></td>
                                        <td style="font-size:0.8rem;font-weight:600;color:var(--text-primary)">${esc(docName)}</td>
                                        <td style="font-size:0.8rem;text-align:right">${esc(durStr)}</td>
                                    </tr>`;
                                }).join('')}
                            </tbody>
                        </table>
                        </div>
                        ${this._renderMobileLogbookCards(displayCases, allDocs, startIdx)}
                        <div class="sstats-logbook-footer sstats-logbook-pagination-bar">
                            <span class="sstats-more-hint">
                                ${this.showAllLogbookCases
                                    ? `Đang hiển thị toàn bộ ${totalFiltered} ca phẫu thuật ${isFiltered ? `(đã lọc từ ${p1.cases.length} ca gốc)` : ''}`
                                    : `Hiển thị ${startIdx + 1}–${endIdx} / ${totalFiltered} ca ${isFiltered ? `(lọc từ ${p1.cases.length} ca)` : ''}`}
                            </span>
                            <div class="sstats-pagination-controls">
                                ${!this.showAllLogbookCases ? `
                                <label class="sstats-page-size-wrap">
                                    <span class="sstats-page-size-label">Cỡ trang</span>
                                    <select class="form-control sstats-page-size-select" aria-label="Số ca mỗi trang" onchange="SurgeryStatsPage.setLogbookPageSize(this.value)">
                                        ${[25, 50, 100].map(sz => `<option value="${sz}" ${pageSize === sz ? 'selected' : ''}>${sz} ca/trang</option>`).join('')}
                                    </select>
                                </label>
                                <div class="sstats-page-nav" role="navigation" aria-label="Phân trang nhật ký phẫu thuật">
                                    <button type="button" class="btn btn-secondary btn-sm sstats-page-btn" ${currentPage <= 1 ? 'disabled' : ''} onclick="SurgeryStatsPage.setLogbookPage(${currentPage - 1})" aria-label="Trang trước">‹ Trước</button>
                                    <span class="sstats-page-indicator">Trang <strong>${currentPage}</strong> / ${totalPages}</span>
                                    <button type="button" class="btn btn-secondary btn-sm sstats-page-btn" ${currentPage >= totalPages ? 'disabled' : ''} onclick="SurgeryStatsPage.setLogbookPage(${currentPage + 1})" aria-label="Trang sau">Sau ›</button>
                                </div>
                                ` : ''}
                                ${totalFiltered > pageSize ? `
                                    <button type="button" class="btn btn-secondary btn-sm sstats-expand-btn" onclick="SurgeryStatsPage.toggleShowAllCases()">
                                        ${this.showAllLogbookCases ? `${this._ico('chevron-down', 14)} Thu gọn (${pageSize} ca/trang)` : `${this._ico('book-open', 14)} Xem tất cả (${totalFiltered})`}
                                    </button>
                                ` : ''}
                            </div>
                        </div>
                    `}
                </div>
                </div>
                ` : ''}
            </div>`;
        })()}
        </div>`;
    },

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

        const borderColor = exportMode ? '#cbd5e1' : 'var(--border, var(--ds-border-strong, #cbd5e1))';
        const textPrimaryColor = exportMode ? '#0f172a' : 'var(--text-primary, var(--ds-text-primary, #0f172a))';
        const textMutedColor = exportMode ? '#64748b' : 'var(--ds-text-secondary, #535A6E)';
        const p1Color = exportMode ? '#1D2357' : (Utils.cssVar('--primary') || '#1D2357');
        const p2Color = exportMode ? '#CB242D' : (Utils.cssVar('--state-danger') || '#CB242D');
        const p1Accent = exportMode ? '#1878B4' : (Utils.cssVar('--accent') || '#1878B4');

        // 4 concentric hexagonal rings [25%, 50%, 75%, 100% of maxScale]
        const levels = [0.25, 0.50, 0.75, 1.00];
        let gridSVG = '';
        let scaleLabelsSVG = '';
        const haloColor = exportMode ? '#ffffff' : 'var(--ds-bg-surface, #ffffff)';
        const dotStroke = exportMode ? '#ffffff' : 'var(--ds-bg-surface, #ffffff)';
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
            poly1Dots.push(`<circle cx="${pt.x}" cy="${pt.y}" r="4.5" fill="${p1Color}" stroke="${dotStroke}" stroke-width="1.5" class="sstats-radar-dot" data-axis="${k}" data-doc="1" />`);
        });

        // Polygon 2 (Doctor 2 - Crimson / Danger - Only if hasCompare)
        const poly2Pts = [];
        const poly2Dots = [];
        if (hasCompare) {
            axisKeys.forEach((k, i) => {
                const val = isPct ? ((p2.axisPct && p2.axisPct[k]) || 0) : ((p2.axisCounts && p2.axisCounts[k]) || 0);
                const pt = getCoord(val, i, maxScale);
                poly2Pts.push(`${pt.x},${pt.y}`);
                poly2Dots.push(`<circle cx="${pt.x}" cy="${pt.y}" r="4" fill="${p2Color}" stroke="${dotStroke}" stroke-width="1.5" class="sstats-radar-dot" data-axis="${k}" data-doc="2" />`);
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

    setPrimaryDoctor(docId) {
        this.primaryDoctorId = docId;
        this.logbookPage = 1;
        this.logbookExpanded = false;
        App.renderCurrentPage();
    },

    setCompareDoctor(docId) {
        this.compareDoctorId = docId;
        this.logbookExpanded = false;
        App.renderCurrentPage();
    },

    toggleDoctor(id) {
        this.expandedDoctor = this.normId(this.expandedDoctor) === this.normId(id) ? null : id;
        App.renderCurrentPage();
    },

    _exportFixedColors() {
        return {
            axes: {
                colon: '#3492D3',
                rectal: '#333C83',
                proctology: '#41822E',
                stoma: '#EC3E6D',
                hernia_wall: '#D97706',
                upper_gi_combined: '#1878B4'
            },
            types: {
                chuongtrinh: '#1878B4',
                yeucau: '#FFC107',
                bankhan: '#AC011A',
                robot: '#333C83'
            },
            approach: {
                noisoi: '#0284c7',
                robot: '#7c3aed',
                open: '#d97706',
                nsth: '#059669'
            }
        };
    },

    async _loadProfileAvatarDataUrl(staffId, size = 400) {
        const sid = Number(staffId);
        if (!Number.isFinite(sid) || sid <= 0) return null;
        if (typeof STAFF_PHOTO_IDS === 'undefined' || !STAFF_PHOTO_IDS.has(sid)) return null;
        const photoVer = (typeof window !== 'undefined' && window.REQUIRED_VER) ? `?v=${encodeURIComponent(window.REQUIRED_VER)}` : '';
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
                    canvas.width = size;
                    canvas.height = size;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return finish(null);
                    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
                    finish(canvas.toDataURL('image/png'));
                } catch (_err) {
                    finish(null);
                }
            };
            img.onerror = () => finish(null);
            img.src = url;
        });
    },

    _wrapExportDocument(bodyHtml, css, width, title = 'Hồ sơ phẫu thuật') {
        const esc = (v) => this._esc(v);
        const origin = (typeof window !== 'undefined' && window.location && window.location.origin) ? window.location.origin : '';
        const ver = (typeof window !== 'undefined' && window.REQUIRED_VER) ? `?v=${encodeURIComponent(window.REQUIRED_VER)}` : '';
        const fontsLink = origin ? `<link rel="stylesheet" href="${origin}/css/fonts.css${ver}">` : '';
        return `<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="utf-8">
    <title>${esc(title)}</title>
    ${fontsLink}
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: 'Be Vietnam Pro', 'Noto Sans', Arial, sans-serif;
            background: #ffffff;
            color: #0f172a;
            margin: 0;
            padding: 0;
            width: ${width}px;
            -webkit-font-smoothing: antialiased;
            font-variant-numeric: tabular-nums;
        }
        #capture {
            background: #ffffff;
            width: ${width}px;
            overflow: hidden;
        }
        ${css}
    </style>
</head>
<body>
    <div id="capture">${bodyHtml}</div>
</body>
</html>`;
    },

    _exportSlugify(str) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[đĐ]/g, 'd')
            .replace(/[^a-zA-Z0-9_\-]/g, '_')
            .replace(/_+/g, '_')
            .replace(/^_|_$/g, '');
    },

    async _buildProfileSummaryHtml(surgeries) {
        const isIndividual = this.primaryDoctorId !== 'dept_total' && this.primaryDoctorId !== 'dept_avg';
        if (!isIndividual) return null;

        const mainProfile = this.computeSurgeonProfile(this.primaryDoctorId, surgeries, 'main');
        const assistProfile = this.computeSurgeonProfile(this.primaryDoctorId, surgeries, 'assist');
        if (!mainProfile || !assistProfile) return null;

        const doc = mainProfile.doctor || {};
        const mainCount = Number(mainProfile.mainCount != null ? mainProfile.mainCount : mainProfile.total) || 0;
        const assistCount = Number(assistProfile.total) || 0;

        // D1 fallback: doctor with 0 main cases and >0 assist cases promotes assist as focus
        const focusScope = (mainCount === 0 && assistCount > 0) ? 'assist' : 'main';
        const focusProfile = focusScope === 'assist' ? assistProfile : mainProfile;
        const secondaryLabel = focusScope === 'assist' ? 'MỔ CHÍNH' : 'PHỤ MỔ';
        const secondaryCount = focusScope === 'assist' ? mainCount : assistCount;
        const secondaryProfile = focusScope === 'assist' ? mainProfile : assistProfile;
        const focusLabel = focusScope === 'assist' ? 'PHỤ MỔ' : 'MỔ CHÍNH';

        const esc = (v) => this._esc(v);
        const colors = this._exportFixedColors();
        const periodLabel = this.getPeriodLabel();
        const session = (typeof Auth !== 'undefined' && Auth.getSession && Auth.getSession()) ? Auth.getSession() : null;
        const user = (session && (session.name || session.username)) ? (session.name || session.username) : 'BS. Quản trị';
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
        const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;

        const rawName = doc.name || `Bác sĩ #${doc.id}`;
        const degreeRaw = this._normalizeDegreeText(doc.degree || '');
        const normName = this._normalizeDegreeText(rawName);
        const displayTitle = (degreeRaw && !normName.toUpperCase().includes(degreeRaw.toUpperCase()))
            ? `${degreeRaw}. ${normName}`
            : normName;
        const initials = (typeof Utils !== 'undefined' && Utils.getInitials)
            ? Utils.getInitials(rawName)
            : rawName.split(/\s+/).filter(Boolean).slice(-2).map(w => w[0]).join('').toUpperCase();
        const avatarBg = (typeof Utils !== 'undefined' && Utils.safeAvatarColor)
            ? Utils.safeAvatarColor(doc.color || '#1D2357')
            : '#1D2357';
        const canLoadPhoto = !doc.isDeparted && !doc.isExternal;
        const avatarDataUrl = canLoadPhoto ? await this._loadProfileAvatarDataUrl(doc.id, 400) : null;
        const avatarHtml = avatarDataUrl
            ? `<img src="${avatarDataUrl}" alt="${esc(displayTitle)}" class="sum-avatar-img">`
            : `<div class="sum-avatar-fb" style="background:${esc(avatarBg)};">${esc(initials)}</div>`;

        const colLabel = (typeof this._getSurgeonColumnShortLabel === 'function')
            ? String(this._getSurgeonColumnShortLabel(doc.id) || '').trim()
            : '';
        const cleanColLabel = (colLabel && colLabel !== '—') ? colLabel : '';
        const robotInfo = this._getSurgeonRobotInfo(doc, focusProfile);
        const hasRobotCol = cleanColLabel.toLowerCase().includes('robot');
        const showRobotPill = robotInfo.certified || hasRobotCol || robotInfo.robotCases > 0 || robotInfo.typeRobot > 0;
        const robotPillText = (robotInfo.certified || hasRobotCol)
            ? `Chứng nhận Robot${robotInfo.robotCases > 0 ? ` (${robotInfo.robotCases} ca)` : ''}`
            : `Robot: ${robotInfo.robotCases || robotInfo.typeRobot} ca`;
        const roleText = doc.role || (doc.isExternal ? 'Bác sĩ ngoài khoa' : 'Phẫu thuật viên');

        const axisKeys = Object.keys(this.CLINICAL_AXES);
        const stripPrefix = (lbl) => String(lbl || '').replace(/^\d+\.\s*/, '');

        // Secondary card meta: MIS% + top axis name
        const secTopEntry = axisKeys
            .map(k => ({ k, c: secondaryProfile.axisCounts[k] || 0 }))
            .filter(x => x.c > 0)
            .sort((a, b) => b.c - a.c)[0];
        const secTopName = secTopEntry
            ? stripPrefix(this.CLINICAL_AXES[secTopEntry.k].label)
            : '';
        const secMetaHtml = secondaryCount > 0
            ? `MIS ${(secondaryProfile.misPct || 0).toFixed(0)}%${secTopName ? ` · ${esc(secTopName)}` : ''}`
            : (focusScope === 'assist' ? 'Chưa có ca mổ chính' : 'Chưa có ca phụ mổ');

        // Approach / MIS breakdown
        const totalFocusRaw = Math.max(0, Number(focusProfile.total) || 0);
        const denom = Math.max(1, Number(focusProfile.totalRaw || focusProfile.total || 0));
        const noisoiCases = focusProfile.noisoiCases || 0;
        const robotCases = focusProfile.robotCases || 0;
        const openCases = focusProfile.openCases || 0;
        const nsthCases = focusProfile.nsthCases || 0;
        const noisoiW = totalFocusRaw > 0 ? (noisoiCases / denom) * 100 : 0;
        const robotW = totalFocusRaw > 0 ? (robotCases / denom) * 100 : 0;
        const openW = totalFocusRaw > 0 ? (openCases / denom) * 100 : 0;
        const nsthW = totalFocusRaw > 0 ? (nsthCases / denom) * 100 : 0;
        const misPct = Number(focusProfile.misPct || 0);

        // Surgery types 4 tiles
        const typeTiles = [
            { label: 'Chương trình', count: focusProfile.electiveRoutine || 0, pct: Number(focusProfile.chuongtrinhPct || 0), color: colors.types.chuongtrinh },
            { label: 'Yêu cầu', count: focusProfile.electiveReq || 0, pct: Number(focusProfile.yeucauPct || 0), color: colors.types.yeucau },
            { label: 'Bán khẩn', count: focusProfile.urgent || 0, pct: Number(focusProfile.bankhanPct || 0), color: colors.types.bankhan },
            { label: 'Robot', count: focusProfile.typeRobot || 0, pct: Number(focusProfile.typeRobotPct || 0), color: colors.types.robot }
        ];
        const typeTilesHtml = typeTiles.map(t => `
            <div class="sum-type-tile" style="border-left-color:${t.color};">
                <div class="sum-type-label">${esc(t.label)}</div>
                <div class="sum-type-num-row">
                    <span class="sum-type-num">${t.count}</span>
                    <span class="sum-type-pct">${t.pct.toFixed(0)}%</span>
                </div>
            </div>`).join('');

        // Top 3 clinical axes
        const topAxes = axisKeys
            .map(k => ({
                key: k,
                label: stripPrefix(this.CLINICAL_AXES[k].label),
                sublabel: this.CLINICAL_AXES[k].sublabel || '',
                count: focusProfile.axisCounts[k] || 0,
                pct: Number(focusProfile.axisPct[k] || 0),
                color: colors.axes[k] || '#1D2357'
            }))
            .filter(x => x.count > 0)
            .sort((a, b) => b.count - a.count)
            .slice(0, 3);
        const maxTopPct = topAxes.length > 0 ? Math.max(...topAxes.map(x => x.pct), 1) : 1;

        const topAxesHtml = topAxes.length > 0
            ? topAxes.map((ax, idx) => `
                <div class="sum-top-row">
                    <div class="sum-top-rank" style="background:${ax.color};">${idx + 1}</div>
                    <div class="sum-top-info">
                        <div class="sum-top-head">
                            <div class="sum-top-titles">
                                <div class="sum-top-name">${esc(ax.label)}</div>
                                <div class="sum-top-sub">${esc(ax.sublabel)}</div>
                            </div>
                            <div class="sum-top-stat">
                                <div class="sum-top-count">${ax.count} <span class="sum-top-unit">ca</span></div>
                                <div class="sum-top-pct" style="color:${ax.color};">${ax.pct.toFixed(1)}%</div>
                            </div>
                        </div>
                        <div class="sum-top-track">
                            <div class="sum-top-fill" style="width:${Math.max(4, (ax.pct / maxTopPct) * 100)}%;background:${ax.color};"></div>
                        </div>
                    </div>
                </div>`).join('')
            : `<div class="sum-empty">Chưa có ca trong kỳ</div>`;

        const d1Note = focusScope === 'assist'
            ? `<div class="sum-d1-note">Số liệu theo vai trò Phụ mổ</div>`
            : '';

        const bodyHtml = `
            <div class="sum-page">
                <div class="sum-header">
                    <div class="sum-hdr-left">
                        <div data-export-dept-title class="sum-dept-title" style="white-space:nowrap;">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div>
                        <div class="sum-dept-sub">Bệnh viện Bình Dân · TP. Hồ Chí Minh</div>
                    </div>
                    <div class="sum-hdr-right">
                        <div class="sum-doc-kicker">HỒ SƠ PHẪU THUẬT</div>
                        <div class="sum-period-pill">${esc(periodLabel)}</div>
                    </div>
                </div>

                <div class="sum-body">
                    <div class="sum-identity">
                        <div class="sum-avatar-ring">${avatarHtml}</div>
                        <div class="sum-id-text">
                            <div class="sum-name">${esc(displayTitle)}</div>
                            <div class="sum-role">${esc(roleText)}</div>
                            <div class="sum-pills">
                                ${cleanColLabel ? `<span class="sum-pill is-rank">${esc(cleanColLabel)}</span>` : ''}
                                ${showRobotPill ? `<span class="sum-pill is-robot">${esc(robotPillText)}</span>` : ''}
                                ${doc.isExternal ? `<span class="sum-pill is-warn">BS ngoài khoa</span>` : ''}
                                ${doc.isDeparted ? `<span class="sum-pill is-muted">Đã chuyển / nghỉ</span>` : ''}
                            </div>
                            ${d1Note}
                        </div>
                    </div>

                    <div class="sum-hero-nums">
                        <div class="sum-num-primary">
                            <div class="sum-num-label">${focusLabel}</div>
                            <div class="sum-num-val-row">
                                <span class="sum-num-big">${Number(focusProfile.total) || 0}</span>
                                <span class="sum-num-big-unit">ca</span>
                            </div>
                        </div>
                        <div class="sum-num-secondary">
                            <div class="sum-num-label is-sec">${secondaryLabel}</div>
                            <div class="sum-num-val-row">
                                <span class="sum-num-med">${secondaryCount}</span>
                                <span class="sum-num-med-unit">ca</span>
                            </div>
                            <div class="sum-num-meta">${secMetaHtml}</div>
                        </div>
                    </div>

                    <div class="sum-card">
                        <div class="sum-mis-head">
                            <div>
                                <div class="sum-section-title">Xâm lấn tối thiểu (Nội soi + Robot)</div>
                                <div class="sum-mis-sub">${noisoiCases + robotCases} / ${totalFocusRaw} ca ${focusScope === 'assist' ? 'phụ mổ' : 'mổ chính'}</div>
                            </div>
                            <div class="sum-mis-pct">${misPct.toFixed(1)}%</div>
                        </div>
                        <div class="sum-stack-bar">
                            <span style="width:${noisoiW}%;background:${colors.approach.noisoi};"></span>
                            <span style="width:${robotW}%;background:${colors.approach.robot};"></span>
                            <span style="width:${openW}%;background:${colors.approach.open};"></span>
                            <span style="width:${nsthW}%;background:${colors.approach.nsth};"></span>
                        </div>
                        <div class="sum-legend-row">
                            <span class="sum-leg-item"><i style="background:${colors.approach.noisoi};"></i>Nội soi <b>${noisoiCases}</b></span>
                            <span class="sum-leg-item"><i style="background:${colors.approach.robot};"></i>Robot <b>${robotCases}</b></span>
                            <span class="sum-leg-item"><i style="background:${colors.approach.open};"></i>Mổ mở <b>${openCases}</b></span>
                            <span class="sum-leg-item"><i style="background:${colors.approach.nsth};"></i>NSTH <b>${nsthCases}</b></span>
                        </div>
                    </div>

                    <div class="sum-type-grid">
                        ${typeTilesHtml}
                    </div>

                    <div class="sum-card sum-top-card">
                        <div class="sum-section-title sum-top-section-title">Top ${Math.max(1, topAxes.length)} nhóm phẫu thuật nổi bật</div>
                        <div class="sum-top-list">
                            ${topAxesHtml}
                        </div>
                    </div>
                </div>

                <div class="sum-footer">
                    <span>Xuất bởi: <strong>${esc(user)}</strong> · ${timeStr} ${dateStr}</span>
                    <span>Hệ thống quản trị Khoa PTĐTT</span>
                </div>
            </div>`;

        const css = `
            .sum-page {
                width: 1080px;
                height: 1350px;
                display: flex;
                flex-direction: column;
                background: #f4f6fa;
                overflow: hidden;
            }
            .sum-header {
                background: linear-gradient(135deg, #0C1022 0%, #1D2357 100%);
                padding: 26px 44px;
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 24px;
                flex: 0 0 auto;
            }
            .sum-hdr-left { flex: 0 0 auto; }
            .sum-dept-title {
                font-size: 26px;
                font-weight: 800;
                color: #ffffff;
                white-space: nowrap;
                line-height: 1.25;
                letter-spacing: 0.01em;
            }
            .sum-dept-sub {
                font-size: 16px;
                color: #cbd5e1;
                margin-top: 4px;
                font-weight: 500;
            }
            .sum-hdr-right {
                text-align: right;
                min-width: 0;
            }
            .sum-doc-kicker {
                font-size: 20px;
                font-weight: 800;
                color: #ffffff;
                letter-spacing: 0.04em;
                white-space: nowrap;
            }
            .sum-period-pill {
                display: inline-block;
                margin-top: 6px;
                padding: 4px 14px;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.14);
                border: 1px solid rgba(255, 255, 255, 0.24);
                font-size: 16px;
                font-weight: 600;
                color: #e2e8f0;
                white-space: nowrap;
            }
            .sum-body {
                flex: 1 1 auto;
                padding: 28px 44px 20px;
                display: flex;
                flex-direction: column;
                justify-content: space-between;
                gap: 18px;
                min-height: 0;
            }
            .sum-identity {
                display: flex;
                align-items: center;
                gap: 28px;
                background: #ffffff;
                border: 1px solid #e2e8f0;
                border-radius: 20px;
                padding: 22px 28px;
                box-shadow: 0 4px 16px rgba(15, 23, 42, 0.05);
            }
            .sum-avatar-ring {
                width: 176px;
                height: 176px;
                flex: 0 0 176px;
                border-radius: 50%;
                border: 6px solid #ffffff;
                box-shadow: 0 8px 24px rgba(29, 35, 87, 0.18);
                overflow: hidden;
                background: #e2e8f0;
            }
            .sum-avatar-img {
                width: 100%;
                height: 100%;
                display: block;
                object-fit: cover;
            }
            .sum-avatar-fb {
                width: 100%;
                height: 100%;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 56px;
                font-weight: 800;
                color: #ffffff;
            }
            .sum-id-text {
                flex: 1 1 auto;
                min-width: 0;
            }
            .sum-name {
                font-size: 38px;
                font-weight: 800;
                color: #0f172a;
                line-height: 1.18;
            }
            .sum-role {
                font-size: 20px;
                font-weight: 500;
                color: #475569;
                margin-top: 6px;
            }
            .sum-pills {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin-top: 12px;
            }
            .sum-pill {
                display: inline-block;
                padding: 5px 14px;
                border-radius: 999px;
                font-size: 15px;
                font-weight: 700;
                background: #f1f5f9;
                color: #334155;
                border: 1px solid #cbd5e1;
            }
            .sum-pill.is-rank {
                background: #eef2ff;
                color: #1D2357;
                border-color: #c7d2fe;
            }
            .sum-pill.is-robot {
                background: #ecfeff;
                color: #0e7490;
                border-color: #a5f3fc;
            }
            .sum-pill.is-warn {
                background: #fffbeb;
                color: #b45309;
                border-color: #fde68a;
            }
            .sum-pill.is-muted {
                background: #f1f5f9;
                color: #64748b;
                border-color: #cbd5e1;
            }
            .sum-d1-note {
                margin-top: 8px;
                font-size: 15px;
                font-weight: 600;
                color: #b45309;
            }
            .sum-hero-nums {
                display: grid;
                grid-template-columns: 3fr 2fr;
                gap: 20px;
                align-items: stretch;
            }
            .sum-num-primary {
                background: #ffffff;
                border: 1px solid #cbd5e1;
                border-top: 6px solid #1D2357;
                border-radius: 18px;
                padding: 20px 30px;
                display: flex;
                flex-direction: column;
                justify-content: center;
                box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
            }
            .sum-num-secondary {
                background: #f8fafc;
                border: 1px solid #cbd5e1;
                border-radius: 18px;
                padding: 20px 26px;
                display: flex;
                flex-direction: column;
                justify-content: center;
            }
            .sum-num-label {
                font-size: 17px;
                font-weight: 800;
                color: #1D2357;
                letter-spacing: 0.08em;
            }
            .sum-num-label.is-sec {
                color: #475569;
            }
            .sum-num-val-row {
                display: flex;
                align-items: baseline;
                gap: 12px;
                margin-top: 4px;
            }
            .sum-num-big {
                font-size: 108px;
                font-weight: 800;
                color: #1D2357;
                line-height: 0.96;
            }
            .sum-num-big-unit {
                font-size: 28px;
                font-weight: 700;
                color: #64748b;
            }
            .sum-num-med {
                font-size: 62px;
                font-weight: 700;
                color: #334155;
                line-height: 1.02;
            }
            .sum-num-med-unit {
                font-size: 22px;
                font-weight: 600;
                color: #64748b;
            }
            .sum-num-meta {
                font-size: 16px;
                font-weight: 600;
                color: #475569;
                margin-top: 10px;
                line-height: 1.3;
            }
            .sum-card {
                background: #ffffff;
                border: 1px solid #e2e8f0;
                border-radius: 18px;
                padding: 20px 28px;
                box-shadow: 0 3px 12px rgba(15, 23, 42, 0.03);
            }
            .sum-mis-head {
                display: flex;
                justify-content: space-between;
                align-items: flex-end;
                gap: 16px;
                margin-bottom: 14px;
            }
            .sum-section-title {
                font-size: 20px;
                font-weight: 800;
                color: #0f172a;
            }
            .sum-mis-sub {
                font-size: 16px;
                color: #475569;
                font-weight: 500;
                margin-top: 3px;
            }
            .sum-mis-pct {
                font-size: 56px;
                font-weight: 800;
                color: #1D2357;
                line-height: 0.95;
            }
            .sum-stack-bar {
                display: flex;
                width: 100%;
                height: 22px;
                border-radius: 999px;
                overflow: hidden;
                background: #e2e8f0;
                margin-bottom: 14px;
            }
            .sum-stack-bar span { display: block; height: 100%; }
            .sum-legend-row {
                display: flex;
                justify-content: space-between;
                flex-wrap: wrap;
                gap: 12px 24px;
                font-size: 18px;
                color: #334155;
            }
            .sum-leg-item {
                display: inline-flex;
                align-items: center;
                gap: 8px;
            }
            .sum-leg-item i {
                display: inline-block;
                width: 13px;
                height: 13px;
                border-radius: 4px;
            }
            .sum-leg-item b { color: #0f172a; font-weight: 800; }
            .sum-type-grid {
                display: grid;
                grid-template-columns: repeat(4, 1fr);
                gap: 14px;
            }
            .sum-type-tile {
                background: #ffffff;
                border: 1px solid #e2e8f0;
                border-left: 6px solid #1D2357;
                border-radius: 14px;
                padding: 16px 18px;
                box-shadow: 0 3px 10px rgba(15, 23, 42, 0.03);
            }
            .sum-type-label {
                font-size: 16px;
                font-weight: 700;
                color: #475569;
                white-space: nowrap;
            }
            .sum-type-num-row {
                display: flex;
                align-items: baseline;
                justify-content: space-between;
                gap: 8px;
                margin-top: 8px;
            }
            .sum-type-num {
                font-size: 40px;
                font-weight: 800;
                color: #0f172a;
                line-height: 1;
            }
            .sum-type-pct {
                font-size: 16px;
                font-weight: 700;
                color: #64748b;
            }
            .sum-top-card {
                padding: 20px 28px;
            }
            .sum-top-section-title {
                margin-bottom: 14px;
            }
            .sum-top-list {
                display: flex;
                flex-direction: column;
                gap: 14px;
            }
            .sum-top-row {
                display: flex;
                align-items: center;
                gap: 18px;
            }
            .sum-top-rank {
                width: 44px;
                height: 44px;
                flex: 0 0 44px;
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 20px;
                font-weight: 800;
                color: #ffffff;
            }
            .sum-top-info {
                flex: 1 1 auto;
                min-width: 0;
            }
            .sum-top-head {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 16px;
                margin-bottom: 6px;
            }
            .sum-top-titles { min-width: 0; }
            .sum-top-name {
                font-size: 22px;
                font-weight: 700;
                color: #0f172a;
                line-height: 1.2;
            }
            .sum-top-sub {
                font-size: 15px;
                color: #64748b;
                margin-top: 2px;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .sum-top-stat {
                text-align: right;
                flex: 0 0 auto;
                white-space: nowrap;
            }
            .sum-top-count {
                font-size: 26px;
                font-weight: 800;
                color: #0f172a;
                line-height: 1.1;
            }
            .sum-top-unit {
                font-size: 16px;
                font-weight: 600;
                color: #64748b;
            }
            .sum-top-pct {
                font-size: 16px;
                font-weight: 700;
                margin-top: 1px;
            }
            .sum-top-track {
                width: 100%;
                height: 10px;
                border-radius: 999px;
                background: #e2e8f0;
                overflow: hidden;
            }
            .sum-top-fill {
                height: 100%;
                border-radius: 999px;
            }
            .sum-empty {
                font-size: 20px;
                font-weight: 600;
                color: #64748b;
                text-align: center;
                padding: 40px 16px;
                background: #f8fafc;
                border-radius: 12px;
                border: 1px dashed #cbd5e1;
            }
            .sum-footer {
                padding: 16px 44px 20px;
                border-top: 1px solid #cbd5e1;
                background: #ffffff;
                display: flex;
                justify-content: space-between;
                align-items: center;
                font-size: 15px;
                color: #475569;
                flex: 0 0 auto;
            }
            .sum-footer strong { color: #0f172a; }
        `;

        const fullHtml = this._wrapExportDocument(bodyHtml, css, 1080, 'Hồ Sơ Phẫu Thuật — Tóm Tắt');
        return { fullHtml, doctor: doc, periodLabel, now, focusScope };
    },

    _buildProfileExportHtml(surgeries) {
        const scope = this.roleScope || 'main';
        const p1 = this.computeSurgeonProfile(this.primaryDoctorId, surgeries, scope);
        if (!p1) return null;
        const p2 = this.compareDoctorId !== 'none' ? this.computeSurgeonProfile(this.compareDoctorId, surgeries, scope) : null;
        const hasCompare = !!p2;

        const esc = (v) => this._esc(v);
        const colors = this._exportFixedColors();
        const periodLabel = this.getPeriodLabel();
        const session = (typeof Auth !== 'undefined' && Auth.getSession && Auth.getSession()) ? Auth.getSession() : null;
        const user = (session && (session.name || session.username)) ? (session.name || session.username) : 'BS. Quản trị';
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
        const dateStr = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
        const axisKeys = Object.keys(this.CLINICAL_AXES);

        const isDeptAvg = p1.doctor.id === 'dept_avg';
        const isDeptTotal = p1.doctor.id === 'dept_total';
        const name1 = (p1.doctor && p1.doctor.name) || 'Bác sĩ';
        const name2 = (p2 && p2.doctor && p2.doctor.name) || 'Bác sĩ so sánh';
        const scopeLabel = isDeptAvg
            ? 'Đối chuẩn TB khoa'
            : (isDeptTotal ? 'Toàn khoa (mổ chính)' : (scope === 'assist' ? 'Phụ mổ' : (scope === 'all' ? 'Tất cả tham gia' : 'Mổ chính')));
        const kpi1Title = isDeptAvg
            ? 'Trung bình ca / BS cơ hữu'
            : (isDeptTotal ? 'Tổng ca toàn khoa' : `Tổng ca ${scopeLabel.toLowerCase()}`);
        const fmtTotal = (prof) => (prof.doctor && prof.doctor.id === 'dept_avg') ? Number(prof.total || 0).toFixed(1) : String(prof.total || 0);
        const fmtNum = (n, prof) => (prof && prof.doctor && prof.doctor.id === 'dept_avg') ? Number(n || 0).toFixed(1) : String(n || 0);

        const radarSVGString = this._renderRadarSVG(p1, p2, { mode: this.radarScaleMode, exportMode: true });

        const totalDenom = Math.max(1, Number(p1.totalRaw || p1.total || 1));
        const noisoiPct = ((p1.noisoiCases || 0) / totalDenom) * 100;
        const robotPct = ((p1.robotCases || 0) / totalDenom) * 100;
        const openPct = ((p1.openCases || 0) / totalDenom) * 100;
        const nsthPct = ((p1.nsthCases || 0) / totalDenom) * 100;

        // Build 6-axis x sub-axis table rows
        const denom1 = Number(p1.total || 0);
        const denom2 = p2 ? Number(p2.total || 0) : 0;
        let tableRowsHtml = '';

        axisKeys.forEach(k => {
            const ax = this.CLINICAL_AXES[k];
            const axColor = colors.axes[k] || '#1D2357';
            const c1 = p1.axisCounts[k] || 0;
            const pct1 = Number(p1.axisPct[k] || 0);
            const c2 = p2 ? (p2.axisCounts[k] || 0) : 0;
            const pct2 = p2 ? Number(p2.axisPct[k] || 0) : 0;
            const delta = Math.round((pct1 - pct2) * 10) / 10;
            const deltaText = delta > 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`;
            const deltaCls = delta > 0 ? 'is-pos' : (delta < 0 ? 'is-neg' : 'is-flat');

            tableRowsHtml += `
                <tr class="apx-row-axis">
                    <td style="border-left:5px solid ${axColor};"><strong>${esc(ax.label)}</strong></td>
                    <td class="apx-num"><strong>${fmtNum(c1, p1)}</strong></td>
                    <td class="apx-num"><span class="apx-pct-badge" style="color:${axColor};border-color:${axColor}55;background:${axColor}12;">${pct1.toFixed(1)}%</span></td>
                    ${hasCompare ? `
                        <td class="apx-num">${fmtNum(c2, p2)}</td>
                        <td class="apx-num">${pct2.toFixed(1)}%</td>
                        <td class="apx-num"><span class="apx-delta ${deltaCls}">${deltaText}</span></td>
                    ` : ''}
                </tr>`;

            const subEntries = Object.entries(this.SUB_AXIS_MAP[k] || {});
            subEntries.forEach(([subKey, subLabel]) => {
                const sc1 = p1.subAxisCounts[subKey] || 0;
                const spct1 = denom1 > 0 ? (sc1 / denom1) * 100 : 0;
                const sc2 = p2 ? (p2.subAxisCounts[subKey] || 0) : 0;
                const spct2 = (p2 && denom2 > 0) ? (sc2 / denom2) * 100 : 0;
                const sdelta = Math.round((spct1 - spct2) * 10) / 10;
                const sdeltaText = sdelta > 0 ? `+${sdelta.toFixed(1)}%` : `${sdelta.toFixed(1)}%`;
                const sdeltaCls = sdelta > 0 ? 'is-pos' : (sdelta < 0 ? 'is-neg' : 'is-flat');

                tableRowsHtml += `
                <tr class="apx-row-sub${sc1 === 0 && (!p2 || sc2 === 0) ? ' is-zero' : ''}">
                    <td class="apx-sub-label" style="border-left:5px solid ${axColor}33;">${esc(subLabel)}</td>
                    <td class="apx-num">${fmtNum(sc1, p1)}</td>
                    <td class="apx-num">${spct1.toFixed(1)}%</td>
                    ${hasCompare ? `
                        <td class="apx-num">${fmtNum(sc2, p2)}</td>
                        <td class="apx-num">${spct2.toFixed(1)}%</td>
                        <td class="apx-num"><span class="apx-delta is-sub ${sdeltaCls}">${sdeltaText}</span></td>
                    ` : ''}
                </tr>`;
            });
        });

        if ((p1.unclassifiedCount || 0) > 0 || (p2 && (p2.unclassifiedCount || 0) > 0)) {
            const u1 = p1.unclassifiedCount || 0;
            const upct1 = Number(p1.unclassifiedPct || 0);
            const u2 = p2 ? (p2.unclassifiedCount || 0) : 0;
            const upct2 = p2 ? Number(p2.unclassifiedPct || 0) : 0;
            const udelta = Math.round((upct1 - upct2) * 10) / 10;
            tableRowsHtml += `
                <tr class="apx-row-axis is-unclass">
                    <td style="border-left:5px solid #d97706;"><strong>Chưa phân loại / Ngoại khoa khác</strong></td>
                    <td class="apx-num"><strong>${fmtNum(u1, p1)}</strong></td>
                    <td class="apx-num"><strong>${upct1.toFixed(1)}%</strong></td>
                    ${hasCompare ? `
                        <td class="apx-num">${fmtNum(u2, p2)}</td>
                        <td class="apx-num">${upct2.toFixed(1)}%</td>
                        <td class="apx-num"><span class="apx-delta ${udelta > 0 ? 'is-pos' : udelta < 0 ? 'is-neg' : 'is-flat'}">${udelta > 0 ? '+' : ''}${udelta.toFixed(1)}%</span></td>
                    ` : ''}
                </tr>`;
        }

        const totalDelta = hasCompare ? (Number(p1.total || 0) - Number(p2.total || 0)) : 0;
        const totalDeltaText = totalDelta > 0 ? `+${isDeptAvg ? totalDelta.toFixed(1) : totalDelta}` : `${isDeptAvg ? totalDelta.toFixed(1) : totalDelta}`;
        tableRowsHtml += `
            <tr class="apx-row-total">
                <td>TỔNG CỘNG (${esc(scopeLabel.toUpperCase())})</td>
                <td class="apx-num">${fmtTotal(p1)}</td>
                <td class="apx-num">100.0%</td>
                ${hasCompare ? `
                    <td class="apx-num">${fmtTotal(p2)}</td>
                    <td class="apx-num">100.0%</td>
                    <td class="apx-num">${totalDeltaText} ca</td>
                ` : ''}
            </tr>`;

        const bodyHtml = `
            <div class="apx-page">
                <div class="apx-header">
                    <div class="apx-hdr-left">
                        <div data-export-dept-title class="apx-dept-title" style="white-space:nowrap;">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div>
                        <div class="apx-dept-sub">Bệnh viện Bình Dân · TP. Hồ Chí Minh</div>
                    </div>
                    <div class="apx-hdr-right">
                        <div class="apx-doc-title">PHỤ LỤC HỒ SƠ PHẪU THUẬT</div>
                        <div class="apx-role-badge">Vai trò: ${esc(scopeLabel)}</div>
                    </div>
                </div>

                <div class="apx-meta-bar">
                    <div class="apx-meta-left">
                        Đối tượng: <strong class="apx-meta-name">${esc(name1)}</strong>
                        ${p1.doctor.role ? `<span class="apx-meta-role">(${esc(p1.doctor.role)})</span>` : ''}
                        ${hasCompare ? `<span class="apx-vs-pill">VS</span><strong class="apx-meta-name is-p2">${esc(name2)}</strong>${p2.doctor.role ? `<span class="apx-meta-role">(${esc(p2.doctor.role)})</span>` : ''}` : ''}
                    </div>
                    <div class="apx-meta-right">
                        Kỳ thống kê: <strong>${esc(periodLabel)}</strong>
                    </div>
                </div>

                <div class="apx-body">
                    <div class="apx-kpi-grid">
                        <div class="apx-kpi-card">
                            <div class="apx-kpi-label">${esc(kpi1Title)}</div>
                            <div class="apx-kpi-val">${fmtTotal(p1)}</div>
                            <div class="apx-kpi-sub">${hasCompare ? `So sánh: vs ${fmtTotal(p2)} ca` : (isDeptAvg ? `Trên ${p1.benchmarkDocCount || 0} BS cơ hữu` : `Vai trò: ${esc(scopeLabel)}`)}</div>
                        </div>
                        <div class="apx-kpi-card">
                            <div class="apx-kpi-label">Tỷ lệ xâm lấn tối thiểu (MIS)</div>
                            <div class="apx-kpi-val">${Number(p1.misPct || 0).toFixed(1)}%</div>
                            <div class="apx-kpi-sub">NS ${p1.noisoiCases || 0} · RB ${p1.robotCases || 0} · Mở ${p1.openCases || 0} · NSTH ${p1.nsthCases || 0}</div>
                        </div>
                        <div class="apx-kpi-card">
                            <div class="apx-kpi-label">Thời lượng trung vị</div>
                            <div class="apx-kpi-val">${p1.validDurCount > 0 ? `${p1.medianDur || p1.meanDur}p` : '—'}</div>
                            <div class="apx-kpi-sub">${p1.validDurCount > 0 ? `IQR ${p1.iqrDur.q1}–${p1.iqrDur.q3}p · Mẫu ${p1.validDurCount}/${p1.totalRaw}` : `Mẫu 0/${p1.totalRaw}`}</div>
                        </div>
                        <div class="apx-kpi-card">
                            <div class="apx-kpi-label">Cơ cấu loại mổ</div>
                            <div class="apx-kpi-val">${Number(p1.yeucauPct || 0).toFixed(0)}% <span class="apx-kpi-val-sub">YC</span></div>
                            <div class="apx-kpi-sub">CT ${p1.electiveRoutine || 0} · YC ${p1.electiveReq || 0} · BK ${p1.urgent || 0} · RB ${p1.typeRobot || 0}</div>
                        </div>
                    </div>

                    <div class="apx-radar-row">
                        <div class="apx-radar-panel">
                            <div class="apx-panel-title">Biểu đồ Radar 6 trục năng lực (${esc(scopeLabel)})</div>
                            <div class="apx-radar-legend">
                                <span class="apx-leg-dot"><i style="background:#1D2357;"></i>${esc(name1)} (${fmtTotal(p1)} ca)</span>
                                ${hasCompare ? `<span class="apx-leg-dot"><i style="background:#CB242D;"></i>${esc(name2)} (${fmtTotal(p2)} ca)</span>` : ''}
                            </div>
                            <div class="apx-radar-svg-wrap">${radarSVGString}</div>
                        </div>

                        <div class="apx-breakdown-panel">
                            <div>
                                <div class="apx-panel-title">Cơ cấu đường mổ</div>
                                <div class="apx-stack-bar">
                                    <span style="width:${noisoiPct}%;background:${colors.approach.noisoi};"></span>
                                    <span style="width:${robotPct}%;background:${colors.approach.robot};"></span>
                                    <span style="width:${openPct}%;background:${colors.approach.open};"></span>
                                    <span style="width:${nsthPct}%;background:${colors.approach.nsth};"></span>
                                </div>
                                <div class="apx-approach-list">
                                    <div class="apx-bar-row">
                                        <span class="apx-bar-name"><i style="background:${colors.approach.noisoi};"></i>Nội soi</span>
                                        <div class="apx-mini-track"><div style="width:${Math.min(100, noisoiPct)}%;background:${colors.approach.noisoi};"></div></div>
                                        <span class="apx-bar-val">${p1.noisoiCases || 0} ca (${noisoiPct.toFixed(1)}%)</span>
                                    </div>
                                    <div class="apx-bar-row">
                                        <span class="apx-bar-name"><i style="background:${colors.approach.robot};"></i>Robot</span>
                                        <div class="apx-mini-track"><div style="width:${Math.min(100, robotPct)}%;background:${colors.approach.robot};"></div></div>
                                        <span class="apx-bar-val">${p1.robotCases || 0} ca (${robotPct.toFixed(1)}%)</span>
                                    </div>
                                    <div class="apx-bar-row">
                                        <span class="apx-bar-name"><i style="background:${colors.approach.open};"></i>Mổ mở</span>
                                        <div class="apx-mini-track"><div style="width:${Math.min(100, openPct)}%;background:${colors.approach.open};"></div></div>
                                        <span class="apx-bar-val">${p1.openCases || 0} ca (${openPct.toFixed(1)}%)</span>
                                    </div>
                                    <div class="apx-bar-row">
                                        <span class="apx-bar-name"><i style="background:${colors.approach.nsth};"></i>NSTH</span>
                                        <div class="apx-mini-track"><div style="width:${Math.min(100, nsthPct)}%;background:${colors.approach.nsth};"></div></div>
                                        <span class="apx-bar-val">${p1.nsthCases || 0} ca (${nsthPct.toFixed(1)}%)</span>
                                    </div>
                                </div>
                            </div>

                            <div class="apx-class-block">
                                <div class="apx-panel-title">Cơ cấu phân loại ca mổ</div>
                                <div class="apx-class-grid">
                                    <div class="apx-class-item" style="border-left-color:${colors.types.chuongtrinh};">
                                        <span>Chương trình</span>
                                        <strong>${p1.electiveRoutine || 0} <small>(${Number(p1.chuongtrinhPct || 0).toFixed(1)}%)</small></strong>
                                    </div>
                                    <div class="apx-class-item" style="border-left-color:${colors.types.yeucau};">
                                        <span>Yêu cầu</span>
                                        <strong>${p1.electiveReq || 0} <small>(${Number(p1.yeucauPct || 0).toFixed(1)}%)</small></strong>
                                    </div>
                                    <div class="apx-class-item" style="border-left-color:${colors.types.bankhan};">
                                        <span>Bán khẩn</span>
                                        <strong>${p1.urgent || 0} <small>(${Number(p1.bankhanPct || 0).toFixed(1)}%)</small></strong>
                                    </div>
                                    <div class="apx-class-item" style="border-left-color:${colors.types.robot};">
                                        <span>Loại Robot</span>
                                        <strong>${p1.typeRobot || 0} <small>(${Number(p1.typeRobotPct || 0).toFixed(1)}%)</small></strong>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="apx-table-card">
                        <div class="apx-panel-title" style="margin-bottom:8px;">Bảng phân tích chi tiết 6 trục lâm sàng &amp; nhóm phẫu thuật con</div>
                        <table class="apx-table">
                            <thead>
                                <tr>
                                    <th style="text-align:left;">Trục / Nhóm phẫu thuật</th>
                                    <th class="apx-num" style="width:${hasCompare ? '100px' : '115px'};">Số ca</th>
                                    <th class="apx-num" style="width:${hasCompare ? '100px' : '125px'};">Tỷ trọng</th>
                                    ${hasCompare ? `
                                        <th class="apx-num" style="width:120px;">Số ca BS so sánh</th>
                                        <th class="apx-num" style="width:100px;">Tỷ trọng</th>
                                        <th class="apx-num" style="width:110px;">Chênh lệch</th>
                                    ` : ''}
                                </tr>
                            </thead>
                            <tbody>
                                ${tableRowsHtml}
                            </tbody>
                        </table>
                    </div>

                    <div class="apx-disclaimer">
                        Chỉ số số lượng ca mổ và thời gian phẫu thuật phụ thuộc vào phân công lịch mổ, cơ cấu ca khó/phức tạp và tính chất cấp cứu; dùng phục vụ tự đánh giá chuyên môn và quản lý chất lượng. Phân loại theo chuẩn Cleveland Clinic DDSI / ASCRS.
                    </div>

                    <div class="apx-sign-row">
                        <div class="apx-sign-left">
                            <div class="apx-sign-meta">Người xuất: <strong>${esc(user)}</strong> — ${timeStr} ${dateStr}</div>
                            <div class="apx-sign-sys">Hệ thống Quản trị Lâm sàng Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân</div>
                        </div>
                        <div class="apx-sign-right">
                            <div class="apx-sign-title">XÁC NHẬN CỦA TRƯỞNG KHOA</div>
                            <div class="apx-sign-space"></div>
                            <div class="apx-sign-line"></div>
                        </div>
                    </div>
                </div>
            </div>`;

        const css = `
            .apx-page {
                width: 1240px;
                min-height: 1754px;
                display: flex;
                flex-direction: column;
                background: #ffffff;
            }
            .apx-header {
                background: linear-gradient(135deg, #0C1022 0%, #1D2357 100%);
                padding: 24px 36px;
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 24px;
            }
            .apx-hdr-left { flex: 0 0 auto; }
            .apx-dept-title {
                font-size: 24px;
                font-weight: 800;
                color: #ffffff;
                white-space: nowrap;
                line-height: 1.25;
            }
            .apx-dept-sub {
                font-size: 14px;
                color: #cbd5e1;
                margin-top: 3px;
            }
            .apx-hdr-right {
                text-align: right;
                min-width: 0;
            }
            .apx-doc-title {
                font-size: 21px;
                font-weight: 800;
                color: #ffffff;
                letter-spacing: 0.03em;
                white-space: nowrap;
            }
            .apx-role-badge {
                display: inline-block;
                margin-top: 5px;
                padding: 3px 12px;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.14);
                border: 1px solid rgba(255, 255, 255, 0.25);
                font-size: 13.5px;
                font-weight: 700;
                color: #67e8f9;
            }
            .apx-meta-bar {
                padding: 12px 36px;
                background: #f0f9ff;
                border-bottom: 2px solid #bae6fd;
                display: flex;
                justify-content: space-between;
                align-items: center;
                flex-wrap: wrap;
                gap: 10px;
                font-size: 14px;
                color: #0f172a;
            }
            .apx-meta-name { color: #1D2357; font-size: 15.5px; }
            .apx-meta-name.is-p2 { color: #CB242D; }
            .apx-meta-role { color: #64748b; font-size: 13px; margin-left: 4px; }
            .apx-vs-pill {
                display: inline-block;
                margin: 0 8px;
                padding: 2px 8px;
                border-radius: 8px;
                background: #e2e8f0;
                color: #475569;
                font-size: 11.5px;
                font-weight: 800;
            }
            .apx-meta-right strong { color: #1D2357; }
            .apx-body {
                flex: 1 1 auto;
                padding: 22px 36px 26px;
                display: flex;
                flex-direction: column;
                gap: 18px;
            }
            .apx-kpi-grid {
                display: grid;
                grid-template-columns: repeat(4, 1fr);
                gap: 14px;
            }
            .apx-kpi-card {
                background: #f8fafc;
                border: 1px solid #cbd5e1;
                border-top: 4px solid #1D2357;
                border-radius: 10px;
                padding: 14px 16px;
            }
            .apx-kpi-label {
                font-size: 12px;
                font-weight: 800;
                color: #475569;
                text-transform: uppercase;
                letter-spacing: 0.03em;
            }
            .apx-kpi-val {
                font-size: 30px;
                font-weight: 800;
                color: #1D2357;
                line-height: 1.15;
                margin-top: 6px;
            }
            .apx-kpi-val-sub {
                font-size: 14px;
                font-weight: 700;
                color: #64748b;
            }
            .apx-kpi-sub {
                font-size: 12.5px;
                font-weight: 600;
                color: #334155;
                margin-top: 5px;
            }
            .apx-radar-row {
                display: grid;
                grid-template-columns: 520px 1fr;
                gap: 20px;
                align-items: stretch;
            }
            .apx-radar-panel, .apx-breakdown-panel {
                border: 1px solid #cbd5e1;
                border-radius: 12px;
                padding: 16px 18px;
                background: #ffffff;
            }
            .apx-breakdown-panel {
                display: flex;
                flex-direction: column;
                justify-content: space-between;
                gap: 16px;
            }
            .apx-panel-title {
                font-size: 15px;
                font-weight: 800;
                color: #0f172a;
            }
            .apx-radar-legend {
                display: flex;
                flex-wrap: wrap;
                gap: 14px;
                margin: 8px 0 6px;
                font-size: 12.5px;
                font-weight: 700;
                color: #334155;
            }
            .apx-leg-dot {
                display: inline-flex;
                align-items: center;
                gap: 6px;
            }
            .apx-leg-dot i {
                display: inline-block;
                width: 10px;
                height: 10px;
                border-radius: 50%;
            }
            .apx-radar-svg-wrap {
                display: flex;
                justify-content: center;
                align-items: center;
            }
            .apx-radar-svg-wrap svg {
                width: 100%;
                max-width: 470px;
                height: auto;
            }
            .apx-stack-bar {
                display: flex;
                width: 100%;
                height: 16px;
                border-radius: 999px;
                overflow: hidden;
                background: #e2e8f0;
                margin: 12px 0 16px;
            }
            .apx-stack-bar span { display: block; height: 100%; }
            .apx-approach-list {
                display: flex;
                flex-direction: column;
                gap: 12px;
            }
            .apx-bar-row {
                display: grid;
                grid-template-columns: 108px 1fr 125px;
                gap: 12px;
                align-items: center;
                font-size: 13.5px;
            }
            .apx-bar-name {
                display: inline-flex;
                align-items: center;
                gap: 8px;
                font-weight: 700;
                color: #1e293b;
            }
            .apx-bar-name i {
                display: inline-block;
                width: 10px;
                height: 10px;
                border-radius: 3px;
            }
            .apx-mini-track {
                height: 10px;
                border-radius: 999px;
                background: #e2e8f0;
                overflow: hidden;
            }
            .apx-mini-track div { height: 100%; border-radius: 999px; }
            .apx-bar-val {
                text-align: right;
                font-weight: 700;
                color: #0f172a;
                white-space: nowrap;
            }
            .apx-class-block {
                padding-top: 14px;
                border-top: 1px dashed #cbd5e1;
            }
            .apx-class-grid {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 10px;
                margin-top: 10px;
            }
            .apx-class-item {
                background: #f8fafc;
                border: 1px solid #e2e8f0;
                border-left: 4px solid #1D2357;
                border-radius: 8px;
                padding: 10px 12px;
                display: flex;
                justify-content: space-between;
                align-items: center;
                font-size: 13px;
                color: #334155;
            }
            .apx-class-item strong { font-size: 15px; color: #0f172a; }
            .apx-class-item small { font-size: 12px; color: #64748b; font-weight: 600; }
            .apx-table-card {
                border: 1px solid #cbd5e1;
                border-radius: 12px;
                padding: 14px 16px 12px;
                background: #ffffff;
            }
            .apx-table {
                width: 100%;
                border-collapse: collapse;
                font-size: 13px;
            }
            .apx-table thead th {
                background: #f1f5f9;
                color: #1e293b;
                font-weight: 800;
                padding: 9px 10px;
                border-top: 2px solid #1D2357;
                border-bottom: 1.5px solid #94a3b8;
                font-size: 12.5px;
            }
            .apx-table tbody td {
                padding: 6px 10px;
                border-bottom: 1px solid #e2e8f0;
                color: #1e293b;
                line-height: 1.3;
            }
            .apx-row-axis td {
                background: #f8fafc;
                padding-top: 8px;
                padding-bottom: 8px;
                font-size: 13.5px;
                color: #0f172a;
                border-top: 1px solid #cbd5e1;
            }
            .apx-row-axis.is-unclass td {
                background: #fffbeb;
                color: #92400e;
            }
            .apx-sub-label {
                padding-left: 28px !important;
                color: #334155;
                font-size: 12.5px;
            }
            .apx-row-sub.is-zero td { color: #94a3b8; }
            .apx-num {
                text-align: right;
                white-space: nowrap;
            }
            .apx-pct-badge {
                display: inline-block;
                padding: 1px 8px;
                border-radius: 999px;
                font-size: 12px;
                font-weight: 800;
                border: 1px solid #cbd5e1;
            }
            .apx-delta {
                display: inline-block;
                padding: 1px 7px;
                border-radius: 6px;
                font-size: 12px;
                font-weight: 800;
            }
            .apx-delta.is-sub { font-size: 11.5px; font-weight: 700; }
            .apx-delta.is-pos { background: #ecfdf5; color: #047857; }
            .apx-delta.is-neg { background: #fff1f2; color: #be123c; }
            .apx-delta.is-flat { background: #f1f5f9; color: #64748b; }
            .apx-row-total td {
                background: #eef2ff;
                border-top: 2px solid #1D2357;
                border-bottom: 2px solid #1D2357;
                font-weight: 800;
                font-size: 13.5px;
                color: #1D2357;
                padding: 9px 10px;
            }
            .apx-disclaimer {
                background: #f8fafc;
                border: 1px solid #cbd5e1;
                border-left: 4px solid #64748b;
                border-radius: 6px;
                padding: 10px 14px;
                font-size: 12px;
                color: #475569;
                line-height: 1.4;
            }
            .apx-sign-row {
                margin-top: auto;
                padding-top: 16px;
                border-top: 1px solid #cbd5e1;
                display: flex;
                justify-content: space-between;
                align-items: flex-end;
                gap: 32px;
            }
            .apx-sign-left {
                font-size: 13px;
                color: #475569;
                line-height: 1.6;
            }
            .apx-sign-meta strong { color: #0f172a; }
            .apx-sign-sys { font-size: 12px; color: #64748b; }
            .apx-sign-right {
                width: 300px;
                text-align: center;
                flex: 0 0 300px;
            }
            .apx-sign-title {
                font-size: 13.5px;
                font-weight: 800;
                color: #0f172a;
                letter-spacing: 0.04em;
            }
            .apx-sign-space { height: 90px; }
            .apx-sign-line {
                border-top: 1px solid #94a3b8;
                margin: 0 24px;
            }
        `;

        const fullHtml = this._wrapExportDocument(bodyHtml, css, 1240, 'Phụ Lục Hồ Sơ Phẫu Thuật');
        return { fullHtml, p1Main: p1, periodLabel, now, scope };
    },

    async _captureExportFrame(fullHtml, { width, minHeight, scale = 2 }) {
        const iframe = document.createElement('iframe');
        iframe.style.cssText = `position:fixed;top:-9999px;left:-9999px;width:${width + 60}px;height:${minHeight + 400}px;border:none;opacity:0;pointer-events:none`;
        document.body.appendChild(iframe);
        let freezeApplied = false;
        try {
            await new Promise((resolve) => {
                let done = false;
                const finish = () => { if (!done) { done = true; resolve(); } };
                iframe.onload = finish;
                setTimeout(finish, 4000);
                iframe.srcdoc = fullHtml;
            });

            const doc = iframe.contentDocument;
            if (doc && doc.fonts && doc.fonts.ready) {
                await Promise.race([
                    doc.fonts.ready.catch(() => {}),
                    new Promise(r => setTimeout(r, 3000))
                ]);
            }
            if (doc) {
                const imgs = Array.from(doc.images || []);
                await Promise.all(imgs.map(img => {
                    if (typeof img.decode === 'function') {
                        return Promise.race([
                            img.decode().catch(() => {}),
                            new Promise(r => setTimeout(r, 3000))
                        ]);
                    }
                    return Promise.resolve();
                }));
            }
            await new Promise(r => setTimeout(r, 120));

            const captureEl = doc && doc.getElementById('capture');
            if (!captureEl) throw new Error('Không tìm thấy vùng chụp ảnh #capture.');

            await Utils.loadScript('html2canvas');
            if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                MotionPrimitives.freezeForExport(true);
                freezeApplied = true;
            }
            const canvas = await html2canvas(captureEl, {
                scale,
                useCORS: true,
                backgroundColor: '#ffffff',
                logging: false,
                letterRendering: true,
                allowTaint: false,
                imageTimeout: 15000,
                windowWidth: width + 20,
                windowHeight: Math.max(minHeight, captureEl.scrollHeight) + 40
            });
            return canvas;
        } finally {
            if (freezeApplied && typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                MotionPrimitives.freezeForExport(false);
            }
            if (iframe.parentNode) {
                iframe.parentNode.removeChild(iframe);
            }
        }
    },

    async _downloadExportCanvas(canvas, filename, successMsg) {
        this._addProfileWatermark(canvas);
        const dataUrl = canvas.toDataURL('image/png');
        const dlHeaders = { 'Content-Type': 'application/json' };
        const dlToken = (typeof Auth !== 'undefined') ? Auth.getToken() : null;
        if (dlToken) dlHeaders['Authorization'] = 'Bearer ' + dlToken;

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
                await new Promise(r => setTimeout(r, 500));
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                Toast.success(successMsg);
                return;
            }
        } catch (e) {
            console.warn('Fallback to direct download:', e);
        }

        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => document.body.removeChild(a), 500);
        Toast.success(successMsg);
    },

    async exportProfileSummaryImage() {
        const isIndividual = this.primaryDoctorId !== 'dept_total' && this.primaryDoctorId !== 'dept_avg';
        if (!isIndividual) {
            Toast.info('Ảnh tóm tắt chỉ áp dụng cho bác sĩ cá nhân');
            return;
        }
        try {
            Toast.info('Đang tạo ảnh tóm tắt hồ sơ bác sĩ (2160×2700)...');
            this._ensureCatalogAndRerender();
            const surgeries = this.getSurgeriesInRange();
            const built = await this._buildProfileSummaryHtml(surgeries);
            if (!built || !built.doctor) {
                Toast.error('Không tìm thấy dữ liệu hồ sơ bác sĩ.');
                return;
            }
            const canvas = await this._captureExportFrame(built.fullHtml, { width: 1080, minHeight: 1350, scale: 2 });
            const pad = n => String(n).padStart(2, '0');
            const safeName = this._exportSlugify(built.doctor.name || 'HoSoBacSi');
            const safePeriod = this._exportSlugify(built.periodLabel);
            const d = built.now;
            const filename = `HoSo_BS_TomTat_${safeName}_${safePeriod}_${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}.png`;
            await this._downloadExportCanvas(canvas, filename, 'Đã xuất ảnh tóm tắt hồ sơ bác sĩ (Zalo 2160×2700) thành công.');
        } catch (err) {
            console.error('Export profile summary image error:', err);
            Toast.error('Lỗi khi xuất ảnh tóm tắt: ' + (err.message || err));
        }
    },

    async exportProfileImage(mode = 'appendix') {
        if (mode === 'summary') {
            return this.exportProfileSummaryImage();
        }
        const btns = document.querySelectorAll('.btn-export-profile');
        btns.forEach(b => { b.disabled = true; b.innerHTML = 'Đang tạo ảnh...'; });

        try {
            Toast.info('Đang tạo phụ lục chi tiết hồ sơ bác sĩ (khổ A4)...');
            this._ensureCatalogAndRerender();
            const surgeries = this.getSurgeriesInRange();
            const built = this._buildProfileExportHtml(surgeries);

            if (!built || !built.p1Main) {
                Toast.error('Không tìm thấy dữ liệu hồ sơ bác sĩ.');
                return;
            }

            const canvas = await this._captureExportFrame(built.fullHtml, { width: 1240, minHeight: 1754, scale: 2 });
            const pad = n => String(n).padStart(2, '0');
            const safeName = this._exportSlugify(built.p1Main.doctor.name || 'HoSoBacSi');
            const safePeriod = this._exportSlugify(built.periodLabel);
            const scopeSlug = built.scope === 'assist' ? 'PhuMo' : (built.scope === 'all' ? 'ThamGia' : 'MoChinh');
            const d = built.now;
            const filename = `HoSo_BS_PhuLuc_${safeName}_${scopeSlug}_${safePeriod}_${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}.png`;
            await this._downloadExportCanvas(canvas, filename, 'Đã xuất phụ lục chi tiết hồ sơ bác sĩ (A4 PNG) thành công.');
        } catch (err) {
            console.error('Export profile image error:', err);
            Toast.error('Lỗi khi xuất phụ lục hồ sơ: ' + (err.message || err));
        } finally {
            btns.forEach(b => {
                b.disabled = false;
                b.innerHTML = 'Phụ lục chi tiết (in A4)';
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

    _renderMobileLogbookCards(displayCases, allDocs, startIdx = 0) {
        const esc = (v) => this._esc(v);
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
                <div class="sstats-case-card" role="button" tabindex="0" onclick="SurgeryPage.viewDetail(${Number(s.id)})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();SurgeryPage.viewDetail(${Number(s.id)});}">
                    <div class="sstats-cc-top">
                        <span class="sstats-cc-idx">#${startIdx + idx + 1} · ${esc(dateStr)}</span>
                        <span class="surgery-type-badge" style="background:${typeInfo.color};color:${typeInfo.onColor || '#fff'}">${esc(typeInfo.label)}</span>
                    </div>
                    <div class="sstats-cc-patient">${s.patientName ? esc(Utils.normalizePatientName(s.patientName)) : (s.id ? 'BN #' + esc(s.id) : '—')} <span class="sstats-cc-byear">${s.birthYear ? `(${esc(s.birthYear)})` : ''}</span></div>
                    <div class="sstats-cc-diag">${esc(s.diagnosis || '—')}</div>
                    <div class="sstats-cc-method">${esc(s.method || '—')}</div>
                    <div class="sstats-cc-chips">
                        <span class="sstats-radar-tag" style="background:${axisInfo.color}18;color:${axisInfo.color};border:1px solid ${axisInfo.color}40">${axisInfo.icon} ${esc(axisInfo.label)}</span>
                        <span class="approach-tag approach-${esc(resolvedApproach)}">${esc(approachMap[resolvedApproach] || resolvedApproach)}</span>
                    </div>
                    <div class="sstats-cc-meta">
                        <span>🔪 ${esc(docName)}</span>
                        <span>⏱️ ${esc(durStr)}</span>
                    </div>
                </div>`;
            }).join('')}
        </div>`;
    },

    _renderSubAxisOptionsHtml(axis, currentSubAxis) {
        if (!axis || axis === 'all' || !this.SUB_AXIS_MAP[axis]) return '';
        const esc = (v) => this._esc(v);
        return `
            <div class="sstats-mfilter-field">
                <label class="sstats-mfilter-label" for="sstats-mfilter-subaxis">Phân nhóm con</label>
                <select id="sstats-mfilter-subaxis" class="form-control sstats-mfilter-select">
                    <option value="all">Tất cả phân nhóm con</option>
                    ${Object.entries(this.SUB_AXIS_MAP[axis]).map(([subKey, subName]) => `
                        <option value="${esc(subKey)}" ${currentSubAxis === subKey ? 'selected' : ''}>${esc(subName)}</option>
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
                            <option value="${this._esc(k)}" ${this.logbookFilterAxis === k ? 'selected' : ''}>${ax.icon} ${this._esc(ax.label)}</option>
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
        this.logbookPage = 1;
        Modal.close();
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },
    });
})();
