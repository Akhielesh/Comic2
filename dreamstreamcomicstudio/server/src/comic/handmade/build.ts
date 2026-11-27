// The cast and the look of a handmade book from the child's own drawings (action handmade_build): free, software only.
// No model and no image client anywhere here (a test runs it with an image client that throws).
//
//   Board       the cleaned cover with the notebook's rules and paper turned white and the title and by-line boxes
//               whitened (the artist's name never reaches an image model), cropped to the drawing plus 4 %: the style
//               board, set the same way as "Set as style board".
//   Cast        each figure the family named is cropped (its box plus 8 %, rules removed, on white, 3:4), upscaled with
//               lanczos to at least 512 px, added to that character's photos (subject artwork, full body, import) and
//               adopted as their sheet with render_use: origin adopted, no spec hash, so no sheet is ever drawn or quoted
//               for them (Character.artSource 'artwork'). Picks (a figure on another page, a drawing snapped) the same.
//               People found only in the words become support characters with a look from the story's own words;
//               things drawn on the cover that the story names become props.
//   Look        two style references (how the artist draws people, how they colour), the handmade look written with the
//               measured hand (locked, on ruled paper), pages 3:4 with overlay lettering in the notebook look.
//
// It runs when the words are confirmed and again when the cast changes; it skips when nothing it reads changed.
// Logs carry counts and milliseconds only.

import sharp from 'sharp';
import { newId, type AssetRef, type Character, type CharacterLook, type ComicDoc, type RefAsset } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp, type StudioAction } from '../../../../shared/comic/ops.js';
import { currentFlat, photoById } from '../../../../shared/comic/handmade/book.js';
import { boardOf, cropFigure } from '../../../../shared/comic/handmade/board.js';
import { castPlanOf, type CastEntry } from '../../../../shared/comic/handmade/cast.js';
import { measureHand } from '../../../../shared/comic/handmade/fingerprint.js';
import type { Rgba } from '../../../../shared/comic/handmade/image.js';
import { hash16 } from '../../../../shared/comic/handmade/reading.js';
import { buildSource, sourceHashOf } from '../../../../shared/comic/handmade/source.js';
import { handmadeStyle, notebookLettering } from '../../../../shared/comic/handmade/style.js';
import type { Box1000, HandFingerprint, HandmadeBook } from '../../../../shared/comic/handmade/types.js';
import { HANDMADE_PRESET_ID } from '../../../../shared/comic/stylePresets.js';
import { logger } from '../../lib/logger.js';
import { withSharpSlot } from '../imageMeasure.js';
import type { RunActionOptions, StartedAction } from '../jobs.js';
import { StudioError, type StudioContext } from '../types.js';
import { decodeRgba, FLAT_EDGE } from './flatten.js';

type BuildAction = Extract<StudioAction, { type: 'handmade_build' }>;

const finished = (outcome: StartedAction['outcome']): StartedAction => ({ outcome, done: Promise.resolve() });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The note every adopted drawing carries (the image model reads it in the legend). */
export const ARTWORK_NOTE = "the artist's own drawing; keep these proportions";
export const LINEWORK_NOTE = 'how the artist draws people';
export const COLOR_NOTE = 'how the artist colours';
/** The short edge a crop is upscaled to, at least. */
export const CROP_MIN_EDGE = 512;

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

/** What the build reads: when this changes, it runs again. */
export const buildHashOf = (doc: ComicDoc, book: HandmadeBook): string => {
  const cover = photoById(book, book.coverPhotoId);
  const flatPath = (id: string) => currentFlat(photoById(book, id))?.path ?? '';
  return hash16(
    JSON.stringify([
      cover ? currentFlat(cover)?.path ?? '' : '',
      (book.cover?.figures ?? []).map((f) => [f.id, f.box, f.characterId ?? '', f.cropPath ?? '']),
      (book.cover?.objects ?? []).map((o) => [o.id, o.box, o.name]),
      (book.picks ?? []).map((p) => [p.id, flatPath(p.photoId), p.box, p.characterId ?? '', p.cropPath ?? '']),
      (book.names ?? []).map((n) => n.id),
      book.text?.narratorId ?? '',
      sourceHashOf(buildSource(book)),
      doc.style.presetId ?? '',
      doc.cast.map((c) => [c.id, c.artSource ?? '', c.sheet.asset?.path ?? ''])
    ])
  ).slice(0, 32);
};

/** The style is the family's own pick (another look, locked): the build leaves it as it is. */
export const familyPickedLook = (doc: ComicDoc): boolean => doc.style.status === 'locked' && !!doc.style.presetId && doc.style.presetId !== HANDMADE_PRESET_ID;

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

interface Saved {
  ref: RefAsset;
}

/**
 * Runs the build now. `force` builds even when nothing changed. Returns what it did, in words; throws only for a book
 * that cannot be built at all.
 */
export async function buildHandmadeCast(ctx: StudioContext, opts: { origin?: RunActionOptions['origin']; force?: boolean } = {}): Promise<{ status: 'done' | 'nothing'; message: string; made: number }> {
  const started = Date.now();
  const doc = ctx.session.doc;
  const book = doc.handmade;
  if (!book) throw new StudioError('NOT_FOUND', 'This comic has no handmade book.', { status: 404 });
  if (!book.text?.confirmedAt) throw new StudioError('NOT_READY', 'Confirm the words first: the cast comes from the people in them.', { status: 409 });
  const hash = buildHashOf(doc, book);
  if (!opts.force && book.build?.hash === hash) return { status: 'nothing', message: 'The cast and the look are up to date.', made: 0 };

  const src = buildSource(book);
  const plan = castPlanOf(doc, book, src);
  const coverPhoto = photoById(book, book.coverPhotoId);
  const coverFlat = currentFlat(coverPhoto);
  const writing = [book.cover?.title?.box, book.cover?.byline?.box].filter((b): b is Box1000 => !!b);
  const now = Date.now();
  const saved: string[] = [];

  const save = async (img: Rgba, from: AssetRef, extra: Partial<RefAsset>): Promise<Saved> => {
    const enc = await encodeCrop(img);
    const stored = await ctx.assets.saveRef({ userId: ctx.userId, projectId: ctx.projectId, encoded: { buffer: enc.buffer, mime: 'image/webp', w: enc.w, h: enc.h, bytes: enc.buffer.byteLength } });
    saved.push(stored.path, ...(stored.variants ?? []).map((v) => v.path));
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
    return { ref };
  };

  // The pages the crops come from, decoded once each.
  const decoded = new Map<string, Rgba>();
  const pageImage = async (flat: AssetRef): Promise<Rgba> => {
    const hit = decoded.get(flat.path);
    if (hit) return hit;
    const img = await decodeRgba(bytesOf(await ctx.assets.loadDataUrl(flat.path)), FLAT_EDGE);
    decoded.set(flat.path, img);
    return img;
  };

  const ops: DocOp[] = [];
  let hand: HandFingerprint | undefined = book.hand;
  let boardPath = book.build?.board;
  const figureCrops: Record<string, string | null> = {};
  const pickCrops: Record<string, string | null> = {};
  let made = 0;

  // 1. The hand, the board and the style references, from the cover.
  const figures = book.cover?.figures ?? [];
  const objects = book.cover?.objects ?? [];
  const drawn = figures.length + objects.length > 0;
  if (coverFlat) {
    const img = await pageImage(coverFlat);
    hand = await measureHand(img, { exclude: writing, ...(book.hand?.palette?.length ? { palette: book.hand.palette } : {}) });
    if (drawn && !familyPickedLook(doc)) {
      const board = boardOf(img, { paper: book.paper, writing });
      const out = await save(board.image, coverFlat, {});
      boardPath = out.ref.path;
      const { label: _l, note: _n, subject: _s, addedBy: _a, ...asset } = out.ref;
      void _l;
      void _n;
      void _s;
      void _a;
      ops.push({ op: 'style', patch: { board: asset as AssetRef } });
      made += 1;
      // How the artist draws people and how they colour: at most two references, replacing the build's last ones.
      const old = doc.style.refs.filter((r) => r.addedBy === 'import' && (r.note === LINEWORK_NOTE || r.note === COLOR_NOTE));
      for (const r of old) ops.push({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path });
      const people = unionBox(figures.map((f) => f.box));
      const things = unionBox(objects.map((o) => o.box)) ?? people;
      if (people) ops.push({ op: 'ref_add', owner: { kind: 'style' }, ref: (await save(cropFigure(img, people, { paper: book.paper, writing }), coverFlat, { label: 'linework', note: LINEWORK_NOTE, subject: 'artwork', addedBy: 'import' })).ref });
      if (things) ops.push({ op: 'ref_add', owner: { kind: 'style' }, ref: (await save(cropFigure(img, things, { paper: book.paper, writing }), coverFlat, { label: 'color', note: COLOR_NOTE, subject: 'artwork', addedBy: 'import' })).ref });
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
      const look = missingLook(c, entry.look);
      if (look) ops.push({ op: 'character', id: c.id, patch: { look: look as CharacterLook } });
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
    const flat = d.from === 'cover' ? coverFlat : currentFlat(photoById(book, d.pick.photoId));
    if (!flat) return null;
    const c = castNow.get(entry.characterId);
    const prev = d.from === 'cover' ? d.figure.cropPath : d.pick.cropPath;
    // The same crop is still theirs: nothing to cut again.
    if (prev && c?.refs.some((r) => r.path === prev) && c.sheet.asset?.path === prev && c.artSource === 'artwork') return prev;
    const img = await pageImage(flat);
    const box = d.from === 'cover' ? d.figure.box : d.pick.box;
    const piece = cropFigure(img, box, { paper: d.from === 'cover' || d.pick.photoId === book!.coverPhotoId ? book!.paper : undefined, writing: d.from === 'cover' ? writing : [] });
    const out = await save(piece, flat, { label: 'full_body', subject: 'artwork', addedBy: 'import', note: ARTWORK_NOTE });
    // The drawing this character had from the build before goes (the new one replaces it).
    for (const r of c?.refs ?? []) if (r.addedBy === 'import' && r.subject === 'artwork' && r.note === ARTWORK_NOTE) ops.push({ op: 'ref_remove', owner: { kind: 'character', id: entry.characterId }, path: r.path });
    ops.push({ op: 'ref_add', owner: { kind: 'character', id: entry.characterId }, ref: out.ref, index: 0 });
    ops.push({ op: 'render_use', target: { kind: 'sheet', id: entry.characterId }, path: out.ref.path, at: now });
    ops.push({ op: 'character', id: entry.characterId, patch: { artSource: 'artwork' } });
    made += 1;
    return out.ref.path;
  }

  // A character whose drawing went elsewhere is no longer the artist's drawing (their old crop leaves their photos).
  for (const c of doc.cast) {
    if (c.artSource !== 'artwork' || adopted.has(c.id)) continue;
    for (const r of c.refs) if (r.addedBy === 'import' && r.subject === 'artwork' && r.note === ARTWORK_NOTE) ops.push({ op: 'ref_remove', owner: { kind: 'character', id: c.id }, path: r.path });
    ops.push({ op: 'character', id: c.id, patch: { artSource: null as unknown as undefined } });
  }
  for (const f of figures) if (!(f.id in figureCrops) && f.cropPath) figureCrops[f.id] = null;
  for (const p of book.picks ?? []) if (!(p.id in pickCrops) && p.cropPath) pickCrops[p.id] = null;

  // 3. The look, the format and the lettering.
  if (drawn && coverFlat && !familyPickedLook(doc)) ops.push({ op: 'style', patch: handmadeStyle(hand) });
  if (doc.format.pageAspect !== '3:4' || doc.format.lettering !== 'overlay') ops.push({ op: 'format', patch: { pageAspect: '3:4', lettering: 'overlay' } });
  const ls = doc.letterStyle;
  if (!ls || ls.presetId === 'notebook' || (ls.presetId === 'classic' && ls.auto !== false && !ls.base && !ls.kinds)) {
    const want = notebookLettering(hand?.strokeW);
    if (ls?.presetId !== 'notebook' || JSON.stringify(ls.kinds ?? {}) !== JSON.stringify(want.kinds)) ops.push({ op: 'letter_style', patch: { presetId: 'notebook', kinds: want.kinds } });
  }

  const built: DocOp = {
    op: 'handmade_built',
    ...(Object.keys(figureCrops).length ? { figures: figureCrops } : {}),
    ...(Object.keys(pickCrops).length ? { picks: pickCrops } : {}),
    ...(hand ? { hand } : {}),
    build: { at: now, hash: '', ...(boardPath ? { board: boardPath } : {}) }
  };
  // The hash of what the build produces (its own changes included), so the next build with nothing new skips.
  const result = applyOps(ctx.session.doc, [...ops, built]);
  if (result.handmade) (built as Extract<DocOp, { op: 'handmade_built' }>).build.hash = buildHashOf(result, result.handmade);
  ops.push(built);
  ctx.session.commit(ops, { origin: opts.origin === 'director' ? 'director' : 'job', label: 'Make the cast from the drawings' });
  if (saved.length) void ctx.publishUrls(saved).catch(() => undefined);
  const drawnCast = plan.filter((e) => e.drawing.from !== 'words').length;
  const fromWords = plan.filter((e) => e.drawing.from === 'words').length;
  logger.info('comic_handmade_build', { projectId: ctx.projectId, ms: Date.now() - started, crops: made, drawn: drawnCast, fromWords, board: !!boardPath });
  const parts = [drawnCast ? `${plural(drawnCast, 'drawing')} used exactly as drawn` : '', fromWords ? `${plural(fromWords, 'person', 'people')} drawn the way the cover draws people` : ''].filter(Boolean);
  return { status: 'done', message: parts.length ? `The cast is ready: ${parts.join(', ')}.` : 'The look is ready.', made };
}

export async function runHandmadeBuild(ctx: StudioContext, _action: BuildAction, opts?: RunActionOptions): Promise<StartedAction> {
  const id = newId('act');
  ctx.session.emit({ type: 'activity', id, label: 'Getting the cast ready', phase: 'start', cost: 'free' });
  try {
    const out = await buildHandmadeCast(ctx, { origin: opts?.origin });
    ctx.session.emit({ type: 'activity', id, label: 'Getting the cast ready', phase: 'end', ok: true, cost: 'free' });
    return finished(out.status === 'nothing' ? { status: 'nothing', message: out.message, nextSteps: [] } : { status: 'done', message: out.message });
  } catch (err) {
    ctx.session.emit({ type: 'activity', id, label: 'Getting the cast ready', phase: 'end', ok: false, cost: 'free' });
    if (err instanceof StudioError && err.status < 500) throw err;
    logger.warn('comic_handmade_build_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return finished({ status: 'blocked', message: 'Couldn’t get the cast ready just now. Try again in a moment.', code: 'INTERNAL' });
  }
}
