import { useEffect, useRef, useState } from 'react';
import { CardEditor } from './components/CardEditor';
import { CardQueue } from './components/CardQueue';
import { DeckTabs } from './components/DeckTabs';
import { useDeckLibrary } from './hooks/useDeckLibrary';
import { buildApkg, deckFileName, parseTags, shareOrDownloadApkg } from './lib/anki';
import { DEFAULT_DECK, emptyCard, type CardDraft } from './types';

type ToastKind = 'info' | 'error';

interface Toast {
  message: string;
  kind: ToastKind;
}

export default function App() {
  const library = useDeckLibrary();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);

  const activeDeck = library.activeDeck;
  const cards = activeDeck.cards;
  const activeId = activeDeck.id;
  const deckLabel = activeDeck.name.trim() || 'Untitled deck';

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    setEditingId(null);
    setEditorKey((key) => key + 1);
  }, [activeId]);

  const notify = (message: string, kind: ToastKind = 'info') => setToast({ message, kind });

  const editingCard = editingId ? cards.find((card) => card.id === editingId) : undefined;
  const initial = editingCard ?? emptyCard();

  const resetEditor = () => {
    setEditingId(null);
    setEditorKey((key) => key + 1);
  };

  const handleSaveCard = (card: CardDraft) => {
    const wasEditing = Boolean(editingCard);
    library.saveCard(card);
    resetEditor();
    notify(
      wasEditing
        ? `Updated “${card.word}”.`
        : `Added “${card.word}” to “${deckLabel}”. Remember to save the deck.`
    );
  };

  const handleEdit = (id: string) => {
    setEditingId(id);
    setEditorKey((key) => key + 1);
    window.setTimeout(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  };

  const handleRemove = (id: string) => {
    library.removeCard(id);
    if (editingId === id) resetEditor();
  };

  const handleClear = () => {
    if (cards.length === 0) return;
    if (!window.confirm('Remove all cards from this deck? This cannot be undone.')) return;
    library.clearCards();
    resetEditor();
    notify('Cleared the deck.');
  };

  const handleSaveDeck = () => {
    if (library.save()) {
      notify(`Saved “${deckLabel}” in this browser.`);
    } else {
      notify('Could not save — browser storage may be full.', 'error');
    }
  };

  const handleSelectDeck = (id: string) => {
    library.selectDeck(id);
  };

  const handleCreateDeck = () => {
    library.createDeck();
    notify('Created a new deck. Rename it on the right.');
  };

  const handleDeleteDeck = () => {
    const count = cards.length;
    const message =
      count > 0
        ? `Delete deck “${deckLabel}” and its ${count} card${count === 1 ? '' : 's'}?`
        : `Delete deck “${deckLabel}”?`;
    if (!window.confirm(message)) return;
    library.deleteDeck(activeId);
    notify('Deck deleted.');
  };

  const handleExport = async () => {
    if (cards.length === 0) {
      notify('Add at least one card before exporting.', 'error');
      return;
    }
    const deck = activeDeck.name.trim() || DEFAULT_DECK;
    library.save();
    setExporting(true);
    try {
      const blob = await buildApkg(cards, deck, parseTags(activeDeck.tags));
      const delivery = await shareOrDownloadApkg(blob, deckFileName(deck));
      if (delivery === 'cancelled') {
        notify('Export cancelled.');
      } else if (delivery === 'shared') {
        notify('Deck shared. On Android, save it to Downloads before opening in AnkiDroid.');
      } else {
        notify(
          `Exported ${cards.length} card${cards.length === 1 ? '' : 's'}. If Android shows a UTF-8 error, open it from Downloads instead of the chat app.`
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      notify(`Export failed — ${message}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100 text-gray-900">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-10">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-600">
              anki-doctor
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Card creator</h1>
            <p className="mt-1 max-w-2xl text-sm text-gray-600">
              Stack cards in named decks, paste images, pull example sentences from Tatoeba, then
              export a self-contained <span className="font-medium text-gray-800">.apkg</span>.
              Everything stays in your browser.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <span
              className={`h-2 w-2 rounded-full ${
                library.dirty ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
              aria-hidden="true"
            />
            {library.decks.length} deck{library.decks.length === 1 ? '' : 's'} · {cards.length}{' '}
            card{cards.length === 1 ? '' : 's'} · {library.dirty ? 'unsaved' : 'saved'}
          </div>
        </header>

        <div className="mb-5">
          <DeckTabs
            decks={library.decks}
            activeId={activeId}
            onSelect={handleSelectDeck}
            onCreate={handleCreateDeck}
          />
        </div>

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div ref={editorRef} className="scroll-mt-4">
            <CardEditor
              key={`${activeId}-${editingId ?? 'new'}-${editorKey}`}
              initial={initial}
              isEditing={Boolean(editingCard)}
              onSave={handleSaveCard}
              onCancel={resetEditor}
              onError={(message) => notify(message, 'error')}
            />
          </div>

          <CardQueue
            cards={cards}
            deckName={activeDeck.name}
            tags={activeDeck.tags}
            dirty={library.dirty}
            storageError={library.storageError}
            exporting={exporting}
            onDeckNameChange={library.renameDeck}
            onTagsChange={library.setTags}
            onEdit={handleEdit}
            onRemove={handleRemove}
            onClear={handleClear}
            onSave={handleSaveDeck}
            onExport={() => void handleExport()}
            onDeleteDeck={handleDeleteDeck}
          />
        </div>

        <footer className="mt-8 text-center text-[11px] text-gray-400">
          Exports the <span className="font-medium text-gray-500">JLPT Vocabulary v2</span> note
          type. Dictionary: JMDict (CC BY-SA) · Tatoeba sentences: CC BY 2.0 FR · images are
          embedded as media in the package.
        </footer>
      </div>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-medium shadow-lg ${
            toast.kind === 'error' ? 'bg-red-600 text-white' : 'bg-gray-900 text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
