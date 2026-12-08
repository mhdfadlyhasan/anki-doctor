import { apiUrl } from './api';

const TIMEOUT_MS = 8000;
const cache = new Map<string, string>();
const inFlight = new Map<string, Promise<string>>();

type Provider = (text: string, signal: AbortSignal) => Promise<string | null>;

async function requestJson(
  url: string,
  init: RequestInit,
  signal: AbortSignal
): Promise<unknown> {
  const response = await fetch(url, { ...init, signal });
  if (!response.ok) throw new Error(`Translation failed (${response.status})`);
  return response.json();
}

async function viaLocalProxy(text: string, signal: AbortSignal): Promise<string | null> {
  const data = await requestJson(
    apiUrl('/api/translate'),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    },
    signal
  );
  const translation = (data as { translation?: unknown } | null)?.translation;
  return typeof translation === 'string' && translation.trim()
    ? translation.trim()
    : null;
}

async function viaMyMemory(text: string, signal: AbortSignal): Promise<string | null> {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
    text
  )}&langpair=ja%7Cen`;
  const data = (await requestJson(url, {}, signal)) as {
    responseData?: { translatedText?: unknown };
  } | null;
  const translated = data?.responseData?.translatedText;
  if (typeof translated !== 'string') return null;
  const clean = translated.trim();
  if (!clean || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(clean)) return null;
  return clean;
}

async function viaGoogle(text: string, signal: AbortSignal): Promise<string | null> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=en&dt=t&q=${encodeURIComponent(
    text
  )}`;
  const data = await requestJson(url, {}, signal);
  if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
  const result = (data[0] as unknown[])
    .map((segment) =>
      Array.isArray(segment) && typeof segment[0] === 'string' ? segment[0] : ''
    )
    .join('')
    .trim();
  return result || null;
}

const providers: Provider[] = [viaLocalProxy, viaMyMemory, viaGoogle];

async function attempt(
  provider: Provider,
  text: string,
  external?: AbortSignal
): Promise<string | null> {
  if (external?.aborted) return null;
  const controller = new AbortController();
  const abort = () => controller.abort();
  external?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await provider(text, controller.signal);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', abort);
  }
}

export async function translateJapanese(
  text: string,
  signal?: AbortSignal
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return '';

  const cached = cache.get(trimmed);
  if (cached) return cached;

  const pending = inFlight.get(trimmed);
  if (pending) return pending;

  const promise = (async () => {
    for (const provider of providers) {
      const result = await attempt(provider, trimmed, signal);
      if (result) {
        cache.set(trimmed, result);
        return result;
      }
    }
    return '';
  })();

  inFlight.set(trimmed, promise);
  try {
    return await promise;
  } finally {
    inFlight.delete(trimmed);
  }
}
