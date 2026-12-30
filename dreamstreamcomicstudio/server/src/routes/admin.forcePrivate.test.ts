// @vitest-environment node
//
// A moderator's "make private" is reported as done only when the comic really was made private: when the database
// refuses the write, nothing is recorded, the owner is told nothing, and the moderator gets an error to try again on.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

vi.mock('../services/rbac.js', () => ({
  resolveAccessProfile: vi.fn(async () => ({
    isAdmin: false,
    isModerator: true,
    isResearcher: false,
    bootstrapAdmin: false,
    roles: ['moderator']
  })),
  isBootstrapAdminEmail: () => false,
  parseAdminEmails: () => [],
  getUserRoles: vi.fn(async () => ['moderator'])
}));
vi.mock('../observability/auditLog.js', () => ({ recordAudit: vi.fn(async () => undefined) }));

const db = vi.hoisted(() => ({
  refuse: null as { code: string; message: string } | null,
  writes: [] as { table: string; op: string; payload: Record<string, unknown> }[]
}));
vi.mock('../services/supabase.js', () => {
  const chain = (table: string) => {
    let answer: { data: unknown; error: unknown } = { data: [], error: null };
    const c: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'in', 'or', 'order', 'limit', 'is']) c[method] = () => c;
    for (const op of ['insert', 'update', 'upsert']) {
      c[op] = (payload: Record<string, unknown>) => {
        if (table === 'projects' && db.refuse) answer = { data: null, error: db.refuse };
        else db.writes.push({ table, op, payload });
        return c;
      };
    }
    c.maybeSingle = async () =>
      table === 'projects' ? { data: { id: 'p1', user_id: 'owner-1', name: 'Harbor', is_public: true }, error: null } : { data: null, error: null };
    c.single = c.maybeSingle;
    c.then = (resolve: (v: unknown) => unknown) => Promise.resolve(answer).then(resolve);
    return c;
  };
  const admin = { from: chain };
  return { supabase: admin, getSupabaseAdmin: () => admin };
});

const { adminRouter } = await import('./admin.js');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: 'moderator-1', email: 'moderator@example.test' };
  next();
});
app.use('/api/admin', adminRouter);
app.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(500).json({ error: { message: 'Something went wrong.' } });
});

let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  db.refuse = null;
  db.writes = [];
});

const hold = () =>
  fetch(`${base}/api/admin/projects/p1/force-private`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'Not for this audience' })
  });

describe('POST /api/admin/projects/:projectId/force-private', () => {
  it('makes the comic private and records the action', async () => {
    const res = await hold();
    expect(res.status).toBe(200);
    expect(db.writes.find((w) => w.table === 'projects')?.payload).toMatchObject({ is_public: false, is_forced_private: true });
    expect(db.writes.find((w) => w.table === 'project_moderation_actions')?.payload).toMatchObject({ action: 'force_private', project_id: 'p1' });
  });

  it('never says a comic was made private when the database refused it', async () => {
    db.refuse = { code: '57014', message: 'canceling statement due to statement timeout' };
    const res = await hold();
    expect(res.status).toBe(500);
    expect(db.writes).toEqual([]);
  });
});
