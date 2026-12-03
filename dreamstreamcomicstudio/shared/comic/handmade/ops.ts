// Doc ops of a handmade book, applied by ops.ts applyOp (the same pure functions on the server and the client).
// R5: no clock, no randomness; R6: a malformed op or a missing photo returns the doc unchanged.
//
// Client ops (free content edits, sanitized by server/src/comic/sanitize/handmade.ts): handmade_order (story order),
// handmade_role (cover/page/...), handmade_recipe (corners, turn, "Just crop it", "Use the photo as it is"),
// handmade_line (fix or check one read line: its words, a page turn, a title, who says a quote), handmade_choices
// (spelling, speech tags, who the "I" is) and handmade_gap (answer a suspected missing page).
// Server ops: handmade_status (starts the book; the read's lease, the confirmed words, the text check), handmade_photo
// (what the upload's cleanup found), handmade_flat (the stored flat, accepted only for the recipe it was made from),
// handmade_page_read / handmade_cover_read (a reading, accepted only for the photo and recipe it read) and
// handmade_story (the order found from the writing, with its gaps, reasons and names). Photos themselves come and go
// through the ref ops on the `handmade` owner (ref_add on upload, ref_transfer from the composer, ref_remove).
// Sharing (NB-5): handmade_share (client: hide the artist's name on shared copies, the family's box over it),
// handmade_public_flat (server: the cover with that box filled with paper, kept only for the flat, box and paper it was
// made from) and handmade_forget (server: "Remove the photos of the book": every original and every page flat leave the
// book, the cover's flat and its masked copy stay, and nothing about a removed photo can change again).

import type { AssetRef, ComicDoc, RefAsset } from '../doc.js';
import { currentFlat, emptyBook, isHandmadeCover, newPhotoFor, photoIdOf } from './book.js';
import { bylineBoxOf, maskKeyOf, orphanCover } from './publicCover.js';
import { canonicalRecipe, parseRecipe, patchRecipe, recipeHashOf, type RecipePatch } from './recipe.js';
import {
  defaultBookText,
  normalizeCheck,
  normalizeCoverRead,
  normalizeJoins,
  normalizeLease,
  normalizeNames,
  normalizePageRead,
  normalizeSolvedOrder,
  readKeyOf,
  READ_LIMITS
} from './reading.js';
import { normalizeBuild, normalizePick, PICKS_MAX } from './cast.js';
import { refillConfirmed, remapBoundLines } from './verbatim.js';
import { normalizeBox } from './reading.js';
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
  type BookBuild,
  type BookCheck,
  type BookName,
  type Box1000,
  type HandFingerprint,
  type HandmadePick,
  type HandmadePilot,
  type PilotVerdict,
  type BookText,
  type CoverRead,
  type JoinWhy,
  type LineKind,
  type LineQuote,
  type PageRead,
  type PaperSpec,
  type ReadLease,
  type ReadLine,
  type UnclearWord,
  LINE_KINDS,
  PILOT_VERDICTS,
  UNCLEAR_WHYS
} from './types.js';

/** What the server learned about a photo (its cleanup recipe and findings, its capture rank, a role). */
export interface HandmadePhotoPatch {
  recipe?: CleanupRecipe;
  cleanup?: { confidence: number; flags: CleanupFlag[] };
  captureRank?: number | null;
  role?: HandmadeRole;
}

/**
 * A family's change to one read line. `text` is their own words (the line becomes edited; unclear words and quote
 * anchors inside the changed part go, the rest move with it); `resolve` says the word at that index is right as read;
 * `speaker` names who says the quote that starts at (or covers) `at`. `unclear`, `edited`, `cut` and `quotes` restore a
 * line exactly (what an Undo sends) and win over what `text` implies.
 */
export interface LinePatch {
  text?: string;
  checked?: boolean;
  kind?: LineKind;
  breakAfter?: boolean;
  /** "It's part of the story": the line is never taken for the title. */
  story?: boolean;
  resolve?: number;
  speaker?: { at: number; speakerId: string | null; unsure?: boolean };
  unclear?: UnclearWord[];
  edited?: boolean;
  cut?: 'start' | 'end' | null;
  quotes?: LineQuote[];
}
export const LINE_PATCH_KEYS: readonly string[] = ['text', 'checked', 'kind', 'breakAfter', 'story', 'resolve', 'speaker', 'unclear', 'edited', 'cut', 'quotes'];

export interface ChoicesPatch {
  spelling?: BookText['spelling'];
  tags?: BookText['tags'];
  narratorId?: string | null;
}
export const CHOICES_PATCH_KEYS: readonly string[] = ['spelling', 'tags', 'narratorId'];

export type GapState = 'suspected' | 'dismissed' | 'continue';
export const GAP_STATES: readonly GapState[] = ['suspected', 'dismissed', 'continue'];

export type HandmadeOp =
  | {
      op: 'handmade_status';
      status: HandmadeStatus;
      /** The read's lease (null: the read is over). */
      read?: ReadLease | null;
      /** The words the family confirmed (null clears it). */
      confirmed?: { at: number; words: number; hash: string } | null;
      /** The text check that stopped the words (null clears it). */
      check?: BookCheck | null;
    }
  | { op: 'handmade_photo'; photoId: string; patch: HandmadePhotoPatch }
  | { op: 'handmade_flat'; photoId: string; recipeHash: string; flat: AssetRef | null; cleanup?: { confidence: number; flags: CleanupFlag[] }; paper?: PaperSpec; palette?: string[] }
  | { op: 'handmade_order'; order: string[] }
  | { op: 'handmade_role'; photoId: string; role: HandmadeRole }
  | { op: 'handmade_recipe'; photoId: string; patch: RecipePatch }
  | { op: 'handmade_line'; photoId: string; lineId: string; patch: LinePatch }
  | { op: 'handmade_choices'; patch: ChoicesPatch }
  | { op: 'handmade_gap'; gapId: string; state: GapState }
  | { op: 'handmade_page_read'; photoId: string; read: PageRead | null }
  | { op: 'handmade_cover_read'; cover: CoverRead | null }
  /** `solved`: the story pages in the order the writing gave (familyOrdered compares the family's order with it). */
  | { op: 'handmade_story'; order: HandmadeOrderItem[]; joins?: Record<string, JoinWhy>; names?: BookName[]; solved?: string[] }
  /** "Who's this?" and a box fixed by hand: a cover figure's box, or the cast member it is (null: nobody yet). */
  | { op: 'handmade_figure'; figureId: string; patch: FigurePatch }
  /** A figure or a thing boxed on another photo, or a drawing snapped for someone (null removes it). */
  | { op: 'handmade_pick'; id: string; pick: HandmadePick | null }
  /** What the cast and look build made: each figure's and pick's crop (null: none), the measured hand, the build. */
  | { op: 'handmade_built'; figures?: Record<string, string | null>; picks?: Record<string, string | null>; hand?: HandFingerprint; build: BookBuild }
  /**
   * Page 1 first. The server names the page it offers first (`pageId`; null: no page 1 first any more); the family's
   * verdict on the Style check (`verdict`; null clears it). A client sends only `verdict`, and only while there is a
   * page 1 (server/src/comic/sanitize/handmade.ts).
   */
  | { op: 'handmade_pilot'; pageId?: string | null; verdict?: PilotVerdict | null }
  /** "Hide the artist's name on the cover" and the family's box over the name. */
  | { op: 'handmade_share'; patch: SharePatch }
  /**
   * The cover with the by-line hidden, made for `key` (publicCover.ts maskKeyOf); null takes it away. Kept on the cover
   * photo `photoId`, or (no photoId) on the book's share for a child's cover whose photo left the book.
   */
  | { op: 'handmade_public_flat'; photoId?: string; key: string; publicFlat: AssetRef | null }
  /**
   * "Remove the photos of the book": every original and every page flat leave the book, and a page flat that was once
   * the cover leaves the cover's versions too (the cover's own flat stays). `pending`: the files storage could not
   * delete yet (the next "Remove the photos" deletes them; [] once they are gone).
   */
  | { op: 'handmade_forget'; at: number; pending?: string[] };

export interface FigurePatch {
  box?: Box1000;
  characterId?: string | null;
}

/** The family's sharing choices: hide the artist's name on shared copies, and their own box over it (null: the found one). */
export interface SharePatch {
  hideByline?: boolean;
  box?: Box1000 | null;
  /** The photo the box was drawn on (default: the cover photo there is now); an Undo sends it to restore a box exactly. */
  boxFor?: string;
  /** The cover image the box was drawn on (default: the comic's cover now); an Undo sends it back. */
  boxOn?: string;
  /** "There's no name" on this cover photo (null takes the answer back); the switch alone answers for the whole book. */
  noNameFor?: string | null;
}
export const SHARE_PATCH_KEYS: readonly string[] = ['hideByline', 'box', 'boxFor', 'boxOn', 'noNameFor'];
/** The longest cover path a box keeps (a stored image's path). */
export const BOX_ON_MAX = 512;
/** The most files a removal keeps to delete later (every original and page flat of a full book, with their sizes). */
export const FORGET_PENDING_MAX = 600;

export const HANDMADE_CLIENT_OPS = ['handmade_order', 'handmade_role', 'handmade_recipe', 'handmade_line', 'handmade_choices', 'handmade_gap', 'handmade_figure', 'handmade_pick', 'handmade_pilot', 'handmade_share'] as const;
export const HANDMADE_SERVER_OPS = ['handmade_status', 'handmade_photo', 'handmade_flat', 'handmade_page_read', 'handmade_cover_read', 'handmade_story', 'handmade_built', 'handmade_public_flat', 'handmade_forget'] as const;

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
  const byPath = new Map(book.photos.flatMap((p) => (p.ref ? [[p.ref.path, p] as const] : [])));
  // Photos whose original was removed are no ref any more: they stay in the book (their words, the cover's flat).
  const kept = book.photos.filter((p) => !p.ref);
  const ids = new Set<string>(kept.map((p) => p.id));
  const fromRefs: HandmadePhoto[] = refs.map((r) => {
    const had = byPath.get(r.path);
    if (had) {
      ids.add(had.id);
      return had.ref === r ? had : { ...had, ref: r };
    }
    let id = photoIdOf(r.path);
    for (let k = 2; ids.has(id) || book.photos.some((p) => p.id === id && p.ref?.path !== r.path); k += 1) id = `${photoIdOf(r.path).slice(0, 60)}_${k}`;
    ids.add(id);
    return newPhotoFor(r, id);
  });
  // The photos in the refs' order; a removed photo keeps its slot among them (the refs fill the other slots in turn).
  let next = 0;
  const photos: HandmadePhoto[] = kept.length
    ? [...book.photos.flatMap((p) => (p.ref ? (next < fromRefs.length ? [fromRefs[next++]] : []) : [p])), ...fromRefs.slice(next)]
    : fromRefs;
  let order: HandmadeOrderItem[] = book.order.filter((it) => !('photoId' in it) || ids.has(it.photoId));
  photos.forEach((p, i) => {
    if (!p.ref || byPath.has(p.ref.path)) return;
    const prev = i > 0 ? photos[i - 1].id : null;
    const at = prev ? order.findIndex((it) => 'photoId' in it && it.photoId === prev) : -1;
    order = [...order.slice(0, at + 1), { photoId: p.id }, ...order.slice(at + 1)];
  });
  const out: HandmadeBook = { ...book, photos, order };
  if (book.coverPhotoId && !ids.has(book.coverPhotoId)) delete out.coverPhotoId;
  return withBook(doc, out);
};

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** A range [start, end) after the text changed in [at, oldEnd) → [at, newEnd): kept before, moved after, gone inside. */
const shiftRange = <R extends { start: number; end: number }>(r: R, at: number, oldEnd: number, delta: number): R | null => {
  if (r.end <= at) return r;
  if (r.start >= oldEnd) return { ...r, start: r.start + delta, end: r.end + delta };
  return null;
};

/** Where two texts differ: [at, oldEnd) in `a` became [at, at + (newEnd - at)) in `b`. */
const changedSpan = (a: string, b: string): { at: number; oldEnd: number; delta: number } => {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p += 1;
  let q = 0;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q += 1;
  return { at: p, oldEnd: a.length - q, delta: b.length - a.length };
};

const cleanUnclear = (list: unknown, len: number): UnclearWord[] =>
  (Array.isArray(list) ? list : [])
    .filter((u): u is UnclearWord => isObject(u) && finite(u.start) && finite(u.end) && u.start >= 0 && u.end > u.start && u.end <= len && typeof u.guess === 'string')
    .map((u) => ({
      start: Math.floor(u.start),
      end: Math.floor(u.end),
      guess: u.guess.slice(0, 60),
      why: (UNCLEAR_WHYS as readonly unknown[]).includes(u.why) ? u.why : 'faint',
      ...(Array.isArray(u.alts) && u.alts.length ? { alts: u.alts.filter((x) => typeof x === 'string').map((x) => x.slice(0, 60)).slice(0, READ_LIMITS.alts) } : {})
    }))
    .slice(0, READ_LIMITS.unclearPerLine);

const cleanQuotes = (list: unknown, len: number): LineQuote[] =>
  (Array.isArray(list) ? list : [])
    .filter((q): q is LineQuote => isObject(q) && finite(q.start) && finite(q.end) && q.start >= 0 && q.end >= q.start && q.start <= len)
    .map((q) => ({
      start: Math.floor(q.start),
      end: Math.min(len, Math.floor(q.end)),
      ...(typeof q.speakerId === 'string' && SAFE_ID.test(q.speakerId) ? { speakerId: q.speakerId } : {}),
      ...(q.unsure === true ? { unsure: true } : {})
    }))
    .slice(0, READ_LIMITS.quotesPerLine);

/** One line after a family's patch (null: the patch makes no sense for it). */
export const patchLine = (line: ReadLine, patch: LinePatch): ReadLine | null => {
  if (!isObject(patch)) return null;
  let out: ReadLine = { ...line };
  if (patch.text !== undefined) {
    if (typeof patch.text !== 'string') return null;
    const text = patch.text.replace(/[\r\n\t]+/g, ' ').slice(0, READ_LIMITS.lineChars);
    if (text !== line.text) {
      const { at, oldEnd, delta } = changedSpan(line.text, text);
      // Letters typed onto the end (or the start) of a word change that word.
      const inserted = at === oldEnd ? text.slice(at, at + delta) : '';
      const touched = (r: { start: number; end: number }) => at === oldEnd && ((r.end === at && !/^\s/.test(inserted)) || (r.start === at && !/\s$/.test(inserted)));
      const unclear = (line.unclear ?? []).map((u) => (touched(u) ? null : shiftRange(u, at, oldEnd, delta))).filter((u): u is UnclearWord => !!u);
      const quotes = (line.quotes ?? []).map((q) => (q.start <= at && q.end >= oldEnd ? { ...q, end: q.end + delta } : shiftRange(q, at, oldEnd, delta))).filter((q): q is LineQuote => !!q);
      out = { ...out, text, edited: true };
      if (unclear.length) out.unclear = unclear;
      else delete out.unclear;
      if (quotes.length) out.quotes = quotes;
      else delete out.quotes;
      // A word typed at a cut-off edge is the family's: the edge is no longer a question.
      if (out.cut && !unclear.some((u) => u.why === 'cut_off')) delete out.cut;
    }
  }
  if (patch.resolve !== undefined) {
    if (!finite(patch.resolve) || patch.resolve < 0) return null;
    const list = out.unclear ?? [];
    const i = Math.floor(patch.resolve);
    if (i < list.length) {
      const next = list.filter((_, k) => k !== i);
      if (next.length) out.unclear = next;
      else delete out.unclear;
      if (out.cut && !next.some((u) => u.why === 'cut_off')) delete out.cut;
    } else if (i === list.length && out.cut) delete out.cut; // the "…" chip of a cut line with no unclear word
  }
  if (patch.checked !== undefined) {
    if (typeof patch.checked !== 'boolean') return null;
    if (patch.checked) out.checked = true;
    else delete out.checked;
  }
  if (patch.kind !== undefined) {
    if (!(LINE_KINDS as readonly unknown[]).includes(patch.kind)) return null;
    out.kind = patch.kind as LineKind;
  }
  if (patch.breakAfter !== undefined) {
    if (typeof patch.breakAfter !== 'boolean') return null;
    if (patch.breakAfter) out.breakAfter = true;
    else delete out.breakAfter;
  }
  if (patch.story !== undefined) {
    if (typeof patch.story !== 'boolean') return null;
    if (patch.story) out.story = true;
    else delete out.story;
  }
  if (patch.speaker !== undefined) {
    const sp = patch.speaker as unknown as Record<string, unknown>;
    if (!isObject(sp) || !finite(sp.at) || sp.at < 0 || (sp.speakerId !== null && (typeof sp.speakerId !== 'string' || !SAFE_ID.test(sp.speakerId)))) return null;
    const at = Math.floor(sp.at);
    const quotes = [...(out.quotes ?? [])];
    const i = quotes.findIndex((q) => q.start === at || (q.start <= at && at < q.end));
    const next: LineQuote = i >= 0 ? { ...quotes[i] } : { start: at, end: Math.min(out.text.length, at + 1) };
    if (typeof sp.speakerId === 'string') next.speakerId = sp.speakerId;
    else delete next.speakerId;
    if (sp.unsure === true) next.unsure = true;
    else delete next.unsure;
    if (i >= 0) quotes[i] = next;
    else quotes.push(next);
    quotes.sort((a, b) => a.start - b.start);
    out.quotes = quotes.slice(0, READ_LIMITS.quotesPerLine);
  }
  // An exact restore (an Undo) wins over what the text change implied.
  if (patch.unclear !== undefined) {
    const list = cleanUnclear(patch.unclear, out.text.length);
    if (list.length) out.unclear = list;
    else delete out.unclear;
  }
  if (patch.quotes !== undefined) {
    const list = cleanQuotes(patch.quotes, out.text.length);
    if (list.length) out.quotes = list;
    else delete out.quotes;
  }
  if (patch.edited !== undefined) {
    if (typeof patch.edited !== 'boolean') return null;
    if (patch.edited) out.edited = true;
    else delete out.edited;
  }
  if (patch.cut !== undefined) {
    if (patch.cut === null) delete out.cut;
    else if (patch.cut === 'start' || patch.cut === 'end') out.cut = patch.cut;
    else return null;
  }
  return out;
};

const withPageRead = (book: HandmadeBook, photoId: string, fn: (r: PageRead) => PageRead | null): HandmadeBook | null => {
  const photo = book.photos.find((p) => p.id === photoId);
  if (!photo?.read) return null;
  const next = fn(photo.read);
  if (!next) return null;
  return mapPhoto(book, photoId, (p) => ({ ...p, read: next }));
};

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isDefaultText = (t: BookText): boolean => t.spelling === 'as_written' && t.tags === 'keep' && !t.narratorId && t.confirmedAt === undefined && !t.hash && !t.words;

export const applyHandmadeOp = (doc: ComicDoc, op: HandmadeOp): ComicDoc => {
  switch (op.op) {
    case 'handmade_status': {
      if (!(HANDMADE_STATUSES as readonly unknown[]).includes(op.status)) return doc;
      const book = doc.handmade ?? emptyBook();
      let next: HandmadeBook = book.status === op.status ? book : { ...book, status: op.status };
      if (op.read !== undefined) {
        const lease = op.read === null ? undefined : normalizeLease(op.read);
        next = { ...next };
        if (lease) next.read = lease;
        else delete next.read;
      }
      if (op.confirmed !== undefined) {
        const text: BookText = { ...(next.text ?? defaultBookText()) };
        if (op.confirmed && finite(op.confirmed.at) && finite(op.confirmed.words) && typeof op.confirmed.hash === 'string') {
          text.confirmedAt = op.confirmed.at;
          text.words = Math.max(0, Math.floor(op.confirmed.words));
          text.hash = op.confirmed.hash.slice(0, 32);
        } else {
          delete text.confirmedAt;
          delete text.hash;
        }
        next = { ...next, text };
      }
      if (op.check !== undefined) {
        const check = op.check === null ? undefined : normalizeCheck(op.check);
        next = { ...next };
        if (check) next.check = check;
        else delete next.check;
      }
      if (next === book && doc.handmade) return doc;
      // Confirmed again: the lettering waiting on a fixed word takes it now (the words passed the text check).
      return op.confirmed && next.text?.confirmedAt ? refillConfirmed(withBook(doc, next)) : withBook(doc, next);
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
      // A flat from a recipe the family has since changed is not this photo's flat (R6: unchanged), and a photo whose
      // original was removed never gets a flat again (one straightened while the photos were removed is nobody's).
      if (!photo || !photo.ref || photo.recipeHash !== op.recipeHash) return doc;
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
      // A removed photo's role is what it was (the cover stays the cover, a page stays a page).
      if (!book.photos.find((p) => p.id === op.photoId)?.ref) return doc;
      const next = withRole(book, op.photoId, op.role);
      return next && next !== book ? withBook(doc, next) : doc;
    }
    case 'handmade_recipe': {
      const book = doc.handmade;
      if (!book || typeof op.photoId !== 'string' || !isObject(op.patch)) return doc;
      const photo = book.photos.find((p) => p.id === op.photoId);
      // Without its original a photo cannot be cleaned again: its corners stay as they were.
      if (!photo?.ref) return doc;
      const recipe = patchRecipe(photo.recipe, op.patch);
      if (!recipe) return doc;
      const next = mapPhoto(book, op.photoId, (p) => withRecipe(p, canonicalRecipe(recipe)));
      return next && next !== book ? withBook(doc, next) : doc;
    }
    case 'handmade_line': {
      const book = doc.handmade;
      if (!book || typeof op.photoId !== 'string' || typeof op.lineId !== 'string' || !isObject(op.patch)) return doc;
      const next = withPageRead(book, op.photoId, (r) => {
        const i = r.lines.findIndex((l) => l.id === op.lineId);
        if (i < 0) return null;
        const line = patchLine(r.lines[i], op.patch);
        if (!line || sameJson(line, r.lines[i])) return null;
        const lines = r.lines.slice();
        lines[i] = line;
        return { ...r, lines };
      });
      // A word fixed after the storyboard: the lettering bound to the book's words follows it, and the lines it touched
      // take the fixed words at the next confirm (they pass the text check first; overlay text, free, never redrawn).
      return next ? remapBoundLines(doc, withBook(doc, next)) : doc;
    }
    case 'handmade_choices': {
      const book = doc.handmade;
      const p = op.patch;
      if (!book || !isObject(p)) return doc;
      const text: BookText = { ...(book.text ?? defaultBookText()) };
      if (p.spelling !== undefined) {
        if (p.spelling !== 'as_written' && p.spelling !== 'tidy') return doc;
        text.spelling = p.spelling;
      }
      if (p.tags !== undefined) {
        if (p.tags !== 'keep' && p.tags !== 'drop') return doc;
        text.tags = p.tags;
      }
      if (p.narratorId !== undefined) {
        if (p.narratorId === null) delete text.narratorId;
        else if (typeof p.narratorId === 'string' && SAFE_ID.test(p.narratorId)) text.narratorId = p.narratorId;
        else return doc;
      }
      if (book.text && sameJson(text, book.text)) return doc;
      // Choices back at the defaults with nothing confirmed are no choices at all (an Undo leaves no trace).
      if (isDefaultText(text)) {
        if (!book.text) return doc;
        const out = { ...book };
        delete out.text;
        return withBook(doc, out);
      }
      return withBook(doc, { ...book, text });
    }
    case 'handmade_gap': {
      const book = doc.handmade;
      if (!book || typeof op.gapId !== 'string' || !(GAP_STATES as readonly unknown[]).includes(op.state)) return doc;
      const i = book.order.findIndex((it) => 'gapId' in it && it.gapId === op.gapId);
      if (i < 0) return doc;
      const cur = book.order[i] as { gapId: string; state: GapState };
      if (cur.state === op.state) return doc;
      const order = book.order.slice();
      order[i] = { gapId: op.gapId, state: op.state };
      return withBook(doc, { ...book, order });
    }
    case 'handmade_page_read': {
      const book = doc.handmade;
      if (!book || typeof op.photoId !== 'string') return doc;
      const photo = book.photos.find((p) => p.id === op.photoId);
      if (!photo) return doc;
      if (op.read === null) {
        if (!photo.read) return doc;
        return withBook(doc, mapPhoto(book, op.photoId, (p) => {
          const out = { ...p };
          delete out.read;
          return out;
        })!);
      }
      const read = normalizePageRead(op.read);
      // A reading of a photo or recipe the family has since changed is not this photo's reading (R6: unchanged).
      if (!read || read.key !== readKeyOf(photo, read.model)) return doc;
      return withBook(doc, mapPhoto(book, op.photoId, (p) => ({ ...p, read }))!);
    }
    case 'handmade_cover_read': {
      const book = doc.handmade;
      if (!book) return doc;
      if (op.cover === null) {
        if (!book.cover) return doc;
        const out = { ...book };
        delete out.cover;
        return withBook(doc, out);
      }
      const cover = normalizeCoverRead(op.cover);
      const photo = cover ? book.photos.find((p) => p.id === cover.photoId) : undefined;
      if (!cover || !photo || cover.key !== readKeyOf(photo, cover.model)) return doc;
      return withBook(doc, { ...book, cover });
    }
    case 'handmade_story': {
      const book = doc.handmade;
      if (!book || !Array.isArray(op.order)) return doc;
      const ids = new Set(book.photos.map((p) => p.id));
      const seen = new Set<string>();
      const order: HandmadeOrderItem[] = [];
      for (const raw of op.order as unknown[]) {
        if (!isObject(raw)) return doc;
        const it = raw as Record<string, unknown>;
        if (typeof it.photoId === 'string') {
          if (!ids.has(it.photoId) || seen.has(it.photoId)) return doc;
          seen.add(it.photoId);
          order.push({ photoId: it.photoId });
        } else if (typeof it.gapId === 'string' && SAFE_ID.test(it.gapId) && (GAP_STATES as readonly unknown[]).includes(it.state)) {
          if (seen.has(`gap:${it.gapId}`)) return doc;
          seen.add(`gap:${it.gapId}`);
          order.push({ gapId: it.gapId, state: it.state as GapState });
        } else return doc;
      }
      // A permutation of the book's photos (a photo added meanwhile keeps its place at the end).
      for (const p of book.photos) if (!seen.has(p.id)) order.push({ photoId: p.id });
      const next: HandmadeBook = { ...book, order };
      if (op.joins !== undefined) {
        const joins = normalizeJoins(op.joins, ids);
        if (joins && Object.keys(joins).length) next.joins = joins;
        else delete next.joins;
      }
      if (op.names !== undefined) {
        const names = normalizeNames(op.names);
        if (names?.length) next.names = names;
        else delete next.names;
      }
      if (op.solved !== undefined) {
        const solved = normalizeSolvedOrder(op.solved, ids);
        if (solved) next.solvedOrder = solved;
        else delete next.solvedOrder;
      }
      return withBook(doc, next);
    }
    case 'handmade_figure': {
      const book = doc.handmade;
      const cover = book?.cover;
      if (!book || !cover || typeof op.figureId !== 'string' || !isObject(op.patch)) return doc;
      const i = cover.figures.findIndex((f) => f.id === op.figureId);
      if (i < 0) return doc;
      const fig = { ...cover.figures[i] };
      if (op.patch.box !== undefined) {
        const box = normalizeBox(op.patch.box);
        if (!box) return doc;
        // A new box is cropped again by the next build.
        if (!sameJson(box, fig.box)) delete fig.cropPath;
        fig.box = box;
      }
      if (op.patch.characterId === null) delete fig.characterId;
      else if (typeof op.patch.characterId === 'string') {
        if (!SAFE_ID.test(op.patch.characterId)) return doc;
        fig.characterId = op.patch.characterId;
      }
      if (sameJson(fig, cover.figures[i])) return doc;
      const figures = cover.figures.slice();
      figures[i] = fig;
      return withBook(doc, { ...book, cover: { ...cover, figures } });
    }
    case 'handmade_pick': {
      const book = doc.handmade;
      if (!book || typeof op.id !== 'string' || !SAFE_ID.test(op.id)) return doc;
      const picks = book.picks ?? [];
      const at = picks.findIndex((p) => p.id === op.id);
      if (op.pick === null) {
        if (at < 0) return doc;
        const rest = picks.filter((p) => p.id !== op.id);
        const out: HandmadeBook = { ...book, picks: rest };
        if (!rest.length) delete out.picks;
        return withBook(doc, out);
      }
      const pick = normalizePick({ ...op.pick, id: op.id });
      const on = pick ? book.photos.find((p) => p.id === pick.photoId) : undefined;
      // A drawing is cut from its page: a page whose photo was removed has none left (the cover's flat stays).
      if (!pick || !on || (!on.ref && !currentFlat(on))) return doc;
      // The crop belongs to the build: a client's pick never carries one (a changed box is cropped again).
      const prev = at >= 0 ? picks[at] : undefined;
      if (prev?.cropPath && prev.photoId === pick.photoId && sameJson(prev.box, pick.box)) pick.cropPath = prev.cropPath;
      else delete pick.cropPath;
      if (prev && sameJson(prev, pick)) return doc;
      if (at < 0 && picks.length >= PICKS_MAX) return doc;
      const next = picks.slice();
      if (at >= 0) next[at] = pick;
      else next.push(pick);
      return withBook(doc, { ...book, picks: next });
    }
    case 'handmade_pilot': {
      const book = doc.handmade;
      if (!book) return doc;
      let pilot: HandmadePilot | undefined = book.pilot ? { ...book.pilot } : undefined;
      if (op.pageId === null) {
        // No page 1 first any more (a verdict on nothing means nothing).
        if (!book.pilot) return doc;
        const out = { ...book };
        delete out.pilot;
        return withBook(doc, out);
      }
      if (op.pageId !== undefined) {
        if (typeof op.pageId !== 'string' || !SAFE_ID.test(op.pageId)) return doc;
        // A new page 1 starts without a verdict; the same page keeps the one it has.
        pilot = pilot?.pageId === op.pageId ? pilot : { pageId: op.pageId };
      }
      if (op.verdict !== undefined) {
        if (!pilot) return doc;
        if (op.verdict === null) delete pilot.verdict;
        else if ((PILOT_VERDICTS as readonly unknown[]).includes(op.verdict)) pilot.verdict = op.verdict;
        else return doc;
      }
      if (sameJson(pilot ?? null, book.pilot ?? null)) return doc;
      const out = { ...book };
      if (pilot) out.pilot = pilot;
      else delete out.pilot;
      return withBook(doc, out);
    }
    case 'handmade_built': {
      const book = doc.handmade;
      const build = normalizeBuild(op.build);
      if (!book || !build) return doc;
      const next: HandmadeBook = { ...book, build };
      if (book.cover && isObject(op.figures)) {
        const crops = op.figures as Record<string, unknown>;
        next.cover = {
          ...book.cover,
          figures: book.cover.figures.map((f) => {
            if (!(f.id in crops)) return f;
            const v = crops[f.id];
            const out = { ...f };
            if (typeof v === 'string' && v) out.cropPath = v;
            else delete out.cropPath;
            return out;
          }),
          objects: book.cover.objects.map((o) => {
            if (!(o.id in crops)) return o;
            const v = crops[o.id];
            const out = { ...o };
            if (typeof v === 'string' && v) out.cropPath = v;
            else delete out.cropPath;
            return out;
          })
        };
      }
      if (book.picks && isObject(op.picks)) {
        const crops = op.picks as Record<string, unknown>;
        next.picks = book.picks.map((p) => {
          if (!(p.id in crops)) return p;
          const v = crops[p.id];
          const out = { ...p };
          if (typeof v === 'string' && v) out.cropPath = v;
          else delete out.cropPath;
          return out;
        });
      }
      if (isObject(op.hand) && Array.isArray(op.hand.palette)) {
        const h = op.hand as unknown as HandFingerprint;
        const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : undefined);
        const hand: HandFingerprint = { palette: h.palette.filter((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 12) };
        for (const k of ['strokeW', 'crayonHf', 'shadingLf', 'detail'] as const) {
          const v = unit(h[k]);
          if (v !== undefined) hand[k] = v;
        }
        next.hand = hand;
      }
      return withBook(doc, next);
    }
    case 'handmade_share': {
      const book = doc.handmade;
      const p = op.patch;
      if (!book || !isObject(p)) return doc;
      const share = { ...book.share };
      if (p.hideByline !== undefined) {
        if (typeof p.hideByline !== 'boolean') return doc;
        share.hideByline = p.hideByline;
        // The switch is the family's answer for the whole book: a "no name" for one cover photo is replaced by it.
        if (p.noNameFor === undefined) delete share.noNameFor;
      }
      if (p.noNameFor !== undefined) {
        if (p.noNameFor === null) delete share.noNameFor;
        else if (typeof p.noNameFor === 'string' && book.photos.some((ph) => ph.id === p.noNameFor)) share.noNameFor = p.noNameFor;
        else return doc;
      }
      if (p.box !== undefined) {
        if (p.box === null) {
          delete share.box;
          delete share.boxFor;
          delete share.boxOn;
        } else {
          const box = normalizeBox(p.box);
          // A box is drawn on the cover photo there is now, over the cover image there is now (an Undo names both). A
          // child's cover whose photo left the book has no photo: the box is kept with the cover image alone.
          const on = p.boxFor ?? book.coverPhotoId;
          const over = p.boxOn ?? doc.cover?.render?.asset?.path;
          if (!box) return doc;
          if (on === undefined ? !isHandmadeCover(doc) : typeof on !== 'string' || !book.photos.some((ph) => ph.id === on)) return doc;
          if (typeof over !== 'string' || !over || over.length > BOX_ON_MAX) return doc;
          share.box = box;
          if (typeof on === 'string') share.boxFor = on;
          else delete share.boxFor;
          share.boxOn = over;
        }
      }
      return sameJson(share, book.share) ? doc : withBook(doc, { ...book, share });
    }
    case 'handmade_public_flat': {
      const book = doc.handmade;
      if (!book || typeof op.key !== 'string' || (op.photoId !== undefined && typeof op.photoId !== 'string')) return doc;
      const photoId = op.photoId;
      // The cover photo keeps its own copy; a child's cover whose photo left the book keeps it on the share.
      const photo = photoId !== undefined ? book.photos.find((p) => p.id === photoId) : undefined;
      if (photoId !== undefined && !photo) return doc;
      const without = <T extends { publicFlat?: AssetRef; publicFlatKey?: string }>(h: T): T => {
        const out = { ...h };
        delete out.publicFlat;
        delete out.publicFlatKey;
        return out;
      };
      if (op.publicFlat === null) {
        if (!(photo ?? book.share).publicFlat) return doc;
        return withBook(doc, photo ? mapPhoto(book, photo.id, without)! : { ...book, share: without(book.share) });
      }
      // Made for the cover image, box and paper as they are now, else it is nobody's (R6: unchanged).
      const cover = doc.cover?.render?.asset;
      const box = bylineBoxOf(doc);
      if (!op.publicFlat?.path || !cover || !box || op.key !== maskKeyOf(cover, box, book.paper)) return doc;
      if (photo ? book.coverPhotoId !== photo.id : !orphanCover(doc)) return doc;
      const made = { publicFlat: op.publicFlat, publicFlatKey: op.key };
      if (!photo) return withBook(doc, { ...book, share: { ...book.share, ...made } });
      // A cover photo again: the copy kept for a cover whose photo had left is nobody's any more.
      const next = mapPhoto(book, photo.id, (p) => ({ ...p, ...made }))!;
      return withBook(doc, next.share.publicFlat ? { ...next, share: without(next.share) } : next);
    }
    case 'handmade_forget': {
      const book = doc.handmade;
      if (!book || !finite(op.at)) return doc;
      // The files that leave: every original, and every page's flat and masked copy (never the cover's own).
      const leaving = new Set<string>();
      const files = (a: AssetRef | RefAsset | undefined) => {
        if (!a?.path) return;
        leaving.add(a.path);
        for (const v of a.variants ?? []) if (v?.path) leaving.add(v.path);
        const original = (a as RefAsset).original?.path;
        if (original) leaving.add(original);
      };
      const photos = book.photos.map((p) => {
        const out: HandmadePhoto = { ...p };
        files(p.ref);
        delete out.ref;
        // The cover's straight page is the comic's cover, and its masked copy the shared one: both stay.
        if (p.id !== book.coverPhotoId) {
          files(p.flat);
          files(p.publicFlat);
          delete out.flat;
          delete out.flatHash;
          delete out.publicFlat;
          delete out.publicFlatKey;
        }
        return out;
      });
      const next: HandmadeBook = { ...book, photos, photosRemovedAt: book.photosRemovedAt ?? Math.floor(op.at) };
      delete next.read;
      if (op.pending !== undefined) {
        const pending = Array.isArray(op.pending) ? [...new Set(op.pending.filter((x): x is string => typeof x === 'string' && !!x && x.length <= BOX_ON_MAX))].slice(0, FORGET_PENDING_MAX) : [];
        if (pending.length) next.removePending = pending;
        else delete next.removePending;
      }
      let out = withBook(doc, next);
      // A straightened page that was the cover once (a page picked first, the cover later) leaves the cover's versions
      // too: the family was told the straightened pages are deleted. The cover shown now is never touched.
      const shown = doc.cover?.render?.asset?.path;
      const history = doc.cover?.render?.history ?? [];
      const keptHistory = history.filter((h) => !h?.path || h.path === shown || !leaving.has(h.path));
      if (keptHistory.length !== history.length) out = { ...out, cover: { ...out.cover, render: { ...out.cover.render, history: keptHistory } } };
      if (out.archive?.some((a) => a.targetKey === 'cover' && leaving.has(a.path))) out = { ...out, archive: out.archive.filter((a) => a.targetKey !== 'cover' || !leaving.has(a.path)) };
      return out;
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
    case 'handmade_line': {
      const line = book.photos.find((p) => p.id === op.photoId)?.read?.lines.find((l) => l.id === op.lineId);
      if (!line) return [];
      return [
        {
          op: 'handmade_line',
          photoId: op.photoId,
          lineId: op.lineId,
          patch: {
            text: line.text,
            checked: !!line.checked,
            kind: line.kind,
            breakAfter: !!line.breakAfter,
            story: !!line.story,
            unclear: line.unclear ?? [],
            edited: !!line.edited,
            cut: line.cut ?? null,
            quotes: line.quotes ?? []
          }
        }
      ];
    }
    case 'handmade_choices': {
      const t = book.text ?? defaultBookText();
      return [{ op: 'handmade_choices', patch: { spelling: t.spelling, tags: t.tags, narratorId: t.narratorId ?? null } }];
    }
    case 'handmade_gap': {
      const gap = book.order.find((it) => 'gapId' in it && it.gapId === op.gapId) as { gapId: string; state: GapState } | undefined;
      return gap ? [{ op: 'handmade_gap', gapId: op.gapId, state: gap.state }] : [];
    }
    case 'handmade_figure': {
      const fig = book.cover?.figures.find((f) => f.id === op.figureId);
      return fig ? [{ op: 'handmade_figure', figureId: op.figureId, patch: { box: fig.box, characterId: fig.characterId ?? null } }] : [];
    }
    case 'handmade_pilot': {
      const prev = book.pilot;
      if (op.pageId !== undefined) return [prev ? { op: 'handmade_pilot', pageId: prev.pageId, verdict: prev.verdict ?? null } : { op: 'handmade_pilot', pageId: null }];
      return [{ op: 'handmade_pilot', verdict: prev?.verdict ?? null }];
    }
    case 'handmade_share': {
      const s = book.share;
      const patch: SharePatch = { hideByline: s.hideByline, noNameFor: s.noNameFor ?? null };
      if (op.patch?.box !== undefined) Object.assign(patch, s.box && s.boxOn ? { box: s.box, ...(s.boxFor ? { boxFor: s.boxFor } : {}), boxOn: s.boxOn } : { box: null });
      return [{ op: 'handmade_share', patch }];
    }
    case 'handmade_pick': {
      const prev = (book.picks ?? []).find((p) => p.id === op.id);
      if (!prev) return [{ op: 'handmade_pick', id: op.id, pick: null }];
      // The crop is the build's (a client pick never carries one): the inverse is the pick as the family made it.
      const { cropPath: _crop, ...made } = prev;
      void _crop;
      return [{ op: 'handmade_pick', id: op.id, pick: made }];
    }
    default:
      return null;
  }
};
