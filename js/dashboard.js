// ===== DASHBOARD PAGE =====
const DashboardPage = {
    _trendMonths: 6,
    _hiddenSeries: {},
    _mobileTab: 'today', // 'today' | 'analytics' (Mobile <= 768px)
    _activeTouchBarIndex: -1,
    _tooltipPinnedByTap: false,
    _myWorkSummary: null,
    _myWorkLoading: false,

    _ico(name, size = 15) {
        return (typeof PTDTTIcons !== 'undefined' && typeof PTDTTIcons.svg === 'function')
            ? PTDTTIcons.svg(name, size)
            : '';
    },

    setMobileTab(tab) {
        const next = (tab === 'analytics') ? 'analytics' : 'today';
        this._mobileTab = next;
        const pageEl = document.getElementById('dashboard-page');
        if (pageEl) {
            pageEl.setAttribute('data-mobile-tab', next);
        }
        document.querySelectorAll('.dash-mobile-tab-btn').forEach(btn => {
            const active = btn.getAttribute('data-dash-tab') === next;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        const tip = document.getElementById('trend-tooltip');
        if (tip && next !== 'analytics') {
            tip.classList.remove('visible');
            this._activeTouchBarIndex = -1;
        }
        if (next === 'analytics') {
            requestAnimationFrame(() => requestAnimationFrame(() => this.renderTrendChart()));
        }
    },

    render() {
        const staff = Store.getAll('staff');
        const patients = Store.getAll('patients');
        const tasks = Store.getAll('tasks');
        const plans = Store.getAll('plans');
        const surgeries = Store.getAll('surgeries') || [];
        const reports7h = Store.getAll('reports7h') || [];
        const reports16h = Store.getAll('reports16h') || [];

        const _now = new Date();
        const today = (typeof Utils !== 'undefined' && Utils.localDateStr) ? Utils.localDateStr(_now) : `${_now.getFullYear()}-${String(_now.getMonth()+1).padStart(2,'0')}-${String(_now.getDate()).padStart(2,'0')}`;

        // Surgery stats (live from SurgeryPage)
        SurgeryPage.init();
        const dailyS = SurgeryPage.getDailyStats();
        const weeklyS = SurgeryPage.getWeeklyStats();
        const monthlyS = SurgeryPage.getMonthlyStats();

        // MIS & Clinical Approach Metrics via shared SurgeryMetrics
        const monthCount = (this._trendMonths === 'year') ? (new Date().getMonth() + 1) : (parseInt(this._trendMonths) || 6);
        const recentMonths = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.getMonthlyTrend(surgeries, monthCount, _now) : [];
        const totalRecentCases = recentMonths.reduce((sum, m) => sum + (m.total || 0), 0);
        const minKey = (recentMonths.length > 0 && recentMonths[0]?.key) ? (recentMonths[0].key + '-01') : `${today.slice(0, 7)}-01`;
        const allRecentCases = surgeries.filter(s => {
            return s && s.date && s.date >= minKey && s.date <= today;
        });
        const misStats = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.calculateMIS(allRecentCases) : { misPct: 0, noisoiPct: 0, robotPct: 0, openPct: 0, misCases: 0, noisoi: 0, robot: 0, mo: 0 };
        const typeBreakdown = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.calculateTypeBreakdown(allRecentCases) : { yeucauPct: 0, chuongtrinhPct: 0, robotPct: 0, bankhanPct: 0, yeucau: 0, chuongtrinh: 0, robot: 0, bankhan: 0 };
        const avgRef = (typeof SurgeryMetrics !== 'undefined' && SurgeryMetrics.computeAverageReference)
            ? SurgeryMetrics.computeAverageReference(recentMonths)
            : { avgValue: null, completedCount: 0 };
        const avgMonthly = avgRef.avgValue !== null ? avgRef.avgValue.toFixed(1) : '—';

        // Inpatient Flow (Widget 3) from latest reports7h & reports16h (strictly chronological)
        const valid16h = [...reports16h].filter(r => r && r.totalPatients).sort((a,b) => b.date.localeCompare(a.date));
        const valid7h = [...reports7h].filter(r => r && r.totalPatients).sort((a,b) => b.date.localeCompare(a.date));
        const latest16h = valid16h[0] || {};
        const latest7h = valid7h[0] || {};

        // Compare chronological timestamps (7h is 07:00, 16h is 16:00)
        let latestReport = null;
        if (latest16h.date && latest7h.date) {
            const time16 = `${latest16h.date} 16:00`;
            const time7 = `${latest7h.date} 07:00`;
            latestReport = (time16 >= time7) 
                ? { ...latest16h, type: '16h', typeLabel: 'Báo cáo 16h', shortLabel: `16h · ${Utils.formatDateShort(latest16h.date)}` }
                : { ...latest7h, type: '7h', typeLabel: 'Báo cáo 7h', shortLabel: `7h · ${Utils.formatDateShort(latest7h.date)}` };
        } else if (latest16h.date) {
            latestReport = { ...latest16h, type: '16h', typeLabel: 'Báo cáo 16h', shortLabel: `16h · ${Utils.formatDateShort(latest16h.date)}` };
        } else if (latest7h.date) {
            latestReport = { ...latest7h, type: '7h', typeLabel: 'Báo cáo 7h', shortLabel: `7h · ${Utils.formatDateShort(latest7h.date)}` };
        }

        const currentInpatients = latestReport?.totalPatients || 0;
        const newAdmissions = latest16h.admissions || 0;
        const discharges = latest16h.discharges || 0;
        const fromHSCC = (latest7h.fromHSCC || 0) + (latest7h.fromHoiTinh || 0) + (latest7h.fromICU || 0) + (latest7h.fromGiaiAp || 0);

        // Duty staff
        const todayDutyKhoa = this.getTodayDutyByGroup(staff, today, 'khoa');
        const todayDutyCapCuu = this.getTodayDutyByGroup(staff, today, 'capcuu');

        // Birthday staff detection
        const todayBirthdays = this.getTodayBirthdays(staff, today);
        const canSeeApproval = (typeof SurgeryApprovalPage !== 'undefined' && typeof SurgeryApprovalPage.isFeatureVisibleForCurrentUser === 'function' && SurgeryApprovalPage.isFeatureVisibleForCurrentUser());
        const isAnalyticsTab = this._mobileTab === 'analytics';

        return `
        <div id="dashboard-page" class="dash-page" data-mobile-tab="${this._mobileTab}">
        <div class="page-header">
            <div>
                <h1 class="page-title">Tổng quan</h1>
                <p class="page-subtitle">Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân</p>
            </div>
            <div class="flex items-center gap-12 dash-header-right">
                <div>
                    <div class="dash-date-label tnum">${new Date().toLocaleDateString('vi-VN', {weekday:'long', day:'2-digit', month:'long', year:'numeric'})}</div>
                    <div id="live-clock" class="dash-clock tnum"></div>
                </div>
            </div>
        </div>

        <div class="dash-mobile-tabs" role="tablist" aria-label="Phân khu Tổng quan">
            <button type="button" class="dash-mobile-tab-btn ${!isAnalyticsTab ? 'is-active' : ''}" role="tab" aria-selected="${!isAnalyticsTab ? 'true' : 'false'}" data-dash-tab="today" onclick="DashboardPage.setMobileTab('today')">${this._ico('zap', 15)} Hôm nay</button>
            <button type="button" class="dash-mobile-tab-btn ${isAnalyticsTab ? 'is-active' : ''}" role="tab" aria-selected="${isAnalyticsTab ? 'true' : 'false'}" data-dash-tab="analytics" onclick="DashboardPage.setMobileTab('analytics')">${this._ico('trending-up', 15)} Phân tích</button>
        </div>

        <!-- TOP STATS GRID -->
        <div class="stats-grid">
            ${(() => {
                const allStaff = Store.getActiveStaff(today);
                const entries = Store.getAll('staffStatuses') || [];
                const absentList = [];
                allStaff.forEach(s => {
                    const dayEntry = entries.find(e => e.staffId === s.id && e.date === today);
                    let status = 'active';
                    if (dayEntry) status = dayEntry.status;
                    else if (s.statusType && s.statusType !== 'active' && s.statusFrom && s.statusTo && today >= s.statusFrom && today <= s.statusTo) status = s.statusType;
                    if (status !== 'active') {
                        const info = STAFF_STATUSES[status] || STAFF_STATUSES.active;
                        absentList.push(`${info.icon} ${s.name}`);
                    }
                });
                const present = allStaff.length - absentList.length;
                const isLow = absentList.length > 0 && (present / allStaff.length) < 0.8;
                return `<div class="stat-card stat-card-interactive slide-up" style="cursor:pointer" role="button" tabindex="0" data-dash-nav="staff-tracking" onclick="App.navigate('staff-tracking')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.navigate('staff-tracking');}" title="Nhấn để xem Theo dõi nhân sự">
                    <div class="stat-header">
                        <span class="stat-label">Nhân sự</span>
                        <div class="stat-icon ${isLow ? 'red' : 'cyan'}">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                <circle cx="7.5" cy="6" r="3.5" fill="currentColor"/>
                                <path d="M 1.5 18 C 1.5 13 4 11.5 7.5 11.5 C 11 11.5 13.5 13 13.5 18 Z" fill="currentColor"/>
                                <circle cx="17" cy="7" r="5" fill="currentColor" stroke="none"/>
                                <path d="M 17 4.5 V 9.5 M 14.5 7 H 19.5" stroke="var(--surface-card)" stroke-width="1.6"/>
                            </svg>
                        </div>
                    </div>
                    <div class="stat-value tnum"><span data-mp-num-key="dash:present">${present}</span><span class="stat-value-suffix">/${allStaff.length}</span></div>
                    <div class="stat-change">${absentList.length ? absentList.join(' · ') : `${this._ico('check-circle', 13)} Đủ nhân sự`}</div>
                </div>`;
            })()}

            <div class="stat-card stat-card-interactive slide-up" style="cursor:pointer" role="button" tabindex="0" data-dash-nav="reports" onclick="App.navigate('reports')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.navigate('reports');}" title="Nhấn để xem Báo cáo buồng bệnh">
                <div class="stat-header">
                    <span class="stat-label">BN đang điều trị</span>
                    <div class="stat-icon purple">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6 6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6 6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>
                    </div>
                </div>
                <div class="stat-value tnum">${currentInpatients > 0 ? `<span data-mp-num-key="dash:inpatients">${currentInpatients}</span>` : '—'}</div>
                <div class="stat-change tnum">${this._ico('clipboard', 13)} ${latestReport ? latestReport.shortLabel : 'Đang cập nhật'}</div>
            </div>

            <div class="stat-card stat-card-interactive slide-up" style="cursor:pointer" role="button" tabindex="0" data-dash-nav="surgery" onclick="App.navigate('surgery')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.navigate('surgery');}" title="Nhấn để xem Lịch mổ tuần">
                <div class="stat-header">
                    <span class="stat-label">PT hôm nay</span>
                    <div class="stat-icon green">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M 19 3.5 L 12 10.5" stroke-width="2.8" stroke-linecap="square"/>
                            <path d="M 12 10.5 L 5 17.5 C 4 19 6.5 19.5 8 18 L 13.5 12.5 Z" fill="currentColor" fill-opacity="0.2"/>
                            <line x1="4" y1="21" x2="20" y2="21" stroke-dasharray="3.5 2.5" stroke-width="1.6"/>
                        </svg>
                    </div>
                </div>
                <div class="stat-value tnum" data-mp-num-key="dash:daily">${dailyS.total}</div>
                ${(() => {
                    const shortTypeMap = { chuongtrinh: 'CT', yeucau: 'YC', bankhan: 'BK', robot: 'Robot' };
                    const fullSummary = Object.entries(SURGERY_TYPES).map(([k, t]) => `${t.label}: ${dailyS[k] || 0}`).join(' · ');
                    const compactParts = Object.entries(SURGERY_TYPES)
                        .filter(([k]) => (dailyS[k] || 0) > 0)
                        .map(([k, t]) => `${shortTypeMap[k] || t.label}: ${dailyS[k]}`);
                    const compactSummary = compactParts.length > 0 ? compactParts.join(' · ') : 'Chưa có ca mổ';
                    return `<div class="stat-change stat-change-surgery tnum" title="${fullSummary}">${compactSummary}</div>`;
                })()}
            </div>

            <div class="stat-card stat-card-interactive slide-up" style="cursor:pointer" role="button" tabindex="0" data-dash-nav="plans" onclick="App.navigate('plans')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.navigate('plans');}" title="Nhấn để xem Lịch kế hoạch chi tiết">
                <div class="stat-header">
                    <span class="stat-label">Kế hoạch tháng ${parseInt(_now.getMonth() + 1)}</span>
                    <div class="stat-icon amber">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                            <line x1="16" y1="2" x2="16" y2="6" />
                            <line x1="8" y1="2" x2="8" y2="6" />
                            <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                    </div>
                </div>
                <div class="stat-value tnum" data-mp-num-key="dash:plans">${(plans || []).filter(p => p.date && p.date.startsWith(today.slice(0, 7))).length}</div>
                <div class="stat-change">${this._ico('calendar', 13)} Lịch SHCM &amp; công tác khoa</div>
            </div>
        </div>

        ${this.renderBirthdayBanner(todayBirthdays, today)}

        ${this.renderMyWorkPanel(surgeries, reports7h, reports16h, today, _now)}

        <div class="dash-quick-shortcuts" role="navigation" aria-label="Lối tắt nhanh">
            <button type="button" class="dash-shortcut-pill" data-dash-shortcut="robot-schedule" onclick="App.navigate('robot-schedule')">${this._ico('bot', 15)} Mổ Robot</button>
            <button type="button" class="dash-shortcut-pill" data-dash-shortcut="rooms" onclick="App.navigate('rooms')">${this._ico('bed', 15)} Phòng bệnh</button>
            ${canSeeApproval ? `<button type="button" class="dash-shortcut-pill" data-dash-shortcut="surgery-approval" onclick="App.navigate('surgery-approval')">${this._ico('check-circle', 15)} Duyệt mổ</button>` : ''}
            <button type="button" class="dash-shortcut-pill" data-dash-shortcut="schedule" onclick="App.navigate('schedule')">${this._ico('calendar', 15)} Phân công trực</button>
        </div>

        <!-- HERO ANALYTICS ROW (2/3 + 1/3 Grid) -->
        <div class="hero-analytics-row slide-up">
            <!-- Left Column: Combo Stacked Bar + Spline Trend Chart -->
            <div class="trend-chart-card">
                <div class="trend-chart-header">
                    <div>
                        <div class="trend-chart-title">${this._ico('trending-up', 17)} Xu hướng phẫu thuật ${this._trendMonths || 6} tháng</div>
                        <div class="trend-chart-subtitle">Cơ cấu loại phẫu thuật &amp; tổng số ca theo tháng</div>
                    </div>
                    <div class="trend-filter-pills">
                        <button type="button" class="trend-filter-btn ${this._trendMonths === 6 ? 'active' : ''}" onclick="DashboardPage.setTrendFilter(6)">6 Tháng</button>
                        <button type="button" class="trend-filter-btn ${this._trendMonths === 12 ? 'active' : ''}" onclick="DashboardPage.setTrendFilter(12)">12 Tháng</button>
                        <button type="button" class="trend-filter-btn ${this._trendMonths === 'year' ? 'active' : ''}" onclick="DashboardPage.setTrendFilter('year')">Năm 2026</button>
                    </div>
                </div>

                <!-- 4 Micro KPI Summary Strip -->
                <div class="trend-kpi-strip">
                    <div class="trend-kpi-item">
                        <div class="trend-kpi-lbl">Tổng số ca</div>
                        <div class="trend-kpi-val text-dark tnum">${totalRecentCases.toLocaleString('vi-VN')} <span class="trend-kpi-unit">ca</span></div>
                        <div class="trend-kpi-sub tnum">${recentMonths.length} tháng qua</div>
                    </div>
                    <div class="trend-kpi-item">
                        <div class="trend-kpi-lbl">Trung bình / tháng</div>
                        <div class="trend-kpi-val text-green tnum">${avgMonthly}${avgRef.avgValue !== null ? ' <span class="trend-kpi-unit">ca</span>' : ''}</div>
                        <div class="trend-kpi-sub tnum">${avgRef.completedCount > 0 ? `TB ${avgRef.completedCount} tháng trước` : 'Chưa đủ tháng hoàn tất'}</div>
                    </div>
                    <div class="trend-kpi-item">
                        <div class="trend-kpi-lbl">PT Yêu cầu</div>
                        <div class="trend-kpi-val text-amber tnum">${typeBreakdown.yeucauPct}%</div>
                        <div class="trend-kpi-sub tnum">${typeBreakdown.yeucau} ca</div>
                    </div>
                    <div class="trend-kpi-item">
                        <div class="trend-kpi-lbl">Xâm lấn tối thiểu (MIS)</div>
                        <div class="trend-kpi-val text-blue tnum">${misStats.misPct}%</div>
                        <div class="trend-kpi-sub tnum">Nội soi + Robot (${misStats.misCases} ca)</div>
                    </div>
                </div>

                <!-- Chart Canvas Container -->
                <div class="trend-chart-container" id="trend-chart-wrap">
                    <canvas id="trend-chart"></canvas>
                    <div class="trend-chart-tooltip" id="trend-tooltip"></div>
                </div>

                <!-- Togglable Legend (Exact colors from Lịch Mổ Tuần) -->
                <div class="trend-chart-legend">
                    <button type="button" class="trend-legend-item ${this._hiddenSeries['yeucau'] ? 'inactive' : ''}" data-series="yeucau" onclick="DashboardPage.toggleSeries('yeucau')">
                        <div class="trend-legend-dot trend-dot-yeucau"></div>
                        PT Yêu cầu
                    </button>
                    <button type="button" class="trend-legend-item ${this._hiddenSeries['chuongtrinh'] ? 'inactive' : ''}" data-series="chuongtrinh" onclick="DashboardPage.toggleSeries('chuongtrinh')">
                        <div class="trend-legend-dot trend-dot-chuongtrinh"></div>
                        PT Chương trình
                    </button>
                    <button type="button" class="trend-legend-item ${this._hiddenSeries['robot'] ? 'inactive' : ''}" data-series="robot" onclick="DashboardPage.toggleSeries('robot')">
                        <div class="trend-legend-dot trend-dot-robot"></div>
                        PT Robot
                    </button>
                    <button type="button" class="trend-legend-item ${this._hiddenSeries['bankhan'] ? 'inactive' : ''}" data-series="bankhan" onclick="DashboardPage.toggleSeries('bankhan')">
                        <div class="trend-legend-dot trend-dot-bankhan"></div>
                        Bán khẩn
                    </button>
                    <button type="button" class="trend-legend-item ${this._hiddenSeries['total'] ? 'inactive' : ''}" data-series="total" onclick="DashboardPage.toggleSeries('total')">
                        <div class="trend-legend-dot trend-dot-total"></div>
                        Tổng số ca
                    </button>
                    <div class="trend-legend-item trend-legend-ref" title="Đường trung bình các tháng lịch đã hoàn tất">
                        <div class="trend-legend-line-dashed"></div>
                        ${avgRef.avgValue !== null ? `TB ${avgRef.completedCount} tháng trước (${Math.round(avgRef.avgValue)} ca)` : 'Mốc TB (chưa đủ tháng)'}
                    </div>
                </div>
            </div>

            <!-- Right Column: 2 Clinical Widgets (Widget 1 & Widget 3) -->
            <div class="sidebar-widgets-column">
                <!-- WIDGET 1: Chỉ số Phẫu thuật Mũi nhọn (MIS Index) -->
                <div class="widget-card mis-widget">
                    <div class="widget-header-flex">
                        <h3 class="widget-title mb-0">${this._ico('bot', 17)} Phẫu thuật Mũi nhọn (MIS)</h3>
                        <span class="mis-score-badge">${this._ico('award', 13)} Ngoại khoa Hiện đại</span>
                    </div>

                    <div class="mis-content-wrap">
                        <div class="mis-donut-section">
                            <div class="mis-donut-box">
                                <svg viewBox="0 0 36 36" class="mis-donut-chart">
                                    <path class="mis-circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" stroke-width="3.5" fill="none"/>
                                    <!-- Noisoi arc (Green - Lịch mổ chuẩn) -->
                                    <path class="mis-circle-noisoi" stroke-dasharray="${misStats.noisoiPct}, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" stroke-width="3.8" stroke-linecap="round" fill="none"/>
                                    <!-- Robot arc (Navy - Lịch mổ chuẩn) -->
                                    <path class="mis-circle-robot" stroke-dashoffset="-${misStats.noisoiPct}" stroke-dasharray="${misStats.robotPct}, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" stroke-width="4.2" stroke-linecap="round" fill="none"/>
                                </svg>
                                <div class="mis-donut-center">
                                    <div class="mis-donut-val tnum">${misStats.misPct}%</div>
                                    <div class="mis-donut-lbl">MIS Rate</div>
                                </div>
                            </div>
                        </div>

                        <div class="mis-stat-list">
                            <div class="mis-stat-row mis-row-green">
                                <div class="mis-stat-icon-label">
                                    <span class="mis-dot green"></span>
                                    <span class="mis-stat-name">Nội soi (Laparoscopy)</span>
                                </div>
                                <div class="mis-stat-val-group">
                                    <span class="mis-stat-badge green tnum">${misStats.noisoi} ca</span>
                                    <span class="mis-stat-pct green tnum">${misStats.noisoiPct}%</span>
                                </div>
                            </div>
                            <div class="mis-stat-row mis-row-navy">
                                <div class="mis-stat-icon-label">
                                    <span class="mis-dot navy"></span>
                                    <span class="mis-stat-name">Phẫu thuật Robot</span>
                                </div>
                                <div class="mis-stat-val-group">
                                    <span class="mis-stat-badge navy tnum">${misStats.robot} ca</span>
                                    <span class="mis-stat-pct navy tnum">${misStats.robotPct}%</span>
                                </div>
                            </div>
                            <div class="mis-stat-row mis-row-rose">
                                <div class="mis-stat-icon-label">
                                    <span class="mis-dot rose"></span>
                                    <span class="mis-stat-name">Mổ mở &amp; Tầng sinh môn</span>
                                </div>
                                <div class="mis-stat-val-group">
                                    <span class="mis-stat-badge rose tnum">${misStats.mo} ca</span>
                                    <span class="mis-stat-pct rose tnum">${misStats.openPct}%</span>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="mis-stat-footer">
                        <small class="text-muted">${this._ico('lightbulb', 13)} Bao gồm phẫu thuật nội soi đại trực tràng, robot và bệnh lý hậu môn sàn chậu.</small>
                    </div>
                </div>

                <!-- WIDGET 3: Tình hình Buồng bệnh & Lưu chuyển Bệnh nhân -->
                <div class="widget-card bed-flow-widget">
                    <div class="widget-header-flex">
                        <h3 class="widget-title mb-0">${this._ico('bed', 17)} Lưu chuyển Buồng bệnh</h3>
                        <span class="badge badge-info tnum">${latestReport ? latestReport.shortLabel : 'Hôm nay'}</span>
                    </div>

                    <div class="bed-flow-grid">
                        <div class="bed-flow-tile bed-flow-cyan">
                            <div class="bed-flow-header">
                                <span class="bed-flow-icon" aria-hidden="true">${this._ico('building', 14)}</span>
                                <span class="bed-flow-lbl">BN Hiện diện</span>
                            </div>
                            <div class="bed-flow-num tnum">${currentInpatients}</div>
                            <div class="bed-flow-sub">Nội trú tại khoa</div>
                        </div>
                        <div class="bed-flow-tile bed-flow-green">
                            <div class="bed-flow-header">
                                <span class="bed-flow-icon" aria-hidden="true">${this._ico('download', 14)}</span>
                                <span class="bed-flow-lbl">Nhập viện mới</span>
                            </div>
                            <div class="bed-flow-num tnum">+${newAdmissions}</div>
                            <div class="bed-flow-sub">Trong 24h</div>
                        </div>
                        <div class="bed-flow-tile bed-flow-amber">
                            <div class="bed-flow-header">
                                <span class="bed-flow-icon" aria-hidden="true">${this._ico('upload', 14)}</span>
                                <span class="bed-flow-lbl">Xuất viện</span>
                            </div>
                            <div class="bed-flow-num tnum">-${discharges}</div>
                            <div class="bed-flow-sub">Hoàn tất điều trị</div>
                        </div>
                        <div class="bed-flow-tile bed-flow-purple">
                            <div class="bed-flow-header">
                                <span class="bed-flow-icon" aria-hidden="true">${this._ico('zap', 14)}</span>
                                <span class="bed-flow-lbl">Từ HSCC / Hồi tỉnh</span>
                            </div>
                            <div class="bed-flow-num tnum">${fromHSCC}</div>
                            <div class="bed-flow-sub">Nhận về phòng</div>
                        </div>
                    </div>
                    <div class="bed-flow-footer">
                        <small class="text-muted">${this._ico('clipboard', 13)} Dữ liệu đồng bộ từ Sổ giao ban 7h &amp; 16h của Điều dưỡng.</small>
                    </div>
                </div>
            </div>
        </div>

        <!-- BOTTOM OPERATIONAL GRID (2 Balanced Columns) -->
        <div class="duty-grid">
            <div class="widget-card slide-up">
                <h3 class="widget-title">${this._ico('building', 17)} Trực khoa hôm nay</h3>
                ${todayDutyKhoa.length > 0 ? (() => { const _c = [Utils.cssVar('--primary-fill') || '#1D2357', Utils.cssVar('--accent') || '#1878B4', '#7C4CD5', '#BF7900']; return todayDutyKhoa.map((item, i) => {
                    const eff = StaffPage.getEffectiveStatus(item.staff, today);
                    const statusInfo = STAFF_STATUSES[eff.status] || STAFF_STATUSES.active;
                    return `
                <div class="duty-item">
                    ${Utils.renderAvatar(item.staff, 'sm', { extraClass: 'duty-avatar', extraStyle: `background:${_c[i % _c.length]}` })}
                    <div class="duty-info">
                        <div class="duty-name">${item.staff.title ? item.staff.title + ' ' : ''}${item.staff.name}</div>
                        <div class="duty-role">${item.dutyType}</div>
                    </div>
                    <span class="badge ${eff.status === 'active' ? 'badge-success' : statusInfo.badge}">${eff.status === 'active' ? 'Sẵn sàng' : statusInfo.label}</span>
                </div>`;
                }).join(''); })() : '<p class="widget-empty-msg">Chưa phân công</p>'}
            </div>

            <div class="widget-card slide-up">
                <h3 class="widget-title">${this._ico('ambulance', 17)} Trực cấp cứu hôm nay</h3>
                ${todayDutyCapCuu.length > 0 ? (() => { const _c = ['#ef4444','#3b82f6','#1878B4','#f97316','#a855f7','#10b981']; return todayDutyCapCuu.map((item, i) => {
                    const eff = StaffPage.getEffectiveStatus(item.staff, today);
                    const statusInfo = STAFF_STATUSES[eff.status] || STAFF_STATUSES.active;
                    return `
                <div class="duty-item">
                    ${Utils.renderAvatar(item.staff, 'sm', { extraClass: 'duty-avatar', extraStyle: `background:${_c[i % _c.length]}` })}
                    <div class="duty-info">
                        <div class="duty-name">${item.staff.title ? item.staff.title + ' ' : ''}${item.staff.name}</div>
                        <div class="duty-role">${item.dutyType}</div>
                    </div>
                    <span class="badge ${eff.status === 'active' ? 'badge-success' : statusInfo.badge}">${eff.status === 'active' ? 'Sẵn sàng' : statusInfo.label}</span>
                </div>`;
                }).join(''); })() : '<p class="widget-empty-msg">Chưa phân công</p>'}
            </div>
        </div>
        </div>
        `;
    },

    afterRender() {
        // Live clock
        if (this._clockInterval) clearInterval(this._clockInterval);
        const updateClock = () => {
            const el = document.getElementById('live-clock');
            if (el) {
                const now = new Date();
                el.textContent = now.toLocaleTimeString('vi-VN', {hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false});
            }
        };
        updateClock();
        this._clockInterval = setInterval(updateClock, 1000);

        // Render trend chart
        setTimeout(() => this.renderTrendChart(), 50);

        // Fetch Zero-PHI live summary for My Work cards (robot queue, pending approvals)
        this._hydrateMyWorkSummary();

        // Window resize re-render
        if (!this._resizeHandler) {
            this._resizeHandler = () => {
                if (App.currentPage === 'dashboard') {
                    this.renderTrendChart();
                }
            };
            window.addEventListener('resize', this._resizeHandler);
        }

        // Listen for EMR data updates to re-render dashboard
        if (!this._emrListener) {
            this._emrListener = () => {
                if (App.currentPage === 'dashboard') App.renderCurrentPage();
            };
            window.addEventListener('emr-data-updated', this._emrListener);
        }

        // Listen for Theme switch to dynamically redraw canvas
        if (!this._themeObserver) {
            this._themeObserver = new MutationObserver(() => {
                if (App.currentPage === 'dashboard') {
                    this.renderTrendChart();
                }
            });
            this._themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        }
    },

    setTrendFilter(mode) {
        this._trendMonths = mode;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        } else {
            this.renderTrendChart();
        }
    },

    toggleSeries(seriesKey) {
        this._hiddenSeries[seriesKey] = !this._hiddenSeries[seriesKey];
        this.renderTrendChart();
        const legendItems = document.querySelectorAll('.trend-legend-item[data-series]');
        legendItems.forEach(el => {
            if (el.getAttribute('data-series') === seriesKey) {
                el.classList.toggle('inactive', !!this._hiddenSeries[seriesKey]);
            }
        });
    },

    _classifyRoleGroup(session) {
        const sid = Number(session?.staffId || 0);
        const r = String(session?.role || '').trim().toLowerCase();
        if (sid === 1 || sid === 2 || r.includes('trưởng khoa') || r.includes('phó trưởng khoa') || r.includes('ban chủ nhiệm')) {
            return 'bcn_surgeon';
        }
        if (r.includes('điều dưỡng') || r.includes('đdt') || sid === 3) {
            return 'nurse';
        }
        if (r.includes('học viên') || r.includes('nội trú') || r.includes('bsnt')) {
            return 'trainee';
        }
        if (r.includes('bác sĩ') || /\bbs\b/.test(r)) {
            return 'surgeon';
        }
        return 'support';
    },

    _buildLocalMyWorkSummary(surgeries, reports7h, reports16h, today, nowDate) {
        const session = (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') ? Auth.getSession() : null;
        const sid = Number(session?.staffId || 0);
        const d = (nowDate instanceof Date) ? nowDate : new Date();
        const day = d.getDay();
        const diffMon = (day === 0 ? -6 : 1 - day);
        const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffMon);
        const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
        const fmt = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const monStr = fmt(mon);
        const sunStr = fmt(sun);

        let myToday = 0;
        let myWeek = 0;
        let pendingApprovals = 0;
        (surgeries || []).forEach(s => {
            if (!s || s.isTestSandboxCase) return;
            const st = s.approval && s.approval.status;
            if (['submitted', 'emergency_exception_pending_ack', 'reapproval_required', 'preapproved'].includes(st)) pendingApprovals++;
            const sd = String(s.date || '').slice(0, 10);
            if (sid > 0 && [s.mainSurgeon, s.assistSurgeon1, s.assistSurgeon2, s.assistSurgeon3].some(x => Number(x) === sid)) {
                if (sd === today) myToday++;
                if (sd >= monStr && sd <= sunStr) myWeek++;
            }
        });

        const base = {
            today,
            roleGroup: this._classifyRoleGroup(session),
            isMondayMorning: (d.getDay() === 1 && d.getHours() >= 6 && d.getHours() < 12),
            isRobotAssistEditor: (sid === 1 || sid === 2 || sid === 12),
            mySurgeriesToday: myToday,
            mySurgeriesWeek: myWeek,
            robotConsultQueueCount: 0,
            robotMyConsultCount: 0,
            robotMyScheduledWeekCount: 0,
            pendingApprovalCount: pendingApprovals,
            report7hDoneToday: (reports7h || []).some(r => r && String(r.date || '').slice(0, 10) === today),
            report16hDoneToday: (reports16h || []).some(r => r && String(r.date || '').slice(0, 10) === today),
        };
        const cached = this._myWorkSummary;
        if (cached && cached.today === today && cached.roleGroup === base.roleGroup) {
            return { ...base, ...cached, report7hDoneToday: base.report7hDoneToday, report16hDoneToday: base.report16hDoneToday };
        }
        return base;
    },

    async openReportShortcut(tab, openForm) {
        if (typeof App === 'undefined' || !App.navigate) return;
        await App.navigate('reports');
        if (typeof ReportsPage !== 'undefined') {
            if (typeof ReportsPage.switchTab === 'function') {
                ReportsPage.switchTab(tab);
            }
            if (openForm) {
                if (tab === 'report7h' && typeof ReportsPage.openReport7hForm === 'function') {
                    ReportsPage.openReport7hForm(ReportsPage.selectedDate);
                } else if (tab === 'report16h' && typeof ReportsPage.openReport16hForm === 'function') {
                    ReportsPage.openReport16hForm(ReportsPage.selectedDate);
                }
            }
        }
    },

    renderMyWorkPanel(surgeries, reports7h, reports16h, today, nowDate) {
        const session = (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function') ? Auth.getSession() : null;
        if (!session) return '';
        const mw = this._buildLocalMyWorkSummary(surgeries, reports7h, reports16h, today, nowDate);
        const sid = Number(session.staffId || 0);
        const canSeeApproval = (typeof SurgeryApprovalPage !== 'undefined' && typeof SurgeryApprovalPage.isFeatureVisibleForCurrentUser === 'function' && SurgeryApprovalPage.isFeatureVisibleForCurrentUser());
        const rpt7Txt = mw.report7hDoneToday ? '✓ Đã nộp' : 'Chưa nộp';
        const rpt16Txt = mw.report16hDoneToday ? '✓ Đã nộp' : 'Chưa nộp';
        const card = (id, icon, title, sub, badgeHtml, onclickJs, extraCls = '') => `
            <button type="button" class="dash-mw-card ${extraCls}" data-mw-card="${id}" onclick="${onclickJs}">
                <span class="dash-mw-icon" aria-hidden="true">${icon}</span>
                <span class="dash-mw-body">
                    <span class="dash-mw-title-row">
                        <strong class="dash-mw-card-title">${title}</strong>
                        ${badgeHtml || ''}
                    </span>
                    <span class="dash-mw-card-sub">${sub}</span>
                </span>
                <span class="dash-mw-arrow" aria-hidden="true">→</span>
            </button>`;

        let roleLabel = 'Theo dõi công tác khoa';
        let bodyHtml = '';

        if (mw.roleGroup === 'bcn_surgeon') {
            roleLabel = 'Ban Chủ nhiệm & Bác sĩ chính';
            const urgentBadge = (mw.isMondayMorning && mw.pendingApprovalCount > 0)
                ? `<span class="dash-mw-badge is-warn">Ưu tiên sáng thứ 2 (${mw.pendingApprovalCount})</span>`
                : (mw.pendingApprovalCount > 0 ? `<span class="dash-mw-badge is-warn">${mw.pendingApprovalCount} chờ</span>` : `<span class="dash-mw-badge is-ok">Đã xử lý</span>`);
            const apprTarget = canSeeApproval ? `App.navigate('surgery-approval')` : `App.navigate('surgery')`;
            bodyHtml = `
                <div class="dash-mw-branch">
                    <div class="dash-mw-section-lbl" data-mw-branch="surgeon">${this._ico('stethoscope', 14)} Vai trò Bác sĩ chính</div>
                    <div class="dash-mw-grid">
                        ${card('my-surgeries', this._ico('activity', 16), 'Ca mổ của tôi', `Hôm nay: <strong>${mw.mySurgeriesToday}</strong> · Tuần này: <strong>${mw.mySurgeriesWeek}</strong>`, `<span class="dash-mw-badge is-info tnum">${mw.mySurgeriesToday} hôm nay</span>`, `App.navigate('surgery')`)}
                        ${card('my-robot', this._ico('bot', 16), 'Tư vấn &amp; lịch mổ Robot', `Chờ/lịch TV: <strong>${mw.robotConsultQueueCount}</strong> · Ca của tôi tuần: <strong>${mw.robotMyScheduledWeekCount}</strong>`, mw.robotConsultQueueCount > 0 ? `<span class="dash-mw-badge is-warn tnum">${mw.robotConsultQueueCount} chờ TV</span>` : `<span class="dash-mw-badge is-neutral">Ổn định</span>`, `App.navigate('robot-schedule')`)}
                    </div>
                </div>
                <div class="dash-mw-branch">
                    <div class="dash-mw-section-lbl" data-mw-branch="bcn">${this._ico('building', 14)} Vai trò Ban Chủ nhiệm</div>
                    <div class="dash-mw-grid">
                        ${card('bcn-approvals', this._ico('check-circle', 16), 'Duyệt mổ chờ phê duyệt', mw.pendingApprovalCount > 0 ? `Có <strong>${mw.pendingApprovalCount}</strong> hồ sơ chờ BCN duyệt` : 'Không có hồ sơ tồn đọng chờ duyệt', urgentBadge, apprTarget, (mw.isMondayMorning && mw.pendingApprovalCount > 0) ? 'is-urgent' : '')}
                        ${card('bcn-reports', this._ico('clipboard', 16), 'Báo cáo 7h/16h &amp; Số liệu', `7h: <strong>${rpt7Txt}</strong> · 16h: <strong>${rpt16Txt}</strong>`, `<span class="dash-mw-badge is-neutral">Thống kê PT →</span>`, `DashboardPage.openReportShortcut('report16h', false)`)}
                    </div>
                </div>`;
        } else if (mw.roleGroup === 'surgeon') {
            roleLabel = 'Bác sĩ chính';
            const thirdCard = sid === 12
                ? card('robot-assist', this._ico('handshake', 16), 'Phân công Phụ 1–4 Robot', 'Mở bảng Robot chính thức trong Phân công tuần', `<span class="dash-mw-badge is-info">BS Minh</span>`, `App.navigate('schedule')`)
                : card('my-schedule', this._ico('calendar', 16), 'Phân công trực &amp; lịch tuần', 'Xem lịch Trực khoa, Trực BV &amp; Phòng khám', '', `App.navigate('schedule')`);
            bodyHtml = `
                <div class="dash-mw-grid">
                    ${card('my-surgeries', this._ico('activity', 16), 'Ca mổ của tôi', `Hôm nay: <strong>${mw.mySurgeriesToday}</strong> · Tuần này: <strong>${mw.mySurgeriesWeek}</strong>`, `<span class="dash-mw-badge is-info tnum">${mw.mySurgeriesToday} hôm nay</span>`, `App.navigate('surgery')`)}
                    ${card('my-robot', this._ico('bot', 16), 'Tư vấn &amp; lịch mổ Robot', `Chờ/lịch TV: <strong>${mw.robotConsultQueueCount}</strong> · Ca của tôi tuần: <strong>${mw.robotMyScheduledWeekCount}</strong>`, mw.robotMyConsultCount > 0 ? `<span class="dash-mw-badge is-warn tnum">${mw.robotMyConsultCount} ca TV</span>` : '', `App.navigate('robot-schedule')`)}
                    ${thirdCard}
                </div>`;
        } else if (mw.roleGroup === 'trainee') {
            roleLabel = 'Bác sĩ học viên / Nội trú';
            bodyHtml = `
                <div class="dash-mw-grid">
                    ${card('trainee-surgery', this._ico('plus', 16), 'Nhập ca Lịch mổ tuần', `Hôm nay bạn tham gia <strong>${mw.mySurgeriesToday}</strong> ca · Bấm thêm hoặc cập nhật ca`, `<span class="dash-mw-badge is-info">Lịch mổ</span>`, `App.navigate('surgery')`)}
                    ${card('trainee-report16', this._ico('stethoscope', 16), 'Báo cáo 16h hôm nay', mw.report16hDoneToday ? 'Đã nộp báo cáo 16h hôm nay — Bấm để xem hoặc sửa' : 'Chưa nộp báo cáo 16h — Bấm để tạo nhanh (tự điền số liệu)', `<span class="dash-mw-badge ${mw.report16hDoneToday ? 'is-ok' : 'is-warn'}">${rpt16Txt}</span>`, `DashboardPage.openReportShortcut('report16h', ${!mw.report16hDoneToday})`, !mw.report16hDoneToday ? 'is-urgent' : '')}
                </div>`;
        } else if (mw.roleGroup === 'nurse') {
            roleLabel = 'Điều dưỡng / ĐD Trưởng';
            bodyHtml = `
                <div class="dash-mw-grid">
                    ${card('nurse-report7', this._ico('user-check', 16), 'Báo cáo 7h hôm nay', mw.report7hDoneToday ? 'Đã nộp báo cáo 7h sáng nay — Bấm để xem hoặc sửa' : 'Chưa nộp báo cáo 7h — Bấm tạo nhanh (1 cột chữ lớn)', `<span class="dash-mw-badge ${mw.report7hDoneToday ? 'is-ok' : 'is-warn'}">${rpt7Txt}</span>`, `DashboardPage.openReportShortcut('report7h', ${!mw.report7hDoneToday})`, !mw.report7hDoneToday ? 'is-urgent' : '')}
                    ${card('nurse-rooms', this._ico('bed', 16), 'Phòng bệnh &amp; Trực ĐD', 'Xem sơ đồ 11 phòng (3 POD) &amp; lịch trực Điều dưỡng', `<span class="dash-mw-badge is-neutral">Buồng bệnh</span>`, `App.navigate('rooms')`)}
                </div>`;
        } else {
            roleLabel = session.role || 'Nhân sự khoa';
            bodyHtml = `
                <div class="dash-mw-grid">
                    ${card('sup-surgery', this._ico('activity', 16), 'Lịch mổ tuần hôm nay', 'Theo dõi danh sách ca phẫu thuật trong ngày', '', `App.navigate('surgery')`)}
                    ${card('sup-rooms', this._ico('bed', 16), 'Sơ đồ Phòng bệnh', 'Tra cứu 11 phòng Tầng 7 Tòa B &amp; bác sĩ phụ trách', '', `App.navigate('rooms')`)}
                    ${card('sup-plans', this._ico('calendar', 16), 'Kế hoạch tháng', 'Xem lịch sinh hoạt chuyên môn &amp; công tác khoa', '', `App.navigate('plans')`)}
                </div>`;
        }

        return `
        <section id="dash-my-work-panel" class="dash-my-work-panel slide-up" data-role-group="${mw.roleGroup}" aria-label="Việc của tôi theo vai trò">
            <div class="dash-mw-header">
                <div class="dash-mw-hdr-left">
                    <span class="dash-mw-kicker">${this._ico('target', 16)} Việc của tôi</span>
                    <span class="dash-mw-role-pill">${Utils.escapeHtml(roleLabel)}</span>
                </div>
                <span class="dash-mw-hint">Chạm thẻ để mở nhanh</span>
            </div>
            ${bodyHtml}
        </section>`;
    },

    async _hydrateMyWorkSummary() {
        if (this._myWorkLoading) return;
        const token = (typeof Auth !== 'undefined' && typeof Auth.getToken === 'function') ? Auth.getToken() : null;
        if (!token) return;
        this._myWorkLoading = true;
        try {
            const res = await fetch('/api/dashboard/my-work', {
                headers: { 'Authorization': 'Bearer ' + token },
                cache: 'no-store',
            });
            if (!res.ok) return;
            const summary = await res.json();
            if (!summary || !summary.roleGroup) return;
            this._myWorkSummary = summary;
            if (typeof App !== 'undefined' && App.currentPage === 'dashboard') {
                const el = document.getElementById('dash-my-work-panel');
                if (el) {
                    const tmp = document.createElement('div');
                    tmp.innerHTML = this.renderMyWorkPanel(
                        Store.getAll('surgeries') || [],
                        Store.getAll('reports7h') || [],
                        Store.getAll('reports16h') || [],
                        summary.today || (typeof Utils !== 'undefined' && Utils.localDateStr ? Utils.localDateStr(new Date()) : ''),
                        new Date()
                    );
                    const nextEl = tmp.firstElementChild;
                    if (nextEl) el.replaceWith(nextEl);
                }
            }
        } catch (_) {
            // Keep Store-computed fallback quietly on network/offline edge
        } finally {
            this._myWorkLoading = false;
        }
    },

    // RENDER ADVANCED COMBO STACKED BAR + SPLINE TREND CHART
    renderTrendChart() {
        const canvas = document.getElementById('trend-chart');
        if (!canvas) return;
        const wrap = document.getElementById('trend-chart-wrap');
        if (!wrap) return;

        // Guard hidden container (e.g. when mobile sub-view 'today' is active)
        const w = wrap.clientWidth;
        const h = wrap.clientHeight || 270;
        if (!w || w < 20 || !h || h < 20) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';

        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);

        const now = new Date();
        const surgeries = Store.getAll('surgeries') || [];
        let numMonths = 6;
        if (this._trendMonths === 12) numMonths = 12;
        else if (this._trendMonths === 'year') {
            numMonths = now.getMonth() + 1;
        }

        const data = SurgeryMetrics.getMonthlyTrend(surgeries, numMonths, now);
        if (!data || data.length === 0) return;

        const pad = w <= 440
            ? { top: 28, right: 12, bottom: 36, left: 36 }
            : { top: 32, right: 24, bottom: 38, left: 46 };
        const cW = w - pad.left - pad.right;
        const cH = h - pad.top - pad.bottom;

        // Calculate completed-months average reference (V2-04)
        const completedMonths = data.filter(m => !m.isCurrentMonth);
        const avgValue = completedMonths.length > 0
            ? completedMonths.reduce((s, m) => s + m.total, 0) / completedMonths.length
            : null;
        const allTotals = data.map(m => Math.max(m.total, m.runRateProjected || 0));
        const maxVal = Math.max(...allTotals, avgValue || 0, 10);
        const yMax = Math.ceil(maxVal / 50) * 50 || 250;

        const yOf = v => pad.top + cH - (v / yMax) * cH;
        const xOf = i => pad.left + (i + 0.5) * (cW / data.length);
        const barWidth = Math.min(Math.max((cW / data.length) * 0.46, 10), 44);

        const isDark = (document.documentElement.getAttribute('data-theme') === 'dark') ||
                       (localStorage.getItem('ptdtt_theme') === 'dark') ||
                       (!document.documentElement.getAttribute('data-theme') && !localStorage.getItem('ptdtt_theme') && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
        const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(148,163,184,0.18)';
        const textMuted = isDark ? '#94a3b8' : '#64748b';

        // 1. Draw Horizontal Grid Lines
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.font = '11px "Noto Sans", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillStyle = textMuted;

        const gridSteps = 4;
        for (let i = 0; i <= gridSteps; i++) {
            const val = Math.round((yMax / gridSteps) * i);
            const y = yOf(val);
            ctx.beginPath();
            ctx.moveTo(pad.left, y);
            ctx.lineTo(w - pad.right, y);
            ctx.stroke();
            ctx.fillText(val, pad.left - 8, y + 4);
        }

        // 2. Draw Benchmark Line (Completed Months Average Reference)
        if (avgValue !== null && avgValue > 0) {
            const yAvg = yOf(avgValue);
            ctx.save();
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = isDark ? 'rgba(245, 158, 11, 0.65)' : 'rgba(217, 119, 6, 0.75)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(pad.left, yAvg);
            ctx.lineTo(w - pad.right, yAvg);
            ctx.stroke();

            // Benchmark label on right
            ctx.font = '10px "Noto Sans", sans-serif';
            ctx.textAlign = 'right';
            ctx.fillStyle = isDark ? '#fbbf24' : '#d97706';
            ctx.fillText(`TB ${completedMonths.length} tháng trước: ${Math.round(avgValue)} ca`, w - pad.right, yAvg - 6);
            ctx.restore();
        }

        // 3. Draw Stacked Bars (Colors from CSS tokens)
        const seriesColors = {
            yeucau: Utils.cssVar('--stype-yeucau') || '#FFC107',
            chuongtrinh: Utils.cssVar('--stype-chuongtrinh') || '#1878B4',
            robot: Utils.cssVar('--stype-robot') || (isDark ? '#B2C1FD' : '#333C83'),
            bankhan: Utils.cssVar('--stype-bankhan') || (isDark ? '#CB242D' : '#AC011A')
        };

        const barCoordinates = [];

        data.forEach((m, i) => {
            const xCenter = xOf(i);
            const xLeft = xCenter - barWidth / 2;
            let currentYVal = 0;

            const hidden = this._hiddenSeries;
            const stackParts = [
                { key: 'yeucau', val: hidden['yeucau'] ? 0 : (m.byType.yeucau || 0), color: seriesColors.yeucau },
                { key: 'chuongtrinh', val: hidden['chuongtrinh'] ? 0 : (m.byType.chuongtrinh || 0), color: seriesColors.chuongtrinh },
                { key: 'robot', val: hidden['robot'] ? 0 : (m.byType.robot || 0), color: seriesColors.robot },
                { key: 'bankhan', val: hidden['bankhan'] ? 0 : (m.byType.bankhan || 0), color: seriesColors.bankhan }
            ];

            const activeStacks = stackParts.filter(p => p.val > 0);

            // Draw stacked segments
            activeStacks.forEach((part, partIdx) => {
                const yBottom = yOf(currentYVal);
                currentYVal += part.val;
                const yTop = yOf(currentYVal);
                const segHeight = yBottom - yTop;

                ctx.fillStyle = part.color;
                const isLastPart = (partIdx === activeStacks.length - 1);

                if (isLastPart && !m.isCurrentMonth) {
                    // Rounded top corners for topmost segment
                    ctx.beginPath();
                    const radius = 4;
                    ctx.moveTo(xLeft, yBottom);
                    ctx.lineTo(xLeft, yTop + radius);
                    ctx.quadraticCurveTo(xLeft, yTop, xLeft + radius, yTop);
                    ctx.lineTo(xLeft + barWidth - radius, yTop);
                    ctx.quadraticCurveTo(xLeft + barWidth, yTop, xLeft + barWidth, yTop + radius);
                    ctx.lineTo(xLeft + barWidth, yBottom);
                    ctx.closePath();
                    ctx.fill();
                } else {
                    ctx.fillRect(xLeft, yTop, barWidth, segHeight);
                }
            });

            barCoordinates.push({
                index: i,
                month: m,
                xCenter,
                xLeft,
                xRight: xLeft + barWidth,
                yTop: yOf(m.total),
                yBottom: yOf(0)
            });

            // X-axis label (compact when narrow with many months)
            const compactXLabel = (w <= 440 && data.length >= 9)
                ? `T${m.month}`
                : m.shortLabel;
            ctx.font = m.isCurrentMonth ? 'bold 10.5px "Noto Sans", sans-serif' : '10.5px "Noto Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = m.isCurrentMonth ? (Utils.cssVar('--accent') || '#1878B4') : textMuted;
            ctx.fillText(compactXLabel + (m.isCurrentMonth ? '*' : ''), xCenter, h - pad.bottom + 16);

            if (m.isCurrentMonth) {
                ctx.font = '9px "Noto Sans", sans-serif';
                ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
                ctx.fillText(w <= 440 ? `(${now.getDate()}/${m.month})` : `(tính đến ${now.getDate()}/${m.month})`, xCenter, h - pad.bottom + 28);
            }
        });

        // 4. Draw Spline Line for Total (if not hidden)
        if (!this._hiddenSeries['total']) {
            const points = data.map((m, i) => ({ x: xOf(i), y: yOf(m.total), val: m.total, isCur: m.isCurrentMonth }));

            ctx.save();
            ctx.strokeStyle = Utils.cssVar('--primary') || (isDark ? '#8EA5FA' : '#1D2357');
            ctx.lineWidth = 2.5;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';

            ctx.beginPath();
            points.forEach((pt, i) => {
                if (i === 0) ctx.moveTo(pt.x, pt.y);
                else {
                    const prev = points[i - 1];
                    const cpX = (prev.x + pt.x) / 2;
                    ctx.bezierCurveTo(cpX, prev.y, cpX, pt.y, pt.x, pt.y);
                }
            });
            ctx.stroke();

            // Total circular badges
            points.forEach(pt => {
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
                ctx.fillStyle = Utils.cssVar('--bg-primary') || (isDark ? '#0F172A' : '#ffffff');
                ctx.fill();
                ctx.strokeStyle = Utils.cssVar('--primary') || (isDark ? '#8EA5FA' : '#1D2357');
                ctx.lineWidth = 2.5;
                ctx.stroke();

                // Number label on top
                if (!pt.isCur) {
                    ctx.font = 'bold 10px "Noto Sans", sans-serif';
                    ctx.textAlign = 'center';
                    ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
                    ctx.fillText(pt.val, pt.x, pt.y - 8);
                }
            });
            ctx.restore();
        }

        // 5. Tooltip on Hover (Desktop) & Tap/Click (Android & iPhone)
        this._activeTouchBarIndex = -1;
        const hideTooltip = () => {
            const t = document.getElementById('trend-tooltip');
            if (t) t.classList.remove('visible');
            this._activeTouchBarIndex = -1;
            this._tooltipPinnedByTap = false;
        };

        const showTooltipAtClientX = (clientX, isTap = false) => {
            const rect = canvas.getBoundingClientRect();
            const mx = clientX - rect.left;
            const tooltip = document.getElementById('trend-tooltip');
            if (!tooltip) return;

            let hovered = barCoordinates.find(b => mx >= b.xLeft - 6 && mx <= b.xRight + 6);
            if (!hovered) {
                let closest = -1, minD = Infinity;
                barCoordinates.forEach((b, idx) => {
                    const d = Math.abs(mx - b.xCenter);
                    if (d < minD) { minD = d; closest = idx; }
                });
                if (closest >= 0 && minD < (cW / data.length) * 0.6) {
                    hovered = barCoordinates[closest];
                }
            }

            if (!hovered) {
                hideTooltip();
                return;
            }

            if (isTap && this._tooltipPinnedByTap && this._activeTouchBarIndex === hovered.index && tooltip.classList.contains('visible')) {
                hideTooltip();
                return;
            }

            const m = hovered.month;
            const dd = String(now.getDate()).padStart(2, '0');
            const mm = String(m.month).padStart(2, '0');
            const statusTag = m.isCurrentMonth
                ? `<span class="trend-tooltip-badge live">Tháng hiện tại (tính đến ${dd}/${mm})</span>`
                : '<span class="trend-tooltip-badge">Hoàn tất</span>';

            let comparisonLine = 'Chưa có mốc trung bình các tháng trước để so sánh';
            if (avgValue !== null && avgValue > 0) {
                const roundedAvg = Math.round(avgValue);
                if (m.isCurrentMonth) {
                    const pctOfAvg = Math.round((m.total / avgValue) * 100);
                    comparisonLine = `Đã ghi nhận <strong>${m.total} ca</strong> (bằng <strong>${pctOfAvg}%</strong> mức TB ${completedMonths.length} tháng trước: ${roundedAvg} ca)`;
                } else {
                    const diffPct = Math.round(((m.total - avgValue) / avgValue) * 100);
                    if (diffPct > 0) {
                        comparisonLine = `Cao hơn TB ${completedMonths.length} tháng trước (${roundedAvg} ca) <strong>+${diffPct}%</strong>`;
                    } else if (diffPct < 0) {
                        comparisonLine = `Thấp hơn TB ${completedMonths.length} tháng trước (${roundedAvg} ca) <strong>${diffPct}%</strong>`;
                    } else {
                        comparisonLine = `Tương đương TB ${completedMonths.length} tháng trước (${roundedAvg} ca) <strong>(0%)</strong>`;
                    }
                }
            }

            let coverageHtml = '';
            if (m.isCurrentMonth) {
                const formattedLatest = m.latestCaseDateInMonth
                    ? String(m.latestCaseDateInMonth).split('T')[0].split('-').reverse().join('/')
                    : '—';
                const latestInfo = m.total > 0
                    ? `Ngày có ca gần nhất trên lịch: <strong>${formattedLatest}</strong>`
                    : `Chưa có ca mổ nào trên lịch từ 01/${mm} đến ${dd}/${mm}`;
                const afterTodayInfo = (m.scheduledAfterToday || 0) > 0
                    ? `<div class="trend-proj-sub">Đã xếp lịch sau ngày ${dd}/${mm}: <strong>+${m.scheduledAfterToday} ca</strong></div>`
                    : '';
                coverageHtml = `
                    <div class="trend-tooltip-proj-box">
                        <div class="trend-proj-title">${latestInfo}</div>
                        ${afterTodayInfo}
                        <div class="trend-proj-sub">${comparisonLine}</div>
                    </div>`;
            } else {
                coverageHtml = `
                    <div class="trend-tooltip-proj-box">
                        <div class="trend-proj-sub">${comparisonLine}</div>
                    </div>`;
            }

            tooltip.innerHTML = `
                <div class="trend-tooltip-header">
                    <strong>${m.label}</strong>
                    ${statusTag}
                </div>
                <div class="trend-tooltip-total-row">
                    <span>${m.isCurrentMonth ? `Số ca ghi nhận trên lịch (tính đến ${dd}/${mm}):` : 'Tổng số ca:'}</span>
                    <strong class="trend-tooltip-total-num">${m.total} ca</strong>
                </div>
                <div class="trend-tooltip-breakdown">
                    <div class="trend-tooltip-row">
                        <span><span class="trend-legend-dot trend-dot-yeucau"></span> PT Yêu cầu</span>
                        <strong>${m.byType.yeucau} <small>(${m.total > 0 ? (m.byType.yeucau/m.total*100).toFixed(1) : 0}%)</small></strong>
                    </div>
                    <div class="trend-tooltip-row">
                        <span><span class="trend-legend-dot trend-dot-chuongtrinh"></span> PT Chương trình</span>
                        <strong>${m.byType.chuongtrinh} <small>(${m.total > 0 ? (m.byType.chuongtrinh/m.total*100).toFixed(1) : 0}%)</small></strong>
                    </div>
                    <div class="trend-tooltip-row">
                        <span><span class="trend-legend-dot trend-dot-robot"></span> PT Robot</span>
                        <strong>${m.byType.robot} <small>(${m.total > 0 ? (m.byType.robot/m.total*100).toFixed(1) : 0}%)</small></strong>
                    </div>
                    <div class="trend-tooltip-row">
                        <span><span class="trend-legend-dot trend-dot-bankhan"></span> Bán khẩn</span>
                        <strong>${m.byType.bankhan} <small>(${m.total > 0 ? (m.byType.bankhan/m.total*100).toFixed(1) : 0}%)</small></strong>
                    </div>
                </div>
                <div class="trend-tooltip-mis-row">
                    <span>${this._ico('sparkles', 13)} Tỉ lệ MIS (Nội soi + Robot):</span>
                    <strong class="text-blue">${m.mis.misPct}%</strong>
                </div>
                ${coverageHtml}
            `;
            tooltip.classList.add('visible');
            this._activeTouchBarIndex = hovered.index;
            this._tooltipPinnedByTap = Boolean(isTap);

            // Clamped positioning strictly inside chart wrap width
            const tipW = Math.min(tooltip.offsetWidth || 220, Math.max(w - 16, 160));
            let leftPos = hovered.xCenter - tipW / 2;
            if (leftPos < 8) leftPos = 8;
            if (leftPos + tipW > w - 8) leftPos = Math.max(8, w - tipW - 8);
            tooltip.style.left = leftPos + 'px';
            tooltip.style.top = '8px';
        };

        let touchStart = null;
        let skipNextClick = false;
        canvas.onmousemove = (e) => showTooltipAtClientX(e.clientX, false);
        canvas.onmouseleave = hideTooltip;
        canvas.ontouchstart = (e) => {
            if (e.touches && e.touches.length === 1) {
                touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }
        };
        canvas.ontouchend = (e) => {
            if (!touchStart || !e.changedTouches || !e.changedTouches.length) return;
            const t = e.changedTouches[0];
            if (Math.abs(t.clientX - touchStart.x) < 12 && Math.abs(t.clientY - touchStart.y) < 12) {
                skipNextClick = true;
                showTooltipAtClientX(t.clientX, true);
            }
            touchStart = null;
        };
        canvas.onclick = (e) => {
            if (skipNextClick) {
                skipNextClick = false;
                return;
            }
            showTooltipAtClientX(e.clientX, true);
        };
    },

    // Birthday Logic
    getTodayBirthdays(allStaff, todayStr) {
        if (!allStaff || !allStaff.length) return null;

        // Support Demo Mode via URL params (?demo_bday=hang, ?bday=hang, ?demo_birthday=hang) or window.__DEMO_BDAY__
        try {
            let demoQuery = (typeof window !== 'undefined') ? (window.__DEMO_BDAY__ || null) : null;
            if (!demoQuery && typeof window !== 'undefined' && window.location && window.location.search) {
                const urlParams = new URLSearchParams(window.location.search);
                demoQuery = urlParams.get('demo_bday') || urlParams.get('bday') || urlParams.get('demo_birthday');
            }

            if (demoQuery) {
                const stripVn = (str) => (str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
                const q = String(demoQuery).trim().toLowerCase();
                const cleanQ = stripVn(q);
                const matched = allStaff.filter(s => {
                    const rawName = (s.name || '').toLowerCase();
                    const cleanName = stripVn(s.name);
                    const role = (s.role || '').toLowerCase();
                    const title = (s.title || '').toLowerCase();
                    const idStr = String(s.id);
                    return rawName.includes(q) || cleanName.includes(cleanQ) || idStr === q || role.includes(q) || title.includes(q);
                });

                if (matched.length > 0) {
                    const sample = matched[0];
                    let dateStr = '05.05';
                    if (sample.dob) {
                        const p = sample.dob.split(/[-/.]/);
                        if (p.length === 3) {
                            dateStr = sample.dob.includes('-') ? `${p[2].padStart(2, '0')}.${p[1].padStart(2, '0')}` : `${p[0].padStart(2, '0')}.${p[1].padStart(2, '0')}`;
                        }
                    }
                    return {
                        isToday: true,
                        isTestPreview: false,
                        staff: matched,
                        dateStr: dateStr,
                        daysLeft: 0
                    };
                }
            }
        } catch (e) {
            console.warn('Birthday demo detection error:', e);
        }

        const parts = (todayStr || '').split('-');
        if (parts.length < 3) return null;

        const targetMonth = parts[1];
        const targetDay = parts[2];
        const exactMatches = allStaff.filter(s => {
            const dob = s.dob || '';
            if (!dob) return false;
            let m = '', d = '';
            if (dob.includes('-')) {
                const p = dob.split('-');
                if (p.length === 3) { m = p[1].padStart(2, '0'); d = p[2].padStart(2, '0'); }
            } else if (dob.includes('/')) {
                const p = dob.split('/');
                if (p.length === 3) { d = p[0].padStart(2, '0'); m = p[1].padStart(2, '0'); }
            } else if (dob.includes('.')) {
                const p = dob.split('.');
                if (p.length === 3) { d = p[0].padStart(2, '0'); m = p[1].padStart(2, '0'); }
            }
            return m === targetMonth && d === targetDay;
        });

        if (exactMatches.length > 0) {
            return {
                isToday: true,
                isTestPreview: false,
                staff: exactMatches,
                dateStr: `${targetDay}.${targetMonth}`,
                daysLeft: 0
            };
        }

        return null;
    },

    // Role-specific birthday wishes database
    BIRTHDAY_WISHES_BY_ROLE: {
        'bcn': [
            'bước sang tuổi mới luôn dồi dào sức khỏe, tràn đầy tâm huyết, dẫn dắt Khoa PTĐTT ngày càng phát triển vững mạnh và gặt hái nhiều đỉnh cao y học mới! 🌟',
            'tuổi mới luôn vững tay dao, sáng tâm y đức, lãnh đạo khoa đoàn kết phát triển và gia đình vạn sự an khang thịnh vượng! 🌿',
            'thêm một tuổi mới tràn đầy năng lượng, sức khỏe dẻo dai, luôn là ngọn hải đăng soi đường cho tập thể khoa và đạt nhiều thắng lợi rực rỡ trong chuyên môn lẫn NCKH! 🏆',
            'tuổi mới luôn an khang, tràn đầy nhiệt huyết đổi mới sáng tạo, đưa uy tín chuyên môn của khoa ngày càng vươn xa! ✨'
        ],
        'ddt': [
            'tuổi mới luôn trẻ trung, xinh đẹp, ngập tràn niềm vui, điều hành công tác điều dưỡng khoa ngày càng chuyên nghiệp và gia đình hạnh phúc viên mãn! 🌺',
            'thêm tuổi mới dồi dào sức khỏe, tràn đầy nhiệt huyết, luôn là người chị cả vững vàng kết nối tập thể điều dưỡng khoa đoàn kết yêu thương! 💖',
            'bước sang tuổi mới vạn sự như ý, luôn tươi vui rạng rỡ, hoàn thành xuất sắc mọi nhiệm vụ và giữ mãi ngọn lửa yêu nghề ấm áp! ✨'
        ],
        'bs_chinh': [
            'bước sang tuổi mới vững vàng tay dao, tinh anh đường mổ, cứu chữa thành công nhiều ca bệnh khó và luôn gặt hái nhiều thành tựu lớn trong sự nghiệp ngoại khoa! 🩺',
            'tuổi mới luôn dồi dào sức khỏe, phẫu thuật bách phát bách trúng, nghiên cứu khoa học thăng hoa và gia đình hạnh phúc an vui! 🌟',
            'thêm tuổi mới ngập tràn năng lượng tích cực, luôn giữ vững ngọn lửa đam mê ngoại khoa, truyền cảm hứng cho thế hệ trẻ và vạn sự hanh thông! 🏆',
            'tuổi mới vạn sự cát tường, đường mổ hanh thông, luôn là trụ cột phẫu thuật vững chắc của khoa và đạt nhiều bước tiến vượt bậc! 💫'
        ],
        'bs_hocvien': [
            'tuổi mới học tập xuất sắc, tôi luyện tay dao ngày càng sắc bén, tích lũy nhiều kinh nghiệm quý báu và sớm trở thành phẫu thuật viên ưu tú của ngoại khoa! 🎓',
            'thêm tuổi mới dồi dào sức khỏe, thi cử xuất sắc, vững vàng chuyên môn lâm sàng và đạt nhiều bước tiến vượt bậc trên con đường y nghiệp! 🚀',
            'bước sang tuổi mới ngập tràn nhiệt huyết tuổi trẻ, học hỏi nhiều điều hay từ các thầy cô, đồng nghiệp và gặt hái nhiều thành công rực rỡ! ✨',
            'tuổi mới tràn đầy năng lượng, vững vàng tay nghề, trực gác bình an và hoàn thành xuất sắc chương trình đào tạo! 🌟'
        ],
        'dieu_duong': [
            'tuổi mới luôn dồi dào sức khỏe, xinh tươi rạng rỡ, tận tâm yêu nghề và luôn là điểm tựa ấm áp mang lại niềm tin cho mọi người bệnh! 🌸',
            'thêm một tuổi mới ngập tràn niềm vui, công tác thuận lợi, gia đình hạnh phúc và luôn giữ vững nụ cười ân cần, chu đáo! 💖',
            'tuổi mới vạn sự may mắn, tràn đầy năng lượng tích cực, chăm sóc người bệnh tận tụy và cùng tập thể khoa gặt hái nhiều thành công! 🌷'
        ],
        'ho_ly': [
            'tuổi mới dồi dào sức khỏe, luôn tươi vui yêu đời, công việc thuận lợi và gia đình luôn đầm ấm, an vui hạnh phúc! 🍀',
            'thêm tuổi mới an khang thịnh vượng, luôn là hậu phương thầm lặng vững chắc giúp khoa luôn sạch đẹp, ngăn nắp và chu đáo! 💐'
        ],
        'thu_ky': [
            'tuổi mới xinh đẹp rạng ngời, công việc hanh thông, quản lý hồ sơ hành chính khoa học chỉn chu và ngập tràn niềm vui may mắn! 🎀',
            'thêm một tuổi mới vạn sự như ý, luôn tươi trẻ, tràn đầy nhiệt huyết và hoàn thành xuất sắc mọi kế hoạch công tác! ✨'
        ]
    },

    getWishRoleGroup(staffMember) {
        if (!staffMember) return 'dieu_duong';
        const role = (staffMember.role || '').toLowerCase();
        const title = (staffMember.title || '').toLowerCase();
        const name = (staffMember.name || '').toLowerCase();

        if (role.includes('trưởng khoa') && !role.includes('phó') && !role.includes('điều dưỡng')) return 'bcn';
        if (role.includes('phó trưởng khoa') || role.includes('phó khoa')) return 'bcn';
        if (role.includes('điều dưỡng trưởng') || role.includes('đdt')) return 'ddt';

        if (role.includes('bác sĩ') || title.includes('bs') || title.includes('ts') || title.includes('ths') || title.includes('bsck')) {
            if (role.includes('học viên') || role.includes('nội trú') || role.includes('bsnt') || role.includes('ck1') || role.includes('ck2') || role.includes('luân khoa')) {
                return 'bs_hocvien';
            }
            return 'bs_chinh';
        }

        if (role.includes('hộ lý') || role.includes('y công')) return 'ho_ly';
        if (role.includes('thư ký') || role.includes('hành chính') || role.includes('tk y khoa')) return 'thu_ky';

        return 'dieu_duong';
    },

    getRandomWish(staffMember) {
        const group = this.getWishRoleGroup(staffMember);
        const list = this.BIRTHDAY_WISHES_BY_ROLE[group] || this.BIRTHDAY_WISHES_BY_ROLE['dieu_duong'];
        const idx = Math.floor(Math.random() * list.length);
        return list[idx];
    },

    getBirthdayTier(staffList) {
        if (!staffList || !staffList.length) return 'standard';
        const isChief = staffList.some(s => {
            const r = (s?.role || '').toLowerCase();
            return r.includes('trưởng khoa') && !r.includes('phó') && !r.includes('điều dưỡng');
        });
        if (isChief) return 'chief';

        const isBCN = staffList.some(s => {
            const r = (s?.role || '').toLowerCase();
            return r.includes('phó trưởng khoa') || r.includes('phó khoa') || r.includes('điều dưỡng trưởng') || r.includes('đdt');
        });
        if (isBCN) return 'bcn';

        return 'standard';
    },

    renderBirthdayBanner(bdayInfo, todayStr) {
        if (!bdayInfo || !bdayInfo.staff || bdayInfo.staff.length === 0) return '';
        const { isToday, isTestPreview, staff, dateStr, daysLeft } = bdayInfo;
        const tier = this.getBirthdayTier(staff);

        let badgeTitle = 'HAPPY BIRTHDAY';
        let subTitleBadge = isToday ? 'Hôm nay sinh nhật' : `Sinh nhật sắp tới (${dateStr})`;
        let cakeIcon = '🎂';

        if (tier === 'chief') {
            badgeTitle = '👑 BS. TRƯỞNG KHOA';
            subTitleBadge = isToday ? 'SINH NHẬT BÁC SĨ TRƯỞNG KHOA' : `SINH NHẬT TRƯỞNG KHOA (${dateStr})`;
            cakeIcon = '👑';
        } else if (tier === 'bcn') {
            cakeIcon = '👑';
            const isDDT = staff.some(s => {
                const r = (s?.role || '').toLowerCase();
                return r.includes('điều dưỡng trưởng') || r.includes('đdt');
            });
            if (isDDT) {
                badgeTitle = '👑 ĐIỀU DƯỠNG TRƯỞNG';
                subTitleBadge = isToday ? 'Sinh nhật Điều dưỡng trưởng' : `Sinh nhật Điều dưỡng trưởng (${dateStr})`;
            } else {
                badgeTitle = '👑 BS. PHÓ TRƯỞNG KHOA';
                subTitleBadge = isToday ? 'Sinh nhật BS. Phó trưởng khoa' : `Sinh nhật BS. Phó trưởng khoa (${dateStr})`;
            }
        }

        const prefixTag = isTestPreview ? `[CHẠY THỬ / SẮP TỚI NGÀY ${dateStr}] ` : '';

        const messageParts = staff.map(s => {
            const titleName = `${s.title ? s.title + ' ' : ''}${s.name}`;
            const roleStr = s.role ? ` (${s.role})` : '';
            const pronoun = s.gender === 'Nữ' ? 'Chị' : (s.role.includes('Trưởng khoa') || s.role.includes('Bác sĩ') ? 'Bác sĩ' : 'Anh');
            const wishContent = this.getRandomWish(s);
            return `🎉 ${prefixTag}Chúc mừng sinh nhật <strong>${titleName}</strong>${roleStr}! 🎂 Khoa Phẫu thuật Đại trực tràng thân chúc ${pronoun} ${wishContent} 💐 🎈 🎁`;
        });
        const combinedMessage = messageParts.join(' &nbsp;&nbsp;✦&nbsp;&nbsp; ');
        const shortNames = staff.map(s => `${s.title ? s.title + ' ' : ''}${s.name}`).join(', ');
        const compactLabel = isToday ? 'Sinh nhật hôm nay:' : `Sinh nhật (${dateStr}):`;

        return `
        <div class="birthday-banner tier-${tier} slide-up" role="region" aria-label="Chúc mừng sinh nhật nhân sự khoa">
            <div class="birthday-mobile-compact">
                <span class="birthday-mobile-icon" aria-hidden="true">${cakeIcon}</span>
                <span class="birthday-mobile-text" title="${shortNames}">${compactLabel} <strong>${shortNames}</strong></span>
                <button type="button" class="birthday-btn-celebrate birthday-mobile-btn" onclick="DashboardPage.triggerConfetti('${tier}')" title="Bắn pháo hoa chúc mừng">${this._ico('sparkles', 14)} Chúc mừng</button>
            </div>
            <div class="birthday-banner-inner">
                <div class="birthday-badge-wrap" role="button" tabindex="0" onclick="DashboardPage.triggerConfetti('${tier}')" title="Bấm để chúc mừng sinh nhật">
                    <div class="birthday-cake-icon">${cakeIcon}</div>
                    <div class="birthday-badge-content">
                        <div class="birthday-badge-title">${badgeTitle}</div>
                        <div class="birthday-badge-sub">${subTitleBadge}</div>
                    </div>
                </div>

                <div class="birthday-ticker-container" role="button" tabindex="0" onclick="DashboardPage.triggerConfetti('${tier}')" title="Bấm để bắn pháo hoa">
                    <div class="birthday-ticker-track">
                        <div class="birthday-ticker-segment">${combinedMessage}</div>
                        <div class="birthday-ticker-segment" aria-hidden="true">${combinedMessage}</div>
                    </div>
                </div>

                <div class="birthday-avatars-wrap">
                    ${staff.map(s => `
                        <div class="birthday-person-pill" role="button" tabindex="0" onclick="DashboardPage.triggerConfetti('${tier}')" title="Sinh nhật ${s.name} (${dateStr})">
                            ${Utils.renderAvatar(s, 'sm', { extraClass: 'birthday-avatar-sm', color: s.color || (tier === 'chief' ? '#d97706' : '#A90042') })}
                            <span class="birthday-person-name">${s.name} <small style="color:var(--text-muted);font-weight:normal">(${dateStr})</small></span>
                            <span class="birthday-crown">${tier === 'chief' ? '👑✨' : '👑'}</span>
                        </div>
                    `).join('')}
                    <button type="button" class="birthday-btn-celebrate" onclick="DashboardPage.triggerConfetti('${tier}')" title="Bắn pháo hoa chúc mừng">
                        ${this._ico('sparkles', 14)} Chúc mừng
                    </button>
                </div>
            </div>
            <canvas id="birthday-confetti-canvas" class="birthday-confetti-canvas"></canvas>
        </div>
        `;
    },

    triggerConfetti(tier = 'standard') {
        const canvas = document.getElementById('birthday-confetti-canvas');
        if (!canvas) {
            Toast.success('🎉 Chúc mừng sinh nhật đồng nghiệp Khoa Phẫu thuật Đại trực tràng! 🎂✨');
            return;
        }

        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width || window.innerWidth;
        canvas.height = rect.height || 120;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let particleCount = 65;
        let colors = ['#ec4899', '#f43f5e', '#a855f7', '#1878B4', '#fbbf24', '#10b981'];

        if (tier === 'chief') {
            particleCount = 125;
            colors = ['#fbbf24', '#f59e0b', '#d97706', '#6366f1', '#8b5cf6', '#ffffff', '#e0e7ff'];
        } else if (tier === 'bcn') {
            particleCount = 90;
            colors = ['#1878B4', '#54A83C', '#fbbf24', '#f59e0b', '#ec4899', '#ffffff'];
        }

        const particles = [];
        for (let i = 0; i < particleCount; i++) {
            particles.push({
                x: canvas.width / 2 + (Math.random() - 0.5) * (canvas.width * 0.7),
                y: canvas.height * 0.4,
                vx: (Math.random() - 0.5) * 10,
                vy: (Math.random() - 0.7) * 8 - 2,
                size: Math.random() * 6 + 4,
                color: colors[Math.floor(Math.random() * colors.length)],
                rotation: Math.random() * 360,
                vRot: (Math.random() - 0.5) * 12,
                alpha: 1,
                decay: Math.random() * 0.015 + 0.015
            });
        }

        let animId;
        const renderFrame = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            let active = 0;
            particles.forEach(p => {
                if (p.alpha > 0) {
                    active++;
                    p.x += p.vx;
                    p.y += p.vy;
                    p.vy += 0.22;
                    p.rotation += p.vRot;
                    p.alpha -= p.decay;

                    ctx.save();
                    ctx.globalAlpha = Math.max(p.alpha, 0);
                    ctx.translate(p.x, p.y);
                    ctx.rotate((p.rotation * Math.PI) / 180);
                    ctx.fillStyle = p.color;
                    ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
                    ctx.restore();
                }
            });

            if (active > 0) {
                animId = requestAnimationFrame(renderFrame);
            } else {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                cancelAnimationFrame(animId);
            }
        };

        if (this._confettiAnimId) cancelAnimationFrame(this._confettiAnimId);
        this._confettiAnimId = requestAnimationFrame(renderFrame);
        Toast.success(tier === 'chief' ? '👑 Tập thể Khoa Phẫu thuật Đại trực tràng kính chúc mừng sinh nhật Bác sĩ Trưởng khoa! 🎂🌟' : '🎉 Chúc mừng sinh nhật đồng nghiệp! 🎂💐');
    },

    getTodayDutyByGroup(allStaff, todayStr, group) {
        const DAYS = ['T2','T3','T4','T5','T6','T7','CN'];
        const now = new Date();
        const dayOfWeek = now.getDay();
        const dayKey = dayOfWeek === 0 ? 'CN' : DAYS[dayOfWeek - 1];

        const monday = new Date(now);
        monday.setDate(now.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
        const weekKey = `${monday.getFullYear()}-${String(monday.getMonth()+1).padStart(2,'0')}-${String(monday.getDate()).padStart(2,'0')}`;

        const schedules = Store.getAll('schedules');
        const schedule = schedules.find(s => s.weekKey === weekKey);
        if (!schedule || !schedule.positions) return [];

        const positions = group === 'khoa'
            ? [{ key: 'trucKhoa', label: 'Trực khoa', slots: 4 }]
            : [
                { key: 'trucBV', label: 'Trực BV', slots: 3 },
                { key: 'trucDD', label: 'Trực Đ.D', slots: 3 },
                { key: 'trucHL', label: 'Trực Hộ lý', slots: 1 }
              ];

        const result = [];
        positions.forEach(pos => {
            const posData = schedule.positions[pos.key];
            if (!posData) return;
            for (let slot = 0; slot < pos.slots; slot++) {
                const cellKey = `${dayKey}_${slot}`;
                const staffId = posData[cellKey];
                if (staffId) {
                    const staffMember = allStaff.find(s => s.id === parseInt(staffId));
                    if (staffMember) {
                        result.push({ staff: staffMember, dutyType: pos.label });
                    }
                }
            }
        });
        return result;
    },

    demoBirthday(nameOrId = 'Hằng') {
        window.__DEMO_BDAY__ = nameOrId;
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem('demo_birthday', nameOrId);
        }
        if (typeof App !== 'undefined' && typeof App.renderCurrentPage === 'function') {
            App.renderCurrentPage();
        } else {
            const mainEl = document.getElementById('main-content');
            if (mainEl) mainEl.innerHTML = this.render();
            if (this.renderTrendChart) this.renderTrendChart();
        }
        setTimeout(() => {
            const staffList = (typeof Store !== 'undefined' && Store.getAll) ? Store.getAll('staff') : [];
            const matched = staffList.filter(s => (s.name || '').toLowerCase().includes(String(nameOrId).toLowerCase()));
            const tier = this.getBirthdayTier(matched);
            this.triggerConfetti(tier || 'standard');
        }, 400);
        if (typeof Toast !== 'undefined') {
            Toast.success(`🎉 Đang chạy demo chúc mừng sinh nhật ${nameOrId}! 🎂✨`);
        }
    },

    clearDemoBirthday() {
        window.__DEMO_BDAY__ = null;
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem('demo_birthday');
        }
        if (typeof App !== 'undefined' && typeof App.renderCurrentPage === 'function') {
            App.renderCurrentPage();
        }
        if (typeof Toast !== 'undefined') {
            Toast.info('Đã tắt chế độ demo chúc mừng sinh nhật.');
        }
    }
};

if (typeof window !== 'undefined') {
    window.DashboardPage = DashboardPage;
    window.demoBirthday = (name = 'Hằng') => DashboardPage.demoBirthday(name);
    window.clearDemoBirthday = () => DashboardPage.clearDemoBirthday();
}

