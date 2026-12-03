// One store per kind of per-identity record (services/sessionIdentity.ts): a value per identity in module memory for
// this page, mirrored to this tab's sessionStorage for a reload. Every storage read and write sits in try/catch: a
// private window or a full quota only loses the reload, never what is on screen. Anything read back goes through the
// store's own decode; nothing stored is trusted, and an oversized record reads as empty.

import { IDENTITY_RECORDS, onForgetOtherIdentities, type IdentityRecord } from './sessionIdentity';

export interface IdentityStore<T> {
  /** This identity's value (the same object until it changes, as useSyncExternalStore needs). */
  read(key: string): T;
  /** Replace this identity's value, in memory and in this tab's storage, and tell the subscribers. */
  write(key: string, next: T): void;
  subscribe(listener: () => void): () => void;
  /** Test helper: forget every value in memory, as a reload does (storage is the test's own to clear). */
  resetForTests(): void;
}

const sessionStore = (): Storage | null => {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

export const createIdentityStore = <T>(
  record: IdentityRecord,
  opts: {
    empty: T;
    /** A stored record longer than this reads as empty. */
    maxChars: number;
    /** A stored record (parsed JSON) as a valid value; anything malformed reads as `empty`. */
    decode: (raw: unknown) => T;
    /** The record to store, or null to remove it (an empty value). */
    encode: (value: T) => string | null;
  }
): IdentityStore<T> => {
  const prefix = IDENTITY_RECORDS[record];
  const memory = new Map<string, T>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((fn) => fn());

  const read = (key: string): T => {
    if (memory.has(key)) return memory.get(key) as T;
    let loaded = opts.empty;
    try {
      const raw = sessionStore()?.getItem(prefix + key);
      if (raw && raw.length <= opts.maxChars) loaded = opts.decode(JSON.parse(raw));
    } catch {
      loaded = opts.empty;
    }
    memory.set(key, loaded);
    return loaded;
  };

  const write = (key: string, next: T): void => {
    memory.set(key, next);
    try {
      const store = sessionStore();
      if (store) {
        const raw = opts.encode(next);
        if (raw === null) store.removeItem(prefix + key);
        else store.setItem(prefix + key, raw);
      }
    } catch {
      /* private mode or a full quota: the value still holds for this page */
    }
    notify();
  };

  // A sign-out or another account: the other identities' values leave memory (sessionIdentity sweeps the storage).
  onForgetOtherIdentities((keep) => {
    let changed = false;
    for (const k of [...memory.keys()]) {
      if (k !== keep) {
        memory.delete(k);
        changed = true;
      }
    }
    if (changed) notify();
  });

  return {
    read,
    write,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    resetForTests: () => {
      memory.clear();
      notify();
    }
  };
};
