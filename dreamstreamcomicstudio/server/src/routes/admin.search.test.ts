// @vitest-environment node
//
// Admin lookups by name or email match the typed text literally: `%` and `_` are escaped, the
// user search drops the PostgREST `*` and its or() filter keeps only the two conditions it was
// written with, and a lookup by exact email answers "no account" for an address holding `*`.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

vi.mock('../services/rbac.js', () => ({
  resolveAccessProfile: vi.fn(async () => ({
    isAdmin: true,
    isModerator: true,
    isResearcher: true,
    bootstrapAdmin: false,
    roles: ['admin']
  })),
  isBootstrapAdminEmail: () => false,
  parseAdminEmails: () => [],
  getUserRoles: vi.fn(async () => ['admin'])
}));
vi.mock('../observability/auditLog.js', () => ({ recordAudit: vi.fn(async () => undefined) }));

const calls = vi.hoisted(() => ({ list: [] as { table: string; method: string; args: unknown[] }[] }));
vi.mock('../services/supabase.js', () => {
  const chain = (table: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const method of ['select', 'order', 'range', 'eq', 'in', 'or', 'ilike', 'delete', 'limit']) {
      c[method] = (...args: unknown[]) => {
        calls.list.push({ table, method, args });
        return c;
      };
    }
    c.maybeSingle = async () => ({ data: null, error: null });
    c.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
    return c;
  };
  const admin = { from: chain };
  return { supabase: admin, getSupabaseAdmin: () => admin };
});

const { adminRouter } = await import('./admin.js');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: 'admin-user', email: 'admin@example.com' };
  next();
});
app.use('/api/admin', adminRouter);

let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  calls.list = [];
});

const profileCalls = (method: string) => calls.list.filter((c) => c.table === 'profiles' && c.method === method);

describe('GET /api/admin/users?q=', () => {
  it('searches the typed text literally in username and email', async () => {
    const res = await fetch(`${base}/api/admin/users?q=${encodeURIComponent('team_lead%*')}`);
    expect(res.status).toBe(200);
    expect(profileCalls('or').map((c) => c.args[0])).toEqual(['username.ilike.%team\\_lead\\%%,email.ilike.%team\\_lead\\%%']);
  });

  it('keeps the filter to its two conditions whatever the text holds', async () => {
    const res = await fetch(`${base}/api/admin/users?q=${encodeURIComponent('ann,id.eq.1)')}`);
    expect(res.status).toBe(200);
    const [filter] = profileCalls('or').map((c) => String(c.args[0]));
    expect(filter).toBe('username.ilike.%annid.eq.1%,email.ilike.%annid.eq.1%');
    expect(filter.split(',')).toHaveLength(2);
  });

  it('adds no filter when nothing searchable is left', async () => {
    const res = await fetch(`${base}/api/admin/users?q=${encodeURIComponent('***')}`);
    expect(res.status).toBe(200);
    expect(profileCalls('or')).toHaveLength(0);
  });
});

describe('admin email lookups', () => {
  const NO_ACCOUNT = 'No account with this email yet — they need to sign up first.';

  it('product access matches the address exactly, wildcards escaped', async () => {
    const res = await fetch(`${base}/api/admin/product-access?email=${encodeURIComponent('first_last@example.com')}`);
    expect(res.status).toBe(404);
    expect(profileCalls('ilike').map((c) => c.args)).toEqual([['email', 'first\\_last@example.com']]);
  });

  it('a usage budget set by email matches the address exactly', async () => {
    const res = await fetch(`${base}/api/admin/usage/budgets/${encodeURIComponent('a%b_c@example.com')}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ budgetUsd: 5 })
    });
    expect(res.status).toBe(404);
    expect(profileCalls('ilike').map((c) => c.args)).toEqual([['email', 'a\\%b\\_c@example.com']]);
  });

  it('answers no account, without a lookup, for an address holding a star', async () => {
    const email = 'first_last*@example.com';
    const answers = await Promise.all([
      fetch(`${base}/api/admin/product-access?email=${encodeURIComponent(email)}`),
      fetch(`${base}/api/admin/product-access`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, product: 'comic_studio' })
      }),
      fetch(`${base}/api/admin/product-access?email=${encodeURIComponent(email)}`, { method: 'DELETE' }),
      fetch(`${base}/api/admin/usage/budgets/${encodeURIComponent(email)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ budgetUsd: 5 })
      })
    ]);
    for (const res of answers) {
      expect(res.status).toBe(404);
      expect((await res.json()).error.message).toBe(NO_ACCOUNT);
    }
    expect(calls.list.filter((c) => c.table === 'profiles')).toEqual([]);
  });
});
