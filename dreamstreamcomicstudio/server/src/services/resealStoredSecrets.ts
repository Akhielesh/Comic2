// Moves everything the server keeps encrypted (lib/secureStore.ts) to the current SECURE_STORE_KEY.
//
// Runs at start, and only while SECURE_STORE_PREVIOUS_KEY is set next to it: that is the time between
// introducing a new key and retiring the old one. Then once more a minute later: during a rollout the
// server being replaced may still save something with the old key after this one has read it. A pass that
// finds nothing left to do says `settled: true`; how to read that is in
// docs/infrastructure/live-security-runbook.md §1.
//
// Safe to run again (a row already on the current key is not written), and safe beside people using the
// app: a row is only written if nobody changed it since it was read. Logs carry table names and counts,
// never ids or content.

import { decryptLegacyClientBlob, encryptSecret, hasOwnStoreKey, resealSecret, type SealedSecret } from '../lib/secureStore.js';
import { logger } from '../lib/logger.js';
import { getSupabaseAdmin, getSupabaseCapabilityStatus } from './supabase.js';

interface Store {
  table: string;
  /** The primary key: what names one row, and the order the rows are read in. */
  key: [string] | [string, string];
  /** [ciphertext column, iv column] */
  pairs: Array<[string, string]>;
  /** Rows from before the server did the sealing may still be here, in the browser's old format. */
  legacy?: true;
}

/**
 * Every table whose sealed values must outlive a key change. Sign-in flows (google_login_flows, the Apple one and
 * connector_oauth_state) are left out: they live for minutes, and reading them tries the older keys anyway.
 */
export const SEALED_STORES: readonly Store[] = [
  { table: 'user_api_keys', key: ['id'], pairs: [['encrypted_key', 'iv']] },
  { table: 'connection_credentials', key: ['id'], pairs: [['encrypted_access', 'access_iv'], ['encrypted_refresh', 'refresh_iv']] },
  { table: 'user_settings', key: ['user_id'], pairs: [['encrypted_data', 'iv']], legacy: true },
  { table: 'user_space_docs', key: ['user_id', 'doc_id'], pairs: [['encrypted_data', 'iv']] },
];

/** Documents can be large, so few at a time. */
const PAGE = 20;
/** Longer than a server that is being replaced may go on finishing its requests (index.ts, SHUTDOWN_DRAIN_MS). */
const SECOND_PASS_MS = 60_000;

export interface ResealCount { table: string; moved: number; current: number; changedMeanwhile: number; unreadable: number; failed: number }

type Row = Record<string, string | null>;

const open = (store: Store, ciphertext: string, iv: string): SealedSecret | 'current' | null => {
  const next = resealSecret(ciphertext, iv);
  if (next !== null || !store.legacy) return next;
  const text = decryptLegacyClientBlob(ciphertext, iv);
  return text === null ? null : encryptSecret(text);
};

async function resealTable(store: Store): Promise<ResealCount> {
  const { table, key, pairs } = store;
  const count: ResealCount = { table, moved: 0, current: 0, changedMeanwhile: 0, unreadable: 0, failed: 0 };
  const db = getSupabaseAdmin();
  const columns = [...key, ...pairs.flat()].join(', ');
  const [first, second] = key;
  let last: Row | null = null;
  for (;;) {
    // Each page starts after the last row read, never at a row number: rows removed in between would shift the rest.
    let query = db.from(table).select(columns);
    if (last && !second) query = query.gt(first, last[first] as string);
    else if (last && second) query = query.or(`${first}.gt."${last[first]}",and(${first}.eq."${last[first]}",${second}.gt."${last[second]}")`);
    for (const column of key) query = query.order(column, { ascending: true });
    const { data, error } = await query.limit(PAGE);
    if (error) {
      logger.warn('reseal_read_failed', { table, code: error.code });
      count.failed += 1;
      return count;
    }
    const rows = (data ?? []) as unknown as Row[];
    for (const row of rows) {
      const change: Row = {};
      let unreadable = false;
      let sealed = false;
      for (const [cipherColumn, ivColumn] of pairs) {
        const ciphertext = row[cipherColumn];
        const iv = row[ivColumn];
        if (!ciphertext || !iv) continue;
        sealed = true;
        const next = open(store, ciphertext, iv);
        if (next === null) unreadable = true;
        else if (next !== 'current') Object.assign(change, { [cipherColumn]: next.ciphertext, [ivColumn]: next.iv });
      }
      if (unreadable) count.unreadable += 1;
      if (!Object.keys(change).length) {
        if (sealed && !unreadable) count.current += 1;
        continue;
      }
      let update = db.from(table).update(change);
      for (const column of key) update = update.eq(column, row[column] as string);
      // Only over exactly what was read: every seal has its own iv, so an unchanged iv is an unchanged value.
      for (const [, ivColumn] of pairs) if (row[ivColumn]) update = update.eq(ivColumn, row[ivColumn] as string);
      const { data: saved, error: saveError } = await update.select(key.join(', '));
      if (saveError) {
        logger.warn('reseal_write_failed', { table, code: saveError.code });
        count.failed += 1;
      } else if (saved?.length) count.moved += 1;
      else count.changedMeanwhile += 1;
    }
    if (rows.length < PAGE) return count;
    last = rows[rows.length - 1];
  }
}

const underWay = (): boolean => Boolean(process.env.SECURE_STORE_KEY && process.env.SECURE_STORE_PREVIOUS_KEY);

/** One pass over every table. Never throws, and does nothing unless a key change is under way. */
export async function resealStoredSecrets(): Promise<ResealCount[]> {
  if (!underWay() || !getSupabaseCapabilityStatus().storagePersistenceEnabled) return [];
  if (!hasOwnStoreKey()) {
    // With an unusable key everything would look "current" on the old one: say that nothing was moved instead.
    logger.error('stored_secrets_not_resealed', { reason: 'SECURE_STORE_KEY is too short to use' });
    return [];
  }
  const counts: ResealCount[] = [];
  for (const store of SEALED_STORES) {
    try {
      counts.push(await resealTable(store));
    } catch (error) {
      logger.warn('reseal_table_failed', { table: store.table, name: (error as Error)?.name });
      counts.push({ table: store.table, moved: 0, current: 0, changedMeanwhile: 0, unreadable: 0, failed: 1 });
    }
  }
  const settled = counts.every((c) => !c.moved && !c.changedMeanwhile && !c.unreadable && !c.failed);
  logger.info('stored_secrets_resealed', { settled, counts });
  return counts;
}

/** Call once at start: a pass now, and one more when no older server can be saving any more. */
export function startReseal(): void {
  if (!underWay()) return;
  void resealStoredSecrets();
  setTimeout(() => void resealStoredSecrets(), SECOND_PASS_MS).unref();
}
