// The decks on the page, and the changes a person makes to them. Every copy of a card (in the answer, in the expanded
// view) reads the same deck, each change can be undone, and a changed deck is kept in this browser: localStorage
// `ds.decks.v1`, a map from the card's id to the changed story, the oldest dropped after twelve.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { isLookId, type DeckStory, type StorySlide } from '../../../../packages/platform-core/src/models/deck';

const STORE_KEY = 'ds.decks.v1';
const KEPT = 12;
const KEPT_CHARS = 400_000;
const STEPS = 100;

/** Where the slides of a card went: their ids in the other deck, and the slide they took the place of. */
export interface Placed {
  ids: string[];
  instead?: StorySlide;
}

interface Kept {
  at: number;
  /** What the deck was made from: a card that now says something else starts again. */
  from: string;
  story?: DeckStory;
  /** The slides of this card were put in another deck. */
  placed?: Placed;
}

interface Deck {
  /** The card's id and the mark of what it was made from, so two cards never share a deck by accident. */
  key: string;
  id: string;
  from: string;
  first: DeckStory;
  story: DeckStory;
  past: DeckStory[];
  future: DeckStory[];
  /** Typing in one field is one step back, however many pauses it had. */
  merging?: string;
  placed?: Placed;
  order: number;
}

const decks = new Map<string, Deck>();
const listeners = new Set<() => void>();
let count = 0;

const tell = (): void => listeners.forEach((l) => l());
// Another account is here now (services/deviceData/personal.ts): its own decks are in the browser, not the ones held here.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== null) return;
    decks.clear();
    tell();
  });
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const marks = new WeakMap<DeckStory, string>();
/** Short and cheap: only ever compared with itself. */
const markOf = (story: DeckStory): string => {
  const known = marks.get(story);
  if (known) return known;
  const text = JSON.stringify(story);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  const mark = `${text.length}.${h >>> 0}`;
  marks.set(story, mark);
  return mark;
};

const isStory = (v: unknown): v is DeckStory => {
  const s = v as DeckStory;
  return !!s && s.v === 1 && typeof s.title === 'string' && isLookId(s.look) && Array.isArray(s.slides) && s.slides.length > 0 && s.slides.every((x) => !!x && typeof x.id === 'string' && typeof x.title === 'string');
};

const readAll = (): Record<string, Kept> => {
  try {
    const all: unknown = JSON.parse(window.localStorage.getItem(STORE_KEY) ?? '{}');
    return all && typeof all === 'object' && !Array.isArray(all) ? (all as Record<string, Kept>) : {};
  } catch {
    return {};
  }
};

/** A sample is the same for everyone who looks at it: changes to it last until the page goes. */
const isSample = (id: string): boolean => id.startsWith('draft-demo');

const keep = (deck: Deck): void => {
  if (isSample(deck.id)) return;
  try {
    const all = readAll();
    delete all[deck.id];
    const story = deck.story === deck.first ? undefined : deck.story;
    if (story || deck.placed) all[deck.id] = { at: Date.now(), from: deck.from, ...(story ? { story } : {}), ...(deck.placed ? { placed: deck.placed } : {}) };
    const newest = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, KEPT);
    let room = KEPT_CHARS * 4;
    const kept = newest.filter(([, k]) => {
      const size = JSON.stringify(k).length;
      if (size > KEPT_CHARS || size > room) return false;
      room -= size;
      return true;
    });
    window.localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // A private window: the changes last as long as the page.
  }
};

const open = (id: string, first: DeckStory): Deck => {
  const from = markOf(first);
  const key = `${id}#${from}`;
  const was = decks.get(key);
  if (was) return was;
  const saved = isSample(id) ? undefined : readAll()[id];
  const same = saved?.from === from ? saved : undefined;
  const deck: Deck = { key, id, from, first, story: same && isStory(same.story) ? same.story : first, past: [], future: [], placed: Array.isArray(same?.placed?.ids) ? same.placed : undefined, order: ++count };
  if (deck.story !== first) deck.past.push(first);
  decks.set(key, deck);
  return deck;
};

const put = (key: string, next: Partial<Deck>): void => {
  const deck = decks.get(key);
  if (!deck) return;
  const now = { ...deck, ...next };
  decks.set(key, now);
  keep(now);
  tell();
};

/** Change a deck. Changes under one `merge` name in a row are undone together. */
export const changeDeck = (key: string, next: DeckStory, merge?: string): void => {
  const deck = decks.get(key);
  if (!deck || next === deck.story) return;
  const joins = !!merge && deck.merging === merge && deck.past.length > 0;
  put(key, { story: next, past: joins ? deck.past : deck.past.concat([deck.story]).slice(-STEPS), future: [], merging: merge });
};

export const undoDeck = (key: string): void => {
  const deck = decks.get(key);
  if (!deck?.past.length) return;
  put(key, { story: deck.past[deck.past.length - 1], past: deck.past.slice(0, -1), future: [deck.story, ...deck.future], merging: undefined });
};

export const redoDeck = (key: string): void => {
  const deck = decks.get(key);
  if (!deck?.future.length) return;
  put(key, { story: deck.future[0], past: deck.past.concat([deck.story]), future: deck.future.slice(1), merging: undefined });
};

/** The slides of a card went into a deck, or came out of it again. */
export const setPlaced = (key: string, placed: Placed | undefined): void => put(key, { placed });

const plain = (t: string): string => t.normalize('NFKC').toLocaleLowerCase().replace(/[\s"'\u2018\u2019\u201c\u201d.]+/g, ' ').trim();

/** The newest deck on the page with this title, other than the card that asks. */
export const findDeck = (title: string, notThis: string): string | null => {
  const wanted = plain(title);
  let best: Deck | null = null;
  decks.forEach((d) => {
    if (d.key !== notThis && !d.id.startsWith('part:') && (plain(d.story.title) === wanted || plain(d.first.title) === wanted) && (!best || d.order > best.order)) best = d;
  });
  return best ? (best as Deck).key : null;
};

/** The deck of a card as the person left it, without the card. */
export const keptStory = (id: string, first: DeckStory): DeckStory => open(id, first).story;
export const storyOf = (key: string): DeckStory | null => decks.get(key)?.story ?? null;

export interface DeckHandle {
  key: string;
  story: DeckStory;
  /** The person changed something since the deck was made. */
  changed: boolean;
  placed?: Placed;
  canUndo: boolean;
  canRedo: boolean;
  change: (next: DeckStory, merge?: string) => void;
  undo: () => void;
  redo: () => void;
}

/** The deck of a card, as it is now. */
export const useDeck = (id: string, first: DeckStory): DeckHandle => {
  const deck = useSyncExternalStore(subscribe, () => open(id, first), () => open(id, first));
  const { key } = deck;
  // A card that waits for this deck by its title can find it now.
  useEffect(tell, [key]);
  const change = useCallback((next: DeckStory, merge?: string) => changeDeck(key, next, merge), [key]);
  const undo = useCallback(() => undoDeck(key), [key]);
  const redo = useCallback(() => redoDeck(key), [key]);
  return useMemo(() => ({ key, story: deck.story, changed: deck.story !== deck.first, placed: deck.placed, canUndo: deck.past.length > 0, canRedo: deck.future.length > 0, change, undo, redo }), [key, deck, change, undo, redo]);
};

/** The deck new slides belong to, found by its title, and kept up to date. */
export const useDeckNamed = (title: string | undefined, notThis: string): { key: string; story: DeckStory } | null => {
  const key = useSyncExternalStore(subscribe, () => (title ? findDeck(title, notThis) : null), () => null);
  const story = useSyncExternalStore(subscribe, () => (key ? storyOf(key) : null), () => null);
  return useMemo(() => (key && story ? { key, story } : null), [key, story]);
};

/** Tests start with no decks. */
export const forgetDecks = (): void => {
  decks.clear();
  listeners.clear();
};
