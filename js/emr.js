// ===== EMR PATIENT DATA FETCHER =====
// Dual-path: tries server proxy first (/api/emr), falls back to direct browser fetch
// Server proxy works when VPS can reach EMR; direct works on hospital network
// Auto-refreshes every 2 minutes with in-memory cache only

const EMR = {
    url: 'https://emr.com.vn:83/DienBienLamSang/Index1',
    refreshInterval: 2 * 60 * 1000, // 2 minutes
    maxBackoffInterval: 15 * 60 * 1000, // 15 minutes max when unreachable
    _timer: null,
    _autoRunning: false,
    _visibilityHandler: null,
    _consecutiveFailures: 0,
    _lastServerRetrySec: 0,
    _lastData: null,
    _lastFetch: null,
    _status: 'idle', // idle | loading | success | error | auth-required | unavailable

    // Parse HTML and extract patient data from EMR table (client-side fallback)
    parseHTML(html) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const rows = doc.querySelectorAll('table tbody tr');

        const patients = [];
        rows.forEach(tr => {
            const cells = tr.querySelectorAll('td');
            if (cells.length < 4) return;

            const stt = cells[0]?.innerText?.trim();
            const maHoTen = cells[1]?.innerHTML || '';
            const ngayVao = cells[2]?.innerText?.trim();
            const phong = cells[3]?.innerText?.trim();

            // Decode HTML entities (&#xE0; → à) via DOM
            const _decode = s => { const el = document.createElement('span'); el.innerHTML = s; return el.textContent || ''; };
            const parts = maHoTen.split(/<br\s*\/?>/i);
            const maNhapVien = _decode(parts[0]?.replace(/<[^>]*>/g, '').trim() || '');
            const hoTen = _decode(parts[1]?.replace(/<[^>]*>/g, '').trim() || '');

            patients.push({
                stt: parseInt(stt) || 0,
                maNhapVien,
                hoTen,
                ngayVao,
                phong
            });
        });

        return patients;
    },

    // Build structured data from patient array
    _buildData(allPatients) {
        const department = allPatients.filter(p =>
            !p.phong.toUpperCase().includes('CC') &&
            !p.phong.toUpperCase().startsWith('CC')
        );
        const cc = allPatients.filter(p =>
            p.phong.toUpperCase().includes('CC') ||
            p.phong.toUpperCase().startsWith('CC')
        );
        const byRoom = {};
        department.forEach(p => {
            if (!byRoom[p.phong]) byRoom[p.phong] = [];
            byRoom[p.phong].push(p);
        });
        return {
            all: allPatients,
            department,
            cc,
            byRoom,
            totalAll: allPatients.length,
            totalDept: department.length,
            totalCC: cc.length,
            fetchTime: new Date().toISOString()
        };
    },

    // Fetch data: try server JSON proxy first, fallback to direct HTML scrape
    async fetchData() {
        this._status = 'loading';
        try {
            let data = null;

            // Path 1: Server proxy (returns pre-parsed JSON, cached)
            try {
                const emrHeaders = {};
                const token = (typeof Auth !== 'undefined') ? Auth.getToken() : null;
                if (token) emrHeaders['Authorization'] = 'Bearer ' + token;
                const proxyRes = await fetch('/api/emr', { headers: emrHeaders });
                if (proxyRes.status === 401) {
                    this._status = 'auth-required';
                    window.dispatchEvent(new CustomEvent('emr-data-error', { detail: 'auth-required' }));
                    return null;
                }
                if (proxyRes.ok) {
                    const contentType = proxyRes.headers.get('content-type') || '';
                    if (contentType.includes('application/json')) {
                        const json = await proxyRes.json();
                        if (json && json.available === false) {
                            this._lastServerRetrySec = Number(json.retryAfterSec) || 0;
                        } else if (json && (json.totalAll > 0 || json.totalAll === 0) && !json.error) {
                            data = json;
                        }
                    } else {
                        // Server returned HTML (legacy or error) — parse client-side
                        const html = await proxyRes.text();
                        if (html && html.length > 100 && html.includes('<tbody>')) {
                            const patients = this.parseHTML(html);
                            if (patients.length > 0) data = this._buildData(patients);
                        }
                    }
                }
            } catch (e) {
                // Proxy not available or VPS can't reach EMR — try direct
                console.log('[EMR] Proxy unavailable, trying direct...');
            }

            // Path 2: Direct browser fetch (works on hospital network)
            if (!data) {
                try {
                    const response = await fetch(this.url, {
                        credentials: 'include',
                        mode: 'cors',
                        headers: { 'Accept': 'text/html' }
                    });
                    if (response.ok) {
                        const html = await response.text();
                        if (html && html.length > 100) {
                            const patients = this.parseHTML(html);
                            if (patients.length > 0) data = this._buildData(patients);
                        }
                    }
                } catch (e) {
                    // CORS blocked or network error
                    console.log('[EMR] Direct fetch failed:', e.message);
                }
            }

            if (!data) throw new Error('No data from any source');

            this._lastData = data;
            this._lastFetch = new Date();
            this._status = 'success';
            this._consecutiveFailures = 0;
            this._lastServerRetrySec = 0;

            console.log(`[EMR] Got ${data.totalAll} patients (${data.totalDept} dept, ${data.totalCC} CC)`);
            window.dispatchEvent(new CustomEvent('emr-data-updated', { detail: this._lastData }));
            return this._lastData;
        } catch (err) {
            this._consecutiveFailures += 1;
            this._status = this._lastServerRetrySec > 0 ? 'unavailable' : 'error';
            console.warn('[EMR] Fetch failed:', err.message);
            window.dispatchEvent(new CustomEvent('emr-data-error', { detail: err.message }));
            return null;
        }
    },

    clearRuntimeCache() {
        this._lastData = null;
        this._lastFetch = null;
        this._consecutiveFailures = 0;
        this._lastServerRetrySec = 0;
        this._status = 'idle';
    },

    _computeNextDelayMs() {
        if (this._consecutiveFailures <= 0) return this.refreshInterval;
        const expDelay = this.refreshInterval * Math.pow(2, Math.min(this._consecutiveFailures - 1, 3));
        const srvDelay = (this._lastServerRetrySec > 0 ? this._lastServerRetrySec * 1000 : 0);
        return Math.min(this.maxBackoffInterval, Math.max(expDelay, srvDelay));
    },

    _scheduleNextRefresh(customDelayMs) {
        if (!this._autoRunning) return;
        if (this._timer) {
            clearTimeout(this._timer);
            this._timer = null;
        }
        if (typeof document !== 'undefined' && document.hidden) {
            return;
        }
        const delayMs = (typeof customDelayMs === 'number' && customDelayMs >= 0)
            ? customDelayMs
            : this._computeNextDelayMs();
        this._timer = setTimeout(async () => {
            this._timer = null;
            if (!this._autoRunning) return;
            if (typeof document !== 'undefined' && document.hidden) {
                return;
            }
            await this.fetchData();
            if (this._autoRunning && !(typeof document !== 'undefined' && document.hidden)) {
                this._scheduleNextRefresh();
            }
        }, delayMs);
    },

    // Start auto-refresh with backoff + visibility awareness
    startAutoRefresh() {
        this.stopAutoRefresh();
        this._autoRunning = true;
        if (typeof document !== 'undefined' && !this._visibilityHandler) {
            this._visibilityHandler = () => {
                if (!this._autoRunning) return;
                if (document.hidden) {
                    if (this._timer) {
                        clearTimeout(this._timer);
                        this._timer = null;
                    }
                    return;
                }
                const interval = this._computeNextDelayMs();
                const elapsed = this._lastFetch ? (Date.now() - this._lastFetch.getTime()) : Infinity;
                if (!this._lastFetch || elapsed >= interval) {
                    this.fetchData().finally(() => {
                        if (this._autoRunning && !document.hidden) {
                            this._scheduleNextRefresh();
                        }
                    });
                } else {
                    this._scheduleNextRefresh(Math.max(1000, interval - elapsed));
                }
            };
            document.addEventListener('visibilitychange', this._visibilityHandler);
        }
        if (typeof document !== 'undefined' && document.hidden) {
            console.log('[EMR] Auto-refresh armed (tab hidden — deferred until visible)');
            return;
        }
        this.fetchData().finally(() => {
            if (this._autoRunning && !(typeof document !== 'undefined' && document.hidden)) {
                this._scheduleNextRefresh();
            }
        });
        console.log('[EMR] Auto-refresh started (adaptive backoff + visibility-aware)');
    },

    stopAutoRefresh() {
        this._autoRunning = false;
        if (this._timer) {
            clearTimeout(this._timer);
            this._timer = null;
        }
        if (typeof document !== 'undefined' && this._visibilityHandler) {
            document.removeEventListener('visibilitychange', this._visibilityHandler);
            this._visibilityHandler = null;
        }
    },

    getData() { return this._lastData; },
    getStatus() { return this._status; },
    getLastFetchTime() { return this._lastFetch; },

    getTimeSinceUpdate() {
        if (!this._lastFetch) return 'Chưa cập nhật';
        const diff = Date.now() - this._lastFetch.getTime();
        const mins = Math.floor(diff / 60000);
        if (mins === 0) return 'Vừa cập nhật';
        if (mins < 60) return `${mins} phút trước`;
        return `${Math.floor(mins / 60)}h${mins % 60}p trước`;
    }
};
