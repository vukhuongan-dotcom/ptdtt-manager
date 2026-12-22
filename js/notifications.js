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
    _pilotFeedHydrated: false,
    _pilotItems: [],
    _pilotHasMore: false,
    _pilotUnreadCount: 0,
    _pilotNotifRev: 1,
    _pilotFilter: 'all',
    _pilotView: 'feed', // 'feed' | 'settings'
    _pilotPrefs: null,
    _pilotSubscriptions: [],
    _pilotSubscriptionsLoaded: false,
    _pilotVapidKey: '',
    _pilotPushAvailable: false,
    _pilotSyncPromise: null,
    _currentEndpoint: '',
    _lastClearedNotifRev: 0,
    _lastTestPushResult: null,
    _lastSwPushError: null,
    _diagSnapshot: null,
    _maxSeenPilotNotifId: 0,
    _audioUnlocked: false,
    _alertAudioEl: null,
    _audioCtx: null,
    _lastSoundPlayedAt: 0,
    _lastResubCheckAt: 0,
    _swControllerHandler: null,
    _audioUnlockHandler: null,
    _delayedTestTimer: null,
    _delayedTestRemaining: 0,
    _activeMultiNotif: null,
    _activeMultiItems: [],
    _visitedMultiKeys: new Set(),
    _unreadQueueBarArmed: false,
    _unreadQueueBarDismissed: false,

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
            category: cat.label,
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
            Toast.show('Đã tiếp nhận công việc.', 'success');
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
                if (typeof Store.clearEtag === 'function') Store.clearEtag();
                else Store._lastEtag = null;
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

    _isNotificationFreshForSound(item, serverNowMs) {
        if (!item) return false;
        const rawTs = item.createdAt || item.created_at || '';
        const createdMs = Date.parse(rawTs);
        if (!Number.isFinite(createdMs)) return false;
        const refNow = Number.isFinite(serverNowMs) ? serverNowMs : Date.now();
        const ageMs = refNow - createdMs;
        return ageMs >= -30000 && ageMs <= 15000;
    },

    async syncPilotForeground(opts = {}) {
        if (!this.isPilotUser()) return null;
        if (this._pilotSyncPromise && !opts.force) return this._pilotSyncPromise;
        const req = (async () => {
            const wasFeedHydrated = Boolean(this._pilotFeedHydrated);
            const prevMaxId = Number(this._maxSeenPilotNotifId || 0);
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
            if (d.prefs) {
                this._pilotPrefs = d.prefs;
                if (typeof d.prefs.inAppSoundEnabled === 'boolean') {
                    this._persistSoundPrefLocal(d.prefs.inAppSoundEnabled);
                }
            }

            const serverNowMs = d.serverTime ? Date.parse(d.serverTime) : NaN;
            const canChimeHere = (
                wasFeedHydrated
                && prevMaxId > 0
                && opts.reason === 'heartbeat_rev'
                && (typeof document === 'undefined' || document.visibilityState === 'visible')
            );

            let maxIdInFeed = prevMaxId;
            let newestAlertPrio = null;
            this._pilotItems.forEach(item => {
                if (!item || item.id == null) return;
                const nid = Number(item.id);
                if (nid > maxIdInFeed) maxIdInFeed = nid;
                if (canChimeHere && nid > prevMaxId && !item.read && this._isNotificationFreshForSound(item, serverNowMs)) {
                    const p = String(item.priority || 'important').toLowerCase();
                    if (p === 'urgent') {
                        newestAlertPrio = 'urgent';
                    } else if (p === 'important' && newestAlertPrio !== 'urgent') {
                        newestAlertPrio = 'important';
                    }
                }
            });
            this._maxSeenPilotNotifId = maxIdInFeed;
            this._pilotFeedHydrated = true;
            if (newestAlertPrio) {
                this.playInAppAlertSound(newestAlertPrio);
            }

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
            if (opts.reason !== 'auto_resub') {
                this.ensurePilotPushSubscriptionSynced({ reason: opts.reason || 'sync' });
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
        return Utils.icon('bell', 20) || `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`;
    },

    renderBellButton(position) {
        const count = this.getUnreadCount();
        const id = position === 'mobile' ? 'notif-bell-mobile' : 'notif-bell-desktop';
        return `
        <button type="button" class="notif-bell-btn" id="${id}" aria-label="Thông báo" title="Thông báo" onclick="Notifications.togglePanel('${position}')">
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
                <span class="notif-panel-title">${Utils.icon('bell', 15)} Thông báo</span>
                <div style="display:flex;gap:6px">
                    ${readCount > 0 ? `<button type="button" class="notif-mark-all notif-delete-read" onclick="event.stopPropagation();Notifications.deleteRead()">${Utils.icon('trash', 14)} Xoá đã đọc</button>` : ''}
                    ${this.getUnreadCount() > 0 ? `<button type="button" class="notif-mark-all" onclick="event.stopPropagation();Notifications.markAllRead()">Đánh dấu đã đọc</button>` : ''}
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
        this._hideUnreadQueueBar();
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
            this._pilotSubscriptionsLoaded = true;
        }
        if (prefsRes && prefsRes.ok && prefsRes.data && prefsRes.data.prefs) {
            this._pilotPrefs = prefsRes.data.prefs;
            if (typeof prefsRes.data.prefs.inAppSoundEnabled === 'boolean') {
                this._persistSoundPrefLocal(prefsRes.data.prefs.inAppSoundEnabled);
            }
        }
        if (vapidRes && vapidRes.ok && vapidRes.data) {
            this._pilotVapidKey = String(vapidRes.data.publicKey || '');
            this._pilotPushAvailable = Boolean(vapidRes.data.pushAvailable);
        }
        await this.collectPushDiagnostics();
        if (this._panelOpen && this._pilotView === 'settings') {
            this._renderPilotDrawerBody();
        }
    },

    // ===== IN-APP ALERT SOUND (iOS Gesture Unlock + User Pref Default ON) =====
    _soundStorageKey() {
        const s = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        const uname = String((s && (s.username || s.staffId)) || 'user').trim().toLowerCase();
        return `ptdtt_notif_sound_${uname}`;
    },

    _persistSoundPrefLocal(enabled) {
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(this._soundStorageKey(), enabled ? '1' : '0');
            }
        } catch (_) {}
    },

    isInAppSoundEnabled() {
        if (this._pilotPrefs && typeof this._pilotPrefs.inAppSoundEnabled === 'boolean') {
            return this._pilotPrefs.inAppSoundEnabled;
        }
        try {
            if (typeof localStorage !== 'undefined') {
                const raw = localStorage.getItem(this._soundStorageKey());
                if (raw === '0') return false;
                if (raw === '1') return true;
            }
        } catch (_) {}
        return true;
    },

    _isAutomatedBrowser() {
        return typeof navigator !== 'undefined' && navigator.webdriver === true;
    },

    _bindAudioUnlockOnce() {
        if (this._isAutomatedBrowser() || typeof document === 'undefined' || this._audioUnlockHandler) return;
        const unlock = () => {
            this._unlockAudioContext();
            ['pointerdown', 'touchstart', 'click'].forEach(ev => {
                document.removeEventListener(ev, unlock, true);
            });
            this._audioUnlockHandler = null;
        };
        this._audioUnlockHandler = unlock;
        ['pointerdown', 'touchstart', 'click'].forEach(ev => {
            document.addEventListener(ev, unlock, { capture: true, passive: true });
        });
    },

    _alertAudioUrl() {
        const ver = (typeof window !== 'undefined' && window.SW_BUILD_VER)
            ? String(window.SW_BUILD_VER)
            : (typeof CLIENT_BUILD !== 'undefined' ? String(CLIENT_BUILD) : '');
        return '/sounds/notif-alert.wav' + (ver ? '?v=' + encodeURIComponent(ver) : '');
    },

    _unlockAudioContext() {
        if (this._isAutomatedBrowser()) return;
        try {
            if (typeof Audio !== 'undefined' && !this._alertAudioEl) {
                this._alertAudioEl = new Audio(this._alertAudioUrl());
                this._alertAudioEl.preload = 'auto';
                this._alertAudioEl.volume = 0.01;
                const p = this._alertAudioEl.play();
                if (p && typeof p.then === 'function') {
                    p.then(() => {
                        try {
                            this._alertAudioEl.pause();
                            this._alertAudioEl.currentTime = 0;
                            this._alertAudioEl.volume = 0.85;
                        } catch (_) {}
                    }).catch(() => {
                        try { this._alertAudioEl.volume = 0.85; } catch (_) {}
                    });
                }
            }
        } catch (_) {}
        try {
            const Ctx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
            if (Ctx && !this._audioCtx) {
                this._audioCtx = new Ctx();
            }
            if (this._audioCtx && this._audioCtx.state === 'suspended' && typeof this._audioCtx.resume === 'function') {
                this._audioCtx.resume().catch(() => {});
            }
        } catch (_) {}
        this._audioUnlocked = true;
    },

    _playWebAudioFallbackChime() {
        if (this._isAutomatedBrowser()) return false;
        try {
            const Ctx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
            if (!Ctx) return false;
            if (!this._audioCtx) this._audioCtx = new Ctx();
            const ctx = this._audioCtx;
            const scheduleOsc = (activeCtx) => {
                const t0 = activeCtx.currentTime;
                [[659.25, 0, 0.14], [880.0, 0.14, 0.22]].forEach(([freq, off, dur]) => {
                    const osc = activeCtx.createOscillator();
                    const gain = activeCtx.createGain();
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(freq, t0 + off);
                    gain.gain.setValueAtTime(0.001, t0 + off);
                    gain.gain.exponentialRampToValueAtTime(0.18, t0 + off + 0.015);
                    gain.gain.exponentialRampToValueAtTime(0.001, t0 + off + dur);
                    osc.connect(gain);
                    gain.connect(activeCtx.destination);
                    osc.start(t0 + off);
                    osc.stop(t0 + off + dur + 0.02);
                });
            };
            if (ctx.state === 'running') {
                scheduleOsc(ctx);
                return true;
            }
            if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
                const startedAt = Date.now();
                ctx.resume().then(() => {
                    if (
                        ctx.state === 'running'
                        && (Date.now() - startedAt) <= 300
                        && (typeof document === 'undefined' || document.visibilityState === 'visible')
                    ) {
                        scheduleOsc(ctx);
                    }
                }).catch(() => {});
                return false;
            }
            return false;
        } catch (_) {
            return false;
        }
    },

    playInAppAlertSound(priority = 'important', opts = {}) {
        if (this._isAutomatedBrowser()) return false;
        const force = Boolean(opts && opts.force);
        const normPrio = String(priority || 'important').toLowerCase();
        if (!force) {
            if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
            if (!this.isInAppSoundEnabled()) return false;
            if (normPrio !== 'urgent' && normPrio !== 'important') return false;
            if (Date.now() - Number(this._lastSoundPlayedAt || 0) < 1500) return false;
        }
        this._lastSoundPlayedAt = Date.now();
        this._lastSoundPlayPriority = normPrio;
        try {
            if (typeof Audio !== 'undefined') {
                if (!this._alertAudioEl) {
                    this._alertAudioEl = new Audio(this._alertAudioUrl());
                    this._alertAudioEl.preload = 'auto';
                }
                this._alertAudioEl.volume = 0.85;
                this._alertAudioEl.currentTime = 0;
                const p = this._alertAudioEl.play();
                if (p && typeof p.catch === 'function') {
                    p.catch(() => this._playWebAudioFallbackChime());
                }
                return true;
            }
        } catch (_) {}
        return this._playWebAudioFallbackChime();
    },

    // ===== PUSH DIAGNOSTICS & AUTO-RESUBSCRIBE (BUG-299) =====
    _uint8ArraysEqual(a, b) {
        if (!a || !b) return false;
        const ua = a instanceof Uint8Array ? a : new Uint8Array(a);
        const ub = b instanceof Uint8Array ? b : new Uint8Array(b);
        if (ua.length !== ub.length) return false;
        for (let i = 0; i < ua.length; i++) {
            if (ua[i] !== ub[i]) return false;
        }
        return true;
    },

    _hostFromUrl(rawUrl) {
        try {
            return new URL(String(rawUrl || '')).host || '';
        } catch (_) {
            return '';
        }
    },

    async collectPushDiagnostics() {
        const info = this._detectPlatformInfo();
        const expectedSwBuild = (typeof window !== 'undefined' && window.SW_BUILD_VER) ? String(window.SW_BUILD_VER) : '';
        let activeSwBuild = '';
        let waitingSwBuild = '';
        let hasLocalSub = false;
        let localEndpoint = '';
        let localEndpointHost = '';

        try {
            if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
                const ctrl = navigator.serviceWorker.controller;
                if (ctrl && typeof window !== 'undefined' && typeof window.__ptdttPingSw === 'function') {
                    const meta = await window.__ptdttPingSw(ctrl, 350);
                    if (meta && meta.build) activeSwBuild = String(meta.build);
                }
                let reg = null;
                if (typeof navigator.serviceWorker.getRegistration === 'function') {
                    reg = await Promise.race([
                        navigator.serviceWorker.getRegistration('/'),
                        new Promise(r => setTimeout(() => r(null), 500)),
                    ]);
                }
                if (reg && reg.waiting && typeof window !== 'undefined' && typeof window.__ptdttPingSw === 'function') {
                    const wMeta = await window.__ptdttPingSw(reg.waiting, 350);
                    waitingSwBuild = (wMeta && wMeta.build) ? String(wMeta.build) : 'waiting';
                }
                if (reg && reg.pushManager && typeof reg.pushManager.getSubscription === 'function') {
                    const sub = await Promise.race([
                        reg.pushManager.getSubscription(),
                        new Promise(r => setTimeout(() => r(null), 500)),
                    ]);
                    if (sub && sub.endpoint) {
                        hasLocalSub = true;
                        localEndpoint = String(sub.endpoint);
                        localEndpointHost = this._hostFromUrl(localEndpoint);
                        this._currentEndpoint = localEndpoint;
                    }
                }
            }
        } catch (_) {}

        const subs = Array.isArray(this._pilotSubscriptions) ? this._pilotSubscriptions : [];
        const registeredOnServer = Boolean(
            localEndpoint
            ? subs.some(s => s && s.endpoint === localEndpoint && s.active !== false)
            : (subs.length > 0 && hasLocalSub)
        );

        const snap = {
            permission: info.permission,
            isStandalone: info.isStandalone,
            isIOS: info.isIOS,
            pushApiSupported: info.pushApiSupported,
            expectedSwBuild,
            activeSwBuild,
            waitingSwBuild,
            hasLocalSub,
            localEndpointHost,
            registeredOnServer,
            serverSubCount: subs.length,
            pushAvailable: Boolean(this._pilotPushAvailable),
            lastTestResult: this._lastTestPushResult,
            lastSwError: this._lastSwPushError,
            checkedAt: new Date().toLocaleTimeString('vi-VN', { hour12: false }),
        };
        this._diagSnapshot = snap;
        return snap;
    },

    async refreshPushDiagnostics() {
        await this._loadPilotSettingsData();
        if (typeof Toast !== 'undefined') Toast.show('Đã kiểm tra lại trạng thái Push.', 'info');
        return this._diagSnapshot;
    },

    async activateWaitingSwNow() {
        if (typeof window !== 'undefined' && typeof window.__ptdttActivateWaitingSw === 'function') {
            return window.__ptdttActivateWaitingSw();
        }
        if (typeof location !== 'undefined') location.reload();
        return true;
    },

    async ensurePilotPushSubscriptionSynced(opts = {}) {
        const force = Boolean(opts && opts.force);
        if (!this.isPilotUser()) return { synced: false, reason: 'not_pilot' };
        const now = Date.now();
        if (!force && (now - Number(this._lastResubCheckAt || 0) < 30000)) {
            return { synced: false, reason: 'throttled' };
        }
        const info = this._detectPlatformInfo();
        if (!info.pushApiSupported || info.permission !== 'granted') {
            return { synced: false, reason: 'no_permission' };
        }
        if (this._pilotPrefs && this._pilotPrefs.pushEnabled === false) {
            return { synced: false, reason: 'pref_disabled' };
        }
        if (!this._pilotVapidKey || typeof navigator === 'undefined' || !navigator.serviceWorker) {
            return { synced: false, reason: 'missing_vapid_or_sw' };
        }
        this._lastResubCheckAt = now;

        try {
            const reg = await Promise.race([
                navigator.serviceWorker.ready,
                new Promise(r => setTimeout(() => r(null), 1200)),
            ]);
            if (!reg || !reg.pushManager) return { synced: false, reason: 'sw_not_ready' };

            const expectedKeyBytes = this._urlBase64ToUint8Array(this._pilotVapidKey);
            let sub = await reg.pushManager.getSubscription();
            let needsSubscribe = !sub;
            if (sub && sub.options && sub.options.applicationServerKey) {
                if (!this._uint8ArraysEqual(sub.options.applicationServerKey, expectedKeyBytes)) {
                    try { await sub.unsubscribe(); } catch (_) {}
                    sub = null;
                    needsSubscribe = true;
                }
            }

            if (needsSubscribe) {
                sub = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: expectedKeyBytes,
                });
            }

            const subJson = sub && (sub.toJSON ? sub.toJSON() : JSON.parse(JSON.stringify(sub)));
            if (!subJson || !subJson.endpoint) return { synced: false, reason: 'empty_sub' };
            this._currentEndpoint = String(subJson.endpoint);

            const onServer = this._pilotSubscriptionsLoaded
                && Array.isArray(this._pilotSubscriptions)
                && this._pilotSubscriptions.some(s => s && s.endpoint === subJson.endpoint);
            if (needsSubscribe || force || (this._pilotSubscriptionsLoaded && !onServer)) {
                const dev = this._detectDeviceLabel();
                const res = await this._apiJson('/api/notifications/push/subscribe', {
                    method: 'POST',
                    body: {
                        subscription: subJson,
                        platform: dev.platform,
                        userAgentLabel: dev.label,
                    },
                });
                return { synced: Boolean(res && res.ok), resubscribed: needsSubscribe, reason: needsSubscribe ? 'resubscribed' : 'resynced' };
            }
            return { synced: true, resubscribed: false, reason: 'already_synced' };
        } catch (err) {
            return { synced: false, reason: String((err && err.message) || 'error') };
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
            if (surg && surg.isTestSandboxCase) {
                surg = null;
            }
        }
        if (surg && surg.patientName) {
            return this._formatPatientInitials(surg.patientName, surg.birthYear);
        }
        if (n.robotCaseCode && typeof RobotSchedulePage !== 'undefined' && Array.isArray(RobotSchedulePage._bootstrap?.cases)) {
            const rc = RobotSchedulePage._bootstrap.cases.find(c => c && c.robotCaseCode === n.robotCaseCode);
            if (rc && !rc.isTestSandboxCase && rc.patientName) {
                return this._formatPatientInitials(rc.patientName, rc.birthYear);
            }
        }
        return '';
    },

    _iconForPilotItem(n) {
        if (n.module === 'approval') {
            const map = {
                surgery_approved: 'check-circle',
                surgery_approved_with_exception: 'zap',
                surgery_emergency_exception: 'zap',
                surgery_returned_for_revision: 'rotate-ccw',
                surgery_post_approval_hold: 'pause',
                surgery_revoked: 'ban',
                surgery_preapproved: 'check',
                surgery_ready_for_attending: 'stethoscope',
                surgery_submitted: 'send'
            };
            return Utils.icon(map[n.type] || 'clipboard', 16);
        }
        if (n.module === 'robot') {
            const rbtMap = {
                robot_consult_requested: 'inbox',
                robot_consult_scheduled: 'calendar',
                robot_consult_decided: 'stethoscope',
                robot_readmit_reminder: 'building',
                robot_assistants_reset: 'alert-triangle',
                robot_assistants_assigned: 'bot'
            };
            return Utils.icon(rbtMap[n.type] || 'bot', 16);
        }
        if (n.module === 'task') {
            if (n.type === 'task_completed') return Utils.icon('award', 16);
            if (n.type === 'task_accepted') return Utils.icon('check-circle', 16);
            return Utils.icon('clipboard', 16);
        }
        if (n.module === 'schedule') {
            return Utils.icon(n.type === 'reminder_tomorrow_digest' ? 'moon' : 'calendar', 16);
        }
        if (n.module === 'surgery') {
            if (n.type === 'surgery_case_cancelled') return Utils.icon('x-circle', 16);
            if (n.type === 'surgery_case_restored') return Utils.icon('recycle', 16);
            if (n.type === 'surgery_case_unassigned') return Utils.icon('refresh', 16);
            return Utils.icon('activity', 16);
        }
        if (n.module === 'shcm_plan') {
            if (String(n.type || '').includes('t60')) return Utils.icon('clock', 16);
            if (String(n.type || '').startsWith('shcm_') || String(n.type || '').startsWith('reminder_shcm')) return Utils.icon('graduation-cap', 16);
            if (String(n.type || '').includes('cancelled')) return Utils.icon('ban', 16);
            return Utils.icon('calendar', 16);
        }
        return Utils.icon('bell', 16);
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
            ['urgent', `${Utils.icon('alert-triangle', 13)} Khẩn`],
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

        const hasBulkActions = (unread > 0) || hasRead;
        inner.innerHTML = `
            <div class="notif-drawer-header notif-drawer-header--feed ${hasBulkActions ? 'notif-drawer-header--with-bulk' : ''}">
                <div class="notif-drawer-header-top">
                    <div class="notif-drawer-title-row">
                        <span class="notif-drawer-title">${Utils.icon('bell', 16)} Thông báo</span>
                        <span class="notif-pilot-pill">Pilot</span>
                        ${unread > 0 ? `<span class="notif-unread-pill">${unread} mới</span>` : ''}
                    </div>
                    <div class="notif-drawer-actions">
                        <button type="button" class="notif-icon-btn" title="Cài đặt Push & Thiết bị" aria-label="Cài đặt Push" onclick="Notifications._switchPilotView('settings')">${Utils.icon('settings', 16)}</button>
                        <button type="button" class="notif-icon-btn" title="Đóng" aria-label="Đóng" onclick="Notifications.closePanel()">${Utils.icon('x', 16)}</button>
                    </div>
                </div>
                ${hasBulkActions ? `
                <div class="notif-drawer-bulk-actions">
                    ${unread > 0 ? `<button type="button" class="notif-text-btn" onclick="Notifications.markAllRead()">${Utils.icon('check', 14)} Đọc hết</button>` : ''}
                    ${hasRead ? `<button type="button" class="notif-text-btn notif-text-danger" onclick="Notifications.deleteRead()">${Utils.icon('trash', 14)} Xoá đã đọc</button>` : ''}
                </div>` : ''}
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
        const multiItems = this._extractNotificationActionItems(n);
        const multiChipHtml = multiItems.length >= 2
            ? `<span class="notif-multi-count-chip">${Utils.icon('list', 13)} ${multiItems.length} đầu việc · Xem tất cả</span>`
            : '';
        const escMsg = Utils.escapeHtml(n.message || n.title || '');
        const escPhi = phiBadge ? `<span class="notif-item-phi-chip">${Utils.escapeHtml(phiBadge)}</span>` : '';

        return `
        <div class="notif-item notif-v2-item ${unreadClass} ${prioClass}" data-notif-id="${n.id}" role="button" tabindex="0" onclick="Notifications.openNotif(${n.id})">
            <div class="notif-item-icon">${icon}</div>
            <div class="notif-item-content">
                <div class="notif-item-top-meta">
                    <span class="notif-item-cat">${Utils.escapeHtml(modLabel)}</span>
                    ${n.priority === 'urgent' ? '<span class="notif-urgent-tag">Khẩn</span>' : ''}
                    ${multiChipHtml}
                    ${escPhi}
                </div>
                <div class="notif-item-msg">${escMsg}</div>
                <div class="notif-item-footer-row">
                    <span class="notif-item-time">${Utils.escapeHtml(this.timeAgo(n.createdAt))}</span>
                    ${canAcceptTask ? `<button type="button" class="notif-task-accept-btn" onclick="event.stopPropagation();Notifications.acceptTask(${n.id})">${Utils.icon('check-circle', 14)} Tiếp nhận</button>` : ''}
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

    _renderDiagnosticsCardHtml(info) {
        const d = this._diagSnapshot || {};
        const permVal = d.permission || info.permission;
        const permBadge = permVal === 'granted'
            ? '<span class="notif-diag-pill is-ok">granted (Đã cấp)</span>'
            : permVal === 'denied'
                ? '<span class="notif-diag-pill is-err">denied (Đang chặn)</span>'
                : `<span class="notif-diag-pill is-warn">${Utils.escapeHtml(permVal || 'default')}</span>`;
        const standaloneVal = (d.isStandalone != null ? d.isStandalone : info.isStandalone);
        const modeBadge = standaloneVal
            ? '<span class="notif-diag-pill is-ok">standalone (Màn hình chính)</span>'
            : '<span class="notif-diag-pill is-warn">Trình duyệt (chưa mở từ icon)</span>';
        const expBuild = d.expectedSwBuild || (typeof window !== 'undefined' && window.SW_BUILD_VER) || '';
        const actBuild = d.activeSwBuild || '';
        const waitBuild = d.waitingSwBuild || '';
        const swMismatch = Boolean((actBuild && expBuild && actBuild !== expBuild) || waitBuild);
        const swText = actBuild
            ? `${actBuild}${expBuild ? ` / chuẩn ${expBuild}` : ''}${waitBuild ? ` (chờ: ${waitBuild})` : ''}`
            : 'Chưa có SW điều khiển';
        const swBadge = (!actBuild || swMismatch)
            ? `<span class="notif-diag-pill is-warn">${Utils.escapeHtml(swText)}</span>`
            : `<span class="notif-diag-pill is-ok">${Utils.escapeHtml(swText)}</span>`;

        let subBadge = '<span class="notif-diag-pill is-warn">Chưa có trên máy này</span>';
        if (d.hasLocalSub) {
            const hostTxt = d.localEndpointHost || 'webpush';
            const syncTxt = d.registeredOnServer ? 'đã khớp máy chủ' : 'chờ đồng bộ máy chủ';
            subBadge = `<span class="notif-diag-pill ${d.registeredOnServer ? 'is-ok' : 'is-warn'}">Có (${Utils.escapeHtml(hostTxt)} · ${syncTxt})</span>`;
        }
        const srvBadge = (d.pushAvailable != null ? d.pushAvailable : this._pilotPushAvailable)
            ? '<span class="notif-diag-pill is-ok">Sẵn sàng (VAPID OK)</span>'
            : '<span class="notif-diag-pill is-err">Chưa sẵn sàng (unavailable)</span>';

        const lr = this._lastTestPushResult;
        let testText = 'Chưa gửi thử trong phiên này';
        let testCls = 'is-warn';
        if (lr) {
            const st = String(lr.status || '');
            const code = lr.httpStatus ? ` (HTTP ${lr.httpStatus})` : '';
            const curNote = lr.currentDeviceResult && lr.currentDeviceResult.matched === false
                ? ' · ⚠️ Máy hiện tại chưa khớp DS máy chủ'
                : (lr.currentDeviceResult && lr.currentDeviceResult.error ? ` · ${lr.currentDeviceResult.error}` : '');
            testText = `${st}${code}${lr.lastError ? ` · ${lr.lastError}` : ''}${curNote}`;
            testCls = st === 'sent' && (!lr.currentDeviceResult || lr.currentDeviceResult.ok !== false) ? 'is-ok' : 'is-err';
        }
        const swErrHtml = this._lastSwPushError
            ? `<div class="notif-diag-row"><span>Lỗi SW gần nhất</span><span class="notif-diag-pill is-err">${Utils.escapeHtml(this._lastSwPushError.error || '')}</span></div>`
            : '';

        return `
            <div class="notif-diag-card" id="notif-push-diag-card">
                <div class="notif-diag-head">
                    <span class="notif-settings-heading" style="margin:0;">${Utils.icon('stethoscope', 15)} Chẩn đoán Web Push (Pilot)</span>
                    <button type="button" class="notif-text-btn" id="notif-diag-refresh-btn" onclick="Notifications.refreshPushDiagnostics()">${Utils.icon('refresh', 14)} Kiểm tra lại</button>
                </div>
                <div class="notif-diag-grid">
                    <div class="notif-diag-row"><span>Quyền thông báo</span>${permBadge}</div>
                    <div class="notif-diag-row"><span>Chế độ App</span>${modeBadge}</div>
                    <div class="notif-diag-row"><span>Service Worker</span>${swBadge}</div>
                    <div class="notif-diag-row"><span>Subscription máy này</span>${subBadge}</div>
                    <div class="notif-diag-row"><span>Máy chủ Push</span>${srvBadge}</div>
                    <div class="notif-diag-row"><span>Gửi thử gần nhất</span><span class="notif-diag-pill ${testCls}">${Utils.escapeHtml(testText)}</span></div>
                    ${swErrHtml}
                </div>
                ${swMismatch ? `<div class="notif-diag-actions"><button type="button" class="btn btn-primary notif-action-btn" id="notif-activate-sw-btn" onclick="Notifications.activateWaitingSwNow()">${Utils.icon('upload', 14)} Cập nhật Service Worker ngay</button></div>` : ''}
            </div>
        `;
    },

    _renderPilotSettingsHtml(unread) {
        const info = this._detectPlatformInfo();
        const prefs = this._pilotPrefs || {
            pushEnabled: true,
            quietEnabled: true,
            quietStart: '22:00',
            quietEnd: '06:30',
            inAppSoundEnabled: this.isInAppSoundEnabled(),
            modules: { approval: true, robot: true, schedule: true, surgery: true, shcm_plan: true, task: true },
        };
        const soundChecked = (typeof prefs.inAppSoundEnabled === 'boolean') ? prefs.inAppSoundEnabled : this.isInAppSoundEnabled();
        const subs = this._pilotSubscriptions || [];
        const needIosInstall = info.isIOS && !info.isStandalone;

        let statusGuideHtml = '';
        if (needIosInstall) {
            statusGuideHtml = `
                <div class="notif-ios-guide">
                    <div class="notif-ios-guide-title">${Utils.icon('smartphone', 15)} Hướng dẫn bật thông báo trên iPhone / iPad (iOS &ge; 16.4)</div>
                    <ol class="notif-ios-steps">
                        <li>Chạm biểu tượng <strong>Chia sẻ (□↑)</strong> ở thanh dưới Safari.</li>
                        <li>Chọn <strong>Thêm vào Màn hình chính</strong> (<em>Add to Home Screen</em>).</li>
                        <li>Mở biểu tượng <strong>PTDTT</strong> vừa tạo ngoài Màn hình chính và bấm <strong>Bật thông báo</strong>.</li>
                    </ol>
                    <p class="notif-ios-note">
                        Lưu ý: Ứng dụng trên Màn hình chính đăng nhập riêng với Safari. Chính sách tự khóa sau 15 phút không hoạt động &amp; phiên 8 giờ vẫn giữ nguyên — thông báo màn hình khóa vẫn nhận bình thường và chạm vào sẽ mở lại đúng ca sau khi đăng nhập.
                    </p>
                </div>
            `;
        } else {
            const permText = info.permission === 'granted'
                ? `${Utils.icon('check-circle', 15)} Trình duyệt đã cấp quyền thông báo`
                : info.permission === 'denied'
                    ? `${Utils.icon('ban', 15)} Trình duyệt đang chặn thông báo — vui lòng mở Cài đặt trình duyệt để cấp lại quyền.`
                    : `${Utils.icon('bell', 15)} Thiết bị sẵn sàng bật thông báo dạng App.`;
            statusGuideHtml = `
                <div class="notif-push-status-card">
                    <div class="notif-push-status-text">${permText}</div>
                    <div class="notif-push-btn-row">
                        ${info.permission !== 'denied' ? `<button type="button" class="btn btn-primary notif-action-btn" onclick="Notifications.enablePushOnCurrentDevice()">${Utils.icon('bell', 15)} Bật thông báo trên máy này</button>` : ''}
                        <button type="button" class="btn btn-secondary notif-action-btn" id="notif-test-push-btn" onclick="Notifications.sendTestPush()">${Utils.icon('send', 15)} Gửi thử về máy này</button>
                        <button type="button" class="btn btn-secondary notif-action-btn" id="notif-test-lockscreen-btn" onclick="Notifications.sendDelayedLockscreenTestPush(5)">${Utils.icon('lock', 15)} Thử màn hình khóa (5 giây)</button>
                    </div>
                    ${info.isIOS ? `<p class="notif-ios-note">Mẹo kiểm thử iPhone: Bấm <strong>Thử màn hình khóa (5 giây)</strong> rồi bấm nút nguồn khóa máy ngay — thông báo sẽ hiện trên màn hình khóa.</p>` : ''}
                </div>
            `;
        }

        const isAndroid = /android/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || '');
        const iosSettingsGuideHtml = `
            <div class="notif-ios-guide notif-ios-settings-guide" id="notif-ios-settings-guide">
                <div class="notif-ios-guide-title">${Utils.icon('smartphone', 15)} Cài đặt iPhone để hiện Màn hình khóa &amp; có Âm báo</div>
                <ol class="notif-ios-steps">
                    <li>Mở <strong>Cài đặt iPhone → Thông báo → PTDTT Manager</strong>.</li>
                    <li>Bật <strong>Cho phép thông báo</strong>, tick đủ <strong>Màn hình khóa</strong>, <strong>Trung tâm thông báo</strong> và <strong>Biểu ngữ</strong> (nên chọn <strong>Kiểu biểu ngữ: Liên tục</strong>).</li>
                    <li>Bật <strong>Âm thanh</strong> (iOS tự phát chuông hệ thống khi app đóng/khóa máy; web không tự đổi nhạc chuông iOS).</li>
                    <li>Kiểm tra tắt chế độ <strong>Tập trung (Focus)</strong> / nút gạt im lặng bên hông iPhone.</li>
                </ol>
            </div>
        `;
        const androidSettingsGuideHtml = `
            <div class="notif-ios-guide notif-android-settings-guide" id="notif-android-settings-guide">
                <div class="notif-ios-guide-title">${Utils.icon('smartphone', 15)} Cài đặt Android để nhận thông báo nhanh &amp; không bị ngủ đông</div>
                <ol class="notif-ios-steps">
                    <li>Mở <strong>Cài đặt → Ứng dụng → Chrome</strong> (và <strong>PTDTT Manager</strong> nếu cài dạng App) → <strong>Pin</strong> → chọn <strong>Không hạn chế (Unrestricted)</strong>.</li>
                    <li>Mở mục <strong>Thông báo</strong> của ứng dụng → bật <strong>Cho phép thông báo</strong>, <strong>Biểu ngữ / Màn hình khóa</strong>, <strong>Âm thanh</strong> và <strong>Rung</strong>.</li>
                    <li>Tránh đưa Chrome / PTDTT Manager vào danh sách <em>Ứng dụng ngủ sâu (Sleeping Apps)</em> hoặc chế độ <em>Siêu tiết kiệm pin</em>.</li>
                </ol>
            </div>
        `;
        const platformGuidesHtml = isAndroid
            ? (androidSettingsGuideHtml + iosSettingsGuideHtml)
            : (iosSettingsGuideHtml + androidSettingsGuideHtml);

        const modRows = [
            ['approval', `${Utils.icon('clipboard', 14)} Duyệt mổ tại khoa`],
            ['robot', `${Utils.icon('bot', 14)} Điều phối Robot & Phụ mổ`],
            ['schedule', `${Utils.icon('calendar', 14)} Lịch phân công tuần`],
            ['surgery', `${Utils.icon('activity', 14)} Danh sách ca mổ tuần`],
            ['shcm_plan', `${Utils.icon('graduation-cap', 14)} SHCM & Kế hoạch tháng`],
            ['task', `${Utils.icon('check-circle', 14)} Công việc được giao`],
        ];

        return `
            <div class="notif-drawer-header">
                <div class="notif-drawer-title-row">
                    <button type="button" class="notif-icon-btn" title="Quay lại danh sách" aria-label="Quay lại" onclick="Notifications._switchPilotView('feed')">${Utils.icon('arrow-left', 16)}</button>
                    <span class="notif-drawer-title">${Utils.icon('settings', 16)} Cài đặt Push (${unread})</span>
                </div>
                <div class="notif-drawer-actions">
                    <button type="button" class="notif-icon-btn" title="Đóng" aria-label="Đóng" onclick="Notifications.closePanel()">${Utils.icon('x', 16)}</button>
                </div>
            </div>
            <div class="notif-drawer-body notif-settings-body">
                ${statusGuideHtml}
                <div class="notif-ios-guide notif-multi-guide-card" id="notif-multi-guide-card">
                    <div class="notif-ios-guide-title">${Utils.icon('book-open', 15)} Cách xem nhanh thông báo nhiều đầu việc &amp; âm báo Lyria 4</div>
                    <ol class="notif-ios-steps">
                        <li>Thông báo gộp nhiều việc sẽ hiện nhãn <strong>N đầu việc · Xem tất cả</strong>; bấm vào để mở bảng tổng hợp theo từng nhóm và nhảy thẳng tới đúng lịch/ca.</li>
                        <li>Khi còn thông báo chưa đọc hoặc chưa xem hết danh sách, thanh nổi <strong>Còn N thông báo chưa đọc</strong> ở góc dưới sẽ giúp bạn mở nhanh hộp thư Chưa đọc.</li>
                        <li><strong>Âm chuông đồng bộ theo trạng thái máy:</strong> Khi khóa màn hình hoặc app ở nền, điện thoại phát <strong>chuông mặc định của iOS/Android</strong> ngay lúc banner hiện lên (kiểm tra bật <em>Âm thanh</em> trong Cài đặt &gt; Thông báo &gt; PTDTT và tắt chế độ Im lặng/Focus). Khi đang mở app trực tiếp, hệ thống phát chuông pha lê <strong>Lyria 4 (Mẫu A)</strong> cho tin Khẩn/Quan trọng — bấm <strong>Nghe thử</strong> bên dưới để kiểm tra.</li>
                    </ol>
                </div>
                ${this._renderDiagnosticsCardHtml(info)}
                ${platformGuidesHtml}
                <div class="notif-settings-section">
                    <div class="notif-settings-heading">Tùy chọn nhận tin cá nhân</div>
                    <label class="notif-toggle-row">
                        <span>Bật đẩy thông báo (Web Push)</span>
                        <input type="checkbox" ${prefs.pushEnabled ? 'checked' : ''} onchange="Notifications.updatePilotPref('pushEnabled', this.checked)">
                    </label>
                    <div class="notif-toggle-row notif-sound-row">
                        <label style="display:flex;align-items:center;gap:8px;flex:1;cursor:pointer;">
                            <input type="checkbox" id="notif-inapp-sound-toggle" ${soundChecked ? 'checked' : ''} onchange="Notifications.updateInAppSoundPref(this.checked)">
                            <span>${Utils.icon('volume', 14)} Âm báo trong app (tin Khẩn / Quan trọng)</span>
                        </label>
                        <button type="button" class="notif-text-btn" id="notif-test-sound-btn" onclick="Notifications.playInAppAlertSound('urgent', { force: true })">${Utils.icon('volume', 14)} Nghe thử</button>
                    </div>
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
                    ${subs.length > 0 ? subs.map(s => {
                        const isThisDevice = Boolean(this._currentEndpoint && s.endpoint && s.endpoint === this._currentEndpoint);
                        const hostTxt = s.endpointHost || this._hostFromUrl(s.endpoint || '');
                        return `
                        <div class="notif-device-row">
                            <div class="notif-device-meta">
                                <div class="notif-device-name">${Utils.escapeHtml(s.userAgentLabel || s.platform)}${isThisDevice ? ' · <em>Máy này</em>' : ''}</div>
                                <div class="notif-device-time">Host: ${Utils.escapeHtml(hostTxt || '—')} · Đăng ký: ${Utils.escapeHtml(this.timeAgo(s.createdAt))}${s.failCount > 0 ? ` · Lỗi (${s.failCount})` : ''}</div>
                                ${s.lastError ? `<div class="notif-device-err">${Utils.escapeHtml(s.lastError)}</div>` : ''}
                            </div>
                            <button type="button" class="notif-device-remove-btn" onclick="Notifications.removeDeviceSubscription(${s.id})">Gỡ</button>
                        </div>`;
                    }).join('') : '<div class="notif-device-empty">Chưa có thiết bị nào được kích hoạt Push.</div>'}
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
        this._unlockAudioContext();
        let currentEndpoint = this._currentEndpoint || '';
        try {
            if (!currentEndpoint && typeof navigator !== 'undefined' && navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
                const reg = await Promise.race([
                    navigator.serviceWorker.getRegistration('/'),
                    new Promise(r => setTimeout(() => r(null), 400)),
                ]);
                if (reg && reg.pushManager && reg.pushManager.getSubscription) {
                    const sub = await Promise.race([
                        reg.pushManager.getSubscription(),
                        new Promise(r => setTimeout(() => r(null), 400)),
                    ]);
                    if (sub && sub.endpoint) {
                        currentEndpoint = String(sub.endpoint);
                        this._currentEndpoint = currentEndpoint;
                    }
                }
            }
        } catch (_) {}

        const res = await this._apiJson('/api/notifications/push/test', {
            method: 'POST',
            body: currentEndpoint ? { currentEndpoint } : {},
        });
        if (!res || !res.ok || !res.data) {
            this._lastTestPushResult = { status: 'network_error', httpStatus: res ? res.status : null, lastError: 'request_failed' };
            if (typeof Toast !== 'undefined') Toast.show('Không thể gửi thông báo thử.', 'error');
            if (this._panelOpen && this._pilotView === 'settings') this._renderPilotDrawerBody();
            return null;
        }
        const d = res.data;
        this._lastTestPushResult = {
            status: d.status,
            sentCount: Number(d.sentCount || 0),
            httpStatus: d.httpStatus || null,
            lastError: d.lastError || null,
            currentDeviceResult: d.currentDeviceResult || null,
        };
        const st = String(d.status || '');
        const sent = Number(d.sentCount || 0);
        if (st === 'sent' && sent > 0) {
            const curWarn = d.currentDeviceResult && d.currentDeviceResult.matched === false;
            if (typeof Toast !== 'undefined') {
                Toast.show(
                    curWarn
                        ? `⚠️ Đã gửi tới ${sent} thiết bị khác, nhưng máy này chưa khớp danh sách Push — hãy bấm "Bật thông báo trên máy này".`
                        : `📲 Đã gửi thông báo thử tới ${sent} thiết bị (HTTP ${d.httpStatus || 201})!`,
                    curWarn ? 'warning' : 'success'
                );
            }
        } else if (st === 'no_sub') {
            if (typeof Toast !== 'undefined') Toast.info(d.message || 'Chưa có thiết bị nào bật Push.');
        } else if (st === 'unavailable' || st === 'disabled') {
            if (typeof Toast !== 'undefined') Toast.warning(`Máy chủ Push chưa sẵn sàng (${d.lastError || st}).`);
        } else {
            if (typeof Toast !== 'undefined') Toast.show(`❌ Gửi thử thất bại (${st}${d.lastError ? `: ${d.lastError}` : ''}).`, 'error');
        }
        await this.syncPilotForeground({ force: true, reason: 'test_push' });
        await this.collectPushDiagnostics();
        if (this._panelOpen && this._pilotView === 'settings') this._renderPilotDrawerBody();
        return d;
    },

    sendDelayedLockscreenTestPush(delaySeconds = 5) {
        this._unlockAudioContext();
        const sec = Math.max(1, Math.min(10, Number(delaySeconds || 5)));
        if (this._delayedTestTimer) {
            clearTimeout(this._delayedTestTimer);
            this._delayedTestTimer = null;
        }
        if (typeof Toast !== 'undefined') {
            Toast.info(`🔒 Hãy bấm nút nguồn khóa màn hình iPhone ngay — thông báo thử sẽ gửi sau ${sec} giây!`);
        }
        this._delayedTestTimer = setTimeout(() => {
            this._delayedTestTimer = null;
            this.sendTestPush();
        }, sec * 1000);
    },

    async updateInAppSoundPref(enabled) {
        const val = Boolean(enabled);
        this._persistSoundPrefLocal(val);
        if (!this._pilotPrefs) {
            this._pilotPrefs = {
                pushEnabled: true,
                quietEnabled: true,
                quietStart: '22:00',
                quietEnd: '06:30',
                inAppSoundEnabled: val,
                modules: { approval: true, robot: true, schedule: true, surgery: true, shcm_plan: true, task: true },
            };
        } else {
            this._pilotPrefs.inAppSoundEnabled = val;
        }
        return this.updatePilotPref('inAppSoundEnabled', val);
    },

    async updatePilotPref(key, value) {
        const body = { [key]: Boolean(value) };
        const res = await this._apiJson('/api/notifications/prefs', { method: 'PUT', body });
        if (res && res.ok && res.data?.prefs) {
            this._pilotPrefs = res.data.prefs;
            if (typeof res.data.prefs.inAppSoundEnabled === 'boolean') {
                this._persistSoundPrefLocal(res.data.prefs.inAppSoundEnabled);
            }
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
                <strong>${Utils.icon('bell', 15)} Thử nghiệm Thông báo Điện thoại (Pilot):</strong>
                ${isIosInstall
                    ? 'Trên iPhone, bấm Chia sẻ (□↑) → Thêm vào Màn hình chính để nhận thông báo như App.'
                    : 'Bật thông báo đẩy để nhận tin duyệt mổ, điều phối Robot & công việc ngay trên máy.'}
            </div>
            <div class="notif-onboard-actions">
                <button type="button" class="btn btn-primary notif-onboard-btn" onclick="${isIosInstall ? `Notifications._openPilotDrawer();Notifications._switchPilotView('settings')` : `Notifications.enablePushOnCurrentDevice()`}">
                    ${isIosInstall ? `${Utils.icon('book-open', 14)} Xem 3 bước cài` : `${Utils.icon('bell', 14)} Bật ngay`}
                </button>
                <button type="button" class="notif-onboard-close" aria-label="Ẩn gợi ý 7 ngày" onclick="Notifications.dismissOnboardingBanner()">${Utils.icon('x', 15)}</button>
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
        let icon = Utils.icon(isAssigned ? 'clipboard' : n.type === 'task_completed' ? 'award' : 'check-circle', 16);
        if (isApproval) {
            const map = {
                surgery_approved: 'check-circle',
                surgery_approved_with_exception: 'zap',
                surgery_emergency_exception: 'zap',
                surgery_returned_for_revision: 'rotate-ccw',
                surgery_post_approval_hold: 'pause',
                surgery_revoked: 'ban',
                surgery_preapproved: 'check',
                surgery_ready_for_attending: 'stethoscope',
                surgery_submitted: 'send'
            };
            icon = Utils.icon(map[n.type] || 'clipboard', 16);
        } else if (isRobot) {
            const rbtMap = {
                robot_consult_requested: 'inbox',
                robot_consult_scheduled: 'calendar',
                robot_consult_decided: 'stethoscope',
                robot_readmit_reminder: 'building'
            };
            icon = Utils.icon(rbtMap[n.type] || 'bot', 16);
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

    _extractNotificationActionItems(notif) {
        if (!notif) return [];
        let ref = notif.deepLinkRef || {};
        if (typeof ref === 'string') {
            try { ref = JSON.parse(ref); } catch (_) { ref = {}; }
        }
        if (!ref || typeof ref !== 'object') ref = {};

        if (Array.isArray(ref.items) && ref.items.length >= 2) {
            const normalized = ref.items
                .filter(it => it && String(it.label || '').trim())
                .map(it => ({
                    group: String(it.group || 'other'),
                    label: String(it.label || '').trim(),
                    detail: String(it.detail || '').trim(),
                    tab: String(it.tab || notif.deepLinkTab || 'schedule'),
                    ref: (it.ref && typeof it.ref === 'object') ? Object.assign({}, it.ref) : {},
                }));
            if (normalized.length >= 2) return normalized;
        }

        const ntype = String(notif.type || '');
        if (ntype === 'reminder_tomorrow_digest' || ntype === 'schedule_week_updated') {
            const msg = String(notif.message || '');
            const colonIdx = msg.indexOf(':');
            if (colonIdx !== -1) {
                const rawBody = msg
                    .slice(colonIdx + 1)
                    .replace(/\s*\(\+\d+\s*mục\)\.?$/i, '')
                    .replace(/\.+$/, '')
                    .trim();
                const phrases = rawBody.split(/;\s*/).map(s => s.trim()).filter(Boolean);
                if (phrases.length >= 2) {
                    const baseDate = String(ref.date || ref.surgeryDate || ref.presentDate || ref.weekKey || '').trim();
                    const baseWeekKey = String(ref.weekKey || baseDate || '').trim();
                    return phrases.map(phrase => {
                        if (/^Phẫu thuật:/i.test(phrase)) {
                            return {
                                group: 'surgery',
                                label: phrase,
                                detail: '',
                                tab: 'surgery',
                                ref: { date: baseDate, surgeryDate: baseDate },
                            };
                        }
                        if (/^(?:\d{2}:\d{2}\s+)?SHCM\b/i.test(phrase)) {
                            return {
                                group: 'shcm',
                                label: phrase,
                                detail: '',
                                tab: 'research',
                                ref: { presentDate: baseDate },
                            };
                        }
                        if (/^(?:\d{2}:\d{2}\s+)?(Hội chẩn|Giao ban|Họp|Hội nghị|Kế hoạch|Sự kiện):/i.test(phrase)) {
                            return {
                                group: 'plan',
                                label: phrase,
                                detail: '',
                                tab: 'plans',
                                ref: { date: baseDate },
                            };
                        }
                        return {
                            group: 'schedule',
                            label: phrase,
                            detail: '',
                            tab: 'schedule',
                            ref: { weekKey: baseWeekKey, date: baseDate },
                        };
                    });
                }
            }
        }
        return [];
    },

    _openMultiItemNotificationModal(notif, items) {
        if (typeof Modal === 'undefined' || typeof Modal.open !== 'function') {
            this._navigateForNotification(notif);
            return;
        }
        if (!this._activeMultiNotif || Number(this._activeMultiNotif.id) !== Number(notif.id)) {
            this._visitedMultiKeys = new Set();
        }
        this._activeMultiNotif = notif;
        this._activeMultiItems = Array.isArray(items) ? items : [];

        const groupMeta = [
            { key: 'schedule', title: 'Phân công tuần', icon: 'calendar' },
            { key: 'surgery', title: 'Lịch mổ', icon: 'activity' },
            { key: 'plan', title: 'Kế hoạch tháng', icon: 'clipboard' },
            { key: 'shcm', title: 'Sinh hoạt chuyên môn', icon: 'graduation-cap' },
            { key: 'other', title: 'Mục khác', icon: 'bell' },
        ];
        const buckets = {};
        groupMeta.forEach(g => { buckets[g.key] = []; });
        this._activeMultiItems.forEach((it, idx) => {
            const gKey = buckets[it.group] ? it.group : 'other';
            buckets[gKey].push({ it, idx });
        });

        const sectionsHtml = groupMeta
            .filter(g => buckets[g.key].length > 0)
            .map(g => `
                <section class="notif-multi-group" data-multi-group="${g.key}">
                    <h4 class="notif-multi-group-title">${Utils.icon(g.icon, 15)} <span>${Utils.escapeHtml(g.title)}</span> <span class="notif-multi-group-count">(${buckets[g.key].length})</span></h4>
                    <div class="notif-multi-group-list">
                        ${buckets[g.key].map(({ it, idx }) => {
                            const visitKey = `${notif.id}:${idx}`;
                            const visited = this._visitedMultiKeys.has(visitKey);
                            return `
                            <button type="button" class="notif-multi-item-btn ${visited ? 'is-visited' : ''}" data-multi-idx="${idx}" data-multi-tab="${Utils.escapeHtml(it.tab || '')}" onclick="Notifications._openMultiSubItem(${idx})">
                                <span class="notif-multi-item-main">
                                    <span class="notif-multi-item-label">${Utils.escapeHtml(it.label || '')}</span>
                                    ${it.detail ? `<span class="notif-multi-item-detail">${Utils.escapeHtml(it.detail)}</span>` : ''}
                                </span>
                                <span class="notif-multi-item-right">
                                    ${visited ? `<span class="notif-multi-visited-badge">${Utils.icon('check-circle', 13)} Đã xem</span>` : ''}
                                    <span class="notif-multi-item-arrow" aria-hidden="true">${Utils.icon('chevron-right', 16)}</span>
                                </span>
                            </button>`;
                        }).join('')}
                    </div>
                </section>
            `).join('');

        const remainingUnread = this.getUnreadCount();
        const modalTitle = String(notif.title || 'Chi tiết thông báo nhiều đầu việc');
        const bodyHtml = `
            <div class="notif-multi-sheet" id="notif-multi-sheet" data-notif-id="${notif.id}">
                <div class="notif-multi-guide" id="notif-multi-guide">
                    ${Utils.icon('book-open', 15)}
                    <span>Bấm vào từng đầu việc bên dưới để đi thẳng tới đúng lịch làm việc, ca mổ hoặc sự kiện — không bỏ sót mục nào.</span>
                </div>
                <div class="notif-multi-groups">
                    ${sectionsHtml}
                </div>
                <div class="modal-footer notif-multi-footer">
                    ${remainingUnread > 0 ? `<button type="button" class="btn btn-secondary notif-multi-unread-btn" id="notif-multi-unread-btn" onclick="if(typeof Modal!=='undefined'&&Modal.close)Modal.close();Notifications.openUnreadInbox()">Xem hộp thư chưa đọc (${remainingUnread})</button>` : ''}
                    <button type="button" class="btn btn-primary notif-multi-close-btn" onclick="if(typeof Modal!=='undefined'&&Modal.close)Modal.close()">Đóng</button>
                </div>
            </div>
        `;
        Modal.open(modalTitle, bodyHtml);
    },

    _navigateToSubItem(item, parentNotif) {
        if (!item) return;
        const tab = String(item.tab || parentNotif?.deepLinkTab || 'schedule');
        const ref = (item.ref && typeof item.ref === 'object') ? item.ref : {};
        if (typeof App === 'undefined' || typeof App.navigate !== 'function') return;

        if (tab === 'schedule') {
            Promise.resolve(App.navigate('schedule')).then(() => {
                if (typeof SchedulePage !== 'undefined' && typeof SchedulePage.jumpToWeekKey === 'function') {
                    SchedulePage.jumpToWeekKey(ref.weekKey || ref.date || '', ref.date || null);
                }
            });
            return;
        }
        if (tab === 'surgery') {
            Promise.resolve(App.navigate('surgery')).then(() => {
                const dStr = ref.surgeryDate || ref.date || '';
                if (typeof SurgeryPage !== 'undefined' && dStr) {
                    if (typeof SurgeryPage.jumpToDate === 'function') {
                        SurgeryPage.jumpToDate(dStr);
                    } else if (typeof SurgeryPage._jumpToDate === 'function') {
                        SurgeryPage._jumpToDate(dStr);
                    }
                }
            });
            return;
        }
        if (tab === 'plans') {
            Promise.resolve(App.navigate('plans')).then(() => {
                const dStr = ref.date || '';
                if (typeof PlansPage !== 'undefined' && typeof PlansPage.jumpToDate === 'function' && dStr) {
                    PlansPage.jumpToDate(dStr);
                }
            });
            return;
        }
        if (tab === 'research') {
            Promise.resolve(App.navigate('research'));
            return;
        }
        App.navigate(tab);
    },

    _openMultiSubItem(idx) {
        const item = Array.isArray(this._activeMultiItems) ? this._activeMultiItems[idx] : null;
        if (!item || !this._activeMultiNotif) return;
        this._visitedMultiKeys.add(`${this._activeMultiNotif.id}:${idx}`);
        if (typeof Modal !== 'undefined' && typeof Modal.close === 'function') {
            Modal.close();
        }
        this._navigateToSubItem(item, this._activeMultiNotif);
        this._unreadQueueBarArmed = true;
        this._unreadQueueBarDismissed = false;
        this._syncUnreadQueueBar();
    },

    reopenActiveMultiModal() {
        if (!this._activeMultiNotif || !Array.isArray(this._activeMultiItems) || this._activeMultiItems.length < 2) return;
        this._openMultiItemNotificationModal(this._activeMultiNotif, this._activeMultiItems);
    },

    openUnreadInbox() {
        this._pilotFilter = 'unread';
        this._pilotView = 'feed';
        this._unreadQueueBarDismissed = true;
        this._hideUnreadQueueBar();
        this._openPilotDrawer('desktop');
    },

    dismissUnreadQueueBar() {
        this._unreadQueueBarDismissed = true;
        this._hideUnreadQueueBar();
    },

    _hideUnreadQueueBar() {
        const existing = typeof document !== 'undefined' ? document.getElementById('notif-unread-queue-bar') : null;
        if (existing) {
            existing.hidden = true;
            existing.remove();
        }
    },

    _syncUnreadQueueBar() {
        if (typeof document === 'undefined' || !document.body) return;
        if (!this.isPilotUser() || this._panelOpen || !this._unreadQueueBarArmed || this._unreadQueueBarDismissed) {
            this._hideUnreadQueueBar();
            return;
        }
        const unread = this.getUnreadCount();
        const totalMulti = Array.isArray(this._activeMultiItems) ? this._activeMultiItems.length : 0;
        let visitedMulti = 0;
        if (this._activeMultiNotif && totalMulti >= 2) {
            const prefix = `${this._activeMultiNotif.id}:`;
            this._visitedMultiKeys.forEach(k => {
                if (String(k).startsWith(prefix)) visitedMulti += 1;
            });
        }
        const hasMoreMulti = Boolean(this._activeMultiNotif && totalMulti >= 2 && visitedMulti > 0 && visitedMulti < totalMulti);

        if (!hasMoreMulti && unread <= 0) {
            this._hideUnreadQueueBar();
            return;
        }

        let bar = document.getElementById('notif-unread-queue-bar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'notif-unread-queue-bar';
            bar.className = 'notif-unread-queue-bar';
            bar.setAttribute('role', 'status');
            bar.setAttribute('aria-live', 'polite');
            document.body.appendChild(bar);
        }
        bar.hidden = false;

        let summaryText = `Còn ${unread} thông báo chưa đọc`;
        let actionsHtml = '';
        if (hasMoreMulti) {
            summaryText = `Đã xem ${visitedMulti}/${totalMulti} đầu việc${unread > 0 ? ` · Còn ${unread} chưa đọc` : ''}`;
            actionsHtml += `<button type="button" class="btn btn-secondary notif-queue-btn" id="notif-queue-back-multi-btn" onclick="Notifications.reopenActiveMultiModal()">Xem lại DS</button>`;
            if (unread > 0) {
                actionsHtml += `<button type="button" class="btn btn-primary notif-queue-btn" id="notif-queue-open-btn" onclick="Notifications.openUnreadInbox()">Hộp thư (${unread})</button>`;
            }
        } else {
            actionsHtml += `<button type="button" class="btn btn-primary notif-queue-btn" id="notif-queue-open-btn" onclick="Notifications.openUnreadInbox()">Mở hộp thư</button>`;
        }
        actionsHtml += `<button type="button" class="notif-queue-close-btn" id="notif-queue-close-btn" aria-label="Ẩn thanh thông báo" title="Ẩn" onclick="Notifications.dismissUnreadQueueBar()">${Utils.icon('x', 15)}</button>`;

        bar.innerHTML = `
            <div class="notif-queue-bar-info">
                <span class="notif-queue-bar-icon" aria-hidden="true">${Utils.icon('bell', 15)}</span>
                <span class="notif-queue-bar-text" id="notif-queue-bar-text">${Utils.escapeHtml(summaryText)}</span>
            </div>
            <div class="notif-queue-bar-actions">
                ${actionsHtml}
            </div>
        `;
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

            Modal.open('Công việc mới', `
                <div class="notif-accept-modal">
                    <div class="notif-accept-header">
                        <span class="notif-accept-badge">${cat ? Utils.icon(cat.iconName || 'clipboard', 13) + ' ' + cat.label : ''}</span>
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
                            ${Utils.icon('check-circle', 15)} Tiếp nhận công việc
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
        this._unreadQueueBarArmed = true;
        this._unreadQueueBarDismissed = false;

        if (notif.type === 'task_assigned' && !notif.read) {
            this._activeMultiNotif = null;
            this._activeMultiItems = [];
            this._navigateForNotification(notif);
            this._syncUnreadQueueBar();
            return;
        }
        const readPromise = this.markRead(notifId);
        const multiItems = this._extractNotificationActionItems(notif);
        if (multiItems.length >= 2) {
            this._openMultiItemNotificationModal(notif, multiItems);
        } else {
            this._activeMultiNotif = null;
            this._activeMultiItems = [];
            this._navigateForNotification(notif);
        }
        this._syncUnreadQueueBar();
        Promise.resolve(readPromise).then(() => this._syncUnreadQueueBar());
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
        this._unreadQueueBarArmed = true;
        this._unreadQueueBarDismissed = false;
        let readPromise = null;
        if (item.type !== 'task_assigned' || item.read) {
            readPromise = this.markRead(item.id);
        }
        const multiItems = this._extractNotificationActionItems(item);
        if (multiItems.length >= 2) {
            this._openMultiItemNotificationModal(item, multiItems);
        } else {
            this._activeMultiNotif = null;
            this._activeMultiItems = [];
            this._navigateForNotification(item);
        }
        this._syncUnreadQueueBar();
        Promise.resolve(readPromise).then(() => this._syncUnreadQueueBar());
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

        if (this._unreadQueueBarArmed && !this._unreadQueueBarDismissed && !this._panelOpen) {
            this._syncUnreadQueueBar();
        }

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

        this._bindAudioUnlockOnce();

        if (typeof navigator !== 'undefined' && navigator.serviceWorker && !this._swMessageHandler) {
            this._swMessageHandler = (event) => {
                const data = (event && event.data) || {};
                if (data.type === 'PUSH_RECEIVED' && this.isPilotUser()) {
                    const pushNid = Number((data.payload && data.payload.notifId) || 0);
                    if (pushNid > Number(this._maxSeenPilotNotifId || 0)) {
                        this._maxSeenPilotNotifId = pushNid;
                    }
                    const pushedAt = Number(data.pushedAt || 0);
                    const pushAgeMs = pushedAt > 0 ? (Date.now() - pushedAt) : 0;
                    const isVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
                    const allowSound = (data.allowInAppSound === true) && isVisible && pushAgeMs >= -30000 && pushAgeMs <= 8000;
                    if (allowSound) {
                        const p = (data.payload && data.payload.priority) || 'important';
                        this.playInAppAlertSound(p);
                    }
                    this.syncPilotForeground({ force: true, reason: 'sw_push' });
                } else if (data.type === 'NOTIFICATION_CLICK' && this.isPilotUser()) {
                    this.consumePendingDeepLink(data.deepLink || null);
                } else if (data.type === 'PUSH_ERROR') {
                    this._lastSwPushError = { error: String(data.error || 'showNotification error'), at: data.at || Date.now() };
                    if (this._panelOpen && this._pilotView === 'settings') {
                        this.collectPushDiagnostics().then(() => this._renderPilotDrawerBody());
                    }
                } else if (data.type === 'PUSH_SUBSCRIPTION_CHANGED' && this.isPilotUser()) {
                    this.ensurePilotPushSubscriptionSynced({ force: true, reason: 'pushsubscriptionchange' });
                }
            };
            navigator.serviceWorker.addEventListener('message', this._swMessageHandler);
        }

        if (typeof window !== 'undefined' && !this._swControllerHandler) {
            this._swControllerHandler = () => {
                if (this.isPilotUser()) {
                    this.ensurePilotPushSubscriptionSynced({ force: true, reason: 'sw_controller_updated' });
                    if (this._panelOpen && this._pilotView === 'settings') {
                        this._loadPilotSettingsData();
                    }
                }
            };
            window.addEventListener('ptdtt:sw-controller-updated', this._swControllerHandler);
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
        if (this._delayedTestTimer) {
            clearTimeout(this._delayedTestTimer);
            this._delayedTestTimer = null;
        }
        if (typeof document !== 'undefined' && this._visibilityHandler) {
            document.removeEventListener('visibilitychange', this._visibilityHandler);
            this._visibilityHandler = null;
        }
        if (typeof window !== 'undefined' && this._focusHandler) {
            window.removeEventListener('focus', this._focusHandler);
            this._focusHandler = null;
        }
        if (typeof window !== 'undefined' && this._swControllerHandler) {
            window.removeEventListener('ptdtt:sw-controller-updated', this._swControllerHandler);
            this._swControllerHandler = null;
        }
        if (typeof navigator !== 'undefined' && navigator.serviceWorker && this._swMessageHandler) {
            navigator.serviceWorker.removeEventListener('message', this._swMessageHandler);
            this._swMessageHandler = null;
        }
        this.closePanel();
        this._hideUnreadQueueBar();
        document.getElementById('notif-pilot-onboarding')?.remove();
        this._activeMultiNotif = null;
        this._activeMultiItems = [];
        this._visitedMultiKeys = new Set();
        this._unreadQueueBarArmed = false;
        this._unreadQueueBarDismissed = false;
        this._pilotHydrated = false;
        this._pilotFeedHydrated = false;
        this._pilotItems = [];
        this._pilotHasMore = false;
        this._pilotUnreadCount = 0;
        this._pilotNotifRev = 1;
        this._pilotSubscriptions = [];
        this._pilotSubscriptionsLoaded = false;
        this._pilotPrefs = null;
        this._maxSeenPilotNotifId = 0;
        this._lastTestPushResult = null;
        this._lastSwPushError = null;
        this._diagSnapshot = null;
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
