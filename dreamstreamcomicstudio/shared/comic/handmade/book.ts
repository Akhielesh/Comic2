// The handmade book in the doc: normalization (older and newer docs load), the photo a stored original becomes, and
// the questions the studio asks of it (which photo is the cover, is the comic's cover the child's own). Pure.

import { normalizeBuild, normalizePicks, normalizeRefill } from './cast.js';
import type { AssetRef, ComicDoc, RefAsset } from '../doc.js';
import { DOC_LIMITS } from '../limits.js';
import { defaultRecipe, parseRecipe, recipeHashOf } from './recipe.js';
import { coverReadIsCurrent, nameTokenHash, nameTokensOf, normalizeBookText, storyPhotos, normalizeBox, normalizeCheck, normalizeCoverRead, normalizeJoins, normalizeLease, normalizeNames, normalizePageRead, normalizeSolvedOrder } from './reading.js';
import {
  CLEANUP_FLAGS,
  HANDMADE_ROLES,
  HANDMADE_STATUSES,
  PILOT_VERDICTS,
  type CleanupFlag,
  type HandmadeBook,
  type HandmadePilot,
  type PilotVerdict,
  type HandmadeOrderItem,
  type HandmadePhoto,
  type HandmadeRole,
  type HandmadeStatus,
  type PaperSpec
} from './types.js';

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
// A local check (not image.ts): doc.ts loads this module, and the pixel library must never ride along with it.
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** The photo id of a stored original: its file name without the extension (a UUID), safe as an id. */
export const photoIdOf = (path: string): string => {
  const base = (path.split('/').pop() || path).replace(/\.[A-Za-z0-9]{1,5}$/, '');
  const safe = base.replace(/[^A-Za-z0-9_-]/g, '_').slice(-64);
  return safe || 'photo';
};

export const emptyBook = (): HandmadeBook => ({ v: 1, status: 'collecting', photos: [], order: [], share: { hideByline: true } });

/** A new photo for a stored original: a page until the cleanup or the family says otherwise. */
export const newPhotoFor = (ref: RefAsset, id = photoIdOf(ref.path)): HandmadePhoto => {
  const recipe = defaultRecipe('text');
  return { id, ref, role: 'page', recipe, recipeHash: recipeHashOf(recipe), cleanup: { confidence: 0, flags: [] } };
};

const asAsset = (v: unknown): AssetRef | undefined => (isObject(v) && typeof v.path === 'string' && v.path ? (v as unknown as AssetRef) : undefined);

/** `removed`: the book's photos were removed, so a photo without its original is still the book's (its words stay). */
const normalizePhoto = (raw: unknown, removed: boolean): HandmadePhoto | null => {
  if (!isObject(raw) || typeof raw.id !== 'string' || !SAFE_ID.test(raw.id)) return null;
  const ref = asAsset(raw.ref) as RefAsset | undefined;
  if (!ref && !removed) return null;
  const parsed = parseRecipe(raw.recipe);
  const recipe = 'recipe' in parsed ? parsed.recipe : defaultRecipe('text');
  const hash = recipeHashOf(recipe);
  const cleanupRaw = isObject(raw.cleanup) ? raw.cleanup : {};
  const flags = Array.isArray(cleanupRaw.flags) ? (cleanupRaw.flags.filter((f) => (CLEANUP_FLAGS as readonly unknown[]).includes(f)) as CleanupFlag[]) : [];
  const confidence = finite(cleanupRaw.confidence) ? Math.min(1, Math.max(0, cleanupRaw.confidence)) : 0;
  const out: HandmadePhoto = {
    ...(raw as unknown as HandmadePhoto),
    id: raw.id,
    ...(ref ? { ref } : {}),
    role: (HANDMADE_ROLES as readonly unknown[]).includes(raw.role) ? (raw.role as HandmadeRole) : 'page',
    recipe,
    recipeHash: hash,
    cleanup: { confidence, flags: [...new Set(flags)] }
  };
  if (!finite(raw.captureRank) || raw.captureRank < 0) delete out.captureRank;
  else out.captureRank = Math.floor(raw.captureRank);
  // A flat keeps the hash of the recipe it was made from (a flat stored without one was made from the stored recipe).
  const flat = asAsset(raw.flat);
  const flatHash = typeof raw.flatHash === 'string' && raw.flatHash ? raw.flatHash : flat && raw.recipeHash === hash ? hash : undefined;
  if (flat && flatHash) {
    out.flat = flat;
    out.flatHash = flatHash;
  } else {
    delete out.flat;
    delete out.flatHash;
  }
  if (!ref) delete out.ref;
  const publicFlat = asAsset(raw.publicFlat);
  if (publicFlat && typeof raw.publicFlatKey === 'string' && /^[0-9a-f]{16,32}$/.test(raw.publicFlatKey)) {
    out.publicFlat = publicFlat;
    out.publicFlatKey = raw.publicFlatKey;
  } else {
    delete out.publicFlat;
    delete out.publicFlatKey;
  }
  const read = raw.read !== undefined ? normalizePageRead(raw.read) : undefined;
  if (read) out.read = read;
  else delete out.read;
  return out;
};

const normalizePaper = (raw: unknown): PaperSpec | undefined => {
  if (!isObject(raw) || !isHex(raw.base) || !finite(raw.aspect) || raw.aspect <= 0) return undefined;
  const out: PaperSpec = { base: raw.base, aspect: raw.aspect };
  const r = raw.rule;
  if (isObject(r) && isHex(r.color) && finite(r.pitch) && r.pitch > 0 && r.pitch < 0.5 && finite(r.first) && finite(r.width) && r.width > 0) {
    out.rule = { color: r.color, pitch: r.pitch, first: r.first, width: r.width };
  }
  const m = raw.margin;
  if (isObject(m) && isHex(m.color) && finite(m.x) && m.x >= 0 && m.x <= 1) out.margin = { color: m.color, x: m.x };
  return out;
};

/** How shared copies show the cover: the name hidden unless the family said otherwise, and their own box when they drew one. */
export const normalizeShare = (raw: unknown): HandmadeBook['share'] => {
  const share: HandmadeBook['share'] = { hideByline: isObject(raw) && typeof raw.hideByline === 'boolean' ? raw.hideByline : true };
  const box = isObject(raw) ? normalizeBox(raw.box) : null;
  // A box keeps the cover image it was drawn on, and the cover photo when there was one (none: its photo had left the book).
  const boxFor = isObject(raw) && typeof raw.boxFor === 'string' && SAFE_ID.test(raw.boxFor) ? raw.boxFor : undefined;
  if (box && isObject(raw) && (raw.boxFor === undefined || boxFor) && typeof raw.boxOn === 'string' && raw.boxOn && raw.boxOn.length <= 512) {
    share.box = box;
    if (boxFor) share.boxFor = boxFor;
    share.boxOn = raw.boxOn;
  }
  if (isObject(raw) && typeof raw.noNameFor === 'string' && SAFE_ID.test(raw.noNameFor)) share.noNameFor = raw.noNameFor;
  const publicFlat = isObject(raw) ? asAsset(raw.publicFlat) : undefined;
  if (publicFlat && isObject(raw) && typeof raw.publicFlatKey === 'string' && /^[0-9a-f]{16,32}$/.test(raw.publicFlatKey)) {
    share.publicFlat = publicFlat;
    share.publicFlatKey = raw.publicFlatKey;
  }
  return share;
};

/** The book from stored JSON: undefined when it is not a book; newer keys this build does not know are kept. */
export const normalizeHandmade = (input: unknown): HandmadeBook | undefined => {
  if (!isObject(input) || input.v !== 1) return undefined;
  const seen = new Set<string>();
  const photos: HandmadePhoto[] = [];
  const removedAt = finite(input.photosRemovedAt) && input.photosRemovedAt > 0 ? input.photosRemovedAt : undefined;
  for (const raw of Array.isArray(input.photos) ? input.photos : []) {
    const p = normalizePhoto(raw, removedAt !== undefined);
    if (!p || seen.has(p.id) || photos.length >= DOC_LIMITS.handmadePhotos) continue;
    seen.add(p.id);
    photos.push(p);
  }
  const order: HandmadeOrderItem[] = [];
  const placed = new Set<string>();
  for (const it of Array.isArray(input.order) ? input.order : []) {
    if (!isObject(it)) continue;
    if (typeof it.photoId === 'string' && seen.has(it.photoId) && !placed.has(it.photoId)) {
      placed.add(it.photoId);
      order.push({ photoId: it.photoId });
    } else if (typeof it.gapId === 'string' && SAFE_ID.test(it.gapId) && !placed.has(`gap:${it.gapId}`) && ['suspected', 'dismissed', 'continue'].includes(it.state as string)) {
      placed.add(`gap:${it.gapId}`);
      order.push({ gapId: it.gapId, state: it.state as 'suspected' | 'dismissed' | 'continue' });
    }
  }
  for (const p of photos) if (!placed.has(p.id)) order.push({ photoId: p.id });
  const out: HandmadeBook = {
    ...(input as unknown as HandmadeBook),
    v: 1,
    status: (HANDMADE_STATUSES as readonly unknown[]).includes(input.status) ? (input.status as HandmadeStatus) : 'collecting',
    photos,
    order,
    share: normalizeShare(input.share)
  };
  if (removedAt !== undefined) out.photosRemovedAt = removedAt;
  else delete out.photosRemovedAt;
  const pending = removedAt !== undefined && Array.isArray(input.removePending) ? input.removePending.filter((x): x is string => typeof x === 'string' && !!x && x.length <= 512).slice(0, 600) : [];
  if (pending.length) out.removePending = pending;
  else delete out.removePending;
  if (typeof input.coverPhotoId === 'string' && seen.has(input.coverPhotoId)) out.coverPhotoId = input.coverPhotoId;
  else delete out.coverPhotoId;
  const paper = normalizePaper(input.paper);
  if (paper) out.paper = paper;
  else delete out.paper;
  if (isObject(input.hand) && Array.isArray(input.hand.palette)) {
    out.hand = { ...(input.hand as unknown as HandmadeBook['hand']), palette: input.hand.palette.filter(isHex).slice(0, 12) };
  } else delete out.hand;
  // --- The Read step (each absent on a book that was never read) ---
  const optional = <K extends 'read' | 'cover' | 'text' | 'names' | 'joins' | 'solvedOrder' | 'check'>(key: K, value: HandmadeBook[K] | undefined) => {
    if (value === undefined) delete out[key];
    else out[key] = value;
  };
  optional('read', normalizeLease(input.read));
  const cover = normalizeCoverRead(input.cover);
  optional('cover', cover && seen.has(cover.photoId) ? cover : undefined);
  optional('text', normalizeBookText(input.text));
  optional('names', normalizeNames(input.names));
  optional('joins', normalizeJoins(input.joins, seen));
  optional('solvedOrder', normalizeSolvedOrder(input.solvedOrder, seen));
  optional('check', normalizeCheck(input.check));
  // --- Cast & look (each absent until the family boxes a figure on a page, or the build runs) ---
  if (out.picks !== undefined || input.picks !== undefined) {
    const picks = normalizePicks(input.picks, seen);
    if (picks) out.picks = picks;
    else delete out.picks;
  }
  if (input.build !== undefined) {
    const build = normalizeBuild(input.build);
    if (build) out.build = build;
    else delete out.build;
  }
  if (input.refill !== undefined) {
    const refill = normalizeRefill(input.refill);
    if (refill) out.refill = refill;
    else delete out.refill;
  }
  // --- Draw (absent until page 1 is offered) ---
  if (input.pilot !== undefined) {
    const pilot = normalizePilot(input.pilot);
    if (pilot) out.pilot = pilot;
    else delete out.pilot;
  }
  return out;
};

/** Page 1 first, made valid (a page id, and the family's verdict when they gave one). */
export const normalizePilot = (raw: unknown): HandmadePilot | undefined => {
  if (!isObject(raw) || typeof raw.pageId !== 'string' || !SAFE_ID.test(raw.pageId)) return undefined;
  return { pageId: raw.pageId, ...((PILOT_VERDICTS as readonly unknown[]).includes(raw.verdict) ? { verdict: raw.verdict as PilotVerdict } : {}) };
};

export const handmadeOf = (doc: Pick<ComicDoc, 'handmade'>): HandmadeBook | undefined => doc.handmade;

export const photoById = (book: HandmadeBook | undefined, id: string | undefined): HandmadePhoto | undefined =>
  id ? book?.photos.find((p) => p.id === id) : undefined;

/** Photos in story order. */
export const orderedPhotos = (book: HandmadeBook): HandmadePhoto[] => {
  const byId = new Map(book.photos.map((p) => [p.id, p]));
  const out: HandmadePhoto[] = [];
  for (const it of book.order) if ('photoId' in it && byId.has(it.photoId)) out.push(byId.get(it.photoId)!);
  return out;
};

/** The family removed the photos of the book: the originals and the page flats are gone (the words and the cover stay). */
export const photosRemoved = (book: Pick<HandmadeBook, 'photosRemovedAt'> | undefined): boolean => !!book?.photosRemovedAt;

/**
 * Why "Remove the photos of the book" has to wait, in the family's words, or null: the photos are the only copy of the
 * cover until it is straight, and of the words until every page is read and the family confirmed them. The same rule
 * on the phone (the button) and the server (handmade_forget_photos refuses).
 */
export const removePhotosHold = (book: HandmadeBook): string | null => {
  const cover = photoById(book, book.coverPhotoId);
  if (cover?.ref && !currentFlat(cover)) return 'The cover isn’t straight yet. Straighten it or use it as it is, then remove the photos.';
  const pages = storyPhotos(book).filter((p) => p.ref);
  if (!book.text?.confirmedAt || pages.some((p) => !p.read || p.read.status !== 'ready')) return 'Read and confirm the words first; the photos are their only copy.';
  return null;
};

/** Every image the book holds (originals, flats, the cover's public flat) for asset traversal. */
export const handmadeAssets = (book: HandmadeBook | undefined): AssetRef[] => {
  const out: AssetRef[] = [];
  for (const p of book?.photos ?? []) {
    if (p.ref) out.push(p.ref);
    if (p.flat) out.push(p.flat);
    if (p.publicFlat) out.push(p.publicFlat);
  }
  // The masked copy of a cover whose photo left the book.
  if (book?.share?.publicFlat) out.push(book.share.publicFlat);
  return out;
};

/** Every masked copy of the cover the book keeps (the cover photos', and one kept for a cover whose photo left). */
export const publicFlatsOf = (book: HandmadeBook | undefined): AssetRef[] => [
  ...(book?.photos ?? []).flatMap((p) => (p.publicFlat ? [p.publicFlat] : [])),
  ...(book?.share?.publicFlat ? [book.share.publicFlat] : [])
];

/** The photo's flat for its recipe as it is now (a flat from an earlier recipe waits for the new one). */
export const currentFlat = (p: HandmadePhoto | undefined): AssetRef | undefined => (p?.flat && p.flatHash === p.recipeHash ? p.flat : undefined);

/**
 * The image a photo shows as its page, and what the cover adopts: always its flat. A photo used "as it is" has one too
 * (turned and sized, never toned or warped), so the private original never becomes a page or the comic's cover.
 */
export const shownAssetOf = (p: HandmadePhoto | undefined): AssetRef | undefined => currentFlat(p);

/** A stored image in a comic's private ref lane (u/<user>/p/<comic>/ref/<id>.webp), where every flat is kept. */
const REF_LANE = /^u\/[^/]+\/p\/[^/]+\/ref\/[^/]+$/;

/**
 * The comic's cover is the child's own cover, so it is never redrawn: a flat (or original) of a photo in the book, or
 * an adopted flat of one that is no longer there (the cover photo removed for privacy, or an earlier flat picked again
 * in Versions). Keyed on the cover itself, not only on the photos that are in the book right now.
 */
export const isHandmadeCover = (doc: Pick<ComicDoc, 'handmade' | 'cover'>): boolean => {
  const render = doc.cover?.render;
  const asset = render?.asset;
  const path = asset?.path;
  if (!render || !asset || !path || !doc.handmade) return false;
  if (doc.handmade.photos.some((p) => p.flat?.path === path || p.ref?.path === path || p.publicFlat?.path === path)) return true;
  if (doc.handmade.share?.publicFlat?.path === path) return true;
  return render.origin === 'adopted' && asset.source === 'derived' && typeof asset.derivedFrom === 'string' && REF_LANE.test(path) && REF_LANE.test(asset.derivedFrom);
};

/**
 * No model may draw this comic's cover: it is the child's (above), or a photo of the book is marked as the cover and its
 * flat is on its way (the comic has no protected cover yet, but it will in a moment).
 */
export const handmadeCoverLocked = (doc: Pick<ComicDoc, 'handmade' | 'cover'>): boolean => isHandmadeCover(doc) || !!doc.handmade?.coverPhotoId;

/** The words a refused cover redraw says (a director tool, a chip or a stale button). */
export const HANDMADE_COVER_REFUSAL = "This cover is the artist's own drawing, so it's never redrawn. You can re-clean it for free.";
/** The reader's description of an adopted handmade cover (no name). */
export const HANDMADE_COVER_ALT = 'The original hand-drawn cover';

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const KIND_WORDS: Record<string, string> = { animal: 'an animal', creature: 'a creature', robot: 'a robot', toy: 'a toy', vehicle: 'a vehicle', object: 'a thing' };
const listWords = (parts: string[]) => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/**
 * The reader's description of the child's cover, name-free: "The original hand-drawn cover: two people, a car and a
 * flag." from the cover's reading (counts of what is drawn and the things' short names; any word that is a name in the
 * story, or the by-line's by its salted hash, is left out). The plain HANDMADE_COVER_ALT until the cover is read.
 */
export const handmadeCoverAlt = (book: HandmadeBook | undefined, salt?: string): string => {
  const c = book?.cover;
  if (!book || !c || !coverReadIsCurrent(book)) return HANDMADE_COVER_ALT;
  const names = new Set((book.names ?? []).flatMap((n) => nameTokensOf(n.name)));
  const byline = new Set(c.byline?.tokenHashes ?? []);
  const isName = (w: string) => {
    const tokens = nameTokensOf(w);
    return !tokens.length || tokens.some((t) => names.has(t) || (!!salt && byline.has(nameTokenHash(salt, t))));
  };
  const parts: string[] = [];
  const people = c.figures.filter((f) => f.kind === 'person').length;
  if (people) parts.push(people === 1 ? 'a person' : `${COUNT_WORDS[people] ?? people} people`);
  for (const f of c.figures) if (f.kind !== 'person' && parts.length < 6) parts.push(KIND_WORDS[f.kind] ?? 'a figure');
  for (const o of c.objects) {
    if (parts.length >= 6) break;
    const words = o.name.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length || words.length > 3 || words.some(isName)) continue;
    const phrase = words.join(' ');
    parts.push(`${/^[aeiou]/.test(phrase) ? 'an' : 'a'} ${phrase}`);
  }
  return parts.length ? `${HANDMADE_COVER_ALT}: ${listWords(parts)}.` : HANDMADE_COVER_ALT;
};
