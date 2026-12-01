#!/usr/bin/env node
/**
 * Генерация _redirects файла для Netlify
 * Создаёт 301 редиректы со старых /anime/view.html?id=X на новые /anime/<slug>/
 * Запуск: node scripts/build/generate-netlify-redirects.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const OUTPUT = path.join(ROOT, '_redirects');
const SLUG_MAP_PATH = path.join(ROOT, 'data/anime-slug-map.json');

function main() {
    console.log('[redirects] Генерация файла _redirects для Netlify...');

    if (!fs.existsSync(SLUG_MAP_PATH)) {
        console.error('[redirects] Ошибка: slug-карта не найдена. Запустите сначала prerender-anime-pages.js');
        process.exit(1);
    }

    const slugMap = JSON.parse(fs.readFileSync(SLUG_MAP_PATH, 'utf8'));
    const ids = Object.keys(slugMap);

    console.log(`[redirects] Обрабатываем ${ids.length} редиректов...`);

    // Netlify query params: space-separated, force with 301! (view.html is real file)
    const redirectLines = ids.map(id => {
        const slug = slugMap[id];
        return `/anime/view.html id=${id} /anime/${slug}/ 301!`;
    });

    // Без общего /anime/view.html → каталог: он перехватывает анонсы
    // (?id=10xxxxxxx&mal_id=) и страницу 4K, потому что правило без query
    // матчит любой query. Известные id каталога редиректятся правилами выше.

    const content = redirectLines.join('\n') + '\n';

    fs.writeFileSync(OUTPUT, content, 'utf8');
    console.log(`[redirects] Готово! Сгенерировано ${redirectLines.length} редиректов: ${OUTPUT}`);
}

main();
