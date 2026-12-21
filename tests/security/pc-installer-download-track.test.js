'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Module = require('module');
const fs = require('fs');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const FN = path.join(
    ROOT,
    'minko-netlify-proxy/netlify/functions/pc-installer-download-track.js'
);
const TELEMETRY = path.join(
    ROOT,
    'minko-netlify-proxy/netlify/functions/_pc-installer-telemetry.js'
);
const SECURITY = path.join(
    ROOT,
    'minko-netlify-proxy/netlify/functions/_security.js'
);
const CORS = path.join(ROOT, 'minko-netlify-proxy/netlify/functions/_cors.js');
const FRONTEND = path.join(ROOT, 'scripts/pc-release.js');

const {
    buildDetails,
    decodeBase64Json,
    extractGeo,
    externalReferrer,
    parseQueryParams,
    parseUserAgent
} = require(TELEMETRY);

function loadHandler(supabaseImpl) {
    const original = Module._load;
    Module._load = function (request, parent, isMain) {
        const resolved = Module._resolveFilename(request, parent, isMain);
        if (resolved === SECURITY || request === './_security') {
            return {
                ipHash: () => 'a'.repeat(64),
                isConfigured: () => true,
                blockedClientResponse: () => null,
                safeText: (value, max = 240) =>
                    String(value == null ? '' : value).slice(0, max),
                supabaseRequest: supabaseImpl
            };
        }
        if (resolved === CORS || request === './_cors') {
            return {
                allowedOrigin: () => true,
                corsHeaders: () => ({ 'Access-Control-Allow-Origin': '*' })
            };
        }
        return original(request, parent, isMain);
    };

    try {
        delete require.cache[require.resolve(FN)];
        delete require.cache[require.resolve(TELEMETRY)];
        return require(FN);
    } finally {
        Module._load = original;
    }
}

test('download track uses parsed supabase JSON (no Response.json)', async () => {
    let called = 0;
    let rpcBody = null;
    const mod = loadHandler(async (_url, options) => {
        called += 1;
        rpcBody = JSON.parse(options.body);
        return { success: true, total: 42, is_new: true };
    });

    const result = await mod.handler({
        httpMethod: 'POST',
        headers: {
            origin: 'https://re-minko-anime.com',
            'user-agent': 'test',
            referer: 'https://re-minko-anime.com/'
        },
        body: JSON.stringify({ download_source: 'hero', utm_source: 'telegram' })
    });

    assert.equal(called, 1);
    assert.equal(result.statusCode, 200);
    assert.deepEqual(JSON.parse(result.body), {
        success: true,
        total: 42,
        isNew: true
    });
    assert.equal(rpcBody.p_ip_hash.length, 64);
    assert.equal(rpcBody.p_details.download_source, 'hero');
    assert.equal(rpcBody.p_details.utm_source, 'telegram');
    assert.ok(rpcBody.p_details.device_type);
});

test('download track does not throw when supabase returns plain object', async () => {
    const mod = loadHandler(async () => ({ success: true, total: 7, is_new: false }));
    const result = await mod.handler({
        httpMethod: 'POST',
        headers: { origin: 'https://re-minko-anime.com' }
    });
    assert.equal(result.statusCode, 200);
    assert.equal(JSON.parse(result.body).total, 7);
});

test('geo: x-nf-geo base64 JSON', () => {
    const payload = {
        country: { code: 'RU', name: 'Russia' },
        subdivision: { name: 'Moscow' },
        city: 'Moscow',
        timezone: 'Europe/Moscow',
        latitude: 55.75,
        longitude: 37.61,
        postalCode: '101000'
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    const geo = extractGeo(
        { headers: { 'x-nf-geo': encoded } },
        null
    );
    assert.equal(geo.country_code, 'RU');
    assert.equal(geo.country_name, 'Russia');
    assert.equal(geo.region, 'Moscow');
    assert.equal(geo.city, 'Moscow');
    assert.equal(geo.timezone, 'Europe/Moscow');
    assert.equal(geo.latitude, '55.75');
    assert.equal(geo.longitude, '37.61');
    assert.equal(geo.postal_code, '101000');
});

test('geo: x-country fallback when x-nf-geo missing', () => {
    const geo = extractGeo(
        { headers: { 'x-country': 'UA', 'cf-ipcountry': 'DE' } },
        null
    );
    assert.equal(geo.country_code, 'UA');
});

test('geo: Netlify context.geo preferred', () => {
    const geo = extractGeo(
        { headers: { 'x-country': 'US' } },
        {
            geo: {
                country: { code: 'KZ', name: 'Kazakhstan' },
                city: 'Almaty',
                timezone: 'Asia/Almaty'
            }
        }
    );
    assert.equal(geo.country_code, 'KZ');
    assert.equal(geo.city, 'Almaty');
});

test('decodeBase64Json rejects junk', () => {
    assert.equal(decodeBase64Json('%%%'), null);
    assert.equal(decodeBase64Json(null), null);
});

test('UA: Windows Chrome', () => {
    const ua =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    const parsed = parseUserAgent(ua);
    assert.equal(parsed.device_type, 'desktop');
    assert.equal(parsed.os_name, 'Windows');
    assert.equal(parsed.browser_name, 'Chrome');
    assert.match(parsed.browser_version, /^120/);
});

test('UA: Windows Yandex Browser', () => {
    const ua =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 YaBrowser/24.1.0.0 Safari/537.36';
    const parsed = parseUserAgent(ua);
    assert.equal(parsed.browser_name, 'Yandex Browser');
    assert.match(parsed.browser_version, /^24/);
    assert.equal(parsed.os_name, 'Windows');
});

test('UA: Android Samsung WebView', () => {
    const ua =
        'Mozilla/5.0 (Linux; Android 13; SM-S911B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.43 Mobile Safari/537.36';
    const parsed = parseUserAgent(ua);
    assert.equal(parsed.device_type, 'mobile');
    assert.equal(parsed.os_name, 'Android');
    assert.equal(parsed.os_version, '13');
    assert.equal(parsed.browser_name, 'Android WebView');
    assert.equal(parsed.device_model, 'SM-S911B');
});

test('UA: iPhone Safari', () => {
    const ua =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
    const parsed = parseUserAgent(ua);
    assert.equal(parsed.device_type, 'mobile');
    assert.equal(parsed.os_name, 'iOS');
    assert.equal(parsed.os_version, '17.2');
    assert.equal(parsed.browser_name, 'Safari');
    assert.equal(parsed.device_model, 'iPhone');
});

test('UTM + external referrer extraction', () => {
    const utms = parseQueryParams(
        'https://re-minko-anime.com/?utm_source=vk&utm_medium=cpc&utm_campaign=pc&gclid=abc'
    );
    assert.equal(utms.utm_source, 'vk');
    assert.equal(utms.utm_medium, 'cpc');
    assert.equal(utms.utm_campaign, 'pc');
    assert.equal(utms.gclid, 'abc');

    assert.equal(externalReferrer('https://t.me/share'), 'https://t.me/share');
    assert.equal(externalReferrer('https://re-minko-anime.com/anime'), null);
    assert.equal(externalReferrer('https://www.re-minko-anime.com/'), null);
});

test('buildDetails merges client attribution with server geo/UA', () => {
    const nfGeo = Buffer.from(
        JSON.stringify({
            country: { code: 'BY', name: 'Belarus' },
            city: 'Minsk',
            timezone: 'Europe/Minsk'
        }),
        'utf8'
    ).toString('base64');

    const details = buildDetails({
        body: {
            landing_url: 'https://re-minko-anime.com/?utm_source=discord',
            external_referrer: 'https://discord.com/channels/1',
            download_source: 'banner',
            screen_resolution: '1920x1080',
            language: 'ru-RU'
        },
        event: {
            headers: {
                'user-agent':
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'x-nf-geo': nfGeo,
                'accept-language': 'ru-RU,ru;q=0.9',
                'sec-ch-ua-platform': '"Windows"'
            }
        },
        context: null,
        userAgent:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    });

    assert.equal(details.country_code, 'BY');
    assert.equal(details.city, 'Minsk');
    assert.equal(details.utm_source, 'discord');
    assert.equal(details.external_referrer, 'https://discord.com/channels/1');
    assert.equal(details.download_source, 'banner');
    assert.equal(details.browser_name, 'Chrome');
    assert.equal(details.os_name, 'Windows');
    assert.equal(details.screen_resolution, '1920x1080');
    assert.equal(details.language, 'ru-RU');
});

test('buildDetails falls back UTM from landing_url when client omitted them', () => {
    const details = buildDetails({
        body: {
            landing_url: 'https://re-minko-anime.com/index.html?utm_medium=social&utm_campaign=launch'
        },
        event: { headers: {} },
        context: null,
        userAgent: 'Mozilla/5.0'
    });
    assert.equal(details.utm_medium, 'social');
    assert.equal(details.utm_campaign, 'launch');
});

test('pc-release.js has valid syntax and attribution hooks', () => {
    const source = fs.readFileSync(FRONTEND, 'utf8');
    assert.doesNotThrow(() => new vm.Script(source, { filename: 'pc-release.js' }));
    assert.match(source, /ATTR_KEY/);
    assert.match(source, /captureFirstTouchAttribution/);
    assert.match(source, /keepalive:\s*true/);
    assert.match(source, /sendBeacon/);
    assert.match(source, /download_source/);
    assert.match(source, /external_referrer/);
    assert.match(source, /landing_url/);
    assert.equal(source.includes('TRACK_ENDPOINT'), true);
    assert.match(source, /DEDUP_MS\s*=\s*8000/);
    assert.match(source, /wasRecentlyTracked/);
    assert.match(source, /Скачивание началось/);
});

test('SQL migration replaces lifetime UNIQUE(ip_hash) with 24h cooldown', () => {
    const migration = path.join(
        ROOT,
        'supabase/migrations/20261221000000_pc_installer_download_24h_cooldown.sql'
    );
    const sql = fs.readFileSync(migration, 'utf8');
    assert.match(sql, /DROP INDEX IF EXISTS\s+public\.idx_pc_installer_ip_hash_unique/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS\s+idx_pc_installer_ip_hash_downloaded_at/i);
    assert.match(sql, /INTERVAL '24 hours'/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION\s+public\.pc_installer_record_download/i);
    assert.equal(/\bON CONFLICT\s*\(\s*ip_hash\s*\)/i.test(sql), false);
});
