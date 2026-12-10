// The comic as this tab last saw it (RES-1, owner decision 25; docs/features/reliability.md): so coming back shows the
// studio exactly where the person left it, at once, instead of a skeleton while the first read waits on a backend that
// may be waking up.
//
//   - In memory, per account and comic: the last server-confirmed doc and the board tab (useStudio keeps it current; a
//     reference, no copy). A studio that mounts again in this page (back from Settings or My comics) starts from it.
//   - In this tab's sessionStorage, written only when the page hides (never on every change): the one comic open last,
//     so a phone that discarded the page while it was in the background reloads straight into it. Per tab, gone when
//     the tab closes, at most SNAPSHOT_MAX_CHARS, never older than SNAPSHOT_MAX_AGE_MS, only for the same account and
//     comic, and cleared on sign-out. Every storage call is in try/catch (a private window, a full quota).
//
// The studio shows a recalled doc while one quiet read revalidates it; the read always wins.

import { normalizeDoc, type ComicDoc } from '../../../shared/comic/doc';
import type { BoardTab } from '../types';

export const SNAPSHOT_STORAGE_KEY = 'ds.studio.lastSeen';
/** A larger comic is kept in memory only (sessionStorage is small and shared by the whole origin). */
export const SNAPSHOT_MAX_CHARS = 1_500_000;
/** An older snapshot is not shown: too much may have changed. */
export const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60_000;

export interface StudioSnapshot {
  doc: ComicDoc;
  tab?: BoardTab;
  at: number;
}

const memory = new Map<string, StudioSnapshot>();
/** The comic shown last in this page: the one a hide writes to sessionStorage. */
let current: string | null = null;

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

/** Keep `doc` (and the board tab) as the comic this account last saw. Cheap: a reference. */
export function rememberStudio(key: string, doc: ComicDoc, tab?: BoardTab): void {
  if (!key || !doc?.id) return;
  memory.set(key, { doc, ...(tab ? { tab } : {}), at: Date.now() });
  current = key;
  // A handful of comics a session at most; the oldest go first.
  if (memory.size > 8) memory.delete(memory.keys().next().value as string);
}

/** Write the comic shown last to this tab's sessionStorage (the page is hiding; the OS may discard it). */
export function persistStudio(): void {
  const key = current;
  const snap = key ? memory.get(key) : undefined;
  const store = storage();
  if (!key || !snap || !store) return;
  try {
    const text = JSON.stringify({ key, at: snap.at, tab: snap.tab, doc: snap.doc });
    if (text.length > SNAPSHOT_MAX_CHARS) {
      store.removeItem(SNAPSHOT_STORAGE_KEY);
      return;
    }
    store.setItem(SNAPSHOT_STORAGE_KEY, text);
  } catch {
    /* quota or a blocked storage: the memory copy still serves this page */
  }
}

/** The comic as this account last saw it here (memory first, then this tab's sessionStorage), or null. */
export function recallStudio(key: string, projectId: string, now = Date.now()): StudioSnapshot | null {
  const mem = memory.get(key);
  if (mem && mem.doc.id === projectId && now - mem.at < SNAPSHOT_MAX_AGE_MS) return mem;
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { key?: unknown; at?: unknown; tab?: unknown; doc?: unknown };
    if (parsed.key !== key || typeof parsed.at !== 'number' || now - parsed.at >= SNAPSHOT_MAX_AGE_MS) return null;
    const docIn = parsed.doc as Partial<ComicDoc> & { id?: unknown };
    if (!docIn || typeof docIn !== 'object' || docIn.id !== projectId) return null;
    const doc = normalizeDoc(docIn as Partial<ComicDoc> & { id: string });
    const tab = typeof parsed.tab === 'string' ? (parsed.tab as BoardTab) : undefined;
    const snap: StudioSnapshot = { doc, ...(tab ? { tab } : {}), at: parsed.at };
    memory.set(key, snap);
    return snap;
  } catch {
    return null;
  }
}

/** Sign-out (or another account on this tab): nothing of the comic stays behind. */
export function forgetStudios(): void {
  memory.clear();
  current = null;
  try {
    storage()?.removeItem(SNAPSHOT_STORAGE_KEY);
  } catch {
    /* nothing stored */
  }
}

/** Test-only: forget every snapshot (module memory outlives a test's renders; tests/setup.ts calls this). */
export const __resetStudioSnapshotsForTests = (): void => forgetStudios();

if (import.meta.env.MODE === 'test') {
  (globalThis as { __resetStudioSnapshotsForTests?: () => void }).__resetStudioSnapshotsForTests = __resetStudioSnapshotsForTests;
}
