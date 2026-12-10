// When two pages are "the same" (owner decision 14; LAY-1): a different panel count, a different set of insets, or any
// frame edge (in reading order) moved by at least COMPOSE_LIMITS.signatureEdge of the page makes them differ. The one
// home of that rule: the Director's no-repeat rule, the Layout sheet's "Same as page N" and the metrics all call it.

import type { Box } from '../doc.js';
import { COMPOSE_LIMITS } from '../limits.js';

const inside = (o: Box, i: Box) => i.x >= o.x - 1e-6 && i.y >= o.y - 1e-6 && i.x + i.w <= o.x + o.w + 1e-6 && i.y + i.h <= o.y + o.h + 1e-6;

/** Reading indexes of frames that sit inside a larger frame (insets). */
export const insetsOf = (boxes: readonly Box[]): number[] =>
  boxes.map((b, i) => (boxes.some((o, k) => k !== i && o.w * o.h > b.w * b.h && inside(o, b)) ? i : -1)).filter((i) => i >= 0);

/** The largest move of any frame edge between two pages with the same panel count (page fractions). */
export const edgeDistance = (a: readonly Box[], b: readonly Box[]): number => {
  let max = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const p = a[i];
    const q = b[i];
    max = Math.max(max, Math.abs(p.x - q.x), Math.abs(p.y - q.y), Math.abs(p.x + p.w - (q.x + q.w)), Math.abs(p.y + p.h - (q.y + q.h)));
  }
  return max;
};

/** True when two pages' frames differ by the owner's rule. */
export const differs = (a: readonly Box[], b: readonly Box[]): boolean => {
  if (a.length !== b.length) return true;
  const ia = insetsOf(a);
  const ib = insetsOf(b);
  if (ia.length !== ib.length || ia.some((v, i) => v !== ib[i])) return true;
  return edgeDistance(a, b) >= COMPOSE_LIMITS.signatureEdge - 1e-9;
};
