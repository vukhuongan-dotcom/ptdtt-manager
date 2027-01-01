// ===== MAIN APP CONTROLLER =====
const App = {
    currentPage: 'dashboard',
    _keyboardShortcutHandler: null,
    _navBound: false,
    _idleListenersBound: false,
    _networkStatusBound: false,
    _swipeBound: false,
    _a11yKeyBound: false,
    _mobileNavTooltipTimer: null,
    _mobilePageTitles: {
        dashboard: 'Tổng quan',
        surgery: 'Lịch mổ tuần',
        'robot-schedule': 'Điều phối Robot',
        'surgery-approval': 'Duyệt mổ khoa',
        rooms: 'Phòng bệnh',
        reports: 'Báo cáo',
        'staff-tracking': 'Theo dõi NV',
        schedule: 'Phân công tuần',
        staff: 'Nhân sự',
        plans: 'Kế hoạch',
        'surgery-stats': 'Thống kê PT',
        research: 'Sinh hoạt CM',
        conferences: 'Hội nghị',
        nckh: 'Nghiên cứu KH',
    },

    pages: {},

    _syncCorePages() {
        if (typeof DashboardPage !== 'undefined') this.pages.dashboard = DashboardPage;
        if (typeof StaffPage !== 'undefined') this.pages.staff = StaffPage;
        if (typeof SchedulePage !== 'undefined') this.pages.schedule = SchedulePage;
        if (typeof SurgeryPage !== 'undefined') this.pages.surgery = SurgeryPage;
        if (typeof RobotSchedulePage !== 'undefined') this.pages['robot-schedule'] = RobotSchedulePage;
        if (typeof SurgeryApprovalPage !== 'undefined') this.pages['surgery-approval'] = SurgeryApprovalPage;
    },

    _pageCollectionDeps: {
        dashboard: ['surgeries', 'staff', 'staffStatuses', 'schedules', 'reports7h', 'reports16h', 'plans', 'tasks', 'patients', 'surgeryApprovalConfig'],
        surgery: ['surgeries', 'surgeriesTrash', 'staff', 'externalDoctors', 'schedules', 'surgeryApprovalConfig', 'surgicalColumnSchedules'],
        'robot-schedule': ['surgeries', 'staff', 'schedules', 'surgeryApprovalConfig'],
        'surgery-approval': ['surgeries', 'staff', 'surgeryApprovalConfig', 'approvalDelegations', 'surgicalColumnSchedules'],
        schedule: ['schedules', 'staff', 'staffStatuses', 'surgeries'],
        reports: ['reports7h', 'reports16h', 'staff', 'surgeries'],
        'surgery-stats': ['surgeries', 'staff', 'externalDoctors', 'departedStaff'],
        staff: ['staff', 'departedStaff', 'externalDoctors', 'specialTeams', 'staffStatuses'],
        'staff-tracking': ['staff', 'staffStatuses'],
        rooms: ['staff', 'staffStatuses'],
        plans: ['plans', 'staff'],
        research: ['shcmSchedule', 'shcmSettings', 'plans', 'staff'],
        conferences: ['conferences', 'staff'],
        nckh: ['nckhItems', 'staff'],
    },

    shouldRenderForCollections(changedCollections) {
        if (!Array.isArray(changedCollections) || changedCollections.length === 0) return false;
        const deps = this._pageCollectionDeps[this.currentPage];
        if (!deps) return true;
        return changedCollections.some(col => deps.includes(col));
    },

    _loadedScripts: new Set(),
    _modulePromises: {},
    _navSeq: 0,
    _lazyModules: {
        'surgery-stats': {
            files: [
                'js/disease-taxonomy.generated.js',
                'js/disease-model.js',
                'js/surgery-stats.js',
                'js/sstats-overview.js',
                'js/sstats-doctor.js',
                'js/sstats-summary.js',
                'js/sstats-disease.js',
                'js/sstats-column-verify.js',
            ],
            get: () => (typeof SurgeryStatsPage !== 'undefined' ? SurgeryStatsPage : null),
            isPage: true,
        },
        reports: { files: ['js/reports.js'], get: () => (typeof ReportsPage !== 'undefined' ? ReportsPage : null), isPage: true },
        nckh: { files: ['js/nckh.js'], get: () => (typeof NckhPage !== 'undefined' ? NckhPage : null), isPage: true },
        conferences: { files: ['js/conferences.js'], get: () => (typeof ConferencesPage !== 'undefined' ? ConferencesPage : null), isPage: true },
        research: { files: ['js/research.js'], get: () => (typeof ResearchPage !== 'undefined' ? ResearchPage : null), isPage: true },
        plans: { files: ['js/plans.js'], get: () => (typeof PlansPage !== 'undefined' ? PlansPage : null), isPage: true },
        rooms: { files: ['js/rooms.js'], get: () => (typeof RoomsPage !== 'undefined' ? RoomsPage : null), isPage: true },
        'staff-tracking': { files: ['js/staff-tracking.js'], get: () => (typeof StaffTrackingPage !== 'undefined' ? StaffTrackingPage : null), isPage: true },
        'audit-log': { files: ['js/audit-log.js'], get: () => (typeof AuditLog !== 'undefined' ? AuditLog : null), isPage: false },
    },

    _getBuildVer() {
        return String(
            (typeof window !== 'undefined' && (window.SW_BUILD_VER || window.REQUIRED_VER))
            || (typeof CLIENT_BUILD !== 'undefined' ? CLIENT_BUILD : '')
            || ''
        );
    },

    _loadScriptOnce(relPath) {
        if (this._loadedScripts.has(relPath)) return Promise.resolve();
        const existing = document.querySelector(`script[data-lazy-src="${relPath}"]`);
        if (existing && existing.dataset.loaded === '1') {
            this._loadedScripts.add(relPath);
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const ver = this._getBuildVer();
            const el = document.createElement('script');
            el.src = `${relPath}${ver ? '?v=' + encodeURIComponent(ver) : ''}`;
            el.async = false;
            el.setAttribute('data-lazy-src', relPath);
            el.onload = () => {
                el.dataset.loaded = '1';
                this._loadedScripts.add(relPath);
                resolve();
            };
            el.onerror = () => {
                el.remove();
                reject(new Error(`Không thể tải ${relPath}`));
            };
            document.head.appendChild(el);
        });
    },

    async ensureModule(moduleKey) {
        if (this.pages[moduleKey]) return this.pages[moduleKey];
        const spec = this._lazyModules[moduleKey];
        if (!spec) return null;
        const existing = spec.get();
        if (existing) {
            if (spec.isPage) this.pages[moduleKey] = existing;
            return existing;
        }
        if (this._modulePromises[moduleKey]) {
            return this._modulePromises[moduleKey];
        }
        const promise = (async () => {
            for (const f of spec.files) {
                await this._loadScriptOnce(f);
            }
            const mod = spec.get();
            if (!mod) throw new Error(`Module global unavailable: ${moduleKey}`);
            if (spec.isPage) this.pages[moduleKey] = mod;
            return mod;
        })();
        this._modulePromises[moduleKey] = promise;
        try {
            return await promise;
        } catch (err) {
            delete this._modulePromises[moduleKey];
            throw err;
        }
    },

    async openAuditLog(days) {
        try {
            await this.ensureModule('audit-log');
            if (typeof AuditLog !== 'undefined') {
                AuditLog.open(days);
                if (typeof Telemetry !== 'undefined') Telemetry.track('tab_view', 'audit-log');
            }
        } catch (err) {
            console.error('[App] AuditLog load failed:', err);
            if (typeof Telemetry !== 'undefined') Telemetry.track('ui_error', 'module_load_error');
            if (typeof Toast !== 'undefined') {
                Toast.show('⚠️ Không thể tải Lịch sử hoạt động. Kiểm tra kết nối mạng và thử lại.', 'error');
            }
        }
    },

    _capturePendingNotifDeepLink() {
        if (typeof window === 'undefined' || !window.location) return;
        try {
            const params = new URLSearchParams(window.location.search || '');
            const rawId = params.get('notif_id');
            if (!rawId) return;
            const nid = parseInt(rawId, 10);
            if (!Number.isFinite(nid) || nid <= 0) return;
            const tab = String(params.get('notif_tab') || 'dashboard').trim() || 'dashboard';
            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem('ptdtt_pending_notif_deeplink', JSON.stringify({
                    notifId: nid,
                    tab,
                    ts: Date.now()
                }));
            }
            params.delete('notif_id');
            params.delete('notif_tab');
            const qs = params.toString();
            const cleanUrl = window.location.pathname + (qs ? `?${qs}` : '') + (window.location.hash || '');
            if (window.history && typeof window.history.replaceState === 'function') {
                window.history.replaceState({}, document.title, cleanUrl);
            }
        } catch (_) {}
    },

    async init() {
        this._capturePendingNotifDeepLink();
        this.bindModal();
        this._bindAccessibleDivClick();
        Auth.init();

        let token = Auth.getToken();
        if (!token && typeof Auth.tryLocalAutoLogin === 'function' && Auth.isLocalHost() && navigator.onLine !== false) {
            const localLogin = await Auth.tryLocalAutoLogin();
            if (localLogin && localLogin.success) {
                token = Auth.getToken();
            }
        }
        if (!token) {
            // No token at all — go straight to login
            Store.init();
            this.showLogin();
            return;
        }

        // BUG-378: Enforce 15-min idle timeout on cold reload / PWA restart before validating or entering app
        if (this._isIdleExpired()) {
            const payload = (typeof Auth._decodeToken === 'function') ? Auth._decodeToken(token) : null;
            const lastUser = (payload && payload.sub) ? String(payload.sub) : '';
            this._sendIdleLogoutBeacon(token);
            Auth.logout({ preserveReturnContext: true, reason: 'idle' });
            Store.init();
            this.showLogin(lastUser, { reason: 'idle' });
            return;
        }

        // Token exists — validate session & execute all clinical scripts BEFORE starting authenticated sync
        // so Store._hasLoadedServerOnce never flips before core pages & all 20 scripts are ready (Fail-Closed).
        this._showAuthChecking();
        Store.init();
        const clinicalReady = (typeof window.__ptdttEnsureClinicalScripts === 'function')
            ? window.__ptdttEnsureClinicalScripts()
            : Promise.resolve(true);
        const [validatedSession] = await Promise.all([
            Auth.validateStoredSession(),
            clinicalReady,
        ]);
        let session = validatedSession;

        if (!session && typeof Auth.tryLocalAutoLogin === 'function' && Auth.isLocalHost() && navigator.onLine !== false) {
            const localLogin = await Auth.tryLocalAutoLogin();
            if (localLogin && localLogin.success) {
                session = localLogin.session;
            }
        }

        if (!session) {
            // Token invalid/expired/disabled — Fail-Closed: stop any sync/polling and show login
            Store.resetForLogout();
            this.showLogin();
            return;
        }

        // Server confirmed session & all clinical scripts executed — sync pages then initial authenticated data
        this._syncCorePages();
        await Store.startAuthenticatedSync();
        this.showApp();
    },

    _showAuthChecking() {
        document.getElementById('app').style.display = 'none';
        document.getElementById('modal-overlay').style.display = 'none';
        // Remove any existing login/auth-checking containers
        document.getElementById('login-container')?.remove();
        document.getElementById('auth-checking')?.remove();

        const div = document.createElement('div');
        div.id = 'auth-checking';
        // U5: CSS class thay inline style (base.css #auth-checking)
        div.innerHTML = '<div class="fc-spinner"></div> Đang xác thực phiên...';
        document.body.appendChild(div);
    },

    _RETURN_CTX_KEY: 'ptdtt_return_context',

    _saveReturnContext(username, page) {
        if (typeof sessionStorage === 'undefined' || !username || !page) return;
        try {
            sessionStorage.setItem(this._RETURN_CTX_KEY, JSON.stringify({
                page: String(page),
                username: String(username),
                ts: Date.now()
            }));
        } catch (_) {}
    },

    _consumeReturnContext(loggedInUsername) {
        if (typeof sessionStorage === 'undefined') return 'dashboard';
        let raw = null;
        try {
            raw = sessionStorage.getItem(this._RETURN_CTX_KEY);
            sessionStorage.removeItem(this._RETURN_CTX_KEY);
        } catch (_) {
            return 'dashboard';
        }
        if (!raw || !loggedInUsername) return 'dashboard';
        try {
            const ctx = JSON.parse(raw);
            if (!ctx || !ctx.page || !ctx.username) return 'dashboard';
            if (String(ctx.username).toLowerCase() !== String(loggedInUsername).toLowerCase()) {
                return 'dashboard';
            }
            if (Date.now() - Number(ctx.ts || 0) > 60 * 60 * 1000) {
                return 'dashboard';
            }
            if (!this.pages[ctx.page]) return 'dashboard';
            if (this._adminOnlyPages.includes(ctx.page) && !this._canAccessAdminOrScopedPage(ctx.page)) return 'dashboard';
            if (ctx.page === 'surgery-approval' && (typeof SurgeryApprovalPage === 'undefined' || !SurgeryApprovalPage.isFeatureVisibleForCurrentUser())) {
                return 'dashboard';
            }
            return ctx.page;
        } catch (_) {
            return 'dashboard';
        }
    },

    // === Login Flow ===
    showLogin(prefillUsername = '', options = {}) {
        if (this._idleTimer) {
            clearInterval(this._idleTimer);
            this._idleTimer = null;
        }
        this._clearIdleCountdown();
        this._idleWarned = false;
        this._lastActivityWriteTs = 0;
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem(this._IDLE_KEY);
        }
        if (typeof localStorage !== 'undefined' && (typeof Auth === 'undefined' || !localStorage.getItem(Auth.TOKEN_KEY))) {
            localStorage.removeItem(this._IDLE_KEY);
        }
        document.getElementById('idle-warning-bar')?.remove();
        document.getElementById('auth-checking')?.remove();
        document.documentElement.removeAttribute('data-pre-login');
        document.getElementById('login-prepaint')?.remove();
        const _bundleCss = document.getElementById('ptdtt-bundle-css');
        if (_bundleCss && _bundleCss.media !== 'all') _bundleCss.media = 'all';
        const closeBtn = document.getElementById('modal-close');
        if (closeBtn) closeBtn.style.display = '';
        if (typeof Notifications !== 'undefined' && typeof Notifications.stopPolling === 'function') {
            Notifications.stopPolling();
        }
        this.closeMobileAccountMenu();
        if (typeof Telemetry !== 'undefined' && typeof Telemetry.resetForLogout === 'function') {
            Telemetry.resetForLogout();
        }
        if (typeof Store !== 'undefined' && typeof Store._stopPolling === 'function') {
            Store._stopPolling();
        }
        if (typeof EMR !== 'undefined') {
            EMR.stopAutoRefresh();
            EMR.clearRuntimeCache();
        }
        if (typeof RobotSchedulePage !== 'undefined' && typeof RobotSchedulePage.purgeMemoryState === 'function') {
            RobotSchedulePage.purgeMemoryState();
        }
        if (typeof IconGuideNotice !== 'undefined') {
            IconGuideNotice.close({ silent: true });
        }
        if (typeof RobotTutorial !== 'undefined') {
            RobotTutorial.close({ silent: true });
        }
        if (typeof SurgeryTutorial !== 'undefined') {
            SurgeryTutorial.close({ silent: true });
        }
        if (typeof ScheduleTutorial !== 'undefined') {
            ScheduleTutorial.close({ silent: true });
        }
        document.getElementById('app').style.display = 'none';
        document.getElementById('modal-overlay').style.display = 'none';

        let loginContainer = document.getElementById('login-container');
        if (!loginContainer) {
            loginContainer = document.createElement('div');
            loginContainer.id = 'login-container';
            document.body.appendChild(loginContainer);
        }
        const rememberedUser = (typeof Auth !== 'undefined' && typeof Auth.getRememberedUsername === 'function')
            ? Auth.getRememberedUsername()
            : '';
        const explicitUser = (typeof prefillUsername === 'string') ? prefillUsername.trim() : '';
        const safeUser = explicitUser || rememberedUser;
        const rememberChecked = Boolean(rememberedUser && safeUser && safeUser.toLowerCase() === rememberedUser.toLowerCase());
        loginContainer.innerHTML = LoginPage.render(safeUser, { rememberChecked });
        if (options && options.reason === 'idle') {
            const err = document.getElementById('login-error');
            if (err) {
                err.textContent = '⏰ Phiên đăng nhập đã hết hạn do không hoạt động (15 phút). Vui lòng đăng nhập lại để tiếp tục.';
                err.classList.add('show', 'is-warning');
            }
        }
        if (safeUser) {
            setTimeout(() => {
                document.getElementById('login-password')?.focus();
            }, 0);
        }
    },

    async onLoginSuccess() {
        const loginContainer = document.getElementById('login-container');
        if (loginContainer) loginContainer.remove();
        document.getElementById('auth-checking')?.remove();

        // Show loading while syncing data from server
        this._showAuthChecking();

        // Load clinical modules first so Store._hasLoadedServerOnce only flips once all 20 scripts & pages are ready
        await ((typeof window.__ptdttEnsureClinicalScripts === 'function') ? window.__ptdttEnsureClinicalScripts() : Promise.resolve(true));
        this._syncCorePages();
        await Store.startAuthenticatedSync();
        this._setLastActivity(true);

        if (typeof IconGuideNotice !== 'undefined') {
            IconGuideNotice.clearSessionDismiss();
        }
        if (typeof RobotTutorial !== 'undefined') {
            RobotTutorial.clearSessionDismiss();
        }
        if (typeof SurgeryTutorial !== 'undefined') {
            SurgeryTutorial.clearSessionDismiss();
        }
        if (typeof ScheduleTutorial !== 'undefined') {
            ScheduleTutorial.clearSessionDismiss();
        }
        const session = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        const targetPage = this._consumeReturnContext(session?.username || '');
        this.showApp(targetPage);
    },

    // Pages that require admin role to access
    _adminOnlyPages: ['surgery-stats', 'nckh'],

    // Pages that require super admin role to access
    _superAdminOnlyPages: [],

    showApp(initialPage = 'dashboard') {
        this._syncCorePages();
        document.documentElement.removeAttribute('data-pre-login');
        document.getElementById('login-prepaint')?.remove();
        const _bundleCss = document.getElementById('ptdtt-bundle-css');
        if (_bundleCss && _bundleCss.media !== 'all') _bundleCss.media = 'all';
        document.getElementById('auth-checking')?.remove();
        document.getElementById('app').style.display = 'flex';
        // Restore modal-overlay to CSS-controlled display (was set inline by _showAuthChecking)
        document.getElementById('modal-overlay').style.display = '';
        this.updateSidebarUser();
        this.updateMobileHeader();
        this.updateNavVisibility();
        this.bindNavigation();
        if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.hydrate === 'function') {
            MotionPrimitives.hydrate(document);
        }
        this.navigate(initialPage);
        Notifications.startPolling();
        if (typeof Notifications !== 'undefined' && typeof Notifications.consumePendingDeepLink === 'function') {
            setTimeout(() => Notifications.consumePendingDeepLink(), 120);
        }
        if (typeof Notifications !== 'undefined' && typeof Notifications.maybeRenderOnboardingBanner === 'function') {
            setTimeout(() => Notifications.maybeRenderOnboardingBanner(), 350);
        }
        if (typeof Telemetry !== 'undefined' && typeof Telemetry.init === 'function') {
            Telemetry.init();
        }
        if (typeof EMR !== 'undefined') {
            EMR.startAutoRefresh();
        }

        // Start idle auto-logout (15 min)
        this._startIdleTimer();

        // Mandatory password change check (QĐ2: default password = username)
        const activeSession = Auth.getSession();
        if (activeSession && activeSession.mustChangePassword) {
            setTimeout(() => Auth.openMandatoryPasswordChangeModal(), 150);
        } else if (Onboarding.shouldShow()) {
            // Auto-start onboarding for first-time users
            setTimeout(() => Onboarding.start(), 800);
        } else if (typeof IconGuideNotice !== 'undefined' && IconGuideNotice.shouldShow()) {
            setTimeout(() => {
                if (Auth.getSession() && !Auth.getSession().mustChangePassword) {
                    IconGuideNotice.open();
                }
            }, 450);
        }

        // P3.3b: Keyboard shortcuts
        this._initKeyboardShortcuts();

        // U2: Sync dark mode toggle UI sau khi app render
        this._initTheme();

        // Mobile UX: Network status banner & Swipe gestures
        this._initNetworkStatusIndicator();
        this._initSwipeNavigation();
    },

    // Mobile UX: Offline / Online connectivity banner
    _initNetworkStatusIndicator() {
        if (this._networkStatusBound) return;
        this._networkStatusBound = true;
        const showStatus = (isOnline) => {
            let banner = document.getElementById('network-status-banner');
            if (!banner) {
                banner = document.createElement('div');
                banner.id = 'network-status-banner';
                banner.className = 'network-status-banner';
                document.body.appendChild(banner);
            }
            if (!isOnline) {
                banner.className = 'network-status-banner offline';
                banner.innerHTML = '⚠️ Đang dùng ngoại tuyến (Offline)';
            } else {
                banner.className = 'network-status-banner online';
                banner.innerHTML = '✅ Đã kết nối lại máy chủ';
                setTimeout(() => {
                    if (banner) banner.className = 'network-status-banner';
                }, 3000);
            }
        };

        window.addEventListener('offline', () => showStatus(false));
        window.addEventListener('online', () => showStatus(true));
    },

    // Mobile UX: Swipe navigation for Surgery and Schedule pages
    _initSwipeNavigation() {
        if (this._swipeBound) return;
        const content = document.getElementById('main-content');
        if (!content) return;
        this._swipeBound = true;

        let touchStartX = 0;
        let touchStartY = 0;
        let touchEndX = 0;
        let touchEndY = 0;
        let ignoreSwipe = false;
        const minSwipeDistance = 60; // px
        const maxPerpendicularDistance = 45; // px

        content.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            ignoreSwipe = !!(e.target && e.target.closest && e.target.closest('.surgery-scroll-zone, .schedule-table-wrap, .staff-filters-scroll, .table-responsive, .nckh-subtabs-wrap, .nckh-table-card, .nckh-staff-table-wrap, .rbt-table-wrap, .rbt-subtabs-wrap'));
            if (ignoreSwipe) return;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
        }, { passive: true });

        content.addEventListener('touchend', (e) => {
            if (ignoreSwipe || e.changedTouches.length !== 1) return;
            touchEndX = e.changedTouches[0].clientX;
            touchEndY = e.changedTouches[0].clientY;

            const deltaX = touchEndX - touchStartX;
            const deltaY = Math.abs(touchEndY - touchStartY);

            // Trigger horizontal swipe only when vertical movement is small
            if (Math.abs(deltaX) >= minSwipeDistance && deltaY <= maxPerpendicularDistance) {
                if (App.currentPage === 'surgery' && typeof SurgeryPage !== 'undefined') {
                    if (deltaX < 0 && typeof SurgeryPage.nextDay === 'function') {
                        SurgeryPage.nextDay(); // swipe left -> next day
                    } else if (deltaX > 0 && typeof SurgeryPage.prevDay === 'function') {
                        SurgeryPage.prevDay(); // swipe right -> prev day
                    }
                } else if (App.currentPage === 'schedule' && typeof SchedulePage !== 'undefined') {
                    if (deltaX < 0 && typeof SchedulePage.nextWeek === 'function') {
                        SchedulePage.nextWeek(); // swipe left -> next week
                    } else if (deltaX > 0 && typeof SchedulePage.prevWeek === 'function') {
                        SchedulePage.prevWeek(); // swipe right -> prev week
                    }
                }
            }
        }, { passive: true });
    },

    // P1-4 A11y: Keyboard Enter/Space delegation for [role="button"][tabindex="0"][onclick]
    _bindAccessibleDivClick() {
        if (this._a11yKeyBound || typeof document === 'undefined') return;
        this._a11yKeyBound = true;
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const target = e.target;
            if (!target || typeof target.closest !== 'function') return;
            const btnEl = target.closest('[role="button"][tabindex="0"][onclick]');
            if (!btnEl || btnEl !== target) return;
            if (btnEl.hasAttribute('onkeydown')) return;
            if (['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
            e.preventDefault();
            btnEl.click();
        });
    },

    // P3.3b: Global keyboard shortcuts (delegated to GlobalSearch.init for '/' and Cmd/Ctrl+K)
    _initKeyboardShortcuts() {
        if (typeof GlobalSearch !== 'undefined' && typeof GlobalSearch.init === 'function') {
            GlobalSearch.init();
        }
    },

    // Hide nav items based on role & mark 5 mobile pinned tabs + "Khác" active state
    _shouldPinReportsOnMobile() {
        const session = (typeof Auth !== 'undefined' && typeof Auth.getSession === 'function')
            ? Auth.getSession()
            : null;
        if (!session) return false;
        const staffRec = (typeof Store !== 'undefined' && typeof Store.getById === 'function' && session.staffId)
            ? Store.getById('staff', Number(session.staffId))
            : null;
        const roleStr = String(session.role || staffRec?.role || '').trim().toLowerCase();
        const titleStr = String(session.title || staffRec?.title || '').trim().toLowerCase();
        return (
            roleStr.includes('điều dưỡng') ||
            roleStr.includes('đdt') ||
            roleStr.includes('nội trú') ||
            roleStr.includes('bsnt') ||
            roleStr.includes('học viên') ||
            roleStr.includes('bshv') ||
            titleStr.includes('bsnt') ||
            titleStr.includes('học viên')
        );
    },

    _getMobilePinnedPages() {
        const showApproval = typeof SurgeryApprovalPage !== 'undefined'
            && typeof SurgeryApprovalPage.isFeatureVisibleForCurrentUser === 'function'
            && SurgeryApprovalPage.isFeatureVisibleForCurrentUser();
        const pinApproval = showApproval && !this._shouldPinReportsOnMobile();
        return pinApproval
            ? ['dashboard', 'surgery', 'robot-schedule', 'surgery-approval', 'schedule']
            : ['dashboard', 'surgery', 'robot-schedule', 'reports', 'schedule'];
    },

    _syncMobileMoreActiveState() {
        const moreBtn = document.getElementById('nav-mobile-more');
        if (!moreBtn) return;
        const pinned = this._getMobilePinnedPages();
        const isMoreActive = Boolean(this.currentPage && !pinned.includes(this.currentPage));
        moreBtn.classList.toggle('active', isMoreActive);
        if (isMoreActive) {
            moreBtn.setAttribute('aria-current', 'page');
        } else {
            moreBtn.removeAttribute('aria-current');
        }
    },

    openMobileMoreNavSheet() {
        this.closeMobileAccountMenu();
        const pinned = this._getMobilePinnedPages();
        const items = [...document.querySelectorAll('.sidebar-nav .nav-item')].filter(el => {
            const pid = el.dataset.page;
            if (!pid || pid === 'patients' || pid === 'tasks') return false;
            if (el.style.display === 'none') return false;
            return !pinned.includes(pid);
        });
        const esc = (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml.bind(Utils) : (s => String(s || ''));
        const buttonsHtml = items.map(el => {
            const pageId = el.dataset.page;
            const label = (el.querySelector('span')?.textContent || el.getAttribute('aria-label') || pageId).trim();
            const svgEl = el.querySelector('svg.nav-icon');
            const iconHtml = svgEl
                ? svgEl.outerHTML
                : (typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('grid', 20) : '');
            const isActive = this.currentPage === pageId ? ' is-active' : '';
            return `<button type="button" class="mobile-more-nav-item${isActive}" data-more-page="${esc(pageId)}" onclick="Modal.close(); App.navigate('${esc(pageId)}')">
                <span class="mobile-more-nav-ico" aria-hidden="true">${iconHtml}</span>
                <span class="mobile-more-nav-label">${esc(label)}</span>
            </button>`;
        }).join('');
        const html = `<div class="mobile-more-nav-grid" role="navigation" aria-label="Các phân hệ khác">${buttonsHtml}</div>`;
        if (typeof Modal !== 'undefined' && typeof Modal.open === 'function') {
            Modal.open('Danh mục khác', html);
        }
    },

    updateNavVisibility() {
        const isAdmin = this.isAdmin();
        const isSuperAdmin = this.isSuperAdmin();
        // Admin-only pages (surgery-stats allows scoped column verifiers like BS. Hoan)
        this._adminOnlyPages.forEach(page => {
            const navItem = document.getElementById(`nav-${page}`);
            const allowed = this._canAccessAdminOrScopedPage(page);
            if (navItem) {
                navItem.style.display = allowed ? '' : 'none';
                if (page === 'surgery-stats') {
                    const label = (!isAdmin && allowed) ? 'Xác minh cột' : 'Thống kê PT';
                    const span = navItem.querySelector('span');
                    if (span) span.textContent = label;
                    navItem.setAttribute('aria-label', label);
                    navItem.setAttribute('title', label);
                }
            }
            if (!allowed && this.currentPage === page) {
                this.navigate('dashboard');
            }
        });
        // Super-admin-only pages
        this._superAdminOnlyPages.forEach(page => {
            const navItem = document.getElementById(`nav-${page}`);
            if (navItem) navItem.style.display = isSuperAdmin ? '' : 'none';
        });
        // Hide archived tabs (disabled)
        const navPatients = document.getElementById('nav-patients');
        if (navPatients) navPatients.style.display = 'none';
        const navTasks = document.getElementById('nav-tasks');
        if (navTasks) navTasks.style.display = 'none';
        // Departmental Surgery Approval canary visibility gate
        const navApproval = document.getElementById('nav-surgery-approval');
        if (navApproval) {
            const showApproval = typeof SurgeryApprovalPage !== 'undefined'
                && SurgeryApprovalPage.isFeatureVisibleForCurrentUser();
            navApproval.style.display = showApproval ? '' : 'none';
            if (!showApproval && this.currentPage === 'surgery-approval') {
                this.navigate('dashboard');
            }
        }
        const pinned = this._getMobilePinnedPages();
        document.querySelectorAll('.sidebar-nav .nav-item').forEach(item => {
            const pid = item.dataset.page;
            const isVisible = item.style.display !== 'none';
            const isPinned = Boolean(isVisible && pid && pinned.includes(pid));
            item.setAttribute('data-mobile-pinned', isPinned ? '1' : '0');
        });
        this._syncMobileMoreActiveState();
        this._updateMobileNavScrollFades();
    },

    // === Idle Auto-Logout (15 minutes — BUG-378 hardened) ===
    IDLE_TIMEOUT: 15 * 60 * 1000, // 15 minutes in ms
    IDLE_WARNING: 14 * 60 * 1000, // warn at 14 min (1 phút trước khi đăng xuất)
    IDLE_WRITE_THROTTLE_MS: 5000, // throttle activity timestamp writes to 5s
    _idleTimer: null,
    _idleCountdownTimer: null,
    _idleWarned: false,
    _lastActivityWriteTs: 0,
    _IDLE_KEY: 'ptdtt_lastActivity',

    _parseActivityTs(raw) {
        if (raw === null || raw === undefined || raw === '') return null;
        const n = parseInt(raw, 10);
        return (Number.isFinite(n) && n > 0) ? n : null;
    },

    _readStoredActivityRaw() {
        const isRemembered = (typeof Auth !== 'undefined' && typeof Auth._isRememberedToken === 'function')
            ? Auth._isRememberedToken()
            : false;
        let lsTs = null;
        let ssTs = null;
        try { lsTs = (typeof localStorage !== 'undefined') ? this._parseActivityTs(localStorage.getItem(this._IDLE_KEY)) : null; } catch (_) {}
        try { ssTs = (typeof sessionStorage !== 'undefined') ? this._parseActivityTs(sessionStorage.getItem(this._IDLE_KEY)) : null; } catch (_) {}
        if (isRemembered) {
            return lsTs !== null ? lsTs : ssTs;
        }
        // Tab-isolated session: honor sessionStorage, except if localStorage is strictly older (backdated/expired guard)
        if (ssTs !== null && lsTs !== null && lsTs < ssTs) {
            return lsTs;
        }
        return ssTs !== null ? ssTs : lsTs;
    },

    _getLastActivity() {
        const ts = this._readStoredActivityRaw();
        return ts !== null ? ts : Date.now();
    },

    _isIdleExpired(now = Date.now()) {
        const ts = this._readStoredActivityRaw();
        return ts !== null && (now - ts) >= this.IDLE_TIMEOUT;
    },

    _setLastActivity(force = false) {
        if (!force && (typeof Auth === 'undefined' || !Auth.isLoggedIn())) return;
        const now = Date.now();
        if (!force && this._lastActivityWriteTs && (now - this._lastActivityWriteTs) < this.IDLE_WRITE_THROTTLE_MS) {
            return;
        }
        this._lastActivityWriteTs = now;
        const val = String(now);
        try {
            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem(this._IDLE_KEY, val);
            }
        } catch (_) {}
        const isRemembered = (typeof Auth !== 'undefined' && typeof Auth._isRememberedToken === 'function')
            ? Auth._isRememberedToken()
            : false;
        try {
            if (isRemembered && typeof localStorage !== 'undefined') {
                localStorage.setItem(this._IDLE_KEY, val);
            } else if (force && typeof localStorage !== 'undefined' && (typeof Auth === 'undefined' || !localStorage.getItem(Auth.TOKEN_KEY))) {
                localStorage.removeItem(this._IDLE_KEY);
            }
        } catch (_) {}
    },

    _clearIdleCountdown() {
        if (this._idleCountdownTimer) {
            clearInterval(this._idleCountdownTimer);
            this._idleCountdownTimer = null;
        }
    },

    _sendIdleLogoutBeacon(token) {
        if (!token || typeof fetch !== 'function') return;
        try {
            fetch('/api/auth/logout', {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + token,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ reason: 'idle' }),
                keepalive: true
            }).catch(() => {});
        } catch (_) {}
    },

    _performIdleLogout(prefillUser = '', currentPage = '') {
        if (this._idleTimer) {
            clearInterval(this._idleTimer);
            this._idleTimer = null;
        }
        this._clearIdleCountdown();
        this._idleWarned = false;
        this._lastActivityWriteTs = 0;
        document.getElementById('idle-warning-bar')?.remove();
        const activeTok = (typeof Auth !== 'undefined' && typeof Auth.getToken === 'function') ? Auth.getToken() : null;
        const lastUser = prefillUser || (typeof Auth !== 'undefined' ? (Auth.getSession()?.username || '') : '');
        const lastPage = currentPage || this.currentPage || 'dashboard';
        if (lastUser) {
            this._saveReturnContext(lastUser, lastPage);
        }
        this._sendIdleLogoutBeacon(activeTok);
        if (typeof Auth !== 'undefined' && typeof Auth.logout === 'function') {
            Auth.logout({ preserveReturnContext: true, reason: 'idle' });
        }
        this.showLogin(lastUser, { reason: 'idle' });
    },

    _startIdleTimer() {
        // Only initialize timestamp if missing so page reloads preserve accumulated idle time
        if (this._readStoredActivityRaw() === null) {
            this._setLastActivity(true);
        } else {
            this._lastActivityWriteTs = this._readStoredActivityRaw() || 0;
        }

        if (!this._idleListenersBound) {
            this._idleListenersBound = true;
            // Track user activity — check expiry BEFORE resetting timestamp (BUG-378)
            const resetIdle = () => {
                if (typeof Auth === 'undefined' || !Auth.isLoggedIn()) return;
                if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
                if (this._isIdleExpired()) {
                    this._checkIdle();
                    return;
                }
                if (this._idleWarned) {
                    this._idleWarned = false;
                    this._clearIdleCountdown();
                    document.getElementById('idle-warning-bar')?.remove();
                    this._setLastActivity(true);
                    return;
                }
                this._setLastActivity(false);
            };

            ['pointerdown', 'mousedown', 'mousemove', 'keydown', 'click', 'scroll', 'wheel',
                'touchstart', 'touchmove', 'touchend'].forEach(evt => {
                    document.addEventListener(evt, resetIdle, { passive: true });
                });

            // Visibility change — crucial for mobile (timers freeze when tab/app is hidden)
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible' && Auth.isLoggedIn()) {
                    this._checkIdle();
                }
            });

            // Also check on window focus (some mobile browsers use this instead)
            window.addEventListener('focus', () => {
                if (Auth.isLoggedIn()) this._checkIdle();
            });

            // iOS Safari / PWA bfcache restore & lifecycle resume (BUG-378)
            window.addEventListener('pageshow', () => {
                if (Auth.isLoggedIn()) this._checkIdle();
            });
            document.addEventListener('resume', () => {
                if (Auth.isLoggedIn()) this._checkIdle();
            });
        }

        // Periodic check every 5 seconds for crisp expiry enforcement
        if (this._idleTimer) clearInterval(this._idleTimer);
        this._idleTimer = setInterval(() => this._checkIdle(), 5000);
        // Immediate check in case session was close to or past threshold on entry
        this._checkIdle();
    },

    _checkIdle() {
        if (typeof Auth === 'undefined' || !Auth.isLoggedIn()) return;

        const idle = Date.now() - this._getLastActivity();

        // Logout khi không hoạt động sau 15 phút (IDLE_TIMEOUT = 15 * 60 * 1000)
        if (idle >= this.IDLE_TIMEOUT) {
            this._performIdleLogout(Auth.getSession()?.username || '', this.currentPage || 'dashboard');
            return;
        }

        // Warning at 14 min (1 min before logout) with live second countdown
        if (idle >= this.IDLE_WARNING) {
            if (!this._idleWarned) {
                this._idleWarned = true;
                this._showIdleWarning();
            } else {
                this._updateIdleWarningCountdown(idle);
            }
        } else if (this._idleWarned) {
            this._idleWarned = false;
            this._clearIdleCountdown();
            document.getElementById('idle-warning-bar')?.remove();
        }
    },

    _updateIdleWarningCountdown(idleMs) {
        const span = document.getElementById('idle-countdown-text');
        if (!span) return;
        const remainSec = Math.max(1, Math.ceil((this.IDLE_TIMEOUT - idleMs) / 1000));
        span.textContent = `${remainSec} giây`;
    },

    _showIdleWarning() {
        const existing = document.getElementById('idle-warning-bar');
        if (existing) existing.remove();

        const idle = Date.now() - this._getLastActivity();
        const remainSec = Math.max(1, Math.ceil((this.IDLE_TIMEOUT - idle) / 1000));
        const bar = document.createElement('div');
        bar.id = 'idle-warning-bar';
        // U5: CSS class thay inline style (base.css #idle-warning-bar)
        bar.innerHTML = `⚠️ Bạn sẽ bị đăng xuất trong <strong id="idle-countdown-text">${remainSec} giây</strong> nữa do không hoạt động. Chạm vào đây để tiếp tục.`;
        bar.onclick = () => {
            this._setLastActivity(true);
            this._idleWarned = false;
            this._clearIdleCountdown();
            bar.remove();
        };
        document.body.appendChild(bar);

        this._clearIdleCountdown();
        this._idleCountdownTimer = setInterval(() => this._checkIdle(), 1000);
    },

    // === Mobile Header (4 semantic buttons: Search, Bell, Avatar Menu, Logout) ===
    updateMobileHeader() {
        const session = Auth.getSession();
        const area = document.getElementById('mobile-user-area');
        if (!session || !area) return;

        this.closeMobileAccountMenu();
        const staffRec = (typeof Store !== 'undefined' && Store.getById)
            ? (Store.getById('staff', Number(session.staffId)) || null)
            : null;
        const rawAvatarColor = (staffRec && staffRec.color) || session.color || 'var(--primary-fill)';
        const avatarColor = (typeof Utils !== 'undefined' && Utils.safeAvatarColor) ? Utils.safeAvatarColor(rawAvatarColor) : rawAvatarColor;
        const displayName = session.name || session.username || 'Tài khoản';
        const initials = (typeof Utils !== 'undefined' && Utils.getInitials) ? Utils.getInitials(displayName) : 'NV';
        const hasPhoto = session.staffId && (typeof STAFF_PHOTO_IDS !== 'undefined') && STAFF_PHOTO_IDS.has(Number(session.staffId));
        const photoVer = (typeof window !== 'undefined' && window.REQUIRED_VER) ? `?v=${window.REQUIRED_VER}` : '';
        const escName = (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml(displayName) : displayName;

        const avatarInner = hasPhoto
            ? `<img src="img/staff/${Number(session.staffId)}.webp${photoVer}" alt="" width="34" height="34" loading="eager" class="staff-avatar-img" onerror="this.style.display='none';var fb=this.nextElementSibling;if(fb){fb.textContent=fb.dataset.initials||'';fb.style.display='flex';}"><span class="staff-avatar-sm" data-initials="${initials}" style="display:none;background:${avatarColor}"></span>`
            : `<span class="staff-avatar-sm" style="background:${avatarColor}">${initials}</span>`;

        area.innerHTML = `
            <button type="button" class="mobile-search-btn" id="mobile-search-btn"
                onclick="GlobalSearch.open()" title="Tìm kiếm" aria-label="Tìm kiếm">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
            </button>
            ${typeof Notifications !== 'undefined' && Notifications.renderBellButton ? Notifications.renderBellButton('mobile') : ''}
            <button type="button" class="mobile-user-avatar" id="mobile-avatar-menu-btn"
                aria-label="Menu tài khoản ${escName}" aria-haspopup="menu" aria-expanded="false"
                title="Menu tài khoản (${escName})" onclick="App.toggleMobileAccountMenu(event)">
                ${avatarInner}
            </button>
            <button type="button" class="mobile-logout-btn" id="mobile-logout-btn" aria-label="Đăng xuất" title="Đăng xuất">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            </button>
        `;

        document.getElementById('mobile-logout-btn').addEventListener('click', () => {
            this.closeMobileAccountMenu();
            Auth.quickSwitchAccount();
        });
        this.updateMobileHeaderTitle(this.currentPage);
    },

    _mobileAccountMenuCleanup: null,

    closeMobileAccountMenu() {
        const menu = document.getElementById('mobile-account-menu');
        if (menu) menu.remove();
        const btn = document.getElementById('mobile-avatar-menu-btn');
        if (btn) btn.setAttribute('aria-expanded', 'false');
        if (typeof this._mobileAccountMenuCleanup === 'function') {
            this._mobileAccountMenuCleanup();
            this._mobileAccountMenuCleanup = null;
        }
    },

    toggleMobileAccountMenu(event) {
        if (event) event.stopPropagation();
        const existing = document.getElementById('mobile-account-menu');
        if (existing) {
            this.closeMobileAccountMenu();
            return;
        }
        const session = Auth.getSession();
        if (!session) return;
        const esc = (typeof Utils !== 'undefined' && Utils.escapeHtml) ? Utils.escapeHtml.bind(Utils) : (s => String(s || ''));
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const isPilot = typeof Notifications !== 'undefined' && typeof Notifications.isPilotUser === 'function' && Notifications.isPilotUser();

        const menu = document.createElement('div');
        menu.id = 'mobile-account-menu';
        menu.className = 'mobile-account-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Menu tài khoản');
        menu.innerHTML = `
            <div class="mobile-account-menu-head">
                <div class="mobile-account-menu-name">${esc(`${session.title ? session.title + ' ' : ''}${session.name || session.username || ''}`.trim())}</div>
                ${session.role ? `<div class="mobile-account-menu-role">${esc(session.role)}</div>` : ''}
            </div>
            <button type="button" role="menuitem" class="mobile-account-menu-item mobile-theme-toggle" id="mobile-theme-toggle-btn"
                onclick="App.toggleTheme(this, { closeMobileMenu: true });"
                aria-label="${isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}">
                <span class="mobile-account-menu-ico" aria-hidden="true">${isDark
                    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
                    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
                }</span>
                <span>${isDark ? 'Giao diện sáng' : 'Giao diện tối'}</span>
            </button>
            ${isPilot ? `
            <button type="button" role="menuitem" class="mobile-account-menu-item" id="mobile-push-settings-btn"
                onclick="App.closeMobileAccountMenu(); Notifications._openPilotDrawer('mobile'); Notifications._switchPilotView('settings');">
                <span class="mobile-account-menu-ico" aria-hidden="true">${typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('settings', 16) : ''}</span>
                <span>Cài đặt Push &amp; Chẩn đoán</span>
            </button>` : ''}
            <button type="button" role="menuitem" class="mobile-account-menu-item" id="mobile-change-pw-btn"
                onclick="App.closeMobileAccountMenu(); Auth.openChangePassword();">
                <span class="mobile-account-menu-ico" aria-hidden="true">${typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('key', 16) : ''}</span>
                <span>Đổi mật khẩu</span>
            </button>
        `;
        document.body.appendChild(menu);

        const avatarBtn = document.getElementById('mobile-avatar-menu-btn');
        if (avatarBtn) avatarBtn.setAttribute('aria-expanded', 'true');

        const onOutside = (ev) => {
            if (!menu.contains(ev.target) && (!avatarBtn || !avatarBtn.contains(ev.target))) {
                this.closeMobileAccountMenu();
            }
        };
        const onKey = (ev) => {
            if (ev.key === 'Escape') this.closeMobileAccountMenu();
        };
        const timer = setTimeout(() => {
            document.addEventListener('click', onOutside);
            document.addEventListener('keydown', onKey);
        }, 0);
        this._mobileAccountMenuCleanup = () => {
            clearTimeout(timer);
            document.removeEventListener('click', onOutside);
            document.removeEventListener('keydown', onKey);
        };
    },

    updateMobileHeaderTitle(page) {
        const titleEl = document.getElementById('mobile-header-title') || document.querySelector('.mobile-header-title');
        if (!titleEl) return;
        const target = page || this.currentPage || 'dashboard';
        titleEl.textContent = this._mobilePageTitles[target] || 'Quản lý Khoa';
    },

    _updateMobileNavScrollFades() {
        const sidebar = document.getElementById('sidebar');
        const nav = sidebar?.querySelector('.sidebar-nav');
        if (!sidebar || !nav) return;
        if (window.innerWidth > 768) {
            sidebar.classList.remove('has-scroll-left', 'has-scroll-right');
            return;
        }
        const hasLeft = nav.scrollLeft > 4;
        const hasRight = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4;
        sidebar.classList.toggle('has-scroll-left', hasLeft);
        sidebar.classList.toggle('has-scroll-right', hasRight);
    },

    _getOrCreateMobileNavTooltip() {
        let tip = document.getElementById('mobile-nav-tooltip');
        if (!tip) {
            tip = document.createElement('div');
            tip.id = 'mobile-nav-tooltip';
            tip.setAttribute('role', 'tooltip');
            tip.setAttribute('aria-hidden', 'true');
            document.body.appendChild(tip);
        }
        return tip;
    },

    _showMobileNavTooltip(item) {
        if (!item || window.innerWidth > 768) return;
        const label = (item.getAttribute('aria-label') || item.querySelector('span')?.textContent || '').trim();
        if (!label) return;
        const sidebar = document.getElementById('sidebar');
        if (!sidebar) return;

        const tip = this._getOrCreateMobileNavTooltip();
        tip.textContent = label;
        tip.classList.remove('is-visible');

        const sidebarRect = sidebar.getBoundingClientRect();
        const itemRect = item.getBoundingClientRect();
        const tipW = tip.offsetWidth || 96;
        const tipH = tip.offsetHeight || 30;
        const centeredLeft = itemRect.left + (itemRect.width / 2) - (tipW / 2);
        const clampedLeft = Math.max(8, Math.min(window.innerWidth - tipW - 8, centeredLeft));
        const topPos = Math.max(8, sidebarRect.top - tipH - 8);

        tip.style.left = `${Math.round(clampedLeft)}px`;
        tip.style.top = `${Math.round(topPos)}px`;
        tip.setAttribute('aria-hidden', 'false');
        tip.classList.add('is-visible');

        if (this._mobileNavTooltipTimer) clearTimeout(this._mobileNavTooltipTimer);
        this._mobileNavTooltipTimer = setTimeout(() => {
            this._hideMobileNavTooltip();
        }, 1200);
    },

    _hideMobileNavTooltip() {
        if (this._mobileNavTooltipTimer) {
            clearTimeout(this._mobileNavTooltipTimer);
            this._mobileNavTooltipTimer = null;
        }
        const tip = document.getElementById('mobile-nav-tooltip');
        if (tip) {
            tip.classList.remove('is-visible');
            tip.setAttribute('aria-hidden', 'true');
        }
    },

    // === Sidebar User ===
    updateSidebarUser() {
        const session = Auth.getSession();
        if (!session) return;

        const footer = document.getElementById('sidebar-footer');
        footer.innerHTML = `
            <!-- U2: Dark mode toggle — nằm trước user info -->
            <div class="sidebar-theme-area">
                <button
                    id="theme-toggle-btn"
                    class="theme-toggle-btn"
                    onclick="App.toggleTheme(this)"
                    aria-pressed="false"
                    aria-label="Giao diện tối"
                    title="Giao diện tối">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
                    </svg>
                </button>
                <span class="theme-toggle-label" id="theme-toggle-label">Giao diện tối</span>
            </div>
            <div class="sidebar-bell-area">
                ${typeof Notifications !== 'undefined' && Notifications.renderBellButton ? Notifications.renderBellButton('desktop') : ''}
                <span class="notif-bell-label">Thông báo</span>
            </div>
            <div class="user-info" id="user-info-toggle">
                ${Utils.renderAvatar({ id: session.staffId, name: session.name, color: session.color || 'var(--primary-fill)' }, 'sm', { extraClass: 'user-avatar' })}
                <div class="user-details">
                    <span class="user-name">${session.title} ${session.name}</span>
                    <span class="user-role">${session.role}</span>
                </div>
            </div>
            ${session.isSuperAdmin ? `<div class="sidebar-admin-btns">
                <button class="btn btn-secondary btn-sm sidebar-admin-btns__btn" onclick="Auth.openChangePassword()" aria-label="Đổi mật khẩu" title="Đổi mật khẩu cá nhân">${typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('key', 14) : ''}<span class="sidebar-btn-text"> Đổi MK</span></button>
                <button class="btn btn-secondary btn-sm sidebar-admin-btns__btn" onclick="Auth.openManagePasswords()" aria-label="Quản lý tài khoản" title="Quản lý tài khoản">${typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('users', 14) : ''}<span class="sidebar-btn-text"> Quản lý TK</span></button>
            </div>
            <button class="btn btn-secondary btn-sm sidebar-full-btn" onclick="App.openAuditLog()" aria-label="Lịch sử hoạt động" title="Lịch sử hoạt động">${typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('clipboard', 14) : ''}<span class="sidebar-btn-text"> Lịch sử hoạt động</span></button>` : `<button class="btn btn-secondary btn-sm sidebar-full-btn" onclick="Auth.openChangePassword()" aria-label="Đổi mật khẩu" title="Đổi mật khẩu cá nhân">${typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('key', 14) : ''}<span class="sidebar-btn-text"> Đổi mật khẩu</span></button>`}
            <button class="btn btn-secondary btn-sm sidebar-full-btn-spaced" onclick="Onboarding.start()" aria-label="Hướng dẫn sử dụng" title="Hướng dẫn sử dụng">${typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('help-circle', 14) : ''}<span class="sidebar-btn-text"> Hướng dẫn sử dụng</span></button>
            <button class="logout-btn" id="logout-btn" aria-label="Đăng xuất" title="Đăng xuất">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="logout-btn-icon" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                <span class="sidebar-btn-text">Đăng xuất</span>
            </button>
        `;

        // Sync theme toggle UI ngay sau khi render
        this._updateThemeToggleUI();

        // Bind events with proper propagation handling
        document.getElementById('user-info-toggle').addEventListener('click', (e) => {
            e.stopPropagation();
            const btn = document.getElementById('logout-btn');
            if (btn) btn.classList.toggle('show');
        });

        document.getElementById('logout-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            Auth.quickSwitchAccount();
        });
    },

    // === Navigation ===
    bindNavigation() {
        if (this._navBound) return;
        this._navBound = true;

        const sidebarNav = document.querySelector('#sidebar .sidebar-nav');
        if (sidebarNav) {
            sidebarNav.addEventListener('scroll', () => {
                this._updateMobileNavScrollFades();
                this._hideMobileNavTooltip();
            }, { passive: true });
        }
        window.addEventListener('resize', () => {
            this._updateMobileNavScrollFades();
            this._hideMobileNavTooltip();
        }, { passive: true });

        document.querySelectorAll('.nav-item').forEach(item => {
            let lpTimer = null;
            let startX = 0;
            let startY = 0;

            const cancelLongPress = () => {
                if (lpTimer) {
                    clearTimeout(lpTimer);
                    lpTimer = null;
                }
            };

            item.addEventListener('pointerdown', (e) => {
                if (window.innerWidth > 768) return;
                if (e.button && e.button !== 0) return;
                cancelLongPress();
                item._lpSuppressUntil = 0;
                startX = e.clientX || 0;
                startY = e.clientY || 0;
                lpTimer = setTimeout(() => {
                    lpTimer = null;
                    item._lpSuppressUntil = Date.now() + 600;
                    this._showMobileNavTooltip(item);
                }, 350);
            });

            item.addEventListener('pointermove', (e) => {
                if (!lpTimer) return;
                const dx = Math.abs((e.clientX || 0) - startX);
                const dy = Math.abs((e.clientY || 0) - startY);
                if (dx > 8 || dy > 8) {
                    cancelLongPress();
                    this._hideMobileNavTooltip();
                }
            });

            item.addEventListener('pointerup', () => {
                cancelLongPress();
            });

            item.addEventListener('pointercancel', () => {
                cancelLongPress();
                this._hideMobileNavTooltip();
            });

            item.addEventListener('contextmenu', (e) => {
                if (window.innerWidth <= 768) e.preventDefault();
            });

            item.addEventListener('click', (e) => {
                e.preventDefault();
                if (item._lpSuppressUntil && Date.now() < item._lpSuppressUntil) {
                    item._lpSuppressUntil = 0;
                    return;
                }
                const page = item.dataset.page;
                this.navigate(page);
            });

            item.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.navigate(item.dataset.page);
                }
            });
        });

        this._updateMobileNavScrollFades();

        // Global shortcuts for schedule: Ctrl/Cmd+Z (undo) and Ctrl/Cmd+S (save)
        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
                if (App.currentPage === 'schedule') {
                    const tag = (document.activeElement?.tagName || '').toLowerCase();
                    if (tag !== 'input' && tag !== 'textarea') {
                        e.preventDefault();
                        SchedulePage.undo();
                    }
                }
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.shiftKey && !e.altKey) {
                if (
                    App.currentPage === 'schedule'
                    && typeof SchedulePage !== 'undefined'
                    && typeof SchedulePage.canEditCurrentWeek === 'function'
                    && SchedulePage.canEditCurrentWeek()
                ) {
                    e.preventDefault();
                    SchedulePage.saveSchedule();
                }
            }
        });
    },

    bindModal() {
        document.getElementById('modal-close').addEventListener('click', () => {
            if (Auth.getSession()?.mustChangePassword) return;
            Modal.close();
        });
        document.getElementById('modal-overlay').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) {
                if (Auth.getSession()?.mustChangePassword) return;
                Modal.close();
            }
        });
    },

    navigate(page, opts = {}) {
        // Guard: archived tabs (disabled)
        if (page === 'patients' || page === 'tasks') {
            return Promise.resolve(null);
        }
        // Guard: admin-only pages (surgery-stats allows scoped column verifiers)
        if (this._adminOnlyPages.includes(page) && !this._canAccessAdminOrScopedPage(page)) {
            Toast.show('⛔ Chức năng này chỉ dành cho quản trị viên.', 'error');
            return Promise.resolve(null);
        }
        // Guard: super-admin-only pages
        if (this._superAdminOnlyPages.includes(page) && !this.isSuperAdmin()) {
            Toast.show('⛔ Chức năng này chỉ dành cho Super Admin.', 'error');
            return Promise.resolve(null);
        }
        // Guard: Departmental Surgery Approval canary rollout gate
        if (page === 'surgery-approval' && (typeof SurgeryApprovalPage === 'undefined' || !SurgeryApprovalPage.isFeatureVisibleForCurrentUser())) {
            Toast.show('🔒 Tab Duyệt mổ hiện đang trong giai đoạn kiểm thử dành cho Super Admin.', 'info');
            return Promise.resolve(null);
        }
        // Guard: warn before leaving schedule with unsaved edits (FEAT-375)
        if (
            this.currentPage === 'schedule'
            && page !== 'schedule'
            && !(opts && opts.skipUnsavedGuard)
            && typeof SchedulePage !== 'undefined'
            && typeof SchedulePage.hasUnsavedChanges === 'function'
            && SchedulePage.hasUnsavedChanges()
        ) {
            return new Promise((resolve) => {
                SchedulePage.confirmLeaveIfDirty(
                    'chuyển trang',
                    () => resolve(this.navigate(page, { ...(opts || {}), skipUnsavedGuard: true })),
                    () => resolve(null)
                );
            });
        }

        const seq = ++this._navSeq;
        const prevPage = this.currentPage;
        this.currentPage = page;
        if (page === 'schedule' && prevPage !== 'schedule' && typeof SchedulePage !== 'undefined') {
            SchedulePage._statusStripCollapsed = true;
        }
        this._hideMobileNavTooltip();
        this.closeMobileAccountMenu();
        if (
            typeof UnifiedSurgeryForm !== 'undefined'
            && typeof UnifiedSurgeryForm._isOpen === 'function'
            && UnifiedSurgeryForm._isOpen()
            && !(opts && opts.keepSurgeryForm)
        ) {
            UnifiedSurgeryForm.close();
        }
        if (page !== 'robot-schedule' && typeof RobotTutorial !== 'undefined') {
            RobotTutorial.close({ silent: true });
        }
        if (page !== 'surgery' && typeof SurgeryTutorial !== 'undefined') {
            SurgeryTutorial.close({ silent: true });
        }
        if (page !== 'schedule' && typeof ScheduleTutorial !== 'undefined') {
            ScheduleTutorial.close({ silent: true });
        }

        // Update nav active state + aria-current (A4: accessibility)
        let activeItem = null;
        document.querySelectorAll('.nav-item').forEach(item => {
            const isCurrent = item.dataset.page === page;
            item.classList.toggle('active', isCurrent);
            if (isCurrent) {
                item.setAttribute('aria-current', 'page');
                activeItem = item;
            } else {
                item.removeAttribute('aria-current');
            }
        });

        this._syncMobileMoreActiveState();
        if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.syncHighlights === 'function') {
            MotionPrimitives.syncHighlights(document.getElementById('sidebar'), false);
        }
        this.updateMobileHeaderTitle(page);
        if (activeItem && window.innerWidth <= 768 && activeItem.getAttribute('data-mobile-pinned') !== '0') {
            const reduceMotion = typeof window.matchMedia === 'function'
                && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            try {
                activeItem.scrollIntoView({
                    behavior: reduceMotion ? 'auto' : 'smooth',
                    inline: 'center',
                    block: 'nearest',
                });
            } catch (_) {
                activeItem.scrollIntoView();
            }
            if (typeof requestAnimationFrame === 'function') {
                requestAnimationFrame(() => this._updateMobileNavScrollFades());
            } else {
                this._updateMobileNavScrollFades();
            }
        }

        if (this.pages[page]) {
            this.renderCurrentPage();
            if (typeof Telemetry !== 'undefined') Telemetry.track('tab_view', page);
            return Promise.resolve(this.pages[page]);
        }

        if (this._lazyModules[page]) {
            const mainContent = document.getElementById('main-content');
            if (mainContent) {
                mainContent.innerHTML = (typeof Utils !== 'undefined' && typeof Utils.renderSkeleton === 'function')
                    ? Utils.renderSkeleton({ rows: 4, height: 56 })
                    : `
                        <div class="card" role="status" aria-live="polite" style="padding: 40px 20px; text-align: center;">
                            <div class="fc-spinner" style="margin: 0 auto 12px;"></div>
                            <p style="color: var(--text-muted); margin: 0;">Đang tải phân hệ...</p>
                        </div>
                    `;
                mainContent.style.opacity = '1';
            }
            const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
            return this.ensureModule(page).then((mod) => {
                if (seq !== this._navSeq || this.currentPage !== page) return mod;
                const loadMs = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0);
                this.renderCurrentPage();
                if (typeof Telemetry !== 'undefined') Telemetry.track('tab_view', page, loadMs);
                return mod;
            }).catch((err) => {
                console.error('[App] Lazy load failed:', page, err);
                if (typeof Telemetry !== 'undefined') Telemetry.track('ui_error', 'module_load_error');
                if (seq === this._navSeq && this.currentPage === page) {
                    const mc = document.getElementById('main-content');
                    if (mc) {
                        mc.innerHTML = (typeof Utils !== 'undefined' && typeof Utils.renderErrorState === 'function')
                            ? Utils.renderErrorState({
                                title: 'Không thể tải phân hệ',
                                detail: 'Vui lòng kiểm tra kết nối mạng và thử lại.',
                                retryOnClick: `App.navigate('${page}')`
                            })
                            : `
                                <div class="card sstats-empty-state-card" style="padding: 40px 20px; text-align: center;">
                                    <div class="sstats-empty-icon" style="margin-bottom: 12px;">${typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('alert-triangle', 28) : ''}</div>
                                    <h3 style="margin-bottom: 8px; color: var(--text-primary);">Không thể tải phân hệ</h3>
                                    <p style="color: var(--text-muted); font-size: 0.85rem;">Vui lòng kiểm tra kết nối mạng và thử lại.</p>
                                    <button type="button" class="btn btn-primary" onclick="App.navigate('${page}')" style="margin-top: 12px;">Thử lại</button>
                                </div>
                            `;
                        mc.style.opacity = '1';
                    }
                }
                return null;
            });
        }

        return Promise.resolve(null);
    },

    renderCurrentPage() {
        const pageModule = this.pages[this.currentPage];
        if (!pageModule) {
            if (this._lazyModules[this.currentPage]) {
                this.navigate(this.currentPage);
            }
            return;
        }

        const mainContent = document.getElementById('main-content');
        if (!mainContent) return;

        if (typeof this.updateMobileHeaderTitle === 'function') {
            this.updateMobileHeaderTitle(this.currentPage);
        }

        try {
            const html = pageModule.render();
            mainContent.innerHTML = html;
            mainContent.style.opacity = '1';
            mainContent.style.transform = 'none';

            // Add data freshness timestamp
            const timestamp = document.createElement('div');
            timestamp.className = 'data-timestamp';
            const syncIcon = typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('activity', 13) : '';
            timestamp.innerHTML = `<span style="display:inline-flex;align-items:center;gap:5px;">${syncIcon} Dữ liệu cập nhật lúc <span class="tnum">${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} — ${new Date().toLocaleDateString('vi-VN')}</span></span>`;
            timestamp.style.cssText = 'text-align:right;padding:12px 0 4px;font-size:0.8rem;color:var(--text-muted);opacity:0.75;';
            mainContent.appendChild(timestamp);

            // Run post-render hooks
            if (typeof pageModule.afterRender === 'function') {
                try { pageModule.afterRender(); } catch (errAfter) { console.warn('[App] afterRender error:', errAfter); }
            }

            if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.hydrate === 'function') {
                MotionPrimitives.hydrate(mainContent);
            }

            // Update notification bell badge & onboarding strip
            if (typeof Notifications !== 'undefined' && Notifications.updateBell) {
                Notifications.updateBell();
            }
            if (typeof Notifications !== 'undefined' && typeof Notifications.maybeRenderOnboardingBanner === 'function') {
                Notifications.maybeRenderOnboardingBanner();
            }
        } catch (err) {
            console.error('[App] Render page error:', err);
            mainContent.innerHTML = (typeof Utils !== 'undefined' && typeof Utils.renderErrorState === 'function')
                ? Utils.renderErrorState({
                    title: 'Đã xảy ra sự cố khi tải trang',
                    detail: (err && err.message) ? err.message : 'Vui lòng thử tải lại trang.',
                    retryOnClick: 'App.renderCurrentPage()'
                })
                : `
                    <div class="card sstats-empty-state-card" style="padding: 40px 20px; text-align: center;">
                        <div class="sstats-empty-icon" style="margin-bottom: 12px;">${typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg('alert-triangle', 28) : ''}</div>
                        <h3 style="margin-bottom: 8px; color: var(--text-primary);">Đã xảy ra sự cố khi tải trang</h3>
                        <p style="color: var(--text-muted); font-size: 0.85rem;">${err.message}</p>
                        <button type="button" class="btn btn-primary" onclick="App.renderCurrentPage()" style="margin-top: 12px;">Tải lại trang</button>
                    </div>
                `;
            mainContent.style.opacity = '1';
        }
    },

    // Helper: check if current user is admin (BCN Khoa, Admin, SuperAdmin)
    canAccessSurgeryStats() {
        return this.isAdmin() || (typeof Auth !== 'undefined' && typeof Auth.canVerifyColumns === 'function' && Auth.canVerifyColumns());
    },

    _canAccessAdminOrScopedPage(page) {
        if (page === 'surgery-stats') return this.canAccessSurgeryStats();
        return this.isAdmin();
    },

    isAdmin() {
        const session = Auth.getSession();
        if (!session) return false;
        if (session.isAdmin || session.isSuperAdmin) return true;
        const role = (session.role || '').toLowerCase();
        if (role.includes('trưởng khoa') || role.includes('phó trưởng khoa')) return true;
        const username = (session.username || '').toLowerCase();
        if (username === 'vkan' || username === 'nphuu') return true;
        return false;
    },

    isSuperAdmin() {
        const session = Auth.getSession();
        if (!session) return false;
        if (session.isSuperAdmin) return true;
        const username = (session.username || '').toLowerCase();
        if (username === 'vkan') return true;
        return false;
    },

    getCurrentUser() {
        return Auth.getSession();
    },

    // ===== U2: Dark Mode Toggle =====
    _initTheme() {
        const saved = localStorage.getItem('ptdtt_theme');
        let current = saved;
        if (!current) {
            current = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
            document.documentElement.setAttribute('data-theme', current);
        }
        this._updateThemeToggleUI(current);
        this._updateMetaThemeColor(current);
    },

    _getThemeToggleIconSvg(isDark, size = 16, animate = false) {
        const cls = animate ? ' class="theme-icon-spin"' : '';
        return isDark
            ? `<svg${cls} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <circle cx="12" cy="12" r="5"/>
                <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
                <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
               </svg>`
            : `<svg${cls} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
               </svg>`;
    },

    toggleTheme(triggerEl, opts = {}) {
        const root = document.documentElement;
        const current = this._pendingTheme || root.getAttribute('data-theme') || 'light';
        const next = current === 'dark' ? 'light' : 'dark';

        // FEAT-332: Đo tọa độ tâm nút TRƯỚC khi đóng menu / chạy View Transition
        let el = (triggerEl && typeof triggerEl.getBoundingClientRect === 'function') ? triggerEl : null;
        if (!el && document.activeElement && typeof document.activeElement.matches === 'function') {
            if (document.activeElement.matches('.theme-toggle-btn, .mobile-theme-toggle, .login-theme-toggle')) {
                el = document.activeElement;
            }
        }
        const rect = el ? el.getBoundingClientRect() : null;
        const hasRect = Boolean(rect && (rect.width > 0 || rect.height > 0));
        const x = hasRect ? (rect.left + rect.width / 2) : (window.innerWidth / 2);
        const y = hasRect ? (rect.top + rect.height / 2) : (window.innerHeight / 2);
        const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
        root.style.setProperty('--theme-vt-x', `${Math.round(x * 100) / 100}px`);
        root.style.setProperty('--theme-vt-y', `${Math.round(y * 100) / 100}px`);
        root.style.setProperty('--theme-vt-r', `${Math.ceil(radius)}px`);

        const apply = (animateIcon) => {
            if (opts && opts.closeMobileMenu && typeof this.closeMobileAccountMenu === 'function') {
                this.closeMobileAccountMenu();
            }
            root.setAttribute('data-theme', next);
            localStorage.setItem('ptdtt_theme', next);
            this._updateThemeToggleUI(next, { animateIcon });
            this._updateMetaThemeColor(next);
            this.updateMobileHeader(); // cập nhật icon sun/moon trên mobile header
            // Re-render dashboard trend chart if active
            if (window.DashboardPage && typeof DashboardPage.renderTrendChart === 'function') {
                DashboardPage.renderTrendChart();
            }
            // Nếu đang ở trang login, cập nhật nút toggle tại chỗ để giữ nguyên ô đang gõ
            const loginContainer = document.getElementById('login-container');
            if (loginContainer) {
                const updatedInPlace = this._updateLoginThemeToggleUI(next, { animateIcon });
                if (!updatedInPlace && loginContainer.innerHTML.trim() && window.LoginPage && typeof LoginPage.render === 'function') {
                    loginContainer.innerHTML = LoginPage.render();
                }
            }
        };

        const reducedMotion = Boolean(
            window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );
        if (reducedMotion || typeof document.startViewTransition !== 'function') {
            this._pendingTheme = null;
            apply(false);
            return;
        }

        if (this._activeThemeTransition) {
            try { this._activeThemeTransition.skipTransition(); } catch (_) {}
        }

        this._pendingTheme = next;
        root.classList.add('theme-vt-active');

        let vt;
        try {
            vt = document.startViewTransition(() => {
                apply(true);
            });
        } catch (_) {
            root.classList.remove('theme-vt-active');
            this._activeThemeTransition = null;
            this._pendingTheme = null;
            apply(false);
            return;
        }

        this._activeThemeTransition = vt;
        const cleanup = () => {
            if (this._activeThemeTransition === vt) {
                root.classList.remove('theme-vt-active');
                this._activeThemeTransition = null;
                this._pendingTheme = null;
            }
        };
        if (vt && vt.finished && typeof vt.finished.finally === 'function') {
            vt.finished.catch(() => {}).finally(cleanup);
        } else {
            cleanup();
        }
    },

    _updateThemeToggleUI(theme, opts = {}) {
        const btn = document.getElementById('theme-toggle-btn');
        if (!btn) return;
        const isDark = (theme || document.documentElement.getAttribute('data-theme')) === 'dark';
        const labelText = isDark ? 'Giao diện sáng' : 'Giao diện tối';
        btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
        btn.setAttribute('aria-label', labelText);
        btn.title = labelText;
        // Cập nhật label text hiển thị bên cạnh nút
        const label = document.getElementById('theme-toggle-label');
        if (label) label.textContent = labelText;
        // Swap icon sun / moon
        btn.innerHTML = this._getThemeToggleIconSvg(isDark, 16, Boolean(opts && opts.animateIcon));
    },

    _updateLoginThemeToggleUI(theme, opts = {}) {
        const loginContainer = document.getElementById('login-container');
        if (!loginContainer) return false;
        const btn = loginContainer.querySelector('.login-theme-toggle');
        if (!btn) return false;
        const isDark = (theme || document.documentElement.getAttribute('data-theme')) === 'dark';
        btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
        btn.setAttribute('aria-label', isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối');
        btn.title = isDark ? 'Giao diện sáng' : 'Giao diện tối';
        btn.innerHTML = this._getThemeToggleIconSvg(isDark, 18, Boolean(opts && opts.animateIcon));
        return true;
    },

    _updateMetaThemeColor(theme) {
        const color = theme === 'dark' ? '#0C1022' : '#FFFFFF';
        document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
            meta.setAttribute('content', color);
        });
    }
};

// Boot
// Note: Using defer on this script means DOM is already parsed when we run.
// DOMContentLoaded has already fired, so we call App.init() directly.
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => App.init());
} else {
    App.init();
}
