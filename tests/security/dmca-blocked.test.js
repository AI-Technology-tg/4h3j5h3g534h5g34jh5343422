'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const ReminkoDmca = require('../../scripts/dmca-blocked.js');

const BLOCKED_CASES = [
    {
        id: 20063382,
        slug: 'безжалостная-леди-ния-листон-20063382',
        mal_id: 63382,
        title: 'Безжалостная леди Ния Листон'
    },
    {
        id: 20065196,
        slug: 'безжалостная-леди-ния-листон-мини-аниме-20065196',
        mal_id: 65196,
        title: 'Безжалостная леди Ния Листон: Мини-аниме'
    },
    {
        id: 20062696,
        slug: 'полицейский-экстрасенс-тёдзё-20062696',
        mal_id: 62696,
        title: 'Полицейский-экстрасенс Тёдзё!'
    },
    {
        id: 20064084,
        slug: 'сильнейшая-ведьма-в-мире-стартовала-20064084',
        mal_id: 64084,
        title: 'Сильнейшая ведьма в мире стартовала'
    },
    {
        id: 20046569,
        slug: 'адский-рай-тв-1-20046569',
        mal_id: 46569,
        title: 'Адский рай [ТВ-1]'
    }
];

describe('ReminkoDmca', () => {
    for (const title of BLOCKED_CASES) {
        it(`blocks ${title.title} by catalog id`, () => {
            assert.equal(
                ReminkoDmca.isBlocked({ id: title.id, type: 'anime' }, { includeLocation: false }),
                true
            );
        });

        it(`blocks ${title.title} by slug`, () => {
            assert.equal(
                ReminkoDmca.isBlocked({ slug: title.slug, type: 'anime' }, { includeLocation: false }),
                true
            );
        });

        it(`blocks ${title.title} by mal_id`, () => {
            assert.equal(
                ReminkoDmca.isBlocked({ mal_id: title.mal_id, type: 'anime' }, { includeLocation: false }),
                true
            );
        });
    }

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

    it('exposes all five F6 titles in BLOCKED', () => {
        const ids = new Set();
        for (const entry of ReminkoDmca.BLOCKED) {
            for (const id of entry.ids || []) ids.add(Number(id));
        }
        for (const title of BLOCKED_CASES) {
            assert.equal(ids.has(title.id), true, `missing ${title.id}`);
        }
        assert.equal(ids.size, BLOCKED_CASES.length);
    });
});
