import { useSyncExternalStore } from 'react';

// A value the 3D stage reports many times a second (the view's angle, the assembly's progress, the part
// under the pointer). Kept outside React state so that only the small readout that shows it draws again,
// not the whole workspace with its part list and reports.

export interface Signal<T> {
  get: () => T;
  /** Tells the readers only when the value really changed. */
  set: (next: T) => void;
  subscribe: (listener: () => void) => () => void;
}

export const createSignal = <T,>(initial: T, same: (a: T, b: T) => boolean = Object.is): Signal<T> => {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (same(value, next)) return;
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
};

export const useSignal = <T,>(signal: Signal<T>): T => useSyncExternalStore(signal.subscribe, signal.get, signal.get);
