// Bridge v2's run, reader, ask and mute messages on the bridge itself (docs/ios/README.md § 3.4): run.state as a note,
// notify.ask's answers, reader.open's success and fallbacks (and a second tap while one is out), and alerts.mute
// reaching the alert core. Each with a v2 app, a v1 app and outside the app, driven by a fake `dsBridge` port.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askAppToNotify, bridgeOffers, openReaderInApp, readerOpensInApp, resetAppBridgeForTests, startAppBridge, tellRunState } from './appBridge';
import { appNotifies } from './alerts/appQuiet';

type Message = Record<string, unknown> & { id: string; type: string; v: number };
type Answer = (message: Message) => unknown;
const COMIC = '0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';
const V2_ALL = ['app.context', 'run.state', 'reader.open', 'notify.ask'];

const reply = (status: string, extra: Record<string, unknown> = {}) => (m: Message) => Promise.resolve({ v: 1, id: m.id, status, ...extra });
const app = (version: number, actions: string[], answers: Record<string, Answer> = {}) => {
  const sent: Message[] = [];
  const postMessage = vi.fn((m: Message) => {
    sent.push(m);
    if (m.type === 'bridge.hello') return reply('success', { version, actions })(m);
    if (m.type === 'app.context') return reply('success', { surface: 'studio', buyOnWeb: false })(m);
    return (answers[m.type] ?? reply('success'))(m);
  });
  (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
  return { sent, of: (type: string) => sent.filter((m) => m.type === type) };
};
const dsStudio = () => (window as unknown as { dsStudio?: { receive(m: unknown): Promise<{ status: string }> } }).dsStudio;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const RUN = { comicId: COMIC, runId: 'card_1', kind: 'pages', state: 'started', done: 0, total: 8, needsYou: false } as const;

beforeEach(() => {
  resetAppBridgeForTests();
  window.history.replaceState(null, '', '/?view=studio&id=' + COMIC);
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
});

describe('run.state', () => {
  it('a v2 app that offers it hears the run, with no price or usage in it', async () => {
    const { of } = app(2, V2_ALL);
    await startAppBridge();
    expect(tellRunState(RUN)).toBe(true);
    await flush();
    const [sent] = of('run.state');
    expect(sent).toMatchObject({ v: 1, type: 'run.state', comicId: COMIC, runId: 'card_1', kind: 'pages', state: 'started', done: 0, total: 8, needsYou: false });
    expect(Object.keys(sent).sort()).toEqual(['comicId', 'done', 'id', 'kind', 'needsYou', 'runId', 'state', 'total', 'type', 'v']);
  });

  it('not a run (a comic that is not a uuid) or not offered: nothing goes out', async () => {
    const { sent } = app(2, ['app.context']);
    await startAppBridge();
    expect(tellRunState(RUN)).toBe(false);
    expect(tellRunState({ ...RUN, comicId: 'nope' })).toBe(false);
    await flush();
    expect(sent.map((m) => m.type)).toEqual(['bridge.hello', 'app.context']);
  });

  it('a v1 app never hears it, even when its hello lists the name', async () => {
    const { sent } = app(1, V2_ALL);
    await startAppBridge();
    expect(tellRunState(RUN)).toBe(false);
    await flush();
    expect(sent.map((m) => m.type)).toEqual(['bridge.hello', 'app.context']);
  });

  it('outside the app: nothing, at once', () => {
    expect(tellRunState(RUN)).toBe(false);
  });

  it('unavailable stops it for the rest of the page', async () => {
    const { of } = app(2, V2_ALL, { 'run.state': reply('unavailable') });
    await startAppBridge();
    tellRunState(RUN);
    await flush();
    expect(bridgeOffers('run.state')).toBe(false);
    expect(tellRunState({ ...RUN, state: 'progress', done: 1 })).toBe(false);
    expect(of('run.state')).toHaveLength(1);
  });
});

describe('notify.ask', () => {
  it('sends the one reason and passes the answer on; unavailable (already answered) stops it for the page', async () => {
    for (const status of ['success', 'cancelled', 'denied'] as const) {
      resetAppBridgeForTests();
      const { of } = app(2, V2_ALL, { 'notify.ask': reply(status) });
      await startAppBridge();
      expect(await askAppToNotify()).toBe(status);
      expect(of('notify.ask')[0]).toMatchObject({ type: 'notify.ask', reason: 'approved_run' });
      expect(bridgeOffers('notify.ask')).toBe(true);
    }
    resetAppBridgeForTests();
    app(2, V2_ALL, { 'notify.ask': reply('unavailable') });
    await startAppBridge();
    expect(await askAppToNotify()).toBe('unavailable');
    expect(bridgeOffers('notify.ask')).toBe(false);
    expect(await askAppToNotify()).toBe('skipped');
  });

  it('a v1 app or outside the app: skipped, nothing sent', async () => {
    expect(await askAppToNotify()).toBe('skipped');
    const { of } = app(1, V2_ALL);
    await startAppBridge();
    expect(await askAppToNotify()).toBe('skipped');
    expect(of('notify.ask')).toHaveLength(0);
  });
});

describe('reader.open', () => {
  it('success: the app reader is up, the web opens nothing', async () => {
    const { of } = app(2, V2_ALL);
    await startAppBridge();
    expect(readerOpensInApp()).toBe(true);
    expect(await openReaderInApp({ comicId: COMIC, mode: 'read', page: 0, lang: 'en' })).toBe('app');
    expect(of('reader.open')[0]).toMatchObject({ comicId: COMIC, mode: 'read', page: 0, lang: 'en' });
  });

  it('cancelled or denied: the web reader opens and the next tap asks again; unavailable: the web reader from now on', async () => {
    let answer = 'cancelled';
    const { of } = app(2, V2_ALL, { 'reader.open': (m) => reply(answer)(m) });
    await startAppBridge();
    expect(await openReaderInApp({ comicId: COMIC, mode: 'tableRead' })).toBe('web');
    answer = 'denied';
    expect(await openReaderInApp({ comicId: COMIC, mode: 'tableRead' })).toBe('web');
    expect(readerOpensInApp()).toBe(true);
    answer = 'unavailable';
    expect(await openReaderInApp({ comicId: COMIC, mode: 'read' })).toBe('web');
    expect(readerOpensInApp()).toBe(false);
    expect(await openReaderInApp({ comicId: COMIC, mode: 'read' })).toBe('web');
    expect(of('reader.open')).toHaveLength(3);
  });

  it('no answer in 10 s: the web reader, and a second tap while the first is out does nothing', async () => {
    vi.useFakeTimers();
    const { of } = app(2, V2_ALL, { 'reader.open': () => new Promise(() => undefined) });
    const started = startAppBridge();
    await vi.runAllTimersAsync();
    await started;
    const first = openReaderInApp({ comicId: COMIC, mode: 'read' });
    expect(readerOpensInApp()).toBe(true);
    expect(await openReaderInApp({ comicId: COMIC, mode: 'read' })).toBe('pending');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await first).toBe('web');
    expect(of('reader.open')).toHaveLength(1);
  });

  it('not the person’s own comic shape, a v1 app, outside the app: the web reader, nothing sent', async () => {
    expect(readerOpensInApp()).toBe(false);
    expect(await openReaderInApp({ comicId: COMIC, mode: 'read' })).toBe('web');
    const { of } = app(1, V2_ALL);
    await startAppBridge();
    expect(readerOpensInApp()).toBe(false);
    expect(await openReaderInApp({ comicId: COMIC, mode: 'read' })).toBe('web');
    resetAppBridgeForTests();
    app(2, V2_ALL);
    await startAppBridge();
    expect(await openReaderInApp({ comicId: 'not-a-comic', mode: 'read' })).toBe('web');
    expect(of('reader.open')).toHaveLength(0);
  });
});

describe('alerts.mute (app → web)', () => {
  it('a v2 app mutes and unmutes the studio’s alerts in the alert core', async () => {
    app(2, V2_ALL);
    await startAppBridge();
    expect(appNotifies()).toBe(false);
    expect(await dsStudio()!.receive({ v: 1, type: 'alerts.mute', muted: true })).toEqual({ status: 'success' });
    expect(appNotifies()).toBe(true);
    expect(await dsStudio()!.receive({ v: 1, type: 'alerts.mute', muted: 'yes' })).toEqual({ status: 'unavailable' });
    expect(appNotifies()).toBe(true);
    expect(await dsStudio()!.receive({ v: 1, type: 'alerts.mute', muted: false })).toEqual({ status: 'success' });
    expect(appNotifies()).toBe(false);
  });

  it('a v1 app cannot mute (receive answers unavailable); outside the app there is no receive at all', async () => {
    expect(dsStudio()).toBeUndefined();
    app(1, V2_ALL);
    await startAppBridge();
    expect(await dsStudio()!.receive({ v: 1, type: 'alerts.mute', muted: true })).toEqual({ status: 'unavailable' });
    expect(appNotifies()).toBe(false);
  });
});
