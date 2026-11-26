// Client-patch sanitizers of a handmade book: the three free edits a family makes on the Book bench.
//
//   handmade_order   the story order: a full permutation of the book's photos (and suspected gaps), nothing added
//   handmade_role    one photo's role (the cover, a page, a drawing, a blank page, something else)
//   handmade_recipe  one photo's cleanup: corners (convex, ≥ 10 % of the photo, inside [-0.05, 1.05]), a quarter turn,
//                    the half of a spread, art/text, "Just crop it", "Use the photo as it is", Reset
//
// Each op is rebuilt from known keys only: a client can never write a photo's flat, public flat, reading, the cover
// reading, the paper or the artist's hand (those are server ops), and any unknown key rejects the batch with a 400
// that says what to fix. Photos are added by uploading them to the book or with "Use these photos" (free actions);
// a client may remove one with ref_remove (sanitize/refs.ts).

import type { DocOp } from '../../../../shared/comic/ops.js';
import { quadProblem, RECIPE_PATCH_KEYS, type RecipePatch } from '../../../../shared/comic/handmade/recipe.js';
import { HANDMADE_ROLES, ROTATIONS, type HandmadeRole, type Quad } from '../../../../shared/comic/handmade/types.js';
import type { ComicDoc } from '../../../../shared/comic/doc.js';
import type { OpSanitizer } from '../extensions.js';
import { StudioError } from '../types.js';

type Op<K extends DocOp['op']> = Extract<DocOp, { op: K }>;

const bad = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

const bookOf = (doc: ComicDoc) => {
  if (!doc.handmade) throw bad('This comic has no handmade book.');
  return doc.handmade;
};

const onlyKeys = (o: Record<string, unknown>, keys: readonly string[], what: string) => {
  const extra = Object.keys(o).filter((k) => !keys.includes(k));
  if (extra.length) throw bad(`Only ${what} can be changed here.`);
};

const photoIdArg = (doc: ComicDoc, v: unknown): string => {
  if (typeof v !== 'string' || !SAFE_ID.test(v)) throw bad('Which photo?');
  if (!bookOf(doc).photos.some((p) => p.id === v)) throw bad('That photo isn’t in the book any more.');
  return v;
};

const order: OpSanitizer<Op<'handmade_order'>> = {
  op: 'handmade_order',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'order'], 'the order of the pages');
    const book = bookOf(doc);
    if (!Array.isArray(op.order) || op.order.some((k) => typeof k !== 'string' || k.length > 70)) throw bad('Put the pages in an order.');
    const have = book.order.map((it) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`));
    const want = new Set(op.order);
    if (want.size !== op.order.length || op.order.length !== have.length || !have.every((k) => want.has(k))) {
      throw new StudioError('CONFLICT', 'The book changed meanwhile. Try the move again.', { status: 409, retryable: true });
    }
    return { op: 'handmade_order', order: [...op.order] };
  }
};

const role: OpSanitizer<Op<'handmade_role'>> = {
  op: 'handmade_role',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'photoId', 'role'], 'what a photo is');
    const photoId = photoIdArg(doc, op.photoId);
    if (!(HANDMADE_ROLES as readonly unknown[]).includes(op.role)) throw bad('Say whether the photo is the cover, a page or a drawing.');
    return { op: 'handmade_role', photoId, role: op.role as HandmadeRole };
  }
};

const recipe: OpSanitizer<Op<'handmade_recipe'>> = {
  op: 'handmade_recipe',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'photoId', 'patch'], 'how a photo is cleaned');
    const photoId = photoIdArg(doc, op.photoId);
    if (!isObject(op.patch) || !Object.keys(op.patch).length) throw bad('Nothing to change.');
    onlyKeys(op.patch, RECIPE_PATCH_KEYS, 'the corners, the turn and the cleanup of a photo');
    const p = op.patch as Record<string, unknown>;
    const patch: RecipePatch = {};
    if (p.quad !== undefined) {
      const problem = quadProblem(p.quad);
      if (problem) throw bad(problem);
      patch.quad = (p.quad as number[][]).map(([x, y]) => [x, y]) as Quad;
    }
    if (p.reset !== undefined) {
      if (p.reset !== true || patch.quad === undefined) throw bad('Reset needs the corners found on the photo.');
      patch.reset = true;
    }
    if (p.rotate !== undefined) {
      if (!(ROTATIONS as readonly unknown[]).includes(p.rotate)) throw bad('Turn the page by a quarter turn.');
      patch.rotate = p.rotate as RecipePatch['rotate'];
    }
    if (p.half !== undefined) {
      if (p.half !== null && p.half !== 'left' && p.half !== 'right') throw bad('Pick the left or the right page.');
      patch.half = p.half as RecipePatch['half'];
    }
    if (p.mode !== undefined) {
      if (p.mode !== 'art' && p.mode !== 'text') throw bad('Clean it as a drawing or as a page of writing.');
      patch.mode = p.mode;
    }
    for (const k of ['geometryOnly', 'asIs'] as const) {
      if (p[k] === undefined) continue;
      if (typeof p[k] !== 'boolean') throw bad('That cleanup choice is not readable.');
      patch[k] = p[k] as boolean;
    }
    if (patch.geometryOnly && patch.asIs) throw bad('Choose either “Just crop it” or “Use the photo as it is”.');
    return { op: 'handmade_recipe', photoId, patch };
  }
};

export const HANDMADE_SANITIZERS: OpSanitizer[] = [order, role, recipe] as unknown as OpSanitizer[];
