// The geometry of a layout thumb (CompositionThumb.tsx): each cell's outline, which cells sit on top of which, and how
// far a bleed runs. Pure; boxes are page fractions unless a comment says otherwise.

import type { Box, CellEdge, CellShape } from '../../../shared/comic/doc';

/** One picture of a layout: where it sits, its outline, how it meets the page, and its place in the drawing order. */
export interface ThumbCell {
  box: Box;
  shape?: CellShape;
  edge?: CellEdge;
  z?: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** A cell's outline as an SVG path, in the units of the box it is given. */
export const outlineD = (b: Box, shape?: CellShape): string => {
  if (shape?.kind === 'poly' && shape.pts.length >= 6) {
    const at: string[] = [];
    for (let i = 0; i + 1 < shape.pts.length; i += 2) at.push(`${r2(b.x + shape.pts[i] * b.w)} ${r2(b.y + shape.pts[i + 1] * b.h)}`);
    return `M${at.join('L')}Z`;
  }
  if (shape?.kind === 'ellipse') {
    const rx = r2(b.w / 2);
    const ry = r2(b.h / 2);
    const cy = r2(b.y + b.h / 2);
    return `M${r2(b.x)} ${cy}A${rx} ${ry} 0 1 1 ${r2(b.x + b.w)} ${cy}A${rx} ${ry} 0 1 1 ${r2(b.x)} ${cy}Z`;
  }
  return `M${r2(b.x)} ${r2(b.y)}H${r2(b.x + b.w)}V${r2(b.y + b.h)}H${r2(b.x)}Z`;
};

/** How near the page's edge a bleeding side has to be to run off it. */
const EDGE = 0.03;

/** A bleed cell's box with every side that is near the page's edge taken to it. */
export const bleedBox = (b: Box): Box => {
  const x = b.x <= EDGE ? 0 : b.x;
  const y = b.y <= EDGE ? 0 : b.y;
  return { x, y, w: (b.x + b.w >= 1 - EDGE ? 1 : b.x + b.w) - x, h: (b.y + b.h >= 1 - EDGE ? 1 : b.y + b.h) - y };
};

/** Indexes in drawing order: a lower z first, then reading order (what the page does, compose.ts). */
export const drawOrderOf = (cells: readonly Pick<ThumbCell, 'z'>[]): number[] =>
  cells.map((_, i) => i).sort((a, b) => (cells[a].z ?? 0) - (cells[b].z ?? 0) || a - b);

const overlapShare = (a: Box, b: Box): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.max(1e-6, Math.min(a.w * a.h, b.w * b.h)) : 0;
};

/**
 * For each cell, the cells drawn on top of it (an inset). Two leaning panels share a strip of their boxes and are
 * neighbours, not an inset: a cell counts only when most of it lies on the other.
 */
export const insetHostsOf = (cells: readonly ThumbCell[]): number[][] => {
  const order = drawOrderOf(cells);
  const rank = cells.map((_, i) => order.indexOf(i));
  return cells.map((c, i) => cells.map((_, k) => k).filter((k) => k !== i && rank[k] > rank[i] && cells[k].box.w * cells[k].box.h < c.box.w * c.box.h && overlapShare(c.box, cells[k].box) > 0.6));
};
