/**
 * Главная: анонсы — календарь Kodik (data/kodik-announced.json); выходит и популярное — каталог Kodik.
 */
(function (global) {
    'use strict';

    /** Короткие ленты на главной — меньше DOM/постеров/сети */
    const KODIK_HOME_LIMIT = 20;
    const KODIK_ANNOUNCED_LIMIT = 15;
    const KODIK_POPULAR_LIMIT = 36;
    const CATALOG_ANNOUNCED_HREF = '/catalog/anime.html?status=announced';
    const CATALOG_AIRING_HREF = '/catalog/anime.html?status=ongoing';
    const POPULAR_YEAR_FROM = 2022;
    const POPULAR_YEAR_TO = 2026;
    const POPULAR_MIN_RATING = 7.7;
    let _catalog = [];
    let _homeStrips = null;
    let _homeStripsMeta = null;
    let _calendarItems = [];
    let _kodikCalendarItems = [];
    let _kodikAnnouncedItems = [];
    let _calendarMalIds = new Set();
    let _inited = false;
    let _initPromise = null;

    const KODIK_SECTIONS = [
        {
            id: 'airing',
            sectionEl: 'kodikHomeAiring',
            gridId: 'kodikAiringGrid',
            pick: pickAiring,
            seeAllHref: () => CATALOG_AIRING_HREF,
            seeAllLabel: 'Онгоинги',
        },
        {
            id: 'popular',
            sectionEl: 'kodikHomePopular',
            gridId: 'kodikPopularGrid',
            pick: pickPopular,
        },
    ];

    function catalogUrl(rel) {
        const cfg = global.APP_CONFIG && global.APP_CONFIG.kodik;
        const path = rel || 'data/kodik-calendar.json';
        if (/^https?:\/\//i.test(path)) return path;
        const base =
            (global.APP_CONFIG && global.APP_CONFIG.siteOrigin) ||
            (global.location && global.location.origin) ||
            '';
        const host = String((global.location && global.location.hostname) || '');
        const isLocal =
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host === '[::1]' ||
            String(global.location?.protocol || '').startsWith('file');
        if (base && !isLocal && !base.includes('localhost') && !base.includes('127.0.0.1')) {
            return base.replace(/\/$/, '') + '/' + path.replace(/^\//, '');
        }
        const depth =
            global.location && global.location.pathname
                ? (global.location.pathname.match(/\//g) || []).length - 1
                : 0;
        const prefix = depth > 0 ? '../'.repeat(depth) : '';
        return prefix + path.replace(/^\//, '');
    }

    async function loadKodikAnnouncedItems() {
        try {
            const res = await fetch(catalogUrl('data/kodik-announced.json'), {
                credentials: 'omit',
                cache: 'no-store',
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            _kodikAnnouncedItems = Array.isArray(data?.items) ? data.items : [];
        } catch (_) {
            _kodikAnnouncedItems = [];
        }
    }

    /** ~70 KB вместо полного каталога ~17 MB */
    async function loadHomeStrips() {
        try {
            const res = await fetch(catalogUrl('data/kodik-home-strips.json'), {
                credentials: 'omit',
                cache: 'default',
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            _homeStrips = data && typeof data === 'object' ? data : null;
            _homeStripsMeta = (_homeStrips && _homeStrips.meta) || null;
            // Мини-каталог для метаданных анонсов / статистики героя
            const bag = [];
            for (const key of ['airing', 'popular']) {
                const block = _homeStrips && _homeStrips[key];
                if (!block) continue;
                for (const media of ['serial', 'film']) {
                    const list = Array.isArray(block[media]) ? block[media] : [];
                    for (const a of list) {
                        if (a && a.id != null) bag.push(a);
                    }
                }
            }
            if (bag.length) {
                _catalog = filterAdult(bag);
                if (typeof global.KodikCatalogStore?.mergeLight === 'function') {
                    global.KodikCatalogStore.mergeLight(_catalog);
                }
            }
            if (_homeStripsMeta && typeof global.KodikCatalogStore?.setLightMeta === 'function') {
                global.KodikCatalogStore.setLightMeta(_homeStripsMeta);
            }
            bumpHeroStats();
            return !!_homeStrips;
        } catch (e) {
            console.warn('[kodik-home] home-strips:', e);
            _homeStrips = null;
            _homeStripsMeta = null;
            return false;
        }
    }

    function bumpHeroStats() {
        try {
            if (typeof global.updateHeroStats === 'function') global.updateHeroStats();
        } catch (_) {
            /* ignore */
        }
    }

    function withTimeout(promise, ms, label) {
        return Promise.race([
            Promise.resolve(promise).catch((e) => {
                console.warn('[kodik-home]', label || 'task', e);
                return null;
            }),
            new Promise((resolve) => setTimeout(() => resolve(null), ms)),
        ]);
    }

    /**
     * Счётчик «Аниме на сайте» — только лёгкий meta (strips / firstpage).
     * Никогда не ждём полный lite/18MB JSON.
     */
    async function ensureHeroCountFromMeta() {
        const applyMeta = (meta) => {
            if (!meta || typeof meta !== 'object') return false;
            if (_homeStripsMeta == null) _homeStripsMeta = meta;
            else _homeStripsMeta = { ...meta, ..._homeStripsMeta };
            if (typeof global.KodikCatalogStore?.setLightMeta === 'function') {
                global.KodikCatalogStore.setLightMeta(_homeStripsMeta);
            }
            const ok = Number.isFinite(Number(_homeStripsMeta.catalogCount || _homeStripsMeta.count));
            if (ok) bumpHeroStats();
            return ok;
        };
        if (_homeStripsMeta && applyMeta(_homeStripsMeta)) return true;
        try {
            const res = await Promise.race([
                fetch(catalogUrl('data/kodik-anime-catalog-firstpage.json'), {
                    credentials: 'omit',
                    cache: 'default',
                }),
                new Promise((_, rej) => setTimeout(() => rej(new Error('firstpage meta timeout')), 2500)),
            ]);
            if (!res || !res.ok) return false;
            const data = await res.json();
            const meta = (data && data.meta) || null;
            if (!meta) return false;
            // firstpage.meta.count → catalogCount для героя
            return applyMeta({
                ...meta,
                catalogCount: meta.catalogCount != null ? meta.catalogCount : meta.count,
            });
        } catch (e) {
            console.warn('[kodik-home] hero count meta:', e);
            return false;
        }
    }

    function stripList(sectionId, mediaType) {
        if (!_homeStrips) return null;
        const m = normalizeMediaType(mediaType);
        const block = _homeStrips[sectionId];
        if (!block) return null;
        const list = Array.isArray(block[m]) ? block[m] : [];
        return filterAdult(list);
    }

    function kodikAnnouncedFilter() {
        return global.ReminkoKodikAnnouncedFilter || null;
    }

    function isKodikAnnouncedRowActive(row) {
        const filter = kodikAnnouncedFilter();
        if (!filter || !row) return false;
        const mal = parseInt(row.mal_id, 10);
        const meta = Number.isFinite(mal) && mal > 0 ? catalogByMalMap().get(mal) : null;
        if (!filter.isKodikAnnouncedRow(row, meta)) return false;
        // Уже в каталоге как онгоинг/завершён, есть серии или плеер Kodik — не анонс
        if (meta) {
            if (meta.status === 'Онгоинг' || meta.status === 'Завершён' || meta.status === 'Вышел') {
                return false;
            }
            if (meta._kodik && meta._kodik.link) return false;
            if (kodikReleasedEpisodes(meta) >= 1) return false;
        }
        return true;
    }

    async function loadCalendarMalIds() {
        try {
            // Сначала локальный kodik-calendar.json (быстро). Shikimori — отдельно с таймаутом:
            // 429 + Retry-After не должен блокировать ленты главной.
            if (typeof global.reminkoLoadCalendarData === 'function') {
                _kodikCalendarItems = (await withTimeout(global.reminkoLoadCalendarData(), 2500, 'kodik-calendar')) || [];
            }
            if (typeof global.reminkoLoadShikimoriCalendarData === 'function') {
                await withTimeout(global.reminkoLoadShikimoriCalendarData(), 2500, 'shiki-calendar');
            } else if (typeof global.reminkoLoadAllCalendarData === 'function') {
                await withTimeout(global.reminkoLoadAllCalendarData(), 2500, 'all-calendar');
            }
            if (typeof global.reminkoMergedCalendarItems === 'function') {
                _calendarItems = global.reminkoMergedCalendarItems() || _kodikCalendarItems || [];
            } else if (_kodikCalendarItems.length) {
                _calendarItems = _kodikCalendarItems;
            } else {
                _calendarItems = [];
            }
            const set = new Set();
            for (const row of _calendarItems) {
                const mal = parseInt(row.mal_id, 10);
                if (!Number.isNaN(mal) && mal > 0) set.add(mal);
            }
            _calendarMalIds = set;
        } catch (_) {
            _calendarItems = [];
            _kodikCalendarItems = [];
            _calendarMalIds = new Set();
        }
    }

    function mergedCalendarRowForMal(malId) {
        if (typeof global.reminkoCalendarRowForMal === 'function') {
            return global.reminkoCalendarRowForMal(malId);
        }
        return calendarRowForMal(malId);
    }

    function kodikReleasedEpisodes(anime) {
        if (!anime) return 0;
        if (anime._kodik && anime._kodik.lastEpisode != null) {
            const n = parseInt(anime._kodik.lastEpisode, 10);
            if (Number.isFinite(n)) return Math.max(0, n);
        }
        if (anime.episodes === '0' || anime.episodes === 0) return 0;
        const epStr = anime.episodes != null ? String(anime.episodes).trim() : '';
        if (epStr) {
            const range = epStr.match(/(\d+)\s*-\s*(\d+)/);
            if (range) {
                const hi = parseInt(range[2], 10);
                const lo = parseInt(range[1], 10);
                if (Number.isFinite(hi) && hi > 0) return hi;
                if (Number.isFinite(lo) && lo > 0) return lo;
            }
            const single = parseInt(epStr, 10);
            if (Number.isFinite(single) && single > 0) return single;
        }
        const total = parseInt(anime.totalEpisodes, 10);
        if (anime.status === 'Онгоинг' && Number.isFinite(total) && total > 0) return Math.max(1, total);
        if (anime.status === 'Онгоинг') return 1;
        return 0;
    }

    function calendarRowForMal(malId) {
        const mal = parseInt(malId, 10);
        if (Number.isNaN(mal)) return null;
        return _kodikCalendarItems.find((r) => parseInt(r.mal_id, 10) === mal) || null;
    }

    function kodikAnnouncedRowForMal(malId) {
        const mal = parseInt(malId, 10);
        if (Number.isNaN(mal)) return null;
        return _kodikAnnouncedItems.find((r) => parseInt(r.mal_id, 10) === mal) || null;
    }

    function isKodikHomeAnnounced(anime) {
        if (!anime) return false;
        if (anime.isKodikCalendarAnnounced || anime.isCalendarAnnounced) return true;
        if (anime.status === 'Анонс' && anime.type === 'Сериал' && kodikReleasedEpisodes(anime) === 0) {
            return true;
        }
        return false;
    }

    /** Выходит: онгоинг и уже есть ≥1 серия; не анонс; не завершённый тайтл с ошибочным статусом. */
    function isKodikHomeAiring(anime) {
        if (!anime || isKodikHomeAnnounced(anime)) return false;
        const effective =
            typeof global.reminkoIsTrueAiringAnime === 'function'
                ? global.reminkoIsTrueAiringAnime(anime)
                : anime.status === 'Онгоинг';
        if (!effective) return false;
        if (anime.type === 'Фильм') return true;
        return kodikReleasedEpisodes(anime) >= 1;
    }

    /**
     * Детские / ежедневные мультсериалы — не в ленте «Сейчас выходят».
     * Только явный kids-фильтр (MAL/жанр/название).
     * НЕ вызывать reminkoIsKidsCartoonCalendarRow: там mislabeled-premiere
     * помечает любой онгоинг с 2+ сериями как «мульт» → лента пустеет.
     */
    function isKidsCartoonForHomeAiring(anime) {
        if (!anime) return false;
        const filter = kodikAnnouncedFilter();
        if (!filter || typeof filter.isKidsCartoonRow !== 'function') return false;
        return filter.isKidsCartoonRow(
            { mal_id: anime.mal_id, title_ru: anime.title, title: anime.title },
            anime
        );
    }

    function malPosterUrl(malId) {
        const mal = parseInt(malId, 10);
        if (Number.isNaN(mal) || mal <= 0) return '';
        const kodikAnn = kodikAnnouncedRowForMal(mal);
        if (kodikAnn?.posterUrl && String(kodikAnn.posterUrl).trim()) {
            return String(kodikAnn.posterUrl).trim();
        }
        const kodikCal = calendarRowForMal(mal);
        if (kodikCal?.posterUrl && String(kodikCal.posterUrl).trim()) {
            return String(kodikCal.posterUrl).trim();
        }
        if (typeof global.readMalPosterCache === 'function') {
            const cached = global.readMalPosterCache(mal);
            if (cached) return cached;
        }
        return '';
    }

    function isValidHomePosterUrl(url) {
        const u = String(url || '').trim();
        if (!u || u.startsWith('data:')) return false;
        if (typeof global.isWeakPosterSource === 'function' && global.isWeakPosterSource(u)) {
            return false;
        }
        if (
            typeof global.isShikimoriPlaceholderPoster === 'function' &&
            global.isShikimoriPlaceholderPoster(u)
        ) {
            return false;
        }
        if (
            typeof global.isShikimoriDirectMalPoster === 'function' &&
            global.isShikimoriDirectMalPoster(u)
        ) {
            return false;
        }
        return true;
    }

    function resolveKodikHomePosterUrl(anime) {
        if (!anime) return '';
        const mal = parseInt(anime.mal_id, 10);
        const candidates = [];
        if (anime.posterUrl) candidates.push(String(anime.posterUrl).trim());
        const row =
            anime._calendarRow ||
            (anime.isKodikCalendarAnnounced ? kodikAnnouncedRowForMal(anime.mal_id) : null) ||
            (anime.isKodikCalendarAnnounced ? null : mergedCalendarRowForMal(anime.mal_id));
        if (row?.posterUrl) candidates.push(String(row.posterUrl).trim());
        // Shikimori/Jikan уже в карточке — не ждать сеть
        const jikan = anime._jikan || anime._jikanRaw;
        if (jikan && typeof global.jikanPosterFromAnime === 'function') {
            candidates.push(global.jikanPosterFromAnime(jikan));
        }
        if (anime._shiki?.image?.original && typeof global.shikimoriPosterUrlFromPath === 'function') {
            candidates.push(global.shikimoriPosterUrlFromPath(anime._shiki.image.original));
        }
        if (jikan?._shiki?.image?.original && typeof global.shikimoriPosterUrlFromPath === 'function') {
            candidates.push(global.shikimoriPosterUrlFromPath(jikan._shiki.image.original));
        }
        if (Number.isFinite(mal) && mal > 0) {
            if (typeof global.readMalPosterCache === 'function') {
                candidates.push(global.readMalPosterCache(mal));
            }
            candidates.push(malPosterUrl(mal));
            if (global.shikimoriApi?.readCachedByMalId) {
                const sh = global.shikimoriApi.readCachedByMalId(mal);
                if (sh?.image?.original && typeof global.shikimoriPosterUrlFromPath === 'function') {
                    candidates.push(global.shikimoriPosterUrlFromPath(sh.image.original));
                }
            }
        }
        for (const u of candidates) {
            if (u && isValidHomePosterUrl(u)) return u;
        }
        return '';
    }

    function animeContextForKodikHomeCard(anime) {
        if (!anime) return null;
        const mal = parseInt(anime.mal_id, 10);
        const cal =
            anime._calendarRow ||
            (anime.isKodikCalendarAnnounced ? kodikAnnouncedRowForMal(anime.mal_id) : null) ||
            mergedCalendarRowForMal(anime.mal_id);
        const searchTitles = Array.isArray(anime._posterSearchTitles)
            ? [...anime._posterSearchTitles]
            : [];
        if (cal?.title_en) searchTitles.push(cal.title_en);
        if (cal?.title_ru) searchTitles.push(cal.title_ru);
        if (anime.titleAlt) searchTitles.push(anime.titleAlt);
        return {
            ...anime,
            mal_id: mal,
            posterUrl: resolveKodikHomePosterUrl(anime) || anime.posterUrl || '',
            titleAlt: anime.titleAlt || cal?.title_en || cal?.title_ru || anime.title || '',
            _calendarRow: cal || anime._calendarRow,
            _posterSearchTitles: searchTitles.length ? searchTitles : anime._posterSearchTitles,
        };
    }

    function applyShikiPosterToKodikCard(card, malId, sh) {
        if (!card || !sh?.image?.original) return;
        const u =
            typeof global.shikimoriPosterUrlFromPath === 'function'
                ? global.shikimoriPosterUrlFromPath(sh.image.original)
                : '';
        if (!isValidHomePosterUrl(u)) return;
        const img = card.querySelector('.jikan-card-poster img');
        if (!img) return;
        img.classList.remove('is-poster-missing');
        img.src = u;
        if (typeof global.writeMalPosterCache === 'function') {
            global.writeMalPosterCache(malId, u);
        }
    }

    function applyShikimoriToKodikHomeStrip(container, items, opts) {
        if (!container || !global.shikimoriApi?.enqueueFetchShikimoriByMalId) return;
        const limit = Math.max(0, parseInt(opts?.limit, 10) || 0);
        const seen = new Set();
        let n = 0;
        for (const anime of items || []) {
            if (limit && n >= limit) break;
            const mal = parseInt(anime?.mal_id, 10);
            if (!Number.isFinite(mal) || mal <= 0 || seen.has(mal)) continue;
            seen.add(mal);
            const card = container.querySelector(`.kodik-home-card[data-mal-id="${mal}"]`);
            if (!card) continue;
            // Уже есть нормальный постер — не дёргаем Shiki
            const img = card.querySelector('.jikan-card-poster img');
            if (
                img &&
                img.src &&
                !img.src.startsWith('data:') &&
                isValidHomePosterUrl(img.src)
            ) {
                continue;
            }
            n += 1;
            const searchTitle = anime.titleAlt || anime.title || '';
            void global.shikimoriApi
                .enqueueFetchShikimoriByMalId(mal, searchTitle)
                .then((sh) => applyShikiPosterToKodikCard(card, mal, sh))
                .catch(() => {});
        }
    }

    function jikanRawFromKodikHomeAnime(anime) {
        if (anime._jikanRaw) return anime._jikanRaw;
        const mal = parseInt(anime.mal_id, 10);
        if (!Number.isFinite(mal) || mal <= 0) return null;
        const row = anime._calendarRow;
        let poster = (anime.posterUrl && String(anime.posterUrl).trim()) || '';
        if (
            poster &&
            typeof global.isShikimoriDirectMalPoster === 'function' &&
            global.isShikimoriDirectMalPoster(poster)
        ) {
            poster = '';
        }
        if (!poster && row?.posterUrl) poster = String(row.posterUrl).trim();
        const titleEn = anime.titleAlt || row?.title_ru || anime.title || '';
        const stub = {
            mal_id: mal,
            title: titleEn,
            title_english: anime.titleAlt || titleEn,
            status: 'Not yet aired',
            type: anime.type === 'Фильм' ? 'Movie' : 'TV',
            score: anime.rating || 0,
            synopsis: 'Описание появится позже.'
        };
        if (poster) stub.images = { jpg: { image_url: poster, large_image_url: poster } };
        return stub;
    }

    function filterAdult(list) {
        const adultOk =
            typeof global.isAdultContentEnabled === 'function' && global.isAdultContentEnabled();
        if (adultOk || typeof global.animeHasRestrictedGenre !== 'function') return list;
        return list.filter((a) => !global.animeHasRestrictedGenre(a));
    }

    function normalizeMediaType(mediaType) {
        return mediaType === 'film' ? 'film' : 'serial';
    }

    function matchMedia(anime, mediaType) {
        const m = normalizeMediaType(mediaType);
        if (m === 'film') return anime && anime.type === 'Фильм';
        return anime && anime.type === 'Сериал';
    }

    function currentYearMonth() {
        const now = new Date();
        return { year: now.getFullYear(), month: now.getMonth() };
    }

    /** Дата выхода фильма: календарь Shikimori или дата обновления в Kodik. */
    function parseFilmReleaseDate(anime) {
        if (!anime) return null;
        const cal = mergedCalendarRowForMal(anime.mal_id);
        if (cal && isCalendarRowFilm(cal)) {
            const t = Date.parse(cal.next_at || cal.nextAt);
            if (Number.isFinite(t)) return new Date(t);
        }
        if (anime._kodik && anime._kodik.updatedAt) {
            const t = Date.parse(anime._kodik.updatedAt);
            if (Number.isFinite(t)) return new Date(t);
        }
        return null;
    }

    /** Фильм уже вышел в текущем календарном месяце. */
    function isFilmReleasedThisMonth(anime) {
        if (!anime || anime.type !== 'Фильм') return false;
        if (isKodikHomeAnnounced(anime)) return false;
        const d = parseFilmReleaseDate(anime);
        if (!d || d.getTime() > Date.now()) return false;
        const { year, month } = currentYearMonth();
        return d.getFullYear() === year && d.getMonth() === month;
    }

    function pickAiringFilmsThisMonth(all) {
        const list = all.filter((a) => isFilmReleasedThisMonth(a));
        list.sort((a, b) => {
            const da = parseFilmReleaseDate(a);
            const db = parseFilmReleaseDate(b);
            const ta = da ? da.getTime() : 0;
            const tb = db ? db.getTime() : 0;
            if (tb !== ta) return tb - ta;
            return (b.rating || 0) - (a.rating || 0);
        });
        return list.slice(0, KODIK_HOME_LIMIT);
    }

    function pickAiring(all, mediaType) {
        const fromStrips = stripList('airing', mediaType);
        if (fromStrips) return fromStrips.slice(0, KODIK_HOME_LIMIT);

        if (normalizeMediaType(mediaType) === 'film') {
            return pickAiringFilmsThisMonth(all);
        }
        const list = all.filter(
            (a) =>
                matchMedia(a, mediaType) &&
                isKodikHomeAiring(a) &&
                !isKidsCartoonForHomeAiring(a)
        );
        list.sort((a, b) => {
            const ac = mergedCalendarRowForMal(a.mal_id) || a._calendar;
            const bc = mergedCalendarRowForMal(b.mal_id) || b._calendar;
            const ap = ac && a.mal_id != null && _calendarMalIds.has(a.mal_id) ? 2 : 0;
            const bp = bc && b.mal_id != null && _calendarMalIds.has(b.mal_id) ? 2 : 0;
            if (bp !== ap) return bp - ap;
            const at = ac && (ac.next_at || ac.nextAt) ? Date.parse(ac.next_at || ac.nextAt) || Infinity : Infinity;
            const bt = bc && (bc.next_at || bc.nextAt) ? Date.parse(bc.next_at || bc.nextAt) || Infinity : Infinity;
            if (at !== bt) return at - bt;
            const ar = a.rating || 0;
            const br = b.rating || 0;
            if (br !== ar) return br - ar;
            return (b._kodikScore || 0) - (a._kodikScore || 0);
        });
        return list.slice(0, KODIK_HOME_LIMIT);
    }

    function catalogByMalMap() {
        const map = new Map();
        for (const a of _catalog) {
            const mal = parseInt(a.mal_id, 10);
            if (Number.isFinite(mal) && mal > 0) map.set(mal, a);
        }
        return map;
    }

    function isCalendarRowFilm(row) {
        if (!row) return false;
        if (row.type === 'Фильм') return true;
        const k = String(row.kind || '').toLowerCase();
        return k === 'movie' || k === 'mv' || k === 'film';
    }

    function calendarRowMatchesMedia(row, mediaType) {
        const m = normalizeMediaType(mediaType);
        const isFilm = isCalendarRowFilm(row);
        return m === 'film' ? isFilm : !isFilm;
    }

    function announcedCardFromKodikRow(row, catMap) {
        const mal = parseInt(row.mal_id, 10);
        const calRow = {
            mal_id: mal,
            next_episode: row.next_episode,
            next_at: row.next_at,
            title_ru: row.title_ru,
            title_en: row.title_en,
            kind: row.kind,
            status: row.status,
            episodes_aired: row.episodes_aired,
            posterUrl: row.posterUrl || '',
            score: row.score || 0,
        };
        const catalogItem = Number.isFinite(mal) && mal > 0 ? catMap.get(mal) : null;
        if (catalogItem) {
            const cst = String(catalogItem.status || '');
            const hasLink = !!(catalogItem._kodik && catalogItem._kodik.link);
            if (
                cst === 'Онгоинг' ||
                cst === 'Завершён' ||
                cst === 'Вышел' ||
                hasLink ||
                kodikReleasedEpisodes(catalogItem) >= 1
            ) {
                return null;
            }
        }
        if (catalogItem && catalogItem.isKodikCatalog !== false) {
            // Не подменяем статус каталога принудительно на «Анонс», если уже есть плеер
            const keepStatus =
                catalogItem.status === 'Анонс' || !catalogItem.status
                    ? 'Анонс'
                    : catalogItem.status;
            return {
                ...catalogItem,
                title: row.title_ru || catalogItem.title,
                titleAlt: row.title_en || catalogItem.titleAlt || catalogItem.title,
                posterUrl: calRow.posterUrl || catalogItem.posterUrl || '',
                status: keepStatus,
                isKodikCalendarAnnounced: keepStatus === 'Анонс',
                _calendarRow: calRow,
            };
        }
        const isFilm = isCalendarRowFilm(row);
        return {
            id: `kodik-ann-${mal}`,
            mal_id: mal,
            title: row.title_ru || '—',
            titleAlt: row.title_en || row.title_ru || '',
            type: isFilm ? 'Фильм' : 'Сериал',
            status: 'Анонс',
            isKodikCalendarAnnounced: true,
            rating: row.score || 0,
            genres: [],
            posterUrl: calRow.posterUrl || '',
            _calendarRow: calRow,
        };
    }

    function pickAnnounced(_all, mediaType) {
        const m = normalizeMediaType(mediaType);
        const catMap = catalogByMalMap();
        const list = [];

        // База: календарные анонсы (kodik-announced.json).
        // Дополнение из каталога по status=«Анонс» убивало ленту: туда попадали
        // Блич/Чёрный клевер с плеером и фильмы с кривым статусом.
        for (const row of _kodikAnnouncedItems || []) {
            if (!isKodikAnnouncedRowActive(row)) continue;
            if (!calendarRowMatchesMedia(row, m)) continue;
            const card = announcedCardFromKodikRow(row, catMap);
            if (!card) continue;
            // Карточка из каталога с плеером/онгоингом — не анонс
            const st = String(card.status || '');
            if (st === 'Онгоинг' || st === 'Завершён' || st === 'Вышел') continue;
            if (card._kodik && card._kodik.link) continue;
            if (kodikReleasedEpisodes(card) >= 1) continue;
            list.push(card);
        }

        return sortAnnouncedCards(list).slice(0, KODIK_ANNOUNCED_LIMIT);
    }

    function animeHasUsablePoster(anime) {
        if (!anime) return false;
        if (resolveKodikHomePosterUrl(anime)) return true;
        const raw =
            anime.posterUrl ||
            anime._calendarRow?.posterUrl ||
            (typeof global.jikanPosterFromAnime === 'function'
                ? global.jikanPosterFromAnime(anime._jikan || anime)
                : '') ||
            '';
        return !!(raw && isValidHomePosterUrl(raw));
    }

    function sortAnnouncedCards(list) {
        return [...(list || [])].sort((a, b) => {
            // С постером — вперёд: иначе в начале ленты дыры (Shikimori missing_original)
            const ap = animeHasUsablePoster(a) ? 0 : 1;
            const bp = animeHasUsablePoster(b) ? 0 : 1;
            if (ap !== bp) return ap - bp;
            const ac = a._calendarRow || kodikAnnouncedRowForMal(a.mal_id);
            const bc = b._calendarRow || kodikAnnouncedRowForMal(b.mal_id);
            const at =
                ac && (ac.next_at || ac.nextAt) ? Date.parse(ac.next_at || ac.nextAt) || Infinity : Infinity;
            const bt =
                bc && (bc.next_at || bc.nextAt) ? Date.parse(bc.next_at || bc.nextAt) || Infinity : Infinity;
            if (at !== bt) return at - bt;
            return (b.rating || 0) - (a.rating || 0);
        });
    }

    function announcedCardFromJikanLike(a) {
        if (!a) return null;
        const mal = parseInt(a.mal_id, 10);
        if (!Number.isFinite(mal) || mal <= 0) return null;
        const catMap = catalogByMalMap();
        const catalogItem = catMap.get(mal);
        if (catalogItem) {
            const cst = String(catalogItem.status || '');
            const hasLink = !!(catalogItem._kodik && catalogItem._kodik.link);
            if (
                cst === 'Онгоинг' ||
                cst === 'Завершён' ||
                cst === 'Вышел' ||
                hasLink ||
                kodikReleasedEpisodes(catalogItem) >= 1
            ) {
                return null;
            }
        }
        const isFilm = a.type === 'Movie' || a.type === 'Фильм';
        const titleRu = String(a.title_russian || '').trim();
        const titleEn = String(a.title_english || a.title || '').trim();
        const poster =
            (typeof global.jikanPosterFromAnime === 'function'
                ? global.jikanPosterFromAnime(a)
                : '') ||
            a.images?.jpg?.large_image_url ||
            a.images?.jpg?.image_url ||
            a.posterUrl ||
            '';
        const nextAt = (a.aired && a.aired.from) || a.next_at || '';
        const calRow = {
            mal_id: mal,
            next_episode: 1,
            next_at: nextAt,
            title_ru: titleRu,
            title_en: titleEn,
            posterUrl: poster,
            score: a.score || 0,
            status: 'anons',
        };
        const shikiObj = a._shiki || (a._jikan && a._jikan._shiki) || null;
        if (catalogItem && catalogItem.isKodikCatalog !== false) {
            return {
                ...catalogItem,
                title: titleRu || catalogItem.title,
                titleAlt: titleEn || catalogItem.titleAlt || catalogItem.title,
                posterUrl: poster || catalogItem.posterUrl || '',
                status: 'Анонс',
                isKodikCalendarAnnounced: true,
                _calendarRow: calRow,
                _jikan: a._jikan || a,
                _shiki: shikiObj,
                _fromExtraAnnounced: true,
            };
        }
        return {
            id: 10_000_000 + mal,
            mal_id: mal,
            title: titleRu || titleEn || `MAL #${mal}`,
            titleAlt: titleEn || titleRu || '',
            type: isFilm ? 'Фильм' : 'Сериал',
            status: 'Анонс',
            isKodikCalendarAnnounced: true,
            rating: Number(a.score) || 0,
            genres: Array.isArray(a.genres)
                ? a.genres.map((g) => (typeof g === 'string' ? g : g && g.name)).filter(Boolean)
                : [],
            posterUrl: poster,
            _calendarRow: calRow,
            _jikan: a._jikan || a,
            _shiki: shikiObj,
            _fromExtraAnnounced: true,
        };
    }

    async function fetchExtraAnnouncedCards(mediaType) {
        const m = normalizeMediaType(mediaType);
        let raw = [];

        // Сначала быстрый Shikimori (RU названия) — полный Jikan upcoming слишком долгий для главной
        try {
            if (typeof global.fetchShikimoriAnnouncedAsJikan === 'function') {
                raw = await global.fetchShikimoriAnnouncedAsJikan();
            } else if (global.shikimoriApi?.fetchShikimoriAnnounced) {
                const sh = await global.shikimoriApi.fetchShikimoriAnnounced(false);
                raw = (sh || [])
                    .map((item) =>
                        typeof global.shikimoriAnonsToJikanShape === 'function'
                            ? global.shikimoriAnonsToJikanShape(item)
                            : null
                    )
                    .filter(Boolean);
            }
        } catch (e) {
            console.warn('[kodik-home] shiki announced:', e);
        }

        // Подмешать кэш Jikan, если уже есть
        try {
            const cached =
                typeof global.getJikanAnnouncedCachedSync === 'function'
                    ? global.getJikanAnnouncedCachedSync()
                    : [];
            if (cached?.length) {
                const byMal = new Map(raw.map((a) => [a.mal_id, a]));
                for (const a of cached) {
                    if (a?.mal_id && !byMal.has(a.mal_id)) byMal.set(a.mal_id, a);
                }
                raw = [...byMal.values()];
            }
        } catch (_) {
            /* ignore */
        }

        // Фоном Jikan — только если не в circuit (иначе 504 спам в консоли)
        const jikanOk =
            typeof global.reminkoJikanIsCircuitOpen !== 'function' ||
            !global.reminkoJikanIsCircuitOpen();
        if (jikanOk && typeof global.fetchJikanAnnouncedList === 'function') {
            void global
                .fetchJikanAnnouncedList()
                .then((full) => {
                    if (Array.isArray(full) && full.length) {
                        try {
                            global.__reminkoExtraAnnouncedJikan = full;
                        } catch (_) {
                            /* ignore */
                        }
                    }
                })
                .catch(() => {});
        }

        if (!Array.isArray(raw) || !raw.length) return [];

        try {
            global.__reminkoExtraAnnouncedJikan = raw;
        } catch (_) {
            /* ignore */
        }

        const filtered =
            typeof global.filterAnnouncedJikanByMedia === 'function'
                ? global.filterAnnouncedJikanByMedia(raw, m)
                : typeof global.filterJikanAnnouncedForHome === 'function'
                  ? global.filterJikanAnnouncedForHome(raw)
                  : raw;
        const out = [];
        for (const a of filtered) {
            const card = announcedCardFromJikanLike(a);
            if (card) out.push(card);
        }
        return out;
    }

    function mergeAnnouncedLists(primary, extra) {
        const seen = new Set();
        const out = [];
        for (const card of primary || []) {
            const mal = parseInt(card && card.mal_id, 10);
            if (!Number.isFinite(mal) || mal <= 0 || seen.has(mal)) continue;
            seen.add(mal);
            out.push(card);
        }
        for (const card of extra || []) {
            const mal = parseInt(card && card.mal_id, 10);
            if (!Number.isFinite(mal) || mal <= 0 || seen.has(mal)) continue;
            // Без постера тоже берём — hydrateAnnouncedPosterForCard дотянет по mal_id
            seen.add(mal);
            out.push(card);
        }
        return sortAnnouncedCards(out).slice(0, KODIK_ANNOUNCED_LIMIT);
    }

    function applyPosterSrc(img, url, malId) {
        if (!img || !url || !isValidHomePosterUrl(url)) return false;
        img.loading = 'eager';
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        img.classList.remove('is-poster-missing');
        img.src = url;
        const mal = parseInt(malId, 10);
        if (Number.isFinite(mal) && mal > 0 && typeof global.writeMalPosterCache === 'function') {
            global.writeMalPosterCache(mal, url);
        }
        return true;
    }

    /** Браузер иногда «зависает» на loading=lazy к shikimori.io — перезапуск src оживляет. */
    function kickStuckPosterImages(container) {
        if (!container) return;
        container.querySelectorAll('.jikan-card-poster img').forEach((img) => {
            const src = String(img.getAttribute('src') || img.src || '');
            if (!src || src.startsWith('data:')) return;
            if (img.complete && img.naturalWidth > 1) return;
            img.loading = 'eager';
            const u = src;
            img.src = '';
            img.src = u;
        });
    }

    async function hydrateAnnouncedPosterForCard(img, anime) {
        if (!img || !anime) return;
        const mal = parseInt(anime.mal_id, 10);
        if (!Number.isFinite(mal) || mal <= 0) return;

        const ctx = animeContextForKodikHomeCard(anime);
        const syncUrl = resolveKodikHomePosterUrl(ctx);
        if (syncUrl && applyPosterSrc(img, syncUrl, mal)) return;

        // Проверенный путь с onerror/кэшем
        if (typeof global.attachJikanPosterFallback === 'function') {
            global.attachJikanPosterFallback(img, mal, ctx);
            return;
        }

        if (typeof global.fetchPosterUrlForMal === 'function') {
            const url = await global.fetchPosterUrlForMal(mal, ctx);
            if (url && img.isConnected && applyPosterSrc(img, url, mal)) return;
        }

        if (img.isConnected && img.naturalWidth <= 1) {
            img.classList.add('is-poster-missing');
        }
    }

    /**
     * Постеры: сначала видимое начало ленты, остальные — по горизонтальному скроллу.
     * Без шторма запросов на все 70 карточек сразу.
     */
    function bindLazyHomePosterHydration(container, items) {
        if (!container || !Array.isArray(items) || !items.length) return;

        if (container._posterHydrateIo) {
            try {
                container._posterHydrateIo.disconnect();
            } catch (_) {
                /* ignore */
            }
            container._posterHydrateIo = null;
        }
        if (container._posterKickTimers) {
            container._posterKickTimers.forEach((id) => clearTimeout(id));
            container._posterKickTimers = null;
        }

        const byMal = new Map();
        for (const a of items) {
            const mal = parseInt(a?.mal_id, 10);
            if (Number.isFinite(mal) && mal > 0) byMal.set(mal, a);
        }

        const queue = [];
        let active = 0;
        const MAX_CONCURRENT = 4;
        const EAGER = 10;

        const pump = () => {
            while (active < MAX_CONCURRENT && queue.length) {
                const job = queue.shift();
                if (!job || !job.img || !job.img.isConnected) continue;
                active += 1;
                Promise.resolve(hydrateAnnouncedPosterForCard(job.img, job.anime))
                    .catch(() => {})
                    .finally(() => {
                        active -= 1;
                        pump();
                    });
            }
        };

        const enqueueCard = (card) => {
            if (!card || card.dataset.posterQueued === '1') return;
            const mal = parseInt(card.dataset.malId, 10);
            const anime = byMal.get(mal);
            const img = card.querySelector('.jikan-card-poster img');
            if (!img || !anime) return;
            card.dataset.posterQueued = '1';

            // Отложенный URL с карточки (не грузим все 36 сразу при paint)
            const pendingUrl = String(card.dataset.posterPendingUrl || '').trim();
            if (pendingUrl && isValidHomePosterUrl(pendingUrl)) {
                applyPosterSrc(img, pendingUrl, mal);
                delete card.dataset.posterPendingUrl;
                if (typeof global.attachJikanPosterFallback === 'function') {
                    global.attachJikanPosterFallback(img, mal, animeContextForKodikHomeCard(anime));
                }
                return;
            }

            const src = String(img.getAttribute('src') || img.src || '');
            if (src && !src.startsWith('data:') && isValidHomePosterUrl(src)) {
                img.loading = 'eager';
                if (typeof global.attachJikanPosterFallback === 'function') {
                    global.attachJikanPosterFallback(img, mal, animeContextForKodikHomeCard(anime));
                }
                return;
            }
            queue.push({ img, anime });
            pump();
        };

        const cards = [...container.querySelectorAll('.kodik-home-card')];
        cards.slice(0, EAGER).forEach(enqueueCard);

        const rest = cards.slice(EAGER);
        if (rest.length) {
            if (typeof IntersectionObserver === 'undefined') {
                let i = 0;
                const tick = () => {
                    const batch = rest.slice(i, i + 4);
                    i += 4;
                    batch.forEach(enqueueCard);
                    if (i < rest.length) setTimeout(tick, 280);
                };
                setTimeout(tick, 160);
            } else {
                const io = new IntersectionObserver(
                    (entries) => {
                        entries.forEach((ent) => {
                            if (!ent.isIntersecting) return;
                            io.unobserve(ent.target);
                            enqueueCard(ent.target);
                        });
                    },
                    { root: container, rootMargin: '280px', threshold: 0.01 }
                );
                container._posterHydrateIo = io;
                rest.forEach((card) => io.observe(card));
            }
        }

        container._posterKickTimers = [900, 2200].map((ms) =>
            setTimeout(() => kickStuckPosterImages(container), ms)
        );
    }

    function resolveCardCountdownIso(anime, shiki) {
        const cal =
            mergedCalendarRowForMal(anime.mal_id) ||
            anime._calendarRow ||
            anime._calendar ||
            (anime.mal_id != null ? calendarRowForMal(anime.mal_id) : null);
        if (typeof global.reminkoResolveCountdownTargetIso === 'function') {
            const iso = global.reminkoResolveCountdownTargetIso(anime, shiki || null, {
                calendar: cal,
                _calendar: cal
            });
            if (iso && Date.parse(iso) > Date.now()) return iso;
        }
        const raw = cal && (cal.next_at || cal.nextAt);
        if (raw && Date.parse(raw) > Date.now()) return String(raw);
        if (shiki && shiki.next_episode_at && Date.parse(shiki.next_episode_at) > Date.now()) {
            return String(shiki.next_episode_at);
        }
        return '';
    }

    function applyCountdownToCard(card, iso) {
        if (!card || !iso) return;
        const poster = card.querySelector('.jikan-card-poster');
        if (!poster) return;
        let el = poster.querySelector('.jikan-card-countdown');
        if (!el) {
            el = document.createElement('div');
            el.className = 'jikan-card-countdown';
            el.setAttribute('aria-live', 'polite');
            poster.appendChild(el);
        }
        el.setAttribute('data-countdown-iso', iso);
        if (typeof global.reminkoStartLiveCountdown === 'function') {
            global.reminkoStartLiveCountdown(el, iso, {
                compact: true,
                unknownText: '',
                expiredText: 'скоро'
            });
        }
    }

    function updateCardEpLine(card, anime, iso) {
        if (!card || !iso || isKodikHomeAnnounced(anime)) return;
        const epEl = card.querySelector('.jikan-card-ep');
        const existing = epEl ? epEl.textContent.trim() : '';
        if (existing && (existing.includes('Серия ') || existing.includes('След. серия'))) return;

        const cal =
            mergedCalendarRowForMal(anime.mal_id) || anime._calendarRow || anime._calendar;
        const nextEp = cal && cal.next_episode != null ? parseInt(cal.next_episode, 10) : null;
        try {
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return;
            const dateStr = d.toLocaleDateString('ru-RU', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit'
            });
            const line =
                nextEp && nextEp > 1 ? `Серия ${nextEp}: ${dateStr}` : `След. серия: ${dateStr}`;
            if (epEl) epEl.textContent = line;
            else {
                const meta = card.querySelector('.jikan-card-meta');
                if (meta) {
                    const span = document.createElement('span');
                    span.className = 'jikan-card-ep';
                    span.textContent = line;
                    meta.prepend(span);
                }
            }
        } catch (_) {
            /* ignore */
        }
    }

    async function hydrateHomeCardCountdowns(container, items) {
        if (!container || !Array.isArray(items) || !items.length) return;
        if (!global.shikimoriApi) return;

        const byId = new Map(items.map((a) => [String(a.id), a]));
        const cards = [...container.querySelectorAll('.kodik-home-card')];
        const needFetch = [];

        for (const card of cards) {
            if (card.querySelector('.jikan-card-countdown[data-countdown-iso]')) continue;
            const anime = byId.get(card.dataset.id);
            if (!anime || anime.mal_id == null) continue;
            const mal = parseInt(anime.mal_id, 10);
            if (!Number.isFinite(mal) || mal <= 0) continue;

            const cached =
                typeof global.shikimoriApi.readCachedByMalId === 'function'
                    ? global.shikimoriApi.readCachedByMalId(mal)
                    : null;
            const iso = resolveCardCountdownIso(anime, cached);
            if (iso) {
                applyCountdownToCard(card, iso);
                updateCardEpLine(card, anime, iso);
                continue;
            }
            needFetch.push({ card, anime, mal });
        }

        const limit = container.id === 'kodikAiringGrid' ? 28 : 14;
        for (const job of needFetch.slice(0, limit)) {
            try {
                const shiki = await global.shikimoriApi.enqueueFetchShikimoriByMalId(
                    job.mal,
                    job.anime.titleAlt || job.anime.title || ''
                );
                const iso = resolveCardCountdownIso(job.anime, shiki);
                if (iso) {
                    applyCountdownToCard(job.card, iso);
                    updateCardEpLine(job.card, job.anime, iso);
                }
            } catch (_) {
                /* ignore */
            }
        }
    }

    function popularYear(anime) {
        const y = parseInt(anime && anime.year, 10);
        return Number.isFinite(y) ? y : 0;
    }

    function isPopularRecentHit(anime) {
        if (!anime || isKodikHomeAnnounced(anime)) return false;
        const year = popularYear(anime);
        if (year < POPULAR_YEAR_FROM || year > POPULAR_YEAR_TO) return false;
        if ((anime.rating || 0) < POPULAR_MIN_RATING) return false;
        return anime.status === 'Завершён' || anime.status === 'Онгоинг';
    }

    function pickPopular(all, mediaType) {
        const fromStrips = stripList('popular', mediaType);
        if (fromStrips) return fromStrips.slice(0, KODIK_POPULAR_LIMIT);

        const list = all.filter((a) => matchMedia(a, mediaType) && isPopularRecentHit(a));
        list.sort((a, b) => {
            const rd = (b.rating || 0) - (a.rating || 0);
            if (rd !== 0) return rd;
            return popularYear(b) - popularYear(a);
        });
        return list.slice(0, KODIK_POPULAR_LIMIT);
    }

    function statusLabel(anime) {
        if (!anime) return '';
        if (anime.type === 'Фильм' && isFilmReleasedThisMonth(anime)) return 'Вышел';
        if (isKodikHomeAnnounced(anime)) return 'Анонс';
        if (anime.status === 'Онгоинг') return 'Выходит';
        if (anime.status === 'Завершён') return 'Завершён';
        return anime.status || '';
    }

    function epLine(anime) {
        if (!anime) return '';
        if (anime.type === 'Фильм') {
            const d = parseFilmReleaseDate(anime);
            if (d && !Number.isNaN(d.getTime())) {
                return d.toLocaleDateString('ru-RU', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric'
                });
            }
            const y = parseInt(anime.year, 10);
            return Number.isFinite(y) && y > 0 ? String(y) : '';
        }
        const cal =
            anime._calendarRow ||
            kodikAnnouncedRowForMal(anime.mal_id) ||
            (anime.isKodikCalendarAnnounced ? null : mergedCalendarRowForMal(anime.mal_id)) ||
            anime._calendar ||
            (anime.mal_id != null ? calendarRowForMal(anime.mal_id) : null);
        const nextAt = cal && (cal.next_at || cal.nextAt);
        const nextEp = cal && cal.next_episode != null ? parseInt(cal.next_episode, 10) : null;

        if (isKodikHomeAnnounced(anime)) {
            if (nextAt) {
                try {
                    const d = new Date(nextAt);
                    if (!Number.isNaN(d.getTime())) {
                        const dateStr = d.toLocaleDateString('ru-RU', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit'
                        });
                        return nextEp === 1 ? `1-я серия: ${dateStr}` : `Премьера: ${dateStr}`;
                    }
                } catch (_) {
                    /* ignore */
                }
            }
            return '0 эп.';
        }

        if (!isKodikHomeAnnounced(anime)) {
            const mal = parseInt(anime.mal_id, 10);
            const cached =
                Number.isFinite(mal) &&
                mal > 0 &&
                global.shikimoriApi &&
                typeof global.shikimoriApi.readCachedByMalId === 'function'
                    ? global.shikimoriApi.readCachedByMalId(mal)
                    : null;
            const countdownIso = resolveCardCountdownIso(anime, cached);
            const showAt = countdownIso || nextAt;
            if (showAt) {
                try {
                    const d = new Date(showAt);
                    if (!Number.isNaN(d.getTime()) && d.getTime() > Date.now()) {
                        const dateStr = d.toLocaleDateString('ru-RU', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit'
                        });
                        if (nextEp && nextEp > 1) return `Серия ${nextEp}: ${dateStr}`;
                        return `След. серия: ${dateStr}`;
                    }
                } catch (_) {
                    /* ignore */
                }
            }
        }

        if (anime.episodes) return `${anime.episodes} эп.`;
        if (anime.totalEpisodes) return `${anime.totalEpisodes} эп.`;
        return '';
    }

    function cardCountdownHtml(anime) {
        const mal = parseInt(anime.mal_id, 10);
        const cached =
            Number.isFinite(mal) &&
            mal > 0 &&
            global.shikimoriApi &&
            typeof global.shikimoriApi.readCachedByMalId === 'function'
                ? global.shikimoriApi.readCachedByMalId(mal)
                : null;
        const iso = resolveCardCountdownIso(anime, cached);
        if (!iso) return '';
        return `<div class="jikan-card-countdown" data-countdown-iso="${global.reminkoEscapeHtml(iso)}" aria-live="polite"></div>`;
    }

    function navigateKodikCard(anime) {
        try {
            global.sessionStorage.setItem('previousUrl', global.location.href);
            const idNum = parseInt(anime && anime.id, 10);
            const isRealCatalogId =
                Number.isFinite(idNum) && idNum >= 20000000 && idNum < 30000000;

            // Реальный каталог Kodik — ВСЕГДА на id каталога (не virtual 10M+mal).
            // Иначе session с Not yet aired прячет плеер; в новой вкладке session пуст — «магия».
            if (isRealCatalogId) {
                try {
                    global.sessionStorage.removeItem('jikanAnimeData');
                } catch (_) {
                    /* ignore */
                }
                global.sessionStorage.setItem('viewAnimeId', String(anime.id));
                if (typeof navigateToAnime === 'function') {
                    navigateToAnime(anime);
                } else {
                    global.location.href = `/anime/view.html?id=${encodeURIComponent(String(anime.id))}`;
                }
                return;
            }

            // Только тайтлы вне каталога (id вроде kodik-ann-…) — виртуальная карточка
            if (anime.mal_id != null) {
                const mal = parseInt(anime.mal_id, 10);
                if (Number.isFinite(mal) && mal > 0) {
                    const raw = jikanRawFromKodikHomeAnime(anime);
                    const virtualId = 10_000_000 + mal;
                    if (raw) {
                        global.sessionStorage.setItem('jikanAnimeData', JSON.stringify(raw));
                    }
                    global.sessionStorage.setItem('viewAnimeId', String(virtualId));
                    global.location.href = `/anime/view.html?id=${encodeURIComponent(String(virtualId))}&mal_id=${encodeURIComponent(String(mal))}`;
                    return;
                }
            }
            global.sessionStorage.setItem('viewAnimeId', String(anime.id));
        } catch (_) {
            /* ignore */
        }
        global.location.href = `/anime/view.html?id=${encodeURIComponent(String(anime.id))}`;
    }

    function createKodikHomeCard(anime, opts) {
        const card = document.createElement('div');
        card.className = 'jikan-card kodik-home-card';
        card.dataset.id = String(anime.id);
        if (anime.mal_id != null) card.dataset.malId = String(anime.mal_id);

        const rawPoster = resolveKodikHomePosterUrl(anime);
        const fullUrl =
            typeof global.reminkoCardPosterUrl === 'function'
                ? global.reminkoCardPosterUrl(rawPoster, anime) || rawPoster
                : rawPoster;
        const resolvedUrl =
            typeof global.reminkoCardPosterThumbUrl === 'function'
                ? global.reminkoCardPosterThumbUrl(fullUrl, anime, 220) || fullUrl
                : fullUrl;
        // Полный URL как fallback, если thumb (wsrv) не открылся
        const fallbackUrl =
            fullUrl && resolvedUrl && fullUrl !== resolvedUrl ? fullUrl : '';
        // Не ставим src на все карточки сразу — иначе shikimori.io зависает пачкой
        const deferPoster = !!(opts && opts.deferPoster && resolvedUrl);
        const imgUrl = deferPoster ? '' : global.reminkoSafeImageUrl(resolvedUrl, '');
        if (deferPoster) card.dataset.posterPendingUrl = resolvedUrl;
        // URL в localStorage — следующий визит без поиска постера
        if (imgUrl && anime.mal_id != null && typeof global.writeMalPosterCache === 'function') {
            global.writeMalPosterCache(anime.mal_id, imgUrl);
        }

        const score = anime.rating ? Number(anime.rating).toFixed(1) : '—';
        const title = anime.title || anime.titleAlt || '—';
        const status = statusLabel(anime);
        const genres = Array.isArray(anime.genres) ? anime.genres.slice(0, 2).join(', ') : '';
        const ep = epLine(anime);
        const countdown = cardCountdownHtml(anime);
        const loadingAttr = imgUrl ? 'eager' : 'lazy';
        const placeholder =
            'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        const fallbackAttr =
            fallbackUrl && fallbackUrl !== resolvedUrl
                ? ` data-src-fallback="${global.reminkoEscapeHtml(global.reminkoSafeImageUrl(fallbackUrl, ''))}"`
                : '';

        card.innerHTML = `
        <div class="jikan-card-poster">
            <img src="${global.reminkoEscapeHtml(imgUrl || placeholder)}" alt="" width="180" height="270" decoding="async" loading="${loadingAttr}" referrerpolicy="no-referrer" data-poster-fallback="1"${fallbackAttr}>
            <div class="jikan-card-poster-hover" aria-hidden="true">
                <span class="jikan-card-go-btn">Перейти</span>
            </div>
            ${score !== '—' ? `<div class="jikan-card-score">${global.reminkoEscapeHtml(score)}</div>` : ''}
            ${status ? `<div class="jikan-card-status">${global.reminkoEscapeHtml(status)}</div>` : ''}
            ${countdown}
        </div>
        <div class="jikan-card-info">
            <div class="jikan-card-title"></div>
            <div class="jikan-card-meta">
                ${ep ? `<span class="jikan-card-ep">${global.reminkoEscapeHtml(ep)}</span>` : ''}
                ${genres ? `<span>${global.reminkoEscapeHtml(genres)}</span>` : ''}
            </div>
        </div>
    `;

        const posterEl = card.querySelector('.jikan-card-poster img');
        if (posterEl) {
            posterEl.addEventListener('error', () => {
                const fb = posterEl.getAttribute('data-src-fallback') || card.dataset.posterFallbackUrl || '';
                if (fb && posterEl.getAttribute('src') !== fb) {
                    posterEl.removeAttribute('data-src-fallback');
                    posterEl.src = fb;
                    return;
                }
                posterEl.style.visibility = 'hidden';
            });
        }

        const titleEl = card.querySelector('.jikan-card-title');
        if (titleEl) {
            titleEl.textContent = title;
            titleEl.setAttribute('title', title);
        }
        const posterImg = card.querySelector('.jikan-card-poster img');
        if (posterImg) {
            posterImg.alt = title;
            if (!imgUrl) posterImg.dataset.posterPending = '1';
        }

        const go = () => navigateKodikCard(anime);
        card.addEventListener('click', go);
        const goBtn = card.querySelector('.jikan-card-go-btn');
        if (goBtn) {
            goBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                go();
            });
        }
        return card;
    }

    async function hydrateKodikHomePosters(container, items) {
        if (!container) return;
        const imgs = container.querySelectorAll('img[data-poster-fallback]');
        for (const img of imgs) {
            const card = img.closest('.kodik-home-card');
            let malId = card?.dataset?.malId;
            if (!malId) continue;
            if (typeof global.reminkoNormalizeMalId === 'function') {
                const norm = global.reminkoNormalizeMalId(malId);
                if (Number.isFinite(norm) && norm > 0) malId = String(norm);
            }
            if (typeof global.attachJikanPosterFallback === 'function') {
                const cardAnime = Array.isArray(items)
                    ? items.find((a) => parseInt(a?.mal_id, 10) === parseInt(malId, 10))
                    : null;
                const ctx = cardAnime ? animeContextForKodikHomeCard(cardAnime) : { mal_id: parseInt(malId, 10) };
                const hasPoster =
                    img.src &&
                    !img.src.startsWith('data:') &&
                    isValidHomePosterUrl(img.src);
                if (!hasPoster) {
                    global.attachJikanPosterFallback(img, malId, ctx);
                }
            }
        }
    }

    function createSeeAllHomeCard(href, label) {
        const card = document.createElement('a');
        card.className = 'jikan-card kodik-home-card kodik-home-see-all';
        card.href = href || '/catalog/anime.html';
        card.setAttribute('draggable', 'false');
        const accessible = label
            ? `Посмотреть все ${label}. В каталог. Все тайтлы раздела`
            : 'Посмотреть все. В каталог. Все тайтлы раздела';
        card.setAttribute('aria-label', accessible);
        card.innerHTML = `
        <div class="jikan-card-poster kodik-home-see-all__poster">
            <div class="kodik-home-see-all__inner">
                <span class="kodik-home-see-all__icon" aria-hidden="true">→</span>
                <span class="kodik-home-see-all__title">Посмотреть все</span>
                ${label ? `<span class="kodik-home-see-all__sub">${label}</span>` : ''}
            </div>
        </div>
        <div class="jikan-card-info">
            <div class="jikan-card-title">В каталог</div>
            <div class="jikan-card-meta"><span>Все тайтлы раздела</span></div>
        </div>`;
        // Явный переход: drag-scroll ленты иначе глотает click по <a>
        card.addEventListener(
            'click',
            (e) => {
                e.preventDefault();
                e.stopPropagation();
                const target = card.getAttribute('href') || '/catalog/anime.html';
                global.location.href = target;
            },
            true
        );
        return card;
    }

    function renderSectionGrid(gridId, items, opts) {
        const container = document.getElementById(gridId);
        if (!container) return;

        if (container._homeHorizontalTeardown) {
            container._homeHorizontalTeardown();
        }

        container.innerHTML = '';
        if (!items.length && !(opts && opts.seeAllHref)) {
            container.innerHTML = '<div class="home-loading-placeholder">Пока нет тайтлов в этой категории</div>';
            return;
        }

        const frag = document.createDocumentFragment();
        const EAGER_POSTERS = 10;
        (items || []).forEach((anime, idx) => {
            frag.appendChild(createKodikHomeCard(anime, { deferPoster: idx >= EAGER_POSTERS }));
        });
        if (opts && opts.seeAllHref) {
            frag.appendChild(createSeeAllHomeCard(opts.seeAllHref, opts.seeAllLabel || ''));
        }
        container.appendChild(frag);

        global.requestAnimationFrame(() => {
            if (typeof global.enhanceHomeHorizontalScroll === 'function') {
                global.enhanceHomeHorizontalScroll(container);
            }
            // Сразу первые постеры + IO на остаток ленты
            bindLazyHomePosterHydration(container, items);
        });

        // Таймеры / точечный Shiki — idle, только для начала ленты
        const hydrateLater = () => {
            applyShikimoriToKodikHomeStrip(container, items, { limit: 8 });
            if (typeof global.reminkoStartLiveCountdown === 'function') {
                container.querySelectorAll('.jikan-card-countdown[data-countdown-iso]').forEach((el) => {
                    const iso = el.getAttribute('data-countdown-iso');
                    if (!iso) return;
                    global.reminkoStartLiveCountdown(el, iso, {
                        compact: true,
                        unknownText: '',
                        expiredText: 'скоро'
                    });
                });
            }
            void hydrateHomeCardCountdowns(container, items);
        };
        if (typeof global.requestIdleCallback === 'function') {
            global.requestIdleCallback(hydrateLater, { timeout: 2200 });
        } else {
            setTimeout(hydrateLater, 500);
        }
    }

    function getSectionMedia(section) {
        return section && section.dataset.activeMedia === 'film' ? 'film' : 'serial';
    }

    function setSectionMediaUi(section, media) {
        if (!section) return;
        section.dataset.activeMedia = media;
        section.querySelectorAll('.home-type-toggle-btn').forEach((b) => {
            const btnMedia = b.dataset.media === 'film' ? 'film' : 'serial';
            const active = btnMedia === media;
            b.classList.toggle('is-active', active);
            b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
    }

    function renderSection(cfg, media) {
        const section = document.getElementById(cfg.sectionEl);
        if (!section) return;
        const m = normalizeMediaType(media);
        section.hidden = false;
        section.removeAttribute('aria-hidden');
        setSectionMediaUi(section, m);
        const seeAllHref = typeof cfg.seeAllHref === 'function' ? cfg.seeAllHref(m) : cfg.seeAllHref;
        renderSectionGrid(cfg.gridId, cfg.pick(_catalog, m), {
            seeAllHref: seeAllHref || '',
            seeAllLabel: cfg.seeAllLabel || '',
        });
    }

    async function renderAnnouncedSection(media) {
        const m = normalizeMediaType(media);
        const section = document.getElementById('kodikHomeAnnounced');
        if (section) {
            section.hidden = false;
            section.removeAttribute('aria-hidden');
            setSectionMediaUi(section, m);
        }

        const seeAllOpts = {
            seeAllHref: CATALOG_ANNOUNCED_HREF,
            seeAllLabel: 'Анонсы',
        };
        const kodikList = pickAnnounced(_catalog, m);
        renderSectionGrid('kodikAnnouncedGrid', kodikList, seeAllOpts);

        // Shikimori extras — только в фоне с таймаутом (не блокирует airing/popular)
        void withTimeout(fetchExtraAnnouncedCards(m), 2500, 'extra-announced')
            .then((extra) => {
                if (!Array.isArray(extra) || !extra.length) return;
                const merged = mergeAnnouncedLists(kodikList, extra);
                if (merged.length > kodikList.length || (kodikList.length === 0 && merged.length)) {
                    renderSectionGrid('kodikAnnouncedGrid', merged, seeAllOpts);
                }
            })
            .catch((e) => console.warn('[kodik-home] merge announced:', e));
    }

    function reminkoYieldFrame() {
        return new Promise((resolve) => {
            if (typeof global.requestAnimationFrame === 'function') {
                global.requestAnimationFrame(() => resolve());
            } else {
                setTimeout(resolve, 0);
            }
        });
    }

    function signalHomeReady() {
        try {
            global.__reminkoHomeReady = true;
            global.dispatchEvent(new CustomEvent('reminko:home-ready'));
        } catch (_) {
            global.__reminkoHomeReady = true;
        }
    }

    async function renderAllSections(defaultMedia) {
        const media = normalizeMediaType(defaultMedia);
        const scrollY = global.scrollY || global.pageYOffset || 0;
        for (const cfg of KODIK_SECTIONS) {
            renderSection(cfg, media);
            await reminkoYieldFrame();
        }
        await renderAnnouncedSection(media);
        // Не даём браузеру «утащить» скролл при росте высоты
        try {
            if (Math.abs((global.scrollY || 0) - scrollY) > 2) {
                global.scrollTo(0, scrollY);
            }
        } catch (_) {
            /* ignore */
        }
    }

    function refreshKodikHomeSections(skipAnnounced) {
        if (!document.querySelector('.home-page')) return;
        if (!_catalog.length) return;
        for (const cfg of KODIK_SECTIONS) {
            const section = document.getElementById(cfg.sectionEl);
            if (!section) continue;
            renderSection(cfg, getSectionMedia(section));
        }
        if (!skipAnnounced) {
            const annSection = document.getElementById('kodikHomeAnnounced');
            void renderAnnouncedSection(annSection ? getSectionMedia(annSection) : 'serial');
        }
    }

    /** Делегирование: apply-navigation копирует main через innerHTML — прямые listeners слетают. */
    function bindKodikHomeToggleDelegation() {
        if (global.__reminkoKodikHomeToggleDelegation) return;
        global.__reminkoKodikHomeToggleDelegation = true;

        document.addEventListener('click', (e) => {
            const btn = e.target && e.target.closest && e.target.closest('.home-type-toggle-btn');
            if (!btn) return;
            const section = btn.closest('.home-section--kodik');
            if (!section) return;

            e.preventDefault();
            const media = btn.dataset.media === 'film' ? 'film' : 'serial';

            if (section.id === 'kodikHomeAnnounced') {
                void renderAnnouncedSection(media);
                return;
            }

            const cfg = KODIK_SECTIONS.find((s) => s.sectionEl === section.id);
            if (!cfg || !_catalog.length) return;
            renderSection(cfg, media);
        });
    }

    async function initKodikHomeSections() {
        if (!document.querySelector('.home-page')) {
            signalHomeReady();
            return;
        }
        if (_initPromise) return _initPromise;

        _initPromise = (async () => {
            bindKodikHomeToggleDelegation();

            // Сразу показать секции с плейсхолдерами — лоадер можно снять, не дожидаясь каталога
            ['kodikHomeAnnounced', 'kodikHomeAiring', 'kodikHomePopular'].forEach((id) => {
                const el = document.getElementById(id);
                if (!el) return;
                el.hidden = false;
                el.removeAttribute('aria-hidden');
            });
            const statsEarly = document.getElementById('heroStats');
            if (statsEarly) statsEarly.hidden = false;
            signalHomeReady();

            try {
                // 1) Лёгкие JSON → ленты + счётчик. Календарь Shikimori НЕ блокирует рендер
                // (429 retries иначе держат «Загрузка каталога…» десятки секунд).
                await Promise.all([
                    withTimeout(loadKodikAnnouncedItems(), 3000, 'announced'),
                    loadHomeStrips(),
                    ensureHeroCountFromMeta(),
                ]);
                bumpHeroStats();
                await reminkoYieldFrame();

                // Fallback: strips нет — только firstpage (+ meta.count), НЕ полный lite/18MB
                if (!_homeStrips) {
                    if (typeof global.KodikCatalogStore?.loadFirstPage === 'function') {
                        try {
                            await withTimeout(global.KodikCatalogStore.loadFirstPage(), 4000, 'firstpage');
                        } catch (_) {
                            /* ignore */
                        }
                    }
                    const raw =
                        typeof global.KodikCatalogStore?.getAll === 'function'
                            ? global.KodikCatalogStore.getAll()
                            : typeof global.getAllAnime === 'function'
                              ? global.getAllAnime().filter((a) => a.isKodikCatalog)
                              : [];
                    _catalog = filterAdult(raw);
                }

                // Сначала ленты из strips (airing/popular) — не ждать Shikimori-анонсов
                for (const cfg of KODIK_SECTIONS) {
                    try {
                        renderSection(cfg, 'serial');
                    } catch (e) {
                        console.warn('[kodik-home] section render:', cfg && cfg.id, e);
                        const grid = document.getElementById(cfg.gridId);
                        if (grid) {
                            grid.innerHTML =
                                '<div class="home-loading-placeholder">Не удалось загрузить ленту</div>';
                        }
                    }
                    await reminkoYieldFrame();
                }
                try {
                    await renderAnnouncedSection('serial');
                } catch (e) {
                    console.warn('[kodik-home] announced render:', e);
                }
                _inited = true;

                const stats = document.getElementById('heroStats');
                if (stats) stats.hidden = false;
                bumpHeroStats();

                // Таймеры серий — в фоне; при успехе мягко обновим онгоинги
                void withTimeout(loadCalendarMalIds(), 4000, 'calendar-bg').then(() => {
                    try {
                        const airing = KODIK_SECTIONS.find((c) => c && c.id === 'airing');
                        if (airing) renderSection(airing, 'serial');
                    } catch (_) {
                        /* ignore */
                    }
                    bumpHeroStats();
                });
                // Полный каталог на главной НЕ грузим автоматически.
            } finally {
                signalHomeReady();
                bumpHeroStats();
            }
        })();

        return _initPromise;
    }

    global.initKodikHomeSections = initKodikHomeSections;
    global.refreshKodikHomeSections = refreshKodikHomeSections;
    global.reminkoHomeStripsMeta = () => _homeStripsMeta;

    global.addEventListener('reminko-kodik-catalog-loaded', () => {
        if (!_inited) void initKodikHomeSections();
        // Уже отрисовали — не пересобираем ленты (выглядит как «вторая перезагрузка»)
    });

    global.addEventListener('reminko:navigation-applied', () => {
        if (!_inited) {
            void initKodikHomeSections();
        }
        // preservedMain / повторный apply — не трогаем DOM лент
    });

    // Страховка: если init так и не стартовал
    setTimeout(() => {
        if (!global.__reminkoHomeReady && document.querySelector('.home-page')) {
            signalHomeReady();
        }
    }, 4000);
})(typeof window !== 'undefined' ? window : globalThis);
