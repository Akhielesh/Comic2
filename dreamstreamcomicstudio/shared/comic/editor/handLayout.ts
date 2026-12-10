// Shape it by hand (LAY-3; docs/features/page-compositions.md § Shape it by hand): Layout mode's pure edits. A page in
// frames (a drawn page made editable, or an undrawn page that draws into its cells) is reshaped freely and undoably:
// the line between pictures moves and tilts, a picture's edge goes straight, slanted, open or to the edge, the page gets
// a shadow, breathing room or a mirror image. Every edit returns an EditResult (scene.ts) whose ops carry the frames
// (`page_frames`) and the page's composition (`page_composition` with `keep`: the person's, never re-chosen by the
// Director), so one Undo puts both back.
//
// Slants are stored as LAY-2 cell shapes: each picture beside a slanted line is a convex four-point polygon in its
// frame's units, its box grown to hold it. A slanted line is one straight line across the page, pivoting on the page's
// middle (y at x = 0.5 for a line between rows, x at y = 0.5 for one between columns), so every picture along it shares
// it and the white gap between them stays even (at least COMPOSE_LIMITS.guideGapMin). Straightening a page (each
// slanted side read at the pivot) gives back the straight frames the gutter maths (frames.ts) works on. Pure: no clock.

import {
  artModeOf,
  CUSTOM_COMPOSITION,
  frameStyleOf,
  type Box,
  type CellEdge,
  type CellShape,
  type ComicDoc,
  type Page,
  type PageComposition,
  type PanelFrame
} from '../doc.js';
import { COMPOSE_LIMITS, EDITOR_LIMITS } from '../limits.js';
import { applyOp, type DocOp } from '../ops.js';
import { layoutAudienceOf, type LayoutCaps } from '../composition/audience.js';
import { compositionById, isCellsEntry } from '../composition/catalog.js';
import { cellsMode, cellsOn } from '../composition/cells.js';
import { composedPagesOn } from '../composition/family.js';
import { upscaleOf } from '../panelize/space.js';
import { dragGutter, framePlanFollowups, guttersIn, type Gutter, type GutterRef, type Item } from './frames.js';
import { readingOrderOf } from './readingOrder.js';
import { editOf, framesShown, isUndrawn, lockedReason, NOTHING_TO_CHANGE, r4, refuse, roundBox, sameBox, softNote, withNamedCuts, type EditResult } from './scene.js';

const FRAME_MIN = EDITOR_LIMITS.frameMin;
/** Where every slanted line pivots (the page's middle across the line). */
const PIVOT = 0.5;
/** The shadow a page gets from "Shadow" (page units; within COMPOSE_LIMITS.shadowMax). */
export const HAND_SHADOW = { dx: 0.01, dy: 0.012, color: '#1f1f1f' } as const;
/** Breathing room levels (0 = as laid out). */
export const BREATHE_LEVELS: readonly number[] = [0, 0.01, 0.02, 0.03].map((v) => Math.min(v, COMPOSE_LIMITS.spaceMax));
/** The tilt "Slant" gives a straight line (its rise across the line, page units). */
export const DEFAULT_TILT = 0.06;

export interface HandOpts {
  /**
   * Mark a page that has no composition yet as the person's own ('custom') when its frames change: true where cells
   * pages are on for this person and book (cellsOn), so "Redraw page N to fit" can draw it into its frames.
   */
  compose?: boolean;
}

// ── Where Layout mode shows ──────────────────────────────────────────────────

/** What Layout mode reads of the person's caps: the composed-pages flag and who the layout is for. */
export type HandCaps = ({ composedPages?: boolean } & NonNullable<LayoutCaps>) | null | undefined;

export type LayoutModeView =
  | {
      on: true;
      drawn: boolean;
      kids: boolean;
      /** Cells pages are on for this person and book: a hand edit makes a page without a layout the person's own. */
      compose: boolean;
      /**
       * This page draws into its frames now (cellsMode: its composition's cells are known and the book takes the guide),
       * so "Redraw page N to fit" draws the layout shown. A book-level `compose` alone is not enough: a page without a
       * composition redraws from its row sentence.
       */
      cellsPage: boolean;
    }
  | { on: false; reason?: string };

const safeCellsOn = (doc: ComicDoc, caps: HandCaps): boolean => {
  try {
    return cellsOn(doc, caps);
  } catch {
    return false;
  }
};
const safeCellsMode = (doc: ComicDoc, page: Page, caps: HandCaps): boolean => {
  try {
    return cellsMode(doc, page, caps);
  } catch {
    return false;
  }
};

/**
 * Whether the page editor offers Layout mode for this page and person. Composed pages off: never (the editor is as it
 * was). A drawn page shown in frames: yes (every change re-crops the drawing, free). A page not drawn yet: only while it
 * draws into its cells for this person (its frames are what gets drawn); otherwise the Layout sheet is the way. A drawn
 * page shown as drawn: no (Make panels editable comes first, free).
 */
export function layoutModeOf(doc: ComicDoc, page: Page | undefined, caps: HandCaps): LayoutModeView {
  if (!page || !composedPagesOn(caps) || doc.handmade || !page.panels.length) return { on: false };
  const kids = layoutAudienceOf(doc, caps ?? undefined);
  const compose = safeCellsOn(doc, caps);
  const cellsPage = compose && safeCellsMode(doc, page, caps);
  if (artModeOf(page) === 'panels') return { on: true, drawn: !isUndrawn(page), kids, compose, cellsPage };
  if (isUndrawn(page)) return cellsPage ? { on: true, drawn: false, kids, compose, cellsPage } : { on: false };
  return { on: false, reason: `Page ${page.n} is shown as drawn. Make its panels editable first (free).` };
}

// ── Slanted sides ────────────────────────────────────────────────────────────

type Axis = 'x' | 'y';
/** A straight side of a frame across its axis: v(s) = c + k · (s − PIVOT). */
interface Side {
  c: number;
  k: number;
}
/** One frame as the slant maths reads it: its box and, along `axis`, a slanted near (top / left) or far side. */
interface Shaped {
  id: string;
  box: Box;
  axis?: Axis;
  near?: Side;
  far?: Side;
  /** A shape this file did not write (an ellipse, another polygon): kept as it is. */
  other?: CellShape;
}

const EPS = 1e-4;
const flat = (k: number) => Math.abs(k) < 1e-6;

/** A frame's shape read as slanted sides (a four-point polygon with two straight sides), or kept as another shape. */
function shapedOf(id: string, box: Box, shape: CellShape | undefined): Shaped {
  if (!shape) return { id, box };
  if (shape.kind !== 'poly' || shape.pts.length !== 8) return { id, box, other: shape };
  const p = shape.pts;
  const xs = [p[0], p[2], p[4], p[6]];
  const ys = [p[1], p[3], p[5], p[7]];
  const is = (v: number[], want: number[]) => v.every((x, i) => Math.abs(x - want[i]) < EPS);
  if (is(xs, [0, 1, 1, 0])) {
    // Top and bottom lines (a frame beside a slanted line between rows).
    const x0 = box.x;
    const x1 = box.x + box.w;
    const line = (a: number, b: number): Side | undefined => {
      const v0 = box.y + a * box.h;
      const v1 = box.y + b * box.h;
      const k = (v1 - v0) / Math.max(1e-9, x1 - x0);
      return flat(k) ? undefined : { c: v0 + k * (PIVOT - x0), k };
    };
    return { id, box, axis: 'y', near: line(ys[0], ys[1]), far: line(ys[3], ys[2]) };
  }
  if (is(ys, [0, 0, 1, 1])) {
    // Left and right lines (a frame beside a slanted line between columns).
    const y0 = box.y;
    const y1 = box.y + box.h;
    const line = (a: number, b: number): Side | undefined => {
      const v0 = box.x + a * box.w;
      const v1 = box.x + b * box.w;
      const k = (v1 - v0) / Math.max(1e-9, y1 - y0);
      return flat(k) ? undefined : { c: v0 + k * (PIVOT - y0), k };
    };
    return { id, box, axis: 'x', near: line(xs[0], xs[3]), far: line(xs[1], xs[2]) };
  }
  return { id, box, other: shape };
}

/** The straight frame a shaped one stands for: each slanted side read at the pivot. */
function straightBox(s: Shaped): Box {
  if (!s.axis || (!s.near && !s.far)) return { ...s.box };
  const b = s.box;
  if (s.axis === 'y') {
    const top = s.near ? s.near.c : b.y;
    const bottom = s.far ? s.far.c : b.y + b.h;
    return { x: b.x, y: top, w: b.w, h: bottom - top };
  }
  const left = s.near ? s.near.c : b.x;
  const right = s.far ? s.far.c : b.x + b.w;
  return { x: left, y: b.y, w: right - left, h: b.h };
}

/** A gutter with its tilt: `k` the slope of its line, `tilt` its rise across its length (page units; 0 = straight). */
export interface HandGutter extends Gutter {
  k: number;
  tilt: number;
}

interface HandPage {
  /** Straight frames (page panel order). */
  items: Item[];
  /** Shapes this file does not own, by panel id. */
  others: Map<string, CellShape>;
  gutters: HandGutter[];
  gutterWidth: number;
}

/** The boxes the editor shows for this page (frames, or the plan), one per panel. */
const shownBoxes = (doc: ComicDoc, page: Page): Box[] => framesShown(doc, page).boxes.map((b) => roundBox(b));

function handPageOf(doc: ComicDoc, page: Page, boxes: Box[] = shownBoxes(doc, page)): HandPage {
  const shapes = page.composition?.shapes ?? {};
  const shaped = page.panels.map((p, i) => shapedOf(p.id, boxes[i], shapes[p.id]));
  const items = shaped.map((s) => ({ id: s.id, box: roundBox(straightBox(s)) }));
  const others = new Map<string, CellShape>();
  for (const s of shaped) if (s.other) others.set(s.id, s.other);
  const gutterWidth = frameStyleOf(page).gutter + (page.composition?.params?.space ?? 0);
  const byId = new Map(shaped.map((s) => [s.id, s]));
  const gutters = guttersIn(items, gutterWidth).map((g): HandGutter => {
    // A slanted gutter: a frame before it has a slanted far side along this axis.
    const k = g.before.map((id) => byId.get(id)).find((s) => s?.axis === g.axis && s.far)?.far?.k ?? 0;
    return { ...g, k, tilt: r4(k * (g.to - g.from)) };
  });
  return { items, others, gutters, gutterWidth };
}

/** The gutters of a page as Layout mode shows them (straight frames; each with its tilt). */
export function handGuttersOf(doc: ComicDoc, page: Page): HandGutter[] {
  return handPageOf(doc, page).gutters;
}

/** Each panel's straight frame (a slanted picture read at the pivot), page panel order. */
export function straightFramesOf(doc: ComicDoc, page: Page): Box[] {
  return handPageOf(doc, page).items.map((it) => ({ ...it.box }));
}

const sameGutter = (g: Pick<Gutter, 'axis' | 'before' | 'after'>, ref: GutterRef): boolean =>
  g.axis === ref.axis && ref.before.some((id) => g.before.includes(id)) && ref.after.some((id) => g.after.includes(id));

/** Slants to keep through an edit: each slanted gutter's sides by panel id. */
interface Slant {
  axis: Axis;
  before: string[];
  after: string[];
  k: number;
}

/**
 * Lay slanted sides onto straight frames: for every slanted gutter (found again among `items`), the frames before it
 * end on its line less half the gap and the frames after it start on its line plus half the gap. Returns each panel's
 * box and shape, or a reason in plain words.
 */
function laySlants(items: Item[], slants: Slant[], gutterWidth: number, others: Map<string, CellShape>, word: (id: string) => string): Map<string, { box: Box; shape?: CellShape }> | string {
  const gs = guttersIn(items, gutterWidth);
  const sides = new Map<string, { axis: Axis; near?: Side; far?: Side }>();
  for (const sl of slants) {
    const g = gs.find((x) => sameGutter(x, sl));
    if (!g || flat(sl.k)) continue;
    const gap = Math.max(g.gap, COMPOSE_LIMITS.guideGapMin * Math.sqrt(1 + sl.k * sl.k));
    // The line through the gutter's middle at its own centre, pivoted on the page's middle.
    const mid = (g.from + g.to) / 2;
    const c = g.at + sl.k * (PIVOT - mid);
    const put = (id: string, role: 'near' | 'far') => {
      const was = sides.get(id);
      if (was && was.axis !== g.axis) return `${word(id)} already leans the other way. Straighten it first.`;
      const next = was ?? { axis: g.axis };
      next[role] = { c: role === 'far' ? c - gap / 2 : c + gap / 2, k: sl.k };
      sides.set(id, next);
      return null;
    };
    for (const id of g.before) {
      const r = put(id, 'far');
      if (r) return r;
    }
    for (const id of g.after) {
      const r = put(id, 'near');
      if (r) return r;
    }
  }
  const out = new Map<string, { box: Box; shape?: CellShape }>();
  for (const it of items) {
    const sd = sides.get(it.id);
    const other = others.get(it.id);
    if (!sd) {
      out.set(it.id, { box: roundBox(it.box), ...(other ? { shape: other } : {}) });
      continue;
    }
    if (other) return `${word(it.id)} has a shape of its own. Straighten it first.`;
    const b = it.box;
    const [s0, s1] = sd.axis === 'y' ? [b.x, b.x + b.w] : [b.y, b.y + b.h];
    const [lo, hi] = sd.axis === 'y' ? [b.y, b.y + b.h] : [b.x, b.x + b.w];
    const at = (side: Side | undefined, s: number, straight: number) => (side ? side.c + side.k * (s - PIVOT) : straight);
    const n0 = at(sd.near, s0, lo);
    const n1 = at(sd.near, s1, lo);
    const f0 = at(sd.far, s0, hi);
    const f1 = at(sd.far, s1, hi);
    if (f0 - n0 < FRAME_MIN - 1e-9 || f1 - n1 < FRAME_MIN - 1e-9) return `That slant is too steep for ${word(it.id)}.`;
    if (Math.min(n0, n1) < -1e-6 || Math.max(f0, f1) > 1 + 1e-6) return `That slant runs off the page at ${word(it.id)}.`;
    const top = Math.max(0, Math.min(n0, n1));
    const bottom = Math.min(1, Math.max(f0, f1));
    const span = bottom - top;
    const u = (v: number) => r4(Math.min(1, Math.max(0, (v - top) / span)));
    const box = roundBox(sd.axis === 'y' ? { x: b.x, y: top, w: b.w, h: span } : { x: top, y: b.y, w: span, h: b.h });
    const pts = sd.axis === 'y' ? [0, u(n0), 1, u(n1), 1, u(f1), 0, u(f0)] : [u(n0), 0, u(f0), 0, u(f1), 1, u(n1), 1];
    const straight = pts.every((v, i) => (sd.axis === 'y' ? (i % 2 === 0 ? true : v === 0 || v === 1) : i % 2 === 1 ? true : v === 0 || v === 1));
    // A polygon this thin would not survive the doc's own check (area at least 0.05 of its frame).
    const area = sd.axis === 'y' ? ((u(f0) - u(n0)) + (u(f1) - u(n1))) / 2 : ((u(f0) - u(n0)) + (u(f1) - u(n1))) / 2;
    if (!straight && area < 0.06) return `That slant is too steep for ${word(it.id)}.`;
    out.set(it.id, straight ? { box } : { box, shape: { kind: 'poly', pts } });
  }
  return out;
}

const slantsOf = (hp: HandPage): Slant[] => hp.gutters.filter((g) => !flat(g.k)).map((g) => ({ axis: g.axis, before: [...g.before], after: [...g.after], k: g.k }));

// ── Building an edit ─────────────────────────────────────────────────────────

const panelName = (page: Page, id: string) => {
  const n = page.panels.find((p) => p.id === id)?.n;
  return n ? `Panel ${n}` : 'That panel';
};

/** The frame a panel ends up with: its stored frame (or a new one) at `box`. */
const frameAt = (frame: PanelFrame | undefined, box: Box): PanelFrame => ({ ...(frame ?? {}), box: roundBox(box) }) as PanelFrame;

/** The page_frames op that puts each panel at `boxes[id]` (panels without a stored frame get one: the frames stay complete). */
function framesOp(page: Page, boxes: Map<string, Box>): DocOp | undefined {
  const frames: { panelId: string; frame: PanelFrame }[] = [];
  for (const p of page.panels) {
    const box = boxes.get(p.id);
    if (!box) continue;
    if (!p.frame || !sameBox(p.frame.box, box, 1e-5)) frames.push({ panelId: p.id, frame: frameAt(p.frame, box) });
  }
  return frames.length ? { op: 'page_frames', pageId: page.id, frames } : undefined;
}

const applyAll = (doc: ComicDoc, ops: DocOp[]): ComicDoc => ops.reduce((d, op) => applyOp(d, op), doc);

/** The id a composition keeps when its frames change: a catalog cells entry or a page in frames keeps it (with its
 *  params); an undrawn row-safe page draws from its sentence, so its hand-made frames make it the person's own. */
const keepsIdWithParams = (page: Page): boolean => {
  const c = page.composition;
  if (!c || c.id === CUSTOM_COMPOSITION) return false;
  const entry = compositionById(c.id);
  return artModeOf(page) === 'panels' || (!!entry && isCellsEntry(entry));
};

type CompPatch = (c: PageComposition) => PageComposition;

/**
 * The composition a hand edit leaves: the person's ('by person'). `framesMoved`: the frames changed, so the id becomes
 * 'custom' (unless `keepId`); a custom page keeps only its beat, breathing room, shapes, edges and shadow.
 */
function personal(page: Page, framesMoved: boolean, keepId: boolean, patch?: CompPatch): PageComposition {
  const was: PageComposition = page.composition ? { ...page.composition } : { id: CUSTOM_COMPOSITION, v: 1, by: 'person' };
  let next: PageComposition = { ...was, by: 'person' };
  if (framesMoved && !keepId && next.id !== CUSTOM_COMPOSITION) {
    next.id = CUSTOM_COMPOSITION;
    const space = next.params?.space;
    delete next.params;
    if (space) next.params = { space };
  }
  if (patch) next = patch(next);
  return next;
}

/** The keep op for a composition (only when it differs from the page's). */
const keepOp = (page: Page, composition: PageComposition): DocOp | undefined =>
  JSON.stringify(page.composition ?? null) === JSON.stringify(composition) ? undefined : ({ op: 'page_composition', pageId: page.id, composition, keep: true } as DocOp);

/** Locked frames refuse (plain words). */
const lockIn = (page: Page, ids: Iterable<string>): string | undefined => {
  for (const id of ids) {
    const r = lockedReason(page, { kind: 'frame', id });
    if (r) return r;
  }
  return undefined;
};

const softFor = (doc: ComicDoc, page: Page, ops: DocOp[], ids: string[]): string[] => {
  if (isUndrawn(page)) return [];
  const after = applyAll(doc, ops).pages.find((p) => p.id === page.id);
  if (!after) return [];
  const out: string[] = [];
  for (const id of ids) {
    const up = upscaleOf(doc, after, id);
    if (up !== undefined && up > EDITOR_LIMITS.upscaleSoft) out.push(softNote(after, id, up));
  }
  return out;
};

/**
 * One hand edit's ops: the frames (with the plan's sentence and sizes following on an undrawn page) and the person's
 * composition with the new shapes. `shapes` replaces each listed panel's shape (undefined: none).
 */
function shapeEdit(
  doc: ComicDoc,
  page: Page,
  boxes: Map<string, Box> | null,
  shapes: Map<string, CellShape | undefined> | null,
  label: string,
  opts: { keepId?: boolean; patch?: CompPatch; notes?: string[]; touched?: string[] } = {}
): EditResult {
  const ops: DocOp[] = [];
  const fo = boxes ? framesOp(page, boxes) : undefined;
  if (fo) ops.push(fo);
  const shapePatch: CompPatch = (c) => {
    let next = opts.patch ? opts.patch(c) : c;
    if (shapes && shapes.size) {
      const merged: Record<string, CellShape> = { ...(next.shapes ?? {}) };
      for (const [id, s] of shapes) {
        if (s) merged[id] = s;
        else delete merged[id];
      }
      next = { ...next };
      if (Object.keys(merged).length) next.shapes = merged;
      else delete next.shapes;
    }
    return next;
  };
  const unpatched = personal(page, !!fo, !!opts.keepId);
  const composition = shapePatch(unpatched);
  // Nothing but the owner would change: there is nothing to do (a page is never taken from the Director for nothing).
  if (!fo && JSON.stringify(composition) === JSON.stringify(unpatched)) return refuse(NOTHING_TO_CHANGE);
  const ko = keepOp(page, composition);
  if (!fo && !ko) return refuse(NOTHING_TO_CHANGE);
  const followups = fo ? framePlanFollowups(doc, page, [fo]) : [];
  const all = [...ops, ...followups, ...(ko ? [ko] : [])];
  const notes = [...(opts.notes ?? []), ...(fo ? softFor(doc, page, all, opts.touched ?? []) : [])];
  return editOf(doc, all, label, notes);
}

// ── Hand edits around frames.ts ──────────────────────────────────────────────

/** The panels an edit moves, resizes or removes (and whether it adds any). */
function movedBy(doc: ComicDoc, page: Page, ops: DocOp[]): { ids: Set<string>; any: boolean } {
  const afterDoc = applyAll(doc, ops);
  const after = afterDoc.pages.find((p) => p.id === page.id);
  const ids = new Set<string>();
  if (!after) return { ids, any: false };
  const before = shownBoxes(doc, page);
  const now = new Map(after.panels.map((p, i) => [p.id, shownBoxes(afterDoc, after)[i]]));
  page.panels.forEach((p, i) => {
    if (!sameBox(before[i], now.get(p.id), 1e-5)) ids.add(p.id);
  });
  return { ids, any: ids.size > 0 || after.panels.length !== page.panels.length };
}

/**
 * A frames.ts edit (a corner, a split, a join, a new frame, Bigger, Swap) made by hand in Layout mode. `build` makes the
 * edit from a doc and its page. When the page has a composition (or `compose` and none yet) and the edit moves a frame,
 * the composition becomes the person's own ('custom') with the shapes and edges of the panels still on it. A slanted
 * line whose pictures the edit would move is straightened first (in words), so the edit works on straight frames; one
 * Undo puts it all back. Renumbering and other edits that move no frame are left as they are.
 */
export function handEdit(doc: ComicDoc, page: Page, build: (doc: ComicDoc, page: Page) => EditResult, opts: HandOpts = {}): EditResult {
  const first = build(doc, page);
  if (!first.ok) return first;
  if (!page.composition && !opts.compose) return first;
  const touched = movedBy(doc, page, first.ops);
  if (!touched.any) return first;
  // Straighten the slanted lines the edit would move, then make the edit on straight frames.
  const hp = handPageOf(doc, page);
  const goes = hp.gutters.filter((g) => !flat(g.k) && [...g.before, ...g.after].some((id) => touched.ids.has(id)));
  let base = doc;
  let basePage = page;
  const pre: DocOp[] = [];
  const straightened = new Set<string>();
  if (goes.length) {
    const keep = slantsOf(hp).filter((s) => !goes.some((g) => sameGutter(s, { axis: g.axis, before: g.before, after: g.after })));
    const laid = laySlants(hp.items, keep, hp.gutterWidth, hp.others, (id) => panelName(page, id));
    if (typeof laid === 'string') return refuse(laid);
    const boxes = new Map([...laid].map(([id, v]) => [id, v.box]));
    const fo = framesOp(page, boxes);
    if (fo) pre.push(fo);
    const shapes: Record<string, CellShape> = { ...(page.composition?.shapes ?? {}) };
    const edges: Record<string, CellEdge> = { ...(page.composition?.edges ?? {}) };
    for (const [id, v] of laid) {
      if (hp.others.has(id)) continue;
      if (v.shape) shapes[id] = v.shape;
      else if (shapes[id]) {
        delete shapes[id];
        straightened.add(id);
        if (edges[id] === 'slant') delete edges[id];
      }
    }
    const straight = personal(page, false, true, (c) => {
      const next: PageComposition = { ...c };
      if (Object.keys(shapes).length) next.shapes = shapes;
      else delete next.shapes;
      if (Object.keys(edges).length) next.edges = edges;
      else delete next.edges;
      return next;
    });
    const ko = keepOp(page, straight);
    if (ko) pre.push(ko);
    base = applyAll(doc, pre);
    basePage = base.pages.find((p) => p.id === page.id) ?? page;
  }
  const second = goes.length ? build(base, basePage) : first;
  if (!second.ok) return second;
  const afterDoc = applyAll(base, second.ops);
  const after = afterDoc.pages.find((p) => p.id === page.id);
  if (!after) return second;
  const ids = new Set(after.panels.map((p) => p.id));
  // A picture still slanted whose frame the edit moved anyway (its line was not between moved pictures) goes straight.
  const moved = movedBy(base, basePage, second.ops).ids;
  const shapes: Record<string, CellShape> = {};
  const late = new Map<string, Box>();
  for (const [id, sh] of Object.entries(basePage.composition?.shapes ?? {})) {
    if (!ids.has(id)) continue;
    if (sh.kind === 'poly' && moved.has(id)) {
      const i = after.panels.findIndex((p) => p.id === id);
      late.set(id, roundBox(straightBox(shapedOf(id, shownBoxes(afterDoc, after)[i], sh))));
      straightened.add(id);
    } else shapes[id] = sh;
  }
  const extra: DocOp[] = [];
  const lateOp = late.size ? framesOp(after, late) : undefined;
  if (lateOp) extra.push(lateOp);
  const edges: Record<string, CellEdge> = {};
  for (const [id, e] of Object.entries(basePage.composition?.edges ?? {})) if (ids.has(id) && !(e === 'slant' && !shapes[id])) edges[id] = e;
  const composition = personal(basePage, true, false, (c) => {
    const next: PageComposition = { ...c };
    if (Object.keys(shapes).length) next.shapes = shapes;
    else delete next.shapes;
    if (Object.keys(edges).length) next.edges = edges;
    else delete next.edges;
    return next;
  });
  const ko = keepOp(after, composition);
  const notes = [...(second.notes ?? [])];
  const ns = [...straightened].map((id) => after.panels.find((p) => p.id === id)?.n).filter((n): n is number => !!n).sort((a, b) => a - b);
  if (ns.length) notes.push(ns.length === 1 ? `Panel ${ns[0]} is straight again.` : `Panels ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]} are straight again.`);
  return editOf(doc, [...pre, ...second.ops, ...extra, ...(ko ? [ko] : [])], second.label, notes);
}

/**
 * Drag the line between pictures (one handle for the whole row or column; detents at ⅓, ½ and ⅔). A slanted line
 * keeps its tilt and moves as one.
 */
export function handGutterDragEdit(doc: ComicDoc, page: Page, ref: GutterRef, delta: number, opts: HandOpts & { detents?: boolean } = {}): EditResult {
  const view = editable(doc, page);
  if (typeof view === 'string') return refuse(view);
  const hp = handPageOf(doc, page);
  const g = hp.gutters.find((x) => sameGutter(x, ref));
  if (!g) return refuse('Those pictures do not share a line any more.');
  const locked = lockIn(page, [...g.before, ...g.after]);
  if (locked) return refuse(locked);
  const moved = dragGutter(hp.items, g, Number.isFinite(delta) ? delta : 0, opts.detents !== false);
  if (typeof moved === 'string') return refuse(moved);
  if (Math.abs(moved.d) < 1e-5) return refuse(NOTHING_TO_CHANGE);
  const laid = laySlants(moved.items, slantsOf(hp), hp.gutterWidth, hp.others, (id) => panelName(page, id));
  if (typeof laid === 'string') return refuse(laid);
  const boxes = new Map([...laid].map(([id, v]) => [id, v.box]));
  const shapes = new Map([...laid].filter(([id]) => !hp.others.has(id)).map(([id, v]) => [id, v.shape] as const));
  const label = `Move the line between ${words(page, g.before)} and ${words(page, g.after)}`;
  if (!page.composition && !opts.compose && ![...shapes.values()].some(Boolean)) {
    // A page with no composition stays as it is: only its frames move.
    const fo = framesOp(page, boxes);
    if (!fo) return refuse(NOTHING_TO_CHANGE);
    const all = [fo, ...framePlanFollowups(doc, page, [fo])];
    return editOf(doc, all, label, softFor(doc, page, all, [...g.before, ...g.after]));
  }
  return shapeEdit(doc, page, boxes, shapes, label, { touched: [...g.before, ...g.after] });
}

/** Tilt the line between pictures: its rise across its length (page units; 0 straightens it). */
export function slantGutterEdit(doc: ComicDoc, page: Page, ref: GutterRef, tilt: number, _opts: HandOpts = {}): EditResult {
  const view = editable(doc, page);
  if (typeof view === 'string') return refuse(view);
  const hp = handPageOf(doc, page);
  const g = hp.gutters.find((x) => sameGutter(x, ref));
  if (!g) return refuse('Those pictures do not share a line any more.');
  const locked = lockIn(page, [...g.before, ...g.after]);
  if (locked) return refuse(locked);
  const want = Number.isFinite(tilt) ? Math.max(-COMPOSE_LIMITS.slantMax, Math.min(COMPOSE_LIMITS.slantMax, tilt)) : 0;
  const k = Math.abs(want) < 0.002 ? 0 : want / Math.max(1e-6, g.to - g.from);
  if (Math.abs(k - g.k) < 1e-5) return refuse(NOTHING_TO_CHANGE);
  const slants = slantsOf(hp).filter((s) => !sameGutter(s, { axis: g.axis, before: g.before, after: g.after }));
  if (!flat(k)) slants.push({ axis: g.axis, before: [...g.before], after: [...g.after], k });
  const laid = laySlants(hp.items, slants, hp.gutterWidth, hp.others, (id) => panelName(page, id));
  if (typeof laid === 'string') return refuse(laid);
  const boxes = new Map([...laid].map(([id, v]) => [id, v.box]));
  const shapes = new Map([...laid].filter(([id]) => !hp.others.has(id)).map(([id, v]) => [id, v.shape] as const));
  const edgesPatch: CompPatch = (c) => {
    const edges: Record<string, CellEdge> = { ...(c.edges ?? {}) };
    for (const [id, v] of laid) {
      if (hp.others.has(id)) continue;
      if (v.shape) edges[id] = edges[id] === 'bleed' || edges[id] === 'open' ? edges[id] : 'slant';
      else if (edges[id] === 'slant') delete edges[id];
    }
    const next = { ...c };
    if (Object.keys(edges).length) next.edges = edges;
    else delete next.edges;
    return next;
  };
  const label = flat(k) ? `Straighten the line between ${words(page, g.before)} and ${words(page, g.after)}` : `Slant the line between ${words(page, g.before)} and ${words(page, g.after)}`;
  return shapeEdit(doc, page, boxes, shapes, label, { patch: edgesPatch, touched: [...g.before, ...g.after] });
}

/** Where a frame can be shaped by hand now, or why not (plain words). */
function editable(doc: ComicDoc, page: Page | undefined): Page | string {
  if (!page) return 'That page is not in this comic.';
  if (!page.panels.length) return `Page ${page.n} has no panels yet.`;
  if (artModeOf(page) !== 'panels' && !isUndrawn(page)) return `Page ${page.n} is shown as drawn. Make its panels editable first (free).`;
  return page;
}

const words = (page: Page, ids: readonly string[]): string => {
  const ns = ids.map((id) => page.panels.find((p) => p.id === id)?.n ?? 0).filter(Boolean).sort((a, b) => a - b);
  if (ns.length === 1) return `panel ${ns[0]}`;
  return `panels ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`;
};

// ── Edges, shadow, breathing room, mirror ─────────────────────────────────────

/** The words for an edge (kids: "picture to the edge" for a bleed). */
export const edgeWord = (edge: CellEdge, kids = false): string =>
  edge === 'straight' ? 'Straight' : edge === 'slant' ? 'Slant' : edge === 'open' ? (kids ? 'Soft edge' : 'Open') : kids ? 'Picture to the edge' : 'To the edge';

/**
 * Set how a picture meets the page: straight (the default), slanted (its first line between pictures tilts, below or
 * above it first), open (no border, fading into the paper) or to the edge (bleeds off the page edges it sits on).
 * Straight on a slanted picture straightens its lines.
 */
export function edgeEdit(doc: ComicDoc, page: Page, panelId: string, edge: CellEdge, opts: HandOpts = {}): EditResult {
  const view = editable(doc, page);
  if (typeof view === 'string') return refuse(view);
  const panel = page.panels.find((p) => p.id === panelId);
  if (!panel) return refuse('That panel is no longer on the page.');
  const locked = lockIn(page, [panelId]);
  if (locked) return refuse(locked);
  const hp = handPageOf(doc, page);
  const mine = hp.gutters.filter((g) => g.before.includes(panelId) || g.after.includes(panelId));
  if (edge === 'slant' || edge === 'straight') {
    const slanted = mine.filter((g) => !flat(g.k));
    if (edge === 'straight' && slanted.length) {
      // Straighten every slanted line of this picture.
      const slants = slantsOf(hp).filter((s) => !slanted.some((g) => sameGutter(s, { axis: g.axis, before: g.before, after: g.after })));
      const laid = laySlants(hp.items, slants, hp.gutterWidth, hp.others, (id) => panelName(page, id));
      if (typeof laid === 'string') return refuse(laid);
      const boxes = new Map([...laid].map(([id, v]) => [id, v.box]));
      const shapes = new Map([...laid].filter(([id]) => !hp.others.has(id)).map(([id, v]) => [id, v.shape] as const));
      return shapeEdit(doc, page, boxes, shapes, `Straighten panel ${panel.n}`, {
        patch: (c) => {
          const edges = { ...(c.edges ?? {}) };
          for (const [id, v] of laid) if (!v.shape && edges[id] === 'slant') delete edges[id];
          delete edges[panelId];
          const next = { ...c };
          if (Object.keys(edges).length) next.edges = edges;
          else delete next.edges;
          return next;
        },
        touched: [...laid.keys()]
      });
    }
    if (edge === 'slant') {
      if (slanted.length) return refuse(NOTHING_TO_CHANGE);
      // The line below it first, then above, then beside (a page's rows read more naturally on a slant).
      const pick = mine.find((g) => g.axis === 'y' && g.before.includes(panelId)) ?? mine.find((g) => g.axis === 'y') ?? mine[0];
      if (!pick) return refuse(`Panel ${panel.n} has no line beside another picture to slant.`);
      return slantGutterEdit(doc, page, { axis: pick.axis, before: pick.before, after: pick.after }, DEFAULT_TILT, opts);
    }
  }
  return shapeEdit(doc, page, null, null, edge === 'straight' ? `Give panel ${panel.n} a straight edge` : `Set panel ${panel.n}'s edge to ${edgeWord(edge).toLowerCase()}`, {
    keepId: true,
    patch: (c) => {
      const edges: Record<string, CellEdge> = { ...(c.edges ?? {}) };
      if (edge === 'straight') delete edges[panelId];
      else edges[panelId] = edge;
      const next = { ...c };
      if (Object.keys(edges).length) next.edges = edges;
      else delete next.edges;
      return next;
    }
  });
}

/** Give the page's pictures a soft offset shadow (bounded by COMPOSE_LIMITS.shadowMax), or take it away. */
export function shadowEdit(doc: ComicDoc, page: Page, on: boolean, _opts: HandOpts = {}): EditResult {
  const view = editable(doc, page);
  if (typeof view === 'string') return refuse(view);
  const lim = COMPOSE_LIMITS.shadowMax;
  return shapeEdit(doc, page, null, null, on ? `Add a shadow to page ${page.n}` : `Take the shadow off page ${page.n}`, {
    keepId: true,
    patch: (c) => {
      const next = { ...c };
      if (on) next.shadow = { dx: Math.min(lim, HAND_SHADOW.dx), dy: Math.min(lim, HAND_SHADOW.dy), color: HAND_SHADOW.color };
      else delete next.shadow;
      return next;
    }
  });
}

/** The page's breathing-room level now (0 … BREATHE_LEVELS.length − 1). */
export const breatheLevelOf = (page: Pick<Page, 'composition'>): number => {
  const space = page.composition?.params?.space ?? 0;
  let best = 0;
  BREATHE_LEVELS.forEach((v, i) => {
    if (Math.abs(v - space) < Math.abs(BREATHE_LEVELS[best] - space)) best = i;
  });
  return best;
};

/**
 * Breathing room: more white between the pictures. Every line between pictures widens by the change (each picture
 * gives up half of it on that side); the page's outer margins stay where they are. `params.space` records the level.
 */
export function breatheEdit(doc: ComicDoc, page: Page, level: number, _opts: HandOpts = {}): EditResult {
  const view = editable(doc, page);
  if (typeof view === 'string') return refuse(view);
  const lv = Math.max(0, Math.min(BREATHE_LEVELS.length - 1, Math.round(Number.isFinite(level) ? level : 0)));
  const was = page.composition?.params?.space ?? 0;
  const space = BREATHE_LEVELS[lv];
  const delta = space - was;
  if (Math.abs(delta) < 1e-6) return refuse(NOTHING_TO_CHANGE);
  const hp = handPageOf(doc, page);
  const locked = lockIn(page, page.panels.map((p) => p.id));
  if (locked) return refuse(locked);
  const edgesBy = new Map(hp.items.map((it) => [it.id, { l: it.box.x, r: it.box.x + it.box.w, t: it.box.y, b: it.box.y + it.box.h }]));
  for (const g of hp.gutters) {
    for (const id of g.before) {
      const e = edgesBy.get(id)!;
      if (g.axis === 'x') e.r = Math.min(e.r, g.at - (g.gap + delta) / 2);
      else e.b = Math.min(e.b, g.at - (g.gap + delta) / 2);
    }
    for (const id of g.after) {
      const e = edgesBy.get(id)!;
      if (g.axis === 'x') e.l = Math.max(e.l, g.at + (g.gap + delta) / 2);
      else e.t = Math.max(e.t, g.at + (g.gap + delta) / 2);
    }
  }
  // Narrower white: a picture grows back to the gutter's new edge (the max/min above only shrink).
  if (delta < 0) {
    for (const g of hp.gutters) {
      for (const id of g.before) {
        const e = edgesBy.get(id)!;
        if (g.axis === 'x') e.r = g.at - (g.gap + delta) / 2;
        else e.b = g.at - (g.gap + delta) / 2;
      }
      for (const id of g.after) {
        const e = edgesBy.get(id)!;
        if (g.axis === 'x') e.l = g.at + (g.gap + delta) / 2;
        else e.t = g.at + (g.gap + delta) / 2;
      }
    }
  }
  const items: Item[] = [];
  for (const it of hp.items) {
    const e = edgesBy.get(it.id)!;
    const box = { x: e.l, y: e.t, w: e.r - e.l, h: e.b - e.t };
    if (box.w < FRAME_MIN - 1e-9 || box.h < FRAME_MIN - 1e-9) return refuse(`${panelName(page, it.id)} is too small for more room around it.`);
    items.push({ id: it.id, box: roundBox(box) });
  }
  const laid = laySlants(items, slantsOf(hp), hp.gutterWidth + Math.max(0, delta), hp.others, (id) => panelName(page, id));
  if (typeof laid === 'string') return refuse(laid);
  const boxes = new Map([...laid].map(([id, v]) => [id, v.box]));
  const shapes = new Map([...laid].filter(([id]) => !hp.others.has(id)).map(([id, v]) => [id, v.shape] as const));
  return shapeEdit(doc, page, boxes, shapes, lv === 0 ? `Close up the room between page ${page.n}'s pictures` : `Give page ${page.n}'s pictures more room`, {
    keepId: keepsIdWithParams(page),
    patch: (c) => {
      const params = { ...(c.params ?? {}) };
      if (space > 0) params.space = space;
      else delete params.space;
      const next = { ...c };
      if (Object.keys(params).length) next.params = params;
      else delete next.params;
      return next;
    },
    touched: page.panels.map((p) => p.id)
  });
}

/** A shape flipped left for right, written back in the canonical order the slant maths reads. */
export const mirrorShape = (s: CellShape): CellShape => {
  if (s.kind !== 'poly') return { ...s };
  const p = s.pts;
  if (p.length === 8 && [p[0], p[2], p[4], p[6]].every((x, i) => Math.abs(x - [0, 1, 1, 0][i]) < EPS)) {
    return { kind: 'poly', pts: [0, p[3], 1, p[1], 1, p[7], 0, p[5]] };
  }
  if (p.length === 8 && [p[1], p[3], p[5], p[7]].every((y, i) => Math.abs(y - [0, 0, 1, 1][i]) < EPS)) {
    return { kind: 'poly', pts: [r4(1 - p[2]), 0, r4(1 - p[0]), 0, r4(1 - p[6]), 1, r4(1 - p[4]), 1] };
  }
  return { kind: 'poly', pts: p.map((v, i) => (i % 2 === 0 ? r4(1 - v) : v)) };
};

/** Mirror the page's layout left for right (frames and shapes; the pictures inside are not flipped). */
export function mirrorEdit(doc: ComicDoc, page: Page, _opts: HandOpts = {}): EditResult {
  const view = editable(doc, page);
  if (typeof view === 'string') return refuse(view);
  const locked = lockIn(page, page.panels.map((p) => p.id));
  if (locked) return refuse(locked);
  const shown = shownBoxes(doc, page);
  const boxes = new Map(page.panels.map((p, i) => [p.id, roundBox({ ...shown[i], x: 1 - shown[i].x - shown[i].w })]));
  const shapes = new Map<string, CellShape | undefined>();
  for (const [id, s] of Object.entries(page.composition?.shapes ?? {})) shapes.set(id, mirrorShape(s));
  if (page.panels.every((p, i) => sameBox(boxes.get(p.id), shown[i], 1e-5)) && !shapes.size) return refuse(NOTHING_TO_CHANGE);
  return shapeEdit(doc, page, boxes, shapes, `Mirror page ${page.n}`, {
    keepId: keepsIdWithParams(page),
    patch: (c) => {
      if (c.id === CUSTOM_COMPOSITION) return c;
      const params = { ...(c.params ?? {}) };
      if (params.mirror) delete params.mirror;
      else params.mirror = true;
      const next = { ...c };
      if (Object.keys(params).length) next.params = params;
      else delete next.params;
      return next;
    },
    touched: page.panels.map((p) => p.id)
  });
}

// ── Words: spoken labels and the reading-order note ──────────────────────────

const pct = (v: number) => Math.round(v * 100);

/** A gutter's slider value: where its line sits along its axis (0–100 %, measured from the reading start). */
export const gutterValue = (g: Pick<Gutter, 'axis' | 'at'>, rtl = false): number => (g.axis === 'x' && rtl ? 100 - pct(g.at) : pct(g.at));

/** "Line between pictures 1 and 2, 48% from the left" (kids: "The white line between pictures 1 and 2 …"). */
export function gutterSpeech(page: Page, g: Pick<Gutter, 'axis' | 'at' | 'before' | 'after'> & { tilt?: number }, opts: { rtl?: boolean; kids?: boolean } = {}): string {
  const ns = [...g.before, ...g.after].map((id) => page.panels.find((p) => p.id === id)?.n ?? 0).filter(Boolean).sort((a, b) => a - b);
  const list = ns.length <= 2 ? ns.join(' and ') : `${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`;
  const from = g.axis === 'x' ? (opts.rtl ? 'from the right' : 'from the left') : 'from the top';
  const head = opts.kids ? `The white line between pictures ${list}` : `Line between pictures ${list}`;
  const slant = g.tilt && Math.abs(g.tilt) >= 0.002 ? (opts.kids ? ', tilted' : ', slanted') : '';
  return `${head}, ${gutterValue(g, opts.rtl)}% ${from}${slant}`;
}

/** "Panel 2, tall, right side" (shape word from the frame's physical aspect; where it sits on the page). */
export function frameSpeech(doc: Pick<ComicDoc, 'format'>, page: Page, panelId: string, box: Box, opts: { kids?: boolean } = {}): string {
  const n = page.panels.find((p) => p.id === panelId)?.n ?? 0;
  const [w, h] = String(doc.format?.pageAspect ?? '2:3').split(':').map(Number);
  const aspect = w > 0 && h > 0 ? w / h : 2 / 3;
  const af = (box.w * aspect) / Math.max(1e-6, box.h);
  const shape = box.w > 0.9 && box.h > 0.9 ? 'full page' : af > 1.6 ? 'wide' : af < 0.7 ? 'tall' : 'square';
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const col = box.w > 0.7 ? '' : cx < 0.4 ? 'left' : cx > 0.6 ? 'right' : 'middle';
  const row = box.h > 0.7 ? '' : cy < 0.36 ? 'top' : cy > 0.64 ? 'bottom' : '';
  const where = [row, col].filter(Boolean).join(' ');
  const side = where ? (where === 'middle' ? 'middle' : col && !row ? `${where} side` : where) : '';
  return [opts.kids ? `Picture ${n}` : `Panel ${n}`, shape, side].filter(Boolean).join(', ');
}

export interface ReadingOrderNote {
  /** "Readers may read panel 3 before panel 2". */
  text: string;
  /** The free fix: renumber the panels to match where they sit. */
  fix: { label: string; ops: DocOp[] };
}

/**
 * The soft note an edit leaves when the frames now read in another order than their numbers (straight frames, so a
 * slant never reads as a jump), with its free Renumber. Undefined when they agree.
 */
export function readingOrderNote(doc: ComicDoc, page: Page): ReadingOrderNote | undefined {
  if (page.panels.length < 2) return undefined;
  const shown = framesShown(doc, page);
  if (shown.mode === 'drawn') return undefined;
  const boxes = handPageOf(doc, page, shown.boxes.map((b) => roundBox(b))).items.map((it) => it.box);
  const order = readingOrderOf(boxes, doc.format?.readingDirection === 'rtl');
  const i = order.findIndex((k, pos) => k !== pos);
  if (i < 0) return undefined;
  const early = page.panels[order[i]];
  const before = page.panels[i];
  const ids = order.map((k) => page.panels[k].id);
  return {
    text: `Readers may read panel ${early.n} before panel ${before.n}`,
    fix: { label: 'Renumber the panels', ops: withNamedCuts(page, [{ op: 'panels_order', pageId: page.id, order: ids }]) }
  };
}
