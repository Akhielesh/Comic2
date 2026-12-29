// A person's boards and saved data sets, kept with their account so they appear on every device they sign in on.
// Mounted at /api/account/space after requireAuth; every query is scoped to req.user.id.
//
//   GET    /             → which documents exist and at what revision, without their content
//   POST   /bodies {ids} → the content of just those
//   PUT    /:id          → save, naming the revision it was made from; 409 with the current document when that moved on
//   DELETE /:id?rev=n    → leave an empty row behind, so the account's other devices remove it too
//
// Content is encrypted with a server-only key before it is stored (lib/secureStore.ts) and is never logged. Until
// server/sql/user_space_docs.sql is applied every route answers `reason: 'storage_disabled'` and boards stay in the browser.
import { Router, type Response } from 'express';
import { logger } from '../lib/logger.js';
import { decryptSecret, encryptSecret, isSecureStoreAvailable } from '../lib/secureStore.js';
import { getSupabaseAdmin, getSupabaseCapabilityStatus } from '../services/supabase.js';

export const spaceDocsRouter = Router();

const TABLE = 'user_space_docs';
export const MAX_DOC_BYTES = 512 * 1024;
export const MAX_DOCS = 200;
export const MAX_BODIES = 20;
const KEEP_REMOVED_MS = 90 * 24 * 60 * 60 * 1000;

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const KIND = /^[a-z][a-z0-9_-]{0,31}$/;

interface Row {
  doc_id: string;
  kind: string;
  rev: number;
  updated_at: string;
  deleted: boolean;
  encrypted_data?: string | null;
  iv?: string | null;
}
const HEAD = 'doc_id, kind, rev, updated_at, deleted';
const FULL = `${HEAD}, encrypted_data, iv`;

type DbError = { code?: string; message?: string };
const tableMissing = (error: DbError): boolean => error.code === '42P01' || error.code === 'PGRST205';

const ready = (): boolean => getSupabaseCapabilityStatus().storagePersistenceEnabled && isSecureStoreAvailable();
const disabled = (res: Response) => res.json({ ok: false, reason: 'storage_disabled' });
const refuse = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { message, code } });

const failed = (res: Response, event: string, error: DbError) => {
  if (tableMissing(error)) return disabled(res);
  logger.warn(event, { code: error.code, message: error.message });
  return refuse(res, 503, 'UNAVAILABLE', 'Your boards could not be reached right now. They are safe on this device.');
};

const head = (row: Row) => ({ id: row.doc_id, kind: row.kind, rev: Number(row.rev), updatedAt: row.updated_at, ...(row.deleted ? { deleted: true } : {}) });

/** The document with its content, or null when it can no longer be read. */
const open = (row: Row) => {
  if (row.deleted) return { ...head(row), data: null };
  const text = decryptSecret(row.encrypted_data ?? '', row.iv ?? '');
  if (text === null) return null;
  try {
    return { ...head(row), data: JSON.parse(text) as unknown };
  } catch {
    return null;
  }
};

const readOne = (userId: string, id: string) => getSupabaseAdmin().from(TABLE).select(FULL).eq('user_id', userId).eq('doc_id', id).maybeSingle();

/** Another device got there first: answer with what is stored now, so the caller can bring the two together. */
const conflict = async (res: Response, userId: string, id: string) => {
  const { data, error } = await readOne(userId, id);
  if (error) return failed(res, 'space_doc_conflict_read_failed', error);
  const current = data ? open(data as unknown as Row) : null;
  return res.status(409).json({
    error: {
      message: 'This was changed on another device.',
      code: 'CONFLICT',
      details: { current, rev: data ? Number((data as unknown as Row).rev) : 0 }
    }
  });
};

spaceDocsRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

spaceDocsRouter.get('/', async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return refuse(res, 401, 'UNAUTHENTICATED', 'User not authenticated');
    if (!ready()) return disabled(res);
    const { data, error } = await getSupabaseAdmin().from(TABLE).select(HEAD).eq('user_id', userId).order('updated_at', { ascending: false });
    if (error) return failed(res, 'space_docs_list_failed', error);
    return res.json({ ok: true, docs: ((data ?? []) as unknown as Row[]).map(head) });
  } catch (err) {
    return next(err);
  }
});

spaceDocsRouter.post('/bodies', async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return refuse(res, 401, 'UNAUTHENTICATED', 'User not authenticated');
    const ids: unknown = req.body?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_BODIES || !ids.every((id) => typeof id === 'string' && ID.test(id))) {
      return refuse(res, 400, 'BAD_IDS', `Ask for 1 to ${MAX_BODIES} documents by id.`);
    }
    if (!ready()) return disabled(res);
    const { data, error } = await getSupabaseAdmin().from(TABLE).select(FULL).eq('user_id', userId).in('doc_id', ids as string[]);
    if (error) return failed(res, 'space_docs_read_failed', error);
    const docs: unknown[] = [];
    const unreadable: string[] = [];
    for (const row of (data ?? []) as unknown as Row[]) {
      const doc = open(row);
      if (doc) docs.push(doc);
      else unreadable.push(row.doc_id);
    }
    if (unreadable.length) logger.warn('space_docs_unreadable', { count: unreadable.length });
    return res.json({ ok: true, docs, ...(unreadable.length ? { unreadable } : {}) });
  } catch (err) {
    return next(err);
  }
});

spaceDocsRouter.put('/:id', async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return refuse(res, 401, 'UNAUTHENTICATED', 'User not authenticated');
    const id = String(req.params.id);
    const { kind, baseRev, data } = (req.body ?? {}) as { kind?: unknown; baseRev?: unknown; data?: unknown };
    if (!ID.test(id) || typeof kind !== 'string' || !KIND.test(kind)) return refuse(res, 400, 'BAD_DOCUMENT', 'That document cannot be saved.');
    if (typeof baseRev !== 'number' || !Number.isSafeInteger(baseRev) || baseRev < 0) return refuse(res, 400, 'BAD_REVISION', 'Say which revision this was made from.');
    if (!data || typeof data !== 'object') return refuse(res, 400, 'BAD_DOCUMENT', 'That document cannot be saved.');
    const text = JSON.stringify(data);
    if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return refuse(res, 413, 'TOO_LARGE', 'This is too large to keep in your account. It stays on this device.');
    if (!ready()) return disabled(res);
    const sealed = encryptSecret(text);
    if (!sealed) return disabled(res);

    const db = getSupabaseAdmin();
    const now = new Date();
    const row = { kind, encrypted_data: sealed.ciphertext, iv: sealed.iv, deleted: false, rev: baseRev + 1, updated_at: now.toISOString() };

    if (baseRev > 0) {
      const { data: saved, error } = await db.from(TABLE).update(row).eq('user_id', userId).eq('doc_id', id).eq('rev', baseRev).select('rev');
      if (error) return failed(res, 'space_doc_save_failed', error);
      if (!saved?.length) return await conflict(res, userId, id);
    } else {
      const { count, error: countError } = await db.from(TABLE).select('doc_id', { count: 'exact', head: true }).eq('user_id', userId).eq('deleted', false);
      if (countError) return failed(res, 'space_docs_count_failed', countError);
      if ((count ?? 0) >= MAX_DOCS) return refuse(res, 422, 'TOO_MANY', `Your account keeps up to ${MAX_DOCS} boards and data sets. This one stays on this device.`);
      const { error } = await db.from(TABLE).insert({ user_id: userId, doc_id: id, ...row });
      if (error?.code === '23505') return await conflict(res, userId, id);
      if (error) return failed(res, 'space_doc_save_failed', error);
      // Room for a new one is also the moment to clear what was removed long ago; no timer needed.
      const { error: sweepError } = await db.from(TABLE).delete().eq('user_id', userId).eq('deleted', true).lt('updated_at', new Date(now.getTime() - KEEP_REMOVED_MS).toISOString());
      if (sweepError) logger.warn('space_docs_sweep_failed', { message: sweepError.message });
    }
    return res.json({ ok: true, id, rev: baseRev + 1, updatedAt: row.updated_at });
  } catch (err) {
    return next(err);
  }
});

spaceDocsRouter.delete('/:id', async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return refuse(res, 401, 'UNAUTHENTICATED', 'User not authenticated');
    const id = String(req.params.id);
    const rev = Number(req.query.rev);
    if (!ID.test(id)) return refuse(res, 400, 'BAD_DOCUMENT', 'That document cannot be removed.');
    if (!Number.isSafeInteger(rev) || rev < 1) return refuse(res, 400, 'BAD_REVISION', 'Say which revision to remove.');
    if (!ready()) return disabled(res);
    const updatedAt = new Date().toISOString();
    const { data: removed, error } = await getSupabaseAdmin()
      .from(TABLE)
      .update({ deleted: true, encrypted_data: null, iv: null, rev: rev + 1, updated_at: updatedAt })
      .eq('user_id', userId)
      .eq('doc_id', id)
      .eq('rev', rev)
      .select('rev');
    if (error) return failed(res, 'space_doc_remove_failed', error);
    if (!removed?.length) return await conflict(res, userId, id);
    return res.json({ ok: true, id, rev: rev + 1, updatedAt });
  } catch (err) {
    return next(err);
  }
});
