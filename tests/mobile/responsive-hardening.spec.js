const { test, expect } = require('@playwright/test');
const { preparePage, openRoute } = require('./helpers');

const WIDTHS = [320, 375, 768, 1024, 1440, 2560];
const ROUTES = ['/', '/catalog/anime.html', '/anime/view.html?id=1', '/404.html', '/410.html'];

test.describe('responsive hardening overflow smoke', () => {
    for (const width of WIDTHS) {
        test(`no horizontal overflow at ${width}px`, async ({ page }, testInfo) => {
            // Run once per width on the lightest mobile project to avoid 6×N matrix blowup.
            test.skip(testInfo.project.name !== 'mobile-320', 'Один прогон ширин на mobile-320');
            await preparePage(page, 'white');
            await page.setViewportSize({ width, height: Math.max(720, Math.round(width * 0.7)) });

            for (const route of ROUTES) {
                await openRoute(page, route, 'white');
                const metrics = await page.evaluate(() => {
                    const doc = document.documentElement;
                    const body = document.body;
                    return {
                        clientWidth: doc.clientWidth,
                        scrollWidth: Math.max(doc.scrollWidth, body?.scrollWidth || 0),
                        innerWidth: window.innerWidth
                    };
                });
                expect(
                    metrics.scrollWidth,
                    `${route} @${width}: scrollWidth ${metrics.scrollWidth} > clientWidth ${metrics.clientWidth}`
                ).toBeLessThanOrEqual(metrics.clientWidth + 1);
            }
        });
    }

    test('catalog filters collapse control exists on phone', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'iphone-se', 'Только phone viewport');
        await preparePage(page, 'white');
        await openRoute(page, '/catalog/anime.html', 'white');

        const toggle = page.locator('#catalogFiltersToggle');
        await expect(toggle).toBeVisible();
        await expect(page.locator('#catalogFiltersToolbar')).toBeHidden();
        await toggle.click();
        await expect(page.locator('#filters')).toHaveClass(/is-filters-expanded/);
        await expect(page.locator('#catalogFiltersToolbar')).toBeVisible();
    });
});
