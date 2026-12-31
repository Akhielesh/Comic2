import { useSyncExternalStore } from 'react';

// One live 3D view at a time. A browser gives a page only a handful of WebGL contexts, and a chat can hold
// many design cards, so the card the person last opened or scrolled to is the live one and the others fall
// back to their flat picture.

let active: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const claimViewer = (id: string): void => {
  if (active === id) return;
  active = id;
  emit();
};

export const releaseViewer = (id: string): void => {
  if (active !== id) return;
  active = null;
  emit();
};

export const activeViewer = (): string | null => active;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useIsActiveViewer = (id: string): boolean => useSyncExternalStore(subscribe, () => active === id, () => false);
