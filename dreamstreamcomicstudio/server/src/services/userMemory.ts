// Cross-product user memory (RAG) — storage + retrieval.
//
// The durable, server-side half of DreamStream's memory: distilled facts and
// preferences live in Supabase (user_memories, pgvector), so the user's context
// follows them across Chat Studio and Comic Studio, across devices,
// sessions and AI models. Retrieval is model-agnostic — it returns a plain-text
// system-prompt block any provider can consume.
//
// Degradation ladder (never blocks a chat):
//   1. Gemini embeddings available → cosine search via match_user_memories().
//   2. No embedding key / embed failure → Postgres full-text search.
//   3. FTS finds nothing → most recently updated memories.
//   4. Supabase down / table missing → null (chat proceeds without memory).
//
// Tenant isolation: every query is scoped by the authenticated user's id; the
// table additionally carries owner-only RLS (see server/sql/user_memory_rag.sql).

import { createHash } from 'node:crypto';
import { getSupabaseAdmin } from './supabase.js';
import { ASSISTANT_GEMINI_API_KEY, GEMINI_BASE_URL } from '../config.js';
import { logger } from '../lib/logger.js';
import { CONNECTED_MEMORY_PRODUCT } from '../ai/privacy/connectorData.js';
import { connectorProviderConfirmed } from '../ai/privacy/providerPolicies.js';

export type MemoryKind = 'fact' | 'preference' | 'project' | 'style';

export interface UserMemoryRow {
  id: string;
  product: string;
  kind: MemoryKind | string;
  content: string;
  updated_at: string;
  similarity?: number;
}

const EMBEDDING_MODEL = 'gemini-embedding-001';
const EMBEDDING_DIMS = 768;
const MEMORY_CONTENT_MAX_CHARS = 400;
const RETRIEVE_LIMIT = 8;
const BLOCK_CHAR_BUDGET = 1_400;

// Memory prefs are read on every chat request — cache briefly so the hot path
// costs one DB read per user per minute, not per message.
const prefsCache = new Map<string, { enabled: boolean; at: number }>();
const PREFS_TTL_MS = 60_000;

export const isMemoryEnabled = async (userId: string): Promise<boolean> => {
  const cached = prefsCache.get(userId);
  if (cached && Date.now() - cached.at < PREFS_TTL_MS) return cached.enabled;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from('user_memory_prefs')
      .select('enabled')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const enabled = data ? data.enabled !== false : true; // default ON
    prefsCache.set(userId, { enabled, at: Date.now() });
    return enabled;
  } catch (err) {
    logger.warn('user_memory_prefs_read_failed', { message: (err as Error)?.message });
    return true;
  }
};

export const setMemoryEnabled = async (userId: string, enabled: boolean): Promise<void> => {
  const { error } = await getSupabaseAdmin()
    .from('user_memory_prefs')
    .upsert({ user_id: userId, enabled, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw new Error(error.message);
  prefsCache.set(userId, { enabled, at: Date.now() });
};

// ── Embeddings ──────────────────────────────────────────────────────────────────
const l2normalize = (v: number[]): number[] => {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
};

/** Embed text for storage or query. Null when no key / on failure — callers fall back to FTS. */
export const embedText = async (
  text: string,
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY'
): Promise<number[] | null> => {
  if (!ASSISTANT_GEMINI_API_KEY) return null;
  try {
    const res = await fetch(
      `${GEMINI_BASE_URL}/v1beta/models/${EMBEDDING_MODEL}:embedContent?key=${ASSISTANT_GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: { parts: [{ text: text.slice(0, 8_000) }] },
          taskType,
          outputDimensionality: EMBEDDING_DIMS
        }),
        signal: AbortSignal.timeout(10_000)
      }
    );
    if (!res.ok) throw new Error(`embed HTTP ${res.status}`);
    const data = (await res.json()) as { embedding?: { values?: number[] } };
    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length !== EMBEDDING_DIMS) return null;
    // Truncated-dimension Gemini embeddings are not pre-normalized; cosine
    // search expects unit vectors.
    return l2normalize(values);
  } catch (err) {
    logger.warn('user_memory_embed_failed', { message: (err as Error)?.message });
    return null;
  }
};

// ── Writes ──────────────────────────────────────────────────────────────────────
const hashContent = (content: string): string =>
  createHash('sha256').update(content.trim().toLowerCase()).digest('hex');

export interface MemoryWriteItem {
  content: string;
  kind?: MemoryKind;
}

/**
 * Upsert distilled memory items for a user. Dedupe is content-hash based so
 * re-distilling the same fact refreshes updated_at instead of duplicating.
 * Best-effort by design: failures are logged, never thrown into the chat path.
 */
export const rememberUserMemories = async (
  userId: string,
  product: string,
  sessionId: string | null,
  items: MemoryWriteItem[]
): Promise<number> => {
  const cleaned = items
    .map((i) => ({ kind: i.kind ?? 'fact', content: i.content.replace(/^[-•*]\s*/, '').trim().slice(0, MEMORY_CONTENT_MAX_CHARS) }))
    .filter((i) => i.content.length >= 8);
  if (!cleaned.length) return 0;
  if (!(await isMemoryEnabled(userId))) return 0;
  try {
    const rows = await Promise.all(
      cleaned.map(async (item) => ({
        user_id: userId,
        product,
        session_id: sessionId,
        kind: item.kind,
        content: item.content,
        content_hash: hashContent(item.content),
        // Memory distilled from connected content is embedded through the platform Gemini key
        // (ASSISTANT_GEMINI_API_KEY, else GEMINI_API_KEY) only once the owner confirmed that key's data
        // terms for connected accounts (CONNECTOR_PROVIDERS_CONFIRMED, ai/privacy/providerPolicies.ts).
        // Until then the row is stored without an embedding: full-text and recency retrieval still find it.
        embedding: product === CONNECTED_MEMORY_PRODUCT && !connectorProviderConfirmed('gemini')
          ? null
          : await embedText(item.content, 'RETRIEVAL_DOCUMENT'),
        updated_at: new Date().toISOString()
      }))
    );
    const { error } = await getSupabaseAdmin()
      .from('user_memories')
      .upsert(rows, { onConflict: 'user_id,content_hash' });
    if (error) throw new Error(error.message);
    return rows.length;
  } catch (err) {
    logger.warn('user_memory_write_failed', { message: (err as Error)?.message });
    return 0;
  }
};

// ── Retrieval ───────────────────────────────────────────────────────────────────
export interface MemoryRetrieveOptions {
  /**
   * Leave out memory distilled from a chat that carried, or may have carried, connected-account
   * content (`product` CONNECTED_MEMORY_PRODUCT, ai/privacy/connectorData.ts). Set for a free-model
   * turn of a user with connected accounts: free models never receive that memory, while the user's
   * other memory still personalises the turn.
   */
  excludeConnected?: boolean;
  /**
   * Never embed the query: the vector search needs the query (the turn's last user message) sent to
   * the Gemini embedding API with the platform key, so this skips that call and uses the full-text /
   * recency fallback instead. Set by routes/chat.ts when the conversation carries, or may carry,
   * connected-account content and the owner has not confirmed `gemini` (CONNECTOR_PROVIDERS_CONFIRMED,
   * ai/privacy/providerPolicies.ts), and on every withheld turn of a user with (or maybe with)
   * connections, the usage-budget free re-plan included, whatever is confirmed.
   */
  noQueryEmbedding?: boolean;
  /**
   * Filled in by buildUserMemoryBlock: `connected` turns true when the block it returned includes a
   * row distilled from connected content, so the engine can deny data collection for that call
   * (ai/chat.ts). Callers that pass nothing are unchanged.
   */
  report?: { connected: boolean };
}

const withoutConnected = (rows: UserMemoryRow[]): UserMemoryRow[] => rows.filter((r) => r.product !== CONNECTED_MEMORY_PRODUCT);

const fetchByVector = async (userId: string, queryEmbedding: number[], opts: MemoryRetrieveOptions = {}): Promise<UserMemoryRow[]> => {
  // match_user_memories() has no product filter, so an excluding lookup asks for twice the rows and
  // filters here (no SQL change). None left → the caller falls back to the filtered recency query.
  const { data, error } = await getSupabaseAdmin().rpc('match_user_memories', {
    p_user_id: userId,
    p_embedding: queryEmbedding,
    p_limit: opts.excludeConnected ? RETRIEVE_LIMIT * 2 : RETRIEVE_LIMIT
  });
  if (error) throw new Error(error.message);
  const rows = (data || []) as UserMemoryRow[];
  return opts.excludeConnected ? withoutConnected(rows).slice(0, RETRIEVE_LIMIT) : rows;
};

const fetchByText = async (userId: string, query: string, opts: MemoryRetrieveOptions = {}): Promise<UserMemoryRow[]> => {
  let q = getSupabaseAdmin()
    .from('user_memories')
    .select('id, product, kind, content, updated_at')
    .eq('user_id', userId);
  if (opts.excludeConnected) q = q.neq('product', CONNECTED_MEMORY_PRODUCT);
  const { data, error } = await q
    .textSearch('content', query, { type: 'websearch', config: 'english' })
    .order('updated_at', { ascending: false })
    .limit(RETRIEVE_LIMIT);
  if (error) throw new Error(error.message);
  return (data || []) as UserMemoryRow[];
};

const fetchRecent = async (userId: string, limit = RETRIEVE_LIMIT, opts: MemoryRetrieveOptions = {}): Promise<UserMemoryRow[]> => {
  let q = getSupabaseAdmin()
    .from('user_memories')
    .select('id, product, kind, content, updated_at')
    .eq('user_id', userId);
  if (opts.excludeConnected) q = q.neq('product', CONNECTED_MEMORY_PRODUCT);
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data || []) as UserMemoryRow[];
};

/** Raw memory rows relevant to a query (vector → FTS → recency; FTS → recency with `noQueryEmbedding`). */
export const retrieveUserMemories = async (
  userId: string,
  queryText: string,
  opts: MemoryRetrieveOptions = {}
): Promise<UserMemoryRow[]> => {
  const query = (queryText || '').trim();
  try {
    if (query) {
      const queryEmbedding = opts.noQueryEmbedding ? null : await embedText(query, 'RETRIEVAL_QUERY');
      if (queryEmbedding) {
        const rows = await fetchByVector(userId, queryEmbedding, opts);
        if (rows.length) return rows;
      } else {
        const rows = await fetchByText(userId, query, opts).catch(() => []);
        if (rows.length) return rows;
      }
    }
    return await fetchRecent(userId, RETRIEVE_LIMIT, opts);
  } catch (err) {
    logger.warn('user_memory_retrieve_failed', { message: (err as Error)?.message });
    return [];
  }
};

/**
 * The system-prompt block injected before every model call (any provider, any
 * studio). Returns null when memory is off, empty, or unavailable.
 * `opts.excludeConnected` leaves out memory distilled from connected content (see MemoryRetrieveOptions).
 */
export const buildUserMemoryBlock = async (
  userId: string,
  queryText: string,
  opts: MemoryRetrieveOptions = {}
): Promise<string | null> => {
  if (!(await isMemoryEnabled(userId))) return null;
  const rows = await retrieveUserMemories(userId, queryText, opts);
  if (!rows.length) return null;
  const lines: string[] = [];
  let used = 0;
  for (const row of rows) {
    const line = `- ${row.content}`;
    if (used + line.length > BLOCK_CHAR_BUDGET) break;
    lines.push(line);
    used += line.length;
    if (opts.report && row.product === CONNECTED_MEMORY_PRODUCT) opts.report.connected = true;
  }
  if (!lines.length) return null;
  return `\n\nUSER MEMORY (durable facts this user chose to have remembered across DreamStream products; use them to personalize, never recite them unprompted, never present them as things the user said in THIS conversation):\n${lines.join('\n')}`;
};

// ── Management (settings / privacy surface) ────────────────────────────────────
export const listUserMemories = async (userId: string, limit = 100): Promise<UserMemoryRow[]> =>
  fetchRecent(userId, Math.min(Math.max(limit, 1), 500)).catch(() => []);

export const deleteUserMemory = async (userId: string, memoryId: string): Promise<boolean> => {
  const { error, count } = await getSupabaseAdmin()
    .from('user_memories')
    .delete({ count: 'exact' })
    .eq('user_id', userId)
    .eq('id', memoryId);
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
};

export const deleteAllUserMemories = async (userId: string): Promise<number> => {
  const { error, count } = await getSupabaseAdmin()
    .from('user_memories')
    .delete({ count: 'exact' })
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
  return count ?? 0;
};

// ── Creator preferences (dr-chatlink) ────────────────────────────────────────────
// "Remember for my next comics": the person's own comic defaults (shared/comic/creatorPrefs.ts), written ONLY on their
// tap, never distilled from a chat. One current set: a new tap replaces the comic_studio style/preference rows. Free:
// no embedding call (the Director reads them by recency, not by search). Listed and erasable in Chat Settings → Memory.

export const COMIC_STUDIO_MEMORY_PRODUCT = 'comic_studio';
const CREATOR_PREF_KINDS = ['style', 'preference'] as const;
const CREATOR_PREFS_LIMIT = 6;
/** The Director's wait for the block: past it the turn goes on without (fail-open). */
export const CREATOR_PREFS_WAIT_MS = 300;

type AdminDb = () => ReturnType<typeof getSupabaseAdmin>;

/** Replace the person's comic defaults. `enabled: false` when memory is off (nothing written). Throws on a store error. */
export const rememberCreatorPreferences = async (
  userId: string,
  items: { kind: 'style' | 'preference'; content: string }[],
  deps: { db?: AdminDb; enabled?: (userId: string) => Promise<boolean> } = {}
): Promise<{ saved: number; enabled: boolean }> => {
  if (!(await (deps.enabled ?? isMemoryEnabled)(userId))) return { saved: 0, enabled: false };
  const db = (deps.db ?? getSupabaseAdmin)();
  const rows = items
    .filter((i) => (CREATOR_PREF_KINDS as readonly string[]).includes(i.kind))
    .map((i) => ({ kind: i.kind, content: i.content.replace(/\s+/g, ' ').trim().slice(0, MEMORY_CONTENT_MAX_CHARS) }))
    .filter((i) => i.content.length >= 8)
    .map((i) => ({
      user_id: userId,
      product: COMIC_STUDIO_MEMORY_PRODUCT,
      session_id: null,
      kind: i.kind,
      content: i.content,
      content_hash: hashContent(i.content),
      embedding: null,
      updated_at: new Date().toISOString()
    }));
  // The new set first, then the old rows it does not hold: a failed write leaves the previous defaults whole (the route
  // says nothing was saved, and that stays true).
  if (rows.length) {
    const { error } = await db.from('user_memories').upsert(rows, { onConflict: 'user_id,content_hash' });
    if (error) throw new Error(error.message);
  }
  let stale = db.from('user_memories').delete().eq('user_id', userId).eq('product', COMIC_STUDIO_MEMORY_PRODUCT).in('kind', [...CREATOR_PREF_KINDS]);
  // sha256 hex digests: safe inside PostgREST's list syntax as they are.
  if (rows.length) stale = stale.not('content_hash', 'in', `(${rows.map((r) => r.content_hash).join(',')})`);
  const { error: clearError } = await stale;
  if (clearError) throw new Error(clearError.message);
  return { saved: rows.length, enabled: true };
};

/** The person's comic defaults, newest first (connected-content memory is never read here). Throws on a store error. */
export const listCreatorPreferences = async (userId: string, deps: { db?: AdminDb } = {}): Promise<UserMemoryRow[]> => {
  const { data, error } = await (deps.db ?? getSupabaseAdmin)()
    .from('user_memories')
    .select('id, product, kind, content, updated_at')
    .eq('user_id', userId)
    .eq('product', COMIC_STUDIO_MEMORY_PRODUCT)
    .neq('product', CONNECTED_MEMORY_PRODUCT)
    .in('kind', [...CREATOR_PREF_KINDS])
    .order('updated_at', { ascending: false })
    .limit(CREATOR_PREFS_LIMIT);
  if (error) throw new Error(error.message);
  return (data || []) as UserMemoryRow[];
};

/**
 * Chat Settings → Memory's list ("Saved in your account"): the newest rows, plus the person's comic defaults even when
 * more than `limit` newer memories push them out of that window, so the Comic Studio filter can always show and remove
 * them. A failed comic read leaves the list as it was.
 */
export const listMemoriesForSettings = async (
  userId: string,
  deps: { recent?: (userId: string) => Promise<UserMemoryRow[]>; comic?: (userId: string) => Promise<UserMemoryRow[]> } = {}
): Promise<UserMemoryRow[]> => {
  const [recent, comic] = await Promise.all([
    (deps.recent ?? listUserMemories)(userId),
    (deps.comic ?? listCreatorPreferences)(userId).catch(() => [] as UserMemoryRow[])
  ]);
  const seen = new Set(recent.map((r) => r.id));
  return [...recent, ...comic.filter((r) => !seen.has(r.id))];
};

/**
 * The rows for one Director turn: memory on, read within `waitMs`, else [] (fail-open: a slow or missing store never
 * holds or fails a turn). The caller builds the block (shared/comic/creatorPrefs.ts creatorPreferencesBlock).
 */
export const creatorPreferencesForTurn = async (
  userId: string,
  opts: { waitMs?: number; db?: AdminDb; enabled?: (userId: string) => Promise<boolean> } = {}
): Promise<UserMemoryRow[]> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<UserMemoryRow[]>((resolve) => {
    timer = setTimeout(() => resolve([]), opts.waitMs ?? CREATOR_PREFS_WAIT_MS);
    (timer as { unref?: () => void }).unref?.();
  });
  const read = (async () => {
    if (!(await (opts.enabled ?? isMemoryEnabled)(userId))) return [];
    return listCreatorPreferences(userId, { db: opts.db });
  })().catch((err) => {
    logger.warn('creator_prefs_read_failed', { message: (err as Error)?.message });
    return [] as UserMemoryRow[];
  });
  try {
    return await Promise.race([read, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};
