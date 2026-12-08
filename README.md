# anki-doctor

Generate Anki cards with a local LLM, and find/fill missing note fields — all running locally.

## What it does

1. **`make`** — give it a Japanese word or phrase; a local model (Ollama) writes the
   reading, meaning, and an example sentence + translation, then adds a card to Anki.
2. **`check`** — scans your Anki collection for notes with empty fields ("missing
   columns") and, optionally, asks the model to suggest what belongs there and writes
   it back.

## Prerequisites

- Anki desktop running, with the [AnkiConnect](https://ankiweb.net/shared/info/2055492159) add-on installed
  (Tools → Add-ons → Get Add-ons → code `2055492159`).
- [Ollama](https://ollama.com) running with a model pulled, e.g. `ollama pull llama3.2:3b`.

## Usage

```sh
# create a card for 勉強
python -m ankidoctor make 勉強

# target a specific deck / note type / model
python -m ankidoctor make 勉強 --deck "Japanese" --notetype "Basic+" --model qwen2.5:7b

# list notes with empty fields
python -m ankidoctor check

# AI proposes fills for each missing field
python -m ankidoctor check --suggest

# ...and writes them back into Anki
python -m ankidoctor check --apply
```

## Web card creator (optional)

A local page for stacking cards into named decks and exporting a `.apkg`, with
clipboard image paste and Tatoeba example sentences. Everything stays in the browser;
images and audio are embedded as media in the package.

```sh
cd web && npm install && npm run build   # one-time build (needs Node)
cd ..
python -m ankidoctor web                  # opens http://127.0.0.1:8766
```

What you can do:

- **Decks** — create, switch, rename, save (explicitly), and delete decks. Decks are
  stored in `localStorage`; cards belong to the active deck.
- **Images** — paste a screenshot anywhere in the form (⌘V / Ctrl+V), drag/drop, choose
  a file, or use an image URL. Pasted/uploaded images are bundled into the `.apkg`.
- **Tatoeba** — start typing a word; Japanese sentences appear automatically, with
  native-audio sentences ranked first. Pick one to fill the sentence (with ruby when
  available), attribution, and native audio. Sentences without an English translation
  are translated on pick.
- **Dictionary autofill** — the Kana reading and Meaning fill from the bundled JMDict
  common dictionary (~22k entries), with the JLPT Vocab API as a fallback for unknown
  words. Romaji is no longer collected; its model field is exported blank.

Translation uses DeepL when configured (`DEEPL_API_KEY` on the Python server or dev
server), and falls back to MyMemory → Google Translate otherwise. For the built app:

```sh
DEEPL_API_KEY=your-key python -m ankidoctor web
```

For `npm run dev`, put `DEEPL_API_KEY=...` in `web/.env.local` or export it in the shell.
Free DeepL keys (ending in `:fx`) use the free API endpoint automatically.

### Android / AnkiDroid import

If AnkiDroid shows `500: Failed to read … stream did not contain valid UTF-8`, the file
was probably opened directly from WhatsApp/Telegram. Android hands AnkiDroid a
`text/plain` intent, so it tries CSV import instead of the package importer. Save the
`.apkg` to **Downloads** first, then open it from AnkiDroid (⋮ → Import) or a file
manager. The package itself is valid; this is a known AnkiDroid bug
([#21430](https://github.com/ankidroid/Anki-Android/issues/21430)), and a future
AnkiDroid update may remove the workaround. On mobile, the export button uses the
system share sheet with an `application/apkg` type, which helps some apps preserve the
correct file type.

For UI development, run `cd web && npm run dev` instead (its dev server proxies Tatoeba
too). Fields map onto the `JLPT Vocabulary v2` note type. Dictionary data: JMDict
(CC BY-SA).

### Deploy the web card creator on GitHub Pages

The card creator is a static app, but Tatoeba does not send CORS headers and the DeepL
key must stay server-side. Both are fronted by the small proxy in
`workers/api-proxy.js` (Cloudflare Worker), so the page can run on Pages without the
Python server.

1. Deploy the worker and set its secret:

   ```sh
   cd workers
   npx wrangler deploy api-proxy.js --name anki-doctor-api
   npx wrangler secret put DEEPL_API_KEY   # optional; without it, MyMemory/Google fall back

   # Optional: lock the proxy to your Pages origin.
   npx wrangler secret put ALLOWED_ORIGIN   # e.g. https://<user>.github.io
   ```

2. In the repository, add an Actions variable `API_BASE` pointing at the worker origin
   (e.g. `https://anki-doctor-api.<account>.workers.dev`).
3. Enable **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Push to `main`. `.github/workflows/deploy-web.yml` builds `web/` with
   `VITE_API_BASE=$API_BASE` and publishes it at `https://<user>.github.io/anki-doctor/`.

Unset `VITE_API_BASE` in a local build and everything falls back to same-origin
`/api/...`, which `python -m ankidoctor web` and `npm run dev` already provide.

## Project layout

```
ankidoctor/
  __main__.py   CLI entry point (make / check / web)
  ollama.py     local LLM client (Ollama HTTP API)
  anki.py       AnkiConnect client + read-only SQLite scanner
  prompt.py     prompt builders + JSON parsing
  web.py        serves the built card creator (stdlib http.server)
web/            Vite + React + TS card creator (in-browser .apkg export)
docs/DESIGN.md  architecture and design notes
```

See `docs/DESIGN.md` for details.
