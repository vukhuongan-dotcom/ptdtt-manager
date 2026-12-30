// ===== SERVICE WORKER — PTDTT Manager PWA (Smart SW v1) =====
const CACHE_VERSION = '2612301000';
const CACHE_NAME = 'ptdtt-v' + CACHE_VERSION;
const SW_PROTOCOL = 'ptdtt-smart-sw-v1';

const UNVERSIONED_CORE_URLS = [
    '/',
    '/index.html',
    '/manifest.json',
    '/img/logo-khoa.jpg',
    '/img/favicon.ico',
    '/img/icon-192.png',
    '/img/favicon-48.png',
    '/sounds/notif-alert.wav'
];

const VERSIONED_CORE_PATHS = new Set([
    '/css/app.bundle.css',
    '/js/data.js',
    '/js/store.js',
    '/js/auth.js',
    '/js/staff-photos.js',
    '/js/icons.js',
    '/js/utils.js',
    '/js/telemetry.js',
    '/js/surgery-metrics.js',
    '/js/dashboard.js',
    '/js/staff.js',
    '/js/schedule.js',
    '/js/unified-surgery-form.js',
    '/js/surgery.js',
    '/js/robot-schedule.js',
    '/js/surgery-approval.js',
    '/js/emr.js',
    '/js/notifications.js',
    '/js/search.js',
    '/js/motion-primitives.js',
    '/js/onboarding.js',
    '/js/app.js'
]);

const VERSIONED_LAZY_PATHS = new Set([
    '/js/staff-tracking.js',
    '/js/plans.js',
    '/js/disease-taxonomy.generated.js',
    '/js/disease-model.js',
    '/js/surgery-stats.js',
    '/js/sstats-overview.js',
    '/js/sstats-doctor.js',
    '/js/sstats-summary.js',
    '/js/sstats-disease.js',
    '/js/sstats-column-verify.js',
    '/js/rooms.js',
    '/js/reports.js',
    '/js/research.js',
    '/js/conferences.js',
    '/js/nckh.js',
    '/js/audit-log.js'
]);

const PRECACHE_CORE_URLS = [
    ...UNVERSIONED_CORE_URLS,
    ...Array.from(VERSIONED_CORE_PATHS, p => `${p}?v=${CACHE_VERSION}`)
];

const RUNTIME_UNVERSIONED_PATHS = new Set([
    '/js/xlsx.full.min.js',
    '/js/html2canvas.min.js',
    '/js/chart.umd.min.js',
    '/img/logo-mark.png',
    '/img/logo-symbol.png',
    '/img/icon-512.png',
    '/img/icon-maskable-192.png',
    '/img/icon-maskable-512.png',
    '/img/apple-touch-icon.png',
    '/img/favicon-16.png',
    '/img/favicon-32.png',
    '/fonts/be-vietnam-pro-latin-400-normal.woff2',
    '/fonts/be-vietnam-pro-latin-500-normal.woff2',
    '/fonts/be-vietnam-pro-latin-600-normal.woff2',
    '/fonts/be-vietnam-pro-latin-700-normal.woff2',
    '/fonts/be-vietnam-pro-vietnamese-400-normal.woff2',
    '/fonts/be-vietnam-pro-vietnamese-500-normal.woff2',
    '/fonts/be-vietnam-pro-vietnamese-600-normal.woff2',
    '/fonts/be-vietnam-pro-vietnamese-700-normal.woff2',
    '/fonts/noto-sans-latin-400-normal.woff2',
    '/fonts/noto-sans-latin-500-normal.woff2',
    '/fonts/noto-sans-latin-600-normal.woff2',
    '/fonts/noto-sans-latin-700-normal.woff2',
    '/fonts/noto-sans-vietnamese-400-normal.woff2',
    '/fonts/noto-sans-vietnamese-500-normal.woff2',
    '/fonts/noto-sans-vietnamese-600-normal.woff2',
    '/fonts/noto-sans-vietnamese-700-normal.woff2',
    '/fonts/jetbrains-mono-400-normal.woff2',
    '/fonts/jetbrains-mono-700-normal.woff2'
]);

const UNVERSIONED_CORE_SET = new Set(UNVERSIONED_CORE_URLS);

function isRuntimeCacheablePath(pathname) {
    return RUNTIME_UNVERSIONED_PATHS.has(pathname) || /^\/img\/staff\/\d+(-lg)?\.webp$/.test(pathname);
}

function isCacheableResponse(response) {
    return Boolean(response && response.ok && response.status === 200 && response.type === 'basic');
}

async function notifyClientReloadRequired(clientId, reason, path) {
    try {
        if (clientId && self.clients && typeof self.clients.get === 'function') {
            const client = await self.clients.get(clientId);
            if (client) {
                client.postMessage({ type: 'RELOAD_REQUIRED', reason, path, swBuild: CACHE_VERSION });
                return;
            }
        }
        if (self.clients && typeof self.clients.matchAll === 'function') {
            const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
            all.forEach(c => c.postMessage({ type: 'RELOAD_REQUIRED', reason, path, swBuild: CACHE_VERSION }));
        }
    } catch (_) { /* noop */ }
}

// Install: precache only light core assets; reuse browser HTTP cache for versioned URLs.
// Do NOT skipWaiting() while another active SW already controls open tabs.
self.addEventListener('install', event => {
    const hadActive = Boolean(self.registration && self.registration.active);
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache =>
            Promise.all(
                PRECACHE_CORE_URLS.map(u => {
                    const req = new Request(u, { cache: u.includes('?v=') ? 'default' : 'no-cache' });
                    return fetch(req).then(resp => {
                        if (!isCacheableResponse(resp)) {
                            throw new Error(`Precache failed for ${u}: status ${resp ? resp.status : 'unknown'}`);
                        }
                        return cache.put(req, resp);
                    });
                })
            )
        ).then(() => {
            if (!hadActive) {
                return self.skipWaiting();
            }
            return undefined;
        })
    );
});

self.addEventListener('message', event => {
    const data = event.data || {};
    if (data.type === 'PING_SW_META' && event.ports && event.ports[0]) {
        event.ports[0].postMessage({
            protocol: SW_PROTOCOL,
            build: CACHE_VERSION,
            supportsQueryStrict: true
        });
        return;
    }
    if (data.type === 'SKIP_WAITING') {
        self.skipWaiting();
        return;
    }
    if (data.type === 'CLEAR_READ_NOTIFICATIONS') {
        const ids = new Set((Array.isArray(data.ids) ? data.ids : []).map(x => String(x)));
        if (ids.size > 0 && self.registration && typeof self.registration.getNotifications === 'function') {
            event.waitUntil(
                self.registration.getNotifications().then(list => {
                    list.forEach(n => {
                        const nid = n && n.data && n.data.notifId != null ? String(n.data.notifId) : '';
                        const ntag = String((n && n.tag) || '');
                        if ((nid && ids.has(nid)) || (ntag.startsWith('notif_') && ids.has(ntag.slice(6)))) {
                            try { n.close(); } catch (_) {}
                        }
                    });
                }).catch(() => {})
            );
        }
        if (data.unreadCount != null && self.navigator) {
            try {
                const cnt = Number(data.unreadCount || 0);
                if (cnt > 0 && typeof self.navigator.setAppBadge === 'function') {
                    self.navigator.setAppBadge(cnt).catch(() => {});
                } else if (cnt <= 0 && typeof self.navigator.clearAppBadge === 'function') {
                    self.navigator.clearAppBadge().catch(() => {});
                }
            } catch (_) {}
        }
    }
});

// Web Push: always call showNotification() (prevents iOS Safari permission revocation)
self.addEventListener('push', event => {
    let payload = {};
    try {
        if (event.data) payload = event.data.json() || {};
    } catch (_) {
        try {
            const txt = event.data ? event.data.text() : '';
            if (txt) payload = { body: txt };
        } catch (__) { payload = {}; }
    }
    const notifId = payload.notifId || Date.now();
    const title = String(payload.title || '🔔 Thông báo PTDTT');
    const body = String(payload.body || 'Bạn có thông báo mới. Chạm để xem chi tiết.');
    const tag = String(payload.tag || ('notif_' + notifId));
    const deepLink = payload.deepLink || { notifId, tab: 'dashboard' };

    event.waitUntil((async () => {
        const prio = String(payload.priority || 'important').toLowerCase();
        const notifOpts = {
            body,
            icon: '/img/icon-192.png',
            badge: '/img/favicon-48.png',
            tag,
            renotify: Boolean(payload.renotify),
            silent: false,
            data: deepLink
        };
        if (prio !== 'info') {
            notifOpts.vibrate = [120, 60, 120];
        }
        try {
            await self.registration.showNotification(title, notifOpts);
        } catch (err) {
            const errMsg = `${(err && err.name) ? err.name : 'Error'}: ${String((err && err.message) || err || 'showNotification failed').slice(0, 120)}`;
            try {
                await self.registration.showNotification(title, {
                    body,
                    tag,
                    silent: false,
                    data: deepLink
                });
            } catch (_) {}
            try {
                if (self.clients && typeof self.clients.matchAll === 'function') {
                    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
                    all.forEach(c => c.postMessage({ type: 'PUSH_ERROR', error: errMsg, notifId, swBuild: CACHE_VERSION, at: Date.now() }));
                }
            } catch (_) {}
        }

        try {
            if (payload.unreadCount != null && self.navigator) {
                const cnt = Number(payload.unreadCount || 0);
                if (cnt > 0 && typeof self.navigator.setAppBadge === 'function') {
                    await self.navigator.setAppBadge(cnt);
                } else if (cnt <= 0 && typeof self.navigator.clearAppBadge === 'function') {
                    await self.navigator.clearAppBadge();
                }
            }
        } catch (_) {}

        try {
            if (self.clients && typeof self.clients.matchAll === 'function') {
                const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
                const pushedAt = Date.now();
                all.forEach(c => {
                    const clientWasVisible = c.visibilityState === 'visible';
                    c.postMessage({
                        type: 'PUSH_RECEIVED',
                        payload,
                        pushedAt,
                        clientWasVisible,
                        allowInAppSound: clientWasVisible
                    });
                });
            }
        } catch (_) {}
    })());
});

self.addEventListener('pushsubscriptionchange', event => {
    event.waitUntil((async () => {
        let renewed = null;
        try {
            const appKey = event.oldSubscription && event.oldSubscription.options
                ? event.oldSubscription.options.applicationServerKey
                : null;
            if (appKey && self.registration && self.registration.pushManager) {
                renewed = await self.registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: appKey
                });
            }
        } catch (_) {}
        try {
            if (self.clients && typeof self.clients.matchAll === 'function') {
                const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
                const subJson = renewed && typeof renewed.toJSON === 'function' ? renewed.toJSON() : null;
                all.forEach(c => c.postMessage({
                    type: 'PUSH_SUBSCRIPTION_CHANGED',
                    subscription: subJson,
                    swBuild: CACHE_VERSION,
                    at: Date.now()
                }));
            }
        } catch (_) {}
    })());
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    const dl = (event.notification && event.notification.data) || {};
    const nid = dl.notifId ? String(dl.notifId) : '';
    const tab = dl.tab ? String(dl.tab) : 'dashboard';
    const targetUrl = nid
        ? `/?notif_id=${encodeURIComponent(nid)}&notif_tab=${encodeURIComponent(tab)}`
        : '/';

    event.waitUntil((async () => {
        try {
            if (self.clients && typeof self.clients.matchAll === 'function') {
                const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
                for (const c of list) {
                    try {
                        if (c.url && new URL(c.url).origin === self.location.origin) {
                            if (typeof c.focus === 'function') await c.focus();
                            c.postMessage({ type: 'NOTIFICATION_CLICK', deepLink: dl });
                            return;
                        }
                    } catch (_) {}
                }
            }
            if (self.clients && typeof self.clients.openWindow === 'function') {
                await self.clients.openWindow(targetUrl);
            }
        } catch (_) {}
    })());
});

// Activate: remove only old PTDTT caches after all old-build tabs closed & enable Navigation Preload
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(names =>
            Promise.all(
                names.filter(name => name.startsWith('ptdtt-') && name !== CACHE_NAME)
                    .map(name => caches.delete(name))
            )
        ).then(() => {
            if (self.registration && self.registration.navigationPreload && typeof self.registration.navigationPreload.enable === 'function') {
                return self.registration.navigationPreload.enable().catch(() => {});
            }
            return undefined;
        }).then(() => self.clients.claim())
    );
});

// Fetch: query-strict build coherence + Navigation Preload + on-demand runtime caching
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;

    // API & data endpoints: Network only (0% CacheStorage)
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/data')) {
        return;
    }

    // Navigations: Navigation Preload / Network-First when online, fallback to cached shell offline
    if (event.request.mode === 'navigate') {
        event.respondWith((async () => {
            try {
                const preloaded = event.preloadResponse ? await event.preloadResponse : null;
                if (preloaded) return preloaded;
                return await fetch(event.request);
            } catch (_) {
                const cache = await caches.open(CACHE_NAME);
                return cache.match('/index.html');
            }
        })());
        return;
    }

    // Versioned core CSS/JS: exact full request key; NEVER ignoreSearch; NEVER cross-cache mismatch
    if (VERSIONED_CORE_PATHS.has(url.pathname)) {
        const reqV = url.searchParams.get('v');
        if (reqV && reqV !== CACHE_VERSION) {
            event.respondWith(fetch(event.request));
            return;
        }
        if (reqV === CACHE_VERSION) {
            event.respondWith(
                caches.open(CACHE_NAME).then(cache =>
                    cache.match(event.request).then(match => {
                        if (match) return match;
                        return fetch(event.request).then(response => {
                            if (isCacheableResponse(response)) {
                                cache.put(event.request, response.clone());
                            }
                            return response;
                        });
                    })
                ).catch(() => {
                    notifyClientReloadRequired(event.clientId, 'core_asset_miss', url.pathname);
                    return Response.error();
                })
            );
            return;
        }
        event.respondWith(fetch(event.request));
        return;
    }

    // Versioned lazy JS modules: exact ?v=BUILD runtime caching (do NOT emit RELOAD_REQUIRED on offline miss)
    if (VERSIONED_LAZY_PATHS.has(url.pathname)) {
        const reqV = url.searchParams.get('v');
        if (reqV && reqV !== CACHE_VERSION) {
            event.respondWith(fetch(event.request));
            return;
        }
        if (reqV === CACHE_VERSION) {
            event.respondWith(
                caches.open(CACHE_NAME).then(cache =>
                    cache.match(event.request).then(match => {
                        if (match) return match;
                        return fetch(event.request).then(response => {
                            if (isCacheableResponse(response)) {
                                cache.put(event.request, response.clone());
                            }
                            return response;
                        });
                    })
                ).catch(() => Response.error())
            );
            return;
        }
        event.respondWith(fetch(event.request));
        return;
    }

    // Unversioned core + on-demand vendor/fonts/images
    if (UNVERSIONED_CORE_SET.has(url.pathname) || isRuntimeCacheablePath(url.pathname)) {
        const cacheKey = url.search ? event.request : url.pathname;
        event.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                cache.match(cacheKey).then(match => {
                    if (match) return match;
                    return fetch(event.request).then(response => {
                        if (isCacheableResponse(response)) {
                            cache.put(cacheKey, response.clone());
                        }
                        return response;
                    });
                })
            ).catch(() => {
                if (url.pathname.startsWith('/img/staff/')) {
                    return caches.open(CACHE_NAME).then(c => c.match('/img/logo-khoa.jpg'));
                }
                return Response.error();
            })
        );
    }
});
