// Migrated artwork retains the exact keys used by history, model references and publication fingerprints.
// Only the service-owned cutover record chooses its physical location.
import type { SupabaseClient } from '@supabase/supabase-js';
import { legacyArtScope } from '../../../shared/comic/imagePaths.js';
export { legacyArtScope } from '../../../shared/comic/imagePaths.js';
import { StudioError } from './types.js';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_RE = new RegExp('^' + UUID + '$', 'i');
const SCOPE_BATCH = 128;
const CACHE_LIMIT = 512;
const CACHE_MS = 60_000;
type Scope = { owner: string; project: string };
type Locations = Map<string, string>;
type Cache = {
  active: Map<string, { owner: string; until: number }>;
  /** Projects a lookup found not migrated, until when a read may reuse that answer. */
  inactive: Map<string, number>;
  pending: Map<string, Promise<Locations>>;
};

const unavailable = () =>
  new StudioError('NOT_AVAILABLE', 'Artwork storage could not be verified. Please try again.', { status: 503, retryable: true });
const caches = new WeakMap<SupabaseClient, Cache>();
const trim = (map: Map<string, unknown>) => {
  while (map.size > CACHE_LIMIT) map.delete(map.keys().next().value!);
};

/** A location that could not be verified (a database error, the 5 s timeout, an inconsistent scope): retry, never "missing". */
export const isArtLocationFailure = (err: unknown): boolean => err instanceof StudioError && err.code === 'NOT_AVAILABLE';

/**
 * What a drawing says when its references' locations can't be verified. It stops before anything is reserved, so a
 * paid page is never drawn off-model because a lookup hiccupped; trying again is the fix.
 */
export const referencesUnavailable = (target: string, cause?: unknown): StudioError =>
  new StudioError(
    'NOT_AVAILABLE',
    `Couldn't load the references for ${target === 'page' ? 'this page' : target === 'cover' ? 'the cover' : 'this drawing'}. Nothing was spent — try again.`,
    { status: 503, retryable: true, ...(cause !== undefined ? { cause } : {}) }
  );

async function loadOwners(db: SupabaseClient, ids: string[], cache: Cache): Promise<Locations> {
  try {
    const { data, error } = await db.rpc('comic_private_art_scopes', { p_project_ids: ids }).abortSignal(AbortSignal.timeout(5000));
    if (error || !Array.isArray(data)) throw unavailable();
    const owners: Locations = new Map();
    for (const row of data) {
      if (!row || !ids.includes(row.project_id) || !UUID_RE.test(row.owner_id) || owners.has(row.project_id)) throw unavailable();
      owners.set(row.project_id, row.owner_id);
    }
    const until = Date.now() + CACHE_MS;
    // A migrated answer is the cutover, observed: it replaces any "not migrated" one at once.
    for (const [project, owner] of owners) {
      cache.active.set(project, { owner, until });
      cache.inactive.delete(project);
    }
    for (const project of ids) {
      if (owners.has(project)) continue;
      cache.inactive.delete(project);
      cache.inactive.set(project, until);
    }
    trim(cache.active);
    trim(cache.inactive);
    return owners;
  } catch {
    throw unavailable();
  }
}

/**
 * Forget that a project was found not migrated (a public read of its artwork came back 404: it may have been cut
 * over since), so the next lookup asks the database.
 */
export function forgetUnmigrated(admin: () => SupabaseClient, project: string): void {
  caches.get(admin())?.inactive.delete(project);
}

/**
 * One query per batch of distinct project IDs, coalesced across concurrent requests. A migrated location is cached for
 * a minute. A "not migrated" answer is reused for a minute only by reads (`forReading`), whose bytes are identical in
 * either bucket while a cutover keeps both copies; writes, signing and routes always ask, so they see a cutover at once.
 * A migrated answer from any lookup replaces the "not migrated" one, and `forgetUnmigrated` drops it.
 */
export async function migratedArtPaths(admin: () => SupabaseClient, paths: readonly string[], opts: { forReading?: boolean } = {}): Promise<Set<string>> {
  const scoped = new Map<string, Scope>();
  for (const path of paths) {
    const scope = legacyArtScope(path);
    if (scope) scoped.set(path, scope);
  }
  const result = new Set<string>();
  if (!scoped.size) return result;
  const db = admin();
  let cache = caches.get(db);
  if (!cache) {
    cache = { active: new Map(), inactive: new Map(), pending: new Map() };
    caches.set(db, cache);
  }
  const owners: Locations = new Map();
  const pending = new Set<Promise<Locations>>();
  const missing: string[] = [];
  for (const project of new Set([...scoped.values()].map((scope) => scope.project))) {
    const cached = cache.active.get(project);
    if (cached && cached.until > Date.now()) {
      owners.set(project, cached.owner);
      continue;
    }
    cache.active.delete(project);
    const unmigratedUntil = cache.inactive.get(project);
    if (opts.forReading && unmigratedUntil !== undefined && unmigratedUntil > Date.now()) continue;
    const ongoing = cache.pending.get(project);
    if (ongoing) pending.add(ongoing);
    else missing.push(project);
  }
  for (let i = 0; i < missing.length; i += SCOPE_BATCH) {
    const ids = missing.slice(i, i + SCOPE_BATCH);
    const batch = loadOwners(db, ids, cache);
    for (const id of ids) if (cache.pending.size < CACHE_LIMIT) cache.pending.set(id, batch);
    try {
      for (const [project, owner] of await batch) owners.set(project, owner);
    } finally {
      for (const id of ids) if (cache.pending.get(id) === batch) cache.pending.delete(id);
    }
  }
  for (const values of await Promise.all(pending)) for (const [project, owner] of values) owners.set(project, owner);
  for (const [path, scope] of scoped) {
    const activeOwner = owners.get(scope.project);
    if (activeOwner && activeOwner !== scope.owner) throw unavailable();
    if (activeOwner) result.add(path);
  }
  return result;
}
