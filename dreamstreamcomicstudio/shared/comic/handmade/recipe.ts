// Cleanup recipes: the default, a stable hash (the flat's identity) and the one validator the server, the sanitizer
// and the ops share. Pure.

import { hashString, stableStringify } from '../hash.js';
import { isConvexQuad, quadArea } from './geometry.js';
import { ROTATIONS, type CleanupMode, type CleanupRecipe, type Pt, type Quad, type Rotation } from './types.js';

export const FULL_FRAME: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1]
];
/** The light field's radius (a fraction of the page's long edge) and the most a pixel is brightened. */
export const DEFAULT_LIGHT = { radius: 0.125, gainCap: 1.8 } as const;
/** A quad must cover this much of the photo. */
export const MIN_QUAD_AREA = 0.1;
/** Corners may sit a little outside the photo (a corner cut off by the frame). */
export const QUAD_LO = -0.05;
export const QUAD_HI = 1.05;

export const defaultRecipe = (mode: CleanupMode = 'text', quad: Quad = FULL_FRAME): CleanupRecipe => ({
  v: 1,
  quad: quad.map(([x, y]) => [x, y]) as Quad,
  quadSource: 'auto',
  rotate: 0,
  mode,
  light: { ...DEFAULT_LIGHT },
  showThrough: true,
  straighten: true
});

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** The recipe with numbers rounded and absent options dropped (what is hashed and stored). */
export const canonicalRecipe = (r: CleanupRecipe): CleanupRecipe => ({
  v: 1,
  quad: r.quad.map(([x, y]) => [round6(x), round6(y)]) as Quad,
  quadSource: r.quadSource,
  rotate: r.rotate,
  ...(r.half ? { half: r.half } : {}),
  mode: r.mode,
  light: { radius: round6(r.light.radius), gainCap: round6(r.light.gainCap) },
  showThrough: r.showThrough,
  straighten: r.straighten,
  ...(r.geometryOnly ? { geometryOnly: true } : {}),
  ...(r.asIs ? { asIs: true } : {})
});

/** The flat's identity: the same recipe always hashes the same (key order and float noise never matter). */
export const recipeHashOf = (r: CleanupRecipe): string => hashString(stableStringify(canonicalRecipe(r)));

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Why a quad cannot be used, in words; null when it is fine. */
export const quadProblem = (q: unknown): string | null => {
  if (!Array.isArray(q) || q.length !== 4) return 'Place all four corners of the page.';
  for (const p of q) {
    if (!Array.isArray(p) || p.length !== 2 || !finite(p[0]) || !finite(p[1])) return 'Place all four corners of the page.';
    if (p[0] < QUAD_LO || p[0] > QUAD_HI || p[1] < QUAD_LO || p[1] > QUAD_HI) return 'Keep the corners on the photo.';
  }
  const quad = q as Pt[];
  if (!isConvexQuad(quad)) return 'The corners cross over. Drag them back to the corners of the page.';
  if (quadArea(quad) < MIN_QUAD_AREA) return 'The page is too small in that box. Drag the corners out to the page’s corners.';
  return null;
};

const KEYS = new Set(['v', 'quad', 'quadSource', 'rotate', 'half', 'mode', 'light', 'showThrough', 'straighten', 'geometryOnly', 'asIs']);

/** A recipe from untrusted JSON: the canonical recipe, or the reason it was refused. */
export const parseRecipe = (raw: unknown): { recipe: CleanupRecipe } | { error: string } => {
  if (!isObject(raw)) return { error: 'That cleanup is not readable.' };
  for (const k of Object.keys(raw)) if (!KEYS.has(k)) return { error: 'That cleanup has a setting the studio does not know.' };
  if (raw.v !== 1) return { error: 'That cleanup is from a newer version of the studio.' };
  const qp = quadProblem(raw.quad);
  if (qp) return { error: qp };
  if (raw.quadSource !== 'auto' && raw.quadSource !== 'manual') return { error: 'That cleanup is not readable.' };
  if (!ROTATIONS.includes(raw.rotate as Rotation)) return { error: 'Turn the page by a quarter turn.' };
  if (raw.half !== undefined && raw.half !== 'left' && raw.half !== 'right') return { error: 'That cleanup is not readable.' };
  if (raw.mode !== 'art' && raw.mode !== 'text') return { error: 'That cleanup is not readable.' };
  const light = raw.light;
  if (!isObject(light) || !finite(light.radius) || !finite(light.gainCap) || Object.keys(light).some((k) => k !== 'radius' && k !== 'gainCap')) {
    return { error: 'That cleanup is not readable.' };
  }
  if (light.radius < 0.02 || light.radius > 0.5 || light.gainCap < 1 || light.gainCap > 3) return { error: 'That cleanup’s light setting is out of range.' };
  if (typeof raw.showThrough !== 'boolean' || typeof raw.straighten !== 'boolean') return { error: 'That cleanup is not readable.' };
  if (raw.geometryOnly !== undefined && typeof raw.geometryOnly !== 'boolean') return { error: 'That cleanup is not readable.' };
  if (raw.asIs !== undefined && typeof raw.asIs !== 'boolean') return { error: 'That cleanup is not readable.' };
  return { recipe: canonicalRecipe(raw as unknown as CleanupRecipe) };
};

/**
 * A patch the family may make (corners, turn, half, mode, "Just crop it", "Use the photo as it is"). `half: null`
 * makes the photo one whole page again (what an Undo of picking a half sends).
 */
export type RecipePatch = Partial<Pick<CleanupRecipe, 'quad' | 'rotate' | 'mode' | 'geometryOnly' | 'asIs'>> & { half?: 'left' | 'right' | null; reset?: true };
export const RECIPE_PATCH_KEYS: readonly string[] = ['quad', 'rotate', 'half', 'mode', 'geometryOnly', 'asIs', 'reset'];

/**
 * The recipe after a family patch. A moved corner makes the quad manual and straightens the page again (it ends "Use
 * the photo as it is": corners only mean something on a page that is straightened); `reset` (with the freshly detected
 * `quad`) puts the detected corners back and clears "Just crop it" and "Use the photo as it is". An explicit
 * `geometryOnly` / `asIs` in the same patch wins (an Undo restores both exactly). Invalid patches return null.
 */
export const patchRecipe = (r: CleanupRecipe, patch: RecipePatch): CleanupRecipe | null => {
  if (!isObject(patch)) return null;
  const next: CleanupRecipe = { ...r, light: { ...r.light }, quad: r.quad.map(([x, y]) => [x, y]) as Quad };
  if (patch.reset) {
    if (patch.quad === undefined || quadProblem(patch.quad)) return null;
    next.quad = patch.quad.map(([x, y]) => [x, y]) as Quad;
    next.quadSource = 'auto';
    next.geometryOnly = undefined;
    next.asIs = undefined;
  } else if (patch.quad !== undefined) {
    if (quadProblem(patch.quad)) return null;
    next.quad = patch.quad.map(([x, y]) => [x, y]) as Quad;
    next.quadSource = 'manual';
    next.asIs = undefined;
  }
  if (patch.rotate !== undefined) {
    if (!ROTATIONS.includes(patch.rotate)) return null;
    next.rotate = patch.rotate;
  }
  if (patch.half === null) delete next.half;
  else if (patch.half !== undefined) {
    if (patch.half !== 'left' && patch.half !== 'right') return null;
    next.half = patch.half;
  }
  if (patch.mode !== undefined) {
    if (patch.mode !== 'art' && patch.mode !== 'text') return null;
    next.mode = patch.mode;
  }
  if (patch.geometryOnly !== undefined) {
    if (typeof patch.geometryOnly !== 'boolean') return null;
    next.geometryOnly = patch.geometryOnly || undefined;
    if (patch.geometryOnly) next.asIs = undefined;
  }
  if (patch.asIs !== undefined) {
    if (typeof patch.asIs !== 'boolean') return null;
    next.asIs = patch.asIs || undefined;
    if (patch.asIs) next.geometryOnly = undefined;
  }
  return canonicalRecipe(next);
};
