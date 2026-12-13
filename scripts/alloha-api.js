/**
 * Второй плеер Alloha: поиск по названию и iframe на домене из кабинета.
 * Токен публичный — он же уходит в URL плеера.
 */
(function () {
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

    function searchNames(anime) {
        const out = [];
        const push = (value) => {
            const name = String(value || '').replace(/\s+/g, ' ').trim();
            if (name.length > 1 && !out.includes(name)) out.push(name);
        };
        if (!anime) return out;
        push(anime.title);
        push(anime.titleAlt);
        const raw = anime._jikanRaw;
        if (raw) {
            push(raw.title_english);
            push(raw.title);
        }
        return out.slice(0, 4);
    }

    function yearClose(anime, data) {
        const want = parseInt(anime && anime.year, 10);
        const got = parseInt(data && data.year, 10);
        if (!want || !got) return true;
        return Math.abs(want - got) <= 1;
    }

    function withEpisode(iframe, anime, episode) {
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
        const ep = Math.max(1, parseInt(episode, 10) || 1);
        if (anime && anime.type !== 'Фильм') {
            if (!url.searchParams.get('season')) url.searchParams.set('season', '1');
            url.searchParams.set('episode', String(ep));
        }
        return url.toString();
    }

    async function searchByName(name) {
        const token = apiToken();
        if (!token) return null;
        const url = new URL(String(cfg().apiOrigin || 'https://api.alloha.tv').replace(/\/$/, '') + '/');
        url.searchParams.set('token', token);
        url.searchParams.set('name', name);
        const res = await fetch(url.toString(), { method: 'GET', credentials: 'omit' });
        const data = await res.json();
        if (!data || data.status !== 'success' || !data.data || !data.data.iframe) return null;
        return data.data;
    }

    async function resolveEmbedUrl(anime, episode) {
        const names = searchNames(anime);
        for (const name of names) {
            let data = null;
            try {
                data = await searchByName(name);
            } catch (e) {
                console.warn('[Alloha]', e);
                continue;
            }
            if (!data || !yearClose(anime, data)) continue;
            const embed = withEpisode(data.iframe, anime, episode);
            if (embed) return embed;
        }
        return '';
    }

    window.AllohaApi = {
        hasToken,
        resolveEmbedUrl
    };
})();
