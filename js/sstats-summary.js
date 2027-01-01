// ===== SURGERY STATS — TAB 3: BẢNG TỔNG HỢP & XẾP CỘT (SUMMARY MODULE) =====
// Extracted verbatim from js/surgery-stats.js in Pha 0 (FEAT-377).
(function() {
    if (typeof SurgeryStatsPage === 'undefined') return;

    Object.assign(SurgeryStatsPage, {
    _renderTab_summary(surgeries, allDocs) {
        return this._renderSummaryTable(surgeries, allDocs);
    },

    _afterRenderTab_summary() {},

    _exportItems_summary() {
        const sess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        if (!(sess && sess.isAdmin)) return '';
        return `<button id="sstats-export-attending-btn" type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();SurgeryStatsPage.exportAttendingSummaryImage()" title="Xuất hình ảnh báo cáo số ca tổng hợp của 11 Bác sĩ chính Khoa theo khung thời gian đang chọn (PNG 2K)">
            ${this._ico('camera', 15)}<span>Xuất hình báo cáo BS chính</span>
        </button>
        <button id="sstats-export-excel-btn" type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();SurgeryStatsPage.exportExcel()" title="Xuất sổ tổng hợp ca mổ toàn khoa (Excel)">
            ${this._ico('download', 15)}<span>Xuất sổ tổng hợp ca mổ toàn khoa</span>
        </button>`;
    },

    setSummaryCohortFilter(filter) {
        this.summaryCohortFilter = filter || 'all';
        this.expandedDoctor = null;
        if (typeof App !== 'undefined' && App.renderCurrentPage) {
            App.renderCurrentPage();
        }
    },

    _escAttr(v) {
        return (typeof Utils !== 'undefined' && typeof Utils.escapeHtml === 'function')
            ? Utils.escapeHtml(String(v ?? ''))
            : String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },

    _safeJsArg(v) {
        return this._escAttr(String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
    },

    openSummaryCellDrilldown(docId, scope) {
        const allStats = this.computeDetailedStats() || [];
        const surgeries = this.getSurgeriesInRange() || [];
        const resolveType = (s) => (typeof SurgeryMetrics !== 'undefined')
            ? SurgeryMetrics.resolveSurgeryType(s)
            : (s ? s.surgeryType : '');
        const typeLabel = (k) => (typeof SURGERY_TYPES !== 'undefined' && SURGERY_TYPES[k])
            ? SURGERY_TYPES[k].label
            : k;
        const periodLabel = this.getPeriodLabel();

        let title = 'Danh sách ca mổ';
        let cases = [];

        if (docId === 'grand') {
            if (scope === 'all_main') {
                title = 'Tổng ca mổ chính toàn khoa';
                cases = [...surgeries];
            } else if (scope === 'assist') {
                title = 'Lượt phụ mổ toàn khoa';
                cases = allStats.flatMap(d => Array.isArray(d.assistCases) ? d.assistCases : []);
            } else {
                title = `Toàn khoa — ${typeLabel(scope)}`;
                cases = surgeries.filter(s => resolveType(s) === scope);
            }
        } else {
            const docStat = allStats.find(d => this.normId(d.doctor && d.doctor.id) === this.normId(docId));
            if (!docStat) return;
            const docName = (docStat.doctor && docStat.doctor.name) || 'Bác sĩ';
            if (scope === 'all_main') {
                title = `${docName} — Ca mổ chính`;
                cases = Array.isArray(docStat.cases) ? [...docStat.cases] : [];
            } else if (scope === 'assist') {
                title = `${docName} — Ca phụ mổ`;
                cases = Array.isArray(docStat.assistCases) ? [...docStat.assistCases] : [];
            } else {
                title = `${docName} — ${typeLabel(scope)}`;
                cases = (Array.isArray(docStat.cases) ? docStat.cases : []).filter(s => resolveType(s) === scope);
            }
        }

        cases.sort((a, b) => String((b && b.date) || '').localeCompare(String((a && a.date) || '')));
        this.openCaseListSheet({
            title,
            subtitle: `${periodLabel} · ${cases.length} ${scope === 'assist' && docId === 'grand' ? 'lượt phụ' : 'ca'}`,
            cases
        });
    },

    _renderSummaryTable(surgeries, allDocs) {
        const allStats = this.computeDetailedStats();
        const totalAll = surgeries.length;
        const types = Object.keys(SURGERY_TYPES);
        const esc = (v) => this._escAttr(v);
        const jsArg = (v) => this._safeJsArg(v);

        // Grand totals by type using canonical resolver
        const grandByType = {};
        types.forEach(t => {
            grandByType[t] = surgeries.filter(s => (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveSurgeryType(s) === t : s.surgeryType === t).length;
        });

        const APPROACH_TYPES = {
            mo: {
                label: 'Mổ mở',
                key: 'mo',
                get color() { return Utils.cssVar('--surgery-mo') || '#A90042'; },
                get onColor() { return Utils.cssVar('--surgery-mo-on') || '#FFFFFF'; }
            },
            noisoi: {
                label: 'Nội soi',
                key: 'noisoi',
                get color() { return Utils.cssVar('--surgery-noisoi') || '#34A357'; },
                get onColor() { return Utils.cssVar('--surgery-noisoi-on') || '#111542'; }
            },
            nsth: {
                label: 'NSTH',
                key: 'nsth',
                get color() { return Utils.cssVar('--surgery-nsth') || '#7C4CD5'; },
                get onColor() { return Utils.cssVar('--surgery-nsth-on') || '#FFFFFF'; }
            },
            robot: {
                label: 'Robot',
                key: 'robot',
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
        const maxDocTotal = displayedStats.reduce((m, d) => Math.max(m, d.total || 0), 0);
        const grandAssistTotal = allStats.reduce((sum, d) => sum + d.assistTotal, 0);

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
                return `<div class="sstats-summary-card sstats-kpi-accent" style="--sstats-kpi-accent:${esc(valColor)}">
                    <div class="sstats-summary-value" style="color:${esc(valColor)}">${grandByType[t]}</div>
                    <div class="sstats-summary-label">${esc(info.label)}</div>
                </div>`;
            }).join('')}
            ${Object.entries(APPROACH_TYPES).map(([k, info]) => {
                return `<div class="sstats-summary-card sstats-kpi-accent" style="--sstats-kpi-accent:${esc(info.color)}">
                    <div class="sstats-summary-value" style="color:${esc(info.color)}">${grandByApproach[k]}</div>
                    <div class="sstats-summary-label">${esc(info.label)}</div>
                </div>`;
            }).join('')}
        </div>

        ${totalAll === 0 ? `
            <div class="card sstats-empty-state-card">
                <div class="sstats-empty-icon">${this._ico('clipboard', 28)}</div>
                <p>Chưa có ca phẫu thuật nào trong ${esc(this.getPeriodLabel())}</p>
            </div>
        ` : `
            <!-- ===== SUMMARY TABLE ===== -->
            <div class="card sstats-main-table-card">
                <div class="sstats-main-table-header">
                    <div>
                        <h3>${this._ico('stethoscope', 16)} Bảng tổng hợp năng lực phẫu thuật theo Bác sĩ</h3>
                        <span class="sstats-main-table-hint">Nhấn hàng để mở nhanh danh sách · Chạm số ca để tra cứu chi tiết · Mở “Hồ sơ →” để xem phân tích 6 trục</span>
                    </div>
                    <div class="sstats-cohort-filter-bar" role="tablist" aria-label="Lọc nhóm bác sĩ">
                        <button type="button" class="sstats-cohort-filter-btn ${cohortFilter === 'all' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('all')">
                            Tất cả có ca (${activeDirectoryCount}) / Danh bạ (${catalogTotal})${departedActive > 0 ? ` (+${departedActive} lịch sử)` : ''}
                        </button>
                        <button type="button" class="sstats-cohort-filter-btn ${cohortFilter === 'internal_attending' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('internal_attending')">
                            ${this._ico('building', 14)} BS Cơ hữu Khoa (${attendingActive}/${attendingTotal})
                        </button>
                        <button type="button" class="sstats-cohort-filter-btn ${cohortFilter === 'internal_trainee' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('internal_trainee')">
                            ${this._ico('user-check', 14)} BS Học viên (${traineeActive}/${traineeTotal})
                        </button>
                        <button type="button" class="sstats-cohort-filter-btn ${cohortFilter === 'external' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('external')">
                            ${this._ico('handshake', 14)} BS Phối hợp ngoài khoa (${externalActive}/${externalTotal})
                        </button>
                        ${departedActive > 0 ? `
                        <button type="button" class="sstats-cohort-filter-btn ${cohortFilter === 'historical_departed' ? 'active' : ''}" onclick="SurgeryStatsPage.setSummaryCohortFilter('historical_departed')">
                            ${this._ico('clock', 14)} Đã chuyển/nghỉ (${departedActive})
                        </button>
                        ` : ''}
                    </div>
                </div>
                <div class="sstats-desktop-summary-table">
                <table class="sstats-table sstats-summary-table">
                    <thead>
                        <tr>
                            <th class="sstats-th-stt">STT</th>
                            <th class="sstats-th-name">Bác sĩ phẫu thuật</th>
                            ${types.map(t => `<th class="sstats-th-num">${esc(SURGERY_TYPES[t].label)}</th>`).join('')}
                            <th class="sstats-th-num sstats-th-assist" title="Số ca tham gia phụ mổ">Mổ phụ</th>
                            <th class="sstats-th-num sstats-th-total">Tổng MC</th>
                            <th class="sstats-th-action">Hồ sơ</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${displayedStats.map((docStat, idx) => {
                            const isExpanded = this.normId(this.expandedDoctor) === this.normId(docStat.doctor.id);
                            const docIdJs = jsArg(docStat.doctor.id);
                            const docNameEsc = esc(docStat.doctor.name);
                            const docRoleEsc = esc(docStat.doctor.role || '');
                            const extBadge = docStat.doctor.isExternal ? '<span class="sstats-ext-badge">Ngoài khoa</span>' : '';
                            const relPct = maxDocTotal > 0 ? Math.max(0, Math.min(100, Math.round(((docStat.total || 0) / maxDocTotal) * 1000) / 10)) : 0;
                            const sharePct = totalAll > 0 ? (((docStat.total || 0) / totalAll) * 100).toFixed(1) : '0.0';
                            return `
                        <tr class="sstats-summary-row ${isExpanded ? 'sstats-row-active' : ''}" 
                            onclick="SurgeryStatsPage.toggleDoctor('${docIdJs}')">
                            <td class="sstats-td-stt">${idx + 1}</td>
                            <td>
                                <div class="sstats-td-name">
                                    ${Utils.renderAvatar ? Utils.renderAvatar(docStat.doctor, 'sm', { extraClass: 'sstats-doc-avatar' }) : ''}
                                    <div class="sstats-doc-identity">
                                        <div class="sstats-doc-name">${docNameEsc} ${extBadge}</div>
                                        <div class="sstats-doc-role">${docRoleEsc}</div>
                                        <div class="sstats-vol-row" title="Tỷ trọng ${sharePct}% tổng số ca toàn khoa">
                                            <span class="sstats-vol-track"><span class="sstats-vol-fill" data-mp-bar-key="sstats:sum-vol-${docIdJs}" data-mp-bar-pct="${relPct}" style="width:${relPct}%"></span></span>
                                            <span class="sstats-vol-pct">${sharePct}%</span>
                                        </div>
                                    </div>
                                    <svg class="sstats-expand-icon ${isExpanded ? 'expanded' : ''}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                                </div>
                            </td>
                            ${types.map(t => {
                                const cnt = docStat.byType[t] || 0;
                                return `<td class="sstats-td-num ${cnt === 0 ? 'zero' : ''}">${cnt > 0 ? `<button type="button" class="sstats-sum-num-btn" title="Xem ${cnt} ca ${esc(SURGERY_TYPES[t].label)} của ${docNameEsc}" onclick="event.stopPropagation();SurgeryStatsPage.openSummaryCellDrilldown('${docIdJs}','${jsArg(t)}')">${cnt}</button>` : '0'}</td>`;
                            }).join('')}
                            <td class="sstats-td-num sstats-td-assist ${docStat.assistTotal > 0 ? 'has-assist' : 'zero'}">${docStat.assistTotal > 0 ? `<button type="button" class="sstats-sum-num-btn is-assist" title="Xem ${docStat.assistTotal} ca phụ mổ của ${docNameEsc}" onclick="event.stopPropagation();SurgeryStatsPage.openSummaryCellDrilldown('${docIdJs}','assist')">${docStat.assistTotal}</button>` : '0'}</td>
                            <td class="sstats-td-num sstats-td-total">${docStat.total > 0 ? `<button type="button" class="sstats-sum-num-btn is-total" title="Xem ${docStat.total} ca mổ chính của ${docNameEsc}" onclick="event.stopPropagation();SurgeryStatsPage.openSummaryCellDrilldown('${docIdJs}','all_main')">${docStat.total}</button>` : '0'}</td>
                            <td class="sstats-td-action">
                                <button type="button" class="sstats-doc-profile-btn" title="Mở hồ sơ phẫu thuật 6 trục của ${docNameEsc}" onclick="event.stopPropagation();SurgeryStatsPage.setPrimaryDoctor('${docIdJs}');SurgeryStatsPage.setActiveTab('radar');">Hồ sơ →</button>
                            </td>
                        </tr>
                        ${isExpanded ? `
                        <tr class="sstats-detail-row">
                            <td colspan="${types.length + 5}" style="padding:0">
                                ${this._renderDoctorDetail(docStat)}
                            </td>
                        </tr>` : ''}`;
                        }).join('')}
                    </tbody>
                    <tfoot>
                        <tr class="sstats-footer-row">
                            <td colspan="2" class="sstats-td-footer-label">TỔNG CỘNG</td>
                            ${types.map(t => `<td class="sstats-td-num sstats-td-num-bold">${grandByType[t] > 0 ? `<button type="button" class="sstats-sum-num-btn is-footer" title="Xem toàn bộ ${grandByType[t]} ca ${esc(SURGERY_TYPES[t].label)}" onclick="SurgeryStatsPage.openSummaryCellDrilldown('grand','${jsArg(t)}')">${grandByType[t]}</button>` : '0'}</td>`).join('')}
                            <td class="sstats-td-num sstats-td-num-bold sstats-td-assist-total">${grandAssistTotal > 0 ? `<button type="button" class="sstats-sum-num-btn is-assist is-footer" title="Xem ${grandAssistTotal} lượt phụ mổ" onclick="SurgeryStatsPage.openSummaryCellDrilldown('grand','assist')">${grandAssistTotal}</button>` : '0'}</td>
                            <td class="sstats-td-num sstats-td-total sstats-td-total-grand">${totalAll > 0 ? `<button type="button" class="sstats-sum-num-btn is-total is-footer-grand" title="Xem toàn bộ ${totalAll} ca mổ chính" onclick="SurgeryStatsPage.openSummaryCellDrilldown('grand','all_main')">${totalAll}</button>` : '0'}</td>
                            <td class="sstats-td-action"></td>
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

    _renderDoctorDetail(docStat) {
        const esc = (v) => this._escAttr(v);
        const docNameEsc = esc(docStat.doctor && docStat.doctor.name);
        if (docStat.total === 0 && docStat.assistTotal === 0) {
            return `
            <div class="sstats-detail-panel sstats-detail-empty">
                <p>Bác sĩ không có ca mổ chính hoặc phụ mổ trong ${esc(this.getPeriodLabel())}</p>
            </div>`;
        }

        if (docStat.total === 0 && docStat.assistTotal > 0) {
            return `
            <div class="sstats-detail-panel">
                <div class="sstats-detail-header">
                    <div class="sstats-detail-title">
                        <strong>${docNameEsc}</strong> — Không có ca mổ chính · <span class="sstats-assist-inline">Phụ mổ: ${docStat.assistTotal} ca</span>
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
                            const pName = s.patientName ? Utils.normalizePatientName(s.patientName) : (s.id ? 'BN #' + s.id : '—');
                            return `
                        <tr onclick="SurgeryPage.viewDetail(${Number(s.id) || 0})" class="sstats-detail-tr-clickable" title="Xem chi tiết">
                            <td class="sstats-detail-td-stt">${idx + 1}</td>
                            <td><strong>${esc(pName)}</strong></td>
                            <td>${esc(s.birthYear || '—')}</td>
                            <td class="sstats-detail-td-text">${esc(s.diagnosis || '—')}</td>
                            <td class="sstats-detail-td-text">${esc(s.method || '—')}</td>
                            <td>${esc(dateStr)}</td>
                            <td><span class="surgery-type-badge" style="background:${esc(typeInfo.color)};color:${esc(typeInfo.onColor || 'var(--ds-text-inverse, #fff)')}">${esc(typeInfo.label)}</span></td>
                            <td><strong class="sstats-detail-maindoc">${esc(mainDoc)}</strong></td>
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
                    <strong>${docNameEsc}</strong> — ${docStat.total} ca mổ chính${docStat.assistTotal > 0 ? ` · <span class="sstats-assist-inline">${docStat.assistTotal} ca phụ mổ</span>` : ''}
                </div>
                <div class="sstats-detail-chips">
                    ${Object.keys(SURGERY_TYPES).map(t => {
                        if (docStat.byType[t] <= 0) return '';
                        const st = SURGERY_TYPES[t];
                        const bg = t === 'yeucau' ? st.color : `${st.color}20`;
                        const fg = t === 'yeucau' ? st.onColor : st.color;
                        return `<span class="sstats-type-chip" style="background:${esc(bg)};color:${esc(fg)};font-weight:600">${esc(st.label)}: ${docStat.byType[t]}</span>`;
                    }).join('')}
                    ${docStat.assistTotal > 0 ? `<span class="sstats-type-chip sstats-chip-assist">Phụ mổ: ${docStat.assistTotal}</span>` : ''}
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
                        const pName = s.patientName ? Utils.normalizePatientName(s.patientName) : (s.id ? 'BN #' + s.id : '—');
                        return `
                    <tr onclick="SurgeryPage.viewDetail(${Number(s.id) || 0})" class="sstats-detail-tr-clickable" title="Xem chi tiết">
                        <td class="sstats-detail-td-stt">${idx + 1}</td>
                        <td><strong>${esc(pName)}</strong></td>
                        <td>${esc(s.birthYear || '—')}</td>
                        <td class="sstats-detail-td-text">${esc(s.diagnosis || '—')}</td>
                        <td class="sstats-detail-td-text">${esc(s.method || '—')}</td>
                        <td>${esc(dateStr)}</td>
                        <td><span class="surgery-type-badge" style="background:${esc(typeInfo.color)};color:${esc(typeInfo.onColor || 'var(--ds-text-inverse, #fff)')}">${esc(typeInfo.label)}</span></td>
                    </tr>`;
                    }).join('')}
                </tbody>
            </table>

            ${docStat.assistTotal > 0 ? `
            <div class="sstats-detail-assist-section">
                <div class="sstats-detail-assist-hdr">
                    ${this._ico('handshake', 15)}<span>Ca tham gia phụ mổ (${docStat.assistTotal} ca)</span>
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
                            const pName = s.patientName ? Utils.normalizePatientName(s.patientName) : (s.id ? 'BN #' + s.id : '—');
                            return `
                        <tr onclick="SurgeryPage.viewDetail(${Number(s.id) || 0})" class="sstats-detail-tr-clickable" title="Xem chi tiết">
                            <td class="sstats-detail-td-stt">${aIdx + 1}</td>
                            <td><strong>${esc(pName)}</strong></td>
                            <td>${esc(s.birthYear || '—')}</td>
                            <td class="sstats-detail-td-text">${esc(s.diagnosis || '—')}</td>
                            <td class="sstats-detail-td-text">${esc(s.method || '—')}</td>
                            <td>${esc(dateStr)}</td>
                            <td><span class="surgery-type-badge" style="background:${esc(typeInfo.color)};color:${esc(typeInfo.onColor || 'var(--ds-text-inverse, #fff)')}">${esc(typeInfo.label)}</span></td>
                            <td><strong class="sstats-detail-maindoc">${esc(mainDoc)}</strong></td>
                        </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>` : ''}
        </div>`;
    },

    exportExcel() {
        const ensureCat = (typeof SurgeryPage !== 'undefined' && typeof SurgeryPage._ensureProcedureCatalog === 'function')
            ? SurgeryPage._ensureProcedureCatalog().catch(() => null)
            : Promise.resolve(null);
        Promise.all([Utils.loadScript('xlsx'), ensureCat])
            .then(() => this._doExportExcel())
            .catch(err => Toast.error('Không tải được thư viện Excel: ' + err.message));
    },

    _rankSlug(rankBucket) {
        if (rankBucket === 'PT-ĐB') return 'db';
        if (rankBucket === 'PT-I') return 'i';
        if (rankBucket === 'PT-II') return 'ii';
        if (rankBucket === 'PT-III') return 'iii';
        if (rankBucket === 'TT-ĐB') return 'ttdb';
        if (rankBucket === 'NSTH') return 'nsth';
        if (rankBucket === 'Ngoài danh mục') return 'outside';
        return 'unclassified';
    },

    _normalizeRankBucket(rawCls) {
        const s = String(rawCls || '').trim().toUpperCase();
        if (s === 'PT-ĐB' || s === 'DB' || s === 'ĐB') return 'PT-ĐB';
        if (s === 'PT-I' || s === 'I') return 'PT-I';
        if (s === 'PT-II' || s === 'II') return 'PT-II';
        if (s === 'PT-III' || s === 'III') return 'PT-III';
        if (s === 'TT-ĐB' || s === 'TT-DB') return 'TT-ĐB';
        if (s === 'NSTH') return 'NSTH';
        if (s === 'NGOÀI DANH MỤC' || s === 'OUTSIDE_CATALOG') return 'Ngoài danh mục';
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
                rankBucket: 'Ngoài danh mục',
                dvktCode: '',
                dvktOfficialName: String(s.dvktOutsideReason || 'Ngoài danh mục BVBD').trim(),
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
        const esc = (v) => this._escAttr(v);
        const jsArg = (v) => this._safeJsArg(v);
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
                                const pctClamped = Math.max(0, Math.min(100, Number(r.pct) || 0));
                                const sess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
                                const showVerifyCta = (r.rank === 'Chưa xếp loại' && r.total > 0 && sess && sess.isAdmin && this.COLUMN_VERIFY_ENABLED);
                                return `<tr>
                                    <td><span class="sstats-rank-pill is-${esc(slug)}">${esc(r.rank)}</span>${showVerifyCta ? ` <button type="button" id="sstats-colrank-verify-cta" class="sstats-colrank-verify-btn" onclick="SurgeryStatsPage.setActiveTab('column_verify')">Xác minh ngay →</button>` : ''}</td>
                                    <td class="sstats-td-num">${r.total > 0 ? `<button type="button" class="sstats-colrank-num-btn" onclick="SurgeryStatsPage.openColumnRankDrilldown('${jsArg(r.rank)}','all')">${r.total}</button>` : '0'}</td>
                                    <td class="sstats-td-num">
                                        <div class="sstats-pct-bar-cell">
                                            <span>${r.pct.toFixed(1)}%</span>
                                            <span class="sstats-rank-track"><span class="sstats-rank-fill is-${esc(slug)}" data-mp-bar-key="sstats:sum-rank-${esc(slug)}" data-mp-bar-pct="${pctClamped}" style="width:${pctClamped}%"></span></span>
                                        </div>
                                    </td>
                                    <td class="sstats-td-num ${r.mo === 0 ? 'zero' : ''}">${r.mo}</td>
                                    <td class="sstats-td-num ${r.noisoi === 0 ? 'zero' : ''}">${r.noisoi}</td>
                                    <td class="sstats-td-num ${r.robot === 0 ? 'zero' : ''}">${r.robot}</td>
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

            <div class="sstats-colrank-block sstats-colrank-block-matrix">
                <h4 class="sstats-colrank-subtitle">Bảng 2 · Ma Trận Cột Phẫu Thuật Theo Bác Sĩ Mổ Chính</h4>
                <div class="sstats-colrank-table-wrap is-doc-matrix">
                    <table class="sstats-table sstats-colrank-doc-table">
                        <thead>
                            <tr>
                                <th class="sstats-th-stt">STT</th>
                                <th class="sstats-th-name">Bác sĩ mổ chính</th>
                                <th>Cột BS</th>
                                <th class="sstats-th-num">Tổng ca</th>
                                ${buckets.map(b => `<th class="sstats-th-num">${esc(b)}</th>`).join('')}
                                <th class="sstats-th-num">% PT-ĐB+I</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${visDoctorRows.map((row, idx) => {
                                const highPctClamped = Math.max(0, Math.min(100, Number(row.highPct) || 0));
                                return `<tr>
                                <td class="sstats-td-stt">${idx + 1}</td>
                                <td><strong>${esc(row.doctor.name)}</strong></td>
                                <td class="sstats-colrank-colcell">${esc(row.colLabel)}</td>
                                <td class="sstats-td-num sstats-td-num-bold">${row.total}</td>
                                ${buckets.map(b => {
                                    const cnt = row.counts[b] || 0;
                                    return `<td class="sstats-td-num ${cnt === 0 ? 'zero' : ''}">${cnt > 0 ? `<button type="button" class="sstats-colrank-num-btn" onclick="SurgeryStatsPage.openColumnRankDrilldown('${jsArg(b)}','${jsArg(row.doctor.id)}')">${cnt}</button>` : '0'}</td>`;
                                }).join('')}
                                <td class="sstats-td-num sstats-td-num-bold">
                                    <div class="sstats-pct-bar-cell">
                                        <span>${row.highPct.toFixed(1)}%</span>
                                        <span class="sstats-rank-track"><span class="sstats-rank-fill is-high" data-mp-bar-key="sstats:sum-high-${esc(String(row.doctor.id))}" data-mp-bar-pct="${highPctClamped}" style="width:${highPctClamped}%"></span></span>
                                    </div>
                                </td>
                            </tr>`;
                            }).join('')}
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
            : ['PT-ĐB', 'PT-I', 'PT-II', 'PT-III', 'TT-ĐB', 'NSTH', 'Ngoài danh mục', 'Chưa xếp loại'];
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
                        ${(d.buckets || []).map(b => {
                            const lbl = b === 'Ngoài danh mục' ? 'Ngoài DM' : (b === 'Chưa xếp loại' ? 'Chưa XL' : b);
                            return `<th style="width:${b === 'Chưa xếp loại' || b === 'Ngoài danh mục' ? 68 : 60}px;">${esc(lbl)}</th>`;
                        }).join('')}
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

    _renderMobileRankingCards(displayedStats, types, grandByType, allStats, totalAll) {
        const esc = (v) => this._escAttr(v);
        const jsArg = (v) => this._safeJsArg(v);
        const maxDocTotal = displayedStats.reduce((m, d) => Math.max(m, d.total || 0), 0);
        return `
        <div class="sstats-mobile-ranking-list">
            ${displayedStats.map((docStat, idx) => {
                const docIdJs = jsArg(docStat.doctor.id);
                const extBadge = docStat.doctor.isExternal ? '<span class="sstats-rk-ext">Ngoài khoa</span>' : '';
                const relPct = maxDocTotal > 0 ? Math.max(0, Math.min(100, Math.round(((docStat.total || 0) / maxDocTotal) * 1000) / 10)) : 0;
                const sharePct = totalAll > 0 ? (((docStat.total || 0) / totalAll) * 100).toFixed(1) : '0.0';
                return `
                <div class="sstats-ranking-card" role="button" tabindex="0" data-sstats-doc="${esc(docStat.doctor.id)}" onclick="SurgeryStatsPage.openMobileDoctorDetailSheet('${docIdJs}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();SurgeryStatsPage.openMobileDoctorDetailSheet('${docIdJs}');}">
                    <div class="sstats-rk-hdr">
                        <span class="sstats-rk-rank">#${idx + 1}</span>
                        ${Utils.renderAvatar ? Utils.renderAvatar(docStat.doctor, 'sm', { extraClass: 'sstats-doc-avatar' }) : ''}
                        <div class="sstats-rk-info">
                            <div class="sstats-rk-name">${esc(docStat.doctor.name)} ${extBadge}</div>
                            <div class="sstats-rk-role">${esc(docStat.doctor.role || '')}</div>
                        </div>
                        <div class="sstats-rk-nums">
                            <span class="sstats-rk-main">${docStat.total} MC</span>
                            ${docStat.assistTotal > 0 ? `<span class="sstats-rk-assist">+${docStat.assistTotal} phụ</span>` : ''}
                        </div>
                    </div>
                    <div class="sstats-vol-row">
                        <span class="sstats-vol-track"><span class="sstats-vol-fill" style="width:${relPct}%"></span></span>
                        <span class="sstats-vol-pct">${sharePct}%</span>
                    </div>
                    <div class="sstats-rk-chips">
                        ${types.map(t => {
                            const cnt = docStat.byType[t] || 0;
                            if (cnt === 0) return '';
                            const st = SURGERY_TYPES[t];
                            const bg = t === 'yeucau' ? st.color : `${st.color}1F`;
                            const fg = t === 'yeucau' ? st.onColor : st.color;
                            return `<span class="sstats-rk-chip" style="background:${esc(bg)};color:${esc(fg)}">${esc(st.label)}: ${cnt}</span>`;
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
                    ${types.map(t => `<span class="sstats-rk-chip">${esc(SURGERY_TYPES[t].label)}: <strong>${grandByType[t]}</strong></span>`).join('')}
                </div>
            </div>
        </div>`;
    },

    openMobileDoctorDetailSheet(docId) {
        const allStats = this.computeDetailedStats();
        const docStat = allStats.find(d => this.normId(d.doctor.id) === this.normId(docId));
        if (!docStat) return;
        const esc = (v) => this._escAttr(v);
        const docIdJs = this._safeJsArg(docStat.doctor.id);
        Modal.open(esc(`${docStat.doctor.name} (${docStat.total} MC)`), `
            <div class="sstats-mobile-doc-sheet">
                <div class="sstats-mobile-sheet-actions">
                    <span class="sstats-mobile-sheet-meta">${docStat.total} mổ chính · ${docStat.assistTotal} phụ mổ</span>
                    <button type="button" class="sstats-doc-profile-btn sstats-mobile-jump-btn" onclick="if(typeof Modal!=='undefined'&&Modal.close)Modal.close();SurgeryStatsPage.setPrimaryDoctor('${docIdJs}');SurgeryStatsPage.setActiveTab('radar');">Hồ sơ →</button>
                </div>
                ${this._renderDoctorDetail(docStat)}
            </div>
        `);
    },
    });
})();
