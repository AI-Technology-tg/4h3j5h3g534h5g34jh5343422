/**
 * Второй плеер Alloha: подбор тайтла и iframe на домене из кабинета.
 * Токен публичный — он же уходит в URL плеера.
 */
(function () {
    const cache = new Map();

    function cfg() {
        return (typeof window !== 'undefined' && window.APP_CONFIG && window.APP_CONFIG.alloha) || {};
    }

    function apiToken() {
        const t = cfg().apiToken;
        return t && typeof t === 'string' && t.trim() ? t.trim() : '';
    }

    function playerOrigin() {
        return String(cfg().playerOrigin || 'https://romantic-as.stravers.live').replace(/\/$/, '');
    }

    function hasToken() {
        return !!apiToken();
    }

    function cleanName(value) {
        return String(value || '')
            .replace(/\[[^\]]*\]/g, ' ')
            .replace(/\((?:19|20)\d{2}\)/g, ' ')
            .replace(/\b(?:season|сезон|тв|tv)\s*[-:]?\s*\d+\b/gi, ' ')
            .replace(/\bчасть\s*\d+\b/gi, ' ')
            .replace(/[°]/g, '')
            .replace(/\s+\d+$/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function norm(value) {
        return cleanName(value)
            .toLowerCase()
            .replace(/ё/g, 'е')
            .replace(/[^\p{L}\p{N}]+/gu, ' ')
            .replace(/\b(ova|ona|спешл|special|спэшл|фильм|movie)\b/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function pushName(out, value) {
        const name = cleanName(value);
        if (name.length > 1 && !out.includes(name)) out.push(name);
    }

    function searchNames(anime) {
        const out = [];
        if (!anime) return out;
        pushName(out, anime.title);
        pushName(out, anime.titleAlt);
        const posters = Array.isArray(anime._posterSearchTitles) ? anime._posterSearchTitles : [];
        posters.slice(0, 4).forEach((title) => pushName(out, title));
        const raw = anime._jikanRaw;
        if (raw) {
            pushName(out, raw.title_english);
            pushName(out, raw.title);
            pushName(out, raw.title_japanese);
        }
        return out.slice(0, 6);
    }

    function seasonFromTitle(title) {
        const text = String(title || '');
        const numbered = text.match(/\[?\s*тв\s*[-:]?\s*(\d+)/i);
        if (numbered) return parseInt(numbered[1], 10) || 1;
        if (/\[тв\]/i.test(text)) return 1;
        return 1;
    }

    function yearDiff(anime, data) {
        const want = parseInt(anime && anime.year, 10);
        const got = parseInt(data && data.year, 10);
        if (!want || !got) return null;
        return Math.abs(want - got);
    }

    function nameCores(item) {
        return [item && item.name, item && item.original_name, item && item.alternative_name]
            .map(norm)
            .filter(Boolean);
    }

    function scoreItem(item, anime, query) {
        const q = norm(query);
        const names = nameCores(item);
        if (!q || !names.length) return 0;
        const equal = names.some((name) => name === q);
        const contains = names.some((name) => name.includes(q) || (q.length >= 6 && q.includes(name)));
        if (!equal && !contains) return 0;

        let score = equal ? 120 : 50;
        const cat = String((item && item.category) || '');
        const blob = `${item.name || ''} ${item.original_name || ''}`;
        const wantFilm = anime && (anime.type === 'Фильм' || /фильм/i.test(anime.title || ''));
        const isFilm = /фильм/i.test(cat) || /фильм|movie/i.test(blob);
        if (/аниме/i.test(cat) || cat === '4') score += 12;
        if (!wantFilm && /сериал/i.test(cat)) score += 28;
        if (wantFilm && isFilm) score += 24;
        if (!wantFilm && isFilm) score -= 55;
        if (/\b(ova|ona|спешл|special|спэшл)\b/i.test(blob) && !/\b(ova|ona|спешл|special)\b/i.test(query)) {
            score -= 45;
        }

        const diff = yearDiff(anime, item);
        if (diff === 0) score += 70;
        else if (diff === 1) score += 36;
        else if (diff != null && diff <= 3) score += 8;
        else if (diff != null && diff > 3) score -= equal ? 28 : 40;

        const seasons = parseInt(item && item.seasons_count, 10) || 0;
        if (!wantFilm && seasons > 1) score += 12;
        if (item && item.id_kp) score += 4;
        return score;
    }

    function withEpisode(iframe, anime, episode, seasonsCount) {
        let url;
        try {
            url = new URL(iframe);
        } catch (_) {
            return '';
        }
        let allowed;
        try {
            allowed = new URL(playerOrigin());
        } catch (_) {
            return '';
        }
        if (url.protocol !== 'https:' || url.host !== allowed.host) return '';
        if (!anime || anime.type === 'Фильм') return url.toString();

        const ep = Math.max(1, parseInt(episode, 10) || 1);
        let season = seasonFromTitle(anime.title);
        const maxSeason = parseInt(seasonsCount, 10) || 0;
        if (maxSeason && season > maxSeason) season = 1;
        url.searchParams.set('season', String(season));
        url.searchParams.set('episode', String(ep));
        return url.toString();
    }

    async function apiGet(params) {
        const token = apiToken();
        if (!token) return null;
        const url = new URL(String(cfg().apiOrigin || 'https://api.alloha.tv').replace(/\/$/, '') + '/');
        url.searchParams.set('token', token);
        Object.keys(params).forEach((key) => {
            const value = params[key];
            if (value) url.searchParams.set(key, value);
        });
        const res = await fetch(url.toString(), { method: 'GET', credentials: 'omit' });
        const data = await res.json();
        if (!data || data.status !== 'success') return null;
        return data.data || null;
    }

    function asList(data) {
        if (!data) return [];
        return Array.isArray(data) ? data : [data];
    }

    function bestOf(items, anime, query) {
        let best = null;
        let bestScore = 0;
        asList(items).forEach((item) => {
            if (!item || !item.iframe) return;
            const score = scoreItem(item, anime, query);
            if (score > bestScore) {
                best = item;
                bestScore = score;
            }
        });
        return { item: best, score: bestScore };
    }

    async function resolveEmbedUrl(anime, episode) {
        const names = searchNames(anime);
        if (!names.length) return '';
        const cacheKey = `${anime && anime.id != null ? anime.id : names[0]}`;
        let chosen = cache.get(cacheKey);
        if (!chosen) {
            let fallback = null;
            for (const name of names) {
                let data = null;
                try {
                    data = await apiGet({ name });
                } catch (e) {
                    console.warn('[Alloha]', e);
                    continue;
                }
                const picked = bestOf(data, anime, name);
                if (!picked.item) continue;
                if (!fallback || picked.score > fallback.score) fallback = picked;
                if (picked.score >= 160) {
                    chosen = picked.item;
                    break;
                }
            }
            if (!chosen) {
                const listQueries = names.slice(0, 2);
                for (const name of listQueries) {
                    let data = null;
                    try {
                        data = await apiGet({ list: 'search', name });
                    } catch (e) {
                        console.warn('[Alloha]', e);
                        continue;
                    }
                    const picked = bestOf(data, anime, name);
                    if (picked.item && (!fallback || picked.score > fallback.score)) fallback = picked;
                }
                if (fallback && fallback.score >= 90) chosen = fallback.item;
            }
            if (chosen) cache.set(cacheKey, chosen);
        }
        if (!chosen || !chosen.iframe) return '';
        return withEpisode(chosen.iframe, anime, episode, chosen.seasons_count);
    }

    window.AllohaApi = {
        hasToken,
        resolveEmbedUrl
    };
})();
