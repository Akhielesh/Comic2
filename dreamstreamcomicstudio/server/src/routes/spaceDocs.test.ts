// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

type Row = Record<string, unknown>;
type Err = { code?: string; message: string } | null;
const db = vi.hoisted(() => ({ enabled: true, rows: [] as Record<string, unknown>[], error: null as { code?: string; message: string } | null }));

// An in-memory stand-in for the one table: enough of the query builder to run every route against real rows.
vi.mock('../services/supabase.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/supabase.js')>()),
  getSupabaseCapabilityStatus: () => ({ storagePersistenceEnabled: db.enabled }),
  getSupabaseAdmin: () => ({
    from: () => {
      const tests: ((r: Row) => boolean)[] = [];
      let act = (): { data: Row[] | null; count?: number; error: Err } => ({ data: hits(), count: hits().length, error: null });
      const hits = () => db.rows.filter((r) => tests.every((t) => t(r)));
      const run = () => (db.error ? { data: null, error: db.error } : act());
      const q = {
        select: () => q,
        order: () => q,
        eq: (col: string, v: unknown) => (tests.push((r) => r[col] === v), q),
        in: (col: string, v: unknown[]) => (tests.push((r) => v.includes(r[col])), q),
        lt: (col: string, v: string) => (tests.push((r) => String(r[col]) < v), q),
        maybeSingle: async () => {
          const out = run();
          return { data: out.data?.[0] ?? null, error: out.error };
        },
        insert: (row: Row) => {
          act = () => {
            if (db.rows.some((r) => r.user_id === row.user_id && r.doc_id === row.doc_id)) return { data: null, error: { code: '23505', message: 'duplicate' } };
            db.rows.push({ ...row });
            return { data: null, error: null };
          };
          return q;
        },
        update: (patch: Row) => {
          act = () => {
            const found = hits();
            const out = found.map((r) => Object.assign(r, patch));
            return { data: out, error: null };
          };
          return q;
        },
        delete: () => {
          act = () => {
            const gone = hits();
            db.rows = db.rows.filter((r) => !gone.includes(r));
            return { data: null, error: null };
          };
          return q;
        },
        then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad)
      };
      return q;
    }
  })
}));

process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-secret';
const { spaceDocsRouter, MAX_DOCS, MAX_DOC_BYTES } = await import('./spaceDocs.js');

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b2';
let user: string | null = A;
const app = express();
app.use(express.json({ limit: '10mb' }));
app.use((req, _res, next) => {
  if (user) req.user = { id: user, email: 'someone@example.com' };
  next();
});
app.use('/api/account/space', spaceDocsRouter);

let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/account/space`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  user = A;
  Object.assign(db, { enabled: true, rows: [], error: null });
});

type Answer = { status: number; body: any };
const call = async (method: string, path: string, body?: unknown): Promise<Answer> => {
  const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, body: await res.json() };
};
const save = (id: string, baseRev: number, data: unknown = { board: { id, name: 'Lisbon in May' } }, kind = 'board') => call('PUT', `/${id}`, { kind, baseRev, data });

describe('saving and reading back', () => {
  it('stores only ciphertext, lists without content, and gives the content back on request', async () => {
    expect((await save('b1', 0)).body).toMatchObject({ ok: true, id: 'b1', rev: 1 });
    expect(JSON.stringify(db.rows)).not.toContain('Lisbon');
    const list = await call('GET', '/');
    expect(list.body.docs).toEqual([{ id: 'b1', kind: 'board', rev: 1, updatedAt: expect.any(String) }]);
    const bodies = await call('POST', '/bodies', { ids: ['b1', 'nope'] });
    expect(bodies.body.docs).toEqual([expect.objectContaining({ id: 'b1', rev: 1, data: { board: { id: 'b1', name: 'Lisbon in May' } } })]);
  });

  it('counts one revision per save', async () => {
    await save('b1', 0);
    expect((await save('b1', 1)).body.rev).toBe(2);
    expect((await save('b1', 2)).body.rev).toBe(3);
  });

  it('says which documents can no longer be opened instead of failing the rest', async () => {
    await save('b1', 0);
    await save('b2', 0);
    db.rows[0].encrypted_data = 'AAAA';
    const { body } = await call('POST', '/bodies', { ids: ['b1', 'b2'] });
    expect(body.docs.map((d: { id: string }) => d.id)).toEqual(['b2']);
    expect(body.unreadable).toEqual(['b1']);
  });
});

describe('two devices', () => {
  it('refuses a save made from an old revision and hands back what is stored', async () => {
    await save('b1', 0);
    await save('b1', 1, { board: { name: 'Second' } });
    const late = await save('b1', 1, { board: { name: 'Late' } });
    expect(late.status).toBe(409);
    expect(late.body.error).toMatchObject({ code: 'CONFLICT', details: { rev: 2, current: { rev: 2, data: { board: { name: 'Second' } } } } });
    expect((await call('POST', '/bodies', { ids: ['b1'] })).body.docs[0].data.board.name).toBe('Second');
  });

  it('treats a new document whose id exists the same way, and one that is gone as revision 0', async () => {
    await save('b1', 0);
    expect((await save('b1', 0)).body.error.details.rev).toBe(1);
    expect((await save('never', 4)).body.error.details).toEqual({ current: null, rev: 0 });
  });

  it('leaves an empty trace when a document is removed, and can bring it back', async () => {
    await save('b1', 0);
    expect((await call('DELETE', '/b1?rev=1')).body).toMatchObject({ ok: true, rev: 2 });
    expect(db.rows[0]).toMatchObject({ deleted: true, encrypted_data: null, iv: null });
    expect((await call('GET', '/')).body.docs[0]).toMatchObject({ id: 'b1', rev: 2, deleted: true });
    expect((await save('b1', 2)).body.rev).toBe(3);
    expect((await call('GET', '/')).body.docs[0].deleted).toBeUndefined();
  });

  it('does not remove a document that changed since', async () => {
    await save('b1', 0);
    await save('b1', 1);
    const res = await call('DELETE', '/b1?rev=1');
    expect(res.status).toBe(409);
    expect(db.rows[0].deleted).toBe(false);
  });

  it('forgets removals after 90 days, when something new is saved', async () => {
    db.rows.push(
      { user_id: A, doc_id: 'old', kind: 'board', rev: 3, deleted: true, updated_at: new Date(Date.now() - 91 * 864e5).toISOString() },
      { user_id: A, doc_id: 'recent', kind: 'board', rev: 3, deleted: true, updated_at: new Date(Date.now() - 5 * 864e5).toISOString() },
      { user_id: B, doc_id: 'theirs', kind: 'board', rev: 3, deleted: true, updated_at: new Date(Date.now() - 91 * 864e5).toISOString() }
    );
    await save('new', 0);
    expect(db.rows.map((r) => r.doc_id)).toEqual(['recent', 'theirs', 'new']);
  });
});

describe('limits and refusals', () => {
  it('keeps accounts apart, even for the same id', async () => {
    await save('b1', 0);
    user = B;
    expect((await call('GET', '/')).body.docs).toEqual([]);
    expect((await call('POST', '/bodies', { ids: ['b1'] })).body.docs).toEqual([]);
    expect((await save('b1', 1)).status).toBe(409);
    expect((await call('DELETE', '/b1?rev=1')).status).toBe(409);
    expect((await save('b1', 0)).body.rev).toBe(1);
    expect(db.rows.find((r) => r.user_id === A)).toMatchObject({ rev: 1, deleted: false });
  });

  it('needs a signed-in account', async () => {
    user = null;
    for (const [m, p, b] of [['GET', '/'], ['POST', '/bodies', { ids: ['a'] }], ['PUT', '/a', {}], ['DELETE', '/a?rev=1']] as const) expect((await call(m, p, b)).status).toBe(401);
  });

  it('refuses odd ids, kinds, revisions and content', async () => {
    expect((await save('a.b', 0)).status).toBe(400);
    expect((await save('b1', 0, { a: 1 }, 'Board!')).status).toBe(400);
    expect((await save('b1', -1)).status).toBe(400);
    expect((await save('b1', 0, 'text')).status).toBe(400);
    expect((await call('POST', '/bodies', { ids: [] })).status).toBe(400);
    expect((await call('POST', '/bodies', { ids: Array(21).fill('a') })).status).toBe(400);
    expect((await call('DELETE', '/b1')).status).toBe(400);
    expect(db.rows).toEqual([]);
  });

  it('refuses a document over the size limit and an account over the count, without storing anything', async () => {
    expect((await save('big', 0, { x: 'é'.repeat(MAX_DOC_BYTES / 2) })).body.error.code).toBe('TOO_LARGE');
    db.rows = Array.from({ length: MAX_DOCS }, (_, i) => ({ user_id: A, doc_id: `d${i}`, deleted: false, rev: 1, updated_at: '2026-01-01' }));
    expect((await save('one-more', 0)).body.error.code).toBe('TOO_MANY');
    expect(db.rows).toHaveLength(MAX_DOCS);
  });

  it('answers calmly while the table is not there or storage is off', async () => {
    db.error = { code: 'PGRST205', message: 'missing' };
    expect((await call('GET', '/')).body).toEqual({ ok: false, reason: 'storage_disabled' });
    expect((await save('b1', 0)).body).toEqual({ ok: false, reason: 'storage_disabled' });
    db.error = { code: '57014', message: 'timeout' };
    expect((await call('GET', '/')).status).toBe(503);
    db.error = null;
    db.enabled = false;
    expect((await call('GET', '/')).body.reason).toBe('storage_disabled');
  });
});
