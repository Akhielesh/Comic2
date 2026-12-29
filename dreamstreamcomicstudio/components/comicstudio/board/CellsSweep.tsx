// While a page is drawn: its own panels over its card, so the person sees the layout the drawing is following. A page
// drawn into its cells (LAY-2; docs/features/page-compositions.md § Drawn to the layout) shows the cells and their
// shapes; any other page shows its planned panels. Under them an undrawn page's plan sketch says each panel's shot and
// action; a redraw shows its old drawing through them.
//
// The server draws a page as one picture and reports the page, never a panel, so nothing here claims a panel is done:
// the panels sweep only once the server says the page is drawing (a queued page holds still), and the card's overlay
// says the words and the time so far. Decoration only (aria-hidden); no timer of its own, and the sweep holds under
// reduced motion (styles/ds-motion.css). It sits in the page's children: over the art, under the card's status overlay
// (DOM order; no z-index of its own).

import React from 'react';
import { cn } from '../../../lib/utils';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { cellsMode, cellsOf, type Cell } from '../../../shared/comic/composition/cells';
import { MAKING_SWEEP } from '../../chat/studioDesign';
import { hasImage } from './boardModel';
import { panelBoxesFor } from './pageLayout';

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

/** The clip for a shaped cell (its points are in its frame's units). */
const clipOf = (cell: Pick<Cell, 'shape'>): string | undefined => {
  if (cell.shape?.kind === 'ellipse') return 'ellipse(50% 50% at 50% 50%)';
  if (cell.shape?.kind === 'poly' && cell.shape.pts.length >= 6) {
    const pts: string[] = [];
    for (let i = 0; i + 1 < cell.shape.pts.length; i += 2) pts.push(`${pct(cell.shape.pts[i])} ${pct(cell.shape.pts[i + 1])}`);
    return `polygon(${pts.join(', ')})`;
  }
  return undefined;
};

type Caps = { composedPages?: boolean } | null | undefined;

/** Whether a page's layout shows over its card: waiting its turn, or drawing now. */
export const showsLayout = (page: Page): boolean => (page.render.status === 'queued' || page.render.status === 'rendering') && page.panels.length > 0;

/** The page's panels as the drawing follows them: its cells where it is drawn into them, else its planned boxes. */
const panelsOf = (doc: ComicDoc, page: Page, caps: Caps): Pick<Cell, 'panelId' | 'box' | 'shape'>[] => {
  if (cellsMode(doc, page, caps)) return cellsOf(doc, page);
  const boxes = panelBoxesFor(doc, page);
  return page.panels.flatMap((p, i) => (boxes[i] ? [{ panelId: p.id, box: boxes[i] }] : []));
};

export const CellsSweep: React.FC<{ doc: ComicDoc; page: Page; caps: Caps }> = ({ doc, page, caps }) => {
  if (!showsLayout(page)) return null;
  const drawing = page.render.status === 'rendering';
  const over = hasImage(page.render);
  return (
    <div aria-hidden data-testid="cells-sweep" className="pointer-events-none absolute inset-0">
      {panelsOf(doc, page, caps).map((cell) => {
        const clip = clipOf(cell);
        return (
          <div
            key={cell.panelId}
            data-cell={cell.panelId}
            className={cn('absolute', over && 'bg-ds-well/70', !clip && 'border border-ds-hairline', drawing && MAKING_SWEEP)}
            style={{ left: pct(cell.box.x), top: pct(cell.box.y), width: pct(cell.box.w), height: pct(cell.box.h), ...(clip ? { clipPath: clip } : {}) }}
          />
        );
      })}
    </div>
  );
};

export default CellsSweep;
