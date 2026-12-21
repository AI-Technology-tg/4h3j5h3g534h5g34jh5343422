(function () {
    'use strict';

    // Gate on same origin — mobile UA is refused server-side; desktop 302 → .exe
    var FILE = '/pc-installer-download';
    var FILE_DIRECT =
        'https://api.re-minko-anime.com/data/installers/Re-Minko-Installer.exe';
    var TRACK_ENDPOINT = '/pc-installer-download-track';
    var LOCK_LABEL = 'Только для ПК';
    var LOCK_SUB = 'Версия для телефонов — скоро';
    var UNLOCK_LABEL = 'Скачать';
    var LOCK_SVG =
        '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
    var DEDUP_KEY = 'reminko_pc_download_tracked_at_v2';
    var DEDUP_MS = 8000;
    var ATTR_KEY = 'reminko_pc_attr_v1';
    var LAUNCH_BANNER_KEY = 'reminko_pc_launch_banner_dismissed_v1';
    var OWN_HOST_RE = /^(?:www\.)?re-minko-anime\.com$/i;
    var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
    var CLICK_IDS = ['ref', 'fbclid', 'gclid', 'yclid', 'ttclid'];
    var POLL_MS = 8000;
    var ANIM_MS = 520;
    var FEEDBACK_LABEL = 'Скачивание началось…';
    var FEEDBACK_WHEN = 'файл сейчас откроется';

    var currentCount = null;
    var pollTimer = null;
    var animFrame = null;
    var realtimeChannel = null;
    var realtimeOk = false;
    var fetchInFlight = false;
    var lastFetchAt = 0;

    function ru(n, one, few, many) {
        var abs = Math.abs(n) % 100;
        var last = abs % 10;
        if (abs >= 11 && abs <= 14) return many;
        if (last === 1) return one;
        if (last >= 2 && last <= 4) return few;
        return many;
    }

    function ruCount(n) {
        return ru(n, 'раз', 'раза', 'раз');
    }

    function countNode() {
        return document.querySelector('[data-pc-count]');
    }

    function countLabelNode() {
        return document.querySelector('[data-pc-count-label]');
    }

    function counterRoot() {
        return document.getElementById('pcDownloadCounter');
    }

    function showCounter() {
        var counter = counterRoot();
        if (counter) counter.hidden = false;
    }

    function prefersReducedMotion() {
        try {
            return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        } catch (_) {
            return false;
        }
    }

    function flashCounterBump() {
        var counter = counterRoot();
        if (!counter) return;
        counter.classList.remove('is-bumped');
        void counter.offsetWidth;
        counter.classList.add('is-bumped');
        window.setTimeout(function () {
            counter.classList.remove('is-bumped');
        }, 700);
    }

    function renderCountInstant(count) {
        var node = countNode();
        var label = countLabelNode();
        if (node) node.textContent = String(count);
        if (label) label.textContent = ruCount(count);
    }

    function animateCount(from, to) {
        if (animFrame) {
            cancelAnimationFrame(animFrame);
            animFrame = null;
        }
        if (prefersReducedMotion() || from == null || to <= from) {
            renderCountInstant(to);
            return;
        }

        var start = performance.now();
        var delta = to - from;
        flashCounterBump();

        function step(now) {
            var t = Math.min(1, (now - start) / ANIM_MS);
            var eased = 1 - Math.pow(1 - t, 3);
            var value = Math.round(from + delta * eased);
            renderCountInstant(value);
            if (t < 1) {
                animFrame = requestAnimationFrame(step);
            } else {
                animFrame = null;
                renderCountInstant(to);
            }
        }

        animFrame = requestAnimationFrame(step);
    }

    function applyCount(count, opts) {
        opts = opts || {};
        if (!isFinite(count) || count < 0) return;
        var next = Math.floor(count);
        var prev = currentCount;
        if (prev === next && !opts.force) return;

        showCounter();
        if (opts.animate !== false && prev != null && next > prev) {
            animateCount(prev, next);
        } else {
            renderCountInstant(next);
        }
        currentCount = next;
    }

    function loadDownloadCount(opts) {
        opts = opts || {};
        if (!window.supabaseClient) return Promise.resolve(null);
        if (fetchInFlight && !opts.force) return Promise.resolve(null);

        var now = Date.now();
        if (!opts.force && now - lastFetchAt < 1500) return Promise.resolve(currentCount);

        fetchInFlight = true;
        lastFetchAt = now;

        var request;
        if (window.supabaseClient.from) {
            request = window.supabaseClient
                .from('pc_installer_stats')
                .select('total')
                .eq('id', 1)
                .maybeSingle()
                .then(function (result) {
                    if (result.error) throw result.error;
                    if (result.data && result.data.total != null) {
                        return parseInt(result.data.total, 10);
                    }
                    return null;
                })
                .catch(function () {
                    if (!window.supabaseClient.rpc) return null;
                    return window.supabaseClient.rpc('pc_installer_download_count').then(function (result) {
                        if (result.error) return null;
                        return parseInt(result.data, 10);
                    });
                });
        } else if (window.supabaseClient.rpc) {
            request = window.supabaseClient.rpc('pc_installer_download_count').then(function (result) {
                if (result.error) return null;
                return parseInt(result.data, 10);
            });
        } else {
            fetchInFlight = false;
            return Promise.resolve(null);
        }

        return request
            .then(function (count) {
                if (!isNaN(count) && count != null && count >= 0) {
                    applyCount(count, { animate: opts.animate !== false });
                    return count;
                }
                return null;
            })
            .catch(function () {
                return null;
            })
            .finally(function () {
                fetchInFlight = false;
            });
    }

    function stopPolling() {
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
    }

    function startPolling() {
        stopPolling();
        if (document.visibilityState === 'hidden') return;
        // Если Realtime живой — не долбим RPC каждую секунду; polling только как тихий fallback
        var interval = realtimeOk ? POLL_MS * 3 : POLL_MS;
        pollTimer = window.setInterval(function () {
            if (document.visibilityState === 'hidden') return;
            loadDownloadCount({ animate: true });
        }, interval);
    }

    function setupVisibility() {
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') {
                stopPolling();
                return;
            }
            loadDownloadCount({ force: true, animate: true });
            startPolling();
        });
    }

    function setupRealtime() {
        var client = window.supabaseClient;
        if (!client || typeof client.channel !== 'function') {
            realtimeOk = false;
            startPolling();
            return;
        }

        try {
            if (realtimeChannel) {
                client.removeChannel(realtimeChannel);
                realtimeChannel = null;
            }
        } catch (_) {}

        try {
            realtimeChannel = client
                .channel('pc-installer-stats-live')
                .on(
                    'postgres_changes',
                    {
                        event: '*',
                        schema: 'public',
                        table: 'pc_installer_stats',
                        filter: 'id=eq.1'
                    },
                    function (payload) {
                        var row = payload.new || null;
                        if (!row || row.total == null) {
                            loadDownloadCount({ force: true, animate: true });
                            return;
                        }
                        var total = parseInt(row.total, 10);
                        if (!isNaN(total) && total >= 0) {
                            applyCount(total, { animate: true });
                        }
                    }
                )
                .subscribe(function (status) {
                    if (status === 'SUBSCRIBED') {
                        realtimeOk = true;
                        startPolling();
                        return;
                    }
                    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                        realtimeOk = false;
                        startPolling();
                    }
                });
        } catch (_) {
            realtimeOk = false;
            realtimeChannel = null;
            startPolling();
        }
    }

    function isOwnHost(urlLike) {
        try {
            return OWN_HOST_RE.test(new URL(String(urlLike)).hostname);
        } catch (_) {
            return false;
        }
    }

    function readStoredAttr() {
        try {
            var raw = sessionStorage.getItem(ATTR_KEY);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch (_) {
            return null;
        }
    }

    function writeStoredAttr(attr) {
        try {
            sessionStorage.setItem(ATTR_KEY, JSON.stringify(attr));
        } catch (_) {}
    }

    function queryParamsFromLocation() {
        var out = {};
        try {
            var params = new URLSearchParams(window.location.search || '');
            UTM_KEYS.concat(CLICK_IDS).forEach(function (key) {
                var value = params.get(key);
                if (value) out[key] = String(value).slice(0, 200);
            });
        } catch (_) {}
        return out;
    }

    function hasNewAttribution(existing, incoming) {
        if (!existing) return true;
        var keys = UTM_KEYS.concat(CLICK_IDS);
        for (var i = 0; i < keys.length; i += 1) {
            var key = keys[i];
            if (incoming[key] && incoming[key] !== existing[key]) return true;
        }
        return false;
    }

    function captureFirstTouchAttribution() {
        var incoming = queryParamsFromLocation();
        var existing = readStoredAttr();
        if (existing && !hasNewAttribution(existing, incoming)) return existing;

        var externalReferrer = null;
        try {
            if (document.referrer && !isOwnHost(document.referrer)) {
                externalReferrer = String(document.referrer).slice(0, 1024);
            }
        } catch (_) {}

        var next = existing ? Object.assign({}, existing) : {};
        if (!next.landing_url) {
            try {
                next.landing_url = String(window.location.href).slice(0, 1024);
            } catch (_) {
                next.landing_url = '/';
            }
        }
        if (!next.external_referrer && externalReferrer) {
            next.external_referrer = externalReferrer;
        }
        Object.keys(incoming).forEach(function (key) {
            if (incoming[key]) next[key] = incoming[key];
        });
        writeStoredAttr(next);
        return next;
    }

    function collectClientDeviceInfo() {
        var info = {};
        try {
            info.screen_resolution =
                String(window.screen.width || 0) + 'x' + String(window.screen.height || 0);
        } catch (_) {}
        try {
            info.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
        } catch (_) {}
        try {
            info.language = navigator.language || (navigator.languages && navigator.languages[0]) || null;
        } catch (_) {}
        try {
            info.touch_points = navigator.maxTouchPoints || 0;
        } catch (_) {}
        try {
            info.platform = navigator.platform || null;
        } catch (_) {}
        try {
            if (window.matchMedia) {
                if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
                    info.color_scheme = 'dark';
                } else if (window.matchMedia('(prefers-color-scheme: light)').matches) {
                    info.color_scheme = 'light';
                }
            }
        } catch (_) {}
        try {
            var uad = navigator.userAgentData;
            if (uad) {
                if (uad.platform) info.ua_platform = String(uad.platform).slice(0, 64);
                if (typeof uad.mobile === 'boolean') info.ua_mobile = uad.mobile ? '1' : '0';
                if (Array.isArray(uad.brands) && uad.brands.length) {
                    info.ua_brands = uad.brands
                        .map(function (b) {
                            return String(b.brand || '') + '/' + String(b.version || '');
                        })
                        .filter(Boolean)
                        .join(', ')
                        .slice(0, 200);
                }
            }
        } catch (_) {}
        try {
            info.viewport_width = String(window.innerWidth || 0);
            info.viewport_height = String(window.innerHeight || 0);
        } catch (_) {}
        return info;
    }

    function buildTrackPayload(downloadSource) {
        var attr = captureFirstTouchAttribution() || {};
        var device = collectClientDeviceInfo();
        var payload = Object.assign({}, attr, device, {
            download_source: downloadSource || 'hero'
        });
        Object.keys(payload).forEach(function (key) {
            if (payload[key] == null || payload[key] === '') delete payload[key];
        });
        return payload;
    }

    function markTrackedNow() {
        try {
            sessionStorage.setItem(DEDUP_KEY, String(Date.now()));
        } catch (_) {}
    }

    function wasRecentlyTracked() {
        try {
            var raw = sessionStorage.getItem(DEDUP_KEY);
            if (!raw) return false;
            // legacy permanent lock from v1 → treat as expired so recount can resume
            if (raw === '1') {
                sessionStorage.removeItem(DEDUP_KEY);
                return false;
            }
            var at = parseInt(raw, 10);
            if (!isFinite(at) || at <= 0) return false;
            return Date.now() - at < DEDUP_MS;
        } catch (_) {
            return false;
        }
    }

    function handleTrackResponse(data) {
        if (data && data.success && data.total != null) {
            applyCount(parseInt(data.total, 10), { animate: true });
            markTrackedNow();
            return;
        }
        loadDownloadCount({ force: true, animate: true });
    }

    function trackDownload(downloadSource) {
        if (wasRecentlyTracked()) {
            loadDownloadCount({ force: true, animate: true });
            return;
        }
        // Mark before network so rapid double-clicks / server+client race don't spam
        markTrackedNow();

        var payload = buildTrackPayload(downloadSource);
        var body = JSON.stringify(payload);

        var sent = false;
        try {
            if (typeof fetch === 'function') {
                sent = true;
                fetch(TRACK_ENDPOINT, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'same-origin',
                    keepalive: true,
                    body: body
                })
                    .then(function (res) {
                        return res.json().catch(function () {
                            return null;
                        });
                    })
                    .then(handleTrackResponse)
                    .catch(function () {
                        loadDownloadCount({ force: true, animate: true });
                    });
            }
        } catch (_) {
            sent = false;
        }

        if (!sent && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
            try {
                var blob = new Blob([body], { type: 'application/json' });
                navigator.sendBeacon(TRACK_ENDPOINT, blob);
                window.setTimeout(function () {
                    loadDownloadCount({ force: true, animate: true });
                }, 900);
            } catch (_) {
                loadDownloadCount({ force: true, animate: true });
            }
        }
    }

    function showClickFeedback(el) {
        if (!el || el.__reminkoPcFeedbackBusy) return;
        // Early feedback from desktop-only-guard may already be visible
        try {
            if (el.classList.contains('is-starting')) return;
            var existingLabel = el.querySelector('[data-pc-download-label], .pc-download-label');
            if (existingLabel && existingLabel.getAttribute('data-pc-label-prev')) return;
        } catch (_) {}
        el.__reminkoPcFeedbackBusy = true;
        try {
            el.classList.add('is-starting');
        } catch (_) {}
        var label = el.querySelector('[data-pc-download-label], .pc-download-label');
        var when = el.id === 'pcDownloadBtn' ? document.getElementById('pcDownloadWhen') : null;
        var prevLabel = label ? label.textContent : null;
        var prevWhen = when ? when.textContent : null;
        if (label) label.textContent = FEEDBACK_LABEL;
        if (when) when.textContent = FEEDBACK_WHEN;
        window.setTimeout(function () {
            try {
                el.classList.remove('is-starting');
            } catch (_) {}
            if (label && prevLabel != null) label.textContent = prevLabel;
            if (when && prevWhen != null) when.textContent = prevWhen;
            el.__reminkoPcFeedbackBusy = false;
        }, 2200);
    }

    function resolveDownloadSource(el) {
        if (!el || !el.getAttribute) return 'hero';
        return (
            el.getAttribute('data-pc-download-source') ||
            el.getAttribute('data-download-source') ||
            'hero'
        );
    }

    function isDownloadLocked() {
        if (window.__reminkoPcDownloadLocked === true) return true;
        if (window.__reminkoPcDownloadLocked === false) return false;
        try {
            return document.documentElement.classList.contains('reminko-pc-download-locked');
        } catch (_) {
            return false;
        }
    }

    function ensureLockIcon(btn) {
        if (!btn) return;
        var icon = btn.querySelector('.pc-download-lock');
        if (!icon) {
            icon = document.createElement('span');
            icon.className = 'pc-download-lock';
            icon.setAttribute('aria-hidden', 'true');
            btn.insertBefore(icon, btn.firstChild);
        }
        icon.innerHTML = LOCK_SVG;
    }

    function lockDownload(btn) {
        if (!btn) return;
        btn.classList.add('is-locked', 'is-disabled');
        btn.setAttribute('aria-disabled', 'true');
        btn.setAttribute('tabindex', '-1');
        btn.removeAttribute('download');
        // No installer URL on phones — even a long-press "Open" must not hit the .exe
        if (btn.tagName === 'A') {
            btn.setAttribute('href', '#pc-release');
            btn.removeAttribute('download');
        }
        ensureLockIcon(btn);
        var label = btn.querySelector('[data-pc-download-label], .pc-download-label');
        if (label) label.textContent = LOCK_LABEL;
        var when = btn.id === 'pcDownloadBtn' ? document.getElementById('pcDownloadWhen') : null;
        if (when) when.textContent = LOCK_SUB;
        var phoneNote = document.getElementById('pcDownloadPhoneNote');
        if (phoneNote) {
            phoneNote.hidden = true;
            phoneNote.setAttribute('aria-hidden', 'true');
        }
        var desc = document.getElementById('pcDownloadNote');
        if (desc) {
            desc.hidden = true;
            desc.setAttribute('aria-hidden', 'true');
        }
    }

    function unlockDownload(btn) {
        if (!btn) return;
        if (isDownloadLocked()) {
            lockDownload(btn);
            return;
        }
        btn.href = FILE;
        btn.removeAttribute('aria-disabled');
        btn.classList.remove('is-disabled', 'is-locked');
        btn.tabIndex = 0;
        btn.setAttribute('download', '');
        var icon = btn.querySelector('.pc-download-lock');
        if (icon) icon.remove();
        var label = btn.querySelector('[data-pc-download-label], .pc-download-label');
        if (label) label.textContent = UNLOCK_LABEL;
        var when = document.getElementById('pcDownloadWhen');
        if (when) when.textContent = 'для Windows';
        var note = document.getElementById('pcDownloadNote');
        if (note) {
            note.hidden = false;
            note.removeAttribute('aria-hidden');
            note.textContent = 'Установщик для Windows — приложение для просмотра аниме на ПК.';
        }
        var phoneNote = document.getElementById('pcDownloadPhoneNote');
        if (phoneNote) {
            phoneNote.hidden = true;
            phoneNote.setAttribute('aria-hidden', 'true');
        }
    }

    function lockAllInstallerLinks(root) {
        var scope = root || document;
        try {
            scope.querySelectorAll('a[href*="Re-Minko-Installer"], a[href*="pc-installer-download"], a[data-pc-installer-gate]').forEach(function (el) {
                if (el.classList.contains('pc-download')) {
                    lockDownload(el);
                    return;
                }
                el.setAttribute('href', '#pc-release');
                el.removeAttribute('download');
                el.setAttribute('aria-disabled', 'true');
                el.classList.add('is-disabled');
                el.addEventListener(
                    'click',
                    function (e) {
                        e.preventDefault();
                        e.stopPropagation();
                        try {
                            var sec = document.getElementById('pc-release');
                            if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        } catch (_) {}
                    },
                    true
                );
            });
        } catch (_) {
            /* ignore */
        }
    }

    function wasBannerDismissed() {
        try {
            return localStorage.getItem(LAUNCH_BANNER_KEY) === '1';
        } catch (_) {
            return false;
        }
    }

    function dismissLaunchBanner(banner) {
        if (!banner) return;
        banner.classList.add('is-leaving');
        window.setTimeout(function () {
            banner.hidden = true;
            banner.classList.remove('is-leaving');
        }, 280);
        try {
            localStorage.setItem(LAUNCH_BANNER_KEY, '1');
        } catch (_) {}
    }

    function setupLaunchBanner() {
        var banner = document.getElementById('pcLaunchBanner');
        if (!banner) return;
        if (wasBannerDismissed()) {
            banner.hidden = true;
            return;
        }
        banner.hidden = false;
        var close = banner.querySelector('[data-pc-launch-close]');
        if (close) {
            close.addEventListener('click', function () {
                dismissLaunchBanner(banner);
            });
        }
    }

    function waitForSupabase(done) {
        if (window.supabaseClient) {
            done();
            return;
        }
        var tries = 0;
        var id = window.setInterval(function () {
            tries += 1;
            if (window.supabaseClient || tries > 40) {
                clearInterval(id);
                done();
            }
        }, 100);
    }

    function bindDownloadTracking(root) {
        var scope = root || document;
        var locked = isDownloadLocked();
        var nodes = [];
        var primary = document.getElementById('pcDownloadBtn');
        if (primary) nodes.push(primary);
        try {
            scope.querySelectorAll('[data-pc-download], [data-pc-download-source]').forEach(function (el) {
                if (nodes.indexOf(el) === -1) nodes.push(el);
            });
        } catch (_) {}

        if (locked) {
            lockAllInstallerLinks(scope);
        }

        nodes.forEach(function (el) {
            if (el.__reminkoPcTrackBound) return;
            el.__reminkoPcTrackBound = true;
            if (el.id === 'pcDownloadBtn' || (el.matches && el.matches('a.pc-download'))) {
                if (locked) lockDownload(el);
                else unlockDownload(el);
            } else if (locked) {
                lockDownload(el);
            }
            el.addEventListener(
                'click',
                function (event) {
                    if (isDownloadLocked() || el.getAttribute('aria-disabled') === 'true') {
                        event.preventDefault();
                        event.stopPropagation();
                        try {
                            var sec = document.getElementById('pc-release');
                            if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        } catch (_) {}
                        return;
                    }
                    showClickFeedback(el);
                    trackDownload(resolveDownloadSource(el));
                },
                true
            );
        });
    }

    function start() {
        captureFirstTouchAttribution();
        setupLaunchBanner();
        // Unlock CTA immediately — do not wait for cdn.jsdelivr / supabaseClient
        bindDownloadTracking(document);

        setupVisibility();
        waitForSupabase(function () {
            loadDownloadCount({ force: true, animate: false });
            setupRealtime();
        });
    }

    // Expose for tests / other scripts
    window.reminkoPcInstallerFile = FILE;
    window.reminkoPcInstallerDirect = FILE_DIRECT;
    window.reminkoLockPcDownload = function () {
        window.__reminkoPcDownloadLocked = true;
        try {
            document.documentElement.classList.add('reminko-pc-download-locked');
            document.documentElement.classList.remove('reminko-pc-download-unlocked');
        } catch (_) {}
        bindDownloadTracking(document);
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
