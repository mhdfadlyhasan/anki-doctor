import type { CardDraft } from '../types';
import { parseTags } from '../lib/anki';

interface CardQueueProps {
  cards: CardDraft[];
  deckName: string;
  tags: string;
  dirty: boolean;
  storageError: string | null;
  exporting: boolean;
  onDeckNameChange: (value: string) => void;
  onTagsChange: (value: string) => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onSave: () => void;
  onExport: () => void;
  onDeleteDeck: () => void;
}

const inputClass =
  'w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200';

export function CardQueue({
  cards,
  deckName,
  tags,
  dirty,
  storageError,
  exporting,
  onDeckNameChange,
  onTagsChange,
  onEdit,
  onRemove,
  onClear,
  onSave,
  onExport,
  onDeleteDeck,
}: CardQueueProps) {
  const parsedTags = parseTags(tags);

  return (
    <aside className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div>
        <h2 className="text-lg font-bold text-gray-900">Deck</h2>
        <p className="text-xs text-gray-500">
          {cards.length} card{cards.length === 1 ? '' : 's'} ·{' '}
          <span className={dirty ? 'font-medium text-amber-600' : 'text-emerald-600'}>
            {dirty ? 'unsaved changes' : 'saved'}
          </span>
        </p>
      </div>

      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
            Deck name (rename)
          </span>
          <input
            type="text"
            value={deckName}
            onChange={(event) => onDeckNameChange(event.target.value)}
            placeholder="JLPT::Vocabulary"
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
            Tags
          </span>
          <input
            type="text"
            value={tags}
            onChange={(event) => onTagsChange(event.target.value)}
            placeholder="anki-doctor, jlpt::n5"
            className={inputClass}
          />
          {parsedTags.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-1">
              {parsedTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600"
                >
                  {tag}
                </span>
              ))}
            </span>
          )}
        </label>
      </div>

      <div className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">
        {cards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 px-4 py-8 text-center text-sm text-gray-400">
            No cards yet. Fill the form and use <span className="font-medium">Add to deck</span>.
          </div>
        ) : (
          cards.map((card, index) => (
            <CardRow
              key={card.id}
              card={card}
              index={index}
              onEdit={() => onEdit(card.id)}
              onRemove={() => onRemove(card.id)}
            />
          ))
        )}
      </div>

      {storageError && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          {storageError}
        </p>
      )}

      <div className="space-y-2">
        <button
          type="button"
          onClick={onSave}
          disabled={!dirty}
          className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-default disabled:bg-emerald-100 disabled:text-emerald-700"
        >
          {dirty ? 'Save deck' : 'All changes saved'}
        </button>
        <button
          type="button"
          onClick={onExport}
          disabled={cards.length === 0 || exporting}
          className="w-full rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {exporting
            ? 'Building .apkg…'
            : `Export ${cards.length || ''} card${cards.length === 1 ? '' : 's'} (.apkg)`}
        </button>
        <p className="text-center text-[10px] text-gray-400">
          Save keeps the deck in this browser. Export downloads the .apkg.
        </p>
        <button
          type="button"
          onClick={onClear}
          disabled={cards.length === 0}
          className="w-full rounded-lg px-4 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Clear all cards
        </button>
      </div>

      <div className="flex items-center justify-between border-t border-gray-100 pt-3">
        <details className="text-[11px] text-gray-500">
          <summary className="cursor-pointer select-none text-gray-600 hover:text-gray-800">
            Importing
          </summary>
          <div className="mt-2 space-y-2">
            <p className="rounded-lg bg-gray-50 p-3">
              In Anki, open <span className="font-medium">File → Import</span> and pick the
              downloaded <span className="font-medium">.apkg</span>. Do not unzip it. Images and
              audio are bundled inside the package.
            </p>
            <p className="rounded-lg bg-amber-50 p-3 text-amber-800">
              Android/AnkiDroid: opening the .apkg directly from WhatsApp or Telegram can fail
              with <span className="font-medium">“stream did not contain valid UTF-8”</span>.
              Save it to <span className="font-medium">Downloads</span> first, then import it
              from AnkiDroid (⋮ → Import) or the Files app. This is a known AnkiDroid
              share-intent bug, not a problem with the package.
            </p>
          </div>
        </details>
        <button
          type="button"
          onClick={onDeleteDeck}
          className="shrink-0 text-[11px] text-red-500 hover:text-red-700"
        >
          Delete deck
        </button>
      </div>
    </aside>
  );
}

interface CardRowProps {
  card: CardDraft;
  index: number;
  onEdit: () => void;
  onRemove: () => void;
}

function CardRow({ card, index, onEdit, onRemove }: CardRowProps) {
  const preview = card.image?.dataUrl ?? card.imageUrl.trim();

  return (
    <div className="flex items-start gap-3 rounded-xl border border-gray-100 bg-gray-50/60 p-2">
      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white text-lg text-gray-300 ring-1 ring-gray-100">
        {preview ? (
          <img src={preview} alt="" className="h-full w-full object-cover" />
        ) : (
          card.word.slice(0, 2) || index + 1
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-gray-900">{card.word || 'Untitled'}</p>
        {card.kana && (
          <p className="truncate text-[11px] text-gray-500">{card.kana}</p>
        )}
        {card.meaning && (
          <p className="mt-0.5 line-clamp-2 text-[11px] text-gray-600">{card.meaning}</p>
        )}
        {card.sentenceEN && (
          <p className="mt-0.5 line-clamp-1 text-[11px] italic text-gray-400">
            {card.sentenceEN}
          </p>
        )}
        <div className="mt-1 flex gap-2 text-[11px]">
          <button
            type="button"
            onClick={onEdit}
            className="text-indigo-600 hover:text-indigo-800"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="text-red-600 hover:text-red-800"
          >
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}
