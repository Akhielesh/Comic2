import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fillStorage } from '../../tests/fullStorage';
import { recordUntaggedOwner } from '../board/owner';
import { claimUnownedData, clearLocalOwner, setLocalOwner } from '../localOwner';
import { eraseAccount } from './erase';
import { eraseOwed, handOver, oweErase } from './personal';
import { KEPT, STORES } from './stores';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const id = (row: unknown) => (row as { id: string }).id;

/** The parts of IndexedDB erasing uses: tables of rows by name. One that is not there fails to open once its upgrade is aborted. */
const fakeDatabases = (all: Record<string, Record<string, unknown[]>>) => {
  const later = (f: () => void) => setTimeout(f);
  return {
    open: (name: string) => {
      const request: Record<string, any> = {};
      later(() => {
        if (!all[name]) {
          let aborted = false;
          request.transaction = { abort: () => (aborted = true) };
          request.onupgradeneeded();
          if (aborted) return request.onerror();
          all[name] = {};
        }
        request.result = {
          objectStoreNames: Object.keys(all[name]),
          close: () => undefined,
          transaction: (tables: string[]) => {
            const tx: Record<string, any> = {};
            let open = tables.length;
            tx.objectStore = (table: string) => ({
              openCursor: () => {
                const rows: Record<string, any> = {};
                let at = 0;
                const step = () =>
                  later(() => {
                    const list = all[name][table];
                    rows.result = at < list.length ? { value: list[at], delete: () => list.splice(at--, 1), continue: () => { at += 1; step(); } } : null;
                    rows.onsuccess();
                    if (!rows.result && --open === 0) tx.oncomplete();
                  });
                step();
                return rows;
              }
            });
            return tx;
          }
        };
        request.onsuccess();
      });
      return request;
    },
    deleteDatabase: (name: string) => {
      const request: Record<string, any> = {};
      later(() => {
        delete all[name];
        request.onsuccess();
      });
      return request;
    }
  };
};

const boards = (...owners: (string | undefined)[]) => owners.map((ownerUserId, i) => ({ id: `board-${i}`, ownerUserId }));
let databases: Record<string, Record<string, unknown[]>>;
const json = (key: string) => JSON.parse(window.localStorage.getItem(key)!);

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  databases = {
    dreamstream_chat: { sessions: [{ id: 'a', ownerUserId: A }, { id: 'b', ownerUserId: B }, { id: 'old' }], projects: [{ id: 'p', ownerUserId: A }] },
    dreamstream_books: { docs: [{ owner: A, id: 'a1' }, { owner: A, id: 'a2' }, { owner: B, id: 'b1' }, { owner: 'guest', id: 'g1' }], files: [{ owner: A, id: 'a1', only: true }], changes: [] },
    'ds-board-data': { datasets: [{ id: 'medicines', ownerUserId: A }, { id: 'signed out' }] },
    'ds-board-tiles': { cards: [{ key: 'drug_label:examplozine' }] },
    'ds-keys': { device: [{ devId: 'x' }] },
    dreamstream_db: { projects: [{ id: 'first comic' }] }
  };
  vi.stubGlobal('indexedDB', fakeDatabases(databases));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A browser two people use. A deletes their account and is signed out. */
const twoPeople = () => {
  const put = (key: string, value: unknown) => window.localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  handOver(B);
  put('ds.decks.v1', 'b decks');
  handOver(A);
  setLocalOwner(A);
  put('ds.decks.v1', 'a decks');
  put('ds.trip.v1', { [`${A}|kyoto`]: { at: 1, owner: A, value: {} }, [`${B}|oslo`]: { at: 1, owner: B, value: {} } });
  put('ds.dashboards.v2', { boards: boards(A, B, 'device'), taken: ['board-9'] });
  put('ds.space.sync.v1', { [A]: { 'board-0': { rev: 1 } }, [B]: { 'board-1': { rev: 1 } } });
  put('ds.board.signals.v1', { [`board-0|${A}`]: { visits: [] }, [`board-1|${B}`]: { visits: [] } });
  put('ds.board.hadRows.v1', [`${A} t1`, `${B} t2`]);
  put('ds.chat.payWith', `dreamstream:${A}`);
  put(`dreamstream_chat_sync_base:${A}`, { x: 1 });
  put(`dreamstream_chat_memory:${B}`, 'b memory');
  put('ds.theme.v1', 'dark');
  window.sessionStorage.setItem(`ds.composer-draft.v1.${A}`, 'a draft');
  window.sessionStorage.setItem('dreamstream_chat_pending_seeds', '["a question"]');
  put('ds-live-owner', A);
  put('ds-call-names', '{}');
};
const deleteA = async () => {
  oweErase(A);
  handOver(null);
  clearLocalOwner();
  window.localStorage.removeItem('ds-live-owner');
  await eraseAccount(true);
};

describe('deleting an account', () => {
  it('takes everything of it out of this browser, and nothing else', async () => {
    twoPeople();
    await deleteA();
    for (const store of [window.localStorage, window.sessionStorage]) {
      for (let i = 0; i < store.length; i += 1) expect(`${store.key(i)} ${store.getItem(store.key(i)!)}`).not.toContain(A);
    }
    expect(Object.keys(json('ds.trip.v1'))).toEqual([`${B}|oslo`]);
    expect(json('ds.dashboards.v2')).toEqual({ boards: boards(A, B, 'device').slice(1), taken: ['board-9'] });
    expect(json('ds.space.sync.v1')).toEqual({ [B]: { 'board-1': { rev: 1 } } });
    expect(json('ds.board.hadRows.v1')).toEqual([`${B} t2`]);
    expect(window.localStorage.getItem('ds.theme.v1')).toBe('dark');
    expect(window.localStorage.getItem(`dreamstream_chat_memory:${B}`)).toBe('b memory');
    expect(window.sessionStorage.length).toBe(0);
    expect(databases.dreamstream_chat.sessions.map(id)).toEqual(['b', 'old']);
    expect(databases.dreamstream_chat.projects).toEqual([]);
    expect(databases.dreamstream_books.docs.map(id)).toEqual(['b1', 'g1']);
    expect(databases.dreamstream_books.files).toEqual([]);
    expect(databases['ds-board-data'].datasets.map(id)).toEqual(['signed out']);
    expect(databases['ds-board-tiles']).toBeUndefined();
    // Stream Studio's were this account's too.
    expect(databases['ds-keys']).toBeUndefined();
    expect(window.localStorage.getItem('ds-call-names')).toBeNull();
    expect(eraseOwed()).toBeNull();
    handOver(B);
    expect(window.localStorage.getItem('ds.decks.v1')).toBe('b decks');
  });

  it('takes it out of a browser with no room for a note', async () => {
    twoPeople();
    fillStorage(0);
    await deleteA();
    expect(Object.entries({ ...window.localStorage }).filter((e) => e.join(' ').includes(A))).toEqual([]);
    expect(databases.dreamstream_chat.sessions.map(id)).toEqual(['b', 'old']);
    expect(databases['ds-keys']).toBeUndefined();
    expect(eraseOwed()).toBeNull();
  });

  it('leaves no database behind that was not there', async () => {
    twoPeople();
    await deleteA();
    expect(databases.dreamstream_local_cache).toBeUndefined();
  });

  it('what is from before accounts goes only with the account it was given to', async () => {
    twoPeople();
    claimUnownedData(B);
    await deleteA();
    expect(databases.dreamstream_chat.sessions.map(id)).toContain('old');
    expect(databases.dreamstream_db).toBeDefined();
    window.localStorage.removeItem('ds.unownedDataOwner');
    claimUnownedData(A);
    window.localStorage.removeItem('ds.dashboards.beforeOwners.v1');
    setLocalOwner(A);
    recordUntaggedOwner();
    window.localStorage.setItem('ds.dashboards.v1', JSON.stringify(boards(undefined, B)));
    await deleteA();
    expect(databases.dreamstream_chat.sessions.map(id)).toEqual(['b']);
    expect(databases.dreamstream_db).toBeUndefined();
    expect(json('ds.dashboards.v1').map(id)).toEqual(['board-1']);
    expect(window.localStorage.getItem('ds.unownedDataOwner')).toBeNull();
  });

  it('is finished at the next visit when the page closed too soon, and dropped when the person is back', async () => {
    twoPeople();
    oweErase(A);
    handOver(null);
    clearLocalOwner();
    expect(Object.keys(json('ds.trip.v1'))).toHaveLength(2);
    window.sessionStorage.setItem('dreamstream_chat_pending_seeds', '["of whoever is here now"]');
    await eraseAccount();
    expect(Object.keys(json('ds.trip.v1'))).toEqual([`${B}|oslo`]);
    expect(window.sessionStorage.getItem('dreamstream_chat_pending_seeds')).not.toBeNull();

    window.localStorage.setItem('ds.trip.v1', JSON.stringify({ [`${A}|kyoto`]: { at: 1, owner: A, value: {} } }));
    oweErase(A);
    setLocalOwner(A);
    await eraseAccount();
    expect(Object.keys(json('ds.trip.v1'))).toHaveLength(1);
    expect(eraseOwed()).toBeNull();
  });

  it('keeps to its list: everything of the account is taken, everything kept stays', async () => {
    const real = (entry: string, own: string) => (entry.endsWith('*') ? entry.slice(0, -1) + own : entry);
    oweErase(A);
    for (const entry of [...STORES.named, ...STORES.tab]) window.sessionStorage.setItem(real(entry, A), 'x');
    for (const entry of STORES.named) window.localStorage.setItem(real(entry, A), 'x');
    for (const entry of Object.values(KEPT).flat()) if (entry !== 'ds.eraseAccount.v1') window.localStorage.setItem(real(entry, 'x'), 'x');
    await eraseAccount(true);
    expect(window.sessionStorage.length).toBe(0);
    for (const entry of STORES.named) expect(window.localStorage.getItem(real(entry, A)), entry).toBeNull();
    for (const entry of Object.values(KEPT).flat()) if (entry !== 'ds.eraseAccount.v1') expect(window.localStorage.getItem(real(entry, 'x')), entry).toBe('x');
  });
});
