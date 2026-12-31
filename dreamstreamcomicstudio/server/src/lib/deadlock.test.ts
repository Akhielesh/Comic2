// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { againAfterDeadlock } from './deadlock.js';
import { supabaseDeletionStore } from '../services/accountDeletion.js';
import { createSupabaseSafetyStore } from '../comic/safety/store.js';

const ENDED = { data: null, error: { code: '40P01', message: 'deadlock detected' } };
const answers = (...list: { data: unknown; error: unknown }[]) => {
  let i = 0;
  return vi.fn(async () => list[Math.min(i++, list.length - 1)]);
};

describe('againAfterDeadlock', () => {
  it('asks again when Postgres ended the call, and returns what the next one says', async () => {
    const call = answers(ENDED, { data: 7, error: null });
    expect(await againAfterDeadlock(call)).toEqual({ data: 7, error: null });
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('stops after three tries and hands the error on', async () => {
    const call = answers(ENDED);
    expect(await againAfterDeadlock(call)).toBe(ENDED);
    expect(call).toHaveBeenCalledTimes(3);
  });

  it('never repeats a refusal or any other error', async () => {
    const refused = { data: null, error: { code: '42501', message: 'refused' } };
    const call = answers(refused);
    expect(await againAfterDeadlock(call)).toBe(refused);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe('where it matters', () => {
  const USER = '00000000-0000-4000-8000-0000000000a1';
  const row = { user_id: USER, status: 'scheduled', requested_at: '2026-12-30T00:00:00Z', purge_after: '2027-01-29T12:00:00Z', hidden: {} };
  type Admin = NonNullable<Parameters<typeof supabaseDeletionStore>[0]>;

  it('a deletion request and Keep my account go through on the second try', async () => {
    const rpc = answers(ENDED, { data: [{ deletion: row, created: true }], error: null }, ENDED, { data: [{ cancelled: true, renewal_stopped: false }], error: null });
    const store = supabaseDeletionStore((() => ({ rpc })) as unknown as Admin);
    expect((await store.request(USER, 30)).created).toBe(true);
    expect((await store.cancel(USER)).cancelled).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(4);
  });

  it('an automatic hold goes through on the second try', async () => {
    const eq = answers(ENDED, { data: null, error: null });
    const store = createSupabaseSafetyStore({ db: (() => ({ from: () => ({ update: () => ({ eq }) }) })) as never });
    await expect(store.forcePrivate('p1', 'auto: reports', null)).resolves.toBeUndefined();
    expect(eq).toHaveBeenCalledTimes(2);
  });
});
