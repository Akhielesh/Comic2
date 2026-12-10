// The resume coordinator (RES-1, owner decision 25; docs/features/reliability.md): ONE place that hears the page come
// back and decides, once, what catches up and in what order.
//
// Before it, every view listened to visibilitychange, focus and online on its own, so a phone coming back fired them
// all at the same instant: the studio read the whole comic, the art renewal signed links the read was already
// re-signing, the side panel, the usage line and My comics each read too, and the first of those requests usually met a
// backend still waking up (a 503, or a fetch the OS had not reconnected yet). Each failure became its own error.
//
// What this module does:
//   - One set of page listeners (visibilitychange, pagehide, pageshow, freeze, resume, blur, focus, online).
//     A RETURN is: the tab visible again, a page restored from the back/forward cache (pageshow `persisted`), a frozen
//     page resumed, the network back, or focus after a real absence (a blur of FOCUS_RETURN_MIN_MS; a focus with no
//     blur seen counts). Everything a waking browser sends within RETURN_COLLAPSE_MS of the end of an absence is that
//     one return; a hide in between starts a new absence, so the show after it is a return of its own.
//   - Lanes. `urgent` handlers run at once (the studio's one catch-up read). `soon` handlers run once every urgent
//     handler's promise has settled (renewing art the catch-up did not already renew). `later` handlers run
//     LATER_GAP_MS after that (side panel, usage, My comics, dashboards, notifications), so non-urgent reads never race
//     the read that matters. With no urgent read under way (no studio open) there is nothing to space them from, and
//     they run at once, in order. Hiding again cancels any lane not yet run. Each handler runs at most once per return.
//   - The quiet window (`isQuiet`): while the page is hidden, until the urgent lane has settled after a return, and for
//     QUIET_TAIL_MS after the page was shown again. A request that fails, a stream that drops or an image that will not
//     load in it is the browser waking up, never an error to show (apiClient, appStatus and the studio's streams ask).
//   - `quietRetry`: a bounded backoff for a backend that is waking (WAKE_DELAYS_MS: 1, 2, 4, 8 and 15 s, then give up).
//     It ends on success, on an error that is not a wake, when its signal aborts (the page hid or the view went), or at
//     the cap. A retry sleep, not a timer chain: nothing here repeats on a clock, and every timer is local and cleared.
//   - `shareRead`: concurrent identical reads share one promise.
//
// No request is made here; callers own theirs. Dependency-free (services/apiClient imports it).

export type ReturnCause = 'visible' | 'pageshow' | 'resume' | 'online' | 'focus';
export type ReturnLane = 'urgent' | 'soon' | 'later';

export interface ReturnInfo {
  cause: ReturnCause;
  /** How long the page was away (hidden, frozen or without focus), 0 when unknown. */
  awayMs: number;
  /** The device says it is online. */
  online: boolean;
  at: number;
}

export type ReturnHandler = (info: ReturnInfo) => unknown;

/** Events a waking browser sends together count as one return. */
export const RETURN_COLLAPSE_MS = 1500;
/** A window that lost focus for less than this (a glance at another window) has not been away. */
export const FOCUS_RETURN_MIN_MS = 10_000;
/** The gap between the `soon` lane and the `later` lane. */
export const LATER_GAP_MS = 1200;
/** The longest the `soon` lane waits for the urgent handlers (their bounded retries end well before). */
export const SOON_MAX_WAIT_MS = 35_000;
/** After the page is shown again, failures this soon are still the browser waking up. */
export const QUIET_TAIL_MS = 10_000;
/** The waits between tries while a backend wakes: six tries over about 30 seconds, then a real error. */
export const WAKE_DELAYS_MS: readonly number[] = [1000, 2000, 4000, 8000, 15_000];

const now = (): number => Date.now();

const docHidden = (): boolean => {
  try {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
  } catch {
    return false;
  }
};

const deviceOnline = (): boolean => {
  try {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  } catch {
    return true;
  }
};

interface State {
  installed: boolean;
  /** When the page went hidden, frozen or into the back/forward cache (null while shown). */
  awaySince: number | null;
  frozen: boolean;
  /** When the page was last shown again after being away. */
  shownAt: number;
  blurAt: number | null;
  lastReturnAt: number;
  /** The latest return ended a real absence (hidden, frozen, away from the window): its burst collapses into it. */
  lastReturnAway: boolean;
  /** The urgent lane of the latest return has not settled yet. */
  settling: boolean;
  /** Bumped by every return and every hide: a lane of an older run does not start. */
  run: number;
  timers: Set<ReturnType<typeof setTimeout>>;
  lanes: Record<ReturnLane, Set<ReturnHandler>>;
  hide: Set<() => void>;
  show: Set<() => void>;
  teardown: (() => void) | null;
}

const fresh = (): State => ({
  installed: false,
  awaySince: null,
  frozen: false,
  shownAt: -Infinity,
  blurAt: null,
  lastReturnAt: -Infinity,
  lastReturnAway: false,
  settling: false,
  run: 0,
  timers: new Set(),
  lanes: { urgent: new Set(), soon: new Set(), later: new Set() },
  hide: new Set(),
  show: new Set(),
  teardown: null
});

let s: State = fresh();

const later = (ms: number, fn: () => void): void => {
  const t = setTimeout(() => {
    s.timers.delete(t);
    fn();
  }, ms);
  s.timers.add(t);
};

const clearTimers = (): void => {
  for (const t of s.timers) clearTimeout(t);
  s.timers.clear();
};

const each = (fns: Iterable<() => void>): void => {
  for (const fn of [...fns]) {
    try {
      fn();
    } catch {
      /* one listener never stops the others */
    }
  }
};

/** The page is hidden or frozen (nobody is looking: nothing should read or show an error). */
export const pageAway = (): boolean => s.frozen || docHidden();

const goAway = (): void => {
  if (s.awaySince === null) s.awaySince = now();
  // A lane not yet run belongs to a return that is over.
  s.run += 1;
  clearTimers();
  // That return's catch-up ends here (its reads abort on hide), so it no longer holds the quiet window open, and the
  // next show is a return of its own, however soon it comes: a quick double app switch still catches up.
  s.settling = false;
  s.lastReturnAt = -Infinity;
  s.lastReturnAway = false;
  each(s.hide);
};

const runLane = (lane: ReturnLane, info: ReturnInfo): Promise<unknown>[] => {
  const waits: Promise<unknown>[] = [];
  for (const fn of [...s.lanes[lane]]) {
    try {
      const r = fn(info);
      if (r && typeof (r as Promise<unknown>).then === 'function') waits.push((r as Promise<unknown>).then(() => undefined, () => undefined));
    } catch {
      /* a handler that throws never stops the others */
    }
  }
  return waits;
};

const comeBack = (cause: ReturnCause): void => {
  // A signal that arrives while the page is still hidden (the network back in the background) waits for the person.
  if (pageAway()) return;
  const t = now();
  const away = s.awaySince !== null ? t - s.awaySince : s.blurAt !== null ? t - s.blurAt : 0;
  if (cause === 'focus' && s.awaySince === null && s.blurAt !== null && away < FOCUS_RETURN_MIN_MS) {
    s.blurAt = null;
    return;
  }
  const wasAway = s.awaySince !== null;
  const hadAbsence = wasAway || s.blurAt !== null;
  s.awaySince = null;
  s.blurAt = null;
  if (wasAway) {
    s.shownAt = t;
    each(s.show);
  }
  // The rest of the burst a real absence ends with (visible, then focus, online, pageshow…) is that same return. A
  // signal that follows a return with no absence before it (a network blip while looking) is its own.
  if (s.lastReturnAway && t - s.lastReturnAt < RETURN_COLLAPSE_MS) return;
  s.lastReturnAt = t;
  s.lastReturnAway = hadAbsence;
  const run = ++s.run;
  const info: ReturnInfo = { cause, awayMs: Math.max(0, away), online: deviceOnline(), at: t };
  s.settling = true;
  const urgent = runLane('urgent', info);
  let done = false;
  const next = () => {
    if (done) return;
    done = true;
    if (run !== s.run) return;
    s.settling = false;
    if (pageAway()) return;
    runLane('soon', info);
    later(LATER_GAP_MS, () => {
      if (run === s.run && !pageAway()) runLane('later', info);
    });
  };
  // Nothing urgent is reading (no studio open, or its catch-up had nothing to do): nothing to space the others from, so
  // they run now, in order.
  if (!urgent.length) {
    s.settling = false;
    runLane('soon', info);
    runLane('later', info);
    return;
  }
  later(SOON_MAX_WAIT_MS, next);
  void Promise.all(urgent).then(next);
};

function install(): void {
  if (s.installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  s.installed = true;
  if (docHidden()) s.awaySince = now();
  const onVisibility = () => (docHidden() ? goAway() : comeBack('visible'));
  const onFreeze = () => {
    s.frozen = true;
    goAway();
  };
  const onResume = () => {
    s.frozen = false;
    comeBack('resume');
  };
  const onPageHide = () => goAway();
  const onPageShow = (e: Event) => {
    if ((e as PageTransitionEvent).persisted) comeBack('pageshow');
  };
  const onBlur = () => {
    if (s.blurAt === null) s.blurAt = now();
  };
  const onFocus = () => comeBack('focus');
  const onOnline = () => comeBack('online');
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('freeze', onFreeze);
  document.addEventListener('resume', onResume);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  window.addEventListener('online', onOnline);
  s.teardown = () => {
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('freeze', onFreeze);
    document.removeEventListener('resume', onResume);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('online', onOnline);
  };
}

/** Run `fn` on every return, in `lane` (default `later`). Returns the unsubscribe. */
export function onReturn(fn: ReturnHandler, opts: { lane?: ReturnLane } = {}): () => void {
  install();
  const set = s.lanes[opts.lane ?? 'later'];
  set.add(fn);
  return () => void set.delete(fn);
}

/** Run `fn` whenever the page goes hidden, frozen or into the back/forward cache. */
export function onPageHidden(fn: () => void): () => void {
  install();
  const set = s.hide;
  set.add(fn);
  return () => void set.delete(fn);
}

/** Run `fn` whenever the page is shown again after being away (before the return's lanes). */
export function onPageShown(fn: () => void): () => void {
  install();
  const set = s.show;
  set.add(fn);
  return () => void set.delete(fn);
}

/**
 * The browser is (or just was) waking up: hidden, frozen, settling the catch-up after a return, or within QUIET_TAIL_MS
 * of being shown again. A request that fails, a stream that drops or an image that will not load now is not an error to show.
 */
export function isQuiet(at = now()): boolean {
  install();
  return pageAway() || s.settling || at - s.shownAt < QUIET_TAIL_MS;
}

/** An AbortSignal that aborts the next time the page hides (or when `parent` aborts). */
export function hideSignal(parent?: AbortSignal): { signal: AbortSignal; dispose: () => void } {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  const off = onPageHidden(abort);
  if (parent) {
    if (parent.aborted) ctrl.abort();
    else parent.addEventListener('abort', abort, { once: true });
  }
  if (pageAway()) ctrl.abort();
  return {
    signal: ctrl.signal,
    dispose: () => {
      off();
      parent?.removeEventListener('abort', abort);
    }
  };
}

/** A failure a waking backend or a reconnecting device causes: no answer at all, a 502/503/504, a dropped stream. */
export const isWakeError = (err: unknown): boolean => {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; kind?: unknown; status?: unknown };
  if (e.name === 'AbortError' || e.kind === 'aborted') return false;
  if (e.kind === 'connection_lost' || e.kind === 'network') return true;
  return typeof e.status === 'number' && (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504);
};

/** A cancelled request (the person left, the page hid, a newer read replaced it): never a failure. */
export const isAbort = (err: unknown): boolean => {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; kind?: unknown };
  return e.name === 'AbortError' || e.kind === 'aborted';
};

const abortReason = (): Error => {
  const e = new Error('Cancelled.');
  e.name = 'AbortError';
  return e;
};

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason());
      return;
    }
    const onAbort = () => {
      clearTimeout(t);
      reject(abortReason());
    };
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

export interface QuietRetryOptions {
  /** Aborting it ends the retries at once with an AbortError (the page hid, the view went). */
  signal?: AbortSignal;
  /** Waits between tries (default WAKE_DELAYS_MS: tries = waits + 1). */
  delays?: readonly number[];
  /** Which failures are worth another try (default isWakeError). */
  retryable?: (err: unknown) => boolean;
  /** Told before each wait (the studio shows "Reconnecting…" once a catch-up takes a while). */
  onRetry?: (attempt: number, err: unknown) => void;
}

/**
 * `fn`, tried again while the backend wakes: bounded (WAKE_DELAYS_MS), never while offline (the network coming back is
 * a return), and never past `signal`. Re-throws the last failure once trying again cannot help.
 */
export async function quietRetry<T>(fn: (attempt: number) => Promise<T>, opts: QuietRetryOptions = {}): Promise<T> {
  const delays = opts.delays ?? WAKE_DELAYS_MS;
  const retryable = opts.retryable ?? isWakeError;
  for (let attempt = 0; ; attempt += 1) {
    if (opts.signal?.aborted) throw abortReason();
    try {
      return await fn(attempt);
    } catch (err) {
      if (opts.signal?.aborted || isAbort(err)) throw isAbort(err) ? err : abortReason();
      if (attempt >= delays.length || !retryable(err) || !deviceOnline()) throw err;
      opts.onRetry?.(attempt, err);
      await sleep(delays[attempt], opts.signal);
    }
  }
}

const shared = new Map<string, Promise<unknown>>();

/** Concurrent calls with the same key share one read; the next call after it settles reads again. */
export function shareRead<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const running = shared.get(key) as Promise<T> | undefined;
  if (running) return running;
  const work = fn().finally(() => {
    if (shared.get(key) === work) shared.delete(key);
  });
  shared.set(key, work);
  return work;
}

/** Tests: drop every listener, timer and handler. */
export function __resetResumeForTests(): void {
  clearTimers();
  s.teardown?.();
  shared.clear();
  s = fresh();
}

if (import.meta.env.MODE === 'test') {
  (globalThis as { __resetResumeForTests?: () => void }).__resetResumeForTests = __resetResumeForTests;
}
