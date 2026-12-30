// ios2-media: dictation, the media hand-back and pending photos over Studio bridge v2 (docs/ios/README.md § 3.4,
// docs/features/ios-app-bridge.md § 8). A fake `dsBridge` port plays a v1 app, a v2 app and no app at all.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ackAppMedia,
  appDeliveryOf,
  appDictationWay,
  carryAppDelivery,
  claimPendingMedia,
  dictateFromApp,
  dismissPendingMedia,
  MAX_PICK_BYTES,
  onPendingMediaFree,
  pendingMediaCount,
  pendingMediaPlace,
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
  sessionStorage.clear();
  resetAppBridgeForTests();
  window.history.replaceState(null, '', '/?view=dashboard');
});
afterEach(() => {
  delete (window as unknown as { webkit?: unknown }).webkit;
  sessionStorage.clear();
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

  it('one take at a time: a second dictate while the first is out is busy, asks nothing and gives nothing up', async () => {
    let answer: (v: unknown) => void = () => undefined;
    const { sent } = app(
      2,
      ['app.context', 'dictate'],
      { dictate: (m) => new Promise((resolve) => (answer = () => resolve({ v: 1, id: m.id, status: 'success', text: 'first take' }))) },
      { dictation: 'native' }
    );
    await startAppBridge();
    const first = dictateFromApp();
    await flush();
    expect(await dictateFromApp()).toEqual({ status: 'busy' });
    expect(ofType(sent, 'dictate')).toHaveLength(1);
    expect(appDictationWay()).toBe('app');
    answer(undefined);
    expect(await first).toEqual({ status: 'text', text: 'first take' });
    // Once it has answered, the next tap asks again.
    void dictateFromApp();
    await flush();
    expect(ofType(sent, 'dictate')).toHaveLength(2);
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

  it('a photo the studio can never take (too big, not a JPEG, PNG or WebP) lets the app’s copy go at once', async () => {
    const big = { name: 'big.png', type: 'image/png', data: 'A'.repeat(Math.ceil((MAX_PICK_BYTES * 4) / 3) + 64), id: 'd-big' };
    const heic = { name: 'scan.heic', type: 'image/heic', data: PNG_1PX, id: 'd-heic' };
    const { sent } = app(2, ['media.pick', 'media.ack'], { 'media.pick': reply('success', { files: [photo('a.png', 'd-ok'), big, heic] }) });
    await startAppBridge();
    const picked = await pickImagesFromApp({ source: 'library', max: 5 });
    if (picked.status !== 'picked') throw new Error('expected photos');
    expect(picked.files).toHaveLength(1);
    expect(picked.refused).toEqual(['too_big', 'unreadable']);
    await flush();
    expect(ofType(sent, 'media.ack').map((m) => m.mediaId)).toEqual(['d-big', 'd-heic']);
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

  it('a second Add after a partial take brings the next held photos, never the ones already here', async () => {
    // The app keeps every photo until media.ack, and answers a pending pick with the ones it has not yet handed to this
    // page (README § 3.4).
    const held = Array.from({ length: 8 }, (_, i) => photo(`p${i + 1}.png`, `p-${i + 1}`));
    const handed = new Set<string>();
    const { sent } = app(
      2,
      ['media.pick', 'media.ack'],
      {
        'media.pick': (m) => {
          const next = held.filter((f) => !handed.has(f.id as string)).slice(0, Number(m.max));
          next.forEach((f) => handed.add(f.id as string));
          return reply('success', { files: next })(m);
        }
      },
      {},
      { pendingMedia: 8 }
    );
    await startAppBridge();
    const first = await takePendingMedia(6);
    if (first.status !== 'picked') throw new Error('expected photos');
    expect(first.files.map((f) => appDeliveryOf(f))).toEqual(['p-1', 'p-2', 'p-3', 'p-4', 'p-5', 'p-6']);
    expect(pendingMediaCount()).toBe(2);
    const second = await takePendingMedia(1);
    if (second.status !== 'picked') throw new Error('expected a photo');
    expect(second.files.map((f) => appDeliveryOf(f))).toEqual(['p-7']);
    expect(ofType(sent, 'media.pick').map((m) => m.max)).toEqual([6, 1]);
    expect(pendingMediaCount()).toBe(1);
  });

  it('an app that hands over a held photo this page already has: it is skipped, and with nothing new the offer ends', async () => {
    app(2, ['media.pick'], { 'media.pick': reply('success', { files: [photo('a.png', 'p-1')] }) }, {}, { pendingMedia: 3 });
    await startAppBridge();
    const first = await takePendingMedia(1);
    expect(first.status === 'picked' && first.files).toHaveLength(1);
    expect(pendingMediaCount()).toBe(2);
    expect((await takePendingMedia(1)).status).toBe('none');
    expect(pendingMediaCount()).toBe(0);
  });

  it('where the photos were going is kept in this tab for the next page (a v2 pick with photos only)', async () => {
    app(2, ['media.pick'], { 'media.pick': reply('success', { files: [photo('a.png', 'd-1')] }) });
    await startAppBridge();
    expect(pendingMediaPlace()).toBeNull();
    await pickImagesFromApp({ source: 'camera', max: 1, place: 'drawings' });
    // This page keeps what it found when it loaded; the next one reads the new place.
    expect(pendingMediaPlace()).toBeNull();
    resetAppBridgeForTests();
    expect(pendingMediaPlace()).toBe('drawings');
    sessionStorage.clear();
    resetAppBridgeForTests();
    app(1, ['media.pick'], { 'media.pick': reply('success', { files: [photo('a.png')] }) });
    await startAppBridge();
    await pickImagesFromApp({ source: 'library', max: 1, place: 'message' });
    resetAppBridgeForTests();
    expect(pendingMediaPlace()).toBeNull();
  });

  it('the place is kept while the app is still asking (this page may end behind the camera), and put back when nothing was taken', async () => {
    const waiting = () => app(2, ['media.pick'], { 'media.pick': () => new Promise(() => undefined) as never });
    waiting();
    await startAppBridge();
    void pickImagesFromApp({ source: 'camera', max: 5, place: 'book' });
    // The page ends here; the next one finds the photos' place.
    resetAppBridgeForTests();
    expect(pendingMediaPlace()).toBe('book');
    for (const quiet of [reply('cancelled'), reply('denied'), reply('success', { files: [] })]) {
      app(2, ['media.pick'], { 'media.pick': quiet });
      await startAppBridge();
      expect(await pickImagesFromApp({ source: 'library', max: 1, place: 'message' })).toEqual({ status: 'none' });
      resetAppBridgeForTests();
      expect(pendingMediaPlace()).toBe('book');
    }
    sessionStorage.clear();
    resetAppBridgeForTests();
    app(2, ['media.pick'], { 'media.pick': reply('cancelled') });
    await startAppBridge();
    await pickImagesFromApp({ source: 'library', max: 1, place: 'message' });
    resetAppBridgeForTests();
    expect(pendingMediaPlace()).toBeNull();
  });

  it('the size a control has a use for goes with the request, to a v2 app only and only when asked for', async () => {
    const v2 = app(2, ['media.pick'], { 'media.pick': reply('cancelled') });
    await startAppBridge();
    await pickImagesFromApp({ source: 'library', max: 1, longEdge: 3072 });
    await pickImagesFromApp({ source: 'library', max: 1 });
    expect(ofType(v2.sent, 'media.pick').map((m) => m.longEdge)).toEqual([3072, undefined]);
    expect(ofType(v2.sent, 'media.pick')[1]).not.toHaveProperty('longEdge');
    resetAppBridgeForTests();
    const v1 = app(1, ['media.pick'], { 'media.pick': reply('cancelled') });
    await startAppBridge();
    await pickImagesFromApp({ source: 'library', max: 1, longEdge: 3072 });
    expect(ofType(v1.sent, 'media.pick')[0]).not.toHaveProperty('longEdge');
  });

  it('a scan that outlasts the wait keeps its place: the app answers cancelled just before, then starts the page again', async () => {
    let answer: () => void = () => undefined;
    app(2, ['media.pick'], { 'media.pick': (m) => new Promise((resolve) => (answer = () => resolve(reply('cancelled')(m)))) as never });
    await startAppBridge();
    let clock = 1_000;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      const pick = pickImagesFromApp({ source: 'camera', max: 20, place: 'book' });
      clock += 595_000;
      answer();
      expect(await pick).toEqual({ status: 'none' });
    } finally {
      now.mockRestore();
    }
    resetAppBridgeForTests();
    expect(pendingMediaPlace()).toBe('book');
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
