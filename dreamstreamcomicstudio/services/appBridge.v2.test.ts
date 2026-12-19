// Studio bridge v2, the web half's skeleton (docs/ios/README.md § 3.4; services/appBridge.ts): version negotiation with
// a v1 app, a v2 app, a malformed hello and outside the app; the v2 context and hello fields read as typed, clamped
// values; the payload builders and the reply parser; the app → web entry point (`window.dsStudio.receive`), installed
// only inside the app; and nav.leave with each kind of app. Driven by a fake `dsBridge` port, as IOS-1's tests are.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BRIDGE_ACTIONS,
  BRIDGE_TIMEOUT_MS,
  BRIDGE_V1_ACTIONS,
  BRIDGE_V2_ACTIONS,
  MAX_DICTATION,
  OUTSIDE_APP,
  appBridgeState,
  authRequiredPayload,
  bridgeOffers,
  dictatePayload,
  leaveStudio,
  leaveStudioToApp,
  mediaAckPayload,
  navStatePayload,
  notifyAskPayload,
  parseAppContext,
  parseAppMessage,
  parseDictation,
  parseHello,
  provideStudioHost,
  readerOpenPayload,
  resetAppBridgeForTests,
  runStatePayload,
  startAppBridge,
  studioLeavesToApp
} from './appBridge';
import { resetDismissablesForTests } from '../components/ds/dismissStack';

type Message = Record<string, unknown> & { id: string; type: string; v: number };
type Answer = (message: Message) => unknown;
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

/** An app of `version` that serves `actions`, answering each type from `answers` (else success). */
const app = (version: unknown, actions: string[], answers: Record<string, Answer> = {}, context: Record<string, unknown> = {}, helloExtra: Record<string, unknown> = {}) =>
  installApp((m) => {
    if (m.type === 'bridge.hello') return reply('success', { version, actions, ...helloExtra })(m);
    if (m.type === 'app.context') return reply('success', { surface: 'studio', buyOnWeb: false, ...context })(m);
    return (answers[m.type] ?? reply('success'))(m);
  });

const dsStudio = () => (window as unknown as { dsStudio?: { version: number; back(): Promise<unknown>; receive(m: unknown): Promise<{ status: string }> } }).dsStudio;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  resetAppBridgeForTests();
  resetDismissablesForTests();
  window.history.replaceState(null, '', '/?view=studio&id=' + COMIC);
});

afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
  resetDismissablesForTests();
});

describe('version negotiation', () => {
  it('the page says hello with version 2 and every action it knows, in the v1 envelope', async () => {
    const { sent } = app(1, ['app.context']);
    await startAppBridge();
    const hello = sent.find((m) => m.type === 'bridge.hello')!;
    expect(hello).toMatchObject({ v: 1, version: 2 });
    expect(hello.actions).toEqual([...BRIDGE_V1_ACTIONS, ...BRIDGE_V2_ACTIONS]);
    expect(BRIDGE_ACTIONS).toHaveLength(16);
  });

  it('a v1 hello keeps exactly v1: v2 names it lists are ignored, v2 context fields and pendingMedia are not read', async () => {
    const { sent } = app(1, ['media.pick', 'app.context', 'nav.state', 'nav.leave', 'dictate'], {}, { textScale: 1.4, embedded: true, canBuyLink: true }, { pendingMedia: 3 });
    const state = await startAppBridge();
    expect(state.version).toBe(1);
    expect([...state.actions].sort()).toEqual(['app.context', 'media.pick']);
    expect(state.pendingMedia).toBeNull();
    expect(state.context).toMatchObject({ embedded: false, textScale: null, canBuyLink: null });
    expect(bridgeOffers('nav.state')).toBe(false);
    await flush();
    // Nothing v2 went out: no nav.state, nothing but hello and app.context.
    expect(sent.map((m) => m.type)).toEqual(['bridge.hello', 'app.context']);
  });

  it('a v2 hello keeps the v2 actions it lists, reads pendingMedia and the v2 context', async () => {
    app(2, ['app.context', 'nav.leave', 'run.state', 'teleport'], {}, { storefront: 'USA', canBuyLink: true, textScale: 1.35, embedded: true, dictation: 'native' }, { pendingMedia: 12 });
    const state = await startAppBridge();
    expect(state.version).toBe(2);
    expect([...state.actions].sort()).toEqual(['app.context', 'nav.leave', 'run.state']);
    expect(state.pendingMedia).toBe(12);
    expect(state.context).toEqual({ surface: 'studio', buyOnWeb: false, embedded: true, storefront: 'USA', canBuyLink: true, textScale: 1.35, dictation: 'native' });
    expect(bridgeOffers('run.state')).toBe(true);
    expect(bridgeOffers('dictate')).toBe(false);
  });

  it('a malformed hello is no hello: no actions, version 0, the web way everywhere', async () => {
    for (const bad of [3, '2', null, undefined, 1.5]) {
      resetAppBridgeForTests();
      app(bad, ['media.pick', 'nav.state']);
      const state = await startAppBridge();
      expect(state.version, String(bad)).toBe(0);
      expect(state.actions.size).toBe(0);
    }
    expect(parseHello({ version: 2 })).toBeNull();
    expect(parseHello({ version: 2, actions: 'nav.state' })).toBeNull();
  });

  it('outside the app: no hello, no global, the constant state', async () => {
    await expect(startAppBridge()).resolves.toBe(OUTSIDE_APP);
    expect(appBridgeState()).toBe(OUTSIDE_APP);
    expect(OUTSIDE_APP.version).toBe(0);
    expect('dsStudio' in window).toBe(false);
    await expect(leaveStudioToApp()).resolves.toBe('web');
    expect(studioLeavesToApp()).toBe(false);
  });

  it('declares a timeout for every action, v2 included', () => {
    for (const action of BRIDGE_ACTIONS) expect(BRIDGE_TIMEOUT_MS[action], action).toBeGreaterThan(0);
    expect(BRIDGE_TIMEOUT_MS['nav.state']).toBe(3_000);
    expect(BRIDGE_TIMEOUT_MS['auth.required']).toBe(600_000);
  });
});

describe('the parsed v2 fields', () => {
  it('pendingMedia is a whole count held at 100; anything else is absent', () => {
    const hello = (pendingMedia: unknown) => parseHello({ version: 2, actions: [], pendingMedia })?.pendingMedia;
    expect(hello(0)).toBe(0);
    expect(hello(12.7)).toBe(12);
    expect(hello(5000)).toBe(100);
    for (const bad of [-1, '3', NaN, Infinity, null, undefined]) expect(hello(bad), String(bad)).toBeNull();
  });

  it('the context reads each field as typed and clamped, or absent', () => {
    const ctx = (data: Record<string, unknown>) => parseAppContext(data, 2);
    expect(ctx({ textScale: 0.2 }).textScale).toBe(0.8);
    expect(ctx({ textScale: 9 }).textScale).toBe(3.2);
    expect(ctx({ textScale: 1.234 }).textScale).toBe(1.23);
    expect(ctx({ textScale: '1.2' }).textScale).toBeNull();
    expect(ctx({ textScale: NaN }).textScale).toBeNull();
    expect(ctx({ storefront: 'usa' }).storefront).toBeNull();
    expect(ctx({ storefront: 'GBR' }).storefront).toBe('GBR');
    expect(ctx({ storefront: null }).storefront).toBeNull();
    expect(ctx({ canBuyLink: 'yes' }).canBuyLink).toBeNull();
    expect(ctx({ canBuyLink: false }).canBuyLink).toBe(false);
    expect(ctx({ embedded: 'true' }).embedded).toBe(false);
    expect(ctx({ dictation: 'cloud' }).dictation).toBeNull();
    expect(ctx({ surface: 'Reader!' }).surface).toBe('studio');
    // v1 never reads a v2 field.
    expect(parseAppContext({ textScale: 2, embedded: true, storefront: 'USA', canBuyLink: true, dictation: 'keyboard' }, 1)).toEqual({
      surface: 'studio',
      buyOnWeb: false,
      embedded: false,
      storefront: null,
      canBuyLink: null,
      textScale: null,
      dictation: null
    });
  });
});

describe('the payload builders and reply parser', () => {
  it('nav.state carries two booleans', () => {
    expect(navStatePayload({ canGoBack: true, modalOpen: false })).toEqual({ canGoBack: true, modalOpen: false });
    expect(navStatePayload({ canGoBack: 1, modalOpen: 'x' } as unknown as { canGoBack: boolean; modalOpen: boolean })).toEqual({ canGoBack: false, modalOpen: false });
  });

  it('auth.required carries an allowlisted Studio path only', () => {
    expect(authRequiredPayload({ pathname: '/', search: `?view=studio&id=${COMIC}` })).toEqual({ path: `/?view=studio&id=${COMIC}` });
    expect(authRequiredPayload({ pathname: '/evil', search: '?next=https://x' })).toEqual({ path: '/' });
    expect(notifyAskPayload()).toEqual({ reason: 'approved_run' });
  });

  it('run.state is refused when malformed and its counts are whole, done never past total', () => {
    expect(runStatePayload({ comicId: COMIC, runId: 'r1', kind: 'pages', state: 'progress', done: 9.6, total: 8, needsYou: 'yes' })).toEqual({
      comicId: COMIC,
      runId: 'r1',
      kind: 'pages',
      state: 'progress',
      done: 8,
      total: 8,
      needsYou: false
    });
    expect(runStatePayload({ comicId: 'not-a-uuid', runId: 'r1', kind: 'pages', state: 'started' })).toBeNull();
    expect(runStatePayload({ comicId: COMIC, runId: 'r1', kind: 'video', state: 'started' })).toBeNull();
    expect(runStatePayload({ comicId: COMIC, runId: 'r 1', kind: 'cover', state: 'started' })).toBeNull();
    expect(runStatePayload({ comicId: COMIC, runId: 'r1', kind: 'cover', state: 'done' })).toBeNull();
  });

  it('reader.open, dictate and media.ack keep only what is well formed', () => {
    expect(readerOpenPayload({ comicId: COMIC, mode: 'tableRead', page: 3.2, lang: 'hi' })).toEqual({ comicId: COMIC, mode: 'tableRead', page: 3, lang: 'hi' });
    expect(readerOpenPayload({ comicId: COMIC, mode: 'read', page: -1, lang: 'not a lang' })).toEqual({ comicId: COMIC, mode: 'read' });
    expect(readerOpenPayload({ comicId: COMIC, mode: 'listen' })).toBeNull();
    expect(dictatePayload('pt-BR')).toEqual({ lang: 'pt-BR' });
    expect(dictatePayload('<script>')).toEqual({});
    expect(mediaAckPayload('d-1.2:3')).toEqual({ mediaId: 'd-1.2:3' });
    expect(mediaAckPayload('../x y')).toBeNull();
    expect(mediaAckPayload(7)).toBeNull();
  });

  it('dictate: the words heard, trimmed and bounded, or null', () => {
    expect(parseDictation({ text: '  a  dragon\nwho sings ' })).toBe('a dragon who sings');
    expect(parseDictation({ text: 'x'.repeat(MAX_DICTATION + 50) })).toHaveLength(MAX_DICTATION);
    expect(parseDictation({ text: '   ' })).toBeNull();
    expect(parseDictation({ text: 7 })).toBeNull();
    expect(parseDictation({})).toBeNull();
  });
});

describe('app → web: window.dsStudio.receive', () => {
  it('is installed only inside the app, on a Studio page, once', async () => {
    window.history.replaceState(null, '', '/c/AbCdEfGhIjKlMnOpQ');
    app(2, ['app.context']);
    await startAppBridge();
    expect('dsStudio' in window).toBe(false);
    resetAppBridgeForTests();
    window.history.replaceState(null, '', '/');
    app(2, ['app.context']);
    await startAppBridge();
    const api = dsStudio()!;
    expect(api.version).toBe(2);
    expect(typeof api.back).toBe('function');
    expect(Object.isFrozen(api)).toBe(true);
    expect(Object.keys(window)).not.toContain('dsStudio');
  });

  it('a v2 app sends a fresh context (text size changed) and alerts.mute; each re-renders the bridge', async () => {
    app(2, ['app.context'], {}, { textScale: 1 });
    await startAppBridge();
    await expect(dsStudio()!.receive({ v: 1, type: 'app.context', surface: 'studio', textScale: 1.6, embedded: true })).resolves.toEqual({ status: 'success' });
    expect(appBridgeState().context).toMatchObject({ textScale: 1.6, embedded: true });
    await expect(dsStudio()!.receive({ v: 1, type: 'alerts.mute', muted: true })).resolves.toEqual({ status: 'success' });
    expect(appBridgeState().alertsMuted).toBe(true);
    await expect(dsStudio()!.receive(JSON.stringify({ v: 1, type: 'alerts.mute', muted: false }))).resolves.toEqual({ status: 'success' });
    expect(appBridgeState().alertsMuted).toBe(false);
  });

  it('anything malformed or unknown is unavailable and changes nothing', async () => {
    app(2, ['app.context']);
    await startAppBridge();
    const before = appBridgeState();
    for (const bad of [null, 'nope', [1], { type: 'alerts.mute', muted: true }, { v: 2, type: 'alerts.mute', muted: true }, { v: 1, type: 'alerts.mute', muted: 'yes' }, { v: 1, type: 'teleport' }]) {
      await expect(dsStudio()!.receive(bad), JSON.stringify(bad)).resolves.toEqual({ status: 'unavailable' });
    }
    expect(appBridgeState()).toBe(before);
    expect(parseAppMessage({ v: 1, type: 'alerts.mute', muted: true })).toEqual({ type: 'alerts.mute', muted: true });
  });

  it('a v1 app gets no app → web channel (the global answers unavailable)', async () => {
    app(1, ['app.context']);
    await startAppBridge();
    await expect(dsStudio()!.receive({ v: 1, type: 'alerts.mute', muted: true })).resolves.toEqual({ status: 'unavailable' });
    expect(appBridgeState().alertsMuted).toBe(false);
  });
});

describe('nav.leave', () => {
  const host = (canGoBack: boolean) => provideStudioHost({ canGoBack: () => canGoBack, busy: () => false });

  it('v2, at the root: sends nav.leave once and the web stays where it is', async () => {
    const { sent } = app(2, ['nav.leave']);
    await startAppBridge();
    host(false);
    expect(studioLeavesToApp()).toBe(true);
    const first = leaveStudioToApp();
    // A second tap while the first is out does nothing.
    await expect(leaveStudioToApp()).resolves.toBe('pending');
    await expect(first).resolves.toBe('app');
    expect(sent.filter((m) => m.type === 'nav.leave')).toEqual([expect.objectContaining({ v: 1, type: 'nav.leave' })]);
  });

  it('v2 on an inner route: Back goes there as today (no nav.leave)', async () => {
    const { sent } = app(2, ['nav.leave']);
    await startAppBridge();
    host(true);
    expect(studioLeavesToApp()).toBe(false);
    await expect(leaveStudioToApp()).resolves.toBe('web');
    expect(sent.some((m) => m.type === 'nav.leave')).toBe(false);
  });

  it('v2 that cannot: Back leaves as today, and nav.leave is not asked again', async () => {
    const { sent } = app(2, ['nav.leave'], { 'nav.leave': reply('unavailable') });
    await startAppBridge();
    host(false);
    await expect(leaveStudioToApp()).resolves.toBe('web');
    expect(bridgeOffers('nav.leave')).toBe(false);
    await expect(leaveStudioToApp()).resolves.toBe('web');
    expect(sent.filter((m) => m.type === 'nav.leave')).toHaveLength(1);
  });

  it('a v1 app: Back behaves as today', async () => {
    const { sent } = app(1, ['nav.leave', 'app.context']);
    await startAppBridge();
    host(false);
    expect(studioLeavesToApp()).toBe(false);
    await expect(leaveStudioToApp()).resolves.toBe('web');
    expect(sent.some((m) => m.type === 'nav.leave')).toBe(false);
  });

  it('v2 answers cancelled (the person chose to stay): nothing happens, and the next tap asks again', async () => {
    const { sent } = app(2, ['nav.leave'], { 'nav.leave': reply('cancelled') });
    await startAppBridge();
    host(false);
    await expect(leaveStudioToApp()).resolves.toBe('stay');
    expect(bridgeOffers('nav.leave')).toBe(true);
    await expect(leaveStudioToApp()).resolves.toBe('stay');
    expect(sent.filter((m) => m.type === 'nav.leave')).toHaveLength(2);
  });

  it('v2 answers denied: Back leaves for My comics this time, and the next tap asks again', async () => {
    const { sent } = app(2, ['nav.leave'], { 'nav.leave': reply('denied') });
    await startAppBridge();
    host(false);
    await expect(leaveStudioToApp()).resolves.toBe('web');
    expect(bridgeOffers('nav.leave')).toBe(true);
    await expect(leaveStudioToApp()).resolves.toBe('web');
    expect(sent.filter((m) => m.type === 'nav.leave')).toHaveLength(2);
  });

  it('v2 that never answers: Back leaves for My comics after the deadline, and nav.leave is not asked again', async () => {
    vi.useFakeTimers();
    const { sent } = app(2, ['nav.leave'], { 'nav.leave': () => new Promise(() => undefined) });
    await startAppBridge();
    host(false);
    const outcome = leaveStudioToApp();
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(outcome).resolves.toBe('web');
    expect(bridgeOffers('nav.leave')).toBe(false);
    expect(sent.filter((m) => m.type === 'nav.leave')).toHaveLength(1);
  });
});

describe('leaveStudio (App’s leaveComicStudio: the header’s Back, the error Back, All comics)', () => {
  const host = (canGoBack: boolean) => provideStudioHost({ canGoBack: () => canGoBack, busy: () => false });

  it('outside the app and with a v1 app, the web leave runs at once, in the tap', async () => {
    const outside = vi.fn();
    leaveStudio(outside);
    expect(outside).toHaveBeenCalledTimes(1);
    const { sent } = app(1, ['nav.leave', 'app.context']);
    await startAppBridge();
    host(false);
    const v1 = vi.fn();
    leaveStudio(v1);
    expect(v1).toHaveBeenCalledTimes(1);
    expect(sent.some((m) => m.type === 'nav.leave')).toBe(false);
  });

  it('a v2 app on an inner route: the Back goes there at once (no nav.leave)', async () => {
    const { sent } = app(2, ['nav.leave']);
    await startAppBridge();
    host(true);
    const web = vi.fn();
    leaveStudio(web);
    expect(web).toHaveBeenCalledTimes(1);
    expect(sent.some((m) => m.type === 'nav.leave')).toBe(false);
  });

  it('a v2 app at the root: nav.leave goes out; the web stays on success and leaves for My comics when the app cannot', async () => {
    const answers: Record<string, ReturnType<typeof reply>> = { 'nav.leave': reply('success') };
    const { sent } = app(2, ['nav.leave'], { 'nav.leave': (m) => answers['nav.leave'](m) });
    await startAppBridge();
    host(false);
    const web = vi.fn();
    leaveStudio(web);
    // Not in the tap: the app answers first.
    expect(web).not.toHaveBeenCalled();
    // A second tap while it is out sends nothing more.
    leaveStudio(web);
    await flush();
    expect(sent.filter((m) => m.type === 'nav.leave')).toHaveLength(1);
    expect(web).not.toHaveBeenCalled();
    answers['nav.leave'] = reply('unavailable');
    leaveStudio(web);
    await flush();
    expect(web).toHaveBeenCalledTimes(1);
    expect(sent.filter((m) => m.type === 'nav.leave')).toHaveLength(2);
    // From now on the Back is the web's, at once.
    leaveStudio(web);
    expect(web).toHaveBeenCalledTimes(2);
  });
});
