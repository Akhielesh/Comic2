// Whose library this tab shows. Small on purpose: the sign-in code tells it, and the library itself (store.ts) loads
// only when somebody opens it.
import { identityKey } from '../sessionIdentity';
import { deviceStore } from './deviceStore';

const ownerOf = (accountId: string | null | undefined): string => identityKey(accountId?.toLowerCase());

/** The library of a person nobody signed in for: this device only. */
export const GUEST = ownerOf(null);

let owner = GUEST;
const watchers = new Set<(owner: string) => void>();

export const libraryOwner = (): string => owner;
export const setLibraryOwner = (accountId: string | null | undefined): void => {
  const next = ownerOf(accountId);
  deviceStore.nowFor(next, owner);
  if (next === owner) return;
  owner = next;
  watchers.forEach((w) => w(next));
};
export const onLibraryOwner = (watcher: (owner: string) => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

/** Where the places and highlights of files that are only read, not kept, stand on this device (services/reader/deviceNotes.ts). */
export const readerNotesKey = (of: string): string => `ds.readerNotes.v1:${of}`;

/** An account leaves this device: its shelf, the files opened here and what it marked in others go (its own library keeps its own). */
export const forgetLibraryOf = async (accountId: string | null | undefined): Promise<void> => {
  if (!accountId) return;
  try {
    localStorage.removeItem(readerNotesKey(ownerOf(accountId)));
    sessionStorage.removeItem(readerNotesKey(ownerOf(accountId)));
  } catch {
    /* storage is blocked: nothing was kept there */
  }
  await deviceStore.forgetAccount(ownerOf(accountId));
};
