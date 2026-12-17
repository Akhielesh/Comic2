// The Studio Originals' public artwork lives under comic-assets/pub/<asset_key>/, like a member publication's
// copies, but an edition has no comic_publications row: nothing that reasons from that table can tell its folder
// from an orphan. Every deletion under pub/ asks this module first (assets.ts removeObjects and removePrefix, the
// publication orphan sweep through its store, the account purge), and it fails closed: when the editions can't be
// read, nothing under pub/ is deleted. Every edition row is protected, whatever its status: a withdrawn edition's
// snapshot and card still name its folder, and the database guard (sql/studio_original_orphan_guard.sql) spares
// every row too.

import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '../../lib/logger.js';
import { getSupabaseAdmin } from '../../services/supabase.js';
import { STORAGE_OP_TIMEOUT_MS, withTimeout } from '../storageTimeout.js';

/** How long one read of the protected keys is reused. */
export const EDITION_KEYS_TTL_MS = 60_000;

const KEY_RE = /^[A-Za-z0-9]{22}$/;

type Admin = () => SupabaseClient;
export type EditionKeys = ReadonlySet<string>;

interface Cache {
  at: number;
  keys: EditionKeys | null;
  pending: Promise<EditionKeys | null> | null;
}

/** One cache per database client (production has one: getSupabaseAdmin). */
let caches = new WeakMap<Admin, Cache>();
let clock: () => number = () => Date.now();

const codeOf = (err: unknown): string =>
  (err as { timeout?: unknown } | null)?.timeout === true ? 'timeout' : String((err as { code?: unknown } | null)?.code ?? '').slice(0, 16);

/** The asset key of every edition, whatever its status. null on any failure, a read that outlasts its time included. */
async function readKeys(admin: Admin): Promise<EditionKeys | null> {
  try {
    const { data, error } = await withTimeout(
      admin().from('studio_original_editions').select('asset_key'),
      STORAGE_OP_TIMEOUT_MS,
      'Studio Original keys read'
    );
    if (error || !Array.isArray(data)) {
      // A missing table is a failure too: on a server that can't see the editions, nothing under pub/ is deleted.
      logger.warn('studio_original_keys_unreadable', { code: codeOf(error) });
      return null;
    }
    const keys = new Set<string>();
    for (const row of data as Array<Record<string, unknown> | null>) {
      const key = row?.asset_key;
      if (typeof key === 'string' && KEY_RE.test(key)) keys.add(key);
    }
    return keys;
  } catch (err) {
    logger.warn('studio_original_keys_unreadable', { code: codeOf(err) });
    return null;
  }
}

/**
 * The asset keys whose pub/ folders must never be deleted: every Studio Original edition, withdrawn ones included.
 * Reused for EDITION_KEYS_TTL_MS, one read in flight (at most STORAGE_OP_TIMEOUT_MS); a failed or timed-out read is
 * never reused. null when they can't be read.
 */
export function protectedEditionKeys(admin: Admin = getSupabaseAdmin): Promise<EditionKeys | null> {
  let cache = caches.get(admin);
  if (!cache) {
    cache = { at: 0, keys: null, pending: null };
    caches.set(admin, cache);
  }
  const entry = cache;
  if (entry.keys && clock() - entry.at < EDITION_KEYS_TTL_MS) return Promise.resolve(entry.keys);
  if (entry.pending) return entry.pending;
  const run = readKeys(admin).then((keys) => {
    entry.keys = keys;
    entry.at = clock();
    return keys;
  });
  entry.pending = run;
  void run.then(() => {
    if (entry.pending === run) entry.pending = null;
  });
  return run;
}

/** The key of a pub/<key>/… path; null for anything else. */
export const pubKeyOf = (path: string): string | null => {
  const match = /^pub\/([^/]+)\//.exec(path);
  return match ? match[1] : null;
};

export interface SparedDeletion {
  /** What may be deleted. */
  allowed: string[];
  /** pub/ paths kept because they belong to a Studio Original. */
  edition: number;
  /** pub/ paths kept because the editions couldn't be read. */
  unchecked: number;
}

/**
 * Splits a deletion: paths under a protected edition's pub/ folder are kept, and when the editions can't be read,
 * every pub/ path is kept. Reads the database only when a pub/ path is present. Logs counts only.
 */
export async function spareEditionArtwork(paths: readonly string[], where: string, admin: Admin = getSupabaseAdmin): Promise<SparedDeletion> {
  const pub = paths.filter((p) => typeof p === 'string' && p.startsWith('pub/'));
  if (!pub.length) return { allowed: [...paths], edition: 0, unchecked: 0 };
  const keys = await protectedEditionKeys(admin);
  if (!keys) {
    logger.warn('comic_pub_delete_kept', { where, editions: 0, unchecked: pub.length });
    return { allowed: paths.filter((p) => !(typeof p === 'string' && p.startsWith('pub/'))), edition: 0, unchecked: pub.length };
  }
  const kept = new Set(pub.filter((p) => keys.has(pubKeyOf(p) ?? '')));
  if (kept.size) logger.warn('comic_pub_delete_kept', { where, editions: kept.size, unchecked: 0 });
  return { allowed: paths.filter((p) => !kept.has(p)), edition: kept.size, unchecked: 0 };
}

/** Whether a whole pub/<key>/ folder may go: 'protected' (a Studio Original), 'unknown' (editions unreadable) or 'free'. */
export async function editionFolder(key: string, admin: Admin = getSupabaseAdmin): Promise<'free' | 'protected' | 'unknown'> {
  const keys = await protectedEditionKeys(admin);
  if (!keys) return 'unknown';
  return keys.has(key) ? 'protected' : 'free';
}

/** Test hook: forget every cached read, optionally with a fake clock. */
export function __resetEditionKeysForTests(now?: () => number): void {
  caches = new WeakMap();
  clock = now ?? (() => Date.now());
}
