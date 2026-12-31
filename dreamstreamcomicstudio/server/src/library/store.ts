// The library's rows and files in the account's storage. Everything here is scoped to one owner; the counters change
// only inside the database functions (server/sql/chat_library_files.sql).
import { openAsBlob } from 'node:fs';
import { LIBRARY_MAX_HIGHLIGHTS, LIBRARY_MAX_ITEMS, LIBRARY_MAX_MARKED_BYTES } from '../../../shared/library/limits.js';
import type { LibraryDoc, LibraryHighlight, LibraryUsage, NotKeptReason, ReadingPlace } from '../../../shared/library/types.js';
import { logger } from '../lib/logger.js';
import { withTimeout, STORAGE_OP_TIMEOUT_MS } from '../comic/storageTimeout.js';
import { getSupabaseAdmin, getSupabaseCapabilityStatus } from '../services/supabase.js';
import { LIBRARY_BUCKET, libraryLimitBytes, libraryMaxFileBytes } from './limits.js';
import { docOf, usageOf, type FullRow, type ItemRow, type NewItemRow } from './rows.js';

/** The database or the bucket is not set up yet: the library lives on the device until it is. */
export class LibraryOffError extends Error {
  constructor() {
    super('library storage is not set up');
  }
}

type DbError = { code?: string; message?: string };
const NOT_SET_UP = new Set(['42P01', '42883', 'PGRST202', 'PGRST205']);
const raise = (what: string, error: DbError): never => {
  if (NOT_SET_UP.has(error.code ?? '') || /bucket not found/i.test(error.message ?? '')) throw new LibraryOffError();
  throw Object.assign(new Error(`library ${what} failed: ${error.message ?? 'unknown'}`), { code: error.code });
};

/** A cover's link outlives a visit to the shelf; a file's is for opening it now. */
const COVER_LINK_SEC = 60 * 60;
export const FILE_LINK_SEC = 5 * 60;
const UPLOAD_TIMEOUT_MS = 3 * 60_000;
const SIGN_BATCH = 200;

const db = () => {
  if (!getSupabaseCapabilityStatus().storagePersistenceEnabled) throw new LibraryOffError();
  return getSupabaseAdmin();
};
const bucket = () => db().storage.from(LIBRARY_BUCKET);

const call = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db().rpc(`chat_library_${name}`, args);
  if (error) raise(name, error);
  return data as T;
};

// ── Files ────────────────────────────────────────────────────────────────────

export const folderOf = (owner: string): string => `u/${owner}`;

/** Upload from disk: the request reads the file as it is sent, so it is never whole in memory. */
export const putFile = async (path: string, file: string, contentType: string): Promise<void> => {
  const body = await openAsBlob(file, { type: contentType });
  const { error } = await withTimeout(bucket().upload(path, body, { contentType, cacheControl: '300', upsert: false }), UPLOAD_TIMEOUT_MS, 'library upload');
  if (error) raise('upload', error as DbError);
};

export const putCover = async (path: string, bytes: Buffer): Promise<void> => {
  const { error } = await withTimeout(bucket().upload(path, bytes, { contentType: 'image/webp', cacheControl: '3600', upsert: true }), STORAGE_OP_TIMEOUT_MS, 'library cover');
  if (error) raise('cover', error as DbError);
};

export const removeFiles = async (paths: readonly (string | null | undefined)[]): Promise<void> => {
  const real = paths.filter((p): p is string => Boolean(p));
  if (!real.length) return;
  const { error } = await withTimeout(bucket().remove(real), STORAGE_OP_TIMEOUT_MS, 'library remove');
  if (error) raise('remove', error as DbError);
};

export const signFile = async (path: string): Promise<{ url: string; expiresAt: number }> => {
  const expiresAt = Date.now() + FILE_LINK_SEC * 1000;
  const { data, error } = await withTimeout(bucket().createSignedUrl(path, FILE_LINK_SEC), STORAGE_OP_TIMEOUT_MS, 'library link');
  if (error || !data) return raise('link', (error ?? {}) as DbError);
  return { url: data.signedUrl, expiresAt };
};

/** Links to covers. A shelf without its pictures is still a shelf, so a failure here only leaves them out. */
const signCovers = async (rows: readonly FullRow[]): Promise<Map<string, string>> => {
  const paths = rows.flatMap((r) => (r.cover_path ? [r.cover_path] : []));
  const out = new Map<string, string>();
  for (let i = 0; i < paths.length; i += SIGN_BATCH) {
    const { data } = await withTimeout(bucket().createSignedUrls(paths.slice(i, i + SIGN_BATCH), COVER_LINK_SEC), STORAGE_OP_TIMEOUT_MS, 'library covers').catch(() => ({ data: null }));
    for (const signed of data ?? []) if (signed.path && signed.signedUrl) out.set(signed.path, signed.signedUrl);
  }
  return out;
};

// ── Rows ─────────────────────────────────────────────────────────────────────

type UsageJson = { used: number; held: number; limit: number; count: number };

const read = async (owner: string, item?: string): Promise<{ rows: FullRow[]; usage: LibraryUsage }> => {
  const out = await call<{ usage: UsageJson; items: FullRow[] }>('list', { p_owner: owner, p_limit: libraryLimitBytes(), ...(item ? { p_item: item } : {}) });
  return { rows: out.items, usage: usageOf(out.usage, libraryMaxFileBytes()) };
};

export const readUsage = async (owner: string): Promise<LibraryUsage> =>
  usageOf(await call<UsageJson>('usage_json', { p_owner: owner, p_limit: libraryLimitBytes() }), libraryMaxFileBytes());

export const listLibrary = async (owner: string): Promise<{ items: LibraryDoc[]; usage: LibraryUsage }> => {
  const { rows, usage } = await read(owner);
  const covers = await signCovers(rows);
  return { items: rows.map((r) => docOf(r, r.cover_path ? covers.get(r.cover_path) : undefined)), usage };
};

export const readItem = async (owner: string, id: string): Promise<{ row: FullRow; doc: LibraryDoc; usage: LibraryUsage } | null> => {
  const { rows, usage } = await read(owner, id);
  if (!rows[0]) return null;
  const covers = await signCovers(rows);
  return { row: rows[0], doc: docOf(rows[0], rows[0].cover_path ? covers.get(rows[0].cover_path) : undefined), usage };
};

/** The item that came from this address already, a kept file before a link. */
export const findByAddress = async (owner: string, address: string): Promise<{ id: string; kept: ItemRow['kept'] } | null> => {
  const { data, error } = await db().from('chat_library_items').select('id, kept').eq('owner_id', owner).eq('file_url', address).order('kept').limit(1);
  if (error) raise('lookup', error);
  return (data?.[0] as { id: string; kept: ItemRow['kept'] } | undefined) ?? null;
};

/** The item that holds this very file, by its fingerprint. */
export const findByHash = async (owner: string, hash: string): Promise<{ id: string; object_path: string | null } | null> => {
  const { data, error } = await db().from('chat_library_items').select('id, object_path').eq('owner_id', owner).eq('content_hash', hash).limit(1);
  if (error) raise('lookup', error);
  return (data?.[0] as { id: string; object_path: string | null } | undefined) ?? null;
};

export type Held = { ok: true } | { ok: false; reason: Extract<NotKeptReason, 'full' | 'too-many'> };

/** Set room aside, and clear what an earlier save that never finished left behind. */
export const holdRoom = async (owner: string, hold: string, bytes: number, paths: string[]): Promise<Held> => {
  const out = await call<{ ok: boolean; reason: 'full' | 'too-many' | null; lapsed: { hold: string; paths: string[] }[] }>('hold', {
    p_owner: owner,
    p_hold: hold,
    p_bytes: bytes,
    p_paths: paths,
    p_limit: libraryLimitBytes(),
    p_max_items: LIBRARY_MAX_ITEMS
  });
  for (const left of out.lapsed) await clearHold(owner, left.hold, left.paths);
  return out.ok ? { ok: true } : { ok: false, reason: out.reason ?? 'full' };
};

/** The room comes back and the hold can no longer become an item; it still names its objects until they are gone. */
export const lapseRoom = (owner: string, hold: string): Promise<boolean> => call('lapse', { p_owner: owner, p_hold: hold });

/** Remove what a hold names, then the hold. When that fails it is still listed, and a later save tries again. */
export const clearHold = (owner: string, hold: string, paths: readonly string[]): Promise<void> =>
  removeFiles(paths)
    .then(() => call<boolean>('release', { p_owner: owner, p_hold: hold }))
    .then(() => undefined)
    .catch((err: Error) => logger.warn('library_files_left_for_later', { message: err.message }));

/** `left`: objects nothing points to any more (a second copy, the cover that was replaced), for clearHold. */
export const settleItem = (owner: string, hold: string, row: NewItemRow): Promise<{ ok: boolean; already?: boolean; id?: string; left?: string[] }> =>
  call('settle', { p_owner: owner, p_hold: hold, p_item: row });

export const addLink = (owner: string, row: NewItemRow): Promise<{ ok: boolean; already?: boolean; id?: string }> =>
  call('add_link', { p_owner: owner, p_item: row, p_max_items: LIBRARY_MAX_ITEMS });

/** The files go first: a row without its file can be removed again, a file without its row would stay unseen. */
export const removeItem = async (owner: string, row: ItemRow): Promise<boolean> => {
  await removeFiles([row.object_path, row.cover_path]);
  return call('remove', { p_owner: owner, p_item: row.id });
};

/** Only something with an address to go back to; the person's own file has none. */
export const turnIntoLink = async (owner: string, row: ItemRow): Promise<boolean> => {
  if (row.kept !== 'account' || !(row.file_url || row.page_url)) return false;
  await removeFiles([row.object_path]);
  return call('to_link', { p_owner: owner, p_item: row.id });
};

export const setPlace = (owner: string, item: string, place: ReadingPlace): Promise<boolean> =>
  call('set_place', { p_owner: owner, p_item: item, p_at: place.at, p_percent: place.percent, p_label: place.label ?? null, p_when: new Date(place.when).toISOString() });

export const mark = (owner: string, item: string, h: LibraryHighlight): Promise<{ ok: boolean; reason?: 'not-found' | 'too-many' | 'full' }> =>
  call('mark', {
    p_owner: owner,
    p_item: item,
    p_max: LIBRARY_MAX_HIGHLIGHTS,
    p_max_bytes: LIBRARY_MAX_MARKED_BYTES,
    p_mark: {
      id: h.id,
      at_place: h.at,
      body: h.text,
      note: h.note ?? null,
      hue: h.hue,
      label: h.label ?? null,
      asked: h.asked,
      created_at: new Date(h.createdAt).toISOString(),
      updated_at: new Date(h.updatedAt).toISOString()
    }
  });

export const unmark = async (owner: string, item: string, id: string): Promise<void> => {
  const { error } = await db().from('chat_library_highlights').delete().eq('owner_id', owner).eq('item_id', item).eq('id', id);
  if (error) raise('unmark', error);
};

export type PatchRow = Partial<Pick<ItemRow, 'title' | 'author' | 'tags' | 'shelf' | 'page_count' | 'language' | 'cover_path'>>;

/** False when the person has no such item. */
export const patchItem = async (owner: string, item: string, patch: PatchRow): Promise<boolean> => {
  const { data, error } = await db()
    .from('chat_library_items')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('owner_id', owner)
    .eq('id', item)
    .select('id');
  if (error) raise('patch', error);
  return Boolean(data?.length);
};
