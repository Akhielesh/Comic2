// ios2-media: dictation, the media hand-back and pending photos over Studio bridge v2 (docs/ios/README.md § 3.4,
// docs/features/ios-app-bridge.md § 7). A fake `dsBridge` port plays a v1 app, a v2 app and no app at all.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ackAppMedia,
  appDeliveryOf,
  appDictationWay,
  carryAppDelivery,
  claimPendingMedia,
  dictateFromApp,
  dismissPendingMedia,
  onPendingMediaFree,
  pendingMediaCount,
  pickImagesFromApp,
  releasePendingMedia,
  resetAppBridgeForTests,
  startAppBridge,
  takePendingMedia
} from './appBridge';

type Message = Record<string, unknown> & { id: string; type: string; v: number };
type Answer = (message: Message) => unknown;
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const photo = (name: string, id?: string) => ({ name, type: 'image/png', data: PNG_1PX, ...(id ? { id } : {}) });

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
const app = (version: number, actions: string[], answers: Record<string, Answer> = {}, context: Record<string, unknown> = {}, hello: Record<string, unknown> = {}) =>
  installApp((m) => {
    if (m.type === 'bridge.hello') return reply('success', { version, actions, ...hello })(m);
    if (m.type === 'app.context') return reply('success', { surface: 'studio', buyOnWeb: false, ...context })(m);
    return (answers[m.type] ?? reply('success'))(m);
  });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const ofType = (sent: Message[], type: string) => sent.filter((m) => m.type === type);

beforeEach(() => {
  resetAppBridgeForTests();
  window.history.replaceState(null, '', '/?view=dashboard');
});
afterEach(() => {
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
});

describe('dictation: where it comes from', () => {
  it('outside the app it is the page’s own, with nothing asked', () => {
    expect(appDictationWay()).toBe('page');
  });

  it('inside the app it is unknown until hello has answered', () => {
    app(2, ['app.context', 'dictate'], {}, { dictation: 'native' });
    expect(appDictationWay()).toBeNull();
  });

  it('a v1 app keeps the page’s own, even if it names dictate', async () => {
    app(1, ['app.context', 'mic.request', 'dictate'], {}, { dictation: 'native' });
    await startAppBridge();
    expect(appDictationWay()).toBe('page');
  });

  it('a v2 app that says native and offers dictate takes it; keyboard (or nothing said) keeps the page’s own', async () => {
    app(2, ['app.context', 'dictate'], {}, { dictation: 'native' });
    await startAppBridge();
    expect(appDictationWay()).toBe('app');
    resetAppBridgeForTests();
    app(2, ['app.context', 'dictate'], {}, { dictation: 'keyboard' });
    await startAppBridge();
    expect(appDictationWay()).toBe('page');
    resetAppBridgeForTests();
    app(2, ['app.context', 'dictate']);
    await startAppBridge();
    expect(appDictationWay()).toBe('page');
  });

  it('native without dictate on offer is the keyboard: no page engine inside such an app', async () => {
    app(2, ['app.context'], {}, { dictation: 'native' });
    await startAppBridge();
    expect(appDictationWay()).toBe('keyboard');
  });
});

describe('dictate', () => {
  it('sends dictate without a language and hands back the trimmed words', async () => {
    const { sent } = app(2, ['app.context', 'dictate'], { dictate: reply('success', { text: '  make  it\nrain ' }) }, { dictation: 'native' });
    await startAppBridge();
    expect(await dictateFromApp()).toEqual({ status: 'text', text: 'make it rain' });
    const [ask] = ofType(sent, 'dictate');
    expect(ask).toMatchObject({ v: 1, type: 'dictate' });
    expect(ask).not.toHaveProperty('lang');
  });

  it('an empty success heard nothing; cancelled and denied keep the action; unavailable gives it up for the visit', async () => {
    let status = 'success';
    app(2, ['app.context', 'dictate'], { dictate: (m) => reply(status, status === 'success' ? { text: '   ' } : {})(m) }, { dictation: 'native' });
    await startAppBridge();
    expect(await dictateFromApp()).toEqual({ status: 'empty' });
    status = 'cancelled';
    expect(await dictateFromApp()).toEqual({ status: 'cancelled' });
    status = 'denied';
    expect(await dictateFromApp()).toEqual({ status: 'denied' });
    expect(appDictationWay()).toBe('app');
    status = 'unavailable';
    expect(await dictateFromApp()).toEqual({ status: 'unavailable' });
    expect(appDictationWay()).toBe('keyboard');
  });

  it('never asks a v1 app or no app', async () => {
    expect(await dictateFromApp()).toEqual({ status: 'unavailable' });
    const { sent } = app(1, ['app.context', 'dictate']);
    await startAppBridge();
    expect(await dictateFromApp()).toEqual({ status: 'unavailable' });
    expect(ofType(sent, 'dictate')).toHaveLength(0);
  });
});

describe('media.ack', () => {
  it('a v2 photo keeps its delivery id, and only a store acknowledges it, once, as mediaId', async () => {
    const { sent } = app(2, ['media.pick', 'media.ack'], { 'media.pick': reply('success', { files: [photo('a.png', 'd-1'), photo('b.png', 'd-2')] }) });
    await startAppBridge();
    const picked = await pickImagesFromApp({ source: 'library', max: 5 });
    if (picked.status !== 'picked') throw new Error('expected photos');
    expect(picked.files.map((f) => appDeliveryOf(f))).toEqual(['d-1', 'd-2']);
    // Nothing is acknowledged until a store succeeds (the caller asks only then).
    expect(ofType(sent, 'media.ack')).toHaveLength(0);
    expect(ackAppMedia(picked.files[0])).toBe(true);
    expect(ackAppMedia(picked.files[0])).toBe(false);
    await flush();
    const acks = ofType(sent, 'media.ack');
    expect(acks).toHaveLength(1);
    expect(acks[0]).toMatchObject({ v: 1, type: 'media.ack', mediaId: 'd-1' });
    expect(acks[0].id).not.toBe('d-1'); // the envelope's id is the request's own
  });

  it('a prepared copy (the drawing tray) acknowledges the delivery it came from', async () => {
    const { sent } = app(2, ['media.pick', 'media.ack'], { 'media.pick': reply('success', { files: [photo('a.png', 'd-9')] }) });
    await startAppBridge();
    const picked = await pickImagesFromApp({ source: 'camera', max: 1 });
    if (picked.status !== 'picked') throw new Error('expected a photo');
    const prepared = { blob: new Blob(['x']) };
    carryAppDelivery(picked.files[0], prepared);
    expect(ackAppMedia(prepared)).toBe(true);
    await flush();
    expect(ofType(sent, 'media.ack')).toEqual([expect.objectContaining({ mediaId: 'd-9' })]);
  });

  it('a v1 app’s ids are never read, and nothing is acknowledged to it', async () => {
    const { sent } = app(1, ['media.pick', 'media.ack'], { 'media.pick': reply('success', { files: [photo('a.png', 'd-1')] }) });
    await startAppBridge();
    const picked = await pickImagesFromApp({ source: 'library', max: 1 });
    if (picked.status !== 'picked') throw new Error('expected a photo');
    expect(appDeliveryOf(picked.files[0])).toBeUndefined();
    expect(ackAppMedia(picked.files[0])).toBe(false);
    expect(ofType(sent, 'media.ack')).toHaveLength(0);
  });

  it('a photo that did not come from the app, or an app that does not offer media.ack, sends nothing', async () => {
    const { sent } = app(2, ['media.pick'], { 'media.pick': reply('success', { files: [photo('a.png', 'd-1')] }) });
    await startAppBridge();
    expect(ackAppMedia(new File(['x'], 'mine.png'))).toBe(false);
    const picked = await pickImagesFromApp({ source: 'library', max: 1 });
    if (picked.status !== 'picked') throw new Error('expected a photo');
    expect(ackAppMedia(picked.files[0])).toBe(false);
    expect(ofType(sent, 'media.ack')).toHaveLength(0);
  });
});

describe('pendingMedia', () => {
  it('a v2 hello’s count is offered; Add asks for them with source pending and takes off what came', async () => {
    const { sent } = app(2, ['media.pick', 'media.ack'], { 'media.pick': reply('success', { files: [photo('a.png', 'p-1'), photo('b.png', 'p-2')] }) }, {}, { pendingMedia: 12 });
    await startAppBridge();
    expect(pendingMediaCount()).toBe(12);
    const outcome = await takePendingMedia(2);
    expect(outcome.status).toBe('picked');
    expect(ofType(sent, 'media.pick')[0]).toMatchObject({ source: 'pending', max: 2, accept: ['image/jpeg', 'image/png', 'image/webp'] });
    expect(pendingMediaCount()).toBe(10);
  });

  it('Not now hides it for the visit; nothing held, or an app that cannot, ends it', async () => {
    let status = 'cancelled';
    app(2, ['media.pick'], { 'media.pick': (m) => reply(status)(m) }, {}, { pendingMedia: 1 });
    await startAppBridge();
    expect(pendingMediaCount()).toBe(1);
    dismissPendingMedia();
    expect(pendingMediaCount()).toBe(0);
    resetAppBridgeForTests();
    app(2, ['media.pick'], { 'media.pick': (m) => reply(status)(m) }, {}, { pendingMedia: 3 });
    await startAppBridge();
    expect((await takePendingMedia(5)).status).toBe('none');
    expect(pendingMediaCount()).toBe(0);
    resetAppBridgeForTests();
    status = 'unavailable';
    app(2, ['media.pick'], { 'media.pick': (m) => reply(status)(m) }, {}, { pendingMedia: 3 });
    await startAppBridge();
    expect((await takePendingMedia(5)).status).toBe('fallback');
    expect(pendingMediaCount()).toBe(0);
  });

  it('a v1 app or no app never offers any (a v1 hello’s pendingMedia is not read)', async () => {
    expect(pendingMediaCount()).toBe(0);
    app(1, ['media.pick'], {}, {}, { pendingMedia: 4 });
    await startAppBridge();
    expect(pendingMediaCount()).toBe(0);
    expect((await takePendingMedia(5)).status).toBe('none');
  });

  it('one surface at a time shows it, and the next takes it when that one goes', () => {
    const a = {};
    const b = {};
    expect(claimPendingMedia(a)).toBe(true);
    expect(claimPendingMedia(b)).toBe(false);
    const woke = vi.fn(() => claimPendingMedia(b));
    const off = onPendingMediaFree(woke);
    releasePendingMedia(a);
    expect(woke).toHaveReturnedWith(true);
    off();
  });
});
