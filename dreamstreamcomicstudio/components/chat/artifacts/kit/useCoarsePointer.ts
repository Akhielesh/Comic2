import { useSyncExternalStore } from 'react';

const QUERY = '(pointer: coarse)';

const media = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;

const subscribe = (notify: () => void): (() => void) => {
  const mql = media();
  mql?.addEventListener?.('change', notify);
  return () => mql?.removeEventListener?.('change', notify);
};

/** True while the main pointer is a finger (a phone, a tablet without a mouse). */
export const useCoarsePointer = (): boolean => useSyncExternalStore(subscribe, () => media()?.matches ?? false, () => false);
