/**
 * useRefreshWhenStale — read fresh data when someone comes back to it, never on a clock (CLAUDE.md "Keep it
 * sleepable": one open tab that calls /api on a timer keeps the backend container awake all day).
 *
 * `refresh()` runs only at one of these moments, and only when the hook is enabled, the element is on screen, the tab
 * is visible, and the data is missing or older than `staleAfterMs`:
 *
 *   - the element comes into view, or back into view (useInViewPause's one shared IntersectionObserver);
 *   - the window regains focus, or the tab becomes visible again;
 *   - the hook mounts, or is enabled, with nothing loaded yet (`lastAt` null).
 *
 * There is no timer here, so a widget nobody looks at asks for nothing, and one someone is looking at refreshes on
 * their Refresh tap or on their return. Where IntersectionObserver is missing the element counts as on screen.
 * `refresh` should ignore a call while its own read is in flight (focus and visibility can arrive together).
 */
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useInViewPause } from './useInViewPause';

export interface RefreshWhenStaleOptions {
  /** When the shown data was read (ms since the epoch, or an ISO time); null or undefined when nothing is loaded. */
  lastAt: number | string | null | undefined;
  /** How old the data may get before a return reads it again. */
  staleAfterMs: number;
  /** Reads the data again. */
  refresh: () => void;
  /** False holds every automatic read (a paused or frozen view). Default true. */
  enabled?: boolean;
}

/** The time `lastAt` names, in ms; null when it names none. */
export const lastReadAt = (lastAt: RefreshWhenStaleOptions['lastAt']): number | null => {
  if (lastAt === null || lastAt === undefined || lastAt === '') return null;
  const ms = typeof lastAt === 'number' ? lastAt : Date.parse(lastAt);
  return Number.isFinite(ms) ? ms : null;
};

/** True when data read at `lastAt` should be read again on a return (`now` defaults to the clock). */
export const isStale = (lastAt: RefreshWhenStaleOptions['lastAt'], staleAfterMs: number, now = Date.now()): boolean => {
  const at = lastReadAt(lastAt);
  return at === null || now - at >= staleAfterMs;
};

const tabHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export function useRefreshWhenStale<T extends Element>(ref: RefObject<T | null>, options: RefreshWhenStaleOptions): void {
  const latest = useRef(options);
  latest.current = options;
  // Before the observer's first report the element is not known to be on screen; without an observer it always is.
  const onScreen = useRef(typeof IntersectionObserver === 'undefined');

  const check = useCallback(() => {
    const { lastAt, staleAfterMs, refresh, enabled = true } = latest.current;
    if (!enabled || !onScreen.current || tabHidden()) return;
    if (!isStale(lastAt, staleAfterMs)) return;
    refresh();
  }, []);

  useInViewPause(ref, (inView) => {
    onScreen.current = inView;
    if (inView) check();
  });

  useEffect(() => {
    const onReturn = () => {
      if (!tabHidden()) check();
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [check]);

  // Mounted (or re-enabled) with nothing loaded: read as soon as it is on screen. A loaded view waits for a return.
  const empty = lastReadAt(options.lastAt) === null;
  const enabled = options.enabled ?? true;
  useEffect(() => {
    if (empty && enabled) check();
  }, [check, empty, enabled]);
}
