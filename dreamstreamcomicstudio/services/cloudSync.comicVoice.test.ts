// @vitest-environment jsdom
// How the Director talks follows the account to every device (services/comicVoicePrefs.ts through the account snapshot
// as `studios.comic`; docs/features/simple-creation.md § Preferences). The account's copy wins field by field; a field
// only this device has fills the gap and is pushed. Real cloudSync and localOwner; only the HTTP layer is faked, as in
// cloudSync.test.ts. Synthetic account ids only.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({
  puts: [] as { path: string; data: Record<string, unknown> }[],
  cloud: null as Record<string, unknown> | null
}));

vi.mock('./apiClient', () => {
  class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    ApiError,
    get: vi.fn(async (path: string) => (path === '/api/account/settings' ? { ok: true, data: net.cloud } : { ok: true, keys: [] })),
    put: vi.fn(async (path: string, body: { data: Record<string, unknown> }) => {
      net.puts.push({ path, data: body.data });
      return { ok: true, persisted: true };
    })
  };
});

import { reconcileOnLogin } from './cloudSync';
import { setLocalOwner } from './localOwner';
import { loadComicVoicePrefs, mergeComicVoicePrefs, normalizeComicVoicePrefs, setComicCoachPrefs, setComicVoicePrefs } from './comicVoicePrefs';

const A = '22222222-2222-4222-8222-222222222222';
const cloudWith = (studios?: Record<string, unknown>) => ({ version: 2, keys: [], settings: {}, modelKeys: {}, imageModelId: null, ...(studios ? { studios } : {}) });
const lastPushedComic = () => {
  const puts = net.puts.filter((p) => p.path === '/api/account/settings');
  return ((puts[puts.length - 1]?.data.studios || {}) as { comic?: unknown }).comic;
};

beforeEach(() => {
  localStorage.clear();
  net.puts = [];
  net.cloud = null;
  setLocalOwner(A);
});

describe('cloud sync: how the Director talks', () => {
  it('the account’s choice arrives on a new device', async () => {
    net.cloud = cloudWith({ comic: { voice: 'simple', startSimple: true } });
    expect(await reconcileOnLogin(A)).toBe('synced');
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'simple', startSimple: true });
    expect(lastPushedComic()).toEqual({ voice: 'simple', startSimple: true });
  });

  it('the account’s copy wins field by field; a field only this device has fills the gap', async () => {
    setComicVoicePrefs(A, { voice: 'detailed', startSimple: true });
    net.cloud = cloudWith({ comic: { voice: 'auto' } });
    expect(await reconcileOnLogin(A)).toBe('synced');
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'auto', startSimple: true });
    expect(lastPushedComic()).toEqual({ voice: 'auto', startSimple: true });
  });

  it('a choice made only on this device is pushed to the account', async () => {
    setComicVoicePrefs(A, { voice: 'simple' });
    net.cloud = cloudWith();
    expect(await reconcileOnLogin(A)).toBe('synced');
    expect(lastPushedComic()).toEqual({ voice: 'simple' });
  });

  it('junk in the account’s copy is dropped, never applied', async () => {
    setComicVoicePrefs(A, { voice: 'balanced' });
    net.cloud = cloudWith({ comic: { voice: 'young', startSimple: 'yes', hack: '<script>' } });
    expect(await reconcileOnLogin(A)).toBe('synced');
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'balanced' });
  });
});

describe('cloud sync: the first-comic coach (fn-coach)', () => {
  it('a tip seen on either device stays seen; Skip follows the account’s copy', async () => {
    setComicCoachPrefs(A, { seen: ['first_read'], off: true });
    setComicVoicePrefs(A, { voice: 'simple' });
    net.cloud = cloudWith({ comic: { voice: 'auto', coach: { seen: ['first_page'] } } });
    expect(await reconcileOnLogin(A)).toBe('synced');
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'auto', coach: { seen: ['first_page', 'first_read'] } });
    expect(lastPushedComic()).toEqual({ voice: 'auto', coach: { seen: ['first_page', 'first_read'] } });
  });

  it('a device that skipped keeps it when the account has no coach of its own yet', () => {
    expect(mergeComicVoicePrefs({ coach: { off: true } }, { voice: 'balanced' })).toEqual({ voice: 'balanced', coach: { off: true } });
    expect(mergeComicVoicePrefs({}, {})).toEqual({});
  });

  it('keeps only known tips, once each, in order, and Skip only as a literal true', () => {
    expect(normalizeComicVoicePrefs({ coach: { seen: ['first_publish', 'nope', 'first_page', 'first_page'], off: 'yes' } })).toEqual({ coach: { seen: ['first_page', 'first_publish'] } });
    expect(normalizeComicVoicePrefs({ coach: { seen: [] } })).toEqual({});
  });

  it('the guide’s Show the tips again clears the coach and leaves the other choices alone', () => {
    setComicVoicePrefs(A, { voice: 'detailed', haptics: false });
    setComicCoachPrefs(A, { seen: ['first_page'], off: true });
    setComicCoachPrefs(A, undefined);
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'detailed', haptics: false });
  });

  it('a reset on one device wins when another device signs in with its older seen tips or Skip', async () => {
    // Device A (this browser, signing in): its copy predates the reset (two tips seen, the coach skipped).
    setComicCoachPrefs(A, { seen: ['first_page', 'first_read'], off: true });
    // Device B reset it in the guide ("Show the tips again") and pushed that to the account.
    net.cloud = cloudWith({ comic: { coach: { resetAt: 1_700_000_000_000 } } });
    expect(await reconcileOnLogin(A)).toBe('synced');
    expect(loadComicVoicePrefs(A).coach).toEqual({ resetAt: 1_700_000_000_000 });
    expect(lastPushedComic()).toEqual({ coach: { resetAt: 1_700_000_000_000 } });
  });

  it('tips seen after the reset, on either device, still join; an older reset never brings old tips back', () => {
    const R = 1_700_000_000_000;
    // Both copies heard of the reset: their seen tips are the union as always, and Skip follows the account's copy.
    expect(mergeComicVoicePrefs({ coach: { seen: ['first_page'], resetAt: R } }, { coach: { seen: ['first_read'], off: true, resetAt: R } })).toEqual({
      coach: { seen: ['first_page', 'first_read'], off: true, resetAt: R }
    });
    // "Show the coach again" here (newer) over the account's older Skip: the coach stays on.
    expect(mergeComicVoicePrefs({ coach: { seen: ['first_page'], resetAt: R + 5 } }, { coach: { off: true, seen: ['first_read'], resetAt: R } })).toEqual({
      coach: { seen: ['first_page'], resetAt: R + 5 }
    });
    // A stamp that is not a positive whole number is dropped.
    expect(normalizeComicVoicePrefs({ coach: { resetAt: -4 } })).toEqual({});
    expect(normalizeComicVoicePrefs({ coach: { resetAt: 1.5 } })).toEqual({});
  });
});
