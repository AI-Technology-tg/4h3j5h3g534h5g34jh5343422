#!/usr/bin/env node
/**
 * Генерация sitemap.xml для re-minko-anime.com
 * Запуск: node scripts/build/generate-sitemap.js
 *
 * В карту попадают только публичные страницы текущего сайта:
 * главная, каталог аниме, страницы тайтлов с чистыми URL /anime/<slug>/
 * Не включаем: admin, reset-password, удалённые разделы.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'sitemap.xml');
const SITE = 'https://re-minko-anime.com';
const MAX_URLS = 50000;

function readJson(rel) {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) return null;
    try {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (e) {
        console.warn('[sitemap] skip', rel, e.message);
        return null;
    }
}

function todayStamp() {
    return new Date().toISOString().slice(0, 10);
}

/** Абсолютный <loc> с percent-encoding кириллицы (RFC 3986), без сырого UTF-8. */
function absoluteLoc(pathname) {
    const path = String(pathname || '/');
    const normalized = path.startsWith('/') ? path : `/${path}`;
    return encodeURI(`${SITE}${normalized}`);
}

function urlEntry(loc, priority, changefreq, lastmod) {
    const lm = lastmod || todayStamp();
    const safeLoc = String(loc)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    return (
        `  <url>\n` +
        `    <loc>${safeLoc}</loc>\n` +
        `    <lastmod>${lm}</lastmod>\n` +
        `    <changefreq>${changefreq || 'weekly'}</changefreq>\n` +
        `    <priority>${priority || '0.6'}</priority>\n` +
        `  </url>`
    );
}

function createSlug(title, id) {
    const clean = String(title || '')
        .toLowerCase()
        .replace(/[^\u0400-\u04FFa-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
    return `${clean || 'anime'}-${id}`;
}

function main() {
    const urls = [];
    const stamp = todayStamp();

    /** Публичные indexable-страницы (без noindex legal pages). */
    const staticPages = [
        ['/', '1.0', 'daily'],
        ['/catalog/anime.html', '0.95', 'daily']
    ];

    staticPages.forEach(([p, pr, cf]) => {
        urls.push(urlEntry(absoluteLoc(p), pr, cf, stamp));
    });

    const kodik = readJson('data/kodik-anime-catalog.json');
    const animeItems = (kodik && kodik.items) || (Array.isArray(kodik) ? kodik : []);
    const catalogStamp =
        (kodik && (kodik.generatedAt || kodik.updatedAt || kodik.updated_at) &&
            String(kodik.generatedAt || kodik.updatedAt || kodik.updated_at).slice(0, 10)) ||
        stamp;

    // Генерируем чистые URL /anime/<slug>/ вместо /anime/view.html?id=
    animeItems.slice(0, MAX_URLS - urls.length).forEach((a) => {
        if (!a || a.id == null) return;
        const slug = createSlug(a.title, a.id);
        urls.push(
            urlEntry(
                absoluteLoc(`/anime/${slug}/`),
                '0.8',
                'weekly',
                catalogStamp
            )
        );
    });

    const xml =
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        urls.join('\n') +
        '\n</urlset>\n';

    fs.writeFileSync(OUT, xml, 'utf8');
    console.log(`[sitemap] Сгенерирован: ${OUT} (${urls.length} URL, lastmod=${stamp})`);
}

main();
