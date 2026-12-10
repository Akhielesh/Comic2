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
// unpublish, the moderation takedown) and after every membership change — events, never a timer. It removes a dropped
// issue's copied cover FIRST (so a held cover is gone even if the rest fails), rebuilds the cards from the live rows,
// sets the series rating to the most grown-up issue's, and writes the series row and each issue's pointer only if that
// row is still the publication it read (patchIf), so it never overwrites a newer publish. It takes no session lock.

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

/** The issues a series at `visibility` lists, in series order (the rule above), with their public cards. */
async function listedMembers(userId: string, members: { projectId: string; n: number }[], visibility: 'unlisted' | 'public'): Promise<Listed[]> {
  const d = publicationDeps();
  const out: Listed[] = [];
  for (const m of [...members].sort((a, b) => a.n - b.n)) {
    let row: PublicationRow | null = null;
    try {
      row = await d.store.get(m.projectId, userId);
    } catch (err) {
      logger.warn('comic_series_member_read_failed', { message: (err as Error)?.message });
      continue;
    }
    if (!row || !isLiveish(row) || row.status !== 'live' || !row.snapshot) continue;
    const rating = publicationRatingOf(row);
    if (!rating || !visibilityAtLeast(row.visibility, visibility)) continue;
    const flags = await d.store.projectFlags(m.projectId, userId).catch(() => ({ exists: false, forcedPrivate: true }));
    if (!flags.exists || flags.forcedPrivate) continue;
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

/** Copy each listed issue's cover into the series' folder (an existing copy is reused). Returns the paths written. */
async function copyCovers(assets: CopyAssets, assetKey: string, listed: Listed[]): Promise<string[]> {
  const written: string[] = [];
  for (const l of listed) {
    const src = coverSourceOf(l.row.snapshot);
    if (!src || !src.path.startsWith(`pub/${l.row.assetKey}/`)) continue;
    const dst = memberCoverPath(assetKey, l.memberId, src.path);
    try {
      await assets.copyObject(src.path, dst);
      written.push(dst);
      l.card.cover = { path: dst, ...(src.w ? { w: src.w } : {}), ...(src.h ? { h: src.h } : {}) };
    } catch (err) {
      // A missing cover leaves the card without a picture; it is never left out of the series for that.
      logger.warn('comic_series_cover_copy_failed', { message: (err as Error)?.message });
    }
  }
  return written;
}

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

/** The pointer an issue's snapshot carries: only when the series is live and at least as public as the issue. */
const pointerFor = (seriesRow: PublicationRow | null, seriesTitle: string, n: number, count: number, memberVisibility: string): PublicSeriesPointer | null =>
  seriesRow && isLiveish(seriesRow) && seriesRow.status === 'live' && visibilityAtLeast(seriesRow.visibility, memberVisibility)
    ? { slug: seriesRow.slug!, title: cleanText(seriesTitle, 120) || 'Series', n, count }
    : null;

/** Write each issue's `issueOf` pointer (or remove it), conditionally on the issue's own row. */
async function writePointers(userId: string, members: { projectId: string; n: number }[], seriesRow: PublicationRow | null, seriesTitle: string, count: number): Promise<void> {
  const d = publicationDeps();
  if (!d.store.patchIf) return;
  for (const m of members) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const row = await d.store.get(m.projectId, userId).catch(() => null);
      if (!row || !isLiveish(row) || row.status !== 'live' || !row.snapshot) break;
      const want = pointerFor(seriesRow, seriesTitle, m.n, count, row.visibility);
      const have = readPublicPointer(row.snapshot.issueOf);
      if (JSON.stringify(have) === JSON.stringify(want)) break;
      const snapshot: ComicDoc = { ...row.snapshot };
      if (want) snapshot.issueOf = want;
      else delete snapshot.issueOf;
      const ok = await d.store.patchIf(m.projectId, userId, { slug: row.slug, assetKey: row.assetKey, publishedRev: row.publishedRev }, { snapshot }).catch((err) => {
        logger.warn('comic_series_pointer_failed', { message: (err as Error)?.message });
        return true; // give up quietly: the issue's next publish writes it
      });
      if (ok) break;
    }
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
    const title = setDoc.brief.title || 'Untitled series';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const row = await d.store.get(setId, userId);
      if (!row || !isLiveish(row) || row.status !== 'live' || !row.snapshot || !d.store.patchIf) {
        // No live series page: no issue may point at it.
        await writePointers(userId, members, null, title, 0);
        return;
      }
      const assets = await copyAssets();
      const listed = await listedMembers(userId, members, row.visibility);
      // A dropped issue's cover (held, unpublished, removed, less public) goes FIRST: a held cover never stays up
      // because a later step failed.
      const goneFirst = (row.snapshot.series?.members || [])
        .map((m) => m.cover?.path)
        .filter((p): p is string => !!p && !listed.some((l) => p.startsWith(memberCoverPrefix(row.assetKey, l.memberId))));
      if (goneFirst.length) await assets.remove(goneFirst).catch((err) => logger.warn('comic_series_cover_remove_failed', { message: (err as Error)?.message }));
      const written = await copyCovers(assets, row.assetKey, listed);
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
      const ok = await d.store.patchIf(setId, userId, { slug: row.slug, assetKey: row.assetKey, publishedRev: row.publishedRev }, { snapshot, card, safety });
      if (!ok) {
        if (written.length) logger.info('comic_series_refresh_raced', { setId });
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
      await writePointers(userId, members, row, title, listed.length);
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
  await writePointers(userId, [{ projectId, n: 1 }], null, '', 0);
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
    const written = await copyCovers(assets, assetKey, listed);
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
    await writePointers(ctx.userId, doc.set!.members, row, doc.brief.title || 'Untitled series', listed.length);
    logger.info('comic_series_published', { projectId: ctx.projectId, visibility: row.visibility, issues: listed.length, update: !!live });
    return { view: await buildView(ctx, ctx.session.doc, row, { stats: false }), blockers: [], firstTime: !live };
  });
}
