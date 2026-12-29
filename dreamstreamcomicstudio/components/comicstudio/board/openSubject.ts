// The character or place whose own page is open in the Cast tab, kept outside React so the side panel, the breadcrumb and
// the chat's "Edit character" can open one, and a click on another character while a page is open switches to it.
// Leaving the tab closes it: a tab always opens on its wall.

import { useEffect, useSyncExternalStore } from 'react';

export interface BoardSubject {
  kind: 'character' | 'place';
  id: string;
}

let open: BoardSubject | null = null;
let mounts = 0;
const listeners = new Set<() => void>();

const set = (next: BoardSubject | null) => {
  if (open === next || (open && next && open.kind === next.kind && open.id === next.id)) return;
  open = next;
  listeners.forEach((run) => run());
};

export const openSubject = (subject: BoardSubject): void => set(subject);
export const closeSubject = (): void => set(null);

const subscribe = (run: () => void) => {
  listeners.add(run);
  return () => void listeners.delete(run);
};
const get = () => open;

/** The open one, for the Cast tab that shows it. */
export function useOpenSubject(): BoardSubject | null {
  useEffect(() => {
    mounts += 1;
    return () => {
      mounts -= 1;
      // After this commit: a remount (React's development check) keeps what was just opened.
      queueMicrotask(() => {
        if (!mounts) set(null);
      });
    };
  }, []);
  return useSyncExternalStore(subscribe, get, get);
}
