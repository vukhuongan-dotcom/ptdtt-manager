// ===== ZERO-PHI SPA TELEMETRY (FEAT-282) =====
// Pure in-memory event queue with strict static allowlists; never reads or writes web storage.
const Telemetry = {
    _ALLOWED_EVENTS: new Set(['tab_view', 'modal_open', 'form_save_ms', 'ui_error', 'filter_use']),
    _ALLOWED_TARGETS: new Set([
        'dashboard', 'surgery', 'schedule', 'robot-schedule', 'surgery-approval',
        'surgery-stats', 'staff', 'staff-tracking', 'rooms', 'plans',
        'research', 'conferences', 'nckh', 'reports', 'audit-log',
        'modal_surgery', 'modal_robot', 'modal_approval', 'modal_schedule', 'modal_report', 'modal_other',
        'save_surgery', 'save_robot', 'save_schedule', 'save_approval', 'save_other',
        'filter_surgery', 'filter_schedule', 'filter_robot', 'filter_stats', 'filter_other',
        'js_error', 'module_load_error'
    ]),
    _queue: [],
    _maxQueue: 50,
    _flushIntervalMs: 60000,
    _timer: null,
    _initialized: false,
    _flushing: false,
    _deviceClass: null,
    _visHandler: null,
    _hideHandler: null,
    _errHandler: null,
    _rejHandler: null,

    detectDeviceClass() {
        if (this._deviceClass) return this._deviceClass;
        const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
        const touchPts = (typeof navigator !== 'undefined' && navigator.maxTouchPoints) ? navigator.maxTouchPoints : 0;
        let dc = 'other';
        if (/iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPts > 1)) {
            dc = 'ios';
        } else if (/Android/i.test(ua)) {
            dc = 'android';
        } else if (/Macintosh|Mac OS X/i.test(ua)) {
            dc = 'macos';
        } else if (/Windows/i.test(ua)) {
            dc = 'windows';
        }
        this._deviceClass = dc;
        return dc;
    },

    _startTimer() {
        if (this._timer !== null) return;
        this._timer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            this.flush('timer');
        }, this._flushIntervalMs);
    },

    _stopTimer() {
        if (this._timer !== null) {
            clearInterval(this._timer);
            this._timer = null;
        }
    },

    init() {
        this.detectDeviceClass();
        if (!this._initialized && typeof window !== 'undefined' && typeof document !== 'undefined') {
            this._initialized = true;
            this._visHandler = () => {
                if (document.visibilityState === 'hidden') {
                    this._stopTimer();
                    this.flush('hidden');
                } else {
                    this._startTimer();
                }
            };
            this._hideHandler = () => {
                this.flush('pagehide');
            };
            this._errHandler = () => {
                this.track('ui_error', 'js_error');
            };
            this._rejHandler = () => {
                this.track('ui_error', 'js_error');
            };
            document.addEventListener('visibilitychange', this._visHandler);
            window.addEventListener('pagehide', this._hideHandler);
            window.addEventListener('error', this._errHandler);
            window.addEventListener('unhandledrejection', this._rejHandler);
        }
        if (typeof document === 'undefined' || !document.hidden) {
            this._startTimer();
        }
    },

    track(eventType, target, durationMs) {
        if (!this._ALLOWED_EVENTS.has(eventType) || !this._ALLOWED_TARGETS.has(target)) return false;
        const item = { eventType, target };
        if (typeof durationMs === 'number' && Number.isFinite(durationMs)) {
            item.durationMs = Math.min(120000, Math.max(0, Math.round(durationMs)));
        }
        if (this._queue.length >= this._maxQueue) {
            this._queue.shift();
        }
        this._queue.push(item);
        return true;
    },

    mapModalTarget(page) {
        const map = {
            surgery: 'modal_surgery',
            'robot-schedule': 'modal_robot',
            'surgery-approval': 'modal_approval',
            schedule: 'modal_schedule',
            reports: 'modal_report',
        };
        return map[String(page || '')] || 'modal_other';
    },

    mapSaveTarget(key) {
        const map = {
            surgeries: 'save_surgery',
            surgery: 'save_surgery',
            robot: 'save_robot',
            schedules: 'save_schedule',
            schedule: 'save_schedule',
            approval: 'save_approval',
        };
        return map[String(key || '')] || 'save_other';
    },

    flush(_reason = 'timer') {
        if (this._queue.length === 0 || this._flushing) return Promise.resolve(false);
        const token = (typeof Auth !== 'undefined' && typeof Auth.getToken === 'function')
            ? Auth.getToken()
            : null;
        if (!token) return Promise.resolve(false);
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            return Promise.resolve(false);
        }

        const batch = this._queue.splice(0, this._maxQueue);
        const buildVer = String(
            (typeof CLIENT_BUILD !== 'undefined' ? CLIENT_BUILD : '')
            || (typeof window !== 'undefined' && (window.SW_BUILD_VER || window.REQUIRED_VER))
            || '0'
        );
        const body = JSON.stringify({
            deviceClass: this.detectDeviceClass(),
            events: batch
        });

        this._flushing = true;
        return fetch('/api/telemetry/beacon', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
                'X-Client-Build': buildVer
            },
            body,
            keepalive: true
        }).then(resp => Boolean(resp && resp.ok))
          .catch(() => false)
          .finally(() => {
              this._flushing = false;
          });
    },

    resetForLogout() {
        this._stopTimer();
        if (this._queue.length > 0) {
            this.flush('logout');
        }
        this._queue = [];
    }
};
