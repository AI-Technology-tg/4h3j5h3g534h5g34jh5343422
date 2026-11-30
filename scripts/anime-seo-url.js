/**
 * Утилиты для работы с SEO-friendly URL аниме
 * /anime/<slug>/ вместо /anime/view.html?id=X
 */

(function (window) {
    'use strict';

    /**
     * Создать slug из названия и ID (должен совпадать с серверной логикой)
     * @param {string} title - Название аниме
     * @param {string|number} id - ID аниме
     * @returns {string} slug
     */
    function createAnimeSlug(title, id) {
        const clean = String(title || '')
            .toLowerCase()
            .replace(/[^\u0400-\u04FFa-z0-9]+/gi, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 60);
        return `${clean || 'anime'}-${id}`;
    }

    /**
     * Получить чистый URL для страницы аниме
     * @param {Object} anime - Объект аниме с полями title и id
     * @returns {string} Чистый URL вида /anime/<slug>/
     */
    function getAnimeCleanUrl(anime) {
        if (!anime || anime.id == null) {
            return '/catalog/anime.html';
        }
        const slug = createAnimeSlug(anime.title, anime.id);
        return `/anime/${slug}/`;
    }

    /**
     * Получить относительный чистый URL (для использования в каталоге)
     * @param {Object} anime - Объект аниме с полями title и id
     * @returns {string} Относительный URL вида ../anime/<slug>/
     */
    function getAnimeCleanUrlRelative(anime) {
        if (!anime || anime.id == null) {
            return 'anime.html';
        }
        const slug = createAnimeSlug(anime.title, anime.id);
        return `../anime/${slug}/`;
    }

    /**
     * Получить ID аниме из текущего URL (работает как со старыми ?id=, так и с новыми /slug/)
     * @returns {string|null} ID аниме или null
     */
    function getAnimeIdFromUrl() {
        // Проверяем pre-rendered данные
        if (window.__PRERENDERED_ANIME_ID__) {
            return String(window.__PRERENDERED_ANIME_ID__);
        }

        // Проверяем query параметр (старый формат для совместимости)
        const urlParams = new URLSearchParams(window.location.search);
        const idFromQuery = urlParams.get('id');
        if (idFromQuery) {
            return String(idFromQuery);
        }

        // Пробуем извлечь из slug (формат: *-{id})
        const pathname = window.location.pathname;
        const match = pathname.match(/\/anime\/[^\/]+-(\d+)\/?$/);
        if (match && match[1]) {
            return match[1];
        }

        // Проверяем sessionStorage как fallback
        try {
            const stored = sessionStorage.getItem('viewAnimeId');
            if (stored) return String(stored);
        } catch (_) {
            /* ignore */
        }

        return null;
    }

    /**
     * Навигация на страницу аниме с чистым URL
     * @param {Object} anime - Объект аниме с полями title и id
     * @param {boolean} replace - Использовать replace вместо assign
     */
    function navigateToAnime(anime, replace = false) {
        if (!anime || anime.id == null) {
            if (replace) {
                window.location.replace('/catalog/anime.html');
            } else {
                window.location.href = '/catalog/anime.html';
            }
            return;
        }

        const url = getAnimeCleanUrl(anime);
        
        // Сохраняем ID в sessionStorage для совместимости
        try {
            sessionStorage.setItem('viewAnimeId', String(anime.id));
        } catch (_) {
            /* ignore */
        }

        if (replace) {
            window.location.replace(url);
        } else {
            window.location.href = url;
        }
    }

    // Экспортируем в глобальный scope
    window.createAnimeSlug = createAnimeSlug;
    window.getAnimeCleanUrl = getAnimeCleanUrl;
    window.getAnimeCleanUrlRelative = getAnimeCleanUrlRelative;
    window.getAnimeIdFromUrl = getAnimeIdFromUrl;
    window.navigateToAnime = navigateToAnime;
})(window);
