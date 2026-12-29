import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../types';
import { CARD_STATE, isCardState } from './projectCardState';

const h = vi.hoisted(() => ({ mode: 'local' as 'local' | 'session' }));
vi.mock('./supabase', () => ({ getAuthPersistMode: () => h.mode }));
const { LIBRARY_CACHE_MAX, LIBRARY_CACHE_WRITE_MS, clearLibraryCache, readLibraryCache, writeLibraryCache } = await import('./libraryCache');

/** The few parts of IndexedDB the cache uses, one macrotask per answer. */
const rows = new Map<string, unknown>();
const fakeIndexedDB = () => ({
  open: () => {
    const request: Record<string, any> = {};
    const db = {
      createObjectStore: () => undefined,
      close: () => undefined,
      transaction: () => {
        const tx: Record<string, any> = {};
        const answer = (result: () => unknown) => {
          const ask: Record<string, any> = {};
          setTimeout(() => {
            ask.result = result();
            ask.onsuccess?.();
            tx.oncomplete?.();
          });
          return ask;
        };
        tx.objectStore = () => ({
          transaction: tx,
          get: (key: string) => answer(() => structuredClone(rows.get(key))),
          put: (value: { accountId: string }) => answer(() => void rows.set(value.accountId, structuredClone(value))),
          clear: () => answer(() => rows.clear())
        });
        return tx;
      }
    };
    setTimeout(() => {
      request.result = db;
      request.onsuccess?.();
    });
    return request;
  }
});

const comic = (id: string, updatedAt = 1): Project => ({
  id, name: `Comic ${id}`, createdAt: 1, updatedAt, userId: 'ACCOUNT-A', isPublic: false,
  state: {
    studioVersion: 4, studioPages: 6, coverImageId: 'covers/a.webp', coverImageUrl: 'https://storage/sign/a.webp?token=secret', script: 'The whole story', overview: 'A plot',
    stylePrompt: 'a prompt', scenes: [{ rawText: 'story' }], characters: [{ id: 'c', name: 'Ada', description: 'tall' }], comments: [{ text: 'hi' }],
    panels: [{ id: 'p1', imageId: 'panels/1.webp', imageUrl: 'https://storage/sign/1.webp?token=secret', prompt: 'a prompt', dialogue: 'Hello' }], styleVariants: [], items: [], locations: []
  } as unknown as Project['state']
});
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const read = async (id: string) => {
  const kept = readLibraryCache(id);
  await later(50);
  return kept;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('indexedDB', fakeIndexedDB());
  rows.clear();
  h.mode = 'local';
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the list of comics this device keeps', () => {
  it('comes back as cards nothing can save, for that account only, newest first and capped', async () => {
    writeLibraryCache('Account-A', Array.from({ length: LIBRARY_CACHE_MAX + 5 }, (_, n) => comic(`${n}`, n)));
    await later(LIBRARY_CACHE_WRITE_MS + 50);
    const kept = await read('account-a');
    expect(kept).toHaveLength(LIBRARY_CACHE_MAX);
    expect(kept![0]).toMatchObject({ id: `${LIBRARY_CACHE_MAX + 4}`, name: `Comic ${LIBRARY_CACHE_MAX + 4}`, state: { studioVersion: 4, studioPages: 6, coverImageId: 'covers/a.webp' } });
    expect(kept!.every((card) => isCardState(card.state) && (card.state as any)[CARD_STATE])).toBe(true);
    expect(await read('account-b')).toBeNull();
  });

  it('holds no story text, no prompt and no signed link', async () => {
    writeLibraryCache('account-a', [comic('a')]);
    await later(LIBRARY_CACHE_WRITE_MS + 50);
    const stored = JSON.stringify([...rows.values()]);
    expect(stored).toContain('Comic a');
    for (const leak of ['token=', 'https://', 'story', 'plot', 'prompt', 'Hello', 'Ada', 'tall']) expect(stored).not.toContain(leak);
  });

  it('a sign-out empties it, and a list waiting to be written is dropped', async () => {
    writeLibraryCache('account-a', [comic('a')]);
    await later(LIBRARY_CACHE_WRITE_MS + 50);
    writeLibraryCache('account-a', [comic('b')]);
    void clearLibraryCache();
    await later(LIBRARY_CACHE_WRITE_MS + 50);
    expect(rows.size).toBe(0);
  });

  it('is never written for a session that ends with its tab', async () => {
    h.mode = 'session';
    writeLibraryCache('account-a', [comic('a')]);
    await later(LIBRARY_CACHE_WRITE_MS + 50);
    expect(rows.size).toBe(0);
  });
});
