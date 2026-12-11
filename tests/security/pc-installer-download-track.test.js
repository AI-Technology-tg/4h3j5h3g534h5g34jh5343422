'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const FN = path.join(
    ROOT,
    'minko-netlify-proxy/netlify/functions/pc-installer-download-track.js'
);
const SECURITY = path.join(
    ROOT,
    'minko-netlify-proxy/netlify/functions/_security.js'
);
const CORS = path.join(ROOT, 'minko-netlify-proxy/netlify/functions/_cors.js');

function loadHandler(supabaseImpl) {
    const original = Module._load;
    Module._load = function (request, parent, isMain) {
        const resolved = Module._resolveFilename(request, parent, isMain);
        if (resolved === SECURITY || request === './_security') {
            return {
                ipHash: () => 'a'.repeat(64),
                isConfigured: () => true,
                blockedClientResponse: () => null,
                safeText: (value) => String(value == null ? '' : value).slice(0, 240),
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
        return require(FN);
    } finally {
        Module._load = original;
    }
}

test('download track uses parsed supabase JSON (no Response.json)', async () => {
    let called = 0;
    const mod = loadHandler(async () => {
        called += 1;
        // Как _security.supabaseRequest: уже object, не fetch Response
        return { success: true, total: 42, is_new: true };
    });

    const result = await mod.handler({
        httpMethod: 'POST',
        headers: {
            origin: 'https://re-minko-anime.com',
            'user-agent': 'test',
            referer: 'https://re-minko-anime.com/'
        }
    });

    assert.equal(called, 1);
    assert.equal(result.statusCode, 200);
    assert.deepEqual(JSON.parse(result.body), {
        success: true,
        total: 42,
        isNew: true
    });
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
