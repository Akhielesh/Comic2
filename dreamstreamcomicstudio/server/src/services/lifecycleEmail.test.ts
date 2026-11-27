// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import {
  __lifecycleWakeForTests, __resetLifecycleWakeForTests, lifecycleEmailOnRequest, processLifecycleEmail,
  REQUEST_WAKE_FAILURE_PAUSE_MS, REQUEST_WAKE_MIN_MS, startLifecycleEmail, wakeLifecycleEmail
} from './lifecycleEmail.js';

const send = vi.hoisted(() => vi.fn());
const suppressed = vi.hoisted(() => vi.fn());
const mailer = vi.hoisted(() => ({ configured: true }));
const queue = vi.hoisted(() => ({ client: null as unknown, storage: true }));
vi.mock('./mailer.js', () => ({
  mailerConfigured: () => mailer.configured, sendWelcome: send, sendAccessRequested: send,
  sendNewsletterConfirm: send, sendNewsletterWelcome: send
}));
vi.mock('./emailStore.js', () => ({ isSuppressed: suppressed }));
vi.mock('./supabase.js', () => ({
  getSupabaseAdmin: () => queue.client,
  getSupabaseCapabilityStatus: () => ({ supabaseConfigured: queue.storage, storagePersistenceEnabled: queue.storage })
}));

const job = () => ({
  id: 'job', signup_id: 'signup', account_id: null, template: 'newsletter-confirm' as const,
  created_at: new Date().toISOString(), lease_id: 'lease', attempts: 1
});
const signup = () => ({
  email: 'fixture@example.test', kind: 'updates', confirmed: false, unsubscribed_at: null,
  confirm_token: 'current', confirm_sent_at: new Date().toISOString(), metadata: {}
});
const db = (rows: Record<string, unknown>) => {
  const updates: Record<string, unknown>[] = [];
  const filters: unknown[][] = [];
  return {
    updates, filters,
    client: {
      auth: { admin: { getUserById: async () => ({ data: { user: rows.user }, error: null }) } },
      from: (table: string) => {
        const chain = {
          select: () => chain, limit: () => chain,
          eq: (...args: unknown[]) => { filters.push([table, ...args]); return chain; },
          update: (value: Record<string, unknown>) => { updates.push(value); return chain; },
          single: async () => ({ data: rows[table], error: null }),
          maybeSingle: async () => ({ data: rows[table], error: null })
        };
        return chain;
      }
    } as unknown as Parameters<typeof processLifecycleEmail>[0]
  };
};

describe('lifecycle queue delivery', () => {
  beforeEach(() => {
    send.mockReset().mockResolvedValue({ ok: true });
    suppressed.mockReset().mockResolvedValue(false);
    vi.stubEnv('INTEREST_EMAILS', 'on');
  });
  it('carries the recorded Comic Studio brand into a receipt', async () => {
    const h = db({ waitlist_signups: { ...signup(), kind: 'access', metadata: { emailBrand: 'comic-studio', answers: { firstName: 'Ada' } } } });
    await processLifecycleEmail(h.client, { ...job(), template: 'access-requested' });
    expect(send).toHaveBeenCalledWith('fixture@example.test', 'Ada', { requestId: 'job', brand: 'comic-studio' });
  });
  it('backs off a transient failure under the same lease and bounds retries', async () => {
    const h = db({ waitlist_signups: signup() });
    send.mockResolvedValue({ ok: false, error: 'temporary' });
    await processLifecycleEmail(h.client, job());
    expect(h.updates[0]).toMatchObject({ state: 'queued', lease_id: null, available_at: expect.any(String) });
    expect(h.filters).toContainEqual(['email_lifecycle_jobs', 'lease_id', 'lease']);
    await processLifecycleEmail(h.client, { ...job(), attempts: 8 });
    expect(h.updates[1].state).toBe('failed');
  });
  it('recognizes a previously acknowledged transport after an interrupted queue completion', async () => {
    const h = db({ email_log: { id: 'entry' } });
    await processLifecycleEmail(h.client, { ...job(), attempts: 2 });
    expect(send).not.toHaveBeenCalled();
    expect(h.updates[0].state).toBe('sent');
  });
  it('skips obsolete, opted-out, expired and disabled deliveries', async () => {
    for (const row of [null, { ...signup(), confirmed: true }, { ...signup(), unsubscribed_at: 'now' },
      { ...signup(), confirm_sent_at: '2000-01-01T00:00:00Z' }]) {
      const h = db({ waitlist_signups: row });
      await processLifecycleEmail(h.client, job());
      expect(h.updates[0].state).toBe('skipped');
    }
    const h = db({ waitlist_signups: signup() });
    suppressed.mockResolvedValue(true);
    await processLifecycleEmail(h.client, job());
    vi.stubEnv('INTEREST_EMAILS', 'off');
    suppressed.mockResolvedValue(false);
    await processLifecycleEmail(h.client, job());
    expect(send).not.toHaveBeenCalled();
    expect(h.updates.map(u => u.state)).toEqual(['skipped','skipped']);
  });
  it('requires the account welcome switch and a still-verified account', async () => {
    const welcomeJob = { ...job(), template: 'welcome' as const, signup_id: null, account_id: 'user' };
    const rows = { email_lifecycle_settings: { account_welcome_enabled: true },
      user: { id: 'user', email: 'verified@example.test', email_confirmed_at: 'now' } };
    const enabled = db(rows);
    await processLifecycleEmail(enabled.client, welcomeJob);
    expect(send).toHaveBeenCalledWith('verified@example.test', undefined, expect.any(String), { requestId: 'job', userId: 'user' });
    const comics = db({ ...rows, user: { ...rows.user, user_metadata: { first_name: 'River', signup_source: 'comic_studio' } } });
    await processLifecycleEmail(comics.client, welcomeJob);
    expect(send).toHaveBeenCalledWith('verified@example.test', 'River', 'https://comics.dreamstreamstudio.ai', { requestId: 'job', userId: 'user', brand: 'comic-studio' });
    expect(send).toHaveBeenCalledTimes(2);
    send.mockClear();
    for (const inputs of [{ ...rows, email_lifecycle_settings: { account_welcome_enabled: false } },
      { ...rows, user: { ...rows.user, email_confirmed_at: null } }]) {
      const h = db(inputs);
      await processLifecycleEmail(h.client, welcomeJob);
      expect(h.updates[0].state).toBe('skipped');
    }
    expect(send).not.toHaveBeenCalled();
  });
});

/** A queue with `due` claimable jobs: claim_lifecycle_email hands them out one at a time, then nothing. */
const dueQueue = (due: number, failClaim = false) => {
  const jobs = Array.from({ length: due }, (_, i) => ({ ...job(), id: `job-${i}`, lease_id: `lease-${i}` }));
  const updates: Array<{ value: Record<string, unknown>; id?: unknown }> = [];
  const rpc = vi.fn(async () => (failClaim ? { data: null, error: { message: 'missing' } } : { data: jobs.length ? [jobs.shift()] : [], error: null }));
  const from = () => {
    const entry: { value: Record<string, unknown>; id?: unknown } = { value: {} };
    const chain = {
      select: () => chain, limit: () => chain,
      eq: (column: string, value: unknown) => { if (column === 'id') entry.id = value; return chain; },
      update: (value: Record<string, unknown>) => { entry.value = value; updates.push(entry); return chain; },
      single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: signup(), error: null }),
      then: (resolve: (v: { error: null }) => void) => resolve({ error: null })
    };
    return chain;
  };
  queue.client = { rpc, from, auth: { admin: { getUserById: async () => ({ data: { user: null }, error: null }) } } };
  return { rpc, updates };
};
type Row = { id: string; state: string; created_at: string; lease_until: string | null };
/** The jobs table for a dormant pass: update(...).eq/lt(...).select() applies to the matching rows. */
const jobTable = (rows: Row[]) => {
  const rpc = vi.fn(async () => ({ data: [], error: null }));
  const from = () => {
    let patch: Partial<Row> = {};
    const tests: Array<(row: Row) => boolean> = [];
    const chain = {
      update: (value: Partial<Row>) => { patch = value; return chain; },
      eq: (column: keyof Row, value: unknown) => { tests.push((row) => row[column] === value); return chain; },
      lt: (column: keyof Row, value: string) => { tests.push((row) => row[column] !== null && String(row[column]) < value); return chain; },
      select: async () => {
        const hit = rows.filter((row) => tests.every((test) => test(row)));
        hit.forEach((row) => Object.assign(row, patch));
        return { data: hit.map((row) => ({ id: row.id })), error: null };
      }
    };
    return chain;
  };
  queue.client = { rpc, from };
  return { rpc, rows };
};
const settle = async () => { await __lifecycleWakeForTests(); };
const request = (method = 'GET', headers: Record<string, string> = {}) =>
  ({ method, get: (name: string) => headers[name] }) as unknown as Request;
const pass = (req: Request) => { const next = vi.fn(); lifecycleEmailOnRequest(req, {} as Response, next); expect(next).toHaveBeenCalledTimes(1); };

describe('lifecycle queue wake: requests and boot, never a timer', () => {
  beforeEach(() => {
    __resetLifecycleWakeForTests();
    mailer.configured = true;
    queue.storage = true;
    send.mockReset().mockResolvedValue({ ok: true });
    suppressed.mockReset().mockResolvedValue(false);
    vi.stubEnv('INTEREST_EMAILS', 'on');
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('boot runs one pass and sets no interval: an idle backend sends nothing', async () => {
    vi.useFakeTimers();
    const interval = vi.spyOn(globalThis, 'setInterval');
    const { rpc } = dueQueue(0);
    startLifecycleEmail();
    await settle();
    await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    expect(interval).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('real requests drain the queue at most once a minute; the idle probe never does', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-26T12:00:00Z'));
    const { rpc } = dueQueue(0);
    pass(request('HEAD', { 'X-Studio-Idle-Probe': '1' }));
    await settle();
    expect(rpc).not.toHaveBeenCalled();
    pass(request());
    await settle();
    pass(request('POST'));
    await settle();
    expect(rpc).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + REQUEST_WAKE_MIN_MS);
    pass(request());
    await settle();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('a request delivers due mail through the same claim and lease', async () => {
    const { updates } = dueQueue(2);
    pass(request());
    await settle();
    expect(send).toHaveBeenCalledTimes(2);
    expect(updates.map((u) => u.value.state)).toEqual(['sent', 'sent']);
  });

  it('a dormant mailer never claims and leaves every job inside its lifetime for the configured runner', async () => {
    vi.useFakeTimers();
    const now = Date.parse('2026-11-26T12:00:00Z');
    vi.setSystemTime(now);
    mailer.configured = false;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const at = (ms: number) => new Date(now + ms).toISOString();
    const { rpc, rows } = jobTable([
      { id: 'fresh-welcome', state: 'queued', created_at: at(-60 * 60_000), lease_until: null },
      { id: 'fresh-abandoned', state: 'sending', created_at: at(-2 * 60 * 60_000), lease_until: at(-60_000) },
      { id: 'expired', state: 'queued', created_at: at(-25 * 60 * 60_000), lease_until: null },
      { id: 'expired-abandoned', state: 'sending', created_at: at(-30 * 60 * 60_000), lease_until: at(-60_000) },
      { id: 'expired-leased', state: 'sending', created_at: at(-30 * 60 * 60_000), lease_until: at(5 * 60_000) }
    ]);
    wakeLifecycleEmail();
    await settle();
    expect(rpc).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(Object.fromEntries(rows.map((r) => [r.id, r.state]))).toEqual({
      'fresh-welcome': 'queued', 'fresh-abandoned': 'sending', expired: 'skipped', 'expired-abandoned': 'skipped',
      'expired-leased': 'sending'
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('closed 2 expired lifecycle message(s)'));
  });

  it('a dormant pass with nothing expired writes nothing and says nothing', async () => {
    mailer.configured = false;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { rows } = jobTable([{ id: 'fresh', state: 'queued', created_at: new Date().toISOString(), lease_until: null }]);
    wakeLifecycleEmail();
    await settle();
    expect(rows[0].state).toBe('queued');
    expect(warn).not.toHaveBeenCalled();
  });

  it("after a failed pass, the database wake's next GET five minutes later runs a pass", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-26T03:00:00Z'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(REQUEST_WAKE_FAILURE_PAUSE_MS).toBeLessThan(5 * 60_000);
    const { rpc } = dueQueue(0, true);
    // The wake GET boots the container: boot's pass fails once, and the GET itself is absorbed by it.
    startLifecycleEmail();
    pass(request());
    await settle();
    expect(rpc).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 5 * 60_000);
    pass(request());
    await settle();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('a failing queue pauses request wakes for a few minutes; without a service role nothing runs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-26T12:00:00Z'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { rpc } = dueQueue(0, true);
    pass(request());
    await settle();
    vi.setSystemTime(Date.now() + REQUEST_WAKE_MIN_MS);
    pass(request());
    await settle();
    expect(rpc).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + REQUEST_WAKE_FAILURE_PAUSE_MS);
    pass(request());
    await settle();
    expect(rpc).toHaveBeenCalledTimes(2);
    queue.storage = false;
    __resetLifecycleWakeForTests();
    startLifecycleEmail();
    pass(request());
    await settle();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
