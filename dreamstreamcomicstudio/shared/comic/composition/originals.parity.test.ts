// Originals parity (LAY-1; docs/features/page-compositions.md): the editorial generators reproduce where the frames sit on
// every story page of the publishable Studio Originals (frame boxes measured by scripts/ops/measureOriginalLayouts.ts,
// numbers only) with a mean IoU of at least 0.85 per book, frames matched in reading order.

import { describe, expect, it } from 'vitest';
import type { Box, CompositionParams } from '../doc';
import { readingOrder } from '../readingOrder';
import fixture from './__fixtures__/originals.json';
import { compositionById, compositionBoxes } from './index';

interface MeasuredPage {
  page: number;
  aspect: number;
  frames: Box[];
}

/** Each book's generators (its editorial family entries); Margin reads right to left. */
const BOOKS: Record<string, { ids: string[]; rtl?: boolean }> = {
  orchard: { ids: ['tier-strips', 'tier-split'] },
  'table-nine': { ids: ['tier-strips', 'tier-split'] },
  harbor: { ids: ['shop-window'] },
  'hat-shop': { ids: ['shop-window'] },
  parrots: { ids: ['field-notes'] },
  fox: { ids: ['field-notes'] },
  'night-atlas': { ids: ['twin-portraits'] },
  'glass-hills': { ids: ['twin-squares'] },
  margin: { ids: ['stagger-pair', 'offset-trio', 'shop-window', 'lone-panel', 'big-top-two', 'two-big-bottom'], rtl: true }
};

const iou = (a: Box, b: Box): number => {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = ix * iy;
  return i / (a.w * a.h + b.w * b.h - i);
};

const SPLITS = Array.from({ length: 9 }, (_, i) => Math.round((0.3 + i * 0.05) * 100) / 100);

/** The best mean IoU any of the book's generators reaches on a page (over the split grid and mirror). */
const bestFor = (page: MeasuredPage, ids: string[], rtl: boolean): number => {
  const measured = readingOrder(page.frames, rtl).map((i) => page.frames[i]);
  let best = 0;
  for (const id of ids) {
    const entry = compositionById(id)!;
    expect(entry, id).toBeDefined();
    const grid: CompositionParams[] = [];
    for (const split of entry.params.split ? SPLITS : [undefined]) {
      for (const mirror of entry.params.mirror ? [false, true] : [false]) grid.push({ ...(split !== undefined ? { split } : {}), ...(mirror ? { mirror: true as const } : {}) });
    }
    for (const params of grid) {
      const boxes = compositionBoxes(entry, { rtl, aspect: page.aspect, params });
      if (boxes.length !== measured.length) continue;
      const mean = measured.reduce((s, f, k) => s + iou(f, boxes[k]), 0) / measured.length;
      if (mean > best) best = mean;
    }
  }
  return best;
};

describe('Originals parity', () => {
  const books = (fixture as { books: Record<string, MeasuredPage[]> }).books;

  it('measures every publishable Original', () => {
    expect(Object.keys(books).sort()).toEqual(Object.keys(BOOKS).sort());
  });

  for (const [book, { ids, rtl }] of Object.entries(BOOKS)) {
    it(`${book}: mean IoU ≥ 0.85`, () => {
      const pages = books[book];
      expect(pages.length).toBeGreaterThan(0);
      const scores = pages.map((p) => bestFor(p, ids, !!rtl));
      const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
      expect(mean).toBeGreaterThanOrEqual(0.85);
    });
  }
});
