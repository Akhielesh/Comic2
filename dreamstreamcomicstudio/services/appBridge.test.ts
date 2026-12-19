// Studio bridge v1, the Studio's side (docs/ios/README.md § 3.1-3.2; services/appBridge.ts, services/appHost.ts):
// inert outside the app, one answer per request, the hand-off through pendingSignIn's own nonce, never a loop, buy links
// only where the app allows them, and each action falling back to the web when the app cannot.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { APP_SIGNED_OUT_KEY, forgetAppSignOut, inAppWebView, noteAppSignOut } from './appHost';
import {
  BRIDGE_TIMEOUT_MS,
  HANDOFF_PAUSE_MS,
  HANDOFF_STAMP_KEY,
  MAX_PICK_BYTES,
  OUTSIDE_APP,
  acceptHandoffUrl,
  bridgeOffers,
  bridgeRequest,
  buyLinksAllowed,
  fileFromPick,
  pickImagesFromApp,
  pickRefusedLine,
  playHapticFromApp,
  readReply,
  requestMicFromApp,
  resetAppBridgeForTests,
  shareFromApp,
  signInFromApp,
  startAppBridge,
  useAppBridge
} from './appBridge';
import { PENDING_SIGN_IN_KEY, consumeSignInIntent } from './pendingSignIn';

const COMICS = 'https://comics.dreamstreamstudio.ai';
const PROJECT = '0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';
type Message = Record<string, unknown> & { id: string; type: string; v: number };
type Answer = (message: Message) => unknown;

/** The app's WKScriptMessageHandlerWithReply: postMessage answers with a Promise of the reply. */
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
const hello = (actions: string[]) => reply('success', { version: 1, actions });

/** An app that serves `actions`, answering each type from `answers` (else success). */
const app = (actions: string[], answers: Record<string, Answer> = {}, context: Record<string, unknown> = { surface: 'studio', buyOnWeb: false }) =>
  installApp((m) => {
    if (m.type === 'bridge.hello') return hello(actions)(m);
    if (m.type === 'app.context') return reply('success', context)(m);
    return (answers[m.type] ?? reply('success'))(m);
  });

beforeEach(() => {
  resetAppBridgeForTests();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
});

describe('outside the app', () => {
  it('is inert: no request, no timer, no global, the hook a constant', async () => {
    vi.useFakeTimers();
    const before = Object.keys(window).length;
    expect(inAppWebView()).toBe(false);
    await expect(bridgeRequest('bridge.hello')).resolves.toEqual({ status: 'unavailable', data: {} });
    await expect(startAppBridge()).resolves.toBe(OUTSIDE_APP);
    expect(vi.getTimerCount()).toBe(0);
    expect(bridgeOffers('media.pick')).toBe(false);
    expect(playHapticFromApp()).toBe(false);
    await expect(requestMicFromApp()).resolves.toBe('unknown');
    await expect(signInFromApp({ location: { origin: COMICS, pathname: '/', search: '' } })).resolves.toBe('skipped');
    const { result } = renderHook(() => useAppBridge());
    expect(result.current).toBe(OUTSIDE_APP);
    expect(buyLinksAllowed(result.current, { governed: false })).toBe(true);
    expect(Object.keys(window).length).toBe(before);
    expect(window.sessionStorage.length).toBe(0);
  });
});

describe('a request', () => {
  it('carries the version, an id and its type, and resolves with the reply', async () => {
    const { sent } = installApp(reply('success', { url: 'x' }));
    const result = await bridgeRequest('share.open', { title: 'T', url: 'u', id: 'spoof', v: 9 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ v: 1, type: 'share.open', title: 'T', url: 'u' });
    expect(sent[0].id).toMatch(/^r/);
    expect(sent[0].id).not.toBe('spoof');
    expect(result).toEqual({ status: 'success', data: { url: 'x' } });
  });

  it('is unavailable for a reply that is not a promise, a rejection, a bad shape or another id', async () => {
    installApp(() => undefined);
    await expect(bridgeRequest('haptics.play')).resolves.toMatchObject({ status: 'unavailable' });
    installApp(() => Promise.reject(new Error('no')));
    await expect(bridgeRequest('haptics.play')).resolves.toMatchObject({ status: 'unavailable' });
    installApp(() => {
      throw new Error('gone');
    });
    await expect(bridgeRequest('haptics.play')).resolves.toMatchObject({ status: 'unavailable' });
    const bad: Array<(m: Message) => unknown> = [
      (m) => ({ v: 1, id: m.id, status: 'maybe' }),
      (m) => ({ v: 2, id: m.id, status: 'success' }),
      () => ({ v: 1, id: 'other', status: 'success' }),
      // The wire format needs both: a reply without its version or without this request's id is not a reply.
      () => ({ status: 'success' }),
      () => ({ v: 1, status: 'success' }),
      (m) => ({ id: m.id, status: 'success' }),
      () => 'not json',
      () => null,
      () => [1]
    ];
    for (const shape of bad) {
      installApp((m) => Promise.resolve(shape(m)));
      await expect(bridgeRequest('haptics.play'), String(shape)).resolves.toMatchObject({ status: 'unavailable' });
    }
    // A JSON string reply is read as an object.
    installApp((m) => Promise.resolve(JSON.stringify({ v: 1, id: m.id, status: 'denied' })));
    await expect(bridgeRequest('mic.request')).resolves.toEqual({ status: 'denied', data: {} });
    expect(readReply({ v: 1, id: 'x', status: 'cancelled', extra: 1 }, 'x')).toEqual({ status: 'cancelled', data: { extra: 1 } });
    expect(readReply({ status: 'cancelled', extra: 1 }, 'x')).toEqual({ status: 'unavailable', data: {} });
  });

  it('resolves exactly once: unavailable at its timeout, and a late reply changes nothing', async () => {
    vi.useFakeTimers();
    let late: ((v: unknown) => void) | null = null;
    installApp(() => new Promise((resolve) => (late = resolve)));
    const settled = vi.fn();
    const result = bridgeRequest('haptics.play').then((r) => {
      settled(r);
      return r;
    });
    await vi.advanceTimersByTimeAsync(BRIDGE_TIMEOUT_MS['haptics.play']);
    await expect(result).resolves.toMatchObject({ status: 'unavailable' });
    late!({ v: 1, status: 'success' });
    await vi.advanceTimersByTimeAsync(10);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears its timer when the app answers', async () => {
    vi.useFakeTimers();
    installApp(reply('success'));
    await bridgeRequest('share.open');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('hello and app.context', () => {
  it('says hello once, keeps only the actions it knows, and reads where it runs', async () => {
    const { sent } = app(['media.pick', 'app.context', 'auth.handoff', 'teleport'], {}, { surface: 'studio', buyOnWeb: true });
    const first = await startAppBridge();
    await startAppBridge();
    expect(sent.filter((m) => m.type === 'bridge.hello')).toHaveLength(1);
    // The page says the highest version it speaks; a v1 app answers 1 and keeps exactly the v1 behaviour.
    expect(sent.find((m) => m.type === 'bridge.hello')).toMatchObject({ v: 1, version: 2, actions: expect.arrayContaining(['auth.handoff', 'share.open', 'nav.state']) });
    expect([...first.actions].sort()).toEqual(['app.context', 'auth.handoff', 'media.pick']);
    expect(first.context).toEqual({ surface: 'studio', buyOnWeb: true, embedded: false, storefront: null, canBuyLink: null, textScale: null, dictation: null });
    expect(first.version).toBe(1);
    expect(bridgeOffers('media.pick')).toBe(true);
    expect(bridgeOffers('share.open')).toBe(false);
  });

  it('a hook re-renders once the app has answered', async () => {
    app(['app.context'], {}, { buyOnWeb: true });
    const { result } = renderHook(() => useAppBridge());
    expect(result.current).toMatchObject({ inApp: true, ready: false, context: null });
    // Until the app says so, no buy link shows inside it.
    expect(buyLinksAllowed(result.current, { governed: false })).toBe(false);
    await act(async () => {
      await startAppBridge();
    });
    expect(result.current).toMatchObject({ inApp: true, ready: true });
    expect(buyLinksAllowed(result.current, { governed: false })).toBe(true);
  });

  it('inside the app with no app.context, or a storefront that does not allow it, buy links stay hidden', async () => {
    app(['media.pick']);
    expect(buyLinksAllowed(await startAppBridge(), { governed: false })).toBe(false);
    resetAppBridgeForTests();
    app(['app.context'], {}, { buyOnWeb: false });
    expect(buyLinksAllowed(await startAppBridge(), { governed: false })).toBe(false);
    resetAppBridgeForTests();
    app(['app.context'], {}, { buyOnWeb: 'yes' });
    expect(buyLinksAllowed(await startAppBridge(), { governed: false })).toBe(false);
  });

  it('a public comic or shared link in the app never asks the app anything', async () => {
    const { sent } = app(['share.open']);
    for (const path of ['/c/AbCdEfGhIjKlMnOpQ', '/share/abc']) {
      window.history.replaceState(null, '', path);
      expect(inAppWebView()).toBe(true);
      await expect(startAppBridge()).resolves.toBe(OUTSIDE_APP);
      await expect(bridgeRequest('share.open')).resolves.toMatchObject({ status: 'unavailable' });
    }
    expect(sent).toHaveLength(0);
  });
});

describe('auth.handoff', () => {
  const location = (search = '') => ({ origin: COMICS, pathname: '/', search });
  const handoffUrl = (sn: string, extra = '') => `${COMICS}/auth/callback?token_hash=h&type=magiclink&next=%2F&sn=${sn}${extra}`;

  it('records its own nonce with pendingSignIn, sends it with the page, and opens the link the app returns', async () => {
    const navigate = vi.fn();
    const { sent } = app(['auth.handoff'], { 'auth.handoff': (m) => Promise.resolve({ v: 1, id: m.id, status: 'success', url: handoffUrl(String(m.sn)) }) });
    await expect(signInFromApp({ location: location(`?view=studio&id=${PROJECT}`), navigate })).resolves.toBe('navigating');
    const ask = sent.find((m) => m.type === 'auth.handoff')!;
    expect(ask.path).toBe(`/?view=studio&id=${PROJECT}`);
    expect(ask.sn).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    const records = JSON.parse(window.localStorage.getItem(PENDING_SIGN_IN_KEY)!) as Array<{ nonce: string; kind: string }>;
    expect(records).toEqual([expect.objectContaining({ nonce: ask.sn, kind: 'handoff' })]);
    expect(navigate).toHaveBeenCalledWith(handoffUrl(String(ask.sn)));
    // The callback signs in without a confirm step: this browser asked for exactly this link.
    expect(consumeSignInIntent(handoffUrl(String(ask.sn)))).toBe(true);
  });

  it('a refused or failed hand-off is "failed" and never asked again in this tab for ten minutes', async () => {
    const now = 1_000_000;
    for (const status of ['denied', 'unavailable', 'cancelled']) {
      resetAppBridgeForTests();
      window.sessionStorage.clear();
      const navigate = vi.fn();
      const { sent } = app(['auth.handoff'], { 'auth.handoff': reply(status) });
      await expect(signInFromApp({ location: location(), navigate, now })).resolves.toBe('failed');
      await expect(signInFromApp({ location: location(), navigate, now: now + 1000 })).resolves.toBe('skipped');
      expect(sent.filter((m) => m.type === 'auth.handoff')).toHaveLength(1);
      expect(navigate).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(HANDOFF_STAMP_KEY)).toBe(String(now));
    }
    // After the pause it may ask once more (a fresh page load).
    resetAppBridgeForTests();
    app(['auth.handoff'], { 'auth.handoff': reply('denied') });
    await expect(signInFromApp({ location: location(), navigate: vi.fn(), now: now + HANDOFF_PAUSE_MS + 1 })).resolves.toBe('failed');
  });

  it('opens only the exact link the backend makes for this Studio', async () => {
    const sn = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
    expect(acceptHandoffUrl(handoffUrl(sn), sn, COMICS)).toBe(handoffUrl(sn));
    for (const bad of [
      handoffUrl('b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'),
      handoffUrl(sn).replace('type=magiclink', 'type=recovery'),
      handoffUrl(sn).replace('token_hash=h&', ''),
      handoffUrl(sn).replace('/auth/callback', '/auth/other'),
      handoffUrl(sn).replace(COMICS, 'https://evil.example'),
      handoffUrl(sn).replace(COMICS, 'https://dreamstreamstudio.ai'),
      `${handoffUrl(sn)}#access_token=x`,
      'javascript:alert(1)',
      42
    ]) {
      expect(acceptHandoffUrl(bad, sn, COMICS), String(bad)).toBeNull();
    }
    // Only on the comics host itself.
    expect(acceptHandoffUrl(handoffUrl(sn), sn, 'http://localhost:7000')).toBeNull();
    const navigate = vi.fn();
    app(['auth.handoff'], { 'auth.handoff': (m) => Promise.resolve({ v: 1, id: m.id, status: 'success', url: 'https://evil.example/' }) });
    await expect(signInFromApp({ location: location(), navigate })).resolves.toBe('failed');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('never asks after the person signed out of the Studio in this web view, until someone signs in here', async () => {
    const { sent } = app(['auth.handoff'], { 'auth.handoff': reply('denied') });
    noteAppSignOut();
    expect(window.localStorage.getItem(APP_SIGNED_OUT_KEY)).toBe('1');
    await expect(signInFromApp({ location: location(), navigate: vi.fn() })).resolves.toBe('skipped');
    expect(sent.filter((m) => m.type === 'auth.handoff')).toHaveLength(0);
    forgetAppSignOut();
    await expect(signInFromApp({ location: location(), navigate: vi.fn() })).resolves.toBe('failed');
    expect(sent.filter((m) => m.type === 'auth.handoff')).toHaveLength(1);
  });

  it('skips without asking off the comics host, without the action, or without a place to keep its stamp', async () => {
    const { sent } = app(['media.pick']);
    await expect(signInFromApp({ location: location() })).resolves.toBe('skipped');
    await expect(signInFromApp({ location: { origin: 'http://localhost:7000', pathname: '/', search: '' } })).resolves.toBe('skipped');
    expect(sent.filter((m) => m.type === 'auth.handoff')).toHaveLength(0);
    resetAppBridgeForTests();
    window.sessionStorage.clear();
    const second = app(['auth.handoff']);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await expect(signInFromApp({ location: location() })).resolves.toBe('skipped');
    expect(second.sent.filter((m) => m.type === 'auth.handoff')).toHaveLength(0);
  });
});

describe('the actions fall back to the web when the app cannot', () => {
  const png = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 1, 2, 3));

  it('media.pick: picked photos as Files, cancelled or denied as nothing, unavailable hands over to the file picker for good', async () => {
    app(['media.pick'], { 'media.pick': reply('success', { files: [{ name: 'a.png', type: 'image/png', data: png }, { type: 'application/pdf', data: png }, { type: 'image/jpeg', data: png }] }) });
    await startAppBridge();
    const picked = await pickImagesFromApp({ source: 'library', max: 5 });
    expect(picked.status).toBe('picked');
    const files = picked.status === 'picked' ? picked.files : [];
    expect(files.map((f) => [f.name, f.type, f.size])).toEqual([['a.png', 'image/png', 7], ['photo-3.jpg', 'image/jpeg', 7]]);
    // The PDF did not come along, and the caller is told so (never a silent no).
    expect(picked.status === 'picked' && picked.refused).toEqual(['unreadable']);
    for (const status of ['cancelled', 'denied']) {
      resetAppBridgeForTests();
      app(['media.pick'], { 'media.pick': reply(status) });
      await startAppBridge();
      await expect(pickImagesFromApp({ source: 'camera', max: 1 })).resolves.toEqual({ status: 'none' });
      expect(bridgeOffers('media.pick')).toBe(true);
    }
    resetAppBridgeForTests();
    const { sent } = app(['media.pick'], { 'media.pick': reply('unavailable') });
    await startAppBridge();
    await expect(pickImagesFromApp({ source: 'camera', max: 1 })).resolves.toEqual({ status: 'fallback' });
    expect(sent.find((m) => m.type === 'media.pick')).toMatchObject({ source: 'camera', max: 1 });
    expect(bridgeOffers('media.pick')).toBe(false);
  });

  it('media.pick: an oversized or malformed photo is never decoded into a File, and says why', () => {
    expect(fileFromPick({ type: 'image/png', data: 'A'.repeat(Math.ceil((MAX_PICK_BYTES * 4) / 3) + 16) }, 0)).toBe('too_big');
    expect(fileFromPick({ type: 'image/png', data: '%%%not base64' }, 0)).toBe('unreadable');
    expect(fileFromPick({ type: 'image/png', data: '' }, 0)).toBe('unreadable');
    expect(fileFromPick({ type: 'image/heic', data: png }, 0)).toBe('unreadable');
    expect(fileFromPick(null, 0)).toBe('unreadable');
    expect((fileFromPick({ name: '../../etc/<x>.png', type: 'image/png', data: png }, 0) as File).name).toBe('....etcx.png');
  });

  it('media.pick: photos the Studio refuses come back as reasons, in one line of house words', async () => {
    const huge = 'A'.repeat(Math.ceil((MAX_PICK_BYTES * 4) / 3) + 16);
    app(['media.pick'], { 'media.pick': reply('success', { files: [{ type: 'image/png', data: huge }] }) });
    await startAppBridge();
    await expect(pickImagesFromApp({ source: 'library', max: 3 })).resolves.toEqual({ status: 'picked', files: [], refused: ['too_big'] });
    expect(pickRefusedLine(['too_big'])).toBe('That photo is over 15 MB — choose a smaller one.');
    expect(pickRefusedLine(['unreadable'])).toBe('That photo couldn’t be opened — choose a JPG, PNG or WebP.');
    expect(pickRefusedLine(['unreadable', 'too_big'])).toBe('2 photos couldn’t come along — use JPG, PNG or WebP photos under 15 MB.');
    expect(pickRefusedLine([])).toBeNull();
    // An app that answers success with no photo at all is the same as cancelling.
    resetAppBridgeForTests();
    app(['media.pick'], { 'media.pick': reply('success', { files: [] }) });
    await startAppBridge();
    await expect(pickImagesFromApp({ source: 'library', max: 3 })).resolves.toEqual({ status: 'none' });
  });

  it('mic.request: granted and not offered go on; denied stops', async () => {
    app(['mic.request'], { 'mic.request': reply('success') });
    await expect(requestMicFromApp()).resolves.toBe('granted');
    resetAppBridgeForTests();
    app(['mic.request'], { 'mic.request': reply('denied') });
    await expect(requestMicFromApp()).resolves.toBe('denied');
    resetAppBridgeForTests();
    const { sent } = app(['media.pick']);
    await expect(requestMicFromApp()).resolves.toBe('unknown');
    expect(sent.filter((m) => m.type === 'mic.request')).toHaveLength(0);
  });

  it('haptics.play: played by the app when offered, else the caller vibrates', async () => {
    const { sent } = app(['haptics.play']);
    expect(playHapticFromApp()).toBe(false); // before hello: the web way
    await startAppBridge();
    expect(playHapticFromApp('selection')).toBe(true);
    expect(sent.find((m) => m.type === 'haptics.play')).toMatchObject({ style: 'selection' });
  });

  it('share.open: shared, cancelled, or the web share from now on', async () => {
    app(['share.open'], { 'share.open': reply('success') });
    await startAppBridge();
    await expect(shareFromApp({ title: 'T', url: 'https://x.test/c/a' })).resolves.toBe('shared');
    resetAppBridgeForTests();
    app(['share.open'], { 'share.open': reply('cancelled') });
    await startAppBridge();
    await expect(shareFromApp({ title: 'T', url: 'u' })).resolves.toBe('cancelled');
    resetAppBridgeForTests();
    app(['share.open'], { 'share.open': reply('unavailable') });
    await startAppBridge();
    await expect(shareFromApp({ title: 'T', url: 'u' })).resolves.toBe('fallback');
    expect(bridgeOffers('share.open')).toBe(false);
  });
});
