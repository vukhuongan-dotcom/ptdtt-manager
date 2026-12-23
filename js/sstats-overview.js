// ===== SURGERY STATS — TAB 1: TỔNG QUAN KHOA (OVERVIEW MODULE) =====
// Complete dashboard for FEAT-377 (Wave 2): 6 KPI cards + 12-period Chart.js trend + 6 clinical axes + Top surgeons.
(function() {
    if (typeof SurgeryStatsPage === 'undefined') return;

    const OV_AXIS_ORDER = [
        { key: 'colon', label: 'Đại tràng', color: '#1878B4' },
        { key: 'rectal', label: 'Trực tràng', color: '#333C83' },
        { key: 'proctology', label: 'Hậu môn – Sàn chậu', color: '#41822E' },
        { key: 'stoma', label: 'Stoma', color: '#EC3E6D' },
        { key: 'hernia_wall', label: 'Thành bụng – Thoát vị', color: '#D97706' },
        { key: 'upper_gi_combined', label: 'Tiêu hóa trên / Phối hợp', color: '#5867C0' }
    ];

    const OV_TREND_SERIES = [
        { key: 'chuongtrinh', label: 'Chương trình', cssVar: '--stype-chuongtrinh', lightFallback: '#1878B4', darkFallback: '#1878B4' },
        { key: 'yeucau', label: 'Yêu cầu', cssVar: '--stype-yeucau', lightFallback: '#FFC107', darkFallback: '#FFC107' },
        { key: 'bankhan', label: 'Bán khẩn', cssVar: '--stype-bankhan', lightFallback: '#AC011A', darkFallback: '#CB242D' },
        { key: 'robot', label: 'Robot', cssVar: '--stype-robot', lightFallback: '#333C83', darkFallback: '#B2C1FD' }
    ];

    Object.assign(SurgeryStatsPage, {
        _ovDrillCache: null,
        _ovTrendBuckets: [],
        _ovChartSeq: 0,
        _ovThemeObserver: null,

        _ovGetTrendSeriesColor(ser, isDark) {
            const fromCss = (typeof Utils !== 'undefined' && typeof Utils.cssVar === 'function' && ser && ser.cssVar)
                ? Utils.cssVar(ser.cssVar)
                : '';
            if (fromCss) return fromCss;
            return isDark ? ser.darkFallback : ser.lightFallback;
        },

        _ovEsc(v) {
            return (typeof Utils !== 'undefined' && Utils.escapeHtml)
                ? Utils.escapeHtml(v)
                : String(v == null ? '' : v)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#39;');
        },

        _ovFmtInt(n) {
            const val = Math.max(0, Math.round(Number(n) || 0));
            return String(val).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        },

        _ovNormalizeDegree(title) {
            const raw = String(title || '').trim();
            if (!raw) return '';
            return raw
                .replace(/\bBSCK\s*2\b/gi, 'BSCKII')
                .replace(/\bBSCK\s*1\b/gi, 'BSCKI')
                .replace(/\bCK\s*2\b/gi, 'CKII')
                .replace(/\bCK\s*1\b/gi, 'CKI')
                .replace(/\s+/g, ' ')
                .trim();
        },

        _ovResolveType(s) {
            if (typeof SurgeryMetrics !== 'undefined') {
                if (typeof SurgeryMetrics.resolveSurgeryType === 'function') return SurgeryMetrics.resolveSurgeryType(s);
                if (typeof SurgeryMetrics.getType === 'function') return SurgeryMetrics.getType(s);
            }
            const t = String(s && s.surgeryType || '').trim();
            if (t === 'yeucau' || t === 'chuongtrinh' || t === 'bankhan' || t === 'robot') return t;
            if (!t && String(s && s.approachType || '').trim() === 'robot') return 'robot';
            return 'unknown';
        },

        _ovResolveApproach(s) {
            if (typeof SurgeryMetrics !== 'undefined') {
                if (typeof SurgeryMetrics.resolveApproach === 'function') return SurgeryMetrics.resolveApproach(s);
                if (typeof SurgeryMetrics.getApproach === 'function') return SurgeryMetrics.getApproach(s);
            }
            const a = String(s && s.approachType || '').trim();
            if (a === 'mo' || a === 'noisoi' || a === 'robot' || a === 'nsth') return a;
            if (!a && String(s && s.surgeryType || '').trim() === 'robot') return 'robot';
            return 'unknown';
        },

        _ovComputeDurationStats(cases) {
            const list = Array.isArray(cases) ? cases : [];
            const validCases = [];
            const vals = [];
            for (const s of list) {
                const d = s ? parseInt(s.duration, 10) : NaN;
                if (Number.isFinite(d) && d > 0) {
                    validCases.push(s);
                    vals.push(d);
                }
            }
            if (vals.length === 0) {
                return { median: null, p25: null, p75: null, validCount: 0, totalCount: list.length, validCases };
            }
            vals.sort((a, b) => a - b);
            const n = vals.length;
            const q = (p) => vals[Math.min(n - 1, Math.max(0, Math.floor(p * (n - 1))))];
            return {
                median: q(0.5),
                p25: q(0.25),
                p75: q(0.75),
                validCount: n,
                totalCount: list.length,
                validCases
            };
        },

        _ovCalcDelta(curVal, prevVal, opts = {}) {
            const { unit = '%', isAllPeriod = false, semantic = 'positive-up', prevBaseCount = null, curBaseCount = null, prevHint = '' } = opts;
            if (isAllPeriod) {
                return { cls: 'is-all', text: 'Toàn kỳ', title: 'Đang xem toàn bộ lịch sử' };
            }
            if (unit === 'pp') {
                if (prevBaseCount === 0) {
                    if (curBaseCount === 0) {
                        return { cls: 'is-flat', text: '0.0 đpt', title: 'Kỳ này và kỳ trước đều chưa có ca mổ' };
                    }
                    return { cls: semantic === 'neutral' ? 'is-neutral-trend' : 'is-up', text: 'Mới', title: 'Kỳ trước: 0 ca' };
                }
                const diff = Number(((Number(curVal) || 0) - (Number(prevVal) || 0)).toFixed(1));
                if (!Number.isFinite(diff) || Math.abs(diff) < 0.05) {
                    return { cls: 'is-flat', text: '0.0 đpt', title: prevHint || `Kỳ trước: ${Number(prevVal || 0).toFixed(1)}%` };
                }
                const arrow = diff > 0 ? '↑' : '↓';
                const cls = semantic === 'neutral' ? 'is-neutral-trend' : (diff > 0 ? 'is-up' : 'is-down');
                return { cls, text: `${arrow} ${Math.abs(diff).toFixed(1)} đpt`, title: prevHint || `Kỳ trước: ${Number(prevVal || 0).toFixed(1)}%` };
            }

            if (curVal === null || curVal === undefined || !Number.isFinite(Number(curVal))) {
                return { cls: 'is-flat', text: '—', title: 'Chưa đủ dữ liệu hợp lệ' };
            }
            const cur = Number(curVal);
            if (prevVal === null || prevVal === undefined || !Number.isFinite(Number(prevVal))) {
                return { cls: 'is-flat', text: 'Chưa có kỳ trước', title: prevHint || 'Kỳ trước chưa có dữ liệu hợp lệ' };
            }
            const prev = Number(prevVal);
            if (prev === 0) {
                if (cur === 0) {
                    return { cls: 'is-flat', text: '0.0%', title: prevHint || 'Kỳ trước: 0' };
                }
                return { cls: semantic === 'neutral' ? 'is-neutral-trend' : 'is-up', text: '↑ Mới', title: prevHint || 'Kỳ trước: 0' };
            }
            const pct = ((cur - prev) / prev) * 100;
            if (!Number.isFinite(pct) || Math.abs(pct) < 0.05) {
                return { cls: 'is-flat', text: '0.0%', title: prevHint || `Kỳ trước: ${prev}` };
            }
            const arrow = pct > 0 ? '↑' : '↓';
            const cls = semantic === 'neutral' ? 'is-neutral-trend' : (pct > 0 ? 'is-up' : 'is-down');
            return { cls, text: `${arrow} ${Math.abs(pct).toFixed(1)}%`, title: prevHint || `Kỳ trước: ${prev}` };
        },

        _ovBuildTrendMeta(periodCases, periodLabel) {
            const list = Array.isArray(periodCases) ? periodCases : [];
            const pLabel = String(periodLabel || this.getPeriodLabel() || '').trim();
            const range = this.getDateRange();
            const now = new Date();
            const toNoon = (dt, fallback) => {
                const d = (dt && !isNaN(dt.getTime())) ? dt : fallback;
                return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
            };
            const parseIsoNoon = (iso) => {
                const m = String(iso || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
                if (!m) return null;
                return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
            };
            const makeBucket = (key, label, fullLabel, startStr, endStr) => ({
                key,
                label,
                fullLabel,
                startStr,
                endStr,
                chuongtrinh: [],
                yeucau: [],
                bankhan: [],
                robot: [],
                other: [],
                all: []
            });
            const fmtDM = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
            const wdShort = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
            const wdFull = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

            const buildDailyBuckets = (startNoon, endNoon, includeWeekday) => {
                const out = [];
                const cur = new Date(startNoon);
                while (cur <= endNoon) {
                    const ds = this.formatDateStr(cur);
                    const dm = `${cur.getDate()}/${cur.getMonth() + 1}`;
                    const label = includeWeekday ? `${wdShort[cur.getDay()]} ${dm}` : dm;
                    const fullLabel = includeWeekday
                        ? `${wdFull[cur.getDay()]}, ${fmtDM(cur)}/${cur.getFullYear()}`
                        : `Ngày ${fmtDM(cur)}/${cur.getFullYear()}`;
                    out.push(makeBucket(ds, label, fullLabel, ds, ds));
                    cur.setDate(cur.getDate() + 1);
                }
                return out;
            };

            const buildWeeklyClippedBuckets = (startNoon, endNoon) => {
                const out = [];
                let cur = new Date(startNoon);
                let idx = 1;
                while (cur <= endNoon) {
                    const dow = cur.getDay();
                    const daysToSun = dow === 0 ? 0 : (7 - dow);
                    let wEnd = new Date(cur);
                    wEnd.setDate(cur.getDate() + daysToSun);
                    if (wEnd > endNoon) wEnd = new Date(endNoon);
                    const startStr = this.formatDateStr(cur);
                    const endStr = this.formatDateStr(wEnd);
                    let label;
                    if (startStr === endStr) {
                        label = `${cur.getDate()}/${cur.getMonth() + 1}`;
                    } else if (cur.getMonth() === wEnd.getMonth() && cur.getFullYear() === wEnd.getFullYear()) {
                        label = `${cur.getDate()}–${wEnd.getDate()}/${cur.getMonth() + 1}`;
                    } else {
                        label = `${cur.getDate()}/${cur.getMonth() + 1}–${wEnd.getDate()}/${wEnd.getMonth() + 1}`;
                    }
                    const fullLabel = `Tuần ${idx} (${fmtDM(cur)} – ${fmtDM(wEnd)}/${wEnd.getFullYear()})`;
                    out.push(makeBucket(`${startStr}_${endStr}`, label, fullLabel, startStr, endStr));
                    const next = new Date(wEnd);
                    next.setDate(wEnd.getDate() + 1);
                    cur = next;
                    idx++;
                }
                return out;
            };

            const buildMonthlyBuckets = (sy, sm, ey, em) => {
                const out = [];
                let y = sy;
                let m = sm;
                while (y < ey || (y === ey && m <= em)) {
                    const lastDay = new Date(y, m + 1, 0).getDate();
                    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
                    const startStr = `${key}-01`;
                    const endStr = `${key}-${String(lastDay).padStart(2, '0')}`;
                    out.push(makeBucket(key, `T${m + 1}/${String(y).slice(-2)}`, `Tháng ${m + 1}/${y}`, startStr, endStr));
                    m++;
                    if (m > 11) {
                        m = 0;
                        y++;
                    }
                }
                return out;
            };

            const buildQuarterlyBuckets = (sy, sq, ey, eq) => {
                const out = [];
                let y = sy;
                let q = sq;
                while (y < ey || (y === ey && q <= eq)) {
                    const mStart = q * 3;
                    const mEnd = mStart + 2;
                    const lastDay = new Date(y, mEnd + 1, 0).getDate();
                    const startStr = `${y}-${String(mStart + 1).padStart(2, '0')}-01`;
                    const endStr = `${y}-${String(mEnd + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
                    out.push(makeBucket(`${y}-Q${q + 1}`, `Q${q + 1}/${String(y).slice(-2)}`, `Quý ${q + 1}/${y}`, startStr, endStr));
                    q++;
                    if (q > 3) {
                        q = 0;
                        y++;
                    }
                }
                return out;
            };

            const startNoon = toNoon(range && range.start, new Date(now.getFullYear(), 0, 1, 12, 0, 0, 0));
            const endNoon = toNoon(range && range.end, now);

            let buckets = [];
            let title = 'Xu hướng phẫu thuật';
            let subtitle = '';
            let granularity = 'month';

            if (this.period === 'week') {
                granularity = 'day';
                buckets = buildDailyBuckets(startNoon, endNoon, true);
                title = 'Xu hướng phẫu thuật trong tuần';
                subtitle = `Theo từng ngày (${pLabel}) · Nhấn vào cột để xem danh sách ca`;
            } else if (this.period === 'month') {
                granularity = 'week';
                buckets = buildWeeklyClippedBuckets(startNoon, endNoon);
                title = 'Xu hướng phẫu thuật theo tuần';
                subtitle = `Theo từng tuần trong ${pLabel} · Nhấn vào cột để xem danh sách ca`;
            } else if (this.period === 'quarter') {
                granularity = 'month';
                buckets = buildMonthlyBuckets(startNoon.getFullYear(), startNoon.getMonth(), endNoon.getFullYear(), endNoon.getMonth());
                title = 'Xu hướng phẫu thuật theo quý';
                subtitle = `${buckets.length} tháng trong ${pLabel} · Nhấn vào cột để xem danh sách ca`;
            } else if (this.period === 'year') {
                const yr = startNoon.getFullYear();
                granularity = 'month';
                buckets = buildMonthlyBuckets(yr, 0, yr, 11);
                title = `Xu hướng phẫu thuật năm ${yr}`;
                subtitle = `12 tháng trong ${pLabel} · Nhấn vào cột để xem danh sách ca`;
            } else if (this.period === 'all') {
                let minDt = null;
                let maxDt = null;
                for (const s of list) {
                    const dt = parseIsoNoon(s && s.date);
                    if (!dt) continue;
                    if (!minDt || dt < minDt) minDt = dt;
                    if (!maxDt || dt > maxDt) maxDt = dt;
                }
                const sAll = minDt || startNoon;
                const eAll = maxDt || endNoon;
                const monthSpan = (eAll.getFullYear() - sAll.getFullYear()) * 12 + (eAll.getMonth() - sAll.getMonth()) + 1;
                if (monthSpan > 24) {
                    granularity = 'quarter';
                    buckets = buildQuarterlyBuckets(sAll.getFullYear(), Math.floor(sAll.getMonth() / 3), eAll.getFullYear(), Math.floor(eAll.getMonth() / 3));
                    subtitle = `${buckets.length} quý toàn bộ lịch sử · Nhấn vào cột để xem danh sách ca`;
                } else {
                    granularity = 'month';
                    buckets = buildMonthlyBuckets(sAll.getFullYear(), sAll.getMonth(), eAll.getFullYear(), eAll.getMonth());
                    subtitle = `${buckets.length} tháng toàn bộ lịch sử · Nhấn vào cột để xem danh sách ca`;
                }
                title = 'Xu hướng phẫu thuật toàn bộ';
            } else {
                // custom
                const spanDays = Math.max(1, Math.round((endNoon.getTime() - startNoon.getTime()) / 86400000) + 1);
                if (spanDays <= 14) {
                    granularity = 'day';
                    buckets = buildDailyBuckets(startNoon, endNoon, false);
                    subtitle = `${spanDays} ngày (${pLabel}) · Nhấn vào cột để xem danh sách ca`;
                } else if (spanDays <= 92) {
                    granularity = 'week';
                    buckets = buildWeeklyClippedBuckets(startNoon, endNoon);
                    subtitle = `${buckets.length} tuần (${pLabel}) · Nhấn vào cột để xem danh sách ca`;
                } else {
                    const monthSpan = (endNoon.getFullYear() - startNoon.getFullYear()) * 12 + (endNoon.getMonth() - startNoon.getMonth()) + 1;
                    if (monthSpan > 24) {
                        granularity = 'quarter';
                        buckets = buildQuarterlyBuckets(startNoon.getFullYear(), Math.floor(startNoon.getMonth() / 3), endNoon.getFullYear(), Math.floor(endNoon.getMonth() / 3));
                        subtitle = `${buckets.length} quý (${pLabel}) · Nhấn vào cột để xem danh sách ca`;
                    } else {
                        granularity = 'month';
                        buckets = buildMonthlyBuckets(startNoon.getFullYear(), startNoon.getMonth(), endNoon.getFullYear(), endNoon.getMonth());
                        subtitle = `${buckets.length} tháng (${pLabel}) · Nhấn vào cột để xem danh sách ca`;
                    }
                }
                title = 'Xu hướng phẫu thuật tùy chọn';
            }

            if (buckets.length > 0 && list.length > 0) {
                let bucketMap = null;
                if (granularity === 'day' || granularity === 'month' || granularity === 'quarter') {
                    bucketMap = new Map(buckets.map(b => [b.key, b]));
                }
                for (const s of list) {
                    if (!s || !s.date) continue;
                    const ds = String(s.date).slice(0, 10);
                    let target = null;
                    if (granularity === 'day') {
                        target = bucketMap.get(ds) || null;
                    } else if (granularity === 'month') {
                        target = bucketMap.get(ds.slice(0, 7)) || null;
                    } else if (granularity === 'quarter') {
                        const y = ds.slice(0, 4);
                        const mNum = parseInt(ds.slice(5, 7), 10);
                        if (Number.isFinite(mNum) && mNum >= 1 && mNum <= 12) {
                            target = bucketMap.get(`${y}-Q${Math.floor((mNum - 1) / 3) + 1}`) || null;
                        }
                    } else {
                        for (let i = 0; i < buckets.length; i++) {
                            const b = buckets[i];
                            if (ds >= b.startStr && ds <= b.endStr) {
                                target = b;
                                break;
                            }
                        }
                    }
                    if (!target) continue;
                    target.all.push(s);
                    const t = this._ovResolveType(s);
                    if (t === 'chuongtrinh' || t === 'yeucau' || t === 'bankhan' || t === 'robot') {
                        target[t].push(s);
                    } else {
                        target.other.push(s);
                    }
                }
            }

            return { buckets, title, subtitle, granularity };
        },

        _ovRenderAvatar(doc) {
            const esc = (v) => this._ovEsc(v);
            const name = (doc && doc.name) ? doc.name : 'BS';
            const initials = (typeof Utils !== 'undefined' && Utils.getInitials)
                ? Utils.getInitials(name)
                : name.split(' ').map(w => w[0]).slice(-2).join('').toUpperCase();
            const bgColor = (typeof Utils !== 'undefined' && Utils.safeAvatarColor)
                ? Utils.safeAvatarColor((doc && doc.color) || '#1D2357')
                : '#1D2357';
            const sid = Number(doc && doc.id);
            const isDeparted = Boolean(doc && doc.isDeparted);
            const hasPhoto = !isDeparted && Number.isFinite(sid) && sid > 0 && typeof STAFF_PHOTO_IDS !== 'undefined' && STAFF_PHOTO_IDS.has(sid);
            if (!hasPhoto) {
                return `<span class="sstats-ov-avatar sstats-ov-avatar-fallback" style="background:${esc(bgColor)}" aria-hidden="true">${esc(initials)}</span>`;
            }
            const photoVer = (typeof window !== 'undefined' && window.REQUIRED_VER) ? `?v=${encodeURIComponent(window.REQUIRED_VER)}` : '';
            return `<span class="sstats-ov-avatar" aria-hidden="true"><img src="img/staff/${sid}.webp${photoVer}" alt="" width="38" height="38" loading="lazy" class="sstats-ov-avatar-img" onerror="this.style.display='none';var fb=this.nextElementSibling;if(fb){fb.style.display='inline-flex';}"><span class="sstats-ov-avatar-fallback" style="display:none;background:${esc(bgColor)}">${esc(initials)}</span></span>`;
        },

        openOverviewDrill(kind, key) {
            const cache = this._ovDrillCache;
            if (!cache) return;
            if (kind === 'kpi' && cache.kpis && cache.kpis[key]) {
                this.openCaseListSheet(cache.kpis[key]);
            } else if (kind === 'axis' && cache.axes && cache.axes[key]) {
                this.openCaseListSheet(cache.axes[key]);
            }
        },

        _renderTab_overview(surgeries, allDocs) {
            const list = Array.isArray(surgeries) ? surgeries : [];
            const docs = Array.isArray(allDocs) ? allDocs : [];
            const esc = (v) => this._ovEsc(v);
            const periodLabel = this.getPeriodLabel();
            const prevRange = this.getPrevDateRange();
            const isAllPeriod = this.period === 'all' || prevRange === null;
            const prevList = isAllPeriod ? [] : (this.getPrevPeriodSurgeries() || []);

            const total = list.length;
            const prevTotal = prevList.length;

            // Partition current cases once for exact KPI + Axis drill-down parity
            const misCases = [];
            const robotCases = [];
            const urgentCases = [];
            const oncoCases = [];
            let oncoResectionCount = 0;
            let noisoiCount = 0;
            const axisCases = {};
            OV_AXIS_ORDER.forEach(a => { axisCases[a.key] = []; });
            axisCases.unclassified = [];

            for (const s of list) {
                const app = this._ovResolveApproach(s);
                const t = this._ovResolveType(s);
                if (app === 'noisoi' || app === 'robot') misCases.push(s);
                if (app === 'noisoi') noisoiCount++;
                if (app === 'robot') robotCases.push(s);
                if (t === 'bankhan') urgentCases.push(s);

                const detail = (typeof this.classifySurgeryDetail === 'function')
                    ? this.classifySurgeryDetail(s)
                    : { axis: 'unclassified' };
                const ax = detail && detail.axis ? detail.axis : 'unclassified';
                if (axisCases[ax]) axisCases[ax].push(s);
                else axisCases.unclassified.push(s);

                if (typeof this.classifyOncology === 'function') {
                    const onco = this.classifyOncology(s, detail);
                    if (onco && onco.isActiveOncologyProcedure) oncoCases.push(s);
                    if (onco && onco.isColorectalOncologyResection) oncoResectionCount++;
                }
            }

            const misPct = total > 0 ? Number(((misCases.length / total) * 100).toFixed(1)) : 0;
            const robotPct = total > 0 ? Number(((robotCases.length / total) * 100).toFixed(1)) : 0;
            const urgentPct = total > 0 ? Number(((urgentCases.length / total) * 100).toFixed(1)) : 0;
            const oncoPct = total > 0 ? Number(((oncoCases.length / total) * 100).toFixed(1)) : 0;
            const curDur = this._ovComputeDurationStats(list);

            // Previous period metrics
            let prevMisCount = 0;
            let prevRobotCount = 0;
            let prevUrgentCount = 0;
            let prevOncoCount = 0;
            let prevDur = { median: null, validCount: 0 };
            if (!isAllPeriod) {
                for (const s of prevList) {
                    const app = this._ovResolveApproach(s);
                    const t = this._ovResolveType(s);
                    if (app === 'noisoi' || app === 'robot') prevMisCount++;
                    if (app === 'robot') prevRobotCount++;
                    if (t === 'bankhan') prevUrgentCount++;
                    if (typeof this.classifyOncology === 'function') {
                        const onco = this.classifyOncology(s);
                        if (onco && onco.isActiveOncologyProcedure) prevOncoCount++;
                    }
                }
                prevDur = this._ovComputeDurationStats(prevList);
            }
            const prevMisPct = prevTotal > 0 ? Number(((prevMisCount / prevTotal) * 100).toFixed(1)) : 0;
            const prevHintRange = (!isAllPeriod && prevRange)
                ? `So với ${prevRange.startStr.split('-').reverse().join('/')} – ${prevRange.endStr.split('-').reverse().join('/')}`
                : '';

            const dTotal = this._ovCalcDelta(total, prevTotal, { isAllPeriod, prevHint: `${prevHintRange} (${prevTotal} ca)` });
            const dMis = this._ovCalcDelta(misPct, prevMisPct, { unit: 'pp', isAllPeriod, prevBaseCount: prevTotal, curBaseCount: total, prevHint: `${prevHintRange} (${prevMisPct}%)` });
            const dRobot = this._ovCalcDelta(robotCases.length, prevRobotCount, { isAllPeriod, prevHint: `${prevHintRange} (${prevRobotCount} ca)` });
            const dUrgent = this._ovCalcDelta(urgentCases.length, prevUrgentCount, { isAllPeriod, semantic: 'neutral', prevHint: `${prevHintRange} (${prevUrgentCount} ca)` });
            const dOnco = this._ovCalcDelta(oncoCases.length, prevOncoCount, { isAllPeriod, prevHint: `${prevHintRange} (${prevOncoCount} ca)` });
            const dDur = this._ovCalcDelta(curDur.median, prevDur.median, {
                isAllPeriod,
                semantic: 'neutral',
                prevHint: prevDur.median !== null ? `${prevHintRange} (${prevDur.median} phút)` : 'Kỳ trước chưa có dữ liệu thời lượng'
            });

            // Split MIS% into integer & decimal for safe M5 odometer parsing
            const misParts = misPct.toFixed(1).split('.');
            const misInt = Number(misParts[0]) || 0;
            const misDec = misParts[1] || '0';

            // Cache drill-down payloads
            const sortDesc = (arr) => [...arr].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
            const kpiDrills = {
                total: { title: `Tổng ca phẫu thuật — ${periodLabel}`, subtitle: `${total} ca thực hiện trong kỳ đang chọn`, cases: sortDesc(list) },
                mis: { title: `Phẫu thuật ít xâm lấn (MIS) — ${periodLabel}`, subtitle: `${misCases.length} ca (${noisoiCount} Nội soi · ${robotCases.length} Robot) · ${misPct}%`, cases: sortDesc(misCases) },
                robot: { title: `Phẫu thuật Robot — ${periodLabel}`, subtitle: `${robotCases.length} ca theo đường tiếp cận Robot (${robotPct}%)`, cases: sortDesc(robotCases) },
                urgent: { title: `Ca bán khẩn / cấp cứu — ${periodLabel}`, subtitle: `${urgentCases.length} ca (${urgentPct}% tổng số ca)`, cases: sortDesc(urgentCases) },
                onco: { title: `Phẫu thuật ung thư — ${periodLabel}`, subtitle: `${oncoCases.length} ca điều trị bệnh lý ác tính (loại trừ đóng HMNT) · ${oncoResectionCount} ca cắt ĐT-TT`, cases: sortDesc(oncoCases) },
                dur: { title: `Ca có ghi nhận thời lượng — ${periodLabel}`, subtitle: curDur.median !== null ? `Trung vị ${curDur.median} phút (IQR ${curDur.p25}–${curDur.p75}p) · ${curDur.validCount}/${total} ca` : 'Chưa có ca nào ghi nhận thời lượng', cases: sortDesc(curDur.validCases) }
            };

            const axesMeta = [...OV_AXIS_ORDER];
            if (axisCases.unclassified.length > 0) {
                axesMeta.push({ key: 'unclassified', label: 'Chưa phân loại', color: '#94A3B8' });
            }
            const axisDrills = {};
            let maxAxisCount = 0;
            for (const ax of axesMeta) {
                const c = axisCases[ax.key] || [];
                if (c.length > maxAxisCount) maxAxisCount = c.length;
                const pct = total > 0 ? Number(((c.length / total) * 100).toFixed(1)) : 0;
                axisDrills[ax.key] = {
                    title: `Trục ${ax.label} — ${periodLabel}`,
                    subtitle: `${c.length} ca (${pct}% tổng ca trong kỳ)`,
                    cases: sortDesc(c)
                };
            }
            this._ovDrillCache = { kpis: kpiDrills, axes: axisDrills };

            // Build dynamic trend buckets strictly inside the selected period (trendTotal === list.length)
            const trendMeta = this._ovBuildTrendMeta(list, periodLabel);
            this._ovTrendBuckets = trendMeta.buckets;
            this._ovTrendEmptyText = `Chưa có dữ liệu phẫu thuật trong ${periodLabel}.`;
            const trendTitle = trendMeta.title;
            const trendSubtitle = trendMeta.subtitle;
            const trendTotal = this._ovTrendBuckets.reduce((acc, b) => acc + b.all.length, 0);

            // Top Main Surgeons (Top 5–11 active in period; prioritize internal_attending)
            const byMainId = new Map();
            for (const s of list) {
                const idKey = this.normId(s.mainSurgeon);
                if (!idKey) continue;
                let bucket = byMainId.get(idKey);
                if (!bucket) {
                    bucket = { total: 0, noisoi: 0, robot: 0 };
                    byMainId.set(idKey, bucket);
                }
                bucket.total++;
                const app = this._ovResolveApproach(s);
                if (app === 'noisoi') bucket.noisoi++;
                else if (app === 'robot') bucket.robot++;
            }

            const docRowsAll = docs.map(doc => {
                const st = byMainId.get(this.normId(doc.id));
                if (!st || st.total <= 0) return null;
                const misCnt = st.noisoi + st.robot;
                return {
                    doc,
                    total: st.total,
                    noisoi: st.noisoi,
                    robot: st.robot,
                    misCnt,
                    misPct: st.total > 0 ? Math.round((misCnt / st.total) * 100) : 0,
                    isAttending: doc.cohortType === 'internal_attending'
                };
            }).filter(Boolean);

            const sortSurgeons = (a, b) => {
                if (b.total !== a.total) return b.total - a.total;
                if (b.misPct !== a.misPct) return b.misPct - a.misPct;
                return (Number(a.doc.id) || 0) - (Number(b.doc.id) || 0);
            };
            const attendingRows = docRowsAll.filter(r => r.isAttending).sort(sortSurgeons);
            const otherRows = docRowsAll.filter(r => !r.isAttending).sort(sortSurgeons);
            let topSurgeons = attendingRows.slice(0, 11);
            if (topSurgeons.length < 5 && otherRows.length > 0) {
                topSurgeons = [...topSurgeons, ...otherRows].sort(sortSurgeons).slice(0, Math.min(11, Math.max(5, topSurgeons.length + otherRows.length)));
            }
            const maxDocCount = topSurgeons.length > 0 ? topSurgeons[0].total : 0;
            const todayIso = this.getTodayStr();

            const kpiCards = [
                {
                    key: 'total',
                    accent: 'navy',
                    label: 'Tổng ca PT',
                    numHtml: `<span class="sstats-ov-kpi-num" data-mp-num-key="sstats:ov-total" data-mp-value="${total}" aria-label="${esc(this._ovFmtInt(total))}">${esc(this._ovFmtInt(total))}</span>`,
                    delta: dTotal,
                    sub: isAllPeriod ? 'Toàn bộ lịch sử đến hiện tại' : `Kỳ trước: ${this._ovFmtInt(prevTotal)} ca`
                },
                {
                    key: 'mis',
                    accent: 'ocean',
                    label: 'Tỷ lệ MIS',
                    numHtml: `<span class="sstats-ov-kpi-num-wrap" aria-label="${misPct}%"><span class="sstats-ov-kpi-num" data-mp-num-key="sstats:ov-mis-int" data-mp-value="${misInt}">${misInt}</span><span class="sstats-ov-kpi-dec">.${misDec}%</span></span>`,
                    delta: dMis,
                    sub: `${this._ovFmtInt(misCases.length)} ca (${noisoiCount} NS · ${robotCases.length} Robot)`
                },
                {
                    key: 'robot',
                    accent: 'robot',
                    label: 'PT Robot',
                    numHtml: `<span class="sstats-ov-kpi-num" data-mp-num-key="sstats:ov-robot" data-mp-value="${robotCases.length}" aria-label="${esc(this._ovFmtInt(robotCases.length))}">${esc(this._ovFmtInt(robotCases.length))}</span>`,
                    delta: dRobot,
                    sub: `${robotPct}% tổng số ca trong kỳ`
                },
                {
                    key: 'urgent',
                    accent: 'danger',
                    label: 'Bán khẩn / Cấp cứu',
                    numHtml: `<span class="sstats-ov-kpi-num" data-mp-num-key="sstats:ov-urgent" data-mp-value="${urgentCases.length}" aria-label="${esc(this._ovFmtInt(urgentCases.length))}">${esc(this._ovFmtInt(urgentCases.length))}</span>`,
                    delta: dUrgent,
                    sub: `${urgentPct}% tổng số ca trong kỳ`
                },
                {
                    key: 'onco',
                    accent: 'magenta',
                    label: 'PT Ung thư',
                    numHtml: `<span class="sstats-ov-kpi-num" data-mp-num-key="sstats:ov-onco" data-mp-value="${oncoCases.length}" aria-label="${esc(this._ovFmtInt(oncoCases.length))}">${esc(this._ovFmtInt(oncoCases.length))}</span>`,
                    delta: dOnco,
                    sub: `${oncoPct}% · ${oncoResectionCount} ca cắt ĐT-TT`
                },
                {
                    key: 'dur',
                    accent: 'slate',
                    label: 'TG mổ trung vị',
                    numHtml: curDur.median !== null
                        ? `<span class="sstats-ov-kpi-num-wrap" aria-label="${curDur.median} phút"><span class="sstats-ov-kpi-num" data-mp-num-key="sstats:ov-dur" data-mp-value="${curDur.median}">${esc(this._ovFmtInt(curDur.median))}</span><span class="sstats-ov-kpi-unit">phút</span></span>`
                        : `<span class="sstats-ov-kpi-num is-empty" aria-label="Chưa có dữ liệu">—</span>`,
                    delta: dDur,
                    sub: curDur.validCount > 0
                        ? `IQR ${curDur.p25}–${curDur.p75}p · ${curDur.validCount}/${total} ca`
                        : `0/${total} ca có ghi nhận thời lượng`
                }
            ];

            return `
            <section id="sstats-overview-root" class="sstats-overview-root" data-sstats-view="overview">
                <div class="sstats-ov-kpi-grid" role="region" aria-label="Chỉ số tổng quan phẫu thuật">
                    ${kpiCards.map(k => `
                    <button type="button" class="sstats-ov-kpi-card is-${k.accent}" data-ov-kpi="${k.key}" onclick="SurgeryStatsPage.openOverviewDrill('kpi','${k.key}')" aria-label="${esc(k.label)}: mở danh sách ca">
                        <div class="sstats-ov-kpi-top">
                            <span class="sstats-ov-kpi-label">${esc(k.label)}</span>
                            <span class="sstats-ov-delta ${k.delta.cls}" title="${esc(k.delta.title)}">${esc(k.delta.text)}</span>
                        </div>
                        <div class="sstats-ov-kpi-main">
                            ${k.numHtml}
                            <span class="sstats-ov-kpi-chev" aria-hidden="true">›</span>
                        </div>
                        <div class="sstats-ov-kpi-sub">${esc(k.sub)}</div>
                    </button>`).join('')}
                </div>

                <div class="card sstats-ov-panel sstats-ov-trend-card">
                    <div class="sstats-ov-panel-head">
                        <div class="sstats-ov-panel-titles">
                            <h2 class="sstats-ov-panel-title">${this._ico('bar-chart', 16)} ${esc(trendTitle)}</h2>
                            <p class="sstats-ov-panel-sub">${esc(trendSubtitle)}</p>
                        </div>
                        <span class="sstats-ov-pill-total">${esc(this._ovFmtInt(trendTotal))} ca</span>
                    </div>
                    <div class="sstats-ov-chart-wrap">
                        <canvas id="sstats-ov-trend-canvas" aria-label="Biểu đồ xu hướng số ca phẫu thuật"></canvas>
                        <div id="sstats-ov-trend-status" class="sstats-ov-chart-status" ${trendTotal === 0 ? '' : 'hidden'}>${trendTotal === 0 ? esc(this._ovTrendEmptyText) : 'Đang tải biểu đồ…'}</div>
                    </div>
                </div>

                <div class="sstats-ov-lower-grid">
                    <div class="card sstats-ov-panel">
                        <div class="sstats-ov-panel-head">
                            <div class="sstats-ov-panel-titles">
                                <h2 class="sstats-ov-panel-title">${this._ico('target', 16)} Cơ cấu 6 trục lâm sàng</h2>
                                <p class="sstats-ov-panel-sub">Nhấn vào từng trục để xem danh sách ca mổ chi tiết</p>
                            </div>
                            <span class="sstats-ov-meta-note">% trên ${esc(this._ovFmtInt(total))} ca</span>
                        </div>
                        ${total === 0 ? `
                            <div class="sstats-ov-empty">Chưa có ca phẫu thuật nào trong ${esc(periodLabel)}.</div>
                        ` : `
                            <div class="sstats-ov-axes-list" role="list">
                                ${axesMeta.map(ax => {
                                    const cnt = (axisCases[ax.key] || []).length;
                                    const pct = total > 0 ? Number(((cnt / total) * 100).toFixed(1)) : 0;
                                    const barW = maxAxisCount > 0 ? Math.max(cnt > 0 ? 3 : 0, Math.round((cnt / maxAxisCount) * 100)) : 0;
                                    return `
                                    <button type="button" class="sstats-ov-axis-row${ax.key === 'unclassified' ? ' is-unclassified' : ''}" role="listitem" onclick="SurgeryStatsPage.openOverviewDrill('axis','${ax.key}')">
                                        <div class="sstats-ov-axis-head">
                                            <span class="sstats-ov-axis-name"><span class="sstats-ov-axis-dot" style="background:${ax.color}" aria-hidden="true"></span>${esc(ax.label)}</span>
                                            <span class="sstats-ov-axis-nums"><strong>${esc(this._ovFmtInt(cnt))}</strong><span class="sstats-ov-axis-pct">${pct.toFixed(1)}%</span></span>
                                        </div>
                                        <div class="sstats-ov-bar-track" aria-hidden="true">
                                            <span class="sstats-ov-bar-fill" style="width:${barW}%;background:${ax.color}"></span>
                                        </div>
                                    </button>`;
                                }).join('')}
                            </div>
                        `}
                    </div>

                    <div class="card sstats-ov-panel">
                        <div class="sstats-ov-panel-head">
                            <div class="sstats-ov-panel-titles">
                                <h2 class="sstats-ov-panel-title">${this._ico('stethoscope', 16)} Top phẫu thuật viên chính</h2>
                                <p class="sstats-ov-panel-sub">Nhấn vào bác sĩ để mở Hồ sơ &amp; So sánh chuyên sâu</p>
                            </div>
                            <span class="sstats-ov-meta-note">${topSurgeons.length} BS có ca</span>
                        </div>
                        ${topSurgeons.length === 0 ? `
                            <div class="sstats-ov-empty">Chưa có dữ liệu phẫu thuật viên chính trong ${esc(periodLabel)}.</div>
                        ` : `
                            <div class="sstats-ov-surgeons-list" role="list">
                                ${topSurgeons.map((row, idx) => {
                                    const d = row.doc;
                                    const deg = this._ovNormalizeDegree(d.title);
                                    const colLabelRaw = (typeof this._getSurgeonColumnShortLabel === 'function')
                                        ? this._getSurgeonColumnShortLabel(d.id, todayIso)
                                        : '';
                                    const colLabel = (colLabelRaw && colLabelRaw !== '—') ? colLabelRaw : '';
                                    const barW = maxDocCount > 0 ? Math.max(4, Math.round((row.total / maxDocCount) * 100)) : 0;
                                    return `
                                    <button type="button" class="sstats-ov-doc-row" role="listitem" data-doc-id="${esc(d.id)}" onclick="SurgeryStatsPage.setPrimaryDoctor(this.dataset.docId);SurgeryStatsPage.setActiveTab('radar');">
                                        <span class="sstats-ov-doc-rank${idx < 3 ? ' is-top' : ''}">${idx + 1}</span>
                                        ${this._ovRenderAvatar(d)}
                                        <div class="sstats-ov-doc-body">
                                            <div class="sstats-ov-doc-head">
                                                <div class="sstats-ov-doc-identity">
                                                    <span class="sstats-ov-doc-name">${esc(d.name)}</span>
                                                    ${deg ? `<span class="sstats-ov-doc-deg">${esc(deg)}</span>` : ''}
                                                    ${colLabel ? `<span class="sstats-ov-doc-col">${esc(colLabel)}</span>` : ''}
                                                </div>
                                                <span class="sstats-ov-doc-count"><strong>${esc(this._ovFmtInt(row.total))}</strong> ca</span>
                                            </div>
                                            <div class="sstats-ov-bar-track sstats-ov-doc-bar" aria-hidden="true">
                                                <span class="sstats-ov-bar-fill is-doc" style="width:${barW}%"></span>
                                            </div>
                                            <div class="sstats-ov-doc-pills">
                                                <span class="sstats-ov-pill is-mis">MIS ${row.misPct}%</span>
                                                ${row.robot > 0 ? `<span class="sstats-ov-pill is-robot">Robot ${row.robot}</span>` : ''}
                                                ${row.noisoi > 0 ? `<span class="sstats-ov-pill is-ns">NS ${row.noisoi}</span>` : ''}
                                            </div>
                                        </div>
                                    </button>`;
                                }).join('')}
                            </div>
                        `}
                    </div>
                </div>
            </section>`;
        },

        _afterRenderTab_overview() {
            this._destroyOverviewCharts();
            if (typeof document === 'undefined') return;
            const canvas = document.getElementById('sstats-ov-trend-canvas');
            const statusEl = document.getElementById('sstats-ov-trend-status');
            if (!canvas || this.activeTab !== 'overview') return;

            const buckets = Array.isArray(this._ovTrendBuckets) ? this._ovTrendBuckets : [];
            const totalInChart = buckets.reduce((sum, b) => sum + b.all.length, 0);
            if (totalInChart === 0) {
                if (statusEl) {
                    statusEl.textContent = this._ovTrendEmptyText || 'Chưa có dữ liệu phẫu thuật trong kỳ đã chọn.';
                    statusEl.hidden = false;
                }
                return;
            }

            if (statusEl) {
                statusEl.textContent = 'Đang tải biểu đồ…';
                statusEl.hidden = false;
            }

            const seq = (this._ovChartSeq = (this._ovChartSeq || 0) + 1);
            this._ensureChartJs()
                .then((ChartCtor) => {
                    if (seq !== this._ovChartSeq || this.activeTab !== 'overview') return;
                    const liveCanvas = document.getElementById('sstats-ov-trend-canvas');
                    const liveStatus = document.getElementById('sstats-ov-trend-status');
                    if (!liveCanvas || !liveCanvas.isConnected || !ChartCtor) return;
                    this._destroyOverviewCharts();
                    if (liveStatus) liveStatus.hidden = true;
                    this._renderOverviewTrendChart(ChartCtor, liveCanvas, buckets);
                    this._bindOverviewThemeObserver();
                })
                .catch(() => {
                    if (seq !== this._ovChartSeq || this.activeTab !== 'overview') return;
                    const liveStatus = document.getElementById('sstats-ov-trend-status');
                    if (liveStatus) {
                        liveStatus.textContent = 'Không tải được thư viện biểu đồ. Vui lòng thử tải lại trang.';
                        liveStatus.hidden = false;
                    }
                });
        },

        _renderOverviewTrendChart(ChartCtor, canvas, buckets) {
            const isDark = document.documentElement && document.documentElement.getAttribute('data-theme') === 'dark';
            const tickColor = isDark ? '#C3C9DA' : '#535A6E';
            const gridColor = isDark ? 'rgba(178, 193, 253, 0.14)' : 'rgba(15, 23, 42, 0.08)';
            const legendColor = isDark ? '#EEF1FB' : '#1D2357';
            const borderColor = isDark ? '#13192E' : '#FFFFFF';
            const tooltipBg = isDark ? '#1A223D' : '#1D2357';
            const tooltipBorder = isDark ? 'rgba(178, 193, 253, 0.28)' : 'rgba(255, 255, 255, 0.12)';
            const self = this;

            const dynamicBarMax = buckets.length <= 5 ? 56 : (buckets.length <= 8 ? 44 : 36);
            const datasets = OV_TREND_SERIES.map(ser => ({
                label: ser.label,
                data: buckets.map(b => b[ser.key].length),
                backgroundColor: this._ovGetTrendSeriesColor(ser, isDark),
                borderColor,
                borderWidth: 1,
                borderRadius: 2,
                maxBarThickness: dynamicBarMax,
                _ovTypeKey: ser.key
            }));

            this._trendChartInstance = new ChartCtor(canvas.getContext('2d'), {
                type: 'bar',
                data: {
                    labels: buckets.map(b => b.label),
                    datasets
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                        mode: 'index',
                        intersect: false
                    },
                    onHover: (event, elements) => {
                        const target = event && event.native && event.native.target;
                        if (target && target.style) {
                            target.style.cursor = (elements && elements.length > 0) ? 'pointer' : 'default';
                        }
                    },
                    onClick: (_event, elements, chart) => {
                        if (!chart) return;
                        if (elements && elements.length === 1) {
                            // Direct hit when user clicks a specific segment via nearest check
                            const el = elements[0];
                            const b = buckets[el.index];
                            const ser = OV_TREND_SERIES[el.datasetIndex];
                            if (b && ser) {
                                const c = [...b[ser.key]].sort((a, x) => String(x.date || '').localeCompare(String(a.date || '')));
                                self.openCaseListSheet({
                                    title: `${b.fullLabel} — ${ser.label}`,
                                    subtitle: `${c.length} ca phẫu thuật (${b.startStr.split('-').reverse().join('/')} – ${b.endStr.split('-').reverse().join('/')})`,
                                    cases: c
                                });
                                return;
                            }
                        }
                        const nearest = chart.getElementsAtEventForMode(_event, 'nearest', { intersect: true }, true);
                        if (nearest && nearest.length > 0) {
                            const hit = nearest[0];
                            const b = buckets[hit.index];
                            const ser = OV_TREND_SERIES[hit.datasetIndex];
                            if (b && ser) {
                                const c = [...b[ser.key]].sort((a, x) => String(x.date || '').localeCompare(String(a.date || '')));
                                self.openCaseListSheet({
                                    title: `${b.fullLabel} — ${ser.label}`,
                                    subtitle: `${c.length} ca phẫu thuật (${b.startStr.split('-').reverse().join('/')} – ${b.endStr.split('-').reverse().join('/')})`,
                                    cases: c
                                });
                                return;
                            }
                        }
                        if (elements && elements.length > 0) {
                            const idx = elements[0].index;
                            const b = buckets[idx];
                            if (b) {
                                const c = [...b.all].sort((a, x) => String(x.date || '').localeCompare(String(a.date || '')));
                                self.openCaseListSheet({
                                    title: `${b.fullLabel} — Toàn bộ`,
                                    subtitle: `${c.length} ca phẫu thuật (${b.startStr.split('-').reverse().join('/')} – ${b.endStr.split('-').reverse().join('/')})`,
                                    cases: c
                                });
                            }
                        }
                    },
                    plugins: {
                        legend: {
                            position: 'top',
                            align: 'start',
                            labels: {
                                color: legendColor,
                                usePointStyle: true,
                                pointStyle: 'rectRounded',
                                boxWidth: 10,
                                boxHeight: 10,
                                padding: 14,
                                font: {
                                    family: "'Noto Sans', 'Be Vietnam Pro', system-ui, sans-serif",
                                    size: 12,
                                    weight: '600'
                                }
                            }
                        },
                        tooltip: {
                            backgroundColor: tooltipBg,
                            titleColor: '#FFFFFF',
                            bodyColor: '#EEF1FB',
                            borderColor: tooltipBorder,
                            borderWidth: 1,
                            padding: 10,
                            cornerRadius: 8,
                            callbacks: {
                                title: (items) => {
                                    const first = items && items[0];
                                    if (!first) return '';
                                    const b = buckets[first.dataIndex];
                                    return b ? `${b.fullLabel} (Tổng: ${b.all.length} ca)` : first.label;
                                },
                                label: (item) => ` ${item.dataset.label}: ${item.parsed.y} ca`
                            }
                        }
                    },
                    scales: {
                        x: {
                            stacked: true,
                            grid: { display: false },
                            border: { color: gridColor },
                            ticks: {
                                color: tickColor,
                                maxRotation: 0,
                                autoSkip: true,
                                maxTicksLimit: Math.min(24, Math.max(7, buckets.length)),
                                font: {
                                    family: "'JetBrains Mono', ui-monospace, monospace",
                                    size: 11,
                                    weight: '600'
                                }
                            }
                        },
                        y: {
                            stacked: true,
                            beginAtZero: true,
                            grid: { color: gridColor },
                            border: { display: false },
                            ticks: {
                                color: tickColor,
                                precision: 0,
                                font: {
                                    family: "'JetBrains Mono', ui-monospace, monospace",
                                    size: 11,
                                    weight: '500'
                                }
                            }
                        }
                    }
                }
            });
        },

        _bindOverviewThemeObserver() {
            if (typeof MutationObserver === 'undefined' || typeof document === 'undefined' || !document.documentElement) return;
            if (this._ovThemeObserver) {
                try { this._ovThemeObserver.disconnect(); } catch (_) { /* noop */ }
                this._ovThemeObserver = null;
            }
            const self = this;
            this._ovThemeObserver = new MutationObserver(() => {
                const liveCanvas = document.getElementById('sstats-ov-trend-canvas');
                if (self.activeTab !== 'overview' || !liveCanvas || !liveCanvas.isConnected) {
                    if (self._ovThemeObserver) {
                        self._ovThemeObserver.disconnect();
                        self._ovThemeObserver = null;
                    }
                    return;
                }
                if (self._trendChartInstance && typeof Chart !== 'undefined') {
                    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
                    const ch = self._trendChartInstance;
                    const tickColor = isDark ? '#C3C9DA' : '#535A6E';
                    const gridColor = isDark ? 'rgba(178, 193, 253, 0.14)' : 'rgba(15, 23, 42, 0.08)';
                    const legendColor = isDark ? '#EEF1FB' : '#1D2357';
                    const borderColor = isDark ? '#13192E' : '#FFFFFF';
                    const tooltipBg = isDark ? '#1A223D' : '#1D2357';
                    const tooltipBorder = isDark ? 'rgba(178, 193, 253, 0.28)' : 'rgba(255, 255, 255, 0.12)';
                    if (ch.options.scales && ch.options.scales.x) {
                        ch.options.scales.x.ticks.color = tickColor;
                        ch.options.scales.x.border.color = gridColor;
                    }
                    if (ch.options.scales && ch.options.scales.y) {
                        ch.options.scales.y.ticks.color = tickColor;
                        ch.options.scales.y.grid.color = gridColor;
                    }
                    if (ch.options.plugins && ch.options.plugins.legend && ch.options.plugins.legend.labels) {
                        ch.options.plugins.legend.labels.color = legendColor;
                    }
                    if (ch.options.plugins && ch.options.plugins.tooltip) {
                        ch.options.plugins.tooltip.backgroundColor = tooltipBg;
                        ch.options.plugins.tooltip.borderColor = tooltipBorder;
                    }
                    if (ch.data && Array.isArray(ch.data.datasets)) {
                        ch.data.datasets.forEach((ds, idx) => {
                            ds.borderColor = borderColor;
                            const ser = OV_TREND_SERIES[idx];
                            if (ser) ds.backgroundColor = self._ovGetTrendSeriesColor(ser, isDark);
                        });
                    }
                    ch.update('none');
                }
            });
            this._ovThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        },

        _exportItems_overview() {
            const sess = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
            const isAdmin = Boolean(sess && sess.isAdmin);
            const items = [];
            if (isAdmin) {
                items.push(`<button id="sstats-export-attending-btn" type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();SurgeryStatsPage.exportAttendingSummaryImage()" title="Xuất hình ảnh báo cáo số ca tổng hợp của BS chính (PNG 2K)">
                    ${this._ico('camera', 15)}<span>Xuất hình báo cáo BS chính</span>
                </button>`);
                items.push(`<button type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();SurgeryStatsPage.exportExcel()" title="Xuất sổ tổng hợp ca mổ toàn khoa (Excel)">
                    ${this._ico('download', 15)}<span>Xuất Excel tổng hợp toàn khoa</span>
                </button>`);
            }
            items.push(`<button type="button" class="sstats-export-menu-item" role="menuitem" onclick="SurgeryStatsPage.closeExportMenu();window.print()" title="In / Xuất PDF trang Tổng quan khoa">
                ${this._ico('printer', 15)}<span>In / PDF</span>
            </button>`);
            return items.join('');
        }
    });
})();
