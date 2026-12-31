// The Studio's side of the Studio bridge, v1 and v2 (docs/ios/README.md § 3.1-3.4; docs/features/ios-app-bridge.md).
//
// Inside the DreamStream iOS app the Comic Studio runs in a WKWebView. The app registers one message handler, `dsBridge`
// (services/appHost.ts), as a WKScriptMessageHandlerWithReply: the page posts `{v:1, id, type, ...payload}` and
// postMessage answers with a Promise of the app's reply `{v:1, id, status, ...}`. Every request here resolves exactly
// once with `success`, `cancelled`, `unavailable` or `denied`: a reply that is not a Promise, a rejection, a reply of
// the wrong shape or for another id, and a request the app never answers (a local timer, cleared on the answer) are all
// `unavailable`, and the caller falls back to what the web Studio does today.
//
// Versions (README § 3.4). The envelope's `v` is the wire format and stays 1. The protocol version is agreed in
// `bridge.hello`: the page says the highest it speaks (2) and every action it knows; the app answers the version it
// uses (1 or 2) and the actions it serves. A v1 answer keeps exactly what v1 did (v2 names and fields are not read); a
// v2 answer adds the v2 actions it lists, the v2 `app.context` fields and the app → web channel (`window.dsStudio`).
//
// Outside the app this module does nothing: every function answers at once without a timer, a listener or a global,
// and the React hook returns a constant. The Studio owns the Director, prices and approvals; the app only lends what
// a web view lacks: the session hand-off, the photo picker and camera, the microphone, haptics and the share sheet,
// and says where it runs (`app.context`).

import { useSyncExternalStore } from 'react';
import { COMICS_ORIGIN } from './productHost';
import { appBridgePort as handlerPort, signedOutInApp, type AppBridgePort } from './appHost';
import { SIGN_IN_NONCE_PARAM, markSignInStarted } from './pendingSignIn';
import { comicsHandoffPathFor, parseComicsHandoffPath } from '../shared/comicsHandoff';
import { installStudioGlobal, onStudioNavChange, resetStudioBackForTests, studioAtRoot, studioNavState } from './studioBack';
import { applyTextScale, markAppChrome, resetAppChromeForTests } from './appChrome';
import { appNotifies, setAppNotifies } from './alerts/appQuiet';

/** The wire format's version: every request's and reply's `v` (unchanged since v1). */
export const BRIDGE_ENVELOPE = 1;
/** The highest protocol version the web speaks (said in `bridge.hello`). */
export const APP_BRIDGE_VERSION = 2;
/** The versions a hello may answer with. */
export type BridgeVersion = 1 | 2;

/** The seven messages of bridge v1. */
export const BRIDGE_V1_ACTIONS = ['bridge.hello', 'auth.handoff', 'media.pick', 'mic.request', 'haptics.play', 'share.open', 'app.context'] as const;
/** The web → app messages bridge v2 adds (EXPERIENCE.md § 6.3; README § 3.4). Sent only when a v2 hello lists them. */
export const BRIDGE_V2_ACTIONS = ['nav.leave', 'nav.state', 'nav.account', 'auth.required', 'notify.ask', 'run.state', 'reader.open', 'dictate', 'media.ack'] as const;
/** Every web → app message the web knows (said in hello). */
export const BRIDGE_ACTIONS = [...BRIDGE_V1_ACTIONS, ...BRIDGE_V2_ACTIONS] as const;
export type BridgeV2Action = (typeof BRIDGE_V2_ACTIONS)[number];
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
  'share.open': 600_000,
  // v2. Notes to the app, answered at once:
  'nav.leave': 3_000,
  'nav.state': 3_000,
  'run.state': 3_000,
  'media.ack': 3_000,
  // answered once the native sheet or reader is on screen:
  'nav.account': 5_000,
  'reader.open': 10_000,
  // a person answers (dictation, the soft ask, signing in):
  dictate: 300_000,
  'notify.ask': 600_000,
  'auth.required': 600_000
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
  if (v !== BRIDGE_ENVELOPE || replyId !== id) return UNAVAILABLE;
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
      reply = port.postMessage({ ...payload, v: BRIDGE_ENVELOPE, id, type });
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
  version: BridgeVersion;
  /** The actions this app build serves (of those the web knows for that version). */
  actions: ReadonlySet<BridgeAction>;
  /** v2: photos and pages the app still holds from before a reload, waiting for the studio (0-100); null when unsaid. */
  pendingMedia: number | null;
}

/** A storefront as the app reports it (ISO 3166-1 alpha-3, `USA`), or null when the app does not say. */
export type Storefront = string;
/** Where the studio's dictation comes from inside a v2 app: Apple's on-device speech (`native`) or the keyboard's. */
export type AppDictation = 'native' | 'keyboard';

export interface AppContext {
  /** Which of the app's web views this is (`studio`, or `reader` for an embedded public reader). */
  surface: string;
  /**
   * The app's storefront allows a link out to buy on the web (the US App Store, owner decision 27). False when the app
   * does not say so: then no buy or top-up link shows in the app at all.
   */
  buyOnWeb: boolean;
  /**
   * v2: the app hosts the studio as its workspace and owns the account (Sign out, account settings, Delete my account
   * live in its Account sheet, EXPERIENCE.md § 6.1 b). False for a v1 app and whenever a v2 context does not say true.
   */
  embedded: boolean;
  /** v2: the App Store storefront (`USA`, …), or null. */
  storefront: Storefront | null;
  /** v2: whether a "Buy on the web" link may show (EXPERIENCE.md § 8.6); null when the app does not say. */
  canBuyLink: boolean | null;
  /** v2: the person's Dynamic Type as a scale of the default text size (0.8-3.2, two decimals); null when unsaid. */
  textScale: number | null;
  /** v2: how dictation works in this app; null when unsaid. */
  dictation: AppDictation | null;
}

const V1_ACTIONS: ReadonlySet<string> = new Set(BRIDGE_V1_ACTIONS);
const KNOWN_ACTIONS: ReadonlySet<string> = new Set(BRIDGE_ACTIONS);
/** The most pending photos a hello may report (the studio offers them in one row). */
export const MAX_PENDING_MEDIA = 100;
export const TEXT_SCALE_MIN = 0.8;
export const TEXT_SCALE_MAX = 3.2;

/** A whole number in [0, max] (a fraction rounds down, a larger one is held at max), else null. */
const count = (value: unknown, max: number): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(max, Math.floor(value)) : null;

/**
 * The app's hello: version 1 keeps only the seven v1 actions and reads nothing else (exactly what v1 did); version 2
 * keeps every action the web knows and `pendingMedia`. Any other version, or no actions list, is no hello at all.
 */
export const parseHello = (data: Record<string, unknown>): BridgeHello | null => {
  const version = data.version;
  if ((version !== 1 && version !== 2) || !Array.isArray(data.actions)) return null;
  const known = version === 2 ? KNOWN_ACTIONS : V1_ACTIONS;
  const actions = new Set<BridgeAction>();
  for (const a of data.actions) if (typeof a === 'string' && known.has(a)) actions.add(a as BridgeAction);
  return { version, actions, pendingMedia: version === 2 ? count(data.pendingMedia, MAX_PENDING_MEDIA) : null };
};

/**
 * The app's context (the answer to `app.context`, or a fresh one it sends with `window.dsStudio.receive`). v1 fields
 * always; the v2 fields only from a v2 app, each read as absent (null, false) when missing or malformed.
 */
export const parseAppContext = (data: Record<string, unknown> | null, version: number = 1): AppContext => {
  const v2 = version === 2 && !!data;
  const scale = v2 ? data.textScale : undefined;
  return {
    surface: typeof data?.surface === 'string' && /^[a-z]{1,16}$/.test(data.surface) ? data.surface : 'studio',
    buyOnWeb: data?.buyOnWeb === true,
    embedded: v2 && data.embedded === true,
    storefront: v2 && typeof data.storefront === 'string' && /^[A-Z]{3}$/.test(data.storefront) ? data.storefront : null,
    canBuyLink: v2 && typeof data.canBuyLink === 'boolean' ? data.canBuyLink : null,
    textScale:
      typeof scale === 'number' && Number.isFinite(scale) ? Math.round(Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, scale)) * 100) / 100 : null,
    dictation: v2 && (data.dictation === 'native' || data.dictation === 'keyboard') ? data.dictation : null
  };
};

export interface AppBridgeState {
  /** This page is in the app's web view (known at once, from the handler's presence). */
  inApp: boolean;
  /** hello and app.context have answered (or given up). */
  ready: boolean;
  /** The version hello agreed: 1 or 2; 0 outside the app, before hello and when it did not answer. */
  version: 0 | BridgeVersion;
  actions: ReadonlySet<BridgeAction>;
  /** null outside the app, and inside it until app.context answers. */
  context: AppContext | null;
  /** v2: what hello said the app still holds (null when unsaid). */
  pendingMedia: number | null;
  /** v2: the app notifies, so the studio's own chime and toast stay quiet (`alerts.mute`). A mirror of
   *  services/alerts/appQuiet.ts `appNotifies()`, the one holder the alert core reads. */
  alertsMuted: boolean;
}

const NO_ACTIONS: ReadonlySet<BridgeAction> = new Set();
export const OUTSIDE_APP: AppBridgeState = Object.freeze({ inApp: false, ready: true, version: 0, actions: NO_ACTIONS, context: null, pendingMedia: null, alertsMuted: false });
const STARTING: AppBridgeState = Object.freeze({ inApp: true, ready: false, version: 0, actions: NO_ACTIONS, context: null, pendingMedia: null, alertsMuted: false });

let state: AppBridgeState = STARTING;
let started: Promise<AppBridgeState> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

/**
 * Say hello and read app.context, once per page (the second call returns the first's answer). Outside the app it
 * resolves the outside state at once. Inside it (on a Studio page) it also installs `window.dsStudio`, the app → web
 * entry point, and once a v2 hello offers `nav.state` it tells the app where Back stands and keeps it told.
 */
export const startAppBridge = (): Promise<AppBridgeState> => {
  if (!appBridgePort()) return Promise.resolve(OUTSIDE_APP);
  installStudioGlobal(receiveFromApp);
  // No browser feel inside the app, from the first moment (services/appChrome.ts): never on the web, /c/ or /share/.
  markAppChrome();
  started ??= (async () => {
    const hello = await bridgeRequest('bridge.hello', { version: APP_BRIDGE_VERSION, actions: [...BRIDGE_ACTIONS] });
    const parsed = hello.status === 'success' ? parseHello(hello.data) : null;
    const actions = parsed?.actions ?? NO_ACTIONS;
    const version = parsed?.version ?? 0;
    let context: AppContext = parseAppContext(null);
    if (actions.has('app.context')) {
      const reply = await bridgeRequest('app.context');
      if (reply.status === 'success') context = parseAppContext(reply.data, version);
    }
    state = { ...state, inApp: true, ready: true, version, actions, context, pendingMedia: parsed?.pendingMedia ?? null };
    // The person's text size (a v2 field; a v1 context never carries one, so a v1 app changes nothing).
    applyTextScale(context.textScale);
    emit();
    if (version === 2) keepAppToldOfBack();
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
export const bridgeGiveUp = (action: BridgeAction): void => {
  if (!state.actions.has(action)) return;
  const actions = new Set(state.actions);
  actions.delete(action);
  state = { ...state, actions };
  emit();
};
const giveUp = bridgeGiveUp;

const subscribe = (onChange: () => void): (() => void) => {
  listeners.add(onChange);
  void startAppBridge();
  return () => listeners.delete(onChange);
};
const noSubscribe = (): (() => void) => () => undefined;
const outside = (): AppBridgeState => OUTSIDE_APP;

/**
 * Hear every change of the bridge (hello, a fresh context, an action given up), for code outside React's tree or a hook
 * that loads this module lazily (the dictation hook). Starts the bridge like the hook does. Inside the app only.
 */
export const subscribeAppBridge = (onChange: () => void): (() => void) => (appBridgePort() ? subscribe(onChange) : () => undefined);

/**
 * The bridge for a component: outside the app a constant and no subscription at all; inside, it says hello on first use
 * and re-renders once the app has answered.
 */
export const useAppBridge = (): AppBridgeState => {
  const inApp = appBridgePort() !== null;
  return useSyncExternalStore(inApp ? subscribe : noSubscribe, inApp ? appBridgeState : outside, outside);
};

// ── app → web (v2): window.dsStudio.receive(message) ──────────────────────────────────────────────────────────────

/** A message the app sends the studio, parsed. */
export type AppMessage = { type: 'app.context'; context: AppContext } | { type: 'alerts.mute'; muted: boolean };

/**
 * The app's message as the studio reads it, or null (not `{v:1, type, ...}`, an unknown type, a malformed field). The
 * app sends `app.context` again whenever it changes (text size while the studio is open) and `alerts.mute` when its
 * notifications turn on or off.
 */
export const parseAppMessage = (raw: unknown): AppMessage | null => {
  let message = raw;
  if (typeof message === 'string') {
    try {
      message = JSON.parse(message);
    } catch {
      return null;
    }
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
  const { v, type, ...data } = message as Record<string, unknown>;
  if (v !== BRIDGE_ENVELOPE) return null;
  if (type === 'app.context') return { type, context: parseAppContext(data, 2) };
  if (type === 'alerts.mute' && typeof data.muted === 'boolean') return { type, muted: data.muted };
  return null;
};

/** What `window.dsStudio.receive` does: only after a v2 hello; anything it cannot read is `unavailable`. */
const receiveFromApp = async (raw: unknown): Promise<{ status: 'success' | 'unavailable' }> => {
  if (!appBridgePort()) return { status: 'unavailable' };
  await startAppBridge();
  const message = state.version === 2 ? parseAppMessage(raw) : null;
  if (!message) return { status: 'unavailable' };
  if (message.type === 'app.context') {
    state = { ...state, context: message.context };
    // A fresh context (the text size changed while the studio is open) applies at once.
    applyTextScale(message.context.textScale);
  } else {
    // The app notifies for the studio: the alert core holds comic alerts' chime, toast and count (services/alerts).
    // appQuiet.ts is the one holder; the state's `alertsMuted` only mirrors it.
    setAppNotifies(message.muted);
    state = { ...state, alertsMuted: appNotifies() };
  }
  emit();
  return { status: 'success' };
};

// ── Studio Back (v2): nav.state and nav.leave ─────────────────────────────────────────────────────────────────────

let navTold: string | null = null;
let navQueued = false;
let navRecheck: ReturnType<typeof setTimeout> | null = null;
let navWatching: (() => void) | null = null;

/**
 * Tell the app where Back stands, when it changed (one request per change, never on a timer). While a step is landing
 * the state is read once more after the settle time (`again`); a step that still has not landed then waits for the next
 * change, which its landing is.
 */
const tellNavState = (again = false): void => {
  navQueued = false;
  if (!bridgeOffers('nav.state')) return;
  const now = studioNavState();
  if (!now) {
    if (!again && !navRecheck) {
      navRecheck = setTimeout(() => {
        navRecheck = null;
        tellNavState(true);
      }, NAV_RECHECK_MS);
    }
    return;
  }
  const key = `${Number(now.canGoBack)}${Number(now.modalOpen)}`;
  if (key === navTold) return;
  navTold = key;
  void bridgeRequest('nav.state', navStatePayload(now)).then((reply) => {
    if (reply.status === 'unavailable') giveUp('nav.state');
  });
};
const queueNavState = (): void => {
  if (navQueued) return;
  navQueued = true;
  void Promise.resolve().then(() => tellNavState());
};
/** How long a nav.state that could not be read waits before it is read once more. */
const NAV_RECHECK_MS = 900;

/** After a v2 hello: the current state at once (a reload starts correct), then on every change. */
const keepAppToldOfBack = (): void => {
  if (!bridgeOffers('nav.state') || navWatching) return;
  navWatching = onStudioNavChange(queueNavState);
  queueNavState();
};

let leavingToApp = false;

/**
 * `app`: the app is closing the workspace. `stay`: the person chose to stay (the app asked and they said no).
 * `pending`: a leave is already out (a second tap). `web`: do what Back did.
 */
export type LeaveOutcome = 'app' | 'stay' | 'pending' | 'web';

/** Sync, for the control's own tap: whether its Back goes to the app (v2 offers `nav.leave` and the studio is at its root). */
export const studioLeavesToApp = (): boolean => leavingToApp || (bridgeOffers('nav.leave') && studioAtRoot());

/**
 * The studio's own Back or Close at its root, inside a v2 app that offers `nav.leave` (README § 3.4):
 * - `success`: the app closes the workspace and the web stays where it is (`app`);
 * - `cancelled`: the person chose to stay (the app asked first); nothing happens (`stay`), and the next tap asks again;
 * - `denied`: the app will not close it now; the control does what it did before (`web`), and the next tap asks again;
 * - `unavailable` or no answer in time: `web`, and nav.leave is not asked again this visit.
 * `web` at once with a v1 app, outside the app or on an inner route (the Back goes there as today). A second tap while
 * the first is out is `pending` and does nothing.
 */
export const leaveStudioToApp = async (): Promise<LeaveOutcome> => {
  if (leavingToApp) return 'pending';
  if (!bridgeOffers('nav.leave') || !studioAtRoot()) return 'web';
  leavingToApp = true;
  try {
    const reply = await bridgeRequest('nav.leave', {});
    if (reply.status === 'success') return 'app';
    if (reply.status === 'cancelled') return 'stay';
    if (reply.status === 'unavailable') giveUp('nav.leave');
    return 'web';
  } finally {
    leavingToApp = false;
  }
};

/**
 * App's `leaveComicStudio` (the header's Back, the Back on a studio that could not load, the panel's All comics):
 * `leaveForWeb` is what that Back did before (leave for My comics). With a v1 app, outside the app or on an inner route
 * it runs at once, in the tap; with a v2 app at the studio's root it runs only when the app could not close the
 * workspace (leaveStudioToApp answered `web`).
 */
export const leaveStudio = (leaveForWeb: () => void): void => {
  if (!studioLeavesToApp()) {
    leaveForWeb();
    return;
  }
  void leaveStudioToApp().then((outcome) => {
    if (outcome === 'web') leaveForWeb();
  });
};

export { provideStudioHost, notifyStudioNav, studioAtRoot, studioBack, studioNavState, type StudioHost } from './studioBack';

// ── v2 payloads: one builder per message (validated here, so a caller can never send a malformed one) ─────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9._:-]{1,128}$/;
const LANG = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const int = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.min(100_000, Math.floor(n)) : 0);

/** `nav.state`: what back() would do now (both false: it would answer root). */
export const navStatePayload = (now: { canGoBack: boolean; modalOpen: boolean }): { canGoBack: boolean; modalOpen: boolean } => ({
  canGoBack: now.canGoBack === true,
  modalOpen: now.modalOpen === true
});

/** `auth.required`: the Studio page to come back to (the hand-off's own allowlist; anything else is `/`). */
export const authRequiredPayload = (location: { pathname: string; search: string }): { path: string } => ({
  path: parseComicsHandoffPath(comicsHandoffPathFor(location)) ?? '/'
});

/** `notify.ask`: the one reason the web asks (after the first approved run). */
export const notifyAskPayload = (): { reason: 'approved_run' } => ({ reason: 'approved_run' });

export type RunKind = 'pages' | 'cover' | 'table_read' | 'translate';
export type RunPhase = 'started' | 'progress' | 'settled';
export interface RunStatePayload {
  comicId: string;
  runId: string;
  kind: RunKind;
  state: RunPhase;
  done: number;
  total: number;
  needsYou: boolean;
}
const RUN_KINDS: ReadonlySet<string> = new Set<RunKind>(['pages', 'cover', 'table_read', 'translate']);
const RUN_PHASES: ReadonlySet<string> = new Set<RunPhase>(['started', 'progress', 'settled']);

/** `run.state`, or null when it is not one (a comic that is not a uuid, an unknown kind). Counts are whole, done ≤ total. */
export const runStatePayload = (run: { comicId: unknown; runId: unknown; kind: unknown; state: unknown; done?: unknown; total?: unknown; needsYou?: unknown }): RunStatePayload | null => {
  if (typeof run.comicId !== 'string' || !UUID.test(run.comicId) || typeof run.runId !== 'string' || !TOKEN.test(run.runId)) return null;
  if (typeof run.kind !== 'string' || !RUN_KINDS.has(run.kind) || typeof run.state !== 'string' || !RUN_PHASES.has(run.state)) return null;
  const total = int(run.total);
  return { comicId: run.comicId, runId: run.runId, kind: run.kind as RunKind, state: run.state as RunPhase, done: Math.min(total, int(run.done)), total, needsYou: run.needsYou === true };
};

export interface ReaderOpenPayload {
  comicId: string;
  mode: 'read' | 'tableRead';
  page?: number;
  lang?: string;
}
/** `reader.open`, or null when it is not one. `page` is the reader's `?p=` locator (0 for the cover). */
export const readerOpenPayload = (open: { comicId: unknown; mode: unknown; page?: unknown; lang?: unknown }): ReaderOpenPayload | null => {
  if (typeof open.comicId !== 'string' || !UUID.test(open.comicId) || (open.mode !== 'read' && open.mode !== 'tableRead')) return null;
  const page = typeof open.page === 'number' && Number.isFinite(open.page) && open.page >= 0 ? Math.floor(open.page) : undefined;
  const lang = typeof open.lang === 'string' && LANG.test(open.lang) ? open.lang : undefined;
  return { comicId: open.comicId, mode: open.mode, ...(page !== undefined ? { page } : {}), ...(lang ? { lang } : {}) };
};

/** `dictate`: the language to listen for, when the studio knows it (a BCP 47 tag). */
export const dictatePayload = (lang?: unknown): { lang?: string } => (typeof lang === 'string' && LANG.test(lang) ? { lang } : {});

/** The words `dictate` heard (its `success` reply), trimmed and at most MAX_DICTATION characters, or null. */
export const MAX_DICTATION = 4000;
export const parseDictation = (data: Record<string, unknown>): string | null => {
  if (typeof data.text !== 'string') return null;
  const text = data.text.replace(/\s+/g, ' ').trim().slice(0, MAX_DICTATION);
  return text || null;
};

/**
 * `media.ack`: the delivery the studio has stored (the `id` the app put on the delivered file), as `mediaId`, or null.
 * Not `id`: every request's envelope carries its own `id` (the request's), which a payload field of that name would
 * overwrite on the wire.
 */
export const mediaAckPayload = (id: unknown): { mediaId: string } | null => (typeof id === 'string' && TOKEN.test(id) ? { mediaId: id } : null);

// ── run.state, notify.ask and reader.open (v2): the studio's runs, its one notification ask, the native reader ─────

/**
 * `run.state`, a note to the app (fire and forget) about one of the studio's runs (components/comicstudio/live/appRuns.ts
 * decides when). Sent only when a v2 hello offers it and the run is one (`runStatePayload`); `unavailable` stops it for
 * the rest of the page. True when it went out.
 */
export const tellRunState = (run: Parameters<typeof runStatePayload>[0]): boolean => {
  if (!bridgeOffers('run.state')) return false;
  const payload = runStatePayload(run);
  if (!payload) return false;
  void bridgeRequest('run.state', { ...payload }).then((reply) => {
    if (reply.status === 'unavailable') giveUp('run.state');
  });
  return true;
};

/**
 * `notify.ask` after an approved paid run started (the caller decides when, and remembers the answer per account): the
 * app shows its own soft ask. `success` (Notify me), `cancelled` (Not now), `unavailable` (already answered, or no
 * answer: asked no more on this page), `denied`; `skipped` when not offered (a v1 app, outside the app, given up).
 */
export const askAppToNotify = async (): Promise<BridgeStatus | 'skipped'> => {
  if (!bridgeOffers('notify.ask')) return 'skipped';
  const reply = await bridgeRequest('notify.ask', notifyAskPayload());
  if (reply.status === 'unavailable') giveUp('notify.ask');
  return reply.status;
};

let readerOpening = false;

/** Sync, for the control's own tap: whether its reader goes to the app (offered, or one already on its way there). */
export const readerOpensInApp = (): boolean => readerOpening || bridgeOffers('reader.open');

/**
 * `app`: the native reader is on screen, the web opens nothing. `web`: open the web reader as today (not offered, not
 * the person's own comic, or the app answered anything but `success`; `unavailable` or no answer in 10 s stops asking
 * for the rest of the page). `pending`: one is already on its way (a second tap does nothing).
 */
export type ReaderOpenOutcome = 'app' | 'web' | 'pending';

/** `reader.open` for the studio's own comic (the owner's reader or its Table read), from a tap in the studio. */
export const openReaderInApp = async (open: Parameters<typeof readerOpenPayload>[0]): Promise<ReaderOpenOutcome> => {
  if (readerOpening) return 'pending';
  const payload = readerOpenPayload(open);
  if (!payload || !bridgeOffers('reader.open')) return 'web';
  readerOpening = true;
  try {
    const reply = await bridgeRequest('reader.open', { ...payload });
    if (reply.status === 'success') return 'app';
    if (reply.status === 'unavailable') giveUp('reader.open');
    return 'web';
  } finally {
    readerOpening = false;
  }
};

// ── Buying (README § 3.4; EXPERIENCE.md § 8.6) ───────────────────────────────────────────────────────────────────

/**
 * Whether buy and top-up links may show here, the one rule every such link follows:
 * - outside the app always (the web as today; each surface keeps its own rules);
 * - inside the app never for a governed viewer (`governed`: the money on that surface is DreamStream's allowance, or not
 *   yet known), whatever the app says;
 * - otherwise a v2 app's `canBuyLink === true`, a v1 app's `buyOnWeb === true`, and nothing before `app.context` answers.
 * The app's flags already carry its storefront (§ 8.4); the web never decides that it may sell, it only narrows.
 */
export const buyLinksAllowed = (bridge: AppBridgeState, viewer: { governed: boolean }): boolean => {
  if (!bridge.inApp) return true;
  if (viewer.governed) return false;
  const context = bridge.context;
  if (!context) return false;
  return bridge.version === 2 ? context.canBuyLink === true : context.buyOnWeb === true;
};

/** buyLinksAllowed for a component (re-renders when the app answers). */
export const useBuyLinks = (governed: boolean): boolean => buyLinksAllowed(useAppBridge(), { governed });

// ── The account lives in the app (v2 `embedded`; README § 3.4; EXPERIENCE.md § 6.1 b) ──────────────────────────────

/**
 * True when the app owns the account: a v2 app that says `embedded` and offers `nav.account`. Then the studio hides its
 * own Sign out, account settings and Delete my account, and their remaining links open the app's Account sheet. False
 * outside the app, with a v1 app, and once `nav.account` has failed on this page (the studio's own controls come back).
 */
export const appOwnsAccount = (bridge: AppBridgeState): boolean =>
  bridge.inApp && bridge.ready && bridge.version === 2 && bridge.context?.embedded === true && bridge.actions.has('nav.account');

/** appOwnsAccount for a component. */
export const useAppOwnsAccount = (): boolean => appOwnsAccount(useAppBridge());

let accountFlight: Promise<'app' | 'web'> | null = null;

/**
 * Open the app's Account sheet (`nav.account {}`) for a link to Sign out, account settings or Delete my account.
 * `app`: the sheet is up. `web`: the app could not (or does not own the account): the caller opens the studio's own
 * page, and for the rest of the page the studio shows its own account controls again, so nobody is left without a way
 * to sign out. A second tap while one is out shares its answer.
 */
export const openAppAccount = (): Promise<'app' | 'web'> => {
  if (accountFlight) return accountFlight;
  if (!appOwnsAccount(appBridgeState())) return Promise.resolve('web');
  accountFlight = bridgeRequest('nav.account', {}).then((reply) => {
    accountFlight = null;
    if (reply.status === 'success') return 'app' as const;
    giveUp('nav.account');
    return 'web' as const;
  });
  return accountFlight;
};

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
  opts: {
    location?: Pick<Location, 'origin' | 'pathname' | 'search'>;
    navigate?: (url: string) => void;
    now?: number;
    /**
     * The person has just signed in in the app's own sheet, at the studio's request (`auth.required` answered success,
     * requireSignInFromApp): this one hand-off is theirs, not automatic, so the ten-minute pause does not stop it. The
     * sign-out hold still does (requireSignInFromApp never asks under it). Everything else is as below (the stamp, the
     * nonce, the exact URL checks).
     */
    afterAppSignIn?: boolean;
  } = {}
): Promise<AppSignInResult> => {
  const location = opts.location ?? (typeof window === 'undefined' ? undefined : window.location);
  const now = opts.now ?? Date.now();
  if (!location || location.origin !== COMICS_ORIGIN || !appBridgePort()) return 'skipped';
  // The person signed out of the Studio in this web view: it stays signed out until they sign in here.
  if (signedOutInApp() || (!opts.afterAppSignIn && triedRecently(now))) return 'skipped';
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

// ── auth.required (v2 `embedded`; README § 3.4; EXPERIENCE.md § 6.1 a) ───────────────────────────────────────────

let authRequiredAsked = false;
let authRequiredFlight: Promise<'navigating' | 'form'> | null = null;

/**
 * Whether the studio asks the app to sign the person in instead of showing its own sign-in page (sync, for the render
 * that would show it): a v2 app that says `embedded` and offers `auth.required`, not asked yet on this page, and this
 * web view not signed out on purpose (the sign-out hold, appHost: the studio's own Sign out, which an embedded app only
 * shows when its Account sheet could not open; signing out stays signed out, § 3). Before hello has answered it says
 * no; requireSignInFromApp waits for hello itself.
 */
export const appSignsIn = (bridge: AppBridgeState = appBridgeState()): boolean =>
  !authRequiredAsked &&
  !signedOutInApp() &&
  bridge.inApp &&
  bridge.ready &&
  bridge.version === 2 &&
  bridge.context?.embedded === true &&
  bridge.actions.has('auth.required');

/** True while an `auth.required` is out (the app's sign-in sheet is up): the studio keeps "Signing you in…". */
export const appSignInPending = (): boolean => authRequiredFlight !== null;

/**
 * Whether the studio's sign-in page shows at once inside the app (sync, for the render that would show it): this web
 * view was signed out on purpose (the sign-out hold), or hello has answered and the app will not be asked (a v1 app,
 * no `embedded`, no `auth.required`, already asked on this page). False while an `auth.required` is out and before
 * hello has answered: then the app may yet sign the person in.
 */
export const signInFormNow = (): boolean => signedOutInApp() || (!appSignInPending() && appBridgeState().ready && !appSignsIn());

/**
 * Where the studio would show its sign-in page inside a v2 app that is `embedded`: send `auth.required { path }` (the
 * page the person was going to, the hand-off's allowlist) once per page. On `success` (the person signed in in the
 * app's own sheet) one fresh hand-off follows (signInFromApp, afterAppSignIn). `navigating`: on the way to the one-time
 * link. `form`: show the studio's own sign-in page, now and for the rest of the page — a v1 app, no `embedded`, no
 * `auth.required`, signed out here on purpose, already asked, any answer but success, or a hand-off that then did not work (its own checks and
 * pause, unchanged). A second call while one is out shares its answer.
 */
export const requireSignInFromApp = (
  opts: { location?: Pick<Location, 'origin' | 'pathname' | 'search'>; navigate?: (url: string) => void; now?: number } = {}
): Promise<'navigating' | 'form'> => {
  if (authRequiredFlight) return authRequiredFlight;
  if (!appBridgePort()) return Promise.resolve('form');
  authRequiredFlight = (async () => {
    const bridge = await startAppBridge();
    if (!appSignsIn(bridge)) return 'form' as const;
    authRequiredAsked = true;
    const location = opts.location ?? window.location;
    const reply = await bridgeRequest('auth.required', authRequiredPayload(location));
    if (reply.status !== 'success') {
      if (reply.status === 'unavailable') giveUp('auth.required');
      return 'form' as const;
    }
    const handoff = await signInFromApp({ ...opts, location, afterAppSignIn: true });
    return handoff === 'navigating' ? ('navigating' as const) : ('form' as const);
  })().finally(() => {
    authRequiredFlight = null;
  });
  return authRequiredFlight;
};

// ── media.pick ───────────────────────────────────────────────────────────────────────────────────────────────────

/** What a picked photo may be (the Studio's raster uploads; the app sends HEIC as JPEG). */
export const PICK_TYPES: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** Largest photo taken from the app, decoded. */
export const MAX_PICK_BYTES = 15 * 1024 * 1024;

const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Why a photo the app sent did not come along: larger than MAX_PICK_BYTES, or not a JPEG, PNG or WebP it could read. */
export type PickRefusal = 'too_big' | 'unreadable';

// ── media.ack (v2): the app's temporary copies, let go once the studio no longer needs them ───────────────────────

/** The delivery id a v2 app put on what it handed over (`files[].id`), kept on the File and what is made from it. */
const deliveries = new WeakMap<object, string>();
/** Delivery ids already acknowledged on this page: one `media.ack` per item, ever. */
const acked = new Set<string>();
/** Delivery ids this page has received (any pick): a pending take never adds one twice. */
const received = new Set<string>();

/** The app's delivery id of a picked photo (or of what was made from it, carryAppDelivery), else undefined. */
export const appDeliveryOf = (item: object | null | undefined): string | undefined => (item ? deliveries.get(item) : undefined);

/** What is made from a delivered photo (the drawing tray's prepared copy) keeps its delivery id. */
export const carryAppDelivery = (from: object | null | undefined, to: object | null | undefined): void => {
  const id = appDeliveryOf(from);
  if (id && to) deliveries.set(to, id);
};

const ackDelivery = (id: string | undefined): boolean => {
  const payload = mediaAckPayload(id);
  if (!payload || acked.has(payload.mediaId) || !bridgeOffers('media.ack')) return false;
  acked.add(payload.mediaId);
  void bridgeRequest('media.ack', payload).then((reply) => {
    if (reply.status === 'unavailable') giveUp('media.ack');
  });
  return true;
};

/**
 * The studio no longer needs the app's copy of this photo: tell a v2 app that offers `media.ack`, so it deletes its
 * temporary copy and never offers it again after a reload (README § 3.4, EXPERIENCE.md § 6.7). Callers ask when the
 * photo is stored (its upload answered with a path, or the server already held the same picture), when the person took
 * it out on purpose, when the content rules refused it, or when the same picture is already there; never for a failure
 * that may pass (the network, a busy server, a full inbox), which keeps it for the next visit. Once per delivered item,
 * and nothing for a photo that did not come from the app. True when an ack went out.
 */
export const ackAppMedia = (item: object | null | undefined): boolean => ackDelivery(appDeliveryOf(item));

/**
 * A picked photo from the app's reply (`{name, type, data: base64}`, and from a v2 app `id`) as a File, or why the Studio
 * does not take it. An oversized photo is refused before it is decoded. `withId` (a v2 app): the delivery id is kept on
 * the File for `media.ack`; a v1 reply's id is never read.
 */
export const fileFromPick = (entry: unknown, index: number, withId = false): File | PickRefusal => {
  const file = readPick(entry, index);
  const id = withId && typeof file !== 'string' ? deliveryIdOf(entry) : undefined;
  if (id && typeof file !== 'string') deliveries.set(file, id);
  return file;
};

/** The `id` a v2 app put on a delivered file, when it is well formed. */
const deliveryIdOf = (entry: unknown): string | undefined =>
  entry && typeof entry === 'object' ? mediaAckPayload((entry as Record<string, unknown>).id)?.mediaId : undefined;

const readPick = (entry: unknown, index: number): File | PickRefusal => {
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

// ── Where photos were going (v2): the place held ones are offered back in after a reload ─────────────────────────

/** Where the person was adding photos: a message (the composer), New comic's drawing tray, or a handmade book's bench. */
export type AppPickPlace = 'message' | 'drawings' | 'book';
const PICK_PLACE_KEY = 'ds.appPickPlace';
/** This close to the end of the wait the app holds on to what was picked instead of handing it over (it stops 5 s early). */
const PICK_TOO_LATE_MS = 10_000;
const readPickPlace = (): AppPickPlace | null => {
  try {
    const place = typeof window === 'undefined' ? null : window.sessionStorage.getItem(PICK_PLACE_KEY);
    return place === 'message' || place === 'drawings' || place === 'book' ? place : null;
  } catch {
    return null;
  }
};
const rememberPickPlace = (place: AppPickPlace | null): void => {
  try {
    if (place) window.sessionStorage.setItem(PICK_PLACE_KEY, place);
    else window.sessionStorage.removeItem(PICK_PLACE_KEY);
  } catch {
    /* storage unavailable: held photos are offered in neutral words, wherever photos come in */
  }
};
/** Where the app's last hand-over in this tab was going, as this page found it when it loaded (later picks never move it). */
let pendingPlace: AppPickPlace | null = readPickPlace();

/**
 * Where the photos a v2 app still holds were going (this tab's last hand-over before this page loaded), or null when
 * unknown: the pending offer shows only there, and in neutral words when unknown.
 */
export const pendingMediaPlace = (): AppPickPlace | null => pendingPlace;

/**
 * The app's photo picker or camera (`media.pick`), for a Studio control that asked `bridgeOffers('media.pick')` in its
 * tap. `none`: nothing more happens; `picked`: the control adds `files` and says `pickRefusedLine(refused)` when there
 * is one; `fallback`: the control opens today's file picker (and does so from now on). `place`: where the photos are
 * going, kept in this tab so photos the app still holds after a reload are offered back there (pendingMediaPlace). It is
 * written before the app is asked: iOS may end this page behind the camera, or a long scan may outlast the wait, and the
 * photos kept then are the ones that most need their place. Nothing taken puts the earlier place back, unless the wait
 * was nearly over: the app then keeps the photos, answers `cancelled` and starts this page again to offer them.
 * `longEdge` (v2): the largest long edge, in pixels, the control has a use for; an app that does not know it sends its
 * usual size.
 */
export const pickImagesFromApp = async (opts: { source: 'library' | 'camera' | 'pending'; max: number; place?: AppPickPlace; longEdge?: number }): Promise<PickOutcome> => {
  const max = Math.max(1, Math.min(20, Math.floor(opts.max)));
  const withId = state.version === 2;
  const keepsPlace = withId && !!opts.place && opts.source !== 'pending' && bridgeOffers('media.pick');
  const earlierPlace = keepsPlace ? readPickPlace() : null;
  if (keepsPlace) rememberPickPlace(opts.place!);
  const askedAt = performance.now();
  const nothingTaken = (): PickOutcome => {
    const waitNearlyOver = performance.now() - askedAt >= BRIDGE_TIMEOUT_MS['media.pick'] - PICK_TOO_LATE_MS;
    if (keepsPlace && !waitNearlyOver) rememberPickPlace(earlierPlace);
    return { status: 'none' };
  };
  const reply = await bridgeRequest('media.pick', { source: opts.source, max, accept: [...PICK_TYPES], ...(withId && opts.longEdge ? { longEdge: opts.longEdge } : {}) });
  if (reply.status === 'cancelled' || reply.status === 'denied') return nothingTaken();
  if (reply.status !== 'success') {
    giveUp('media.pick');
    return { status: 'fallback' };
  }
  const entries = Array.isArray(reply.data.files) ? reply.data.files.slice(0, max) : [];
  if (!entries.length) return nothingTaken();
  const files: File[] = [];
  const refused: PickRefusal[] = [];
  entries.forEach((entry, index) => {
    const id = withId ? deliveryIdOf(entry) : undefined;
    // A held photo this page already has (the app handed it over before) never comes in twice.
    if (id && opts.source === 'pending' && received.has(id)) return;
    if (id) received.add(id);
    const read = fileFromPick(entry, index, withId);
    if (typeof read === 'string') {
      refused.push(read);
      // The studio will never take this file (too big, not a JPEG, PNG or WebP): the app's copy can go.
      ackDelivery(id);
    } else files.push(read);
  });
  if (!files.length && !refused.length) return { status: 'none' };
  return { status: 'picked', files, refused };
};

// ── pendingMedia (v2): what the app still holds after a quiet reload ───────────────────────────────────────────

/** Photos the app said it holds (hello's pendingMedia) less those handed over since; null until a v2 hello says so. */
let pendingLeft: number | null = null;
/** Not now: the offer stays hidden for the rest of this visit. */
let pendingHidden = false;
/** The one surface showing the offer (the composer or the drawing tray, whichever claimed it first). */
let pendingOwner: object | null = null;

/**
 * How many held photos the studio may offer now (0: none). Only with a v2 hello that reported some and offers
 * `media.pick`, until Not now or until they have all come. Sync, for a render.
 */
export const pendingMediaCount = (): number => {
  if (pendingHidden || !bridgeOffers('media.pick') || state.version !== 2) return 0;
  return Math.max(0, pendingLeft ?? state.pendingMedia ?? 0);
};

/** Surfaces waiting for the offer while another one shows it. */
const pendingWaiters = new Set<() => void>();

/**
 * One surface at a time shows the offer: the first to claim it (false: another one has it; `onPendingMediaFree` says
 * when it goes). `release` on unmount hands it on.
 */
export const claimPendingMedia = (owner: object): boolean => {
  if (pendingOwner && pendingOwner !== owner) return false;
  pendingOwner = owner;
  return true;
};
export const releasePendingMedia = (owner: object): void => {
  if (pendingOwner !== owner) return;
  pendingOwner = null;
  for (const wake of [...pendingWaiters]) wake();
};
export const onPendingMediaFree = (wake: () => void): (() => void) => {
  pendingWaiters.add(wake);
  return () => pendingWaiters.delete(wake);
};

/** Not now: hidden for the rest of this visit (the app keeps them; a later visit offers them again). */
export const dismissPendingMedia = (): void => {
  pendingHidden = true;
  pendingChanged();
};
/** The offer's count or visibility changed: a new snapshot, so every surface reading it renders again. */
const pendingChanged = (): void => {
  state = { ...state };
  emit();
};

/**
 * Add: the held photos through the existing hand-back (`media.pick` with `source: "pending"`, no picker), at most `max`.
 * The app returns only held photos it has not yet handed to this page (README § 3.4), so a second Add brings the next
 * ones; any this page already has are skipped all the same. What came is taken off the count (the rest stays offered);
 * `none` (the app holds nothing new now) or `fallback` (the app cannot) ends the offer for this visit.
 */
export const takePendingMedia = async (max: number): Promise<PickOutcome> => {
  const count = pendingMediaCount();
  if (!count) return { status: 'none' };
  const outcome = await pickImagesFromApp({ source: 'pending', max: Math.min(count, max) });
  if (outcome.status === 'picked') pendingLeft = Math.max(0, count - outcome.files.length - outcome.refused.length);
  else pendingHidden = true;
  pendingChanged();
  return outcome;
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

// ── dictate (v2) ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Where the studio's dictation comes from here (EXPERIENCE.md § 6.6):
 * - `page`: the studio's own (on-device Whisper or browser dictation): outside the app, with a v1 app, or a v2 app whose
 *   context does not say `dictation: "native"`. Exactly as before (IOS-1's `mic.request` inside a v1 app).
 * - `app`: a v2 app that says `native` and offers `dictate`: the mic asks the app (Apple's on-device recognition).
 * - `keyboard`: the app says `native` but cannot take dictation now (`dictate` not offered, or given up): the keyboard,
 *   with one line where the mic is; never the page's engines inside such an app.
 * - null: inside the app before its hello has answered.
 */
export type AppDictationWay = 'page' | 'app' | 'keyboard';
export const appDictationWay = (): AppDictationWay | null => {
  const now = appBridgeState();
  if (!now.inApp) return 'page';
  if (!now.ready) return null;
  if (now.version !== 2 || now.context?.dictation !== 'native') return 'page';
  return now.actions.has('dictate') ? 'app' : 'keyboard';
};

/**
 * `text`: the words heard. `empty`: it heard nothing. `cancelled`: the person stopped it. `busy`: another mic's take is
 * still out in the app, so nothing was sent.
 */
export type DictateOutcome =
  | { status: 'text'; text: string }
  | { status: 'empty' }
  | { status: 'cancelled' }
  | { status: 'denied' }
  | { status: 'unavailable' }
  | { status: 'busy' };

/** A `dictate` the app is still answering: one at a time on the page (the app runs one take at a time). */
let dictating = false;

/**
 * One take of the app's dictation (`dictate`), for a mic tap when appDictationWay() is `app`. `unavailable` (or no
 * answer within the deadline) gives the action up for the visit, so the next tap reads `keyboard`. `lang` only when the
 * studio knows the language the person speaks (it is left out otherwise; the app follows the device). Never a second
 * `dictate` while one is out: that answers `busy` at once, without asking the app or giving anything up.
 */
export const dictateFromApp = async (lang?: string): Promise<DictateOutcome> => {
  if (!bridgeOffers('dictate')) return { status: 'unavailable' };
  if (dictating) return { status: 'busy' };
  dictating = true;
  try {
    const reply = await bridgeRequest('dictate', dictatePayload(lang));
    if (reply.status === 'success') {
      const text = parseDictation(reply.data);
      return text ? { status: 'text', text } : { status: 'empty' };
    }
    if (reply.status === 'cancelled') return { status: 'cancelled' };
    if (reply.status === 'denied') return { status: 'denied' };
    giveUp('dictate');
    return { status: 'unavailable' };
  } finally {
    dictating = false;
  }
};

// ── haptics.play ─────────────────────────────────────────────────────────────────────────────────────────────────

export type HapticStyle = 'selection' | 'light' | 'medium' | 'success';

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

/** Tests only: forget this page's hello, context and failures, the Back state told the app, a reader on its way, the
 * app's alert mute, and `window.dsStudio`. */
export const resetAppBridgeForTests = (): void => {
  state = STARTING;
  started = null;
  listeners.clear();
  navWatching?.();
  navWatching = null;
  navTold = null;
  navQueued = false;
  if (navRecheck) clearTimeout(navRecheck);
  navRecheck = null;
  leavingToApp = false;
  readerOpening = false;
  setAppNotifies(false);
  pendingLeft = null;
  pendingHidden = false;
  pendingOwner = null;
  pendingWaiters.clear();
  acked.clear();
  received.clear();
  pendingPlace = readPickPlace();
  dictating = false;
  resetStudioBackForTests();
  accountFlight = null;
  authRequiredAsked = false;
  authRequiredFlight = null;
  resetAppChromeForTests();
};
