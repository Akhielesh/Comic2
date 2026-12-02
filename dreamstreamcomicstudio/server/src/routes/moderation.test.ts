// @vitest-environment node
//
// Approving a republish request ends the hold, so the comic can be public again, and anyone may read a public
// projects row. The row then keeps no moderation bookkeeping that names the moderator or carries either side's
// words (republish_reviewed_by, republish_review_reason, republish_request_reason): the record stays in
// project_moderation_actions and in the owner's notification. A rejection keeps the comic held, and its fields.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MODERATOR = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const HELD = '44444444-4444-4444-8444-444444444444';

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  writes: [] as { table: string; op: string; payload: Record<string, unknown> }[]
}));

vi.mock('../services/supabase.js', () => {
  class Query {
    private filters: ((r: Record<string, unknown>) => boolean)[] = [];
    private isSingle = false;
    private op: 'select' | 'insert' | 'update' = 'select';
    private payload: Record<string, unknown> = {};
    constructor(private table: string) {}
    select() {
      return this;
    }
    insert(payload: Record<string, unknown>) {
      this.op = 'insert';
      this.payload = payload;
      return this;
    }
    update(payload: Record<string, unknown>) {
      this.op = 'update';
      this.payload = payload;
      return this;
    }
    eq(col: string, value: unknown) {
      this.filters.push((r) => r[col] === value);
      return this;
    }
    maybeSingle() {
      this.isSingle = true;
      return this;
    }
    then<T>(resolve: (v: { data: unknown; error: unknown }) => T) {
      const rows = db.tables[this.table] || (db.tables[this.table] = []);
      if (this.op === 'insert') {
        rows.push({ ...this.payload });
        db.writes.push({ table: this.table, op: 'insert', payload: this.payload });
        return Promise.resolve(resolve({ data: null, error: null }));
      }
      const hits = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === 'update') {
        hits.forEach((r) => Object.assign(r, this.payload));
        db.writes.push({ table: this.table, op: 'update', payload: this.payload });
        return Promise.resolve(resolve({ data: null, error: null }));
      }
      return Promise.resolve(resolve({ data: this.isSingle ? hits[0] ?? null : hits, error: null }));
    }
  }
  return { getSupabaseAdmin: () => ({ from: (table: string) => new Query(table) }) };
});
vi.mock('../comic/safety/index.js', () => ({ invalidateModerationCache: vi.fn() }));

const { moderationRouter } = await import('./moderation.js');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: MODERATOR };
  req.accessProfile = { isAdmin: false, isModerator: true, isResearcher: false, bootstrapAdmin: false, roles: ['moderator'] };
  next();
});
app.use('/api/moderation', moderationRouter);

let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  db.writes = [];
  db.tables = {
    projects: [{
      id: HELD,
      user_id: OWNER,
      name: 'Held comic',
      is_public: false,
      is_forced_private: true,
      forced_private_reason: 'Synthetic hold reason',
      forced_private_by: MODERATOR,
      forced_private_at: '2026-11-01T00:00:00.000Z',
      republish_request_status: 'pending',
      republish_request_reason: 'Synthetic request: I fixed page two.',
      republish_requested_at: '2026-11-02T00:00:00.000Z',
      republish_requested_by: OWNER,
      republish_reviewed_at: null,
      republish_reviewed_by: null,
      republish_review_reason: null
    }],
    project_moderation_actions: [],
    notifications: []
  };
});

const review = (body: Record<string, unknown>) =>
  fetch(`${base}/api/moderation/projects/${HELD}/approve-republish`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });

describe('POST /api/moderation/projects/:id/approve-republish', () => {
  it('approve: the hold ends and the row keeps no sign it was held, appealed or reviewed', async () => {
    const res = await review({ approve: true, reason: 'Synthetic note: looks fine now.' });
    expect(res.status).toBe(200);
    // The reply still says what happened; the row does not.
    expect(await res.json()).toMatchObject({ success: true, republishRequestStatus: 'approved' });

    const row = db.tables.projects[0];
    expect(row).toMatchObject({
      is_forced_private: false,
      forced_private_reason: null,
      forced_private_by: null,
      forced_private_at: null,
      republish_request_status: 'none',
      republish_request_reason: null,
      republish_requested_at: null,
      republish_requested_by: null,
      republish_reviewed_at: null,
      republish_reviewed_by: null,
      republish_review_reason: null
    });
    // Every moderation column on the row is back at its default, as on a comic that was never held.
    for (const [column, value] of Object.entries(row)) {
      if (/^(is_forced_private|forced_private_|republish_)/.test(column)) {
        expect([null, false, 'none'], column).toContain(value);
      }
    }
    // Nothing on the row names the moderator or quotes either note.
    expect(JSON.stringify(row)).not.toContain(MODERATOR);
    expect(JSON.stringify(row)).not.toContain('Synthetic note');
    expect(JSON.stringify(row)).not.toContain('Synthetic request');
    // The approve never publishes: the owner republishes through the publish gate.
    expect(row.is_public).toBe(false);

    // The record is kept where only the server reads it, and the owner is told.
    expect(db.tables.project_moderation_actions).toEqual([
      expect.objectContaining({ project_id: HELD, owner_user_id: OWNER, action: 'approve_republish', reason: 'Synthetic note: looks fine now.', acted_by: MODERATOR })
    ]);
    expect(db.tables.notifications).toEqual([
      expect.objectContaining({ user_id: OWNER, title: 'Republish request approved' })
    ]);
  });

  it('reject: the comic stays held and keeps its review fields', async () => {
    const res = await review({ approve: false, reason: 'Synthetic note: page two still breaks the rules.' });
    expect(res.status).toBe(200);
    const row = db.tables.projects[0];
    expect(row).toMatchObject({
      is_forced_private: true,
      republish_request_status: 'rejected',
      republish_reviewed_by: MODERATOR,
      republish_review_reason: 'Synthetic note: page two still breaks the rules.',
      republish_request_reason: 'Synthetic request: I fixed page two.'
    });
  });

  it('a request that is not pending changes nothing', async () => {
    db.tables.projects[0].republish_request_status = 'none';
    const res = await review({ approve: true });
    expect(res.status).toBe(409);
    expect(db.writes).toEqual([]);
  });
});
