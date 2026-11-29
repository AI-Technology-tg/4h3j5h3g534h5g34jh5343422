// Общие функции для работы с аниме

/**
 * Кодирует сегменты пути (пробелы в «Creator ava.png», «1 b.jpg» и т.д.).
 */
function reminkoEncodeAssetPath(pathStr) {
    const raw = String(pathStr || '').replace(/\\/g, '/');
    return raw
        .split('/')
        .map((seg) => {
            if (!seg) return seg;
            try {
                return encodeURIComponent(decodeURIComponent(seg));
            } catch (_) {
                return encodeURIComponent(seg);
            }
        })
        .join('/');
}

/**
 * Путь к статике сайта (аватары Fons/...) с корня домена.
 * Убирает 404 вида /catalog/Fons/... при относительных путях на вложенных страницах.
 */
function reminkoResolveAssetUrl(url) {
    if (url == null || url === '') return reminkoEncodeAssetPath('/Fons/1 b.jpg');
    const s = String(url).trim();
    if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(s)) return s;
    if (/^https:\/\//i.test(s)) {
        try {
            const parsed = new URL(s);
            return parsed.protocol === 'https:' ? parsed.href : reminkoEncodeAssetPath('/Fons/1 b.jpg');
        } catch (_) {
            return reminkoEncodeAssetPath('/Fons/1 b.jpg');
        }
    }
    if (/^blob:/i.test(s)) {
        try {
            const parsed = new URL(s);
            if (parsed.origin === window.location.origin) return parsed.href;
        } catch (_) {
            return reminkoEncodeAssetPath('/Fons/1 b.jpg');
        }
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('//') || s.includes('\\')) {
        return reminkoEncodeAssetPath('/Fons/1 b.jpg');
    }
    const rel = s.startsWith('/') ? s.slice(1) : s.replace(/^\.\//, '').replace(/^\/+/, '');
    return '/' + reminkoEncodeAssetPath(rel);
}
window.reminkoResolveAssetUrl = reminkoResolveAssetUrl;

function reminkoSafeImageUrl(url, fallback) {
    const fallbackUrl =
        fallback == null || String(fallback).trim() === '' ? '' : reminkoResolveAssetUrl(fallback);
    if (url == null || String(url).trim() === '') return fallbackUrl;
    const resolved = reminkoResolveAssetUrl(url);
    const defaultAvatar = reminkoEncodeAssetPath('/Fons/1 b.jpg');
    const raw = String(url).trim().replace(/^\/+/, '');
    const isExplicitDefault = raw === 'Fons/1 b.jpg' || raw === 'Fons/1%20b.jpg';
    if (resolved === defaultAvatar && !isExplicitDefault) return fallbackUrl;
    return resolved;
}
window.reminkoSafeImageUrl = reminkoSafeImageUrl;

function reminkoEscapeHtml(value) {
    return String(value == null ? '' : value).replace(
        /[&<>"']/g,
        (character) =>
            ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            })[character]
    );
}
window.reminkoEscapeHtml = reminkoEscapeHtml;

function reminkoSafeCssUrl(url, fallback) {
    return reminkoSafeImageUrl(url, fallback).replace(
        /['"\\\n\r\f()]/g,
        (character) =>
            ({
                "'": '%27',
                '"': '%22',
                '\\': '%5C',
                '\n': '%0A',
                '\r': '%0D',
                '\f': '%0C',
                '(': '%28',
                ')': '%29'
            })[character] || encodeURIComponent(character)
    );
}
window.reminkoSafeCssUrl = reminkoSafeCssUrl;

/** Узкий экран или мобильная вёрстка (≤900px). */
function reminkoIsMobileLayout() {
    try {
        if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) return true;
    } catch (_) {
        /* ignore */
    }
    return !!(
        document.documentElement &&
        document.documentElement.classList.contains('reminko-mobile-preview')
    );
}
window.reminkoIsMobileLayout = reminkoIsMobileLayout;

/**
 * Реальная высота visual viewport: обновляется при browser bars и экранной
 * клавиатуре. CSS использует --reminko-vvh вместо статичного 100vh.
 */
(function reminkoInitVisualViewportVars() {
    if (typeof window === 'undefined' || !document.documentElement) return;
    let frame = 0;
    const sync = () => {
        if (frame) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
            frame = 0;
            const viewport = window.visualViewport;
            const height = Math.max(1, Math.round(viewport?.height || window.innerHeight || 1));
            const offsetTop = Math.max(0, Math.round(viewport?.offsetTop || 0));
            const keyboardOpen =
                reminkoIsMobileLayout() &&
                !!viewport &&
                height < Math.max(320, Math.round(window.innerHeight * 0.78));
            document.documentElement.style.setProperty('--reminko-vvh', `${height}px`);
            document.documentElement.style.setProperty(
                '--reminko-vv-offset-top',
                `${offsetTop}px`
            );
            document.body?.classList.toggle('reminko-keyboard-open', keyboardOpen);
        });
    };

    sync();
    window.addEventListener('resize', sync, { passive: true });
    window.addEventListener('orientationchange', sync, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', sync, { passive: true });
        window.visualViewport.addEventListener('scroll', sync, { passive: true });
    }
})();

/** Capability-policy для тяжёлого декоративного UI. */
function reminkoShouldReduceHeavyDecor() {
    const connection =
        navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const veryLowMemory =
        Number.isFinite(Number(navigator.deviceMemory)) && Number(navigator.deviceMemory) <= 2;
    const veryLowCpu =
        Number.isFinite(Number(navigator.hardwareConcurrency)) &&
        Number(navigator.hardwareConcurrency) <= 2;
    return !!(connection?.saveData || reducedMotion || veryLowMemory || veryLowCpu);
}
window.reminkoShouldReduceHeavyDecor = reminkoShouldReduceHeavyDecor;

/** Jikan API: повтор при 429 и временных 502/503/504 (общий для всего сайта). */
const REMINKO_JIKAN_RETRY_STATUSES = new Set([429, 502, 503, 504]);
const REMINKO_JIKAN_MAX_ATTEMPTS = 3;
const REMINKO_JIKAN_CIRCUIT_MS = 2 * 60 * 1000;
const REMINKO_JIKAN_JSON_CACHE_MS = 45 * 60 * 1000;
const REMINKO_JIKAN_FETCH_TIMEOUT_MS = 12000;

const _reminkoJikanInflight = new Map();
const _reminkoJikanJsonCache = new Map();
let _reminkoJikanCircuitUntil = 0;

/** Kodik id (20M+mal) или Jikan-virtual (10M+mal) → MAL id */
function reminkoNormalizeMalId(raw) {
    let n = parseInt(raw, 10);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    if (n >= 20000000) return n - 20000000;
    if (n >= 10000000 && n < 20000000) return n - 10000000;
    return n;
}
window.reminkoNormalizeMalId = reminkoNormalizeMalId;

function reminkoJikanIsCircuitOpen() {
    return Date.now() < _reminkoJikanCircuitUntil;
}
window.reminkoJikanIsCircuitOpen = reminkoJikanIsCircuitOpen;

function reminkoJikanTripCircuit() {
    _reminkoJikanCircuitUntil = Date.now() + REMINKO_JIKAN_CIRCUIT_MS;
}
window.reminkoJikanTripCircuit = reminkoJikanTripCircuit;

function reminkoJikanCacheGet(url, allowStale) {
    const e = _reminkoJikanJsonCache.get(url);
    if (!e) return null;
    if (!allowStale && Date.now() - e.ts > REMINKO_JIKAN_JSON_CACHE_MS) {
        _reminkoJikanJsonCache.delete(url);
        return null;
    }
    return e.data;
}

function reminkoJikanCacheSet(url, data) {
    if (data == null) return;
    _reminkoJikanJsonCache.set(url, { data, ts: Date.now() });
}

function reminkoSleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

/** fetch с таймаутом — не даёт странице зависнуть на «висящем» HTTP. */
async function reminkoFetchWithTimeout(url, opts, timeoutMs) {
    const ms = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : REMINKO_JIKAN_FETCH_TIMEOUT_MS;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
        return await fetch(url, { ...(opts || {}), signal: ctrl.signal, credentials: 'omit' });
    } finally {
        clearTimeout(timer);
    }
}
window.reminkoFetchWithTimeout = reminkoFetchWithTimeout;
window.reminkoSleep = reminkoSleep;

function reminkoJikanRetryDelayMs(status, attempt, retryAfterHeader) {
    const ra = parseInt(retryAfterHeader || '', 10);
    if (Number.isFinite(ra) && ra > 0) return ra * 1000;
    if (status === 429) return 4000 + attempt * 2500;
    return 2800 + attempt * 3200;
}

function reminkoJikanFetchError(status) {
    const err = new Error(
        status === 429
            ? 'Jikan rate limit'
            : status === 503
              ? 'Jikan temporarily unavailable'
              : `Jikan ${status}`
    );
    err.status = status;
    return err;
}

async function reminkoJikanFetchCore(url, attempt = 0) {
    let res;
    try {
        res = await reminkoFetchWithTimeout(url, {}, REMINKO_JIKAN_FETCH_TIMEOUT_MS);
    } catch (netErr) {
        if (attempt < REMINKO_JIKAN_MAX_ATTEMPTS - 1) {
            await reminkoSleep(reminkoJikanRetryDelayMs(503, attempt, ''));
            return reminkoJikanFetchCore(url, attempt + 1);
        }
        reminkoJikanTripCircuit();
        const stale = reminkoJikanCacheGet(url, true);
        if (stale) return stale;
        throw netErr;
    }

    if (!res.ok) {
        // 504/502 — Jikan лежит: сразу circuit, без тройных ретраев (засоряют консоль и тормозят UI)
        if (res.status === 504 || res.status === 502) {
            reminkoJikanTripCircuit();
            const stale504 = reminkoJikanCacheGet(url, true);
            if (stale504) return stale504;
            throw reminkoJikanFetchError(res.status);
        }
        if (REMINKO_JIKAN_RETRY_STATUSES.has(res.status)) {
            reminkoJikanTripCircuit();
            const stale = reminkoJikanCacheGet(url, true);
            if (stale) return stale;
            if (attempt < REMINKO_JIKAN_MAX_ATTEMPTS - 1) {
                await reminkoSleep(reminkoJikanRetryDelayMs(res.status, attempt, res.headers.get('Retry-After')));
                return reminkoJikanFetchCore(url, attempt + 1);
            }
        }
        throw reminkoJikanFetchError(res.status);
    }

    const data = await res.json();
    reminkoJikanCacheSet(url, data);
    return data;
}

async function reminkoJikanFetch(url) {
    const fresh = reminkoJikanCacheGet(url, false);
    if (fresh) return fresh;

    if (reminkoJikanIsCircuitOpen()) {
        const stale = reminkoJikanCacheGet(url, true);
        if (stale) return stale;
        throw reminkoJikanFetchError(503);
    }

    if (_reminkoJikanInflight.has(url)) {
        return _reminkoJikanInflight.get(url);
    }

    const promise = reminkoJikanFetchCore(url).finally(() => {
        _reminkoJikanInflight.delete(url);
    });
    _reminkoJikanInflight.set(url, promise);
    return promise;
}
window.reminkoJikanFetch = reminkoJikanFetch;

function reminkoLockDragScrollLinks(root, linkSel) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll(linkSel).forEach((el) => {
        el.setAttribute('draggable', 'false');
    });
}

/** Горизонтальная лента: перетаскивание мышью / пальцем (как на главной, без автопрокрутки). */
function reminkoEnhanceHorizontalDragScroll(container, opts) {
    if (!container || container._reminkoDragScrollBound) return;
    container._reminkoDragScrollBound = true;

    const dragPx = (opts && opts.dragPx) || 22;
    const tapMaxMs = (opts && opts.tapMaxMs) || 380;
    const linkSel = (opts && opts.linkSelector) || 'a';
    const goBtnSel = (opts && opts.goBtnSelector) || '';

    reminkoLockDragScrollLinks(container, linkSel);

    let drag = false;
    let dragged = false;
    let captureApplied = false;
    let startX = 0;
    let startY = 0;
    let startScroll = 0;
    let activePointer = null;
    let pointerDownAt = 0;
    let maxAbsDx = 0;

    function onPointerDown(e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (goBtnSel && e.target.closest(goBtnSel)) return;
        delete container.dataset.suppressDragClick;
        drag = true;
        dragged = false;
        captureApplied = false;
        pointerDownAt = Date.now();
        maxAbsDx = 0;
        startX = e.clientX;
        startY = e.clientY;
        startScroll = container.scrollLeft;
        activePointer = e.pointerId;
    }

    function onPointerMove(e) {
        if (!drag || e.pointerId !== activePointer) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (
            typeof reminkoIsMobileLayout === 'function' &&
            reminkoIsMobileLayout() &&
            Math.abs(dy) > Math.abs(dx) + 6
        ) {
            drag = false;
            captureApplied = false;
            activePointer = null;
            container.classList.remove('is-dragging');
            return;
        }
        maxAbsDx = Math.max(maxAbsDx, Math.abs(dx));
        if (!captureApplied && Math.abs(dx) > dragPx) {
            captureApplied = true;
            dragged = true;
            container.classList.add('is-dragging');
            try {
                container.setPointerCapture(e.pointerId);
            } catch (_) {
                /* ignore */
            }
        }
        if (Math.abs(dx) > dragPx) {
            dragged = true;
            container.classList.add('is-dragging');
            e.preventDefault();
            container.scrollLeft = startScroll - dx;
        }
    }

    function onPointerEnd(e) {
        if (!drag || e.pointerId !== activePointer) return;
        drag = false;
        container.classList.remove('is-dragging');
        if (captureApplied) {
            try {
                container.releasePointerCapture(e.pointerId);
            } catch (_) {
                /* ignore */
            }
        }
        captureApplied = false;
        activePointer = null;
        const tapLike = Date.now() - pointerDownAt < tapMaxMs && maxAbsDx <= dragPx;
        if (tapLike) dragged = false;
        if (dragged) container.dataset.suppressDragClick = '1';
    }

    function onDragStart(e) {
        e.preventDefault();
    }

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove, { passive: false });
    container.addEventListener('pointerup', onPointerEnd);
    container.addEventListener('pointercancel', onPointerEnd);
    container.addEventListener('dragstart', onDragStart, true);

    container.addEventListener(
        'click',
        (e) => {
            if (container.dataset.suppressDragClick !== '1') return;
            if (goBtnSel && e.target.closest(goBtnSel)) {
                delete container.dataset.suppressDragClick;
                return;
            }
            if (e.target.closest(linkSel)) {
                e.preventDefault();
                e.stopPropagation();
            }
            delete container.dataset.suppressDragClick;
        },
        true
    );

    if (typeof MutationObserver !== 'undefined') {
        const obs = new MutationObserver(() => reminkoLockDragScrollLinks(container, linkSel));
        obs.observe(container, { childList: true, subtree: true });
        container._reminkoDragScrollObserver = obs;
    }
}
window.reminkoEnhanceHorizontalDragScroll = reminkoEnhanceHorizontalDragScroll;
window.reminkoLockDragScrollLinks = reminkoLockDragScrollLinks;

function reminkoIsProfileSelectColumnError(error) {
    if (!error) return false;
    const msg = String(error.message || error.details || error.hint || '').toLowerCase();
    const code = String(error.code || '');
    return (
        code === '42703' ||
        code === 'PGRST204' ||
        msg.includes('column') ||
        msg.includes('does not exist') ||
        msg.includes('is_banned') ||
        msg.includes('ban_reason') ||
        msg.includes('is_site_creator') ||
        msg.includes('schema cache')
    );
}

/** Профиль текущего пользователя — цепочка select при отсутствии колонок (is_banned, ban_reason). */
async function reminkoFetchOwnProfile(supabaseClient, userId) {
    if (!supabaseClient || !userId) return { profile: null, error: { message: 'no client' } };
    const chains = [
        'username, avatar, gender, profile_setup_done, is_banned, ban_reason, is_site_creator',
        'username, avatar, gender, profile_setup_done, is_banned, is_site_creator',
        'username, avatar, gender, profile_setup_done, is_site_creator',
        'username, avatar, gender, profile_setup_done',
        'username, avatar, gender, is_banned, ban_reason, is_site_creator',
        'username, avatar, gender, is_banned, is_site_creator',
        'username, avatar, gender, is_site_creator',
        'username, avatar, gender'
    ];
    let lastErr = null;
    for (const sel of chains) {
        const { data, error } = await supabaseClient.from('profiles').select(sel).eq('id', userId).maybeSingle();
        if (!error) return { profile: data, error: null };
        lastErr = error;
        if (!reminkoIsProfileSelectColumnError(error)) break;
    }
    return { profile: null, error: lastErr };
}
window.reminkoFetchOwnProfile = reminkoFetchOwnProfile;

/** Создатель сайта (синхронно из кэша сессии). */
function reminkoIsSiteCreatorView() {
    try {
        const raw = sessionStorage.getItem('currentUser');
        if (raw) {
            const u = JSON.parse(raw);
            if (reminkoIsSiteCreatorProfile(u)) return true;
        }
    } catch (_) {
        /* ignore */
    }
    return false;
}
window.reminkoIsSiteCreatorView = reminkoIsSiteCreatorView;

/** Обёртка dev-текста: видна только создателю, с пометкой «скрыто от пользователей». */
function reminkoWrapDevOnlyHtml(html, badgeLabel) {
    const label = badgeLabel || 'Скрыто от пользователей';
    return (
        `<div class="reminko-dev-only" data-hidden-from-users="1">` +
        `<span class="reminko-dev-only__badge" title="Обычные пользователи этого не видят">${label}</span>` +
        `<div class="reminko-dev-only__body">${html}</div></div>`
    );
}
window.reminkoWrapDevOnlyHtml = reminkoWrapDevOnlyHtml;

function reminkoDevOnlySetElement(el, html, badgeLabel) {
    if (!el) return;
    const isCreator = reminkoIsSiteCreatorView();
    if (!isCreator) {
        el.hidden = true;
        el.textContent = '';
        el.innerHTML = '';
        return;
    }
    el.hidden = false;
    el.classList.add('reminko-dev-only-host');
    el.innerHTML = reminkoWrapDevOnlyHtml(html, badgeLabel);
}
window.reminkoDevOnlySetElement = reminkoDevOnlySetElement;

/** Безопасные публичные поля профилей по списку id. */
async function reminkoFetchProfilesIn(supabaseClient, userIds) {
    if (!supabaseClient || !userIds || !userIds.length) return [];
    const ids = [...new Set(userIds.filter(Boolean))];
    const chains = [
        'id, username, avatar, last_online, current_activity, is_site_creator',
        'id, username, avatar, last_online, current_activity',
        'id, username, avatar, last_online',
        'id, username, avatar'
    ];
    for (const source of ['profile_directory', 'profiles']) {
        for (const sel of chains) {
            const { data, error } = await supabaseClient.from(source).select(sel).in('id', ids);
            if (!error) return data || [];
            if (!reminkoIsProfileSelectColumnError(error)) break;
        }
    }
    return [];
}
window.reminkoFetchProfilesIn = reminkoFetchProfilesIn;

async function reminkoFetchPublicProfile(supabaseClient, userId, columns) {
    if (!supabaseClient || !userId) return { profile: null, error: { message: 'no client' } };
    const safeColumns =
        columns || 'id, username, avatar, gender, last_online, current_activity, is_site_creator';
    let lastError = null;
    for (const source of ['profile_directory', 'profiles']) {
        const { data, error } = await supabaseClient
            .from(source)
            .select(safeColumns)
            .eq('id', userId)
            .maybeSingle();
        if (!error) return { profile: data, error: null };
        lastError = error;
        if (!reminkoIsProfileSelectColumnError(error)) break;
    }
    return { profile: null, error: lastError };
}
window.reminkoFetchPublicProfile = reminkoFetchPublicProfile;

/** UUID создателя: только config или закреплённый канонический UUID. */
async function reminkoResolveSiteCreatorUserId() {
    const cfg =
        typeof window !== 'undefined' &&
        window.APP_CONFIG &&
        typeof window.APP_CONFIG.siteCreatorUserId === 'string' &&
        window.APP_CONFIG.siteCreatorUserId.trim();
    if (cfg && /^[0-9a-f-]{36}$/i.test(cfg)) return cfg.trim();
    return REMINKO_SITE_CREATOR_USER_ID || 'df1fe2c6-e1ad-4d7b-9676-0dc508ac04fb';
}
window.reminkoResolveSiteCreatorUserId = reminkoResolveSiteCreatorUserId;

/** Async-проверка UUID создателя (для ЛС, профиля, друзей). */
async function userIdIsSiteCreator(userId) {
    if (!userId) return false;
    if (typeof reminkoUserIdIsSiteCreatorSync === 'function' && reminkoUserIdIsSiteCreatorSync(userId)) {
        return true;
    }
    if (typeof reminkoIsSiteCreatorProfile === 'function' && reminkoIsSiteCreatorProfile({ id: userId })) {
        return true;
    }
    if (typeof reminkoResolveSiteCreatorUserId === 'function' && typeof supabaseClient !== 'undefined') {
        try {
            const cid = await reminkoResolveSiteCreatorUserId(supabaseClient);
            if (cid && String(cid).toLowerCase() === String(userId).trim().toLowerCase()) {
                if (typeof window !== 'undefined') window.__reminkoSiteCreatorUserId = cid;
                return true;
            }
        } catch (_) {
            /* ignore */
        }
    }
    return false;
}
window.userIdIsSiteCreator = userIdIsSiteCreator;

// Генерация градиента для постера
function generateGradient(id) {
    const hue1 = (id * 137.508) % 360; // Золотой угол для распределения цветов
    const hue2 = (hue1 + 60) % 360;
    return `linear-gradient(135deg, 
        hsl(${hue1}, 70%, 50%), 
        hsl(${hue2}, 70%, 60%))`;
}

// Создание карточки аниме
function createAnimeCard(anime, clickHandler) {
    const card = document.createElement('div');
    card.className = 'anime-card';
    card.dataset.id = anime.id;
    if (anime.mal_id != null && anime.mal_id !== '') {
        card.dataset.malId = String(anime.mal_id);
    }
    
    // Получаем статистику если функция доступна (виртуальные тайтлы с главной — без локальной статистики)
    let stats = anime;
    if (!anime.isJikanVirtual && typeof getAnimeStats === 'function') {
        const animeStats = getAnimeStats(anime.id);
        if (animeStats) {
            stats = { ...anime, ...animeStats };
        } else if (typeof initAnimeStats === 'function') {
            stats = initAnimeStats(anime);
        }
    }
    
    const gradient = generateGradient(anime.id);
    const posterUrl = stats.posterUrl || anime.posterUrl || null;
    const posterSafe = posterUrl ? reminkoSafeCssUrl(posterUrl) : '';
    const effectiveStatus =
        typeof reminkoEffectiveAnimeStatus === 'function'
            ? reminkoEffectiveAnimeStatus(anime)
            : stats.status || anime.status || '';
    const genreList = Array.isArray(stats.genres)
        ? stats.genres.map((g) => String(g || '').trim()).filter(Boolean)
        : [];
    const genresText = genreList.slice(0, 3).join(', ');

    // Постер: только url() — иначе градиент сверху перекрывал картинку
    const posterStyle = posterSafe
        ? `background-image:url('${posterSafe}');background-size:cover;background-position:center;`
        : `background:${gradient};`;
    
    const seoHref = anime.isAnime4k
        ? reminkoContentViewUrl('anime4k', anime.id, anime)
        : (typeof getAnimeCleanUrl === 'function' ? getAnimeCleanUrl(anime) : reminkoContentViewUrl('anime', anime.id, anime));

    const needsCountdown =
        typeof reminkoAnimeNeedsEpisodeCountdown === 'function'
            ? reminkoAnimeNeedsEpisodeCountdown(anime)
            : effectiveStatus === 'Онгоинг' && anime.type !== 'Фильм';

    card.innerHTML = `
        <a class="anime-card-seo-link" href="${reminkoEscapeHtml(seoHref)}" tabindex="-1" aria-hidden="true">${reminkoEscapeHtml(stats.title)}</a>
        <div class="anime-poster" style="${reminkoEscapeHtml(posterStyle)}">
            <div class="anime-poster-hover" aria-hidden="true">
                <button type="button" class="anime-poster-go-btn">Перейти</button>
            </div>
            <div class="anime-year">${reminkoEscapeHtml(stats.year)}</div>
            ${effectiveStatus ? `<div class="anime-status">${reminkoEscapeHtml(effectiveStatus)}</div>` : ''}
            ${needsCountdown ? '<div class="anime-poster-countdown" data-countdown-slot aria-live="polite" hidden></div>' : ''}
        </div>
        <div class="anime-info">
            <h3 class="anime-title">${reminkoEscapeHtml(stats.title)}</h3>
            <div class="anime-meta">
                <div class="anime-rating">
                    ⭐ ${reminkoEscapeHtml(stats.rating || anime.rating || 0)}
                    ${stats.ratingCount ? `<span class="rating-count">(${formatNumber(stats.ratingCount)})</span>` : ''}
                </div>
                ${stats.episodes ? `<div class="anime-episodes">${reminkoEscapeHtml(stats.episodes)}</div>` : ''}
                ${stats.duration ? `<div class="anime-episodes">${reminkoEscapeHtml(stats.duration)}</div>` : ''}
            </div>
            <div class="anime-stats">
                ${stats.views ? `<span class="stat-item">👁 ${formatNumber(stats.views)}</span>` : ''}
                ${stats.favoritesCount ? `<span class="stat-item">❤️ ${formatNumber(stats.favoritesCount)}</span>` : ''}
            </div>
            ${genresText ? `<div class="anime-genres" data-genres-slot>${reminkoEscapeHtml(genresText)}</div>` : `<div class="anime-genres" data-genres-slot hidden></div>`}
        </div>
    `;

    const navigateAnimeCard = () => {
        if (clickHandler) {
            clickHandler(anime);
            return;
        }
        if (anime.isJikanVirtual && anime._jikanRaw) {
            try {
                sessionStorage.setItem('jikanAnimeData', JSON.stringify(anime._jikanRaw));
            } catch (_) {
                /* ignore */
            }
        }
        if (anime.isAnime4k && typeof openAnime4kPage === 'function') {
            openAnime4kPage(anime.id);
            return;
        }
        if (anime.isKodikCalendarAnnounced && anime.mal_id != null) {
            const mal = parseInt(anime.mal_id, 10);
            if (Number.isFinite(mal) && mal > 0) {
                try {
                    sessionStorage.setItem('previousUrl', window.location.href);
                } catch (_) {
                    /* ignore */
                }
                const path =
                    window.location.pathname.includes('/catalog/') ||
                    window.location.pathname.includes('/anime/') ||
                    window.location.pathname.includes('/manga/')
                        ? '../anime/view.html'
                        : 'anime/view.html';
                window.location.href = `${path}?mal_id=${encodeURIComponent(String(mal))}`;
                return;
            }
        }
        if (typeof navigateToAnime === 'function') {
            navigateToAnime(anime);
        } else if (typeof openAnimePage === 'function') {
            openAnimePage(anime.id);
        } else {
            sessionStorage.setItem('viewAnimeId', String(anime.id));
            sessionStorage.setItem('previousUrl', window.location.href);
            const path =
                window.location.pathname.includes('/catalog/') ||
                window.location.pathname.includes('/anime/') ||
                window.location.pathname.includes('/manga/')
                    ? '../anime/view.html'
                    : 'anime/view.html';
            window.location.href = `${path}?id=${encodeURIComponent(String(anime.id))}`;
        }
    };

    card.addEventListener('click', navigateAnimeCard);
    const goBtn = card.querySelector('.anime-poster-go-btn');
    if (goBtn) {
        goBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateAnimeCard();
        });
    }

    const malForPoster = anime.mal_id != null ? parseInt(anime.mal_id, 10) : NaN;
    const posterWeak =
        typeof isWeakPosterSource === 'function' ? isWeakPosterSource(posterUrl) : !posterUrl;
    // Виртуальные анонсы (Shikimori/Jikan) тоже тянем по mal_id — иначе в каталоге градиент + «Перейти»
    const canFetchPosterByMal =
        Number.isFinite(malForPoster) &&
        malForPoster > 0 &&
        typeof fetchPosterUrlForMal === 'function';

    // Сеть только для пустых/слабых постеров — иначе лавина API и лаги
    if ((!posterUrl || posterWeak) && canFetchPosterByMal) {
        card.dataset.posterDisplayTitle = stats.title;
        card.dataset.posterMalId = String(malForPoster);
        loadAnimePosterLazy(card, stats.titleAlt ? [stats.titleAlt, stats.title] : stats.title, gradient);
    } else if (!posterUrl && typeof getAnimePoster === 'function' && stats.title) {
        const searchTitles = stats.titleAlt ? [stats.titleAlt, stats.title] : stats.title;
        card.dataset.posterDisplayTitle = stats.title;
        loadAnimePosterLazy(card, searchTitles, gradient);
    }
    
    return card;
}

// Lazy loading для постеров аниме и других изображений
let posterObserver = null;
let imageObserver = null;

// Инициализация Intersection Observer для lazy loading постеров
function initPosterObserver() {
    if (posterObserver) return;
    
    // Создаем Observer только если он поддерживается
    if ('IntersectionObserver' in window) {
        posterObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    const card = entry.target.closest('.anime-card, .manga-card, .wt-anime-pick');
                    if (card && card.dataset.posterNeedsLoad) {
                        let title = card.dataset.posterTitle;
                        // Парсим JSON если это массив
                        try {
                            title = JSON.parse(title);
                        } catch (e) {
                            // Не массив, оставляем как строку
                        }
                        const gradient = card.dataset.posterGradient || '';
                        
                        // Загружаем постер
                        loadAnimePosterAsync(card, title, gradient);
                        
                        // Удаляем из наблюдения
                        posterObserver.unobserve(entry.target);
                        delete card.dataset.posterNeedsLoad;
                    }
                }
            });
        }, {
            rootMargin: '600px'
        });
    }
}

// Инициализация Intersection Observer для обычных изображений
function initImageObserver() {
    if (imageObserver) return;
    
    if ('IntersectionObserver' in window) {
        imageObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    const img = entry.target;
                    const src = img.dataset.src || img.dataset.lazySrc;
                    
                    if (src) {
                        // Создаем новый Image для предзагрузки
                        const imageLoader = new Image();
                        imageLoader.onload = () => {
                            img.src = src;
                            img.classList.add('lazy-loaded');
                            img.removeAttribute('data-src');
                            img.removeAttribute('data-lazy-src');
                        };
                        imageLoader.onerror = () => {
                            img.classList.add('lazy-error');
                        };
                        imageLoader.src = src;
                    }
                    
                    // Удаляем из наблюдения
                    imageObserver.unobserve(img);
                }
            });
        }, {
            rootMargin: '50px'
        });
    }
}

// Инициализация lazy loading для всех изображений на странице
function initLazyLoading() {
    initPosterObserver();
    initImageObserver();
    
    // Находим все изображения с data-src или data-lazy-src
    if (imageObserver) {
        document.querySelectorAll('img[data-src], img[data-lazy-src]').forEach(img => {
            imageObserver.observe(img);
        });
    }
    
    // Находим все изображения с loading="lazy" (нативная поддержка)
    document.querySelectorAll('img[loading="lazy"]').forEach(img => {
        // Браузер сам обработает, но можем добавить fallback
        if (!('loading' in HTMLImageElement.prototype)) {
            // Fallback для старых браузеров
            if (imageObserver) {
                imageObserver.observe(img);
            }
        }
    });
}

// Асинхронная загрузка постера для карточки с lazy loading
async function loadAnimePosterAsync(card, title, fallbackGradient) {
    if (!card) return;
    
    const posterElement = card.querySelector('.anime-poster');
    if (!posterElement) return;
    
    try {
        let posterUrl = null;
        const contentType = card.dataset.contentType || 'anime';
        const mal = parseInt(card.dataset.posterMalId || card.dataset.malId, 10);
        const currentBg = String(posterElement.style.backgroundImage || '');
        const currentMatch = currentBg.match(/url\(['"]?(.*?)['"]?\)/i);
        const currentUrl = currentMatch ? currentMatch[1] : '';

        // Приоритет: постер по MAL (сезон-точный), не поиск по названию
        if (
            contentType !== 'manga' &&
            Number.isFinite(mal) &&
            mal > 0 &&
            typeof fetchPosterUrlForMal === 'function'
        ) {
            const animeStub = {
                mal_id: mal,
                title: card.dataset.posterDisplayTitle || (Array.isArray(title) ? title[0] : title),
                titleAlt: Array.isArray(title) ? title[0] : title,
                id: card.dataset.id,
                posterUrl: currentUrl || undefined,
            };
            posterUrl = await fetchPosterUrlForMal(mal, animeStub);
        }

        if (!posterUrl && title) {
            const searchTitle = Array.isArray(title) ? title[0] : title;
            if (typeof getPosterFast === 'function') {
                posterUrl = await getPosterFast(searchTitle, contentType);
            } else if (typeof getAnimeDetails === 'function') {
                const searchTitles = Array.isArray(title) ? title : [title];
                for (const st of searchTitles) {
                    if (!st) continue;
                    try {
                        const details =
                            contentType === 'manga'
                                ? await getMangaDetails(st)
                                : await getAnimeDetails(st);
                        posterUrl = details?.poster || details?.cover || null;
                        if (posterUrl) break;
                    } catch (e) {
                        continue;
                    }
                }
            } else if (typeof getAnimePoster === 'function') {
                posterUrl = await getAnimePoster(title, {});
            }
        }

        const weak =
            typeof isWeakPosterSource === 'function'
                ? isWeakPosterSource(posterUrl)
                : !posterUrl;
        
        const safePosterUrl = reminkoSafeImageUrl(posterUrl, '');
        if (safePosterUrl && !safePosterUrl.startsWith('data:image/svg+xml') && !weak) {
            if (currentUrl && safePosterUrl === currentUrl) {
                posterElement.classList.add('poster-loaded');
                return;
            }
            const img = new Image();
            
            img.onload = () => {
                posterElement.style.backgroundImage = `url('${reminkoSafeCssUrl(safePosterUrl)}')`;
                posterElement.style.backgroundSize = 'cover';
                posterElement.style.backgroundPosition = 'center';
                posterElement.classList.add('poster-loaded');
            };
            
            img.onerror = () => {
                posterElement.classList.add('poster-error');
            };
            
            img.src = safePosterUrl;
        } else if (!posterElement.style.backgroundImage) {
            posterElement.classList.add('poster-placeholder');
        }
    } catch (error) {
        posterElement.classList.add('poster-error');
    }
}

// Загрузка постера с lazy loading (использует Intersection Observer)
function loadAnimePosterLazy(card, title, fallbackGradient) {
    const posterElement = card.querySelector('.anime-poster');
    if (!posterElement) return;
    
    // Инициализируем Observer если еще не создан
    initPosterObserver();
    
    // Сохраняем данные для загрузки
    card.dataset.posterNeedsLoad = 'true';
    card.dataset.posterTitle = Array.isArray(title) ? JSON.stringify(title) : title;
    card.dataset.posterGradient = fallbackGradient;
    if (!card.dataset.posterDisplayTitle) {
        card.dataset.posterDisplayTitle = Array.isArray(title) ? title[0] || title : title;
    }
    
    // Если Observer не поддерживается, загружаем сразу
    if (!posterObserver) {
        loadAnimePosterAsync(card, title, fallbackGradient);
        return;
    }
    
    // Начинаем наблюдение за элементом
    posterObserver.observe(posterElement);
}

/** URL страницы тайтла с ?id= для SEO и навигации */
function reminkoContentViewUrl(kind, contentId, anime) {
    const prefix = typeof reminkoGetHtmlBasePath === 'function' ? reminkoGetHtmlBasePath() : '';
    const id = contentId != null && String(contentId).trim() !== '' ? String(contentId) : '';
    
    // Если передан объект anime, используем чистый URL
    if (anime && anime.title && typeof getAnimeCleanUrl === 'function') {
        const cleanPath = getAnimeCleanUrl(anime);
        return `${prefix}${cleanPath.startsWith('/') ? cleanPath.slice(1) : cleanPath}`;
    }
    
    // Fallback: старый формат
    const page = 'anime/view.html';
    return id ? `${prefix}${page}?id=${encodeURIComponent(id)}` : `${prefix}${page}`;
}

// Открыть страницу аниме
function openAnimePage(animeId, anime) {
    sessionStorage.setItem('viewAnimeId', String(animeId));
    sessionStorage.setItem('previousUrl', window.location.href);
    sessionStorage.setItem('scrollPosition', window.scrollY.toString());
    
    // Если передан объект anime, используем чистый URL
    if (anime && typeof navigateToAnime === 'function') {
        navigateToAnime(anime);
    } else {
        window.location.href = reminkoContentViewUrl('anime', animeId, anime);
    }
}

// Получить параметры из URL
function getUrlParams() {
    const params = new URLSearchParams(window.location.search);
    return {
        search: params.get('search') || '',
        genre: params.getAll('genre') || [],
        type: params.get('type') || '',
        status: params.get('status') || '',
        yearFrom: params.get('yearFrom') || '',
        yearTo: params.get('yearTo') || '',
        ratingMin: params.get('ratingMin') || '',
        sort: params.get('sort') || 'rating-desc'
    };
}

// Установить параметры URL
function setUrlParams(params) {
    const url = new URL(window.location);
    Object.keys(params).forEach(key => {
        if (params[key]) {
            if (Array.isArray(params[key])) {
                url.searchParams.delete(key);
                params[key].forEach(value => url.searchParams.append(key, value));
            } else {
                url.searchParams.set(key, params[key]);
            }
        } else {
            url.searchParams.delete(key);
        }
    });
    window.history.pushState({}, '', url);
}

// Форматирование числа
function formatNumber(num) {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/**
 * Показать карточки порциями с анимацией появления (по 3 за раз).
 * @param {HTMLElement} container - контейнер (сетка)
 * @param {Array} items - массив элементов (аниме/манга)
 * @param {Function} createCardFn - функция (item) => HTMLElement
 * @param {Object} options - { batchSize: 3, batchDelayMs: 450, staggerMs: 80 }
 */
// Глобальный флаг для предотвращения параллельных вызовов appendCardsInBatches
let isAppendingCards = false;

function appendCardsInBatches(container, items, createCardFn, options) {
    if (!container || !items || items.length === 0) return;
    
    // Предотвращаем параллельные вызовы
    if (isAppendingCards) {
        console.warn('[Utils] appendCardsInBatches уже выполняется, пропускаем вызов');
        return;
    }
    
    isAppendingCards = true;
    const opts = Object.assign({ batchSize: 3, batchDelayMs: 450, staggerMs: 80 }, options || {});
    
    // Очищаем контейнер перед добавлением
    container.innerHTML = '';
    
    // Удаляем дубликаты по ID перед добавлением (дополнительная защита)
    const seenIds = new Set();
    const uniqueItems = [];
    for (const item of items) {
        const id = item.id ? parseInt(item.id) : null;
        if (id && !seenIds.has(id)) {
            seenIds.add(id);
            uniqueItems.push(item);
        } else if (!id) {
            // Если нет ID, добавляем все равно (может быть новый элемент)
            uniqueItems.push(item);
        }
    }
    
    // Дополнительная проверка: удаляем дубликаты по dataset.id в уже существующих карточках
    const existingIds = new Set();
    if (container.children.length > 0) {
        Array.from(container.children).forEach(child => {
            const existingId = child.dataset.id ? parseInt(child.dataset.id) : null;
            if (existingId) existingIds.add(existingId);
        });
    }
    
    // Фильтруем элементы, которые уже есть в DOM
    const finalItems = uniqueItems.filter(item => {
        const id = item.id ? parseInt(item.id) : null;
        return !id || !existingIds.has(id);
    });

    (function runBatch(index) {
        if (index >= finalItems.length) {
            isAppendingCards = false;
            return;
        }
        const batch = finalItems.slice(index, index + opts.batchSize);
        const cards = batch.map(item => createCardFn(item));
        
        // Проверяем дубликаты перед добавлением в DOM
        const batchIds = new Set();
        cards.forEach(card => {
            const cardId = card.dataset.id ? parseInt(card.dataset.id) : null;
            if (cardId && !batchIds.has(cardId)) {
                batchIds.add(cardId);
                card.classList.add('card-enter');
                container.appendChild(card);
            }
        });
        
        cards.forEach((card, j) => {
            setTimeout(() => card.classList.add('card-enter-visible'), j * opts.staggerMs);
        });
        const nextIndex = index + opts.batchSize;
        const delay = opts.batchDelayMs + batch.length * opts.staggerMs;
        setTimeout(() => runBatch(nextIndex), delay);
    })(0);
}

// Открыть страницу манги (глобальная функция для использования в профиле)
function openMangaPage(mangaId) {
    sessionStorage.setItem('viewMangaId', String(mangaId));
    sessionStorage.setItem('previousUrl', window.location.href);
    sessionStorage.setItem('scrollPosition', window.scrollY.toString());
    window.location.href = reminkoContentViewUrl('manga', mangaId);
}

/** Статичный запасной аватар Создателя, если в профиле нет своей картинки. */
const REMINKO_CREATOR_AVATAR_REL = 'Fons/Creator ava.png';

/** Канонический UUID создателя (Subarik) — запасной якорь без config.js. */
const REMINKO_SITE_CREATOR_USER_ID = 'df1fe2c6-e1ad-4d7b-9676-0dc508ac04fb';

/** Синхронно: UUID совпадает с создателем (канон / config / кэш страницы). */
function reminkoUserIdIsSiteCreatorSync(userId) {
    if (!userId) return false;
    const id = String(userId).trim().toLowerCase();
    if (id === REMINKO_SITE_CREATOR_USER_ID) return true;
    const cfg =
        typeof window !== 'undefined' &&
        window.APP_CONFIG &&
        typeof window.APP_CONFIG.siteCreatorUserId === 'string' &&
        window.APP_CONFIG.siteCreatorUserId.trim();
    if (cfg && cfg.trim().toLowerCase() === id) return true;
    const cached =
        typeof window !== 'undefined' && window.__reminkoSiteCreatorUserId
            ? String(window.__reminkoSiteCreatorUserId).trim().toLowerCase()
            : '';
    return !!(cached && cached === id);
}
window.reminkoUserIdIsSiteCreatorSync = reminkoUserIdIsSiteCreatorSync;
window.REMINKO_SITE_CREATOR_USER_ID = REMINKO_SITE_CREATOR_USER_ID;

/**
 * Создатель сайта определяется по закреплённому UUID (канон / config / кэш).
 * Флаги is_site_creator в UI — только подсказка, не источник прав.
 */
function reminkoIsSiteCreatorProfile(p) {
    if (!p) return false;
    const id = p.id || p.user_id || null;
    if (id && reminkoUserIdIsSiteCreatorSync(id)) return true;
    return false;
}

/** Подготовка профиля для аватара в чатах и ЛС. */
function reminkoProfileForAvatar(p, userId) {
    const base = p && typeof p === 'object' ? { ...p } : {};
    if (userId != null && !base.id) base.id = userId;
    const isCreator =
        reminkoIsSiteCreatorProfile(base) ||
        (userId != null && reminkoUserIdIsSiteCreatorSync(userId));
    if (isCreator) {
        base.is_site_creator = true;
        base.isSiteCreator = true;
        base.avatar = REMINKO_CREATOR_AVATAR_REL;
    }
    return base;
}
window.reminkoProfileForAvatar = reminkoProfileForAvatar;

function reminkoCreatorAvatarUrl() {
    return reminkoResolveAssetUrl(REMINKO_CREATOR_AVATAR_REL);
}

/**
 * URL картинки для аватара. У Создателя сайта — всегда Fons/Creator ava.png для всех пользователей.
 */
function reminkoProfileAvatarImageUrl(p) {
    if (!p) return null;
    if (reminkoIsSiteCreatorProfile(p)) return reminkoCreatorAvatarUrl();
    const a = p.avatar && String(p.avatar).trim();
    if (!a) return null;
    return reminkoSafeImageUrl(a, null);
}

/**
 * URL для <img> когда нужен запасной плейсхолдер (поиск друзей и т.д.).
 * @param {{ username?: string, avatar?: string, email?: string, isSiteCreator?: boolean, is_site_creator?: boolean }|null|undefined} p
 * @param {string} [placeholderRel] — например Fons/seitFon.jpg
 */
function reminkoProfileListAvatarSrc(p, placeholderRel) {
    const normalized =
        typeof reminkoProfileForAvatar === 'function' && p
            ? reminkoProfileForAvatar(p, p.id)
            : p;
    const fromProfile = reminkoProfileAvatarImageUrl(normalized);
    if (fromProfile) return fromProfile;
    return reminkoResolveAssetUrl(placeholderRel || 'Fons/seitFon.jpg');
}

/** Нормализация ника для проверки «служебных» имён (без пробелов и знаков). */
function reminkoNormalizeUsernameForGuard(name) {
    return String(name || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z\u0430-\u044f\u04510-9]/gi, '');
}

const REMINKO_RESERVED_USERNAME_FRAGMENTS = [
    'создател',
    'creator',
    'subarik',
    'dubina',
    'админ',
    'admin',
    'administrator',
    'модера',
    'moderator',
    'moder',
    'модер',
    'разработ',
    'developer',
    'devteam',
    'devops',
    'программист',
    'tester',
    'тестер',
    'betatest',
    'owner',
    'владел',
    'official',
    'официал',
    'support',
    'поддерж',
    'саппорт',
    'staff',
    'персонал',
    'спонсор',
    'sponsor',
    'promoter',
    'пиар',
    'reminko',
    'создательсайта',
    'sitecreator',
    'teamlead',
    'техподдерж'
];

/**
 * Запрет «служебных» ников для обычных пользователей.
 * @param {string} username
 * @param {{ allowStaff?: boolean }} [options] — true для создателя при выдаче ролей
 * @returns {{ ok: boolean, message?: string }}
 */
function reminkoValidatePublicUsername(username, options) {
    const opts = options && typeof options === 'object' ? options : {};
    if (opts.allowStaff) return { ok: true };
    const raw = String(username || '').trim();
    if (raw.length < 3) {
        return { ok: false, message: 'Имя должно быть не короче 3 символов.' };
    }
    const norm = reminkoNormalizeUsernameForGuard(raw);
    if (!norm) return { ok: true };
    for (const frag of REMINKO_RESERVED_USERNAME_FRAGMENTS) {
        if (norm.includes(frag)) {
            return {
                ok: false,
                message:
                    'Такой ник звучит как должность команды сайта — без самовыдвижения 😄 Выбери имя, которое не похоже на разработчика, модератора, админа или другую роль проекта.'
            };
        }
    }
    return { ok: true };
}
window.reminkoValidatePublicUsername = reminkoValidatePublicUsername;

/** Пресеты аватаров для гостевого входа в ЛС (без регистрации). */
function reminkoGuestAvatarPresets() {
    const out = [];
    for (let i = 1; i <= 5; i++) {
        out.push(`Fons/${i} b.jpg`, `Fons/${i} g.jpg`);
    }
    return out;
}
window.reminkoGuestAvatarPresets = reminkoGuestAvatarPresets;

function reminkoIsAutoGuestUsername(username) {
    const s = String(username || '').trim().toLowerCase();
    if (!s || s.length < 2) return true;
    if (s === 'guest' || s === 'гость' || s === 'anonymous' || s === 'anon') return true;
    if (/^user_[a-f0-9]{6,}$/i.test(s)) return true;
    if (/^guest[\W_0-9-]*$/i.test(s)) return true;
    return false;
}
window.reminkoIsAutoGuestUsername = reminkoIsAutoGuestUsername;

function reminkoGenderFromPresetAvatar(avatarPath) {
    const a = String(avatarPath || '');
    return /(?:^|\/)Fons\/\d+\s+g\.jpg$/i.test(a) || /(?:^|\/)Fons\/\d+\s+G\.jpg$/i.test(a)
        ? 'female'
        : 'male';
}
window.reminkoGenderFromPresetAvatar = reminkoGenderFromPresetAvatar;

/**
 * Ссылка на messages.html с учётом вложенных путей (/anime/, /catalog/, …).
 * @param {string} [userId]
 * @param {{ creator?: boolean }} [params]
 */
function reminkoMessagesLink(userId, params) {
    const q = new URLSearchParams();
    if (userId) q.set('user', String(userId));
    if (params && params.creator) q.set('creator', '1');
    const qs = q.toString();
    const rel = 'messages.html' + (qs ? '?' + qs : '');
    if (typeof globalThis !== 'undefined' && globalThis.location) {
        const loc = globalThis.location;
        if (loc.origin && !String(loc.protocol).startsWith('file')) {
            return '/' + rel.replace(/^\//, '');
        }
        const depth =
            loc.pathname && loc.pathname.includes('/')
                ? (loc.pathname.replace(/\\/g, '/').match(/\//g) || []).length - 1
                : 0;
        if (depth > 0) return '../'.repeat(depth) + rel;
    }
    return rel;
}
window.reminkoMessagesLink = reminkoMessagesLink;

/** Значки ролей команды (Fons/* znak.png) — как у Создателя в профиле. */
const REMINKO_TEAM_ROLE_BADGES = {
    creator: 'Fons/creator znak.png',
    moderator: 'Fons/moderator znak.jpg',
    admin: 'Fons/admin znak.jpg',
    sponsor: 'Fons/sponsor znak.png',
    promoter: 'Fons/piar_znak.png',
    support: 'Fons/support znak.jpg'
};

const REMINKO_TEAM_ROLE_LABELS = {
    creator: 'Создатель',
    moderator: 'Модератор',
    admin: 'Админ',
    sponsor: 'Спонсор',
    promoter: 'Пиарщик',
    support: 'Поддержка'
};

function reminkoTeamRoleBadgeRel(role) {
    if (!role) return null;
    return REMINKO_TEAM_ROLE_BADGES[String(role).toLowerCase()] || null;
}

function reminkoTeamRoleBadgeUrl(role) {
    const rel = reminkoTeamRoleBadgeRel(role);
    return rel ? reminkoResolveAssetUrl(rel) : null;
}

function reminkoTeamRoleLabel(role) {
    return REMINKO_TEAM_ROLE_LABELS[String(role || '').toLowerCase()] || '';
}

/** Кэш ролей команды по user id (заполняется reminkoPrefetchTeamRoles). */
const __reminkoTeamRoleCache = {};

async function reminkoPrefetchTeamRoles(userIds) {
    const ids = [...new Set((userIds || []).filter(Boolean))];
    const missing = ids.filter((id) => __reminkoTeamRoleCache[id] === undefined);
    if (!missing.length || !supabaseClient) return __reminkoTeamRoleCache;
    try {
        const { data, error } = await supabaseClient
            .from('site_team_roles')
            .select('user_id, role')
            .in('user_id', missing);
        if (!error && data) {
            for (const row of data) {
                __reminkoTeamRoleCache[row.user_id] = row.role || null;
            }
        }
    } catch (_) {
        /* ignore */
    }
    for (const id of missing) {
        if (__reminkoTeamRoleCache[id] === undefined) __reminkoTeamRoleCache[id] = null;
    }
    return __reminkoTeamRoleCache;
}

function reminkoCachedTeamRole(userId) {
    if (!userId) return null;
    const v = __reminkoTeamRoleCache[userId];
    return v === undefined ? null : v;
}

function reminkoResolveProfileTeamRole(p, userId) {
    const uid = userId || p?.id;
    if (reminkoIsSiteCreatorProfile(p) || (uid && reminkoUserIdIsSiteCreatorSync(uid))) {
        return 'creator';
    }
    return reminkoCachedTeamRole(uid);
}

function reminkoTeamRoleBadgeHtml(role, className) {
    const rel = reminkoTeamRoleBadgeRel(role);
    if (!rel) return '';
    const label = reminkoTeamRoleLabel(role) || role;
    const cls = className || 'profile-team-role-badge';
    const src = reminkoResolveAssetUrl(rel);
    return `<img class="${cls}" src="${src}" alt="${label}" title="${label}" loading="lazy" decoding="async" onerror="this.style.display='none'">`;
}

async function reminkoEnsureSiteCreatorUserIdCached() {
    if (window.__reminkoSiteCreatorUserId) return window.__reminkoSiteCreatorUserId;
    try {
        let id = null;
        if (typeof reminkoResolveSiteCreatorUserId === 'function') {
            id = await reminkoResolveSiteCreatorUserId();
        }
        if (!id) id = REMINKO_SITE_CREATOR_USER_ID || 'df1fe2c6-e1ad-4d7b-9676-0dc508ac04fb';
        window.__reminkoSiteCreatorUserId = id;
        return window.__reminkoSiteCreatorUserId;
    } catch (_) {
        window.__reminkoSiteCreatorUserId =
            REMINKO_SITE_CREATOR_USER_ID || 'df1fe2c6-e1ad-4d7b-9676-0dc508ac04fb';
        return window.__reminkoSiteCreatorUserId;
    }
}
window.reminkoEnsureSiteCreatorUserIdCached = reminkoEnsureSiteCreatorUserIdCached;
window.reminkoPrefetchTeamRoles = reminkoPrefetchTeamRoles;
window.reminkoTeamRoleBadgeHtml = reminkoTeamRoleBadgeHtml;
window.reminkoResolveProfileTeamRole = reminkoResolveProfileTeamRole;
window.reminkoTeamRoleLabel = reminkoTeamRoleLabel;

// Экспорт функций
window.reminkoContentViewUrl = reminkoContentViewUrl;
window.openAnimePage = openAnimePage;
window.openMangaPage = openMangaPage;
window.initLazyLoading = initLazyLoading;
window.initImageObserver = initImageObserver;
window.initPosterObserver = initPosterObserver;
window.loadAnimePosterLazy = loadAnimePosterLazy;
window.loadAnimePosterAsync = loadAnimePosterAsync;
window.appendCardsInBatches = appendCardsInBatches;
window.createAnimeCard = createAnimeCard;
window.generateGradient = generateGradient;
window.formatNumber = formatNumber;
/**
 * Относительный префикс к корню сайта для HTML-страниц (как у NavigationManager.getBasePath):
 * `../` только из вложенных /catalog/, /anime/, /manga/.
 */
function reminkoGetHtmlBasePath() {
    const path = window.location && window.location.pathname ? window.location.pathname : '';
    if (path.includes('/catalog/') || path.includes('/anime/') || path.includes('/manga/')) {
        return '../';
    }
    return '';
}

window.reminkoGetHtmlBasePath = reminkoGetHtmlBasePath;
window.reminkoIsSiteCreatorProfile = reminkoIsSiteCreatorProfile;
window.reminkoCreatorAvatarUrl = reminkoCreatorAvatarUrl;
window.reminkoProfileAvatarImageUrl = reminkoProfileAvatarImageUrl;
window.reminkoProfileListAvatarSrc = reminkoProfileListAvatarSrc;

/**
 * Вложенные панели (фильтры, сайдбар, модалки): не пробрасывать скролл на страницу.
 * Без document-level wheel + passive:false (Violation в Chrome) — только CSS overscroll-behavior.
 */
(function reminkoInitNestedPanelWheelTrap() {
    if (typeof document === 'undefined' || window.__reminkoNestedPanelWheelTrap) return;
    window.__reminkoNestedPanelWheelTrap = true;

    function reminkoIsRootScrollEl(el) {
        return el === document.body || el === document.documentElement;
    }

    function reminkoCanScrollVertically(el) {
        if (!(el instanceof Element)) return false;
        const st = getComputedStyle(el);
        const oy = st.overflowY;
        const o = st.overflow;
        const allowed =
            oy === 'auto' ||
            oy === 'scroll' ||
            oy === 'overlay' ||
            o === 'auto' ||
            o === 'scroll' ||
            o === 'overlay';
        return allowed && el.scrollHeight > el.clientHeight + 1;
    }

    function reminkoStampContain(el) {
        if (!el || el.dataset.reminkoOverscrollContain === '1') return;
        el.dataset.reminkoOverscrollContain = '1';
        try {
            el.style.overscrollBehaviorY = 'contain';
        } catch (_) {
            /* ignore */
        }
    }

    function reminkoStampFromTarget(from) {
        let el = from instanceof Element ? from : from && from.parentElement;
        let hops = 0;
        while (el && hops < 12) {
            if (reminkoCanScrollVertically(el) && !reminkoIsRootScrollEl(el)) {
                reminkoStampContain(el);
                return;
            }
            el = el.parentElement;
            hops += 1;
        }
    }

    // Passive: не блокирует скролл и не даёт [Violation] wheel / main thread.
    document.addEventListener(
        'wheel',
        (e) => {
            if (e.ctrlKey) return;
            reminkoStampFromTarget(e.target);
        },
        { capture: true, passive: true }
    );

    document.addEventListener(
        'touchstart',
        (e) => {
            const t = e.touches && e.touches[0] && e.touches[0].target;
            if (t) reminkoStampFromTarget(t);
        },
        { capture: true, passive: true }
    );
})();

// Автоматическая инициализация lazy loading при загрузке DOM
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initLazyLoading);
} else {
    initLazyLoading();
}

const REMINKO_NO_DRAG_CARD_SELECTOR =
    'a[href], .jikan-card, .anime-card, .anime-franchise-card, .anime-similar-card, .home-horizontal-scroll, .anime-franchise-strip__scroll';

/** Запрет перетаскивания постеров/ссылок и выделения <img> (в т.ч. динамически добавленных). */
(function reminkoDisableImageDragSelect() {
    function isImageNode(node) {
        return node instanceof HTMLImageElement;
    }

    function lockImg(img) {
        if (!isImageNode(img)) return;
        img.draggable = false;
        img.setAttribute('draggable', 'false');
    }

    function lockAnchor(anchor) {
        if (!(anchor instanceof HTMLAnchorElement)) return;
        anchor.draggable = false;
        anchor.setAttribute('draggable', 'false');
    }

    function lockImagesIn(root) {
        if (!root || !root.querySelectorAll) return;
        root.querySelectorAll('img').forEach(lockImg);
        root.querySelectorAll('a[href]').forEach(lockAnchor);
    }

    function onPointerTargetImage(e) {
        const t = e.target;
        return isImageNode(t) || (t instanceof Element && !!t.closest('picture img'));
    }

    function shouldBlockDragStart(e) {
        if (onPointerTargetImage(e)) return true;
        const t = e.target;
        if (!(t instanceof Element)) return false;
        if (t instanceof HTMLAnchorElement) return true;
        return !!t.closest(REMINKO_NO_DRAG_CARD_SELECTOR);
    }

    document.addEventListener(
        'dragstart',
        (e) => {
            if (shouldBlockDragStart(e)) e.preventDefault();
        },
        { capture: true }
    );

    document.addEventListener(
        'selectstart',
        (e) => {
            if (isImageNode(e.target)) e.preventDefault();
        },
        { capture: true }
    );

    document.addEventListener(
        'mousedown',
        (e) => {
            if (e.detail > 1 && isImageNode(e.target)) e.preventDefault();
        },
        { capture: true }
    );

    function boot() {
        lockImagesIn(document);
        if (typeof MutationObserver === 'undefined') return;
        const obs = new MutationObserver((mutations) => {
            mutations.forEach((m) => {
                m.addedNodes.forEach((node) => {
                    if (isImageNode(node)) lockImg(node);
                    else if (node instanceof Element) lockImagesIn(node);
                });
            });
        });
        obs.observe(document.documentElement, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();

/** Раньше тут включали html.reminko-scrolling и мигали backdrop-filter —
 *  из‑за этого фон (fixed) визуально «размывался / прояснялся» при скролле.
 *  Хром уже без blur — класс больше не нужен. */
(function reminkoClearScrollPerfClass() {
    try {
        document.documentElement.classList.remove('reminko-scrolling');
    } catch (_) {
        /* ignore */
    }
})();
