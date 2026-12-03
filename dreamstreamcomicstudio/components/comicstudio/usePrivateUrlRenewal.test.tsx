import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePrivateUrlRenewal } from './usePrivateUrlRenewal';
import { legacyPagePath, signedLegacyPreview } from './legacyPreview.testkit';
import { SIGNED_TTL_SEC, signedLinkReuseMs } from '../../shared/comic/imagePaths';
import {
  PRIVATE_INPUT_LOOK_MS,
  PRIVATE_RENEW_BEFORE_MS,
  PRIVATE_RENEW_EARLY_MS,
  PRIVATE_RENEW_SKEW_MS,
  PRIVATE_URL_TTL_MS,
  directDisplayUrl,
  mergeUrls,
  refreshSignedUrls,
  studioBitmapKey,
  urlIsFresh
} from './signedAssets';

const path = 'u/member/p/project/img/draft-v1-12345678-1234-4000-8000-123456789abc.webp';

describe('private preview lifetime: renewed while the person is here, never on a clock (fx-sleep)', () => {
  const setup = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const now = Date.now();
    const jwt = 'x.' + btoa(JSON.stringify({ exp: Math.floor(now / 1000) + 300 })) + '.x';
    const url = 'https://storage.example/storage/v1/object/sign/comic-private/' + path + '?token=' + jwt;
    const thumbnail = path.replace('.webp', '_w480.webp');
    const entries = mergeUrls({}, { [path]: url, [thumbnail]: url, 'pub/cover.webp': 'https://cdn.test/cover' }, now);
    const renew = vi.fn();
    const expire = vi.fn();
    const hook = renderHook(({ links }) => usePrivateUrlRenewal(links, renew, expire), { initialProps: { links: entries } });
    return { now, entries, thumbnail, renew, expire, hook, until: entries[path].expiresAt - now };
  };
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const send = (target: Document | Window, type: string) => act(() => void target.dispatchEvent(new Event(type)));

  it('arms no timer: nothing is renewed or hidden in 30 idle minutes, though the links ran out long ago', async () => {
    const { renew, expire, hook } = setup();
    try {
      expect(vi.getTimerCount()).toBe(0);
      for (let i = 0; i < 30; i += 1) await wait(60_000);
      expect(renew).not.toHaveBeenCalled();
      expect(expire).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      hook.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('coming back (visible, focus, online) renews every private link with under 2 minutes left in one call, and hides the ones that ran out', async () => {
    const { renew, expire, hook, thumbnail, until } = setup();
    try {
      await wait(until - PRIVATE_RENEW_EARLY_MS - 1);
      send(document, 'visibilitychange');
      expect(renew).not.toHaveBeenCalled(); // 2 minutes and a moment left: not yet
      await wait(2);
      send(window, 'focus');
      expect(renew).toHaveBeenCalledExactlyOnceWith([path, thumbnail]);
      expect(expire).not.toHaveBeenCalled();
      await wait(PRIVATE_RENEW_EARLY_MS);
      send(window, 'online');
      expect(expire).toHaveBeenCalledTimes(1);
      expect(renew).toHaveBeenCalledTimes(2);
      hook.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('a pointer or key press looks at most once per 15 s; a link is asked for at most once per 15 s', async () => {
    const { renew, hook, until } = setup();
    try {
      await wait(until - 60_000);
      send(window, 'pointerdown');
      expect(renew).toHaveBeenCalledTimes(1);
      send(window, 'keydown');
      send(document, 'visibilitychange'); // a look, but the links were just asked for
      expect(renew).toHaveBeenCalledTimes(1);
      await wait(15_000);
      send(window, 'keydown');
      expect(renew).toHaveBeenCalledTimes(2);
      hook.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('an early renewal always gets a new link: it asks before the signer would hand back the one it signed, with room for clock skew', () => {
    expect(PRIVATE_URL_TTL_MS).toBe(SIGNED_TTL_SEC.private * 1000);
    expect(signedLinkReuseMs(SIGNED_TTL_SEC.private)).toBe(150_000); // the server's cache floor for a 5-minute link
    expect(PRIVATE_RENEW_SKEW_MS).toBeGreaterThanOrEqual(30_000);
    expect(PRIVATE_RENEW_EARLY_MS).toBeLessThanOrEqual(signedLinkReuseMs(SIGNED_TTL_SEC.private) - PRIVATE_RENEW_SKEW_MS);
    // ...and still early enough that someone working gets several looks before the render-time margin.
    expect(PRIVATE_RENEW_EARLY_MS - PRIVATE_RENEW_BEFORE_MS).toBeGreaterThanOrEqual(4 * PRIVATE_INPUT_LOOK_MS);
  });

  it('offline it asks nothing (an ask could only fail and spend a retry); the network coming back asks at once', async () => {
    const { renew, hook, until } = setup();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      await wait(until - 60_000);
      send(window, 'keydown');
      await wait(15_000);
      send(window, 'pointerdown');
      send(document, 'visibilitychange');
      expect(renew).not.toHaveBeenCalled();
      onLine.mockReturnValue(true);
      send(window, 'online');
      expect(renew).toHaveBeenCalledTimes(1);
      hook.unmount();
    } finally {
      onLine.mockRestore();
      vi.useRealTimers();
    }
  });

  it('a renewal that failed (nothing changed) is never retried on a clock: only at the next look', async () => {
    const { renew, hook, until } = setup();
    try {
      await wait(until + 1);
      send(document, 'visibilitychange');
      expect(renew).toHaveBeenCalledTimes(1);
      for (let i = 0; i < 10; i += 1) await wait(15_000);
      expect(renew).toHaveBeenCalledTimes(1);
      send(window, 'focus');
      expect(renew).toHaveBeenCalledTimes(2);
      hook.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('a renewal that keeps failing is asked again by input after 15 s, then 30 s, then only when the person comes back (the owner preview reloads the whole comic each time)', async () => {
    const { renew, hook, until } = setup();
    try {
      await wait(until - 60_000);
      const press = async (after: number) => {
        await wait(after);
        send(window, 'keydown');
      };
      await press(0);
      expect(renew).toHaveBeenCalledTimes(1);
      await press(15_000); // the first retry waits 15 s
      expect(renew).toHaveBeenCalledTimes(2);
      await press(15_000); // the second waits 30 s
      expect(renew).toHaveBeenCalledTimes(2);
      await press(15_000);
      expect(renew).toHaveBeenCalledTimes(3);
      for (let i = 0; i < 20; i += 1) await press(15_000); // five more minutes of reading: no more asks
      expect(renew).toHaveBeenCalledTimes(3);
      send(window, 'focus'); // back: asked again, and the count starts over
      expect(renew).toHaveBeenCalledTimes(4);
      await press(15_000);
      expect(renew).toHaveBeenCalledTimes(5);
      hook.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('a renewal that lands (a new link) clears its asks', async () => {
    const { renew, hook, entries, until } = setup();
    try {
      await wait(until - 60_000);
      send(window, 'pointerdown');
      expect(renew).toHaveBeenCalledTimes(1);
      await wait(15_000);
      send(window, 'pointerdown');
      expect(renew).toHaveBeenCalledTimes(2);
      // The renewal lands: the links get a new expiry, and that link starts with a clean count.
      const fresh = Object.fromEntries(Object.entries(entries).map(([p, e]) => [p, { ...e, expiresAt: Date.now() + 100_000 }]));
      hook.rerender({ links: fresh });
      await wait(15_000);
      send(window, 'pointerdown');
      expect(renew).toHaveBeenCalledTimes(3);
      await wait(15_000);
      send(window, 'pointerdown');
      expect(renew).toHaveBeenCalledTimes(4);
      hook.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('a wheel or trackpad scroll and a touch count as the person being here (desktop readers who only scroll)', async () => {
    const { renew, hook, until } = setup();
    try {
      await wait(until - 60_000);
      send(window, 'wheel');
      expect(renew).toHaveBeenCalledTimes(1);
      await wait(15_000);
      send(window, 'touchstart');
      expect(renew).toHaveBeenCalledTimes(2);
      await wait(15_000);
      send(window, 'scroll'); // a page can scroll by itself: not the person
      expect(renew).toHaveBeenCalledTimes(2);
      hook.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('the caller may take only some of the due links: the others stay due for the next look', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    try {
      const now = Date.now();
      const jwt = 'x.' + btoa(JSON.stringify({ exp: Math.floor(now / 1000) + 300 })) + '.x';
      const url = 'https://storage.example/storage/v1/object/sign/comic-private/' + path + '?token=' + jwt;
      const other = path.replace('.webp', '_w480.webp');
      const entries = mergeUrls({}, { [path]: url, [other]: url }, now);
      const renew = vi.fn((due: string[]) => due.filter((p) => p === path));
      const hook = renderHook(() => usePrivateUrlRenewal(entries, renew, () => undefined));
      await wait(entries[path].expiresAt - now - 60_000);
      send(window, 'focus');
      expect(renew).toHaveBeenLastCalledWith([path, other]);
      send(window, 'online'); // within 15 s: the one taken waits, the other is offered again
      expect(renew).toHaveBeenCalledTimes(2);
      expect(renew).toHaveBeenLastCalledWith([other]);
      hook.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('new links are looked at as a render would (under 30 s left); a hidden tab asks nothing', async () => {
    const { renew, hook, entries, until } = setup();
    try {
      await wait(until - 20_000);
      hook.rerender({ links: { ...entries } });
      expect(renew).toHaveBeenCalledTimes(1);
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      await wait(15_000);
      hook.rerender({ links: { ...entries } });
      send(window, 'focus');
      expect(renew).toHaveBeenCalledTimes(1);
      visibility.mockRestore();
      hook.unmount();
    } finally { vi.useRealTimers(); }
  });
  it('never extends a repeated opaque private signature or accepts a constructed public URL for a draft', () => {
    const signed = { [path]: 'https://signed.test/opaque' };
    const entries = mergeUrls({}, signed, 0);
    expect(mergeUrls(entries, signed, 120_000)[path].expiresAt).toBe(300_000);
    const raw = 'https://db.test/storage/v1/object/public/comic-assets/' + path;
    expect(mergeUrls(entries, { [path]: raw }, 20_000)).not.toHaveProperty(path);
  });
});

describe('owner receipts for original Director artwork', () => {
  it('caps long historical signatures from issue, preserves exact private variants and rejects stale downgrades', () => {
    const path = legacyPagePath.replace('.webp', '_w480.webp');
    const now = Math.floor(Date.now() / 1000) * 1000;
    const old = signedLegacyPreview(path, 'custom-public', now - 60_000, 3600);
    const first = mergeUrls({}, { [path]: old }, now);
    expect(first[path].expiresAt).toBe(now + 240_000);
    const moved = signedLegacyPreview(path, 'custom.private-v2', now + 230_000, 300, true);
    const next = refreshSignedUrls(first, [path], { [path]: moved }, now + 230_000);
    expect(next[path].url).toBe(moved);
    expect(studioBitmapKey(path, moved)).not.toBe(studioBitmapKey(path, old));
    expect(refreshSignedUrls(next, [path], { [path]: old }, now + 235_000)[path]).toEqual(next[path]);
    expect(refreshSignedUrls(next, [path], {}, now + 235_000)).not.toHaveProperty(path);
    expect(directDisplayUrl(old)).toBeUndefined();
    expect(directDisplayUrl(moved)).toBeUndefined();
    expect(directDisplayUrl(moved.replace('/sign/custom.private-v2/', '/public/u/'))).toBeUndefined();
    expect(directDisplayUrl('https://example.test/storage/v1/object/public/comic-assets/pub/p/cover.webp')).toBeTruthy();
  });

  it('rejects mismatched key or claim, lookalike storage routes and document/blob fallbacks for the migrated key', () => {
    const now = Date.now();
    const path = legacyPagePath;
    const valid = signedLegacyPreview(path, 'comic-private', now);
    const other = signedLegacyPreview(path + '.other', 'comic-private', now).replace('page.webp.other?', 'page.webp?');
    const refused = [valid.replace('/object/sign/', '/object/public/'), valid.replace('/sign/comic-private/', '/sign/comic-assets/'),
      other, valid.replace('/storage/v1/', '/untrusted/storage/v1/'), 'blob:cached-public', 'data:image/png;base64,YQ=='];
    if (import.meta.env.VITE_SUPABASE_URL) refused.push(valid.replace(new URL(valid).origin, 'https://lookalike.invalid'));
    for (const url of refused) {
      expect(mergeUrls({}, { [path]: url }, now)[path]).toBeUndefined();
      expect(studioBitmapKey(path, url)).toBeUndefined();
    }
  });
});
