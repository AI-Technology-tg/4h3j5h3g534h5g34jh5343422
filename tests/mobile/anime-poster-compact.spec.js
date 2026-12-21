const { test, expect } = require('@playwright/test');
const { preparePage, openRoute, readLayout } = require('./helpers');

const PHONE_PROJECTS = new Set([
    'mobile-360',
    'iphone-se',
    'iphone-pro',
    'mobile-430'
]);

const ANIME_ROUTE = '/anime/009-1-20001583/';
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
        expect(poster.width, 'постер слишком узкий').toBeGreaterThanOrEqual(100);
        expect(poster.height, 'постер слишком низкий').toBeGreaterThanOrEqual(140);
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

    test('основные контейнеры компактны на 360–430px', async ({ page }, testInfo) => {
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
            return {
                posterW: Math.round(poster?.width || 0),
                posterH: Math.round(poster?.height || 0),
                headerH: Math.round(header?.height || 0),
                titleTop: Math.round(title?.top || 0),
                posterRight: Math.round((poster?.left || 0) + (poster?.width || 0)),
                titleLeft: Math.round(title?.left || 0),
                btnW: Math.round(btnRect?.width || 0),
                btnH: Math.round(btnRect?.height || 0),
                vw: window.innerWidth
            };
        });

        // Компактный ряд: постер слева, заголовок справа (на phone)
        expect(metrics.posterW).toBeGreaterThanOrEqual(100);
        expect(metrics.posterW).toBeLessThanOrEqual(Math.round(metrics.vw * 0.5));
        expect(metrics.headerH).toBeLessThan(Math.round(metrics.vw * 2.2));
        if (metrics.btnH > 0) {
            expect(metrics.btnH).toBeGreaterThanOrEqual(40);
        }
    });
});
