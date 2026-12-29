// Drawn to the layout (LAY-2; docs/features/page-compositions.md § LAY-2): which composed pages are drawn into
// borderless cells, what those cells are, and the grown cells the guide paints. A cells page sends one PAGE LAYOUT
// GUIDE reference (light-grey cells on white paper), is drawn edge to edge into each cell, then cut to its frames exactly
// (server panelize/cells.ts measures how well the drawing followed). Pure.
//
// cellsMode(doc, page, caps) holds when all of these hold:
//   • the page has a composition (row-safe: its cells are the layout as drawn; a cells entry or a page laid out by hand
//     ('custom', LAY-3): every panel is framed);
//   • the book's lettering is overlay (balloons sit on the cut panels, never painted into the art);
//   • the book is not handmade;
//   • the locked model has an object reference slot left for the guide (never its only one, so a style sample or a
//     character keeps its slot: the prompt compiler's guide rule, prompts.ts planPageReferences);
//   • COMIC_COMPOSED_PAGES lets this person have composed pages (composedPagesOn).

import type { Box, CellEdge, CellShape, ComicDoc, Page } from '../doc.js';
import { artModeOf, CUSTOM_COMPOSITION } from '../doc.js';
import { COMPOSE_LIMITS } from '../limits.js';
import { lockOf } from '../modelLock.js';
import { resolveImageJob, type ImageModelSpec } from '../models.js';
import { drawnLayoutBoxes } from '../pageGeometry.js';
import { frameAffine } from '../panelize/space.js';
import { compositionById, isCellsEntry } from './catalog.js';
import { composedPagesOn } from './family.js';
import type { DocOp } from '../ops.js';

export { letterBoxesOn, letterBoxOf } from './letterBox.js';

/** The page job's model for this book (its lock wins; the tier picks the resolution), as the runner resolves it. */
export const pageSpecOf = (doc: ComicDoc): ImageModelSpec =>
  resolveImageJob('page', doc.settings.quality, doc.settings.imageModelOverride, lockOf(doc)).spec;

/**
 * The model has an object slot for the guide that is not its only one, and room for one more image in the book's
 * reference cap (planPageReferences' guide rule: `spec.refs.objects >= 2` and a total above one).
 */
export const guideSlotLeft = (doc: Pick<ComicDoc, 'consistency'>, spec: Pick<ImageModelSpec, 'refs'>, refCap?: number): boolean => {
  const total = Math.min(spec.refs.total, doc.consistency?.maxRefs ?? spec.refs.total, refCap ?? spec.refs.total);
  return spec.refs.objects >= 2 && total > 1;
};

/** A book whose composed pages can be drawn into cells (everything but the flag). */
export const cellsBook = (doc: ComicDoc, spec: Pick<ImageModelSpec, 'refs'> = pageSpecOf(doc)): boolean =>
  doc.format?.lettering === 'overlay' && !doc.handmade && guideSlotLeft(doc, spec);

/** Cells pages are on for this person and this book (a cells composition can be picked). */
export const cellsOn = (doc: ComicDoc, caps: { composedPages?: boolean } | null | undefined, spec?: Pick<ImageModelSpec, 'refs'>): boolean =>
  composedPagesOn(caps) && cellsBook(doc, spec);

const usable = (b: unknown): b is Box =>
  !!b && typeof b === 'object' && [(b as Box).x, (b as Box).y, (b as Box).w, (b as Box).h].every((v) => typeof v === 'number' && Number.isFinite(v)) && (b as Box).w > 0 && (b as Box).h > 0;
const everyFramed = (page: Pick<Page, 'panels'>): boolean => page.panels.length > 0 && page.panels.every((p) => usable(p.frame?.box));

/**
 * The page's composition is one whose cells are known: a row-safe entry with this page's panel count (its cells are the
 * layout as drawn), or a cells entry with every panel framed (its planned frames). A layout chosen where drawing into
 * cells is off (`plain`) never is. Doc-derived, so the quote and the runner read one rule.
 */
export const cellsComposition = (page: Pick<Page, 'composition' | 'panels'>): boolean => {
  if (page.composition?.plain) return false;
  // LAY-3: a page laid out by hand ('custom') draws into its own frames once every panel has one.
  if (page.composition?.id === CUSTOM_COMPOSITION) return everyFramed(page);
  const entry = page.composition ? compositionById(page.composition.id) : undefined;
  if (!entry || entry.panels !== page.panels.length) return false;
  if (entry.rowSafe) return true;
  return isCellsEntry(entry) && everyFramed(page);
};

/** The page would be drawn into cells where composed pages are on (the quote assumes the flag, like the drawings line). */
export const cellsPlanned = (doc: ComicDoc, page: Page, spec?: Pick<ImageModelSpec, 'refs'>): boolean => cellsComposition(page) && cellsBook(doc, spec);

/** The page is drawn into cells for this person. */
export const cellsMode = (doc: ComicDoc, page: Page, caps: { composedPages?: boolean } | null | undefined, spec?: Pick<ImageModelSpec, 'refs'>): boolean =>
  composedPagesOn(caps) && cellsPlanned(doc, page, spec);

/** One cell of a page: its panel, its frame (page units at the book aspect), its shape and how its sides meet the page. */
export interface Cell {
  panelId: string;
  box: Box;
  shape?: CellShape;
  edge?: CellEdge;
}

/**
 * A page's cells in reading order: the frames when every panel is framed (a cells entry's plan, or a page shown in
 * frames), else the layout as drawn (drawnLayoutBoxes); shapes and edges from the page's composition.
 */
export const cellsOf = (doc: Pick<ComicDoc, 'format'>, page: Page): Cell[] => {
  const entry = page.composition ? compositionById(page.composition.id) : undefined;
  const custom = page.composition?.id === CUSTOM_COMPOSITION;
  const framed = everyFramed(page) && (artModeOf(page) === 'panels' || custom || (!!entry && !entry.rowSafe));
  const boxes = framed ? page.panels.map((p) => ({ ...p.frame!.box })) : drawnLayoutBoxes(doc, page);
  const shapes = page.composition?.shapes ?? {};
  const edges = page.composition?.edges ?? {};
  return page.panels.map((p, i) => {
    const cell: Cell = { panelId: p.id, box: boxes[i] ?? { x: 0, y: 0, w: 1, h: 1 } };
    if (shapes[p.id]) cell.shape = shapes[p.id];
    if (edges[p.id]) cell.edge = edges[p.id];
    return cell;
  });
};

const r4 = (v: number) => Math.round(v * 10000) / 10000;
const contains = (a: Box, b: Box) => b.x >= a.x - 1e-6 && b.y >= a.y - 1e-6 && b.x + b.w <= a.x + a.w + 1e-6 && b.y + b.h <= a.y + a.h + 1e-6;
const spanOverlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > 1e-6;

/** A grown cell the guide paints, and whether it sits inside another cell (painted after it, in a white ring). */
export interface GuideCell extends Cell {
  /** The cell as planned (its frame). */
  frame: Box;
  inset?: true;
}

/**
 * The cells the guide paints: each frame grown by COMPOSE_LIMITS.fitSlack about its centre so the drawing runs past the
 * cut, but never closer than COMPOSE_LIMITS.guideGapMin to a neighbour (half the spare gap each side), never past the
 * page, and a bleed side to the page edge. A cell inside another (an inset) grows freely and is painted last in a
 * white ring of guideGapMin. Neighbours already closer than the gap (slanted bands share their bounding rows) do not
 * grow toward each other.
 */
export const growCells = (cells: readonly Cell[]): GuideCell[] => {
  const gap = COMPOSE_LIMITS.guideGapMin;
  const grow = (COMPOSE_LIMITS.fitSlack - 1) / 2;
  return cells.map((cell, i) => {
    const b = cell.box;
    const inset = cells.some((o, k) => k !== i && contains(o.box, b) && !contains(b, o.box));
    const others = cells.filter((o, k) => k !== i && !contains(b, o.box) && !contains(o.box, b));
    const want = { l: b.w * grow, r: b.w * grow, t: b.h * grow, b: b.h * grow };
    const room = { l: b.x, r: 1 - (b.x + b.w), t: b.y, b: 1 - (b.y + b.h) };
    for (const o of others) {
      const ob = o.box;
      if (spanOverlap(b.y, b.y + b.h, ob.y, ob.y + ob.h)) {
        if (ob.x >= b.x + b.w - 1e-6) room.r = Math.min(room.r, Math.max(0, (ob.x - (b.x + b.w) - gap) / 2));
        if (ob.x + ob.w <= b.x + 1e-6) room.l = Math.min(room.l, Math.max(0, (b.x - (ob.x + ob.w) - gap) / 2));
        // Overlapping bounding boxes (slanted neighbours): no growth toward each other on the shared rows.
        if (!(ob.x >= b.x + b.w - 1e-6) && !(ob.x + ob.w <= b.x + 1e-6) && spanOverlap(b.x, b.x + b.w, ob.x, ob.x + ob.w)) {
          if (ob.y > b.y) room.b = 0;
          if (ob.y < b.y) room.t = 0;
        }
      }
      if (spanOverlap(b.x, b.x + b.w, ob.x, ob.x + ob.w)) {
        if (ob.y >= b.y + b.h - 1e-6) room.b = Math.min(room.b, Math.max(0, (ob.y - (b.y + b.h) - gap) / 2));
        if (ob.y + ob.h <= b.y + 1e-6) room.t = Math.min(room.t, Math.max(0, (b.y - (ob.y + ob.h) - gap) / 2));
      }
    }
    const bleed = cell.edge === 'bleed';
    const l = bleed && b.x <= 0.02 ? b.x : Math.min(want.l, room.l);
    const r = bleed && b.x + b.w >= 0.98 ? 1 - (b.x + b.w) : Math.min(want.r, room.r);
    const t = bleed && b.y <= 0.02 ? b.y : Math.min(want.t, room.t);
    const bt = bleed && b.y + b.h >= 0.98 ? 1 - (b.y + b.h) : Math.min(want.b, room.b);
    const box = { x: r4(b.x - l), y: r4(b.y - t), w: r4(b.w + l + r), h: r4(b.h + t + bt) };
    const out: GuideCell = { ...cell, frame: { ...b }, box };
    if (inset) out.inset = true;
    return out;
  });
};

/** The physical aspect (width / height) of a cell on a page of `pageAspect` (width / height). */
export const cellAspect = (box: Box, pageAspect: number): number => (box.w * pageAspect) / Math.max(1e-6, box.h);

/**
 * The point (page units) lies inside the cell: its frame, cut by its shape (a convex polygon in frame units, or the
 * ellipse inscribed in the frame). `inset` shrinks the cell by that share of its frame first (faces keep 8% inside).
 */
export const pointInCell = (box: Box, shape: CellShape | undefined, x: number, y: number, inset = 0): boolean => {
  const u = (x - box.x) / Math.max(1e-9, box.w);
  const v = (y - box.y) / Math.max(1e-9, box.h);
  if (u < inset || v < inset || u > 1 - inset || v > 1 - inset) return false;
  if (!shape) return true;
  if (shape.kind === 'ellipse') {
    const r = 0.5 - inset;
    return ((u - 0.5) / r) ** 2 + ((v - 0.5) / r) ** 2 <= 1;
  }
  const pts = shape.pts;
  const n = pts.length / 2;
  // Area sign of the polygon (either winding), then every edge keeps the point on its inner side by `inset`.
  let area = 0;
  for (let i = 0; i < n; i++) area += pts[2 * i] * pts[(2 * i + 3) % pts.length] - pts[(2 * i + 2) % pts.length] * pts[2 * i + 1];
  const sign = Math.sign(area) || 1;
  for (let i = 0; i < n; i++) {
    const ax = pts[2 * i];
    const ay = pts[2 * i + 1];
    const bx = pts[(2 * i + 2) % pts.length];
    const by = pts[(2 * i + 3) % pts.length];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const side = (sign * ((bx - ax) * (v - ay) - (by - ay) * (u - ax))) / len;
    if (side < inset) return false;
  }
  return true;
};

/**
 * The doc a page is compiled from when it is NOT drawn into cells (composed pages are off for this person, or its guide
 * could not be made): a cells entry's composition is left out of that page, so the prompt reads its row sentence's
 * boxes (the entry wrote its fallback's sentence), never the planned frames. Never hashed (pageSpecTuple reads neither).
 */
export const withoutCellsPlan = (doc: ComicDoc, pageId: string): ComicDoc => {
  const page = doc.pages.find((p) => p.id === pageId);
  const entry = page?.composition ? compositionById(page.composition.id) : undefined;
  if (!page || !entry || entry.rowSafe) return doc;
  const { composition: _plan, ...rest } = page;
  return { ...doc, pages: doc.pages.map((p) => (p.id === pageId ? (rest as Page) : p)) };
};

/** How well a drawing followed its cells (server panelize/cells.ts measureCells): the page reads its weakest cell. */
export type CellsStatus = 'ok' | 'loose' | 'off';

export interface CellMeasure {
  panelId: string;
  /** 0..1: min(content reaching the cell's edge, white paper kept outside it). */
  score: number;
  /** Where to cut the drawing for this panel (the frame, moved by the measured shift, inset past a drawn border). */
  cut: Box;
}

export interface CellsVerdict {
  status: CellsStatus;
  /** The weakest cell's score. */
  score: number;
  cells: CellMeasure[];
}

/** The verdict for a page score (COMPOSE_LIMITS.cellsOk / cellsLoose). */
export const cellsStatusOf = (score: number): CellsStatus => (score >= COMPOSE_LIMITS.cellsOk ? 'ok' : score >= COMPOSE_LIMITS.cellsLoose ? 'loose' : 'off');

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * The ops that land with a cells drawing, in the render's own commit (one moment, one Undo): ok or loose, the drawing
 * cut by 'guide' (path-guarded, server-stamped: keepBy) and the page shown in its frames, each panel at its planned
 * cell; loose carries the note that names the tightest panel to the client. Off: the cuts as measured with the note
 * 'off' and the page stays one picture, as drawn (nothing is retried, nothing more is spent).
 */
export const guideCutOps = (page: Pick<Page, 'id' | 'panels'>, path: string, cells: readonly Cell[], verdict: CellsVerdict, at: number): DocOp[] => {
  const measured = new Map(verdict.cells.map((c) => [c.panelId, c]));
  const cuts = page.panels.flatMap((p, i) => {
    const m = measured.get(p.id);
    return m ? [{ panelId: p.id, drawn: i + 1, box: { ...m.cut }, conf: round3(Math.max(0, Math.min(1, m.score))) }] : [];
  });
  const off = verdict.status === 'off' || cuts.length !== page.panels.length;
  const cutOp: DocOp = {
    op: 'page_cuts',
    pageId: page.id,
    path,
    keepBy: true,
    cuts: { status: off ? 'mismatch' : 'ok', by: 'guide', at, cuts, ...(off ? { note: 'off' } : verdict.status === 'loose' ? { note: 'loose' } : {}) }
  };
  if (off) return [cutOp];
  const byPanel = new Map(cells.map((c) => [c.panelId, c.box]));
  return [cutOp, { op: 'page_frames', pageId: page.id, artMode: 'panels', frames: page.panels.map((p) => ({ panelId: p.id, frame: { ...(p.frame ?? {}), box: { ...(byPanel.get(p.id) ?? p.frame?.box ?? { x: 0, y: 0, w: 1, h: 1 }) } } })) }];
};

/** The guide verdict a drawing carries (cuts by 'guide'): ok, loose (with its tightest panel) or off; null otherwise. */
export const guideVerdictOf = (page: Pick<Page, 'render' | 'panels'>): { status: CellsStatus; panel?: number } | null => {
  const cuts = page.render?.cuts;
  if (!cuts || cuts.by !== 'guide' || !page.render.asset?.path) return null;
  if (cuts.note === 'off') return { status: 'off' };
  if (cuts.note !== 'loose') return { status: 'ok' };
  let worst: { conf: number; n: number } | null = null;
  for (const c of cuts.cuts) {
    const n = page.panels.findIndex((p) => p.id === c.panelId) + 1;
    if (n > 0 && (!worst || c.conf < worst.conf)) worst = { conf: c.conf, n };
  }
  return worst ? { status: 'loose', panel: worst.n } : { status: 'loose' };
};

/** Faces keep this share of a cell's size inside its edges (the prompt's faces line). */
export const FACE_INSET = 0.08;

const clampShift = (want: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, want));

/**
 * Free, face-safe reframes (panelizeAfterLetter): on a page cut to its cells that followed them, each cut that clips a
 * face the page check found (a 'face' keep-out of that panel) is slid toward it, as far as the drawn slack allows —
 * never resized, never past the picture the guide asked for (the frame grown by fitSlack, less the gap), so no paper
 * shows in a frame. A face too big to sit FACE_INSET inside, or one a shaped cell would still cut once moved, is left as
 * it is. The cuts op to commit (path-guarded, `by` kept), or null when no cut moves. Pure.
 */
export const faceSafeCuts = (page: Page, path: string, at: number): DocOp | null => {
  const cuts = page.render?.cuts;
  const qc = page.render?.qc;
  if (!cuts || cuts.by !== 'guide' || cuts.note === 'off' || page.render.asset?.path !== path || !qc?.keepOut?.length) return null;
  if (artModeOf(page) !== 'panels' || cuts.cuts.length !== page.panels.length) return null;
  const frames = page.panels.map((p) => p.frame?.box);
  if (!frames.every(usable)) return null;
  const grown = growCells(page.panels.map((p, i) => ({ panelId: p.id, box: frames[i]! })));
  const shapes = page.composition?.shapes ?? {};
  let moved = false;
  const next = cuts.cuts.map((c) => {
    const i = page.panels.findIndex((p) => p.id === c.panelId);
    if (i < 0) return c;
    const faces = qc.keepOut!.filter((k) => k && k.kind === 'face' && k.panel === i + 1 && usable(k.box)).map((k) => k.box);
    if (!faces.length) return c;
    const f = faces.reduce((u, b) => ({ x: Math.min(u.x, b.x), y: Math.min(u.y, b.y), w: Math.max(u.x + u.w, b.x + b.w) - Math.min(u.x, b.x), h: Math.max(u.y + u.h, b.y + b.h) - Math.min(u.y, b.y) }));
    const cut = c.box;
    // The slack: how far the picture runs past the frame on each side (the guide's growth), carried over to the cut.
    const frame = frames[i]!;
    const g = grown[i].box;
    const slack = { l: frame.x - g.x, r: g.x + g.w - (frame.x + frame.w), t: frame.y - g.y, b: g.y + g.h - (frame.y + frame.h) };
    const ix = FACE_INSET * cut.w;
    const iy = FACE_INSET * cut.h;
    if (f.w > cut.w - 2 * ix || f.h > cut.h - 2 * iy) return c;
    const wantX = f.x < cut.x + ix ? f.x - (cut.x + ix) : f.x + f.w > cut.x + cut.w - ix ? f.x + f.w - (cut.x + cut.w - ix) : 0;
    const wantY = f.y < cut.y + iy ? f.y - (cut.y + iy) : f.y + f.h > cut.y + cut.h - iy ? f.y + f.h - (cut.y + cut.h - iy) : 0;
    const dx = clampShift(wantX, -slack.l, slack.r);
    const dy = clampShift(wantY, -slack.t, slack.b);
    if (Math.abs(dx) < 0.002 && Math.abs(dy) < 0.002) return c;
    const box = { x: r4(cut.x + dx), y: r4(cut.y + dy), w: cut.w, h: cut.h };
    if (box.x < 0 || box.y < 0 || box.x + box.w > 1 + 1e-6 || box.y + box.h > 1 + 1e-6) return c;
    // A shaped cell keeps the face inside its shape once moved (or the move is not worth it).
    const shape = shapes[page.panels[i]!.id];
    if (shape) {
      const corners: [number, number][] = [[f.x, f.y], [f.x + f.w, f.y], [f.x, f.y + f.h], [f.x + f.w, f.y + f.h]];
      if (!corners.every(([x, y]) => pointInCell(box, shape, x, y))) return c;
    }
    moved = true;
    return { ...c, box };
  });
  if (!moved) return null;
  return { op: 'page_cuts', pageId: page.id, path, keepBy: true, cuts: { ...cuts, at, cuts: next } };
};

// ── Re-crop (a drawn page made editable, laid out again for free) ────────────────────────────────────────────────

/** A re-crop "fits the drawing" when every frame keeps at least this share of the picture it shows now (an aspect
 *  within 1.25× of its cut): below it, a redraw draws the page to the layout. */
export const RECROP_KEEP = 0.8;

/**
 * The least share of its picture any panel keeps in new frames `boxes` (page units, reading order): each frame shows
 * the cut it shows now, centred at the frame's shape (fit 1: the person's own zoom is theirs). 1 = nothing is lost.
 * An empty frame (no picture) loses nothing; a panel without a new frame keeps nothing.
 */
export const recropKeep = (doc: ComicDoc, page: Pick<Page, 'panels' | 'render'>, boxes: readonly (Box | undefined)[]): number => {
  let least = 1;
  page.panels.forEach((p, i) => {
    const box = boxes[i];
    if (!usable(box)) {
      least = 0;
      return;
    }
    const { fit: _fit, ...frame } = p.frame ?? {};
    const a = frameAffine(doc, page, { id: p.id, frame: { ...frame, box } });
    if (!a) return;
    const keep = (a.src.w * a.src.h) / Math.max(1e-9, a.cut.w * a.cut.h);
    least = Math.min(least, keep);
  });
  return Math.round(least * 1000) / 1000;
};
