// Somebody deleted their account: what this browser holds of it goes, and nothing else does. What there is, and which rule
// each store follows, is in stores.ts. It runs once the account is signed out here, so no sync can take a missing row for
// one the person removed. Loaded only when an account was deleted.
import { rowOwner } from '../board/owner';
import { wipeTiles } from '../board/tileWipe';
import { getLocalOwner, getUnownedDataOwner } from '../localOwner';
import { eraseOwed, forgetInMemory, holder, keysOf, matches, settleErase, tellStorageChanged } from './personal';
import { DATABASES, STORES } from './stores';

type Row = { owner?: unknown; ownerUserId?: unknown };
const tagOf = (row: unknown): string | undefined => {
  const tag = row && typeof row === 'object' ? ((row as Row).owner ?? (row as Row).ownerUserId) : undefined;
  return typeof tag === 'string' && tag ? tag : undefined;
};

/** A stored value without the account's rows. In a list, a row with no owner is whoever's owner.ts says such rows are. */
const without = (value: unknown, id: string): unknown => {
  const named = (text: string) => text.toLowerCase().includes(id);
  if (Array.isArray(value)) return value.filter((row) => (typeof row === 'string' ? !named(row) : rowOwner(tagOf(row)) !== id));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, row]) => !named(key) && !(tagOf(row) && rowOwner(tagOf(row)) === id))
      .map(([key, row]) => [key, Array.isArray(row) ? without(row, id) : row])
  );
};

const inList = (list: readonly string[], key: string): boolean => list.some((entry) => matches(entry, key));

const sweepWeb = (store: Storage, id: string, now: { theirsInPlace: boolean; tab: boolean; stream: boolean; first: boolean }): void => {
  for (const key of keysOf(store)) {
    if (
      key.toLowerCase().includes(id) ||
      (now.theirsInPlace && inList(STORES.personal, key)) ||
      (now.tab && inList(STORES.tab, key)) ||
      (now.stream && inList(STORES.stream, key)) ||
      (now.first && inList(STORES.beforeAccounts, key))
    ) {
      store.removeItem(key);
    } else if (inList(STORES.rows, key)) {
      const text = store.getItem(key) ?? '';
      try {
        const left = JSON.stringify(without(JSON.parse(text), id));
        if (left !== text) store.setItem(key, left);
      } catch {
        if (text.toLowerCase().includes(id)) store.removeItem(key);
      }
    }
  }
};

/** Each row this account owns, in every table of a database that is already there. */
const sweepRows = (name: string, theirs: (row: unknown) => boolean): Promise<void> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    // It was never made in this browser: leave it that way, or its own module would find it with nothing inside.
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onerror = () => resolve();
    request.onsuccess = () => {
      const db = request.result;
      const tables = [...db.objectStoreNames];
      const done = (end: () => void) => {
        db.close();
        end();
      };
      if (!tables.length) return done(resolve);
      const tx = db.transaction(tables, 'readwrite');
      tx.oncomplete = () => done(resolve);
      tx.onerror = tx.onabort = () => done(() => reject(tx.error));
      for (const table of tables) {
        const rows = tx.objectStore(table).openCursor();
        rows.onsuccess = () => {
          const at = rows.result;
          if (!at) return;
          if (theirs(at.value)) at.delete();
          at.continue();
        };
      }
    };
  });

const removeDatabase = (name: string): Promise<void> =>
  new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    // Blocked: another tab has it open, and it goes when that tab lets go.
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });

/** Recordings that never left this browser are files of their own; their list names them. */
const removeRecordings = async (): Promise<void> => {
  const list: unknown = JSON.parse(window.localStorage.getItem('ds-live-unsaved-recordings') ?? '[]');
  if (!Array.isArray(list) || !list.length) return;
  const files = await navigator.storage.getDirectory();
  for (const { name } of list as { name: string }[]) await files.removeEntry(name).catch(() => undefined);
};

const NOBODYS: Partial<Record<string, () => string | null>> = {
  dreamstream_chat: getUnownedDataOwner,
  dreamstream_local_cache: () => rowOwner(undefined)
};

/**
 * Finish what personal.ts `oweErase` wrote down. `here`: this is the tab the account was just signed out in. An account that
 * is signed in again keeps what is left. When a step fails the note stays, and the next visit carries on.
 */
export const eraseAccount = async (here = false): Promise<void> => {
  const owed = eraseOwed();
  if (!owed) return;
  const { id, stream } = owed;
  const isBack = () => getLocalOwner() === id;
  if (isBack()) return settleErase();
  const first = getUnownedDataOwner() === id;

  forgetInMemory(id);
  if (stream) await removeRecordings().catch(() => undefined);
  // What each sync agreed on goes in here, before the rows: without it a later sign-in fetches the rows again.
  const now = { theirsInPlace: holder() === id, stream, first };
  sweepWeb(window.localStorage, id, { ...now, tab: false });
  sweepWeb(window.sessionStorage, id, { ...now, tab: here });
  await wipeTiles();
  if (typeof indexedDB !== 'undefined') {
    for (const [name, rule] of Object.entries(DATABASES)) {
      if (isBack()) return settleErase();
      if (rule === 'rows') {
        await sweepRows(name, (row) => {
          const tag = tagOf(row);
          return (tag ? tag.toLowerCase() : (NOBODYS[name]?.() ?? null)) === id;
        });
      } else if ((rule === 'stream' && stream) || (rule === 'before-accounts' && first)) await removeDatabase(name);
    }
  }
  tellStorageChanged();
  // Last: whose the rows without an owner were.
  for (const key of ['ds.unownedDataOwner', 'ds.dashboards.beforeOwners.v1']) if (window.localStorage.getItem(key) === id) window.localStorage.removeItem(key);
  settleErase();
};
