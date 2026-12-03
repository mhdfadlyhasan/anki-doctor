export interface MediaAttachment {
  /** Plain filename stored inside the .apkg media bundle. */
  filename: string;
  /** Data URL used for previews and for rebuilding the media blob on export. */
  dataUrl: string;
  mime: string;
}

export interface CardDraft {
  id: string;
  word: string;
  kana: string;
  meaning: string;
  image?: MediaAttachment;
  imageUrl: string;
  wordAudio?: MediaAttachment;
  sentenceRuby: string;
  sentenceEN: string;
  sentenceAudio?: MediaAttachment;
  attribution: string;
}

export interface SavedDeck {
  id: string;
  name: string;
  tags: string;
  cards: CardDraft[];
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_DECK = 'JLPT::Vocabulary';
export const DEFAULT_TAGS = 'anki-doctor';

export function newId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function emptyCard(): CardDraft {
  return {
    id: newId(),
    word: '',
    kana: '',
    meaning: '',
    imageUrl: '',
    sentenceRuby: '',
    sentenceEN: '',
    attribution: '',
  };
}
