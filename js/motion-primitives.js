/* ============================================================================
   js/motion-primitives.js — PTDTT Manager Track 1 Clinical Motion (FEAT-372)
   ----------------------------------------------------------------------------
   Auth-gated, zero-dependency, SPA-safe runtime inspired by Animate UI v2.5.
   Strictly Track 1 (data-mp-track="clinical"):
     - M1/M2: Gliding Highlight (Sidebar, Tabs, Pills, Segmented Controls)
     - M3:    Tactile Copy Feedback (Copy -> Checkmark 1.6s)
     - M4:    Tactile Switch & Checkbox feedback (>= 44px preserved)
     - M5:    Sliding Number Odometer (tabular-nums; animates only on change)
     - M6:    Auto-Height & Smooth <details> (<= 180ms WAAPI, skips > 50 rows)
     - X4:    Export PNG freeze helper (freezeForExport)
   ========================================================================== */
(function (global) {
    'use strict';

    var root = document.documentElement;
    if (!root) return;

    var osReducedMQ = (global.matchMedia && typeof global.matchMedia === 'function')
        ? global.matchMedia('(prefers-reduced-motion: reduce)')
        : { matches: false };

    var currentTempo = 0.9;
    var manualReduced = false;
    var exportFrozen = false;
    var initialized = false;
    var activeObservers = new Set(); // { host, ro, refresh }
    var lastPillRects = new Map();   // groupKey -> { x, y, w, h }
    var prevNumMap = new Map();      // numKey -> number
    var prevBarMap = new Map();      // barKey -> number
    var activeNumRafs = new Map();   // el -> { rafId, finalText }
    var activeWaapiAnims = new Set(); // Animation
    var copyTimers = new WeakMap();
    var mutationObserver = null;
    var hydrateRaf = 0;
    var pendingHydrateRoots = new Set();

    var HIGHLIGHT_CONFIGS = [
        { selector: '.sidebar-nav', itemSelector: ':scope > .nav-item', style: 'sidebar', key: 'sidebar-nav' },
        { selector: '.dash-mobile-tabs', itemSelector: ':scope > .dash-mobile-tab-btn', style: 'bar', key: 'dash-mobile-tabs' },
        { selector: '.surgery-day-pills-row', itemSelector: ':scope > .surgery-day-pill', style: 'bar', key: 'surgery-day-pills' },
        { selector: '.surg-sheet-seg', itemSelector: ':scope > button', style: 'bar', key: 'surg-sheet-seg' },
        { selector: '#usf-stepper', itemSelector: ':scope > .ds-step-btn', style: 'bar', key: 'usf-stepper' },
        { selector: '.ds-seg', itemSelector: ':scope > button', style: 'bar', key: '' },
        { selector: '.rbt-subtabs-wrap', itemSelector: ':scope > .rbt-subtab', style: 'bar', key: 'rbt-subtabs' },
        { selector: '.rbt-seg-group', itemSelector: ':scope > .rbt-seg-btn', style: 'bar', key: '' },
        { selector: '.rbt-doc-tabs', itemSelector: ':scope > button', style: 'bar', key: 'rbt-doc-tabs' },
        { selector: '.rbt-conv-seg', itemSelector: ':scope > .rbt-conv-seg-btn', style: 'bar', key: '' },
        { selector: '.sap-subtabs', itemSelector: ':scope > .sap-subtab-btn', style: 'bar', key: 'sap-subtabs' },
        { selector: '.rm-pod-pills', itemSelector: ':scope > .rm-pod-pill', style: 'bar', key: 'rm-pod-pills' },
        { selector: '.staff-subtabs', itemSelector: ':scope > .staff-subtab', style: 'bar', key: '' },
        { selector: '.sstats-view-tabs', itemSelector: ':scope > .sstats-view-tab', style: 'bar', key: 'sstats-view-tabs' },
        { selector: '.sstats-period-tabs', itemSelector: ':scope > .sstats-period-btn', style: 'bar', key: 'sstats-period-tabs' },
        { selector: '.sstats-dm-filter-pills', itemSelector: ':scope > .sstats-dm-pill', style: 'bar', key: '' },
        { selector: '.sstats-dm-sort-bar', itemSelector: ':scope > .sstats-dm-sort-chip', style: 'bar', key: 'sstats-dm-sort' },
        { selector: '.sstats-dm-mobile-segbar', itemSelector: ':scope > .sstats-dm-mobile-segbtn', style: 'bar', key: 'sstats-dm-segbar' },
        { selector: '.staff-filters', itemSelector: ':scope > button', style: 'bar', key: '' },
        { selector: '.pln-mobile-view-switch', itemSelector: ':scope > .pln-view-tab', style: 'bar', key: 'pln-view-switch' },
        { selector: '.rsch-filter-pills', itemSelector: ':scope > .rsch-pill-btn', style: 'bar', key: 'rsch-filter-pills' },
        { selector: '.conf-time-tabs', itemSelector: ':scope > .conf-time-tab', style: 'bar', key: 'conf-time-tabs' },
        { selector: '.nckh-subtabs', itemSelector: ':scope > .nckh-subtab', style: 'bar', key: 'nckh-subtabs' },
        { selector: '[data-mp-highlight]', itemSelector: '[data-mp-highlight-item]', style: 'pill', key: '' }
    ];

    var ACTIVE_ITEM_SELECTOR = '.active, .is-active, .is-selected, [aria-selected="true"], [aria-current="page"], [aria-pressed="true"], [data-active="true"]';

    function isReducedMotion() {
        return manualReduced || exportFrozen || Boolean(osReducedMQ.matches) || root.dataset.mpReducedMotion === 'true';
    }

    function scaledMs(ms) {
        if (isReducedMotion()) return 0;
        return Math.round(ms * currentTempo);
    }

    function setTempo(value) {
        var num = Number(value);
        currentTempo = (Number.isFinite(num) && num > 0 && num <= 2) ? num : 0.9;
        root.style.setProperty('--mp-tempo', String(currentTempo));
    }

    function stopAllTransientAnimations() {
        activeNumRafs.forEach(function (rec, el) {
            try {
                if (typeof global.cancelAnimationFrame === 'function') global.cancelAnimationFrame(rec.rafId);
            } catch (_) { /* ignore */ }
            if (el && el.isConnected) {
                el.textContent = rec.finalText;
                el.setAttribute('data-mp-rendered', rec.finalText);
                el.setAttribute('aria-label', rec.finalText);
            }
        });
        activeNumRafs.clear();

        activeWaapiAnims.forEach(function (anim) {
            try {
                anim.finish();
            } catch (_) {
                try { anim.cancel(); } catch (__) { /* ignore */ }
            }
        });
        activeWaapiAnims.clear();
    }

    function setReducedMotion(flag) {
        manualReduced = Boolean(flag);
        root.dataset.mpReducedMotion = manualReduced ? 'true' : 'false';
        if (manualReduced) stopAllTransientAnimations();
        syncHighlights(document, true);
    }

    function freezeForExport(flag) {
        exportFrozen = Boolean(flag);
        root.classList.toggle('mp-export-freeze', exportFrozen);
        if (exportFrozen) {
            stopAllTransientAnimations();
            syncHighlights(document, true);
        }
    }

    function pruneObservers() {
        activeObservers.forEach(function (rec) {
            if (!rec.host || !rec.host.isConnected) {
                try {
                    if (rec.ro) rec.ro.disconnect();
                } catch (_) { /* ignore */ }
                activeObservers.delete(rec);
            }
        });
    }

    function queryAllInclusive(scope, selector) {
        var out = [];
        if (!scope || !scope.querySelectorAll) return out;
        if (scope.matches && scope.matches(selector)) out.push(scope);
        var found = scope.querySelectorAll(selector);
        for (var i = 0; i < found.length; i += 1) {
            out.push(found[i]);
        }
        return out;
    }

    function getGroupKey(host, cfg) {
        if (host.dataset && host.dataset.mpGroupKey) return host.dataset.mpGroupKey;
        if (cfg.key) return cfg.key;
        if (host.id) return 'id:' + host.id;
        var aria = host.getAttribute && host.getAttribute('aria-label');
        if (aria) return cfg.selector + ':' + aria;
        return cfg.selector;
    }

    function findActiveItem(host, itemSelector) {
        var items;
        try {
            items = host.querySelectorAll(itemSelector);
        } catch (_) {
            return null;
        }
        for (var i = 0; i < items.length; i += 1) {
            var el = items[i];
            if (el.offsetParent === null) continue;
            if (el.matches && el.matches(ACTIVE_ITEM_SELECTOR)) {
                return el;
            }
        }
        return null;
    }

    function measureItemRect(host, item, style) {
        var hRect = host.getBoundingClientRect();
        var tRect = item.getBoundingClientRect();
        if (hRect.width <= 0 || tRect.width <= 0 || tRect.height <= 0) return null;
        var x = tRect.left - hRect.left + (host.scrollLeft || 0);
        var y = tRect.top - hRect.top + (host.scrollTop || 0);
        if (style === 'bar') {
            var barW = Math.max(18, Math.round(tRect.width * 0.72));
            var barX = Math.round(x + (tRect.width - barW) / 2);
            var barY = Math.round(y + tRect.height - 3);
            return { x: barX, y: barY, w: barW, h: 3 };
        }
        return { x: Math.round(x), y: Math.round(y), w: Math.round(tRect.width), h: Math.round(tRect.height) };
    }

    function applyPillRect(pill, rect, instant) {
        if (!pill || !rect) {
            if (pill) pill.style.opacity = '0';
            return;
        }
        if (instant || isReducedMotion()) {
            var prev = pill.style.transition;
            pill.style.transition = 'none';
            pill.style.width = rect.w + 'px';
            pill.style.height = rect.h + 'px';
            pill.style.transform = 'translate3d(' + rect.x + 'px, ' + rect.y + 'px, 0)';
            pill.style.opacity = '1';
            void pill.offsetWidth;
            pill.style.transition = prev;
        } else {
            pill.style.width = rect.w + 'px';
            pill.style.height = rect.h + 'px';
            pill.style.transform = 'translate3d(' + rect.x + 'px, ' + rect.y + 'px, 0)';
            pill.style.opacity = '1';
        }
    }

    function attachHighlightHost(host, cfg) {
        if (!host || !host.isConnected) return;
        var items;
        try {
            items = host.querySelectorAll(cfg.itemSelector);
        } catch (_) {
            return;
        }
        if (items.length < 2) return;

        var style = (host.dataset && host.dataset.mpPillStyle) || cfg.style || 'bar';
        var groupKey = getGroupKey(host, cfg);
        host.classList.add('mp-highlight-host');
        host.dataset.mpPillStyle = style;
        host.dataset.mpGroupKey = groupKey;

        for (var i = 0; i < items.length; i += 1) {
            items[i].classList.add('mp-highlight-item');
        }

        var pill = host.querySelector(':scope > .mp-highlight-pill');
        var isNewPill = !pill;
        if (isNewPill) {
            pill = document.createElement('span');
            pill.className = 'mp-highlight-pill';
            pill.setAttribute('aria-hidden', 'true');
            host.insertBefore(pill, host.firstChild);
        }

        var refresh = function (instant) {
            if (!host.isConnected) return;
            var active = findActiveItem(host, cfg.itemSelector);
            if (!active) {
                pill.style.opacity = '0';
                return;
            }
            var rect = measureItemRect(host, active, style);
            if (!rect) {
                pill.style.opacity = '0';
                return;
            }
            var prevRect = lastPillRects.get(groupKey);
            if (isNewPill && prevRect && !instant && !isReducedMotion() &&
                (Math.abs(prevRect.x - rect.x) > 1 || Math.abs(prevRect.y - rect.y) > 1)) {
                applyPillRect(pill, prevRect, true);
                isNewPill = false;
                lastPillRects.set(groupKey, rect);
                if (typeof global.requestAnimationFrame === 'function') {
                    global.requestAnimationFrame(function () {
                        if (host.isConnected) applyPillRect(pill, rect, false);
                    });
                } else {
                    applyPillRect(pill, rect, true);
                }
                return;
            }
            isNewPill = false;
            lastPillRects.set(groupKey, rect);
            applyPillRect(pill, rect, instant);
        };

        refresh(false);

        if (host.dataset.mpHighlightReady === 'true') return;
        host.dataset.mpHighlightReady = 'true';

        if (global.ResizeObserver) {
            var ro = new global.ResizeObserver(function () {
                refresh(true);
            });
            ro.observe(host);
            activeObservers.add({ host: host, ro: ro, refresh: refresh });
        }

        host.addEventListener('click', function () {
            if (typeof global.requestAnimationFrame === 'function') {
                global.requestAnimationFrame(function () {
                    refresh(false);
                });
            } else {
                refresh(true);
            }
        });
    }

    function hydrateHighlights(scope) {
        for (var i = 0; i < HIGHLIGHT_CONFIGS.length; i += 1) {
            var cfg = HIGHLIGHT_CONFIGS[i];
            var hosts = queryAllInclusive(scope, cfg.selector);
            for (var j = 0; j < hosts.length; j += 1) {
                attachHighlightHost(hosts[j], cfg);
            }
        }
    }

    function syncHighlights(scope, instant) {
        var target = scope || document;
        activeObservers.forEach(function (rec) {
            if (!rec.host || !rec.host.isConnected) return;
            if (target === document || (target.contains && target.contains(rec.host))) {
                rec.refresh(Boolean(instant));
            }
        });
    }

    /* ------------------------------------------------------------------------
       M3. Tactile Copy Feedback
       ------------------------------------------------------------------------ */
    function flashCopied(btn) {
        if (!btn || !btn.setAttribute) return;
        btn.dataset.mpCopyState = 'copied';

        var badge = btn.querySelector('.mp-copy-check-badge');
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'mp-copy-check-badge';
            badge.setAttribute('aria-hidden', 'true');
            badge.textContent = '\u2713';
            btn.appendChild(badge);
        }

        var prevTimer = copyTimers.get(btn);
        if (prevTimer) clearTimeout(prevTimer);
        var timer = setTimeout(function () {
            if (btn.dataset) delete btn.dataset.mpCopyState;
            if (badge && badge.parentNode === btn) {
                badge.remove();
            }
        }, 1600);
        copyTimers.set(btn, timer);
    }

    /* ------------------------------------------------------------------------
       M4. Tactile Switch & Checkbox
       ------------------------------------------------------------------------ */
    function hydrateControls(scope) {
        var switches = queryAllInclusive(scope, '#usf-btn-first-case, .ds-switch-tile, [role="switch"]');
        for (var i = 0; i < switches.length; i += 1) {
            switches[i].classList.add('mp-tactile-switch');
        }
        var checks = queryAllInclusive(scope, '#sched-nm-absence, .staff-col-robot-chk, input[name="allDay"], .notif-pref-check input[type="checkbox"]');
        for (var j = 0; j < checks.length; j += 1) {
            checks[j].classList.add('mp-tactile-check');
        }
    }

    /* ------------------------------------------------------------------------
       M5. Unified Sliding Number Interpolation (int + decimal/suffix, clean innerText)
       Animates smoothly across digit-length changes (e.g. 3.199 -> 812 -> 0)
       and decimal percentages (e.g. 60.6% -> 48.2%) with zero 0->N initial flicker.
       ------------------------------------------------------------------------ */
    function formatViInt(val) {
        var n = Math.max(0, Math.round(Number(val) || 0));
        return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    }

    function parseMpNumber(raw, decimals) {
        var d = Math.max(0, parseInt(decimals, 10) || 0);
        if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
        var s = String(raw == null ? '' : raw).trim();
        if (!s) return null;
        if (d > 0) {
            var norm = s.replace(/[^\d.,-]/g, '').replace(',', '.');
            var num = parseFloat(norm);
            return Number.isFinite(num) ? num : null;
        }
        var cleaned = s.replace(/[^\d-]/g, '');
        if (!cleaned) return null;
        var n = parseInt(cleaned, 10);
        return Number.isFinite(n) ? n : null;
    }

    function formatMpNumber(val, decimals, suffix) {
        var d = Math.max(0, parseInt(decimals, 10) || 0);
        var suf = suffix || '';
        var num = Number(val);
        if (!Number.isFinite(num)) num = 0;
        if (d > 0) {
            return num.toFixed(d) + suf;
        }
        return formatViInt(num) + suf;
    }

    function animateNumberText(el, fromVal, toVal, decimals, suffix) {
        if (!el) return;
        var prevRec = activeNumRafs.get(el);
        if (prevRec) {
            try {
                if (typeof global.cancelAnimationFrame === 'function') global.cancelAnimationFrame(prevRec.rafId);
            } catch (_) { /* ignore */ }
            activeNumRafs.delete(el);
        }

        var d = Math.max(0, parseInt(decimals, 10) || 0);
        var suf = suffix || '';
        var finalText = formatMpNumber(toVal, d, suf);
        el.setAttribute('aria-label', finalText);
        el.setAttribute('data-mp-sliding-number', 'true');
        el.setAttribute('data-mp-rendered', finalText);

        var dur = scaledMs(220);
        if (dur <= 0 || fromVal === toVal || typeof global.requestAnimationFrame !== 'function') {
            el.textContent = finalText;
            return;
        }

        var startTs = (global.performance && typeof global.performance.now === 'function')
            ? global.performance.now()
            : Date.now();
        el.textContent = formatMpNumber(fromVal, d, suf);

        var step = function (now) {
            if (!el.isConnected || exportFrozen || isReducedMotion()) {
                activeNumRafs.delete(el);
                if (el.isConnected) el.textContent = finalText;
                return;
            }
            var curTs = (typeof now === 'number') ? now : Date.now();
            var t = Math.max(0, Math.min(1, (curTs - startTs) / dur));
            var ease = 1 - Math.pow(1 - t, 3);
            if (t >= 1) {
                activeNumRafs.delete(el);
                el.textContent = finalText;
                return;
            }
            el.textContent = formatMpNumber(fromVal + (toVal - fromVal) * ease, d, suf);
            var nextRaf = global.requestAnimationFrame(step);
            activeNumRafs.set(el, { rafId: nextRaf, finalText: finalText });
        };

        var rafId = global.requestAnimationFrame(step);
        activeNumRafs.set(el, { rafId: rafId, finalText: finalText });
    }

    function updateSlidingNumber(el, nextValue, animate) {
        if (!el) return;
        var d = Math.max(0, parseInt(el.dataset.mpDecimals || '0', 10) || 0);
        var suf = el.dataset.mpSuffix || '';
        var prevRaw = el.dataset.mpValue !== undefined ? el.dataset.mpValue : el.textContent;
        var prevVal = parseMpNumber(prevRaw, d);
        var nextVal = parseMpNumber(nextValue, d);
        if (nextVal === null) nextVal = 0;
        var finalText = formatMpNumber(nextVal, d, suf);
        el.dataset.mpValue = String(nextVal);
        if (el.dataset.mpNumKey) prevNumMap.set(el.dataset.mpNumKey, nextVal);

        if (!animate || isReducedMotion() || prevVal === null || prevVal === nextVal) {
            var prevRec = activeNumRafs.get(el);
            if (prevRec) {
                try {
                    if (typeof global.cancelAnimationFrame === 'function') global.cancelAnimationFrame(prevRec.rafId);
                } catch (_) { /* ignore */ }
                activeNumRafs.delete(el);
            }
            el.setAttribute('aria-label', finalText);
            el.setAttribute('data-mp-rendered', finalText);
            el.setAttribute('data-mp-sliding-number', 'true');
            el.textContent = finalText;
            return;
        }

        animateNumberText(el, prevVal, nextVal, d, suf);
    }

    function hydrateSlidingNumbers(scope) {
        var nodes = queryAllInclusive(scope, '[data-mp-num-key]');
        for (var i = 0; i < nodes.length; i += 1) {
            var el = nodes[i];
            if (el.dataset.mpNumHydrated === 'true') continue;
            el.dataset.mpNumHydrated = 'true';

            var key = el.dataset.mpNumKey;
            var d = Math.max(0, parseInt(el.dataset.mpDecimals || '0', 10) || 0);
            var suf = el.dataset.mpSuffix || '';
            var rawSrc = el.dataset.mpValue !== undefined ? el.dataset.mpValue : el.textContent;
            var nextVal = parseMpNumber(rawSrc, d);
            if (!key || nextVal === null) continue;

            if (!prevNumMap.has(key)) {
                // First render: keep static value (zero 0->N flicker)
                prevNumMap.set(key, nextVal);
                el.dataset.mpValue = String(nextVal);
                el.setAttribute('data-mp-sliding-number', 'true');
                continue;
            }

            var prevVal = prevNumMap.get(key);
            prevNumMap.set(key, nextVal);
            el.dataset.mpValue = String(nextVal);

            if (prevVal === nextVal || isReducedMotion()) {
                el.setAttribute('data-mp-sliding-number', 'true');
                el.setAttribute('data-mp-rendered', formatMpNumber(nextVal, d, suf));
                continue;
            }

            animateNumberText(el, prevVal, nextVal, d, suf);
        }
    }

    function resetNumberCache() {
        prevNumMap.clear();
        stopAllTransientAnimations();
    }

    /* ------------------------------------------------------------------------
       M7. GPU Progress Bar ScaleX Transition (scaleX only, zero layout thrash)
       ------------------------------------------------------------------------ */
    function trackWaapiAnim(anim) {
        if (!anim) return;
        activeWaapiAnims.add(anim);
        var done = function () { activeWaapiAnims.delete(anim); };
        if (typeof anim.addEventListener === 'function') {
            anim.addEventListener('finish', done, { once: true });
            anim.addEventListener('cancel', done, { once: true });
        } else {
            anim.onfinish = done;
            anim.oncancel = done;
        }
    }

    function hydrateBars(scope) {
        var bars = queryAllInclusive(scope, '[data-mp-bar-key]');
        for (var i = 0; i < bars.length; i += 1) {
            var el = bars[i];
            if (el.dataset.mpBarHydrated === 'true') continue;
            el.dataset.mpBarHydrated = 'true';
            var key = el.dataset.mpBarKey;
            var nextPct = Number(el.dataset.mpBarPct);
            if (!key || !Number.isFinite(nextPct)) continue;

            if (!prevBarMap.has(key)) {
                prevBarMap.set(key, nextPct);
                continue;
            }
            var prevPct = prevBarMap.get(key);
            prevBarMap.set(key, nextPct);

            if (prevPct === nextPct || Math.abs(prevPct - nextPct) < 0.5 || nextPct <= 0) continue;
            if (isReducedMotion() || typeof el.animate !== 'function') continue;

            var ratio = Math.max(0.02, Math.min(4, prevPct / nextPct));
            if (el.dataset.mpBarOrigin === 'right') {
                el.style.transformOrigin = 'right center';
            } else {
                el.style.transformOrigin = 'left center';
            }
            var anim = el.animate(
                [{ transform: 'scaleX(' + ratio.toFixed(4) + ')' }, { transform: 'scaleX(1)' }],
                { duration: scaledMs(240), easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
            trackWaapiAnim(anim);
        }
    }

    function resetBarCache() {
        prevBarMap.clear();
    }

    /* ------------------------------------------------------------------------
       M6. Smooth <details> & Auto-Height (<= 180ms WAAPI, skips > 50 rows)
       ------------------------------------------------------------------------ */
    function hasTooManyRows(el) {
        if (!el || !el.querySelectorAll) return false;
        return el.querySelectorAll('tr').length > 50;
    }

    function hydrateAccordions(scope) {
        var detailsList = queryAllInclusive(scope, 'details[data-mp-details="true"], details.rbt-conv-optional, #rm-legend-details');
        for (var i = 0; i < detailsList.length; i += 1) {
            var det = detailsList[i];
            if (det.dataset.mpDetailsReady === 'true') continue;
            det.dataset.mpDetailsReady = 'true';
            det.dataset.mpDetails = 'true';

            var summary = det.querySelector(':scope > summary');
            if (!summary) continue;

            summary.addEventListener('click', function (ev) {
                var host = ev.currentTarget.parentElement;
                if (!host || isReducedMotion() || typeof host.animate !== 'function' || hasTooManyRows(host)) {
                    return;
                }
                ev.preventDefault();
                if (host._mpAnim) {
                    host._mpAnim.cancel();
                    host._mpAnim = null;
                }
                var summaryH = ev.currentTarget.getBoundingClientRect().height;
                var startH = host.getBoundingClientRect().height;
                var isOpening = !host.open;

                if (isOpening) {
                    host.open = true;
                    var endH = host.scrollHeight;
                    host._mpAnim = host.animate(
                        [{ height: startH + 'px', opacity: 0.92 }, { height: endH + 'px', opacity: 1 }],
                        { duration: scaledMs(160), easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                    );
                    host._mpAnim.onfinish = function () {
                        host.style.height = '';
                        host._mpAnim = null;
                    };
                } else {
                    host._mpAnim = host.animate(
                        [{ height: startH + 'px', opacity: 1 }, { height: Math.max(summaryH, 24) + 'px', opacity: 0.92 }],
                        { duration: scaledMs(120), easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                    );
                    host._mpAnim.onfinish = function () {
                        host.open = false;
                        host.style.height = '';
                        host._mpAnim = null;
                    };
                }
            });
        }

        var autoBoxes = queryAllInclusive(scope, '[data-mp-auto-height="true"]');
        for (var j = 0; j < autoBoxes.length; j += 1) {
            var box = autoBoxes[j];
            if (box.dataset.mpAutoReady === 'true' || !global.ResizeObserver) continue;
            box.dataset.mpAutoReady = 'true';
            var lastH = box.getBoundingClientRect().height;
            (function (targetBox) {
                var ro = new global.ResizeObserver(function () {
                    if (!targetBox.isConnected || targetBox.hidden) {
                        lastH = 0;
                        return;
                    }
                    var nextH = targetBox.scrollHeight;
                    if (Math.abs(nextH - lastH) < 2 || hasTooManyRows(targetBox)) {
                        lastH = nextH;
                        return;
                    }
                    if (!isReducedMotion() && typeof targetBox.animate === 'function' && lastH > 0) {
                        if (targetBox._mpHeightAnim) targetBox._mpHeightAnim.cancel();
                        targetBox._mpHeightAnim = targetBox.animate(
                            [{ height: lastH + 'px' }, { height: nextH + 'px' }],
                            { duration: scaledMs(170), easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                        );
                        targetBox._mpHeightAnim.onfinish = function () {
                            targetBox.style.height = '';
                            targetBox._mpHeightAnim = null;
                        };
                    }
                    lastH = nextH;
                });
                ro.observe(targetBox);
                activeObservers.add({ host: targetBox, ro: ro, refresh: function () {} });
            })(box);
        }
        var revealBoxes = queryAllInclusive(scope, '[data-mp-reveal="true"]');
        for (var r = 0; r < revealBoxes.length; r += 1) {
            var revEl = revealBoxes[r];
            if (revEl.dataset.mpRevealed === 'true') continue;
            revEl.dataset.mpRevealed = 'true';
            animateReveal(revEl);
        }
    }

    function animateReveal(el) {
        if (!el || isReducedMotion() || typeof el.animate !== 'function' || hasTooManyRows(el)) {
            return;
        }
        var anim = el.animate(
            [
                { opacity: 0, transform: 'translateY(-4px)' },
                { opacity: 1, transform: 'translateY(0)' }
            ],
            { duration: scaledMs(160), easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
        trackWaapiAnim(anim);
    }

    function hydrate(scope) {
        pruneObservers();
        var target = scope || document;
        hydrateHighlights(target);
        hydrateControls(target);
        hydrateSlidingNumbers(target);
        hydrateBars(target);
        hydrateAccordions(target);
    }

    function scheduleHydrate(target) {
        if (target) pendingHydrateRoots.add(target);
        if (hydrateRaf) return;
        var flush = function () {
            hydrateRaf = 0;
            var batch = Array.from(pendingHydrateRoots);
            pendingHydrateRoots.clear();
            if (!batch.length) return;
            for (var i = 0; i < batch.length; i += 1) {
                if (batch[i] && batch[i].isConnected) {
                    hydrate(batch[i]);
                }
            }
        };
        if (typeof global.requestAnimationFrame === 'function') {
            hydrateRaf = global.requestAnimationFrame(flush);
        } else {
            flush();
        }
    }

    function startMutationObserver() {
        if (mutationObserver || !global.MutationObserver) return;
        var targets = [document.getElementById('main-content'), document.getElementById('modal-overlay')].filter(Boolean);
        if (!targets.length) return;

        mutationObserver = new global.MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i += 1) {
                var m = mutations[i];
                if (m.type !== 'childList' || !m.addedNodes || !m.addedNodes.length) continue;
                var onlyMp = true;
                for (var j = 0; j < m.addedNodes.length; j += 1) {
                    var node = m.addedNodes[j];
                    if (node.nodeType !== 1) continue;
                    var cls = node.className && typeof node.className === 'string' ? node.className : '';
                    if (cls.indexOf('mp-highlight-pill') === -1 &&
                        cls.indexOf('mp-copy-check-badge') === -1 &&
                        cls.indexOf('mp-digit-') === -1) {
                        onlyMp = false;
                        break;
                    }
                }
                if (!onlyMp) {
                    if (m.target === document.body) {
                        for (var a = 0; a < m.addedNodes.length; a += 1) {
                            var added = m.addedNodes[a];
                            if (added && added.nodeType === 1) scheduleHydrate(added);
                        }
                    } else {
                        scheduleHydrate(m.target && m.target.nodeType === 1 ? m.target : document.body);
                    }
                    break;
                }
            }
        });

        for (var k = 0; k < targets.length; k += 1) {
            mutationObserver.observe(targets[k], { childList: true, subtree: true });
        }
        if (document.body) {
            mutationObserver.observe(document.body, { childList: true });
        }
    }

    function init() {
        root.dataset.mpTrack = 'clinical';
        root.style.setProperty('--mp-tempo', String(currentTempo));
        if (!initialized) {
            initialized = true;
            if (osReducedMQ && typeof osReducedMQ.addEventListener === 'function') {
                osReducedMQ.addEventListener('change', function () {
                    syncHighlights(document, true);
                });
            }
            document.addEventListener('click', function (ev) {
                var copyBtn = ev.target && ev.target.closest ? ev.target.closest('[data-mp-copy]') : null;
                if (copyBtn) flashCopied(copyBtn);
            });
        }
        startMutationObserver();
        hydrate(document);
    }

    global.MotionPrimitives = {
        init: init,
        hydrate: hydrate,
        syncHighlights: syncHighlights,
        flashCopied: flashCopied,
        freezeForExport: freezeForExport,
        updateSlidingNumber: updateSlidingNumber,
        animateReveal: animateReveal,
        setTempo: setTempo,
        setReducedMotion: setReducedMotion,
        isReducedMotion: isReducedMotion,
        resetNumberCache: resetNumberCache,
        resetBarCache: resetBarCache
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})(window);
