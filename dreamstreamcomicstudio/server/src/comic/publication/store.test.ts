// @vitest-environment node
// P2-PUBLIC-PAYLOAD: the Supabase publication store mirrors the frozen publish-time rating onto
// projects.content_rating (service role; the gallery's "Kids-friendly (G/PG)" filter reads it).
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { ComicDoc } from '../../../../shared/comic/doc.js';
import { __resetReleaseProbe, createMemoryPublicationStore, createSupabasePublicationStore, mirrorState, RELEASE_PROBE_RETRY_MS, releaseColumnProbe, rowFromDb, rowToDb, type MirrorArgs } from './store.js';

interface Update {
  table: string;
  patch: Record<string, unknown>;
  filters: [string, unknown][];
}

/** A tiny PostgREST stand-in: select → { state: {} }; update → the scripted error (or none). */
function fakeAdmin(script: { updateError?: (patch: Record<string, unknown>) => { code: string; message: string } | null } = {}) {
  const updates: Update[] = [];
  const client = {
    from(table: string) {
      return {
        select() {
          const q = { eq: () => q, maybeSingle: async () => ({ data: { state: { shareSlug: 'old' } }, error: null }) };
          return q;
        },
        update(patch: Record<string, unknown>) {
          const entry: Update = { table, patch: { ...patch }, filters: [] };
          updates.push(entry);
          const error = script.updateError?.(patch) ?? null;
          const q = {
            eq: (col: string, v: unknown) => (entry.filters.push([col, v]), q),
            then: (ok: (v: { error: unknown }) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve({ error }).then(ok, bad)
          };
          return q;
        }
      };
    }
  };
  return { admin: () => client as unknown as SupabaseClient, updates };
}

const base: MirrorArgs = { projectId: 'p-1', userId: 'u-1', isPublic: true, shareSlug: 'Ab3dEf6hIj9kLm2nP', publicCover: 'pub/K/cover.webp', publishedAt: 1, listing: { name: 'Spice Run', overview: 'Blurb' } };

describe('mirrorProject → projects.content_rating', () => {
  it('writes the publish-time rating, owner-scoped, alongside the listing mirror', async () => {
    const { admin, updates } = fakeAdmin();
    await createSupabasePublicationStore({ admin }).mirrorProject({ ...base, contentRating: 'PG' });
    expect(updates).toHaveLength(1);
    expect(updates[0].table).toBe('projects');
    expect(updates[0].patch).toMatchObject({ is_public: true, content_rating: 'PG', name: 'Spice Run' });
    expect(updates[0].filters).toEqual([
      ['id', 'p-1'],
      ['user_id', 'u-1']
    ]);
  });

  it('null clears it (unpublish); undefined leaves it alone; an unknown value is never written', async () => {
    const { admin, updates } = fakeAdmin();
    const store = createSupabasePublicationStore({ admin });
    await store.mirrorProject({ ...base, isPublic: false, contentRating: null });
    await store.mirrorProject({ ...base });
    await store.mirrorProject({ ...base, contentRating: 'R' as never });
    expect(updates[0].patch.content_rating).toBeNull();
    expect('content_rating' in updates[1].patch).toBe(false);
    expect('content_rating' in updates[2].patch).toBe(false);
  });

  it('before comic_safety.sql adds the column: retries without it, so publishing still mirrors visibility', async () => {
    for (const code of ['PGRST204', '42703']) {
      const { admin, updates } = fakeAdmin({ updateError: (patch) => ('content_rating' in patch ? { code, message: "Could not find the 'content_rating' column" } : null) });
      await expect(createSupabasePublicationStore({ admin }).mirrorProject({ ...base, contentRating: 'G' })).resolves.toBeUndefined();
      expect(updates).toHaveLength(2);
      expect('content_rating' in updates[1].patch).toBe(false);
      expect(updates[1].patch).toMatchObject({ is_public: true, name: 'Spice Run' });
    }
  });

  it('any other database error is an honest 503 (no silent retry)', async () => {
    const { admin, updates } = fakeAdmin({ updateError: () => ({ code: '08006', message: 'connection failure' }) });
    await expect(createSupabasePublicationStore({ admin }).mirrorProject({ ...base, contentRating: 'PG' })).rejects.toMatchObject({ status: 503, code: 'NOT_AVAILABLE' });
    expect(updates).toHaveLength(1);
  });
});

/** A chainable PostgREST stand-in that records every call and answers `result` (or the table's own) at the end of the chain. */
function recordingAdmin(answer: { data: unknown; error: unknown }, byTable: Record<string, { data: unknown; error: unknown }> = {}) {
  const calls: [string, unknown[]][] = [];
  let result = answer;
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'not', 'lt', 'order', 'limit']) chain[m] = (...args: unknown[]) => (calls.push([m, args]), chain);
  chain.maybeSingle = async () => (calls.push(['maybeSingle', []]), result);
  chain.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
  const client = { from: (table: string) => (calls.push(['from', [table]]), (result = byTable[table] ?? answer), chain) };
  return { admin: () => client as unknown as SupabaseClient, calls };
}

/** A PostgREST stand-in for upsert: update → the scripted hit; insert → recorded. */
function fakeUpsertAdmin(existingId: string | null) {
  const inserts: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  const client = {
    from() {
      return {
        update(patch: Record<string, unknown>) {
          updates.push({ ...patch });
          const q = { eq: () => q, select: async () => ({ data: existingId ? [{ id: existingId }] : [], error: null }) };
          return q;
        },
        insert: async (payload: Record<string, unknown>) => {
          inserts.push({ ...payload });
          return { error: null };
        }
      };
    }
  };
  return { admin: () => client as unknown as SupabaseClient, inserts, updates };
}

const MINTED = '3f2a9c6e-1b4d-4e8f-9a0b-5c6d7e8f9a0b';
const liveRow = (id: string) =>
  rowFromDb({ id, project_id: 'p-1', user_id: 'u-1', status: 'live', visibility: 'unlisted', slug: 'Ab3dEf6hIj9kLm2nP', asset_key: 'K'.repeat(22), languages: ['en'], snapshot: { id }, card: { v: 1 }, published_rev: 1, safety: {}, published_at: '2026-10-29T00:00:00Z', updated_at: '2026-10-29T00:00:00Z' });

describe('upsert keeps the publish-minted row id (the snapshot’s doc.id)', () => {
  it('a first row is inserted WITH the minted uuid; an update never sends id', async () => {
    const first = fakeUpsertAdmin(null);
    await createSupabasePublicationStore({ admin: first.admin }).upsert(liveRow(MINTED));
    expect(first.updates).toHaveLength(1);
    expect(first.updates[0]).not.toHaveProperty('id');
    expect(first.inserts).toHaveLength(1);
    expect(first.inserts[0].id).toBe(MINTED);
    expect(first.inserts[0]).toMatchObject({ project_id: 'p-1', user_id: 'u-1', slug: 'Ab3dEf6hIj9kLm2nP' });

    const later = fakeUpsertAdmin(MINTED);
    await createSupabasePublicationStore({ admin: later.admin }).upsert(liveRow(MINTED));
    expect(later.inserts).toHaveLength(0);
    expect(later.updates[0]).not.toHaveProperty('id');
  });

  it('an id that is not a uuid is never sent (the column default mints one, as before)', async () => {
    const first = fakeUpsertAdmin(null);
    await createSupabasePublicationStore({ admin: first.admin }).upsert(liveRow('pub-1'));
    expect(first.inserts).toHaveLength(1);
    expect(first.inserts[0]).not.toHaveProperty('id');
  });
});

describe('moderation maintenance reads (L11)', () => {
  const KEYS = ['Ab3dEf6hIj9kLm2nOp5qRs', 'Zb3dEf6hIj9kLm2nOp5qRs', 'Yb3dEf6hIj9kLm2nOp5qRs'];
  const suspendedRows = { data: [{ asset_key: KEYS[0], user_id: 'u-1' }, { asset_key: '../etc', user_id: 'u-1' }, { asset_key: null, user_id: 'u-1' }, { asset_key: KEYS[1], user_id: 'u-2' }, { asset_key: KEYS[2], user_id: 'u-3' }], error: null };

  it('suspendedKeys: suspended rows past the grace period, newest first, well-formed keys only', async () => {
    const { admin, calls } = recordingAdmin(suspendedRows, { account_deletions: { data: [], error: null } });
    const keys = await createSupabasePublicationStore({ admin }).suspendedKeys!(2, Date.UTC(2026, 9, 22));
    expect(keys).toEqual([KEYS[0], KEYS[1]]);
    // Who asked to go is read first: somebody who keeps the account between the two reads still counts as leaving.
    expect(calls).toEqual([
      ['from', ['account_deletions']],
      ['select', ['user_id']],
      ['limit', [1000]],
      ['from', ['comic_publications']],
      ['select', ['asset_key, user_id']],
      ['eq', ['status', 'suspended']],
      ['not', ['asset_key', 'is', null]],
      ['lt', ['updated_at', '2026-10-22T00:00:00.000Z']],
      ['order', ['updated_at', { ascending: false }]],
      ['limit', [1000]]
    ]);
    const failing = recordingAdmin({ data: null, error: { code: '08006' } });
    await expect(createSupabasePublicationStore({ admin: failing.admin }).suspendedKeys!(50, 1)).resolves.toEqual([]);
  });

  it('suspendedKeys leaves out accounts that asked to be deleted, and lists nothing when it can’t tell who did', async () => {
    const scan = (asked: { data: unknown; error: unknown }) =>
      createSupabasePublicationStore({ admin: recordingAdmin(suspendedRows, { account_deletions: asked }).admin }).suspendedKeys!(50, 1);
    await expect(scan({ data: [{ user_id: 'u-1' }, { user_id: 'u-3' }], error: null })).resolves.toEqual([KEYS[1]]);
    // Before account_deletion.sql is applied nobody can have asked.
    await expect(scan({ data: null, error: { code: 'PGRST205' } })).resolves.toEqual(KEYS);
    await expect(scan({ data: null, error: { code: '08006' } })).resolves.toEqual([]);
    await expect(scan({ data: Array.from({ length: 1000 }, (_, i) => ({ user_id: `x-${i}` })), error: null })).resolves.toEqual([]);
  });

  it('getByProject reads one row by project id (service role), missing table → null', async () => {
    const row = { id: 'x', project_id: 'p-1', user_id: 'u-1', status: 'suspended', visibility: 'public', slug: 'Ab3dEf6hIj9kLm2nP', asset_key: 'Ab3dEf6hIj9kLm2nOp5qRs', languages: ['en'], snapshot: null, card: {}, safety: {} };
    const { admin, calls } = recordingAdmin({ data: row, error: null });
    const got = await createSupabasePublicationStore({ admin }).getByProject!('p-1');
    expect(got).toMatchObject({ projectId: 'p-1', userId: 'u-1', status: 'suspended', assetKey: 'Ab3dEf6hIj9kLm2nOp5qRs' });
    expect(calls.filter(([m]) => m === 'eq')).toEqual([['eq', ['project_id', 'p-1']]]);
    const missing = recordingAdmin({ data: null, error: { code: '42P01' } });
    await expect(createSupabasePublicationStore({ admin: missing.admin }).getByProject!('p-1')).resolves.toBeNull();
  });
});

// ── P2-GATE follow-ups: owner-written listing images, jsonb-safe writes ─────────────────────────
describe('mirrorState: a public v4 listing row never carries owner-written image URLs (S4)', () => {
  const ownerWritten = () => ({
    studioVersion: 4,
    shareSlug: 'old',
    coverImageId: 'u/u-1/p/p-1/img/draft-cover.webp',
    coverImageUrl: 'https://x.test/owner-picked.jpg',
    panels: [{ id: 'p1', imageUrl: 'https://x.test/panel.jpg', imageId: 'u/u-1/p/p-1/img/panel.webp' }],
    styleVariants: [{ id: 's1', imageUrl: 'https://x.test/style.jpg', imageId: 'u/u-1/p/p-1/img/style.webp' }],
    stylePrompt: 'private spec',
    overview: 'live draft text'
  });

  it('going public: the cover is the opaque published copy only; coverImageUrl, panels and styleVariants are gone', () => {
    const state = mirrorState(ownerWritten(), { isPublic: true, shareSlug: 'Ab3dEf6hIj9kLm2nP', publicCover: 'pub/Ab3dEf6hIj9kLm2nOp5qRs/cover-0123456789ab.webp', publishedAt: 5, listing: { name: 'Spice Run', overview: 'Published blurb' } });
    expect(state).toMatchObject({ coverImageId: 'pub/Ab3dEf6hIj9kLm2nOp5qRs/cover-0123456789ab.webp', panels: [], styleVariants: [], stylePrompt: '', overview: 'Published blurb', studioVersion: 4 });
    expect('coverImageUrl' in state).toBe(false);
    // Nothing a public reader could sign or show is left besides the published copy.
    expect(JSON.stringify(state)).not.toMatch(/x\.test|draft-cover|panel\.webp|style\.webp/);
  });

  it('going public writes the published card facts over the live ones; facts the snapshot lacks go; no facts leaves them', () => {
    const live = { ...ownerWritten(), styleCategory: 'Live restyle', styleAspectRatio: '16:9', studioPages: 6, studioRendered: 2 };
    const pub = { isPublic: true, shareSlug: 'Ab3dEf6hIj9kLm2nP', publicCover: null, publishedAt: 5 };
    expect(mirrorState(live, { ...pub, listing: { name: 'Spice Run', overview: 'Blurb', facts: { styleCategory: 'Ligne claire', styleAspectRatio: '2:3', studioPages: 4, studioRendered: 4 } } }))
      .toMatchObject({ styleCategory: 'Ligne claire', styleAspectRatio: '2:3', studioPages: 4, studioRendered: 4 });
    expect('styleAspectRatio' in mirrorState(live, { ...pub, listing: { name: 'x', overview: '', facts: { styleCategory: '', studioPages: 1, studioRendered: 1 } } })).toBe(false);
    expect(mirrorState(live, { ...pub, listing: { name: 'x', overview: '' } })).toMatchObject({ styleCategory: 'Live restyle', studioPages: 6 });
    // Leaving public never writes them (the doc mirror follows the live doc again).
    expect(mirrorState(live, { ...pub, isPublic: false, listing: { name: 'x', overview: '', facts: { styleCategory: 'Ligne claire', studioPages: 4, studioRendered: 4 } } }))
      .toMatchObject({ styleCategory: 'Live restyle', studioPages: 6, studioRendered: 2 });
  });

  it('the memory store applies the same rule; leaving public never touches the owner’s private state', async () => {
    const store = createMemoryPublicationStore();
    store.seedProject('p-1', 'u-1');
    store.projects.get('p-1')!.state = ownerWritten();
    await store.mirrorProject({ ...base, publicCover: 'pub/Ab3dEf6hIj9kLm2nOp5qRs/cover-0123456789ab.webp' });
    const pub = store.projects.get('p-1')!.state;
    expect(pub.panels).toEqual([]);
    expect(pub.styleVariants).toEqual([]);
    expect('coverImageUrl' in pub).toBe(false);
    store.projects.get('p-1')!.state = ownerWritten();
    await store.mirrorProject({ ...base, isPublic: false, shareSlug: null, publicCover: null, listing: undefined });
    expect(store.projects.get('p-1')!.state).toMatchObject({ coverImageUrl: 'https://x.test/owner-picked.jpg', panels: [{ id: 'p1' }], styleVariants: [{ id: 's1' }] });
  });
});

/** PostgREST stand-in for upsert: update(...).eq().eq().select() finds no row, so insert(payload) runs. */
function writeAdmin() {
  const writes: { kind: 'update' | 'insert'; table: string; payload: Record<string, unknown> }[] = [];
  const client = {
    from(table: string) {
      return {
        update(payload: Record<string, unknown>) {
          writes.push({ kind: 'update', table, payload });
          const q = { eq: () => q, select: async () => ({ data: [], error: null }), then: (ok: (v: { error: unknown }) => unknown) => Promise.resolve({ error: null }).then(ok) };
          return q;
        },
        insert: async (payload: Record<string, unknown>) => (writes.push({ kind: 'insert', table, payload }), { error: null }),
        select() {
          const q = { eq: () => q, maybeSingle: async () => ({ data: { state: { panels: [{ imageUrl: 'https://x.test/\u0000p.jpg' }] } }, error: null }) };
          return q;
        }
      };
    }
  };
  return { admin: () => client as unknown as SupabaseClient, writes };
}

describe('jsonb-safe publication writes (P2-GATE L5)', () => {
  const BAD = /[\u0000]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

  it('upsert: a NUL or half an emoji anywhere in the snapshot, card or settings never reaches Postgres (and whole emoji survive)', async () => {
    const row = rowFromDb({ id: 'x', project_id: 'p-1', user_id: 'u-1', status: 'live', visibility: 'unlisted', slug: 'Ab3dEf6hIj9kLm2nP', asset_key: 'Ab3dEf6hIj9kLm2nOp5qRs', languages: ['en'], card: {}, safety: {} });
    const snapshot = { id: 'p-1', brief: { title: 'Spice\u0000 Run \uD83C', logline: 'A fox 🦊 races\uDC00' }, pages: [{ id: 'pg_1', panels: [{ lines: [{ text: 'Run!\u0000' }] }] }], ['k\uD800ey']: 1 } as unknown as ComicDoc;
    const { admin, writes } = writeAdmin();
    await createSupabasePublicationStore({ admin }).upsert({ ...row, snapshot, card: { title: 'Spice\u0000 Run', alt: 'cover \uDBFF' } as never, safety: { note: 'x\u0000' } });
    expect(writes.map((w) => w.kind)).toEqual(['update', 'insert']);
    for (const w of writes) {
      const json = JSON.stringify(w.payload);
      expect(BAD.test(JSON.parse(json).snapshot.brief.title)).toBe(false);
      expect(json).not.toMatch(/\\u0000|\\ud8[0-9a-f]{2}(?!\\udc)|\\udbff/i);
      expect((w.payload.snapshot as ComicDoc).brief.logline).toContain('🦊');
      expect((w.payload.snapshot as ComicDoc).pages[0].panels[0].lines[0].text).toBe('Run!');
    }
    // The caller's row is never mutated (copy-on-write).
    expect(snapshot.brief.title).toBe('Spice\u0000 Run \uD83C');
  });

  it('mirrorProject: the listing name, blurb and existing state are jsonb-safe too', async () => {
    const { admin, writes } = writeAdmin();
    await createSupabasePublicationStore({ admin }).mirrorProject({ ...base, isPublic: false, listing: undefined });
    await createSupabasePublicationStore({ admin }).mirrorProject({ ...base, listing: { name: 'Spice\u0000 Run \uD83C', overview: 'Blurb\uDC00 🦊' } });
    for (const w of writes) expect(JSON.stringify(w.payload)).not.toMatch(/\\u0000|\\ud8[0-9a-f]{2}(?!\\udc)|\\udc00/i);
    expect(writes[1].payload).toMatchObject({ name: 'Spice Run �' });
    expect((writes[1].payload.state as Record<string, unknown>).overview).toBe('Blurb� 🦊');
  });
});

describe('PUB-5: the release time on the row, the listing mirror and the column probe', () => {
  it('the column is named only when a write says (a schedule or clearing one), so a server without it never names it', () => {
    const base = rowFromDb({ project_id: 'p-1', user_id: 'u-1', status: 'unpublished', visibility: 'unlisted', languages: ['en'] });
    expect(rowToDb(base)).not.toHaveProperty('release_at');
    expect(rowToDb({ ...base, releaseAt: Date.UTC(2026, 11, 18, 18) }).release_at).toBe('2026-12-18T18:00:00.000Z');
    expect(rowToDb({ ...base, releaseAt: null })).toHaveProperty('release_at', null);
  });

  it('the mirror sets state.releaseAt for a live link only, and removes it (or a forged one) otherwise', () => {
    const at = Date.UTC(2026, 11, 18, 18);
    const m = { isPublic: true, shareSlug: 'Ab3dEf6hIj9kLm2nP', publicCover: null, publishedAt: 1 };
    expect(mirrorState({}, { ...m, releaseAt: at }).releaseAt).toBe(at);
    expect(mirrorState({ releaseAt: at }, { ...m, releaseAt: null })).not.toHaveProperty('releaseAt');
    expect(mirrorState({ releaseAt: at }, m)).not.toHaveProperty('releaseAt');
    expect(mirrorState({}, { ...m, shareSlug: null, releaseAt: at })).not.toHaveProperty('releaseAt');
    expect(mirrorState({}, { ...m, releaseAt: 'friday' as never })).not.toHaveProperty('releaseAt');
  });

  it('the probe keeps a yes, asks again after a no only once the retry time has passed, and never throws', async () => {
    let calls = 0;
    let answer: { error: unknown } = { error: { code: '42703', message: 'column comic_publications.release_at does not exist' } };
    const admin = (() => ({ from: () => ({ select: () => ({ limit: async () => (calls++, answer) }) }) })) as unknown as () => SupabaseClient;
    let now = 1_000;
    __resetReleaseProbe();
    expect(await releaseColumnProbe(admin, () => now)).toBe(false);
    answer = { error: null };
    expect(await releaseColumnProbe(admin, () => now)).toBe(false); // the no is kept for a while
    expect(calls).toBe(1);
    now += RELEASE_PROBE_RETRY_MS;
    expect(await releaseColumnProbe(admin, () => now)).toBe(true);
    answer = { error: { code: '42703' } };
    now += 10 * RELEASE_PROBE_RETRY_MS;
    expect(await releaseColumnProbe(admin, () => now)).toBe(true); // a yes is kept for the process
    expect(calls).toBe(2);
    __resetReleaseProbe();
    const broken = (() => { throw new Error('no client'); }) as unknown as () => SupabaseClient;
    expect(await releaseColumnProbe(broken, () => now)).toBe(false);
    __resetReleaseProbe();
  });

  it('the memory RPC keeps a release written once until a write names it again', async () => {
    const store = createMemoryPublicationStore();
    const at = Date.UTC(2026, 11, 18, 18);
    const row = { ...rowFromDb({ project_id: 'p-1', user_id: 'u-1', status: 'unpublished', visibility: 'unlisted', languages: ['en'] }) };
    await store.upsert({ ...row, releaseAt: at });
    await store.upsert({ ...row });
    expect(store.rows.get('p-1')!.releaseAt).toBe(at);
    await store.upsert({ ...row, releaseAt: null });
    expect(store.rows.get('p-1')!.releaseAt).toBeNull();
  });
});
