// Client-patch sanitizers of a handmade book: the free edits a family makes on the Book bench.
//
//   handmade_order    the story order: a full permutation of the book's photos (and suspected gaps), nothing added
//   handmade_role     one photo's role (the cover, a page, a drawing, a blank page, something else)
//   handmade_recipe   one photo's cleanup: corners (convex, ≥ 10 % of the photo, inside [-0.05, 1.05]), a quarter turn,
//                     the half of a spread, art/text, "Just crop it", "Use the photo as it is", Reset
//   handmade_line     one read line: the family's words, checked, a page turn, a title or "part of the story", who says a quote (and the
//                     exact restore an Undo sends: its unclear words, quote anchors, edited and cut marks)
//   handmade_choices  the spelling (as written / tidy), speech tags (keep / drop), who the "I" is
//   handmade_gap      a suspected missing page: Nothing's missing (dismissed), Continue without it, or suspected again
//   handmade_figure   "Who's this?" on a cover figure (a cast member of this comic, or nobody) and its box fixed by hand
//   handmade_pick     a figure or a thing boxed on another photo of the book, or a drawing snapped for a cast member
//                     (never its crop: the build makes that)
//   handmade_pilot    the family's verdict on page 1 beside the cover (never which page is page 1: the server's)
//   handmade_share    "Hide the artist's name on the cover" and the family's box over the name (or back to the found one)
//
// Once the photos of the book were removed, nothing that needs a photo's original can change: its corners, its role, a
// figure boxed on a page whose straight page is gone (the cover's stays, so its figures and its by-line box still can).
//
// Each op is rebuilt from known keys only: a client can never write a photo's flat, public flat, a page's reading as
// such (its boxes, confidence, tidy text or key), the cover's reading, the names, the order's reasons, the read's lease,
// the confirmed words, the paper or the artist's hand (those are server ops), and any unknown key rejects the batch
// with a 400 that says what to fix. Photos are added by uploading them to the book or with "Use these photos" (free actions);
// a client may remove one with ref_remove (sanitize/refs.ts).

import type { DocOp } from '../../../../shared/comic/ops.js';
import { quadProblem, RECIPE_PATCH_KEYS, type RecipePatch } from '../../../../shared/comic/handmade/recipe.js';
import { HANDMADE_ROLES, LINE_KINDS, ROTATIONS, UNCLEAR_WHYS, type HandmadeRole, type LineKind, type LineQuote, type Quad, type UnclearWord } from '../../../../shared/comic/handmade/types.js';
import { BOX_ON_MAX, CHOICES_PATCH_KEYS, GAP_STATES, LINE_PATCH_KEYS, SHARE_PATCH_KEYS, type ChoicesPatch, type FigurePatch, type GapState, type LinePatch, type SharePatch } from '../../../../shared/comic/handmade/ops.js';
import { currentFlat, isHandmadeCover } from '../../../../shared/comic/handmade/book.js';
import { normalizeBox, READ_LIMITS } from '../../../../shared/comic/handmade/reading.js';
import { PICKS_MAX } from '../../../../shared/comic/handmade/cast.js';
import type { Box1000, HandmadePick } from '../../../../shared/comic/handmade/types.js';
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

/** A photo whose original is still stored (the photos of the book were not removed). */
const withOriginal = (doc: ComicDoc, photoId: string): string => {
  if (!bookOf(doc).photos.find((p) => p.id === photoId)?.ref) throw new StudioError('CONFLICT', 'The photos of the book were removed, so this photo can’t change any more.', { status: 409 });
  return photoId;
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
    const photoId = withOriginal(doc, photoIdArg(doc, op.photoId));
    if (!(HANDMADE_ROLES as readonly unknown[]).includes(op.role)) throw bad('Say whether the photo is the cover, a page or a drawing.');
    return { op: 'handmade_role', photoId, role: op.role as HandmadeRole };
  }
};

const recipe: OpSanitizer<Op<'handmade_recipe'>> = {
  op: 'handmade_recipe',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'photoId', 'patch'], 'how a photo is cleaned');
    const photoId = withOriginal(doc, photoIdArg(doc, op.photoId));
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

const intIn = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const idArg = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !SAFE_ID.test(v)) throw bad(what);
  return v;
};

const line: OpSanitizer<Op<'handmade_line'>> = {
  op: 'handmade_line',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'photoId', 'lineId', 'patch'], 'a line of the book');
    const photoId = photoIdArg(doc, op.photoId);
    const lineId = idArg(op.lineId, 'Which line?');
    const read = bookOf(doc).photos.find((p) => p.id === photoId)?.read;
    const current = read?.lines.find((l) => l.id === lineId);
    if (!current) throw new StudioError('CONFLICT', 'That page was read again meanwhile. Check the line once more.', { status: 409, retryable: true });
    if (!isObject(op.patch) || !Object.keys(op.patch).length) throw bad('Nothing to change.');
    onlyKeys(op.patch, LINE_PATCH_KEYS, 'the words of a line, whether it is checked, a page turn, a title and who is speaking');
    const p = op.patch as Record<string, unknown>;
    const patch: LinePatch = {};
    if (p.text !== undefined) {
      if (typeof p.text !== 'string') throw bad('Type the words of the line.');
      if (p.text.length > READ_LIMITS.lineChars) throw bad(`A line holds up to ${READ_LIMITS.lineChars} characters.`);
      patch.text = p.text;
    }
    const len = (patch.text ?? current.text).length;
    for (const k of ['checked', 'breakAfter', 'edited', 'story'] as const) {
      if (p[k] === undefined) continue;
      if (typeof p[k] !== 'boolean') throw bad('That choice is not readable.');
      patch[k] = p[k] as boolean;
    }
    if (p.kind !== undefined) {
      if (!(LINE_KINDS as readonly unknown[]).includes(p.kind)) throw bad('Say whether the line is words, a page turn, the title or The End.');
      patch.kind = p.kind as LineKind;
    }
    if (p.resolve !== undefined) {
      if (!intIn(p.resolve, 0, READ_LIMITS.unclearPerLine)) throw bad('Which word?');
      patch.resolve = p.resolve;
    }
    if (p.speaker !== undefined) {
      const sp = p.speaker;
      if (!isObject(sp)) throw bad('Who is speaking?');
      onlyKeys(sp, ['at', 'speakerId', 'unsure'], 'who is speaking');
      if (!intIn(sp.at, 0, len)) throw bad('Which quote?');
      if (sp.speakerId !== null && (typeof sp.speakerId !== 'string' || !SAFE_ID.test(sp.speakerId))) throw bad('Who is speaking?');
      if (sp.unsure !== undefined && typeof sp.unsure !== 'boolean') throw bad('Who is speaking?');
      patch.speaker = { at: sp.at, speakerId: sp.speakerId as string | null, ...(sp.unsure ? { unsure: true } : {}) };
    }
    if (p.cut !== undefined) {
      if (p.cut !== null && p.cut !== 'start' && p.cut !== 'end') throw bad('That cut-off mark is not readable.');
      patch.cut = p.cut as LinePatch['cut'];
    }
    if (p.unclear !== undefined) {
      if (!Array.isArray(p.unclear) || p.unclear.length > READ_LIMITS.unclearPerLine) throw bad('Those words to check are not readable.');
      patch.unclear = p.unclear.map((u): UnclearWord => {
        if (!isObject(u)) throw bad('Those words to check are not readable.');
        onlyKeys(u, ['start', 'end', 'guess', 'alts', 'why'], 'a word to check');
        if (!intIn(u.start, 0, len) || !intIn(u.end, 0, len) || u.end <= u.start || typeof u.guess !== 'string' || u.guess.length > 60 || !(UNCLEAR_WHYS as readonly unknown[]).includes(u.why)) {
          throw bad('Those words to check are not readable.');
        }
        const alts = u.alts === undefined ? undefined : Array.isArray(u.alts) && u.alts.length <= READ_LIMITS.alts && u.alts.every((a) => typeof a === 'string' && a.length <= 60) ? (u.alts as string[]) : null;
        if (alts === null) throw bad('Those words to check are not readable.');
        return { start: u.start, end: u.end, guess: u.guess, why: u.why as UnclearWord['why'], ...(alts?.length ? { alts } : {}) };
      });
    }
    if (p.quotes !== undefined) {
      if (!Array.isArray(p.quotes) || p.quotes.length > READ_LIMITS.quotesPerLine) throw bad('Those speakers are not readable.');
      patch.quotes = p.quotes.map((q): LineQuote => {
        if (!isObject(q)) throw bad('Those speakers are not readable.');
        onlyKeys(q, ['start', 'end', 'speakerId', 'unsure'], 'who is speaking');
        if (!intIn(q.start, 0, len) || !intIn(q.end, 0, len) || q.end < q.start) throw bad('Those speakers are not readable.');
        if (q.speakerId !== undefined && (typeof q.speakerId !== 'string' || !SAFE_ID.test(q.speakerId))) throw bad('Those speakers are not readable.');
        return { start: q.start, end: q.end, ...(typeof q.speakerId === 'string' ? { speakerId: q.speakerId } : {}), ...(q.unsure === true ? { unsure: true } : {}) };
      });
    }
    return { op: 'handmade_line', photoId, lineId, patch };
  }
};

const choices: OpSanitizer<Op<'handmade_choices'>> = {
  op: 'handmade_choices',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'patch'], 'the choices about the words');
    bookOf(doc);
    if (!isObject(op.patch) || !Object.keys(op.patch).length) throw bad('Nothing to change.');
    onlyKeys(op.patch, CHOICES_PATCH_KEYS, 'the spelling, the speech tags and who the “I” is');
    const p = op.patch as Record<string, unknown>;
    const patch: ChoicesPatch = {};
    if (p.spelling !== undefined) {
      if (p.spelling !== 'as_written' && p.spelling !== 'tidy') throw bad('Keep the spelling as written, or tidy it.');
      patch.spelling = p.spelling;
    }
    if (p.tags !== undefined) {
      if (p.tags !== 'keep' && p.tags !== 'drop') throw bad('Keep every word, or leave out who is talking.');
      patch.tags = p.tags;
    }
    if (p.narratorId !== undefined) {
      if (p.narratorId !== null && (typeof p.narratorId !== 'string' || !SAFE_ID.test(p.narratorId))) throw bad('Who is the “I” telling the story?');
      patch.narratorId = p.narratorId as string | null;
    }
    return { op: 'handmade_choices', patch };
  }
};

const gap: OpSanitizer<Op<'handmade_gap'>> = {
  op: 'handmade_gap',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'gapId', 'state'], 'a missing page');
    const gapId = idArg(op.gapId, 'Which missing page?');
    if (!bookOf(doc).order.some((it) => 'gapId' in it && it.gapId === gapId)) throw new StudioError('CONFLICT', 'The book changed meanwhile. Look at the order once more.', { status: 409, retryable: true });
    if (!(GAP_STATES as readonly unknown[]).includes(op.state)) throw bad('Say whether a page is missing.');
    return { op: 'handmade_gap', gapId, state: op.state as GapState };
  }
};

const castIdArg = (doc: ComicDoc, v: unknown): string => {
  if (typeof v !== 'string' || !SAFE_ID.test(v)) throw bad('Who is it?');
  if (!doc.cast.some((c) => c.id === v)) throw bad('Add them to the cast first.');
  return v;
};

const boxArg = (v: unknown, what: string): Box1000 => {
  const box = normalizeBox(v);
  if (!box || box[2] < 10 || box[3] < 10) throw bad(`Draw a box around ${what}.`);
  return box;
};

const figure: OpSanitizer<Op<'handmade_figure'>> = {
  op: 'handmade_figure',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'figureId', 'patch'], 'a figure on the cover');
    const cover = bookOf(doc).cover;
    if (typeof op.figureId !== 'string' || !SAFE_ID.test(op.figureId) || !cover?.figures.some((f) => f.id === op.figureId)) throw bad('That figure isn’t on the cover any more.');
    if (!isObject(op.patch)) throw bad('What changes about this figure?');
    onlyKeys(op.patch, ['box', 'characterId'], 'who a figure is and its box');
    const patch: FigurePatch = {};
    if (op.patch.box !== undefined) patch.box = boxArg(op.patch.box, 'the figure');
    if (op.patch.characterId === null) patch.characterId = null;
    else if (op.patch.characterId !== undefined) patch.characterId = castIdArg(doc, op.patch.characterId);
    return { op: 'handmade_figure', figureId: op.figureId, patch };
  }
};

const pick: OpSanitizer<Op<'handmade_pick'>> = {
  op: 'handmade_pick',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'id', 'pick'], 'a figure boxed on a page');
    if (typeof op.id !== 'string' || !SAFE_ID.test(op.id)) throw bad('Which figure?');
    if (op.pick === null) return { op: 'handmade_pick', id: op.id, pick: null };
    if (!isObject(op.pick)) throw bad('Box a figure on a page.');
    onlyKeys(op.pick as unknown as Record<string, unknown>, ['id', 'photoId', 'box', 'kind', 'characterId'], 'a figure boxed on a page');
    const photoId = photoIdArg(doc, op.pick.photoId);
    const on = bookOf(doc).photos.find((p) => p.id === photoId);
    if (on && !on.ref && !currentFlat(on)) throw new StudioError('CONFLICT', 'The photos of the book were removed, so a drawing can’t be picked from this page any more.', { status: 409 });
    const kind = op.pick.kind === 'prop' ? 'prop' : op.pick.kind === 'look' ? 'look' : op.pick.kind === 'figure' || op.pick.kind === undefined ? 'figure' : null;
    if (!kind) throw bad('Is it a person or a thing?');
    const out: HandmadePick = { id: op.id, photoId, box: boxArg(op.pick.box, kind === 'prop' ? 'the thing' : kind === 'look' ? 'the drawing' : 'the figure'), kind };
    // A drawing for the look is nobody's.
    if (kind === 'look' && op.pick.characterId !== undefined) throw bad('A drawing for the look is not a person.');
    if (op.pick.characterId !== undefined) out.characterId = castIdArg(doc, op.pick.characterId);
    const book = bookOf(doc);
    if (!(book.picks ?? []).some((p) => p.id === op.id) && (book.picks?.length ?? 0) >= PICKS_MAX) throw bad(`That's ${PICKS_MAX} figures picked, the most one book keeps.`);
    return { op: 'handmade_pick', id: op.id, pick: out };
  }
};

/** The family's verdict on page 1 (the Style check): only the verdict, only while there is a page 1. */
const pilot: OpSanitizer<Op<'handmade_pilot'>> = {
  op: 'handmade_pilot',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'verdict'], 'what you think of page 1');
    if (!bookOf(doc).pilot) throw bad('Page 1 hasn’t been drawn first for this book.');
    if (op.verdict === null) return { op: 'handmade_pilot', verdict: null };
    if (op.verdict !== 'looks_right' && op.verdict !== 'not_quite') throw bad('Does page 1 look like the cover?');
    return { op: 'handmade_pilot', verdict: op.verdict };
  }
};

const share: OpSanitizer<Op<'handmade_share'>> = {
  op: 'handmade_share',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'patch'], 'how shared copies show the cover');
    const book = bookOf(doc);
    if (!isObject(op.patch) || !Object.keys(op.patch).length) throw bad('Nothing to change.');
    onlyKeys(op.patch, SHARE_PATCH_KEYS, 'whether shared copies hide the artist’s name, and the box over it');
    const patch: SharePatch = {};
    if (op.patch.hideByline !== undefined) {
      if (typeof op.patch.hideByline !== 'boolean') throw bad('Say whether shared copies hide the artist’s name.');
      patch.hideByline = op.patch.hideByline;
    }
    if (op.patch.noNameFor === null) patch.noNameFor = null;
    else if (op.patch.noNameFor !== undefined) patch.noNameFor = photoIdArg(doc, op.patch.noNameFor);
    if (op.patch.box === null) patch.box = null;
    else if (op.patch.box !== undefined) {
      patch.box = boxArg(op.patch.box, 'the name');
      // The photo the box is on: the cover there is now, or (an Undo) the photo it was drawn on. A child's cover whose
      // photo left the book has none: the box is kept with the cover image alone.
      if (op.patch.boxFor !== undefined) patch.boxFor = photoIdArg(doc, op.patch.boxFor);
      else if (!book.coverPhotoId && !isHandmadeCover(doc)) throw bad('Choose the cover photo first.');
      // The cover image it was drawn on: the comic's cover now, or (an Undo) one the cover has shown.
      if (op.patch.boxOn !== undefined) {
        const on = op.patch.boxOn;
        const known = [doc.cover?.render?.asset?.path, ...(doc.cover?.render?.history ?? []).map((h) => h?.path)];
        if (typeof on !== 'string' || !on || on.length > BOX_ON_MAX || !known.includes(on)) throw bad('Draw the box over the name on the cover.');
        patch.boxOn = on;
      } else if (!doc.cover?.render?.asset?.path) throw bad('The cover isn’t straight yet.');
    }
    if ((op.patch.boxFor !== undefined || op.patch.boxOn !== undefined) && patch.box === undefined) throw bad('Draw the box over the name.');
    return { op: 'handmade_share', patch };
  }
};

export const HANDMADE_SANITIZERS: OpSanitizer[] = [order, role, recipe, line, choices, gap, figure, pick, pilot, share] as unknown as OpSanitizer[];
