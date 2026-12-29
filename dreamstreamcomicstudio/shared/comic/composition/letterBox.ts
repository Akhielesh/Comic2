// Where lettering goes in a cell that is not a plain rectangle (page-compositions.md § Lettering in cells). A slanted or
// round panel's frame is only its bounding box, and the corners of that box belong to the picture beside it; a picture
// with small ones set into it is covered where they sit. The planner, the placement and the page check letter such a
// panel inside its letter box: the largest upright rectangle of its own picture. Pure and import-light (the reader's
// lettering engine loads it).

import { artModeOf, type Box, type CellShape, type Page } from '../doc.js';

const r4 = (v: number) => Math.round(v * 10000) / 10000;
const STEPS = 24;
/** The upright square inside an ellipse's bounding box, as a share of its sides. */
const ELLIPSE = Math.SQRT1_2;

/** The polygon's left and right edge at height v (frame units), or null where it is not. */
const spanAt = (pts: readonly number[], v: number): { l: number; r: number } | null => {
  let l = Infinity;
  let r = -Infinity;
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = pts[2 * i];
    const ay = pts[2 * i + 1];
    const bx = pts[(2 * i + 2) % pts.length];
    const by = pts[(2 * i + 3) % pts.length];
    if (v < Math.min(ay, by) - 1e-9 || v > Math.max(ay, by) + 1e-9) continue;
    if (Math.abs(ay - by) < 1e-9) {
      l = Math.min(l, ax, bx);
      r = Math.max(r, ax, bx);
      continue;
    }
    const x = ax + ((bx - ax) * (v - ay)) / (by - ay);
    l = Math.min(l, x);
    r = Math.max(r, x);
  }
  return r > l ? { l, r } : null;
};

/** The largest upright rectangle inside the cell: the frame itself without a shape. Deterministic. */
export function letterBoxOf(box: Box, shape: CellShape | undefined): Box {
  if (!shape) return { ...box };
  if (shape.kind === 'ellipse') {
    const w = box.w * ELLIPSE;
    const h = box.h * ELLIPSE;
    return { x: r4(box.x + (box.w - w) / 2), y: r4(box.y + (box.h - h) / 2), w: r4(w), h: r4(h) };
  }
  // A convex cell: between two heights its narrowest place is at one of them, so those two spans decide the width.
  const spans = Array.from({ length: STEPS + 1 }, (_, i) => spanAt(shape.pts, i / STEPS));
  let best = { l: 0, r: 1, t: 0, b: 1, area: 0 };
  for (let i = 0; i < STEPS; i++) {
    const top = spans[i];
    if (!top) continue;
    for (let k = i + 1; k <= STEPS; k++) {
      const foot = spans[k];
      if (!foot) continue;
      const l = Math.max(top.l, foot.l);
      const r = Math.min(top.r, foot.r);
      const area = (r - l) * ((k - i) / STEPS);
      if (r > l && area > best.area + 1e-9) best = { l, r, t: i / STEPS, b: k / STEPS, area };
    }
  }
  if (!best.area) return { ...box };
  return { x: r4(box.x + best.l * box.w), y: r4(box.y + best.t * box.h), w: r4((best.r - best.l) * box.w), h: r4((best.b - best.t) * box.h) };
}

const within = (outer: Box, inner: Box) =>
  outer.w * outer.h > inner.w * inner.h && inner.x >= outer.x - 1e-6 && inner.y >= outer.y - 1e-6 && inner.x + inner.w <= outer.x + outer.w + 1e-6 && inner.y + inner.h <= outer.y + outer.h + 1e-6;
const overlaps = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6;

/** The largest part of `box` that no picture set into it covers. */
const clearOf = (box: Box, insets: readonly Box[]): Box => {
  const xs = [box.x, box.x + box.w, ...insets.flatMap((b) => [b.x, b.x + b.w])].sort((a, b) => a - b);
  const ys = [box.y, box.y + box.h, ...insets.flatMap((b) => [b.y, b.y + b.h])].sort((a, b) => a - b);
  let best: Box | null = null;
  for (let l = 0; l < xs.length; l++)
    for (let r = l + 1; r < xs.length; r++)
      for (let t = 0; t < ys.length; t++)
        for (let b = t + 1; b < ys.length; b++) {
          const c = { x: xs[l], y: ys[t], w: xs[r] - xs[l], h: ys[b] - ys[t] };
          if (c.w <= 0 || c.h <= 0 || insets.some((i) => overlaps(c, i))) continue;
          if (!best || c.w * c.h > best.w * best.h + 1e-9) best = c;
        }
  return best ? { x: r4(best.x), y: r4(best.y), w: r4(best.w), h: r4(best.h) } : box;
};

type LetterPage = Pick<Page, 'panels' | 'render'> & Partial<Pick<Page, 'artMode' | 'composition'>>;

/**
 * A page's panel boxes as its lettering reads them: `boxes` as they are, except on a page shown in frames whose
 * composition gives cells a shape or runs a picture to the page edge. There a shaped cell is its letter box, and a
 * picture with others set into it is the part they leave clear. Every other page is returned untouched.
 */
export const letterBoxesOn = (page: LetterPage, boxes: readonly Box[]): Box[] => {
  const c = page.composition;
  if (!c || (!c.shapes && !c.edges) || boxes.length !== page.panels.length || artModeOf(page as Page) !== 'panels') return boxes as Box[];
  const frames = page.panels.map((p) => p.frame!.box);
  return boxes.map((box, i) => {
    const shape = c.shapes?.[page.panels[i].id];
    const own = shape ? letterBoxOf(frames[i], shape) : box;
    const insets = frames.filter((f, k) => k !== i && within(frames[i], f));
    return insets.length ? clearOf(own, insets) : own;
  });
};
