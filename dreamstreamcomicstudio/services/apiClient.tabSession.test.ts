// @vitest-environment jsdom
// apiClient keeps the session's access token in memory. supabase-js announces every auth event
// to every tab (BroadcastChannel) without storing the session there, so with "Remember me" off
// a token announced by ANOTHER tab's sign-in must not become this tab's bearer token: this tab's
// requests would otherwise ride on an account whose session this tab never held.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  listeners: [] as ((event: string, session: unknown) => void)[],
  stored: 'tab-own-token' as string | null,
  /** The account of the stored session. */
  user: 'user-a',
  isStored: vi.fn((session: { access_token?: string } | null) => !session?.access_token || !h.stored || session.access_token === h.stored),
  emit(event: string, session: unknown) {
    for (const l of [...h.listeners]) l(event, session);
  }
}));
vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: vi.fn((cb: (event: string, session: unknown) => void) => {
        h.listeners.push(cb);
        return { data: { subscription: { unsubscribe: () => undefined } } };
      }),
      getSession: vi.fn(async () => ({ data: { session: h.stored ? { access_token: h.stored, user: { id: h.user } } : null } }))
    }
  },
  isStoredSession: h.isStored
}));

import { clearCachedAuthToken, del, get, patch, post, postStream, put } from './apiClient';
import { addKey, ALL_PROVIDERS, listKeys } from './apiKeys';
import { setProviderEnabled } from './sourceGovernance';

const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }));
const lastAuth = () => ((fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit])[1].headers as Record<string, string>).Authorization;

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  h.stored = 'tab-own-token';
  h.user = 'user-a';
  h.emit('SIGNED_OUT', null); // forget whatever an earlier test cached
});
afterEach(() => vi.unstubAllGlobals());

describe('apiClient provider governance', () => {
  const headers = () => ((fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit])[1].headers as Record<string, string>);
  const keyHeaders = () => Object.keys(headers()).filter((name) => /-key$/i.test(name));

  it('all sources off sends an empty allow-list and no keys, including an explicit legacy Gemini override', async () => {
    addKey({ provider: 'openrouter', key: 'local-test-key' });
    for (const provider of ALL_PROVIDERS) setProviderEnabled(provider, false);
    await post('/api/image/gemini', {}, { apiKey: 'explicit-test-key' });
    expect(headers()['X-Allowed-Sources']).toBe('');
    expect(keyHeaders()).toEqual([]);
  });

  it('a late legacy NVIDIA input is attached consistently with key presence', async () => {
    listKeys();
    localStorage.setItem('dreamstream_nvidia_key', 'legacy-test-key');
    await get('/api/models/catalog');
    expect(headers()['X-Nvidia-Key']).toBe('legacy-test-key');
  });

  it('Sarvam stays opt-in and disabled sources cannot send it', async () => {
    addKey({ provider: 'sarvam', key: 'sarvam-test-key' });
    const line = '/api/comic/projects/p1/sarvam-line';
    await post(line, {});
    expect(headers()['X-Sarvam-Key']).toBeUndefined();
    await post(line, {}, { useSarvamKey: true });
    expect(headers()['X-Sarvam-Key']).toBe('sarvam-test-key');
    setProviderEnabled('sarvam', false);
    await post(line, {}, { useSarvamKey: true });
    expect(headers()['X-Sarvam-Key']).toBeUndefined();
  });
});

describe('apiClient provider keys go to AI routes only', () => {
  const headers = () => ((fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit])[1].headers as Record<string, string>);
  const keyHeaders = () => Object.keys(headers()).filter((name) => /-key$/i.test(name)).sort();

  beforeEach(() => {
    addKey({ provider: 'openrouter', key: 'or-test-key' });
    addKey({ provider: 'nvidia', key: 'nv-test-key' });
    addKey({ provider: 'pixazo', key: 'px-test-key' });
    addKey({ provider: 'ideogram', key: 'ig-test-key' });
  });

  it('every method sends the keys to an AI route', async () => {
    await post('/api/text/story-draft', {});
    expect(keyHeaders()).toEqual(['X-Ideogram-Key', 'X-Nvidia-Key', 'X-OpenRouter-Key', 'X-Pixazo-Key']);
    expect(headers()['X-OpenRouter-Key']).toBe('or-test-key');
    await postStream('/api/chat/stream', {});
    expect(headers()['X-OpenRouter-Key']).toBe('or-test-key');
    await get('/api/models/verify?provider=openrouter');
    expect(headers()['X-Nvidia-Key']).toBe('nv-test-key');
    await put('/api/comic/projects/p1', {});
    expect(headers()['X-Pixazo-Key']).toBe('px-test-key');
    await patch('/api/comic/projects/p1/cast', {});
    expect(headers()['X-Ideogram-Key']).toBe('ig-test-key');
    await del('/api/comic/projects/p1/refs/r1');
    expect(headers()['X-OpenRouter-Key']).toBe('or-test-key');
  });

  it('telemetry, analytics, feedback and other non-AI calls carry no key at all', async () => {
    const calls: Array<() => Promise<unknown>> = [
      () => post('/api/telemetry/events', {}),
      () => post('/api/telemetry/feedback', {}),
      () => post('/api/telemetry/reports', {}, { apiKey: 'explicit-test-key', useSarvamKey: true }),
      () => get('/api/admin/analytics'),
      () => put('/api/account/settings', {}),
      () => get('/api/account/byok'),
      () => get('/api/billing/summary'),
      () => post('/api/shares', {}),
      () => get('/api/connectors/connections'),
      () => patch('/api/account/name', {}),
      () => del('/api/chat/memory/m1'),
      () => get('/api/chat/unfurl?url=https%3A%2F%2Fexample.com'),
      () => get('/api/comic/public/library'),
      () => postStream('/api/contact', {})
    ];
    for (const call of calls) {
      await call();
      expect(keyHeaders()).toEqual([]);
      // The rest of the request is unchanged: the bearer token and governance still go.
      expect(headers().Authorization).toBe('Bearer tab-own-token');
      expect(headers()['X-Allowed-Sources']).toBeTypeOf('string');
    }
  });

  it('a path that only looks like an AI route is judged by where it really goes', async () => {
    await post('/api/chat/../telemetry/events', {});
    expect(keyHeaders()).toEqual([]);
    await post('/api/chat/%2e%2e/telemetry/feedback', {});
    expect(keyHeaders()).toEqual([]);
  });
});

describe('apiClient bearer token — follows this tab’s own session', () => {
  it('an event for a session this tab stores is adopted; one another tab announced is not', async () => {
    await get('/api/x');
    expect(lastAuth()).toBe('Bearer tab-own-token');
    // Another tab (its own sessionStorage) signed in as someone else and broadcast it here.
    h.emit('SIGNED_IN', { access_token: 'other-tabs-token' });
    await get('/api/x');
    expect(lastAuth()).toBe('Bearer tab-own-token');
    // This tab's own refresh: stored first, then announced — adopted.
    h.stored = 'tab-own-token-2';
    h.emit('TOKEN_REFRESHED', { access_token: 'tab-own-token-2' });
    await get('/api/x');
    expect(lastAuth()).toBe('Bearer tab-own-token-2');
    // A sign-out is always honoured (the stored session is gone by then).
    h.stored = null;
    h.emit('SIGNED_OUT', null);
    await get('/api/x');
    expect(lastAuth()).toBeUndefined();
  });

  it('another tab signed in as a DIFFERENT account (this tab steps aside and forgets its session): the cached token goes with it — nothing rides on the old account', async () => {
    await get('/api/x');
    expect(lastAuth()).toBe('Bearer tab-own-token');
    // The same account's token refreshed in another tab: ignored, the cache stays.
    h.emit('TOKEN_REFRESHED', { access_token: 'other-tabs-token', user: { id: 'user-a' } });
    await get('/api/x');
    expect(lastAuth()).toBe('Bearer tab-own-token');
    // Another account took the device in another tab; AuthContext forgets this tab's stored session.
    h.emit('SIGNED_IN', { access_token: 'tab-2-token-b', user: { id: 'user-b' } });
    h.stored = null;
    await get('/api/x');
    expect(lastAuth()).toBeUndefined();
    // Never the other tab's token either.
    expect((fetchMock.mock.calls as unknown as [string, RequestInit][]).some((c) => JSON.stringify(c[1].headers).includes('tab-2-token-b'))).toBe(false);
  });

  it('a signed-out tab with "Remember me" off (nothing stored): the sign-in another tab announced is not adopted — requests stay anonymous', async () => {
    h.stored = null;
    await get('/api/x');
    expect(lastAuth()).toBeUndefined();
    // What the real isStoredSession answers for such a tab: not its session.
    h.isStored.mockImplementationOnce(() => false);
    h.emit('SIGNED_IN', { access_token: 'the-link-tabs-token', user: { id: 'user-b' } });
    await get('/api/x');
    expect(lastAuth()).toBeUndefined();
  });
});

describe('a call that names its account', () => {
  it('is refused before it is sent when somebody else is signed in by then, with every method', async () => {
    const call = (account: string) => [
      () => get('/api/x', { expectedAccountId: account }),
      () => post('/api/x', {}, { expectedAccountId: account }),
      () => put('/api/x', {}, { expectedAccountId: account }),
      () => patch('/api/x', {}, { expectedAccountId: account }),
      () => del('/api/x', { expectedAccountId: account })
    ];
    for (const send of call('user-a')) await expect(send()).resolves.toEqual({ ok: true });
    fetchMock.mockClear();
    for (const send of call('user-b')) await expect(send()).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('apiClient bearer token — a sign-out the auth server could not be told about', () => {
  it('clearCachedAuthToken forgets the token: with the stored session dropped, the next request carries no Authorization', async () => {
    await get('/api/x');
    expect(lastAuth()).toBe('Bearer tab-own-token');
    // AuthContext dropped the stored session itself (no SIGNED_OUT fired) and cleared the cache.
    h.stored = null;
    clearCachedAuthToken();
    await get('/api/x');
    expect(lastAuth()).toBeUndefined();
  });
});
