'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const UA_PATH = path.join(ROOT, 'minko-netlify-proxy/netlify/functions/_pc-installer-ua.js');
const DOWNLOAD_PATH = path.join(
    ROOT,
    'minko-netlify-proxy/netlify/functions/pc-installer-download.js'
);
const SECURITY_PATH = path.join(ROOT, 'minko-netlify-proxy/netlify/functions/_security.js');

const UA = require(UA_PATH);

function loadDownload(supabaseImpl, configured = true) {
    const original = Module._load;
    Module._load = function (request, parent, isMain) {
        const resolved = Module._resolveFilename(request, parent, isMain);
        if (resolved === SECURITY_PATH || request === './_security') {
            return {
                ipHash: () => 'b'.repeat(64),
                isConfigured: () => configured,
                safeText: (value, max = 240) => String(value == null ? '' : value).slice(0, max),
                supabaseRequest: supabaseImpl
            };
        }
        return original(request, parent, isMain);
    };
    try {
        delete require.cache[require.resolve(DOWNLOAD_PATH)];
        return require(DOWNLOAD_PATH);
    } finally {
        Module._load = original;
    }
}

test('blocks common phone / WebView user agents', () => {
    const samples = [
        'Mozilla/5.0 (Linux; Android 13; SM-A528B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        'Mozilla/5.0 (Linux; Android 13; SM-A528B) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 300.0.0.0.0',
        'Mozilla/5.0 (Linux; Android 13; SM-A528B) AppleWebKit/537.36 YaSearchApp/10.0',
        'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 Telegram-Android/10.0'
    ];
    for (const ua of samples) {
        assert.equal(UA.shouldBlockInstallerDownload(ua), true, ua);
    }
});

test('allows desktop browsers and Re-Minko app updater', () => {
    const samples = [
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Re-Minko-WinUI/1.0.73',
        'Re-Minko-Installer'
    ];
    for (const ua of samples) {
        assert.equal(UA.shouldBlockInstallerDownload(ua), false, ua);
    }
});

test('gate redirects mobile to home and desktop to installer', async () => {
    const download = loadDownload(async () => ({ success: true, total: 10, is_new: true }));

    const mobile = await download.handler({
        httpMethod: 'GET',
        headers: {
            'user-agent':
                'Mozilla/5.0 (Linux; Android 13; SM-A528B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
        }
    });
    assert.equal(mobile.statusCode, 302);
    assert.match(String(mobile.headers.Location), /re-minko-anime\.com\/#pc-release/);

    const desktop = await download.handler({
        httpMethod: 'GET',
        headers: {
            'user-agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
    });
    assert.equal(desktop.statusCode, 302);
    assert.match(String(desktop.headers.Location), /Re-Minko-Installer\.exe/);
    assert.equal(desktop.headers['X-Re-Minko-Download-Tracked'], 'recorded');

    const updater = await download.handler({
        httpMethod: 'GET',
        headers: { 'user-agent': 'Re-Minko-WinUI/1.0.73' }
    });
    assert.equal(updater.statusCode, 302);
    assert.match(String(updater.headers.Location), /Re-Minko-Installer\.exe/);
});

test('records desktop GET downloads and skips HEAD / bots / prefetch', async () => {
    let calls = 0;
    let lastBody = null;
    const download = loadDownload(async (_url, options) => {
        calls += 1;
        lastBody = JSON.parse(options.body);
        return { success: true, total: 11, is_new: true };
    });

    const desktopUa =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

    const head = await download.handler({
        httpMethod: 'HEAD',
        headers: { 'user-agent': desktopUa }
    });
    assert.equal(head.statusCode, 302);
    assert.equal(head.headers['X-Re-Minko-Download-Tracked'], 'skipped');
    assert.equal(calls, 0);

    const bot = await download.handler({
        httpMethod: 'GET',
        headers: { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' }
    });
    assert.equal(bot.statusCode, 302);
    assert.equal(bot.headers['X-Re-Minko-Download-Tracked'], 'skipped');
    assert.equal(calls, 0);

    const prefetch = await download.handler({
        httpMethod: 'GET',
        headers: {
            'user-agent': desktopUa,
            purpose: 'prefetch',
            'sec-purpose': 'prefetch'
        }
    });
    assert.equal(prefetch.statusCode, 302);
    assert.equal(prefetch.headers['X-Re-Minko-Download-Tracked'], 'skipped');
    assert.equal(calls, 0);

    const ok = await download.handler({
        httpMethod: 'GET',
        headers: {
            'user-agent': desktopUa,
            referer: 'https://re-minko-anime.com/'
        }
    });
    assert.equal(ok.statusCode, 302);
    assert.equal(ok.headers['X-Re-Minko-Download-Tracked'], 'recorded');
    assert.equal(calls, 1);
    assert.equal(lastBody.p_ip_hash.length, 64);
    assert.equal(lastBody.p_details.download_source, 'gate');
});

test('isBotOrPrefetch helper rejects obvious non-user traffic', () => {
    const download = loadDownload(async () => ({ success: true, total: 1, is_new: true }));
    assert.equal(
        download._test.isBotOrPrefetch(
            { headers: { 'user-agent': 'curl/8.0' } },
            'GET'
        ),
        true
    );
    assert.equal(
        download._test.isBotOrPrefetch(
            {
                headers: {
                    'user-agent':
                        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                }
            },
            'GET'
        ),
        false
    );
    assert.equal(
        download._test.isBotOrPrefetch(
            {
                headers: {
                    'user-agent':
                        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                }
            },
            'HEAD'
        ),
        true
    );
});
