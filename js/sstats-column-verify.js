// ===== SURGERY STATS — TAB 5: XÁC MINH PHÂN LOẠI CỘT PHẪU THUẬT (FEAT-401) =====
// Admin-only, 3-queue verification tool with batch approve, single-case keyboard review, and batch/case undo.
// Controlled by SurgeryStatsPage.COLUMN_VERIFY_ENABLED flag (hide cleanly once 100% complete).

Object.assign(SurgeryStatsPage, {
    _cvQueue: 'batch',          // 'batch' | 'single' | 'verified'
    _cvYear: 'all',             // 'all' | '2026' | '2025'
    _cvApproach: 'all',         // 'all' | 'mo' | 'noisoi'
    _cvSearch: '',
    _cvSingleSub: 'all',        // 'all' | 'multi' | 'fistula' | 'hernia' | 'unmatched'
    _cvVerifiedSub: 'batches',  // 'batches' | 'cases'
    _cvVerifiedFilter: 'all',   // 'all' | 'dvkt' | 'outside'
    _cvPage: 1,
    _cvPageSize: 25,
    _cvSelectedClusters: new Set(),
    _cvPushedToSingleKeys: new Set(),
    _cvClusterOverrideDvkt: {},
    _cvSkippedSingleIds: new Set(),
    _cvActiveSingleIdx: 0,
    _cvCache: null,
    _cvKeyHandler: null,
    _cvBusy: false,
    _cvOutsideCtx: null,

    _cvNorm(str) {
        if (typeof SurgeryPage !== 'undefined' && typeof SurgeryPage._normSearch === 'function') {
            const base = SurgeryPage._normSearch(str || '');
            return (typeof SurgeryPage._expandClinicalAbbreviations === 'function')
                ? SurgeryPage._expandClinicalAbbreviations(base)
                : base;
        }
        return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9\s\+\-/]/g, ' ').replace(/\s+/g, ' ').trim();
    },

    _cvCanonicalMethodKey(method) {
        let s = this._cvNorm(method);
        s = s
            .replace(/^mo mo\s+/, '')
            .replace(/^phau thuat noi soi\s+/, '')
            .replace(/^phau thuat\s+/, '')
            .replace(/\s+/g, ' ')
            .trim();
        return s || '(trong-phuong-phap)';
    },

    _cvDetectSensitiveReason(s) {
        const rawM = String(s?.method || '').toLowerCase();
        const nm = this._cvNorm(s?.method || '');
        const nd = this._cvNorm(s?.diagnosis || '');
        if (rawM.includes('+') || rawM.includes('+/-') || /\b(kem|phoi hop|da tang|va cat)\b/.test(nm)) {
            return { tag: 'multi', label: 'Phối hợp nhiều PP — chọn hạng cao nhất (PT-ĐB > PT-I > PT-II > PT-III)' };
        }
        if (/\b(ro|duong ro|seton|lift|ap xe)\b/.test(nm) || /\b(ro hau mon|ap xe)\b/.test(nd)) {
            return { tag: 'fistula', label: 'Nhạy cảm chẩn đoán: Rò hậu môn / Áp xe' };
        }
        if (/\b(thoat vi|lichtenstein|tapp|tep|phuc hoi thanh bung|thanh bung|thanh ben)\b/.test(nm) || /\b(thoat vi)\b/.test(nd)) {
            return { tag: 'hernia', label: 'Nhạy cảm chẩn đoán: Thoát vị / Thành bụng' };
        }
        return null;
    },

    _cvIsAlreadyVerified(s) {
        if (!s) return false;
        if (s.columnVerification && s.columnVerification.verified === true) return true;
        const eid = String(s.dvktEntryId || '').trim();
        if (eid.toUpperCase() === 'OUTSIDE_CATALOG') return true;
        if (eid && String(s.procedureClass || '').trim() && String(s.procedureClass).trim() !== 'unclassified') return true;
        return false;
    },

    _cvGetPendingCountFast() {
        const sp = (typeof SurgeryPage !== 'undefined') ? SurgeryPage : null;
        if (!sp || !sp._procedureCatalogCache) return null;
        const data = this._getColumnVerifyData();
        return data.pendingCount;
    },

    _getColumnVerifyData() {
        const allSurgs = (typeof Store !== 'undefined' && Store.getAll) ? (Store.getAll('surgeries') || []) : [];
        const sp = (typeof SurgeryPage !== 'undefined') ? SurgeryPage : null;
        const catCount = (sp && Array.isArray(sp._procedureCatalogCache?.procedures)) ? sp._procedureCatalogCache.procedures.length : 0;
        const rev = (typeof Store !== 'undefined' && (Store._serverRevisions?.surgeries || Store._revisions?.surgeries))
            ? (Store._serverRevisions?.surgeries || Store._revisions?.surgeries)
            : allSurgs.length;
        const cacheKey = `${rev}|${allSurgs.length}|${catCount}|${this._cvYear}|${this._cvApproach}|${this._cvPushedToSingleKeys.size}`;
        if (this._cvCache && this._cvCache.key === cacheKey) {
            return this._cvCache.data;
        }

        const eligible = [];
        const verifiedCases = [];
        const singleCases = [];
        const clusterMap = new Map();
        const batchMap = new Map();
        let outsideCount = 0;
        let classifiedCount = 0;

        for (let i = 0; i < allSurgs.length; i++) {
            const s = allSurgs[i];
            if (!s || s.isTestSandboxCase === true) continue;
            const app = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveApproach(s) : String(s.approachType || '').toLowerCase();
            if (app !== 'mo' && app !== 'noisoi') continue;
            const yr = String(s.date || '').slice(0, 4);
            if (this._cvYear !== 'all' && yr !== this._cvYear) continue;
            if (this._cvApproach !== 'all' && app !== this._cvApproach) continue;

            eligible.push(s);
            const eid = String(s.dvktEntryId || '').trim();
            const isVerified = this._cvIsAlreadyVerified(s);
            const meta = (typeof this.resolveCaseColumnRankAndDvkt === 'function')
                ? this.resolveCaseColumnRankAndDvkt(s)
                : { rankBucket: 'Chưa xếp loại' };

            if (eid.toUpperCase() === 'OUTSIDE_CATALOG') {
                outsideCount += 1;
            }
            if (meta.rankBucket !== 'Chưa xếp loại' || isVerified) {
                classifiedCount += 1;
            }
            if (isVerified) {
                verifiedCases.push(s);
                const cv = s.columnVerification;
                const bId = (cv && cv.batchId) ? String(cv.batchId) : (eid.toUpperCase() === 'OUTSIDE_CATALOG' ? 'legacy-outside' : 'legacy-dvkt');
                let bEntry = batchMap.get(bId);
                if (!bEntry) {
                    bEntry = {
                        batchId: bId,
                        isLegacy: !(cv && cv.batchId),
                        verifiedAt: (cv && cv.verifiedAt) || '',
                        verifiedBy: (cv && (cv.verifiedByName || cv.verifiedBy)) || '—',
                        source: (cv && cv.source) || (eid.toUpperCase() === 'OUTSIDE_CATALOG' ? 'outside_catalog' : 'legacy'),
                        targetLabel: eid.toUpperCase() === 'OUTSIDE_CATALOG'
                            ? 'Ngoài danh mục BVBD'
                            : `${eid} · ${s.procedureClass || meta.rankBucket || ''}`.trim(),
                        cases: [],
                    };
                    batchMap.set(bId, bEntry);
                }
                bEntry.cases.push(s);
                continue;
            }
            if (meta.rankBucket !== 'Chưa xếp loại') {
                continue;
            }

            // Still unclassified & unverified -> route to Queue 1 or Queue 2
            const sens = this._cvDetectSensitiveReason(s);
            const suggestions = (sp && typeof sp._suggestTopStandardDvktScored === 'function')
                ? sp._suggestTopStandardDvktScored(s.method || '', s.diagnosis || '', app, 5)
                : [];
            const top = suggestions[0] || null;
            const ruleKey = `${app}::${this._cvCanonicalMethodKey(s.method || '')}`;

            if (sens) {
                singleCases.push({ s, app, reasonTag: sens.tag, reasonLabel: sens.label, suggestions, ruleKey });
                continue;
            }
            if (this._cvPushedToSingleKeys.has(ruleKey) || !top || top.score < 135) {
                singleCases.push({
                    s,
                    app,
                    reasonTag: 'unmatched',
                    reasonLabel: this._cvPushedToSingleKeys.has(ruleKey)
                        ? 'Đã đẩy thủ công từ Hàng đợi 1'
                        : 'Chưa khớp rõ tự động — cần chọn DVKT thủ công',
                    suggestions,
                    ruleKey,
                });
                continue;
            }

            let cl = clusterMap.get(ruleKey);
            if (!cl) {
                cl = {
                    ruleKey,
                    app,
                    canonicalKey: this._cvCanonicalMethodKey(s.method || ''),
                    methodSample: String(s.method || '').trim(),
                    variants: new Set(),
                    sampleDiagnoses: new Set(),
                    suggestedEntry: top.entry,
                    suggestedScore: top.score,
                    cases: [],
                };
                clusterMap.set(ruleKey, cl);
            }
            cl.cases.push(s);
            const mTrim = String(s.method || '').trim();
            if (mTrim) cl.variants.add(mTrim);
            const dTrim = String(s.diagnosis || '').trim();
            if (dTrim && cl.sampleDiagnoses.size < 3) cl.sampleDiagnoses.add(dTrim);
        }

        const clusters = Array.from(clusterMap.values()).sort((a, b) => (b.cases.length - a.cases.length) || a.ruleKey.localeCompare(b.ruleKey));
        const batches = Array.from(batchMap.values()).sort((a, b) => String(b.verifiedAt || '').localeCompare(String(a.verifiedAt || '')));
        verifiedCases.sort((a, b) => String(b.columnVerification?.verifiedAt || b.date || '').localeCompare(String(a.columnVerification?.verifiedAt || a.date || '')));

        const pendingBatchCases = clusters.reduce((acc, c) => acc + c.cases.length, 0);
        const pendingCount = pendingBatchCases + singleCases.length;
        const data = {
            eligibleCount: eligible.length,
            classifiedCount,
            pendingCount,
            pendingBatchCases,
            outsideCount,
            clusters,
            singleCases,
            verifiedCases,
            batches,
        };
        this._cvCache = { key: cacheKey, data };
        return data;
    },

    _cvGetCatalogEntryById(eid) {
        if (!eid) return null;
        const sp = (typeof SurgeryPage !== 'undefined') ? SurgeryPage : null;
        if (!sp) return null;
        const idx = typeof sp._getProcedureCatalogIndex === 'function' ? sp._getProcedureCatalogIndex() : null;
        if (idx && idx.byId) return idx.byId.get(eid) || null;
        const procs = sp._procedureCatalogCache?.procedures || [];
        return procs.find(p => p && p.catalogEntryId === eid) || null;
    },

    _cvFilterBySearch(text) {
        const q = this._cvNorm(this._cvSearch);
        if (!q) return true;
        return this._cvNorm(text).includes(q);
    },

    _cvCatalogCount() {
        const procs = (typeof SurgeryPage !== 'undefined' && Array.isArray(SurgeryPage._procedureCatalogCache?.procedures))
            ? SurgeryPage._procedureCatalogCache.procedures
            : null;
        return procs ? procs.length : 322;
    },

    _renderTab_column_verify() {
        const sess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        const canVerify = (typeof this._canVerifyColumnsForSession === 'function')
            ? this._canVerifyColumnsForSession(sess)
            : Boolean(sess && sess.isAdmin);
        if (!this.COLUMN_VERIFY_ENABLED || !canVerify) {
            return `<div class="card sstats-cv-guard">
                <h3>Chức năng chỉ dành cho Ban Chủ nhiệm Khoa / Người được phân quyền</h3>
                <p>Tab Xác minh cột hiện đang tắt hoặc tài khoản của bạn chưa được cấp quyền xác minh.</p>
            </div>`;
        }
        const catCount = this._cvCatalogCount();
        if (typeof SurgeryPage !== 'undefined' && !SurgeryPage._procedureCatalogCache) {
            this._ensureCatalogAndRerender();
            return `<div class="card sstats-cv-guard"><p>Đang tải danh mục ${catCount} DVKT BVBD…</p></div>`;
        }

        const allSurgsRaw = (typeof Store !== 'undefined' && Store._data && Array.isArray(Store._data.surgeries)) ? Store._data.surgeries : [];
        if (typeof Store !== 'undefined' && allSurgsRaw.length === 0 && (!Store._hasLoadedServerOnce || Store._syncing)) {
            return `<div class="card sstats-cv-guard"><p>Đang đồng bộ dữ liệu phẫu thuật từ máy chủ…</p></div>`;
        }

        const esc = (v) => (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(v) : String(v == null ? '' : v);
        const data = this._getColumnVerifyData();
        const pct = data.eligibleCount > 0 ? Math.round((data.classifiedCount / data.eligibleCount) * 1000) / 10 : 0;
        const emptySyncWarning = (data.eligibleCount === 0 && allSurgsRaw.length === 0)
            ? `<div class="card sstats-cv-guard">
                <p>Chưa tải được dữ liệu ca phẫu thuật từ máy chủ.</p>
                <button type="button" id="sstats-cv-force-reload-btn" class="btn btn-primary btn-sm" onclick="Store._syncFromServer(false, { forceFull: true })">Tải lại dữ liệu từ máy chủ</button>
               </div>`
            : '';

        let bodyHtml = '';
        if (this._cvQueue === 'batch') {
            bodyHtml = this._renderCvBatchQueue(data, esc);
        } else if (this._cvQueue === 'single') {
            bodyHtml = this._renderCvSingleQueue(data, esc);
        } else {
            bodyHtml = this._renderCvVerifiedQueue(data, esc);
        }

        return `
        <div id="sstats-column-verify-root" class="sstats-cv-root">
            ${emptySyncWarning}
            <div class="card sstats-cv-overview">
                <div class="sstats-cv-progress-head">
                    <div>
                        <h3 class="sstats-cv-title">${this._ico('check-circle', 18)} Xác minh phân loại cột phẫu thuật (Mổ mở &amp; Nội soi)</h3>
                        <p class="sstats-cv-sub">Không tự ghi đè ngầm dữ liệu — mọi thay đổi chỉ áp dụng khi Bác sĩ bấm duyệt và hỗ trợ Hoàn tác.</p>
                    </div>
                    <div class="sstats-cv-pct-pill">${pct.toFixed(1)}%</div>
                </div>
                <div class="sstats-cv-progress-track" aria-label="Tiến độ phủ xếp cột">
                    <div class="sstats-cv-progress-fill" style="width:${Math.max(0, Math.min(100, pct))}%"></div>
                </div>
                <div class="sstats-cv-kpi-grid">
                    <div class="sstats-cv-kpi">
                        <span class="sstats-cv-kpi-lbl">Tổng ca Mổ mở &amp; Nội soi</span>
                        <strong class="sstats-cv-kpi-val">${data.eligibleCount}</strong>
                    </div>
                    <div class="sstats-cv-kpi is-ok">
                        <span class="sstats-cv-kpi-lbl">Đã phân loại / Đã xác minh</span>
                        <strong class="sstats-cv-kpi-val">${data.classifiedCount}</strong>
                    </div>
                    <div class="sstats-cv-kpi is-warn">
                        <span class="sstats-cv-kpi-lbl">Tồn đọng chưa xếp loại</span>
                        <strong class="sstats-cv-kpi-val" id="sstats-cv-pending-total">${data.pendingCount}</strong>
                    </div>
                    <div class="sstats-cv-kpi is-info">
                        <span class="sstats-cv-kpi-lbl">Ngoài danh mục (đã xác minh)</span>
                        <strong class="sstats-cv-kpi-val">${data.outsideCount}</strong>
                    </div>
                </div>
            </div>

            <div class="sstats-cv-queues" role="tablist" aria-label="3 hàng đợi xác minh cột">
                <button type="button" id="sstats-cv-q-batch" class="sstats-cv-qbtn ${this._cvQueue === 'batch' ? 'active' : ''}" onclick="SurgeryStatsPage.setCvQueue('batch')">
                    <span>1. Duyệt theo cụm rõ ràng</span>
                    <span class="sstats-cv-qbadge">${data.clusters.length} cụm · ${data.pendingBatchCases} ca</span>
                </button>
                <button type="button" id="sstats-cv-q-single" class="sstats-cv-qbtn ${this._cvQueue === 'single' ? 'active' : ''}" onclick="SurgeryStatsPage.setCvQueue('single')">
                    <span>2. Xem chẩn đoán từng ca</span>
                    <span class="sstats-cv-qbadge is-warn">${data.singleCases.length} ca</span>
                </button>
                <button type="button" id="sstats-cv-q-verified" class="sstats-cv-qbtn ${this._cvQueue === 'verified' ? 'active' : ''}" onclick="SurgeryStatsPage.setCvQueue('verified')">
                    <span>3. Đã xác minh &amp; Ngoài DM</span>
                    <span class="sstats-cv-qbadge is-ok">${data.verifiedCases.length} ca</span>
                </button>
            </div>

            <div class="sstats-cv-filters">
                <label class="sstats-cv-filter-field">
                    <span>Năm</span>
                    <select id="sstats-cv-year" class="form-select" onchange="SurgeryStatsPage.setCvFilter('year', this.value)">
                        <option value="all" ${this._cvYear === 'all' ? 'selected' : ''}>Tất cả (2025–2026)</option>
                        <option value="2026" ${this._cvYear === '2026' ? 'selected' : ''}>Năm 2026</option>
                        <option value="2025" ${this._cvYear === '2025' ? 'selected' : ''}>Năm 2025</option>
                    </select>
                </label>
                <label class="sstats-cv-filter-field">
                    <span>Đường mổ</span>
                    <select id="sstats-cv-approach" class="form-select" onchange="SurgeryStatsPage.setCvFilter('approach', this.value)">
                        <option value="all" ${this._cvApproach === 'all' ? 'selected' : ''}>Tất cả</option>
                        <option value="mo" ${this._cvApproach === 'mo' ? 'selected' : ''}>Mổ mở</option>
                        <option value="noisoi" ${this._cvApproach === 'noisoi' ? 'selected' : ''}>Nội soi</option>
                    </select>
                </label>
                <label class="sstats-cv-filter-field is-search">
                    <span>Tìm kiếm</span>
                    <input type="search" id="sstats-cv-search" class="form-input" placeholder="Tìm phương pháp, chẩn đoán, mã DVKT..." value="${esc(this._cvSearch)}" oninput="SurgeryStatsPage.setCvSearch(this.value)">
                </label>
            </div>

            ${bodyHtml}
        </div>`;
    },

    _renderCvBatchQueue(data, esc) {
        const filtered = data.clusters.filter(c => {
            const target = this._cvClusterOverrideDvkt[c.ruleKey]
                ? this._cvGetCatalogEntryById(this._cvClusterOverrideDvkt[c.ruleKey])
                : c.suggestedEntry;
            return this._cvFilterBySearch(`${c.methodSample} ${Array.from(c.sampleDiagnoses).join(' ')} ${target?.officialName || ''} ${target?.catalogEntryId || ''}`);
        });
        if (!filtered.length) {
            return `<div class="card sstats-cv-empty">Không còn cụm phương pháp rõ ràng nào khớp bộ lọc hiện tại.</div>`;
        }
        const totalPages = Math.max(1, Math.ceil(filtered.length / this._cvPageSize));
        if (this._cvPage > totalPages) this._cvPage = totalPages;
        const start = (this._cvPage - 1) * this._cvPageSize;
        const pageItems = filtered.slice(start, start + this._cvPageSize);
        const selCount = filtered.reduce((acc, c) => acc + (this._cvSelectedClusters.has(c.ruleKey) ? c.cases.length : 0), 0);
        const selClustersCnt = filtered.filter(c => this._cvSelectedClusters.has(c.ruleKey)).length;

        return `
        <div class="sstats-cv-bulkbar">
            <div class="sstats-cv-bulkbar-left">
                <button type="button" class="btn btn-secondary btn-sm" onclick="SurgeryStatsPage.toggleSelectAllCvClusters()">${selClustersCnt === pageItems.length && pageItems.length > 0 ? 'Bỏ chọn trang này' : 'Chọn cả trang'}</button>
                <span class="sstats-cv-bulk-hint">Đang chọn <strong>${selClustersCnt}</strong> cụm (<strong>${selCount}</strong> ca)</span>
            </div>
            <div class="sstats-cv-bulkbar-actions">
                <button type="button" id="sstats-cv-outside-selected-btn" class="btn btn-secondary btn-sm" ${selCount === 0 ? 'disabled' : ''} onclick="SurgeryStatsPage.openCvOutsideSelectedClustersModal()">Ngoài danh mục (${selCount} ca)</button>
                <button type="button" id="sstats-cv-approve-selected-btn" class="btn btn-primary btn-sm" ${selCount === 0 ? 'disabled' : ''} onclick="SurgeryStatsPage.confirmApproveSelectedClusters()">Duyệt các nhóm đã chọn (${selCount} ca)</button>
            </div>
        </div>
        <div class="sstats-cv-list">
            ${pageItems.map(c => {
                const ovId = this._cvClusterOverrideDvkt[c.ruleKey];
                const entry = ovId ? (this._cvGetCatalogEntryById(ovId) || c.suggestedEntry) : c.suggestedEntry;
                const rk = String(entry?.procedureClass || '').trim();
                const rkSlug = this._rankSlug(this._normalizeRankBucket(rk));
                const checked = this._cvSelectedClusters.has(c.ruleKey);
                const appLbl = c.app === 'noisoi' ? 'Nội soi' : 'Mổ mở';
                const rkArg = this._safeJsArg(c.ruleKey);
                return `
                <article class="card sstats-cv-cluster-card ${checked ? 'is-selected' : ''}" data-cv-rule-key="${esc(c.ruleKey)}">
                    <div class="sstats-cv-cluster-top">
                        <label class="sstats-cv-check-wrap">
                            <input type="checkbox" ${checked ? 'checked' : ''} onchange="SurgeryStatsPage.toggleCvCluster('${rkArg}', this.checked)">
                            <span class="sstats-cv-count-badge">${c.cases.length} ca</span>
                        </label>
                        <span class="approach-tag approach-${esc(c.app)}">${esc(appLbl)}</span>
                        <span class="sstats-cv-method-title">${esc(c.methodSample)}</span>
                    </div>
                    <div class="sstats-cv-cluster-samples">
                        <span class="sstats-cv-sample-lbl">Chẩn đoán mẫu:</span> ${Array.from(c.sampleDiagnoses).map(d => `<span class="sstats-cv-chip">${esc(d)}</span>`).join(' ') || '<span class="sstats-cv-muted">—</span>'}
                    </div>
                    <div class="sstats-cv-proposal">
                        <span class="sstats-cv-sample-lbl">${ovId ? 'Đã đổi sang:' : 'DVKT đề xuất:'}</span>
                        <span class="sstats-rank-pill is-${esc(rkSlug)}">${esc(rk)}</span>
                        <code class="dvkt-code">${esc(entry?.catalogEntryId || '')}</code>
                        <span class="sstats-cv-proposal-name">${esc(entry?.officialName || '')}</span>
                    </div>
                    <div class="sstats-cv-actions">
                        <button type="button" class="btn btn-secondary btn-sm" onclick="SurgeryStatsPage.openCvDvktPicker('cluster','${rkArg}','${esc(c.app)}')">Đổi mã DVKT</button>
                        <button type="button" class="btn btn-secondary btn-sm" onclick="SurgeryStatsPage.pushCvClusterToSingle('${rkArg}')">Đẩy xem từng ca</button>
                        <button type="button" class="btn btn-secondary btn-sm sstats-cv-cluster-outside-btn" onclick="SurgeryStatsPage.openCvOutsideClusterModal('${rkArg}')">Ngoài danh mục</button>
                        <button type="button" class="btn btn-primary btn-sm sstats-cv-approve-one" onclick="SurgeryStatsPage.approveCvSingleCluster('${rkArg}')">Duyệt nhóm (${c.cases.length} ca)</button>
                    </div>
                </article>`;
            }).join('')}
        </div>
        ${this._renderCvPagination(filtered.length, totalPages)}`;
    },

    _renderCvSingleQueue(data, esc) {
        const subCounts = { all: 0, multi: 0, fistula: 0, hernia: 0, unmatched: 0 };
        data.singleCases.forEach(item => {
            subCounts.all += 1;
            subCounts[item.reasonTag] = (subCounts[item.reasonTag] || 0) + 1;
        });
        const filtered = data.singleCases.filter(item => {
            if (this._cvSingleSub !== 'all' && item.reasonTag !== this._cvSingleSub) return false;
            return this._cvFilterBySearch(`${item.s.method || ''} ${item.s.diagnosis || ''} ${item.s.patientName || ''}`);
        });
        const activeList = filtered.filter(x => !this._cvSkippedSingleIds.has(x.s.id));
        const renderList = activeList.length ? activeList : filtered;
        if (this._cvActiveSingleIdx >= renderList.length) this._cvActiveSingleIdx = 0;

        const chips = [
            { key: 'all', lbl: `Tất cả (${subCounts.all})` },
            { key: 'multi', lbl: `Phối hợp nhiều PP (${subCounts.multi})` },
            { key: 'fistula', lbl: `Rò / Áp xe (${subCounts.fistula})` },
            { key: 'hernia', lbl: `Thoát vị / Thành bụng (${subCounts.hernia})` },
            { key: 'unmatched', lbl: `Chưa khớp rõ (${subCounts.unmatched})` },
        ];
        if (!renderList.length) {
            return `
            <div class="sstats-cv-subchips">${chips.map(ch => `<button type="button" class="sstats-cv-subchip ${this._cvSingleSub === ch.key ? 'active' : ''}" onclick="SurgeryStatsPage.setCvSingleSub('${ch.key}')">${esc(ch.lbl)}</button>`).join('')}</div>
            <div class="card sstats-cv-empty">Không có ca nhạy cảm nào khớp bộ lọc hiện tại.</div>`;
        }
        const totalPages = Math.max(1, Math.ceil(renderList.length / this._cvPageSize));
        if (this._cvPage > totalPages) this._cvPage = totalPages;
        const start = (this._cvPage - 1) * this._cvPageSize;
        const pageItems = renderList.slice(start, start + this._cvPageSize);
        const docMap = new Map((typeof Store !== 'undefined' && Store.getAll ? (Store.getAll('staff') || []) : []).map(st => [String(st.id), st.name]));

        return `
        <div class="sstats-cv-subchips">
            ${chips.map(ch => `<button type="button" class="sstats-cv-subchip ${this._cvSingleSub === ch.key ? 'active' : ''}" onclick="SurgeryStatsPage.setCvSingleSub('${ch.key}')">${esc(ch.lbl)}</button>`).join('')}
        </div>
        <div class="sstats-cv-hotkey-bar">
            <span><strong>Phím tắt:</strong> <code>1–5</code> chọn gợi ý &amp; lưu ngay · <code>O</code> Ngoài danh mục · <code>→</code> Bỏ qua tạm</span>
            ${this._cvSkippedSingleIds.size > 0 ? `<button type="button" class="btn btn-secondary btn-sm" onclick="SurgeryStatsPage.resetCvSkipped()">Hiện lại ${this._cvSkippedSingleIds.size} ca đã bỏ qua</button>` : ''}
        </div>
        <div class="sstats-cv-list">
            ${pageItems.map((item, localIdx) => {
                const absIdx = start + localIdx;
                const isAct = absIdx === this._cvActiveSingleIdx;
                const s = item.s;
                const appLbl = item.app === 'noisoi' ? 'Nội soi' : 'Mổ mở';
                const docName = docMap.get(String(s.mainSurgeon)) || '—';
                const docCol = (typeof this._getSurgeonColumnShortLabel === 'function') ? this._getSurgeonColumnShortLabel(s.mainSurgeon, s.date) : '—';
                const suggBtns = (item.suggestions || []).slice(0, 5).map((sg, k) => {
                    const p = sg.entry;
                    const rk = String(p.procedureClass || '').trim();
                    const rkSlug = this._rankSlug(this._normalizeRankBucket(rk));
                    return `<button type="button" class="sstats-cv-sugg-btn" data-cv-sugg-idx="${k + 1}" onclick="SurgeryStatsPage.assignCvSingleCase(${Number(s.id)}, '${this._safeJsArg(p.catalogEntryId)}', 'single_review')">
                        <span class="sstats-cv-kbadge">${k + 1}</span>
                        <span class="sstats-rank-pill is-${esc(rkSlug)}">${esc(rk)}</span>
                        <code class="dvkt-code">${esc(p.catalogEntryId)}</code>
                        <span class="sstats-cv-sugg-name">${esc(p.officialName || '')}</span>
                    </button>`;
                }).join('');
                return `
                <article class="card sstats-cv-single-card ${isAct ? 'is-active-review' : ''}" data-cv-case-id="${Number(s.id)}" onclick="SurgeryStatsPage.setCvActiveSingleIdx(${absIdx})">
                    <div class="sstats-cv-single-head">
                        <div class="sstats-cv-single-meta">
                            <span class="sstats-cv-date">${esc(s.date || '—')}</span>
                            <span class="approach-tag approach-${esc(item.app)}">${esc(appLbl)}</span>
                            <span class="sstats-cv-doc">${esc(docName)} <span class="sstats-cv-muted">(${esc(docCol)})</span></span>
                        </div>
                        <span class="sstats-cv-reason-badge is-${esc(item.reasonTag)}">${esc(item.reasonLabel)}</span>
                    </div>
                    <div class="sstats-cv-clinical">
                        <div><span class="sstats-cv-sample-lbl">Chẩn đoán:</span> <strong>${esc(s.diagnosis || '—')}</strong></div>
                        <div><span class="sstats-cv-sample-lbl">Phương pháp:</span> ${esc(s.method || '—')}</div>
                    </div>
                    <div class="sstats-cv-sugg-grid">${suggBtns || `<span class="sstats-cv-muted">Không có gợi ý tự động — vui lòng bấm Tìm trong ${this._cvCatalogCount()} DVKT hoặc Ngoài danh mục.</span>`}</div>
                    <div class="sstats-cv-actions">
                        <button type="button" class="btn btn-secondary btn-sm" onclick="event.stopPropagation();SurgeryStatsPage.openCvDvktPicker('case','${Number(s.id)}','${esc(item.app)}')">Tìm trong ${this._cvCatalogCount()} DVKT</button>
                        <button type="button" class="btn btn-secondary btn-sm sstats-cv-outside-btn" onclick="event.stopPropagation();SurgeryStatsPage.openCvOutsideModal(${Number(s.id)})">Ngoài danh mục (O)</button>
                        <button type="button" class="btn btn-secondary btn-sm" onclick="event.stopPropagation();SurgeryStatsPage.skipCvSingleCase(${Number(s.id)})">Bỏ qua tạm (→)</button>
                    </div>
                </article>`;
            }).join('')}
        </div>
        ${this._renderCvPagination(renderList.length, totalPages)}`;
    },

    _renderCvVerifiedQueue(data, esc) {
        const subToggle = `
        <div class="sstats-cv-subchips">
            <button type="button" class="sstats-cv-subchip ${this._cvVerifiedSub === 'batches' ? 'active' : ''}" onclick="SurgeryStatsPage.setCvVerifiedSub('batches')">Theo lô duyệt (${data.batches.length})</button>
            <button type="button" class="sstats-cv-subchip ${this._cvVerifiedSub === 'cases' ? 'active' : ''}" onclick="SurgeryStatsPage.setCvVerifiedSub('cases')">Theo từng ca (${data.verifiedCases.length})</button>
        </div>`;

        if (this._cvVerifiedSub === 'batches') {
            const batches = data.batches.filter(b => this._cvFilterBySearch(`${b.batchId} ${b.targetLabel} ${b.verifiedBy}`));
            if (!batches.length) return `${subToggle}<div class="card sstats-cv-empty">Chưa có lô xác minh nào trong bộ lọc này.</div>`;
            return `${subToggle}
            <div class="sstats-cv-list">
                ${batches.map(b => `
                <article class="card sstats-cv-batch-hist">
                    <div class="sstats-cv-batch-hist-info">
                        <div><code class="dvkt-code">${esc(b.batchId)}</code> · <strong>${b.cases.length} ca</strong> · <span>${esc(b.targetLabel)}</span></div>
                        <div class="sstats-cv-muted">${esc(b.verifiedBy)}${b.verifiedAt ? ' · ' + esc(b.verifiedAt.replace('T', ' ').slice(0, 16)) : ''}</div>
                    </div>
                    ${b.isLegacy
                        ? '<span class="sstats-cv-muted">Gán từ lịch sử trước FEAT-401</span>'
                        : `<button type="button" class="btn btn-secondary btn-sm sstats-cv-undo-btn" onclick="SurgeryStatsPage.undoCvBatch('${this._safeJsArg(b.batchId)}', ${b.cases.length})">Hoàn tác cả lô</button>`}
                </article>`).join('')}
            </div>`;
        }

        const filtered = data.verifiedCases.filter(s => {
            const isOut = String(s.dvktEntryId || '').toUpperCase() === 'OUTSIDE_CATALOG';
            if (this._cvVerifiedFilter === 'dvkt' && isOut) return false;
            if (this._cvVerifiedFilter === 'outside' && !isOut) return false;
            return this._cvFilterBySearch(`${s.method || ''} ${s.diagnosis || ''} ${s.dvktEntryId || ''} ${s.dvktOutsideReason || ''}`);
        });
        const filterChips = `
        <div class="sstats-cv-subchips">
            <button type="button" class="sstats-cv-subchip ${this._cvVerifiedFilter === 'all' ? 'active' : ''}" onclick="SurgeryStatsPage.setCvVerifiedFilter('all')">Tất cả</button>
            <button type="button" class="sstats-cv-subchip ${this._cvVerifiedFilter === 'dvkt' ? 'active' : ''}" onclick="SurgeryStatsPage.setCvVerifiedFilter('dvkt')">Đã gán DVKT</button>
            <button type="button" class="sstats-cv-subchip ${this._cvVerifiedFilter === 'outside' ? 'active' : ''}" onclick="SurgeryStatsPage.setCvVerifiedFilter('outside')">Ngoài danh mục</button>
        </div>`;
        if (!filtered.length) return `${subToggle}${filterChips}<div class="card sstats-cv-empty">Không có ca đã xác minh nào khớp bộ lọc.</div>`;
        const totalPages = Math.max(1, Math.ceil(filtered.length / this._cvPageSize));
        if (this._cvPage > totalPages) this._cvPage = totalPages;
        const start = (this._cvPage - 1) * this._cvPageSize;
        const pageItems = filtered.slice(start, start + this._cvPageSize);
        return `${subToggle}${filterChips}
        <div class="sstats-cv-list">
            ${pageItems.map(s => {
                const isOut = String(s.dvktEntryId || '').toUpperCase() === 'OUTSIDE_CATALOG';
                const hasUndo = Boolean(s.columnVerification && s.columnVerification.previousSnapshot);
                const app = (typeof SurgeryMetrics !== 'undefined') ? SurgeryMetrics.resolveApproach(s) : (s.approachType || 'mo');
                const rk = isOut ? 'Ngoài danh mục' : (s.procedureClass || '—');
                const rkSlug = this._rankSlug(this._normalizeRankBucket(rk));
                return `
                <article class="card sstats-cv-batch-hist">
                    <div class="sstats-cv-batch-hist-info">
                        <div>
                            <span class="sstats-cv-date">${esc(s.date || '—')}</span>
                            <span class="sstats-rank-pill is-${esc(rkSlug)}">${esc(rk)}</span>
                            <code class="dvkt-code">${esc(s.dvktEntryId || '')}</code>
                        </div>
                        <div class="sstats-cv-method-inline">${esc(s.method || '—')}${isOut && s.dvktOutsideReason ? ` · <em>${esc(s.dvktOutsideReason)}</em>` : ''}</div>
                    </div>
                    <div class="sstats-cv-actions">
                        <button type="button" class="btn btn-secondary btn-sm" onclick="SurgeryStatsPage.openCvDvktPicker('case','${Number(s.id)}','${esc(app)}')">Đổi mã</button>
                        ${hasUndo ? `<button type="button" class="btn btn-secondary btn-sm sstats-cv-undo-btn" onclick="SurgeryStatsPage.undoCvCase(${Number(s.id)})">Hoàn tác</button>` : ''}
                    </div>
                </article>`;
            }).join('')}
        </div>
        ${this._renderCvPagination(filtered.length, totalPages)}`;
    },

    _renderCvPagination(total, totalPages) {
        if (totalPages <= 1) return '';
        return `
        <div class="sstats-cv-pager">
            <button type="button" class="btn btn-secondary btn-sm" ${this._cvPage <= 1 ? 'disabled' : ''} onclick="SurgeryStatsPage.setCvPage(${this._cvPage - 1})">← Trước</button>
            <span>Trang <strong>${this._cvPage}</strong> / ${totalPages} (${total} mục)</span>
            <button type="button" class="btn btn-secondary btn-sm" ${this._cvPage >= totalPages ? 'disabled' : ''} onclick="SurgeryStatsPage.setCvPage(${this._cvPage + 1})">Sau →</button>
        </div>`;
    },

    setCvQueue(q) {
        this._cvQueue = ['batch', 'single', 'verified'].includes(q) ? q : 'batch';
        this._cvPage = 1;
        this._cvActiveSingleIdx = 0;
        if (typeof App !== 'undefined' && App.renderCurrentPage) App.renderCurrentPage();
    },
    setCvFilter(field, val) {
        if (field === 'year') this._cvYear = val || 'all';
        if (field === 'approach') this._cvApproach = val || 'all';
        this._cvPage = 1;
        this._cvCache = null;
        if (typeof App !== 'undefined' && App.renderCurrentPage) App.renderCurrentPage();
    },
    setCvSearch(val) {
        this._cvSearch = String(val || '');
        this._cvPage = 1;
        if (typeof App !== 'undefined' && App.renderCurrentPage) App.renderCurrentPage();
    },
    setCvSingleSub(sub) { this._cvSingleSub = sub || 'all'; this._cvPage = 1; this._cvActiveSingleIdx = 0; App.renderCurrentPage(); },
    setCvVerifiedSub(sub) { this._cvVerifiedSub = sub || 'batches'; this._cvPage = 1; App.renderCurrentPage(); },
    setCvVerifiedFilter(f) { this._cvVerifiedFilter = f || 'all'; this._cvPage = 1; App.renderCurrentPage(); },
    setCvPage(p) { this._cvPage = Math.max(1, Number(p) || 1); App.renderCurrentPage(); },
    setCvActiveSingleIdx(idx) {
        this._cvActiveSingleIdx = Math.max(0, Number(idx) || 0);
        document.querySelectorAll('.sstats-cv-single-card').forEach(el => {
            el.classList.toggle('is-active-review', false);
        });
        const cards = Array.from(document.querySelectorAll('.sstats-cv-single-card'));
        const localIdx = this._cvActiveSingleIdx - (this._cvPage - 1) * this._cvPageSize;
        if (cards[localIdx]) cards[localIdx].classList.add('is-active-review');
    },
    toggleCvCluster(ruleKey, checked) {
        if (checked) this._cvSelectedClusters.add(ruleKey);
        else this._cvSelectedClusters.delete(ruleKey);
        App.renderCurrentPage();
    },
    toggleSelectAllCvClusters() {
        const data = this._getColumnVerifyData();
        const filtered = data.clusters.filter(c => {
            const target = this._cvClusterOverrideDvkt[c.ruleKey]
                ? this._cvGetCatalogEntryById(this._cvClusterOverrideDvkt[c.ruleKey])
                : c.suggestedEntry;
            return this._cvFilterBySearch(`${c.methodSample} ${Array.from(c.sampleDiagnoses).join(' ')} ${target?.officialName || ''} ${target?.catalogEntryId || ''}`);
        });
        const start = (this._cvPage - 1) * this._cvPageSize;
        const pageItems = filtered.slice(start, start + this._cvPageSize);
        const allSelected = pageItems.length > 0 && pageItems.every(c => this._cvSelectedClusters.has(c.ruleKey));
        pageItems.forEach(c => {
            if (allSelected) this._cvSelectedClusters.delete(c.ruleKey);
            else this._cvSelectedClusters.add(c.ruleKey);
        });
        App.renderCurrentPage();
    },
    pushCvClusterToSingle(ruleKey) {
        this._cvPushedToSingleKeys.add(ruleKey);
        this._cvSelectedClusters.delete(ruleKey);
        this._cvCache = null;
        if (typeof Toast !== 'undefined') Toast.success('Đã đẩy cụm sang Hàng đợi 2 để xem từng ca.');
        App.renderCurrentPage();
    },
    skipCvSingleCase(caseId) {
        this._cvSkippedSingleIds.add(Number(caseId));
        if (typeof App !== 'undefined' && App.renderCurrentPage) App.renderCurrentPage();
    },
    resetCvSkipped() {
        this._cvSkippedSingleIds.clear();
        App.renderCurrentPage();
    },

    async _postCvApi(url, payload) {
        if (this._cvBusy) return null;
        this._cvBusy = true;
        try {
            const token = (typeof Auth !== 'undefined' && Auth.getToken) ? Auth.getToken() : '';
            const headers = { 'Content-Type': 'application/json' };
            if (token) headers['Authorization'] = `Bearer ${token}`;
            const resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
            const json = await resp.json().catch(() => ({}));
            if (!resp.ok) {
                throw new Error(json.error || `HTTP ${resp.status}`);
            }
            const sResp = await fetch('/api/data/surgeries?meta=1', { headers });
            if (sResp.ok) {
                const fresh = await sResp.json().catch(() => null);
                if (fresh && Array.isArray(fresh.items) && typeof Store !== 'undefined' && Store._data) {
                    Store._data.surgeries = fresh.items;
                    if (Store._serverSyncedData) {
                        Store._serverSyncedData.surgeries = Store._clone(fresh.items);
                    }
                    if (Store._serverRevisions && fresh.revision != null) Store._serverRevisions.surgeries = fresh.revision;
                    if (Store._revisions && fresh.revision != null) Store._revisions.surgeries = fresh.revision;
                    if (typeof Store._invalidateEtagKeepDeltaMeta === 'function') Store._invalidateEtagKeepDeltaMeta();
                    if (typeof Store._scheduleLocalPersist === 'function') Store._scheduleLocalPersist();
                }
            }
            this._cvCache = null;
            return json;
        } catch (err) {
            if (typeof Toast !== 'undefined') Toast.error('Lỗi xác minh cột: ' + err.message);
            return null;
        } finally {
            this._cvBusy = false;
        }
    },

    async approveCvSingleCluster(ruleKey) {
        const data = this._getColumnVerifyData();
        const cl = data.clusters.find(c => c.ruleKey === ruleKey);
        if (!cl) return;
        const ovId = this._cvClusterOverrideDvkt[ruleKey];
        const entry = ovId ? (this._cvGetCatalogEntryById(ovId) || cl.suggestedEntry) : cl.suggestedEntry;
        if (!entry || !entry.catalogEntryId) return;
        const updates = cl.cases.map(s => ({
            id: s.id,
            dvktEntryId: entry.catalogEntryId,
            source: 'batch_cluster',
            ruleKey: cl.ruleKey,
        }));
        const res = await this._postCvApi('/api/surgeries/column-verify/batch', { updates, createBackup: updates.length >= 20 });
        if (res && res.ok) {
            this._cvSelectedClusters.delete(ruleKey);
            if (typeof Toast !== 'undefined') Toast.success(`Đã duyệt ${res.updatedCount} ca (${entry.catalogEntryId}).`);
            App.renderCurrentPage();
        }
    },

    confirmApproveSelectedClusters() {
        const data = this._getColumnVerifyData();
        const selected = data.clusters.filter(c => this._cvSelectedClusters.has(c.ruleKey));
        if (!selected.length) return;
        const totalCases = selected.reduce((acc, c) => acc + c.cases.length, 0);
        Modal.open('Xác nhận duyệt hàng loạt', `
            <div class="sstats-cv-modal-body">
                <p>Bạn sắp duyệt <strong>${selected.length} cụm</strong> (tổng <strong>${totalCases} ca</strong>). Hệ thống sẽ tự động sao lưu trước khi ghi và lưu dấu vết để Hoàn tác cả lô nếu cần.</p>
                <div class="sstats-cv-modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Hủy</button>
                    <button type="button" id="sstats-cv-confirm-bulk-btn" class="btn btn-primary" onclick="SurgeryStatsPage.executeApproveSelectedClusters()">Xác nhận duyệt (${totalCases} ca)</button>
                </div>
            </div>
        `);
    },

    async executeApproveSelectedClusters() {
        Modal.close();
        const data = this._getColumnVerifyData();
        const selected = data.clusters.filter(c => this._cvSelectedClusters.has(c.ruleKey));
        if (!selected.length) return;
        const updates = [];
        selected.forEach(cl => {
            const ovId = this._cvClusterOverrideDvkt[cl.ruleKey];
            const entry = ovId ? (this._cvGetCatalogEntryById(ovId) || cl.suggestedEntry) : cl.suggestedEntry;
            if (!entry || !entry.catalogEntryId) return;
            cl.cases.forEach(s => {
                updates.push({ id: s.id, dvktEntryId: entry.catalogEntryId, source: 'batch_cluster', ruleKey: cl.ruleKey });
            });
        });
        const res = await this._postCvApi('/api/surgeries/column-verify/batch', { updates, createBackup: true });
        if (res && res.ok) {
            this._cvSelectedClusters.clear();
            if (typeof Toast !== 'undefined') Toast.success(`Đã duyệt lô ${res.batchId}: ${res.updatedCount} ca.`);
            App.renderCurrentPage();
        }
    },

    async assignCvSingleCase(caseId, dvktEntryId, source = 'single_review') {
        const res = await this._postCvApi('/api/surgeries/column-verify/batch', {
            updates: [{ id: Number(caseId), dvktEntryId, source }],
        });
        if (res && res.ok) {
            this._cvSkippedSingleIds.delete(Number(caseId));
            if (typeof Toast !== 'undefined') Toast.success(`Đã lưu xác minh (${dvktEntryId}).`);
            App.renderCurrentPage();
        }
    },

    _openCvOutsideModalBase({ title, contextHtml = '', saveLabel = 'Lưu Ngoài danh mục' }) {
        const quickReasons = [
            `Thủ thuật ngoài danh mục ${this._cvCatalogCount()} DVKT BVBD`,
            'Ca mổ phối hợp đa chuyên khoa chưa có mã gộp',
            'Kỹ thuật mới chưa cập nhật vào danh mục',
        ];
        Modal.open(title, `
            <div class="sstats-cv-modal-body">
                ${contextHtml}
                <p>Nhập lý do kỹ thuật ngắn gọn (tối thiểu 5 ký tự, <strong>không ghi tên bệnh nhân</strong>):</p>
                <div class="sstats-cv-reason-chips">
                    ${quickReasons.map(r => `<button type="button" class="sstats-cv-subchip" onclick="document.getElementById('sstats-cv-outside-reason').value='${this._safeJsArg(r)}'">${r}</button>`).join('')}
                </div>
                <textarea id="sstats-cv-outside-reason" class="form-input sstats-cv-textarea" rows="3" placeholder="Lý do kỹ thuật..."></textarea>
                <div class="sstats-cv-modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Hủy</button>
                    <button type="button" id="sstats-cv-outside-save-btn" class="btn btn-primary" onclick="SurgeryStatsPage.submitCvOutsideModal()">${saveLabel}</button>
                </div>
            </div>
        `);
    },

    openCvOutsideModal(caseId) {
        this._cvOutsideCtx = { mode: 'case', caseId: Number(caseId) };
        this._openCvOutsideModalBase({
            title: 'Gắn nhãn Ngoài danh mục BVBD',
            contextHtml: '',
            saveLabel: 'Lưu Ngoài danh mục',
        });
    },

    openCvOutsideClusterModal(ruleKey) {
        const data = this._getColumnVerifyData();
        const cl = data.clusters.find(c => c.ruleKey === ruleKey);
        if (!cl) return;
        const esc = (v) => (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(v) : String(v == null ? '' : v);
        const appLbl = cl.app === 'noisoi' ? 'Nội soi' : 'Mổ mở';
        this._cvOutsideCtx = { mode: 'cluster', ruleKey };
        this._openCvOutsideModalBase({
            title: 'Gắn nhãn Ngoài danh mục cho cụm',
            contextHtml: `<div class="sstats-cv-modal-context">
                <div><strong>${esc(cl.methodSample)}</strong></div>
                <div>${esc(appLbl)} · <strong>${cl.cases.length} ca</strong> — lưu dấu vết để có thể Hoàn tác cả lô tại Hàng đợi 3.</div>
            </div>`,
            saveLabel: `Lưu Ngoài danh mục (${cl.cases.length} ca)`,
        });
    },

    openCvOutsideSelectedClustersModal() {
        const data = this._getColumnVerifyData();
        const selected = data.clusters.filter(c => this._cvSelectedClusters.has(c.ruleKey));
        if (!selected.length) return;
        const totalCases = selected.reduce((acc, c) => acc + c.cases.length, 0);
        this._cvOutsideCtx = { mode: 'selected' };
        this._openCvOutsideModalBase({
            title: 'Gắn nhãn Ngoài danh mục hàng loạt',
            contextHtml: `<div class="sstats-cv-modal-context">
                <div>Bạn sắp gắn nhãn <strong>Ngoài danh mục</strong> cho <strong>${selected.length} cụm</strong> (tổng <strong>${totalCases} ca</strong>).</div>
                <div>Hệ thống tự động sao lưu trước khi ghi và lưu dấu vết để Hoàn tác cả lô tại Hàng đợi 3.</div>
            </div>`,
            saveLabel: `Lưu Ngoài danh mục (${totalCases} ca)`,
        });
    },

    async submitCvOutsideModal() {
        const reason = String(document.getElementById('sstats-cv-outside-reason')?.value || '').trim();
        if (reason.length < 5) {
            if (typeof Toast !== 'undefined') Toast.error('Vui lòng nhập lý do kỹ thuật từ 5 ký tự trở lên.');
            return;
        }
        const ctx = this._cvOutsideCtx || {};
        this._cvOutsideCtx = null;
        Modal.close();

        if (ctx.mode === 'cluster') {
            const data = this._getColumnVerifyData();
            const cl = data.clusters.find(c => c.ruleKey === ctx.ruleKey);
            if (!cl) return;
            const updates = cl.cases.map(s => ({
                id: s.id,
                dvktEntryId: 'OUTSIDE_CATALOG',
                dvktOutsideReason: reason,
                source: 'outside_catalog',
                ruleKey: cl.ruleKey,
            }));
            const res = await this._postCvApi('/api/surgeries/column-verify/batch', { updates, createBackup: updates.length >= 20 });
            if (res && res.ok) {
                this._cvSelectedClusters.delete(ctx.ruleKey);
                if (typeof Toast !== 'undefined') Toast.success(`Đã gắn nhãn Ngoài danh mục cho ${res.updatedCount} ca.`);
                App.renderCurrentPage();
            }
            return;
        }

        if (ctx.mode === 'selected') {
            const data = this._getColumnVerifyData();
            const selected = data.clusters.filter(c => this._cvSelectedClusters.has(c.ruleKey));
            if (!selected.length) return;
            const updates = [];
            selected.forEach(cl => {
                cl.cases.forEach(s => {
                    updates.push({
                        id: s.id,
                        dvktEntryId: 'OUTSIDE_CATALOG',
                        dvktOutsideReason: reason,
                        source: 'outside_catalog',
                        ruleKey: cl.ruleKey,
                    });
                });
            });
            const res = await this._postCvApi('/api/surgeries/column-verify/batch', { updates, createBackup: true });
            if (res && res.ok) {
                this._cvSelectedClusters.clear();
                if (typeof Toast !== 'undefined') Toast.success(`Đã gắn nhãn Ngoài danh mục lô ${res.batchId}: ${res.updatedCount} ca.`);
                App.renderCurrentPage();
            }
            return;
        }

        const caseId = Number(ctx.caseId);
        if (!caseId) return;
        const res = await this._postCvApi('/api/surgeries/column-verify/batch', {
            updates: [{ id: caseId, dvktEntryId: 'OUTSIDE_CATALOG', dvktOutsideReason: reason, source: 'outside_catalog' }],
        });
        if (res && res.ok) {
            this._cvSkippedSingleIds.delete(caseId);
            if (typeof Toast !== 'undefined') Toast.success('Đã gắn nhãn Ngoài danh mục (đã xác minh).');
            App.renderCurrentPage();
        }
    },

    async submitCvOutsideCase(caseId) {
        this._cvOutsideCtx = { mode: 'case', caseId: Number(caseId) };
        await this.submitCvOutsideModal();
    },

    openCvDvktPicker(mode, targetKey, approach) {
        const esc = (v) => (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(v) : String(v == null ? '' : v);
        this._cvPickerCtx = { mode, targetKey, approach };
        Modal.open('Chọn mã DVKT BVBD', `
            <div class="sstats-cv-modal-body">
                <input type="search" id="sstats-cv-picker-search" class="form-input" placeholder="Gõ không dấu để tìm trong danh mục DVKT..." oninput="SurgeryStatsPage.filterCvDvktPicker(this.value)">
                <div id="sstats-cv-picker-list" class="sstats-cv-picker-list"></div>
                <div class="sstats-cv-modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Đóng</button>
                </div>
            </div>
        `);
        this.filterCvDvktPicker('');
    },

    filterCvDvktPicker(query) {
        const box = document.getElementById('sstats-cv-picker-list');
        if (!box) return;
        const esc = (v) => (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(v) : String(v == null ? '' : v);
        const sp = (typeof SurgeryPage !== 'undefined') ? SurgeryPage : null;
        const procs = (sp && Array.isArray(sp._procedureCatalogCache?.procedures)) ? sp._procedureCatalogCache.procedures : [];
        const q = this._cvNorm(query);
        const ctx = this._cvPickerCtx || {};
        const matches = procs.filter(p => {
            if (!p || !p.catalogEntryId || !p.procedureClass || p.procedureClass === 'unclassified') return false;
            if (p.approachGroup === 'robot') return false;
            if (ctx.approach && p.approachGroup !== ctx.approach) return false;
            if (!q) return true;
            return this._cvNorm(`${p.catalogEntryId} ${p.officialName} ${(p.dvktCodes || []).join(' ')}`).includes(q);
        }).slice(0, 40);
        box.innerHTML = matches.map(p => {
            const rk = String(p.procedureClass || '');
            const rkSlug = this._rankSlug(this._normalizeRankBucket(rk));
            return `<button type="button" class="sstats-cv-picker-item" onclick="SurgeryStatsPage.selectCvDvktPicker('${this._safeJsArg(p.catalogEntryId)}')">
                <span class="sstats-rank-pill is-${esc(rkSlug)}">${esc(rk)}</span>
                <code class="dvkt-code">${esc(p.catalogEntryId)}</code>
                <span class="sstats-cv-picker-name">${esc(p.officialName || '')}</span>
            </button>`;
        }).join('') || '<p class="sstats-cv-muted">Không tìm thấy mã DVKT phù hợp.</p>';
    },

    async selectCvDvktPicker(eid) {
        const ctx = this._cvPickerCtx || {};
        Modal.close();
        if (ctx.mode === 'cluster') {
            this._cvClusterOverrideDvkt[ctx.targetKey] = eid;
            App.renderCurrentPage();
        } else if (ctx.mode === 'case') {
            await this.assignCvSingleCase(Number(ctx.targetKey), eid, 'manual_edit');
        }
    },

    async undoCvBatch(batchId, count) {
        const res = await this._postCvApi('/api/surgeries/column-verify/undo', { batchId });
        if (res && res.ok) {
            if (typeof Toast !== 'undefined') Toast.success(`Đã hoàn tác lô ${batchId} (${res.restoredCount} ca).`);
            App.renderCurrentPage();
        }
    },

    async undoCvCase(caseId) {
        const res = await this._postCvApi('/api/surgeries/column-verify/undo', { surgeryIds: [Number(caseId)] });
        if (res && res.ok) {
            if (typeof Toast !== 'undefined') Toast.success('Đã hoàn tác xác minh ca mổ.');
            App.renderCurrentPage();
        }
    },

    _unbindCvKeyHandler() {
        if (this._cvKeyHandler) {
            document.removeEventListener('keydown', this._cvKeyHandler);
            this._cvKeyHandler = null;
        }
    },

    _afterRenderTab_column_verify() {
        this._unbindCvKeyHandler();
        if (this._cvQueue !== 'single' || !this.COLUMN_VERIFY_ENABLED) return;
        this._cvKeyHandler = (e) => {
            if (typeof App === 'undefined' || App.currentPage !== 'surgery-stats' || this.activeTab !== 'column_verify' || this._cvQueue !== 'single') return;
            const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
            if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
            if (document.body.classList.contains('modal-open')) return;

            const activeCard = document.querySelector('.sstats-cv-single-card.is-active-review');
            if (!activeCard) return;
            const caseId = Number(activeCard.getAttribute('data-cv-case-id'));
            if (!caseId) return;

            if (['1', '2', '3', '4', '5'].includes(e.key)) {
                const btn = activeCard.querySelector(`[data-cv-sugg-idx="${e.key}"]`);
                if (btn) { e.preventDefault(); btn.click(); }
            } else if (e.key === 'o' || e.key === 'O') {
                e.preventDefault();
                this.openCvOutsideModal(caseId);
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                this.skipCvSingleCase(caseId);
            }
        };
        document.addEventListener('keydown', this._cvKeyHandler);
    },
});
