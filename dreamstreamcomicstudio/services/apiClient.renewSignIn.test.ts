// @vitest-environment jsdom
// A sign-in that ran out while the device slept is renewed by itself and the request goes out once more: the server
// refused it before it did anything. Only our own "this sign-in ran out" answer is worth that, and a request never goes
// out as another account than the one it was made for.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Session = { access_token: string; user: { id: string } } | null;
const h = vi.hoisted(() => ({
  listeners: [] as ((event: string, session: unknown) => void)[],
  refresh: vi.fn(async (): Promise<{ data: { session: unknown } }> => ({ data: { session: null } }))
}));
vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: vi.fn((cb: (event: string, session: unknown) => void) => {
        h.listeners.push(cb);
        return { data: { subscription: { unsubscribe: () => undefined } } };
      }),
      getSession: vi.fn(async () => ({ data: { session: null } })),
      refreshSession: h.refresh
    }
  },
  isStoredSession: () => true
}));

import { post, postStream } from './apiClient';

const emit = (event: string, session: Session) => { for (const l of [...h.listeners]) l(event, session); };
const tokenFor = (user: string, inSeconds: number, tag = '') =>
  `h${tag}.${btoa(JSON.stringify({ sub: user, exp: Math.floor(Date.now() / 1000) + inSeconds }))}.s`;
const signedIn = (user: string, inSeconds: number, tag = ''): NonNullable<Session> => ({ access_token: tokenFor(user, inSeconds, tag), user: { id: user } });
const refused = (code?: string) => new Response(JSON.stringify({ error: { message: 'Refused', ...(code ? { code } : {}) } }), { status: 401, headers: { 'content-type': 'application/json' } });
const fine = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });

const answers: Response[] = [];
const sent: string[] = [];
beforeEach(() => {
  localStorage.clear();
  answers.length = 0;
  sent.length = 0;
  h.refresh.mockReset();
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    sent.push((init.headers as Record<string, string>).Authorization);
    return answers.shift() ?? fine();
  }));
  emit('SIGNED_OUT', null);
});
afterEach(() => vi.unstubAllGlobals());

describe('a sign-in the server says ran out', () => {
  it('is renewed, and the same request is answered', async () => {
    const [old, fresh] = [signedIn('user-a', 3600), signedIn('user-a', 3600, '2')];
    emit('SIGNED_IN', old);
    h.refresh.mockResolvedValue({ data: { session: fresh } });
    answers.push(refused('AUTH_TOKEN_EXPIRED'));
    expect((await postStream('/api/chat/stream', {})).status).toBe(200);
    expect(sent).toEqual([`Bearer ${old.access_token}`, `Bearer ${fresh.access_token}`]);
  });
  it('is renewed once for requests that wait for it together', async () => {
    emit('SIGNED_IN', signedIn('user-a', 3600));
    h.refresh.mockResolvedValue({ data: { session: signedIn('user-a', 3600, '2') } });
    answers.push(refused('AUTH_TOKEN_EXPIRED'), refused('AUTH_TOKEN_EXPIRED'));
    await Promise.all([post('/api/a', {}), post('/api/b', {})]);
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });
  it('that cannot be renewed ends the request, after one try', async () => {
    emit('SIGNED_IN', signedIn('user-a', 3600));
    h.refresh.mockResolvedValue({ data: { session: null } });
    answers.push(refused('AUTH_TOKEN_EXPIRED'));
    await expect(post('/api/a', {})).rejects.toMatchObject({ status: 401 });
    expect(sent).toHaveLength(1);
  });
  it('is never replaced by another account’s', async () => {
    emit('SIGNED_IN', signedIn('user-a', 3600));
    h.refresh.mockResolvedValue({ data: { session: signedIn('user-b', 3600) } });
    answers.push(refused('AUTH_TOKEN_EXPIRED'));
    await expect(post('/api/a', {})).rejects.toMatchObject({ status: 401 });
    expect(sent).toHaveLength(1);
  });
  it('is not used by someone who signed out meanwhile', async () => {
    emit('SIGNED_IN', signedIn('user-a', 3600));
    h.refresh.mockImplementation(async () => {
      emit('SIGNED_OUT', null);
      return { data: { session: signedIn('user-a', 3600, '2') } };
    });
    answers.push(refused('AUTH_TOKEN_EXPIRED'));
    await expect(post('/api/a', {})).rejects.toMatchObject({ status: 401 });
    expect(sent).toHaveLength(1);
  });
});

it('any other 401, such as a refused key, is not repeated', async () => {
  emit('SIGNED_IN', signedIn('user-a', 3600));
  answers.push(refused('KEY_REJECTED'));
  await expect(post('/api/a', {})).rejects.toMatchObject({ status: 401 });
  expect(h.refresh).not.toHaveBeenCalled();
});

describe('a token about to run out', () => {
  it('is renewed before the request, so the server never refuses it', async () => {
    const fresh = signedIn('user-a', 3600, '2');
    emit('SIGNED_IN', signedIn('user-a', 5));
    h.refresh.mockResolvedValue({ data: { session: fresh } });
    await post('/api/a', {});
    expect(sent).toEqual([`Bearer ${fresh.access_token}`]);
  });
  it('goes out as the account it was made for when another one signs in while it is renewed', async () => {
    const mine = signedIn('user-a', 5);
    emit('SIGNED_IN', mine);
    h.refresh.mockImplementation(async () => {
      emit('SIGNED_IN', signedIn('user-b', 3600));
      return { data: { session: signedIn('user-a', 3600, '2') } };
    });
    await post('/api/a', {});
    expect(sent).toEqual([`Bearer ${mine.access_token}`]);
  });
  it('still signs a request that was made just before signing out, such as the one that stops an answer', async () => {
    const mine = signedIn('user-a', 5);
    emit('SIGNED_IN', mine);
    h.refresh.mockImplementation(async () => {
      emit('SIGNED_OUT', null);
      return { data: { session: null } };
    });
    await post('/api/chat/turns/r1/stop', {});
    expect(sent).toEqual([`Bearer ${mine.access_token}`]);
  });
  // Last: it turns the check off for the page, as a wrong clock stays wrong.
  it('on a device whose clock is wrong is not renewed for every request', async () => {
    emit('SIGNED_IN', signedIn('user-a', -7200));
    h.refresh.mockResolvedValue({ data: { session: signedIn('user-a', -3600, '2') } });
    await post('/api/a', {});
    await post('/api/a', {});
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(2);
  });
});
