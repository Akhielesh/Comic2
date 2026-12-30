// @vitest-environment node
//
// P0-SEC: a classic share must never flip is_public on a Comic Studio (v4) comic — those
// publish only from the studio Share sheet — so POST /api/shares answers 409
// USE_STUDIO_SHARE for v4 projects and creates nothing. A share never publishes a classic comic
// either: a public share is a sign-in link, and is_public is left as it is.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STRANGER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const V4 = '11111111-1111-4111-8111-111111111111';
const CLASSIC = '22222222-2222-4222-8222-222222222222';

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  writes: [] as { table: string; op: string; payload: unknown }[],
  /** The table of every read, in order. */
  reads: [] as string[],
  /** What the database answers the next insert with, instead of a row. */
  refuse: null as { code: string; message: string } | null
}));

vi.mock('../services/supabase.js', () => {
  class Query {
    private filters: ((r: Record<string, unknown>) => boolean)[] = [];
    private isSingle = false;
    private op: 'select' | 'insert' | 'update' = 'select';
    private payload: Record<string, unknown> | undefined;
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
    is(col: string, value: unknown) {
      this.filters.push((r) => (r[col] ?? null) === value);
      return this;
    }
    maybeSingle() {
      this.isSingle = true;
      return this;
    }
    /** supabase-js `.single()` after insert(...).select() */
    single() {
      return this;
    }
    then<T>(resolve: (v: { data: unknown; error: unknown }) => T) {
      const rows = db.tables[this.table] || (db.tables[this.table] = []);
      if (this.op === 'insert' && db.refuse) return Promise.resolve(resolve({ data: null, error: db.refuse }));
      if (this.op === 'insert') {
        const row = { id: `share-${rows.length + 1}`, share_token: 'tok', ...this.payload };
        rows.push(row);
        db.writes.push({ table: this.table, op: 'insert', payload: this.payload });
        return Promise.resolve(resolve({ data: row, error: null }));
      }
      if (this.op === 'select') db.reads.push(this.table);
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

const { sharingRouter, USE_STUDIO_SHARE, FORCED_PRIVATE, ACCOUNT_CHANGING } = await import('./sharing.js');

let caller: string | null = OWNER;
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  if (caller) req.user = { id: caller };
  next();
});
app.use('/api/shares', sharingRouter);

let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  caller = OWNER;
  db.refuse = null;
  db.writes = [];
  db.reads = [];
  db.tables = {
    projects: [
      { id: V4, user_id: OWNER, is_public: false, state: { studioVersion: 4 } },
      { id: CLASSIC, user_id: OWNER, is_public: false, state: {} }
    ],
    comic_docs: [{ project_id: V4, user_id: OWNER }],
    comic_shares: []
  };
});

const createShare = (body: Record<string, unknown>) =>
  fetch(`${base}/api/shares`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('POST /api/shares', () => {
  it.each(['public', 'private'])('refuses a %s classic share of a v4 comic with 409 USE_STUDIO_SHARE', async (shareType) => {
    const res = await createShare({ projectId: V4, shareType });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe(USE_STUDIO_SHARE);
    expect(body.error.message).toMatch(/studio Share sheet/);
    // Nothing was written: no share row, and is_public was not flipped.
    expect(db.writes).toEqual([]);
    expect(db.tables.projects[0].is_public).toBe(false);
  });

  it('still answers 403 (not 409) to a non-owner of a v4 comic', async () => {
    caller = STRANGER;
    const res = await createShare({ projectId: V4, shareType: 'public' });
    expect(res.status).toBe(403);
    expect(db.writes).toEqual([]);
  });

  it('keeps classic public shares working, and never makes the comic public', async () => {
    const res = await createShare({ projectId: CLASSIC, shareType: 'public' });
    expect(res.status).toBe(201);
    expect(db.tables.comic_shares).toHaveLength(1);
    expect(db.tables.comic_shares[0]).toMatchObject({ project_id: CLASSIC, share_type: 'public' });
    // A classic comic has no publish check or rating: the share is a sign-in link, never is_public.
    expect(db.tables.projects[1].is_public).toBe(false);
    expect(db.writes.filter((w) => w.table === 'projects')).toEqual([]);
  });

  it.each([
    ['This account is set to be deleted, so nothing of it can be made public.', /set to be deleted.*Keep your account/],
    ['This account is being changed right now. Try again.', /Try again in a moment/]
  ])('says in plain words why an account that is leaving gets no new link (%s)', async (message, words) => {
    db.refuse = { code: '42501', message };
    const res = await createShare({ projectId: CLASSIC, shareType: 'public' });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe(ACCOUNT_CHANGING);
    expect(body.error.message).toMatch(words);
    expect(db.tables.comic_shares).toEqual([]);
  });

  it('any other refusal of the database stays an error of ours, without its words', async () => {
    db.refuse = { code: '42501', message: 'permission denied for table comic_shares' };
    const res = await createShare({ projectId: CLASSIC, shareType: 'public' });
    expect(res.status).toBe(500);
  });

  it('requires sign-in', async () => {
    caller = null;
    expect((await createShare({ projectId: CLASSIC, shareType: 'public' })).status).toBe(401);
  });
});

describe('P0-SEC hardening: moderation and v4 through classic shares', () => {
  const FORCED = '33333333-3333-4333-8333-333333333333';
  const share = (id: string, project_id: string, extra: Record<string, unknown> = {}) => ({
    id,
    project_id,
    owner_id: OWNER,
    share_token: `tok-${id}`,
    share_type: 'public',
    revoked_at: null,
    expires_at: null,
    allow_download: false,
    allow_reshare: false,
    ...extra
  });
  const openShare = (token: string) => fetch(`${base}/api/shares/token/${token}`);

  beforeEach(() => {
    db.tables.projects.push({
      id: FORCED,
      user_id: OWNER,
      is_public: false,
      is_forced_private: true,
      forced_private_reason: 'reported content',
      republish_request_status: 'pending',
      state: {}
    });
    (db.tables.projects[1] as Record<string, unknown>).forced_private_reason = null;
    (db.tables.projects[1] as Record<string, unknown>).is_forced_private = false;
    db.tables.comic_shares = [share('s-v4', V4), share('s-classic', CLASSIC), share('s-forced', FORCED)];
  });

  it('refuses to create a share of a force-private comic (409 FORCED_PRIVATE, nothing written)', async () => {
    const res = await createShare({ projectId: FORCED, shareType: 'public' });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe(FORCED_PRIVATE);
    expect(db.writes).toEqual([]);
    expect(db.tables.projects[2].is_public).toBe(false);
  });

  it('an existing share link never serves a force-private comic to a non-owner', async () => {
    caller = STRANGER;
    const res = await openShare('tok-s-forced');
    expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).not.toContain('reported content');
  });

  it('an existing classic share of a v4 comic never returns the listing row (draft cover path)', async () => {
    caller = STRANGER;
    const res = await openShare('tok-s-v4');
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe(USE_STUDIO_SHARE);
    expect(body.project).toBeUndefined();
  });

  it('classic shares still open, without moderation bookkeeping', async () => {
    caller = STRANGER;
    const res = await openShare('tok-s-classic');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.project.id).toBe(CLASSIC);
    expect(Object.keys(body.project).some((k) => k.includes('forced_private') || k.startsWith('republish_'))).toBe(false);
  });
});

describe('GET /api/shares/token/:token: the share owner must own the project', () => {
  const OTHER_PROJECT = '44444444-4444-4444-8444-444444444444';
  const link = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    project_id: CLASSIC,
    owner_id: OWNER,
    share_token: `tok-${id}`,
    share_type: 'public',
    revoked_at: null,
    expires_at: null,
    allow_download: true,
    allow_reshare: false,
    ...extra
  });
  const openShare = (token: string) => fetch(`${base}/api/shares/token/${token}`);
  const answer = async (token: string) => {
    const res = await openShare(token);
    return { status: res.status, body: await res.json() };
  };

  beforeEach(() => {
    db.tables.projects.push({ id: OTHER_PROJECT, user_id: OWNER, is_public: false, state: {}, title: 'Owner comic' });
    db.tables.comic_shares = [
      link('own'),
      // Rows whose owner_id is not the project's owner.
      link('foreign-public', { owner_id: STRANGER, project_id: OTHER_PROJECT }),
      link('foreign-private', { owner_id: STRANGER, project_id: OTHER_PROJECT, share_type: 'private' }),
      link('foreign-expired', { owner_id: STRANGER, project_id: OTHER_PROJECT, expires_at: '2020-01-01T00:00:00.000Z' }),
      link('gone', { project_id: '55555555-5555-4555-8555-555555555555' })
    ];
  });

  it('returns not found when the share owner does not own the project, with the unknown-token answer', async () => {
    caller = STRANGER;
    const unknown = await answer('tok-never-issued');
    expect(unknown.status).toBe(404);
    const foreign = await answer('tok-foreign-public');
    expect(foreign).toEqual(unknown);
    expect(JSON.stringify(foreign.body)).not.toContain('Owner comic');
  });

  it('returns not found to the share owner on a private share of a project they do not own', async () => {
    caller = STRANGER;
    const res = await answer('tok-foreign-private');
    expect(res).toEqual(await answer('tok-never-issued'));
  });

  it('answers before expiry and sign-in checks, so those replies never tell such a link apart', async () => {
    caller = STRANGER;
    expect(await answer('tok-foreign-expired')).toEqual(await answer('tok-never-issued'));
    caller = null;
    expect(await answer('tok-foreign-public')).toEqual(await answer('tok-never-issued'));
  });

  it('takes the same two lookups for an unknown token as for a link whose owner does not own the project', async () => {
    caller = STRANGER;
    const readsFor = async (token: string) => {
      db.reads = [];
      expect((await openShare(token)).status).toBe(404);
      return db.reads;
    };
    const unknown = await readsFor('tok-never-issued');
    expect(unknown).toEqual(['comic_shares', 'projects']);
    expect(await readsFor('tok-foreign-public')).toEqual(unknown);
    expect(await readsFor('tok-gone')).toEqual(unknown);
  });

  it('returns not found when the project is gone', async () => {
    caller = STRANGER;
    expect(await answer('tok-gone')).toEqual(await answer('tok-never-issued'));
  });

  it("keeps the owner's own links working for anyone signed in", async () => {
    caller = STRANGER;
    const res = await answer('tok-own');
    expect(res.status).toBe(200);
    expect(res.body.project.id).toBe(CLASSIC);
    expect(res.body.share).toMatchObject({ shareType: 'public', allowDownload: true });
  });

  it('still asks a signed-out reader to sign in on a valid link, and still says when a valid link expired', async () => {
    caller = null;
    const signedOut = await answer('tok-own');
    expect(signedOut.status).toBe(401);
    expect(signedOut.body.loginRequired).toBe(true);
    db.tables.comic_shares[0].expires_at = '2020-01-01T00:00:00.000Z';
    caller = STRANGER;
    expect((await answer('tok-own')).status).toBe(410);
  });
});
