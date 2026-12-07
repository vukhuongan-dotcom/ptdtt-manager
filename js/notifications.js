// ===== NOTIFICATIONS MODULE (Legacy + FEAT-284 Pilot Drawer & Web Push PWA) =====
const Notifications = {
    _panelOpen: false,
    _pollInterval: null,
    _pollingActive: false,
    _visibilityHandler: null,
    _focusHandler: null,
    _swMessageHandler: null,
    _escHandler: null,
    _lastBellSyncAt: 0,

    // Pilot RAM-only state (0% PHI persisted to localStorage/sessionStorage)
    _pilotHydrated: false,
    _pilotItems: [],
    _pilotHasMore: false,
    _pilotUnreadCount: 0,
    _pilotNotifRev: 1,
    _pilotFilter: 'all',
    _pilotView: 'feed', // 'feed' | 'settings'
    _pilotPrefs: null,
    _pilotSubscriptions: [],
    _pilotVapidKey: '',
    _pilotPushAvailable: false,
    _pilotSyncPromise: null,
    _currentEndpoint: '',
    _lastClearedNotifRev: 0,

    // ===== PILOT GATE =====
    isPilotUser() {
        if (typeof Auth === 'undefined' || !Auth.getSession) return false;
        const s = Auth.getSession();
        return Boolean(s && s.notifPilot === true);
    },

    // ===== DATA (Legacy intact for non-pilot users) =====
    getAll() {
        return Store._data.notifications || [];
    },

    getForCurrentUser() {
        const session = Auth.getSession();
        if (!session) return [];
        const showApproval = typeof SurgeryApprovalPage !== 'undefined' && SurgeryApprovalPage.isFeatureVisibleForCurrentUser();
        return this.getAll().filter(n => {
            if (!n || n.toStaffId !== session.staffId) return false;
            if (n.sourceType === 'surgery_approval' && !showApproval) return false;
            return true;
        });
    },

    getUnreadCount() {
        if (this.isPilotUser() && this._pilotHydrated) {
            return Number(this._pilotUnreadCount || 0);
        }
        return this.getForCurrentUser().filter(n => !n.read).length;
    },

    // ===== CREATE NOTIFICATIONS (Tasks intact — B2) =====
    createTaskAssigned(task) {
        if (!task || !task.assignee) return;
        const session = Auth.getSession();
        const assignerName = session ? `${session.title} ${session.name}` : 'Admin';
        const cat = TASK_CATEGORIES[task.category] || TASK_CATEGORIES.other;

        const notif = {
            type: 'task_assigned',
            taskId: task.id,
            fromStaffId: session?.staffId || null,
            toStaffId: task.assignee,
            message: `${assignerName} giao cho bạn: "${task.title}"`,
            detail: task.desc || '',
            category: cat.icon + ' ' + cat.label,
            priority: task.priority,
            deadline: task.deadline,
            createdAt: new Date().toISOString(),
            read: false
        };
        Store.add('notifications', notif);
    },

    createTaskAccepted(task) {
        if (!task || !task.assigner) return;
        const session = Auth.getSession();
        const accepterName = session ? `${session.title} ${session.name}` : '';

        const notif = {
            type: 'task_accepted',
            taskId: task.id,
            fromStaffId: session?.staffId || null,
            toStaffId: task.assigner,
            message: `${accepterName} đã tiếp nhận: "${task.title}"`,
            detail: '',
            createdAt: new Date().toISOString(),
            read: false
        };
        Store.add('notifications', notif);
    },

    createTaskCompleted(task) {
        if (!task || !task.assigner) return;
        const session = Auth.getSession();
        const completerName = session ? `${session.title} ${session.name}` : '';

        const notif = {
            type: 'task_completed',
            taskId: task.id,
            fromStaffId: session?.staffId || null,
            toStaffId: task.assigner,
            message: `${completerName} đã hoàn thành: "${task.title}"`,
            detail: '',
            createdAt: new Date().toISOString(),
            read: false
        };
        Store.add('notifications', notif);
    },

    // ===== ACCEPT TASK (Legacy + Pilot SQLite compatible — B2) =====
    acceptTask(notifId) {
        const pilot = this.isPilotUser();
        const notif = pilot
            ? (this._pilotItems.find(n => n.id === notifId) || this.getAll().find(n => n.id === notifId))
            : this.getAll().find(n => n.id === notifId);
        if (!notif) return;

        const task = Store.getById('tasks', notif.taskId);
        if (!task) {
            this.markRead(notifId);
            this.updateBell();
            if (typeof Modal !== 'undefined' && Modal.close) Modal.close();
            return;
        }

        Store.update('tasks', notif.taskId, { status: 'doing' });
        this.markRead(notifId);
        this.createTaskAccepted(task);

        this.closePanel();
        this.updateBell();
        if (typeof Modal !== 'undefined' && Modal.close) Modal.close();

        if (typeof App !== 'undefined' && App.currentPage === 'tasks') {
            App.renderCurrentPage();
        }
        if (typeof Toast !== 'undefined') {
            Toast.show('✅ Đã tiếp nhận công việc.', 'success');
        }
    },

    // ===== HTTP HELPERS =====
    async _apiJson(path, { method = 'GET', body = null, tokenOverride = null, keepalive = false } = {}) {
        const token = tokenOverride || (typeof Auth !== 'undefined' ? Auth.getToken() : null);
        if (!token) return null;
        const headers = {
            'Authorization': `Bearer ${token}`,
            'X-Client-Build': String(typeof CLIENT_BUILD !== 'undefined' ? CLIENT_BUILD : ''),
        };
        if (body !== null && method !== 'GET') {
            headers['Content-Type'] = 'application/json';
        }
        try {
            const resp = await fetch(path, {
                method,
                headers,
                body: (body !== null && method !== 'GET') ? JSON.stringify(body) : undefined,
                keepalive: Boolean(keepalive),
                cache: 'no-store',
            });
            let data = null;
            try { data = await resp.json(); } catch (_) { data = null; }
            return { ok: resp.ok, status: resp.status, data };
        } catch (_) {
            return null;
        }
    },

    async _postNotifEndpoint(path, body) {
        try {
            const token = Auth.getToken();
            if (!token) return null;
            const idem = (typeof crypto !== 'undefined' && crypto.randomUUID)
                ? `notif_${crypto.randomUUID()}`
                : `notif_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
            const resp = await fetch(path, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json',
                    'X-Client-Build': String(CLIENT_BUILD),
                    'Idempotency-Key': idem
                },
                body: JSON.stringify(body || {})
            });
            if (!resp.ok) return null;
            const data = await resp.json();
            if (data && Array.isArray(data.items) && Store._data) {
                Store._data.notifications = data.items;
                if (Store._serverSyncedData) {
                    Store._serverSyncedData.notifications = Store._clone(data.items);
                }
                if (data.revision != null) {
                    if (!Store._serverRevisions) Store._serverRevisions = {};
                    Store._serverRevisions.notifications = data.revision;
                }
                if (data.version) Store._serverVersion = data.version;
                Store._lastEtag = null;
                Store._saveLocal();
            }
            return data;
        } catch (_) {
            return null;
        }
    },

    // ===== PILOT SYNC, APP BADGE & SW READ SYNC (A4, C4) =====
    onVersionHeartbeat(versionPayload) {
        if (!versionPayload || !this.isPilotUser()) return;
        if (versionPayload.unreadCount == null && versionPayload.notifRev == null) return;
        const nextUnread = Number(versionPayload.unreadCount || 0);
        const nextRev = Number(versionPayload.notifRev || 1);
        const revChanged = !this._pilotHydrated || (nextRev > Number(this._pilotNotifRev || 0));
        const unreadChanged = nextUnread !== Number(this._pilotUnreadCount || 0);

        this._pilotHydrated = true;
        this._pilotUnreadCount = nextUnread;
        this._pilotNotifRev = nextRev;
        this._applyAppBadge(nextUnread);
        if (unreadChanged || revChanged) {
            this.updateBell();
        }
        if (revChanged) {
            this.syncPilotForeground({ reason: 'heartbeat_rev' });
        }
    },

    async syncPilotForeground(opts = {}) {
        if (!this.isPilotUser()) return null;
        if (this._pilotSyncPromise && !opts.force) return this._pilotSyncPromise;
        const req = (async () => {
            const filter = encodeURIComponent(this._pilotFilter || 'all');
            const res = await this._apiJson(`/api/notifications/v2/feed?filter=${filter}&limit=40`);
            if (!res || !res.ok || !res.data) return null;
            const d = res.data;
            this._pilotHydrated = true;
            this._pilotItems = Array.isArray(d.items) ? d.items : [];
            this._pilotHasMore = Boolean(d.hasMore);
            this._pilotUnreadCount = Number(d.unreadCount || 0);
            this._pilotNotifRev = Number(d.notifRev || 1);
            this._pilotVapidKey = String(d.vapidPublicKey || '');
            this._pilotPushAvailable = Boolean(d.pushAvailable);
            if (d.prefs) this._pilotPrefs = d.prefs;

            this._applyAppBadge(this._pilotUnreadCount);
            this._syncSwClearRead(
                Array.isArray(d.recentReadIds) ? d.recentReadIds : [],
                Array.isArray(d.recentReadLegacyIds) ? d.recentReadLegacyIds : [],
                this._pilotUnreadCount
            );
            this.updateBell();
            if (this._panelOpen && this._pilotView === 'feed') {
                this._renderPilotDrawerBody();
            }
            return d;
        })();
        this._pilotSyncPromise = req;
        try {
            return await req;
        } finally {
            if (this._pilotSyncPromise === req) {
                this._pilotSyncPromise = null;
            }
        }
    },

    async _loadMorePilotItems() {
        if (!this.isPilotUser() || !this._pilotHasMore || this._pilotItems.length === 0) return;
        const lastId = this._pilotItems[this._pilotItems.length - 1].id;
        const filter = encodeURIComponent(this._pilotFilter || 'all');
        const res = await this._apiJson(`/api/notifications/v2/feed?filter=${filter}&limit=40&beforeId=${lastId}`);
        if (!res || !res.ok || !res.data) return;
        const more = Array.isArray(res.data.items) ? res.data.items : [];
        const seen = new Set(this._pilotItems.map(x => x.id));
        more.forEach(m => { if (m && !seen.has(m.id)) this._pilotItems.push(m); });
        this._pilotHasMore = Boolean(res.data.hasMore);
        if (this._panelOpen && this._pilotView === 'feed') {
            this._renderPilotDrawerBody();
        }
    },

    _applyAppBadge(unreadCount) {
        if (typeof navigator === 'undefined') return;
        try {
            const cnt = Number(unreadCount || 0);
            if (cnt > 0 && typeof navigator.setAppBadge === 'function') {
                Promise.resolve(navigator.setAppBadge(cnt)).catch(() => {});
            } else if (cnt <= 0 && typeof navigator.clearAppBadge === 'function') {
                Promise.resolve(navigator.clearAppBadge()).catch(() => {});
            }
        } catch (_) {}
    },

    _syncSwClearRead(readIds, readLegacyIds, unreadCount) {
        const merged = Array.from(new Set([...(readIds || []), ...(readLegacyIds || [])].filter(Boolean)));
        const msg = { type: 'CLEAR_READ_NOTIFICATIONS', ids: merged, unreadCount };
        try {
            if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
                if (navigator.serviceWorker.controller) {
                    navigator.serviceWorker.controller.postMessage(msg);
                }
                if (typeof navigator.serviceWorker.getRegistration === 'function') {
                    navigator.serviceWorker.getRegistration('/').then(reg => {
                        if (reg && reg.active) reg.active.postMessage(msg);
                    }).catch(() => {});
                }
            }
        } catch (_) {}
    },

    // ===== MARK READ / DELETE READ =====
    markRead(notifId) {
        if (this.isPilotUser()) {
            const target = this._pilotItems.find(n => n.id === notifId || n.legacyNotificationId === notifId);
            const wasUnread = target ? !target.read : true;
            if (target && !target.read) {
                target.read = true;
                this._pilotUnreadCount = Math.max(0, Number(this._pilotUnreadCount || 0) - 1);
            }
            this._applyAppBadge(this._pilotUnreadCount);
            this._syncSwClearRead([notifId], target?.legacyNotificationId ? [target.legacyNotificationId] : [], this._pilotUnreadCount);
            this.updateBell();
            if (this._panelOpen && this._pilotView === 'feed') {
                this._renderPilotDrawerBody();
            }
            if (!wasUnread && target) return Promise.resolve(null);
            return this._apiJson('/api/notifications/v2/mark-read', {
                method: 'POST',
                body: { ids: [notifId] },
            }).then(res => {
                if (res && res.ok && res.data) {
                    this._pilotUnreadCount = Number(res.data.unreadCount || 0);
                    this._pilotNotifRev = Number(res.data.notifRev || this._pilotNotifRev);
                    this._applyAppBadge(this._pilotUnreadCount);
                    this.updateBell();
                    if (this._panelOpen && this._pilotView === 'feed') this._renderPilotDrawerBody();
                }
                return res;
            });
        }

        const list = Store._data?.notifications || [];
        const item = list.find(n => n && n.id === notifId);
        if (item) {
            item.read = true;
            Store._saveLocal();
        }
        this.updateBell();
        this._postNotifEndpoint('/api/notifications/mark-read', { ids: [notifId] }).then(() => {
            this.updateBell();
        });
    },

    markAllRead() {
        if (this.isPilotUser()) {
            const unreadIds = this._pilotItems.filter(n => !n.read).map(n => n.id);
            this._pilotItems.forEach(n => { n.read = true; });
            this._pilotUnreadCount = 0;
            this._applyAppBadge(0);
            this._syncSwClearRead(unreadIds, [], 0);
            this.updateBell();
            if (this._panelOpen && this._pilotView === 'feed') this._renderPilotDrawerBody();
            return this._apiJson('/api/notifications/v2/mark-read', {
                method: 'POST',
                body: { all: true },
            }).then(res => {
                if (res && res.ok && res.data) {
                    this._pilotUnreadCount = Number(res.data.unreadCount || 0);
                    this._pilotNotifRev = Number(res.data.notifRev || this._pilotNotifRev);
                    this._syncSwClearRead(res.data.readIds || [], [], this._pilotUnreadCount);
                    this.updateBell();
                }
                return res;
            });
        }

        const mine = this.getForCurrentUser().filter(n => !n.read);
        mine.forEach(n => { n.read = true; });
        Store._saveLocal();
        this.updateBell();
        this.refreshPanel();
        this._postNotifEndpoint('/api/notifications/mark-read', { all: true }).then(() => {
            this.updateBell();
            if (this._panelOpen) this.refreshPanel();
        });
    },

    deleteRead() {
        if (this.isPilotUser()) {
            this._pilotItems = this._pilotItems.filter(n => !n.read);
            if (this._panelOpen && this._pilotView === 'feed') this._renderPilotDrawerBody();
            return this._apiJson('/api/notifications/v2/delete-read', {
                method: 'POST',
                body: {},
            }).then(res => {
                if (res && res.ok && res.data) {
                    this._pilotUnreadCount = Number(res.data.unreadCount || 0);
                    this._pilotNotifRev = Number(res.data.notifRev || this._pilotNotifRev);
                    this.updateBell();
                    if (this._panelOpen && this._pilotView === 'feed') this._renderPilotDrawerBody();
                }
                return res;
            });
        }

        const readIds = new Set(this.getForCurrentUser().filter(n => n.read).map(n => n.id));
        if (Store._data && Array.isArray(Store._data.notifications)) {
            Store._data.notifications = Store._data.notifications.filter(n => !readIds.has(n?.id));
            Store._saveLocal();
        }
        this.updateBell();
        this.refreshPanel();
        this._postNotifEndpoint('/api/notifications/delete-read', { ids: [...readIds] }).then(() => {
            this.updateBell();
            if (this._panelOpen) this.refreshPanel();
        });
    },

    refreshPanel() {
        if (!this._panelOpen) return;
        if (this.isPilotUser()) {
            this._renderPilotDrawerBody();
            return;
        }
        const panel = document.getElementById('notif-panel');
        if (panel) { panel.remove(); this._panelOpen = false; }
        this.togglePanel('desktop');
    },

    // ===== BELL ICON RENDERING =====
    bellIconSVG() {
        return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`;
    },

    renderBellButton(position) {
        const count = this.getUnreadCount();
        const id = position === 'mobile' ? 'notif-bell-mobile' : 'notif-bell-desktop';
        return `
        <button class="notif-bell-btn" id="${id}" aria-label="Thông báo" title="Thông báo" onclick="Notifications.togglePanel('${position}')">
            ${this.bellIconSVG()}
            ${count > 0 ? `<span class="notif-badge">${count > 9 ? '9+' : count}</span>` : ''}
        </button>`;
    },

    closePanel() {
        this._panelOpen = false;
        const legacy = document.getElementById('notif-panel');
        if (legacy) legacy.remove();
        const backdrop = document.getElementById('notif-drawer-backdrop');
        if (backdrop) backdrop.remove();
        if (this._escHandler && typeof document !== 'undefined') {
            document.removeEventListener('keydown', this._escHandler);
            this._escHandler = null;
        }
    },

    togglePanel(position) {
        if (this.isPilotUser()) {
            if (this._panelOpen && document.getElementById('notif-drawer-backdrop')) {
                this.closePanel();
                return;
            }
            this._openPilotDrawer(position);
            return;
        }

        this._panelOpen = !this._panelOpen;
        const existing = document.getElementById('notif-panel');
        if (existing) {
            existing.remove();
            if (!this._panelOpen) return;
        }
        if (!this._panelOpen) return;

        const notifications = this.getForCurrentUser()
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            .slice(0, 20);
        const readCount = this.getForCurrentUser().filter(n => n.read).length;

        const panel = document.createElement('div');
        panel.id = 'notif-panel';
        panel.className = 'notif-panel';
        panel.innerHTML = `
            <div class="notif-panel-header">
                <span class="notif-panel-title">🔔 Thông báo</span>
                <div style="display:flex;gap:6px">
                    ${readCount > 0 ? `<button class="notif-mark-all notif-delete-read" onclick="event.stopPropagation();Notifications.deleteRead()">🗑️ Xoá đã đọc</button>` : ''}
                    ${this.getUnreadCount() > 0 ? `<button class="notif-mark-all" onclick="event.stopPropagation();Notifications.markAllRead()">Đánh dấu đã đọc</button>` : ''}
                </div>
            </div>
            <div class="notif-panel-body">
                ${notifications.length > 0 ? notifications.map(n => this.renderNotifItem(n)).join('') :
                '<div class="notif-empty">Không có thông báo</div>'}
            </div>
        `;
        document.body.appendChild(panel);

        requestAnimationFrame(() => {
            panel.classList.add('show');
        });

        const closeHandler = (e) => {
            if (!panel.contains(e.target) && !e.target.closest('.notif-bell-btn')) {
                panel.remove();
                this._panelOpen = false;
                document.removeEventListener('click', closeHandler);
            }
        };
        setTimeout(() => document.addEventListener('click', closeHandler), 100);
    },

    // ===== PILOT DRAWER / BOTTOM SHEET (A3, A4, B1, B2, C8) =====
    _openPilotDrawer(_position) {
        this.closePanel();
        this._panelOpen = true;
        this._pilotView = this._pilotView || 'feed';

        const backdrop = document.createElement('div');
        backdrop.id = 'notif-drawer-backdrop';
        backdrop.className = 'notif-drawer-backdrop';
        backdrop.innerHTML = `
            <div id="notif-drawer" class="notif-drawer" role="dialog" aria-modal="true" aria-label="Trung tâm Thông báo">
                <div class="notif-drawer-handle" aria-hidden="true"><span></span></div>
                <div id="notif-drawer-inner" class="notif-drawer-inner"></div>
            </div>
        `;
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) this.closePanel();
        });
        document.body.appendChild(backdrop);

        this._escHandler = (e) => {
            if (e.key === 'Escape') this.closePanel();
        };
        document.addEventListener('keydown', this._escHandler);

        requestAnimationFrame(() => {
            backdrop.classList.add('show');
        });

        this._renderPilotDrawerBody();
        this.syncPilotForeground({ force: true, reason: 'drawer_open' });
    },

    _setPilotFilter(filterKey) {
        this._pilotFilter = filterKey || 'all';
        this._pilotView = 'feed';
        this._renderPilotDrawerBody();
        this.syncPilotForeground({ force: true, reason: 'filter_change' });
    },

    _switchPilotView(viewName) {
        this._pilotView = viewName === 'settings' ? 'settings' : 'feed';
        this._renderPilotDrawerBody();
        if (this._pilotView === 'settings') {
            this._loadPilotSettingsData();
        }
    },

    async _loadPilotSettingsData() {
        const [subsRes, prefsRes, vapidRes] = await Promise.all([
            this._apiJson('/api/notifications/push/subscriptions'),
            this._apiJson('/api/notifications/prefs'),
            this._apiJson('/api/notifications/push/vapid-public-key'),
        ]);
        if (subsRes && subsRes.ok && subsRes.data) {
            this._pilotSubscriptions = subsRes.data.subscriptions || [];
        }
        if (prefsRes && prefsRes.ok && prefsRes.data && prefsRes.data.prefs) {
            this._pilotPrefs = prefsRes.data.prefs;
        }
        if (vapidRes && vapidRes.ok && vapidRes.data) {
            this._pilotVapidKey = String(vapidRes.data.publicKey || '');
            this._pilotPushAvailable = Boolean(vapidRes.data.pushAvailable);
        }
        if (this._panelOpen && this._pilotView === 'settings') {
            this._renderPilotDrawerBody();
        }
    },

    // Render-Time Client PHI Composition (B1 — RAM-only, 0% persisted to storage)
    _formatPatientInitials(fullName, birthYear) {
        const raw = String(fullName || '').trim();
        if (!raw) return '';
        const parts = raw.split(/\s+/).filter(Boolean);
        const initials = parts.map(p => p.charAt(0).toUpperCase()).join('.');
        const yr = birthYear ? ` (${String(birthYear).trim()})` : '';
        return initials ? `${initials}${yr}` : '';
    },

    _composeAuthorizedPatientLabel(n) {
        if (!n || (!n.surgeryId && !n.robotCaseCode)) return '';
        const session = typeof Auth !== 'undefined' && Auth.getSession ? Auth.getSession() : null;
        if (!session) return '';
        let surg = null;
        if (n.surgeryId && typeof Store !== 'undefined' && typeof Store.getById === 'function') {
            surg = Store.getById('surgeries', n.surgeryId);
            if (surg && surg.isTestSandboxCase && !session.isSuperAdmin) {
                surg = null;
            }
        }
        if (surg && surg.patientName) {
            return this._formatPatientInitials(surg.patientName, surg.birthYear);
        }
        if (n.robotCaseCode && typeof RobotSchedulePage !== 'undefined' && Array.isArray(RobotSchedulePage._bootstrap?.cases)) {
            const rc = RobotSchedulePage._bootstrap.cases.find(c => c && c.robotCaseCode === n.robotCaseCode);
            if (rc && (!rc.isTestSandboxCase || session.isSuperAdmin) && rc.patientName) {
                return this._formatPatientInitials(rc.patientName, rc.birthYear);
            }
        }
        return '';
    },

    _iconForPilotItem(n) {
        if (n.module === 'approval') {
            const map = {
                surgery_approved: '✅',
                surgery_approved_with_exception: '⚡',
                surgery_emergency_exception: '⚡',
                surgery_returned_for_revision: '↩️',
                surgery_post_approval_hold: '⏸️',
                surgery_revoked: '🚫',
                surgery_preapproved: '☑️',
                surgery_ready_for_attending: '🩺',
                surgery_submitted: '🚀'
            };
            return map[n.type] || '📋';
        }
        if (n.module === 'robot') {
            const rbtMap = {
                robot_consult_requested: '📥',
                robot_consult_scheduled: '📅',
                robot_consult_decided: '🩺',
                robot_readmit_reminder: '🏠',
                robot_assistants_reset: '⚠️',
                robot_assistants_assigned: '🤖'
            };
            return rbtMap[n.type] || '🤖';
        }
        if (n.module === 'task') {
            if (n.type === 'task_completed') return '🎉';
            if (n.type === 'task_accepted') return '✅';
            return '📋';
        }
        if (n.module === 'schedule') {
            return n.type === 'reminder_tomorrow_digest' ? '🌙' : '📅';
        }
        if (n.module === 'surgery') {
            if (n.type === 'surgery_case_cancelled') return '❌';
            if (n.type === 'surgery_case_restored') return '♻️';
            if (n.type === 'surgery_case_unassigned') return '🔄';
            return '🔪';
        }
        if (n.module === 'shcm_plan') {
            if (String(n.type || '').includes('t60')) return '⏰';
            if (String(n.type || '').startsWith('shcm_') || String(n.type || '').startsWith('reminder_shcm')) return '🎓';
            if (String(n.type || '').includes('cancelled')) return '🚫';
            return '🗓️';
        }
        return '🔔';
    },

    _groupDateLabel(isoStr) {
        const dt = new Date(isoStr);
        if (Number.isNaN(dt.getTime())) return 'Khác';
        const now = new Date();
        const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const itemDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
        const diffDays = Math.round((startToday - itemDay) / 86400000);
        if (diffDays <= 0) return 'Hôm nay';
        if (diffDays === 1) return 'Hôm qua';
        if (diffDays < 7) return 'Tuần này';
        return 'Cũ hơn';
    },

    _renderPilotDrawerBody() {
        const inner = document.getElementById('notif-drawer-inner');
        if (!inner) return;

        const unread = Number(this._pilotUnreadCount || 0);
        if (this._pilotView === 'settings') {
            inner.innerHTML = this._renderPilotSettingsHtml(unread);
            return;
        }

        const f = this._pilotFilter || 'all';
        const items = (this._pilotItems || []).filter(n => {
            if (!n) return false;
            if (f === 'unread') return !n.read;
            if (f === 'urgent') return n.priority === 'urgent';
            if (f === 'approval' || f === 'robot' || f === 'schedule' || f === 'surgery' || f === 'shcm_plan' || f === 'task') return n.module === f;
            return true;
        });

        const hasRead = (this._pilotItems || []).some(n => n.read);
        const filterChips = [
            ['all', 'Tất cả'],
            ['unread', `Chưa đọc${unread > 0 ? ` (${unread})` : ''}`],
            ['urgent', '🔴 Khẩn'],
            ['approval', 'Duyệt mổ'],
            ['robot', 'Robot'],
            ['schedule', 'Lịch tuần'],
            ['surgery', 'Lịch mổ'],
            ['shcm_plan', 'SHCM & KH'],
            ['task', 'Công việc'],
        ];

        const groups = [];
        let lastGroup = '';
        items.forEach(item => {
            const g = this._groupDateLabel(item.createdAt);
            if (g !== lastGroup) {
                groups.push({ label: g, rows: [] });
                lastGroup = g;
            }
            groups[groups.length - 1].rows.push(item);
        });

        inner.innerHTML = `
            <div class="notif-drawer-header">
                <div class="notif-drawer-title-row">
                    <span class="notif-drawer-title">🔔 Thông báo</span>
                    <span class="notif-pilot-pill">Pilot</span>
                    ${unread > 0 ? `<span class="notif-unread-pill">${unread} mới</span>` : ''}
                </div>
                <div class="notif-drawer-actions">
                    <button type="button" class="notif-icon-btn" title="Cài đặt Push & Thiết bị" aria-label="Cài đặt Push" onclick="Notifications._switchPilotView('settings')">⚙️</button>
                    ${unread > 0 ? `<button type="button" class="notif-text-btn" onclick="Notifications.markAllRead()">Đọc hết</button>` : ''}
                    ${hasRead ? `<button type="button" class="notif-text-btn notif-text-danger" onclick="Notifications.deleteRead()">Xoá đã đọc</button>` : ''}
                    <button type="button" class="notif-icon-btn" title="Đóng" aria-label="Đóng" onclick="Notifications.closePanel()">✕</button>
                </div>
            </div>
            <div class="notif-filter-bar" role="tablist" aria-label="Lọc thông báo">
                ${filterChips.map(([key, label]) => `
                    <button type="button" class="notif-filter-chip ${f === key ? 'active' : ''}" onclick="Notifications._setPilotFilter('${key}')">${label}</button>
                `).join('')}
            </div>
            <div class="notif-drawer-body">
                ${groups.length > 0 ? groups.map(grp => `
                    <div class="notif-date-group">
                        <div class="notif-date-heading">${Utils.escapeHtml(grp.label)}</div>
                        ${grp.rows.map(item => this._renderPilotItemHtml(item)).join('')}
                    </div>
                `).join('') : '<div class="notif-empty">Không có thông báo trong mục này</div>'}
                ${this._pilotHasMore ? `<div class="notif-load-more-wrap"><button type="button" class="btn btn-secondary notif-load-more-btn" onclick="Notifications._loadMorePilotItems()">Tải thêm thông báo cũ</button></div>` : ''}
            </div>
        `;
    },

    _renderPilotItemHtml(n) {
        const icon = this._iconForPilotItem(n);
        const unreadClass = n.read ? '' : 'unread';
        const prioClass = n.priority === 'urgent' ? 'is-urgent' : '';
        const phiBadge = this._composeAuthorizedPatientLabel(n);
        const modMap = {
            approval: 'Duyệt mổ',
            robot: 'Robot',
            schedule: 'Lịch tuần',
            surgery: 'Lịch mổ',
            shcm_plan: 'SHCM & KH',
            task: 'Công việc',
            system: 'Hệ thống',
        };
        const modLabel = modMap[n.module] || 'Thông báo';
        const canAcceptTask = n.module === 'task' && n.type === 'task_assigned' && !n.read;
        const escMsg = Utils.escapeHtml(n.message || n.title || '');
        const escPhi = phiBadge ? `<span class="notif-item-phi-chip">${Utils.escapeHtml(phiBadge)}</span>` : '';

        return `
        <div class="notif-item notif-v2-item ${unreadClass} ${prioClass}" data-notif-id="${n.id}" role="button" tabindex="0" onclick="Notifications.openNotif(${n.id})">
            <div class="notif-item-icon">${icon}</div>
            <div class="notif-item-content">
                <div class="notif-item-top-meta">
                    <span class="notif-item-cat">${Utils.escapeHtml(modLabel)}</span>
                    ${n.priority === 'urgent' ? '<span class="notif-urgent-tag">Khẩn</span>' : ''}
                    ${escPhi}
                </div>
                <div class="notif-item-msg">${escMsg}</div>
                <div class="notif-item-footer-row">
                    <span class="notif-item-time">${Utils.escapeHtml(this.timeAgo(n.createdAt))}</span>
                    ${canAcceptTask ? `<button type="button" class="notif-task-accept-btn" onclick="event.stopPropagation();Notifications.acceptTask(${n.id})">✅ Tiếp nhận</button>` : ''}
                </div>
            </div>
            ${!n.read ? '<div class="notif-item-dot" aria-label="Chưa đọc"></div>' : ''}
        </div>`;
    },

    // ===== DEVICE DETECTION & PUSH SETTINGS (A3, C8) =====
    _detectPlatformInfo() {
        const ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '';
        const isIOS = /iPhone|iPad|iPod/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1);
        const isAndroid = /Android/i.test(ua);
        const isStandalone = typeof window !== 'undefined' && (
            (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
            || Boolean(typeof navigator !== 'undefined' && navigator.standalone)
        );
        const pushApiSupported = typeof window !== 'undefined' && ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
        const permission = (typeof Notification !== 'undefined') ? Notification.permission : 'unsupported';
        return { isIOS, isAndroid, isStandalone, pushApiSupported, permission };
    },

    _detectDeviceLabel() {
        const info = this._detectPlatformInfo();
        if (info.isIOS) return { platform: 'ios_pwa', label: info.isStandalone ? 'iPhone/iPad PWA' : 'iPhone Safari' };
        if (info.isAndroid) return { platform: 'android', label: info.isStandalone ? 'Android PWA' : 'Android Chrome' };
        return { platform: 'desktop', label: 'Trình duyệt máy tính' };
    },

    _renderPilotSettingsHtml(unread) {
        const info = this._detectPlatformInfo();
        const prefs = this._pilotPrefs || {
            pushEnabled: true,
            quietEnabled: true,
            quietStart: '22:00',
            quietEnd: '06:30',
            modules: { approval: true, robot: true, schedule: true, surgery: true, shcm_plan: true, task: true },
        };
        const subs = this._pilotSubscriptions || [];
        const needIosInstall = info.isIOS && !info.isStandalone;

        let statusGuideHtml = '';
        if (needIosInstall) {
            statusGuideHtml = `
                <div class="notif-ios-guide">
                    <div class="notif-ios-guide-title">📱 Hướng dẫn bật thông báo trên iPhone / iPad (iOS &ge; 16.4)</div>
                    <ol class="notif-ios-steps">
                        <li>Chạm biểu tượng <strong>Chia sẻ (□↑)</strong> ở thanh dưới Safari.</li>
                        <li>Chọn <strong>Thêm vào Màn hình chính</strong> (<em>Add to Home Screen</em>).</li>
                        <li>Mở biểu tượng <strong>PTDTT</strong> vừa tạo ngoài Màn hình chính và bấm <strong>Bật thông báo</strong>.</li>
                    </ol>
                    <p class="notif-ios-note">
                        Lưu ý: Ứng dụng trên Màn hình chính đăng nhập riêng với Safari. Chính sách tự khóa sau 10 phút không hoạt động &amp; phiên 8 giờ vẫn giữ nguyên — thông báo màn hình khóa vẫn nhận bình thường và chạm vào sẽ mở lại đúng ca sau khi đăng nhập.
                    </p>
                </div>
            `;
        } else {
            const permText = info.permission === 'granted'
                ? '✅ Trình duyệt đã cấp quyền thông báo'
                : info.permission === 'denied'
                    ? '🚫 Trình duyệt đang chặn thông báo — vui lòng mở Cài đặt trình duyệt để cấp lại quyền.'
                    : '🔔 Thiết bị sẵn sàng bật thông báo dạng App.';
            statusGuideHtml = `
                <div class="notif-push-status-card">
                    <div class="notif-push-status-text">${permText}</div>
                    <div class="notif-push-btn-row">
                        ${info.permission !== 'denied' ? `<button type="button" class="btn btn-primary notif-action-btn" onclick="Notifications.enablePushOnCurrentDevice()">🔔 Bật thông báo trên máy này</button>` : ''}
                        <button type="button" class="btn btn-secondary notif-action-btn" onclick="Notifications.sendTestPush()">📲 Gửi thử về máy này</button>
                    </div>
                    ${info.isIOS ? `<p class="notif-ios-note">Lưu ý iOS: Ứng dụng Màn hình chính đăng nhập riêng với Safari; thông báo đã đọc trên máy khác sẽ tự dọn khi mở lại app.</p>` : ''}
                </div>
            `;
        }

        const modRows = [
            ['approval', '📋 Duyệt mổ tại khoa'],
            ['robot', '🤖 Điều phối Robot & Phụ mổ'],
            ['schedule', '📅 Lịch phân công tuần'],
            ['surgery', '🔪 Danh sách ca mổ tuần'],
            ['shcm_plan', '🎓 SHCM & Kế hoạch tháng'],
            ['task', '✅ Công việc được giao'],
        ];

        return `
            <div class="notif-drawer-header">
                <div class="notif-drawer-title-row">
                    <button type="button" class="notif-icon-btn" title="Quay lại danh sách" aria-label="Quay lại" onclick="Notifications._switchPilotView('feed')">←</button>
                    <span class="notif-drawer-title">⚙️ Cài đặt Push (${unread})</span>
                </div>
                <div class="notif-drawer-actions">
                    <button type="button" class="notif-icon-btn" title="Đóng" aria-label="Đóng" onclick="Notifications.closePanel()">✕</button>
                </div>
            </div>
            <div class="notif-drawer-body notif-settings-body">
                ${statusGuideHtml}
                <div class="notif-settings-section">
                    <div class="notif-settings-heading">Tùy chọn nhận tin cá nhân</div>
                    <label class="notif-toggle-row">
                        <span>Bật đẩy thông báo (Web Push)</span>
                        <input type="checkbox" ${prefs.pushEnabled ? 'checked' : ''} onchange="Notifications.updatePilotPref('pushEnabled', this.checked)">
                    </label>
                    <label class="notif-toggle-row">
                        <span>Giờ yên tĩnh (${Utils.escapeHtml(prefs.quietStart || '22:00')}–${Utils.escapeHtml(prefs.quietEnd || '06:30')}, chỉ tin Khẩn xuyên giờ)</span>
                        <input type="checkbox" ${prefs.quietEnabled ? 'checked' : ''} onchange="Notifications.updatePilotPref('quietEnabled', this.checked)">
                    </label>
                    ${modRows.map(([k, lbl]) => `
                        <label class="notif-toggle-row">
                            <span>${lbl}</span>
                            <input type="checkbox" ${prefs.modules?.[k] !== false ? 'checked' : ''} onchange="Notifications.updatePilotModulePref('${k}', this.checked)">
                        </label>
                    `).join('')}
                </div>
                <div class="notif-settings-section">
                    <div class="notif-settings-heading">Thiết bị đang nhận thông báo (${subs.length})</div>
                    ${subs.length > 0 ? subs.map(s => `
                        <div class="notif-device-row">
                            <div class="notif-device-meta">
                                <div class="notif-device-name">${Utils.escapeHtml(s.userAgentLabel || s.platform)}</div>
                                <div class="notif-device-time">Đăng ký: ${Utils.escapeHtml(this.timeAgo(s.createdAt))}</div>
                            </div>
                            <button type="button" class="notif-device-remove-btn" onclick="Notifications.removeDeviceSubscription(${s.id})">Gỡ</button>
                        </div>
                    `).join('') : '<div class="notif-device-empty">Chưa có thiết bị nào được kích hoạt Push.</div>'}
                </div>
            </div>
        `;
    },

    _urlBase64ToUint8Array(base64String) {
        const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
        const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
        const rawData = atob(base64);
        const outputArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; ++i) {
            outputArray[i] = rawData.charCodeAt(i);
        }
        return outputArray;
    },

    async enablePushOnCurrentDevice() {
        if (!this.isPilotUser()) return { ok: false, error: 'pilot_only' };
        const info = this._detectPlatformInfo();
        if (info.isIOS && !info.isStandalone) {
            if (typeof Toast !== 'undefined') Toast.info('Trên iPhone, vui lòng Thêm vào Màn hình chính trước rồi mở lại icon PTDTT.');
            this._switchPilotView('settings');
            return { ok: false, error: 'ios_requires_standalone' };
        }
        if (!info.pushApiSupported) {
            if (typeof Toast !== 'undefined') Toast.warning('Trình duyệt hiện tại không hỗ trợ Web Push.');
            return { ok: false, error: 'unsupported' };
        }

        try {
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') {
                if (typeof Toast !== 'undefined') Toast.warning('Bạn chưa cấp quyền hiển thị thông báo trên thiết bị này.');
                if (this._panelOpen && this._pilotView === 'settings') this._renderPilotDrawerBody();
                return { ok: false, error: 'permission_denied' };
            }

            if (!this._pilotVapidKey) {
                const keyRes = await this._apiJson('/api/notifications/push/vapid-public-key');
                if (keyRes && keyRes.ok && keyRes.data) {
                    this._pilotVapidKey = String(keyRes.data.publicKey || '');
                    this._pilotPushAvailable = Boolean(keyRes.data.pushAvailable);
                }
            }
            if (!this._pilotVapidKey) {
                if (typeof Toast !== 'undefined') Toast.warning('Máy chủ chưa cấu hình khóa VAPID.');
                return { ok: false, error: 'missing_vapid' };
            }

            const reg = await navigator.serviceWorker.ready;
            let sub = await reg.pushManager.getSubscription();
            if (!sub) {
                sub = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: this._urlBase64ToUint8Array(this._pilotVapidKey),
                });
            }
            const subJson = sub.toJSON ? sub.toJSON() : JSON.parse(JSON.stringify(sub));
            this._currentEndpoint = String(subJson.endpoint || '');
            const dev = this._detectDeviceLabel();
            const res = await this._apiJson('/api/notifications/push/subscribe', {
                method: 'POST',
                body: {
                    subscription: subJson,
                    platform: dev.platform,
                    userAgentLabel: dev.label,
                },
            });
            if (res && res.ok) {
                try { localStorage.setItem('ptdtt_notif_onboard_dismissed', String(Date.now())); } catch (_) {}
                document.getElementById('notif-pilot-onboarding')?.remove();
                if (typeof Toast !== 'undefined') Toast.show('✅ Đã bật thông báo cho thiết bị này!', 'success');
                await this._loadPilotSettingsData();
                return { ok: true, subscription: res.data?.subscription };
            }
            if (typeof Toast !== 'undefined') Toast.show('Không thể lưu đăng ký Push lên máy chủ.', 'error');
            return { ok: false, error: 'server_rejected' };
        } catch (err) {
            console.warn('[Notif] enablePush error:', err);
            if (typeof Toast !== 'undefined') Toast.show('Lỗi khi bật thông báo: ' + (err?.message || 'Thử lại sau'), 'error');
            return { ok: false, error: err?.message || 'error' };
        }
    },

    async unregisterCurrentDevicePush(opts = {}) {
        // A1 & A3: Called ONLY when user explicitly clicks Logout button!
        const token = opts.token || (typeof Auth !== 'undefined' ? Auth.getToken() : null);
        if (!token) return false;
        let endpoint = this._currentEndpoint || '';
        let activeSub = null;
        try {
            if (typeof navigator !== 'undefined' && navigator.serviceWorker && typeof navigator.serviceWorker.getRegistration === 'function') {
                const reg = await Promise.race([
                    navigator.serviceWorker.getRegistration('/'),
                    new Promise(r => setTimeout(() => r(null), 400)),
                ]);
                if (reg && reg.pushManager && typeof reg.pushManager.getSubscription === 'function') {
                    activeSub = await Promise.race([
                        reg.pushManager.getSubscription(),
                        new Promise(r => setTimeout(() => r(null), 400)),
                    ]);
                    if (activeSub && activeSub.endpoint) {
                        endpoint = activeSub.endpoint;
                    }
                }
            }
        } catch (_) {}

        if (!endpoint) return false;
        const res = await this._apiJson('/api/notifications/push/subscription', {
            method: 'DELETE',
            body: { endpoint },
            tokenOverride: token,
            keepalive: true,
        });
        try {
            if (activeSub && typeof activeSub.unsubscribe === 'function') {
                await activeSub.unsubscribe();
            }
        } catch (_) {}
        this._currentEndpoint = '';
        return Boolean(res && res.ok);
    },

    async removeDeviceSubscription(subId) {
        const res = await this._apiJson('/api/notifications/push/subscription', {
            method: 'DELETE',
            body: { id: subId },
        });
        if (res && res.ok) {
            if (typeof Toast !== 'undefined') Toast.show('Đã gỡ thiết bị khỏi danh sách nhận thông báo.', 'success');
            await this._loadPilotSettingsData();
        }
    },

    async sendTestPush() {
        const res = await this._apiJson('/api/notifications/push/test', { method: 'POST', body: {} });
        if (!res || !res.ok || !res.data) {
            if (typeof Toast !== 'undefined') Toast.show('Không thể gửi thông báo thử.', 'error');
            return null;
        }
        const sent = Number(res.data.sentCount || 0);
        if (sent > 0) {
            if (typeof Toast !== 'undefined') Toast.show(`📲 Đã gửi thông báo thử tới ${sent} thiết bị!`, 'success');
        } else {
            if (typeof Toast !== 'undefined') Toast.info(res.data.message || 'Chưa có thiết bị nào bật Push.');
        }
        await this.syncPilotForeground({ force: true, reason: 'test_push' });
        return res.data;
    },

    async updatePilotPref(key, value) {
        const body = { [key]: Boolean(value) };
        const res = await this._apiJson('/api/notifications/prefs', { method: 'PUT', body });
        if (res && res.ok && res.data?.prefs) {
            this._pilotPrefs = res.data.prefs;
            if (typeof Toast !== 'undefined') Toast.show('Đã lưu cài đặt thông báo.', 'success');
        }
    },

    async updatePilotModulePref(modKey, value) {
        const curMods = Object.assign({}, (this._pilotPrefs && this._pilotPrefs.modules) || { approval: true, robot: true, schedule: true, surgery: true, shcm_plan: true, task: true });
        curMods[modKey] = Boolean(value);
        const res = await this._apiJson('/api/notifications/prefs', { method: 'PUT', body: { modules: curMods } });
        if (res && res.ok && res.data?.prefs) {
            this._pilotPrefs = res.data.prefs;
            if (typeof Toast !== 'undefined') Toast.show('Đã cập nhật nhóm thông báo.', 'success');
        }
    },

    // ===== PILOT 1-TIME ONBOARDING STRIP (F3, C8) =====
    maybeRenderOnboardingBanner() {
        if (!this.isPilotUser()) return;
        const existing = document.getElementById('notif-pilot-onboarding');
        if (existing) existing.remove();
        const info = this._detectPlatformInfo();
        if (info.permission === 'granted' || info.permission === 'denied') return;
        try {
            const dismissedAt = Number(localStorage.getItem('ptdtt_notif_onboard_dismissed') || 0);
            if (dismissedAt && (Date.now() - dismissedAt) < 7 * 86400000) return;
        } catch (_) {}

        const host = document.getElementById('main-content');
        if (!host) return;
        const bar = document.createElement('div');
        bar.id = 'notif-pilot-onboarding';
        bar.className = 'notif-pilot-onboarding';
        const isIosInstall = info.isIOS && !info.isStandalone;
        bar.innerHTML = `
            <div class="notif-onboard-text">
                <strong>🔔 Thử nghiệm Thông báo Điện thoại (Pilot):</strong>
                ${isIosInstall
                    ? 'Trên iPhone, bấm Chia sẻ (□↑) → Thêm vào Màn hình chính để nhận thông báo như App.'
                    : 'Bật thông báo đẩy để nhận tin duyệt mổ, điều phối Robot & công việc ngay trên máy.'}
            </div>
            <div class="notif-onboard-actions">
                <button type="button" class="btn btn-primary notif-onboard-btn" onclick="${isIosInstall ? `Notifications._openPilotDrawer();Notifications._switchPilotView('settings')` : `Notifications.enablePushOnCurrentDevice()`}">
                    ${isIosInstall ? '📱 Xem 3 bước cài' : '🔔 Bật ngay'}
                </button>
                <button type="button" class="notif-onboard-close" aria-label="Ẩn gợi ý 7 ngày" onclick="Notifications.dismissOnboardingBanner()">✕</button>
            </div>
        `;
        host.prepend(bar);
    },

    dismissOnboardingBanner() {
        try { localStorage.setItem('ptdtt_notif_onboard_dismissed', String(Date.now())); } catch (_) {}
        document.getElementById('notif-pilot-onboarding')?.remove();
    },

    // ===== LEGACY ITEM RENDER + DEEP LINK NAVIGATION (A1, B2) =====
    renderNotifItem(n) {
        const timeAgo = this.timeAgo(n.createdAt);
        const isAssigned = n.type === 'task_assigned';
        const isApproval = n.sourceType === 'surgery_approval';
        const isRobot = n.sourceType === 'robot_coordination';
        let icon = isAssigned ? '📋' : n.type === 'task_completed' ? '🎉' : '✅';
        if (isApproval) {
            const map = {
                surgery_approved: '✅',
                surgery_approved_with_exception: '⚡',
                surgery_emergency_exception: '⚡',
                surgery_returned_for_revision: '↩️',
                surgery_post_approval_hold: '⏸️',
                surgery_revoked: '🚫',
                surgery_preapproved: '☑️',
                surgery_ready_for_attending: '🩺',
                surgery_submitted: '🚀'
            };
            icon = map[n.type] || '📋';
        } else if (isRobot) {
            const rbtMap = {
                robot_consult_requested: '📥',
                robot_consult_scheduled: '📅',
                robot_consult_decided: '🩺',
                robot_readmit_reminder: '🏠'
            };
            icon = rbtMap[n.type] || '🤖';
        }
        const unreadClass = n.read ? '' : 'unread';
        const safeMsg = (isApproval || isRobot) ? Utils.escapeHtml(n.message || '') : n.message;
        const safeCat = (isApproval || isRobot) ? Utils.escapeHtml(n.category || '') : n.category;

        return `
        <div class="notif-item ${unreadClass}" role="button" tabindex="0" onclick="Notifications.openNotif(${n.id})">
            <div class="notif-item-icon">${icon}</div>
            <div class="notif-item-content">
                <div class="notif-item-msg">${safeMsg}</div>
                ${safeCat ? `<span class="notif-item-cat">${safeCat}</span>` : ''}
                <div class="notif-item-time">${timeAgo}</div>
            </div>
            ${!n.read && (isAssigned || isApproval || isRobot) ? '<div class="notif-item-dot"></div>' : ''}
        </div>`;
    },

    _navigateForNotification(notif) {
        if (!notif) return;
        if (notif.module === 'robot' || notif.sourceType === 'robot_coordination') {
            if (typeof RobotSchedulePage !== 'undefined' && typeof RobotSchedulePage.openFromWeeklySchedule === 'function') {
                RobotSchedulePage.openFromWeeklySchedule(notif.robotCaseCode || '');
            } else if (typeof App !== 'undefined' && typeof App.navigate === 'function') {
                App.navigate('robot-schedule');
            }
            return;
        }
        if (notif.module === 'approval' || notif.sourceType === 'surgery_approval') {
            if (typeof SurgeryApprovalPage !== 'undefined' && SurgeryApprovalPage.isFeatureVisibleForCurrentUser()) {
                App.navigate('surgery-approval');
                if (notif.surgeryId) {
                    setTimeout(() => SurgeryApprovalPage.openCaseModal(notif.surgeryId, { notifType: notif.type || '' }), 60);
                }
            }
            return;
        }
        if (notif.type === 'task_assigned' && !notif.read) {
            const task = Store.getById('tasks', notif.taskId);
            const cat = task ? (TASK_CATEGORIES[task.category] || TASK_CATEGORIES.other) : null;
            const priorityLabel = task ? Utils.priorityLabel(task.priority) : '';
            const deadlineText = task?.deadline ? Utils.formatDateShort(task.deadline) : '—';

            Modal.open('📋 Công việc mới', `
                <div class="notif-accept-modal">
                    <div class="notif-accept-header">
                        <span class="notif-accept-badge">${cat ? cat.icon + ' ' + cat.label : ''}</span>
                        <span class="badge ${task ? Utils.priorityBadge(task.priority) : ''}">${priorityLabel}</span>
                    </div>
                    <h3 class="notif-accept-title">${Utils.escapeHtml(task?.title || notif.message || '')}</h3>
                    ${task?.desc ? `<p class="notif-accept-desc">${Utils.escapeHtml(task.desc)}</p>` : ''}
                    <div class="notif-accept-meta">
                        <div><strong>Người giao:</strong> ${Utils.escapeHtml(Utils.getStaffName(notif.fromStaffId) || '')}</div>
                        <div><strong>Deadline:</strong> ${Utils.escapeHtml(deadlineText)}</div>
                        ${task?.startDate ? `<div><strong>Ngày giao:</strong> ${Utils.escapeHtml(Utils.formatDateShort(task.startDate))}</div>` : ''}
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" onclick="Notifications.markRead(${notif.id});Modal.close()">Để sau</button>
                        <button type="button" class="btn btn-primary" onclick="Notifications.acceptTask(${notif.id})">
                            ✅ Tiếp nhận công việc
                        </button>
                    </div>
                </div>
            `);
            return;
        }
        const ref = notif.deepLinkRef || {};
        if (notif.module === 'schedule') {
            if (typeof App !== 'undefined' && typeof App.navigate === 'function') {
                Promise.resolve(App.navigate('schedule')).then(() => {
                    if (typeof SchedulePage !== 'undefined' && typeof SchedulePage.jumpToWeekKey === 'function') {
                        SchedulePage.jumpToWeekKey(ref.weekKey || ref.date || '', ref.date || null);
                    }
                });
            }
            return;
        }
        if (notif.module === 'surgery') {
            if (typeof App !== 'undefined' && typeof App.navigate === 'function') {
                Promise.resolve(App.navigate('surgery')).then(() => {
                    const dStr = ref.surgeryDate || ref.date || '';
                    if (typeof SurgeryPage !== 'undefined') {
                        if (typeof SurgeryPage.jumpToDate === 'function' && dStr) {
                            SurgeryPage.jumpToDate(dStr);
                        } else if (typeof SurgeryPage._jumpToDate === 'function' && dStr) {
                            SurgeryPage._jumpToDate(dStr);
                        }
                    }
                });
            }
            return;
        }
        if (notif.module === 'shcm_plan') {
            const nt = String(notif.type || ref.notifType || '');
            const isShcm = nt.startsWith('shcm_') || nt.startsWith('reminder_shcm') || Boolean(ref.shcmId);
            if (typeof App !== 'undefined' && typeof App.navigate === 'function') {
                if (isShcm) {
                    Promise.resolve(App.navigate('research'));
                } else {
                    Promise.resolve(App.navigate('plans')).then(() => {
                        const dStr = ref.date || '';
                        if (typeof PlansPage !== 'undefined' && typeof PlansPage.jumpToDate === 'function' && dStr) {
                            PlansPage.jumpToDate(dStr);
                        }
                    });
                }
            }
            return;
        }
        const targetTab = notif.deepLinkTab || (notif.module === 'task' ? 'dashboard' : 'plans');
        if (typeof App !== 'undefined' && typeof App.navigate === 'function') {
            App.navigate(targetTab);
        }
    },

    openNotif(notifId) {
        const pilot = this.isPilotUser();
        const notif = pilot
            ? (this._pilotItems.find(n => n.id === notifId) || this.getAll().find(n => n.id === notifId))
            : this.getAll().find(n => n.id === notifId);
        if (!notif) return;

        this.closePanel();

        if (notif.type === 'task_assigned' && !notif.read) {
            this._navigateForNotification(notif);
            return;
        }
        this.markRead(notifId);
        this._navigateForNotification(notif);
    },

    async consumePendingDeepLink(explicitLink = null) {
        if (!this.isPilotUser()) return false;
        let dl = explicitLink;
        if (!dl && typeof sessionStorage !== 'undefined') {
            try {
                const raw = sessionStorage.getItem('ptdtt_pending_notif_deeplink');
                if (raw) {
                    sessionStorage.removeItem('ptdtt_pending_notif_deeplink');
                    const parsed = JSON.parse(raw);
                    if (parsed && parsed.notifId && (Date.now() - Number(parsed.ts || 0)) <= 60 * 60 * 1000) {
                        dl = parsed;
                    }
                }
            } catch (_) {}
        }
        if (!dl || !dl.notifId) return false;
        const res = await this._apiJson(`/api/notifications/v2/${encodeURIComponent(dl.notifId)}`);
        if (!res || !res.ok || !res.data || !res.data.item) return false;
        const item = res.data.item;
        if (item.type !== 'task_assigned' || item.read) {
            this.markRead(item.id);
        }
        this._navigateForNotification(item);
        return true;
    },

    // ===== BELL UPDATE =====
    updateBell() {
        const count = this.getUnreadCount();
        document.querySelectorAll('.notif-bell-btn').forEach(btn => {
            let badge = btn.querySelector('.notif-badge');
            if (count > 0) {
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'notif-badge';
                    btn.appendChild(badge);
                }
                badge.textContent = count > 9 ? '9+' : count;
                btn.classList.add('has-notif');
            } else {
                if (badge) badge.remove();
                btn.classList.remove('has-notif');
            }
        });

        if (this.isPilotUser() && this._panelOpen && this._pilotView === 'feed') {
            this._renderPilotDrawerBody();
            return;
        }

        if (!this.isPilotUser() && this._panelOpen) {
            const panel = document.getElementById('notif-panel');
            if (panel) {
                const body = panel.querySelector('.notif-panel-body');
                if (body) {
                    const notifications = this.getForCurrentUser()
                        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
                        .slice(0, 20);
                    body.innerHTML = notifications.length > 0
                        ? notifications.map(n => this.renderNotifItem(n)).join('')
                        : '<div class="notif-empty">Không có thông báo</div>';
                }
            }
        }
    },

    // ===== FOREGROUND & SW LIFECYCLE (Zero duplicate 15s HTTP poll — C4) =====
    startPolling() {
        this._pollingActive = true;
        if (this._pollInterval) {
            clearInterval(this._pollInterval);
            this._pollInterval = null;
        }

        if (typeof document !== 'undefined' && !this._visibilityHandler) {
            this._visibilityHandler = () => {
                if (!document.hidden && this._pollingActive && (Date.now() - (this._lastBellSyncAt || 0) >= 5000)) {
                    this._lastBellSyncAt = Date.now();
                    this.updateBell();
                    if (this.isPilotUser()) {
                        this.syncPilotForeground({ reason: 'visibility' });
                    }
                }
            };
            document.addEventListener('visibilitychange', this._visibilityHandler);
        }

        if (typeof window !== 'undefined' && !this._focusHandler) {
            this._focusHandler = () => {
                if (this._pollingActive && this.isPilotUser() && (Date.now() - (this._lastBellSyncAt || 0) >= 5000)) {
                    this._lastBellSyncAt = Date.now();
                    this.syncPilotForeground({ reason: 'focus' });
                }
            };
            window.addEventListener('focus', this._focusHandler);
        }

        if (typeof navigator !== 'undefined' && navigator.serviceWorker && !this._swMessageHandler) {
            this._swMessageHandler = (event) => {
                const data = (event && event.data) || {};
                if (data.type === 'PUSH_RECEIVED' && this.isPilotUser()) {
                    this.syncPilotForeground({ force: true, reason: 'sw_push' });
                } else if (data.type === 'NOTIFICATION_CLICK' && this.isPilotUser()) {
                    this.consumePendingDeepLink(data.deepLink || null);
                }
            };
            navigator.serviceWorker.addEventListener('message', this._swMessageHandler);
        }

        if (this.isPilotUser()) {
            this.syncPilotForeground({ force: true, reason: 'start' });
        }
    },

    stopPolling() {
        this._pollingActive = false;
        if (this._pollInterval) {
            clearInterval(this._pollInterval);
            this._pollInterval = null;
        }
        if (typeof document !== 'undefined' && this._visibilityHandler) {
            document.removeEventListener('visibilitychange', this._visibilityHandler);
            this._visibilityHandler = null;
        }
        if (typeof window !== 'undefined' && this._focusHandler) {
            window.removeEventListener('focus', this._focusHandler);
            this._focusHandler = null;
        }
        if (typeof navigator !== 'undefined' && navigator.serviceWorker && this._swMessageHandler) {
            navigator.serviceWorker.removeEventListener('message', this._swMessageHandler);
            this._swMessageHandler = null;
        }
        this.closePanel();
        document.getElementById('notif-pilot-onboarding')?.remove();
        this._pilotHydrated = false;
        this._pilotItems = [];
        this._pilotHasMore = false;
        this._pilotUnreadCount = 0;
        this._pilotNotifRev = 1;
        this._pilotSubscriptions = [];
        this._pilotPrefs = null;
        this._applyAppBadge(0);
    },

    // ===== HELPERS =====
    timeAgo(isoStr) {
        const diff = Date.now() - new Date(isoStr).getTime();
        const mins = Math.floor(diff / 60000);
        if (mins < 1) return 'Vừa xong';
        if (mins < 60) return `${mins} phút trước`;
        const hrs = Math.floor(mins / 60);
        if (hrs < 24) return `${hrs} giờ trước`;
        const days = Math.floor(hrs / 24);
        if (days < 7) return `${days} ngày trước`;
        return new Date(isoStr).toLocaleDateString('vi-VN');
    }
};
