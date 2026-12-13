'use strict';

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const OUTPUT = path.join(ROOT, 'public-build');

const FORBIDDEN_PREFIXES = [
    '.cursor/',
    '.git/',
    '.github/',
    'email-templates/',
    'local/',
    'minko-netlify-proxy/',
    'netlify/',
    'node_modules/',
    'sql/',
    'supabase/',
    'tests/'
];

const FORBIDDEN_EXTENSIONS = new Set([
    '.bat',
    '.lock',
    '.md',
    '.ps1',
    '.sql',
    '.toml',
    '.yaml',
    '.yml'
]);

function walk(dir, base = dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const absolute = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(absolute, base, out);
        else out.push(path.relative(base, absolute).split(path.sep).join('/'));
    }
    return out;
}

describe('public-build isolation', () => {
    before(() => {
        const result = spawnSync(process.execPath, ['scripts/build/build-public.js'], {
            cwd: ROOT,
            encoding: 'utf8'
        });
        assert.equal(result.status, 0, result.stderr || result.stdout);
    });

    it('does not publish private prefixes or extensions', () => {
        assert.ok(fs.existsSync(OUTPUT), 'public-build missing');
        const files = walk(OUTPUT);
        assert.ok(files.length > 50, `expected populated public-build, got ${files.length}`);

        const violations = files.filter(
            (relative) =>
                FORBIDDEN_PREFIXES.some((prefix) => relative.startsWith(prefix)) ||
                FORBIDDEN_EXTENSIONS.has(path.extname(relative).toLowerCase()) ||
                relative === 'package.json' ||
                relative === 'SECURITY_HARDENING_CHECKPOINT.md' ||
                relative.endsWith('database.sql')
        );
        assert.deepEqual(violations, []);
    });

    it('publishes key public routes and assets', () => {
        for (const relative of [
            'index.html',
            'catalog/anime.html',
            '_headers',
            'scripts/utils.js',
            'styles/main.css',
            'data/manga-count.json',
            'llms.txt',
            'llms-full.txt',
            'robots.txt',
            'allohatv.txt'
        ]) {
            assert.ok(
                fs.existsSync(path.join(OUTPUT, relative)),
                `missing public file: ${relative}`
            );
        }

        const indexNowKeys = fs
            .readdirSync(ROOT)
            .filter((name) => /^[a-f0-9]{32}\.txt$/.test(name));
        assert.ok(indexNowKeys.length > 0, 'expected at least one IndexNow key file in repo root');
        for (const keyFile of indexNowKeys) {
            assert.ok(
                fs.existsSync(path.join(OUTPUT, keyFile)),
                `missing IndexNow key in public-build: ${keyFile}`
            );
        }
    });
});
