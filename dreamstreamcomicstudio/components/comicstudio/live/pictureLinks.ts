// What this page already knows about a comic's pictures, so going from one screen to another never starts from blank:
//
//   - the link book: the signed links a comic last had, per account and comic, in memory only. Coming back to a comic in
//     the same page starts with the links that still work (useStudio seeds them with the recalled comic);
//   - the pictures that have loaded: private art is served with max-age=0, so a picture that leaves the screen would be
//     asked for again when it returns. A held <img> keeps it in the page's own image list, and the next frame that shows
//     the same file paints at once. A link renewed for the same file never downloads it a second time;
//   - the open studio's answer about a file it cannot link (refused, or given up on), and its Try again.
//
// Links are credentials: nothing here reaches storage, and another account or a refusal clears it.

import { useSyncExternalStore } from 'react';
import { identityKey, onForgetOtherIdentities } from '../../../services/sessionIdentity';
import type { UrlEntry } from '../signedAssets';

// ── The link book ────────────────────────────────────────────────────────────

/** A recalled link must still work for a moment: long enough for the picture's own request to start. */
const RECALL_MARGIN_MS = 10_000;
/** Comics whose links are kept (the oldest go first), as many as the snapshot keeps. */
const BOOK_MAX = 8;

interface Shelf {
  accountId: string;
  urls: Record<string, UrlEntry>;
}

const book = new Map<string, Shelf>();
const keyOf = (accountId: string, projectId: string): string => `${accountId}\u0000${projectId}`;

/** Keep the links this comic has now. Cheap: a reference. */
export function rememberLinks(accountId: string, projectId: string, urls: Record<string, UrlEntry>): void {
  if (!accountId || !projectId) return;
  const key = keyOf(accountId, projectId);
  book.delete(key);
  book.set(key, { accountId, urls });
  if (book.size > BOOK_MAX) book.delete(book.keys().next().value as string);
}

/** The links that still work for this account's comic. */
export function recallLinks(accountId: string, projectId: string, now = Date.now()): Record<string, UrlEntry> {
  const shelf = accountId ? book.get(keyOf(accountId, projectId)) : undefined;
  if (!shelf) return {};
  return Object.fromEntries(Object.entries(shelf.urls).filter(([, entry]) => entry && entry.expiresAt - now > RECALL_MARGIN_MS));
}

export function forgetLinks(accountId: string, projectId: string): void {
  book.delete(keyOf(accountId, projectId));
}

// ── Pictures that have loaded ────────────────────────────────────────────────

export interface LoadedPicture {
  /** The stored file it is (one size of one picture). */
  file: string;
  url: string;
  width: number;
}

/** Held pictures: about a long book's worth of card-sized files. */
const HELD_MAX = 160;
/** Full-size originals are shown, never held: one can be 30 MB decoded. */
const HELD_MAX_WIDTH = 1200;

const held = new Map<string, LoadedPicture & { img: HTMLImageElement | null }>();
/** The last file that loaded for a picture, whatever its size: what a frame can show while it waits. */
const lastOf = new Map<string, string>();

/** One stored file: its URL without the signature. A data: or blob: URL is its own file. */
export const fileOf = (url: string): string => (/^(data|blob):/i.test(url) ? url : url.split(/[?#]/)[0]);

/** A frame showed this picture. */
export function noteLoaded(path: string, img: HTMLImageElement, url: string): void {
  const width = img.naturalWidth;
  if (!path || !url || !width || width > HELD_MAX_WIDTH || /^(data|blob):/i.test(url)) return;
  const file = fileOf(url);
  const known = held.get(file);
  held.delete(file);
  let keep = known?.url === url ? known.img : null;
  if (!keep && typeof Image !== 'undefined') {
    keep = new Image();
    keep.decoding = 'async';
    keep.src = url;
  }
  held.set(file, { file, url, width, img: keep });
  lastOf.set(path, file);
  while (held.size > HELD_MAX) held.delete(held.keys().next().value as string);
}

/** The loaded copy of the file behind `url`, or without a url the last one shown for this picture. */
export function loadedPicture(path: string, url?: string): LoadedPicture | undefined {
  // The file's name carries its bucket, so a picture that moved to the private store is never shown from the old one.
  const file = url ? fileOf(url) : lastOf.get(path);
  return file ? held.get(file) : undefined;
}

/** A held copy that would not paint again (the browser let go of it and its link has run out). */
export function dropFile(url: string): void {
  const file = fileOf(url);
  held.delete(file);
  for (const [path, last] of lastOf) if (last === file) lastOf.delete(path);
}

export function dropLoaded(path: string): void {
  const file = lastOf.get(path);
  if (file) held.delete(file);
  lastOf.delete(path);
}

// ── What the studio says about a file ────────────────────────────────────────

/** `denied`: the server will not link it (never show it). `gave_up`: tries ran out (what is on screen may stay). */
export type PictureTrouble = 'denied' | 'gave_up';

export interface PictureLinks {
  trouble(path: string): PictureTrouble | undefined;
  /** Ask for these files again, now. */
  retry(paths: string[]): void;
}

let current: PictureLinks | null = null;
let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version += 1;
  listeners.forEach((run) => run());
};

/** The studio on screen answers for its pictures until the returned function runs. */
export function providePictureLinks(links: PictureLinks): () => void {
  current = links;
  changed();
  return () => {
    if (current !== links) return;
    current = null;
    changed();
  };
}

/** A file was refused, given up on or asked for again. */
export const pictureLinksChanged = changed;

const subscribe = (run: () => void) => {
  listeners.add(run);
  return () => void listeners.delete(run);
};
const snapshot = () => version;

/** The open studio's answers, or null outside one (a gallery, a public page). */
export function usePictureLinks(): PictureLinks | null {
  useSyncExternalStore(subscribe, snapshot, snapshot);
  return current;
}

onForgetOtherIdentities((keep) => {
  for (const [key, shelf] of [...book]) if (identityKey(shelf.accountId) !== keep) book.delete(key);
  held.clear();
  lastOf.clear();
});
