// @vitest-environment node
// The three routes behind requireAuth, with the service's stand-ins (synthetic data only).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { __resetAccountDeletionForTests, DeletionUnavailable, type DeletionDeps, type DeletionRow } from '../services/accountDeletion.js';
import { createAccountDeletionRouter } from './accountDeletion.js';

const ADA = '0b6f1c1e-6f6d-4c51-9a0f-2f3d6a1e0a11';

let current: DeletionRow | null = null;
let unavailable = false;
let detailsFail = false;
const calls: string[] = [];

const deps: DeletionDeps = {
  store: {
    read: async () => {
      if (unavailable) throw new DeletionUnavailable();
      return current;
    },
    request: async (userId) => {
      if (unavailable) throw new DeletionUnavailable();
      calls.push(`request ${userId}`);
      const created = !current;
      current ??= { user_id: userId, status: 'scheduled', requested_at: '2026-12-10T12:00:00.000Z', purge_after: '2027-01-09T12:00:00.000Z', renewal_stopped: false, purge_step: null, attempts: 0, notice_due: true, renewal_due: true, kept_private: 0 };
      return { row: current, created };
    },
    cancel: async () => {
      if (current?.status === 'purging') return { cancelled: false, renewalStopped: false };
      current = null;
      return { cancelled: true, renewalStopped: false };
    },
    settle: async () => true,
    owing: async () => [],
    claim: async () => [],
    progress: async () => undefined,
    purgeRows: async () => 0,
    forget: async () => undefined,
    publicationKeys: async () => [],
    details: async () => {
      if (detailsFail) throw new Error('timeout');
      return { paidPlan: false, nurseries: 2, classicPublic: 1 };
    }
  },
  storage: { list: async () => [], remove: async () => undefined },
  buckets: [],
  publicBucket: 'comic-assets',
  privateBucket: 'comic-private',
  auth: {
    signOutEverywhere: async (jwt) => {
      calls.push(`signout ${jwt}`);
    },
    deleteUser: async () => 'deleted',
    account: async () => null
  },
  sendNotice: async ({ to }) => {
    calls.push(`email ${to}`);
  },
  stopWork: () => 0,
  renewal: { renews: async () => false, stop: async () => false, resume: async () => 'resumed', cancelAll: async () => 0 },
  connectors: { revokeAll: async () => 0 },
  apple: { revoke: async () => 'none' },
  editionKeys: async () => new Set<string>(),
  now: () => Date.parse('2026-12-10T12:00:00.000Z')
};

// Mirrors the production mount (server/src/index.ts), after requireAuth:
//   app.use('/api/account/deletion', systemRateLimit, accountDeletionRouter)
let signedIn = true;
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  if (signedIn) req.user = { id: ADA, email: 'ada@example.test' };
  next();
});
app.use('/api/account/deletion', createAccountDeletionRouter({ deps: () => deps, limiter: (_req, _res, next) => next() }));

let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  __resetAccountDeletionForTests();
  signedIn = true;
  current = null;
  unavailable = false;
  detailsFail = false;
  calls.length = 0;
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}/api/account/deletion${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

describe('/api/account/deletion', () => {
  it('answers only the signed-in account', async () => {
    signedIn = false;
    expect((await fetch(`${base}/api/account/deletion`)).status).toBe(401);
    expect((await post('', { confirm: 'DELETE' })).status).toBe(401);
    expect((await post('/cancel', {})).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('reports the status, never cached, with details on request', async () => {
    const res = await fetch(`${base}/api/account/deletion?details=1`);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ available: true, state: 'none', details: { paidPlan: false, nurseries: 2, classicPublic: 1 } });
  });

  it('answers an error, never zeros, when the sheet’s details can’t be read', async () => {
    detailsFail = true;
    const res = await fetch(`${base}/api/account/deletion?details=1`);
    expect(res.status).toBe(503);
    expect((await fetch(`${base}/api/account/deletion`)).status).toBe(200);
  });

  it('stays hidden until the SQL is applied', async () => {
    unavailable = true;
    expect(await (await fetch(`${base}/api/account/deletion`)).json()).toEqual({ available: false, state: 'none' });
    __resetAccountDeletionForTests();
    const res = await post('', { confirm: 'DELETE' });
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('NOT_AVAILABLE');
  });

  it('needs the typed word, then schedules, emails and signs out with the caller’s own token', async () => {
    const refused = await post('', { confirm: 'please' });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.code).toBe('CONFIRM_REQUIRED');
    expect(calls).toEqual([]);

    const res = await post('', { confirm: ' delete ' }, { authorization: 'Bearer token-abc' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ available: true, state: 'scheduled', requestedAt: '2026-12-10T12:00:00.000Z', purgeAfter: '2027-01-09T12:00:00.000Z' });
    expect(calls).toEqual([`request ${ADA}`, 'email ada@example.test', 'signout token-abc']);
  });

  it('takes the word typed in full width, as the sheet does', async () => {
    const res = await post('', { confirm: 'ＤＥＬＥＴＥ' });
    expect(res.status).toBe(200);
    expect((await res.json()).state).toBe('scheduled');
  });

  it('keeps the account, and says plainly when it is too late', async () => {
    await post('', { confirm: 'DELETE' });
    const kept = await post('/cancel', {});
    expect(await kept.json()).toEqual({ available: true, state: 'none' });

    current = { user_id: ADA, status: 'purging', requested_at: '2026-11-01T00:00:00.000Z', purge_after: '2026-12-01T00:00:00.000Z', renewal_stopped: false, purge_step: null, attempts: 1, notice_due: false, renewal_due: false, kept_private: 0 };
    const late = await post('/cancel', {});
    expect(late.status).toBe(409);
    expect((await late.json()).error.code).toBe('PURGING');
  });

  it('the deletion limiter holds back the two changes, never the status read the welcome-back screen depends on', async () => {
    const limited = express();
    limited.use(express.json());
    limited.use((req, _res, next) => {
      req.user = { id: ADA, email: 'ada@example.test' };
      next();
    });
    const seen: string[] = [];
    // A limiter with no room left: every request it sees is refused.
    const spent: express.RequestHandler = (req, res) => {
      seen.push(`${req.method} ${req.path}`);
      res.status(429).json({ error: { code: 'RATE_LIMITED' } });
    };
    limited.use('/api/account/deletion', createAccountDeletionRouter({ deps: () => deps, limiter: spent }));
    const other = limited.listen(0);
    await new Promise<void>((resolve) => other.once('listening', () => resolve()));
    const at = `http://127.0.0.1:${(other.address() as AddressInfo).port}/api/account/deletion`;
    try {
      current = { user_id: ADA, status: 'scheduled', requested_at: '2026-12-10T12:00:00.000Z', purge_after: '2027-01-09T12:00:00.000Z', renewal_stopped: false, purge_step: null, attempts: 0, notice_due: true, renewal_due: true, kept_private: 0 };
      const status = await fetch(at);
      expect(status.status).toBe(200);
      expect((await status.json()).state).toBe('scheduled');
      const send = (path: string, body: unknown) => fetch(`${at}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      expect((await send('', { confirm: 'DELETE' })).status).toBe(429);
      expect((await send('/cancel', {})).status).toBe(429);
      expect(seen).toEqual(['POST /', 'POST /cancel']);
      expect(calls).toEqual([]);
    } finally {
      await new Promise<void>((resolve) => other.close(() => resolve()));
    }
  });

  it('a store that fails says the account was not deleted', async () => {
    const spy = vi.spyOn(deps.store, 'request').mockRejectedValueOnce(new Error('timeout'));
    const res = await post('', { confirm: 'DELETE' });
    expect(res.status).toBe(503);
    expect((await res.json()).error.message).toMatch(/wasn’t deleted/);
    spy.mockRestore();
  });
});
