// The takes this person kept in this visit ("Keep it"): the Change card's Keep and the chat's own chip write the same
// list, so a picture kept in one place is not asked about in the other. It lives with the chat, which loads first: the
// Change card (layout/, loaded when it is needed) reads it from here, never the other way round.

import { useSyncExternalStore } from 'react';

const kept = new Set<string>();
const listeners = new Set<() => void>();
const keyOf = (docId: string, path: string) => `${docId}:${path}`;
const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
const tell = () => [...listeners].forEach((cb) => cb());

/** Keep: the question about this take goes for the rest of the visit. */
export const keepTake = (docId: string, path: string): void => {
  kept.add(keyOf(docId, path));
  tell();
};
/** The person kept this take in this visit. */
export const isTakeKept = (docId: string, path: string): boolean => kept.has(keyOf(docId, path));
/** The same, followed live. */
export const useTakeKept = (docId: string | undefined, path: string | undefined): boolean =>
  useSyncExternalStore(
    subscribe,
    () => !!docId && !!path && isTakeKept(docId, path),
    () => false
  );
/** Tests and the QA harness only. */
export const __resetKeptTakes = (): void => {
  kept.clear();
  tell();
};
