const { test, expect } = require('@playwright/test');

const NOTICE = 'Контент удалён по требованию правообладателя';

const BLOCKED_URLS = [
    {
        name: 'nia-liston',
        path: '/anime/%D0%B1%D0%B5%D0%B7%D0%B6%D0%B0%D0%BB%D0%BE%D1%81%D1%82%D0%BD%D0%B0%D1%8F-%D0%BB%D0%B5%D0%B4%D0%B8-%D0%BD%D0%B8%D1%8F-%D0%BB%D0%B8%D1%81%D1%82%D0%BE%D0%BD-20063382/'
    },
    {
        name: 'nia-liston-mini',
        path: '/anime/%D0%B1%D0%B5%D0%B7%D0%B6%D0%B0%D0%BB%D0%BE%D1%81%D1%82%D0%BD%D0%B0%D1%8F-%D0%BB%D0%B5%D0%B4%D0%B8-%D0%BD%D0%B8%D1%8F-%D0%BB%D0%B8%D1%81%D1%82%D0%BE%D0%BD-%D0%BC%D0%B8%D0%BD%D0%B8-%D0%B0%D0%BD%D0%B8%D0%BC%D0%B5-20065196/'
    },
    {
        name: 'choujou',
        path: '/anime/%D0%BF%D0%BE%D0%BB%D0%B8%D1%86%D0%B5%D0%B9%D1%81%D0%BA%D0%B8%D0%B9-%D1%8D%D0%BA%D1%81%D1%82%D1%80%D0%B0%D1%81%D0%B5%D0%BD%D1%81-%D1%82%D1%91%D0%B4%D0%B7%D1%91-20062696/'
    },
    {
        name: 'saikyou-majo',
        path: '/anime/%D1%81%D0%B8%D0%BB%D1%8C%D0%BD%D0%B5%D0%B9%D1%88%D0%B0%D1%8F-%D0%B2%D0%B5%D0%B4%D1%8C%D0%BC%D0%B0-%D0%B2-%D0%BC%D0%B8%D1%80%D0%B5-%D1%81%D1%82%D0%B0%D1%80%D1%82%D0%BE%D0%B2%D0%B0%D0%BB%D0%B0-20064084/'
    },
    {
        name: 'jigokuraku',
        path: '/anime/%D0%B0%D0%B4%D1%81%D0%BA%D0%B8%D0%B9-%D1%80%D0%B0%D0%B9-%D1%82%D0%B2-1-20046569/'
    }
];

const OPEN_URL = '/anime/%D1%84%D1%80%D0%B8%D1%80%D0%B5%D0%BD-%D1%82%D0%B2-1-20052991/';

test.describe('DMCA title blocking', () => {
    for (const blocked of BLOCKED_URLS) {
        test(`blocked ${blocked.name} shows notice and no player iframes`, async ({ page }) => {
            await page.goto(blocked.path, { waitUntil: 'domcontentloaded' });
            await expect(page.locator('h1.anime-detail-title, .anime-seo-info h1').first()).toBeVisible({
                timeout: 20000
            });
            const notice = page.locator('.anime-dmca-notice__text');
            await expect(notice).toBeVisible({ timeout: 20000 });
            await expect(notice).toHaveText(NOTICE);
            await expect(page.locator('#animeInlinePlayerSection[data-dmca-blocked="1"]')).toBeVisible();
            await expect(page.locator('#animeKodikIframe')).toHaveCount(0);
            await expect(page.locator('#animeAllohaIframe')).toHaveCount(0);
            await page.screenshot({
                path: `/opt/cursor/artifacts/dmca-blocked-${blocked.name}.png`,
                fullPage: false
            });
        });
    }

    test('unblocked anime still renders player shell', async ({ page }) => {
        await page.goto(OPEN_URL, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('h1.anime-detail-title, .anime-seo-info h1').first()).toBeVisible({
            timeout: 20000
        });
        await expect(page.locator('.anime-dmca-notice')).toHaveCount(0);
        await expect(page.locator('#animeInlinePlayerSection')).toBeVisible({ timeout: 20000 });
        await expect(page.locator('#animeKodikIframe, #animeKodikFrameWrap').first()).toBeVisible({
            timeout: 20000
        });
        await page.screenshot({
            path: '/opt/cursor/artifacts/dmca-unblocked-frieren.png',
            fullPage: false
        });
    });
});
