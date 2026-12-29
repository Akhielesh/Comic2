// A page's own panels over its card while it is queued or drawing: its cells where it is drawn into them (LAY-2;
// docs/features/page-compositions.md § Drawn to the layout; shaped cells clipped to their shape), else its planned
// panels; the making sweep only once the server says it is drawing; decoration only (aria-hidden, no pointer events, no
// z-index of its own so the card's status overlay stays on top). Synthetic docs.

import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MAKING_SWEEP } from '../../chat/studioDesign';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { applyOp } from '../../../shared/comic/ops';
import { cellsOf } from '../../../shared/comic/composition/cells';
import { CellsSweep, showsLayout } from './CellsSweep';

const ON = { composedPages: true };
const OFF = { composedPages: false };

/** Page 1 of an overlay-lettered book, composed with a cells entry (its frames, shapes and edges planned). */
const composed = (id: string, status: Page['render']['status'] = 'rendering'): ComicDoc => {
  const doc = createEmptyDoc('doc_cells_sweep', 'Synthetic', 1);
  doc.format.layoutFamily = 'action';
  doc.format.layoutVariety = 'bold';
  doc.format.lettering = 'overlay';
  doc.pages = [
    {
      id: 'pg_1',
      n: 1,
      summary: '',
      layout: 'Row 1: one wide panel across the full width (panel 1). Row 2: one wide panel across the full width (panel 2).',
      render: emptyRender(),
      balloons: [],
      panels: [1, 2].map((n) => ({ id: `pn_${n}`, n, size: 'wide', shot: 'medium', action: 'a', castIds: [], lines: [] }))
    } as unknown as Page
  ];
  const next = applyOp(doc, { op: 'page_composition', pageId: 'pg_1', composition: { id, v: 1, by: 'person' } });
  next.pages[0] = { ...next.pages[0], render: { ...emptyRender(), status } } as Page;
  return next;
};

afterEach(cleanup);

describe('CellsSweep', () => {
  it('sweeps each cell at its frame while the page draws into its cells', () => {
    const doc = composed('slant-pair');
    const page = doc.pages[0];
    render(<CellsSweep doc={doc} page={page} caps={ON} />);
    const sweep = screen.getByTestId('cells-sweep');
    expect(sweep.getAttribute('aria-hidden')).toBe('true');
    expect(sweep.className).toContain('pointer-events-none');
    expect(sweep.className).not.toMatch(/\bz-/);
    const cells = Array.from(sweep.querySelectorAll<HTMLElement>('[data-cell]'));
    const planned = cellsOf(doc, page);
    expect(cells.map((c) => c.getAttribute('data-cell'))).toEqual(['pn_1', 'pn_2']);
    cells.forEach((el, i) => {
      expect(el.className).toContain('ds-making-sweep');
      expect(parseFloat(el.style.left)).toBeCloseTo(planned[i].box.x * 100, 2);
      expect(parseFloat(el.style.top)).toBeCloseTo(planned[i].box.y * 100, 2);
      expect(parseFloat(el.style.width)).toBeCloseTo(planned[i].box.w * 100, 2);
      expect(parseFloat(el.style.height)).toBeCloseTo(planned[i].box.h * 100, 2);
      // A slanted cell is clipped to its polygon (and so takes no square border).
      expect(el.style.clipPath).toMatch(/^polygon\(/);
      expect(el.className).not.toContain('border');
    });
  });

  it('clips a round window to an ellipse and keeps a square border on a plain cell', () => {
    const doc = composed('round-window', 'queued');
    const page = doc.pages[0];
    render(<CellsSweep doc={doc} page={page} caps={ON} />);
    const cells = cellsOf(doc, page);
    for (const cell of cells) {
      const el = screen.getByTestId('cells-sweep').querySelector<HTMLElement>(`[data-cell="${cell.panelId}"]`)!;
      if (cell.shape?.kind === 'ellipse') expect(el.style.clipPath).toBe('ellipse(50% 50% at 50% 50%)');
      else if (!cell.shape) {
        expect(el.style.clipPath).toBe('');
        expect(el.className).toContain('border');
      }
    }
    expect(cells.some((c) => c.shape?.kind === 'ellipse')).toBe(true);
  });

  it('a page not drawn into cells shows its planned panels, with the flag off too', () => {
    const drawing = composed('slant-pair', 'rendering');
    // Lettering in the art: not a cells book, and still the page's own panels.
    const inArt = { ...drawing, format: { ...drawing.format, lettering: 'in_art' as const } };
    for (const [doc, caps] of [[drawing, OFF], [drawing, null], [inArt, ON]] as const) {
      const { unmount } = render(<CellsSweep doc={doc} page={doc.pages[0]} caps={caps} />);
      const boxes = Array.from(screen.getByTestId('cells-sweep').querySelectorAll('[data-cell]')).map((el) => el.getAttribute('data-cell'));
      expect(boxes).toEqual(doc.pages[0].panels.map((p) => p.id));
      unmount();
    }
  });

  it('sweeps only once the server says the page is drawing: a queued page holds still', () => {
    const sweeping = (status: 'queued' | 'rendering') => {
      const doc = composed('slant-pair', status);
      const { unmount } = render(<CellsSweep doc={doc} page={doc.pages[0]} caps={ON} />);
      const cells = Array.from(screen.getByTestId('cells-sweep').querySelectorAll('[data-cell]'));
      const moving = cells.filter((el) => MAKING_SWEEP.split(' ').every((c) => el.className.includes(c)));
      unmount();
      return [moving.length, cells.length];
    };
    const [still, all] = sweeping('queued');
    expect(still).toBe(0);
    expect(sweeping('rendering')).toEqual([all, all]);
  });

  it('shows nothing once the page is drawn, or failed, or has no panels', () => {
    for (const status of ['ready', 'failed'] as const) expect(showsLayout(composed('slant-pair', status).pages[0])).toBe(false);
    const doc = composed('slant-pair');
    expect(showsLayout({ ...doc.pages[0], panels: [] })).toBe(false);
    const { container } = render(<CellsSweep doc={composed('slant-pair', 'ready')} page={composed('slant-pair', 'ready').pages[0]} caps={ON} />);
    expect(container.innerHTML).toBe('');
  });
});
