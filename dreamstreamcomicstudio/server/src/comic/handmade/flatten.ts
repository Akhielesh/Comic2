// The authoritative flat of a handmade book's photo (the phone's flat is only a preview): the stored original,
// decoded by sharp, cleaned by the SAME shared code with the recipe the family's phone sent (validated again here),
// and stored as a derived WebP in the private ref lane with its 480/1080 variants. $0: this module takes no image
// client and calls no model (a test runs it with an image client that throws).
//
// Memory and the event loop: one flatten per container at a time (a FIFO chain, like generationCapacity), the decode
// and encode inside withSharpSlot, a 2048 px work size, and the pixel loops yield every 64 rows. The pixel buffers
// are ArrayBuffers outside the Node heap and are dropped when the flatten returns.

import sharp from 'sharp';
import type { AssetRef } from '../../../../shared/comic/doc.js';
import { cleanupPage, type CleanupResult } from '../../../../shared/comic/handmade/cleanup.js';
import { detectPage } from '../../../../shared/comic/handmade/detect.js';
import type { Rgba } from '../../../../shared/comic/handmade/image.js';
import { paletteOf } from '../../../../shared/comic/handmade/palette.js';
import { defaultRecipe, parseRecipe, recipeHashOf } from '../../../../shared/comic/handmade/recipe.js';
import type { CleanupFlag, CleanupRecipe, HandmadePhoto, PaperSpec } from '../../../../shared/comic/handmade/types.js';
import { SHARP_INPUT, withSharpSlot } from '../imageMeasure.js';
import { StudioError, type AssetStore } from '../types.js';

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
  const recipe = validRecipe(args.photo.recipe);
  const recipeHash = recipeHashOf(recipe);
  const key = `${args.projectId}\u0000${args.photo.id}\u0000${recipeHash}`;
  const hit = inFlight.get(key);
  if (hit) return hit;
  const run = serial(async () => {
    const original = bytesOf(await args.assets.loadDataUrl(args.photo.ref.path));
    const res = await cleanStored(original, recipe);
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
      derivedFrom: args.photo.ref.path,
      ...(saved.variants?.length ? { variants: saved.variants } : {}),
      // The same picture straightened and evened out: the original's content verdict travels with it.
      ...(args.photo.ref.safety ? { safety: args.photo.ref.safety } : {})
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
  return { recipe, confidence: found.confidence, flags: found.flags, preview: small.image };
}

/** Test hook. */
export const __resetFlattenQueueForTests = (): void => {
  chain = Promise.resolve();
  inFlight.clear();
  running = 0;
};
