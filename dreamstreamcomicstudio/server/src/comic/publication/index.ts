// Frozen publications (contract §12.7, sharing.md §4). Owned by P1-PUBLISH.
//
// Module map (all in this folder):
//   ids.ts          newSlug / newAssetKey (CSPRNG base62, unbiased)
//   snapshot.ts     the §9.3 allow-list snapshot, the publish plan, the ShareCard, fingerprints
//   ogImage.ts      the 1200×630 preview card (sharp + Pango + vendored OFL fonts, $0)
//   store.ts        comic_publications persistence (Supabase service role + memory fake)
//   publication.ts  owner operations (publish/update/regenerate/unpublish), readiness, views
//
// Readers never reach this module for /c/<slug>: the edge (Pages Function + dreamstream-api
// Worker) reads live rows through the anon RPCs, so a share link never wakes the container.

import type { AspectRatio, ComicDoc } from '../../../../shared/comic/doc.js';
import type {
  PublicComicPayload,
  PublicationOwnerView,
  PublicationSettingsPatch,
  PublicationStatus,
  PublishReadiness,
  PublishRequest,
  ShareCard
} from '../../../../shared/comic/publication.js';
import type { StudioContext } from '../types.js';
import { renderOgCard } from './ogImage.js';
import * as ops from './publication.js';
import { buildSnapshot } from './snapshot.js';

// ── Rows and inputs ──────────────────────────────────────────────────────────

/** One `comic_publications` row (server/sql/comic_publications.sql). Times are epoch ms. */
export interface PublicationRow {
  id?: string;
  projectId: string;
  userId: string;
  status: PublicationStatus;
  visibility: 'unlisted' | 'public';
  slug: string | null;
  assetKey: string | null;
  languages: string[];
  defaultLang?: string | null;
  startPage?: number | null;
  allowDownload: boolean;
  allowEmbed: boolean;
  showCreator: boolean;
  /** Allow-listed public snapshot (buildPublicSnapshot); null unless live/suspended. */
  snapshot: ComicDoc | null;
  card: ShareCard | Record<string, never>;
  publishedRev: number;
  /**
   * PublishGateResult summary + `contentHash` (the "changes since publishing" fingerprint).
   * `rating` (G / PG / PG-13) is the rating the gate verified the snapshot under, frozen at publish
   * time; the anon RPCs and payloadOf expose it as PublicPublicationInfo.rating.
   */
  safety: Record<string, unknown>;
  viewsCount?: number;
  firstPublishedAt?: number | null;
  publishedAt?: number | null;
  unpublishedAt?: number | null;
  updatedAt?: number;
  /**
   * PUB-5: the `release_at` column (server/sql/comic_release_schedule.sql) to WRITE with this row: a number schedules,
   * null clears, undefined leaves the column as it is (rows are never read with it: card.releaseAt is the server's copy,
   * written together). Only set when scheduling is on or a schedule is being cleared.
   */
  releaseAt?: number | null;
}

/** One day of `comic_publication_stats`. */
export interface StatsRow {
  day: string;
  views: number;
  uniques: number;
  completes: number;
  byChannel: Record<string, number>;
}

/** What a snapshot contains: the cleared pages, the cover, the editions, and live path → pub/ path. */
export interface SnapshotPlan {
  assetKey: string;
  pageIds: string[];
  includeCover: boolean;
  languages: string[];
  defaultLang?: string;
  /** Live asset path → its opaque copy under pub/<assetKey>/ (variants included). */
  paths: Record<string, string>;
  /**
   * fn-premiere: the Meet the cast crops, by character id: the live sheet, its published crop under pub/<assetKey>/ and
   * the part of the sheet cut (0..1). Planned only for a comic with the page on, and only for drawn sheets that pass the
   * gate's rating; publish() cuts them (w/h are the crop's size once cut) and drops any it couldn't.
   */
  castCrops?: Record<string, CastCropPlan>;
  /**
   * PUB-4: the Extras this publish copies (only pictures that passed the gate at the publication's rating): live path →
   * its pub/ copy (`cover-<sha12>` for an alternate cover, `x-<sha12>` for a sketch), and whether the creator's notes go
   * out with the pages. Copied best-effort (a failed copy drops that picture, never the publish).
   */
  extras?: ExtrasPlan;
  /**
   * "Readers hear the cast" (TR-1): the cast's current recordings of the published editions, by edition and line key: the
   * live recording, its copy under pub/<assetKey>/ and its length. Planned only when the owner turned it on (and the cast
   * Table read is on), and only for lines readers get (a withheld page's never go out); publish() copies them and drops
   * any it couldn't (the comic still publishes; those lines are read by the reader's device).
   */
  audio?: Record<string, Record<string, CastAudioPlan>>;
  /**
   * The maker's name stays out of this copy: a young creator's account (or one whose age could not be looked up). The
   * book's author, every credit line that says the name and the cover's name line are left out (publishedBookOf,
   * publicCover); the person's own comic, PDF and print keep them.
   */
  hideAuthor?: true;
  /** Snapshot `id` (the publication id — never the project id). */
  publicationId?: string;
  /** Snapshot createdAt/updatedAt (published_at, epoch ms). */
  publishedAt?: number;
  /** Snapshot `rev` (published_rev). */
  rev?: number;
}

/** PUB-4: one picture of the Extras in a publish plan. */
export interface ExtraCopyPlan {
  src: string;
  dst: string;
  w?: number;
  h?: number;
}
export interface ExtrasPlan {
  covers: ExtraCopyPlan[];
  sketches: (ExtraCopyPlan & { label: string })[];
  notes?: true;
}

/** One recorded line of a publish plan (SnapshotPlan.audio). */
export interface CastAudioPlan {
  src: string;
  dst: string;
  ms: number;
}

/** One Meet the cast crop of a publish plan (SnapshotPlan.castCrops). */
export interface CastCropPlan {
  src: string;
  dst: string;
  box: { x: number; y: number; w: number; h: number };
  w?: number;
  h?: number;
}

/** OG image input (sharing.md §6). */
export interface OgInput {
  title: string;
  subtitle: string;
  kindLabel: string;
  pageCount: number;
  lang: string;
  coverBuf: Buffer | null;
  fallbackPageBuf: Buffer | null;
  themeColor?: string;
  showMark: true;
  aspect?: AspectRatio;
}

export interface PublicationStore {
  get(projectId: string, userId: string): Promise<PublicationRow | null>;
  upsert(row: PublicationRow): Promise<void>;
  stats(id: string, days: number): Promise<StatsRow[]>;
}

// ── Owner operations ─────────────────────────────────────────────────────────

export async function getPublicationView(ctx: StudioContext): Promise<PublicationOwnerView> {
  return ops.getPublicationView(ctx);
}

export async function getReadiness(ctx: StudioContext, doc: ComicDoc, req?: PublishRequest): Promise<PublishReadiness> {
  return ops.getReadiness(ctx, doc, req);
}

/** Publish or update (runs under the session lock). */
export async function publish(ctx: StudioContext, req: PublishRequest): Promise<PublicationOwnerView> {
  return ops.publish(ctx, req);
}

export async function updatePublication(ctx: StudioContext, patch: PublicationSettingsPatch): Promise<PublicationOwnerView> {
  return ops.updatePublication(ctx, patch);
}

export async function regenerateLink(ctx: StudioContext): Promise<PublicationOwnerView> {
  return ops.regenerateLink(ctx);
}

/** Re-publishing later mints a NEW slug. */
export async function unpublish(ctx: StudioContext): Promise<PublicationOwnerView> {
  return ops.unpublish(ctx);
}

// ── Public side ──────────────────────────────────────────────────────────────

/** The §9.3 allow-list snapshot (exact key sets; no u/ paths, no project id). */
export function buildPublicSnapshot(doc: ComicDoc, plan: SnapshotPlan): ComicDoc {
  return buildSnapshot(doc, plan);
}

/** Legacy /api/comic/public/:id: only a live + PUBLIC publication (never unlisted). */
export async function loadPublicByProjectId(projectId: string): Promise<PublicComicPayload | null> {
  return ops.loadPublicByProjectId(projectId);
}

// ── Moderation ───────────────────────────────────────────────────────────────

/**
 * Takedown after a moderation hold or suspension (L11): deletes the pub/<key>/ copies (pages, cover,
 * share images) of a publication that is no longer live, so direct bucket URLs stop answering too.
 * Best effort and logged; never throws. Re-publishing after the hold is lifted copies everything
 * again under a fresh key. The weekly orphan sweep also removes the copies of publications suspended
 * longer than its grace period, in case this call failed.
 */
export async function removePublicationObjects(projectId: string): Promise<void> {
  return ops.removePublicationObjects(projectId);
}

/** 1200×630 OG card (sharp + Pango, $0). */
export async function renderOgImage(input: OgInput): Promise<{ jpeg: Buffer; w: 1200; h: 630; themeColor: string }> {
  return renderOgCard(input);
}

// ── Identifiers (real) ───────────────────────────────────────────────────────

export { newAssetKey, newSlug } from './ids.js';

// ── Extras for routes, actions, tools and tests ──────────────────────────────

export {
  cardPatchOps,
  configurePublication,
  maybeSweepOrphans,
  parsePublishRequest,
  parseSettingsPatch,
  payloadOf,
  publicationRatingOf,
  publicObjectUrl,
  publishWithOutcome,
  PublishError,
  OUTSIDE_IMAGE_STATUS,
  sweepOrphanPublications,
  type PublicationDeps,
  type PublishErrorReason,
  type PublishOutcome
} from './publication.js';
export { contentFingerprint, fingerprintMatches, isServerArt, legacyContentFingerprint, planSnapshot, snapshotPaths } from './snapshot.js';
export { escPango, ogHash, ratingMeta, scriptsCovered } from './ogImage.js';
export { createMemoryPublicationStore, createSupabasePublicationStore, type MemoryPublicationStore, type PublicationBackend } from './store.js';
