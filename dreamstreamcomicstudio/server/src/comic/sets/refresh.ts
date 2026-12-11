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
  isCollectionDoc,
  isSetDoc,
  issuesWord,
  maxRating,
  readPublicFront,
  readPublicPointer,
  seriesOf,
  setsOf,
  visibilityAtLeast,
  type PublicCollectionFront,
  type PublicSeries,
  type PublicSeriesPointer,
  type PublicSetMember,
  type SetKind
} from '../../../../shared/comic/release/set.js';
import { collectionLabel, coverFromOf, coverLinesOf, storiesWord, wrapperOf } from '../../../../shared/comic/release/collection.js';
import { composeSetCover, isSetCoverPath } from './cover.js';
import { logger } from '../../lib/logger.js';
import type { PublicationRow } from '../publication/index.js';
import {
  ALREADY_OUT,
  buildView,
  futureReleaseOf,
  HELD_MESSAGE,
  isLiveish,
  mapLimit,
  mirrorOps,
  parsePublishRequest,
  publicationDeps,
  publicationRatingOf,
  PublishError,
  refuseIfHeldMeanwhile,
  refuseSchedulingOff,
  releaseZoneOf,
  takePublishBudget,
  teaserFor,
  withLock,
  type PublishOutcome
} from '../publication/publication.js';
import { normalizeRhythm, readReleaseAt, type SetRhythm } from '../../../../shared/comic/release/schedule.js';
import { teaserPathsOf } from '../publication/teaser.js';
import { buildShareCard, cleanText, contentFingerprint } from '../publication/snapshot.js';
import { SlugTakenError } from '../publication/store.js';
import { getStudioSession } from '../session.js';
import { createSupabaseDocStore } from '../store.js';
import type { AssetStore, DocStore, StudioContext } from '../types.js';

// ── Dependencies (injectable for tests) ──────────────────────────────────────

type CopyAssets = Pick<AssetStore, 'copyObject' | 'remove' | 'loadDataUrl' | 'putObject'>;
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

/** Why a member is not on a set page (the owner's studio shows it: "Publish it first"). */
type MemberState = NonNullable<NonNullable<PublishReadiness['series']>['stories']>[number];

/**
 * The members a set at `visibility` lists, in order (the rule above), with their public cards. `states`, when given,
 * collects every member's state for the owner's readiness view (never published).
 */
async function listedMembers(
  userId: string,
  members: { projectId: string; n: number }[],
  visibility: 'unlisted' | 'public',
  known?: Map<string, PublicationRow>,
  states?: MemberState[]
): Promise<Listed[]> {
  const rows = known ?? (await memberRows(userId, members.map((m) => m.projectId)));
  if (!rows) throw issuesUnreadable();
  const out: Listed[] = [];
  for (const m of [...members].sort((a, b) => a.n - b.n)) {
    const row = rows.get(m.projectId);
    const card0 = (row?.card && (row.card as ShareCard).v === 1 ? row.card : null) as ShareCard | null;
    const title = cleanText(card0?.title || row?.snapshot?.brief?.title || '', 200);
    if (!row || !isLiveish(row) || row.status !== 'live' || !row.snapshot) {
      // A held story's row is left out of the batch read (getMany), so "gone" and "held" read the same here.
      states?.push({ projectId: m.projectId, state: row?.status === 'suspended' ? 'held' : 'unpublished', ...(title ? { title } : {}) });
      continue;
    }
    const rating = publicationRatingOf(row);
    if (!rating) {
      states?.push({ projectId: m.projectId, state: 'unrated', ...(title ? { title } : {}) });
      continue;
    }
    // Its own visibility rides along, so the studio can read the story at the visibility the person picks.
    const own = row.visibility === 'public' ? ('public' as const) : ('unlisted' as const);
    if (!visibilityAtLeast(row.visibility, visibility)) {
      states?.push({ projectId: m.projectId, state: 'less_public', rating, visibility: own, ...(title ? { title } : {}) });
      continue;
    }
    states?.push({ projectId: m.projectId, state: 'listed', rating, visibility: own, ...(title ? { title } : {}) });
    out.push({
      memberId: m.projectId,
      row,
      card: {
        slug: row.slug,
        n: m.n,
        title: title || `Issue ${m.n}`,
        ...(card0?.description ? { description: cleanText(card0.description, 200) } : {}),
        pageCount: Array.isArray(row.snapshot.pages) ? row.snapshot.pages.length : 0,
        ...(row.snapshot.format?.pageAspect ? { aspect: row.snapshot.format.pageAspect } : {}),
        rating,
        // PUB-5: an issue still to come carries its time (readers hide it, or show "Arrives …", until then).
        ...(futureReleaseOf(card0, publicationDeps().now()) ? { releaseAt: futureReleaseOf(card0, publicationDeps().now()) } : {})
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

/** The set's public list (snapshot.series), with a collection's front. */
const publicSeries = (kind: SetKind, listed: Listed[], front?: PublicCollectionFront, hideUpcoming = false): PublicSeries => ({
  kind,
  count: listed.length,
  members: listed.map((l) => l.card),
  ...(kind === 'collection' && front ? { front } : {}),
  // PUB-5: a series that keeps issues still to come off its page until they are out.
  ...(kind === 'series' && hideUpcoming ? { showUpcoming: false as const } : {})
});

/**
 * A collection's public front from its design and the stories listed now: the wrapper, its words (the masthead, the
 * issue line and the editor's note, checked by the publish gate), the cover lines (the listed stories' own public titles,
 * minus the ones the person hid), and how the cover is laid out.
 */
export function collectionFront(doc: ComicDoc, listed: Listed[]): PublicCollectionFront {
  const set = doc.set;
  const from = coverFromOf(set);
  const lines = coverLinesOf(listed.map((l) => ({ projectId: l.memberId, title: l.card.title })), set?.hiddenLines);
  const coverSlug = from.kind === 'member' ? listed.find((l) => l.memberId === from.projectId)?.card.slug : undefined;
  return {
    wrapper: wrapperOf(set),
    ...(set?.masthead ? { masthead: cleanText(set.masthead, 40) } : {}),
    ...(set?.issueLine ? { issueLine: cleanText(set.issueLine, 60) } : {}),
    ...(set?.note ? { note: set.note.slice(0, 600) } : {}),
    ...(lines.length ? { lines } : {}),
    layout: from.kind === 'mosaic' ? from.layout : 'grid',
    ...(coverSlug ? { coverSlug } : {})
  };
}

/**
 * A collection's cover: the chosen story's copied cover, else the stories' copied covers laid out (sets/cover.ts), else
 * the first listed story's copy. `have` holds the cover the page already shows (not drawn again when nothing changed).
 */
async function collectionCover(assets: CopyAssets, assetKey: string, front: PublicCollectionFront, listed: Listed[], have?: string): Promise<AssetRef | undefined> {
  const asRef = (c: PublicSetMember['cover']): AssetRef | undefined =>
    c ? { path: c.path, source: 'derived', at: 0, ...(c.w ? { w: c.w } : {}), ...(c.h ? { h: c.h } : {}) } : undefined;
  const chosen = front.coverSlug ? listed.find((l) => l.card.slug === front.coverSlug && l.card.cover) : undefined;
  if (chosen) return asRef(chosen.card.cover);
  const covers = listed.map((l) => l.card.cover?.path).filter((p): p is string => !!p);
  const drawn = await composeSetCover(assets, { assetKey, layout: front.layout ?? 'grid', wrapper: front.wrapper, covers, have: new Set(have ? [have] : []) });
  return drawn ?? asRef(listed.find((l) => l.card.cover)?.card.cover);
}

/** The listing row's set keys (state.setKind, setCount, setMembers), from the members listed now. */
const setMirror = (kind: SetKind, listed: Listed[]) => ({ setKind: kind, setCount: listed.length, setMembers: listed.map((l) => ({ s: l.card.slug, n: l.card.n })) });

/** A composed cover and its variant (what a refresh or an Update removes when the cover changes). */
const coverFiles = (asset: AssetRef | undefined): string[] => (asset ? [asset.path, ...(asset.variants ?? []).map((v) => v.path)] : []);

/**
 * A set's snapshot: its title and logline, its cover (a series: issue 1's; a collection: `extra.cover`), and the cards
 * (with a collection's front). No pages, no project ids.
 */
export function seriesSnapshot(
  doc: ComicDoc,
  listed: Listed[],
  meta: { publicationId: string; publishedAt: number; rev: number },
  extra: { front?: PublicCollectionFront; cover?: AssetRef } = {}
): ComicDoc {
  const first = listed.find((l) => l.card.cover);
  const kind: SetKind = isCollectionDoc(doc) ? 'collection' : 'series';
  const fallback = kind === 'collection' ? 'Untitled collection' : 'Untitled series';
  const title = cleanText(doc.brief?.title || fallback, 200) || fallback;
  const logline = cleanText(doc.brief?.logline || '', 600);
  const coverAsset: AssetRef | undefined = extra.cover
    ? { ...extra.cover, at: meta.publishedAt }
    : first?.card.cover
      ? { path: first.card.cover.path, source: 'derived', at: meta.publishedAt, ...(first.card.cover.w ? { w: first.card.cover.w } : {}), ...(first.card.cover.h ? { h: first.card.cover.h } : {}) }
      : undefined;
  return {
    v: doc.v,
    id: meta.publicationId,
    createdAt: meta.publishedAt,
    updatedAt: meta.publishedAt,
    rev: meta.rev,
    brief: { title, ...(logline ? { logline } : {}), notes: [] },
    format: { ...DEFAULT_FORMAT, language: doc.format?.language || 'en', pageAspect: kind === 'collection' ? '2:3' : first?.card.aspect || DEFAULT_FORMAT.pageAspect },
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
    series: publicSeries(kind, listed, extra.front, kind === 'series' && doc.set?.showUpcoming === false)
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

/**
 * Rebuild a live set page from its members' live rows (and, for a series, re-point every issue). A collection inside a
 * series refreshes that series next (its card there changed). Never throws.
 */
export async function refreshSet(setId: string, userId: string): Promise<void> {
  const parent = await refreshOneSet(setId, userId);
  if (parent && parent !== setId) await refreshOneSet(parent, userId);
}

/** One set page's refresh. Returns the series a collection belongs to (refreshed next), else null. */
async function refreshOneSet(setId: string, userId: string): Promise<string | null> {
  const d = publicationDeps();
  try {
    let setDoc: ComicDoc;
    try {
      setDoc = (await getStudioSession(setId, userId, docs())).doc;
    } catch {
      return null; // the set is gone (or not this person's): nothing to refresh
    }
    if (!isSetDoc(setDoc)) return null;
    const collection = isCollectionDoc(setDoc);
    const parent = collection ? seriesOf(setDoc)?.setId ?? null : null;
    const members = setDoc.set!.members;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const row = await d.store.get(setId, userId);
      const rows = await memberRows(userId, members.map((m) => m.projectId));
      // The members could not be read: the page keeps its last good list until the next change.
      if (!rows) return parent;
      if (!row || !isLiveish(row) || row.status !== 'live' || !row.snapshot || !d.store.patchIf) {
        // No live series page: no issue may point at it (a collection's stories carry no pointer).
        if (!collection) await writePointers(userId, members, null, 0, rows);
        return parent;
      }
      const assets = await copyAssets();
      const listed = await listedMembers(userId, members, row.visibility, rows);
      const oldCover = row.snapshot.cover?.render?.asset;
      // A dropped member's cover (held, unpublished, removed, less public) goes FIRST: a held cover never stays up
      // because a later step failed. A collection's drawn cover shows every story's face, so it goes too.
      const goneFirst = (row.snapshot.series?.members || [])
        .map((m) => m.cover?.path)
        .filter((p): p is string => !!p && !listed.some((l) => p.startsWith(memberCoverPrefix(row.assetKey!, l.memberId))));
      const drawnGone = collection && goneFirst.length && isSetCoverPath(row.assetKey!, oldCover?.path) ? coverFiles(oldCover) : [];
      if (goneFirst.length || drawnGone.length) {
        await assets.remove([...goneFirst, ...drawnGone]).catch((err) => logger.warn('comic_series_cover_remove_failed', { message: (err as Error)?.message }));
      }
      const held = coversHeld(row, row.assetKey!);
      for (const p of goneFirst) held.delete(p);
      const written = await copyCovers(assets, row.assetKey!, listed, held);
      // A collection keeps the words, wrapper and layout it was published with (they passed the gate then); its cover
      // lines follow the stories listed now, and its cover is drawn again only when the covers it shows changed.
      let extra: { front?: PublicCollectionFront; cover?: AssetRef } = {};
      if (collection) {
        const published = readPublicFront(row.snapshot.series?.front) ?? collectionFront(setDoc, listed);
        const lines = coverLinesOf(listed.map((l) => ({ projectId: l.memberId, title: l.card.title })), setDoc.set?.hiddenLines);
        const front: PublicCollectionFront = { ...published, ...(lines.length ? { lines } : {}) };
        if (!lines.length) delete front.lines;
        if (front.coverSlug && !listed.some((l) => l.card.slug === front.coverSlug)) delete front.coverSlug;
        extra = { front, cover: await collectionCover(assets, row.assetKey!, front, listed, drawnGone.length ? undefined : oldCover?.path) };
      }
      const snapshot = seriesSnapshot(setDoc, listed, { publicationId: String(row.snapshot.id || row.id || 'publication'), publishedAt: row.publishedAt ?? d.now(), rev: row.publishedRev }, extra);
      // The set keeps the text it was published with (it passed the gate then): only the list and cover change.
      snapshot.brief = row.snapshot.brief;
      snapshot.cover = { ...snapshot.cover, title: row.snapshot.cover?.title };
      // A collection that is an issue of a series keeps its link there (the series' own refresh keeps it true).
      if (collection && row.snapshot.issueOf) snapshot.issueOf = row.snapshot.issueOf;
      const rating = maxRating(listed.map((l) => l.card.rating));
      const card = { ...(row.card as ShareCard) };
      const cover = snapshot.cover.render.asset;
      if (cover) card.coverUrl = d.publicUrl(cover.path);
      else delete card.coverUrl;
      if (collection) card.description = cleanText(card.description, 600) && !/^(Magazine|Anthology|Treasury|Zine|Family shelf) · \d+ stor/.test(card.description || '') ? card.description : `${collectionLabel(setDoc.set)} · ${storiesWord(listed.length)}`;
      const safety = { ...row.safety, ...(rating ? { rating } : {}) };
      if (!rating) delete safety.rating;
      const ok = await d.store.patchIf(setId, userId, { slug: row.slug!, assetKey: row.assetKey!, updatedAt: row.updatedAt }, { snapshot, card, safety });
      if (!ok) {
        logger.info('comic_series_refresh_raced', { setId });
        continue;
      }
      // Copies the new list no longer names (an issue's cover that changed), and a drawn cover replaced, go now.
      const keep = new Set([...written, ...coverFiles(cover)]);
      const stale = [
        ...(row.snapshot.series?.members || []).map((m) => m.cover?.path),
        ...(collection && isSetCoverPath(row.assetKey!, oldCover?.path) && !drawnGone.length ? coverFiles(oldCover) : [])
      ].filter((p): p is string => !!p && !keep.has(p) && !goneFirst.includes(p));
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
          series: setMirror(collection ? 'collection' : 'series', listed),
          releaseAt: futureReleaseOf(card, d.now()) ?? null
        });
      } catch (err) {
        logger.warn('comic_publication_mirror_failed', { projectId: setId, message: (err as Error)?.message });
      }
      if (!collection) await writePointers(userId, members, row, listed.length, rows);
      return parent;
    }
    return parent;
  } catch (err) {
    logger.warn('comic_series_refresh_failed', { setId, message: (err as Error)?.message });
    return null;
  }
}

/**
 * After a comic's public state changed: every set it is in follows (its series and its collections; a collection that
 * is an issue of a series takes that series along), and so does its own pointer. `doc` is the comic as the caller holds
 * it (the takedown passes none: it is read owner-scoped). A set itself refreshes its own page (and its series).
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
  const sets = setsOf(current);
  if (!seriesOf(current)) {
    // Not in a series (any more): its own snapshot never keeps a link to one.
    await dropSeriesLinks([projectId], userId);
  }
  // Collections first, then the series (a series' card of this issue is the issue's own; it does not wait on them).
  for (const p of [...sets].reverse()) await refreshSet(p.setId, userId);
}

// ── Readiness and publish ───────────────────────────────────────────────────

const visibilityOf = (req?: Pick<PublishRequest, 'visibility'>, row?: PublicationRow | null): 'unlisted' | 'public' =>
  req?.visibility === 'public' || req?.visibility === 'unlisted' ? req.visibility : row && isLiveish(row) ? row.visibility : 'unlisted';

/**
 * A set's readiness: at least one member live at the asked visibility (or more public), and a title. A family shelf is
 * read at link-only, whatever is asked. Every member's state comes back for the owner's studio ("Publish it first").
 */
export async function seriesReadiness(ctx: StudioContext, doc: ComicDoc, req?: PublishRequest): Promise<PublishReadiness> {
  const row = await publicationDeps().store.get(ctx.projectId, ctx.userId).catch(() => null);
  const members = doc.set?.members ?? [];
  const family = doc.set?.kind === 'collection' && doc.set.family === true;
  const stories: MemberState[] = [];
  const listed = await listedMembers(ctx.userId, members, family ? 'unlisted' : visibilityOf(req, row), undefined, stories);
  const source = doc.format?.language || 'en';
  return {
    ok: listed.length > 0,
    drawnPages: 0,
    plannedPages: 0,
    missing: [],
    stalePages: [],
    safety: { status: 'cleared', blockedPages: [], reasons: [] },
    languages: [{ lang: source, publishable: true, blocking: [], requested: true }],
    series: { listed: listed.length, total: members.length, stories, ...(family ? { family: true as const } : {}) }
  };
}

/**
 * PUB-5: an issue's series rhythm (its Share sheet's "your usual day" chip), read from the series' saved doc, owner-scoped.
 * Null when the comic is in no series, the series has no rhythm, or the series can't be read (the chip simply isn't offered).
 */
export async function seriesRhythmOf(doc: ComicDoc, userId: string): Promise<SetRhythm | null> {
  const pointer = isSetDoc(doc) ? null : seriesOf(doc);
  if (!pointer) return null;
  try {
    const series = await docs().load(pointer.setId, userId);
    return series?.set?.kind === 'series' ? normalizeRhythm(series.set.rhythm) : null;
  } catch {
    return null;
  }
}

/** PUB-5: a series page comes out with its issues; its own page is never scheduled. */
export const SERIES_NOT_SCHEDULED = 'A series page comes out with its issues: schedule an issue instead.';

/**
 * Publish or update a set page: a series (the Share sheet's publish and "Also update the series page") or a collection
 * (its studio's Publish). A family shelf is published by link only, whatever is asked (never the Library).
 */
export async function publishSeries(ctx: StudioContext, rawReq: PublishRequest): Promise<PublishOutcome> {
  const d = publicationDeps();
  const parsed = parsePublishRequest(rawReq, d.now());
  if (typeof parsed.releaseAt === 'number') {
    if (!isCollectionDoc(ctx.session.doc)) throw new PublishError('BAD_REQUEST', SERIES_NOT_SCHEDULED, { status: 400, code: 'BAD_REQUEST' });
    refuseSchedulingOff(ctx);
  }
  takePublishBudget(ctx.userId, d.now());
  const outcome = await withLock(ctx, async () => {
    const doc = ctx.session.doc;
    if (!isSetDoc(doc)) throw new PublishError('BAD_REQUEST', 'That comic isn’t a series or a collection.', { status: 400, code: 'BAD_REQUEST' });
    const collection = isCollectionDoc(doc);
    const family = collection && doc.set?.family === true;
    const req: PublishRequest = family ? { ...parsed, visibility: 'unlisted' } : parsed;
    const what = collection ? (family ? 'family shelf' : 'collection') : 'series';
    const flags = await d.store.projectFlags(ctx.projectId, ctx.userId);
    if (!flags.exists) throw new PublishError('NOT_FOUND', `That ${what} doesn't exist or you don't have access to it.`, { status: 404, code: 'NOT_FOUND' });
    if (flags.forcedPrivate) throw new PublishError('FORBIDDEN', HELD_MESSAGE, { status: 403, code: 'FORBIDDEN' });
    const existing = await d.store.get(ctx.projectId, ctx.userId);
    const live = isLiveish(existing) ? existing : null;
    const fresh = !live || live.status === 'suspended';
    const source = doc.format?.language || 'en';

    const listed = await listedMembers(ctx.userId, doc.set!.members, req.visibility);
    if (!listed.length) {
      const where = req.visibility === 'public' ? 'to the Library' : 'with a link';
      const message = collection
        ? `Publish a story ${where} first: a ${what} lists only stories that are published at least as widely as it is.`
        : `Publish an issue ${where} first: a series page lists only issues that are published at least as widely as it is.`;
      throw new PublishError('NOT_READY', message, {
        status: 422,
        code: 'NOT_READY'
      });
    }
    // The set's own words (its title and logline; a collection's masthead, issue line and editor's note) pass the same
    // text check as every published word (platform-paid; publishableText).
    const gate = await d.gate(ctx, doc, { pageIds: [], includeCover: false, languages: [source] });
    if (gate.text?.status === 'blocked' || gate.text?.status === 'over_rating') {
      throw new PublishError('SAFETY_BLOCKED', `Some of the ${what}'s words don't fit the content rules, so it can't be published yet. Edit ${collection ? 'its words' : 'its title or line'} and try again.`, {
        status: 422,
        code: 'SAFETY_BLOCKED',
        details: { text: true, reasons: gate.text.reasons || [] }
      });
    }
    if (gate.text?.status !== 'pass' || gate.status === 'needs_check') {
      throw new PublishError('NOT_AVAILABLE', `Safety checks are unavailable right now, so nothing was published — your ${what} stays private. Try again in a few minutes.`, { status: 503, code: 'NOT_AVAILABLE' });
    }

    const now = d.now();
    const assetKey = fresh ? d.newAssetKey() : live!.assetKey;
    const publicationId = existing?.id || crypto.randomUUID();
    // PUB-5: a magazine can come out on a day too (a series page never is: it follows its issues).
    const keptRelease = futureReleaseOf(live?.card, now);
    // A magazine readers already have never turns back into a Coming soon page (as for a comic).
    if (collection && typeof req.releaseAt === 'number' && live && live.status !== 'suspended' && keptRelease === undefined) {
      throw new PublishError('CONFLICT', ALREADY_OUT, { status: 409, code: 'CONFLICT' });
    }
    const releaseAt = !collection ? undefined : typeof req.releaseAt === 'number' ? req.releaseAt : req.releaseAt === null ? undefined : keptRelease;
    const releaseTz = releaseZoneOf(existing?.safety, req.releaseTz);
    const hadRelease = readReleaseAt((existing?.card as ShareCard | undefined)?.releaseAt) !== undefined;
    const assets: CopyAssets = {
      copyObject: ctx.assets.copyObject.bind(ctx.assets),
      remove: ctx.assets.remove.bind(ctx.assets),
      loadDataUrl: ctx.assets.loadDataUrl.bind(ctx.assets),
      putObject: ctx.assets.putObject.bind(ctx.assets)
    };
    // An Update under the same key reuses the covers the page already holds (their names are fixed by issue and source).
    const written = await copyCovers(assets, assetKey, listed, fresh ? undefined : coversHeld(live, assetKey));
    // A collection: its front (wrapper, words, cover lines, layout) and its cover, drawn from the copies just made.
    const front = collection ? collectionFront(doc, listed) : undefined;
    const oldCover = !fresh ? live?.snapshot?.cover?.render?.asset : undefined;
    const setCover = front ? await collectionCover(assets, assetKey, front, listed, oldCover?.path) : undefined;
    if (setCover && isSetCoverPath(assetKey, setCover.path) && setCover.path !== oldCover?.path) written.push(...coverFiles(setCover));
    const snapshot = seriesSnapshot(doc, listed, { publicationId, publishedAt: now, rev: doc.rev }, front ? { front, cover: setCover } : {});
    const rating = maxRating(listed.map((l) => l.card.rating));
    const showCreator = youngCreatorOf(ctx.caps) ? false : req.showCreator ?? existing?.showCreator ?? PUBLISH_DEFAULTS.showCreator;
    const creator = showCreator ? await d.store.publicUsername(ctx.userId) : undefined;
    const card = buildShareCard({ doc, snapshot, languages: [source], publicUrl: d.publicUrl, og: {}, ...(creator ? { creator } : {}) });
    card.kindLabel = collection ? collectionLabel(doc.set) : 'Series';
    card.pageCount = 0;
    if (!card.description) card.description = collection ? `${collectionLabel(doc.set)} · ${storiesWord(listed.length)}` : `Series · ${issuesWord(listed.length)}`;
    const teaser =
      releaseAt !== undefined
        ? await teaserFor(ctx, {
            card,
            snapshot,
            languages: [source],
            ...(rating ? { rating } : {}),
            assetKey,
            releaseAt,
            tz: releaseTz,
            meta: `${collectionLabel(doc.set)} · ${storiesWord(listed.length)}`,
            ...(!fresh && (live?.card as ShareCard | undefined)?.ogTeaser ? { previous: (live!.card as ShareCard).ogTeaser } : {})
          })
        : null;
    if (releaseAt !== undefined) {
      card.releaseAt = releaseAt;
      if (teaser && Object.keys(teaser.ogTeaser).length) card.ogTeaser = teaser.ogTeaser;
      written.push(...(teaser?.written ?? []));
    }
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
      safety: { status: gate.status, ...(rating ? { rating } : {}), checkedHash: gate.checkedHash, excludedPageIds: [], contentHash: contentFingerprint(doc, [source]), ...(releaseAt !== undefined ? { releaseTz } : {}) },
      firstPublishedAt: existing?.firstPublishedAt ?? now,
      publishedAt: now,
      unpublishedAt: null,
      updatedAt: now,
      ...(releaseAt !== undefined ? { releaseAt } : hadRelease || ctx.caps?.releaseScheduling ? { releaseAt: null } : {})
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
        series: setMirror(collection ? 'collection' : 'series', listed),
        releaseAt: releaseAt ?? null
      });
    } catch (err) {
      logger.warn('comic_publication_mirror_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
    // Old copies under the same key that the new list no longer names (a replaced drawn cover too, and teaser cards a
    // moved or cleared release no longer names); a republished suspension drops its old key.
    if (live && !fresh) {
      const keep = new Set([...written, ...coverFiles(cover), ...teaserPathsOf(card)]);
      const stale = [...(live.snapshot?.series?.members || []).map((m) => m.cover?.path), ...(isSetCoverPath(assetKey, oldCover?.path) ? coverFiles(oldCover) : []), ...teaserPathsOf(live.card)]
        .filter((p): p is string => !!p && p.startsWith(`pub/${assetKey}/`) && !keep.has(p));
      if (stale.length) await ctx.assets.remove(stale).catch(() => undefined);
    } else if (live && live.assetKey !== assetKey) {
      await ctx.assets.removePrefix(`pub/${live.assetKey}/`).catch(() => undefined);
    }
    const ops = mirrorOps(ctx.session.doc, row);
    if (ops.length) ctx.session.commit(ops, { origin: 'job', label: 'Publish' });
    if (!collection) await writePointers(ctx.userId, doc.set!.members, row, listed.length);
    logger.info(collection ? 'comic_collection_published' : 'comic_series_published', { projectId: ctx.projectId, visibility: row.visibility, members: listed.length, update: !!live, family });
    return { view: await buildView(ctx, ctx.session.doc, row, { stats: false }), blockers: [], firstTime: !live };
  });
  // A collection that is an issue of a series: the series' card of it follows (outside this set's lock).
  const parent = isCollectionDoc(ctx.session.doc) ? seriesOf(ctx.session.doc) : null;
  if (parent) await refreshSet(parent.setId, ctx.userId);
  return outcome;
}

/** The same publish by its PUB-3 name (a series or a collection). */
export const publishSet = publishSeries;
