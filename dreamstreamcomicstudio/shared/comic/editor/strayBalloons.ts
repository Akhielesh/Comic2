// Balloons that sit in another panel's picture on a page with slanted or round cells: the frames there are bounding
// boxes that overlap, so a balloon inside its own frame can still lie over the picture beside it. Pages of plain frames
// have none. Pure.

import { artModeOf, type Page } from '../doc.js';
import { pointInCell } from '../composition/cells.js';
import type { LetterPlan } from '../lettering/layout.js';

export const strayBalloons = (page: Page, plans: readonly Pick<LetterPlan, 'lineId' | 'x' | 'y' | 'w' | 'h'>[], aspect: number): { lineId: string; n: number; over: number }[] => {
  const shapes = page.composition?.shapes;
  if (!shapes || artModeOf(page) !== 'panels') return [];
  const cells = page.panels.map((p) => ({ n: p.n, box: p.frame!.box, shape: shapes[p.id], lines: new Set(p.lines.map((l) => l.id)) }));
  return plans.flatMap((p) => {
    const own = cells.find((c) => c.lines.has(p.lineId));
    const x = (p.x + p.w / 2) / 1000;
    const y = ((p.y + p.h / 2) / 1000) * aspect;
    if (!own || pointInCell(own.box, own.shape, x, y)) return [];
    const over = cells.find((c) => c !== own && pointInCell(c.box, c.shape, x, y));
    return over ? [{ lineId: p.lineId, n: own.n, over: over.n }] : [];
  });
};
