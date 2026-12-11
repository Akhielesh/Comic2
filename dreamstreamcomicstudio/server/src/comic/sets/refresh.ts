// The series page (PUB-2; docs/features/series-and-collections.md): its publish, its readiness, and the refresh that
// keeps it true whenever an issue's public state changes. A series is a comic project like any other, so its page is one
// comic_publications row with its own slug, opaque pub/<key>/ folder and link card; what it holds is the issues' PUBLIC
// cards (slugs, titles, page counts, ratings and covers copied into its own pub/<key>/m/), never project ids.
//
// The visibility rule (owner decision 17, set.ts visibilityAtLeast), enforced here and nowhere else:
//   - a series lists only issues at least as public as itself (a public series lists public issues only; an unlisted
//     series lists unlisted and public ones), that are live, not held by moderation, with a known rating;
//   - an issue's snapshot links to its series (`issueOf`) only when the series is at least as public as the issue.
//
// refreshSetsOf runs inside every server path that changes an issue's public state (publish, update, new link,
// unpublish, the moderation takedown) and after every membership change — events, never a timer. It reads every issue's
// row in one batch (getMany), removes a dropped issue's copied cover FIRST (so a held cover is gone even if the rest
// fails), rebuilds the cards from the live rows, copies only covers the page does not hold yet (a few at a time), sets
// the series rating to the most grown-up issue's, and writes the series row and each issue's pointer only if that row
// was not written since it was read (patchIf on updated_at), so it never overwrites a newer publish, a settings Update or
// another refresh. It takes no session lock.
//
// What a pointer says is the series' PUBLISHED title (the words that passed the publish text gate when the series page
// went out), never the series' live private title: renaming a series changes what readers see only when its page is
// published again. An issue that leaves its series (removed, the series deleted) loses its pointer (dropSeriesLinks).

import crypto from 'node:crypto';
import { DEFAULT_FORMAT, DEFAULT_SETTINGS, type AssetRef, type ComicDoc } from '../../../../shared/comic/doc.js';
import { PUBLISH_DEFAULTS, type PublishReadiness, type PublishRequest, type ShareCard } from '../../../../shared/comic/publication.js';
import { youngCreatorOf } from '../../../../shared/comic/capabilities.js';
import {
  isSetDoc,
  issuesWord,
  maxRating,
  readPublicPointer,
  seriesOf,
  visibilityAtLeast,
  type PublicSeries,
  type PublicSeriesPointer,
  type PublicSetMember
} from '../../../../shared/comic/release/set.js';
import { logger } from '../../lib/logger.js';
import type { PublicationRow } from '../publication/index.js';
import {
  buildView,
  HELD_MESSAGE,
  isLiveish,
  mapLimit,
  mirrorOps,
  parsePublishRequest,
  publicationDeps,
  publicationRatingOf,
  PublishError,
  refuseIfHeldMeanwhile,
  takePublishBudget,
  withLock,
  type PublishOutcome
} from '../publication/publication.js';
import { buildShareCard, cleanText, contentFingerprint } from '../publication/snapshot.js';
import { SlugTakenError } from '../publication/store.js';
import { getStudioSession } from '../session.js';
import { createSupabaseDocStore } from '../store.js';
import type { AssetStore, DocStore, StudioContext } from '../types.js';

// ── Dependencies (injectable for tests) ──────────────────────────────────────

type CopyAssets = Pick<AssetStore, 'copyObject' | 'remove'>;
let overrides: { docs?: DocStore; assets?: CopyAssets } = {};
let defaultDocs: DocStore | null = null;
let defaultAssets: CopyAssets | null = null;
const docs = (): DocStore => overrides.docs ?? (defaultDocs ??= createSupabaseDocStore());
const copyAssets = async (): Promise<CopyAssets> => {
  if (overrides.assets) return overrides.assets;
  if (!defaultAssets) {
    const { createSupabaseAssetStore } = await import('../assets.js');
    defaultAssets = createSupabaseAssetStore();
  }
  return defaultAssets;
};
/** The doc store the series flows use outside a route (the refresh, the rename hook). */
export const seriesDocStore = (): DocStore => docs();
/** Tests: swap the doc store and the asset store the refresh uses; returns a restore function. */
export function configureSeriesRefresh(next: { docs?: DocStore; assets?: CopyAssets }): () => void {
  const prev = overrides;
  overrides = { ...overrides, ...next };
  return () => {
    overrides = prev;
  };
}

// ── The issue cards ──────────────────────────────────────────────────────────

const sha12 = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
/** Where an issue's cover copy lives in the series' folder: one name per issue and source, never its project id. */
export const memberCoverPath = (assetKey: string, memberId: string, src: string): string => `pub/${assetKey}/m/${sha12(memberId)}-${sha12(src)}.webp`;
/** Every copy of one issue's cover in the series' folder (its prefix). */
const memberCoverPrefix = (assetKey: string, memberId: string): string => `pub/${assetKey}/m/${sha12(memberId)}-`;

/** The smallest published copy of an issue's cover (480 when it has one): what a series card shows. */
const coverSourceOf = (snapshot: ComicDoc | null): AssetRef | null => {
  const asset = snapshot?.cover?.render?.asset || snapshot?.pages?.[0]?.render?.asset;
  if (!asset?.path) return null;
  const small = (asset.variants || []).find((v) => v.w === 480);
  return small ? { ...asset, path: small.path, w: small.w, h: small.h, variants: [] } : asset;
};

interface Listed {
  memberId: string;
  row: PublicationRow & { slug: string; assetKey: string };
  card: PublicSetMember;
}

/** How many covers (or pointers) one refresh copies (or writes) at once. */
const PARALLEL = 4;

/**
 * The issues' publication rows, keyed by project: one batched read (getMany) where the store has it, else one read per
 * issue (test doubles). Projects that are gone, another person's or held by moderation are left out. null when the read
 * failed: a series page is never rebuilt from a read that did not happen (it keeps its last good list).
 */
async function memberRows(userId: string, ids: readonly string[]): Promise<Map<string, PublicationRow> | null> {
  const d = publicationDeps();
  const out = new Map<string, PublicationRow>();
  if (!ids.length) return out;
  try {
    if (d.store.getMany) {
      for (const row of await d.store.getMany(ids, userId)) out.set(row.projectId, row);
      return out;
    }
    for (const id of ids) {
      const row = await d.store.get(id, userId);
      if (!row) continue;
      const flags = await d.store.projectFlags(id, userId);
      if (flags.exists && !flags.forcedPrivate) out.set(id, row);
    }
    return out;
  } catch (err) {
    logger.warn('comic_series_member_read_failed', { message: (err as Error)?.message });
    return null;
  }
}

const issuesUnreadable = () =>
  new PublishError('NOT_AVAILABLE', 'The issues couldn’t be read just now, so nothing changed. Try again in a moment.', { status: 503, code: 'NOT_AVAILABLE' });

/** The issues a series at `visibility` lists, in series order (the rule above), with their public cards. */
async function listedMembers(
  userId: string,
  members: { projectId: string; n: number }[],
  visibility: 'unlisted' | 'public',
  known?: Map<string, PublicationRow>
): Promise<Listed[]> {
  const rows = known ?? (await memberRows(userId, members.map((m) => m.projectId)));
  if (!rows) throw issuesUnreadable();
  const out: Listed[] = [];
  for (const m of [...members].sort((a, b) => a.n - b.n)) {
    const row = rows.get(m.projectId);
    if (!row || !isLiveish(row) || row.status !== 'live' || !row.snapshot) continue;
    const rating = publicationRatingOf(row);
    if (!rating || !visibilityAtLeast(row.visibility, visibility)) continue;
    const card = (row.card && (row.card as ShareCard).v === 1 ? row.card : null) as ShareCard | null;
    out.push({
      memberId: m.projectId,
      row,
      card: {
        slug: row.slug,
        n: m.n,
        title: cleanText(card?.title || row.snapshot.brief?.title || `Issue ${m.n}`, 200),
        ...(card?.description ? { description: cleanText(card.description, 200) } : {}),
        pageCount: Array.isArray(row.snapshot.pages) ? row.snapshot.pages.length : 0,
        ...(row.snapshot.format?.pageAspect ? { aspect: row.snapshot.format.pageAspect } : {}),
        rating
      }
    });
  }
  return out;
}

/**
 * Copy each listed issue's cover into the series' folder, a few at a time. A copy the series page already holds (`have`:
 * its name is fixed by the issue and the source, so the same name is the same picture) is not copied again. Returns
 * every path the cards now name.
 */
async function copyCovers(assets: CopyAssets, assetKey: string, listed: Listed[], have: ReadonlySet<string> = new Set()): Promise<string[]> {
  const named = await mapLimit(listed, PARALLEL, async (l): Promise<string | null> => {
    const src = coverSourceOf(l.row.snapshot);
    if (!src || !src.path.startsWith(`pub/${l.row.assetKey}/`)) return null;
    const dst = memberCoverPath(assetKey, l.memberId, src.path);
    try {
      if (!have.has(dst)) await assets.copyObject(src.path, dst);
      l.card.cover = { path: dst, ...(src.w ? { w: src.w } : {}), ...(src.h ? { h: src.h } : {}) };
      return dst;
    } catch (err) {
      // A missing cover leaves the card without a picture; it is never left out of the series for that.
      logger.warn('comic_series_cover_copy_failed', { message: (err as Error)?.message });
      return null;
    }
  });
  return named.filter((p): p is string => !!p);
}

/** The covers a live series page already holds under `assetKey`. */
const coversHeld = (row: PublicationRow | null | undefined, assetKey: string): Set<string> =>
  new Set((row?.snapshot?.series?.members || []).map((m) => m.cover?.path).filter((p): p is string => !!p && p.startsWith(`pub/${assetKey}/m/`)));

/** The series' public list (snapshot.series). */
const publicSeries = (listed: Listed[]): PublicSeries => ({ kind: 'series', count: listed.length, members: listed.map((l) => l.card) });

/** A series' snapshot: its title and logline, issue 1's cover as its own, and the cards. No pages, no project ids. */
export function seriesSnapshot(doc: ComicDoc, listed: Listed[], meta: { publicationId: string; publishedAt: number; rev: number }): ComicDoc {
  const first = listed.find((l) => l.card.cover);
  const title = cleanText(doc.brief?.title || 'Untitled series', 200) || 'Untitled series';
  const logline = cleanText(doc.brief?.logline || '', 600);
  const coverAsset: AssetRef | undefined = first?.card.cover
    ? { path: first.card.cover.path, source: 'derived', at: meta.publishedAt, ...(first.card.cover.w ? { w: first.card.cover.w } : {}), ...(first.card.cover.h ? { h: first.card.cover.h } : {}) }
    : undefined;
  return {
    v: doc.v,
    id: meta.publicationId,
    createdAt: meta.publishedAt,
    updatedAt: meta.publishedAt,
    rev: meta.rev,
    brief: { title, ...(logline ? { logline } : {}), notes: [] },
    format: { ...DEFAULT_FORMAT, language: doc.format?.language || 'en', pageAspect: first?.card.aspect || DEFAULT_FORMAT.pageAspect },
    source: {},
    style: { status: 'empty', refs: [], options: [] },
    cast: [],
    places: [],
    pages: [],
    cover: { title, render: coverAsset ? { status: 'ready', asset: coverAsset, history: [] } : { status: 'none', history: [] } },
    planStatus: 'none',
    settings: { ...DEFAULT_SETTINGS },
    spend: { totalUsd: 0, byKind: {}, entries: [] },
    gate: null,
    conversation: [],
    series: publicSeries(listed)
  };
}

/** The series title a pointer prints: the title the live series page was published with (it passed the text gate). */
const publishedSeriesTitle = (seriesRow: PublicationRow | null): string => cleanText(seriesRow?.snapshot?.brief?.title || '', 120) || 'Series';

/** The pointer an issue's snapshot carries: only when the series is live and at least as public as the issue. */
const pointerFor = (seriesRow: PublicationRow | null, n: number, count: number, memberVisibility: string): PublicSeriesPointer | null =>
  seriesRow && isLiveish(seriesRow) && seriesRow.status === 'live' && seriesRow.snapshot && visibilityAtLeast(seriesRow.visibility, memberVisibility)
    ? { slug: seriesRow.slug!, title: publishedSeriesTitle(seriesRow), n, count }
    : null;

/**
 * Write each issue's `issueOf` pointer (or remove it), conditionally on the issue's own row, a few at a time. `known`
 * holds rows already read in this refresh; a row that moved on since is read again once.
 */
async function writePointers(
  userId: string,
  members: { projectId: string; n: number }[],
  seriesRow: PublicationRow | null,
  count: number,
  known?: Map<string, PublicationRow>
): Promise<void> {
  const d = publicationDeps();
  if (!d.store.patchIf || !members.length) return;
  const rows = known ?? (await memberRows(userId, members.map((m) => m.projectId)));
  if (!rows) return; // unreadable: the next change writes them
  await mapLimit(members, PARALLEL, async (m) => {
    let row: PublicationRow | null = rows.get(m.projectId) ?? null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (!row || !isLiveish(row) || row.status !== 'live' || !row.snapshot) return;
      const want = pointerFor(seriesRow, m.n, count, row.visibility);
      const have = readPublicPointer(row.snapshot.issueOf);
      if (JSON.stringify(have) === JSON.stringify(want)) return;
      const snapshot: ComicDoc = { ...row.snapshot };
      if (want) snapshot.issueOf = want;
      else delete snapshot.issueOf;
      const ok = await d.store.patchIf!(m.projectId, userId, { slug: row.slug!, assetKey: row.assetKey!, updatedAt: row.updatedAt }, { snapshot }).catch((err) => {
        logger.warn('comic_series_pointer_failed', { message: (err as Error)?.message });
        return true; // give up quietly: the issue's next publish writes it
      });
      if (ok) return;
      row = await d.store.get(m.projectId, userId).catch(() => null);
    }
  });
}

/** Issues that left their series (removed, or the series deleted): their public snapshots stop linking to it. */
export async function dropSeriesLinks(projectIds: readonly string[], userId: string): Promise<void> {
  try {
    await writePointers(
      userId,
      projectIds.map((projectId) => ({ projectId, n: 1 })),
      null,
      0
    );
  } catch (err) {
    logger.warn('comic_series_unlink_failed', { message: (err as Error)?.message });
  }
}

// ── Refresh ──────────────────────────────────────────────────────────────────

/** Rebuild a live series page from its issues' live rows and re-point every issue. Never throws. */
export async function refreshSet(setId: string, userId: string): Promise<void> {
  const d = publicationDeps();
  try {
    let setDoc: ComicDoc;
    try {
      setDoc = (await getStudioSession(setId, userId, docs())).doc;
    } catch {
      return; // the series is gone (or not this person's): nothing to refresh
    }
    if (!isSetDoc(setDoc)) return;
    const members = setDoc.set!.members;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const row = await d.store.get(setId, userId);
      const rows = await memberRows(userId, members.map((m) => m.projectId));
      // The issues could not be read: the page keeps its last good list until the next change.
      if (!rows) return;
      if (!row || !isLiveish(row) || row.status !== 'live' || !row.snapshot || !d.store.patchIf) {
        // No live series page: no issue may point at it.
        await writePointers(userId, members, null, 0, rows);
        return;
      }
      const assets = await copyAssets();
      const listed = await listedMembers(userId, members, row.visibility, rows);
      // A dropped issue's cover (held, unpublished, removed, less public) goes FIRST: a held cover never stays up
      // because a later step failed.
      const goneFirst = (row.snapshot.series?.members || [])
        .map((m) => m.cover?.path)
        .filter((p): p is string => !!p && !listed.some((l) => p.startsWith(memberCoverPrefix(row.assetKey!, l.memberId))));
      if (goneFirst.length) await assets.remove(goneFirst).catch((err) => logger.warn('comic_series_cover_remove_failed', { message: (err as Error)?.message }));
      const held = coversHeld(row, row.assetKey!);
      for (const p of goneFirst) held.delete(p);
      const written = await copyCovers(assets, row.assetKey!, listed, held);
      const snapshot = seriesSnapshot(setDoc, listed, { publicationId: String(row.snapshot.id || row.id || 'publication'), publishedAt: row.publishedAt ?? d.now(), rev: row.publishedRev });
      // The series keeps the text it was published with (it passed the gate then): only the list and cover change.
      snapshot.brief = row.snapshot.brief;
      snapshot.cover = { ...snapshot.cover, title: row.snapshot.cover?.title };
      const rating = maxRating(listed.map((l) => l.card.rating));
      const card = { ...(row.card as ShareCard) };
      const cover = snapshot.cover.render.asset;
      if (cover) card.coverUrl = d.publicUrl(cover.path);
      else delete card.coverUrl;
      const safety = { ...row.safety, ...(rating ? { rating } : {}) };
      if (!rating) delete safety.rating;
      const ok = await d.store.patchIf(setId, userId, { slug: row.slug!, assetKey: row.assetKey!, updatedAt: row.updatedAt }, { snapshot, card, safety });
      if (!ok) {
        logger.info('comic_series_refresh_raced', { setId });
        continue;
      }
      // Copies the new list no longer names (an issue's cover that changed) go now.
      const keep = new Set(written);
      const stale = (row.snapshot.series?.members || []).map((m) => m.cover?.path).filter((p): p is string => !!p && !keep.has(p) && !goneFirst.includes(p));
      if (stale.length) await assets.remove(stale).catch(() => undefined);
      try {
        await d.store.mirrorProject({
          projectId: setId,
          userId,
          isPublic: row.visibility === 'public',
          shareSlug: row.slug,
          publicCover: cover?.path ?? null,
          publishedAt: row.publishedAt ?? null,
          listing: { name: snapshot.brief.title, overview: snapshot.brief.logline || '' },
          contentRating: rating ?? null,
          series: { setKind: 'series', setCount: listed.length }
        });
      } catch (err) {
        logger.warn('comic_publication_mirror_failed', { projectId: setId, message: (err as Error)?.message });
      }
      await writePointers(userId, members, row, listed.length, rows);
      return;
    }
  } catch (err) {
    logger.warn('comic_series_refresh_failed', { setId, message: (err as Error)?.message });
  }
}

/**
 * After an issue's public state changed: its series page and its pointer follow. `doc` is the comic as the caller holds
 * it (the takedown passes none: it is read owner-scoped). A series itself refreshes its own page.
 */
export async function refreshSetsOf(projectId: string, userId: string, doc?: ComicDoc): Promise<void> {
  let current = doc;
  if (!current) {
    try {
      current = (await getStudioSession(projectId, userId, docs())).doc;
    } catch {
      return;
    }
  }
  if (isSetDoc(current)) return refreshSet(projectId, userId);
  const pointer = seriesOf(current);
  if (pointer) return refreshSet(pointer.setId, userId);
  // Not in a series (any more): its own snapshot never keeps a link to one.
  await dropSeriesLinks([projectId], userId);
}

// ── Readiness and publish ───────────────────────────────────────────────────

const visibilityOf = (req?: Pick<PublishRequest, 'visibility'>, row?: PublicationRow | null): 'unlisted' | 'public' =>
  req?.visibility === 'public' || req?.visibility === 'unlisted' ? req.visibility : row && isLiveish(row) ? row.visibility : 'unlisted';

/** A series' readiness: at least one issue live at the asked visibility (or more public), and a title. */
export async function seriesReadiness(ctx: StudioContext, doc: ComicDoc, req?: PublishRequest): Promise<PublishReadiness> {
  const row = await publicationDeps().store.get(ctx.projectId, ctx.userId).catch(() => null);
  const members = doc.set?.members ?? [];
  const listed = await listedMembers(ctx.userId, members, visibilityOf(req, row));
  const source = doc.format?.language || 'en';
  return {
    ok: listed.length > 0,
    drawnPages: 0,
    plannedPages: 0,
    missing: [],
    stalePages: [],
    safety: { status: 'cleared', blockedPages: [], reasons: [] },
    languages: [{ lang: source, publishable: true, blocking: [], requested: true }],
    series: { listed: listed.length, total: members.length }
  };
}

/** Publish or update a series page (the Share sheet's publish and "Also update the series page"). */
export async function publishSeries(ctx: StudioContext, rawReq: PublishRequest): Promise<PublishOutcome> {
  const req = parsePublishRequest(rawReq);
  const d = publicationDeps();
  takePublishBudget(ctx.userId, d.now());
  return withLock(ctx, async () => {
    const doc = ctx.session.doc;
    if (!isSetDoc(doc)) throw new PublishError('BAD_REQUEST', 'That comic isn’t a series.', { status: 400, code: 'BAD_REQUEST' });
    const flags = await d.store.projectFlags(ctx.projectId, ctx.userId);
    if (!flags.exists) throw new PublishError('NOT_FOUND', "That series doesn't exist or you don't have access to it.", { status: 404, code: 'NOT_FOUND' });
    if (flags.forcedPrivate) throw new PublishError('FORBIDDEN', HELD_MESSAGE, { status: 403, code: 'FORBIDDEN' });
    const existing = await d.store.get(ctx.projectId, ctx.userId);
    const live = isLiveish(existing) ? existing : null;
    const fresh = !live || live.status === 'suspended';
    const source = doc.format?.language || 'en';

    const listed = await listedMembers(ctx.userId, doc.set!.members, req.visibility);
    if (!listed.length) {
      const where = req.visibility === 'public' ? 'to the Library' : 'with a link';
      throw new PublishError('NOT_READY', `Publish an issue ${where} first: a series page lists only issues that are published at least as widely as it is.`, {
        status: 422,
        code: 'NOT_READY'
      });
    }
    // The series' own words (its title and logline) pass the same text check as every published word (platform-paid).
    const gate = await d.gate(ctx, doc, { pageIds: [], includeCover: false, languages: [source] });
    if (gate.text?.status === 'blocked' || gate.text?.status === 'over_rating') {
      throw new PublishError('SAFETY_BLOCKED', "Some of the series' words don't fit the content rules, so it can't be published yet. Edit its title or line and try again.", {
        status: 422,
        code: 'SAFETY_BLOCKED',
        details: { text: true, reasons: gate.text.reasons || [] }
      });
    }
    if (gate.text?.status !== 'pass' || gate.status === 'needs_check') {
      throw new PublishError('NOT_AVAILABLE', 'Safety checks are unavailable right now, so nothing was published — your series stays private. Try again in a few minutes.', { status: 503, code: 'NOT_AVAILABLE' });
    }

    const now = d.now();
    const assetKey = fresh ? d.newAssetKey() : live!.assetKey;
    const publicationId = existing?.id || crypto.randomUUID();
    const assets = { copyObject: ctx.assets.copyObject.bind(ctx.assets), remove: ctx.assets.remove.bind(ctx.assets) };
    // An Update under the same key reuses the covers the page already holds (their names are fixed by issue and source).
    const written = await copyCovers(assets, assetKey, listed, fresh ? undefined : coversHeld(live, assetKey));
    const snapshot = seriesSnapshot(doc, listed, { publicationId, publishedAt: now, rev: doc.rev });
    const rating = maxRating(listed.map((l) => l.card.rating));
    const showCreator = youngCreatorOf(ctx.caps) ? false : req.showCreator ?? existing?.showCreator ?? PUBLISH_DEFAULTS.showCreator;
    const creator = showCreator ? await d.store.publicUsername(ctx.userId) : undefined;
    const card = buildShareCard({ doc, snapshot, languages: [source], publicUrl: d.publicUrl, og: {}, ...(creator ? { creator } : {}) });
    card.kindLabel = 'Series';
    card.pageCount = 0;
    if (!card.description) card.description = `Series · ${issuesWord(listed.length)}`;
    const row: PublicationRow = {
      id: publicationId,
      projectId: ctx.projectId,
      userId: ctx.userId,
      status: 'live',
      visibility: req.visibility,
      slug: live ? live.slug : d.newSlug(),
      assetKey,
      languages: [source],
      defaultLang: source,
      startPage: null,
      allowDownload: req.allowDownload ?? existing?.allowDownload ?? PUBLISH_DEFAULTS.allowDownload,
      allowEmbed: req.allowEmbed ?? existing?.allowEmbed ?? PUBLISH_DEFAULTS.allowEmbed,
      showCreator,
      snapshot,
      card,
      publishedRev: doc.rev,
      safety: { status: gate.status, ...(rating ? { rating } : {}), checkedHash: gate.checkedHash, excludedPageIds: [], contentHash: contentFingerprint(doc, [source]) },
      firstPublishedAt: existing?.firstPublishedAt ?? now,
      publishedAt: now,
      unpublishedAt: null,
      updatedAt: now
    };
    try {
      for (let attempt = 0; ; attempt += 1) {
        try {
          await d.store.upsert(row);
          break;
        } catch (err) {
          if (!(err instanceof SlugTakenError) || live || attempt >= 3) throw err;
          row.slug = d.newSlug();
        }
      }
    } catch (err) {
      if (fresh && written.length) await ctx.assets.remove(written).catch(() => undefined);
      throw err;
    }
    await refuseIfHeldMeanwhile(ctx, row, live && live.assetKey !== assetKey ? [live.assetKey] : []);
    await ctx.session.flush().catch(() => undefined);
    const cover = snapshot.cover.render.asset;
    try {
      await d.store.mirrorProject({
        projectId: ctx.projectId,
        userId: ctx.userId,
        isPublic: row.visibility === 'public',
        shareSlug: row.slug,
        publicCover: cover?.path ?? null,
        publishedAt: now,
        listing: { name: snapshot.brief.title, overview: snapshot.brief.logline || '' },
        contentRating: rating ?? null,
        series: { setKind: 'series', setCount: listed.length }
      });
    } catch (err) {
      logger.warn('comic_publication_mirror_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
    // Old copies under the same key that the new list no longer names; a republished suspension drops its old key.
    if (live && !fresh) {
      const keep = new Set(written);
      const stale = (live.snapshot?.series?.members || []).map((m) => m.cover?.path).filter((p): p is string => !!p && p.startsWith(`pub/${assetKey}/`) && !keep.has(p));
      if (stale.length) await ctx.assets.remove(stale).catch(() => undefined);
    } else if (live && live.assetKey !== assetKey) {
      await ctx.assets.removePrefix(`pub/${live.assetKey}/`).catch(() => undefined);
    }
    const ops = mirrorOps(ctx.session.doc, row);
    if (ops.length) ctx.session.commit(ops, { origin: 'job', label: 'Publish' });
    await writePointers(ctx.userId, doc.set!.members, row, listed.length);
    logger.info('comic_series_published', { projectId: ctx.projectId, visibility: row.visibility, issues: listed.length, update: !!live });
    return { view: await buildView(ctx, ctx.session.doc, row, { stats: false }), blockers: [], firstTime: !live };
  });
}
