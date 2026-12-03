import { useEffect, useState } from 'react';
import {
  DEFAULT_DECK,
  DEFAULT_TAGS,
  newId,
  type CardDraft,
  type SavedDeck,
} from '../types';

const STORAGE_KEY = 'anki-doctor.web.v2';
const LEGACY_KEY = 'anki-doctor.web.v1';

interface PersistedState {
  version: 2;
  decks: SavedDeck[];
  activeId: string;
}

function isMedia(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const media = value as Record<string, unknown>;
  return (
    typeof media.filename === 'string' &&
    typeof media.dataUrl === 'string' &&
    typeof media.mime === 'string'
  );
}

function toCard(value: unknown): CardDraft | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || typeof raw.word !== 'string') return null;

  const text = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string) : '');
  const media = (key: string) =>
    isMedia(raw[key]) ? (raw[key] as CardDraft['image']) : undefined;

  return {
    id: raw.id,
    word: raw.word,
    kana: text('kana'),
    meaning: text('meaning'),
    image: media('image'),
    imageUrl: text('imageUrl'),
    wordAudio: media('wordAudio'),
    sentenceRuby: text('sentenceRuby'),
    sentenceEN: text('sentenceEN'),
    sentenceAudio: media('sentenceAudio'),
    attribution: text('attribution'),
  };
}

function toDeck(value: unknown): SavedDeck | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  const now = Date.now();
  return {
    id: raw.id,
    name: raw.name,
    tags: typeof raw.tags === 'string' ? raw.tags : DEFAULT_TAGS,
    cards: Array.isArray(raw.cards)
      ? raw.cards.map(toCard).filter((card): card is CardDraft => card !== null)
      : [],
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
  };
}

export function makeDeck(name: string, tags = DEFAULT_TAGS): SavedDeck {
  const now = Date.now();
  return { id: newId(), name, tags, cards: [], createdAt: now, updatedAt: now };
}

function serialize(decks: SavedDeck[], activeId: string): string {
  const state: PersistedState = { version: 2, decks, activeId };
  return JSON.stringify(state);
}

interface Loaded {
  decks: SavedDeck[];
  activeId: string;
  /** True when the data came from the old single-deck format or nowhere. */
  dirty: boolean;
}

function loadState(): Loaded {
  const fallback = (): Loaded => {
    const deck = makeDeck(DEFAULT_DECK);
    return { decks: [deck], activeId: deck.id, dirty: false };
  };
  if (typeof window === 'undefined') return fallback();

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const decks = Array.isArray(parsed.decks)
        ? parsed.decks.map(toDeck).filter((deck): deck is SavedDeck => deck !== null)
        : [];
      if (decks.length > 0) {
        const activeId = decks.some((deck) => deck.id === parsed.activeId)
          ? (parsed.activeId as string)
          : decks[0].id;
        return { decks, activeId, dirty: false };
      }
    }

    const legacy = window.localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as Record<string, unknown>;
      const cards = Array.isArray(parsed.cards)
        ? parsed.cards.map(toCard).filter((card): card is CardDraft => card !== null)
        : [];
      const name =
        typeof parsed.deckName === 'string' && parsed.deckName.trim()
          ? parsed.deckName
          : DEFAULT_DECK;
      const deck = makeDeck(name, typeof parsed.tags === 'string' ? parsed.tags : DEFAULT_TAGS);
      deck.cards = cards;
      return { decks: [deck], activeId: deck.id, dirty: true };
    }
  } catch {
    return fallback();
  }
  return fallback();
}

export interface DeckLibrary {
  decks: SavedDeck[];
  activeDeck: SavedDeck;
  dirty: boolean;
  storageError: string | null;
  selectDeck: (id: string) => void;
  createDeck: () => void;
  deleteDeck: (id: string) => void;
  renameDeck: (name: string) => void;
  setTags: (tags: string) => void;
  saveCard: (card: CardDraft) => void;
  removeCard: (id: string) => void;
  clearCards: () => void;
  save: () => boolean;
}

function freshDeckName(decks: SavedDeck[]): string {
  const base = 'Untitled deck';
  if (!decks.some((deck) => deck.name === base)) return base;
  let n = 2;
  while (decks.some((deck) => deck.name === `${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

export function useDeckLibrary(): DeckLibrary {
  const [initial] = useState(loadState);
  const [decks, setDecks] = useState<SavedDeck[]>(initial.decks);
  const [activeId, setActiveId] = useState(initial.activeId);
  const [revision, setRevision] = useState(0);
  const [savedRevision, setSavedRevision] = useState(initial.dirty ? -1 : 0);
  const [storageError, setStorageError] = useState<string | null>(null);

  const activeDeck = decks.find((deck) => deck.id === activeId) ?? decks[0];
  const dirty = revision !== savedRevision;

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const markDirty = () => setRevision((value) => value + 1);

  const updateActive = (update: (deck: SavedDeck) => SavedDeck) => {
    setDecks((prev) =>
      prev.map((deck) =>
        deck.id === activeId ? { ...update(deck), updatedAt: Date.now() } : deck
      )
    );
    markDirty();
  };

  const selectDeck = (id: string) => {
    if (id === activeId) return;
    setActiveId(id);
    markDirty();
  };

  const createDeck = () => {
    const deck = makeDeck(freshDeckName(decks));
    setDecks((prev) => [...prev, deck]);
    setActiveId(deck.id);
    markDirty();
  };

  const deleteDeck = (id: string) => {
    const index = decks.findIndex((deck) => deck.id === id);
    if (index === -1) return;
    let remaining = decks.filter((deck) => deck.id !== id);
    let nextActive = activeId;
    if (remaining.length === 0) {
      const deck = makeDeck(freshDeckName(decks));
      remaining = [deck];
      nextActive = deck.id;
    } else if (activeId === id) {
      nextActive = remaining[Math.min(index, remaining.length - 1)].id;
    }
    setDecks(remaining);
    setActiveId(nextActive);
    markDirty();
  };

  const renameDeck = (name: string) => updateActive((deck) => ({ ...deck, name }));
  const setTags = (tags: string) => updateActive((deck) => ({ ...deck, tags }));

  const saveCard = (card: CardDraft) =>
    updateActive((deck) => {
      const index = deck.cards.findIndex((item) => item.id === card.id);
      const cards =
        index === -1
          ? [...deck.cards, card]
          : deck.cards.map((item) => (item.id === card.id ? card : item));
      return { ...deck, cards };
    });

  const removeCard = (id: string) =>
    updateActive((deck) => ({ ...deck, cards: deck.cards.filter((card) => card.id !== id) }));

  const clearCards = () => updateActive((deck) => ({ ...deck, cards: [] }));

  const save = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, serialize(decks, activeId));
      window.localStorage.removeItem(LEGACY_KEY);
      setSavedRevision(revision);
      setStorageError(null);
      return true;
    } catch {
      setStorageError(
        'Could not save to this browser (storage may be full). Export soon or remove large images.'
      );
      return false;
    }
  };

  return {
    decks,
    activeDeck,
    dirty,
    storageError,
    selectDeck,
    createDeck,
    deleteDeck,
    renameDeck,
    setTags,
    saveCard,
    removeCard,
    clearCards,
    save,
  };
}
