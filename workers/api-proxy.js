// Cloudflare Worker that lets the static web card creator reach Tatoeba and
// DeepL from a GitHub Pages origin. Tatoeba does not send CORS headers, and the
// DeepL key must stay server-side, so both are proxied here.
//
// Routes (mirror `ankidoctor/web.py`):
//   GET  /api/tatoeba/search?query=…&from=jpn&has_audio=yes
//   GET  /api/tatoeba/audio/<id>
//   POST /api/translate  { text }

const TATOEBA_SEARCH_URL = 'https://tatoeba.org/en/api_v0/search';
const TATOEBA_AUDIO_URL = 'https://tatoeba.org/en/audio/download/';
const DEEPL_FREE_ENDPOINT = 'https://api-free.deepl.com/v2/translate';
const DEEPL_PRO_ENDPOINT = 'https://api.deepl.com/v2/translate';
const USER_AGENT = 'anki-doctor-web/0.1 (personal study card creator)';
const MAX_QUERY_LENGTH = 120;
const MAX_TEXT_LENGTH = 5000;

function corsHeaders(request, allowedOrigin) {
  const origin = request.headers.get('Origin') || '';
  let allowOrigin = '*';
  if (allowedOrigin && allowedOrigin !== '*') {
    allowOrigin = origin === allowedOrigin ? origin : '';
  }
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowOrigin) headers['Access-Control-Allow-Origin'] = allowOrigin;
  return headers;
}

function json(payload, status, headers) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function handleSearch(request, headers) {
  const params = new URL(request.url).searchParams;
  const term = (params.get('query') || '').trim();
  if (!term) return json({ error: 'missing query' }, 400, headers);
  if (term.length > MAX_QUERY_LENGTH) return json({ error: 'query too long' }, 400, headers);

  const query = new URLSearchParams({
    from: 'jpn',
    query: term,
    orphans: 'no',
    unapproved: 'no',
    sort: 'relevance',
  });
  const hasAudio = ['1', 'yes', 'true'].includes(
    (params.get('has_audio') || '').toLowerCase()
  );
  if (hasAudio) query.set('has_audio', 'yes');

  let response;
  try {
    response = await fetch(`${TATOEBA_SEARCH_URL}?${query}`, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
  } catch {
    return json({ error: 'Tatoeba search failed' }, 502, headers);
  }
  if (!response.ok) {
    return json({ error: `Tatoeba search failed (${response.status})` }, 502, headers);
  }

  return new Response(await response.text(), {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function handleAudio(audioId, headers) {
  let response;
  try {
    response = await fetch(`${TATOEBA_AUDIO_URL}${audioId}`, {
      headers: { Accept: 'audio/*', 'User-Agent': USER_AGENT },
    });
  } catch {
    return json({ error: 'Tatoeba audio failed' }, 502, headers);
  }
  if (!response.ok) {
    return json({ error: `Tatoeba audio failed (${response.status})` }, 502, headers);
  }

  return new Response(response.body, {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': response.headers.get('Content-Type') || 'audio/mpeg',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}

async function handleTranslate(request, env, headers) {
  if (!env.DEEPL_API_KEY) {
    return json({ error: 'DeepL is not configured' }, 503, headers);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid json' }, 400, headers);
  }

  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return json({ error: 'missing text' }, 400, headers);
  if (text.length > MAX_TEXT_LENGTH) return json({ error: 'text too long' }, 400, headers);

  const endpoint = env.DEEPL_API_KEY.endsWith(':fx')
    ? DEEPL_FREE_ENDPOINT
    : DEEPL_PRO_ENDPOINT;

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `DeepL-Auth-Key ${env.DEEPL_API_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        text,
        source_lang: 'JA',
        target_lang: 'EN-US',
      }),
    });
  } catch {
    return json({ error: 'DeepL request failed' }, 502, headers);
  }
  if (!response.ok) {
    return json({ error: `DeepL error (${response.status})` }, 502, headers);
  }

  const data = await response.json().catch(() => null);
  const translation = data?.translations?.[0]?.text;
  if (typeof translation !== 'string' || !translation.trim()) {
    return json({ error: 'Unexpected DeepL response' }, 502, headers);
  }

  return json({ translation: translation.trim(), provider: 'deepl' }, 200, headers);
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request, env.ALLOWED_ORIGIN);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== '*') {
      const origin = request.headers.get('Origin') || '';
      if (origin !== env.ALLOWED_ORIGIN) {
        return json({ error: 'Origin not allowed' }, 403, headers);
      }
    }

    const { pathname } = new URL(request.url);

    if (request.method === 'GET' && pathname === '/api/tatoeba/search') {
      return handleSearch(request, headers);
    }

    if (request.method === 'GET' && pathname.startsWith('/api/tatoeba/audio/')) {
      const audioId = pathname.slice('/api/tatoeba/audio/'.length).replace(/\/+$/, '');
      if (!/^\d+$/.test(audioId)) {
        return json({ error: 'invalid audio id' }, 400, headers);
      }
      return handleAudio(audioId, headers);
    }

    if (request.method === 'POST' && pathname === '/api/translate') {
      return handleTranslate(request, env, headers);
    }

    return json({ error: 'Not found' }, 404, headers);
  },
};
