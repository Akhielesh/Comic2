// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('./apiClient', () => ({ get: api.get, post: api.post }));

import { __resetDeletionStatusForTests, fetchDeletionStatus, keepAccount, requestAccountDeletion } from './accountDeletion';

const SCHEDULED = { available: true, state: 'scheduled', requestedAt: '2026-12-10T12:00:00.000Z', purgeAfter: '2027-01-09T12:00:00.000Z' };

beforeEach(() => {
  __resetDeletionStatusForTests();
  api.get.mockReset();
  api.post.mockReset();
});

describe('account deletion client', () => {
  it('reads the status once per account per page load, and forgets a failure', async () => {
    api.get.mockRejectedValueOnce(new Error('asleep')).mockResolvedValue({ available: true, state: 'none' });
    expect(await fetchDeletionStatus('a')).toBeNull();
    expect(await fetchDeletionStatus('a')).toEqual({ available: true, state: 'none' });
    expect(await fetchDeletionStatus('a')).toEqual({ available: true, state: 'none' });
    expect(api.get).toHaveBeenCalledTimes(2);
    // Another account reads its own.
    await fetchDeletionStatus('b');
    expect(api.get).toHaveBeenCalledTimes(3);
    // The sheet's fresh read with details goes out again.
    await fetchDeletionStatus('a', { details: true, fresh: true });
    expect(api.get).toHaveBeenLastCalledWith('/api/account/deletion?details=1', { expectedAccountId: 'a' });
  });

  it('remembers what a request and a cancel answered', async () => {
    api.get.mockResolvedValue({ available: true, state: 'none' });
    await fetchDeletionStatus('a');
    api.post.mockResolvedValueOnce(SCHEDULED);
    await requestAccountDeletion('a', 'DELETE');
    expect(api.post).toHaveBeenCalledWith('/api/account/deletion', { confirm: 'DELETE' }, { expectedAccountId: 'a' });
    expect(await fetchDeletionStatus('a')).toEqual(SCHEDULED);
    api.post.mockResolvedValueOnce({ available: true, state: 'none' });
    await keepAccount('a');
    expect(await fetchDeletionStatus('a')).toEqual({ available: true, state: 'none' });
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('hands back Keep’s plan note but never caches it', async () => {
    api.post.mockResolvedValueOnce({ available: true, state: 'none', planEnded: true });
    expect(await keepAccount('a')).toEqual({ available: true, state: 'none', planEnded: true });
    expect(await fetchDeletionStatus('a')).toEqual({ available: true, state: 'none' });
    expect(api.get).not.toHaveBeenCalled();
  });

  it('refuses an answer that is not a status', async () => {
    api.post.mockResolvedValueOnce({ ok: true });
    await expect(requestAccountDeletion('a', 'DELETE')).rejects.toThrow();
  });
});
