// While a page is drawn into its cells (LAY-2; docs/features/page-compositions.md § Drawn to the layout): the page's
// cells over its card, each with the making sweep, so the person sees the layout the drawing is following. Decoration
// only (aria-hidden): the card's own overlay says the words ("Drawing page 3"). Shapes follow the cell (a polygon or
// an ellipse clip); no timer of its own, and the sweep holds under reduced motion (styles/ds-motion.css). It sits in
// the page's children: over the art (a redraw shows its old drawing through the cells), under the card's status overlay
// (DOM order; no z-index of its own).

import React from 'react';
import { cn } from '../../../lib/utils';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { cellsMode, cellsOf, type Cell } from '../../../shared/comic/composition/cells';
import { MAKING_SWEEP } from '../../chat/studioDesign';

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

/** The clip for a shaped cell (its points are in its frame's units). */
const clipOf = (cell: Cell): string | undefined => {
  if (cell.shape?.kind === 'ellipse') return 'ellipse(50% 50% at 50% 50%)';
  if (cell.shape?.kind === 'poly' && cell.shape.pts.length >= 6) {
    const pts: string[] = [];
    for (let i = 0; i + 1 < cell.shape.pts.length; i += 2) pts.push(`${pct(cell.shape.pts[i])} ${pct(cell.shape.pts[i + 1])}`);
    return `polygon(${pts.join(', ')})`;
  }
  return undefined;
};

/** Whether a page shows its cells sweeping: drawing now, into its cells, for this person. */
export const sweepsCells = (doc: ComicDoc, page: Page, caps: { composedPages?: boolean } | null | undefined): boolean =>
  (page.render.status === 'queued' || page.render.status === 'rendering') && cellsMode(doc, page, caps);

export const CellsSweep: React.FC<{ doc: ComicDoc; page: Page; caps: { composedPages?: boolean } | null | undefined }> = ({ doc, page, caps }) => {
  if (!sweepsCells(doc, page, caps)) return null;
  return (
    <div aria-hidden data-testid="cells-sweep" className="pointer-events-none absolute inset-0">
      {cellsOf(doc, page).map((cell) => {
        const clip = clipOf(cell);
        return (
          <div
            key={cell.panelId}
            data-cell={cell.panelId}
            className={cn('absolute bg-ds-well/70', !clip && 'border border-ds-hairline', MAKING_SWEEP)}
            style={{ left: pct(cell.box.x), top: pct(cell.box.y), width: pct(cell.box.w), height: pct(cell.box.h), ...(clip ? { clipPath: clip } : {}) }}
          />
        );
      })}
    </div>
  );
};

export default CellsSweep;
