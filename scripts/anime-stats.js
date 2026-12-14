// Система статистики аниме (просмотры, локально без логина)

// Инициализация статистики для аниме
function initAnimeStats(anime) {
    const statsKey = `anime_stats_${anime.id}`;
    let stats = JSON.parse(localStorage.getItem(statsKey) || 'null');

    if (!stats) {
        stats = {
            rating: anime.rating || 0,
            views: 0
        };
        localStorage.setItem(statsKey, JSON.stringify(stats));
    }

    return { ...anime, ...stats };
}

// Получить статистику аниме
function getAnimeStats(animeId) {
    const statsKey = `anime_stats_${animeId}`;
    return JSON.parse(localStorage.getItem(statsKey) || 'null');
}

// Обновить статистику аниме
function updateAnimeStats(animeId, stats) {
    const statsKey = `anime_stats_${animeId}`;
    localStorage.setItem(statsKey, JSON.stringify(stats));
}

// Добавить просмотр (анонимно, localStorage)
function addView(animeId) {
    let stats = getAnimeStats(animeId);
    if (!stats) {
        stats = { rating: 0, views: 0 };
    }
    stats.views = (stats.views || 0) + 1;
    updateAnimeStats(animeId, stats);
}

// Получить аниме с актуальной статистикой
function getAnimeWithStats(animeId) {
    const anime = getAnimeById(animeId);
    if (!anime) return null;

    return initAnimeStats(anime);
}

// Получить все аниме с статистикой
function getAllAnimeWithStats() {
    return getAllAnime().map((anime) => initAnimeStats(anime));
}

window.getAnimeStats = getAnimeStats;
window.initAnimeStats = initAnimeStats;
window.addView = addView;
window.getAnimeWithStats = getAnimeWithStats;
window.getAllAnimeWithStats = getAllAnimeWithStats;
