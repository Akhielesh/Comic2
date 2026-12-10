/**
 * useRefreshWhenStale — read fresh data when someone comes back to it, never on a clock (CLAUDE.md "Keep it
 * sleepable": one open tab that calls /api on a timer keeps the backend container awake all day).
 *
 * `refresh()` runs only at one of these moments, and only when the hook is enabled, the element is on screen, the tab
 * is visible, and the data is missing or older than `staleAfterMs`:
 *
 *   - the element comes into view, or back into view (useInViewPause's one shared IntersectionObserver);
 *   - the person comes back (the tab visible again, focus, the network back): the resume coordinator's `later` lane
 *     (services/resume.ts, RES-1), so a dashboard never reads in the same instant as the urgent catch-up;
 *   - the hook mounts, or is enabled, with nothing loaded yet (`lastAt` null).
 *
 * There is no timer here, so a widget nobody looks at asks for nothing, and one someone is looking at refreshes on
 * their Refresh tap or on their return. Where IntersectionObserver is missing the element counts as on screen.
 *
 * A read the hook starts counts as a read for staleness until `lastAt` moves: a read that fails (or is still in flight,
 * or brings back data with the same time) leaves `lastAt` where it was, so the next return waits a full `staleAfterMs`
 * after the attempt instead of asking a failing source again on every focus, tab switch or scroll back. `lastAt` going
 * to none (a new account, a reset) clears that and reads at once. A Refresh tap calls `refresh` directly, so it never
 * waits. `refresh` should still ignore a call while its own read is in flight.
 */
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useInViewPause } from './useInViewPause';
import { onReturn } from '../../services/resume';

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
  // When this hook last called refresh(). It stands in for `lastAt` until a read moves `lastAt` past it.
  const triedAt = useRef<number | null>(null);

  const check = useCallback(() => {
    const { lastAt, staleAfterMs, refresh, enabled = true } = latest.current;
    if (!enabled || !onScreen.current || tabHidden()) return;
    const now = Date.now();
    const read = lastReadAt(lastAt);
    const since = Math.max(read ?? -Infinity, triedAt.current ?? -Infinity);
    if (Number.isFinite(since) && now - since < staleAfterMs) return;
    triedAt.current = now;
    refresh();
  }, []);

  useInViewPause(ref, (inView) => {
    onScreen.current = inView;
    if (inView) check();
  });

  useEffect(
    () =>
      onReturn(
        () => {
          if (!tabHidden()) check();
        },
        { lane: 'later' }
      ),
    [check]
  );

  // Mounted (or re-enabled) with nothing loaded: read as soon as it is on screen. A loaded view waits for a return.
  // Data that goes back to none (a new account, a reset) is new: an earlier attempt no longer holds the read back.
  const empty = lastReadAt(options.lastAt) === null;
  const enabled = options.enabled ?? true;
  const wasEmpty = useRef(empty);
  useEffect(() => {
    if (empty && !wasEmpty.current) triedAt.current = null;
    wasEmpty.current = empty;
    if (empty && enabled) check();
  }, [check, empty, enabled]);
}
