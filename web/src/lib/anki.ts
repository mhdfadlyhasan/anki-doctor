import type { CardDraft, MediaAttachment } from '../types';
import { dataUrlToBlob } from './media';

export const MODEL_NAME = 'JLPT Vocabulary v2';

// int(sha1(b"jlpt-vocabulary-model-v2").hexdigest()[:8], 16), identical to the
// prototype model so an import merges into an existing "JLPT Vocabulary v2".
export const MODEL_ID = 3334116364;

export const FIELD_NAMES = [
  'Word',
  'Kana',
  'Romaji',
  'Meaning',
  'Image',
  'WordAudio',
  'SentenceRuby',
  'SentenceEN',
  'SentenceAudio',
  'Attribution',
] as const;

export type FieldName = (typeof FIELD_NAMES)[number];

// Templates and CSS are reused verbatim from the jlpt-decks prototype
// (jlpt_decks/apkg.py) so the exported note type matches the installed one.
export const FRONT = '<div class="word">{{Word}}</div>\n{{WordAudio}}';

export const BACK = `<div class="kana">{{Kana}}<span class="romaji">{{Romaji}}</span></div>
<div class="meaning">{{Meaning}}</div>
{{#Image}}<div class="image"><img src="{{Image}}" alt=""></div>{{/Image}}
<hr id="answer">
{{#SentenceRuby}}<div class="sentence">{{SentenceRuby}}</div>{{/SentenceRuby}}
{{#SentenceEN}}<div class="sentence-en">{{SentenceEN}}</div>{{/SentenceEN}}
{{SentenceAudio}}
<div class="links"><a href="https://jisho.org/search/{{Word}}">Jisho</a> <span class="dot">·</span> <a href="https://www.weblio.jp/content/{{Word}}">Weblio</a></div>
{{#Attribution}}<div class="attr">{{Attribution}}</div>{{/Attribution}}`;

export const CARD_CSS = `.card {
  font-family: 'Noto Sans JP', 'Hiragino Sans', 'Yu Gothic', sans-serif;
  font-size: 22px;
  line-height: 1.6;
  text-align: center;
  color: #1f2937;
  background: #f9fafb;
  padding: 16px;
}
.word { font-size: 88px; line-height: 1.2; }
.kana { margin-top: 12px; font-size: 1.5em; }
.romaji { margin-left: 8px; font-size: 0.6em; color: #9ca3af; }
.meaning { margin-top: 10px; font-size: 1.2em; font-weight: 600; }
.image { margin-top: 12px; }
.image img { max-width: 100%; max-height: 320px; border-radius: 8px; }
ruby rt { font-size: 0.5em; color: #6b7280; }
.sentence { margin-top: 18px; font-size: 1.7em; }
.sentence-en { margin-top: 8px; color: #4b5563; }
.links { margin-top: 16px; font-size: 0.8em; }
.links a { color: #2563eb; text-decoration: none; }
.dot { color: #9ca3af; }
.attr { margin-top: 10px; font-size: 0.65em; color: #9ca3af; }
.nightMode .card, .card.nightMode { color: #e5e7eb; background: #1f2937; }
.nightMode ruby rt, .card.nightMode ruby rt { color: #9ca3af; }
.nightMode .sentence-en, .card.nightMode .sentence-en,
.nightMode .attr, .card.nightMode .attr { color: #9ca3af; }`;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function withLineBreaks(value: string): string {
  return escapeHtml(value).replace(/\n/g, '<br>');
}

function imageField(card: CardDraft): string {
  if (card.image) return card.image.filename;
  const url = card.imageUrl.trim();
  return url ? escapeHtml(url) : '';
}

function audioField(media?: MediaAttachment): string {
  return media ? `[sound:${media.filename}]` : '';
}

function mediaReference(card: CardDraft): string {
  if (!card.image) return '';
  const filename = escapeHtml(card.image.filename);
  return `<img src="${filename}" style="display:none" alt="">`;
}

export function buildFields(card: CardDraft): Record<FieldName, string> {
  return {
    Word: escapeHtml(card.word.trim()),
    Kana: escapeHtml(card.kana.trim()),
    Romaji: mediaReference(card),
    Meaning: withLineBreaks(card.meaning.trim()),
    Image: imageField(card),
    WordAudio: audioField(card.wordAudio),
    // SentenceRuby is intentionally not escaped: it accepts <ruby> HTML.
    SentenceRuby: card.sentenceRuby.trim(),
    SentenceEN: withLineBreaks(card.sentenceEN.trim()),
    SentenceAudio: audioField(card.sentenceAudio),
    Attribution: withLineBreaks(card.attribution.trim()),
  };
}

export function parseTags(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[\s,]+/)
        .map((tag) => tag.trim())
        .filter(Boolean)
    )
  );
}

function collectMedia(cards: CardDraft[]): MediaAttachment[] {
  const seen = new Set<string>();
  const media: MediaAttachment[] = [];
  for (const card of cards) {
    for (const attachment of [card.image, card.wordAudio, card.sentenceAudio]) {
      if (!attachment || seen.has(attachment.filename)) continue;
      seen.add(attachment.filename);
      media.push(attachment);
    }
  }
  return media;
}

export async function buildApkg(
  cards: CardDraft[],
  deckName: string,
  tags: string[]
): Promise<Blob> {
  if (cards.length === 0) throw new Error('Add at least one card first.');

  const [{ default: AnkiExport }, { default: initSqlJs }, wasm] = await Promise.all([
    import('anki-apkg-export'),
    import('sql.js'),
    import('sql.js/dist/sql-wasm-browser.wasm?url'),
  ]);

  const sql = await initSqlJs({
    locateFile: () => wasm.default,
    useOldExtensionFunctions: true,
  });
  const apkg = await AnkiExport.create(deckName, {
    sql,
    // Passing the model to create() keeps the package from also bundling the
    // exporter's default "Basic" note type.
    model: {
      id: MODEL_ID,
      name: MODEL_NAME,
      fields: [...FIELD_NAMES],
      sortField: 'Word',
      css: CARD_CSS,
      templates: [
        {
          name: 'Recognition',
          questionFormat: FRONT,
          answerFormat: BACK,
          requiredFields: ['Word'],
        },
      ],
    },
  });

  try {
    const modelId = apkg.topModelId;

    for (const media of collectMedia(cards)) {
      apkg.addMedia(media.filename, dataUrlToBlob(media.dataUrl));
    }

    apkg.addNotes(
      cards.map((card) => ({
        fields: buildFields(card),
        noteId: card.id,
        tags,
        deck: deckName,
        modelId,
      }))
    );

    const blob = await apkg.save({ type: 'blob' });
    return new Blob([blob], { type: 'application/apkg' });
  } finally {
    apkg.close();
  }
}

function slug(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'anki-doctor'
  );
}

export function deckFileName(deckName: string): string {
  const date = new Date().toISOString().slice(0, 10);
  return `${slug(deckName)}-${date}.apkg`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ExportDelivery = 'shared' | 'downloaded' | 'cancelled';

function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export async function shareOrDownloadApkg(
  blob: Blob,
  filename: string
): Promise<ExportDelivery> {
  const file = new File([blob], filename, { type: 'application/apkg' });
  const nav = navigator as Navigator & { canShare?: (data?: ShareData) => boolean };

  if (
    isMobileDevice() &&
    typeof nav.share === 'function' &&
    nav.canShare?.({ files: [file] })
  ) {
    try {
      await nav.share({ files: [file], title: 'anki-doctor deck' });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled';
      }
      downloadBlob(blob, filename);
      return 'downloaded';
    }
  }

  downloadBlob(blob, filename);
  return 'downloaded';
}
