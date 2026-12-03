import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, FormEvent } from 'react';
import type { CardDraft, MediaAttachment } from '../types';
import { escapeHtml } from '../lib/anki';
import {
  formatMeanings,
  lookupWord,
  type DictionaryEntry,
} from '../lib/dictionary';
import { attachmentFromBlob, attachFile, firstImageFromClipboard } from '../lib/media';
import {
  fetchTatoebaAudio,
  tatoebaAttribution,
  type TatoebaCandidate,
} from '../lib/tatoeba';
import { translateJapanese } from '../lib/translate';
import { AudioField } from './AudioField';
import { ImageDropzone } from './ImageDropzone';
import { TatoebaPicker } from './TatoebaPicker';

interface CardEditorProps {
  initial: CardDraft;
  isEditing: boolean;
  onSave: (card: CardDraft) => void;
  onCancel: () => void;
  onError: (message: string) => void;
}

const inputClass =
  'w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200';

interface LookupState {
  status: 'idle' | 'loading' | 'found' | 'missing';
  entry?: DictionaryEntry;
}

export function CardEditor({ initial, isEditing, onSave, onCancel, onError }: CardEditorProps) {
  const [card, setCard] = useState<CardDraft>(initial);
  const [selectedSentenceId, setSelectedSentenceId] = useState<number | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [translationLoading, setTranslationLoading] = useState(false);
  const [lookup, setLookup] = useState<LookupState>({ status: 'idle' });
  const pickedSentence = useRef<number | null>(null);
  const pendingTranslation = useRef<number | null>(null);
  const autoFilled = useRef({ kana: '', meaning: '' });
  const cardRef = useRef(card);
  cardRef.current = card;

  useEffect(() => {
    const word = card.word.trim();
    if (!word) {
      setLookup({ status: 'idle' });
      return;
    }

    setLookup({ status: 'loading' });
    const controller = new AbortController();
    const timer = setTimeout(() => {
      lookupWord(word, controller.signal)
        .then((entry) => {
          if (controller.signal.aborted) return;
          if (!entry) {
            setLookup({ status: 'missing' });
            return;
          }
          setLookup({ status: 'found', entry });

          const current = cardRef.current;
          const auto = autoFilled.current;
          const nextAuto = { ...auto };
          let kana = current.kana;
          let meaning = current.meaning;

          if (entry.reading && (!current.kana.trim() || current.kana === auto.kana)) {
            kana = entry.reading;
            nextAuto.kana = entry.reading;
          }
          const formatted = formatMeanings(entry.meanings);
          if (formatted && (!current.meaning.trim() || current.meaning === auto.meaning)) {
            meaning = formatted;
            nextAuto.meaning = formatted;
          }

          autoFilled.current = nextAuto;
          if (kana !== current.kana || meaning !== current.meaning) {
            setCard((prev) => ({ ...prev, kana, meaning }));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setLookup({ status: 'missing' });
        });
    }, 450);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [card.word]);

  const update = <K extends keyof CardDraft>(key: K, value: CardDraft[K]) => {
    setCard((prev) => ({ ...prev, [key]: value }));
  };

  const setImage = (image: MediaAttachment | undefined) => update('image', image);
  const setImageUrl = (imageUrl: string) => update('imageUrl', imageUrl);

  const attachImage = async (file: File) => {
    try {
      const attachment = await attachFile('image', file);
      setCard((prev) => ({ ...prev, image: attachment, imageUrl: '' }));
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not attach that image.');
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLFormElement>) => {
    const file = firstImageFromClipboard(event.clipboardData);
    if (!file) return;
    event.preventDefault();
    void attachImage(file);
  };

  const attachTatoebaAudio = async (
    candidate: TatoebaCandidate,
    sentenceRuby: string
  ) => {
    if (!candidate.audioId) {
      setAudioLoading(false);
      return;
    }
    setAudioLoading(true);
    try {
      const blob = await fetchTatoebaAudio(candidate.audioId);
      if (pickedSentence.current !== candidate.id) return;
      const attachment = await attachmentFromBlob(
        'audio',
        `tatoeba-${candidate.audioId}.mp3`,
        blob
      );
      setCard((prev) =>
        prev.sentenceRuby === sentenceRuby
          ? {
              ...prev,
              sentenceAudio: attachment,
              attribution: tatoebaAttribution(candidate, true),
            }
          : prev
      );
    } catch {
      if (pickedSentence.current === candidate.id) {
        onError('Sentence added, but its Tatoeba audio could not be downloaded.');
      }
    } finally {
      if (pickedSentence.current === candidate.id) setAudioLoading(false);
    }
  };

  const translatePicked = async (candidate: TatoebaCandidate, sentenceRuby: string) => {
    try {
      const translation = await translateJapanese(candidate.text);
      if (pendingTranslation.current !== candidate.id) return;
      if (translation) {
        setCard((prev) =>
          prev.sentenceRuby === sentenceRuby
            ? { ...prev, sentenceEN: translation }
            : prev
        );
      } else {
        onError('Could not translate this sentence — you can type it in.');
      }
    } finally {
      if (pendingTranslation.current === candidate.id) {
        pendingTranslation.current = null;
        setTranslationLoading(false);
      }
    }
  };

  const handlePickSentence = (candidate: TatoebaCandidate) => {
    pickedSentence.current = candidate.id;
    setSelectedSentenceId(candidate.id);
    const sentenceRuby = candidate.ruby || escapeHtml(candidate.text);
    pendingTranslation.current = candidate.translation ? null : candidate.id;
    setTranslationLoading(!candidate.translation);
    setCard((prev) => ({
      ...prev,
      sentenceRuby,
      sentenceEN: candidate.translation,
      sentenceAudio: undefined,
      attribution: tatoebaAttribution(candidate),
    }));
    void attachTatoebaAudio(candidate, sentenceRuby);
    if (!candidate.translation) void translatePicked(candidate, sentenceRuby);
  };

  const editSentence = (key: 'sentenceRuby' | 'sentenceEN', value: string) => {
    if (key === 'sentenceRuby') {
      pickedSentence.current = null;
      setSelectedSentenceId(null);
      setAudioLoading(false);
      pendingTranslation.current = null;
      setTranslationLoading(false);
    }
    if (key === 'sentenceEN') {
      pendingTranslation.current = null;
      setTranslationLoading(false);
    }
    update(key, value);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!card.word.trim()) {
      onError('Add a word before saving the card.');
      return;
    }
    onSave({
      ...card,
      word: card.word.trim(),
      kana: card.kana.trim(),
      meaning: card.meaning.trim(),
      imageUrl: card.imageUrl.trim(),
      sentenceRuby: card.sentenceRuby.trim(),
      sentenceEN: card.sentenceEN.trim(),
      attribution: card.attribution.trim(),
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      onPaste={handlePaste}
      className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900">
            {isEditing ? 'Edit card' : 'New card'}
          </h2>
          <p className="text-xs text-gray-500">
            Paste a screenshot anywhere in this form to attach it as the card image.
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700">
          JLPT Vocabulary v2
        </span>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
              Word <span className="text-red-500">*</span>
            </span>
            <input
              type="text"
              value={card.word}
              onChange={(event) => update('word', event.target.value)}
              placeholder="勉強"
              autoFocus
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
              Kana
            </span>
            <input
              type="text"
              value={card.kana}
              onChange={(event) => update('kana', event.target.value)}
              placeholder="べんきょう"
              className={inputClass}
            />
          </label>
        </div>

        <p className="min-h-[1rem] text-[11px]">
          {lookup.status === 'loading' && (
            <span className="text-gray-400">Looking up dictionary…</span>
          )}
          {lookup.status === 'found' && lookup.entry && (
            <span className="text-emerald-600">
              Dictionary: {lookup.entry.word}
              {lookup.entry.reading ? ` · ${lookup.entry.reading}` : ''}
              {lookup.entry.source === 'jlpt' ? ' · JLPT API' : ''}
            </span>
          )}
          {lookup.status === 'missing' && (
            <span className="text-gray-400">No dictionary entry — fill in manually.</span>
          )}
        </p>

        <label className="block">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
            Meaning
          </span>
          <textarea
            value={card.meaning}
            onChange={(event) => update('meaning', event.target.value)}
            rows={2}
            placeholder="study; diligence"
            className={inputClass}
          />
        </label>

        <div>
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
            Image
          </span>
          <ImageDropzone
            image={card.image}
            imageUrl={card.imageUrl}
            onChangeImage={setImage}
            onChangeUrl={setImageUrl}
            onError={onError}
          />
        </div>

        <div className="space-y-3 rounded-xl border border-gray-100 bg-gray-50/60 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-gray-500">
              Example sentence
            </span>
            <span className="text-[11px] text-gray-400">
              Type a word, then pick a Tatoeba sentence
            </span>
          </div>

          <TatoebaPicker
            word={card.word}
            selectedId={selectedSentenceId}
            onPick={handlePickSentence}
          />
          {audioLoading && (
            <p className="text-[11px] text-gray-400">Downloading Tatoeba audio…</p>
          )}
          {translationLoading && (
            <p className="text-[11px] text-gray-400">Translating sentence…</p>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
              Sentence (ruby / HTML allowed)
            </span>
            <textarea
              value={card.sentenceRuby}
              onChange={(event) => editSentence('sentenceRuby', event.target.value)}
              rows={2}
              placeholder="毎日<ruby>日本語<rt>にほんご</rt></ruby>を勉強します。"
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
              Sentence translation
            </span>
            <textarea
              value={card.sentenceEN}
              onChange={(event) => editSentence('sentenceEN', event.target.value)}
              rows={2}
              placeholder="I study Japanese every day."
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
              Attribution
            </span>
            <input
              type="text"
              value={card.attribution}
              onChange={(event) => update('attribution', event.target.value)}
              placeholder="Sentence: Tatoeba (CC BY 2.0 FR) · Audio: …"
              className={inputClass}
            />
          </label>
        </div>

        <details className="rounded-lg border border-gray-100 bg-gray-50/60 px-3 py-2">
          <summary className="cursor-pointer select-none text-xs font-medium text-gray-600">
            Audio (optional)
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <AudioField
              label="Word audio"
              media={card.wordAudio}
              onChange={(wordAudio) => update('wordAudio', wordAudio)}
              onError={onError}
            />
            <AudioField
              label="Sentence audio"
              media={card.sentenceAudio}
              onChange={(sentenceAudio) => update('sentenceAudio', sentenceAudio)}
              onError={onError}
            />
          </div>
        </details>
      </div>

      <div className="mt-5 flex items-center gap-2">
        <button
          type="submit"
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
        >
          {isEditing ? 'Save changes' : 'Add to deck'}
        </button>
        {isEditing && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
