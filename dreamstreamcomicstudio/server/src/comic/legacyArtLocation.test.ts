import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { forgetUnmigrated, isArtLocationFailure, legacyArtScope, migratedArtPaths, referencesUnavailable } from './legacyArtLocation.js';
import { StudioError } from './types.js';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const project = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const img = (id: string, file: string) => `u/${owner}/p/${id}/img/${file}`;
const one = img(project, 'old.webp');

describe('trusted project artwork locations', () => {
  it('admits only the existing project image namespace', () => {
    expect(legacyArtScope(one)).toEqual({ owner, project });
    for (const key of [
      'pub/A/image.webp',
      'library/v1/cover.webp',
      `u/${owner}/tmp/x.webp`,
      one.replace('/img/', '/ref/'),
      one.replace('/img/', '/IMG/'),
      one.replace(owner, owner.toUpperCase()),
      one.replace('old', '../other'),
      img(project, 'draft-v1-00000000-0000-4000-8000-000000000001_w480.webp')
    ])
      expect(legacyArtScope(key)).toBeUndefined();
  });
  it('coalesces in-flight reads and batches many images, caches active locations, and observes an immediate cutover', async () => {
    const keys = Array.from({ length: 80 }, (_, i) => img(project, `image-${i}.webp`));
    let rows: { project_id: string; owner_id: string }[] = [];
    const rpc = vi.fn(() => ({ abortSignal: async () => ({ data: rows, error: null }) }));
    const admin = () => client;
    const client = { rpc } as unknown as SupabaseClient;
    expect((await migratedArtPaths(admin, keys)).size).toBe(0);
    rows = [{ project_id: project, owner_id: owner }];
    const result = await Promise.all([
      migratedArtPaths(admin, keys),
      migratedArtPaths(admin, keys.slice(5)),
      migratedArtPaths(admin, keys.slice(3))
    ]);
    expect(result[0].size).toBe(80);
    expect(result[1].size).toBe(75);
    expect(rpc.mock.calls).toHaveLength(2);
    expect(rpc).toHaveBeenLastCalledWith('comic_private_art_scopes', { p_project_ids: [project] });
    expect((await migratedArtPaths(admin, keys)).size).toBe(80);
    expect(rpc).toHaveBeenCalledTimes(2);
    await expect(migratedArtPaths(admin, [one.replace(owner, project)])).rejects.toMatchObject({ status: 503 });
  });
  it('reads reuse a "not migrated" answer for a minute; writes still ask, and a migrated answer or a 404 ends it', async () => {
    vi.useFakeTimers();
    try {
      let rows: { project_id: string; owner_id: string }[] = [];
      const rpc = vi.fn(() => ({ abortSignal: async () => ({ data: rows, error: null }) }));
      const client = { rpc } as unknown as SupabaseClient;
      const admin = () => client;
      const two = img(project, 'two.webp');
      // Six sequential reads of one unmigrated project: one database call.
      for (let i = 0; i < 6; i += 1) expect(await migratedArtPaths(admin, [i % 2 ? one : two], { forReading: true })).toEqual(new Set());
      expect(rpc).toHaveBeenCalledTimes(1);
      // A write (the default) always asks, and sees a cutover at once…
      rows = [{ project_id: project, owner_id: owner }];
      expect(await migratedArtPaths(admin, [one])).toEqual(new Set([one]));
      expect(rpc).toHaveBeenCalledTimes(2);
      // …which replaces the "not migrated" answer for reads too.
      expect(await migratedArtPaths(admin, [two], { forReading: true })).toEqual(new Set([two]));
      expect(rpc).toHaveBeenCalledTimes(2);

      // Expiry: after a minute a read asks again.
      const other = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const far = img(other, 'far.webp');
      rows = [];
      await migratedArtPaths(admin, [far], { forReading: true });
      await migratedArtPaths(admin, [far], { forReading: true });
      expect(rpc).toHaveBeenCalledTimes(3);
      vi.advanceTimersByTime(60_001);
      await migratedArtPaths(admin, [far], { forReading: true });
      expect(rpc).toHaveBeenCalledTimes(4);
      // A public 404 forgets it: the next read asks.
      forgetUnmigrated(admin, other);
      await migratedArtPaths(admin, [far], { forReading: true });
      expect(rpc).toHaveBeenCalledTimes(5);
    } finally {
      vi.useRealTimers();
    }
  });
  it('a failed lookup is never cached and never reads as "not migrated"', async () => {
    const responses = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { code: '55000' } })
      .mockResolvedValueOnce({ data: [], error: null });
    const client = { rpc: () => ({ abortSignal: responses }) } as unknown as SupabaseClient;
    const failure = await migratedArtPaths(() => client, [one], { forReading: true }).catch((err: unknown) => err);
    expect(isArtLocationFailure(failure)).toBe(true);
    expect(await migratedArtPaths(() => client, [one], { forReading: true })).toEqual(new Set());
    expect(responses).toHaveBeenCalledTimes(2);
  });
  it('names a location failure and says plainly that nothing was spent', () => {
    expect(isArtLocationFailure(new StudioError('NOT_AVAILABLE', 'x', { status: 503 }))).toBe(true);
    expect(isArtLocationFailure(new StudioError('NOT_FOUND', 'x', { status: 404 }))).toBe(false);
    expect(isArtLocationFailure(new Error('x'))).toBe(false);
    expect(referencesUnavailable('page')).toMatchObject({ code: 'NOT_AVAILABLE', retryable: true, userMessage: "Couldn't load the references for this page. Nothing was spent — try again." });
    expect(referencesUnavailable('cover').userMessage).toBe("Couldn't load the references for the cover. Nothing was spent — try again.");
    expect(referencesUnavailable('sheet').userMessage).toBe("Couldn't load the references for this drawing. Nothing was spent — try again.");
  });
  it('limits each database read to 128 distinct projects', async () => {
    const projects = Array.from({ length: 132 }, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
    const rpc = vi.fn((_name: string, { p_project_ids }: { p_project_ids: string[] }) => ({
      abortSignal: async () => ({ data: p_project_ids.map((project_id) => ({ project_id, owner_id: owner })), error: null })
    }));
    const client = { rpc } as unknown as SupabaseClient;
    expect(
      (
        await migratedArtPaths(
          () => client,
          projects.map((p) => img(p, 'art.webp'))
        )
      ).size
    ).toBe(132);
    expect(rpc.mock.calls.map(([, args]) => args.p_project_ids.length)).toEqual([128, 4]);
  });
  it('checks an expired positive location again and refuses an unverifiable result', async () => {
    vi.useFakeTimers();
    try {
      const responses = vi
        .fn()
        .mockResolvedValueOnce({ data: [{ project_id: project, owner_id: owner }], error: null })
        .mockResolvedValueOnce({ data: null, error: { code: '503' } });
      const client = { rpc: () => ({ abortSignal: responses }) } as unknown as SupabaseClient;
      expect(await migratedArtPaths(() => client, [one])).toEqual(new Set([one]));
      vi.advanceTimersByTime(60_001);
      await expect(migratedArtPaths(() => client, [one])).rejects.toMatchObject({ status: 503 });
      expect(responses).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('refuses ambiguous database failures, unrelated rows or invalid owner metadata', async () => {
    for (const response of [
      { data: null, error: { code: '503' } },
      { data: {}, error: null },
      { data: [{ project_id: owner, owner_id: owner }], error: null },
      { data: [{ project_id: project, owner_id: 'no-owner' }], error: null }
    ]) {
      const admin = () => ({ rpc: () => ({ abortSignal: async () => response }) }) as unknown as SupabaseClient;
      await expect(migratedArtPaths(admin, [one])).rejects.toMatchObject({ status: 503 });
      expect(await migratedArtPaths(admin, ['library/v1/x.webp'])).toEqual(new Set());
    }
  });
});
