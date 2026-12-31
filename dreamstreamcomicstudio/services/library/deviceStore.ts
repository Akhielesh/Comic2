// The library on this device: what a person keeps while nobody is signed in, the shelf as it was last read, the files
// already opened (so a book opens again without a connection), and changes the server has not heard of yet. One IndexedDB
// database, every row tagged with its owner. A session that ends with its tab keeps all of this in memory instead.
import type { LibraryCompression, LibraryDoc } from '../../shared/library/types';
import { getAuthPersistMode } from '../supabase';
import { onAccountErased } from '../deviceData/personal';

const DB_NAME = 'dreamstream_books';
const DB_VERSION = 1;
type StoreName = 'docs' | 'files' | 'changes';

/** Files read from the account that stay for reading offline. The oldest opened go first; files kept only here never do. */
export const DEVICE_CACHE_BYTES = 300 * 1024 * 1024;

export interface KeptFile {
  blob: Blob;
  compression: LibraryCompression;
}
interface DocRow {
  owner: string;
  id: string;
  doc: LibraryDoc;
}
interface FileRow extends KeptFile {
  owner: string;
  id: string;
  size: number;
  usedAt: number;
  /** The only copy there is: never cleared to make room. */
  only: boolean;
}
export interface ChangeRow {
  owner: string;
  /** One waiting change per subject: a newer one replaces it. */
  id: string;
  item: string;
  what: 'place' | 'highlight' | 'unhighlight' | 'patch';
  body?: unknown;
}
type Row = { docs: DocRow; files: FileRow; changes: ChangeRow };

/** Raised when the browser has no room left for a file. */
export class DeviceFullError extends Error {
  constructor() {
    super('This device has no room left for this file.');
  }
}

const memory: { [K in StoreName]: Map<string, Row[K]> } = { docs: new Map(), files: new Map(), changes: new Map() };
const key = (owner: string, id: string) => `${owner}\n${id}`;
onAccountErased((account) => {
  for (const rows of Object.values(memory)) for (const [k, row] of rows) if (row.owner === account) rows.delete(k);
});

let opening: Promise<IDBDatabase | null> | null = null;
const database = (): Promise<IDBDatabase | null> => {
  opening ??= new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        for (const name of ['docs', 'files', 'changes'] as const) {
          if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: ['owner', 'id'] }).createIndex('owner', 'owner');
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // Another tab wants to change or remove the database: step aside and open it again when it is next needed.
        db.onversionchange = () => {
          db.close();
          opening = null;
        };
        resolve(db);
      };
      request.onerror = request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
};

/** On disk for a session that stays, in memory for one that ends with its tab. Signed out counts as staying. */
const onDisk = (): boolean => getAuthPersistMode() === 'local';

const run = async <T>(name: StoreName, mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
  const db = await database();
  if (!db) return undefined;
  return new Promise<T | undefined>((resolve, reject) => {
    let request: IDBRequest<T> | void;
    try {
      const tx = db.transaction(name, mode);
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
      request = ask(tx.objectStore(name));
    } catch (err) {
      reject(err);
    }
  });
};

const usesDisk = async (): Promise<boolean> => onDisk() && (await database()) !== null;

/**
 * People whose shelf is not on screen any more. An answer that was still on its way when they left is not written down
 * again: what the account keeps belongs on this device only while its person is here.
 */
const left = new Set<string>();

/** Writes happen in the order they were asked for, and a read sees every write asked for before it. */
let written: Promise<unknown> = Promise.resolve();
const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
  const mine = written.then(work);
  written = mine.catch(() => undefined);
  return mine;
};

const put = <K extends StoreName>(name: K, row: Row[K], stays = true): Promise<void> =>
  inOrder(async () => {
    // Asked when its turn comes, not when it was asked for: a sign-out may have come in between.
    if (!stays && left.has(row.owner)) return;
    if (!(await usesDisk())) memory[name].set(key(row.owner, row.id), row);
    else await run(name, 'readwrite', (s) => s.put(row));
  });
const getRow = async <K extends StoreName>(name: K, owner: string, id: string): Promise<Row[K] | undefined> => {
  await written;
  return memory[name].get(key(owner, id)) ?? ((await usesDisk()) ? ((await run(name, 'readonly', (s) => s.get([owner, id]))) as Row[K] | undefined) : undefined);
};
const drop = (name: StoreName, owner: string, id: string): Promise<void> =>
  inOrder(async () => {
    memory[name].delete(key(owner, id));
    // On disk too for a session that ends with its tab: this person may have stayed signed in here before.
    if ((await database()) !== null) await run(name, 'readwrite', (s) => void s.delete([owner, id]));
  });
const all = async <K extends StoreName>(name: K, owner: string, everywhere = false): Promise<Row[K][]> => {
  await written;
  const here = [...memory[name].values()].filter((r) => r.owner === owner) as Row[K][];
  if (!(everywhere ? (await database()) !== null : await usesDisk())) return here;
  return [...here, ...(((await run(name, 'readonly', (s) => s.index('owner').getAll(owner))) as Row[K][] | undefined) ?? [])];
};
/** An account that keeps nothing leaves no row here, so that it said so is noted by itself, under the account. */
const EMPTY_KEY = 'ds.library.empty.v1.';
const onlyHere = (doc: LibraryDoc): boolean => doc.kept === 'device' || doc.id.startsWith(DEVICE_LINK);
/** Reading a shelf must never break the page: a browser that refuses storage simply has nothing kept. */
const quiet = async <T>(work: Promise<T>, otherwise: T): Promise<T> => work.catch(() => otherwise);

export const deviceStore = {
  docs: (owner: string): Promise<LibraryDoc[]> => quiet(all('docs', owner).then((rows) => rows.map((r) => r.doc)), []),
  putDoc: (owner: string, doc: LibraryDoc): Promise<void> => quiet(put('docs', { owner, id: doc.id, doc }, onlyHere(doc)), undefined),
  dropDoc: (owner: string, id: string): Promise<void> => quiet(drop('docs', owner, id), undefined),

  /** The account's shelf as it was just read. What is kept only on this device is left as it is. */
  async replaceAccountDocs(owner: string, docs: readonly LibraryDoc[]): Promise<void> {
    const now = new Set(docs.map((d) => d.id));
    for (const row of await quiet(all('docs', owner), [])) {
      if (!onlyHere(row.doc) && !now.has(row.id)) {
        await deviceStore.dropDoc(owner, row.id);
        await deviceStore.dropFile(owner, row.id);
      }
    }
    for (const doc of docs) await deviceStore.putDoc(owner, doc);
  },

  async file(owner: string, id: string): Promise<KeptFile | null> {
    const row = await quiet(getRow('files', owner, id), undefined);
    if (!row) return null;
    void quiet(put('files', { ...row, usedAt: Date.now() }, false), undefined);
    return { blob: row.blob, compression: row.compression };
  },
  hasFile: async (owner: string, id: string): Promise<boolean> => Boolean(await quiet(getRow('files', owner, id), undefined)),

  /** `only`: this is the one copy, so failing to keep it is an error (DeviceFullError); a copy to read offline just is not kept. */
  async putFile(owner: string, id: string, file: KeptFile, only: boolean): Promise<void> {
    const row: FileRow = { owner, id, ...file, size: file.blob.size, usedAt: Date.now(), only };
    if (!only && file.blob.size > DEVICE_CACHE_BYTES / 2) return;
    try {
      await put('files', row, false);
    } catch {
      if (only) throw new DeviceFullError();
    }
    if (!only) await quiet(deviceStore.trim(owner), undefined);
  },
  dropFile: (owner: string, id: string): Promise<void> => quiet(drop('files', owner, id), undefined),
  /** Let the copies opened longest ago go, down to what this device keeps. */
  async trim(owner: string): Promise<void> {
    const copies = (await all('files', owner)).filter((r) => !r.only).sort((a, b) => a.usedAt - b.usedAt);
    let total = copies.reduce((n, r) => n + r.size, 0);
    for (const row of copies) {
      if (total <= DEVICE_CACHE_BYTES) break;
      await drop('files', owner, row.id);
      total -= row.size;
    }
  },

  changes: (owner: string): Promise<ChangeRow[]> => quiet(all('changes', owner), []),
  putChange: (change: ChangeRow): Promise<void> => quiet(put('changes', change), undefined),
  dropChange: (owner: string, id: string): Promise<void> => quiet(drop('changes', owner, id), undefined),

  /** Whether the account held nothing when it last said what it holds. Kept as the shelf is: not for a session that ends with its tab. */
  noteEmpty(owner: string, empty: boolean): void {
    try {
      if (empty && onDisk() && !left.has(owner)) localStorage.setItem(EMPTY_KEY + owner, '1');
      else localStorage.removeItem(EMPTY_KEY + owner);
    } catch {
      /* storage is blocked: after a reload nobody knows it was empty, and the page says so */
    }
  },
  wasEmpty(owner: string): boolean {
    try {
      return onDisk() && localStorage.getItem(EMPTY_KEY + owner) !== null;
    } catch {
      return false;
    }
  },

  /** Whose shelf is on screen from now on. */
  nowFor(owner: string, before: string): void {
    left.add(before);
    left.delete(owner);
  },

  /**
   * The account leaves this device: its shelf and its opened files go. What exists nowhere else stays under its own name
   * and is back when it signs in again: files kept only here, and places and highlights not sent yet.
   */
  async forgetAccount(owner: string): Promise<void> {
    left.add(owner);
    deviceStore.noteEmpty(owner, false);
    const keep = new Set((await quiet(all('docs', owner, true), [])).filter((r) => onlyHere(r.doc)).map((r) => r.id));
    for (const name of ['docs', 'files'] as const) {
      for (const row of await quiet(all(name, owner, true), [])) if (!keep.has(row.id)) await quiet(drop(name, owner, row.id), undefined);
    }
  }
};

/** A link kept on this device only has an id of its own kind; the account's have plain ones. */
export const DEVICE_LINK = 'device-';
