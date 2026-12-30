// Persistence for publications (server/sql/comic_publications.sql). Service role only: the
// owner's identity always comes from the verified JWT (ctx.userId), never from a body, and
// every read/write is scoped by (project_id, user_id). Readers never touch these tables; the
// edge reads live rows through the anon SECURITY DEFINER RPCs.
//
// Two implementations: Supabase (production) and memory (tests, local tooling). The memory
// store also models the RPCs (`rpcPayload`) and the projects mirror so tests can assert the
// read-only contract end to end.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ComicDoc } from '../../../../shared/comic/doc.js';
import { SLUG_RE } from '../../../../shared/comic/publication.js';
import { isContentRating, type ContentRating } from '../../../../shared/comic/safety.js';
import { readReleaseAt } from '../../../../shared/comic/release/schedule.js';
import { logger } from '../../lib/logger.js';
import { protectedEditionKeys } from '../originals/protectedKeys.js';
import { getSupabaseAdmin } from '../../services/supabase.js';
import { jsonbSafe, jsonbSafeText, LISTING_FACT_KEYS, type ListingFacts } from '../store.js';
import { StudioError } from '../types.js';
import type { PublicationRow, PublicationStore, StatsRow } from './index.js';

/** The richer store the publication module uses (PublicationStore + projects mirror + public read). */
export interface PublicationBackend extends PublicationStore {
  /** A live + PUBLIC publication of a project that is not force-private (legacy /public/:id). */
  getLivePublic(projectId: string): Promise<PublicationRow | null>;
  /** Owner-scoped project facts: exists for this user, moderation hold. */
  projectFlags(projectId: string, userId: string): Promise<{ exists: boolean; forcedPrivate: boolean }>;
  /**
   * Mirror visibility onto the listing row (service role; the DB guard refuses everyone else):
   * is_public, state.shareSlug, state.publicCover, state.coverImageId (= publicCover while
   * public), state.publishedAt (first publish kept). While public, `listing` (the PUBLISHED
   * title/logline) becomes the row's name and state.overview, so the gallery shows what passed
   * the publish gate — never a later, unreviewed edit of the live doc. `contentRating` mirrors the
   * frozen publish-time rating to projects.content_rating (the gallery's "Kids-friendly" filter).
   * While public, the row carries no owner-written image URLs (coverImageUrl, panels, styleVariants).
   */
  mirrorProject(args: MirrorArgs): Promise<void>;
  /** Public @username (never email or real name), only for showCreator. */
  publicUsername(userId: string): Promise<string | undefined>;
  /** pub/<key>/ prefixes older than a day with no live/suspended row (weekly sweep). */
  orphanKeys(limit: number): Promise<string[]>;
  /**
   * Asset keys of every Studio Original edition, whatever its status (originals/protectedKeys.ts, the one guard
   * every pub/ deletion asks). Editorial editions keep their artwork under pub/<asset_key>/ too, with no
   * comic_publications row, so the sweep must never treat their folders as orphans. null when the lookup failed,
   * a missing table included: the sweep then deletes nothing rather than guess. Optional for test doubles (none
   * means no editions).
   */
  editorialKeys?(): Promise<string[] | null>;
  /**
   * The publication row of a project, whoever owns it (service role). Moderation maintenance only
   * (removePublicationObjects) — never reachable from a client request. Optional for test doubles.
   */
  getByProject?(projectId: string): Promise<PublicationRow | null>;
  /**
   * Asset keys of publications suspended before `olderThanMs` (most recent first, ≤ limit): the sweep
   * takes their pub/ copies down if the takedown at hold time did not. Optional for test doubles.
   */
  suspendedKeys?(limit: number, olderThanMs: number): Promise<string[]>;
  /**
   * PUB-2: change a live row's snapshot (and card and safety, when given) only if it is still the very row that was read
   * — same slug and asset key, and not written since (its updated_at, to the millisecond) — so a series refresh never
   * overwrites a newer publish, a settings Update or another refresh. Every write moves updated_at on. False when the row
   * moved on (the caller reads it again). Optional for test doubles (none: series pages are not refreshed).
   */
  patchIf?(projectId: string, userId: string, expect: PatchExpect, patch: { snapshot: ComicDoc; card?: PublicationRow['card']; safety?: Record<string, unknown> }): Promise<boolean>;
  /**
   * PUB-2: one owner's publication rows for several projects in one read (a series page's issues), leaving out projects
   * that are gone, not theirs, or held by moderation (as get() and projectFlags() would). Optional for test doubles
   * (none: the refresh reads each issue on its own).
   */
  getMany?(projectIds: readonly string[], userId: string): Promise<PublicationRow[]>;
  /**
   * PUB-5: whether comic_publications has its `release_at` column (server/sql/comic_release_schedule.sql applied), which
   * is what lets the anon RPCs keep a scheduled comic a teaser. caps.releaseScheduling follows it. Optional for test
   * doubles (none: scheduling off).
   */
  releaseColumnReady?(): Promise<boolean>;
}

/** What a conditional patch expects the row to still be (patchIf). */
export interface PatchExpect {
  slug: string;
  assetKey: string;
  /** The row's updated_at as read (ms). */
  updatedAt: number;
}

/**
 * PUB-2: the series keys a listing row carries (state.setKind/setCount on a series, state.seriesSlug/issueN on an issue).
 * Written or deleted EXPLICITLY on every mirror, so a value a client forged on its own private row never survives a publish.
 */
export interface SeriesMirror {
  setKind?: 'series' | 'collection';
  setCount?: number;
  /** PUB-3: the members a set page lists now, by slug and number (the Library folds issues and labels them from it). */
  setMembers?: { s: string; n: number }[];
  seriesSlug?: string;
  issueN?: number;
}
export const SERIES_MIRROR_KEYS = ['setKind', 'setCount', 'setMembers', 'seriesSlug', 'issueN'] as const;
/** At most this many members are mirrored onto a set's listing row (a series holds up to 100). */
const SET_MEMBERS_MIRROR_MAX = 100;

/** The published listing text (source language) a public gallery row shows. */
export interface PublishedListing {
  name: string;
  overview: string;
  /** The published snapshot's card facts (style name, page aspect, page counts); absent = leave the row's as they are. */
  facts?: ListingFacts;
}

export interface MirrorArgs {
  projectId: string;
  userId: string;
  isPublic: boolean;
  shareSlug: string | null;
  publicCover: string | null;
  publishedAt: number | null;
  /** Written only while public (name + state.overview); private rows keep the owner's live text. */
  listing?: PublishedListing;
  /**
   * projects.content_rating (comic_safety.sql; service role only — a DB guard keeps clients out):
   * the publish gate's rating on publish, null on unpublish, undefined = leave it as it is.
   */
  contentRating?: ContentRating | null;
  /** PUB-2: the series keys (absent: every series key is removed from the row). */
  series?: SeriesMirror;
  /**
   * PUB-5: when the publication comes out (epoch ms), mirrored as state.releaseAt so every Library list leaves it out
   * until then (services/publicListing.ts) and Coming soon lists it. Absent or null: removed from the row.
   */
  releaseAt?: number | null;
}

/** Thrown by upsert when the slug (or asset key) collides; the caller mints a new one and retries. */
export class SlugTakenError extends Error {
  constructor() {
    super('slug taken');
    this.name = 'SlugTakenError';
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const ms = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const t = typeof v === 'number' ? v : Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
};
const iso = (v: number | null | undefined): string | null => (typeof v === 'number' && Number.isFinite(v) ? new Date(v).toISOString() : null);
type PgError = { code?: string; message?: string };
const pgCode = (err: unknown): string => String((err as PgError)?.code || '').toUpperCase();
const isMissingTable = (err: unknown) => pgCode(err) === '42P01' || pgCode(err) === 'PGRST205' || pgCode(err) === 'PGRST202';
const isInvalidId = (err: unknown) => pgCode(err) === '22P02';
/** An update naming a column the database doesn't have yet (Postgres 42703, PostgREST PGRST204). */
const isMissingColumn = (err: unknown) => pgCode(err) === '42703' || pgCode(err) === 'PGRST204';

/** The projects.content_rating value to write: a known rating, null to clear, undefined to leave alone. */
const ratingColumn = (r: ContentRating | null | undefined): ContentRating | null | undefined =>
  r === null ? null : r === undefined ? undefined : isContentRating(r) ? r : undefined;

const unavailable = (err: unknown, action: string): StudioError => {
  logger.error('comic_publication_store_error', {
    action,
    code: pgCode(err),
    message: (err as PgError)?.message,
    hint: isMissingTable(err) ? 'apply server/sql/comic_publications.sql' : undefined
  });
  return new StudioError('NOT_AVAILABLE', isMissingTable(err) ? "Publishing isn't set up on this server yet." : "Couldn't reach publishing right now. Please try again.", {
    status: 503,
    retryable: !isMissingTable(err),
    cause: err
  });
};

// ── Row mapping ──────────────────────────────────────────────────────────────

const COLUMNS =
  'id, project_id, user_id, status, visibility, slug, asset_key, languages, default_lang, start_page, allow_download, allow_embed, show_creator, snapshot, card, published_rev, safety, views_count, first_published_at, published_at, unpublished_at, updated_at';

export function rowFromDb(r: Record<string, unknown>): PublicationRow {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    userId: String(r.user_id),
    status: (r.status === 'live' || r.status === 'suspended' ? r.status : 'unpublished') as PublicationRow['status'],
    visibility: r.visibility === 'public' ? 'public' : 'unlisted',
    slug: typeof r.slug === 'string' ? r.slug : null,
    assetKey: typeof r.asset_key === 'string' ? r.asset_key : null,
    languages: Array.isArray(r.languages) ? r.languages.filter((l): l is string => typeof l === 'string') : [],
    defaultLang: typeof r.default_lang === 'string' ? r.default_lang : null,
    startPage: typeof r.start_page === 'number' ? r.start_page : null,
    allowDownload: r.allow_download !== false,
    allowEmbed: r.allow_embed !== false,
    showCreator: r.show_creator === true,
    snapshot: isRecord(r.snapshot) ? (r.snapshot as unknown as ComicDoc) : null,
    card: (isRecord(r.card) ? r.card : {}) as PublicationRow['card'],
    publishedRev: typeof r.published_rev === 'number' ? r.published_rev : 0,
    safety: isRecord(r.safety) ? r.safety : {},
    viewsCount: typeof r.views_count === 'number' ? r.views_count : Number(r.views_count) || 0,
    firstPublishedAt: ms(r.first_published_at),
    publishedAt: ms(r.published_at),
    unpublishedAt: ms(r.unpublished_at),
    updatedAt: ms(r.updated_at) ?? Date.now()
  };
}

/** comic_publications.id is a uuid: only an id of that shape is sent on insert (anything else lets the default mint one). */
/** Suspended rows, and accounts that asked to be deleted, one sweep reads at most. */
const SUSPENDED_SCAN_ROWS = 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rowToDb(row: PublicationRow): Record<string, unknown> {
  return {
    project_id: row.projectId,
    user_id: row.userId,
    status: row.status,
    visibility: row.visibility,
    slug: row.slug,
    asset_key: row.assetKey,
    languages: row.languages,
    default_lang: row.defaultLang ?? null,
    start_page: row.startPage ?? null,
    allow_download: row.allowDownload,
    allow_embed: row.allowEmbed,
    show_creator: row.showCreator,
    snapshot: row.snapshot,
    card: row.card,
    published_rev: row.publishedRev,
    safety: row.safety,
    first_published_at: iso(row.firstPublishedAt),
    published_at: iso(row.publishedAt),
    unpublished_at: iso(row.unpublishedAt),
    updated_at: iso(row.updatedAt ?? Date.now()),
    // PUB-5: written only when the row says (a schedule, or clearing one); otherwise the column is left alone, so a
    // server without comic_release_schedule.sql never sees the column named.
    ...(row.releaseAt !== undefined ? { release_at: iso(row.releaseAt) } : {})
  };
}

const statsFromDb = (r: Record<string, unknown>): StatsRow => ({
  day: String(r.day),
  views: Number(r.views) || 0,
  uniques: Number(r.uniques) || 0,
  completes: Number(r.completes) || 0,
  byChannel: isRecord(r.by_channel) ? Object.fromEntries(Object.entries(r.by_channel).map(([k, v]) => [k, Number(v) || 0])) : {}
});

const dayIso = (t: number) => new Date(t).toISOString().slice(0, 10);

// ── Supabase ─────────────────────────────────────────────────────────────────

export function createSupabasePublicationStore(opts: { admin?: () => SupabaseClient; now?: () => number } = {}): PublicationBackend {
  const admin = opts.admin || getSupabaseAdmin;
  const now = opts.now || (() => Date.now());

  return {
    async get(projectId, userId) {
      if (!projectId || !userId) return null;
      const { data, error } = await admin().from('comic_publications').select(COLUMNS).eq('project_id', projectId).eq('user_id', userId).maybeSingle();
      if (error) {
        if (isInvalidId(error)) return null;
        if (isMissingTable(error)) return null;
        throw unavailable(error, 'load');
      }
      return data ? rowFromDb(data as Record<string, unknown>) : null;
    },

    async upsert(row) {
      // Owner-scoped update first; insert only when this owner has no row. Never re-homes a row:
      // an insert that collides on project_id (someone else's row) is refused.
      // jsonb-safe (P2-GATE L5): a NUL or half an emoji anywhere in the snapshot, card or safety
      // would make Postgres refuse the whole row (22P05 / 22P02) and so fail the publish.
      const payload = rowToDb(jsonbSafe(row));
      const db = admin();
      const collision = (error: unknown) => pgCode(error) === '23505' && /slug|asset_key/i.test(`${(error as PgError).message || ''}`);
      const { data: hit, error } = await db.from('comic_publications').update(payload).eq('project_id', row.projectId).eq('user_id', row.userId).select('id');
      if (error) {
        if (collision(error)) throw new SlugTakenError();
        throw unavailable(error, 'save');
      }
      if (Array.isArray(hit) && hit.length > 0) return;
      // A first row keeps the id the publish minted: it is frozen into the snapshot as doc.id, which
      // readers key their resume position and the once-per-session intro on, so the DB must not mint
      // its own (the next update would then rewrite doc.id). Updates never send `id`.
      const { error: insertError } = await db.from('comic_publications').insert(typeof row.id === 'string' && UUID_RE.test(row.id) ? { ...payload, id: row.id } : payload);
      if (insertError) {
        if (collision(insertError)) throw new SlugTakenError();
        if (pgCode(insertError) === '23505') throw new StudioError('FORBIDDEN', "You don't have access to this comic.", { status: 403, cause: insertError });
        throw unavailable(insertError, 'save');
      }
    },

    async stats(id, days) {
      if (!id) return [];
      const since = dayIso(now() - (Math.max(1, days) - 1) * 86_400_000);
      const { data, error } = await admin()
        .from('comic_publication_stats')
        .select('day, views, uniques, completes, by_channel')
        .eq('publication_id', id)
        .gte('day', since)
        .order('day', { ascending: true });
      if (error) {
        logger.warn('comic_publication_stats_failed', { code: pgCode(error) });
        throw new Error('Reader activity is unavailable');
      }
      return (Array.isArray(data) ? data : []).map((r) => statsFromDb(r as Record<string, unknown>));
    },

    async getLivePublic(projectId) {
      if (!projectId) return null;
      const db = admin();
      const { data, error } = await db
        .from('comic_publications')
        .select(COLUMNS)
        .eq('project_id', projectId)
        .eq('status', 'live')
        .eq('visibility', 'public')
        .maybeSingle();
      if (error) {
        if (isInvalidId(error) || isMissingTable(error)) return null;
        throw unavailable(error, 'load');
      }
      if (!data) return null;
      const flags = await db.from('projects').select('is_forced_private').eq('id', projectId).maybeSingle();
      // Fail closed: a moderation lookup that errors serves nothing.
      if (flags.error && pgCode(flags.error) !== '42703') return null;
      if ((flags.data as { is_forced_private?: boolean } | null)?.is_forced_private === true) return null;
      return rowFromDb(data as Record<string, unknown>);
    },

    async projectFlags(projectId, userId) {
      const db = admin();
      const first = await db.from('projects').select('id, is_forced_private').eq('id', projectId).eq('user_id', userId).maybeSingle();
      if (first.error) {
        if (isInvalidId(first.error)) return { exists: false, forcedPrivate: false };
        if (pgCode(first.error) !== '42703') throw unavailable(first.error, 'load');
        const fallback = await db.from('projects').select('id').eq('id', projectId).eq('user_id', userId).maybeSingle();
        if (fallback.error) throw unavailable(fallback.error, 'load');
        return { exists: !!fallback.data, forcedPrivate: false };
      }
      const row = first.data as { is_forced_private?: boolean } | null;
      return { exists: !!row, forcedPrivate: row?.is_forced_private === true };
    },

    async mirrorProject({ projectId, userId, isPublic, shareSlug, publicCover, publishedAt, listing, contentRating, series, releaseAt }) {
      const db = admin();
      const { data, error } = await db.from('projects').select('state').eq('id', projectId).eq('user_id', userId).maybeSingle();
      if (error) throw unavailable(error, 'save');
      if (!data) throw new StudioError('NOT_FOUND', "That comic doesn't exist or you don't have access to it.", { status: 404 });
      // jsonb-safe: the published title/blurb and the stored state it is merged into (a NUL or lone
      // surrogate in either would make the mirror — and so the publish — fail).
      const state = jsonbSafe(mirrorState(isRecord((data as { state?: unknown }).state) ? ((data as { state: Record<string, unknown> }).state) : {}, { isPublic, shareSlug, publicCover, publishedAt, listing, series, releaseAt }));
      const patch: Record<string, unknown> = { is_public: isPublic, state };
      if (isPublic && listing) patch.name = jsonbSafeText(listingName(listing.name));
      const rating = ratingColumn(contentRating);
      if (rating !== undefined) patch.content_rating = rating;
      let { error: updateError } = await db.from('projects').update(patch).eq('id', projectId).eq('user_id', userId);
      if (updateError && 'content_rating' in patch && isMissingColumn(updateError)) {
        // comic_safety.sql (which adds the column) isn't applied yet: mirror everything else; the
        // gallery then shows no rating, which its filter treats as "not kids-friendly".
        logger.warn('comic_publication_rating_column_missing', { code: pgCode(updateError), hint: 'apply server/sql/comic_safety.sql' });
        delete patch.content_rating;
        ({ error: updateError } = await db.from('projects').update(patch).eq('id', projectId).eq('user_id', userId));
      }
      if (updateError) throw unavailable(updateError, 'save');
    },

    async patchIf(projectId, userId, expect, patch) {
      // The row is still the one read when its updated_at falls in the same millisecond (a row written by the database's
      // own now() carries microseconds the read dropped). This write moves it past that millisecond, so a second refresh
      // that read the same row loses the race and reads again.
      const payload: Record<string, unknown> = { snapshot: jsonbSafe(patch.snapshot), updated_at: iso(Math.max(now(), expect.updatedAt + 1)) };
      if (patch.card) payload.card = jsonbSafe(patch.card);
      if (patch.safety) payload.safety = jsonbSafe(patch.safety);
      const { data, error } = await admin()
        .from('comic_publications')
        .update(payload)
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .eq('status', 'live')
        .eq('slug', expect.slug)
        .eq('asset_key', expect.assetKey)
        .gte('updated_at', iso(expect.updatedAt))
        .lt('updated_at', iso(expect.updatedAt + 1))
        .select('id');
      if (error) throw unavailable(error, 'save');
      return Array.isArray(data) && data.length > 0;
    },

    async getMany(projectIds, userId) {
      const ids = [...new Set(projectIds)].filter((id) => typeof id === 'string' && id.length > 0);
      if (!ids.length || !userId) return [];
      const db = admin();
      const [pubs, flags] = await Promise.all([
        db.from('comic_publications').select(COLUMNS).in('project_id', ids).eq('user_id', userId),
        db.from('projects').select('id, is_forced_private').in('id', ids).eq('user_id', userId)
      ]);
      if (pubs.error) {
        if (isInvalidId(pubs.error) || isMissingTable(pubs.error)) return [];
        throw unavailable(pubs.error, 'load');
      }
      // Fail closed: without the moderation flags nothing is listed.
      if (flags.error) throw unavailable(flags.error, 'load');
      const open = new Set(
        (Array.isArray(flags.data) ? (flags.data as { id: unknown; is_forced_private?: boolean }[]) : []).filter((p) => p.is_forced_private !== true).map((p) => String(p.id))
      );
      return (Array.isArray(pubs.data) ? pubs.data : []).map((r) => rowFromDb(r as Record<string, unknown>)).filter((row) => open.has(row.projectId));
    },

    async releaseColumnReady() {
      return releaseColumnProbe(admin, now);
    },

    async publicUsername(userId) {
      try {
        const { data } = await admin().from('profiles').select('username').eq('id', userId).maybeSingle();
        const name = (data as { username?: unknown } | null)?.username;
        return typeof name === 'string' && /^[A-Za-z0-9_.-]{2,40}$/.test(name) ? name : undefined;
      } catch {
        return undefined;
      }
    },

    async orphanKeys(limit) {
      const { data, error } = await admin().rpc('comic_publication_orphan_keys', { p_limit: limit });
      if (error) {
        logger.warn('comic_publication_orphan_scan_failed', { code: pgCode(error) });
        return [];
      }
      return (Array.isArray(data) ? data : []).map((k) => (typeof k === 'string' ? k : String((k as Record<string, unknown>)?.comic_publication_orphan_keys ?? ''))).filter((k) => /^[A-Za-z0-9]{22}$/.test(k));
    },

    async editorialKeys() {
      // The one guard every pub/ deletion asks (originals/protectedKeys.ts): unreadable, a missing table included, is null.
      const keys = await protectedEditionKeys(admin);
      return keys ? [...keys] : null;
    },

    async getByProject(projectId) {
      if (!projectId) return null;
      const { data, error } = await admin().from('comic_publications').select(COLUMNS).eq('project_id', projectId).maybeSingle();
      if (error) {
        if (isInvalidId(error) || isMissingTable(error)) return null;
        throw unavailable(error, 'load');
      }
      return data ? rowFromDb(data as Record<string, unknown>) : null;
    },

    async suspendedKeys(limit, olderThanMs) {
      // An account that asked to be deleted has its comics suspended for 30 days and may still be kept: its pictures wait
      // for the purge (services/accountDeletion.ts). Read first: an account kept between the two reads is still left out,
      // and one that asks between them has rows too young to sweep. When the whole list can't be read, nothing is swept.
      const asked = await admin().from('account_deletions').select('user_id').limit(SUSPENDED_SCAN_ROWS);
      const known = !asked.error || isMissingTable(asked.error);
      const leaving = new Set(((asked.data as { user_id: unknown }[] | null) || []).map((r) => String(r.user_id)));
      if (!known || leaving.size >= SUSPENDED_SCAN_ROWS) {
        logger.warn('comic_publication_suspended_scan_failed', { code: known ? 'too_many' : pgCode(asked.error) });
        return [];
      }
      const { data, error } = await admin()
        .from('comic_publications')
        .select('asset_key, user_id')
        .eq('status', 'suspended')
        .not('asset_key', 'is', null)
        .lt('updated_at', iso(olderThanMs))
        .order('updated_at', { ascending: false })
        .limit(SUSPENDED_SCAN_ROWS);
      if (error) {
        logger.warn('comic_publication_suspended_scan_failed', { code: pgCode(error) });
        return [];
      }
      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      return rows.filter((r) => !leaving.has(String(r.user_id ?? '')))
        .map((r) => String(r.asset_key ?? '')).filter((k) => /^[A-Za-z0-9]{22}$/.test(k)).slice(0, Math.max(1, limit));
    }
  };
}

// ── PUB-5: the release column probe ─────────────────────────────────────────

/** How long a "not there" answer is kept before asking again (an apply is picked up within this). */
export const RELEASE_PROBE_RETRY_MS = 5 * 60_000;
let releaseProbe: { ready: boolean; at: number } | null = null;

/**
 * Whether comic_publications.release_at exists: one `select release_at limit 1` (service role). A yes is kept for the
 * process (a column is never dropped under a running server); a no, or a failed read, is asked again after
 * RELEASE_PROBE_RETRY_MS. Never throws: anything unexpected reads as "not ready" (scheduling stays off).
 */
export async function releaseColumnProbe(admin: () => SupabaseClient, now: () => number = () => Date.now()): Promise<boolean> {
  if (releaseProbe?.ready) return true;
  if (releaseProbe && now() - releaseProbe.at < RELEASE_PROBE_RETRY_MS) return false;
  let ready = false;
  try {
    const { error } = await admin().from('comic_publications').select('release_at').limit(1);
    ready = !error;
    if (error && !isMissingColumn(error) && !isMissingTable(error)) logger.warn('comic_release_probe_failed', { code: pgCode(error) });
  } catch (err) {
    logger.warn('comic_release_probe_failed', { message: (err as Error)?.message });
  }
  releaseProbe = { ready, at: now() };
  return ready;
}
/** Tests: forget the probe's answer. */
export const __resetReleaseProbe = (): void => {
  releaseProbe = null;
};

/** projects.name of a public listing: the published title, collapsed and clamped (≤ 200). */
export const listingName = (title: string): string => (String(title || '').replace(/\s+/g, ' ').trim() || 'Untitled comic').slice(0, 200);

/** The listing-state mirror for a visibility change (pure; shared by both stores). */
export function mirrorState(
  existing: Record<string, unknown>,
  m: { isPublic: boolean; shareSlug: string | null; publicCover: string | null; publishedAt: number | null; listing?: PublishedListing; series?: SeriesMirror; releaseAt?: number | null }
): Record<string, unknown> {
  const state: Record<string, unknown> = { ...existing };
  // PUB-5: the release time is the server's alone: set from this write (a live link only), or removed.
  const releaseAt = readReleaseAt(m.releaseAt);
  if (releaseAt !== undefined && m.shareSlug) state.releaseAt = releaseAt;
  else delete state.releaseAt;
  // PUB-2: the series keys are the server's alone: set from this publish, or removed (a forged one never survives).
  for (const key of SERIES_MIRROR_KEYS) delete state[key];
  const s = m.series;
  if (s?.setKind === 'series' || s?.setKind === 'collection') {
    state.setKind = s.setKind;
    if (Number.isInteger(s.setCount) && (s.setCount as number) >= 0) state.setCount = s.setCount;
    const members = (Array.isArray(s.setMembers) ? s.setMembers : [])
      .filter((x) => !!x && typeof x.s === 'string' && SLUG_RE.test(x.s) && Number.isInteger(x.n) && x.n >= 1 && x.n <= 100)
      .slice(0, SET_MEMBERS_MIRROR_MAX)
      .map((x) => ({ s: x.s, n: x.n }));
    if (members.length) state.setMembers = members;
  }
  if (s?.seriesSlug && SLUG_RE.test(s.seriesSlug) && Number.isInteger(s.issueN) && (s.issueN as number) >= 1) {
    state.seriesSlug = s.seriesSlug;
    state.issueN = s.issueN;
  }
  if (m.shareSlug && SLUG_RE.test(m.shareSlug)) state.shareSlug = m.shareSlug;
  else delete state.shareSlug;
  if (m.publicCover && m.publicCover.startsWith('pub/')) state.publicCover = m.publicCover;
  else delete state.publicCover;
  if (m.isPublic) {
    // The gallery cover is the opaque published copy, never a live draft path.
    if (m.publicCover && m.publicCover.startsWith('pub/')) state.coverImageId = m.publicCover;
    else delete state.coverImageId;
    // S4: nothing a public reader could sign or show besides that copy. coverImageUrl, panels[].imageUrl/
    // imageId and styleVariants[] are owner-written (the classic editor's listing state), so a public listing
    // row never carries them — the gallery, profile and image proxy then have no private path to fall back
    // to. Only keys that are present are emptied (a clean row gains none); the owner's own state is untouched
    // (the doc mirror restores these on the next private save).
    delete state.coverImageUrl;
    // dr-chatlink: the owner's Chat status (stage counts, what waits on them) is private-row only.
    delete state.studioStatus;
    if (state.panels !== undefined) state.panels = [];
    if (state.styleVariants !== undefined) state.styleVariants = [];
    state.stylePrompt = '';
    // The gallery blurb is the PUBLISHED logline (it passed the gate), never a later live edit.
    if (m.listing) state.overview = String(m.listing.overview || '').slice(0, 600);
    // So are the card facts, at every publish and update: the doc mirror keeps them while the row is public.
    const facts = m.listing?.facts;
    if (facts) {
      for (const key of LISTING_FACT_KEYS) {
        if (facts[key] === undefined) delete state[key];
        else state[key] = facts[key];
      }
    }
  } else if (typeof state.coverImageId === 'string' && state.coverImageId.startsWith('pub/')) {
    // Leaving public: drop the published cover; the doc mirror restores the owner's own cover on its next save.
    delete state.coverImageId;
  }
  if (m.publishedAt && !(typeof state.publishedAt === 'number' || typeof state.publishedAt === 'string')) state.publishedAt = m.publishedAt;
  return state;
}

// ── Memory (tests) ───────────────────────────────────────────────────────────

export interface MemoryProject {
  userId: string;
  isPublic: boolean;
  forcedPrivate: boolean;
  state: Record<string, unknown>;
  name?: string;
  /** projects.content_rating (server-written mirror of the publish-time rating). */
  contentRating?: ContentRating | null;
}

export interface MemoryPublicationStore extends PublicationBackend {
  readonly rows: Map<string, PublicationRow>;
  readonly projects: Map<string, MemoryProject>;
  readonly statsRows: Map<string, StatsRow[]>;
  /**
   * What the anon RPC comic_public_payload returns for a slug (null = the canonical 404). PUB-5: before a scheduled
   * release (the release column still ahead of `now`), the teaser shape: no doc, `teaser: true`, the time, and the
   * issue's series pointer.
   */
  rpcPayload(slug: string, now?: number): { publication: Record<string, unknown>; doc?: ComicDoc | null; teaser?: true; issueOf?: unknown } | null;
  /** PUB-5: whether the release column is there (scheduling on); tests flip it. */
  releaseColumn: boolean;
  /** Accounts that asked to be deleted (account_deletions): their suspended rows are not swept. */
  readonly leaving: Set<string>;
  /** Moderation hold (the DB trigger suspends the live publication). */
  forcePrivate(projectId: string): void;
  seedProject(projectId: string, userId: string): void;
  upserts: number;
  /** PUB-2: conditional patches that landed (patchIf), and row reads (get and getMany calls). */
  patches: number;
  reads: number;
}

const cloneJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function createMemoryPublicationStore(): MemoryPublicationStore {
  const rows = new Map<string, PublicationRow>();
  const projects = new Map<string, MemoryProject>();
  const statsRows = new Map<string, StatsRow[]>();
  let ids = 0;
  const store: MemoryPublicationStore = {
    rows,
    projects,
    statsRows,
    leaving: new Set<string>(),
    upserts: 0,
    patches: 0,
    reads: 0,
    seedProject(projectId, userId) {
      if (!projects.has(projectId)) projects.set(projectId, { userId, isPublic: false, forcedPrivate: false, state: {} });
    },
    forcePrivate(projectId) {
      const p = projects.get(projectId);
      if (p) {
        p.forcedPrivate = true;
        p.isPublic = false;
      }
      const row = rows.get(projectId);
      if (row && row.status === 'live') rows.set(projectId, { ...row, status: 'suspended', updatedAt: Date.now() });
    },
    async get(projectId, userId) {
      store.reads += 1;
      const row = rows.get(projectId);
      return row && row.userId === userId ? cloneJson(row) : null;
    },
    async upsert(row) {
      for (const [pid, other] of rows) {
        if (pid === row.projectId) continue;
        if ((row.slug && other.slug === row.slug) || (row.assetKey && other.assetKey === row.assetKey)) throw new SlugTakenError();
      }
      const prev = rows.get(row.projectId);
      if (prev && prev.userId !== row.userId) throw new StudioError('FORBIDDEN', 'not yours', { status: 403 });
      if (row.status === 'live' && (!row.slug || !row.assetKey || !row.snapshot)) throw new Error('comic_publications_live_complete');
      if (row.slug && !SLUG_RE.test(row.slug)) throw new Error('comic_publications_slug_shape');
      ids += 1;
      // Same rule as production: what is stored is jsonb-safe (tests store what production stores). The release column
      // (PUB-5) keeps its value unless the write names it, as an UPDATE that leaves release_at out does.
      const releaseAt = row.releaseAt !== undefined ? row.releaseAt : prev?.releaseAt;
      rows.set(row.projectId, cloneJson(jsonbSafe({ ...row, id: prev?.id || row.id || `pub-${ids}`, ...(releaseAt !== undefined ? { releaseAt } : {}) })));
      store.upserts += 1;
    },
    async stats(id, days) {
      return cloneJson((statsRows.get(id) || []).slice(-Math.max(1, days)));
    },
    async getLivePublic(projectId) {
      const row = rows.get(projectId);
      const project = projects.get(projectId);
      if (!row || row.status !== 'live' || row.visibility !== 'public' || project?.forcedPrivate) return null;
      return cloneJson(row);
    },
    async projectFlags(projectId, userId) {
      const p = projects.get(projectId);
      return { exists: !!p && p.userId === userId, forcedPrivate: !!p?.forcedPrivate };
    },
    async mirrorProject({ projectId, userId, isPublic, shareSlug, publicCover, publishedAt, listing, contentRating, series, releaseAt }) {
      const p = projects.get(projectId);
      if (!p || p.userId !== userId) throw new StudioError('NOT_FOUND', 'missing', { status: 404 });
      p.isPublic = isPublic && !p.forcedPrivate;
      p.state = jsonbSafe(mirrorState(p.state, { isPublic, shareSlug, publicCover, publishedAt, listing, series, releaseAt }));
      if (isPublic && listing) p.name = jsonbSafeText(listingName(listing.name));
      const rating = ratingColumn(contentRating);
      if (rating !== undefined) p.contentRating = rating;
    },
    async publicUsername() {
      return 'maya_draws';
    },
    async patchIf(projectId, userId, expect, patch) {
      const row = rows.get(projectId);
      if (!row || row.userId !== userId || row.status !== 'live' || row.slug !== expect.slug || row.assetKey !== expect.assetKey || row.updatedAt !== expect.updatedAt) return false;
      rows.set(
        projectId,
        cloneJson(jsonbSafe({ ...row, snapshot: patch.snapshot, ...(patch.card ? { card: patch.card } : {}), ...(patch.safety ? { safety: patch.safety } : {}), updatedAt: Math.max(Date.now(), (row.updatedAt ?? 0) + 1) }))
      );
      store.patches += 1;
      return true;
    },
    async getMany(projectIds, userId) {
      store.reads += 1;
      return [...new Set(projectIds)].flatMap((id) => {
        const row = rows.get(id);
        const p = projects.get(id);
        return row && row.userId === userId && p && p.userId === userId && !p.forcedPrivate ? [cloneJson(row)] : [];
      });
    },
    async orphanKeys() {
      return [];
    },
    async editorialKeys() {
      return [];
    },
    async getByProject(projectId) {
      const row = rows.get(projectId);
      return row ? cloneJson(row) : null;
    },
    async suspendedKeys(limit, olderThanMs) {
      return [...rows.values()]
        .filter((r) => r.status === 'suspended' && r.assetKey && (r.updatedAt ?? 0) < olderThanMs && !store.leaving.has(r.userId))
        .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
        .slice(0, Math.max(1, limit))
        .map((r) => r.assetKey!);
    },
    releaseColumn: false,
    async releaseColumnReady() {
      return store.releaseColumn;
    },
    rpcPayload(slug, now = Date.now()) {
      if (!SLUG_RE.test(slug)) return null;
      for (const row of rows.values()) {
        if (row.slug !== slug || row.status !== 'live' || projects.get(row.projectId)?.forcedPrivate) continue;
        const publication = {
          slug: row.slug,
          visibility: row.visibility,
          languages: row.languages,
          defaultLang: row.defaultLang,
          startPage: row.startPage,
          allowDownload: row.allowDownload,
          allowEmbed: row.allowEmbed,
          publishedAt: row.publishedAt,
          updatedAt: row.updatedAt,
          assetKey: row.assetKey,
          card: row.card,
          // Same rule as the SQL: only a known rating, frozen in safety.rating (older rows: no key).
          ...(isContentRating(row.safety?.rating) ? { rating: row.safety.rating } : {})
        };
        // PUB-5, as comic_release_schedule.sql: before the release only the card, the rating and the time.
        if (typeof row.releaseAt === 'number' && row.releaseAt > now) {
          const issueOf = (row.snapshot as { issueOf?: unknown } | null)?.issueOf;
          return { publication: { ...publication, releaseAt: row.releaseAt }, teaser: true, ...(issueOf ? { issueOf: cloneJson(issueOf) } : {}) };
        }
        return { publication, doc: cloneJson(row.snapshot) };
      }
      return null;
    }
  };
  return store;
}
