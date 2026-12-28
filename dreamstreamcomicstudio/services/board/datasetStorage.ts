// Where datasets are kept on this device: its own small IndexedDB, or memory when the browser has none.

export interface DatasetStorage {
  all(): Promise<unknown[]>;
  get(id: string): Promise<unknown>;
  put(record: { id: string }): Promise<void>;
  drop(id: string): Promise<void>;
}

const DB = 'ds-board-data';
const STORE = 'datasets';

const open = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      // Another tab may need to upgrade or clear it later.
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });

export const idbStorage = (): DatasetStorage => {
  let db: Promise<IDBDatabase> | null = null;
  const run = async <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const attempt = async () => {
      db ??= open();
      const conn = await db;
      return new Promise<T>((resolve, reject) => {
        const tx = conn.transaction(STORE, mode);
        const req = work(tx.objectStore(STORE));
        // A write only counts once the transaction finishes: a full disk aborts it after the request succeeded.
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    };
    try {
      return await attempt();
    } catch (error) {
      if ((error as DOMException | null)?.name !== 'InvalidStateError') {
        db = null;
        throw error;
      }
      db = null;
      return attempt();
    }
  };
  return {
    all: () => run<unknown[]>('readonly', (s) => s.getAll()),
    get: (id) => run<unknown>('readonly', (s) => s.get(id)),
    put: async (record) => void (await run('readwrite', (s) => s.put(record))),
    drop: async (id) => void (await run('readwrite', (s) => s.delete(id)))
  };
};

export const memoryStorage = (): DatasetStorage => {
  const map = new Map<string, unknown>();
  return {
    all: async () => [...map.values()],
    get: async (id) => map.get(id),
    put: async (r) => void map.set(r.id, structuredClone(r)),
    drop: async (id) => void map.delete(id)
  };
};
