// The composition op (LAY-1): one `page_composition` sets a page's composition, its layout sentence and its panel sizes
// together, with an exact inverse. Without `restore` the sentence and sizes are solved from the catalog (the op carries
// no free text); with `restore` (only an inverse writes it) the page's earlier sentence, sizes and frames come back
// exactly. Pure; the server's sanitizer is server/src/comic/sanitize/panels.ts.
//
// LAY-2 (drawn to the layout): on a book whose pages can be drawn into cells (cells.ts cellsBook), a cells entry is
// drawable too. Its page keeps the entry's fallback sentence and sizes, gets each panel's planned frame (`frame.box`,
// the entry's frames at the book aspect, mirrored for right-to-left books) and the entry's shapes, edges and shadow on
// the composition, keyed by panel id. On a page shown in frames (a drawn page made editable) any composition with the
// page's panel count is a re-crop: only the frames and the composition change; the sentence, the sizes, the cuts and
// the drawing stay (free, never out of date: frames are not hashed).

import { artModeOf, CUSTOM_COMPOSITION, normalizePageComposition, normalizeUnitBox, type Box, type CellEdge, type CellShape, type ComicDoc, type Page, type PageComposition, type PanelFrame, type PanelSize } from '../doc.js';
import { EDITOR_LIMITS } from '../limits.js';
import type { DocOp } from '../ops.js';
import { aspectValue } from './family.js';
import { compositionById, drawableFor, isCellsEntry, suitsAspect, suitsKind, type CompositionEntry } from './catalog.js';
import { cellsBook } from './cells.js';
import { compositionBoxes, compositionCells, layoutFor } from './solve.js';

/** Each panel's place in the drawing order; null: reading order. */
type Order = readonly (number | null | undefined)[];

export type CompositionOp = {
  op: 'page_composition';
  pageId: string;
  /** The page's composition (null clears it). */
  composition: PageComposition | null;
  /**
   * The exact sentence and sizes to put back (an inverse); absent: solved from the catalog. LAY-2: `frames` puts each
   * panel's frame box back (null: the panel had no frame) and `z` its place in the drawing order (null: none of its own).
   */
  restore?: { layout: string; sizes: PanelSize[]; frames?: (Box | null)[]; z?: (number | null)[] };
  /**
   * LAY-3 (a hand edit): set the composition only; the sentence, sizes and frames stay as they are (the edit's own
   * page_frames op shapes them). Always the person's; the inverse is the restore form above.
   */
  keep?: true;
};

export const COMPOSITION_CLIENT_OPS = ['page_composition'] as const;

const PANEL_SIZES: ReadonlySet<string> = new Set(['small', 'medium', 'large', 'wide', 'tall', 'splash']);

/** The entry suits this book (kind and page shape: a webtoon stacks, a strip is one row). */
const suits = (doc: Pick<ComicDoc, 'format'>, entry: CompositionEntry) =>
  suitsKind(entry, doc.format?.kind ?? 'comic') && suitsAspect(entry, aspectValue(doc.format?.pageAspect));

/** Cells entries are drawable on this book (overlay, not handmade, a guide slot on its model). The flag is the
 *  sanitizer's and the sheet's (cellsOn); the pure op only refuses what the book could never draw. */
const cellsHere = (doc: ComicDoc): boolean => {
  try {
    return cellsBook(doc);
  } catch {
    return false;
  }
};

/** The sentence and sizes a composition writes on this page, or null when it cannot (unknown, not drawable, wrong count,
 *  or not for this book's kind and page shape: a webtoon stacks, a strip is one row). */
export const solvedFor = (doc: ComicDoc, page: Pick<Page, 'panels'>, composition: PageComposition): { layout: string; sizes: PanelSize[] } | null => {
  const entry = compositionById(composition.id);
  const cells = !!entry && isCellsEntry(entry) && cellsHere(doc);
  if (!entry || !drawableFor(entry, cells) || entry.panels !== page.panels.length) return null;
  if (!suits(doc, entry)) return null;
  return layoutFor(entry, { rtl: doc.format?.readingDirection === 'rtl', kind: doc.format?.kind, params: composition.params }, cells);
};

/**
 * LAY-2: a cells composition's planned frames on this book, with its shapes, edges and shadow keyed by the page's panel
 * ids; null for a row-safe entry (its cells are the layout as drawn).
 */
export const plannedCellsFor = (
  doc: Pick<ComicDoc, 'format'>,
  page: Pick<Page, 'panels'>,
  entry: CompositionEntry,
  params?: PageComposition['params']
): { boxes: Box[]; shapes?: Record<string, CellShape>; edges?: Record<string, CellEdge>; shadow?: PageComposition['shadow']; z?: (number | null)[] } | null => {
  if (!isCellsEntry(entry) || entry.panels !== page.panels.length) return null;
  const { boxes, shapes, edges } = compositionCells(entry, { rtl: doc.format?.readingDirection === 'rtl', kind: doc.format?.kind, aspect: aspectValue(doc.format?.pageAspect), params });
  const out: ReturnType<typeof plannedCellsFor> = { boxes };
  const s: Record<string, CellShape> = {};
  const e: Record<string, CellEdge> = {};
  page.panels.forEach((p, i) => {
    if (shapes[i]) s[p.id] = shapes[i]!;
    if (edges[i] && edges[i] !== 'straight') e[p.id] = edges[i]!;
  });
  if (Object.keys(s).length) out!.shapes = s;
  if (Object.keys(e).length) out!.edges = e;
  if (entry.shadow) out!.shadow = { ...entry.shadow };
  if (entry.z?.some((v) => v !== undefined)) out!.z = page.panels.map((_, i) => entry.z?.[i] ?? null);
  return out;
};

const withPage = (doc: ComicDoc, pageId: string, fn: (p: Page) => Page): ComicDoc => {
  let hit = false;
  const pages = doc.pages.map((p) => {
    if (p.id !== pageId) return p;
    hit = true;
    return fn(p);
  });
  return hit ? { ...doc, pages } : doc;
};

const usableBox = (b: unknown): b is Box =>
  !!b && typeof b === 'object' && [(b as Box).x, (b as Box).y, (b as Box).w, (b as Box).h].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= -0.01 && v <= 1.01) && (b as Box).w > 0 && (b as Box).h > 0;

/** A panel's frame on a planned box, drawn in the plan's order (a hand-set order belongs to the layout it replaces). The
 *  box is the one a saved comic opens with, so an Undo still knows its own layout after a reload. */
export const plannedFrame = (frame: PanelFrame | undefined, box: Box, z?: number | null): PanelFrame => {
  const next: PanelFrame = { ...frame, box: normalizeUnitBox(box, EDITOR_LIMITS.frameMin) ?? { ...box } };
  if (typeof z === 'number') next.z = z;
  else delete next.z;
  return next;
};

/** Each panel's frame box set (a frame made when it had none) or, for null, its frame removed. `z` absent: the drawing
 *  order stays (an Undo from an older tab names boxes only). */
const withFrameBoxes = (page: Page, boxes: readonly (Box | null)[], z?: Order): Page => ({
  ...page,
  panels: page.panels.map((panel, i) => {
    const box = boxes[i];
    if (box === null || box === undefined) {
      if (!panel.frame) return panel;
      const { frame: _gone, ...rest } = panel;
      return rest as typeof panel;
    }
    return { ...panel, frame: plannedFrame(panel.frame, box, z ? z[i] : panel.frame?.z) };
  })
});

export const applyCompositionOp = (doc: ComicDoc, op: CompositionOp): ComicDoc => {
  const page = doc.pages.find((p) => p.id === op.pageId);
  if (!page) return doc;
  const raw = op.composition;
  const panelIds = page.panels.map((p) => p.id);
  let composition = raw ? normalizePageComposition(raw, page.panels.length, panelIds) : undefined;
  if (raw && !composition) return doc;
  if (op.keep && !op.restore) {
    // A hand edit's composition: nothing but the composition changes (normalized against the page's panels now).
    if (!composition || composition.by !== 'person') return doc;
    const kept = composition;
    return withPage(doc, page.id, (p) => ({ ...p, composition: kept }));
  }
  const framesMode = artModeOf(page) === 'panels';
  let layout = page.layout;
  let sizes: PanelSize[] | undefined;
  let frames: (Box | null)[] | undefined;
  let order: Order | undefined;
  if (op.restore) {
    if (typeof op.restore.layout !== 'string') return doc;
    layout = op.restore.layout;
    const s = Array.isArray(op.restore.sizes) ? op.restore.sizes : [];
    if (s.length === page.panels.length && s.every((v) => PANEL_SIZES.has(v))) sizes = s;
    const f = op.restore.frames;
    if (Array.isArray(f) && f.length === page.panels.length && f.every((b) => b === null || usableBox(b))) frames = f.map((b) => (b ? { ...b } : null));
    const z = op.restore.z;
    if (frames && Array.isArray(z) && z.length === page.panels.length && z.every((v) => v === null || Number.isInteger(v))) order = z;
  } else if (composition) {
    const entry = compositionById(composition.id)!;
    if (framesMode) {
      // A re-crop of a page shown in frames: same panel count, drawable here; the drawing, sentence and sizes stay.
      const cells = isCellsEntry(entry) && cellsHere(doc);
      if (!entry || !drawableFor(entry, cells) || entry.panels !== page.panels.length || !suits(doc, entry)) return doc;
      const planned = plannedCellsFor(doc, page, entry, composition.params);
      frames = planned
        ? planned.boxes
        : compositionBoxes(entry, { rtl: doc.format?.readingDirection === 'rtl', kind: doc.format?.kind, aspect: aspectValue(doc.format?.pageAspect), params: composition.params });
      if (frames.length !== page.panels.length) return doc;
      order = planned?.z ?? [];
      composition = withCellsLook(composition, planned);
    } else {
      const solved = solvedFor(doc, page, composition);
      if (!solved) return doc;
      layout = solved.layout;
      sizes = solved.sizes;
      const planned = plannedCellsFor(doc, page, entry, composition.params);
      if (planned) {
        frames = planned.boxes;
        order = planned.z ?? [];
        composition = withCellsLook(composition, planned);
      } else if (leavesCells(page)) frames = page.panels.map(() => null);
      else composition = withCellsLook(composition, null);
    }
  } else if (!framesMode && leavesCells(page)) {
    frames = page.panels.map(() => null);
  }
  return withPage(doc, page.id, (p) => {
    let next: Page = { ...p, layout };
    if (sizes) next.panels = p.panels.map((panel, i) => (panel.size === sizes![i] ? panel : { ...panel, size: sizes![i] }));
    if (frames) next = withFrameBoxes(next, frames, order);
    if (composition) next.composition = composition;
    else delete next.composition;
    return next;
  });
};

/** The page carries a cells plan that a new pick replaces (its planned frames go with it, outside frames mode). */
const leavesCells = (page: Page): boolean => {
  const entry = page.composition ? compositionById(page.composition.id) : undefined;
  // LAY-3: a page laid out by hand plans its frames the way a cells entry does.
  const planned = (!!entry && isCellsEntry(entry)) || page.composition?.id === CUSTOM_COMPOSITION;
  return planned && page.panels.some((p) => !!p.frame);
};

/** The composition with the entry's shapes, edges and shadow (planned), or without any (a row-safe entry). */
const withCellsLook = (composition: PageComposition, planned: ReturnType<typeof plannedCellsFor>): PageComposition => {
  const { shapes: _s, edges: _e, shadow: _h, ...rest } = composition;
  const out: PageComposition = { ...rest };
  if (planned?.shapes) out.shapes = planned.shapes;
  if (planned?.edges) out.edges = planned.edges;
  if (planned?.shadow) out.shadow = planned.shadow;
  return out;
};

/** The exact inverse: the page's composition, sentence, sizes and (LAY-2) frame boxes as they are now. */
export const invertCompositionOp = (doc: ComicDoc, op: CompositionOp): DocOp[] | null => {
  const page = doc.pages.find((p) => p.id === op.pageId);
  if (!page) return [];
  const restore: NonNullable<CompositionOp['restore']> = { layout: page.layout, sizes: page.panels.map((p) => p.size) };
  // Frames only when the op can touch them (a cells pick, a re-crop, leaving a cells plan), so LAY-1's inverse is unchanged.
  const entry = op.composition ? compositionById(op.composition.id) : undefined;
  const touches = artModeOf(page) === 'panels' || (!!entry && isCellsEntry(entry)) || leavesCells(page) || !!op.restore?.frames;
  if (touches) restore.frames = page.panels.map((p) => (p.frame?.box ? { ...p.frame.box } : null));
  // The drawing order only when either layout has one, so every other page's Undo reads as it always did.
  if (touches && (!!entry?.z || !!op.restore?.z || page.panels.some((p) => p.frame?.z !== undefined))) restore.z = page.panels.map((p) => p.frame?.z ?? null);
  const back: DocOp[] = [{ op: 'page_composition', pageId: page.id, composition: page.composition ? { ...page.composition } : null, restore }];
  // A layout without planned frames takes the panels' frames away: a panel's own crop, picture, border and lock go back too.
  const own = touches ? page.panels.filter((p) => p.frame && (p.frame.fit || p.frame.src || p.frame.border || p.frame.locked)) : [];
  const after = own.length ? applyCompositionOp(doc, op).pages.find((p) => p.id === page.id) : undefined;
  const lost = own.filter((p) => !after?.panels.find((q) => q.id === p.id)?.frame);
  if (lost.length) back.push({ op: 'page_frames', pageId: page.id, frames: lost.map((p) => ({ panelId: p.id, frame: { ...p.frame! } })), moveBalloons: false });
  return back;
};
