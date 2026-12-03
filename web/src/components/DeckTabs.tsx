import type { SavedDeck } from '../types';

interface DeckTabsProps {
  decks: SavedDeck[];
  activeId: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

export function DeckTabs({ decks, activeId, onSelect, onCreate }: DeckTabsProps) {
  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1">
      <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.15em] text-gray-400">
        Decks
      </span>
      {decks.map((deck) => {
        const active = deck.id === activeId;
        return (
          <button
            key={deck.id}
            type="button"
            onClick={() => onSelect(deck.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              active
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50'
            }`}
          >
            <span className="max-w-[12rem] truncate">{deck.name.trim() || 'Untitled deck'}</span>
            <span
              className={`rounded-full px-1.5 text-[10px] ${
                active ? 'bg-indigo-100 text-indigo-600' : 'bg-gray-100 text-gray-400'
              }`}
            >
              {deck.cards.length}
            </span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={onCreate}
        className="shrink-0 rounded-full border border-dashed border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-500 transition hover:border-indigo-300 hover:text-indigo-600"
      >
        + New deck
      </button>
    </div>
  );
}
