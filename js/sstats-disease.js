// ===== SURGERY STATS — TAB 4: MÔ HÌNH BỆNH TẬT (DISEASE MODEL MODULE) =====
// Extracted verbatim from js/surgery-stats.js in Pha 0 (FEAT-377).
(function() {
    if (typeof SurgeryStatsPage === 'undefined') return;

    Object.assign(SurgeryStatsPage, {
    dmIcdExpanded: false,
    dmMonthlyExpanded: false,

    toggleDiseaseIcdPanel() {
        this.dmIcdExpanded = !this.dmIcdExpanded;
        App.renderCurrentPage();
    },

    toggleDiseaseMonthlyPanel() {
        this.dmMonthlyExpanded = !this.dmMonthlyExpanded;
        App.renderCurrentPage();
    },

    _renderTab_disease_model(surgeries) {
        return this._renderDiseaseModelTab(surgeries);
    },

    _afterRenderTab_disease_model() {},

    _exportItems_disease_model() {
        return `<button id="sstats-dm-export-excel-btn" type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();SurgeryStatsPage.exportDiseaseModelExcel()" title="Xuất Excel Mô hình Bệnh tật theo khung thời gian đang chọn">
            ${this._ico('download', 15)}<span>Xuất Excel Mô hình bệnh tật</span>
        </button>
        <button id="sstats-dm-print-btn" type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();window.print()" title="In / Xuất PDF màn hình Mô hình Bệnh tật">
            ${this._ico('printer', 15)}<span>In / PDF</span>
        </button>`;
    },

    setDiseaseMalignancyFilter(val) {
        this.dmMalignancyFilter = val || 'all';
        this.dmSelectedIcd = null;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    setDiseaseGenderFilter(val) {
        this.dmGenderFilter = val || 'all';
        this.dmSelectedIcd = null;
        this._dmLastSummary = null;
        App.renderCurrentPage();
    },

    _dmGenderBadgeHtml(gKey) {
        if (gKey === 'male') return '<span class="sstats-dm-gender-badge is-male">Nam</span>';
        if (gKey === 'female') return '<span class="sstats-dm-gender-badge is-female">Nữ</span>';
        return '<span class="sstats-dm-gender-badge is-unknown">—</span>';
    },

    toggleDiseaseIcdDrilldown(icdKey) {
        this.dmSelectedIcd = (this.dmSelectedIcd === icdKey) ? null : icdKey;
        App.renderCurrentPage();
    },

    _normalizeVnText(str) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[đĐ]/g, 'd')
            .toLowerCase()
            .trim();
    },

    _dmMalClass(m) {
        return m === 'malignant' ? 'is-malignant' : (m === 'benign' ? 'is-benign' : (m === 'suspected' ? 'is-suspected' : 'is-other'));
    },

    _dmMalShortText(m) {
        return m === 'malignant' ? 'Ác tính' : (m === 'benign' ? 'Lành tính' : (m === 'suspected' ? 'Nghi ác' : 'Khác'));
    },

    _dmRenderAxisChipsHtml(axes) {
        if (!axes) return '';
        return `
            ${axes.colon ? `<span>ĐT:${axes.colon}</span>` : ''}
            ${axes.rectal ? `<span>TT:${axes.rectal}</span>` : ''}
            ${axes.proctology ? `<span>HM:${axes.proctology}</span>` : ''}
            ${axes.stoma ? `<span>HMNT:${axes.stoma}</span>` : ''}
            ${axes.hernia_wall ? `<span>TV:${axes.hernia_wall}</span>` : ''}
            ${axes.upper_gi_combined ? `<span>TH trên:${axes.upper_gi_combined}</span>` : ''}
        `;
    },

    setDiseaseMobileSection(sec) {
        this.dmMobileSection = sec || 'icd';
        App.renderCurrentPage();
    },

    setDiseaseMobileSort(sort) {
        this.dmSort = sort || 'count';
        const listEl = document.getElementById('sstats-dm-mobile-icd-list');
        if (!listEl || !this._dmLastSummary) {
            App.renderCurrentPage();
            return;
        }
        document.querySelectorAll('.sstats-dm-sort-chip[data-dm-sort]').forEach(btn => {
            const isAct = btn.getAttribute('data-dm-sort') === this.dmSort;
            btn.classList.toggle('active', isAct);
            btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        });
        listEl.innerHTML = this._renderDiseaseMobileIcdListHtml(this._dmLastSummary.byIcdGroup || []);
    },

    onDiseaseMobileSearchInput(val) {
        this.dmSearch = String(val || '');
        const clearBtn = document.getElementById('sstats-dm-mobile-search-clear');
        if (clearBtn) clearBtn.style.display = this.dmSearch.trim() ? 'inline-flex' : 'none';
        const listEl = document.getElementById('sstats-dm-mobile-icd-list');
        if (listEl && this._dmLastSummary) {
            listEl.innerHTML = this._renderDiseaseMobileIcdListHtml(this._dmLastSummary.byIcdGroup || []);
        }
    },

    clearDiseaseMobileSearch() {
        this.dmSearch = '';
        const inp = document.getElementById('sstats-dm-mobile-search');
        if (inp) {
            inp.value = '';
            try { inp.focus(); } catch (_) {}
        }
        const clearBtn = document.getElementById('sstats-dm-mobile-search-clear');
        if (clearBtn) clearBtn.style.display = 'none';
        const listEl = document.getElementById('sstats-dm-mobile-icd-list');
        if (listEl && this._dmLastSummary) {
            listEl.innerHTML = this._renderDiseaseMobileIcdListHtml(this._dmLastSummary.byIcdGroup || []);
        }
    },

    _getFilteredSortedMobileIcdGroups(groups) {
        const list = Array.isArray(groups) ? [...groups] : [];
        const q = this._normalizeVnText(this.dmSearch);
        const filtered = q
            ? list.filter(g => this._normalizeVnText(`${g.icdCode || ''} ${g.label || ''} ${g.key || ''}`).includes(q))
            : list;
        if (this.dmSort === 'mis') {
            filtered.sort((a, b) => (b.misPct - a.misPct) || (b.count - a.count));
        } else if (this.dmSort === 'robot') {
            filtered.sort((a, b) => (b.robot - a.robot) || (b.count - a.count));
        }
        return filtered;
    },

    _renderDiseaseMobileIcdListHtml(groups) {
        const items = this._getFilteredSortedMobileIcdGroups(groups);
        if (items.length === 0) {
            return `
            <div class="sstats-dm-mobile-empty">
                <div>Không tìm thấy nhóm bệnh phù hợp.</div>
                ${this.dmSearch ? `<button type="button" class="btn btn-secondary btn-sm sstats-dm-mobile-reset-btn" onclick="SurgeryStatsPage.clearDiseaseMobileSearch()">${this._ico('x', 13)} Xóa tìm kiếm</button>` : ''}
            </div>`;
        }
        return items.map((g, idx) => {
            const safeKey = Utils.escapeHtml(String(g.key || '')).replace(/'/g, '&#39;');
            const mCls = this._dmMalClass(g.malignancy);
            const mShort = this._dmMalShortText(g.malignancy);
            const misBarW = Math.max(0, Math.min(100, Number(g.misPct) || 0));
            return `
            <div class="sstats-dm-icd-card ${mCls}" role="button" tabindex="0" data-icd-key="${Utils.escapeHtml(g.key)}" onclick="SurgeryStatsPage.openDiseaseCasesSheet('icd', '${safeKey}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();SurgeryStatsPage.openDiseaseCasesSheet('icd', '${safeKey}');}">
                <div class="sstats-dm-icd-card-top">
                    <div class="sstats-dm-icd-card-id">
                        <span class="sstats-dm-icd-rank">#${idx + 1}</span>
                        <span class="sstats-dm-code">${Utils.escapeHtml(g.icdCode)}</span>
                        <span class="sstats-dm-badge ${mCls}">${mShort}</span>
                    </div>
                    <div class="sstats-dm-icd-card-count">
                        <strong>${g.count} ca</strong> <span>(${g.pct}%)</span>
                    </div>
                </div>
                <div class="sstats-dm-icd-card-title">${Utils.escapeHtml(g.label)}</div>
                <div class="sstats-dm-axis-chips">
                    ${this._dmRenderAxisChipsHtml(g.axes)}
                </div>
                <div class="sstats-dm-icd-metrics">
                    <div class="sstats-dm-icd-metric"><span>Nội soi</span><strong>${g.noisoi}</strong></div>
                    <div class="sstats-dm-icd-metric"><span>Robot</span><strong>${g.robot}</strong></div>
                    <div class="sstats-dm-icd-metric"><span>Mổ mở</span><strong>${g.mo}</strong></div>
                    <div class="sstats-dm-icd-metric is-mis"><span>MIS %</span><strong>${g.misPct}%</strong></div>
                </div>
                <div class="sstats-dm-mis-track" aria-hidden="true">
                    <div class="sstats-dm-mis-fill" style="width:${misBarW}%"></div>
                </div>
                <div class="sstats-dm-icd-card-foot">
                    <span>Tuổi TB: <strong>${g.meanAge ?? '—'}</strong>${(g.genderValidCount || 0) > 0 ? ` · Nam/Nữ: <strong>${g.male}/${g.female}</strong> (${g.malePct}% N)` : ''}</span>
                    <span class="sstats-dm-icd-card-cta">Xem danh sách ca ›</span>
                </div>
            </div>`;
        }).join('');
    },

    _renderDiseaseMobileMonthCards(byMonth) {
        return `
        <div class="sstats-dm-mobile-monthly-list">
            ${(byMonth || []).map(m => {
                const tot = Math.max(m.total || 0, 1);
                const malW = Math.round(((m.malignant || 0) * 100) / tot);
                const susW = Math.round(((m.suspected || 0) * 100) / tot);
                const benW = Math.round(((m.benign || 0) * 100) / tot);
                const othW = Math.max(0, 100 - malW - susW - benW);
                return `
                <div class="sstats-dm-month-card">
                    <div class="sstats-dm-month-top">
                        <strong class="sstats-dm-month-title">${Utils.escapeHtml(m.monthLabel)}</strong>
                        <div class="sstats-dm-month-right">
                            <span class="sstats-dm-month-total">${m.total} ca</span>
                            <span class="sstats-dm-month-mis">MIS ${m.misPct}%</span>
                        </div>
                    </div>
                    <div class="sstats-dm-age-track">
                        ${malW > 0 ? `<div class="sstats-dm-age-seg is-malignant" style="width:${malW}%"></div>` : ''}
                        ${susW > 0 ? `<div class="sstats-dm-age-seg is-suspected" style="width:${susW}%"></div>` : ''}
                        ${benW > 0 ? `<div class="sstats-dm-age-seg is-benign" style="width:${benW}%"></div>` : ''}
                        ${othW > 0 ? `<div class="sstats-dm-age-seg is-other" style="width:${othW}%"></div>` : ''}
                    </div>
                    <div class="sstats-dm-month-chips">
                        <span class="sstats-dm-mchip is-mal">Ác tính: <strong>${m.malignant}</strong> (${m.malignantPct}%)</span>
                        ${m.suspected > 0 ? `<span class="sstats-dm-mchip is-sus">Nghi ác: <strong>${m.suspected}</strong></span>` : ''}
                        <span class="sstats-dm-mchip">Lành: <strong>${m.benign}</strong></span>
                        <span class="sstats-dm-mchip is-male">Nam: <strong>${m.male || 0}</strong></span>
                        <span class="sstats-dm-mchip is-female">Nữ: <strong>${m.female || 0}</strong></span>
                        <span class="sstats-dm-mchip">Nội soi: <strong>${m.noisoi}</strong></span>
                        <span class="sstats-dm-mchip">Robot: <strong>${m.robot}</strong></span>
                        <span class="sstats-dm-mchip">Mổ mở: <strong>${m.mo}</strong></span>
                    </div>
                </div>`;
            }).join('')}
        </div>`;
    },

    openDiseaseCasesSheet(mode, key) {
        if (typeof DiseaseModelEngine === 'undefined' || typeof Modal === 'undefined') return;
        let summary = this._dmLastSummary;
        if (!summary) {
            this._ensureCatalogAndRerender();
            const surgeries = this.getSurgeriesInRange();
            summary = DiseaseModelEngine.aggregate(surgeries, {
                malignancyFilter: this.dmMalignancyFilter,
                genderFilter: this.dmGenderFilter,
                axisClassifier: rec => this.classifySurgery(rec)
            });
            this._dmLastSummary = summary;
        }
        const item = mode === 'condition'
            ? (summary.topConditions || []).find(c => c.key === key)
            : (summary.byIcdGroup || []).find(g => g.key === key);
        if (!item) return;

        const cases = [...(item.cases || [])].sort((a, b) =>
            String((b.cls && b.cls.date) || '').localeCompare(String((a.cls && a.cls.date) || ''))
        );
        this._dmSheetState = {
            mode,
            key,
            item,
            cases,
            search: '',
            limit: 30
        };
        const title = `${item.icdCode ? item.icdCode + ' — ' : ''}${item.label}`;
        Modal.open(title, this._renderDiseaseSheetHtml());
    },

    onDiseaseSheetSearch(val) {
        if (!this._dmSheetState) return;
        this._dmSheetState.search = String(val || '');
        this._dmSheetState.limit = 30;
        const listEl = document.getElementById('sstats-dm-sheet-list');
        if (listEl) listEl.innerHTML = this._renderDiseaseSheetListHtml();
    },

    loadMoreDiseaseSheetCases() {
        if (!this._dmSheetState) return;
        this._dmSheetState.limit = (this._dmSheetState.limit || 30) + 30;
        const listEl = document.getElementById('sstats-dm-sheet-list');
        if (listEl) listEl.innerHTML = this._renderDiseaseSheetListHtml();
    },

    _renderDiseaseSheetHtml() {
        const st = this._dmSheetState;
        if (!st || !st.item) return '';
        const item = st.item;
        const mCls = this._dmMalClass(item.malignancy);
        const mShort = this._dmMalShortText(item.malignancy);
        return `
        <div id="sstats-dm-cases-sheet" class="sstats-dm-cases-sheet">
            <div class="sstats-dm-sheet-summary">
                <div class="sstats-dm-sheet-sum-top">
                    <span class="sstats-dm-badge ${mCls}">${mShort}</span>
                    <strong>${item.count} ca (${item.pct}%)</strong>
                    <span class="sstats-dm-sheet-age">Tuổi TB: <strong>${item.meanAge ?? '—'}</strong></span>
                </div>
                <div class="sstats-dm-sheet-chips">
                    <span>Nội soi: <strong>${item.noisoi || 0}</strong></span>
                    <span>Robot: <strong>${item.robot || 0}</strong></span>
                    <span>Mổ mở: <strong>${item.mo || 0}</strong></span>
                    <span>MIS: <strong>${item.misPct || 0}%</strong></span>
                    <span>Nam/Nữ: <strong>${item.male || 0}/${item.female || 0}</strong> (${(item.genderValidCount || 0) > 0 ? Utils.escapeHtml(item.maleFemaleRatioText) : '—'})</span>
                </div>
                ${item.axes ? `<div class="sstats-dm-axis-chips">${this._dmRenderAxisChipsHtml(item.axes)}</div>` : ''}
            </div>
            <div class="sstats-dm-sheet-search-wrap">
                <input id="sstats-dm-sheet-search" type="search" class="form-control sstats-dm-sheet-search" placeholder="Tìm họ tên BN, chẩn đoán, phương pháp..." value="${Utils.escapeHtml(st.search || '')}" oninput="SurgeryStatsPage.onDiseaseSheetSearch(this.value)" aria-label="Tìm ca bệnh trong nhóm">
            </div>
            <div id="sstats-dm-sheet-list" class="sstats-dm-sheet-list">
                ${this._renderDiseaseSheetListHtml()}
            </div>
            <div class="modal-footer sstats-mfilter-footer">
                <button type="button" class="btn btn-secondary" onclick="Modal.close()">← Đóng</button>
            </div>
        </div>`;
    },

    _renderDiseaseSheetListHtml() {
        const st = this._dmSheetState;
        if (!st) return '';
        const approachMap = { noisoi: 'Nội soi', robot: 'Robot', mo: 'Mổ mở', nsth: 'TSM/NSTH', unknown: '—' };
        const q = this._normalizeVnText(st.search);
        const matched = q
            ? st.cases.filter(({ raw, cls }) => {
                const appLabel = approachMap[cls && cls.approach] || '';
                const text = `${raw && raw.patientName ? raw.patientName : ''} ${raw && raw.diagnosis ? raw.diagnosis : ''} ${raw && raw.method ? raw.method : ''} ${raw && raw.date ? raw.date : ''} ${appLabel} ${cls && cls.genderLabel ? cls.genderLabel : ''}`;
                return this._normalizeVnText(text).includes(q);
            })
            : st.cases;

        if (matched.length === 0) {
            return `<div class="sstats-dm-mobile-empty">Không có ca bệnh khớp từ khóa tìm kiếm.</div>`;
        }
        const shown = matched.slice(0, st.limit || 30);
        const rem = matched.length - shown.length;
        return `
        <div class="sstats-dm-sheet-count">Hiển thị ${shown.length}/${matched.length} ca${q ? ` (khớp từ khóa)` : ''}</div>
        <div class="sstats-dm-sheet-cards">
            ${shown.map(({ raw, cls }) => {
                const appKey = (cls && cls.approach) || 'unknown';
                const appLabel = approachMap[appKey] || '—';
                const ptName = raw && raw.patientName
                    ? Utils.escapeHtml(Utils.normalizePatientName(raw.patientName))
                    : ('BN #' + (raw ? raw.id : ''));
                return `
                <div class="sstats-dm-case-card" role="button" tabindex="0" onclick="SurgeryPage.viewDetail(${raw.id})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();SurgeryPage.viewDetail(${raw.id});}">
                    <div class="sstats-dm-case-top">
                        <span class="sstats-dm-case-date">${Utils.formatDate(raw.date)}</span>
                        <span class="approach-tag approach-${appKey}">${appLabel}</span>
                    </div>
                    <div class="sstats-dm-case-patient">${ptName} ${raw.birthYear ? `<span class="sstats-dm-case-byear">(${raw.birthYear})</span>` : ''} ${this._dmGenderBadgeHtml(cls && cls.gender)}</div>
                    <div class="sstats-dm-case-diag">${Utils.escapeHtml(raw.diagnosis || '—')}</div>
                    <div class="sstats-dm-case-method">${Utils.escapeHtml(raw.method || '—')}</div>
                </div>`;
            }).join('')}
        </div>
        ${rem > 0 ? `<button type="button" class="btn btn-secondary sstats-dm-load-more-btn" onclick="SurgeryStatsPage.loadMoreDiseaseSheetCases()">Xem thêm ${Math.min(30, rem)} ca (còn ${rem} ca)</button>` : ''}`;
    },

    exportDiseaseModelExcel() {
        if (typeof DiseaseModelEngine === 'undefined') {
            Toast.error('Chưa nạp bộ phân loại Mô hình Bệnh tật.');
            return;
        }
        Utils.loadScript('xlsx')
            .then(() => {
                this._ensureCatalogAndRerender();
                const surgeries = this.getSurgeriesInRange();
                const summary = DiseaseModelEngine.aggregate(surgeries, {
                    malignancyFilter: this.dmMalignancyFilter,
                    genderFilter: this.dmGenderFilter,
                    axisClassifier: rec => this.classifySurgery(rec)
                });
                DiseaseModelEngine.exportExcelWorkbook(summary, this.getPeriodLabel());
                Toast.success('Đã xuất file Excel Mô hình bệnh tật');
            })
            .catch(err => Toast.error('Không tải được thư viện Excel: ' + err.message));
    },

    _renderDiseaseModelTab(surgeries) {
        if (typeof DiseaseModelEngine === 'undefined') {
            return `<div class="card" style="padding:24px;text-align:center;">Đang nạp bộ phân tích Mô hình Bệnh tật...</div>`;
        }
        if (!surgeries || surgeries.length === 0) {
            return `
            <div class="card sstats-empty-state-card sstats-dm-empty-card">
                <div class="sstats-empty-icon sstats-dm-empty-ico" aria-hidden="true">${this._ico('activity', 28)}</div>
                <h3 class="sstats-dm-empty-title">Chưa có ca phẫu thuật nào trong ${Utils.escapeHtml(this.getPeriodLabel())}</h3>
                <p class="sstats-dm-empty-sub">Thử chuyển sang khung thời gian khác để xem phân tích Mô hình Bệnh tật.</p>
                ${this.period !== 'all' ? `<button type="button" class="btn btn-primary" onclick="SurgeryStatsPage.setPeriod('all')">Xem toàn bộ lịch sử</button>` : ''}
            </div>`;
        }

        const summary = DiseaseModelEngine.aggregate(surgeries, {
            malignancyFilter: this.dmMalignancyFilter,
            genderFilter: this.dmGenderFilter,
            axisClassifier: rec => this.classifySurgery(rec)
        });
        this._dmLastSummary = summary;
        const gfc = summary.genderFilterCounts || { all: summary.totalAll, male: 0, female: 0, unknown: 0 };
        const _dmSess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        const isAdminUser = Boolean((_dmSess && _dmSess.isAdmin) || (typeof App !== 'undefined' && typeof App.isAdmin === 'function' && App.isAdmin()));
        const malGenderRows = (summary.byMalignancyGender || []).filter(r => r.total > 0);
        const maxAgeGender = Math.max(1, ...(summary.byAgeGroup || []).flatMap(a => [a.male || 0, a.female || 0]));
        const futureCount = this.getScheduledFutureCount();
        const top12 = (summary.topConditions || []).slice(0, 12);
        const maxCondCount = top12.length ? Math.max(...top12.map(c => c.count), 1) : 1;
        const maxAgeCount = (summary.byAgeGroup || []).length ? Math.max(...summary.byAgeGroup.map(a => a.total), 1) : 1;

        const malClass = (m) => this._dmMalClass(m);
        const malText = (m) => m === 'malignant' ? 'Ác tính xác định' : (m === 'benign' ? 'Lành tính' : (m === 'suspected' ? 'Nghi ác – chưa GPB' : 'Khác'));

        const appTotal = Math.max(summary.total, 1);
        const appItems = [
            { key: 'noisoi', label: 'Nội soi', count: summary.byApproach.noisoi || 0, cls: 'is-lap' },
            { key: 'robot', label: 'Robot', count: summary.byApproach.robot || 0, cls: 'is-robot' },
            { key: 'mo', label: 'Mổ mở', count: summary.byApproach.mo || 0, cls: 'is-open' },
            { key: 'nsth', label: 'TSM / NSTH', count: summary.byApproach.nsth || 0, cls: 'is-nsth' }
        ];

        const hasMonthly = (summary.byMonth || []).length >= 2;
        const effMobileSec = (this.dmMobileSection === 'monthly' && !hasMonthly) ? 'icd' : (this.dmMobileSection || 'icd');
        const isIcdExpanded = Boolean(this.dmIcdExpanded);
        const isMonthlyExpanded = Boolean(this.dmMonthlyExpanded);

        const selectedGrp = this.dmSelectedIcd
            ? (summary.byIcdGroup || []).find(g => g.key === this.dmSelectedIcd)
            : null;
        const drillCases = selectedGrp
            ? [...selectedGrp.cases].sort((a, b) => String(b.cls.date || '').localeCompare(String(a.cls.date || ''))).slice(0, 50)
            : [];

        return `
        <div id="sstats-disease-model-root" class="sstats-dm-root" data-mobile-section="${effMobileSec}">
            <!-- Bar thông tin khung thời gian + lọc Ác tính / Lành tính -->
            <div class="card sstats-dm-toolbar">
                <div class="sstats-dm-toolbar-meta">
                    <div class="sstats-dm-toolbar-title">
                        <span class="sstats-dm-title-ico" aria-hidden="true">${this._ico('activity', 16)}</span>
                        <span>Phân tích Mô hình Bệnh tật 2 Tầng (ICD-10 × 6 Trục) — <strong>${Utils.escapeHtml(this.getPeriodLabel())}</strong></span>
                    </div>
                    <div class="sstats-dm-toolbar-sub">
                        Phân loại tự động từ chẩn đoán trước mổ trên ${summary.totalAll} ca thực tế theo ICD-10 (QĐ 4469/QĐ-BYT), chưa đối chiếu GPB/ICD ra viện HIS${futureCount > 0 ? ` · Không tính ${futureCount} ca dự kiến sau hôm nay` : ''} · <strong>Nhóm Nghi ác – chưa GPB (D37–D48) là phân loại tạm</strong><span class="sstats-dm-desktop-only-inline"> · Độ phủ giới tính: ${summary.genderFilledCount}/${summary.total} ca (${summary.genderCoveragePct}%)</span>
                    </div>
                </div>
                <div class="sstats-dm-filter-stack">
                    <div class="sstats-dm-filter-pills" role="group" aria-label="Lọc theo tính chất bệnh">
                        <button type="button" class="sstats-dm-pill ${this.dmMalignancyFilter === 'all' ? 'active' : ''}" data-dm-filter="all" onclick="SurgeryStatsPage.setDiseaseMalignancyFilter('all')">Tất cả (${summary.totalAll})</button>
                        <button type="button" class="sstats-dm-pill ${this.dmMalignancyFilter === 'malignant' ? 'active' : ''}" data-dm-filter="malignant" onclick="SurgeryStatsPage.setDiseaseMalignancyFilter('malignant')">${this._ico('alert-triangle', 14)} Ác tính xác định (${summary.malignantAll})</button>
                        ${summary.suspectedAll > 0 ? `<button type="button" class="sstats-dm-pill is-suspected-pill ${this.dmMalignancyFilter === 'suspected' ? 'active' : ''}" data-dm-filter="suspected" onclick="SurgeryStatsPage.setDiseaseMalignancyFilter('suspected')">${this._ico('help-circle', 14)} Nghi ác – chưa GPB (${summary.suspectedAll})</button>` : ''}
                        <button type="button" class="sstats-dm-pill ${this.dmMalignancyFilter === 'benign' ? 'active' : ''}" data-dm-filter="benign" onclick="SurgeryStatsPage.setDiseaseMalignancyFilter('benign')">${this._ico('check-circle', 14)} Lành tính (${summary.benignAll})</button>
                    </div>
                    <div class="sstats-dm-filter-pills sstats-dm-gender-pills" role="group" aria-label="Lọc theo giới tính">
                        <button type="button" class="sstats-dm-pill is-gender-pill ${this.dmGenderFilter === 'all' ? 'active' : ''}" data-dm-gender-filter="all" onclick="SurgeryStatsPage.setDiseaseGenderFilter('all')">Giới tính: Tất cả (${gfc.all})</button>
                        <button type="button" class="sstats-dm-pill is-gender-pill is-male ${this.dmGenderFilter === 'male' ? 'active' : ''}" data-dm-gender-filter="male" onclick="SurgeryStatsPage.setDiseaseGenderFilter('male')">Nam (${gfc.male})</button>
                        <button type="button" class="sstats-dm-pill is-gender-pill is-female ${this.dmGenderFilter === 'female' ? 'active' : ''}" data-dm-gender-filter="female" onclick="SurgeryStatsPage.setDiseaseGenderFilter('female')">Nữ (${gfc.female})</button>
                        ${(gfc.unknown > 0 || this.dmGenderFilter === 'unknown') ? `<button type="button" class="sstats-dm-pill is-gender-pill is-unknown ${this.dmGenderFilter === 'unknown' ? 'active' : ''}" data-dm-gender-filter="unknown" onclick="SurgeryStatsPage.setDiseaseGenderFilter('unknown')">Chưa rõ (${gfc.unknown})</button>` : ''}
                    </div>
                </div>
            </div>

            <!-- 5 KPI Cards -->
            <div class="sstats-dm-kpi-grid">
                <div class="card sstats-dm-kpi-card">
                    <div class="sstats-dm-kpi-label">Tổng số ca phân tích</div>
                    <div class="sstats-dm-kpi-value" id="sstats-dm-kpi-total" data-mp-num-key="sstats:dm-total" data-mp-value="${summary.total}">${summary.total.toLocaleString('vi-VN')}</div>
                    <div class="sstats-dm-kpi-sub">MIS: <strong>${summary.misPct}%</strong> (${summary.misCount} ca · Robot: ${summary.byApproach.robot || 0})</div>
                </div>
                <div class="card sstats-dm-kpi-card is-malignant">
                    <div class="sstats-dm-kpi-label">Ác tính xác định (Ung thư)</div>
                    <div class="sstats-dm-kpi-value"><span data-mp-num-key="sstats:dm-mal" data-mp-value="${summary.malignantCount}">${summary.malignantCount.toLocaleString('vi-VN')}</span> <span class="sstats-dm-kpi-pct">(<span data-mp-num-key="sstats:dm-mal-pct" data-mp-value="${summary.malignantPct}" data-mp-decimals="${Number.isInteger(Number(summary.malignantPct)) ? 0 : 1}" data-mp-suffix="%">${summary.malignantPct}%</span>)</span></div>
                    <div class="sstats-dm-kpi-sub" id="sstats-dm-mal-incl-suspected">Nghi ác – chưa GPB (phân loại tạm): <strong>${summary.suspectedCount}</strong> (${summary.suspectedPct}%) · Tỷ trọng ác tính nếu tính cả nghi ác: <strong>${summary.malignantInclSuspectedPct}%</strong> (${summary.malignantInclSuspectedCount} ca)</div>
                </div>
                <div class="card sstats-dm-kpi-card is-benign">
                    <div class="sstats-dm-kpi-label">Bệnh lý Lành tính</div>
                    <div class="sstats-dm-kpi-value"><span data-mp-num-key="sstats:dm-ben" data-mp-value="${summary.benignCount}">${summary.benignCount.toLocaleString('vi-VN')}</span> <span class="sstats-dm-kpi-pct">(<span data-mp-num-key="sstats:dm-ben-pct" data-mp-value="${summary.benignPct}" data-mp-decimals="${Number.isInteger(Number(summary.benignPct)) ? 0 : 1}" data-mp-suffix="%">${summary.benignPct}%</span>)</span></div>
                    <div class="sstats-dm-kpi-sub">Gồm ${summary.stomaCancerHistoryCount} ca đóng/mở HMNT tiền sử ung thư</div>
                </div>
                <div class="card sstats-dm-kpi-card">
                    <div class="sstats-dm-kpi-label">Tuổi trung vị &amp; Độ phủ ICD-10</div>
                    <div class="sstats-dm-kpi-value">${summary.medianAge != null ? `<span data-mp-num-key="sstats:dm-age" data-mp-value="${summary.medianAge}" data-mp-decimals="${Number.isInteger(Number(summary.medianAge)) ? 0 : 1}">${summary.medianAge}</span> tuổi` : '—'}</div>
                    <div class="sstats-dm-kpi-sub">Tuổi TB: <strong>${summary.meanAge != null ? summary.meanAge : '—'}</strong> · Độ phủ mã bệnh: <strong>${summary.classifiedPct}%</strong></div>
                </div>
                <div class="card sstats-dm-kpi-card is-gender" id="sstats-dm-kpi-gender">
                    <div class="sstats-dm-kpi-label">Cơ cấu Giới tính (n_valid)</div>
                    <div class="sstats-dm-kpi-value sstats-dm-kpi-gender-val">${summary.genderFilledCount > 0 ? `<span class="sstats-dm-g-male-txt">Nam <span data-mp-num-key="sstats:dm-male-pct" data-mp-value="${summary.malePct}" data-mp-decimals="${Number.isInteger(Number(summary.malePct)) ? 0 : 1}" data-mp-suffix="%">${summary.malePct}%</span></span> <span class="sstats-dm-g-sep">/</span> <span class="sstats-dm-g-female-txt">Nữ <span data-mp-num-key="sstats:dm-female-pct" data-mp-value="${summary.femalePct}" data-mp-decimals="${Number.isInteger(Number(summary.femalePct)) ? 0 : 1}" data-mp-suffix="%">${summary.femalePct}%</span></span>` : '<span class="sstats-dm-g-empty">Chưa có dữ liệu</span>'}</div>
                    <div class="sstats-dm-gender-mini-bar" aria-hidden="true">
                        ${summary.genderFilledCount > 0 ? `<div class="sstats-dm-gseg is-male" data-mp-bar-key="sstats:dm-gbar-m" data-mp-bar-pct="${summary.malePct}" style="width:${summary.malePct}%"></div><div class="sstats-dm-gseg is-female" data-mp-bar-key="sstats:dm-gbar-f" data-mp-bar-pct="${summary.femalePct}" style="width:${summary.femalePct}%"></div>` : ''}
                    </div>
                    <div class="sstats-dm-kpi-sub">Nam: <strong>${summary.maleCount}</strong> · Nữ: <strong>${summary.femaleCount}</strong> · Tỷ số: <strong>${Utils.escapeHtml(summary.maleFemaleRatioText)}</strong> · Độ phủ: <strong>${summary.genderFilledCount}/${summary.total}</strong> (${summary.genderCoveragePct}%${summary.unknownGenderCount > 0 ? `, chưa rõ ${summary.unknownGenderCount}` : ''})</div>
                    ${(this.GENDER_BACKFILL_ENABLED && isAdminUser && summary.unknownGenderCount > 0) ? `<button type="button" id="sstats-dm-gender-backfill-btn" class="sstats-dm-backfill-link" onclick="SurgeryStatsPage.openGenderBackfillModal()">Bổ sung ${summary.unknownGenderCount} ca thiếu giới tính</button>` : ''}
                </div>
            </div>

            <!-- Mobile-only: Đường tiếp cận phẫu thuật gọn (2x2) + Thanh 3 Phân đoạn 1 hàng -->
            <div class="card sstats-dm-mobile-only sstats-dm-mobile-approach-card">
                <div class="sstats-dm-mobile-approach-hdr">
                    <span>Đường tiếp cận phẫu thuật (${summary.total} ca)</span>
                    <span class="sstats-dm-mobile-mis-pill">MIS ${summary.misPct}%</span>
                </div>
                <div class="sstats-dm-approach-strip">
                    ${appItems.map(it => {
                        const w = ((it.count * 100) / appTotal).toFixed(1);
                        return it.count > 0 ? `<div class="sstats-dm-app-seg ${it.cls}" style="width:${w}%" title="${it.label}: ${it.count} ca (${w}%)"></div>` : '';
                    }).join('')}
                </div>
                <div class="sstats-dm-mobile-approach-legend">
                    ${appItems.map(it => {
                        const w = ((it.count * 100) / appTotal).toFixed(1);
                        return `<span><i class="sstats-dm-dot ${it.cls}"></i>${it.label}: <strong>${it.count}</strong> (${w}%)</span>`;
                    }).join('')}
                </div>
            </div>

            <div class="sstats-dm-mobile-only sstats-dm-mobile-segbar ${hasMonthly ? '' : 'is-2col'}" role="tablist" aria-label="Phân đoạn Mô hình Bệnh tật">
                <button type="button" role="tab" aria-selected="${effMobileSec === 'icd' ? 'true' : 'false'}" class="sstats-dm-mobile-segbtn ${effMobileSec === 'icd' ? 'active' : ''}" data-dm-section="icd" onclick="SurgeryStatsPage.setDiseaseMobileSection('icd')">Nhóm ICD-10 (${(summary.byIcdGroup || []).length})</button>
                <button type="button" role="tab" aria-selected="${effMobileSec === 'charts' ? 'true' : 'false'}" class="sstats-dm-mobile-segbtn ${effMobileSec === 'charts' ? 'active' : ''}" data-dm-section="charts" onclick="SurgeryStatsPage.setDiseaseMobileSection('charts')">Top bệnh &amp; Tuổi–GT</button>
                ${hasMonthly ? `<button type="button" role="tab" aria-selected="${effMobileSec === 'monthly' ? 'true' : 'false'}" class="sstats-dm-mobile-segbtn ${effMobileSec === 'monthly' ? 'active' : ''}" data-dm-section="monthly" onclick="SurgeryStatsPage.setDiseaseMobileSection('monthly')">Theo tháng</button>` : ''}
            </div>

            <!-- Gender Stratification Grid: Gender x Malignancy + Age x Gender Pyramid -->
            <div class="sstats-dm-gender-grid" data-dm-mobile-sec="charts">
                <div class="card sstats-dm-panel" id="sstats-dm-gender-mal-panel">
                    <div class="sstats-dm-panel-hdr">
                        <h3>Cơ Cấu Giới Tính × Tính Chất Bệnh</h3>
                        <div class="sstats-dm-legend">
                            <span><i class="sstats-dm-dot is-male"></i>Nam</span>
                            <span><i class="sstats-dm-dot is-female"></i>Nữ</span>
                            <span class="sstats-dm-legend-note">(% trên n_valid)</span>
                        </div>
                    </div>
                    ${summary.genderFilledCount === 0
                        ? `<div class="sstats-dm-gender-empty">Chưa có dữ liệu giới tính trong tập lọc này${summary.unknownGenderCount > 0 ? ` (${summary.unknownGenderCount} ca chưa rõ)` : ''}.</div>`
                        : `<div class="sstats-dm-gender-mal-list">
                            ${malGenderRows.map(r => `
                            <div class="sstats-dm-gender-mal-row">
                                <div class="sstats-dm-gender-mal-top">
                                    <span class="sstats-dm-badge ${malClass(r.key)}">${Utils.escapeHtml(r.label)}</span>
                                    <span class="sstats-dm-gender-mal-ratio">Tỷ số Nam:Nữ: <strong>${Utils.escapeHtml(r.maleFemaleRatioText)}</strong> <span class="sstats-dm-muted">(n=${r.genderValidCount}/${r.total})</span></span>
                                </div>
                                <div class="sstats-dm-gender-split-track" title="Nam: ${r.male} (${r.malePct}%) · Nữ: ${r.female} (${r.femalePct}%) · Chưa rõ: ${r.unknown}">
                                    ${r.genderValidCount > 0 ? `<div class="sstats-dm-gseg is-male" data-mp-bar-key="sstats:dm-mbar-${r.key}-m" data-mp-bar-pct="${r.malePct}" style="width:${r.malePct}%"></div><div class="sstats-dm-gseg is-female" data-mp-bar-key="sstats:dm-mbar-${r.key}-f" data-mp-bar-pct="${r.femalePct}" style="width:${r.femalePct}%"></div>` : ''}
                                </div>
                                <div class="sstats-dm-gender-mal-sub">Nam: <strong>${r.male}</strong> (${r.malePct}%) · Nữ: <strong>${r.female}</strong> (${r.femalePct}%)${r.unknown > 0 ? ` · Chưa rõ: ${r.unknown}` : ''}</div>
                            </div>`).join('')}
                        </div>`}
                </div>

                <div class="card sstats-dm-panel" id="sstats-dm-age-gender-panel">
                    <div class="sstats-dm-panel-hdr">
                        <h3>Tháp Tuổi × Giới Tính</h3>
                        <div class="sstats-dm-legend">
                            <span><i class="sstats-dm-dot is-male"></i>Nam (trái)</span>
                            <span><i class="sstats-dm-dot is-female"></i>Nữ (phải)</span>
                        </div>
                    </div>
                    ${summary.genderFilledCount === 0
                        ? `<div class="sstats-dm-gender-empty">Chưa có dữ liệu giới tính trong tập lọc này.</div>`
                        : `<div class="sstats-dm-pyramid">
                            ${(summary.byAgeGroup || []).map(ag => {
                                const mw = Math.round(((ag.male || 0) * 100) / maxAgeGender);
                                const fw = Math.round(((ag.female || 0) * 100) / maxAgeGender);
                                return `
                                <div class="sstats-dm-pyramid-row" title="Nam: ${ag.male || 0} (${ag.malePct || 0}%) · Nữ: ${ag.female || 0} (${ag.femalePct || 0}%) · Chưa rõ: ${ag.unknown || 0}">
                                    <div class="sstats-dm-pyr-left">
                                        <span class="sstats-dm-pyr-num">${ag.male || 0}</span>
                                        <div class="sstats-dm-pyr-track is-left">${mw > 0 ? `<div class="sstats-dm-pyr-bar is-male" data-mp-bar-key="sstats:dm-pyr-${Utils.escapeHtml(ag.key || ag.label)}-m" data-mp-bar-pct="${mw}" data-mp-bar-origin="right" style="width:${mw}%"></div>` : ''}</div>
                                    </div>
                                    <div class="sstats-dm-pyr-age">${Utils.escapeHtml(ag.label)}</div>
                                    <div class="sstats-dm-pyr-right">
                                        <div class="sstats-dm-pyr-track is-right">${fw > 0 ? `<div class="sstats-dm-pyr-bar is-female" data-mp-bar-key="sstats:dm-pyr-${Utils.escapeHtml(ag.key || ag.label)}-f" data-mp-bar-pct="${fw}" style="width:${fw}%"></div>` : ''}</div>
                                        <span class="sstats-dm-pyr-num">${ag.female || 0}</span>
                                    </div>
                                </div>`;
                            }).join('')}
                        </div>`}
                </div>
            </div>

            <!-- Charts Grid: Top 12 Mat benh + Nhom tuoi & Duong mo -->
            <div class="sstats-dm-charts-grid" data-dm-mobile-sec="charts">
                <div class="card sstats-dm-panel">
                    <div class="sstats-dm-panel-hdr">
                        <h3>Top 12 Mặt Bệnh Phẫu Thuật Chuẩn Hóa</h3>
                        <span class="sstats-dm-panel-hint sstats-dm-mobile-only">Chạm mặt bệnh để xem danh sách ca</span>
                        <div class="sstats-dm-legend">
                            <span><i class="sstats-dm-dot is-malignant"></i>Ác tính xác định</span>
                            ${summary.suspectedCount > 0 ? '<span><i class="sstats-dm-dot is-suspected"></i>Nghi ác – chưa GPB</span>' : ''}
                            <span><i class="sstats-dm-dot is-benign"></i>Lành tính</span>
                        </div>
                    </div>
                    <div class="sstats-dm-bars">
                        ${top12.map((c, idx) => {
                            const wPct = Math.max(Math.round((c.count * 100) / maxCondCount), 3);
                            const safeCondKey = Utils.escapeHtml(String(c.key || '')).replace(/'/g, '&#39;');
                            return `
                            <div class="sstats-dm-bar-row" role="button" tabindex="0" data-condition-key="${Utils.escapeHtml(c.key)}" onclick="if(window.innerWidth<=768)SurgeryStatsPage.openDiseaseCasesSheet('condition','${safeCondKey}')" onkeydown="if((event.key==='Enter'||event.key===' ')&&window.innerWidth<=768){event.preventDefault();SurgeryStatsPage.openDiseaseCasesSheet('condition','${safeCondKey}');}">
                                <div class="sstats-dm-bar-meta">
                                    <span class="sstats-dm-bar-name">${idx + 1}. ${Utils.escapeHtml(c.label)} <span class="sstats-dm-code">${Utils.escapeHtml(c.icdCode)}</span></span>
                                    <span class="sstats-dm-bar-right">${(c.genderValidCount || 0) > 0 ? `<span class="sstats-dm-bar-gender" title="Nam: ${c.male} (${c.malePct}%) · Nữ: ${c.female} (${c.femalePct}%) · Tỷ số Nam:Nữ: ${Utils.escapeHtml(c.maleFemaleRatioText)} · Chưa rõ: ${c.unknown}">N ${c.malePct}%</span>` : ''}<span class="sstats-dm-bar-num">${c.count} ca (${c.pct}%)</span><span class="sstats-dm-mobile-chevron" aria-hidden="true">›</span></span>
                                </div>
                                <div class="sstats-dm-bar-track">
                                    <div class="sstats-dm-bar-fill ${malClass(c.malignancy)}" data-mp-bar-key="sstats:dm-top-${idx}" data-mp-bar-pct="${wPct}" style="width:${wPct}%"></div>
                                </div>
                            </div>`;
                        }).join('')}
                    </div>
                </div>

                <div class="card sstats-dm-panel">
                    <div class="sstats-dm-panel-hdr">
                        <h3>Phân Bố Nhóm Tuổi &amp; Đường Mổ</h3>
                        <div class="sstats-dm-legend">
                            <span><i class="sstats-dm-dot is-malignant"></i>Ác tính xác định</span>
                            ${summary.suspectedCount > 0 ? '<span><i class="sstats-dm-dot is-suspected"></i>Nghi ác – chưa GPB</span>' : ''}
                            <span><i class="sstats-dm-dot is-benign"></i>Lành tính</span>
                        </div>
                    </div>
                    <div class="sstats-dm-age-list">
                        ${(summary.byAgeGroup || []).map(ag => {
                            const malW = Math.round((ag.malignant * 100) / maxAgeCount);
                            const susW = Math.round(((ag.suspected || 0) * 100) / maxAgeCount);
                            const benW = Math.round((ag.benign * 100) / maxAgeCount);
                            const othW = Math.max(0, Math.round((ag.other * 100) / maxAgeCount));
                            return `
                            <div class="sstats-dm-age-row">
                                <div class="sstats-dm-age-label">${Utils.escapeHtml(ag.label)}</div>
                                <div class="sstats-dm-age-track" title="Ác tính xác định: ${ag.malignant} · Nghi ác – chưa GPB: ${ag.suspected || 0} · Lành tính: ${ag.benign}">
                                    ${malW > 0 ? `<div class="sstats-dm-age-seg is-malignant" data-mp-bar-key="sstats:dm-age-${Utils.escapeHtml(ag.key || ag.label)}-mal" data-mp-bar-pct="${malW}" style="width:${malW}%"></div>` : ''}
                                    ${susW > 0 ? `<div class="sstats-dm-age-seg is-suspected" data-mp-bar-key="sstats:dm-age-${Utils.escapeHtml(ag.key || ag.label)}-sus" data-mp-bar-pct="${susW}" style="width:${susW}%"></div>` : ''}
                                    ${benW > 0 ? `<div class="sstats-dm-age-seg is-benign" data-mp-bar-key="sstats:dm-age-${Utils.escapeHtml(ag.key || ag.label)}-ben" data-mp-bar-pct="${benW}" style="width:${benW}%"></div>` : ''}
                                    ${othW > 0 ? `<div class="sstats-dm-age-seg is-other" data-mp-bar-key="sstats:dm-age-${Utils.escapeHtml(ag.key || ag.label)}-oth" data-mp-bar-pct="${othW}" style="width:${othW}%"></div>` : ''}
                                </div>
                                <div class="sstats-dm-age-val">${ag.total} (${ag.pct}%)</div>
                                <div class="sstats-dm-mobile-age-detail">Ác: ${ag.malignant}${ag.suspected ? ` · Nghi: ${ag.suspected}` : ''} · Lành: ${ag.benign}</div>
                            </div>`;
                        }).join('')}
                    </div>

                    <div class="sstats-dm-approach-box sstats-dm-desktop-only">
                        <div class="sstats-dm-approach-title">Cơ cấu đường tiếp cận phẫu thuật (${summary.total} ca)</div>
                        <div class="sstats-dm-approach-strip">
                            ${appItems.map(it => {
                                const w = ((it.count * 100) / appTotal).toFixed(1);
                                return it.count > 0 ? `<div class="sstats-dm-app-seg ${it.cls}" data-mp-bar-key="sstats:dm-app-${it.key}" data-mp-bar-pct="${w}" style="width:${w}%" title="${it.label}: ${it.count} ca (${w}%)"></div>` : '';
                            }).join('')}
                        </div>
                        <div class="sstats-dm-approach-legend">
                            ${appItems.map(it => {
                                const w = ((it.count * 100) / appTotal).toFixed(1);
                                return `<span><i class="sstats-dm-dot ${it.cls}"></i>${it.label}: <strong>${it.count}</strong> (${w}%)</span>`;
                            }).join('')}
                        </div>
                    </div>
                </div>
            </div>

            <!-- 2-Tier Matrix Table: ICD-10 x 6 Clinical Axes & MIS -->
            <div id="sstats-dm-icd-panel" class="card sstats-dm-panel sstats-dm-collapsible-panel ${isIcdExpanded ? 'is-expanded' : 'is-collapsed'}" data-dm-mobile-sec="icd">
                <button type="button" id="sstats-dm-icd-toggle-btn" class="sstats-dm-collapse-header" aria-expanded="${isIcdExpanded ? 'true' : 'false'}" aria-controls="sstats-dm-icd-body" onclick="SurgeryStatsPage.toggleDiseaseIcdPanel()">
                    <span class="sstats-dm-collapse-main">
                        <span class="sstats-dm-collapse-title">Ma Trận 2 Tầng: Nhóm Bệnh ICD-10 × Đường Mổ &amp; 6 Trục Năng Lực <span class="sstats-dm-collapse-count">(${(summary.byIcdGroup || []).length} nhóm · ${summary.total} ca)</span></span>
                        <span class="sstats-dm-collapse-sub">${isIcdExpanded ? '<span class="sstats-dm-desktop-only">Bấm vào từng dòng nhóm bệnh để xem danh sách ca</span><span class="sstats-dm-mobile-only">Chạm vào thẻ nhóm bệnh để xem danh sách ca</span>' : 'Nhấn để mở bảng chi tiết nhóm bệnh ICD-10, đường mổ và 6 trục năng lực'}</span>
                    </span>
                    <span class="sstats-dm-collapse-actions">
                        <span class="sstats-dm-collapse-pill">${isIcdExpanded ? 'Thu gọn' : 'Mở rộng'} ${this._ico('chevron-down', 15)}</span>
                    </span>
                </button>
                ${isIcdExpanded ? `<div id="sstats-dm-icd-body" class="sstats-dm-collapse-body" data-mp-reveal="true">
                <div class="sstats-dm-mobile-only sstats-dm-mobile-icd-wrap">
                    <div class="sstats-dm-mobile-controls">
                        <div class="sstats-dm-mobile-search-box">
                            <span class="sstats-dm-search-ico" aria-hidden="true">${this._ico('search', 16)}</span>
                            <input id="sstats-dm-mobile-search" type="search" class="form-control sstats-dm-mobile-search" placeholder="Tìm mã ICD hoặc tên nhóm bệnh..." value="${Utils.escapeHtml(this.dmSearch)}" oninput="SurgeryStatsPage.onDiseaseMobileSearchInput(this.value)" aria-label="Tìm nhóm bệnh ICD-10">
                            <button type="button" id="sstats-dm-mobile-search-clear" class="sstats-dm-mobile-search-clear" style="${this.dmSearch ? '' : 'display:none;'}" onclick="SurgeryStatsPage.clearDiseaseMobileSearch()" aria-label="Xóa tìm kiếm">${this._ico('x', 13)}</button>
                        </div>
                        <div class="sstats-dm-sort-bar" role="group" aria-label="Sắp xếp nhóm bệnh">
                            <button type="button" class="sstats-dm-sort-chip ${this.dmSort === 'count' ? 'active' : ''}" data-dm-sort="count" aria-pressed="${this.dmSort === 'count' ? 'true' : 'false'}" onclick="SurgeryStatsPage.setDiseaseMobileSort('count')">Số ca ↓</button>
                            <button type="button" class="sstats-dm-sort-chip ${this.dmSort === 'mis' ? 'active' : ''}" data-dm-sort="mis" aria-pressed="${this.dmSort === 'mis' ? 'true' : 'false'}" onclick="SurgeryStatsPage.setDiseaseMobileSort('mis')">MIS % ↓</button>
                            <button type="button" class="sstats-dm-sort-chip ${this.dmSort === 'robot' ? 'active' : ''}" data-dm-sort="robot" aria-pressed="${this.dmSort === 'robot' ? 'true' : 'false'}" onclick="SurgeryStatsPage.setDiseaseMobileSort('robot')">Robot ↓</button>
                        </div>
                    </div>
                    <div id="sstats-dm-mobile-icd-list" class="sstats-dm-mobile-icd-list">
                        ${this._renderDiseaseMobileIcdListHtml(summary.byIcdGroup || [])}
                    </div>
                </div>
                <div class="sstats-table-responsive sstats-dm-desktop-only sstats-dm-scroll-wrap">
                    <table class="sstats-table sstats-dm-table sstats-dm-icd-table">
                        <thead>
                            <tr>
                                <th class="sstats-th-stt">STT</th>
                                <th>Mã ICD-10</th>
                                <th>Nhóm bệnh lý</th>
                                <th>Tính chất</th>
                                <th>Tổng ca</th>
                                <th>Tỷ trọng</th>
                                <th>Nội soi</th>
                                <th>Robot</th>
                                <th>Mổ mở</th>
                                <th>MIS %</th>
                                <th>Nam / Nữ</th>
                                <th>Tuổi TB</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${(summary.byIcdGroup || []).map((g, idx) => {
                                const isSel = this.dmSelectedIcd === g.key;
                                const safeKey = Utils.escapeHtml(String(g.key || '')).replace(/'/g, '&#39;');
                                return `
                                <tr class="sstats-dm-icd-row ${isSel ? 'is-selected' : ''}" data-icd-key="${Utils.escapeHtml(g.key)}" aria-expanded="${isSel ? 'true' : 'false'}" onclick="SurgeryStatsPage.toggleDiseaseIcdDrilldown('${safeKey}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();SurgeryStatsPage.toggleDiseaseIcdDrilldown('${safeKey}');}" tabindex="0" role="button">
                                    <td class="sstats-td-stt">${idx + 1}</td>
                                    <td><span class="sstats-dm-code">${Utils.escapeHtml(g.icdCode)}</span></td>
                                    <td class="sstats-dm-td-label">
                                        <div class="sstats-dm-td-label-top">
                                            <strong>${Utils.escapeHtml(g.label)}</strong>
                                            <span class="sstats-dm-row-chevron" aria-hidden="true">${this._ico('chevron-down', 14)}</span>
                                        </div>
                                        <div class="sstats-dm-axis-chips">
                                            ${this._dmRenderAxisChipsHtml(g.axes)}
                                        </div>
                                    </td>
                                    <td><span class="sstats-dm-badge ${malClass(g.malignancy)}">${malText(g.malignancy)}</span></td>
                                    <td><strong>${g.count}</strong></td>
                                    <td>${g.pct}%</td>
                                    <td>${g.noisoi}</td>
                                    <td>${g.robot}</td>
                                    <td>${g.mo}</td>
                                    <td><strong>${g.misPct}%</strong></td>
                                    ${(g.genderValidCount || 0) > 0
                                        ? `<td title="Nam: ${g.male} (${g.malePct}%) · Nữ: ${g.female} (${g.femalePct}%) · Tỷ số: ${Utils.escapeHtml(g.maleFemaleRatioText)} · Chưa rõ: ${g.unknown}"><span class="sstats-dm-cell-mf"><span class="is-m">${g.male}</span>/<span class="is-f">${g.female}</span></span></td>`
                                        : `<td title="Chưa có giới tính (${g.unknown || 0} ca chưa rõ)">—</td>`}
                                    <td>${g.meanAge ?? '—'}</td>
                                </tr>
                                ${isSel ? `
                                <tr id="sstats-dm-drilldown-row" class="sstats-dm-drilldown-row">
                                    <td colspan="12">
                                        <div class="sstats-dm-drilldown-box">
                                            <div class="sstats-dm-drilldown-hdr">
                                                <span class="sstats-dm-drilldown-title">${this._ico('clipboard', 15)} <strong>Danh sách ca thuộc nhóm ${Utils.escapeHtml(g.icdCode)} — ${Utils.escapeHtml(g.label)} (${g.count} ca${g.count > 50 ? ', hiển thị 50 ca gần nhất' : ''})</strong></span>
                                                <button type="button" class="btn btn-secondary btn-sm sstats-dm-collapse-btn" onclick="event.stopPropagation();SurgeryStatsPage.toggleDiseaseIcdDrilldown('${safeKey}')">Thu gọn</button>
                                            </div>
                                            <div class="sstats-table-responsive sstats-dm-drilldown-scroll">
                                                <table class="sstats-table sstats-dm-subtable">
                                                    <thead>
                                                        <tr>
                                                            <th>Ngày mổ</th>
                                                            <th>Họ tên BN</th>
                                                            <th>Năm sinh</th>
                                                            <th>Giới tính</th>
                                                            <th>Chẩn đoán</th>
                                                            <th>Phương pháp phẫu thuật</th>
                                                            <th>Đường mổ</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        ${drillCases.map(({ raw, cls }) => `
                                                        <tr onclick="event.stopPropagation();SurgeryPage.viewDetail(${raw.id})" class="sstats-detail-tr-clickable">
                                                            <td>${Utils.formatDate(raw.date)}</td>
                                                            <td><strong>${raw.patientName ? Utils.escapeHtml(Utils.normalizePatientName(raw.patientName)) : ('BN #' + raw.id)}</strong></td>
                                                            <td>${raw.birthYear || '—'}</td>
                                                            <td>${this._dmGenderBadgeHtml(cls.gender)}</td>
                                                            <td>${Utils.escapeHtml(raw.diagnosis || '—')}</td>
                                                            <td>${Utils.escapeHtml(raw.method || '—')}</td>
                                                            <td>${({ noisoi: 'Nội soi', robot: 'Robot', mo: 'Mổ mở', nsth: 'TSM/NSTH', unknown: '—' })[cls.approach] || '—'}</td>
                                                        </tr>`).join('')}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    </td>
                                </tr>` : ''}`;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
                </div>` : ''}
            </div>

            ${hasMonthly ? `
            <!-- Monthly Trend Table -->
            <div id="sstats-dm-monthly-panel" class="card sstats-dm-panel sstats-dm-collapsible-panel ${isMonthlyExpanded ? 'is-expanded' : 'is-collapsed'}" data-dm-mobile-sec="monthly">
                <button type="button" id="sstats-dm-monthly-toggle-btn" class="sstats-dm-collapse-header" aria-expanded="${isMonthlyExpanded ? 'true' : 'false'}" aria-controls="sstats-dm-monthly-body" onclick="SurgeryStatsPage.toggleDiseaseMonthlyPanel()">
                    <span class="sstats-dm-collapse-main">
                        <span class="sstats-dm-collapse-title">Xu Hướng Mô Hình Bệnh Tật Theo Tháng <span class="sstats-dm-collapse-count">(${summary.byMonth.length} tháng · ${summary.total} ca)</span></span>
                        <span class="sstats-dm-collapse-sub">${isMonthlyExpanded ? 'Thống kê số ca ác tính, lành tính, đường mổ và giới tính theo từng tháng' : 'Nhấn để mở bảng xu hướng mô hình bệnh tật theo từng tháng'}</span>
                    </span>
                    <span class="sstats-dm-collapse-actions">
                        <span class="sstats-dm-collapse-pill">${isMonthlyExpanded ? 'Thu gọn' : 'Mở rộng'} ${this._ico('chevron-down', 15)}</span>
                    </span>
                </button>
                ${isMonthlyExpanded ? `<div id="sstats-dm-monthly-body" class="sstats-dm-collapse-body" data-mp-reveal="true">
                <div class="sstats-dm-mobile-only">
                    ${this._renderDiseaseMobileMonthCards(summary.byMonth)}
                </div>
                <div class="sstats-table-responsive sstats-dm-desktop-only sstats-dm-scroll-wrap sstats-dm-monthly-scroll">
                    <table class="sstats-table sstats-dm-table sstats-dm-monthly-table">
                        <thead>
                            <tr>
                                <th>Tháng</th>
                                <th>Tổng ca</th>
                                <th>Ác tính (K)</th>
                                <th>Tỷ lệ Ác tính</th>
                                <th>Lành tính</th>
                                <th>Nội soi</th>
                                <th>Robot</th>
                                <th>Mổ mở</th>
                                <th>Nam</th>
                                <th>Nữ</th>
                                <th>% Nam</th>
                                <th>Tỷ lệ MIS</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${summary.byMonth.map(m => `
                            <tr>
                                <td><strong>${Utils.escapeHtml(m.monthLabel)}</strong></td>
                                <td><strong>${m.total}</strong></td>
                                <td>${m.malignant}</td>
                                <td>${m.malignantPct}%</td>
                                <td>${m.benign}</td>
                                <td>${m.noisoi}</td>
                                <td>${m.robot}</td>
                                <td>${m.mo}</td>
                                <td class="sstats-dm-g-male-txt">${m.male || 0}</td>
                                <td class="sstats-dm-g-female-txt">${m.female || 0}</td>
                                <td>${(m.genderValidCount || 0) > 0 ? m.malePct + '%' : '—'}</td>
                                <td><strong>${m.misPct}%</strong></td>
                            </tr>`).join('')}
                        </tbody>
                    </table>
                </div>
                </div>` : ''}
            </div>` : ''}
        </div>`;
    },
    });
})();
