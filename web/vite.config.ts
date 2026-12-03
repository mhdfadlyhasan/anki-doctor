import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const DEEPL_FREE_URL = 'https://api-free.deepl.com/v2/translate';
const DEEPL_PRO_URL = 'https://api.deepl.com/v2/translate';

function deeplDevProxy(key: string): Plugin {
  return {
    name: 'anki-doctor-deepl-dev-proxy',
    configureServer(server) {
      server.middlewares.use('/api/translate', async (req, res) => {
        const send = (status: number, payload: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(payload));
        };

        if (req.method !== 'POST') {
          send(405, { error: 'method not allowed' });
          return;
        }

        let raw = '';
        for await (const chunk of req) raw += chunk;

        let text = '';
        try {
          text = String((JSON.parse(raw) as { text?: unknown }).text ?? '').trim();
        } catch {
          text = '';
        }
        if (!text || text.length > 5000) {
          send(400, { error: 'invalid text' });
          return;
        }
        if (!key) {
          send(503, { error: 'DeepL is not configured (set DEEPL_API_KEY)' });
          return;
        }

        const endpoint = key.endsWith(':fx') ? DEEPL_FREE_URL : DEEPL_PRO_URL;
        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `DeepL-Auth-Key ${key}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
              text,
              source_lang: 'JA',
              target_lang: 'EN-US',
            }),
          });
          if (!response.ok) throw new Error(String(response.status));
          const data = (await response.json()) as {
            translations?: { text?: unknown }[];
          };
          const translation = data.translations?.[0]?.text;
          if (typeof translation !== 'string' || !translation.trim()) {
            throw new Error('empty translation');
          }
          send(200, { translation: translation.trim(), provider: 'deepl' });
        } catch {
          send(502, { error: 'DeepL request failed' });
        }
      });
    },
  };
}

// Relative base so the build can be served from the local `anki-doctor web`
// command (or opened from any static file server) without path assumptions.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const deeplKey = (process.env.DEEPL_API_KEY || env.DEEPL_API_KEY || '').trim();

  return {
    plugins: [react(), deeplDevProxy(deeplKey)],
    base: './',
    // `python -m ankidoctor web` proxies Tatoeba for the built app; mirror that
    // during `npm run dev` so the browser never has to deal with CORS.
    server: {
      proxy: {
        '/api/tatoeba/search': {
          target: 'https://tatoeba.org',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/tatoeba\/search/, '/en/api_v0/search'),
        },
        '/api/tatoeba/audio': {
          target: 'https://tatoeba.org',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/tatoeba\/audio/, '/en/audio/download'),
        },
      },
    },
  };
});
