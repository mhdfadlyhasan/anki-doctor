import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatMeanings, lookupWord } from './dictionary';

const dictionary = {
  勉強: { word: '勉強', reading: 'べんきょう', meanings: ['study', 'diligence'] },
  食べる: { word: '食べる', reading: 'たべる', meanings: ['to eat'] },
};

function respond(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = decodeURIComponent(String(input));
      if (url.includes('jmdict-common.json')) return respond(dictionary);
      if (url.includes('未知')) {
        return respond({
          words: [{ word: '未知', furigana: 'みち', meaning: 'unknown; mystery' }],
        });
      }
      return respond({ words: [] });
    })
  );
});

afterEach(() => vi.unstubAllGlobals());

describe('lookupWord', () => {
  it('finds an entry by word and by reading', async () => {
    await expect(lookupWord('勉強')).resolves.toMatchObject({
      word: '勉強',
      reading: 'べんきょう',
      source: 'jmdict',
    });
    await expect(lookupWord('べんきょう')).resolves.toMatchObject({ word: '勉強' });
  });

  it('deconjugates potential forms', async () => {
    await expect(lookupWord('食べられる')).resolves.toMatchObject({ word: '食べる' });
  });

  it('falls back to the JLPT API for unknown words', async () => {
    await expect(lookupWord('未知')).resolves.toMatchObject({
      word: '未知',
      reading: 'みち',
      meanings: ['unknown', 'mystery'],
      source: 'jlpt',
    });
  });

  it('returns null for an empty query', async () => {
    await expect(lookupWord('   ')).resolves.toBeNull();
  });
});

describe('formatMeanings', () => {
  it('limits and joins senses', () => {
    expect(formatMeanings(['a', 'b', 'c', 'd'])).toBe('a; b; c');
    expect(formatMeanings(['a'], 1)).toBe('a');
  });
});
