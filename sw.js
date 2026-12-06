// ===== SERVICE WORKER — PTDTT Manager PWA (Smart SW v1) =====
const CACHE_VERSION = '2612061802';
const CACHE_NAME = 'ptdtt-v' + CACHE_VERSION;
const SW_PROTOCOL = 'ptdtt-smart-sw-v1';

const UNVERSIONED_CORE_URLS = [
    '/',
    '/index.html',
    '/manifest.json',
    '/img/logo-khoa.jpg',
    '/img/favicon.ico'
];

const VERSIONED_CORE_PATHS = new Set([
    '/css/app.bundle.css',
    '/js/data.js',
    '/js/store.js',
    '/js/auth.js',
    '/js/staff-photos.js',
    '/js/utils.js',
    '/js/telemetry.js',
    '/js/surgery-metrics.js',
    '/js/dashboard.js',
    '/js/staff.js',
    '/js/schedule.js',
    '/js/surgery.js',
    '/js/robot-schedule.js',
    '/js/surgery-approval.js',
    '/js/emr.js',
    '/js/notifications.js',
    '/js/search.js',
    '/js/onboarding.js',
    '/js/app.js'
]);

const VERSIONED_LAZY_PATHS = new Set([
    '/js/staff-tracking.js',
    '/js/plans.js',
    '/js/disease-taxonomy.generated.js',
    '/js/disease-model.js',
    '/js/surgery-stats.js',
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
    '/img/icon-192.png',
    '/img/icon-512.png',
    '/img/icon-maskable-192.png',
    '/img/icon-maskable-512.png',
    '/img/apple-touch-icon.png',
    '/img/favicon-16.png',
    '/img/favicon-32.png',
    '/img/favicon-48.png',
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
    '/fonts/noto-sans-vietnamese-700-normal.woff2'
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
    }
});

// Activate: remove only old PTDTT caches after all old-build tabs closed
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(names =>
            Promise.all(
                names.filter(name => name.startsWith('ptdtt-') && name !== CACHE_NAME)
                    .map(name => caches.delete(name))
            )
        ).then(() => self.clients.claim())
    );
});

// Fetch: query-strict build coherence + on-demand runtime caching for unversioned libs/fonts/staff
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;

    // API & data endpoints: Network only (0% CacheStorage)
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/data')) {
        return;
    }

    // Navigations: Network-First when online, fallback to same-build cached shell offline
    if (event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request).catch(() =>
                caches.open(CACHE_NAME).then(cache => cache.match('/index.html'))
            )
        );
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
