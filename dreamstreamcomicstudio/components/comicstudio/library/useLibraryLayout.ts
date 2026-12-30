import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepLayout, layoutKey, readLayout, type LibraryLayout } from '../../../services/libraryLayout';

interface Held {
  owner: string | null;
  layout: LibraryLayout;
  /** False when this device would not keep the last change: it then lasts for this visit. */
  kept: boolean;
}

/**
 * How this account (null: a guest) has arranged the Library, and the one way to change it. The page follows at once;
 * another tab of the same account follows when the browser says its copy changed.
 */
export function useLibraryLayout(owner: string | null) {
  const [held, setHeld] = useState<Held>(() => ({ owner, layout: readLayout(owner), kept: true }));
  const current = useMemo<Held>(() => (held.owner === owner ? held : { owner, layout: readLayout(owner), kept: true }), [held, owner]);
  const now = useRef(current);
  now.current = current;

  const change = useCallback((next: LibraryLayout) => {
    const before = now.current;
    if (next === before.layout) return;
    const held = { owner: before.owner, layout: next, kept: keepLayout(before.owner, next) };
    now.current = held;
    setHeld(held);
  }, []);

  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === layoutKey(owner)) setHeld({ owner, layout: readLayout(owner), kept: true });
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [owner]);

  return { layout: current.layout, kept: current.kept, change };
}
