import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  mergeCandidates,
  normalizeTatoeba,
  searchTatoeba,
  tatoebaAttribution,
  tatoebaSearchUrl,
  tatoebaSentenceUrl,
} from './tatoeba';

const raw = {
  results: [
    {
      id: 1,
      lang: 'jpn',
      lang_tag: 'ja',
      text: '勉強します。',
      license: 'CC BY 2.0 FR',
      audios: [{ id: 99, author: 'CVjpn17' }],
      transcriptions: [
        {
          type: 'altscript',
          html: '<ruby>勉強<rp>（</rp><rt>べんきょう</rt><rp>）</rp></ruby>します。',
        },
      ],
      translations: [[{ lang: 'eng', text: 'I will study.' }]],
    },
    {
      id: 2,
      lang: 'jpn',
      text: '翻訳がない。',
      translations: [],
    },
    {
      id: 3,
      lang: 'eng',
      text: 'not Japanese',
      translations: [[{ lang: 'eng', text: 'skip me' }]],
    },
    {
      id: 4,
      lang: 'jpn',
      text: '勉強します。',
      translations: [[{ lang: 'eng', text: 'duplicate' }]],
    },
  ],
};

describe('normalizeTatoeba', () => {
  it('keeps Japanese sentences even without a translation, dedupes, skips non-Japanese', () => {
    const candidates = normalizeTatoeba(raw);
    expect(candidates).toHaveLength(2);
    expect(candidates[0]).toMatchObject({
      id: 1,
      text: '勉強します。',
      translation: 'I will study.',
      audioId: 99,
      audioAuthor: 'CVjpn17',
      license: 'CC BY 2.0 FR',
    });
    expect(candidates[0].ruby).toContain('<ruby>');
    expect(candidates[1]).toMatchObject({
      id: 2,
      text: '翻訳がない。',
      translation: '',
      audioId: undefined,
    });
  });

  it('tolerates malformed payloads', () => {
    expect(normalizeTatoeba(null)).toEqual([]);
    expect(normalizeTatoeba({ results: 'nope' })).toEqual([]);
  });
});

function sentence(id: number, text: string, audio?: number) {
  return {
    id,
    lang: 'jpn',
    text,
    translations: [[{ lang: 'eng', text: `translation ${id}` }]],
    audios: audio ? [{ id: audio, author: 'someone' }] : [],
  };
}

describe('searchTatoeba', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('prefers audio results, then tops up from the plain search', async () => {
    const audioRaw = { results: [sentence(1, '一つ', 11), sentence(2, '二つ', 12)] };
    const plainRaw = { results: [sentence(2, '二つ', 12), sentence(3, '三つ')] };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(audioRaw), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(plainRaw), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchTatoeba('数');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstUrl = decodeURIComponent(String(fetchMock.mock.calls[0][0]));
    expect(firstUrl).toContain('has_audio=yes');
    expect(firstUrl).toContain('from=jpn');
    expect(firstUrl).not.toContain('to=eng');
    expect(String(fetchMock.mock.calls[1][0])).not.toContain('has_audio');
    expect(results.map((item) => item.id)).toEqual([1, 2, 3]);
  });

  it('always merges the plain search and lists audio sentences first', async () => {
    const audioRaw = {
      results: [sentence(1, '一つ', 11), sentence(2, '二つ', 12)],
    };
    const plainRaw = {
      results: [sentence(3, '三つ'), sentence(4, '四つ', 14), sentence(2, '二つ', 12)],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(audioRaw), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(plainRaw), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchTatoeba('数');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).not.toContain('has_audio');
    expect(results.map((item) => item.id)).toEqual([1, 2, 4, 3]);
  });

  it('returns results when only one of the two searches succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 500 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: [sentence(5, '五つ')] }), { status: 200 })
      );
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchTatoeba('数');

    expect(results.map((item) => item.id)).toEqual([5]);
  });
});

describe('mergeCandidates', () => {
  it('dedupes by id and keeps the first list first', () => {
    const a = normalizeTatoeba({ results: [sentence(1, 'a', 10)] });
    const b = normalizeTatoeba({ results: [sentence(1, 'a', 10), sentence(2, 'b')] });
    expect(mergeCandidates(a, b).map((item) => item.id)).toEqual([1, 2]);
  });
});

describe('tatoeba links', () => {
  it('links a sentence to its show page', () => {
    expect(tatoebaSentenceUrl(10930331)).toBe(
      'https://tatoeba.org/en/sentences/show/10930331'
    );
  });

  it('links a word to the English search page', () => {
    const url = new URL(tatoebaSearchUrl('勉強'));
    expect(url.origin + url.pathname).toBe('https://tatoeba.org/en/sentences/search');
    expect(url.searchParams.get('query')).toBe('勉強');
    expect(url.searchParams.get('from')).toBe('jpn');
    expect(url.searchParams.get('to')).toBe('eng');
  });
});

describe('tatoebaAttribution', () => {
  const candidate = normalizeTatoeba(raw)[0];

  it('credits Tatoeba and the license', () => {
    expect(tatoebaAttribution(candidate)).toBe('Sentence: Tatoeba (CC BY 2.0 FR)');
  });

  it('adds the audio author when audio is attached', () => {
    expect(tatoebaAttribution(candidate, true)).toBe(
      'Sentence: Tatoeba (CC BY 2.0 FR) · Audio: Tatoeba — CVjpn17'
    );
  });
});
