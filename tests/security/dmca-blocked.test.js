'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const ReminkoDmca = require('../../scripts/dmca-blocked.js');

describe('ReminkoDmca', () => {
    it('blocks Nia Liston by catalog id', () => {
        assert.equal(
            ReminkoDmca.isBlocked({ id: 20063382, type: 'anime' }, { includeLocation: false }),
            true
        );
    });

    it('blocks Nia Liston by slug', () => {
        assert.equal(
            ReminkoDmca.isBlocked(
                { slug: 'безжалостная-леди-ния-листон-20063382', type: 'anime' },
                { includeLocation: false }
            ),
            true
        );
    });

    it('blocks Nia Liston by mal_id', () => {
        assert.equal(
            ReminkoDmca.isBlocked({ mal_id: 63382, type: 'anime' }, { includeLocation: false }),
            true
        );
    });

    it('does not block unrelated anime', () => {
        assert.equal(
            ReminkoDmca.isBlocked(
                { id: 20052991, slug: 'фрирен-тв-1-20052991', mal_id: 52991, type: 'anime' },
                { includeLocation: false }
            ),
            false
        );
    });

    it('strips playback sources', () => {
        const stripped = ReminkoDmca.stripPlaybackSources({
            id: 20063382,
            _kodik: { link: '//kodikplayer.com/serial/1', lastEpisode: 11 },
            _kodikLink: '//x'
        });
        assert.equal(stripped._kodik.link, undefined);
        assert.equal(stripped._kodikLink, undefined);
        assert.equal(stripped._kodik.lastEpisode, 11);
    });

    it('notice html contains exact legal text', () => {
        const html = ReminkoDmca.noticeHtml();
        assert.match(html, /Контент удалён по требованию правообладателя/);
        assert.match(html, /data-dmca-blocked="1"/);
        assert.doesNotMatch(html, /iframe/i);
    });
});
