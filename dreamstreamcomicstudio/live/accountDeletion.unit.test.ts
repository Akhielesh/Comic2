// Stream Studio's own reads of an account being deleted. Synthetic data only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('./account', () => ({ accessToken: async () => session.token }));

import { keepAccount, readDeletionStatus } from './accountDeletion';

const tokenFor = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.s`;
const answers = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
const SCHEDULED = { available: true, state: 'scheduled', requestedAt: '2026-12-10T12:00:00.000Z', purgeAfter: '2027-01-09T12:00:00.000Z' };

beforeEach(() => { session.token = tokenFor('u1'); });
afterEach(() => vi.unstubAllGlobals());

describe('Stream Studio and an account being deleted', () => {
  it('reads the status and keeps the account as the person who is signed in', async () => {
    const read = answers(200, SCHEDULED);
    vi.stubGlobal('fetch', read);
    expect(await readDeletionStatus('u1')).toMatchObject({ state: 'scheduled', purgeAfter: SCHEDULED.purgeAfter });
    expect(read).toHaveBeenCalledWith(expect.stringMatching(/\/api\/account\/deletion$/), expect.objectContaining({
      method: 'GET', headers: { authorization: `Bearer ${session.token}` },
    }));
    const keep = answers(200, { available: true, state: 'none' });
    vi.stubGlobal('fetch', keep);
    expect(await keepAccount('u1')).toMatchObject({ state: 'none' });
    expect(keep).toHaveBeenCalledWith(expect.stringMatching(/\/api\/account\/deletion\/cancel$/), expect.objectContaining({ method: 'POST', body: '{}' }));
  });

  it('asks nothing for another account, for nobody, or with a token it can’t read', async () => {
    const fetched = answers(200, SCHEDULED);
    vi.stubGlobal('fetch', fetched);
    for (const token of [tokenFor('u2'), null, 'not-a-token']) {
      session.token = token;
      expect(await readDeletionStatus('u1')).toBeNull();
      await expect(keepAccount('u1')).rejects.toThrow();
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it('no answer is null, never "not being deleted", and a late Keep says 409', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await readDeletionStatus('u1')).toBeNull();
    vi.stubGlobal('fetch', answers(503, {}));
    expect(await readDeletionStatus('u1')).toBeNull();
    vi.stubGlobal('fetch', answers(409, { error: { code: 'PURGING' } }));
    await expect(keepAccount('u1')).rejects.toMatchObject({ status: 409 });
  });
});
