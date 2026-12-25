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
        return `<button id="sstats-export-profile-btn" type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();SurgeryStatsPage.exportProfileImage()" title="Xuất hình ảnh hồ sơ năng lực phẫu thuật viên (2K/Retina)">
            ${this._ico('camera', 15)}<span>Xuất hồ sơ bác sĩ</span>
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
