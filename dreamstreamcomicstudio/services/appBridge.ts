// The Studio's side of Studio bridge v1 (docs/ios/README.md § 3.1-3.2; docs/features/ios-app-bridge.md).
//
// Inside the DreamStream iOS app the Comic Studio runs in a WKWebView. The app registers one message handler, `dsBridge`
// (services/appHost.ts), as a WKScriptMessageHandlerWithReply: the page posts `{v:1, id, type, ...payload}` and
// postMessage answers with a Promise of the app's reply `{v:1, id, status, ...}`. Every request here resolves exactly
// once with `success`, `cancelled`, `unavailable` or `denied`: a reply that is not a Promise, a rejection, a reply of
// the wrong shape or for another id, and a request the app never answers (a local timer, cleared on the answer) are all
// `unavailable`, and the caller falls back to what the web Studio does today.
//
// Outside the app this module does nothing: every function answers at once without a timer, a listener or a global,
// and the React hook returns a constant. The Studio owns the Director, prices and approvals; the app only lends what
// a web view lacks: the session hand-off, the photo picker and camera, the microphone, haptics and the share sheet,
// and says where it runs (`app.context`).

import { useSyncExternalStore } from 'react';
import { COMICS_ORIGIN } from './productHost';
import { appBridgePort as handlerPort, signedOutInApp, type AppBridgePort } from './appHost';
import { SIGN_IN_NONCE_PARAM, markSignInStarted } from './pendingSignIn';
import { comicsHandoffPathFor } from '../shared/comicsHandoff';

export const APP_BRIDGE_VERSION = 1;

/** The seven messages of bridge v1. */
export const BRIDGE_ACTIONS = ['bridge.hello', 'auth.handoff', 'media.pick', 'mic.request', 'haptics.play', 'share.open', 'app.context'] as const;
export type BridgeAction = (typeof BRIDGE_ACTIONS)[number];
export type BridgeStatus = 'success' | 'cancelled' | 'unavailable' | 'denied';
const STATUSES: ReadonlySet<string> = new Set<BridgeStatus>(['success', 'cancelled', 'unavailable', 'denied']);

export interface BridgeResult {
  status: BridgeStatus;
  /** The reply's own fields (everything but v, id and status). */
  data: Record<string, unknown>;
}

/**
 * The app's handler for requests: the Studio's pages only. A public comic (`/c/…`) or a shared link (`/share/…`) inside
 * the app keeps its read-only permissions (docs/ios/README.md § 3.2): it never asks the app for anything here, and the
 * app answers only its trusted Studio main frame anyway. (The reader uses the handler's presence alone, for its
 * page-turn command.)
 */
const appBridgePort = (): AppBridgePort | null => {
  if (typeof window !== 'undefined' && /^\/(?:c|share)(?:\/|$)/.test(window.location?.pathname || '')) return null;
  return handlerPort();
};

const UNAVAILABLE: BridgeResult = Object.freeze({ status: 'unavailable', data: Object.freeze({}) }) as BridgeResult;

/**
 * How long each request may wait for the app. Quick questions fail fast so the web fallback is never slow; the ones a
 * person answers (a picker, a permission prompt, the share sheet) wait as long as a person might; the hand-off waits for
 * a backend that may be waking up.
 */
export const BRIDGE_TIMEOUT_MS: Record<BridgeAction, number> = {
  'bridge.hello': 3_000,
  'app.context': 3_000,
  'haptics.play': 2_000,
  'auth.handoff': 30_000,
  'mic.request': 120_000,
  'media.pick': 600_000,
  'share.open': 600_000
};

let sequence = 0;
const nextId = (): string => `r${Date.now().toString(36)}${(sequence += 1).toString(36)}`;

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  !!value && (typeof value === 'object' || typeof value === 'function') && typeof (value as { then?: unknown }).then === 'function';

/** The app's reply as a result, or `unavailable` when it is not a well-formed reply to this request. */
export const readReply = (value: unknown, id: string): BridgeResult => {
  let reply = value;
  if (typeof reply === 'string') {
    try {
      reply = JSON.parse(reply);
    } catch {
      return UNAVAILABLE;
    }
  }
  if (!reply || typeof reply !== 'object' || Array.isArray(reply)) return UNAVAILABLE;
  const { v, id: replyId, status, ...data } = reply as Record<string, unknown>;
  // The wire format (README § 3.1): `{v:1, id, status, ...}`, with this request's own id. A reply without either is
  // not one, whatever its status says.
  if (v !== APP_BRIDGE_VERSION || replyId !== id) return UNAVAILABLE;
  if (typeof status !== 'string' || !STATUSES.has(status)) return UNAVAILABLE;
  return { status: status as BridgeStatus, data };
};

/**
 * Ask the app once. Resolves exactly once; never throws. Outside the app it resolves `unavailable` at once and sets no
 * timer.
 */
export const bridgeRequest = (
  type: BridgeAction,
  payload: Record<string, unknown> = {},
  opts: { timeoutMs?: number; port?: AppBridgePort | null } = {}
): Promise<BridgeResult> => {
  const port = opts.port === undefined ? appBridgePort() : opts.port;
  if (!port) return Promise.resolve(UNAVAILABLE);
  const id = nextId();
  return new Promise<BridgeResult>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (result: BridgeResult) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve(result);
    };
    timer = setTimeout(() => finish(UNAVAILABLE), opts.timeoutMs ?? BRIDGE_TIMEOUT_MS[type]);
    let reply: unknown;
    try {
      reply = port.postMessage({ ...payload, v: APP_BRIDGE_VERSION, id, type });
    } catch {
      finish(UNAVAILABLE);
      return;
    }
    if (!isThenable(reply)) {
      finish(UNAVAILABLE);
      return;
    }
    reply.then(
      (value) => finish(readReply(value, id)),
      () => finish(UNAVAILABLE)
    );
  });
};

// ── hello and app.context: asked once per page ───────────────────────────────────────────────────────────────────

export interface BridgeHello {
  version: number;
  /** The actions this app build serves (of the seven the web knows). */
  actions: ReadonlySet<BridgeAction>;
}

export interface AppContext {
  /** Always true when the app answered: this page is in its web view. */
  embedded: true;
  /** Which of the app's web views this is (`studio`, or `reader` for an embedded public reader). */
  surface: string;
  /**
   * The app's storefront allows a link out to buy on the web (the US App Store, owner decision 27). False when the app
   * does not say so: then no buy or top-up link shows in the app at all.
   */
  buyOnWeb: boolean;
}

const KNOWN_ACTIONS: ReadonlySet<string> = new Set(BRIDGE_ACTIONS);

export const parseHello = (data: Record<string, unknown>): BridgeHello | null => {
  if (data.version !== APP_BRIDGE_VERSION || !Array.isArray(data.actions)) return null;
  const actions = new Set<BridgeAction>();
  for (const a of data.actions) if (typeof a === 'string' && KNOWN_ACTIONS.has(a)) actions.add(a as BridgeAction);
  return { version: APP_BRIDGE_VERSION, actions };
};

export const parseAppContext = (data: Record<string, unknown> | null): AppContext => ({
  embedded: true,
  surface: typeof data?.surface === 'string' && /^[a-z]{1,16}$/.test(data.surface) ? data.surface : 'studio',
  buyOnWeb: data?.buyOnWeb === true
});

export interface AppBridgeState {
  /** This page is in the app's web view (known at once, from the handler's presence). */
  inApp: boolean;
  /** hello and app.context have answered (or given up). */
  ready: boolean;
  actions: ReadonlySet<BridgeAction>;
  /** null outside the app, and inside it until app.context answers. */
  context: AppContext | null;
}

const NO_ACTIONS: ReadonlySet<BridgeAction> = new Set();
export const OUTSIDE_APP: AppBridgeState = Object.freeze({ inApp: false, ready: true, actions: NO_ACTIONS, context: null });
const STARTING: AppBridgeState = Object.freeze({ inApp: true, ready: false, actions: NO_ACTIONS, context: null });

let state: AppBridgeState = STARTING;
let started: Promise<AppBridgeState> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

/**
 * Say hello and read app.context, once per page (the second call returns the first's answer). Outside the app it
 * resolves the outside state at once.
 */
export const startAppBridge = (): Promise<AppBridgeState> => {
  if (!appBridgePort()) return Promise.resolve(OUTSIDE_APP);
  started ??= (async () => {
    const hello = await bridgeRequest('bridge.hello', { version: APP_BRIDGE_VERSION, actions: [...BRIDGE_ACTIONS] });
    const parsed = hello.status === 'success' ? parseHello(hello.data) : null;
    const actions = parsed?.actions ?? NO_ACTIONS;
    let context: AppContext = parseAppContext(null);
    if (actions.has('app.context')) {
      const reply = await bridgeRequest('app.context');
      if (reply.status === 'success') context = parseAppContext(reply.data);
    }
    state = { inApp: true, ready: true, actions, context };
    emit();
    return state;
  })();
  return started;
};

/** The bridge as it stands now (sync): outside the app, the constant; inside, STARTING until hello has answered. */
export const appBridgeState = (): AppBridgeState => (appBridgePort() ? state : OUTSIDE_APP);

/** True when the app said hello with this action and it has not failed since. Sync, for a tap's own handler. */
export const bridgeOffers = (action: BridgeAction): boolean => {
  const now = appBridgeState();
  return now.inApp && now.ready && now.actions.has(action);
};

/** An offered action that answered `unavailable`: the web way takes over for the rest of the visit. */
const giveUp = (action: BridgeAction): void => {
  if (!state.actions.has(action)) return;
  const actions = new Set(state.actions);
  actions.delete(action);
  state = { ...state, actions };
  emit();
};

const subscribe = (onChange: () => void): (() => void) => {
  listeners.add(onChange);
  void startAppBridge();
  return () => listeners.delete(onChange);
};
const noSubscribe = (): (() => void) => () => undefined;
const outside = (): AppBridgeState => OUTSIDE_APP;

/**
 * The bridge for a component: outside the app a constant and no subscription at all; inside, it says hello on first use
 * and re-renders once the app has answered.
 */
export const useAppBridge = (): AppBridgeState => {
  const inApp = appBridgePort() !== null;
  return useSyncExternalStore(inApp ? subscribe : noSubscribe, inApp ? appBridgeState : outside, outside);
};

/**
 * Whether buy and top-up links may show here: always outside the app (the web as today), and inside only when the app
 * says its storefront allows buying on the web. Governed people never get one anywhere (callers never offer them one).
 */
export const buyLinksAllowed = (bridge: AppBridgeState): boolean => !bridge.inApp || bridge.context?.buyOnWeb === true;

// ── auth.handoff ─────────────────────────────────────────────────────────────────────────────────────────────────

/** This tab's last automatic hand-off (sessionStorage): at most one per HANDOFF_PAUSE_MS, so a failure never loops. */
export const HANDOFF_STAMP_KEY = 'ds.appHandoff';
export const HANDOFF_PAUSE_MS = 10 * 60_000;

const sessionStore = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

const triedRecently = (now: number): boolean => {
  try {
    const at = Number(sessionStore()?.getItem(HANDOFF_STAMP_KEY));
    return Number.isFinite(at) && at > 0 && now - at < HANDOFF_PAUSE_MS && at - now < 60_000;
  } catch {
    return false;
  }
};

const stampTry = (now: number): boolean => {
  try {
    const store = sessionStore();
    if (!store) return false;
    store.setItem(HANDOFF_STAMP_KEY, String(now));
    return store.getItem(HANDOFF_STAMP_KEY) === String(now);
  } catch {
    return false;
  }
};

/**
 * The URL the app handed back, when it is exactly what the backend makes for this Studio (`to: 'comics'`): this
 * origin's /auth/callback, a magic-link token, and the nonce this Studio just recorded. Anything else → null.
 */
export const acceptHandoffUrl = (raw: unknown, nonce: string, origin: string): string | null => {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.origin !== COMICS_ORIGIN || url.origin !== origin) return null;
  if (url.pathname !== '/auth/callback' || url.username || url.password || url.hash) return null;
  if (url.searchParams.get('type') !== 'magiclink' || !url.searchParams.get('token_hash')) return null;
  if (url.searchParams.get(SIGN_IN_NONCE_PARAM) !== nonce) return null;
  return url.toString();
};

/** `navigating`: on the way to the one-time link. `skipped`: nothing was asked. `failed`: asked, and it did not work. */
export type AppSignInResult = 'navigating' | 'skipped' | 'failed';

/**
 * The signed-out Studio inside the app asks the app to sign it in (`auth.handoff`): it records its own sign-in nonce
 * (services/pendingSignIn, the same record every emailed link uses), sends it with the page it is on, and opens the
 * one-time link the app returns, whose callback then signs in without a confirm step because the nonce matches. At most
 * once per page load and once per ten minutes per tab, never after the person signed out here (appHost
 * `signedOutInApp`), and App asks only on a page that started signed out; anything but a good link leaves the normal
 * sign-in in place.
 */
export const signInFromApp = async (
  opts: { location?: Pick<Location, 'origin' | 'pathname' | 'search'>; navigate?: (url: string) => void; now?: number } = {}
): Promise<AppSignInResult> => {
  const location = opts.location ?? (typeof window === 'undefined' ? undefined : window.location);
  const now = opts.now ?? Date.now();
  if (!location || location.origin !== COMICS_ORIGIN || !appBridgePort()) return 'skipped';
  // The person signed out of the Studio in this web view: it stays signed out until they sign in here.
  if (signedOutInApp() || triedRecently(now)) return 'skipped';
  const bridge = await startAppBridge();
  if (!bridge.actions.has('auth.handoff')) return 'skipped';
  // Without a stamp a failure could ask again on every load: no stamp, no automatic hand-off.
  if (!stampTry(now)) return 'skipped';
  const nonce = markSignInStarted('handoff', now);
  const reply = await bridgeRequest('auth.handoff', { sn: nonce, path: comicsHandoffPathFor(location) });
  if (reply.status !== 'success') return 'failed';
  const url = acceptHandoffUrl(reply.data.url, nonce, location.origin);
  if (!url) return 'failed';
  (opts.navigate ?? ((to: string) => window.location.replace(to)))(url);
  return 'navigating';
};

// ── media.pick ───────────────────────────────────────────────────────────────────────────────────────────────────

/** What a picked photo may be (the Studio's raster uploads; the app sends HEIC as JPEG). */
export const PICK_TYPES: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** Largest photo taken from the app, decoded. */
export const MAX_PICK_BYTES = 15 * 1024 * 1024;

const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Why a photo the app sent did not come along: larger than MAX_PICK_BYTES, or not a JPEG, PNG or WebP it could read. */
export type PickRefusal = 'too_big' | 'unreadable';

/**
 * A picked photo from the app's reply (`{name, type, data: base64}`) as a File, or why the Studio does not take it. An
 * oversized photo is refused before it is decoded.
 */
export const fileFromPick = (entry: unknown, index: number): File | PickRefusal => {
  if (!entry || typeof entry !== 'object') return 'unreadable';
  const { name, type, data } = entry as Record<string, unknown>;
  if (typeof type !== 'string' || !PICK_TYPES.has(type) || typeof data !== 'string' || !data) return 'unreadable';
  // base64 is 4 characters per 3 bytes: refuse an oversized photo before decoding it.
  if (Math.floor((data.length * 3) / 4) > MAX_PICK_BYTES + 3) return 'too_big';
  let bytes: Uint8Array;
  try {
    const binary = atob(data);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  } catch {
    return 'unreadable';
  }
  if (!bytes.length) return 'unreadable';
  if (bytes.length > MAX_PICK_BYTES) return 'too_big';
  const safeName = typeof name === 'string' ? name.replace(/[^\w .()-]/g, '').trim().slice(0, 80) : '';
  return new File([bytes], safeName || `photo-${index + 1}.${EXTENSION[type]}`, { type });
};

/**
 * One line for the photos the app sent that could not come along, in the house words of the web pickers' own refusals
 * (refs/downscale PREPARE_COPY), or null when every photo came. The composer and the drawing tray show it where they
 * show their own notices, so a refused photo is never a silent no.
 */
export const pickRefusedLine = (refused: readonly PickRefusal[]): string | null => {
  if (!refused.length) return null;
  const mb = Math.round(MAX_PICK_BYTES / 1024 / 1024);
  if (refused.length > 1) return `${refused.length} photos couldn’t come along — use JPG, PNG or WebP photos under ${mb} MB.`;
  return refused[0] === 'too_big' ? `That photo is over ${mb} MB — choose a smaller one.` : 'That photo couldn’t be opened — choose a JPG, PNG or WebP.';
};

/**
 * `picked`: the photos the Studio takes, and why any others did not come (`files` may be empty when none could).
 * `none`: the person cancelled or said no. `fallback`: the app could not.
 */
export type PickOutcome = { status: 'picked'; files: File[]; refused: PickRefusal[] } | { status: 'none' } | { status: 'fallback' };

/**
 * The app's photo picker or camera (`media.pick`), for a Studio control that asked `bridgeOffers('media.pick')` in its
 * tap. `none`: nothing more happens; `picked`: the control adds `files` and says `pickRefusedLine(refused)` when there
 * is one; `fallback`: the control opens today's file picker (and does so from now on).
 */
export const pickImagesFromApp = async (opts: { source: 'library' | 'camera'; max: number }): Promise<PickOutcome> => {
  const max = Math.max(1, Math.min(20, Math.floor(opts.max)));
  const reply = await bridgeRequest('media.pick', { source: opts.source, max, accept: [...PICK_TYPES] });
  if (reply.status === 'cancelled' || reply.status === 'denied') return { status: 'none' };
  if (reply.status !== 'success') {
    giveUp('media.pick');
    return { status: 'fallback' };
  }
  const entries = Array.isArray(reply.data.files) ? reply.data.files.slice(0, max) : [];
  if (!entries.length) return { status: 'none' };
  const files: File[] = [];
  const refused: PickRefusal[] = [];
  entries.forEach((entry, index) => {
    const read = fileFromPick(entry, index);
    if (typeof read === 'string') refused.push(read);
    else files.push(read);
  });
  return { status: 'picked', files, refused };
};

// ── mic.request ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Ask the app for the microphone before the Studio opens it (after the person's tap). `granted` and `unknown` (no app,
 * or it could not ask) go on to the browser's own request; `denied` stops with the app's settings in the message.
 */
export const requestMicFromApp = async (): Promise<'granted' | 'denied' | 'unknown'> => {
  if (!appBridgePort()) return 'unknown';
  await startAppBridge();
  if (!bridgeOffers('mic.request')) return 'unknown';
  const reply = await bridgeRequest('mic.request');
  if (reply.status === 'success') return 'granted';
  if (reply.status === 'denied') return 'denied';
  if (reply.status === 'unavailable') giveUp('mic.request');
  return 'unknown';
};

// ── haptics.play ─────────────────────────────────────────────────────────────────────────────────────────────────

export type HapticStyle = 'selection' | 'light' | 'medium';

/** One haptic from the app (fire and forget). False when the app does not offer it, so the caller can vibrate. */
export const playHapticFromApp = (style: HapticStyle = 'selection'): boolean => {
  if (!bridgeOffers('haptics.play')) return false;
  void bridgeRequest('haptics.play', { style }).then((reply) => {
    if (reply.status === 'unavailable') giveUp('haptics.play');
  });
  return true;
};

// ── share.open ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The app's share sheet, for a share control that asked `bridgeOffers('share.open')` in its tap. `fallback`: the app
 * could not, so the control uses the web's share or copy (and does so from now on).
 */
export const shareFromApp = async (data: { title: string; text?: string; url: string }): Promise<'shared' | 'cancelled' | 'fallback'> => {
  const reply = await bridgeRequest('share.open', { title: data.title, ...(data.text ? { text: data.text } : {}), url: data.url });
  if (reply.status === 'success') return 'shared';
  if (reply.status === 'cancelled' || reply.status === 'denied') return 'cancelled';
  giveUp('share.open');
  return 'fallback';
};

/** Tests only: forget this page's hello, context and failures. */
export const resetAppBridgeForTests = (): void => {
  state = STARTING;
  started = null;
  listeners.clear();
};
