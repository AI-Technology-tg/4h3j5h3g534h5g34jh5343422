'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const UA = require(path.join(
    __dirname,
    '..',
    '..',
    'minko-netlify-proxy/netlify/functions/_pc-installer-ua.js'
));
const download = require(path.join(
    __dirname,
    '..',
    '..',
    'minko-netlify-proxy/netlify/functions/pc-installer-download.js'
));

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

    const updater = await download.handler({
        httpMethod: 'GET',
        headers: { 'user-agent': 'Re-Minko-WinUI/1.0.73' }
    });
    assert.equal(updater.statusCode, 302);
    assert.match(String(updater.headers.Location), /Re-Minko-Installer\.exe/);
});
