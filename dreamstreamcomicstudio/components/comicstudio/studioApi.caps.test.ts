// KID-4: New comic reads the signed-in person's own caps (GET /api/comic/caps) to open on the Simple start. One request
// per account per page session, a failure is forgotten (the next New comic tries again), and nothing polls: the
// backend stays sleepable.
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  postStream: vi.fn(),
  del: vi.fn(),
  patch: vi.fn()
}));

vi.mock('../../services/apiClient', () => api);

import { fetchCaps, peekCaps, resetCapsCacheForTests } from './studioApi';

afterEach(() => {
  resetCapsCacheForTests();
  api.get.mockReset();
});

describe('fetchCaps', () => {
  it('reads the caller’s own caps once per account per page session', async () => {
    api.get.mockResolvedValue({ caps: { simple: true, youngCreator: true, plan: 'free' } });
    const first = await fetchCaps('acct_a');
    expect(first).toMatchObject({ simple: true, youngCreator: true, plan: 'free' });
    await fetchCaps('acct_a');
    await fetchCaps('acct_a');
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith('/api/comic/caps');
    await fetchCaps('acct_b');
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('only a literal true is a young creator; a missing answer reads as no caps', async () => {
    api.get.mockResolvedValue({ caps: { simple: true, youngCreator: 'yes' } });
    expect((await fetchCaps('acct_a'))?.youngCreator).toBeUndefined();
    resetCapsCacheForTests();
    api.get.mockResolvedValue({});
    expect(await fetchCaps('acct_a')).toBeNull();
  });

  it('only a literal true is a first comic (fn-coach)', async () => {
    api.get.mockResolvedValue({ caps: { firstComic: true } });
    expect((await fetchCaps('acct_f'))?.firstComic).toBe(true);
    resetCapsCacheForTests();
    api.get.mockResolvedValue({ caps: { firstComic: 'yes' } });
    expect((await fetchCaps('acct_f'))?.firstComic).toBeUndefined();
  });

  it('caps already read are known at once (peekCaps); before the read, and after a failure, they are unknown', async () => {
    let answer!: (v: unknown) => void;
    api.get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const read = fetchCaps('acct_a');
    expect(peekCaps('acct_a')).toBeUndefined();
    answer({ caps: { simple: true, youngCreator: true } });
    await read;
    expect(peekCaps('acct_a')).toMatchObject({ simple: true, youngCreator: true });
    expect(peekCaps('acct_b')).toBeUndefined();
    api.get.mockRejectedValueOnce(new Error('offline'));
    await fetchCaps('acct_b');
    expect(peekCaps('acct_b')).toBeUndefined();
  });

  it('a failure resolves to null and is forgotten, so the next New comic asks again', async () => {
    api.get.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchCaps('acct_a')).toBeNull();
    api.get.mockResolvedValueOnce({ caps: { simple: true } });
    expect(await fetchCaps('acct_a')).toMatchObject({ simple: true });
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('never asks on its own: no timer, no interval', async () => {
    vi.useFakeTimers();
    try {
      api.get.mockResolvedValue({ caps: { simple: true } });
      await fetchCaps('acct_a');
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
      expect(api.get).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
