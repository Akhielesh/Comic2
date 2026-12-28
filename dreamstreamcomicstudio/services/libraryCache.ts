// My comics as this device last listed them, so a return visit shows them while the current list loads. Per account, in
// IndexedDB, newest first, only what a card draws: no story text, no prompts, no signed links. Emptied whenever the
// account's data leaves this device (AuthContext), and never written for a session that ends with its tab.

import type { ComicState, Project } from '../types';
import { CARD_STATE } from './projectCardState';
import { getAuthPersistMode } from './supabase';

const DB_NAME = 'dreamstream_library';
const STORE = 'library';
export const LIBRARY_CACHE_MAX = 200;
export const LIBRARY_CACHE_WRITE_MS = 1000;

/** The state keys a card may keep here. */
const STATE_KEYS = ['studioVersion', 'studioPages', 'studioRendered', 'pipelineMode', 'publishedAt', 'isFeatured', 'step', 'coverImageId',
  'coverFit', 'coverTone', 'coverTemplateImageId', 'layoutType', 'studioStatus'] as const satisfies readonly (keyof ComicState | string)[];

type Picture = { id: unknown; imageId?: string };
type CachedCard = Pick<Project, 'id' | 'name' | 'createdAt' | 'updatedAt' | 'isPublic' | 'likesCount' | 'viewsCount' | 'contentRating'> & {
  state: Record<string, unknown> & { panels: Picture[]; styleVariants: Picture[]; pages?: Picture[] };
};
interface CachedLibrary { v: 1; accountId: string; savedAt: number; cards: CachedCard[] }

const pictures = (list: readonly { id?: unknown; imageId?: string }[] | undefined): Picture[] =>
  (Array.isArray(list) ? list : []).map((entry) => ({ id: entry?.id, ...(entry?.imageId ? { imageId: entry.imageId } : {}) }));

export const toCachedCard = (project: Project): CachedCard => {
  const from = project.state as unknown as Record<string, unknown>;
  const state: Record<string, unknown> = {};
  for (const key of STATE_KEYS) if (from[key] !== undefined && from[key] !== null) state[key] = from[key];
  return {
    id: project.id, name: project.name, createdAt: project.createdAt, updatedAt: project.updatedAt,
    ...(project.isPublic === undefined ? {} : { isPublic: project.isPublic }),
    ...(project.likesCount === undefined ? {} : { likesCount: project.likesCount }),
    ...(project.viewsCount === undefined ? {} : { viewsCount: project.viewsCount }),
    ...(project.contentRating === undefined ? {} : { contentRating: project.contentRating }),
    state: {
      ...state,
      panels: pictures(project.state.panels),
      styleVariants: pictures(project.state.styleVariants),
      ...(project.state.pageStudio ? { pages: pictures(project.state.pageStudio.pages) } : {})
    }
  };
};

/** A library card again (services/projectCardState.ts): marked, so nothing built from it is ever saved. */
const fromCachedCard = (card: CachedCard, accountId: string): Project => {
  const { pages, ...state } = card.state;
  return {
    ...card,
    userId: accountId,
    state: { characters: [], items: [], locations: [], scenes: [], comments: [], script: '', ...state, ...(pages ? { pageStudio: { pages } } : {}), [CARD_STATE]: true } as unknown as ComicState
  };
};

const open = (): Promise<IDBDatabase | null> =>
  new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => void request.result.createObjectStore(STORE, { keyPath: 'accountId' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

/** One request in a transaction of its own; null when this browser has no storage to give. */
const run = async <T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> => {
  const db = await open();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    let result: T | null = null;
    const settle = (value: T | null) => {
      db.close();
      resolve(value);
    };
    try {
      const tx = db.transaction(STORE, mode);
      const request = ask(tx.objectStore(STORE));
      request.onsuccess = () => void (result = request.result);
      tx.oncomplete = () => settle(result);
      tx.onerror = tx.onabort = () => settle(null);
    } catch {
      settle(null);
    }
  });
};

const keyOf = (accountId: string) => accountId.toLowerCase();
let writing: ReturnType<typeof setTimeout> | undefined;
/** Raised by every clear: a write asked for before it never lands after it. */
let generation = 0;

export const readLibraryCache = async (accountId: string): Promise<Project[] | null> => {
  const asked = generation;
  const kept = await run<CachedLibrary | undefined>('readonly', (store) => store.get(keyOf(accountId)));
  if (asked !== generation || kept?.v !== 1 || kept.accountId !== keyOf(accountId) || !Array.isArray(kept.cards)) return null;
  return kept.cards.map((card) => fromCachedCard(card, accountId));
};

export const writeLibraryCache = (accountId: string, projects: readonly Project[]): void => {
  clearTimeout(writing);
  if (getAuthPersistMode() !== 'local') return;
  const asked = generation;
  writing = setTimeout(() => {
    const cards = [...projects].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, LIBRARY_CACHE_MAX).map(toCachedCard);
    void run('readwrite', (store) => {
      if (asked !== generation) store.transaction.abort();
      return store.put({ v: 1, accountId: keyOf(accountId), savedAt: Date.now(), cards } satisfies CachedLibrary);
    });
  }, LIBRARY_CACHE_WRITE_MS);
};

export const clearLibraryCache = async (): Promise<void> => {
  generation += 1;
  clearTimeout(writing);
  await run('readwrite', (store) => store.clear());
};
