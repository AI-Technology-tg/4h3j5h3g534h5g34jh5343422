/**
 * DMCA / требования правообладателей: единый список заблокированных тайтлов.
 *
 * Чтобы закрыть новый тайтл — добавьте одну запись в BLOCKED:
 *   { type: 'anime'|'manga', ids: [...], slugs: [...], malIds: [...], title?, note? }
 *
 * Матчинг: catalog id, slug, mal_id, хвост slug (-{id}), pathname /anime|manga/<slug>/.
 * Для заблокированного тайтла плеер/читалка не рендерятся; страница карточки остаётся.
 */
(function (root) {
    'use strict';

    const NOTICE_TEXT = 'Контент удалён по требованию правообладателя';

    /** @type {Array<{type?: string, ids?: Array<string|number>, slugs?: string[], malIds?: Array<string|number>, kodikIds?: string[], title?: string, note?: string}>} */
    const BLOCKED = [
        {
            type: 'anime',
            ids: [20063382],
            slugs: ['безжалостная-леди-ния-листон-20063382'],
            malIds: [63382],
            kodikIds: ['serial-78727'],
            title: 'Безжалостная леди Ния Листон',
            note: 'DMCA F6 / Google Search Console 2026-12'
        },
        {
            type: 'anime',
            ids: [20065196],
            slugs: ['безжалостная-леди-ния-листон-мини-аниме-20065196'],
            malIds: [65196],
            kodikIds: ['serial-79195'],
            title: 'Безжалостная леди Ния Листон: Мини-аниме',
            note: 'DMCA F6 / Google Search Console 2026-12-24'
        },
        {
            type: 'anime',
            ids: [20062696],
            slugs: ['полицейский-экстрасенс-тёдзё-20062696'],
            malIds: [62696],
            kodikIds: ['serial-78643'],
            title: 'Полицейский-экстрасенс Тёдзё!',
            note: 'DMCA F6 / Google Search Console 2026-12-24'
        },
        {
            type: 'anime',
            ids: [20064084],
            slugs: ['сильнейшая-ведьма-в-мире-стартовала-20064084'],
            malIds: [64084],
            kodikIds: ['serial-78681'],
            title: 'Сильнейшая ведьма в мире стартовала',
            note: 'DMCA F6 / Google Search Console 2026-12-24'
        },
        {
            type: 'anime',
            ids: [20046569],
            slugs: ['адский-рай-тв-1-20046569'],
            malIds: [46569],
            kodikIds: ['serial-49785'],
            title: 'Адский рай [ТВ-1]',
            note: 'DMCA F6 / Google Search Console 2026-12-24'
        }
    ];

    function normStr(value) {
        return String(value == null ? '' : value)
            .trim()
            .toLowerCase();
    }

    function normId(value) {
        const n = parseInt(value, 10);
        return Number.isFinite(n) && n > 0 ? String(n) : '';
    }

    function decodePathSegment(segment) {
        try {
            return decodeURIComponent(String(segment || ''));
        } catch (_) {
            return String(segment || '');
        }
    }

    function slugFromPathname(pathname) {
        const path = String(pathname || '');
        const m = path.match(/\/(?:anime|manga)\/([^/]+)\/?$/i);
        return m ? decodePathSegment(m[1]) : '';
    }

    function idFromSlug(slug) {
        const m = String(slug || '').match(/-(\d+)$/);
        return m ? m[1] : '';
    }

    function entryIdSet(entry) {
        const set = new Set();
        (entry.ids || []).forEach((id) => {
            const n = normId(id);
            if (n) set.add(n);
        });
        (entry.slugs || []).forEach((slug) => {
            const fromSlug = idFromSlug(slug);
            if (fromSlug) set.add(fromSlug);
        });
        return set;
    }

    function entrySlugSet(entry) {
        const set = new Set();
        (entry.slugs || []).forEach((slug) => {
            const s = normStr(slug);
            if (s) set.add(s);
        });
        return set;
    }

    function entryMalSet(entry) {
        const set = new Set();
        (entry.malIds || []).forEach((id) => {
            const n = normId(id);
            if (n) set.add(n);
        });
        return set;
    }

    function entryKodikSet(entry) {
        const set = new Set();
        (entry.kodikIds || []).forEach((id) => {
            const s = normStr(id);
            if (s) set.add(s);
        });
        return set;
    }

    function collectRef(ref) {
        const out = {
            ids: new Set(),
            slugs: new Set(),
            mals: new Set(),
            kodiks: new Set(),
            type: ''
        };

        if (ref == null || ref === '') return out;

        if (typeof ref === 'string' || typeof ref === 'number') {
            const asId = normId(ref);
            if (asId) out.ids.add(asId);
            const asSlug = normStr(ref);
            if (asSlug && !/^\d+$/.test(asSlug)) {
                out.slugs.add(asSlug);
                const fromSlug = idFromSlug(asSlug);
                if (fromSlug) out.ids.add(fromSlug);
            }
            return out;
        }

        if (typeof ref !== 'object') return out;

        out.type = normStr(ref.type || ref.contentType || '');

        [ref.id, ref.animeId, ref.mangaId].forEach((id) => {
            const n = normId(id);
            if (n) out.ids.add(n);
        });

        [ref.mal_id, ref.malId, ref.myanimelist_id].forEach((id) => {
            const n = normId(id);
            if (n) out.mals.add(n);
        });

        [ref.slug, ref.animeSlug, ref.mangaSlug].forEach((slug) => {
            const s = normStr(slug);
            if (!s) return;
            out.slugs.add(s);
            const fromSlug = idFromSlug(s);
            if (fromSlug) out.ids.add(fromSlug);
        });

        const kodikId = ref._kodik && (ref._kodik.kodikId || ref._kodik.id);
        if (kodikId) out.kodiks.add(normStr(kodikId));
        if (ref.kodikId) out.kodiks.add(normStr(ref.kodikId));

        return out;
    }

    function collectLocationHints() {
        const out = {
            ids: new Set(),
            slugs: new Set(),
            mals: new Set(),
            kodiks: new Set(),
            type: ''
        };
        if (typeof window === 'undefined') return out;

        if (window.__PRERENDERED_ANIME_ID__) {
            const n = normId(window.__PRERENDERED_ANIME_ID__);
            if (n) out.ids.add(n);
        }
        if (window.__PRERENDERED_ANIME_SLUG__) {
            const s = normStr(window.__PRERENDERED_ANIME_SLUG__);
            if (s) {
                out.slugs.add(s);
                const fromSlug = idFromSlug(s);
                if (fromSlug) out.ids.add(fromSlug);
            }
        }
        try {
            const pathSlug = slugFromPathname(window.location && window.location.pathname);
            if (pathSlug) {
                out.slugs.add(normStr(pathSlug));
                const fromSlug = idFromSlug(pathSlug);
                if (fromSlug) out.ids.add(fromSlug);
            }
            if (/\/manga\//i.test(String((window.location && window.location.pathname) || ''))) {
                out.type = 'manga';
            } else if (/\/anime\//i.test(String((window.location && window.location.pathname) || ''))) {
                out.type = 'anime';
            }
        } catch (_) {
            /* ignore */
        }
        return out;
    }

    function mergeHints(a, b) {
        const out = {
            ids: new Set([...(a.ids || []), ...(b.ids || [])]),
            slugs: new Set([...(a.slugs || []), ...(b.slugs || [])]),
            mals: new Set([...(a.mals || []), ...(b.mals || [])]),
            kodiks: new Set([...(a.kodiks || []), ...(b.kodiks || [])]),
            type: a.type || b.type || ''
        };
        return out;
    }

    function entryMatches(entry, hints, opts) {
        if (!entry) return false;
        const wantType = normStr((opts && opts.type) || hints.type || '');
        const entryType = normStr(entry.type || 'anime');
        if (wantType && entryType && wantType !== entryType) return false;

        const ids = entryIdSet(entry);
        for (const id of hints.ids) {
            if (ids.has(id)) return true;
        }

        const slugs = entrySlugSet(entry);
        for (const slug of hints.slugs) {
            if (slugs.has(slug)) return true;
        }

        const mals = entryMalSet(entry);
        for (const mal of hints.mals) {
            if (mals.has(mal)) return true;
        }

        const kodiks = entryKodikSet(entry);
        for (const kid of hints.kodiks) {
            if (kodiks.has(kid)) return true;
        }

        return false;
    }

    /**
     * @param {object|string|number|null|undefined} ref - anime/manga object, id or slug
     * @param {{type?: string, includeLocation?: boolean}} [opts]
     * @returns {boolean}
     */
    function isBlocked(ref, opts) {
        const options = opts || {};
        let hints = collectRef(ref);
        if (options.includeLocation !== false && typeof window !== 'undefined') {
            hints = mergeHints(hints, collectLocationHints());
        }
        if (options.type) hints.type = normStr(options.type) || hints.type;

        for (let i = 0; i < BLOCKED.length; i++) {
            if (entryMatches(BLOCKED[i], hints, options)) return true;
        }
        return false;
    }

    /** Убрать видеоисточники из объекта тайтла (для prerender / гидрации). */
    function stripPlaybackSources(anime) {
        if (!anime || typeof anime !== 'object') return anime;
        const next = Object.assign({}, anime);
        if (next._kodik && typeof next._kodik === 'object') {
            next._kodik = Object.assign({}, next._kodik);
            delete next._kodik.link;
            delete next._kodik.player_link;
        }
        delete next._kodikLink;
        delete next.player_link;
        delete next.playerLink;
        return next;
    }

    function noticeHtml() {
        return (
            '<div class="anime-detail-section anime-inline-kodik anime-dmca-blocked" id="animeInlinePlayerSection" data-dmca-blocked="1" role="status" aria-live="polite">' +
            '<div class="anime-dmca-notice">' +
            `<p class="anime-dmca-notice__text">${NOTICE_TEXT}</p>` +
            '</div></div>'
        );
    }

    const api = {
        NOTICE_TEXT,
        BLOCKED,
        isBlocked,
        stripPlaybackSources,
        noticeHtml,
        slugFromPathname,
        idFromSlug
    };

    root.ReminkoDmca = api;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
