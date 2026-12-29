// App's view, and the way it changes. A navigation is a transition: the screen the person is on stays, live, until the
// next one can be shown whole; `pendingView` names what is on its way. Only services/appHistory.ts writes history, and
// App's URL sync waits for the new screen.

import { useCallback, useRef, useState, useTransition } from 'react';
import { prefetchView } from './viewPrefetch';

export interface AppNavigation<V extends string> {
  /** The view on screen. */
  view: V;
  /** The view asked for and not on screen yet. */
  pendingView: V | null;
  /** Go to a view, keeping this one on screen until the next is ready. */
  navigate(view: V): void;
  /** Show a view at once: page load, sign-in and sign-out, where the old screen must not stay. Not a move. */
  setViewNow: React.Dispatch<React.SetStateAction<V>>;
  /** State that belongs to the view (the open comic): changed with it, never before it. */
  withView(change: () => void): void;
  /** Counts the person's moves: something slow that would open a view asks whether they have gone elsewhere since. */
  moves: { current: number };
}

export function useAppNavigation<V extends string>(initial: V): AppNavigation<V> {
  const [view, setView] = useState<V>(initial);
  const [isPending, startTransition] = useTransition();
  const target = useRef<V | null>(null);
  const moves = useRef(0);
  const navigate = useCallback((next: V) => {
    moves.current += 1;
    target.current = next;
    void prefetchView(next);
    startTransition(() => setView(next));
  }, []);
  const setViewNow = useCallback<React.Dispatch<React.SetStateAction<V>>>((next) => {
    target.current = null;
    setView(next);
  }, []);
  const withView = useCallback((change: () => void) => startTransition(change), []);
  return { view, pendingView: isPending && target.current !== view ? target.current : null, navigate, setViewNow, withView, moves };
}
