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
import { loadComicVoicePrefs, setComicVoicePrefs } from './comicVoicePrefs';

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
