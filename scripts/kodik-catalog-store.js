/**
 * Загрузка компактного каталога из data/kodik-anime-catalog.json (сборка: scripts/build/kodik-build-catalog.js).
 */
(function (global) {
    'use strict';

    let _items = [];
    let _byId = new Map();
    let _loaded = false;
    let _loading = null;
    let _meta = null;

    function catalogUrl() {
        const cfg = global.APP_CONFIG && global.APP_CONFIG.kodik;
        const rel = (cfg && cfg.catalogPath) || 'data/kodik-anime-catalog-lite.json';
        if (/^https?:\/\//i.test(rel)) return rel;
        const base =
            (global.APP_CONFIG && global.APP_CONFIG.siteOrigin) ||
            (global.location && global.location.origin) ||
            '';
        const path = rel.replace(/^\//, '');
        const host = String((global.location && global.location.hostname) || '');
        const isLocalHost =
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host === '[::1]' ||
            String(global.location?.protocol || '').startsWith('file');
        if (base && !isLocalHost && !base.includes('localhost') && !base.includes('127.0.0.1')) {
            return base.replace(/\/$/, '') + '/' + path;
        }
        const depth =
            global.location && global.location.pathname
                ? (global.location.pathname.match(/\//g) || []).length - 1
                : 0;
        const prefix = depth > 0 ? '../'.repeat(depth) : '';
        return prefix + path;
    }

    function sanitizeCatalogStatus(item) {
        if (!item || typeof item !== 'object') return item;
        const hasLink = !!(item._kodik && item._kodik.link);
        const last = parseInt(item._kodik && item._kodik.lastEpisode, 10);
        const released = Number.isFinite(last) ? Math.max(0, last) : 0;
        const st = String(item.status || '');
        if (st !== 'Анонс') return item;
        if (item.type === 'Фильм' && (hasLink || released >= 1)) {
            return { ...item, status: 'Завершён' };
        }
        if (item.type === 'Сериал' && released >= 1) {
            const total = parseInt(item.totalEpisodes, 10) || 0;
            if (total > 0 && released >= total) return { ...item, status: 'Завершён' };
            return { ...item, status: 'Онгоинг' };
        }
        return item;
    }

    function indexItems(list) {
        const raw = Array.isArray(list) ? list : [];
        _items = raw.map(sanitizeCatalogStatus);
        _byId = new Map();
        for (const a of _items) {
            if (a && a.id != null) _byId.set(parseInt(a.id, 10), a);
        }
    }

    function firstPageUrl() {
        const base = catalogUrl();
        if (/kodik-anime-catalog-lite\.json/i.test(base)) {
            return base.replace(/kodik-anime-catalog-lite\.json/i, 'kodik-anime-catalog-firstpage.json');
        }
        if (/kodik-anime-catalog\.json/i.test(base)) {
            return base.replace(/kodik-anime-catalog\.json/i, 'kodik-anime-catalog-firstpage.json');
        }
        return base.replace(/[^/]+$/, 'kodik-anime-catalog-firstpage.json');
    }

    function emitLoaded() {
        try {
            global.dispatchEvent(
                new CustomEvent('reminko-kodik-catalog-loaded', { detail: { count: _items.length } })
            );
        } catch (_) {
            /* ignore */
        }
    }

    let _firstPagePromise = null;
    let _firstPageReady = false;

    /** Быстрый первый экран (~48 тайтлов), пока грузится полный lite JSON. */
    function loadKodikCatalogFirstPage() {
        if (_loaded || _firstPageReady) return Promise.resolve(_items);
        if (_firstPagePromise) return _firstPagePromise;
        _firstPagePromise = fetch(firstPageUrl(), { credentials: 'omit', cache: 'default' })
            .then((res) => {
                if (!res.ok) throw new Error('Kodik firstpage HTTP ' + res.status);
                return res.json();
            })
            .then((data) => {
                if (_loaded) return _items;
                _meta = data && data.meta ? data.meta : _meta;
                indexItems((data && data.items) || []);
                _firstPageReady = true;
                emitLoaded();
                return _items;
            })
            .catch(() => _items)
            .finally(() => {
                _firstPagePromise = null;
            });
        return _firstPagePromise;
    }

    function loadKodikCatalog(force) {
        if (_loaded && !force) return Promise.resolve(_items);
        if (_loading && !force) return _loading;

        _loading = fetch(catalogUrl(), { credentials: 'omit', cache: 'default' })
            .then((res) => {
                if (!res.ok) throw new Error('Kodik catalog HTTP ' + res.status);
                return res.json();
            })
            .then((data) => {
                _meta = data && data.meta ? data.meta : null;
                indexItems((data && data.items) || data || []);
                _loaded = true;
                _firstPageReady = true;
                emitLoaded();
                return _items;
            })
            .catch((err) => {
                console.warn('[KodikCatalog]', err);
                if (!_firstPageReady) indexItems([]);
                _loaded = true;
                return _items;
            })
            .finally(() => {
                _loading = null;
            });

        return _loading;
    }

    function getKodikCatalogAnime() {
        return _items.slice();
    }

    function getKodikAnimeById(id) {
        const n = parseInt(id, 10);
        if (Number.isNaN(n)) return undefined;
        return _byId.get(n);
    }

    function isKodikCatalogLoaded() {
        return _loaded;
    }

    function getKodikCatalogMeta() {
        return _meta;
    }

    /**
     * Лёгкие карточки главной (strips) — в индекс без полного JSON.
     * Полный load() позже перезапишет список целиком.
     */
    function mergeLightItems(list) {
        // Даже после firstpage/full можно дополнять индекс (prerender title item).
        if (!Array.isArray(list) || !list.length) return;
        for (const a of list) {
            if (!a || a.id == null) continue;
            const id = parseInt(a.id, 10);
            if (!Number.isFinite(id)) continue;
            if (_byId.has(id)) {
                if (!_loaded) _byId.set(id, { ..._byId.get(id), ...a });
                continue;
            }
            _byId.set(id, a);
            _items.push(a);
        }
    }

    function setLightMeta(meta) {
        if (!meta || typeof meta !== 'object') return;
        // Даже после firstpage/full можно дополнить count для героя главной.
        const next = { ...(_meta || {}), ...meta };
        if (next.count == null && next.catalogCount != null) {
            next.count = next.catalogCount;
        }
        if (next.catalogCount == null && next.count != null) {
            next.catalogCount = next.count;
        }
        _meta = next;
    }

    global.KodikCatalogStore = {
        load: loadKodikCatalog,
        loadFirstPage: loadKodikCatalogFirstPage,
        getAll: getKodikCatalogAnime,
        getById: getKodikAnimeById,
        isLoaded: isKodikCatalogLoaded,
        getMeta: getKodikCatalogMeta,
        mergeLight: mergeLightItems,
        setLightMeta,
    };
})(typeof window !== 'undefined' ? window : globalThis);
