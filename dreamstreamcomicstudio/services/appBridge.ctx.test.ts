// The embedded studio (ios2-ctx; docs/ios/README.md § 3.4; docs/features/ios-app-bridge.md § 6): what the v2
// `app.context` fields change, with a v1 app, a v2 app and outside the app. Buy links (one rule, governed never), the
// person's text size, no browser feel, the account living in the app (`nav.account`) and signing in natively
// (`auth.required`). Driven by a fake `dsBridge` port, as IOS-1's tests are.
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HANDOFF_STAMP_KEY,
  OUTSIDE_APP,
  appBridgeState,
  appOwnsAccount,
  appSignInPending,
  appSignsIn,
  bridgeOffers,
  buyLinksAllowed,
  openAppAccount,
  requireSignInFromApp,
  resetAppBridgeForTests,
  signInFormNow,
  signInFromApp,
  startAppBridge,
  useAppOwnsAccount,
  type AppBridgeState
} from './appBridge';
import { APP_CHROME_ATTR, STUDIO_TYPE_MAX, STUDIO_TYPE_MIN, TYPE_SCALE_PROP } from './appChrome';
import { APP_SIGNED_OUT_KEY } from './appHost';

type Message = Record<string, unknown> & { id: string; type: string; v: number };
type Answer = (message: Message) => unknown;
const COMICS = 'https://comics.dreamstreamstudio.ai';
const COMIC = '0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

const installApp = (answer: Answer) => {
  const sent: Message[] = [];
  const postMessage = vi.fn((message: Message) => {
    sent.push(message);
    return answer(message);
  });
  (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
  return { sent, postMessage };
};
const reply = (status: string, extra: Record<string, unknown> = {}) => (m: Message) => Promise.resolve({ v: 1, id: m.id, status, ...extra });
const app = (version: number, actions: string[], context: Record<string, unknown> = {}, answers: Record<string, Answer> = {}) =>
  installApp((m) => {
    if (m.type === 'bridge.hello') return reply('success', { version, actions })(m);
    if (m.type === 'app.context') return reply('success', { surface: 'studio', buyOnWeb: false, ...context })(m);
    return (answers[m.type] ?? reply('success'))(m);
  });
const receive = (message: unknown) =>
  (window as unknown as { dsStudio: { receive(m: unknown): Promise<{ status: string }> } }).dsStudio.receive(message);
const root = () => document.documentElement;
const scale = () => root().style.getPropertyValue(TYPE_SCALE_PROP);

beforeEach(() => {
  resetAppBridgeForTests();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, '', `/?view=studio&id=${COMIC}`);
});

afterEach(() => {
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
});

describe('buy and top-up links: one rule', () => {
  const inApp = (version: 0 | 1 | 2, context: Partial<AppBridgeState['context']> | null): AppBridgeState => ({
    ...OUTSIDE_APP,
    inApp: true,
    ready: true,
    version,
    context: context ? { surface: 'studio', buyOnWeb: false, embedded: false, storefront: null, canBuyLink: null, textScale: null, dictation: null, ...context } : null
  });

  it('outside the app: as today, whoever is looking (each surface keeps its own rules)', () => {
    expect(buyLinksAllowed(OUTSIDE_APP, { governed: false })).toBe(true);
    expect(buyLinksAllowed(OUTSIDE_APP, { governed: true })).toBe(true);
  });

  it('a v1 app: buyOnWeb as IOS-1; a v2 app: canBuyLink alone (buyOnWeb is not read)', () => {
    expect(buyLinksAllowed(inApp(1, { buyOnWeb: true }), { governed: false })).toBe(true);
    expect(buyLinksAllowed(inApp(1, { buyOnWeb: false }), { governed: false })).toBe(false);
    expect(buyLinksAllowed(inApp(2, { canBuyLink: true }), { governed: false })).toBe(true);
    expect(buyLinksAllowed(inApp(2, { canBuyLink: false, buyOnWeb: true }), { governed: false })).toBe(false);
    expect(buyLinksAllowed(inApp(2, { canBuyLink: null, buyOnWeb: true }), { governed: false })).toBe(false);
    // Before app.context (or without it): none.
    expect(buyLinksAllowed(inApp(2, null), { governed: false })).toBe(false);
    expect(buyLinksAllowed(inApp(0, null), { governed: false })).toBe(false);
  });

  it('a governed person never gets one inside the app, whatever the app says', () => {
    expect(buyLinksAllowed(inApp(2, { canBuyLink: true, buyOnWeb: true }), { governed: true })).toBe(false);
    expect(buyLinksAllowed(inApp(1, { buyOnWeb: true }), { governed: true })).toBe(false);
  });

  it('read end to end from a real v2 context', async () => {
    app(2, ['app.context'], { canBuyLink: true, storefront: 'USA', buyOnWeb: false });
    const state = await startAppBridge();
    expect(buyLinksAllowed(state, { governed: false })).toBe(true);
    expect(buyLinksAllowed(state, { governed: true })).toBe(false);
  });
});

describe('the person’s text size (textScale)', () => {
  it('a v2 app’s textScale becomes --ds-type-scale on the root, held to the studio’s range', async () => {
    app(2, ['app.context'], { textScale: 1.35 });
    await startAppBridge();
    expect(scale()).toBe('1.35');
    for (const [given, applied] of [
      [3.2, String(STUDIO_TYPE_MAX)],
      [0.8, String(STUDIO_TYPE_MIN)],
      [1.2, '1.2']
    ] as const) {
      await expect(receive({ v: 1, type: 'app.context', textScale: given })).resolves.toEqual({ status: 'success' });
      expect(scale(), String(given)).toBe(applied);
    }
  });

  it('a fresh context at the default size (or without one) clears it, so every size is its own again', async () => {
    app(2, ['app.context'], { textScale: 1.5 });
    await startAppBridge();
    expect(scale()).toBe('1.5');
    await receive({ v: 1, type: 'app.context', textScale: 1 });
    expect(scale()).toBe('');
    await receive({ v: 1, type: 'app.context', textScale: 1.3 });
    await receive({ v: 1, type: 'app.context' });
    expect(scale()).toBe('');
  });

  it('a v1 app and the browser change nothing', async () => {
    app(1, ['app.context'], { textScale: 1.6 });
    await startAppBridge();
    expect(scale()).toBe('');
    await expect(receive({ v: 1, type: 'app.context', textScale: 1.6 })).resolves.toEqual({ status: 'unavailable' });
    expect(scale()).toBe('');
    resetAppBridgeForTests();
    delete (window as unknown as { webkit?: unknown }).webkit;
    await expect(startAppBridge()).resolves.toBe(OUTSIDE_APP);
    expect(scale()).toBe('');
  });
});

describe('no browser feel', () => {
  it('inside the app (any version) the root carries the attribute and its one stylesheet', async () => {
    for (const version of [1, 2]) {
      resetAppBridgeForTests();
      app(version, []);
      await startAppBridge();
      expect(root().hasAttribute(APP_CHROME_ATTR), `v${version}`).toBe(true);
      expect(Array.from(document.head.children).filter((el) => el.id === 'ds-app-chrome')).toHaveLength(1);
    }
    // Asked again: still one.
    await startAppBridge();
    expect(Array.from(document.head.children).filter((el) => el.id === 'ds-app-chrome')).toHaveLength(1);
  });

  it('never in a browser, and never on a public comic or a shared link inside the app (nor the app’s text size)', async () => {
    await startAppBridge();
    expect(root().hasAttribute(APP_CHROME_ATTR)).toBe(false);
    const { sent } = app(2, ['app.context'], { textScale: 1.4 });
    for (const path of ['/c/AbCdEfGhIjKlMnOpQ', '/share/abc']) {
      window.history.replaceState(null, '', path);
      await startAppBridge();
      expect(root().hasAttribute(APP_CHROME_ATTR), path).toBe(false);
      expect(scale(), path).toBe('');
    }
    // Those pages never even say hello, so no context (and no size) ever reaches them.
    expect(sent).toHaveLength(0);
    expect(Array.from(document.head.children).some((el) => el.id === 'ds-app-chrome')).toBe(false);
  });
});

describe('the account lives in the app (embedded + nav.account)', () => {
  it('a v2 app that is embedded and offers nav.account owns it; nothing else does', async () => {
    expect(appOwnsAccount(OUTSIDE_APP)).toBe(false);
    app(2, ['app.context', 'nav.account'], { embedded: true });
    expect(appOwnsAccount(await startAppBridge())).toBe(true);
    for (const [version, actions, context] of [
      [1, ['app.context', 'nav.account'], { embedded: true }],
      [2, ['app.context'], { embedded: true }],
      [2, ['app.context', 'nav.account'], { embedded: false }],
      [2, ['app.context', 'nav.account'], {}]
    ] as const) {
      resetAppBridgeForTests();
      app(version, [...actions], context);
      expect(appOwnsAccount(await startAppBridge()), JSON.stringify({ version, actions, context })).toBe(false);
    }
  });

  it('nav.account {} opens the Account sheet; a second tap while it is out shares the answer', async () => {
    let answer!: (value: unknown) => void;
    const { sent } = app(2, ['app.context', 'nav.account'], { embedded: true }, { 'nav.account': (m) => new Promise((resolve) => (answer = () => resolve({ v: 1, id: m.id, status: 'success' }))) });
    await startAppBridge();
    const first = openAppAccount();
    const second = openAppAccount();
    answer(undefined);
    await expect(first).resolves.toBe('app');
    await expect(second).resolves.toBe('app');
    const asks = sent.filter((m) => m.type === 'nav.account');
    expect(asks).toHaveLength(1);
    expect(asks[0]).toEqual({ v: 1, id: asks[0].id, type: 'nav.account' });
    expect(appOwnsAccount(appBridgeState())).toBe(true);
  });

  it('anything but success: the studio’s own page, and its account controls come back for the rest of the page', async () => {
    for (const status of ['cancelled', 'denied', 'unavailable']) {
      resetAppBridgeForTests();
      app(2, ['app.context', 'nav.account'], { embedded: true }, { 'nav.account': reply(status) });
      await startAppBridge();
      const { result } = renderHook(() => useAppOwnsAccount());
      expect(result.current).toBe(true);
      await act(async () => {
        await expect(openAppAccount()).resolves.toBe('web');
      });
      expect(result.current, status).toBe(false);
      expect(bridgeOffers('nav.account')).toBe(false);
    }
  });

  it('with a v1 app or outside the app it is the web at once, with nothing sent', async () => {
    await expect(openAppAccount()).resolves.toBe('web');
    const { sent } = app(1, ['app.context', 'nav.account'], { embedded: true });
    await startAppBridge();
    await expect(openAppAccount()).resolves.toBe('web');
    expect(sent.filter((m) => m.type === 'nav.account')).toHaveLength(0);
  });
});

describe('signing in natively instead of the studio’s form (embedded + auth.required)', () => {
  const location = { origin: COMICS, pathname: '/', search: `?view=studio&id=${COMIC}` };
  const handoffUrl = (sn: string) => `${COMICS}/auth/callback?token_hash=h&type=magiclink&next=%2F&sn=${sn}`;
  const signedIn: Answer = (m) => Promise.resolve({ v: 1, id: m.id, status: 'success', url: handoffUrl(String(m.sn)) });

  it('asks the app once with the page the person was going to, then follows a fresh hand-off', async () => {
    const navigate = vi.fn();
    const { sent } = app(2, ['app.context', 'auth.required', 'auth.handoff'], { embedded: true }, { 'auth.handoff': signedIn });
    await startAppBridge();
    expect(appSignsIn()).toBe(true);
    const asked = requireSignInFromApp({ location, navigate });
    expect(appSignInPending()).toBe(true);
    await expect(asked).resolves.toBe('navigating');
    expect(appSignInPending()).toBe(false);
    const ask = sent.find((m) => m.type === 'auth.required')!;
    expect(ask).toEqual({ v: 1, id: ask.id, type: 'auth.required', path: `/?view=studio&id=${COMIC}` });
    const handoff = sent.find((m) => m.type === 'auth.handoff')!;
    expect(handoff).toMatchObject({ path: `/?view=studio&id=${COMIC}`, sn: expect.any(String) });
    expect(navigate).toHaveBeenCalledWith(handoffUrl(String(handoff.sn)));
    // Once per page.
    expect(appSignsIn()).toBe(false);
  });

  it('the fresh hand-off is the person’s own: the ten-minute pause does not stop it', async () => {
    window.sessionStorage.setItem(HANDOFF_STAMP_KEY, String(Date.now()));
    // The pause keeps the automatic hand-off from asking.
    app(2, ['app.context', 'auth.required', 'auth.handoff'], { embedded: true }, { 'auth.handoff': signedIn });
    await expect(signInFromApp({ location, navigate: vi.fn() })).resolves.toBe('skipped');
    const navigate = vi.fn();
    await expect(requireSignInFromApp({ location, navigate })).resolves.toBe('navigating');
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('signed out here on purpose (the hold): the form, and the app is never asked to sign the person back in', async () => {
    window.localStorage.setItem(APP_SIGNED_OUT_KEY, '1');
    const navigate = vi.fn();
    const { sent } = app(2, ['app.context', 'auth.required', 'auth.handoff'], { embedded: true }, { 'auth.handoff': signedIn });
    await expect(requireSignInFromApp({ location, navigate })).resolves.toBe('form');
    expect(appSignsIn()).toBe(false);
    expect(sent.filter((m) => m.type === 'auth.required' || m.type === 'auth.handoff')).toHaveLength(0);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('anything but success shows the form, once: the page never asks again', async () => {
    for (const status of ['cancelled', 'denied', 'unavailable']) {
      resetAppBridgeForTests();
      const navigate = vi.fn();
      const { sent } = app(2, ['app.context', 'auth.required', 'auth.handoff'], { embedded: true }, { 'auth.required': reply(status), 'auth.handoff': signedIn });
      await expect(requireSignInFromApp({ location, navigate }), status).resolves.toBe('form');
      await expect(requireSignInFromApp({ location, navigate }), status).resolves.toBe('form');
      expect(sent.filter((m) => m.type === 'auth.required')).toHaveLength(1);
      expect(sent.filter((m) => m.type === 'auth.handoff')).toHaveLength(0);
      expect(navigate).not.toHaveBeenCalled();
      expect(appSignsIn()).toBe(false);
    }
  });

  it('a hand-off that then fails is the form too (its own checks unchanged)', async () => {
    const navigate = vi.fn();
    app(2, ['app.context', 'auth.required', 'auth.handoff'], { embedded: true }, {
      'auth.handoff': (m) => Promise.resolve({ v: 1, id: m.id, status: 'success', url: 'https://evil.example/' })
    });
    await expect(requireSignInFromApp({ location, navigate })).resolves.toBe('form');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('whether the sign-in page shows at once (signInFormNow): not before hello or while the app is asked', async () => {
    // A v2 app that hosts the studio: not before hello has answered, not while auth.required is out, then (asked) yes.
    let answer: (status: string) => void = () => undefined;
    app(2, ['app.context', 'auth.required', 'auth.handoff'], { embedded: true }, {
      'auth.required': (m) => new Promise((resolve) => (answer = (status) => resolve({ v: 1, id: m.id, status })))
    });
    expect(signInFormNow()).toBe(false);
    await startAppBridge();
    expect(signInFormNow()).toBe(false);
    const asked = requireSignInFromApp({ location });
    await vi.waitFor(() => expect(appSignInPending()).toBe(true));
    expect(signInFormNow()).toBe(false);
    answer('cancelled');
    await expect(asked).resolves.toBe('form');
    expect(signInFormNow()).toBe(true);
    // A v1 app that has answered, and a web view signed out on purpose: at once.
    resetAppBridgeForTests();
    app(1, ['app.context', 'auth.handoff']);
    await startAppBridge();
    expect(signInFormNow()).toBe(true);
    resetAppBridgeForTests();
    window.localStorage.setItem(APP_SIGNED_OUT_KEY, '1');
    app(2, ['app.context', 'auth.required'], { embedded: true });
    expect(signInFormNow()).toBe(true);
  });

  it('a v1 app, a v2 app that is not embedded or does not offer it, and the browser: the form at once, nothing sent', async () => {
    await expect(requireSignInFromApp({ location })).resolves.toBe('form');
    for (const [version, actions, context] of [
      [1, ['app.context', 'auth.required', 'auth.handoff'], { embedded: true }],
      [2, ['app.context', 'auth.handoff'], { embedded: true }],
      [2, ['app.context', 'auth.required', 'auth.handoff'], { embedded: false }]
    ] as const) {
      resetAppBridgeForTests();
      const { sent } = app(version, [...actions], context);
      await expect(requireSignInFromApp({ location }), JSON.stringify({ version, actions, context })).resolves.toBe('form');
      expect(sent.filter((m) => m.type === 'auth.required' || m.type === 'auth.handoff')).toHaveLength(0);
    }
  });
});
