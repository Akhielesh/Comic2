import React, { createContext, useCallback, useContext, useRef, useState, useSyncExternalStore } from 'react';

// How a card is being looked at: its range tab, its hidden series, its chart style. The frame holds this for the card
// so the expanded copy opens on the view the inline one was on, and closing it leaves the inline one where the
// expanded copy was. Outside a frame it is ordinary component state.

class ViewStore {
  private values = new Map<string, unknown>();
  private listeners = new Set<() => void>();
  subscribe = (notify: () => void): (() => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };
  get = (name: string): unknown => this.values.get(name);
  set = (name: string, value: unknown): void => {
    if (Object.is(this.values.get(name), value)) return;
    this.values.set(name, value);
    this.listeners.forEach((notify) => notify());
  };
}

const WidgetViewContext = createContext<ViewStore | null>(null);

export const WidgetViewProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const store = useRef<ViewStore | null>(null);
  store.current ??= new ViewStore();
  return <WidgetViewContext.Provider value={store.current}>{children}</WidgetViewContext.Provider>;
};

const nothing = () => () => undefined;

/** useState for a card's view, shared by every copy of the card in its frame. */
export function useWidgetView<T>(name: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const store = useContext(WidgetViewContext);
  const [local, setLocal] = useState<T>(initial);
  const shared = useSyncExternalStore(store?.subscribe ?? nothing, () => store?.get(name), () => undefined) as T | undefined;
  const value = store ? shared ?? local : local;
  const latest = useRef(value);
  latest.current = value;
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      const resolved = typeof next === 'function' ? (next as (prev: T) => T)(latest.current) : next;
      latest.current = resolved;
      if (store) store.set(name, resolved);
      else setLocal(resolved);
    },
    [store, name]
  );
  return [value, set];
}
