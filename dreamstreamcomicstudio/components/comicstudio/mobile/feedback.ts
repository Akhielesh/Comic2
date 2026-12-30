// Studio feel (fn-feel; docs/features/comic-studio-motion.md § Studio feel): one grammar for the moments Comic Studio
// answers with motion and, on Android, a tap of the vibration motor. Every surface plays the same moment the same way:
//
//   lift       something picked up (a balloon, a timeline clip, a page held for its menu)   the LIFTED state · 8 ms
//   snap       a drag catches a guide or a slot                                               SETTLE            · 8 ms
//   commit     a free edit saved (a balloon dropped, a page moved)                            SETTLE            · 8 ms
//   undo       an edit taken back                                                             SETTLE            · 8 ms
//   ready      a page (or any picture) just drawn                                             DEVELOP (one glow) · 10-30-10
//   needs-you  something waits for the person (an approval opened)                            ds-pop            · 8 ms
//   refuse     a gesture that cannot go further (nothing to undo, past the last character)  REFUSE (a nudge)  · 8 ms
//
// Off states: the vibration needs motion allowed (no OS reduced motion, no Save-Data) AND the Haptics preference on
// (Preferences › Touch; services/comicVoicePrefs.ts `haptics`, mirrored to HAPTICS_KEY so this file reads it at once).
// Inside the DreamStream iOS app the app plays its selection tick instead (Studio bridge `haptics.play`, IOS-1;
// docs/features/ios-app-bridge.md), under the same off states. The on-screen half follows reduced motion
// (styles/ds-motion.css's one block) and Save-Data (here): it is how the moment reads in Safari on an iPhone, which has
// no web vibration, and for anyone who turned the buzz off. Never on a price or a control that spends, never in the
// reader. No timers: a class leaves on its own animationend.

import { inAppWebView, loadAppBridge } from '../../../services/appHost';
import { DEVELOP, LIFTED, REFUSE, SETTLE } from '../../chat/studioDesign';
import { __resetPlayedOnce, claimPlayed } from '../../ds/playedOnce';
import { hapticsEnabled } from './touch/pointerPolicy';

export type Moment = 'lift' | 'snap' | 'commit' | 'undo' | 'ready' | 'needs-you' | 'refuse';

export interface MomentRecipe {
  /** The ds motion class that carries the moment on screen (styles/ds-motion.css). Lift's is a held state. */
  readonly motion: string;
  /** The Android vibration: one tick in ms, or on-off-on. */
  readonly vibrate: number | readonly number[];
}

/** The 8 ms tick every small moment shares; `ready` is the one longer pattern. */
export const TICK_MS = 8;
export const READY_PATTERN: readonly number[] = [10, 30, 10];

export const MOMENTS: Readonly<Record<Moment, MomentRecipe>> = {
  lift: { motion: LIFTED, vibrate: TICK_MS },
  snap: { motion: SETTLE, vibrate: TICK_MS },
  commit: { motion: SETTLE, vibrate: TICK_MS },
  undo: { motion: SETTLE, vibrate: TICK_MS },
  ready: { motion: DEVELOP, vibrate: READY_PATTERN },
  'needs-you': { motion: 'ds-pop', vibrate: TICK_MS },
  refuse: { motion: REFUSE, vibrate: TICK_MS }
};

/** A batch of pages landing together buzzes once: `ready` vibrates at most this often. */
export const READY_GAP_MS = 1500;

type SaveDataNavigator = Navigator & { connection?: { saveData?: boolean } };

/** The browser's Save-Data hint (Data Saver on Android, Low Data Mode where exposed). */
export const saveDataOn = (): boolean => {
  try {
    return typeof navigator !== 'undefined' && !!(navigator as SaveDataNavigator).connection?.saveData;
  } catch {
    return false;
  }
};

const reducedMotion = (): boolean => {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

/** Moments may move on screen: no reduced motion, no Save-Data. */
export const motionAllowed = (): boolean => !reducedMotion() && !saveDataOn();

/** Moments may vibrate: motion allowed and the Haptics preference on. */
export const hapticsAllowed = (): boolean => motionAllowed() && hapticsEnabled();

/**
 * The moment's class for a surface to render (a held lift, a mount that plays once). A held lift always shows (it says
 * what the finger is carrying; reduced motion keeps its shadow and drops the growth); a one-shot is '' under Save-Data.
 */
export const momentClass = (moment: Moment): string => (moment === 'lift' ? MOMENTS.lift.motion : saveDataOn() ? '' : MOMENTS[moment].motion);

let lastReadyAt = Number.NEGATIVE_INFINITY;

/** The DreamStream app's own haptic (services/appBridge.ts playHapticFromApp), once its bridge module has loaded. */
let appHaptic: ((style?: 'selection') => boolean) | null = null;

/**
 * Inside the iOS app: its haptic engine plays the moment (Studio bridge `haptics.play`, always `selection`; `success` is
 * for an approval that started, live/appRuns.ts). True when the app takes it; false outside the app, or once the app said it cannot.
 */
const playInApp = (): boolean => {
  if (!inAppWebView()) return false;
  if (appHaptic) return appHaptic('selection');
  void loadAppBridge().then(
    (bridge) => {
      appHaptic = bridge.playHapticFromApp;
      bridge.playHapticFromApp('selection');
    },
    () => undefined
  );
  return true;
};

/** Chrome refuses a vibration before the first tap on the page, and writes an error for each one. */
const canVibrate = (): boolean =>
  typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && navigator.userActivation?.hasBeenActive !== false;

/**
 * The haptic alone: the iOS app's tick inside the app, Android Chrome's vibration elsewhere, and a silent no-op where
 * there is neither (Safari on an iPhone, desktops).
 */
const vibrate = (moment: Moment, now: number): boolean => {
  if (!hapticsAllowed()) return false;
  const inApp = inAppWebView();
  if (!inApp && !canVibrate()) return false;
  if (moment === 'ready') {
    if (now - lastReadyAt < READY_GAP_MS) return false;
    lastReadyAt = now;
  }
  if (inApp && playInApp()) return true;
  if (!canVibrate()) return false;
  try {
    const pattern = MOMENTS[moment].vibrate;
    return navigator.vibrate(typeof pattern === 'number' ? pattern : [...pattern]);
  } catch {
    // Blocked before the page had a user gesture.
    return false;
  }
};

/** Plays a one-shot class again on `el`, and takes it off when its animation ends (or is cut short). */
const replay = (el: Element, cls: string): void => {
  el.classList.remove(cls);
  // Reading layout restarts the animation when the same class comes straight back.
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  const done = (e: Event) => {
    if (e.target !== el) return;
    el.classList.remove(cls);
    el.removeEventListener('animationend', done);
    el.removeEventListener('animationcancel', done);
  };
  el.addEventListener('animationend', done);
  el.addEventListener('animationcancel', done);
};

/**
 * Play a moment: the vibration where it is allowed and, given an element and motion allowed, the moment's one-shot
 * class on it. Lift's class is a state the surface renders itself (LIFTED while held), so a lift only vibrates.
 * Returns what played.
 */
export function feel(moment: Moment, el?: Element | null): { vibrated: boolean; moved: boolean } {
  const vibrated = vibrate(moment, Date.now());
  let moved = false;
  if (el && moment !== 'lift' && motionAllowed()) {
    replay(el, MOMENTS[moment].motion);
    moved = true;
  }
  return { vibrated, moved };
}

/**
 * A moment that plays once per `key` in this visit (a take that landed): the first call for a new key plays it on `el`; a
 * remount, a re-render or a second surface with the same key stays still. The keys live in the one played-once store
 * (components/ds/playedOnce.ts) that ImageDevelop's `once` uses too. Returns whether it played.
 */
export function feelOnce(moment: Moment, key: string, el?: Element | null): boolean {
  if (!claimPlayed(`${moment}:${key}`)) return false;
  feel(moment, el);
  return true;
}

/** Tests and the QA harness only: the ready throttle and the played-once store (the develops' keys too). */
export const __resetFeel = (): void => {
  lastReadyAt = Number.NEGATIVE_INFINITY;
  __resetPlayedOnce();
};
