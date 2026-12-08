# anki-doctor — Design

## Overview

`anki-doctor` is a local command-line tool for building and repairing Japanese Anki
cards. It has three jobs:

1. **Make a card** — turn a Japanese word/phrase into a complete Anki note using a
   local LLM (sentence + translation + reading).
2. **Find missing columns** — scan the user's Anki collection for notes that have
   empty fields, and (optionally) use the LLM to propose and write fills.
3. **Build an enriched deck** — take many words, enrich them from free data sources
   (Tatoeba sentences/audio, Janome readings/furigana, Edge-TTS audio, Wikimedia
   images picked in a local review page), and package everything into a single
   `.apkg` with media bundled.

Everything runs on the user's machine: the LLM is served by [Ollama](https://ollama.com),
single-note writes go through [AnkiConnect](https://ankiweb.net/shared/info/2055492159),
and decks are exported as `.apkg` import packages.

## Goals / non-goals

**Goals**

- Zero cloud dependency for the core; no API keys required (optional Pexels/Pixabay
  keys only if you opt into those image sources).
- No changes to the user's Anki schema for the `make` / `check` paths. Those writes go
  through AnkiConnect so Anki owns all invariants (checksums, card rows, sync state).
- Minimal dependencies: the core is Python stdlib only (`sqlite3`, `urllib`, `json`,
  `argparse`, `http.server`). Enrichment features are opt-in extras.
- Deterministic, real data where the LLM is weak: real example sentences, native audio,
  furigana, and images instead of hallucinated ones.

**Non-goals**

- Writing directly to `collection.anki2` (rejected due to schema-version mismatch
  between the PyPI `anki` package and the installed desktop app, plus corruption risk).
- Multi-note-type "make" auto-detection (the user targets a note type explicitly).
- Modifying existing note types. In particular `jp.takoboto+` has no image/audio
  fields; the media pipeline therefore targets a separate media-capable note type
  rather than altering the user's schema.
- A general cloud app. Browser surfaces default to local-only (`127.0.0.1`): the
  **image review** page and the **card creator** (`web/`). The card creator can also be
  published as a static GitHub Pages site; it keeps no server-side state or uploads,
  and only uses an optional stateless proxy for Tatoeba/DeepL.

## Architecture

```
┌─────────────┐     HTTP      ┌──────────────┐
│   CLI       │──────────────▶│   Ollama     │  (127.0.0.1:11434)
│ __main__.py │               │  llama3.2:3b │
└──────┬──────┘               └──────────────┘
       │
       │  SQLite (read-only)     ┌────────────────────────┐
       ├────────────────────────▶│ collection.anki2       │  scanning only
       │                         └────────────────────────┘
       │  HTTP                   ┌────────────────────────┐
       ├────────────────────────▶│ AnkiConnect (Anki app) │  (127.0.0.1:8765)
       │                         └────────────────────────┘
       │  HTTPS (urllib)         ┌────────────────────────┐
       ├────────────────────────▶│ Tatoeba / Wikipedia /  │  enrichment sources
       │                         │ Wikimedia              │
       │                         └────────────────────────┘
       │  optional deps          ┌────────────────────────┐
       └────────────────────────▶│ Janome / Edge-TTS /    │  reading, audio
                                 │ genanki / ddgs         │  media, .apkg
                                 └────────────────────────┘

  cache/  ── resumable JSONL records, audio, image candidates, selections
  out/    ── built .apkg files
```

The **card creator** is a separate static frontend (`web/`, Vite + React + TypeScript).
It builds `.apkg` files entirely in the browser with `anki-apkg-export` + `sql.js`
(WASM). Locally the Python side serves `web/dist` over stdlib `http.server` and proxies
Tatoeba so the browser has no CORS issues; on GitHub Pages the optional Cloudflare
Worker in `workers/api-proxy.js` provides the same routes, selected with
`VITE_API_BASE`. Decks live in `localStorage` and are saved explicitly. Images pasted
into the form (clipboard screenshots, drag/drop, file upload) and Tatoeba native audio
become media entries inside the package, so exports work offline after import.

### Modules

- `ankidoctor/__main__.py` — argparse CLI, wires the subcommands together.
- `ankidoctor/ollama.py` — thin wrapper over Ollama's `/api/chat`, `format=json`.
- `ankidoctor/anki.py` — two concerns:
  - AnkiConnect client (`addNote`, `updateNoteFields`, `modelFieldNames`).
  - Read-only SQLite scanner (`scan_notes`) that reports empty fields.
- `ankidoctor/prompt.py` — prompt builders + defensive JSON extraction.

Enrichment modules (new):

- `ankidoctor/cache.py` — project-local cache paths, atomic writes, resumable JSONL
  record log (later lines win), SIGINT handling, record keys.
- `ankidoctor/words.py` — load the word set from positional args, a words file (one per
  line), or a CSV (`expression,reading,meaning[,level,tags]`); dedupe; normalize.
- `ankidoctor/tokenize.py` — Janome wrapper: kana reading, `<ruby>` furigana, target-word
  bolding, sentence/word matching. (extra: `janome`)
- `ankidoctor/tatoeba.py` — Japanese example sentence + English translation + native
  audio lookup/download via `urllib` (no `requests`).
- `ankidoctor/tts.py` — Edge-TTS synthesis for word / sentence audio, sha1-cached.
  (extra: `edge-tts`)
- `ankidoctor/images.py` — image search planning (English/Japanese/both), sources with
  ddgs-first fallback, download/cache, selection helpers. (extra: `ddgs` for that source)
- `ankidoctor/review.py` — local `http.server` review page for picking images.
- `ankidoctor/apkg.py` — genanki model for the media deck + multi-note `.apkg` builder
  with bundled media. (extra: `genanki`)
- `ankidoctor/enrich.py` — maps a cached word record onto the target note type's fields,
  with LLM fallbacks for meaning and sentence/translation when sources are missing.
- `ankidoctor/web.py` — stdlib `http.server` wrapper that serves `web/dist` for
  `python -m ankidoctor web`, plus same-origin proxies for Tatoeba
  (`/api/tatoeba/search`, `/api/tatoeba/audio/<id>`) and DeepL (`/api/translate`,
  keyed by `DEEPL_API_KEY`) to avoid browser CORS/key exposure.

Web card creator (separate frontend, not imported by the Python core):

- `web/` — Vite + React + TypeScript single-page app. Manual card entry, a local
  **deck library** (`localStorage`: create/rename/switch/save/delete decks) with an
  explicit Save action, clipboard/drag-drop image paste, Tatoeba sentence search, and
  in-browser `.apkg` export. Reuses the `JLPT Vocabulary v2` model id/fields and the
  jlpt-decks prototype templates/CSS so imports merge with the installed note type.
  `web/src/lib/anki.ts` holds the model, field mapping, media collection, and export;
  `web/src/lib/tatoeba.ts` normalizes Tatoeba results (English translation, ruby HTML,
  native audio), keeps untranslated Japanese sentences, and merges the audio and plain
  Japanese searches with audio-bearing sentences listed first;
  `web/src/lib/dictionary.ts` auto-fills Kana + Meaning from a bundled JMDict common
  dictionary (`web/public/dict/jmdict-common.json`, ~22k entries) with deconjugation and
  a JLPT Vocab API fallback; `web/src/hooks/useDeckLibrary.ts` persists the deck library
  and migrates the old single-deck `v1` state. Romaji has no UI. When a bundled image is
  present, the `Romaji` field carries a hidden `<img src="…">` reference: Anki's APKG
  importer copies only media referenced from note fields, not from template
  substitutions, so the visible `Image` filename alone would not import the file.

## Dependencies

The core remains stdlib-only. Enrichment is an optional extra:

```toml
[project.optional-dependencies]
enrich = ["genanki>=0.13", "janome>=0.5", "edge-tts>=6.1", "ddgs>=9"]
```

Install with `pip install -e ".[enrich]"`. Each extra is imported lazily; a missing
extra produces a clear message guiding the user to install the extra rather than a
stack trace. Tatoeba and Wikipedia/Wikimedia are reached with stdlib `urllib`, not
`requests`.

The web card creator is also optional: Node/npm is needed only to build its static
assets once (`cd web && npm install && npm run build`). The Python runtime stays
stdlib-only and just serves the resulting `web/dist` directory. DeepL translation is
opt-in via the `DEEPL_API_KEY` environment variable (free keys ending in `:fx` select
the free endpoint); without it the browser falls back to MyMemory/Google.

## Anki data model notes

These are the facts the scanner relies on (schema version 18, Anki 25.x):

- `notes` — one row per note. `mid` is the note type id; `flds` is all field values
  joined by `\x1f` (0x1f, unit separator); `sfld`/`csum` are derived from the first field.
- `notetypes` — `id`, `name`, `config` (JSON, but stored compressed in newer Anki).
- `fields` — `ntid`, `ord`, `name` (the "columns" of a note type).
- `cards` — generated from the note type's templates; we never create these directly.

Because `notetypes.config` is stored compressed, the scanner reads field names from the
dedicated `fields` table instead of parsing `config`. Note: ordering notetype rows by
`name` in SQLite fails without Anki's `unicase` collation; sort in Python instead.

### Media deck note type: `JLPT Vocabulary v2`

The batch media deck targets the note type `JLPT Vocabulary v2`, whose id equals
`int(sha1(b"jlpt-vocabulary-model-v2").hexdigest()[:8], 16)` = `3334116364`. This is the
same model the `jlpt-decks` prototype used, and it is already present in the user's
collection. Because the id matches, a genanki `.apkg` built with the identical model
definition merges into the existing note type on import instead of creating a duplicate.

Fields (order matters):

```
Word, Kana, Romaji, Meaning, Image, WordAudio,
SentenceRuby, SentenceEN, SentenceAudio, Attribution
```

The model definition (fields, front/back templates, CSS, template name `Recognition`)
is reused verbatim from the prototype so the imported model matches the installed one.
An `.apkg` is an **import package**, not a direct write to `collection.anki2`; the
corruption non-goal still holds.

`jp.takoboto+` (fields: `Japanese, Reading, Meaning, Note, Sentence, SentenceMeaning,
Link`) has **no image or audio fields**, so it is out of scope for the media pipeline.
`make` and `check` keep using whatever note type the user targets.

## Caching & output layout

Everything stays inside the project directory (mirroring the prototype), gitignored:

```
cache/
  words/<name>.jsonl         resumable records (one JSON per line; later lines win)
  audio/                     native Tatoeba audio + Edge-TTS audio (mp3)
  images/candidates/<hash>/  downloaded candidate images per word
  images/selections.json     review picks keyed by "expression\treading"
out/
  <name>.apkg                built deck(s)
```

Writes are atomic (`.part` file then replace). The word record log doubles as an update
log: appending an updated record for an existing key supersedes the earlier one, so
`fetch`, `tts`, and image selection are all resumable and Ctrl+C-safe.

## Commands

### `make <word>`

1. `get_field_names` (AnkiConnect) fetches the target note type's fields.
2. `make_card_prompt` derives a per-field instruction from each field name
   (`describe_field`) and asks the model for a JSON object keyed by those fields.
3. `parse_json` extracts the object (tolerates markdown fences / stray prose).
4. `find_duplicate` checks the note against Anki's duplicate rule (`canAddNotes`);
   if an equivalent note already exists, its fields are printed and nothing is
   written (the command exits non-zero).
5. `add_note` inserts the note into the target deck.
6. With `--dry-run`, prints the prepared fields and deck without writing anything.

### `check [--suggest] [--apply]`

1. `scan_notes` opens the collection read-only (`mode=ro`) and yields notes with at
   least one empty field, grouped info per note type.
2. Without flags: just report. With `--suggest`: for each missing field, send the note's
   populated fields + the empty field name to the model and print the proposed fill.
3. With `--apply`: after suggesting, `update_note_fields` writes fills back via
   AnkiConnect (so Anki recomputes `sfld`/`csum` and updates sync state safely).

### `fetch [WORDS...] [--words-file F] [--csv F] [--limit N] [--delay S]`

Gather text + native audio for each word (no TTS):

1. Resolve reading: from CSV if provided, else Janome `reading_of`.
2. Resolve meaning: from CSV if provided, else the LLM.
3. `tatoeba.pick` finds a short Japanese example sentence containing the word, its
   English translation, and native audio id (if any); download the audio.
4. If no sentence is found, record the word as `no_sentence` (a later LLM fallback can
   fill it).
5. Append the record to `cache/words/<name>.jsonl`. Already-cached words are skipped.

### `tts [--word-audio] [--sentence-audio] [--only-missing]`

Fill missing audio with Edge-TTS. Default (no flags) synthesizes both word and
sentence audio; existing audio is skipped unless forced. Updated records are appended.

### `images [...]`

1. Plan queries: English meaning and/or the Japanese word (`--query-lang both|en|ja`),
   with optional `--query-prefix` / `--query-suffix`.
2. Search sources in order. `ddgs` is tried first, then it falls back to
   Wikipedia/Wikimedia when ddgs is blocked/empty. `--source wikipedia|wikimedia|pexels|pixabay`
   selects a specific source; Pexels/Pixabay require `PEXELS_API_KEY` / `PIXABAY_API_KEY`.
3. Download candidates (per-host throttling, 429 backoff, skip-on-media-429) into
   `cache/images/candidates/<hash>/` and record the candidate list.
4. Resumable: words with existing candidates are skipped unless `--refetch`. `--nouns-only`
   restricts to nouns. Progress is cached so Ctrl+C is safe.

### `review [--port 8765] [--no-browser]`

Serve a local `http.server` page listing words that have image candidates. The user
clicks a thumbnail or presses `1–9` to pick, `s` to skip, arrows to navigate, or pastes
an image URL to add it. Picks are written atomically to `cache/images/selections.json`.
Together with `web`, this is one of the two local browser surfaces.

### `web [--port 8766] [--no-browser]`

Serve the built card-creator page (`web/dist`) on `127.0.0.1`. The page manages a
library of named decks (create/rename/switch/delete, explicit **Save deck**), stages
cards in the active deck, and exports one `.apkg` in-browser. Cards accept
paste/drag/upload images (⌘V/Ctrl+V attaches a clipboard screenshot). Typing a word
auto-searches Tatoeba with native-audio sentences first; untranslated Japanese results
are still shown. Picking a sentence fills `SentenceRuby` (ruby HTML when available) and
`Attribution`, downloads native audio into `SentenceAudio` when present, and fills
`SentenceEN` from Tatoeba or translates it on pick (DeepL when `DEEPL_API_KEY` is set,
else MyMemory → Google Translate). Each result links to its Tatoeba page
(`/en/sentences/show/<id>`); the picker header links the word's Tatoeba search page
(`/en/sentences/search?query=…&from=jpn&to=eng`). Typing a word also looks it up in JMDict and fills empty
Kana/Meaning fields (manual edits are preserved); Romaji is left blank. Images/audio
are bundled as media; the `Image` field stores the media filename and the template
wraps it in `<img>`.

The Python server relays Tatoeba requests same-origin. `npm run dev` mirrors that with
a Vite proxy. Requires a one-time `cd web && npm install && npm run build`; the command
prints that instruction if `web/dist` is missing. For a static GitHub Pages deployment,
`.github/workflows/deploy-web.yml` builds `web/` with `VITE_API_BASE` pointing at the
`workers/api-proxy.js` Cloudflare Worker, which adds CORS for Tatoeba search/audio and
keeps the DeepL key server-side; unset, all `web/src/lib/api.ts` URLs fall back to
same-origin `/api/...`. On mobile, export uses the Web Share
API with a `File` typed `application/apkg` (falling back to a download); the UI warns
that AnkiDroid must import from Downloads, not directly from a chat app.

### `build [WORDS...] [--words-file F] [--csv F] [--out out/<name>.apkg] [--level n5|n4]`

Assemble one `.apkg` containing **many** notes:

1. Load word records from the cache.
2. Apply image picks from `selections.json`.
3. Map each record to the `JLPT Vocabulary v2` fields (see mapping below).
4. Collect media (native/TTS audio, picked images) and build the package with
   `genanki`, writing `out/<name>.apkg` with tags `jlpt`, `jlpt::<level>` (when given).

## Field mapping (media deck)

| Field          | Source                                                              |
| -------------- | ------------------------------------------------------------------- |
| `Word`         | the word / expression                                               |
| `Kana`         | CSV reading, else Janome reading                                    |
| `Romaji`       | blank (no reliable source)                                          |
| `Meaning`      | CSV meaning, else LLM                                               |
| `Image`        | review pick (filename referenced from bundled media), else blank    |
| `WordAudio`    | Edge-TTS of the word                                                |
| `SentenceRuby` | `<ruby>` + target-bold rendering of the sentence                    |
| `SentenceEN`   | Tatoeba translation, else LLM                                       |
| `SentenceAudio`| native Tatoeba audio if available, else Edge-TTS of the sentence    |
| `Attribution`  | source credits (Tatoeba CC BY 2.0 FR / author, Wikimedia, Edge TTS) |

Media files must be referenced by note-field HTML (`<img src="filename">`,
`[sound:filename]`) for Anki's package importer to copy them; template substitutions
alone are not enough. The web creator stores the filename in `Image` for the template
and adds a hidden `<img>` reference in `Romaji` when the image is bundled.

## Prompting strategy

- Single shared `SYSTEM_PROMPT` forces a strict JSON-only response, and requests are sent
  with Ollama's `format=json` so the model is steered toward valid JSON.
- `make` asks for all fields at once (the model fills the ones it can), deriving an
  instruction for each *actual* field name via `describe_field`. Unknown field names
  fall back to a generic instruction, so any note type works.
- `suggest_fill` asks for exactly one missing field, conditioned on the note's existing
  content — this keeps context small and relevance high.
- Enrichment prefers real data over the LLM: the LLM is only asked for meaning and for
  sentence/translation **fallbacks** when Tatoeba has no suitable example. Deterministic
  sources (Janome reading, Tatoeba, TTS, images) are filled without the model.
- `parse_json` is defensive: strips code fences, falls back to the first `{...}`/`[...]`
  block, and finally to the raw string so the CLI never crashes on a malformed reply.

## Safety & failure modes

| Failure                         | Handling                                                              |
| ------------------------------- | --------------------------------------------------------------------- |
| Ollama not running              | `OllamaError` with a clear message                                    |
| Anki/AnkiConnect not running    | `AnkiConnectError` with a clear message                               |
| Model returns non-JSON          | `parse_json` fallback; `make` exits non-zero, `check` prints raw text |
| Duplicate note exists           | `find_duplicate` reports the existing note and exits non-zero; no write |
| Unknown note type               | `scan_notes` raises `ValueError`                                      |
| Collection schema mismatch      | scanner is read-only; writes are always via AnkiConnect / `.apkg`     |
| Missing optional extra          | clear "install anki-doctor[enrich]" message; command aborts cleanly   |
| Tatoeba unavailable / no match  | record `no_sentence`; LLM fills sentence/translation later            |
| ddgs blocked/empty              | automatically fall back to Wikipedia/Wikimedia                         |
| Image host rate-limits (429)    | throttle + backoff; skip the image; progress saved                    |
| `.apkg` model drift             | model id/fields asserted in tests to match `JLPT Vocabulary v2`       |
| Interrupted mid-run (Ctrl+C)    | finish current word, save, exit; rerun to resume                      |
| `web` build missing             | clear "cd web && npm install && npm run build" message; exits cleanly |
| Image too large for localStorage| attachments capped at 10 MB; warning shown if storage write fails     |
| Unsaved web deck                | explicit Save + amber "unsaved" state + `beforeunload` warning        |
| Tatoeba search/audio fails      | picker shows a retry; sentence can still be typed manually            |
| Pages build has no `API_BASE`   | `/api/...` calls 404; set the worker URL so Tatoeba/audio work        |
| Sentence translation fails      | MyMemory/Google fallbacks; fields stay manually editable              |
| DeepL key missing               | `/api/translate` returns 503; browser uses fallback providers         |
| Dictionary load/lookup fails    | JLPT API fallback, then "no entry"; fields stay manually editable     |
| Android opens `.apkg` from chat  | export as `application/apkg`, offer share sheet, and tell the user to save to Downloads/import via AnkiDroid (known AnkiDroid text/plain intent bug) |

## Tests

Stdlib `unittest`, no network, extras guarded with `skipUnless`:

- `cache` — record keys, JSONL latest-wins, atomic writes, selections round-trip.
- `words` — parse positional/file/CSV input, dedupe, affix handling.
- `tokenize` — katakana→hiragana, reading, ruby target bolding, word matching
  (skip if Janome absent).
- `images` — English-term cleanup, query planning (en/ja/both), ddgs→Wikipedia
  fallback via monkeypatched finders (no network).
- `apkg` — field assembly, attribution, media set; assert model id `3334116364` and the
  `JLPT Vocabulary v2` field order (skip if genanki absent).
- `enrich` — record→fields mapping and LLM fallback behavior with stubbed model calls.
- `web` (Python) — `dist_dir()` location, missing-build message, `web` subcommand args,
  Tatoeba search URL building, audio-id path validation.
- `web/` (Vitest) — model id/field order, HTML escaping, image/audio field mapping
  (attachment wins over URL), hidden Romaji media reference for bundled images, tag
  parsing, deck filenames; Tatoeba
  normalization (including untranslated results), audio-first search with plain fallback,
  dedupe, attribution, source links; dictionary lookup by word/reading, deconjugation,
  JLPT API fallback, meaning formatting; translation provider order and fallbacks
  (`npm test`).

## Phasing

1. **Text → `.apkg`**: `cache`, `words`, `apkg`, `build` (text from words/CSV + LLM, no
   media) and their tests.
2. **Images**: `images`, `review`, wiring media into `build`, and tests.
3. **Full enrichment**: `tokenize`, `tatoeba`, `tts`, `fetch` / `tts` commands, wire the
   enrichment mapping, and tests.
4. **Web card creator**: manual queue + clipboard image paste + in-browser `.apkg`
   export (`web/`), served by `python -m ankidoctor web`.

## Future work

- `--model` flag already exists; swap `llama3.2:3b` for `qwen2.5:7b` (better Japanese).
- Batch `check --suggest` requests or dedupe identical missing-field contexts.
- Config file (`~/.config/anki-doctor.toml`) for deck, note type, and model defaults.
- CSV input carrying romaji / pitch / level to fill more media-deck fields.
