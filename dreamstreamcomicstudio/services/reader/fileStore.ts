// Files kept on this device so they open again at once and without a connection: what an address gave, and a file on a
// message that was too large to travel with it (services/chatFiles/keep.ts). By the hash of their bytes and by owner.
//
// There is no second store: the bytes lie in the library's own device store (services/library/deviceStore.ts, "files"),
// which is one IndexedDB for each browser, tags every row with its owner, keeps a budget by letting the file opened longest
// ago go, holds everything in memory for a session that ends with its tab, and is emptied for an account when it signs out
// or is deleted (forgetLibraryOf, contexts/AuthContext.tsx). Which address gave which file is one more, small row there.
//
// Not kept here: what the library, a message or a mail account holds already. Where the reading stopped and what was marked
// is in deviceNotes.ts.
import { deviceStore } from '../library/deviceStore';
import { libraryOwner } from '../library/owner';
import type { FileKey } from './types';

/** One file larger than this is read and not kept: it would push too much else out. */
export const KEEP_FILE_BYTES = 60 * 1024 * 1024;
/** How many addresses are remembered, the newest. */
const LINKS = 200;

interface Link {
  key: FileKey;
  name: string;
  /** When it was fetched (ms). */
  at: number;
}
type Links = Record<string, Link>;

const fileId = (key: FileKey): string => `reader-file:${key}`;
const LINKS_ID = 'reader-links';

const readLinks = async (owner: string): Promise<Map<string, Link>> => {
  try {
    const kept = await deviceStore.file(owner, LINKS_ID);
    return new Map(kept ? Object.entries(JSON.parse(await kept.blob.text()) as Links) : []);
  } catch {
    return new Map();
  }
};

/** One change at a time, in this tab and between tabs, so two readers do not write over each other. */
let turn: Promise<unknown> = Promise.resolve();
const changeLinks = (owner: string, edit: (links: Map<string, Link>) => void): Promise<void> => {
  const work = async (): Promise<void> => {
    const links = await readLinks(owner);
    edit(links);
    const newest = [...links].sort((a, b) => b[1].at - a[1].at).slice(0, LINKS);
    // Small, so never cleared to make room; it goes with its owner like the files.
    await deviceStore.putFile(owner, LINKS_ID, { blob: new Blob([JSON.stringify(Object.fromEntries(newest))], { type: 'application/json' }), compression: 'none' }, true);
  };
  const alone = (): Promise<unknown> => (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('dreamstream-reader-links', work) : work());
  const mine = turn.then(alone).then(() => undefined, () => undefined);
  turn = mine;
  return mine;
};

export const fileStore = {
  /** Keep a file; `url` when an address gave it. One that is too large, or a full device, is simply not kept. */
  async keep(key: FileKey, blob: Blob, about: { name: string; url?: string }): Promise<void> {
    const { name, url } = about;
    const owner = libraryOwner();
    if (blob.size > KEEP_FILE_BYTES) return;
    await deviceStore.putFile(owner, fileId(key), { blob, compression: 'none' }, false);
    if (url) await changeLinks(owner, (links) => void links.set(url, { key, name, at: Date.now() }));
  },
  async get(key: FileKey): Promise<Blob | null> {
    return (await deviceStore.file(libraryOwner(), fileId(key)))?.blob ?? null;
  },
  /** What an address gave the last time, when it is still here. */
  async byLink(url: string): Promise<(Link & { blob: Blob }) | null> {
    const link = (await readLinks(libraryOwner())).get(url);
    const blob = link ? await fileStore.get(link.key) : null;
    return link && blob ? { ...link, blob } : null;
  },
  /** Forget what an address gave, so it is fetched again. */
  forgetLink: (url: string): Promise<void> => changeLinks(libraryOwner(), (links) => void links.delete(url))
};
