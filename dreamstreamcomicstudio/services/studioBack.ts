// Studio Back for the iOS app (docs/ios/README.md § 3.3-3.4; docs/features/ios-app-bridge.md § Studio Back).
//
// The app runs `return await window.dsStudio.back()` (callAsyncJavaScript, page content world) for its edge swipe, and
// reads `nav.state {canGoBack, modalOpen}` to keep that swipe in sync. Both come from one plan, read fresh from the
// studio's real state:
//   1. busy: a Back still running, the back stack's own history step landing (a close's pop, a leave), App's own
//      traversal landing, or the newest surface still animating in (a sheet sliding up);
//   2. the newest open surface (components/ds/dismissStack: dialogs, sheets, menus, the page editor, a reader) closes
//      through its own close, the one its Close button or Esc uses, so focus goes back where it should;
//   3. a modal built on none of those (`[aria-modal="true"]`) gets the Escape key it already answers;
//   4. an entry App pushed over another of its views goes back one step (history.back(), App's popstate routing);
//   5. root: nothing open and nothing to go back to; the app dismisses the studio.
// Each call resolves once, after what it did has landed, so two Backs in a row close a dialog and then go back a route.
// Nothing here runs outside the app: appBridge installs `window.dsStudio` only inside it, and App registers its host
// only there. The only timers are a call's own bounded waits.

import { LEAVE_SETTLE_MS } from '../components/comicstudio/mobile/layerHandoff';
import { backStackSettling } from '../components/comicstudio/mobile/backStack';
import { isOpenDismissable, onDismissablesChange, openDismissables, topDismissable, type Dismissable } from '../components/ds/dismissStack';

export type StudioBackStatus = 'consumed' | 'root' | 'busy';
export interface StudioBackResult {
  status: StudioBackStatus;
}
export interface StudioNavState {
  canGoBack: boolean;
  modalOpen: boolean;
}

/** What App tells Back about its own views (App.tsx registers it inside the app). */
export interface StudioHost {
  /** The entry on screen was pushed over another of App's views (its `dsNav.below`): history.back() returns to it. */
  canGoBack(): boolean;
  /** App's own history step is still landing. */
  busy(): boolean;
}

type Step =
  | { kind: 'busy' }
  | { kind: 'root' }
  | { kind: 'close'; entry: Dismissable }
  | { kind: 'escape'; el: HTMLElement }
  | { kind: 'route' };

/** How long a Back waits for what it did to land before it answers anyway. */
const SETTLE_MS = LEAVE_SETTLE_MS;
/** A back stack still "settling" this long after the last change is a step that never reported back: not busy. */
const STALE_MS = LEAVE_SETTLE_MS + 400;

let host: StudioHost | null = null;
let running = false;
let lastChangeAt = 0;
/** An entry whose history.back() went nowhere (no popstate): it never claims a route back again. */
let deadRoute: string | null = null;

const listeners = new Set<() => void>();
const changed = (): void => {
  lastChangeAt = Date.now();
  listeners.forEach((fn) => fn());
};
let watching: (() => void) | null = null;
const watch = (): void => {
  if (watching || typeof window === 'undefined') return;
  const off = onDismissablesChange(changed);
  window.addEventListener('popstate', changed);
  watching = () => {
    off();
    window.removeEventListener('popstate', changed);
  };
};

/** App registers itself inside the app (null on unmount). Until then Back answers root: nothing is mounted. */
export const provideStudioHost = (next: StudioHost | null): void => {
  host = next;
  watch();
  changed();
};

/** App's view changed (a route change): nav.state is read again. */
export const notifyStudioNav = (): void => changed();

/** Called after anything that can change what Back would do (surfaces, routes, a Back that finished). */
export const onStudioNavChange = (fn: () => void): (() => void) => {
  watch();
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const entryKey = (): string => {
  try {
    return `${window.location.href}\n${JSON.stringify(window.history.state ?? null)}`;
  } catch {
    return window.location.href;
  }
};

const canGoBackRoute = (): boolean => {
  if (!host) return false;
  try {
    return host.canGoBack() && deadRoute !== entryKey();
  } catch {
    return false;
  }
};

/** The studio sits at its own root: its Back or Close leaves it (README § 3.4 `nav.leave`). */
export const studioAtRoot = (): boolean => !canGoBackRoute();

const finiteRunning = (a: Animation): boolean => {
  if (a.playState !== 'running' && !a.pending) return false;
  try {
    const t = a.effect?.getComputedTiming?.();
    return !t || (t.iterations !== Infinity && t.endTime !== Infinity);
  } catch {
    return false;
  }
};

/** A sheet's own panel is still running a finite animation or transition (sliding in, snapping to a detent). */
const animating = (): boolean =>
  openDismissables().some((entry) => {
    const el = entry.el?.();
    if (!el || typeof el.getAnimations !== 'function') return false;
    try {
      return el.getAnimations().some(finiteRunning);
    } catch {
      return false;
    }
  });

/** The topmost modal no registry knows (a surface built on none of the shared primitives), or null. */
const unregisteredModal = (): HTMLElement | null => {
  if (typeof document === 'undefined') return null;
  const all = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]'));
  for (let i = all.length - 1; i >= 0; i -= 1) {
    const el = all[i];
    if (el.isConnected && !el.closest('[hidden],[inert],[aria-hidden="true"]')) return el;
  }
  return null;
};

const hostBusy = (): boolean => {
  try {
    return !!host?.busy();
  } catch {
    return false;
  }
};

const settling = (): boolean => (backStackSettling() && Date.now() - lastChangeAt < STALE_MS) || hostBusy();

/** What a Back would do now. `motion`: a sheet still animating counts as busy (a Back; nav.state ignores it). */
const plan = (motion: boolean): Step => {
  if (running || settling()) return { kind: 'busy' };
  const top = topDismissable();
  if (top) return motion && animating() ? { kind: 'busy' } : { kind: 'close', entry: top };
  const modal = unregisteredModal();
  if (modal) return { kind: 'escape', el: modal };
  return canGoBackRoute() ? { kind: 'route' } : { kind: 'root' };
};

/**
 * What the app's swipe and keys should know now (null while a step is landing: ask again on the next change).
 * `canGoBack` is true exactly when back() would go back a route (an entry App pushed, or an inner screen such as the
 * page editor), `modalOpen` exactly when it would close a dialog, sheet or menu; both false exactly when it answers
 * root.
 */
export const studioNavState = (): StudioNavState | null => {
  if (settling()) return null;
  const step = plan(false);
  if (step.kind === 'busy') return null;
  const route = step.kind === 'route' || (step.kind === 'close' && step.entry.kind === 'route');
  const modal = step.kind === 'escape' || (step.kind === 'close' && step.entry.kind === 'overlay');
  return { canGoBack: route, modalOpen: modal };
};

/**
 * Resolves when `done()` is true (checked on every surface change and popstate, and once at once), or after `ms` with
 * whatever it is then.
 */
const until = (done: () => boolean, ms: number, opts: { popstate?: () => void } = {}): Promise<boolean> =>
  new Promise((resolve) => {
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: boolean) => {
      if (over) return;
      over = true;
      if (timer !== undefined) clearTimeout(timer);
      off();
      window.removeEventListener('popstate', onPop);
      resolve(value);
    };
    const check = () => {
      if (done()) finish(true);
    };
    // App lands its own traversal a tick after the popstate: look after it.
    const onPop = () => {
      opts.popstate?.();
      setTimeout(check, 0);
    };
    const off = onDismissablesChange(() => setTimeout(check, 0));
    window.addEventListener('popstate', onPop);
    timer = setTimeout(() => finish(done()), ms);
    Promise.resolve().then(check);
  });

const settled = () => !backStackSettling() && !hostBusy();

const perform = async (step: Step): Promise<StudioBackStatus> => {
  if (step.kind === 'close') {
    const { entry } = step;
    try {
      entry.close();
    } catch {
      return 'busy';
    }
    // Gone (or something else opened in its place: a confirm it asked first).
    const went = await until(() => !isOpenDismissable(entry) || topDismissable() !== entry, SETTLE_MS);
    if (!went) return 'busy';
    await until(settled, SETTLE_MS);
    return 'consumed';
  }
  if (step.kind === 'escape') {
    const { el } = step;
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const went = await until(() => !el.isConnected || el.getAttribute('aria-modal') !== 'true' || unregisteredModal() !== el, SETTLE_MS);
    return went ? 'consumed' : 'busy';
  }
  // A route: one step back in App's own history (its popstate routing shows the view under it).
  const from = entryKey();
  let popped = false;
  try {
    window.history.back();
  } catch {
    deadRoute = from;
    return 'root';
  }
  await until(() => popped && settled(), SETTLE_MS, { popstate: () => (popped = true) });
  if (!popped) {
    // Nothing was there after all (a stale entry): from now on this entry is the root.
    deadRoute = from;
    return 'root';
  }
  return 'consumed';
};

/** `window.dsStudio.back()`: one Back, one result, resolved once. Never throws. */
export const studioBack = async (): Promise<StudioBackResult> => {
  if (typeof window === 'undefined') return { status: 'root' };
  const step = plan(true);
  if (step.kind === 'busy' || step.kind === 'root') return { status: step.kind };
  running = true;
  let status: StudioBackStatus = 'busy';
  try {
    status = await perform(step);
  } catch {
    status = 'busy';
  } finally {
    running = false;
    changed();
  }
  return { status };
};

/** The app → web entry point's handler (services/appBridge.ts parses and applies the message). */
export type StudioReceive = (message: unknown) => Promise<{ status: 'success' | 'unavailable' }>;

export interface StudioGlobal {
  readonly version: 2;
  back(): Promise<StudioBackResult>;
  receive(message: unknown): Promise<{ status: 'success' | 'unavailable' }>;
}

/** Install `window.dsStudio` (appBridge calls it inside the app only, on a Studio page). Once per page. */
export const installStudioGlobal = (receive: StudioReceive): void => {
  if (typeof window === 'undefined' || 'dsStudio' in window) return;
  const api: StudioGlobal = Object.freeze({
    version: 2 as const,
    back: () => studioBack(),
    receive: (message: unknown) => receive(message).catch(() => ({ status: 'unavailable' as const }))
  });
  try {
    Object.defineProperty(window, 'dsStudio', { value: api, configurable: true, enumerable: false, writable: false });
  } catch {
    /* a frozen window: Back stays the app's own */
  }
};

/** Tests only. */
export const resetStudioBackForTests = (): void => {
  host = null;
  running = false;
  deadRoute = null;
  lastChangeAt = 0;
  listeners.clear();
  watching?.();
  watching = null;
  if (typeof window !== 'undefined') {
    try {
      delete (window as unknown as { dsStudio?: unknown }).dsStudio;
    } catch {
      /* not there */
    }
  }
};
