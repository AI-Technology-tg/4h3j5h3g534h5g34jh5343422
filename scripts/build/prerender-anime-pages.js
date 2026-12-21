#!/usr/bin/env node
/**
 * Pre-render статических страниц аниме для SEO
 * Генерирует /anime/<slug>/ для каждого тайтла с уникальными title, description, h1, Open Graph, JSON-LD
 * Запуск: node scripts/build/prerender-anime-pages.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const OUTPUT_DIR = path.join(ROOT, 'anime');
const CATALOG_PATH = path.join(ROOT, 'data/kodik-anime-catalog.json');
const VIEW_TEMPLATE = path.join(ROOT, 'anime/view.html');
const ReminkoDmca = require('../dmca-blocked.js');

/** Создать slug из названия и ID для уникальности */
function createSlug(title, id) {
    const clean = String(title || '')
        .toLowerCase()
        .replace(/[^\u0400-\u04FFa-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
    return `${clean || 'anime'}-${id}`;
}

/** Обрезать описание для meta description (~150-160 символов) */
function trimDescription(desc) {
    const text = String(desc || '').replace(/\s+/g, ' ').trim();
    if (text.length <= 160) return text;
    const cut = text.slice(0, 157);
    return cut.slice(0, cut.lastIndexOf(' ')) + '...';
}

/** Экранирование для HTML атрибутов */
function escapeAttr(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/** Экранирование для HTML текста */
function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/** Генерация HTML страницы для одного аниме */
function generateAnimePage(anime, template) {
    const id = anime.id;
    const title = anime.title || 'Аниме';
    const description = anime.description || `Смотреть «${title}» онлайн на Re-Minko.`;
    const metaDescription = trimDescription(description);
    const pageTitle = `${title} — смотреть онлайн | Re-Minko`;
    const slug = createSlug(title, id);
    const canonicalUrl = `https://re-minko-anime.com/anime/${slug}/`;
    const posterUrl = anime.posterUrl || '';
    
    // Фиксим относительные пути: из /anime/<slug>/ нужно ../../ вместо ../
    const fixedTemplate = template.replace(/(<(?:link|script)[^>]*(?:href|src)=["'])\.\.\/([^"']*["'])/gi, '$1../../$2');
    
    // JSON-LD структурированные данные
    const jsonLd = {
        '@context': 'https://schema.org',
        '@type': anime.type === 'Фильм' ? 'Movie' : 'TVSeries',
        name: title,
        url: canonicalUrl,
        description: metaDescription,
        ...(posterUrl && { image: posterUrl }),
        ...(anime.year && { datePublished: String(anime.year) }),
        // aggregateRating только при реальном ratingCount — иначе Google Rich Results ругается
        ...((anime.rating && anime.ratingCount) ? { aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: anime.rating,
            ratingCount: Number(anime.ratingCount),
            bestRating: 10
        }} : {}),
        ...(anime.genres && anime.genres.length > 0 && { genre: anime.genres })
    };

    const factBits = [];
    if (anime.year) factBits.push(`год ${escapeHtml(anime.year)}`);
    if (anime.type) factBits.push(escapeHtml(String(anime.type).toLowerCase()));
    if (anime.status) factBits.push(`статус «${escapeHtml(anime.status)}»`);
    if (anime.episodes) factBits.push(`эпизоды: ${escapeHtml(anime.episodes)}`);
    else if (anime.totalEpisodes) factBits.push(`серий: ${escapeHtml(anime.totalEpisodes)}`);
    if (anime.studio) factBits.push(`студия ${escapeHtml(anime.studio)}`);
    const factsSentence = factBits.length
        ? ` По данным каталога: ${factBits.join(', ')}.`
        : '';
    const genreSentence =
        anime.genres && anime.genres.length > 0
            ? ` Жанры: ${anime.genres.map((g) => escapeHtml(g)).join(', ')}.`
            : '';

    // Генерируем блок с информацией об аниме для SSR (постер виден до гидрации JS)
    const infoBlockHtml = `
        <div class="anime-seo-info">
            <div class="anime-seo-info__header">
                ${
                    posterUrl
                        ? `<div class="anime-seo-info__poster-wrap"><img class="anime-seo-info__poster" src="${escapeAttr(posterUrl)}" alt="${escapeAttr(title)}" width="160" height="240" decoding="async" fetchpriority="high" /></div>`
                        : ''
                }
                <div class="anime-seo-info__body">
            <h1>${escapeHtml(title)}</h1>
            <div class="anime-meta">
                ${anime.year ? `<span class="anime-year">${escapeHtml(anime.year)}</span>` : ''}
                ${anime.type ? `<span class="anime-type">${escapeHtml(anime.type)}</span>` : ''}
                ${anime.rating ? `<span class="anime-rating">★ ${escapeHtml(anime.rating)}</span>` : ''}
                ${anime.status ? `<span class="anime-status">${escapeHtml(anime.status)}</span>` : ''}
            </div>
            ${anime.genres && anime.genres.length > 0 ? `
            <div class="anime-genres">
                ${anime.genres.map(g => `<span class="genre-tag">${escapeHtml(g)}</span>`).join('')}
            </div>
            ` : ''}
            ${anime.episodes ? `<div class="anime-episodes">Эпизоды: ${escapeHtml(anime.episodes)}</div>` : ''}
            ${!anime.episodes && anime.totalEpisodes ? `<div class="anime-episodes">Серий: ${escapeHtml(anime.totalEpisodes)}</div>` : ''}
            ${anime.studio ? `<div class="anime-studio">Студия: ${escapeHtml(anime.studio)}</div>` : ''}
                </div>
            </div>
            ${description ? `
            <div class="anime-description">
                <p>${escapeHtml(description)}</p>
            </div>
            ` : ''}
        </div>
    `;

    // Нижний SEO-текст вне #animeContent — остаётся после гидрации JS
    const seoFooterHtml = `
        <section class="reminko-seo-copy" id="animeSeoCopy" aria-labelledby="animeSeoCopyTitle">
            <h2 id="animeSeoCopyTitle">Смотреть «${escapeHtml(title)}» на Re — Minko</h2>
            <p>
                Страница тайтла в каталоге <strong>Re — Minko</strong> (Re-Minko / Ре-Минко): описание,
                постер и онлайн-просмотр через плееры Kodik и Alloha.${factsSentence}${genreSentence}
            </p>
            <p>
                Другие сериалы и фильмы — в
                <a href="/catalog/anime.html">каталоге аниме</a>. Бесплатную программу для Windows можно
                скачать на <a href="/">главной Re — Minko</a>.
            </p>
        </section>
    `;

    const dmcaBlocked =
        ReminkoDmca &&
        typeof ReminkoDmca.isBlocked === 'function' &&
        ReminkoDmca.isBlocked(
            { id: anime.id, slug, mal_id: anime.mal_id, _kodik: anime._kodik, type: 'anime' },
            { type: 'anime', includeLocation: false }
        );
    const prerenderAnime = {
        id: anime.id,
        title: anime.title || null,
        titleAlt: anime.titleAlt || null,
        posterUrl: anime.posterUrl || null,
        year: anime.year || null,
        status: anime.status || null,
        type: anime.type || null,
        rating: anime.rating || null,
        episodes: anime.episodes || null,
        totalEpisodes: anime.totalEpisodes || null,
        duration: anime.duration || null,
        genres: Array.isArray(anime.genres) ? anime.genres : [],
        mal_id: anime.mal_id || null,
        studio: anime.studio || null,
        description: anime.description ? String(anime.description).slice(0, 1200) : null,
        isKodikCatalog: true,
        _kodik: anime._kodik
            ? {
                  link: dmcaBlocked ? null : anime._kodik.link || null,
                  kodikId: anime._kodik.kodikId || null,
                  isSerial: anime._kodik.isSerial,
                  lastSeason: anime._kodik.lastSeason,
                  lastEpisode: anime._kodik.lastEpisode
              }
            : null
    };
    if (dmcaBlocked && typeof ReminkoDmca.stripPlaybackSources === 'function') {
        Object.assign(prerenderAnime, ReminkoDmca.stripPlaybackSources(prerenderAnime));
    }

    // Заменяем базовые мета-теги и добавляем Open Graph, canonical, JSON-LD
    let html = fixedTemplate
        .replace(
            /<title>.*?<\/title>/,
            `<title>${escapeHtml(pageTitle)}</title>`
        )
        .replace(
            /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
            `<meta name="description" content="${escapeAttr(metaDescription)}" />`
        )
        .replace(
            /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
            '<meta name="robots" content="index, follow, max-image-preview:large" />'
        );

    // Добавляем canonical, Open Graph и JSON-LD в <head>
    const headInsert = `
    <link rel="canonical" href="${escapeAttr(canonicalUrl)}" />
    <meta property="og:title" content="${escapeAttr(pageTitle)}" />
    <meta property="og:description" content="${escapeAttr(metaDescription)}" />
    <meta property="og:url" content="${escapeAttr(canonicalUrl)}" />
    <meta property="og:type" content="video.tv_show" />
    ${posterUrl ? `<meta property="og:image" content="${escapeAttr(posterUrl)}" />` : ''}
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeAttr(pageTitle)}" />
    <meta name="twitter:description" content="${escapeAttr(metaDescription)}" />
    ${posterUrl ? `<meta name="twitter:image" content="${escapeAttr(posterUrl)}" />` : ''}
    <script type="application/ld+json">
${JSON.stringify(jsonLd, null, 2)}
    </script>
    <script>
        // Pre-rendered данные для гидрации (без ожидания 5MB catalog JSON)
        window.__PRERENDERED_ANIME_ID__ = ${JSON.stringify(String(id))};
        window.__PRERENDERED_ANIME_SLUG__ = ${JSON.stringify(slug)};
        window.__PRERENDERED_ANIME__ = ${JSON.stringify(prerenderAnime)};
    </script>`;

    html = html.replace('</head>', `${headInsert}\n</head>`);

    // Вставляем SEO-блок в контейнер контента (будет виден до загрузки JS)
    html = html.replace(
        /<div id="animeContent">\s*<!--.*?-->\s*<div class="loading">.*?<\/div>\s*<\/div>/s,
        `<div id="animeContent">
            ${infoBlockHtml}
        </div>`
    );

    // Уникальный нижний SEO-текст (не трогается anime-view.js)
    if (html.includes('id="animeSeoCopy"')) {
        html = html.replace(
            /<section class="reminko-seo-copy" id="animeSeoCopy"[\s\S]*?<\/section>/,
            seoFooterHtml.trim()
        );
    } else {
        html = html.replace(
            '</main>',
            `${seoFooterHtml}\n        </main>`
        );
    }

    return { html, slug };
}

/** Основная функция */
function main() {
    console.log('[prerender] Начинаем генерацию статических страниц аниме...');

    // Читаем каталог
    if (!fs.existsSync(CATALOG_PATH)) {
        console.error(`[prerender] Ошибка: каталог не найден: ${CATALOG_PATH}`);
        process.exit(1);
    }

    let catalog;
    try {
        catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
    } catch (err) {
        console.error(`[prerender] Ошибка чтения каталога: ${err.message}`);
        process.exit(1);
    }

    const items = catalog.items || (Array.isArray(catalog) ? catalog : []);
    if (items.length === 0) {
        console.warn('[prerender] Каталог пуст, нечего рендерить');
        return;
    }

    // Читаем шаблон
    if (!fs.existsSync(VIEW_TEMPLATE)) {
        console.error(`[prerender] Ошибка: шаблон не найден: ${VIEW_TEMPLATE}`);
        process.exit(1);
    }

    const template = fs.readFileSync(VIEW_TEMPLATE, 'utf8');
    
    console.log(`[prerender] Обрабатываем ${items.length} тайтлов...`);
    
    let generated = 0;
    let errors = 0;
    const slugMap = {}; // Для генерации slug-redirect карты

    items.forEach((anime, idx) => {
        if (!anime || anime.id == null) {
            return;
        }

        try {
            const { html, slug } = generateAnimePage(anime, template);
            const dir = path.join(OUTPUT_DIR, slug);
            
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
            
            slugMap[anime.id] = slug;
            generated++;

            if ((idx + 1) % 1000 === 0) {
                console.log(`[prerender] Обработано ${idx + 1}/${items.length}...`);
            }
        } catch (err) {
            console.error(`[prerender] Ошибка генерации для ID ${anime.id}: ${err.message}`);
            errors++;
        }
    });

    // Сохраняем карту slug'ов для использования в редиректах и других скриптах
    const slugMapPath = path.join(ROOT, 'data/anime-slug-map.json');
    fs.writeFileSync(slugMapPath, JSON.stringify(slugMap, null, 2), 'utf8');

    // Старые каталоги остаются в git после смены названия и ломают сборку:
    // у них относительные ../ вместо ../../.
    const keep = new Set(Object.values(slugMap));
    for (const entry of fs.readdirSync(OUTPUT_DIR, { withFileTypes: true })) {
        if (!entry.isDirectory() || keep.has(entry.name)) continue;
        fs.rmSync(path.join(OUTPUT_DIR, entry.name), { recursive: true, force: true });
        console.log(`[prerender] удалён устаревший каталог ${entry.name}`);
    }

    console.log(`[prerender] Готово! Сгенерировано: ${generated}, ошибок: ${errors}`);
    console.log(`[prerender] Slug-карта сохранена: ${path.relative(ROOT, slugMapPath)}`);
}

main();
