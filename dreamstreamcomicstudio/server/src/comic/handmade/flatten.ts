// The authoritative flat of a handmade book's photo (the phone's flat is only a preview): the stored original,
// decoded by sharp, cleaned by the SAME shared code with the recipe the family's phone sent (validated again here),
// and stored as a derived WebP in the private ref lane with its 480/1080 variants. $0: this module takes no image
// client and calls no model (a test runs it with an image client that throws).
//
// Memory and the event loop: one flatten per container at a time (a FIFO chain, like generationCapacity), the decode
// and encode inside withSharpSlot, a 2048 px work size, and the pixel loops yield every 64 rows. The pixel buffers
// are ArrayBuffers outside the Node heap and are dropped when the flatten returns.
//
// The cover's public flat (NB-5, product spec §4.12): the cover as it is with the by-line box filled with the
// notebook's own paper (shared/comic/handmade/mask.ts), stored next to the flat in the private ref lane. Every shared
// copy takes it (publicCover.ts publicCoverOf). It is made through the same one-at-a-time chain, once per key (the
// cover image, the box, the paper), and made again when the box moves (handmade_share) or the cover changes. The fill
// yields every 64 rows like every other pixel loop here. A copy replaced while a publish is copying the comic (the box
// moved meanwhile) leaves storage only after that publish (holdingPublicCovers), never from under it.

import sharp from 'sharp';
import { collectAssetPaths, type AssetRef } from '../../../../shared/comic/doc.js';
import { photoById } from '../../../../shared/comic/handmade/book.js';
import { maskByline } from '../../../../shared/comic/handmade/mask.js';
import { maskPlanOf, planIsMade, publicCoverState, type PublicCoverState } from '../../../../shared/comic/handmade/publicCover.js';
import { cleanupPage, type CleanupResult } from '../../../../shared/comic/handmade/cleanup.js';
import { detectPage, pageFlags } from '../../../../shared/comic/handmade/detect.js';
import type { Rgba } from '../../../../shared/comic/handmade/image.js';
import { paletteOf } from '../../../../shared/comic/handmade/palette.js';
import { defaultRecipe, parseRecipe, recipeHashOf } from '../../../../shared/comic/handmade/recipe.js';
import type { Box1000, CleanupFlag, CleanupRecipe, HandmadePhoto, PaperSpec } from '../../../../shared/comic/handmade/types.js';
import { logger } from '../../lib/logger.js';
import { SHARP_INPUT, withSharpSlot } from '../imageMeasure.js';
import { StudioError, type AssetStore, type StudioContext } from '../types.js';

/** The flat's long edge (and the decode's). */
export const FLAT_EDGE = 2048;
/** The detection's decode (the phone's worker works at the same size). */
export const DETECT_EDGE = 1024;
const FLAT_QUALITY = 92;

const yieldTick = () => new Promise<void>((resolve) => setImmediate(resolve));

const bytesOf = (dataUrl: string): Buffer => {
  const m = /^data:[^;,]+;base64,(.*)$/s.exec(dataUrl || '');
  if (!m) throw new StudioError('NOT_FOUND', 'That photo is missing from storage.', { status: 404 });
  return Buffer.from(m[1], 'base64');
};

/** Decodes an image to upright RGBA within `edge` (sharp, inside a slot). */
export const decodeRgba = (buffer: Buffer, edge: number): Promise<Rgba> =>
  withSharpSlot(async () => {
    const { data, info } = await sharp(buffer, SHARP_INPUT)
      .rotate()
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), w: info.width, h: info.height };
  });

/** A flat as a metadata-free WebP. */
export const encodeFlat = (img: Rgba): Promise<Buffer> =>
  withSharpSlot(() =>
    sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.w, height: img.h, channels: 4 } })
      .removeAlpha()
      .webp({ quality: FLAT_QUALITY, effort: 4 })
      .toBuffer()
  );

// ── One at a time per container ──────────────────────────────────────────────

let chain: Promise<unknown> = Promise.resolve();
const inFlight = new Map<string, Promise<FlattenResult>>();
let running = 0;

/** Queue state (tests, diagnostics). */
export const flattenQueueStats = (): { running: number; keys: number } => ({ running, keys: inFlight.size });

/** A photo of this comic is being straightened right now. */
export const flatteningIn = (projectId: string): boolean => [...inFlight.keys()].some((k) => k.startsWith(`${projectId}\u0000`));

const serial = <T>(work: () => Promise<T>): Promise<T> => {
  const run = chain.then(async () => {
    running += 1;
    try {
      return await work();
    } finally {
      running -= 1;
    }
  });
  chain = run.catch(() => undefined);
  return run;
};

export interface FlattenResult {
  flat: AssetRef;
  recipeHash: string;
  flags: CleanupFlag[];
  edgeAgreement: number | null;
  geometryOnly: boolean;
  /** The page's notebook paper and crayon palette (kept for the cover). */
  paper?: PaperSpec;
  palette?: string[];
}

export interface FlattenArgs {
  assets: AssetStore;
  userId: string;
  projectId: string;
  photo: HandmadePhoto;
  now?: () => number;
}

/** The recipe a stored photo is cleaned with: refused in words when it is not a page (convex, ≥ 10 %, on the photo). */
export const validRecipe = (raw: unknown): CleanupRecipe => {
  const parsed = parseRecipe(raw);
  if ('error' in parsed) throw new StudioError('BAD_REQUEST', parsed.error, { status: 400 });
  return parsed.recipe;
};

/** Runs the shared cleanup on stored bytes (also the parity seam the tests use). */
export const cleanStored = async (original: Buffer, recipe: CleanupRecipe): Promise<CleanupResult> => {
  const src = await decodeRgba(original, FLAT_EDGE);
  return cleanupPage(src, recipe, { long: FLAT_EDGE, tick: yieldTick });
};

/**
 * Flattens one photo with its recipe, once: a second call for the same photo and recipe while the first runs gets the
 * same result. The caller commits it (handmade_flat), which lands only if the recipe is still the photo's.
 */
export function flattenPhoto(args: FlattenArgs): Promise<FlattenResult> {
  const original = args.photo.ref;
  if (!original) throw new StudioError('CONFLICT', 'The photos of the book were removed, so this page can’t be straightened again.', { status: 409 });
  const recipe = validRecipe(args.photo.recipe);
  const recipeHash = recipeHashOf(recipe);
  const key = `${args.projectId}\u0000${args.photo.id}\u0000${recipeHash}`;
  const hit = inFlight.get(key);
  if (hit) return hit;
  const run = serial(async () => {
    const res = await cleanStored(bytesOf(await args.assets.loadDataUrl(original.path)), recipe);
    const buffer = await encodeFlat(res.image);
    const saved = await args.assets.saveRef({
      userId: args.userId,
      projectId: args.projectId,
      encoded: { buffer, mime: 'image/webp', w: res.image.w, h: res.image.h, bytes: buffer.byteLength }
    });
    const flat: AssetRef = {
      path: saved.path,
      w: res.image.w,
      h: res.image.h,
      source: 'derived',
      at: args.now?.() ?? Date.now(),
      derivedFrom: original.path,
      ...(saved.variants?.length ? { variants: saved.variants } : {}),
      // The same picture straightened and evened out: the original's content verdict travels with it.
      ...(original.safety ? { safety: original.safety } : {})
    };
    // The paper and the crayons are measured on every flat (cheap): the caller keeps the cover's, or the first page's
    // until there is a cover.
    const out: FlattenResult = { flat, recipeHash, flags: res.flags, edgeAgreement: res.edgeAgreement, geometryOnly: res.geometryOnly, palette: paletteOf(res.image) };
    if (res.paper) out.paper = res.paper;
    return out;
  });
  inFlight.set(key, run);
  const done = () => {
    if (inFlight.get(key) === run) inFlight.delete(key);
  };
  run.then(done, done);
  return run;
}

/** Finds the page in a stored photo the phone could not analyse (composer photos, old phones): a recipe and findings. */
export async function detectStored(
  assets: AssetStore,
  path: string,
  mode: CleanupRecipe['mode'] = 'text'
): Promise<{ recipe: CleanupRecipe; confidence: number; flags: CleanupFlag[]; preview: Rgba }> {
  const original = bytesOf(await assets.loadDataUrl(path));
  const src = await decodeRgba(original, DETECT_EDGE);
  const found = await detectPage(src, yieldTick);
  const page = found.pages[0];
  const recipe: CleanupRecipe = { ...defaultRecipe(mode, page.quad), ...(page.half ? { half: page.half } : {}) };
  const small = await cleanupPage(src, recipe, { long: 384, tick: yieldTick });
  return { recipe, confidence: found.confidence, flags: pageFlags(found, page), preview: small.image };
}

// ── The cover with the artist's name hidden ─────────────────────────────────

export interface PublicFlatArgs {
  assets: AssetStore;
  userId: string;
  projectId: string;
  /** The cover image as it is (the cover photo's flat, adopted as the comic's cover). */
  cover: AssetRef;
  box: Box1000;
  paper?: PaperSpec;
  /** maskKeyOf(cover, box, paper): one copy per key while it is being made. */
  key: string;
  now?: () => number;
}

const maskInFlight = new Map<string, Promise<AssetRef>>();

/**
 * Makes the masked copy of the cover: the cover's bytes, the by-line box filled with paper, a metadata-free WebP in the
 * private ref lane with its 480/1080 variants, carrying the cover's content verdict (the same picture with less on it;
 * the publish gate rates it again when it was never checked). $0, no model: software only.
 */
export function makePublicFlat(args: PublicFlatArgs): Promise<AssetRef> {
  const id = `${args.projectId}\u0000${args.key}`;
  const hit = maskInFlight.get(id);
  if (hit) return hit;
  const run = serial(async () => {
    const img = await decodeRgba(bytesOf(await args.assets.loadDataUrl(args.cover.path)), FLAT_EDGE);
    await yieldTick();
    const out = await maskByline(img, args.box, args.paper, { tick: yieldTick });
    const buffer = await encodeFlat(out);
    const saved = await args.assets.saveRef({
      userId: args.userId,
      projectId: args.projectId,
      encoded: { buffer, mime: 'image/webp', w: out.w, h: out.h, bytes: buffer.byteLength }
    });
    const asset: AssetRef = {
      path: saved.path,
      w: out.w,
      h: out.h,
      source: 'derived',
      at: args.now?.() ?? Date.now(),
      derivedFrom: args.cover.path,
      ...(saved.variants?.length ? { variants: saved.variants } : {}),
      ...(args.cover.safety ? { safety: args.cover.safety } : {})
    };
    return asset;
  });
  maskInFlight.set(id, run);
  const done = () => {
    if (maskInFlight.get(id) === run) maskInFlight.delete(id);
  };
  run.then(done, done);
  return run;
}

const pathsOf = (a: AssetRef | undefined): string[] => (a ? [a.path, ...(a.variants || []).map((v) => v.path)] : []);

/** Projects publishing right now: the masked copies replaced meanwhile, deleted once the publish is over. */
const publishing = new Map<string, { depth: number; later: Set<string> }>();

/** Deletes the files the doc no longer uses; while the comic is publishing, once the publish is over. */
const removeUnused = (ctx: StudioContext, paths: string[]): void => {
  if (!paths.length) return;
  const held = publishing.get(ctx.projectId);
  if (held) {
    for (const p of paths) held.later.add(p);
    return;
  }
  const used = new Set(collectAssetPaths(ctx.session.doc));
  const unused = [...new Set(paths)].filter((p) => !used.has(p));
  if (unused.length) void ctx.assets.remove(unused).catch(() => undefined);
};

/**
 * Runs a publish (publication.ts withLock) while holding the masked covers it may be copying: a copy replaced meanwhile
 * (the family moved the box while the publish ran) stays in storage until the publish is over, then leaves it unless
 * the doc uses it again.
 */
export async function holdingPublicCovers<T>(ctx: StudioContext, fn: () => Promise<T>): Promise<T> {
  const id = ctx.projectId;
  const held = publishing.get(id) ?? { depth: 0, later: new Set<string>() };
  held.depth += 1;
  publishing.set(id, held);
  try {
    return await fn();
  } finally {
    held.depth -= 1;
    if (!held.depth) {
      publishing.delete(id);
      removeUnused(ctx, [...held.later]);
    }
  }
}

/** How many copies one ask makes at most when the box keeps moving while they are made. */
const MASK_ROUNDS = 3;

/**
 * Makes the masked cover the doc needs now, when it is not made yet (idempotent: nothing to do is free). Returns how
 * shared copies show the cover afterwards. A copy that is nobody's when it lands (the box moved meanwhile, the family
 * showed the name) leaves storage, and the copy for the box as it is now is made right after (MASK_ROUNDS at most);
 * the copy it replaces leaves too, unless something else in the doc still uses it. Throws only when a copy could not
 * be made (storage), so a publish can refuse instead of going out unmasked.
 */
export async function ensurePublicCover(ctx: StudioContext): Promise<PublicCoverState> {
  for (let round = 0; round < MASK_ROUNDS; round += 1) {
    const plan = maskPlanOf(ctx.session.doc);
    if (!plan || planIsMade(plan)) break;
    const started = Date.now();
    const made = await makePublicFlat({ assets: ctx.assets, userId: ctx.userId, projectId: ctx.projectId, cover: plan.cover, box: plan.box, paper: ctx.session.doc.handmade?.paper, key: plan.key });
    // The copy is the cover photo's, or the book's for a child's cover whose photo left the book.
    const holder = () => (plan.photo ? photoById(ctx.session.doc.handmade, plan.photo.id) : ctx.session.doc.handmade?.share);
    const before = holder()?.publicFlat;
    // A copy for the same key (asked twice in a row) is already in place: keep it.
    if (before?.path === made.path) continue;
    // A cover photo's copy also replaces one kept for a cover whose photo had left.
    const orphaned = plan.photo ? ctx.session.doc.handmade?.share.publicFlat : undefined;
    ctx.session.commit([{ op: 'handmade_public_flat', ...(plan.photo ? { photoId: plan.photo.id } : {}), key: plan.key, publicFlat: made }], { origin: 'job', label: 'Hide the artist’s name on shared copies' });
    const kept = holder()?.publicFlat?.path === made.path;
    removeUnused(ctx, kept ? [...pathsOf(before), ...pathsOf(orphaned)] : pathsOf(made));
    if (kept) void ctx.publishUrls(pathsOf(made)).catch(() => undefined);
    logger.info('comic_handmade_masked', { projectId: ctx.projectId, ms: Date.now() - started, kept, round });
  }
  return publicCoverState(ctx.session.doc);
}

/** The masked cover as background work of another step (the cover landed or was read): a failure is only logged. */
export async function maskInBackground(ctx: StudioContext, why: string): Promise<void> {
  try {
    await ensurePublicCover(ctx);
  } catch (err) {
    logger.warn('comic_handmade_mask_failed', { projectId: ctx.projectId, why, code: (err as StudioError)?.code });
  }
}

/** Test hook. */
export const __resetFlattenQueueForTests = (): void => {
  chain = Promise.resolve();
  inFlight.clear();
  maskInFlight.clear();
  publishing.clear();
  running = 0;
};
