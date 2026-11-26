// Doc ops of a handmade book, applied by ops.ts applyOp (the same pure functions on the server and the client).
// R5: no clock, no randomness; R6: a malformed op or a missing photo returns the doc unchanged.
//
// Client ops (free content edits, sanitized by server/src/comic/sanitize/handmade.ts): handmade_order (story order),
// handmade_role (cover/page/...), handmade_recipe (corners, turn, "Just crop it", "Use the photo as it is").
// Server ops: handmade_status (starts the book), handmade_photo (what the upload's cleanup found), handmade_flat (the
// stored flat, accepted only for the recipe it was made from). Photos themselves come and go through the ref ops on
// the `handmade` owner (ref_add on upload, ref_transfer from the composer, ref_remove).

import type { AssetRef, ComicDoc, RefAsset } from '../doc.js';
import { emptyBook, newPhotoFor, photoIdOf } from './book.js';
import { canonicalRecipe, parseRecipe, patchRecipe, recipeHashOf, type RecipePatch } from './recipe.js';
import {
  CLEANUP_FLAGS,
  HANDMADE_ROLES,
  HANDMADE_STATUSES,
  type CleanupFlag,
  type CleanupRecipe,
  type HandmadeBook,
  type HandmadeOrderItem,
  type HandmadePhoto,
  type HandmadeRole,
  type HandmadeStatus,
  type PaperSpec
} from './types.js';

/** What the server learned about a photo (its cleanup recipe and findings, its capture rank, a role). */
export interface HandmadePhotoPatch {
  recipe?: CleanupRecipe;
  cleanup?: { confidence: number; flags: CleanupFlag[] };
  captureRank?: number | null;
  role?: HandmadeRole;
}

export type HandmadeOp =
  | { op: 'handmade_status'; status: HandmadeStatus }
  | { op: 'handmade_photo'; photoId: string; patch: HandmadePhotoPatch }
  | { op: 'handmade_flat'; photoId: string; recipeHash: string; flat: AssetRef | null; cleanup?: { confidence: number; flags: CleanupFlag[] }; paper?: PaperSpec; palette?: string[] }
  | { op: 'handmade_order'; order: string[] }
  | { op: 'handmade_role'; photoId: string; role: HandmadeRole }
  | { op: 'handmade_recipe'; photoId: string; patch: RecipePatch };

export const HANDMADE_CLIENT_OPS = ['handmade_order', 'handmade_role', 'handmade_recipe'] as const;
export const HANDMADE_SERVER_OPS = ['handmade_status', 'handmade_photo', 'handmade_flat'] as const;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const withBook = (doc: ComicDoc, book: HandmadeBook): ComicDoc => ({ ...doc, handmade: book });
const mapPhoto = (book: HandmadeBook, id: string, fn: (p: HandmadePhoto) => HandmadePhoto): HandmadeBook | null => {
  const i = book.photos.findIndex((p) => p.id === id);
  if (i < 0) return null;
  const next = fn(book.photos[i]);
  if (next === book.photos[i]) return book;
  const photos = book.photos.slice();
  photos[i] = next;
  return { ...book, photos };
};

/**
 * A new recipe on a photo. The flat stays with the hash it was made from: stale until the server's new one lands
 * (book.ts currentFlat), current again when an Undo puts the recipe back.
 */
const withRecipe = (p: HandmadePhoto, recipe: CleanupRecipe): HandmadePhoto => {
  const hash = recipeHashOf(recipe);
  return hash === p.recipeHash ? { ...p, recipe } : { ...p, recipe, recipeHash: hash };
};

/**
 * Makes `id` the cover (the previous cover becomes a page), or, for another role, takes the cover off it. The cover is
 * the child's drawing, so it is always cleaned as art (never binarized; its crayons and paper kept): a photo picked as
 * the cover in text mode changes mode, and its flat is made again for the new recipe.
 */
const withRole = (book: HandmadeBook, id: string, role: HandmadeRole): HandmadeBook | null => {
  if (!book.photos.some((p) => p.id === id)) return null;
  const photos = book.photos.map((p) => {
    if (p.id === id) {
      const roled = p.role === role ? p : { ...p, role };
      return role === 'cover' && roled.recipe.mode !== 'art' ? withRecipe(roled, canonicalRecipe({ ...roled.recipe, mode: 'art' })) : roled;
    }
    if (role === 'cover' && p.role === 'cover') return { ...p, role: 'page' as const };
    return p;
  });
  const out: HandmadeBook = { ...book, photos };
  if (role === 'cover') out.coverPhotoId = id;
  else if (book.coverPhotoId === id) delete out.coverPhotoId;
  return out;
};

/**
 * The `handmade` owner's ref list written back onto the photos: kept refs keep their photo, a new path becomes a new
 * photo (placed in the story order right after the photo before it), a missing path takes its photo out of the
 * order and off the cover.
 */
export const setHandmadeRefs = (doc: ComicDoc, refs: RefAsset[]): ComicDoc => {
  const book = doc.handmade;
  if (!book) return doc;
  const byPath = new Map(book.photos.map((p) => [p.ref.path, p]));
  const ids = new Set<string>();
  const photos: HandmadePhoto[] = refs.map((r) => {
    const had = byPath.get(r.path);
    if (had) {
      ids.add(had.id);
      return had.ref === r ? had : { ...had, ref: r };
    }
    let id = photoIdOf(r.path);
    for (let k = 2; ids.has(id) || book.photos.some((p) => p.id === id && p.ref.path !== r.path); k += 1) id = `${photoIdOf(r.path).slice(0, 60)}_${k}`;
    ids.add(id);
    return newPhotoFor(r, id);
  });
  let order: HandmadeOrderItem[] = book.order.filter((it) => !('photoId' in it) || ids.has(it.photoId));
  photos.forEach((p, i) => {
    if (byPath.has(p.ref.path)) return;
    const prev = i > 0 ? photos[i - 1].id : null;
    const at = prev ? order.findIndex((it) => 'photoId' in it && it.photoId === prev) : -1;
    order = [...order.slice(0, at + 1), { photoId: p.id }, ...order.slice(at + 1)];
  });
  const out: HandmadeBook = { ...book, photos, order };
  if (book.coverPhotoId && !ids.has(book.coverPhotoId)) delete out.coverPhotoId;
  return withBook(doc, out);
};

export const applyHandmadeOp = (doc: ComicDoc, op: HandmadeOp): ComicDoc => {
  switch (op.op) {
    case 'handmade_status': {
      if (!(HANDMADE_STATUSES as readonly unknown[]).includes(op.status)) return doc;
      const book = doc.handmade ?? emptyBook();
      return book.status === op.status && doc.handmade ? doc : withBook(doc, { ...book, status: op.status });
    }
    case 'handmade_photo': {
      const book = doc.handmade;
      if (!book || typeof op.photoId !== 'string' || !op.patch || typeof op.patch !== 'object' || Array.isArray(op.patch)) return doc;
      let next: HandmadeBook | null = mapPhoto(book, op.photoId, (p) => {
        let out = p;
        if (op.patch.recipe !== undefined) {
          const parsed = parseRecipe(op.patch.recipe);
          if ('recipe' in parsed) out = withRecipe(out, parsed.recipe);
        }
        if (isObject(op.patch.cleanup) && finite(op.patch.cleanup.confidence) && Array.isArray(op.patch.cleanup.flags)) {
          const flags = [...new Set(op.patch.cleanup.flags.filter((f) => (CLEANUP_FLAGS as readonly unknown[]).includes(f)))];
          out = { ...out, cleanup: { confidence: Math.min(1, Math.max(0, op.patch.cleanup.confidence)), flags } };
        }
        if (op.patch.captureRank === null) {
          if (out.captureRank !== undefined) {
            out = { ...out };
            delete out.captureRank;
          }
        } else if (finite(op.patch.captureRank) && op.patch.captureRank >= 0) out = { ...out, captureRank: Math.floor(op.patch.captureRank) };
        return out;
      });
      if (!next) return doc;
      const role = op.patch.role;
      if (role !== undefined && HANDMADE_ROLES.includes(role)) next = withRole(next, op.photoId, role);
      return next && next !== book ? withBook(doc, next) : doc;
    }
    case 'handmade_flat': {
      const book = doc.handmade;
      if (!book || typeof op.photoId !== 'string') return doc;
      const photo = book.photos.find((p) => p.id === op.photoId);
      // A flat from a recipe the family has since changed is not this photo's flat (R6: unchanged).
      if (!photo || photo.recipeHash !== op.recipeHash) return doc;
      let next = mapPhoto(book, op.photoId, (p) => {
        const out: HandmadePhoto = { ...p };
        if (op.flat && typeof op.flat.path === 'string' && op.flat.path) {
          out.flat = op.flat;
          out.flatHash = op.recipeHash;
        } else {
          delete out.flat;
          delete out.flatHash;
        }
        if (isObject(op.cleanup) && finite(op.cleanup.confidence) && Array.isArray(op.cleanup.flags)) {
          out.cleanup = { confidence: Math.min(1, Math.max(0, op.cleanup.confidence)), flags: [...new Set(op.cleanup.flags.filter((f) => (CLEANUP_FLAGS as readonly unknown[]).includes(f)))] };
        }
        return out;
      })!;
      if (op.paper) next = { ...next, paper: op.paper };
      if (Array.isArray(op.palette)) next = { ...next, hand: { ...(next.hand ?? { palette: [] }), palette: op.palette.filter((c) => typeof c === 'string').slice(0, 12) } };
      return withBook(doc, next);
    }
    case 'handmade_order': {
      const book = doc.handmade;
      if (!book || !Array.isArray(op.order)) return doc;
      const keyOf = (it: HandmadeOrderItem) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`);
      const items = new Map(book.order.map((it) => [keyOf(it), it]));
      if (op.order.length !== items.size || new Set(op.order).size !== op.order.length || !op.order.every((k) => items.has(k))) return doc;
      const order = op.order.map((k) => items.get(k)!);
      return order.every((it, i) => it === book.order[i]) ? doc : withBook(doc, { ...book, order });
    }
    case 'handmade_role': {
      const book = doc.handmade;
      if (!book || typeof op.photoId !== 'string' || !(HANDMADE_ROLES as readonly unknown[]).includes(op.role)) return doc;
      const next = withRole(book, op.photoId, op.role);
      return next && next !== book ? withBook(doc, next) : doc;
    }
    case 'handmade_recipe': {
      const book = doc.handmade;
      if (!book || typeof op.photoId !== 'string' || !isObject(op.patch)) return doc;
      const photo = book.photos.find((p) => p.id === op.photoId);
      if (!photo) return doc;
      const recipe = patchRecipe(photo.recipe, op.patch);
      if (!recipe) return doc;
      const next = mapPhoto(book, op.photoId, (p) => withRecipe(p, canonicalRecipe(recipe)));
      return next && next !== book ? withBook(doc, next) : doc;
    }
    default:
      return doc;
  }
};

/** The exact inverse of a client handmade op (null: not undoable). */
export const invertHandmadeOp = (doc: ComicDoc, op: HandmadeOp): HandmadeOp[] | null => {
  const book = doc.handmade;
  if (!book) return [];
  switch (op.op) {
    case 'handmade_order':
      return [{ op: 'handmade_order', order: book.order.map((it) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`)) }];
    case 'handmade_role': {
      const photo = book.photos.find((p) => p.id === op.photoId);
      if (!photo) return [];
      const out: HandmadeOp[] = [];
      if (op.role === 'cover' && book.coverPhotoId && book.coverPhotoId !== op.photoId) out.push({ op: 'handmade_role', photoId: book.coverPhotoId, role: 'cover' });
      out.push({ op: 'handmade_role', photoId: op.photoId, role: photo.role });
      // Becoming the cover cleaned the photo as art: Undo gives it its own mode back (and so its earlier flat).
      if (op.role === 'cover' && photo.recipe.mode !== 'art') out.push({ op: 'handmade_recipe', photoId: op.photoId, patch: { mode: photo.recipe.mode } });
      return out;
    }
    case 'handmade_recipe': {
      const photo = book.photos.find((p) => p.id === op.photoId);
      if (!photo) return [];
      const r = photo.recipe;
      const patch: RecipePatch = {
        quad: r.quad,
        rotate: r.rotate,
        mode: r.mode,
        geometryOnly: !!r.geometryOnly,
        asIs: !!r.asIs,
        half: r.half ?? null,
        ...(r.quadSource === 'auto' ? { reset: true as const } : {})
      };
      return [{ op: 'handmade_recipe', photoId: op.photoId, patch }];
    }
    default:
      return null;
  }
};
