// @vitest-environment node
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetEditionKeysForTests,
  EDITION_KEYS_TTL_MS,
  editionFolder,
  protectedEditionKeys,
  pubKeyOf,
  spareEditionArtwork
} from './protectedKeys.js';
import { STORAGE_OP_TIMEOUT_MS } from '../storageTimeout.js';

const LIVE = 'LiveEditionKey00000001';
const CHECKED = 'CheckedEditionKey00001';
const WITHDRAWN = 'WithdrawnEditionKey001';
const MEMBER = 'MemberPublicationKey01';

/** studio_original_editions behind a fake service client; `answer` decides each read. */
function editionsDb(rows: unknown[] = [
  { asset_key: LIVE, status: 'live' },
  { asset_key: CHECKED, status: 'checked' },
  { asset_key: WITHDRAWN, status: 'withdrawn' }
]) {
  const reads: string[] = [];
  let answer: () => Promise<{ data: unknown; error: unknown }> = async () => ({ data: rows, error: null });
  const client = {
    from: (table: string) => ({
      select: (columns: string) => {
        reads.push(`${table}:${columns}`);
        return answer();
      }
    })
  };
  const admin = () => client as unknown as SupabaseClient;
  return { admin, reads, answer: (next: typeof answer) => (answer = next) };
}

let now = 1_000_000;
beforeEach(() => {
  now = 1_000_000;
  __resetEditionKeysForTests(() => now);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  __resetEditionKeysForTests();
  vi.restoreAllMocks();
});

describe('protected Studio Original keys', () => {
  it('protects every edition, a withdrawn one and an unknown status included', async () => {
    const db = editionsDb([
      { asset_key: LIVE, status: 'live' },
      { asset_key: CHECKED, status: 'staging' },
      { asset_key: 'UnknownStatusKey000001', status: 'paused-by-hand' },
      { asset_key: 'NoStatusKey00000000001' },
      { asset_key: WITHDRAWN, status: 'withdrawn' },
      { asset_key: '../escape', status: 'live' },
      null
    ]);
    const keys = await protectedEditionKeys(db.admin);
    // A withdrawn edition's snapshot and card still name its folder, and the database guard spares every row too.
    expect([...(keys ?? [])].sort()).toEqual([CHECKED, LIVE, 'NoStatusKey00000000001', 'UnknownStatusKey000001', WITHDRAWN].sort());
    expect(db.reads).toEqual(['studio_original_editions:asset_key']);
  });

  it('reads once for calls in flight and within a minute, and again after it', async () => {
    const db = editionsDb();
    const [a, b] = await Promise.all([protectedEditionKeys(db.admin), protectedEditionKeys(db.admin)]);
    expect(a).toBe(b);
    now += EDITION_KEYS_TTL_MS - 1;
    await protectedEditionKeys(db.admin);
    expect(db.reads).toHaveLength(1);
    now += 1;
    await protectedEditionKeys(db.admin);
    expect(db.reads).toHaveLength(2);
  });

  it('answers null on any failure, a missing table included, and never reuses a failed read', async () => {
    const db = editionsDb();
    for (const failure of [
      async () => ({ data: null, error: { code: '42P01' } }),
      async () => ({ data: null, error: { code: 'PGRST205' } }),
      async () => ({ data: null, error: { code: '57014' } }),
      async () => ({ data: { not: 'rows' }, error: null }),
      async () => {
        throw new Error('network');
      }
    ]) {
      db.answer(failure);
      expect(await protectedEditionKeys(db.admin)).toBeNull();
    }
    db.answer(async () => ({ data: [{ asset_key: LIVE, status: 'live' }], error: null }));
    expect([...((await protectedEditionKeys(db.admin)) ?? [])]).toEqual([LIVE]);
    // A good read that has expired is not served once a later read fails: fail closed.
    now += EDITION_KEYS_TTL_MS;
    db.answer(async () => ({ data: null, error: { code: '08006' } }));
    expect(await protectedEditionKeys(db.admin)).toBeNull();
  });

  it('a read that never answers times out as unreadable: callers in flight share it, and it is never reused', async () => {
    vi.useFakeTimers();
    const db = editionsDb();
    let answerLate: (value: { data: unknown; error: unknown }) => void = () => undefined;
    db.answer(() => new Promise((resolve) => (answerLate = resolve)));
    const first = protectedEditionKeys(db.admin);
    const second = protectedEditionKeys(db.admin);
    const folder = editionFolder(LIVE, db.admin);
    await vi.advanceTimersByTimeAsync(STORAGE_OP_TIMEOUT_MS - 1);
    expect(db.reads).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toBeNull();
    expect(await second).toBeNull();
    expect(await folder).toBe('unknown');
    // The late answer is dropped: the next call reads again, and nothing under pub/ goes while it hangs.
    answerLate({ data: [{ asset_key: LIVE, status: 'live' }], error: null });
    db.answer(async () => ({ data: [{ asset_key: CHECKED, status: 'checked' }], error: null }));
    expect([...((await protectedEditionKeys(db.admin)) ?? [])]).toEqual([CHECKED]);
    expect(db.reads).toHaveLength(2);
  });

  it('a client that cannot even be built is a failure too', async () => {
    const admin = () => {
      throw new Error('Missing service role key');
    };
    expect(await protectedEditionKeys(admin as unknown as () => SupabaseClient)).toBeNull();
    expect(await editionFolder(LIVE, admin as unknown as () => SupabaseClient)).toBe('unknown');
  });
});

describe('sparing an edition’s artwork', () => {
  it('names the key of a pub/<key>/ path only', () => {
    expect(pubKeyOf(`pub/${LIVE}/cover-0123456789ab.webp`)).toBe(LIVE);
    expect(pubKeyOf('pub/cover.webp')).toBeNull();
    expect(pubKeyOf(`u/user/p/proj/img/${LIVE}.webp`)).toBeNull();
  });

  it('keeps edition files, a withdrawn one’s included, lets member copies and other lanes go, and reads nothing without a pub/ path', async () => {
    const db = editionsDb();
    const lane = 'u/11111111-1111-4111-8111-111111111111/p/proj/img/a.webp';
    expect(await spareEditionArtwork([lane], 'remove', db.admin)).toEqual({ allowed: [lane], edition: 0, unchecked: 0 });
    expect(db.reads).toEqual([]);
    const paths = [`pub/${LIVE}/p1-0123456789ab.webp`, `pub/${CHECKED}/og-en-0123456789ab.jpg`, `pub/${WITHDRAWN}/p1.webp`, `pub/${MEMBER}/p1.webp`, lane];
    expect(await spareEditionArtwork(paths, 'remove', db.admin)).toEqual({
      allowed: [`pub/${MEMBER}/p1.webp`, lane],
      edition: 3,
      unchecked: 0
    });
    expect(await editionFolder(LIVE, db.admin)).toBe('protected');
    expect(await editionFolder(WITHDRAWN, db.admin)).toBe('protected');
    expect(await editionFolder(MEMBER, db.admin)).toBe('free');
  });

  it('keeps every pub/ path while the editions cannot be read', async () => {
    const db = editionsDb();
    db.answer(async () => ({ data: null, error: { code: '42501' } }));
    const lane = 'u/11111111-1111-4111-8111-111111111111/p/proj/img/a.webp';
    expect(await spareEditionArtwork([`pub/${MEMBER}/p1.webp`, 'pub/loose.webp', lane], 'remove', db.admin)).toEqual({
      allowed: [lane],
      edition: 0,
      unchecked: 2
    });
    expect(await editionFolder(MEMBER, db.admin)).toBe('unknown');
  });
});
