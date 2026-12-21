/**
 * Early PC-installer lock: phones/tablets never see an active download button.
 * Default CSS is locked until html.reminko-pc-download-unlocked is set (desktop).
 */
(function reminkoPcDownloadDeviceGate() {
    if (typeof window === 'undefined' || window.__reminkoPcDownloadGate) return;
    window.__reminkoPcDownloadGate = true;

    function isPhoneOrTablet() {
        var ua = '';
        try {
            ua = String(navigator.userAgent || navigator.vendor || '');
        } catch (_) {
            ua = '';
        }
        if (/Re-Minko(?:-WinUI|-Installer|-Desktop)?/i.test(ua)) return false;
        if (
            /(?:iphone|ipod|ipad|android|webos|blackberry|bb10|iemobile|opera mini|opera mobi|mobile(?:\s|;|\/)|tablet|kindle|silk|playbook|fennec|instagram|fbav|fb_iab|micromessenger|tiktok|bytedance|vk_app|vkandroid|vkios|telegram(?:-android|-ios)?|ya(?:ndex)?(?:search)?app|samsungbrowser)/i.test(
                ua
            )
        ) {
            return true;
        }
        // iPadOS «Desktop Website» / Macintosh + touch
        try {
            if (
                navigator.platform === 'MacIntel' &&
                Number(navigator.maxTouchPoints || 0) > 1
            ) {
                return true;
            }
        } catch (_) {
            /* ignore */
        }
        try {
            var ch = navigator.userAgentData;
            if (ch && ch.mobile === true) return true;
        } catch (_) {
            /* ignore */
        }
        // Узкий экран + touch (Playwright isMobile / «Desktop site» на телефоне)
        try {
            var touchPoints = Number(navigator.maxTouchPoints || 0);
            var narrow =
                window.matchMedia &&
                window.matchMedia('(max-width: 900px)').matches;
            if (touchPoints > 0 && narrow) return true;
        } catch (_) {
            /* ignore */
        }
        return false;
    }

    var locked = false;
    try {
        locked = isPhoneOrTablet();
    } catch (_) {
        locked = false;
    }
    window.__reminkoPcDownloadLocked = !!locked;
    try {
        var root = document.documentElement;
        if (root) {
            root.classList.toggle('reminko-pc-download-locked', !!locked);
            root.classList.toggle('reminko-pc-download-unlocked', !locked);
        }
    } catch (_) {
        /* ignore */
    }
})();

(function reminkoQuietProductionConsole() {
    if (typeof window === 'undefined' || window.__reminkoQuietConsole) return;
    window.__reminkoQuietConsole = true;

    var host = '';
    try {
        host = String(window.location.hostname || '');
    } catch (_) {
        host = '';
    }
    var isDev =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        (window.location.search || '').indexOf('debug=true') !== -1;
    if (isDev) return;

    var NOISE =
        /IN_PAGE_CHANNEL|in-page-channel|EthereumAdapter|SolanaAdapter|CosmosAdapter|TonAdapter|TronAdapter|BitcoinAdapter|BinanceWeb3|ProvidersManager|ExtendedBroadcastMessage|inpage\.js|chrome-extension:\/\//i;

    function shouldDrop(args) {
        try {
            for (var i = 0; i < args.length; i++) {
                var a = args[i];
                if (a == null) continue;
                var text =
                    typeof a === 'string'
                        ? a
                        : a && a.message
                          ? String(a.message)
                          : a && a.stack
                            ? String(a.stack)
                            : String(a);
                if (NOISE.test(text)) return true;
            }
        } catch (_) {
            /* ignore */
        }
        return false;
    }

    var c = window.console;
    if (!c) return;
    var orig = {
        log: c.log && c.log.bind(c),
        info: c.info && c.info.bind(c),
        debug: c.debug && c.debug.bind(c),
        warn: c.warn && c.warn.bind(c),
        error: c.error && c.error.bind(c)
    };
    c.log = function () {};
    c.info = function () {};
    c.debug = function () {};
    c.warn = function () {
        if (shouldDrop(arguments)) return;
        /* production: hide routine warns; keep ?debug=true for full console */
    };
    c.error = function () {
        if (shouldDrop(arguments)) return;
        if (orig.error) orig.error.apply(c, arguments);
    };
})();

/**
 * Cache-buster / early boot helpers for Re-Minko.
 * REMINKO_ASSET_VERSION — принудительный сброс клиентского кэша.
 */
(function reminkoAssetVersionGate() {
    if (typeof window === 'undefined' || window.__reminkoAssetVersionGate) return;
    window.__reminkoAssetVersionGate = true;

    var V = '20261214clean1';
    window.REMINKO_ASSET_VERSION = V;
    var KEY = 'reminko_asset_v';

    try {
        var prev = localStorage.getItem(KEY);
        if (prev && prev !== V) {
            localStorage.setItem(KEY, V);
            try {
                sessionStorage.removeItem('reminko_online_display_v2');
                sessionStorage.removeItem('reminko_online_bias_v2');
                localStorage.removeItem('reminko_poster_mal_v3');
            } catch (_) {
                /* ignore */
            }
            var u = new URL(window.location.href);
            if (u.searchParams.get('_av') !== V) {
                u.searchParams.set('_av', V);
                window.location.replace(u.toString());
                return;
            }
        }
        if (!prev) localStorage.setItem(KEY, V);
    } catch (_) {
        /* ignore */
    }
})();

(function reminkoSecurityMonitorBoot(w, d) {
    if (!w || w.__reminkoSecurityMonitorBoot) return;
    w.__reminkoSecurityMonitorBoot = true;
    var script = d.createElement('script');
    // Абсолютный путь: /anime/<slug>/ ломает относительный ../scripts/
    script.src = '/scripts/security-monitor.js?v=20260727console1';
    script.defer = true;
    (d.head || d.documentElement).appendChild(script);
})(window, document);

/** ?????? AniList ? ???????? (???? ?? ?????? ?????????????? ????????). */
(function reminkoBlockAniListFetch() {
    if (typeof window === 'undefined' || window.__reminkoAniListFetchBlocked) return;
    window.__reminkoAniListFetchBlocked = true;
    var nativeFetch = window.fetch;
    if (typeof nativeFetch !== 'function') return;
    window.fetch = function reminkoFetchGuard(input, init) {
        try {
            var url =
                typeof input === 'string'
                    ? input
                    : input && typeof input.url === 'string'
                      ? input.url
                      : '';
            if (/graphql\.anilist\.co/i.test(url)) {
                return Promise.resolve(
                    new Response('{}', {
                        status: 204,
                        statusText: 'No Content',
                        headers: { 'Content-Type': 'application/json' },
                    })
                );
            }
        } catch (_) {
            /* ignore */
        }
        return nativeFetch.apply(this, arguments);
    };
})();
(function reminkoLateThirdPartyScheduler(w, d) {
    if (w.__reminkoScheduleLateThirdParty) return;
    w.__reminkoScheduleLateThirdParty = function (fn, delayMs) {
        if (typeof fn !== 'function') return;
        var delay = Math.max(0, Number(delayMs) || 0);
        var queue = function () {
            if (w.ReminkoBoot && typeof w.ReminkoBoot.lateIdle === 'function') {
                w.ReminkoBoot.lateIdle(fn, delay);
                return;
            }
            w.setTimeout(function () {
                if ('requestIdleCallback' in w) w.requestIdleCallback(fn, { timeout: 2500 });
                else fn();
            }, delay);
        };
        if (d.readyState === 'loading') {
            d.addEventListener('DOMContentLoaded', queue, { once: true });
        } else {
            queue();
        }
    };
})(window, document);

(function reminkoGtmBoot(w, d, s, l, i) {
    if (w.__reminkoGtmBoot) return;
    w.__reminkoGtmBoot = true;

    w[l] = w[l] || [];
    w[l].push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });

    function inject() {
        var tagSrc = 'https://www.googletagmanager.com/gtm.js?id=' + i;
        var scripts = d.getElementsByTagName(s);
        for (var j = 0; j < scripts.length; j++) {
            if (scripts[j].src === tagSrc) return;
        }

        var f = scripts[0];
        var gtm = d.createElement(s);
        var dl = l !== 'dataLayer' ? '&l=' + l : '';
        gtm.async = true;
        gtm.src = tagSrc + dl;
        if (f && f.parentNode) f.parentNode.insertBefore(gtm, f);
        else (d.head || d.documentElement).appendChild(gtm);

        if (d.getElementById('reminko-gtm-noscript')) return;
        var ns = d.createElement('noscript');
        ns.id = 'reminko-gtm-noscript';
        ns.innerHTML =
            '<iframe src="https://www.googletagmanager.com/ns.html?id=' +
            i +
            '" height="0" width="0" style="display:none;visibility:hidden"></iframe>';
        if (d.body) d.body.insertBefore(ns, d.body.firstChild);
        else d.addEventListener('DOMContentLoaded', function () {
            if (!d.getElementById('reminko-gtm-noscript') && d.body) {
                d.body.insertBefore(ns, d.body.firstChild);
            }
        }, { once: true });
    }

    // Аналитика сохраняется (dataLayer), inject после idle / жеста — не в критическом пути.
    w.__reminkoScheduleLateThirdParty(inject, 12000);
    var gtmOnce = function () {
        inject();
        w.removeEventListener('pointerdown', gtmOnce, true);
        w.removeEventListener('keydown', gtmOnce, true);
    };
    w.addEventListener('pointerdown', gtmOnce, { once: true, capture: true });
    w.addEventListener('keydown', gtmOnce, { once: true, capture: true });
})(window, document, 'script', 'dataLayer', 'GTM-W4RSMVH3');

(function reminkoGtagBoot(w, d, s, measureId) {
    if (w.__reminkoGtagBoot) return;
    w.__reminkoGtagBoot = true;

    w.dataLayer = w.dataLayer || [];
    w.gtag =
        w.gtag ||
        function gtag() {
            w.dataLayer.push(arguments);
        };
    w.gtag('js', new Date());
    w.gtag('config', measureId);

    function inject() {
        var src = 'https://www.googletagmanager.com/gtag/js?id=' + measureId;
        var scripts = d.getElementsByTagName(s);
        for (var j = 0; j < scripts.length; j++) {
            if (scripts[j].src === src) return;
        }

        var tag = d.createElement(s);
        tag.async = true;
        tag.src = src;
        var first = scripts[0];
        if (first && first.parentNode) first.parentNode.insertBefore(tag, first);
        else (d.head || d.documentElement).appendChild(tag);
    }

    w.__reminkoScheduleLateThirdParty(inject, 12000);
    var gtagOnce = function () {
        inject();
        w.removeEventListener('pointerdown', gtagOnce, true);
        w.removeEventListener('keydown', gtagOnce, true);
    };
    w.addEventListener('pointerdown', gtagOnce, { once: true, capture: true });
    w.addEventListener('keydown', gtagOnce, { once: true, capture: true });
})(window, document, 'script', 'G-S9CBJW9NLK');

(function remThemeEarlyBoot() {
    if (typeof window === 'undefined' || window.__remThemeEarlyBoot) return;
    window.__remThemeEarlyBoot = true;

    var STORAGE = 'rem_transform_theme';

    try {
        var theme = 'white';
        try { localStorage.removeItem(STORAGE); } catch (_) { /* ignore */ }
        var docEl = document.documentElement;
        docEl.setAttribute('data-rem-theme', theme);

        function applyBodyThemeClass() {
            if (!document.body) return;
            document.body.classList.remove('theme-white', 'theme-dark');
            document.body.classList.add(theme === 'dark' ? 'theme-dark' : 'theme-white');
        }

        if (document.body) applyBodyThemeClass();
        else document.addEventListener('DOMContentLoaded', applyBodyThemeClass, { once: true });
    } catch (_) {
        /* ignore */
    }
})();

(function () {
    if (typeof window === 'undefined' || window.__reminkoDesktopGuardRan) return;
    window.__reminkoDesktopGuardRan = true;

    var MOBILE_PREVIEW_CLASS = 'reminko-mobile-preview';
    var MOBILE_LAYOUT_MQ = '(max-width: 900px)';

    function syncMobileLayout() {
        try {
            var narrow = window.matchMedia && window.matchMedia(MOBILE_LAYOUT_MQ).matches;
            var root = document.documentElement;
            if (narrow) {
                if (root) {
                    root.classList.add(MOBILE_PREVIEW_CLASS);
                    root.setAttribute('data-reminko-mobile-preview', '1');
                }
                if (document.body) document.body.classList.add(MOBILE_PREVIEW_CLASS);
                window.__reminkoMobilePreviewAllowed = true;
            } else {
                if (root) {
                    root.classList.remove(MOBILE_PREVIEW_CLASS);
                    root.removeAttribute('data-reminko-mobile-preview');
                }
                if (document.body) document.body.classList.remove(MOBILE_PREVIEW_CLASS);
            }
            var wall = document.getElementById('reminko-desktop-only-wall');
            if (wall) wall.remove();
        } catch (_) {
            /* ignore */
        }
    }

    function boot() {
        syncMobileLayout();
        try {
            var mq = window.matchMedia(MOBILE_LAYOUT_MQ);
            if (mq) {
                if (typeof mq.addEventListener === 'function') mq.addEventListener('change', syncMobileLayout);
                else if (typeof mq.addListener === 'function') mq.addListener(syncMobileLayout);
            }
        } catch (_) {
            /* ignore */
        }
        window.addEventListener('orientationchange', syncMobileLayout, { passive: true });
    }

    if (document.body) boot();
    else document.addEventListener('DOMContentLoaded', boot);
})();


(function reminkoLoadingStubs(){
  if (typeof window === 'undefined') return;
  window.showLoading = window.showLoading || function(){};
  window.hideLoading = window.hideLoading || function(){
    try { document.body && document.body.classList.add('reminko-content-revealed'); } catch(_){}
  };
})();

(function reminkoUnregisterServiceWorkers() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      for (var i = 0; i < regs.length; i++) {
        try {
          regs[i].unregister();
        } catch (_) {
          /* ignore */
        }
      }
    });
  } catch (_) {
    /* ignore */
  }
  try {
    if (window.caches && typeof caches.keys === 'function') {
      caches.keys().then(function (keys) {
        keys.forEach(function (k) {
          try {
            caches.delete(k);
          } catch (_) {
            /* ignore */
          }
        });
      });
    }
  } catch (_) {
    /* ignore */
  }
})();

(function reminkoHardUiReveal() {
  if (typeof document === 'undefined') return;
  function reveal() {
    try {
      if (!document.body) return;
      document.body.classList.add('reminko-ui-ready', 'reminko-content-revealed');
    } catch (_) {
      /* ignore */
    }
  }
  // Страховка: главная/каталог не должны висеть невидимыми из‑за сбоя JS
  setTimeout(reveal, 2500);
  setTimeout(reveal, 8000);
})();
