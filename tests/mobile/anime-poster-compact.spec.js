const { test, expect } = require('@playwright/test');
const { preparePage, openRoute, readLayout } = require('./helpers');

const PHONE_PROJECTS = new Set([
    'mobile-360',
    'iphone-se',
    'iphone-pro',
    'mobile-430'
]);

const ANIME_ROUTE = '/anime/009-1-20001583/';
const ONGOING_ROUTE = '/anime/ведьма-и-любовное-зелье-20063409/';
const DMCA_ROUTE = '/anime/безжалостная-леди-ния-листон-20063382/';

function skipUnlessPhone(testInfo) {
    return !PHONE_PROJECTS.has(testInfo.project.name);
}

test.describe('mobile anime poster + compact layout', () => {
    test('постер аниме виден и имеет адекватный размер', async ({ page }, testInfo) => {
        test.skip(skipUnlessPhone(testInfo), 'Только phone viewports');
        await preparePage(page, 'dark');
        await openRoute(page, ANIME_ROUTE, 'dark');

        await page
            .waitForSelector('.anime-detail-poster', { timeout: 12_000 })
            .catch(() => {});

        const poster = await page.evaluate(() => {
            const el = document.querySelector('.anime-detail-poster');
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            const img = el.querySelector('.anime-detail-poster__img');
            return {
                width: Math.round(rect.width),
                height: Math.round(rect.height),
                top: Math.round(rect.top),
                left: Math.round(rect.left),
                display: style.display,
                visibility: style.visibility,
                opacity: Number(style.opacity || 1),
                hasImg: Boolean(img),
                bg: (style.backgroundImage || '').slice(0, 80),
                viewportWidth: window.innerWidth
            };
        });

        expect(poster, '`.anime-detail-poster` должен быть в DOM').not.toBeNull();
        expect(poster.display).not.toBe('none');
        expect(poster.visibility).not.toBe('hidden');
        expect(poster.opacity).toBeGreaterThan(0);
        expect(poster.width, 'постер слишком узкий').toBeGreaterThanOrEqual(120);
        expect(poster.height, 'постер слишком низкий').toBeGreaterThanOrEqual(160);
        expect(poster.left).toBeGreaterThanOrEqual(-1);
        expect(poster.left + poster.width).toBeLessThanOrEqual(poster.viewportWidth + 2);
        expect(poster.top).toBeLessThan(poster.viewportWidth); // в первом экране / рядом
    });

    test('нет горизонтального скролла на ключевых страницах', async ({ page }, testInfo) => {
        test.skip(skipUnlessPhone(testInfo), 'Только phone viewports');
        await preparePage(page, 'dark');

        for (const route of ['/', '/catalog/anime.html', ANIME_ROUTE, DMCA_ROUTE]) {
            await openRoute(page, route, 'dark');
            if (route.includes('/anime/')) {
                await page.waitForSelector('.anime-detail-poster, .anime-dmca-notice, .anime-seo-info', {
                    timeout: 10_000
                }).catch(() => {});
            }
            const layout = await readLayout(page);
            expect(layout.rootOverflow, `${route}: root overflow`).toBeLessThanOrEqual(1);
            expect(layout.bodyOverflow, `${route}: body overflow`).toBeLessThanOrEqual(1);
        }
    });

    test('кнопка Windows на телефоне остаётся закрытой с жирным текстом', async ({
        page
    }, testInfo) => {
        test.skip(testInfo.project.name !== 'iphone-se', 'Один phone smoke');
        await preparePage(page, 'dark');
        await openRoute(page, '/', 'dark');

        const state = await page.evaluate(() => {
            const root = document.documentElement;
            const btn = document.getElementById('pcDownloadBtn');
            const label = btn?.querySelector('[data-pc-download-label], .pc-download-label');
            const when = document.getElementById('pcDownloadWhen');
            return {
                lockedClass: root.classList.contains('reminko-pc-download-locked'),
                unlockedClass: root.classList.contains('reminko-pc-download-unlocked'),
                ariaDisabled: btn?.getAttribute('aria-disabled'),
                label: (label?.textContent || '').trim(),
                when: (when?.textContent || '').trim(),
                pointerEvents: btn ? getComputedStyle(btn).pointerEvents : null
            };
        });

        expect(state.lockedClass, 'html должен быть reminko-pc-download-locked').toBeTruthy();
        expect(state.unlockedClass).toBeFalsy();
        expect(state.ariaDisabled).toBe('true');
        expect(state.label).toMatch(/Только для ПК/i);
        expect(state.when).toMatch(/телефон/i);
        expect(state.pointerEvents).toBe('none');
    });

    test('кнопка Windows на desktop кликабельна сразу (без ожидания CDN)', async ({
        page
    }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop-1280', 'Один desktop smoke');
        await preparePage(page, 'dark');
        await openRoute(page, '/', 'dark');

        const state = await page.evaluate(() => {
            const root = document.documentElement;
            const btn = document.getElementById('pcDownloadBtn');
            const label = btn?.querySelector('[data-pc-download-label], .pc-download-label');
            return {
                lockedClass: root.classList.contains('reminko-pc-download-locked'),
                unlockedClass: root.classList.contains('reminko-pc-download-unlocked'),
                ariaDisabled: btn?.getAttribute('aria-disabled'),
                isLocked: btn?.classList.contains('is-locked'),
                label: (label?.textContent || '').trim(),
                href: btn?.getAttribute('href') || '',
                pointerEvents: btn ? getComputedStyle(btn).pointerEvents : null
            };
        });

        expect(state.unlockedClass, 'html должен быть reminko-pc-download-unlocked').toBeTruthy();
        expect(state.lockedClass).toBeFalsy();
        expect(state.ariaDisabled).not.toBe('true');
        expect(state.isLocked).toBeFalsy();
        expect(state.label).toMatch(/Скачать/i);
        expect(state.href).toContain('pc-installer-download');
        expect(state.pointerEvents).toBe('auto');
    });

    test('Windows touchscreen + узкое окно не лочит кнопку скачивания', async ({
        page
    }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop-901', 'Один narrow Windows smoke');
        await page.setViewportSize({ width: 800, height: 900 });
        await page.addInitScript(() => {
            Object.defineProperty(navigator, 'maxTouchPoints', {
                configurable: true,
                get() {
                    return 10;
                }
            });
            Object.defineProperty(navigator, 'platform', {
                configurable: true,
                get() {
                    return 'Win32';
                }
            });
            Object.defineProperty(navigator, 'userAgent', {
                configurable: true,
                get() {
                    return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
                }
            });
        });
        await preparePage(page, 'dark');
        await openRoute(page, '/', 'dark');

        const state = await page.evaluate(() => {
            const root = document.documentElement;
            const btn = document.getElementById('pcDownloadBtn');
            return {
                locked: root.classList.contains('reminko-pc-download-locked'),
                unlocked: root.classList.contains('reminko-pc-download-unlocked'),
                pointerEvents: btn ? getComputedStyle(btn).pointerEvents : null,
                label: (
                    btn?.querySelector('[data-pc-download-label], .pc-download-label')
                        ?.textContent || ''
                ).trim()
            };
        });

        expect(state.unlocked).toBeTruthy();
        expect(state.locked).toBeFalsy();
        expect(state.pointerEvents).toBe('auto');
        expect(state.label).toMatch(/Скачать/i);
    });

    test('DMCA-табличка видна на заблокированном тайтле', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile-360', 'Один DMCA smoke');
        await preparePage(page, 'dark');
        await openRoute(page, DMCA_ROUTE, 'dark');
        await page.waitForSelector('.anime-dmca-notice, [data-dmca-blocked="1"]', {
            timeout: 12_000
        }).catch(() => {});

        const notice = page.locator('.anime-dmca-notice__text, .anime-dmca-notice');
        await expect(notice.first()).toBeVisible();
        await expect(notice.first()).toContainText(/правообладател/i);
    });

    test('основные контейнеры с комфортным воздухом на 360–430px', async ({ page }, testInfo) => {
        test.skip(skipUnlessPhone(testInfo), 'Только phone viewports');
        await preparePage(page, 'dark');
        await openRoute(page, ANIME_ROUTE, 'dark');
        await page.waitForSelector('.anime-detail-poster', { timeout: 12_000 }).catch(() => {});

        const metrics = await page.evaluate(() => {
            const poster = document.querySelector('.anime-detail-poster')?.getBoundingClientRect();
            const title = document.querySelector('.anime-detail-title')?.getBoundingClientRect();
            const header = document
                .querySelector('.anime-detail-header, .anime-detail-main')
                ?.getBoundingClientRect();
            const btn = document.querySelector('.anime-source-tab, .back-button, .btn');
            const btnRect = btn?.getBoundingClientRect();
            const pageX = getComputedStyle(document.documentElement)
                .getPropertyValue('--reminko-mobile-page-x')
                .trim();
            return {
                posterW: Math.round(poster?.width || 0),
                posterH: Math.round(poster?.height || 0),
                headerH: Math.round(header?.height || 0),
                titleTop: Math.round(title?.top || 0),
                posterRight: Math.round((poster?.left || 0) + (poster?.width || 0)),
                titleLeft: Math.round(title?.left || 0),
                btnW: Math.round(btnRect?.width || 0),
                btnH: Math.round(btnRect?.height || 0),
                pageX,
                vw: window.innerWidth
            };
        });

        // Постер слева, заголовок справа; без сжатости
        expect(metrics.posterW).toBeGreaterThanOrEqual(128);
        expect(metrics.posterW).toBeLessThanOrEqual(Math.round(metrics.vw * 0.5));
        expect(metrics.headerH).toBeLessThan(Math.round(metrics.vw * 2.5));
        if (metrics.btnH > 0) {
            expect(metrics.btnH).toBeGreaterThanOrEqual(40);
        }
        // Воздух по краям страницы
        expect(metrics.pageX).not.toBe('');
    });

    test('таймер выхода серии растянут на всю ширину с ячейками', async ({
        page
    }, testInfo) => {
        test.skip(
            !['iphone-se', 'mobile-430'].includes(testInfo.project.name),
            'Проверка timer на 375 и 430'
        );
        await preparePage(page, 'dark');
        await openRoute(page, ONGOING_ROUTE, 'dark');
        await page.waitForSelector('.anime-detail-poster', { timeout: 12_000 }).catch(() => {});

        // Гарантируем видимый countdown даже если API/календарь не подгрузились.
        await page.evaluate(() => {
            const iso = new Date(Date.now() + 36 * 3600 * 1000).toISOString();
            let bar = document.getElementById('animeNextEpCountdownBar');
            if (!bar) {
                const shell = document.querySelector('.anime-detail-shell, .anime-detail');
                if (!shell) return false;
                bar = document.createElement('div');
                bar.id = 'animeNextEpCountdownBar';
                bar.className = 'anime-next-ep-countdown-bar';
                bar.innerHTML =
                    '<div class="anime-next-ep-countdown-bar__inner">' +
                    '<span class="countdown__text">До выхода следующей серии:</span>' +
                    '<div class="countdown__wrp fx-col fx-center" id="animeNextEpCountdownInner"></div>' +
                    '</div>';
                const player = document.getElementById('animeInlinePlayerSection');
                if (player && player.parentNode) {
                    player.parentNode.insertBefore(bar, player);
                } else {
                    shell.appendChild(bar);
                }
            }
            bar.hidden = false;
            bar.removeAttribute('hidden');
            const inner =
                document.getElementById('animeNextEpCountdownInner') ||
                document.getElementById('animeCountdownInner');
            if (inner && typeof window.reminkoStartLiveCountdown === 'function') {
                window.reminkoStartLiveCountdown(inner, iso, {
                    unknownText: 'Дата следующего эпизода неизвестна.'
                });
            } else if (inner) {
                inner.innerHTML =
                    '<div class="countdown__line" aria-live="polite">' +
                    '<div class="countdown__cell"><span class="countdown__num" data-cd-part="d">01</span><span class="countdown__unit">день</span></div>' +
                    '<div class="countdown__cell"><span class="countdown__num" data-cd-part="h">12</span><span class="countdown__unit">часов</span></div>' +
                    '<div class="countdown__cell"><span class="countdown__num" data-cd-part="m">00</span><span class="countdown__unit">минут</span></div>' +
                    '<div class="countdown__cell"><span class="countdown__num" data-cd-part="s">00</span><span class="countdown__unit">секунд</span></div>' +
                    '</div>';
            }
            return Boolean(bar && inner);
        });

        await page.waitForSelector('.countdown__line .countdown__cell', { timeout: 5_000 });

        const geometry = await page.evaluate(() => {
            const bar =
                document.getElementById('animeNextEpCountdownBar') ||
                document.querySelector('.anime-release-countdown');
            const line = document.querySelector('.countdown__line');
            const cells = [...document.querySelectorAll('.countdown__line .countdown__cell')];
            const barRect = bar?.getBoundingClientRect();
            const lineRect = line?.getBoundingClientRect();
            const parent = bar?.parentElement;
            let parentInner = Math.round(window.innerWidth);
            if (parent) {
                const ps = getComputedStyle(parent);
                const padL = parseFloat(ps.paddingLeft) || 0;
                const padR = parseFloat(ps.paddingRight) || 0;
                // clientWidth включает padding — сравниваем с контентной шириной
                parentInner = Math.round(parent.clientWidth - padL - padR);
            }
            const nums = cells.map((c) => {
                const num = c.querySelector('.countdown__num');
                const r = num?.getBoundingClientRect();
                return Math.round(r?.height || 0);
            });
            const cellWidths = cells.map((c) => Math.round(c.getBoundingClientRect().width));
            return {
                cellCount: cells.length,
                barWidth: Math.round(barRect?.width || 0),
                lineWidth: Math.round(lineRect?.width || 0),
                parentInner,
                lineDisplay: line ? getComputedStyle(line).display : null,
                cols: line ? getComputedStyle(line).gridTemplateColumns : null,
                minNumH: Math.min(...(nums.length ? nums : [0])),
                cellWidthSpread:
                    cellWidths.length > 0
                        ? Math.max(...cellWidths) - Math.min(...cellWidths)
                        : 0,
                overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
            };
        });

        expect(geometry.cellCount).toBe(4);
        expect(geometry.lineDisplay).toBe('grid');
        expect(geometry.cols.split(' ').filter(Boolean).length).toBeGreaterThanOrEqual(4);
        // Бар ≈ контентная ширина родителя; линия заполняет бар; ячейки равны.
        expect(geometry.barWidth / geometry.parentInner).toBeGreaterThanOrEqual(0.95);
        expect(geometry.lineWidth / geometry.barWidth).toBeGreaterThanOrEqual(0.92);
        expect(geometry.minNumH).toBeGreaterThanOrEqual(22);
        expect(geometry.cellWidthSpread).toBeLessThanOrEqual(10);
        expect(geometry.overflow).toBeLessThanOrEqual(1);
    });
});
