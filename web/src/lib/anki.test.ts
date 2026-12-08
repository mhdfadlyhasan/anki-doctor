import { describe, expect, it } from 'vitest';
import type { CardDraft, MediaAttachment } from '../types';
import {
  FIELD_NAMES,
  MODEL_ID,
  buildFields,
  deckFileName,
  parseTags,
} from './anki';

const image: MediaAttachment = {
  filename: 'ankidoctor-image-1.png',
  dataUrl: 'data:image/png;base64,AA==',
  mime: 'image/png',
};

const audio: MediaAttachment = {
  filename: 'ankidoctor-audio-1.mp3',
  dataUrl: 'data:audio/mpeg;base64,AA==',
  mime: 'audio/mpeg',
};

function card(overrides: Partial<CardDraft> = {}): CardDraft {
  return {
    id: 'card-1',
    word: '勉強',
    kana: 'べんきょう',
    meaning: 'study',
    imageUrl: '',
    sentenceRuby: '',
    sentenceEN: '',
    attribution: '',
    ...overrides,
  };
}

describe('model definition', () => {
  it('matches the JLPT Vocabulary v2 prototype', () => {
    expect(MODEL_ID).toBe(3334116364);
    expect([...FIELD_NAMES]).toEqual([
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
    ]);
  });
});

describe('buildFields', () => {
  it('escapes user text but keeps sentence ruby HTML', () => {
    const fields = buildFields(
      card({
        word: 'a<b>',
        meaning: 'line one\nline two',
        sentenceRuby: '<ruby>日本<rt>にほん</rt></ruby>',
      })
    );
    expect(fields.Word).toBe('a&lt;b&gt;');
    expect(fields.Romaji).toBe('');
    expect(fields.Meaning).toBe('line one<br>line two');
    expect(fields.SentenceRuby).toBe('<ruby>日本<rt>にほん</rt></ruby>');
  });

  it('references bundled media by filename and audio as [sound:]', () => {
    const fields = buildFields(
      card({ image, wordAudio: audio, sentenceAudio: audio })
    );
    expect(fields.Image).toBe(image.filename);
    expect(fields.Romaji).toBe(
      `<img src="${image.filename}" style="display:none" alt="">`
    );
    expect(fields.WordAudio).toBe(`[sound:${audio.filename}]`);
    expect(fields.SentenceAudio).toBe(`[sound:${audio.filename}]`);
  });

  it('does not add a hidden media reference for an external image URL', () => {
    const fields = buildFields(card({ imageUrl: 'https://example.com/a.png' }));
    expect(fields.Romaji).toBe('');
  });

  it('uses an external image URL only when no pasted image exists', () => {
    expect(buildFields(card({ imageUrl: 'https://example.com/a.png?a=1&b=2' })).Image).toBe(
      'https://example.com/a.png?a=1&amp;b=2'
    );
    expect(buildFields(card({ image, imageUrl: 'https://example.com/a.png' })).Image).toBe(
      image.filename
    );
  });
});

describe('helpers', () => {
  it('splits and dedupes tags', () => {
    expect(parseTags(' jlpt::n5, anki-doctor  jlpt::n5 ')).toEqual([
      'jlpt::n5',
      'anki-doctor',
    ]);
  });

  it('slugs deck filenames with a date stamp', () => {
    expect(deckFileName('JLPT::Vocabulary')).toMatch(/^jlpt-vocabulary-\d{4}-\d{2}-\d{2}\.apkg$/);
    expect(deckFileName('  ')).toMatch(/^anki-doctor-\d{4}-\d{2}-\d{2}\.apkg$/);
  });
});
