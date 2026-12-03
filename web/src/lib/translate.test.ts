import { afterEach, describe, expect, it, vi } from 'vitest';
import { translateJapanese } from './translate';

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('translateJapanese', () => {
  it('uses the local DeepL proxy first', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ translation: 'Hello' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateJapanese('こんにちは')).resolves.toBe('Hello');
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/translate');
  });

  it('falls back to MyMemory when DeepL is unavailable', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/translate') return json({ error: 'not configured' }, 503);
      if (url.includes('mymemory')) {
        return json({ responseData: { translatedText: 'Hi there' } });
      }
      return json({}, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateJapanese('やあ')).resolves.toBe('Hi there');
  });

  it('falls back to Google when the other providers fail', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/translate') return json({}, 503);
      if (url.includes('mymemory')) return json({}, 500);
      if (url.includes('translate.googleapis.com')) {
        return json([[['Hello', 'こんにちは', null, null, 1]], null, 'ja']);
      }
      return json({}, 500);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateJapanese('おはよう')).resolves.toBe('Hello');
  });

  it('returns an empty string for empty input', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateJapanese('   ')).resolves.toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
