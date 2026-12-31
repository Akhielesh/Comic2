// Owner publication operations (sharing.md §4, contract §12.7): publish / update / regenerate
// / unpublish, readiness, the owner view, and the legacy public read by project id.
//
// Invariants (owner addendum "read-only + very strong security"):
//  - every operation is owner-scoped: ctx.userId comes from the verified JWT, the session is
//    loaded owner-scoped, and the publication row is read/written by (project_id, user_id);
//  - readers only ever see the frozen, allow-listed snapshot and opaque pub/<assetKey>/ copies;
//    later edits never go live until the owner republishes (which re-runs the safety gate);
//  - the safety gate (runPublishGate) runs for BOTH visibilities over the doc itself (its text check
//    reads shared publishableText(), which covers every author text the snapshot publishes);
//    unchecked content is never published (fail closed: 503 with an honest message), only pages
//    the gate PASSED go out, blocked pages need explicit consent;
//  - the gate's rating (G / PG / PG-13) is frozen in the row's safety.rating at publish time and
//    is what readers, the gallery mirror (projects.content_rating) and the preview card show;
//  - regenerate and unpublish kill the old slug the moment the row commits (the edge does no
//    caching) and delete the old pub/ objects; publishing again after an unpublish mints a NEW slug;
//  - projects.is_public is mirrored by the service role only;
//  - only art the SERVER wrote to a lane clients can't rewrite is ever copied to pub/ (isServerArt,
//    S6): pages or a cover using an outside image are refused before any safety check is paid for;
//  - a moderation hold takes the pub/ copies down (removePublicationObjects, L11); republishing a
//    suspended row after the hold is lifted copies everything again under a fresh asset key.

import crypto from 'node:crypto';
import { mapAssetRefs, newId, pageSourcePaths, versionsOf, type AssetRef, type Card, type ComicDoc, type Msg, type Page, type RenderState, type SafetyBlocker } from '../../../../shared/comic/doc.js';
import { bookHasCover } from '../../../../shared/comic/book.js';
import { extrasOf } from '../../../../shared/comic/release/extras.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { editionReadiness, localizeDoc } from '../../../../shared/comic/i18n.js';
import { sameLanguage } from '../../../../shared/comic/languages.js';
import { languageName } from '../../../../shared/appLanguage.js';
import {
  ASSET_KEY_RE,
  PUBLISH_DEFAULTS,
  SLUG_RE,
  type PublicationMirror,
  type PublicationOwnerView,
  type PublicationSettingsPatch,
  type PublicComicPayload,
  type PublishReadiness,
  type PublishRequest,
  type ShareCard
} from '../../../../shared/comic/publication.js';
import { canServeToPublic, effectiveRating, isContentRating, safetyStatusOf, type ContentRating, type SafetyStatus } from '../../../../shared/comic/safety.js';
import { tableReadOn, youngCreatorOf } from '../../../../shared/comic/capabilities.js';
import { youngPersonIn } from '../../../../shared/comic/voiceDoc.js';
import { publicFlatsOf } from '../../../../shared/comic/handmade/book.js';
import { publicCoverOf, publicCoverState, withPublicCover } from '../../../../shared/comic/handmade/publicCover.js';
import { ensurePublicCover, holdingPublicCovers } from '../handmade/flatten.js';
import { comicShareUrl } from '../../../../services/productHost.js';
import { logger } from '../../lib/logger.js';
import { runPublishGate, type PublishGateResult } from '../safety/index.js';
import { PUBLIC_BUCKET } from '../storagePaths.js';
import { StudioError, type AssetStore, type StudioContext, type StudioErrorCode } from '../types.js';
import type { CastAudioPlan, CastCropPlan, PublicationRow, SnapshotPlan, StatsRow } from './index.js';
import { cropToWebp, decodeImageDataUrl } from '../assets.js';
import { newAssetKey, newSlug } from './ids.js';
import { ogHash, renderOgCard, dominantColor, ratingMeta, scriptsCovered, type OgRenderInput } from './ogImage.js';
import { renderTemplateCard, sourceKey, templateOgHash } from './ogTemplates.js';
import { releaseCardOf } from '../../../../shared/comic/release/card.js';
import { isSetDoc } from '../../../../shared/comic/release/set.js';
import { cardLayout, type CardSource } from '../../../../shared/comic/release/cardLayout.js';
import { cardInputOf, cardMeta, cardTemplateReady } from '../../../../shared/comic/release/cardInput.js';
import { checkReleaseAt, isUnreleased, readReleaseAt, safeZone } from '../../../../shared/comic/release/schedule.js';
import { buildTeaserOg, teaserPathsOf, type TeaserCards } from './teaser.js';
import { estimateMeasure } from '../../../../shared/comic/lettering/layout.js';
import {
  buildShareCard,
  buildSnapshot,
  cleanText,
  contentFingerprint,
  copiesFor,
  coverGoesOut,
  coverUrlOf,
  drawnPages,
  fingerprintMatches,
  hasPublishableArt,
  isServerArt,
  kindLabelOf,
  languagesLabel,
  localizedText,
  ogPath,
  OG_PATH_RE,
  planSnapshot,
  leftOutExtrasOf,
  snapshotPaths,
  withServerVariants
} from './snapshot.js';
import { createSupabasePublicationStore, SlugTakenError, type PublicationBackend, type PublishedListing } from './store.js';
import { listingFactsOf } from '../store.js';

// ── Dependencies (injectable for tests) ──────────────────────────────────────

export interface PublicationDeps {
  store: PublicationBackend;
  gate: typeof runPublishGate;
  now: () => number;
  /** Public object URL of a pub/ path (Supabase public bucket). */
  publicUrl: (path: string) => string;
  renderOg: (input: OgRenderInput) => Promise<{ jpeg: Buffer; w: 1200; h: 630; themeColor: string }>;
  /** PUB-5: paints a template plan (the teaser card); renderTemplateCard by default. */
  renderCard: typeof renderTemplateCard;
  newSlug: () => string;
  newAssetKey: () => string;
  /**
   * Asset store for maintenance without a StudioContext (moderation takedowns, the orphan sweep's
   * callers). Only `removePrefix` is used, and it refuses anything but a whole pub/<key>/ folder.
   */
  assets: () => Promise<Pick<AssetStore, 'removePrefix'>>;
}

let lazyAssets: Pick<AssetStore, 'removePrefix'> | null = null;
const defaultAssets = async (): Promise<Pick<AssetStore, 'removePrefix'>> => {
  if (!lazyAssets) {
    const { createSupabaseAssetStore } = await import('../assets.js');
    lazyAssets = createSupabaseAssetStore();
  }
  return lazyAssets;
};

const supabaseOrigin = (): string => (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '');

/** Public URL of an object in the public bucket; each path segment encoded. */
export const publicObjectUrl = (path: string, origin = supabaseOrigin(), bucket = PUBLIC_BUCKET): string =>
  `${origin}/storage/v1/object/public/${encodeURIComponent(bucket)}/${path.split('/').map(encodeURIComponent).join('/')}`;

let overrides: Partial<PublicationDeps> = {};
let defaultStore: PublicationBackend | null = null;

const deps = (): PublicationDeps => ({
  store: overrides.store || (defaultStore ??= createSupabasePublicationStore()),
  gate: overrides.gate || runPublishGate,
  now: overrides.now || (() => Date.now()),
  publicUrl: overrides.publicUrl || ((p) => publicObjectUrl(p)),
  renderOg: overrides.renderOg || renderOgCard,
  renderCard: overrides.renderCard || renderTemplateCard,
  newSlug: overrides.newSlug || newSlug,
  newAssetKey: overrides.newAssetKey || newAssetKey,
  assets: overrides.assets || defaultAssets
});

/** Test hook: swap dependencies; returns a restore function. */
export function configurePublication(next: Partial<PublicationDeps>): () => void {
  const prev = overrides;
  overrides = { ...overrides, ...next };
  return () => {
    overrides = prev;
  };
}

// ── Errors ───────────────────────────────────────────────────────────────────

/**
 * The public API code of a refusal (the route sends it as `error.code`). A safety check that could
 * not run is 'NOT_AVAILABLE' (contract §12.6: needs_check → 503 NOT_AVAILABLE, which the client
 * treats as retryable); 'SAFETY_UNAVAILABLE' is kept only so older callers still type-check.
 */
export type PublishErrorReason = 'BAD_REQUEST' | 'NOT_FOUND' | 'NOT_READY' | 'SAFETY_BLOCKED' | 'LANG_INCOMPLETE' | 'CONFLICT' | 'NOT_AVAILABLE' | 'SAFETY_UNAVAILABLE' | 'FORBIDDEN' | 'HANDMADE';

/** A StudioError that carries the public API code and machine-readable details. */
export class PublishError extends StudioError {
  readonly reason: PublishErrorReason;
  readonly details?: Record<string, unknown>;
  constructor(reason: PublishErrorReason, message: string, opts: { status: number; code: StudioErrorCode; details?: Record<string, unknown> }) {
    super(opts.code, message, { status: opts.status });
    this.reason = reason;
    if (opts.details) this.details = opts.details;
  }
}

const badRequest = (message: string) => new PublishError('BAD_REQUEST', message, { status: 400, code: 'BAD_REQUEST' });
const notFound = (message = "This comic isn't published.") => new PublishError('NOT_FOUND', message, { status: 404, code: 'NOT_FOUND' });

// ── Validation (strict allow-lists; unknown keys are refused) ────────────────

const LANG_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;
const MAX_LANGUAGES = 12;
const REQUEST_KEYS = new Set(['visibility', 'languages', 'defaultLang', 'startPage', 'allowDownload', 'allowEmbed', 'showCreator', 'excludePageIds', 'fromCollection', 'releaseAt', 'releaseTz']);
const PATCH_KEYS = new Set(['visibility', 'defaultLang', 'startPage', 'allowDownload', 'allowEmbed', 'showCreator', 'releaseAt', 'releaseTz']);
const PAGE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const optBool = (v: unknown, key: string): boolean | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') throw badRequest(`“${key}” must be true or false.`);
  return v;
};
const optStartPage = (v: unknown): number | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 500) throw badRequest('“startPage” must be a page number from 1 to 500.');
  return v;
};
/** PUB-5: a release time (null = release now), five minutes to sixty days ahead of `now`. */
const optReleaseAt = (v: unknown, now: number, allowNull: boolean): number | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null && allowNull) return null;
  const why = checkReleaseAt(v, now);
  if (why) throw badRequest(why);
  return Math.round(v as number);
};
/** PUB-5: the person's IANA zone ("Europe/London"); one the runtime doesn't know is refused. */
const optZone = (v: unknown): string | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || safeZone(v) !== v) throw badRequest('“releaseTz” must be a time zone like “Europe/London”.');
  return v;
};
const optLang = (v: unknown, key: string): string | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !LANG_RE.test(v)) throw badRequest(`“${key}” must be a language code like “en” or “hi”.`);
  return v;
};

/** Validate a PublishRequest body (unknown keys → 400). `now` checks a release time's bounds. */
export function parsePublishRequest(body: unknown, now = Date.now()): PublishRequest {
  if (!isRecord(body)) throw badRequest('Send a publish request.');
  for (const key of Object.keys(body)) if (!REQUEST_KEYS.has(key)) throw badRequest(`Unknown field “${key.slice(0, 40)}”.`);
  if (body.visibility !== 'unlisted' && body.visibility !== 'public') throw badRequest('Choose who can see it: “unlisted” or “public”.');
  const req: PublishRequest = { visibility: body.visibility };
  if (body.languages !== undefined) {
    if (!Array.isArray(body.languages) || !body.languages.length || body.languages.length > MAX_LANGUAGES) throw badRequest(`Pick 1 to ${MAX_LANGUAGES} languages.`);
    const langs: string[] = [];
    for (const l of body.languages) {
      const lang = optLang(l, 'languages');
      if (lang && !langs.some((x) => sameLanguage(x, lang))) langs.push(lang);
    }
    req.languages = langs;
  }
  const defaultLang = optLang(body.defaultLang, 'defaultLang');
  if (defaultLang) req.defaultLang = defaultLang;
  const startPage = optStartPage(body.startPage);
  if (startPage !== undefined) req.startPage = startPage;
  const allowDownload = optBool(body.allowDownload, 'allowDownload');
  if (allowDownload !== undefined) req.allowDownload = allowDownload;
  const allowEmbed = optBool(body.allowEmbed, 'allowEmbed');
  if (allowEmbed !== undefined) req.allowEmbed = allowEmbed;
  const showCreator = optBool(body.showCreator, 'showCreator');
  if (showCreator !== undefined) req.showCreator = showCreator;
  if (body.excludePageIds !== undefined) {
    if (!Array.isArray(body.excludePageIds) || body.excludePageIds.length > 500 || !body.excludePageIds.every((id) => typeof id === 'string' && PAGE_ID_RE.test(id))) {
      throw badRequest('“excludePageIds” must be a list of page ids.');
    }
    req.excludePageIds = [...new Set(body.excludePageIds as string[])];
  }
  if (optBool(body.fromCollection, 'fromCollection')) req.fromCollection = true;
  const releaseAt = optReleaseAt(body.releaseAt, now, true);
  if (releaseAt !== undefined) req.releaseAt = releaseAt;
  const releaseTz = optZone(body.releaseTz);
  if (releaseTz) req.releaseTz = releaseTz;
  return req;
}

/** A collection's "Publish N stories first" never publishes a handmade book: its Share sheet asks about the name first. */
export const HANDMADE_FROM_COLLECTION = 'A handmade book is published from its own Share sheet, which asks about the artist’s name first.';

/** Validate a settings patch (no languages or content; unknown keys → 400). `now` checks a new release time. */
export function parseSettingsPatch(body: unknown, now = Date.now()): PublicationSettingsPatch {
  if (!isRecord(body)) throw badRequest('Send the settings to change.');
  for (const key of Object.keys(body)) if (!PATCH_KEYS.has(key)) throw badRequest(`Unknown field “${key.slice(0, 40)}”.`);
  const patch: PublicationSettingsPatch = {};
  if (body.visibility !== undefined) {
    if (body.visibility !== 'unlisted' && body.visibility !== 'public') throw badRequest('Choose “unlisted” or “public”.');
    patch.visibility = body.visibility;
  }
  const defaultLang = optLang(body.defaultLang, 'defaultLang');
  if (defaultLang) patch.defaultLang = defaultLang;
  const startPage = optStartPage(body.startPage);
  if (startPage !== undefined) patch.startPage = startPage;
  for (const key of ['allowDownload', 'allowEmbed', 'showCreator'] as const) {
    const v = optBool(body[key], key);
    if (v !== undefined) patch[key] = v;
  }
  // PUB-5: Change moves a scheduled release (Release now is a publish with releaseAt null; Cancel unpublishes).
  const releaseAt = optReleaseAt(body.releaseAt, now, false);
  if (typeof releaseAt === 'number') patch.releaseAt = releaseAt;
  const releaseTz = optZone(body.releaseTz);
  if (!Object.keys(patch).length) throw badRequest('Nothing to change.');
  if (releaseTz) patch.releaseTz = releaseTz;
  return patch;
}

/** PUB-5: scheduling needs the release column (caps.releaseScheduling); without it a time is refused, never ignored. */
export const SCHEDULING_OFF = 'Scheduling isn’t switched on yet, so nothing was published. Publish it now, or try again later.';
export const ALREADY_OUT = 'It’s already out, so its release time can’t change.';
const refuseSchedulingOff = (ctx: StudioContext) => {
  if (!ctx.caps?.releaseScheduling) throw new PublishError('CONFLICT', SCHEDULING_OFF, { status: 409, code: 'CONFLICT' });
};
/** A live card's release time, while it is still ahead of `now`. */
export const futureReleaseOf = (card: unknown, now: number): number | undefined => {
  const at = readReleaseAt((card as { releaseAt?: unknown } | null | undefined)?.releaseAt);
  return at !== undefined && at > now ? at : undefined;
};
/** The owner's zone kept with a schedule (server-only: safety is never public), else UTC. */
const releaseZoneOf = (safety: Record<string, unknown> | undefined, asked?: string): string => safeZone(asked ?? safety?.releaseTz ?? 'UTC');

// ── Helpers ──────────────────────────────────────────────────────────────────

// Per-user write budget for publish/update/regenerate/unpublish (contract §14.3: 10/min, 60/day).
// The REST routes also sit behind comicPublishRateLimit; this one covers the stream actions too.
const WRITE_WINDOWS = [
  { ms: 60_000, max: 10 },
  { ms: 24 * 60 * 60_000, max: 60 }
];
const writeLog = new Map<string, number[]>();
const MAX_TRACKED_USERS = 5000;

/** Throws RATE_LIMIT (429) when this user has published too often; records the attempt otherwise. */
export function takePublishBudget(userId: string, now = Date.now()): void {
  const day = WRITE_WINDOWS[WRITE_WINDOWS.length - 1].ms;
  const recent = (writeLog.get(userId) || []).filter((t) => now - t < day);
  for (const w of WRITE_WINDOWS) {
    if (recent.filter((t) => now - t < w.ms).length >= w.max) {
      throw new StudioError('RATE_LIMIT', w.ms <= 60_000 ? 'That was a lot of publishing in a minute — wait a moment and try again.' : "You've reached today's publishing limit. Try again tomorrow.", {
        status: 429,
        retryable: true
      });
    }
  }
  recent.push(now);
  writeLog.delete(userId);
  if (writeLog.size >= MAX_TRACKED_USERS) {
    const oldest = writeLog.keys().next().value as string | undefined;
    if (oldest !== undefined) writeLog.delete(oldest);
  }
  writeLog.set(userId, recent);
}

/** Test hook. */
export function __resetPublishBudget(): void {
  writeLog.clear();
}

/**
 * Run under the project's session lock (serializes with director turns and other publishes). A handmade book's masked
 * cover the family replaces meanwhile (the box moved: handmade_mask runs outside the lock) stays in storage until the
 * work is over, so a publish never loses the copy it is copying.
 */
async function withLock<T>(ctx: StudioContext, fn: () => Promise<T>): Promise<T> {
  const s = ctx.session as StudioContext['session'] & { runExclusive?: <R>(work: () => Promise<R>) => Promise<R> };
  const held = () => holdingPublicCovers(ctx, fn);
  return typeof s.runExclusive === 'function' ? s.runExclusive(held) : held();
}

const ratingOf = (ctx: StudioContext, doc: ComicDoc): ContentRating => ctx.rating ?? effectiveRating(doc, ctx.caps?.ratingCeiling).rating;

const isLiveish = (row: PublicationRow | null): row is PublicationRow & { slug: string; assetKey: string } =>
  !!row && (row.status === 'live' || row.status === 'suspended') && !!row.slug && SLUG_RE.test(row.slug) && !!row.assetKey && ASSET_KEY_RE.test(row.assetKey);

/**
 * The rating a publication was safety-checked under, frozen in safety.rating at publish time.
 * Undefined for rows published before ratings were recorded (or a malformed value): readers and
 * the gallery treat that as unknown, never as kids-friendly. Same rule as the anon RPCs.
 */
export const publicationRatingOf = (row: Pick<PublicationRow, 'safety'> | null | undefined): ContentRating | undefined => {
  const r = row?.safety?.rating;
  return isContentRating(r) ? r : undefined;
};

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

const bufferOf = async (ctx: StudioContext, path: string | undefined): Promise<Buffer | null> => {
  if (!path) return null;
  try {
    const dataUrl = await ctx.assets.loadDataUrl(path);
    const comma = dataUrl.indexOf(',');
    return comma > 0 ? Buffer.from(dataUrl.slice(comma + 1), 'base64') : null;
  } catch {
    return null;
  }
};

/** The 1080 variant (else the original) of a live asset: what the OG renderer reads. */
const previewPathOf = (live?: AssetRef): string | undefined => {
  if (!live) return undefined;
  // Same rule as the copies (S6): a variant counts only at its deterministic server path.
  const asset = withServerVariants(live);
  return ((asset.variants || []).find((v) => v.w === 1080) || (asset.variants || []).slice(-1)[0] || asset).path;
};

const pubPathsOfCard = (card: ShareCard | Record<string, never> | undefined): string[] => [
  ...(isRecord(card) && isRecord((card as unknown as ShareCard).og) ? Object.values((card as unknown as ShareCard).og).map((o) => o?.path).filter((p): p is string => typeof p === 'string') : []),
  // PUB-5: a scheduled link's teaser cards live under the same key (a new link copies them; an update cleans them up).
  ...teaserPathsOf(card)
];

const mirrorOf = (row: PublicationRow): PublicationMirror | null =>
  isLiveish(row)
    ? {
        visibility: row.visibility,
        status: row.status === 'suspended' ? 'suspended' : 'live',
        slug: row.slug,
        publishedRev: row.publishedRev,
        publishedAt: row.publishedAt ?? row.updatedAt ?? 0,
        languages: [...row.languages],
        // PUB-5: the release time, while the card carries one (the Director's summary and My comics read it), and the
        // owner's zone it was set in (the Director says the time back their way).
        ...(readReleaseAt((row.card as ShareCard | undefined)?.releaseAt) !== undefined
          ? {
              releaseAt: readReleaseAt((row.card as ShareCard).releaseAt),
              ...(typeof row.safety?.releaseTz === 'string' && safeZone(row.safety.releaseTz) === row.safety.releaseTz ? { releaseTz: row.safety.releaseTz } : {})
            }
          : {})
      }
    : null;

/** The doc mirror op, only when it differs from what the doc holds. */
const mirrorOps = (doc: ComicDoc, row: PublicationRow | null): DocOp[] => {
  const value = row ? mirrorOf(row) : null;
  const current = doc.publication ?? null;
  return JSON.stringify(current) === JSON.stringify(value) ? [] : [{ op: 'publication', value }];
};

/**
 * The owner's preview of the link card: a ROOT-RELATIVE /og/… URL, so the Share sheet's preview
 * (and "share image") load same-origin on whichever host the studio runs (apex today, the comics
 * host later) — the /og/ Pages Function serves every host.
 */
const ogUrlOf = (card: ShareCard | Record<string, never>, lang?: string): string | undefined => {
  const og = isRecord(card) && isRecord((card as unknown as ShareCard).og) ? (card as unknown as ShareCard).og : undefined;
  if (!og) return undefined;
  const entry = (lang && og[lang]) || Object.values(og)[0];
  return entry && OG_PATH_RE.test(entry.path) ? `/og/${entry.path.slice('pub/'.length)}` : undefined;
};

// ── Readiness ────────────────────────────────────────────────────────────────

const STATUS_WORD: Record<string, string> = { none: 'not drawn yet', queued: 'waiting to draw', rendering: 'drawing now', failed: "didn't draw", stale: 'out of date' };

/** Readiness word for drawn art that isn't server-made (isServerArt): it can't be published as it is. */
export const OUTSIDE_IMAGE_STATUS = 'uses an image from outside the studio — redraw it or upload the image again';
/** Readiness word for a handmade book's cover with no box over the artist's name: it is left out until there is one. */
export const BYLINE_BOX_STATUS = 'needs a box over the artist’s name — draw one, or choose to show the name';
/** The refusal when the cover's shared copy (the artist's name hidden) could not be made: nothing goes out unmasked. */
const MASK_FAILED_MESSAGE = 'Couldn’t hide the artist’s name on the cover just now, so nothing was published. Try again in a moment.';

/** The honest refusal when drawn pages or the cover use an image the server didn't make (S6). */
function outsideImageError(pages: number[], cover: boolean): PublishError {
  const list = pages.sort((a, b) => a - b).join(', ');
  const one = pages.length === 1;
  const message = pages.length
    ? `Page ${list} ${one ? 'uses an image' : 'use images'} brought in from outside the studio, so ${one ? 'it' : 'they'} can't be published as ${one ? 'it is' : 'they are'}. Publish without ${one ? 'it' : 'them'}, or redraw ${one ? 'it' : 'them'} (or upload the image again in Media) first.`
    : "The cover uses an image brought in from outside the studio, so it can't be published as it is. Redraw the cover (or upload the image again in Media and use it as the cover) first.";
  return new PublishError('NOT_READY', message, { status: 422, code: 'NOT_READY', details: { outsideImages: { pages, cover } } });
}

/**
 * Ship 2 (pro plan §8; PD-5): per drawn page, the printed photo overlays and frame pictures publishing leaves out — the
 * rule planSnapshot applies to them (snapshot.ts extraSourceCopies): only checked server art at the publication's
 * rating goes out (isServerArt, S6; canServeToPublic). The page's own drawing in a frame always goes out with the page;
 * guide-only overlays (print: false) never go out and are not listed. Pure; never a blocker.
 */
export const leftOutPicturesOf = (doc: ComicDoc, pages: readonly Page[], rating: ContentRating): NonNullable<PublishReadiness['leftOutPictures']> => {
  let index: Map<string, AssetRef> | null = null;
  const assetAt = (path: string): AssetRef | undefined => {
    if (!index) {
      const found = new Map<string, AssetRef>();
      mapAssetRefs(doc, (a) => {
        if (a?.path && !found.has(a.path)) found.set(a.path, a);
        return a;
      });
      index = found;
    }
    return index.get(path);
  };
  const out: NonNullable<PublishReadiness['leftOutPictures']> = [];
  for (const page of pages) {
    if (!hasPublishableArt(page.render) || !pageSourcePaths(page, { printOnly: true }).length) continue;
    const leftOut = (path: unknown): boolean => {
      if (typeof path !== 'string' || !path || path === page.render.asset?.path) return false;
      const asset = assetAt(path);
      return !asset || !isServerArt(asset) || !canServeToPublic(asset, rating);
    };
    const frames = (page.panels || []).filter((pn) => leftOut(pn?.frame?.src?.path)).length;
    const photos = (page.layers || []).filter((l) => l?.print !== false && leftOut(l?.src?.path)).length;
    if (frames || photos) out.push({ n: page.n, photos, frames });
  }
  return out;
};

/** The published languages: the source first, always (readers always get the original), then the requested editions. */
const withSource = (source: string, requested: readonly string[]): string[] => [source, ...requested.filter((l) => !sameLanguage(l, source))];

/** Live readiness from the doc (no network, no spend): drives the sheet and the publish card. */
export async function getReadiness(ctx: StudioContext, doc: ComicDoc, req?: PublishRequest): Promise<PublishReadiness> {
  if (isSetDoc(doc)) return (await import('../sets/refresh.js')).seriesReadiness(ctx, doc, req);
  const rating = ratingOf(ctx, doc);
  const exclude = new Set(req?.excludePageIds || []);
  const pages = (doc.pages || []).filter((p) => !exclude.has(p.id));
  const missing: PublishReadiness['missing'] = [];
  // The cover readers get: a handmade book's with the artist's name hidden (made at publish when the box is new).
  const coverState = publicCoverState(doc);
  const coverOut = coverGoesOut(doc) ? publicCoverOf(doc) ?? doc.cover.render.asset : undefined;
  // A book the person wants without a cover misses none.
  if (!bookHasCover(doc)) {
    // nothing to wait for
  } else if (!hasPublishableArt(doc.cover?.render)) missing.push({ kind: 'cover', status: STATUS_WORD[doc.cover?.render?.status || 'none'] || 'not drawn yet' });
  else if (coverState === 'no_box') missing.push({ kind: 'cover', status: BYLINE_BOX_STATUS });
  else if (!isServerArt(coverOut)) missing.push({ kind: 'cover', status: OUTSIDE_IMAGE_STATUS });
  for (const p of pages) if (!hasPublishableArt(p.render) || p.render.status !== 'ready') {
    if (p.render.status === 'stale' && hasPublishableArt(p.render)) continue;
    missing.push({ kind: 'page', n: p.n, status: STATUS_WORD[p.render.status] || p.render.status });
  }
  // Drawn art the publish would refuse (S6): never ok:true while publishing says no.
  for (const p of pages) if (hasPublishableArt(p.render) && !isServerArt(p.render.asset)) missing.push({ kind: 'page', n: p.n, status: OUTSIDE_IMAGE_STATUS });
  const stalePages = pages.filter((p) => p.render.status === 'stale').map((p) => p.n);
  const drawn = pages.filter((p) => hasPublishableArt(p.render));

  const blockedPages: number[] = [];
  const reasons = new Set<string>();
  let unchecked = false;
  const look = (status: SafetyStatus, categories?: string[], n?: number) => {
    if (status === 'blocked' || status === 'over_rating') {
      if (typeof n === 'number') blockedPages.push(n);
      (categories || []).forEach((c) => reasons.add(c));
      if (status === 'over_rating') reasons.add(`over ${rating}`);
    } else if (status !== 'pass') unchecked = true;
  };
  for (const p of drawn) look(safetyStatusOf(p.render.asset?.safety, rating), p.render.asset?.safety?.categories, p.n);
  if (coverOut && coverState !== 'no_box') look(safetyStatusOf(coverOut.safety, rating), coverOut.safety?.categories);

  const source = doc.format?.language || 'en';
  const wanted = withSource(source, req?.languages?.length ? req.languages : doc.publication?.languages?.length ? doc.publication.languages : [source]);
  // Every edition the doc holds is listed (the Share sheet offers a finished translation that is not
  // published yet); only the requested ones decide `ok`.
  const listed: string[] = [];
  for (const lang of [...wanted, ...Object.keys(doc.i18n?.editions || {})]) if (!listed.some((l) => sameLanguage(l, lang))) listed.push(lang);
  const languages = listed.map((lang) => {
    const r = editionReadiness(doc, lang);
    return { lang, publishable: r.publishable, blocking: r.issues.filter((i) => i.blocking).map((i) => i.text), requested: wanted.some((w) => sameLanguage(w, lang)) };
  });
  const safetyStatus: PublishReadiness['safety']['status'] = blockedPages.length ? 'blocked' : unchecked ? 'needs_check' : 'cleared';
  // PD-5: pictures publishing will leave out are listed (never a blocker), so nobody is surprised by the published page.
  const leftOutPictures = leftOutPicturesOf(doc, drawn, rating);
  // PUB-4: Extras pictures that can't go out at this rating (never a blocker; the Extras row says so).
  const leftOutExtras = leftOutExtrasOf(doc, rating);
  return {
    ok: drawn.length > 0 && missing.length === 0 && stalePages.length === 0 && safetyStatus !== 'blocked' && languages.every((l) => !l.requested || l.publishable),
    drawnPages: drawn.length,
    plannedPages: pages.length,
    missing,
    stalePages,
    safety: { status: safetyStatus, blockedPages, reasons: [...reasons] },
    languages,
    ...(leftOutPictures.length ? { leftOutPictures } : {}),
    ...(leftOutExtras ? { leftOutExtras } : {})
  };
}

// ── Owner view ───────────────────────────────────────────────────────────────

function summarizeStats(row: PublicationRow, days: StatsRow[], now: number): PublicationOwnerView['stats'] {
  const since7 = new Date(now - 6 * 86_400_000).toISOString().slice(0, 10);
  const recent = days.filter((d) => d.day >= since7);
  const byChannel7d: Record<string, number> = {};
  for (const d of recent) for (const [k, v] of Object.entries(d.byChannel || {})) byChannel7d[k] = (byChannel7d[k] || 0) + (Number(v) || 0);
  return {
    views: row.viewsCount || 0,
    uniques7d: recent.reduce((s, d) => s + d.uniques, 0),
    completes7d: recent.reduce((s, d) => s + d.completes, 0),
    byChannel7d,
    daily: days.slice(-14).map((d) => ({ day: d.day, views: d.views }))
  };
}

async function buildView(ctx: StudioContext, doc: ComicDoc, row: PublicationRow | null, opts: { stats?: boolean; req?: PublishRequest } = {}): Promise<PublicationOwnerView> {
  const d = deps();
  const readiness = await getReadiness(ctx, doc, opts.req ?? (row && row.languages.length ? { visibility: row.visibility, languages: row.languages } : undefined));
  const live = isLiveish(row);
  // The frozen label is reader-visible: when the comic's rating has changed since publishing (the
  // owner picked another rating, the audience changed, or the account ceiling moved), republishing
  // would re-check and relabel it, so the published version is "behind". Rows without a recorded
  // rating never trip this (nothing to compare).
  const publishedRating = live ? publicationRatingOf(row) : undefined;
  const view: PublicationOwnerView = {
    visibility: live ? row.visibility : 'private',
    status: row ? row.status : null,
    languages: row?.languages?.length ? [...row.languages] : [doc.format?.language || 'en'],
    allowDownload: row ? row.allowDownload : PUBLISH_DEFAULTS.allowDownload,
    allowEmbed: row ? row.allowEmbed : PUBLISH_DEFAULTS.allowEmbed,
    showCreator: row ? row.showCreator : PUBLISH_DEFAULTS.showCreator,
    publishedRev: live ? row.publishedRev : 0,
    docRev: doc.rev,
    behind: live
      ? !fingerprintMatches(doc, row.languages, String(row.safety?.contentHash || '')) || (!!publishedRating && publishedRating !== ratingOf(ctx, doc))
      : false,
    readiness
  };
  if (live) {
    view.slug = row.slug;
    view.url = comicShareUrl(row.slug);
    // A suspended link's copies are taken down (removePublicationObjects): no broken preview image.
    const og = row.status === 'live' ? ogUrlOf(row.card, row.defaultLang || row.languages[0]) : undefined;
    if (og) view.ogImageUrl = og;
    if (row.publishedAt) view.publishedAt = row.publishedAt;
    if (row.startPage !== undefined) view.startPage = row.startPage ?? null;
    if (publishedRating) view.rating = publishedRating;
    // The frozen card: what chat apps show for the link (the sheet's preview mock must not show live, unpublished text).
    const card = isRecord(row.card) && (row.card as unknown as ShareCard).v === 1 ? (row.card as unknown as ShareCard) : null;
    if (card) {
      const text = (isRecord(card.i18n) && card.i18n[row.defaultLang || row.languages[0]]) || { title: card.title, description: card.description };
      view.card = { title: String(text.title ?? card.title ?? ''), description: String(text.description ?? card.description ?? '') };
      if (Number.isInteger(card.pageCount) && card.pageCount > 0) view.card.pageCount = card.pageCount;
      // A suspended link's copies are taken down: no broken cover either.
      if (row.status === 'live' && typeof card.coverUrl === 'string' && /^https:\/\//.test(card.coverUrl)) view.card.coverUrl = card.coverUrl;
      // PUB-5: a scheduled link: when it comes out, and whether that time has passed (readers then get the comic).
      const releaseAt = readReleaseAt(card.releaseAt);
      if (releaseAt !== undefined) {
        view.releaseAt = releaseAt;
        view.released = releaseAt <= d.now();
      }
    }
    // The consented exclusions that still apply, so an Update from the sheet can resend them (a blocked
    // verdict stays blocked). Only pages publishing would still refuse: blocked now (readiness is computed
    // without the exclusion) or still an outside image. A page redrawn since drops out, and the gate decides
    // on the redraw (a blocked redraw gets "Publish without page N" again) instead of staying out forever.
    const stillOut = new Set(
      (doc.pages || []).filter((p) => readiness.safety.blockedPages.includes(p.n) || (hasPublishableArt(p.render) && !isServerArt(p.render.asset))).map((p) => p.id)
    );
    const excluded = Array.isArray(row.safety?.excludedPageIds)
      ? (row.safety.excludedPageIds as unknown[]).filter((id): id is string => typeof id === 'string' && PAGE_ID_RE.test(id) && stillOut.has(id))
      : [];
    if (excluded.length) view.excludedPageIds = excluded;
  }
  if (row?.defaultLang) view.defaultLang = row.defaultLang;
  if (row?.firstPublishedAt) view.firstPublishedAt = row.firstPublishedAt;
  if (row?.status === 'suspended') view.suspendedReason = 'Our team paused this link while it is reviewed. Readers see “This link isn’t active”.';
  if (opts.stats && row?.id) {
    try {
      const days = await d.store.stats(row.id, 14);
      // No reads recorded yet: leave stats out so the sheet says "stats appear once people open
      // your link" instead of a wall of zeros that looks like nobody read it.
      if (days.length || (row.viewsCount || 0) > 0) view.stats = summarizeStats(row, days, d.now());
    } catch {
      /* stats are optional */
    }
  }
  return view;
}

/** GET /publication: the owner's view (readiness computed live; stats for the last 14 days). */
export async function getPublicationView(ctx: StudioContext): Promise<PublicationOwnerView> {
  const row = await deps().store.get(ctx.projectId, ctx.userId);
  const view = await buildView(ctx, ctx.session.doc, row, { stats: true });
  // PUB-5: an issue's When step offers its series' usual day first (one owner-scoped read of the series, only while
  // scheduling is on and the comic is an issue).
  if (ctx.caps?.releaseScheduling && !isSetDoc(ctx.session.doc) && ctx.session.doc.memberOf?.some((p) => p.kind === 'series')) {
    const rhythm = await (await import('../sets/refresh.js')).seriesRhythmOf(ctx.session.doc, ctx.userId);
    if (rhythm) view.seriesRhythm = rhythm;
  }
  return view;
}

// ── Gate interpretation ──────────────────────────────────────────────────────

const BAD: ReadonlySet<SafetyStatus> = new Set(['blocked', 'over_rating']);

interface GateDecision {
  pageIds: string[];
  includeCover: boolean;
  blockers: SafetyBlocker[];
}

/** Turn a gate result into the pages that may go out, or throw the honest refusal. */
export function interpretGate(doc: ComicDoc, gate: PublishGateResult, pageIds: string[], includeCover: boolean, exclude: Set<string>): GateDecision {
  const byId = new Map(doc.pages.map((p) => [p.id, p]));
  const blockers: SafetyBlocker[] = [];
  if (BAD.has(gate.text?.status)) {
    throw new PublishError('SAFETY_BLOCKED', "Some of the comic's words don't fit the content rules, so it can't be published yet. Edit the flagged text and try again.", {
      status: 422,
      code: 'SAFETY_BLOCKED',
      details: { text: true, reasons: gate.text.reasons || [] }
    });
  }
  const blockedPages: number[] = [];
  const reasons = new Set<string>();
  const out: string[] = [];
  // Only text the gate checked AND passed is published; anything else fails closed below.
  let unsure = gate.text?.status !== 'pass';
  for (const id of pageIds) {
    const verdict = gate.pages?.[id];
    const status: SafetyStatus = verdict?.status ?? 'unchecked';
    if (BAD.has(status)) {
      blockers.push({ target: { kind: 'page', id }, status: status as SafetyBlocker['status'], categories: [], ...(verdict?.reasons?.[0] ? { note: verdict.reasons[0].slice(0, 140) } : {}) });
      if (!exclude.has(id)) {
        blockedPages.push(byId.get(id)?.n ?? 0);
        (verdict?.reasons || []).forEach((r) => reasons.add(r));
      }
      continue;
    }
    // Only a page the gate PASSED goes out; anything else it could not vouch for (unchecked,
    // pending, or a status this code does not know) fails closed as "could not check".
    if (status === 'pass') out.push(id);
    else unsure = true;
  }
  if (blockedPages.length) {
    const list = blockedPages.sort((a, b) => a - b).join(', ');
    throw new PublishError('SAFETY_BLOCKED', `Page ${list} ${blockedPages.length === 1 ? "doesn't" : "don't"} fit the content rules. Publish without ${blockedPages.length === 1 ? 'it' : 'them'}, or redraw ${blockedPages.length === 1 ? 'it' : 'them'} first.`, {
      status: 422,
      code: 'SAFETY_BLOCKED',
      details: { blockedPages, reasons: [...reasons], blockers }
    });
  }
  let cover = includeCover;
  if (includeCover) {
    const status: SafetyStatus = gate.cover?.status ?? 'unchecked';
    if (BAD.has(status)) {
      cover = false; // a blocked cover is simply left out; the preview falls back to page 1
      blockers.push({ target: { kind: 'cover' }, status: status as SafetyBlocker['status'], categories: [] });
    } else if (status !== 'pass') unsure = true;
  }
  if (unsure || gate.status === 'needs_check') {
    throw new PublishError('NOT_AVAILABLE', "Safety checks are unavailable right now, so nothing was published — your comic stays private. Try again in a few minutes.", {
      status: 503,
      code: 'NOT_AVAILABLE'
    });
  }
  if (!out.length) throw new PublishError('NOT_READY', 'There are no pages left to publish.', { status: 422, code: 'NOT_READY' });
  return { pageIds: out, includeCover: cover, blockers };
}

// ── Publish ──────────────────────────────────────────────────────────────────

export interface PublishOutcome {
  view: PublicationOwnerView;
  blockers: SafetyBlocker[];
  firstTime: boolean;
}

/** Copy every planned object that the previous snapshot doesn't already hold; returns the plan minus failed variants. */
async function copyPlanned(ctx: StudioContext, plan: SnapshotPlan, have: Set<string>): Promise<{ plan: SnapshotPlan; copied: string[] }> {
  const copied: string[] = [];
  const failedOriginals: string[] = [];
  const paths = { ...plan.paths };
  const originals = new Set<string>();
  // Originals are the entries whose target has no -w480/-w1080 suffix.
  for (const [src, dst] of Object.entries(paths)) if (!/-w(480|1080)\.webp$/.test(dst)) originals.add(src);
  await mapLimit(Object.entries(plan.paths), 4, async ([src, dst]) => {
    if (have.has(dst)) return;
    try {
      await ctx.assets.copyObject(src, dst);
      copied.push(dst);
    } catch (err) {
      if (originals.has(src)) failedOriginals.push(src);
      else delete paths[src]; // a missing downscale only costs bandwidth: readers fall back to the full image
      logger.warn('comic_publish_copy_failed', { projectId: ctx.projectId, variant: !originals.has(src), message: (err as Error)?.message });
    }
  });
  if (failedOriginals.length) {
    if (copied.length) await ctx.assets.remove(copied).catch(() => undefined);
    throw new StudioError('NOT_AVAILABLE', "Couldn't copy your pages for publishing right now. Nothing was published — please try again.", { status: 503, retryable: true });
  }
  return { plan: { ...plan, paths }, copied };
}

/**
 * "Readers hear the cast" (TR-1): copy the planned recordings the previous snapshot doesn't already hold. A recording that
 * can't be copied (storage that does not take audio yet, a missing file) is left out of the snapshot: the comic still
 * publishes, and readers hear that line in their device's voice. Never a reason to refuse a publish.
 */
async function copyCastAudio(ctx: StudioContext, plan: SnapshotPlan, have: Set<string>): Promise<{ plan: SnapshotPlan; copied: string[] }> {
  if (!plan.audio) return { plan, copied: [] };
  const copied: string[] = [];
  const kept: Record<string, Record<string, CastAudioPlan>> = {};
  const items = Object.entries(plan.audio).flatMap(([lang, clips]) => Object.entries(clips).map(([key, c]) => ({ lang, key, c })));
  let failed = 0;
  await mapLimit(items, 4, async ({ lang, key, c }) => {
    if (!have.has(c.dst)) {
      try {
        await ctx.assets.copyObject(c.src, c.dst);
        copied.push(c.dst);
      } catch {
        failed += 1;
        return;
      }
    }
    (kept[lang] ??= {})[key] = c;
  });
  // Counts only.
  if (failed) logger.warn('comic_publish_audio_copy_failed', { projectId: ctx.projectId, failed, of: items.length });
  return { plan: { ...plan, audio: Object.keys(kept).length ? kept : undefined }, copied };
}

/** The size of each Meet the cast crop a snapshot already published (its pub/ path → width and height). */
export const publishedCropSizes = (snapshot: ComicDoc | null | undefined): Map<string, { w: number; h: number }> => {
  const out = new Map<string, { w: number; h: number }>();
  for (const c of snapshot?.cast || []) {
    const a = c.sheet?.asset;
    if (a?.path && typeof a.w === 'number' && a.w > 0 && typeof a.h === 'number' && a.h > 0) out.set(a.path, { w: a.w, h: a.h });
  }
  return out;
};

/**
 * fn-premiere: cut the planned Meet the cast crops into pub/ (best-effort: a crop that fails drops that member from the
 * public page, never the publish). A crop the previous snapshot already holds (same sheet, so the same pub/ name) is
 * reused with the size it was published at: no download, no re-cut, no write. Only a new or redrawn sheet is cut.
 * Returns the plan with only the crops made (with their sizes) and the new objects written.
 */
async function cutCastCrops(
  ctx: StudioContext,
  plan: SnapshotPlan,
  have: Set<string>,
  haveSizes: Map<string, { w: number; h: number }>
): Promise<{ plan: SnapshotPlan; written: string[] }> {
  const crops = plan.castCrops;
  if (!crops) return { plan, written: [] };
  const made: Record<string, CastCropPlan> = {};
  const written: string[] = [];
  await mapLimit(Object.entries(crops), 2, async ([id, crop]) => {
    const known = have.has(crop.dst) ? haveSizes.get(crop.dst) : undefined;
    if (known) {
      made[id] = { ...crop, w: known.w, h: known.h };
      return;
    }
    try {
      const encoded = await cropToWebp(decodeImageDataUrl(await ctx.assets.loadDataUrl(crop.src)).buffer, crop.box);
      if (!have.has(crop.dst)) {
        await ctx.assets.putObject(crop.dst, encoded.buffer, 'image/webp');
        written.push(crop.dst);
      }
      made[id] = { ...crop, w: encoded.w, h: encoded.h };
    } catch (err) {
      logger.warn('comic_publish_cast_crop_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  });
  const { castCrops: _planned, ...rest } = plan;
  return { plan: Object.keys(made).length ? { ...rest, castCrops: made } : rest, written };
}

/**
 * PUB-4: copy the planned Extras pictures into pub/ (best-effort: a copy that fails drops that picture from the Extras,
 * never the publish). A copy the previous snapshot already holds (same picture, so the same pub/ name) is reused.
 */
async function copyExtras(ctx: StudioContext, plan: SnapshotPlan, have: Set<string>): Promise<{ plan: SnapshotPlan; written: string[] }> {
  const ex = plan.extras;
  if (!ex || (!ex.covers.length && !ex.sketches.length)) return { plan, written: [] };
  const written: string[] = [];
  const failed = new Set<string>();
  await mapLimit([...ex.covers, ...ex.sketches], 4, async (c) => {
    if (have.has(c.dst)) return;
    try {
      await ctx.assets.copyObject(c.src, c.dst);
      written.push(c.dst);
    } catch (err) {
      failed.add(c.src);
      logger.warn('comic_publish_extra_copy_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  });
  if (!failed.size) return { plan, written };
  return { plan: { ...plan, extras: { ...ex, covers: ex.covers.filter((c) => !failed.has(c.src)), sketches: ex.sketches.filter((c) => !failed.has(c.src)) } }, written };
}

/** Give assets without downscales their 480/1080 variants (P1-STORAGE), best-effort. */
async function withVariants(ctx: StudioContext, doc: ComicDoc, pageIds: string[], includeCover: boolean): Promise<ComicDoc> {
  const want = new Set(pageIds);
  const targets: { asset: AssetRef; set: (a: AssetRef) => void }[] = [];
  const pages = doc.pages.map((p) => ({ ...p, render: { ...p.render } }));
  for (const p of pages) if (want.has(p.id) && p.render.asset && !(p.render.asset.variants || []).length) targets.push({ asset: p.render.asset, set: (a) => (p.render.asset = a) });
  const cover = { ...doc.cover, render: { ...doc.cover.render } };
  if (includeCover && cover.render.asset && !(cover.render.asset.variants || []).length) targets.push({ asset: cover.render.asset, set: (a) => (cover.render.asset = a) });
  if (!targets.length) return doc;
  await mapLimit(targets, 2, async (t) => {
    try {
      const variants = await ctx.assets.ensureVariants(t.asset);
      if (variants?.length) t.set({ ...t.asset, variants });
    } catch {
      /* stub or failure: publish without downscales */
    }
  });
  return { ...doc, pages, cover };
}

async function buildOg(
  ctx: StudioContext,
  doc: ComicDoc,
  snapshot: ComicDoc,
  plan: SnapshotPlan,
  languages: string[],
  previous: ShareCard | null,
  rating?: ContentRating
): Promise<{ og: ShareCard['og']; themeColor?: string; written: string[] }> {
  const d = deps();
  const og: ShareCard['og'] = {};
  const written: string[] = [];
  const pageCount = snapshot.pages.length;
  // The card is drawn from the cover readers get (a handmade book's with the artist's name hidden), never the live one.
  const coverAsset = plan.includeCover ? publicCoverOf(doc) : undefined;
  const firstPage = doc.pages.find((p) => p.id === plan.pageIds[0])?.render.asset;
  const coverPath = previewPathOf(coverAsset) || previewPathOf(firstPage);
  const kind = kindLabelOf(doc.format.kind);
  const langsLabel = languagesLabel(languages);
  const source = localizedText(doc, doc.format.language, pageCount);
  let coverBuf: Buffer | null | undefined;
  let themeColor = previous?.themeColor;
  // PUB-1: the person's card design. 'cover' (and every comic that never designed one) is today's card, untouched below.
  const design = releaseCardOf(doc);
  // The card pictures only published pages (never one left out of this publication).
  const published = new Set(plan.pageIds);
  const pubDoc: ComicDoc = { ...doc, pages: doc.pages.filter((p) => published.has(p.id)) };
  const useTemplate = design.template !== 'cover' && cardTemplateReady(pubDoc, design.template).ok;
  // Each picture a designed card uses is read once for the whole publish, however many languages it is drawn in.
  const pictureReads = new Map<string, Promise<Buffer | null>>();
  for (const lang of languages) {
    if (useTemplate) {
      try {
        if (coverBuf === undefined) coverBuf = await bufferOf(ctx, coverPath);
        if (!themeColor) themeColor = await dominantColor(coverBuf);
        const entry = await buildTemplateOg(ctx, { doc: pubDoc, lang, source, pageCount, rating, themeColor, hasCover: !!coverAsset, coverPath, coverBuf, assetKey: plan.assetKey, previous: previous?.og?.[lang]?.path, kind, pictureReads });
        if (entry.written) written.push(entry.path);
        og[lang] = { path: entry.path, w: 1200, h: 630, alt: entry.alt };
        continue;
      } catch (err) {
        // The designed card is a nicety too: fall back to the Cover card for this language.
        logger.warn('comic_og_template_failed', { projectId: ctx.projectId, lang, template: design.template, message: (err as Error)?.message });
      }
    }
    const text = localizedText(doc, lang, pageCount);
    const base = { title: text.title, subtitle: text.description, kindLabel: kind, pageCount, lang, showMark: true as const, languagesLabel: langsLabel, fallbackTitle: source.title, ...(rating ? { rating } : {}) };
    const hash = ogHash({ ...base, coverPath });
    const path = ogPath(plan.assetKey, lang, hash);
    const alt = cleanText(`Cover of ${text.title}, a ${kind.toLowerCase()}`, 200);
    if (previous?.og?.[lang]?.path === path) {
      og[lang] = { path, w: 1200, h: 630, alt };
      continue;
    }
    try {
      if (coverBuf === undefined) coverBuf = await bufferOf(ctx, coverPath);
      if (!themeColor) themeColor = await dominantColor(coverBuf);
      const out = await d.renderOg({ ...base, coverBuf, fallbackPageBuf: null, ...(themeColor ? { themeColor } : {}) });
      await ctx.assets.putObject(path, out.jpeg, 'image/jpeg', '31536000');
      written.push(path);
      og[lang] = { path, w: 1200, h: 630, alt };
      themeColor = out.themeColor || themeColor;
    } catch (err) {
      // The preview image is a nicety: the link still previews with the cover image.
      logger.warn('comic_og_render_failed', { projectId: ctx.projectId, lang, message: (err as Error)?.message });
    }
  }
  return { og, ...(themeColor ? { themeColor } : {}), written };
}

/**
 * PUB-1: one language's designed card (Poster, Panel, Quote, Issue, Peek inside). The plan is the shared cardLayout the
 * Publish sheet previews; its pictures are the published cover and parts of published pages, read before the render
 * takes its sharp slot. The file name hashes the plan and the picture paths, so an unchanged card is reused.
 */
async function buildTemplateOg(
  ctx: StudioContext,
  a: {
    doc: ComicDoc;
    lang: string;
    source: { title: string };
    pageCount: number;
    rating?: ContentRating;
    themeColor?: string;
    hasCover: boolean;
    coverPath?: string;
    coverBuf: Buffer | null;
    assetKey: string;
    previous?: string;
    kind: string;
    /** The publish's picture reads by path, shared by every language's card. */
    pictureReads: Map<string, Promise<Buffer | null>>;
  }
): Promise<{ path: string; alt: string; written: boolean }> {
  const text = localizedText(a.doc, a.lang, a.pageCount);
  // A script the vendored faces cannot draw (CJK) is drawn in the source language, as on the Cover card.
  const drawable = scriptsCovered(text.title);
  const title = drawable ? text.title : a.source.title;
  const lang = drawable ? a.lang : a.doc.format.language;
  const chip = ratingMeta(a.rating);
  const words = { title, meta: cardMeta(a.doc, a.pageCount), ...(chip ? { chip } : {}), lang, ...(a.themeColor ? { themeColor: a.themeColor } : {}), hasCover: a.hasCover };
  // The Quote design quotes the edition's own words; a line the vendored faces cannot draw falls back to the original's.
  const localized = cardInputOf(lang === a.doc.format.language ? a.doc : localizeDoc(a.doc, lang), words);
  const input = localized.quote && !scriptsCovered(localized.quote.text) ? cardInputOf(a.doc, words) : localized;
  const plan = cardLayout(input, estimateMeasure);
  const sources = new Map<string, CardSource>();
  for (const img of plan.images) sources.set(sourceKey(img.src), img.src);
  const paths: Record<string, string> = {};
  for (const [key, src] of sources) {
    const path = src.kind === 'cover' ? a.coverPath : previewPathOf(a.doc.pages.find((p) => p.id === src.pageId)?.render.asset);
    if (path) paths[key] = path;
  }
  const path = ogPath(a.assetKey, a.lang, templateOgHash(plan, paths));
  const of = `${text.title}, a ${a.kind.toLowerCase()}`;
  const alt = cleanText(
    input.template === 'quote' && input.quote
      ? `“${input.quote.text}”, a line from ${of}`
      : input.template === 'peek'
        ? `Three pictures from ${of}`
        : input.hero?.kind === 'page'
          ? `A picture from ${of}`
          : `Cover of ${of}`,
    200
  );
  if (a.previous === path) return { path, alt, written: false };
  const pictures = new Map<string, Buffer | null>();
  for (const [key, p] of Object.entries(paths)) {
    if (key === 'cover' && p === a.coverPath) {
      pictures.set(key, a.coverBuf);
      continue;
    }
    let read = a.pictureReads.get(p);
    if (!read) a.pictureReads.set(p, (read = bufferOf(ctx, p)));
    pictures.set(key, await read);
  }
  const out = await renderTemplateCard(plan, pictures);
  await ctx.assets.putObject(path, out.jpeg, 'image/jpeg', '31536000');
  return { path, alt, written: true };
}

/**
 * PUB-5: a scheduled link's teaser cards, from what readers get: the frozen card's own titles (per language), the
 * published cover copy and the snapshot's title look. Used by a publish and by a moved release (no live doc involved).
 */
async function teaserFor(
  ctx: StudioContext,
  a: { card: ShareCard; snapshot: ComicDoc; languages: string[]; rating?: ContentRating; assetKey: string; releaseAt: number; tz: string; meta?: string; previous?: TeaserCards }
): Promise<{ ogTeaser: TeaserCards; written: string[] }> {
  const coverPath = coverUrlPath(a.snapshot) ?? undefined;
  const source = a.snapshot.format?.language || a.languages[0] || 'en';
  return buildTeaserOg({
    languages: a.languages,
    titleFor: (lang) => a.card.i18n?.[lang]?.title || a.card.title,
    sourceLang: source,
    sourceTitle: a.card.i18n?.[source]?.title || a.card.title,
    preset: a.snapshot.cover?.titleStyle?.preset,
    meta: a.meta ?? cardMeta(a.snapshot, a.card.pageCount || a.snapshot.pages?.length || 0),
    ...(a.rating ? { rating: a.rating } : {}),
    releaseAt: a.releaseAt,
    tz: a.tz,
    assetKey: a.assetKey,
    ...(a.card.themeColor ? { themeColor: a.card.themeColor } : {}),
    ...(coverPath ? { coverPath } : {}),
    readCover: async () => (coverPath ? bufferOf(ctx, coverPath) : null),
    ...(a.previous ? { previous: a.previous } : {}),
    put: (path, jpeg) => ctx.assets.putObject(path, jpeg, 'image/jpeg', '31536000'),
    render: deps().renderCard,
    projectId: ctx.projectId
  });
}

const HELD_MESSAGE = 'This comic is paused by DreamStream moderation, so it can’t be published right now. You can still read and edit it.';

/**
 * A moderation hold that landed while this write was in flight (L11). The projects trigger only
 * suspends a row that is live when the hold commits, and the hold's takedown
 * (removePublicationObjects) runs right after it — both usually long before a publish that was
 * mid-check writes its row. Without this, that write leaves a LIVE row on a held comic: its fresh
 * copies are never taken down (no sweep touches a live row), an update's snapshot points at the
 * copies the takedown just deleted, and lifting the hold would serve it again as is. So the hold is
 * read again after every write that leaves the row live: when it is on, the row is suspended, its
 * copies (and `alsoKeys`, e.g. regenerate's old key) are removed, and the owner gets the same honest
 * 403 as a publish refused up front. A failed read is logged and the write stands (the trigger and
 * the takedown cover every other ordering); a failed suspension keeps the copies (never a live row
 * pointing at deleted objects).
 */
async function refuseIfHeldMeanwhile(ctx: StudioContext, row: PublicationRow, alsoKeys: string[] = []): Promise<void> {
  const d = deps();
  let held: boolean;
  try {
    held = (await d.store.projectFlags(ctx.projectId, ctx.userId)).forcedPrivate;
  } catch (err) {
    logger.warn('comic_publication_hold_recheck_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return;
  }
  if (!held) return;
  const suspended: PublicationRow = { ...row, status: 'suspended', updatedAt: d.now() };
  let takenDown = false;
  try {
    await d.store.upsert(suspended);
    takenDown = true;
  } catch (err) {
    logger.warn('comic_publication_hold_suspend_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
  }
  if (takenDown) {
    for (const key of new Set([row.assetKey, ...alsoKeys])) {
      if (!key || !ASSET_KEY_RE.test(key)) continue;
      await ctx.assets.removePrefix(`pub/${key}/`).catch((err) => logger.warn('comic_publication_takedown_failed', { projectId: ctx.projectId, message: (err as Error)?.message }));
    }
    const ops = mirrorOps(ctx.session.doc, suspended);
    if (ops.length) ctx.session.commit(ops, { origin: 'job', label: 'Paused by moderation' });
  }
  logger.info('comic_publication_hold_raced', { projectId: ctx.projectId, takenDown });
  throw new PublishError('FORBIDDEN', HELD_MESSAGE, { status: 403, code: 'FORBIDDEN' });
}

/** Publish or update. Throws PublishError with an honest message on every refusal; nothing changes on a refusal. */
export async function publishWithOutcome(ctx: StudioContext, rawReq: PublishRequest): Promise<PublishOutcome> {
  if (isSetDoc(ctx.session.doc)) return (await seriesPublisher())(ctx, rawReq);
  const outcome = await publishComic(ctx, rawReq);
  await refreshSeriesOf(ctx.projectId, ctx.userId, ctx.session.doc);
  return outcome;
}

async function publishComic(ctx: StudioContext, rawReq: PublishRequest): Promise<PublishOutcome> {
  const req = parsePublishRequest(rawReq, deps().now());
  // Refused before the budget is taken: nothing was published, so nothing counts.
  if (req.fromCollection && ctx.session.doc.handmade) throw new PublishError('HANDMADE', HANDMADE_FROM_COLLECTION, { status: 409, code: 'CONFLICT' });
  if (typeof req.releaseAt === 'number') refuseSchedulingOff(ctx);
  takePublishBudget(ctx.userId, deps().now());
  return withLock(ctx, async () => {
    const d = deps();
    // A handmade book's shared cover hides the artist's name: made now when the cover or the box changed since. Every
    // step below reads the doc as readers get it (withPublicCover): the masked cover, or no cover while there is none.
    try {
      await ensurePublicCover(ctx);
    } catch (err) {
      logger.warn('comic_publish_mask_failed', { projectId: ctx.projectId, code: (err as StudioError)?.code });
      throw new PublishError('NOT_AVAILABLE', MASK_FAILED_MESSAGE, { status: 503, code: 'NOT_AVAILABLE' });
    }
    const doc = withPublicCover(ctx.session.doc);
    const flags = await d.store.projectFlags(ctx.projectId, ctx.userId);
    if (!flags.exists) throw new PublishError('NOT_FOUND', "That comic doesn't exist or you don't have access to it.", { status: 404, code: 'NOT_FOUND' });
    if (flags.forcedPrivate) throw new PublishError('FORBIDDEN', HELD_MESSAGE, { status: 403, code: 'FORBIDDEN' });
    const existing = await d.store.get(ctx.projectId, ctx.userId);
    const live = isLiveish(existing) ? existing : null;
    // A row suspended by a moderation hold (now lifted) keeps its link, but its pub/ copies may have
    // been taken down (removePublicationObjects): everything is copied again under a fresh key.
    const fresh = !live || live.status === 'suspended';
    // PUB-5: when readers get it. A time asked for schedules it; null releases it now; none keeps a schedule that is still
    // ahead (an Update after scheduling stays scheduled). The gate below runs now, at schedule time: nothing runs at release.
    const keptRelease = futureReleaseOf(live?.card, d.now());
    // A time is for a link that is not out yet (a first publish, or one still scheduled): a comic readers already have
    // never turns back into a Coming soon page (the settings patch refuses the same move).
    if (typeof req.releaseAt === 'number' && live && live.status !== 'suspended' && keptRelease === undefined) {
      throw new PublishError('CONFLICT', ALREADY_OUT, { status: 409, code: 'CONFLICT' });
    }
    const releaseAt = typeof req.releaseAt === 'number' ? req.releaseAt : req.releaseAt === null ? undefined : keptRelease;
    const releaseTz = releaseZoneOf(existing?.safety, req.releaseTz);
    // The release column is written whenever a schedule is set or may need clearing (never named otherwise).
    const hadRelease = readReleaseAt((existing?.card as ShareCard | undefined)?.releaseAt) !== undefined;

    // Languages: the source is always published, first (i18n.md §11.1: readers always get the original;
    // sharing.md: languages[0] is the source), then each requested edition must be publishable.
    const source = doc.format?.language || 'en';
    const languages = withSource(source, req.languages?.length ? req.languages : live?.languages?.length ? live.languages : [source]);
    const incomplete = languages
      .map((lang) => ({ lang, r: editionReadiness(doc, lang) }))
      .filter((x) => !x.r.publishable)
      .map((x) => ({ lang: x.lang, name: languageName(x.lang), blocking: x.r.issues.filter((i) => i.blocking).map((i) => i.text) }));
    if (incomplete.length) {
      throw new PublishError('LANG_INCOMPLETE', `${incomplete.map((x) => x.name).join(', ')} ${incomplete.length === 1 ? "isn't" : "aren't"} ready to publish yet: ${incomplete[0].blocking[0] || 'translation not finished'}`, {
        status: 422,
        code: 'NOT_READY',
        details: { languages: incomplete }
      });
    }
    // The edition readers start in: the request's, else the live one, else the first. A request that names
    // editions but not the original ("publish it in Hindi") gets the original added above, yet its default
    // stays among the editions it named (the live default if it is one of them, else the first named).
    const named = req.languages?.length && !req.languages.some((l) => sameLanguage(l, source)) ? req.languages : null;
    const pool = named ? languages.filter((l) => named.some((n) => sameLanguage(n, l))) : languages;
    const defaultLang =
      (req.defaultLang && languages.find((l) => sameLanguage(l, req.defaultLang))) ||
      (live?.defaultLang && pool.find((l) => sameLanguage(l, live.defaultLang!))) ||
      pool[0] ||
      languages[0];

    // Pages: drawn and not excluded; nothing mid-render.
    const exclude = new Set(req.excludePageIds || []);
    const busy = (doc.pages || []).filter((p) => !exclude.has(p.id) && (p.render.status === 'queued' || p.render.status === 'rendering'));
    if (busy.length || doc.cover?.render?.status === 'rendering' || doc.cover?.render?.status === 'queued') {
      const what = busy.length ? `Page ${busy.map((p) => p.n).join(', ')} ${busy.length === 1 ? 'is' : 'are'}` : 'The cover is';
      throw new PublishError('CONFLICT', `${what} still drawing — publish when ${busy.length === 1 || !busy.length ? 'it’s' : 'they’re'} done.`, { status: 409, code: 'CONFLICT' });
    }
    const candidates = drawnPages(doc).filter((p) => !exclude.has(p.id));
    if (!candidates.length) throw new PublishError('NOT_READY', 'Draw at least one page before publishing.', { status: 422, code: 'NOT_READY' });
    const wantCover = coverGoesOut(doc);

    // The publication boundary (S6), before any platform-paid check: only art the server wrote to
    // a lane no client can rewrite is ever copied to pub/. Excluded pages are already left out.
    const outsidePages = candidates.filter((p) => !isServerArt(p.render.asset)).map((p) => p.n);
    const outsideCover = wantCover && !isServerArt(doc.cover.render.asset);
    if (outsidePages.length || outsideCover) throw outsideImageError(outsidePages, outsideCover);

    // Safety gate (both visibilities; platform-paid). It reads the doc itself: its text check is
    // shared publishableText(), which covers every author text the snapshot publishes (titles,
    // logline, tagline, cast names, lines, chapter titles, blurb, credits, dedication, style name
    // and the published translations), so no helper doc is needed.
    // PUB-4: the Extras pictures are checked in the same gate (never a blocker: one that does not pass is left out).
    const extrasAssets = doc.release?.extras?.on ? (() => {
      const ex = extrasOf(doc);
      return ex ? [...ex.covers, ...ex.sketches].map((c) => c.asset).filter((a) => isServerArt(a) && a.source !== 'upload') : [];
    })() : [];
    const gate = await d.gate(ctx, doc, { pageIds: candidates.map((p) => p.id), includeCover: wantCover, languages, ...(extrasAssets.length ? { extras: extrasAssets } : {}) });
    const extrasCleared = new Set(Object.entries(gate.extras ?? {}).filter(([, s]) => s === 'pass').map(([p]) => p));
    const decision = interpretGate(doc, gate, candidates.map((p) => p.id), wantCover, exclude);
    // The rating the gate verified this snapshot under, frozen with the row (unknown → none).
    const rating = isContentRating(gate.rating) ? gate.rating : undefined;

    // Identity: keep the live link on an update; a NEW slug + key after an unpublish.
    const now = d.now();
    const assetKey = fresh ? d.newAssetKey() : live!.assetKey;
    const publicationId = existing?.id || crypto.randomUUID();
    const prepared = await withVariants(ctx, doc, decision.pageIds, decision.includeCover);
    // Frame and overlay pictures go out only when they pass the rating the gate verified (else the doc's own rating).
    // Readers hear the cast (TR-1): the owner's switch, with the cast Table read on (the kill switch off sends no audio).
    const castAudio = prepared.reader?.castAudio === true && tableReadOn(ctx.caps);
    const basePlan = planSnapshot(prepared, { assetKey, pageIds: decision.pageIds, includeCover: decision.includeCover, languages, defaultLang, ...(rating ? { rating } : {}), extrasCleared, castAudio });
    const prevSnapshotPaths = live?.snapshot ? snapshotPaths(live.snapshot) : [];
    const prevOg = live ? pubPathsOfCard(live.card) : [];
    const have = new Set(fresh ? [] : prevSnapshotPaths);
    const { plan: pagesPlan, copied } = await copyPlanned(ctx, basePlan, have);
    const { plan: croppedPlan, written: cropsWritten } = await cutCastCrops(ctx, pagesPlan, have, fresh ? new Map() : publishedCropSizes(live?.snapshot));
    copied.push(...cropsWritten);
    const { plan: extrasPlan, written: extrasWritten } = await copyExtras(ctx, croppedPlan, have);
    copied.push(...extrasWritten);
    const { plan: copiedPlan, copied: audioCopied } = await copyCastAudio(ctx, extrasPlan, have);
    copied.push(...audioCopied);
    // The maker's typed name stays at home on a young person's comic, link-only or public: the same question the chat asks
    // before it says so (youngPersonIn: the account, or an age said in this comic). A failed age lookup answers PG without
    // the young-creator mark, so the ceiling is asked too.
    const hideAuthor = youngPersonIn(youngCreatorOf(ctx.caps), doc) || ctx.caps?.ratingCeiling === 'PG';
    const plan: SnapshotPlan = { ...copiedPlan, publicationId, publishedAt: now, rev: doc.rev, ...(hideAuthor ? { hideAuthor: true as const } : {}) };
    const snapshot = buildSnapshot(prepared, plan);

    const previousCard = !fresh && isRecord(live!.card) && (live!.card as unknown as ShareCard).v === 1 ? (live!.card as unknown as ShareCard) : null;
    const { og, themeColor, written } = await buildOg(ctx, prepared, snapshot, plan, languages, previousCard, rating);
    // A young creator's byline is always off (their username never goes on a public page), whatever was asked or kept.
    const showCreator = youngCreatorOf(ctx.caps) ? false : req.showCreator ?? existing?.showCreator ?? PUBLISH_DEFAULTS.showCreator;
    const creator = showCreator ? await d.store.publicUsername(ctx.userId) : undefined;
    const card = buildShareCard({ doc: prepared, snapshot, languages, publicUrl: d.publicUrl, og, ...(themeColor ? { themeColor } : {}), ...(creator ? { creator } : {}) });
    // PUB-5: a scheduled link previews with its teaser card until it is out.
    const teaser = releaseAt !== undefined ? await teaserFor(ctx, { card, snapshot, languages, ...(rating ? { rating } : {}), assetKey, releaseAt, tz: releaseTz, ...(previousCard?.ogTeaser ? { previous: previousCard.ogTeaser } : {}) }) : null;
    if (releaseAt !== undefined) {
      card.releaseAt = releaseAt;
      if (teaser && Object.keys(teaser.ogTeaser).length) card.ogTeaser = teaser.ogTeaser;
    }

    const startPage = req.startPage !== undefined ? req.startPage : live?.startPage ?? null;
    const row: PublicationRow = {
      id: publicationId,
      projectId: ctx.projectId,
      userId: ctx.userId,
      status: 'live',
      visibility: req.visibility,
      slug: live ? live.slug : d.newSlug(),
      assetKey,
      languages,
      defaultLang,
      startPage: typeof startPage === 'number' ? Math.min(startPage, Math.max(1, snapshot.pages.length)) : null,
      allowDownload: req.allowDownload ?? existing?.allowDownload ?? PUBLISH_DEFAULTS.allowDownload,
      allowEmbed: req.allowEmbed ?? existing?.allowEmbed ?? PUBLISH_DEFAULTS.allowEmbed,
      showCreator,
      snapshot,
      card,
      publishedRev: doc.rev,
      // The owner can read this row: no dollars in it (S5). The gate's platform cost is recorded
      // server-only (comic_safety_events / generation_cost_events).
      safety: {
        status: gate.status,
        ...(rating ? { rating } : {}),
        checkedHash: gate.checkedHash,
        excludedPageIds: [...exclude].filter((id) => doc.pages.some((p) => p.id === id)),
        contentHash: contentFingerprint(doc, languages),
        // PUB-5: the owner's zone for the teaser's words (server-only: the RPCs expose safety.rating alone).
        ...(releaseAt !== undefined ? { releaseTz } : {})
      },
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
          row.slug = d.newSlug(); // a 101-bit collision: mint again
        }
      }
    } catch (err) {
      // Nothing went live: remove what this attempt copied/wrote (a brand-new key only owns them).
      const mine = [...copied, ...written, ...(teaser?.written ?? [])];
      if (mine.length) await ctx.assets.remove(mine).catch(() => undefined);
      throw err;
    }
    // A hold that landed during the checks and copies above: suspend, take down, refuse (L11).
    await refuseIfHeldMeanwhile(ctx, row, live && live.assetKey !== assetKey ? [live.assetKey] : []);

    // Listing mirror (service role). The row is the truth; a failed mirror is logged, not fatal.
    await ctx.session.flush().catch(() => undefined);
    const publicCover = coverUrlPath(snapshot);
    try {
      await d.store.mirrorProject({ projectId: ctx.projectId, userId: ctx.userId, isPublic: row.visibility === 'public', shareSlug: row.slug, publicCover, publishedAt: now, listing: listingOf(snapshot), contentRating: rating ?? null, releaseAt: releaseAt ?? null });
    } catch (err) {
      logger.warn('comic_publication_mirror_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }

    // Objects the new snapshot no longer references (same key only).
    if (live && !fresh) {
      const keep = new Set([...snapshotPaths(snapshot), ...pubPathsOfCard(card)]);
      const stale = [...prevSnapshotPaths, ...prevOg].filter((p) => p.startsWith(`pub/${assetKey}/`) && !keep.has(p));
      if (stale.length) await ctx.assets.remove(stale).catch((err) => logger.warn('comic_publish_cleanup_failed', { projectId: ctx.projectId, message: (err as Error)?.message }));
    } else if (live && live.assetKey !== assetKey) {
      // A republished suspension: whatever is left under the old key goes (the takedown may have run already).
      await ctx.assets.removePrefix(`pub/${live.assetKey}/`).catch((err) => logger.warn('comic_publish_cleanup_failed', { projectId: ctx.projectId, message: (err as Error)?.message }));
    }

    const ops = mirrorOps(ctx.session.doc, row);
    if (ops.length) ctx.session.commit(ops, { origin: 'job', label: 'Publish' });
    logger.info('comic_published', { projectId: ctx.projectId, visibility: row.visibility, pages: snapshot.pages.length, languages: languages.length, update: !!live, scheduled: releaseAt !== undefined });
    void maybeSweepOrphans(ctx.assets);
    return { view: await buildView(ctx, ctx.session.doc, row, { stats: false }), blockers: decision.blockers, firstTime: !live };
  });
}

/**
 * What a PUBLIC gallery row shows: the published (gated) source-language title and logline, and the snapshot's card
 * facts (style name, page aspect, the published pages), so an update publish refreshes them too.
 */
function listingOf(snapshot: ComicDoc | null): PublishedListing | undefined {
  if (!snapshot) return undefined;
  return {
    name: cleanText(snapshot.brief?.title || snapshot.cover?.title || 'Untitled comic', 200) || 'Untitled comic',
    overview: cleanText(snapshot.brief?.logline || '', 600),
    facts: listingFactsOf(snapshot)
  };
}

/** The gallery thumbnail: the opaque 1080 copy of the cover (else page 1). */
function coverUrlPath(snapshot: ComicDoc): string | null {
  const asset = snapshot.cover?.render?.asset || snapshot.pages?.[0]?.render?.asset;
  if (!asset) return null;
  return ((asset.variants || []).find((v) => v.w === 1080) || asset).path;
}

/** Publish or update (contract §12.7). */
export async function publish(ctx: StudioContext, req: PublishRequest): Promise<PublicationOwnerView> {
  return (await publishWithOutcome(ctx, req)).view;
}

// ── Settings ─────────────────────────────────────────────────────────────────

/**
 * The live doc with each published page's (and the cover's) render pointed back at the asset its
 * snapshot copy was made from — the current asset, an earlier version in render.history, or an
 * archived one — found by the copy's deterministic path (copiesFor). A settings change is gated on
 * what readers see, not on art drawn since (that stays private until Update). A published version
 * no longer anywhere in the doc leaves the current render in place. Never committed.
 */
function publishedArtDoc(doc: ComicDoc, row: PublicationRow & { assetKey: string }): ComicDoc {
  const snapshot = row.snapshot;
  if (!snapshot) return doc;
  const sourceOf = (render: RenderState | undefined, slot: 'cover' | 'page', targetKey: string, copy: AssetRef | undefined): AssetRef | undefined => {
    if (!render || !copy?.path) return undefined;
    const candidates: AssetRef[] = [...versionsOf(render), ...(doc.archive || []).filter((a) => a.targetKey === targetKey)];
    return candidates.find((a) => typeof a.path === 'string' && copiesFor(row.assetKey, slot, a)[a.path] === copy.path);
  };
  const swap = (render: RenderState, published: AssetRef | undefined): RenderState => (published && published.path !== render.asset?.path ? { ...render, status: 'ready', asset: published } : render);
  const copies = new Map((snapshot.pages || []).map((p) => [p.id, p.render?.asset]));
  const pages = doc.pages.map((p) => {
    const render = swap(p.render, sourceOf(p.render, 'page', `page:${p.id}`, copies.get(p.id)));
    return render === p.render ? p : { ...p, render };
  });
  // A handmade book's published cover is its masked copy (the cover photo's public flat, or the one the book keeps for
  // a cover whose photo left it), found the same way.
  const coverCopy = snapshot.cover?.render?.asset;
  const masked = coverCopy?.path ? publicFlatsOf(doc.handmade).find((a) => copiesFor(row.assetKey, 'cover', a)[a.path] === coverCopy.path) : undefined;
  const coverRender = swap(doc.cover.render, masked ?? sourceOf(doc.cover?.render, 'cover', 'cover', coverCopy));
  const cover = coverRender === doc.cover.render ? doc.cover : { ...doc.cover, render: coverRender };
  return pages.some((p, i) => p !== doc.pages[i]) || cover !== doc.cover ? { ...doc, pages, cover } : doc;
}

export async function updatePublication(ctx: StudioContext, rawPatch: PublicationSettingsPatch): Promise<PublicationOwnerView> {
  if (isSetDoc(ctx.session.doc)) {
    // A series page has no snapshot pages to re-point: a settings change republishes it with the new settings.
    const patch = parseSettingsPatch(rawPatch, deps().now());
    const row = await deps().store.get(ctx.projectId, ctx.userId);
    if (!row || !isLiveish(row)) throw notFound();
    // PUB-5: a set's release moves only before it is out (a republish under the new time).
    if (patch.releaseAt !== undefined && !futureReleaseOf(row.card, deps().now())) throw new PublishError('CONFLICT', ALREADY_OUT, { status: 409, code: 'CONFLICT' });
    const req: PublishRequest = {
      visibility: patch.visibility ?? row.visibility,
      allowDownload: patch.allowDownload ?? row.allowDownload,
      allowEmbed: patch.allowEmbed ?? row.allowEmbed,
      showCreator: patch.showCreator ?? row.showCreator,
      ...(patch.releaseAt !== undefined ? { releaseAt: patch.releaseAt } : {}),
      ...(patch.releaseTz ? { releaseTz: patch.releaseTz } : {})
    };
    return (await (await seriesPublisher())(ctx, req)).view;
  }
  const view = await updateComicPublication(ctx, rawPatch);
  await refreshSeriesOf(ctx.projectId, ctx.userId, ctx.session.doc);
  return view;
}

async function updateComicPublication(ctx: StudioContext, rawPatch: PublicationSettingsPatch): Promise<PublicationOwnerView> {
  const patch = parseSettingsPatch(rawPatch, deps().now());
  // PUB-5: a release time needs the column, refused before the budget like a publish.
  if (patch.releaseAt !== undefined) refuseSchedulingOff(ctx);
  takePublishBudget(ctx.userId, deps().now());
  return withLock(ctx, async () => {
    const d = deps();
    const row = await d.store.get(ctx.projectId, ctx.userId);
    if (!row || row.status !== 'live' || !isLiveish(row)) throw notFound();
    const next: PublicationRow = { ...row, updatedAt: d.now() };
    const doc = ctx.session.doc;
    if (patch.visibility && patch.visibility !== row.visibility) {
      if (patch.visibility === 'public') {
        const flags = await d.store.projectFlags(ctx.projectId, ctx.userId);
        if (!flags.exists) throw notFound("That comic doesn't exist or you don't have access to it.");
        if (flags.forcedPrivate) {
          throw new PublishError('FORBIDDEN', 'This comic is paused by DreamStream moderation, so it can’t go public right now.', { status: 403, code: 'FORBIDDEN' });
        }
        // Going to the public gallery re-runs the gate (it may hold public-only rules) — over the art
        // readers see (the published versions), not renders drawn since, which stay private until Update.
        const gateDoc = publishedArtDoc(doc, row);
        const pageIds = (row.snapshot?.pages || []).map((p) => p.id).filter((id) => gateDoc.pages.some((p) => p.id === id));
        const gate = await d.gate(ctx, gateDoc, { pageIds, includeCover: !!row.snapshot?.cover?.render?.asset, languages: row.languages });
        if (pageIds.length) interpretGate(gateDoc, gate, pageIds, false, new Set());
        else if (BAD.has(gate.text?.status)) {
          // Same honest refusal as a publish: the words, not an outage, are the problem.
          throw new PublishError('SAFETY_BLOCKED', "Some of the comic's words don't fit the content rules, so it can't go public yet. Edit the flagged text and try again.", {
            status: 422,
            code: 'SAFETY_BLOCKED',
            details: { text: true, reasons: gate.text.reasons || [] }
          });
        } else if (gate.status !== 'cleared') throw new PublishError('NOT_AVAILABLE', 'Safety checks are unavailable right now. Try again in a few minutes.', { status: 503, code: 'NOT_AVAILABLE' });
      }
      next.visibility = patch.visibility;
    }
    if (patch.defaultLang !== undefined) {
      const match = row.languages.find((l) => sameLanguage(l, patch.defaultLang));
      if (!match) throw badRequest('The default language must be one of the published languages.');
      next.defaultLang = match;
    }
    if (patch.startPage !== undefined) {
      const pages = row.snapshot?.pages?.length || 0;
      if (patch.startPage !== null && patch.startPage > pages) throw badRequest(`The published comic has ${pages} ${pages === 1 ? 'page' : 'pages'}.`);
      next.startPage = patch.startPage;
    }
    if (patch.allowDownload !== undefined) next.allowDownload = patch.allowDownload;
    if (patch.allowEmbed !== undefined) next.allowEmbed = patch.allowEmbed;
    // A young creator's byline is always off: a request to show it is ignored, and any update turns a kept one off.
    const showCreator = youngCreatorOf(ctx.caps) ? (patch.showCreator !== undefined || row.showCreator ? false : undefined) : patch.showCreator;
    if (showCreator !== undefined && showCreator !== row.showCreator) {
      next.showCreator = showCreator;
      const card = { ...(row.card as ShareCard) };
      if (showCreator) {
        const name = await d.store.publicUsername(ctx.userId);
        if (name) card.creator = cleanText(name, 40);
      } else delete card.creator;
      next.card = card;
    }
    // PUB-5: Change moves a scheduled release (only before it is out): a new teaser card under the new time.
    let teaserWritten: string[] = [];
    if (patch.releaseAt !== undefined) {
      if (!futureReleaseOf(row.card, d.now()) || !row.snapshot) throw new PublishError('CONFLICT', ALREADY_OUT, { status: 409, code: 'CONFLICT' });
      const tz = releaseZoneOf(row.safety, patch.releaseTz);
      const card = { ...(next.card as ShareCard), releaseAt: patch.releaseAt };
      const rating = publicationRatingOf(row);
      const teaser = await teaserFor(ctx, { card, snapshot: row.snapshot, languages: row.languages, ...(rating ? { rating } : {}), assetKey: row.assetKey, releaseAt: patch.releaseAt, tz, ...(card.ogTeaser ? { previous: card.ogTeaser } : {}) });
      if (Object.keys(teaser.ogTeaser).length) card.ogTeaser = teaser.ogTeaser;
      else delete card.ogTeaser;
      teaserWritten = teaser.written;
      next.card = card;
      next.safety = { ...row.safety, releaseTz: tz };
      next.releaseAt = patch.releaseAt;
    }
    try {
      await d.store.upsert(next);
    } catch (err) {
      if (teaserWritten.length) await ctx.assets.remove(teaserWritten).catch(() => undefined);
      throw err;
    }
    // The row was read live before the (possibly slow) gate: a hold that landed meanwhile is honoured (L11).
    await refuseIfHeldMeanwhile(ctx, next);
    if (next.visibility !== row.visibility || patch.releaseAt !== undefined) {
      await ctx.session.flush().catch(() => undefined);
      await d.store.mirrorProject({
        projectId: ctx.projectId,
        userId: ctx.userId,
        isPublic: next.visibility === 'public',
        shareSlug: next.slug,
        publicCover: next.snapshot ? coverUrlPath(next.snapshot) : null,
        publishedAt: next.publishedAt ?? null,
        listing: listingOf(next.snapshot),
        // The snapshot did not change, so neither does its frozen rating (heals rows mirrored before ratings).
        ...(publicationRatingOf(next) ? { contentRating: publicationRatingOf(next) } : {}),
        releaseAt: futureReleaseOf(next.card, d.now()) ?? null
      });
    }
    // The teaser cards the moved release no longer names (same key).
    if (patch.releaseAt !== undefined) {
      const keep = new Set(pubPathsOfCard(next.card));
      const stale = teaserPathsOf(row.card).filter((p) => !keep.has(p) && p.startsWith(`pub/${row.assetKey}/`));
      if (stale.length) await ctx.assets.remove(stale).catch(() => undefined);
    }
    const ops = mirrorOps(ctx.session.doc, next);
    if (ops.length) ctx.session.commit(ops, { origin: 'job', label: 'Publication settings' });
    return buildView(ctx, ctx.session.doc, next, { stats: false });
  });
}

// ── Regenerate / unpublish ───────────────────────────────────────────────────

const rekey = <T>(value: T, from: string, to: string): T => JSON.parse(JSON.stringify(value).split(`pub/${from}/`).join(`pub/${to}/`)) as T;

/** New slug AND new asset prefix; the old link 404s as soon as the row commits; old objects are deleted. */
export async function regenerateLink(ctx: StudioContext): Promise<PublicationOwnerView> {
  const view = await regenerateLinkOf(ctx);
  // A new link: the series page lists the issue's new slug (or, for a series, every issue points at the new one).
  await refreshSeriesOf(ctx.projectId, ctx.userId, ctx.session.doc);
  return view;
}

async function regenerateLinkOf(ctx: StudioContext): Promise<PublicationOwnerView> {
  takePublishBudget(ctx.userId, deps().now());
  return withLock(ctx, async () => {
    const d = deps();
    const row = await d.store.get(ctx.projectId, ctx.userId);
    if (!row || row.status !== 'live' || !isLiveish(row) || !row.snapshot) throw notFound();
    const oldKey = row.assetKey;
    const newKey = d.newAssetKey();
    const objects = [...snapshotPaths(row.snapshot), ...pubPathsOfCard(row.card)].filter((p) => p.startsWith(`pub/${oldKey}/`));
    const copied: string[] = [];
    try {
      await mapLimit(objects, 4, async (p) => {
        const dst = `pub/${newKey}/${p.slice(`pub/${oldKey}/`.length)}`;
        await ctx.assets.copyObject(p, dst);
        copied.push(dst);
      });
    } catch (err) {
      if (copied.length) await ctx.assets.remove(copied).catch(() => undefined);
      logger.warn('comic_regenerate_copy_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
      throw new StudioError('NOT_AVAILABLE', "Couldn't make a new link right now. Your current link still works — please try again.", { status: 503, retryable: true });
    }
    const card = rekey(row.card as ShareCard, oldKey, newKey);
    if (row.snapshot) {
      const fresh = coverUrlOf(rekey(row.snapshot, oldKey, newKey), d.publicUrl);
      if (fresh) card.coverUrl = fresh;
    }
    const next: PublicationRow = { ...row, slug: d.newSlug(), assetKey: newKey, snapshot: rekey(row.snapshot, oldKey, newKey), card, updatedAt: d.now() };
    for (let attempt = 0; ; attempt += 1) {
      try {
        await d.store.upsert(next);
        break;
      } catch (err) {
        if (!(err instanceof SlugTakenError) || attempt >= 3) {
          await ctx.assets.remove(copied).catch(() => undefined);
          throw err;
        }
        next.slug = d.newSlug();
      }
    }
    // A hold that landed while the copies were made: suspend, take both keys down, refuse (L11).
    await refuseIfHeldMeanwhile(ctx, next, [oldKey]);
    await ctx.session.flush().catch(() => undefined);
    try {
      const keptRating = publicationRatingOf(next);
      await d.store.mirrorProject({ projectId: ctx.projectId, userId: ctx.userId, isPublic: next.visibility === 'public', shareSlug: next.slug, publicCover: next.snapshot ? coverUrlPath(next.snapshot) : null, publishedAt: next.publishedAt ?? null, listing: listingOf(next.snapshot), ...(keptRating ? { contentRating: keptRating } : {}), releaseAt: futureReleaseOf(next.card, d.now()) ?? null });
    } catch (err) {
      logger.warn('comic_publication_mirror_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
    await ctx.assets.removePrefix(`pub/${oldKey}/`).catch((err) => logger.warn('comic_regenerate_cleanup_failed', { projectId: ctx.projectId, message: (err as Error)?.message }));
    const ops = mirrorOps(ctx.session.doc, next);
    if (ops.length) ctx.session.commit(ops, { origin: 'job', label: 'New share link' });
    logger.info('comic_publication_regenerated', { projectId: ctx.projectId });
    void maybeSweepOrphans(ctx.assets);
    return buildView(ctx, ctx.session.doc, next, { stats: false });
  });
}

/** Idempotent. The slug dies, the snapshot and copies are deleted; stats are kept. Re-publishing mints a NEW slug. */
export async function unpublish(ctx: StudioContext): Promise<PublicationOwnerView> {
  const view = await unpublishOf(ctx);
  // The issue leaves its series page at once (or, for a series, every issue drops its link to the page).
  await refreshSeriesOf(ctx.projectId, ctx.userId, ctx.session.doc);
  return view;
}

async function unpublishOf(ctx: StudioContext): Promise<PublicationOwnerView> {
  return withLock(ctx, async () => {
    const d = deps();
    const row = await d.store.get(ctx.projectId, ctx.userId);
    let next = row;
    if (row && row.status !== 'unpublished') {
      const oldKey = row.assetKey;
      next = { ...row, status: 'unpublished', slug: null, assetKey: null, snapshot: null, card: {}, unpublishedAt: d.now(), updatedAt: d.now() };
      // PUB-5: a schedule goes with the link (a later publish never inherits a stale release time).
      if (readReleaseAt((row.card as ShareCard | undefined)?.releaseAt) !== undefined || ctx.caps?.releaseScheduling) next.releaseAt = null;
      await d.store.upsert(next);
      await ctx.session.flush().catch(() => undefined);
      try {
        await d.store.mirrorProject({ projectId: ctx.projectId, userId: ctx.userId, isPublic: false, shareSlug: null, publicCover: null, publishedAt: null, contentRating: null });
      } catch (err) {
        logger.warn('comic_publication_mirror_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
      }
      if (oldKey && ASSET_KEY_RE.test(oldKey)) {
        await ctx.assets.removePrefix(`pub/${oldKey}/`).catch((err) => logger.warn('comic_unpublish_cleanup_failed', { projectId: ctx.projectId, message: (err as Error)?.message }));
      }
      logger.info('comic_unpublished', { projectId: ctx.projectId });
      void maybeSweepOrphans(ctx.assets);
    }
    const ops = mirrorOps(ctx.session.doc, null);
    if (ops.length) ctx.session.commit(ops, { origin: 'job', label: 'Unpublish' });
    return buildView(ctx, ctx.session.doc, next, { stats: false });
  });
}

// ── Public side ──────────────────────────────────────────────────────────────

/** The reader payload of a live row: `urls` maps every snapshot path to its public object URL. */
export function payloadOf(row: PublicationRow, publicUrl = deps().publicUrl, now = deps().now()): PublicComicPayload | null {
  if (!isLiveish(row) || row.status !== 'live' || !row.snapshot) return null;
  // PUB-5: before a scheduled release nobody gets the pages by project id (the /c/<slug> teaser is the edge's).
  if (isUnreleased((row.card as ShareCard | undefined)?.releaseAt, now)) return null;
  const prefix = `pub/${row.assetKey}/`;
  const urls: Record<string, string> = {};
  for (const p of snapshotPaths(row.snapshot)) if (p.startsWith(prefix)) urls[p] = publicUrl(p);
  return {
    publication: {
      slug: row.slug,
      visibility: row.visibility,
      languages: [...row.languages],
      ...(row.defaultLang ? { defaultLang: row.defaultLang } : {}),
      startPage: row.startPage ?? null,
      allowDownload: row.allowDownload,
      allowEmbed: row.allowEmbed,
      publishedAt: row.publishedAt ?? 0,
      updatedAt: row.updatedAt ?? 0,
      card: row.card as ShareCard,
      ...(publicationRatingOf(row) ? { rating: publicationRatingOf(row) } : {})
    },
    doc: row.snapshot,
    urls
  };
}

/** Legacy /api/comic/public/:id: only a live + PUBLIC publication (never unlisted, never force-private). */
export async function loadPublicByProjectId(projectId: string): Promise<PublicComicPayload | null> {
  if (!projectId || !/^[A-Za-z0-9-]{1,64}$/.test(projectId)) return null;
  const row = await deps().store.getLivePublic(projectId);
  if (!row || row.visibility !== 'public') return null;
  return payloadOf(row);
}

// ── Maintenance ──────────────────────────────────────────────────────────────

/** How long a pub/ prefix is left alone before a sweep may remove it (same day-long grace as the orphan scan). */
export const SWEEP_GRACE_MS = 24 * 3_600_000;

/**
 * Takedown (L11): remove the pub/<key>/ copies of a publication that is no longer live. A moderation
 * hold suspends the row (DB trigger) so the slug stops resolving at once, but the opaque copies stayed
 * reachable by direct bucket URL; this deletes them. Called by the safety module after a hold or
 * suspension; best effort and logged — it never throws. A LIVE row's copies are never touched unless
 * the project is under a moderation hold (a publish that raced the hold): that row is suspended first,
 * so it can never point at deleted copies. Re-publishing after the hold is lifted copies everything
 * again under a fresh key (publishWithOutcome).
 */
export async function removePublicationObjects(projectId: string): Promise<void> {
  if (typeof projectId !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(projectId)) return;
  const d = deps();
  try {
    const row = d.store.getByProject ? await d.store.getByProject(projectId) : null;
    if (!row?.assetKey || !ASSET_KEY_RE.test(row.assetKey)) return;
    if (row.status === 'live') {
      const flags = await d.store.projectFlags(projectId, row.userId);
      if (!flags.forcedPrivate) {
        logger.warn('comic_publication_takedown_skipped_live', { projectId });
        return;
      }
      await d.store.upsert({ ...row, status: 'suspended', updatedAt: d.now() });
    }
    const removed = await (await d.assets()).removePrefix(`pub/${row.assetKey}/`);
    logger.info('comic_publication_objects_removed', { projectId, removed, status: row.status === 'live' ? 'suspended' : row.status });
    // A held issue leaves its series page at once (its copied cover first): readers never see it there again.
    await refreshSeriesOf(projectId, row.userId);
  } catch (err) {
    logger.warn('comic_publication_takedown_failed', { projectId, message: (err as Error)?.message });
  }
}

/**
 * Weekly sweep: delete pub/<key>/ prefixes that no live/suspended publication owns, and the copies
 * of publications suspended for longer than the grace period (a takedown that failed or never ran).
 * Returns objects removed.
 */
export async function sweepOrphanPublications(assets: { removePrefix(prefix: string): Promise<number> }, limit = 100): Promise<number> {
  const d = deps();
  // Studio Originals keep their artwork under pub/<asset_key>/ with no comic_publications row, so the
  // orphan scan sees them as unowned. Read their keys first; if that read fails, delete nothing.
  const editorial = d.store.editorialKeys ? await d.store.editorialKeys().catch(() => null) : [];
  if (editorial === null) {
    logger.warn('comic_publication_orphan_sweep_skipped', { reason: 'editorial_keys_unavailable' });
    return 0;
  }
  const protectedKeys = new Set(editorial);
  const orphans = await d.store.orphanKeys(limit);
  const suspended = d.store.suspendedKeys ? await d.store.suspendedKeys(limit, d.now() - SWEEP_GRACE_MS).catch(() => [] as string[]) : [];
  const keys = [...new Set([...orphans, ...suspended])];
  let removed = 0;
  let kept = 0;
  for (const key of keys) {
    if (!ASSET_KEY_RE.test(key)) continue;
    if (protectedKeys.has(key)) {
      kept += 1;
      continue;
    }
    removed += await assets.removePrefix(`pub/${key}/`).catch(() => 0);
  }
  if (keys.length) logger.info('comic_publication_orphans_swept', { keys: keys.length, suspended: suspended.length, removed, keptEditorial: kept });
  return removed;
}

/** How often the opportunistic sweep may run per process. */
export const ORPHAN_SWEEP_EVERY_MS = 24 * 3_600_000;
let lastSweepAt = 0;
let sweeping: Promise<number> | null = null;

/**
 * Schedules the orphan sweep WITHOUT a timer (CLAUDE.md: nothing may keep the container awake): it
 * piggybacks on an owner's publication write — publish, new link, unpublish — at most once per
 * ORPHAN_SWEEP_EVERY_MS per process and never two at once. Fire-and-forget: it never delays or
 * fails the owner's request. Returns the running sweep, or null when it was not due.
 */
export function maybeSweepOrphans(assets: { removePrefix(prefix: string): Promise<number> }, now = deps().now()): Promise<number> | null {
  if (sweeping || (lastSweepAt && now - lastSweepAt < ORPHAN_SWEEP_EVERY_MS)) return null;
  lastSweepAt = now;
  const run = sweepOrphanPublications(assets)
    .catch((err) => {
      logger.warn('comic_publication_orphan_sweep_failed', { message: (err as Error)?.message });
      return 0;
    })
    .finally(() => {
      sweeping = null;
    });
  sweeping = run;
  return run;
}

/** Test hook: forget when the last opportunistic sweep ran. */
export function __resetOrphanSweep(): void {
  lastSweepAt = 0;
  sweeping = null;
}

// ── Conversation helpers (the publish card) ──────────────────────────────────

/** Ops that patch one card inside its message (no-op when the card is gone). */
export function cardPatchOps(doc: ComicDoc, cardId: string | undefined, patch: Partial<Extract<Card, { type: 'publish' }>>): DocOp[] {
  if (!cardId) return [];
  const msg = (doc.conversation || []).find((m) => (m.cards || []).some((c) => c.id === cardId && c.type === 'publish'));
  if (!msg) return [];
  const cards = (msg.cards || []).map((c) => (c.id === cardId && c.type === 'publish' ? ({ ...c, ...patch } as Card) : c));
  return [{ op: 'message_patch', id: msg.id, patch: { cards } }];
}

export const assistantNotice = (text: string, tone: 'success' | 'info' | 'warn' | 'error' = 'info', extraCards: Card[] = []): Msg => ({
  id: newId('msg'),
  role: 'assistant',
  text,
  at: Date.now(),
  cards: [{ type: 'notice', id: newId('card'), tone, text }, ...extraCards]
});

export { ogUrlOf, isLiveish };

// ── PUB-2: what the series module (sets/refresh.ts) shares with the publish flow ──
export { deps as publicationDeps, buildView, mirrorOps, pubPathsOfCard, withLock, listingOf, coverUrlPath, HELD_MESSAGE, refuseIfHeldMeanwhile, mapLimit, teaserFor, refuseSchedulingOff, releaseZoneOf };

/**
 * After a comic's public state changed (publish, update, new link, unpublish, a takedown): its series page and its own
 * "Issue 2 of 4" pointer follow (sets/refresh.ts). Best effort: a failed refresh is logged and never undoes the publish;
 * the series page simply keeps its last good copy until the next change.
 */
async function refreshSeriesOf(projectId: string, userId: string, doc?: ComicDoc): Promise<void> {
  try {
    const { refreshSetsOf } = await import('../sets/refresh.js');
    await refreshSetsOf(projectId, userId, doc);
  } catch (err) {
    logger.warn('comic_series_refresh_failed', { projectId, message: (err as Error)?.message });
  }
}

/** A series project publishes its series page (sets/refresh.ts publishSeries), never pages. */
const seriesPublisher = async () => (await import('../sets/refresh.js')).publishSeries;
