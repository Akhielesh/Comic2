// The comic as this tab last saw it (RES-1, owner decision 25; docs/features/reliability.md): so coming back shows the
// studio exactly where the person left it, at once, instead of a skeleton while the first read waits on a backend that
// may be waking up.
//
//   - In memory, per account and comic: the last server-confirmed doc and the board tab (useStudio keeps it current; a
//     reference, no copy). A studio that mounts again in this page (back from Settings or My comics) starts from it.
//   - In this tab's sessionStorage, written only when the page hides (never on every change, and once per doc: a phone
//     going away sends hidden, freeze and pagehide together): the one comic open last, so a phone that discarded the
//     page while it was in the background reloads straight into it. Per tab, gone when the tab closes, at most
//     SNAPSHOT_MAX_CHARS, never older than SNAPSHOT_MAX_AGE_MS, only for the same account and comic. Every storage call
//     is in try/catch (a private window, a full quota).
//   - A per-identity record (services/sessionIdentity.ts IDENTITY_RECORDS.studioSnapshot, keyed prefix + account): the
//     app's one sweep drops it on sign-out or another account, whether or not the studio was ever opened in this page.
//
// The studio shows a recalled doc while one quiet read revalidates it; the read always wins. A comic that turns out to
// be gone or no longer this person's is forgotten (forgetStudio).

import { normalizeDoc, type ComicDoc } from '../../../shared/comic/doc';
import { IDENTITY_RECORDS, identityKey, onForgetOtherIdentities } from '../../../services/sessionIdentity';
import type { BoardTab } from '../types';

/** The storage key of an account's snapshot: the per-identity prefix and the account. */
export const snapshotStorageKey = (accountId: string): string => IDENTITY_RECORDS.studioSnapshot + identityKey(accountId);
/** A larger comic is kept in memory only (sessionStorage is small and shared by the whole origin). */
export const SNAPSHOT_MAX_CHARS = 1_500_000;
/** An older snapshot is not shown: too much may have changed. */
export const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60_000;

export interface StudioSnapshot {
  doc: ComicDoc;
  tab?: BoardTab;
  at: number;
}

interface Kept extends StudioSnapshot {
  accountId: string;
  projectId: string;
}

const keyOf = (accountId: string, projectId: string): string => `${accountId}\u0000${projectId}`;

const memory = new Map<string, Kept>();
/** The comic shown last in this page: the one a hide writes to sessionStorage. */
let current: string | null = null;
/** What the last hide wrote (the same entry is never serialised twice in a row). */
let written: Kept | null = null;

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

/** Keep `doc` (and the board tab) as the comic this account last saw. Cheap: a reference. */
export function rememberStudio(accountId: string, projectId: string, doc: ComicDoc, tab?: BoardTab): void {
  if (!accountId || !projectId || doc?.id !== projectId) return;
  const key = keyOf(accountId, projectId);
  const was = memory.get(key);
  // Unchanged (the same doc and tab): keep the entry, so a hide that already wrote it writes nothing.
  if (was && was.doc === doc && was.tab === tab) {
    current = key;
    return;
  }
  memory.delete(key);
  memory.set(key, { accountId, projectId, doc, ...(tab ? { tab } : {}), at: Date.now() });
  current = key;
  // A handful of comics a session at most; the oldest go first.
  if (memory.size > 8) memory.delete(memory.keys().next().value as string);
}

/** Write the comic shown last to this tab's sessionStorage (the page is hiding; the OS may discard it). */
export function persistStudio(): void {
  const snap = current ? memory.get(current) : undefined;
  if (!snap || snap === written) return;
  const store = storage();
  if (!store) return;
  written = snap;
  const storeKey = snapshotStorageKey(snap.accountId);
  try {
    const text = JSON.stringify({ projectId: snap.projectId, at: snap.at, tab: snap.tab, doc: snap.doc });
    if (text.length > SNAPSHOT_MAX_CHARS) {
      store.removeItem(storeKey);
      return;
    }
    store.setItem(storeKey, text);
  } catch {
    /* quota or a blocked storage: the memory copy still serves this page */
  }
}

/** The comic as this account last saw it here (memory first, then this tab's sessionStorage), or null. */
export function recallStudio(accountId: string, projectId: string, now = Date.now()): StudioSnapshot | null {
  if (!accountId || !projectId) return null;
  const key = keyOf(accountId, projectId);
  const mem = memory.get(key);
  if (mem && now - mem.at < SNAPSHOT_MAX_AGE_MS) return mem;
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(snapshotStorageKey(accountId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { projectId?: unknown; at?: unknown; tab?: unknown; doc?: unknown };
    if (parsed.projectId !== projectId || typeof parsed.at !== 'number' || now - parsed.at >= SNAPSHOT_MAX_AGE_MS) return null;
    const docIn = parsed.doc as Partial<ComicDoc> & { id?: unknown };
    if (!docIn || typeof docIn !== 'object' || docIn.id !== projectId) return null;
    const doc = normalizeDoc(docIn as Partial<ComicDoc> & { id: string });
    const tab = typeof parsed.tab === 'string' ? (parsed.tab as BoardTab) : undefined;
    const snap: Kept = { accountId, projectId, doc, ...(tab ? { tab } : {}), at: parsed.at };
    memory.set(key, snap);
    return snap;
  } catch {
    return null;
  }
}

/** This comic is gone or no longer this account's: its copy leaves memory and this tab's storage. */
export function forgetStudio(accountId: string, projectId: string): void {
  const key = keyOf(accountId, projectId);
  memory.delete(key);
  if (current === key) current = null;
  if (written?.accountId === accountId && written.projectId === projectId) written = null;
  try {
    const store = storage();
    const storeKey = snapshotStorageKey(accountId);
    const raw = store?.getItem(storeKey);
    if (raw && (JSON.parse(raw) as { projectId?: unknown }).projectId === projectId) store?.removeItem(storeKey);
  } catch {
    /* nothing stored, or storage unavailable */
  }
}

/** Every account's copies but `keep`'s leave memory (sessionIdentity's sweep clears the storage side). */
const forgetOthers = (keep: string): void => {
  for (const [key, snap] of [...memory]) if (identityKey(snap.accountId) !== keep) memory.delete(key);
  if (current && !memory.has(current)) current = null;
  if (written && identityKey(written.accountId) !== keep) written = null;
};
onForgetOtherIdentities(forgetOthers);

/** Test-only: forget every snapshot in memory and in this tab's storage. */
export const __resetStudioSnapshotsForTests = (): void => {
  memory.clear();
  current = null;
  written = null;
  try {
    const store = storage();
    if (!store) return;
    for (let i = store.length - 1; i >= 0; i--) {
      const k = store.key(i);
      if (k?.startsWith(IDENTITY_RECORDS.studioSnapshot)) store.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
};

if (import.meta.env.MODE === 'test') {
  (globalThis as { __resetStudioSnapshotsForTests?: () => void }).__resetStudioSnapshotsForTests = __resetStudioSnapshotsForTests;
}
