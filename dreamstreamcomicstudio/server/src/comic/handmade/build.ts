// The cast and the look of a handmade book from the child's own drawings (action handmade_build): free, software only.
// No model and no image client anywhere here (a test runs it with an image client that throws).
//
//   Board       the cleaned cover with the notebook's rules and paper turned white and the title and by-line boxes
//               whitened (the artist's name never reaches an image model), cropped to the drawing plus 4 %: the style
//               board, set the same way as "Set as style board". A book with no drawings on its cover takes its look
//               from a drawing the family snapped for it (a pick of kind 'look').
//   Cast        each figure the family named is cropped (its box plus 8 %, rules removed, on white, 3:4), upscaled with
//               lanczos to at least 512 px, added to that character's photos (subject artwork, full body, import) and
//               adopted as their sheet with render_use: origin adopted, no spec hash, so no sheet is ever drawn or quoted
//               for them (Character.artSource 'artwork'). Picks (a figure on another page, a drawing snapped) the same.
//               People found only in the words become support characters with a look from the story's own words;
//               things drawn on the cover that the story names become props. Someone whose drawing went to another
//               name gives it back: their sheet is out of date (drawn the way the cover draws people when asked).
//   Look        two style references (how the artist draws people, how they colour), the handmade look written with the
//               measured hand (locked, on ruled paper); on the first build, pages 3:4 with overlay lettering in the
//               notebook look. A look, a page shape or lettering the family picked since is theirs: never undone.
//
// It runs when the words are confirmed, when the cast changes and when a photo a pick uses is straight; it skips when
// nothing it reads changed. One build at a time per comic (a chain): a build whose inputs changed while it worked is
// made again from the doc as it is now, so it never commits what it worked out from an older doc. The board and the
// style references are made again only when what they are cut from changes (BookBuild.boardKey), so naming a figure
// never marks a drawn page out of date. Logs carry counts and milliseconds only.

import sharp from 'sharp';
import { newId, type AssetRef, type Character, type CharacterLook, type ComicDoc, type RefAsset } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp, type StudioAction } from '../../../../shared/comic/ops.js';
import { currentFlat, photoById } from '../../../../shared/comic/handmade/book.js';
import { boardOf, cropFigure, drawingBounds } from '../../../../shared/comic/handmade/board.js';
import { bylineBoxOf } from '../../../../shared/comic/handmade/publicCover.js';
import { castPlanOf, type CastEntry } from '../../../../shared/comic/handmade/cast.js';
import { measureHand } from '../../../../shared/comic/handmade/fingerprint.js';
import type { Rgba } from '../../../../shared/comic/handmade/image.js';
import { measurePaper } from '../../../../shared/comic/handmade/paper.js';
import { wordsChangedSinceConfirm } from '../../../../shared/comic/handmade/planQuote.js';
import { hash16 } from '../../../../shared/comic/handmade/reading.js';
import { buildSource, sourceHashOf } from '../../../../shared/comic/handmade/source.js';
import { familyPickedLook, handmadeStyle, notebookLettering } from '../../../../shared/comic/handmade/style.js';
import type { Box1000, HandFingerprint, HandmadeBook, HandmadePick, PaperSpec } from '../../../../shared/comic/handmade/types.js';
import { HANDMADE_PRESET_ID } from '../../../../shared/comic/stylePresets.js';
import { logger } from '../../lib/logger.js';
import { withSharpSlot } from '../imageMeasure.js';
import type { RunActionOptions, StartedAction } from '../jobs.js';
import { StudioError, type StudioContext } from '../types.js';
import { decodeRgba, FLAT_EDGE } from './flatten.js';

type BuildAction = Extract<StudioAction, { type: 'handmade_build' }>;

const finished = (outcome: StartedAction['outcome']): StartedAction => ({ outcome, done: Promise.resolve() });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Lets other requests run between the heavy steps (a 2048 px cover is decoded, measured and cut here). */
const yieldTick = () => new Promise<void>((resolve) => setImmediate(resolve));

/** The note every adopted drawing carries (the image model reads it in the legend). */
export const ARTWORK_NOTE = "the artist's own drawing; keep these proportions";
export const LINEWORK_NOTE = 'how the artist draws people';
export const COLOR_NOTE = 'how the artist colours';
/** The short edge a crop is upscaled to, at least. */
export const CROP_MIN_EDGE = 512;
/** The label of the activity line a build shows ("Getting the cast ready…" on the bench). */
export const BUILD_ACTIVITY = 'Getting the cast ready';
/** Times a build starts over when its inputs changed while it worked, before it waits for the next one. */
const BUILD_ATTEMPTS = 3;

const bytesOf = (dataUrl: string): Buffer => {
  const m = /^data:[^;,]+;base64,(.*)$/s.exec(dataUrl || '');
  if (!m) throw new StudioError('NOT_FOUND', 'That photo is missing from storage.', { status: 404 });
  return Buffer.from(m[1], 'base64');
};

/** A crop as a metadata-free WebP, upscaled with lanczos so its short edge is at least CROP_MIN_EDGE. */
export const encodeCrop = (img: Rgba, minEdge = CROP_MIN_EDGE): Promise<{ buffer: Buffer; w: number; h: number }> =>
  withSharpSlot(async () => {
    const scale = Math.max(1, minEdge / Math.max(1, Math.min(img.w, img.h)));
    const w = Math.round(img.w * scale);
    const h = Math.round(img.h * scale);
    const buffer = await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.w, height: img.h, channels: 4 } })
      .resize({ width: w, height: h, kernel: 'lanczos3', fit: 'fill' })
      .removeAlpha()
      .webp({ quality: 92, effort: 4 })
      .toBuffer();
    return { buffer, w, h };
  });

/** The drawing the look comes from: a pick of kind 'look' (the family's snapped drawing), the latest one with a flat. */
const lookPickOf = (book: HandmadeBook): HandmadePick | undefined =>
  [...(book.picks ?? [])].reverse().find((p) => p.kind === 'look' && !!currentFlat(photoById(book, p.photoId)));

/** Where the look is cut from: the cover when the child drew on it, else a drawing snapped for the look; or nothing. */
const lookSourceOf = (book: HandmadeBook): { flat: AssetRef; cover: boolean; photoId: string } | null => {
  const coverFlat = currentFlat(photoById(book, book.coverPhotoId));
  const drawn = (book.cover?.figures.length ?? 0) + (book.cover?.objects.length ?? 0) > 0;
  if (coverFlat && drawn && book.coverPhotoId) return { flat: coverFlat, cover: true, photoId: book.coverPhotoId };
  const pick = lookPickOf(book);
  const flat = pick ? currentFlat(photoById(book, pick.photoId)) : undefined;
  if (pick && flat) return { flat, cover: false, photoId: pick.photoId };
  // The photos of the book were removed: a look taken from a snapped drawing stays as it was made (its photo is gone).
  if (book.photosRemovedAt && book.build?.board) return null;
  // A cover with nothing read on it still gives the hand (its marker and crayons), never a board.
  return coverFlat && book.coverPhotoId ? { flat: coverFlat, cover: true, photoId: book.coverPhotoId } : null;
};

/** The cover's writing, whitened out of the board and every crop: the title and the box over the artist's name (the
 *  family's own box when they drew or moved one, so a name the reading missed never reaches an image model). */
const writingOf = (book: HandmadeBook): Box1000[] => [book.cover?.title?.box, bylineBoxOf(book), book.cover?.byline?.box].filter((b, i, all): b is Box1000 => !!b && all.findIndex((o) => JSON.stringify(o) === JSON.stringify(b)) === i);

/** What the board, the style references and the measured hand are made from: unchanged, the build keeps them. */
export const boardKeyOf = (book: HandmadeBook): string => {
  const look = lookSourceOf(book);
  return hash16(
    JSON.stringify([
      look?.flat.path ?? '',
      look?.cover ? book.paper ?? null : null,
      look?.cover ? writingOf(book) : [],
      look?.cover ? (book.cover?.figures ?? []).map((f) => f.box) : [],
      look?.cover ? (book.cover?.objects ?? []).map((o) => o.box) : []
    ])
  ).slice(0, 32);
};

/** What the build reads: when this changes, it runs again. */
export const buildHashOf = (doc: ComicDoc, book: HandmadeBook): string => {
  const cover = photoById(book, book.coverPhotoId);
  const flatPath = (id: string) => currentFlat(photoById(book, id))?.path ?? '';
  return hash16(
    JSON.stringify([
      cover ? currentFlat(cover)?.path ?? '' : '',
      (book.cover?.figures ?? []).map((f) => [f.id, f.box, f.characterId ?? '', f.cropPath ?? '']),
      (book.cover?.objects ?? []).map((o) => [o.id, o.box, o.name]),
      (book.picks ?? []).map((p) => [p.id, flatPath(p.photoId), p.box, p.kind, p.characterId ?? '', p.cropPath ?? '']),
      (book.names ?? []).map((n) => n.id),
      book.text?.narratorId ?? '',
      sourceHashOf(buildSource(book)),
      doc.style.presetId ?? '',
      doc.style.status,
      doc.style.board?.path ?? '',
      doc.cast.map((c) => [c.id, c.artSource ?? '', c.sheet.asset?.path ?? '', c.sheet.status])
    ])
  ).slice(0, 32);
};

const unionBox = (boxes: Box1000[]): Box1000 | null => {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b[0]));
  const y0 = Math.min(...boxes.map((b) => b[1]));
  const x1 = Math.max(...boxes.map((b) => b[0] + b[2]));
  const y1 = Math.max(...boxes.map((b) => b[1] + b[3]));
  return [x0, y0, x1 - x0, y1 - y0];
};

/** Look fields the character does not have yet (the family's edits always win). */
const missingLook = (c: Character | undefined, look: CharacterLook): Partial<CharacterLook> | null => {
  const out: Partial<CharacterLook> = {};
  for (const [k, v] of Object.entries(look) as [keyof CharacterLook, string | undefined][]) {
    if (typeof v !== 'string' || !v.trim()) continue;
    const cur = c?.look?.[k];
    if (!cur || !String(cur).trim()) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
};

/** The look fields a character took from a figure's reading and still has as they were (they go with the figure). */
const lookFrom = (c: Character, figureLook: Partial<CharacterLook> | undefined): Record<string, null> | null => {
  if (!figureLook) return null;
  const out: Record<string, null> = {};
  for (const [k, v] of Object.entries(figureLook)) if (k !== 'summary' && typeof v === 'string' && v.trim() && c.look[k as keyof CharacterLook] === v) out[k] = null;
  return Object.keys(out).length ? out : null;
};

/** One build at a time per comic: the next waits for the one before it and reads the doc that one left. */
const chains = new WeakMap<object, Promise<unknown>>();

/** A crop already saved by this build (a build that starts over reuses it instead of storing it again). */
interface SavedCache {
  refs: Map<string, RefAsset>;
  paths: string[];
}

/**
 * Runs the build now (after any build still running for this comic). `force` builds even when nothing changed. Returns
 * what it did, in words; throws only for a book that cannot be built at all.
 */
export function buildHandmadeCast(ctx: StudioContext, opts: { origin?: RunActionOptions['origin']; force?: boolean } = {}): Promise<{ status: 'done' | 'nothing'; message: string; made: number }> {
  const prev = chains.get(ctx.session) ?? Promise.resolve();
  const run = prev.then(
    () => buildSerialized(ctx, opts),
    () => buildSerialized(ctx, opts)
  );
  chains.set(
    ctx.session,
    run.catch(() => undefined)
  );
  return run;
}

async function buildSerialized(ctx: StudioContext, opts: { origin?: RunActionOptions['origin']; force?: boolean }): Promise<{ status: 'done' | 'nothing'; message: string; made: number }> {
  const started = Date.now();
  const cache: SavedCache = { refs: new Map(), paths: [] };
  for (let attempt = 1; ; attempt += 1) {
    const out = await buildOnce(ctx, opts, cache, attempt >= BUILD_ATTEMPTS);
    if (out.status !== 'again') {
      logger.info('comic_handmade_build', { projectId: ctx.projectId, ms: Date.now() - started, attempts: attempt, crops: out.made, status: out.status });
      return { status: out.status, message: out.message, made: out.made };
    }
  }
}

async function buildOnce(
  ctx: StudioContext,
  opts: { origin?: RunActionOptions['origin']; force?: boolean },
  cache: SavedCache,
  last: boolean
): Promise<{ status: 'done' | 'nothing' | 'again'; message: string; made: number }> {
  // The doc this build works from: if what it reads changes before the commit, it starts over from the new doc.
  const doc = ctx.session.doc;
  const book = doc.handmade;
  if (!book) throw new StudioError('NOT_FOUND', 'This comic has no handmade book.', { status: 404 });
  if (!book.text?.confirmedAt) throw new StudioError('NOT_READY', 'Confirm the words first: the cast comes from the people in them.', { status: 409 });
  if (wordsChangedSinceConfirm(book)) throw new StudioError('NOT_READY', 'Confirm the words again first: the cast comes from the words you confirm.', { status: 409 });
  const inputs = buildHashOf(doc, book);
  if (!opts.force && book.build?.hash === inputs) return { status: 'nothing', message: 'The cast and the look are up to date.', made: 0 };

  const src = buildSource(book);
  const plan = castPlanOf(doc, book, src);
  const coverFlat = currentFlat(photoById(book, book.coverPhotoId));
  const writing = writingOf(book);
  const now = Date.now();

  const save = async (img: Rgba, from: AssetRef, extra: Partial<RefAsset>, key: string): Promise<RefAsset> => {
    const hit = cache.refs.get(key);
    if (hit) return hit;
    const enc = await encodeCrop(img);
    const stored = await ctx.assets.saveRef({ userId: ctx.userId, projectId: ctx.projectId, encoded: { buffer: enc.buffer, mime: 'image/webp', w: enc.w, h: enc.h, bytes: enc.buffer.byteLength } });
    cache.paths.push(stored.path, ...(stored.variants ?? []).map((v) => v.path));
    const ref: RefAsset = {
      path: stored.path,
      w: enc.w,
      h: enc.h,
      source: 'derived',
      at: now,
      derivedFrom: from.path,
      ...(stored.variants?.length ? { variants: stored.variants } : {}),
      ...(from.safety ? { safety: from.safety } : {}),
      ...extra
    };
    cache.refs.set(key, ref);
    return ref;
  };

  // The pages the crops come from, decoded once each (and the paper measured on each inside page).
  const decoded = new Map<string, Rgba>();
  const pageImage = async (flat: AssetRef): Promise<Rgba> => {
    const hit = decoded.get(flat.path);
    if (hit) return hit;
    const img = await decodeRgba(bytesOf(await ctx.assets.loadDataUrl(flat.path)), FLAT_EDGE);
    decoded.set(flat.path, img);
    await yieldTick();
    return img;
  };
  const papers = new Map<string, PaperSpec>();
  const paperOf = (path: string, img: Rgba): PaperSpec => {
    const hit = papers.get(path);
    if (hit) return hit;
    const found = measurePaper(img);
    papers.set(path, found);
    return found;
  };

  const ops: DocOp[] = [];
  let hand: HandFingerprint | undefined = book.hand;
  let boardPath = book.build?.board;
  const figureCrops: Record<string, string | null> = {};
  const pickCrops: Record<string, string | null> = {};
  let made = 0;

  // 1. The hand, the board and the style references: kept when what they are cut from did not change.
  const look = lookSourceOf(book);
  const boardKey = boardKeyOf(book);
  const figures = book.cover?.figures ?? [];
  const objects = book.cover?.objects ?? [];
  const drawnLook = !!look && (!look.cover || figures.length + objects.length > 0);
  const theirs = familyPickedLook(doc, book);
  const boardKept = book.build?.boardKey === boardKey && typeof book.hand?.strokeW === 'number';
  const boardLive = !!boardPath && doc.style.board?.path === boardPath;
  // A board the family set themselves ("Set as style board") is theirs too.
  const boardTheirs = !!boardPath && !!doc.style.board && doc.style.board.path !== boardPath;
  // The board is made again only when what it is cut from changed or it is gone, and never over the family's own.
  const boardDue = drawnLook && !theirs && !boardTheirs && !(boardKept && boardLive);
  let lookChanged = false;
  if (look && (!boardKept || boardDue)) {
    const img = await pageImage(look.flat);
    const lookWriting = look.cover ? writing : [];
    const paper = look.cover ? book.paper : paperOf(look.flat.path, img);
    if (!boardKept) {
      hand = await measureHand(img, { exclude: lookWriting, tick: yieldTick, ...(book.hand?.palette?.length && look.cover ? { palette: book.hand.palette } : {}) });
      await yieldTick();
    }
    if (boardDue) {
      const board = boardOf(img, { paper, writing: lookWriting });
      await yieldTick();
      const ref = await save(board.image, look.flat, {}, `board:${boardKey}`);
      boardPath = ref.path;
      const { label: _l, note: _n, subject: _s, addedBy: _a, ...asset } = ref;
      void _l;
      void _n;
      void _s;
      void _a;
      ops.push({ op: 'style', patch: { board: asset as AssetRef } });
      lookChanged = true;
      made += 1;
      // How the artist draws people and how they colour: at most two references, replacing the build's last ones.
      const old = doc.style.refs.filter((r) => r.addedBy === 'import' && (r.note === LINEWORK_NOTE || r.note === COLOR_NOTE));
      for (const r of old) ops.push({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path });
      const people = look.cover ? unionBox(figures.map((f) => f.box)) : drawingBounds(img);
      const things = look.cover ? unionBox(objects.map((o) => o.box)) ?? people : null;
      if (people) {
        const ref = await save(cropFigure(img, people, { paper, writing: lookWriting }), look.flat, { label: 'linework', note: LINEWORK_NOTE, subject: 'artwork', addedBy: 'import' }, `linework:${boardKey}`);
        ops.push({ op: 'ref_add', owner: { kind: 'style' }, ref });
        await yieldTick();
      }
      if (things) {
        const ref = await save(cropFigure(img, things, { paper, writing: lookWriting }), look.flat, { label: 'color', note: COLOR_NOTE, subject: 'artwork', addedBy: 'import' }, `color:${boardKey}`);
        ops.push({ op: 'ref_add', owner: { kind: 'style' }, ref });
        await yieldTick();
      }
    }
  }

  // 2. The cast.
  const castNow = new Map(doc.cast.map((c) => [c.id, c]));
  const adopted = new Set<string>();
  for (const entry of plan) {
    const c = castNow.get(entry.characterId);
    if (!c) {
      ops.push({
        op: 'character',
        id: entry.characterId,
        patch: {
          name: entry.name,
          tier: entry.fromWords || entry.kind === 'object' ? 'support' : 'lead',
          ...(entry.kind !== 'person' ? { kind: entry.kind } : {}),
          look: { ...entry.look, summary: entry.look.summary || (entry.fromWords ? 'Drawn the way the cover draws people.' : `${entry.name}, as drawn by the artist.`) },
          refs: []
        }
      });
    } else {
      const fill = missingLook(c, entry.look);
      if (fill) ops.push({ op: 'character', id: c.id, patch: { look: fill as CharacterLook } });
    }
    const crop = await cropOf(entry);
    if (!crop) continue;
    adopted.add(entry.characterId);
    if (entry.drawing.from === 'cover') figureCrops[entry.drawing.figure.id] = crop;
    else if (entry.drawing.from === 'pick') pickCrops[entry.drawing.pick.id] = crop;
  }

  async function cropOf(entry: CastEntry): Promise<string | null> {
    const d = entry.drawing;
    if (d.from === 'words') return null;
    const onCover = d.from === 'cover' || d.pick.photoId === book!.coverPhotoId;
    const flat = d.from === 'cover' ? coverFlat : currentFlat(photoById(book, d.pick.photoId));
    const c = castNow.get(entry.characterId);
    const prev = d.from === 'cover' ? d.figure.cropPath : d.pick.cropPath;
    // The same crop is still theirs: nothing to cut again (even when its page's photo was removed since).
    if (prev && c?.refs.some((r) => r.path === prev) && c.sheet.asset?.path === prev && c.artSource === 'artwork') return prev;
    if (!flat) return null;
    const img = await pageImage(flat);
    const box = d.from === 'cover' ? d.figure.box : d.pick.box;
    // The notebook's rules come out of every crop: the cover's paper on the cover, each inside page's own elsewhere.
    const paper = onCover ? book!.paper : paperOf(flat.path, img);
    const piece = cropFigure(img, box, { paper, writing: d.from === 'cover' ? writing : [] });
    const ref = await save(piece, flat, { label: 'full_body', subject: 'artwork', addedBy: 'import', note: ARTWORK_NOTE }, `crop:${flat.path}:${box.join(',')}`);
    await yieldTick();
    // The drawing this character had from the build before goes (the new one replaces it).
    for (const r of c?.refs ?? []) if (r.addedBy === 'import' && r.subject === 'artwork' && r.note === ARTWORK_NOTE && r.path !== ref.path) ops.push({ op: 'ref_remove', owner: { kind: 'character', id: entry.characterId }, path: r.path });
    if (!c?.refs.some((r) => r.path === ref.path)) ops.push({ op: 'ref_add', owner: { kind: 'character', id: entry.characterId }, ref, index: 0 });
    ops.push({ op: 'render_use', target: { kind: 'sheet', id: entry.characterId }, path: ref.path, at: now });
    ops.push({ op: 'character', id: entry.characterId, patch: { artSource: 'artwork' } });
    made += 1;
    return ref.path;
  }

  // Someone whose drawing went to another name (or to nobody) gives it back: the crop leaves their photos, their sheet
  // is out of date (it was that drawing), and the look fields they took from that figure go with it.
  for (const c of doc.cast) {
    if (c.artSource !== 'artwork' || adopted.has(c.id)) continue;
    const crops = c.refs.filter((r) => r.addedBy === 'import' && r.subject === 'artwork' && r.note === ARTWORK_NOTE);
    for (const r of crops) ops.push({ op: 'ref_remove', owner: { kind: 'character', id: c.id }, path: r.path });
    const was = figures.find((f) => f.cropPath && crops.some((r) => r.path === f.cropPath));
    const looks = lookFrom(c, was?.look);
    ops.push({ op: 'character', id: c.id, patch: { artSource: null as unknown as undefined, ...(looks ? { look: looks as unknown as CharacterLook } : {}) } });
    if (c.sheet.asset && crops.some((r) => r.path === c.sheet.asset!.path)) ops.push({ op: 'render', target: { kind: 'sheet', id: c.id }, patch: { status: 'stale' } });
  }
  for (const f of figures) if (!(f.id in figureCrops) && f.cropPath) figureCrops[f.id] = null;
  for (const p of book.picks ?? []) if (!(p.id in pickCrops) && p.cropPath) pickCrops[p.id] = null;

  // 3. The look, and on the first build the format and the lettering (a later pick of the family's is theirs).
  const first = !book.build;
  if (drawnLook && !theirs && (lookChanged || doc.style.presetId !== HANDMADE_PRESET_ID)) ops.push({ op: 'style', patch: handmadeStyle(hand) });
  if (first && (doc.format.pageAspect !== '3:4' || doc.format.lettering !== 'overlay')) ops.push({ op: 'format', patch: { pageAspect: '3:4', lettering: 'overlay' } });
  const ls = doc.letterStyle;
  if (!ls || ls.presetId === 'notebook' || (first && ls.presetId === 'classic' && ls.auto !== false && !ls.base && !ls.kinds)) {
    const want = notebookLettering(hand?.strokeW);
    if (ls?.presetId !== 'notebook' || JSON.stringify(ls.kinds ?? {}) !== JSON.stringify(want.kinds)) ops.push({ op: 'letter_style', patch: { presetId: 'notebook', kinds: want.kinds } });
  }

  const built: Extract<DocOp, { op: 'handmade_built' }> = {
    op: 'handmade_built',
    ...(Object.keys(figureCrops).length ? { figures: figureCrops } : {}),
    ...(Object.keys(pickCrops).length ? { picks: pickCrops } : {}),
    ...(hand ? { hand } : {}),
    build: { at: now, hash: '', ...(boardPath ? { board: boardPath } : {}), ...(look ? { boardKey } : {}) }
  };
  // What the build read changed while it worked (a name tapped, a box moved): start over from the doc as it is now.
  const live = ctx.session.doc;
  if (!live.handmade || buildHashOf(live, live.handmade) !== inputs) {
    if (!last) return { status: 'again', message: '', made: 0 };
    // Still changing after a few tries: nothing is committed; the next change starts the next build.
    logger.info('comic_handmade_build_busy', { projectId: ctx.projectId });
    dropUnused(ctx, cache, new Set());
    return { status: 'nothing', message: 'The cast is still changing: it will be ready after the next change.', made: 0 };
  }
  // The hash of what this build produces from the doc it read (its own changes included), so the next build with
  // nothing new skips.
  const result = applyOps(doc, [...ops, built]);
  if (result.handmade) built.build.hash = buildHashOf(result, result.handmade);
  ops.push(built);
  ctx.session.commit(ops, { origin: opts.origin === 'director' ? 'director' : 'job', label: 'Make the cast from the drawings' });
  const used = new Set(collectUsed(ops));
  const saved = cache.paths.filter((p) => used.has(p));
  if (saved.length) void ctx.publishUrls(saved).catch(() => undefined);
  dropUnused(ctx, cache, used);
  const drawnCast = plan.filter((e) => e.drawing.from !== 'words').length;
  const fromWords = plan.filter((e) => e.drawing.from === 'words').length;
  const parts = [drawnCast ? `${plural(drawnCast, 'drawing')} used exactly as drawn` : '', fromWords ? `${plural(fromWords, 'person', 'people')} drawn the way the cover draws people` : ''].filter(Boolean);
  return { status: 'done', message: parts.length ? `The cast is ready: ${parts.join(', ')}.` : 'The look is ready.', made };
}

/** Crops a build stored and then did not use (it started over from a newer doc) leave storage. */
const dropUnused = (ctx: StudioContext, cache: SavedCache, used: ReadonlySet<string>) => {
  const unused = cache.paths.filter((p) => !used.has(p));
  if (unused.length) void ctx.assets.remove(unused).catch(() => undefined);
};

/** The asset paths a build's ops reference (what is published). */
const collectUsed = (ops: DocOp[]): string[] =>
  ops.flatMap((op) => {
    if (op.op === 'ref_add') return [op.ref.path, ...(op.ref.variants ?? []).map((v) => v.path)];
    if (op.op === 'style' && op.patch.board) return [op.patch.board.path, ...(op.patch.board.variants ?? []).map((v) => v.path)];
    return [];
  });

/**
 * The build as background work of another step (the words confirmed, a pick's photo straight): the same "Getting the
 * cast ready" line on the bench, and a failure only logged (Cast & look offers to try again).
 */
export async function buildInBackground(ctx: StudioContext, origin: RunActionOptions['origin'], why: string): Promise<void> {
  const id = newId('act');
  ctx.session.emit({ type: 'activity', id, label: BUILD_ACTIVITY, phase: 'start', cost: 'free' });
  let ok = true;
  try {
    await buildHandmadeCast(ctx, { origin });
  } catch (err) {
    ok = false;
    logger.warn('comic_handmade_build_background_failed', { projectId: ctx.projectId, why, code: (err as StudioError)?.code });
  } finally {
    ctx.session.emit({ type: 'activity', id, label: BUILD_ACTIVITY, phase: 'end', ok, cost: 'free' });
  }
}

export async function runHandmadeBuild(ctx: StudioContext, _action: BuildAction, opts?: RunActionOptions): Promise<StartedAction> {
  const id = newId('act');
  ctx.session.emit({ type: 'activity', id, label: BUILD_ACTIVITY, phase: 'start', cost: 'free' });
  try {
    const out = await buildHandmadeCast(ctx, { origin: opts?.origin });
    ctx.session.emit({ type: 'activity', id, label: BUILD_ACTIVITY, phase: 'end', ok: true, cost: 'free' });
    return finished(out.status === 'nothing' ? { status: 'nothing', message: out.message, nextSteps: [] } : { status: 'done', message: out.message });
  } catch (err) {
    ctx.session.emit({ type: 'activity', id, label: BUILD_ACTIVITY, phase: 'end', ok: false, cost: 'free' });
    if (err instanceof StudioError && err.status < 500) throw err;
    logger.warn('comic_handmade_build_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return finished({ status: 'blocked', message: 'Couldn’t get the cast ready just now. Try again in a moment.', code: 'INTERNAL' });
  }
}
