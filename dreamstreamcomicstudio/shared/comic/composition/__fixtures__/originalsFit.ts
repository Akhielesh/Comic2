// How the Originals' own frames are compared with a design's plate (LAY-5; docs/features/page-compositions.md § The
// Originals' designs): each book's LAY-1 generators, placed in the plate's live area, against the frames measured on
// its pages (originals.json). One copy for the parity test (originalDesigns.parity.test.ts) and the `originals-parity`
// QA scene, so the scene draws exactly the frames the test scores. Measured numbers only: no pixels, no crops.

import type { Box, CompositionParams } from '../../doc.js';
import { readingOrder } from '../../readingOrder.js';
import { compositionById, compositionBoxes } from '../index.js';
import { ORIGINAL_DESIGNS, type OriginalDesign } from '../originalDesigns.js';
import { PLATE_W } from '../plate.js';

/** One Original page as measured: its shape (width / height) and its frames, as fractions of the page. */
export interface MeasuredFramePage {
  page: number;
  aspect: number;
  frames: Box[];
}

/** Each book's LAY-1 generators (as in originals.parity.test.ts); Margin reads right to left. */
export const GENERATORS: Record<string, { ids: string[]; rtl?: boolean }> = {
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

export const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const iou = (a: Box, b: Box): number => {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = ix * iy;
  return i / (a.w * a.h + b.w * b.h - i);
};

export const unionOf = (bs: readonly Box[]): Box => {
  const x0 = Math.min(...bs.map((b) => b.x));
  const y0 = Math.min(...bs.map((b) => b.y));
  const x1 = Math.max(...bs.map((b) => b.x + b.w));
  const y1 = Math.max(...bs.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

/** The art area a design leaves on a page of this shape (outer width / height): what its plate is drawn around. */
export const artAspect = (o: OriginalDesign, pageAspect: number): number => {
  const e = o.entry;
  const band = e.band.max > 0 ? 0.022 + e.band.min : 0;
  const liveH = PLATE_W / pageAspect - (e.margin.top + e.margin.bottom + band) * PLATE_W;
  return (PLATE_W * (1 - 2 * e.margin.side)) / liveH;
};

const SPLITS = Array.from({ length: 9 }, (_, i) => Math.round((0.3 + i * 0.05) * 100) / 100);

/** The book's best layout for one measured page: its frames placed in the live area, in the page's reading order. */
export interface FrameFit {
  /** Mean IoU against the measured frames (0 when no generator has as many frames). */
  score: number;
  /** The layout's frames, as fractions of the plate (the k-th against the k-th measured frame in reading order). */
  boxes: Box[];
  /** The measured frames in the same reading order. */
  measured: Box[];
  id?: string;
  params?: CompositionParams;
}

/** The best mean IoU the book's generators reach on one Original page, placed in the plate's live area. */
export function bestFit(key: string, page: MeasuredFramePage, live: Box): FrameFit {
  const { ids, rtl = false } = GENERATORS[key] ?? { ids: [] };
  const aspect = artAspect(ORIGINAL_DESIGNS[key as keyof typeof ORIGINAL_DESIGNS], page.aspect);
  const measured = readingOrder(page.frames, rtl).map((i) => page.frames[i]);
  let best: FrameFit = { score: 0, boxes: [], measured };
  for (const id of ids) {
    const entry = compositionById(id);
    if (!entry) continue;
    for (const split of entry.params.split ? SPLITS : [undefined]) {
      for (const mirror of entry.params.mirror ? [false, true] : [false]) {
        const params: CompositionParams = { ...(split !== undefined ? { split } : {}), ...(mirror ? { mirror: true as const } : {}) };
        const boxes = compositionBoxes(entry, { rtl, aspect, params });
        if (boxes.length !== measured.length) continue;
        const u = unionOf(boxes);
        const placed = boxes.map((b) => ({
          x: live.x + ((b.x - u.x) / u.w) * live.w,
          y: live.y + ((b.y - u.y) / u.h) * live.h,
          w: (b.w / u.w) * live.w,
          h: (b.h / u.h) * live.h
        }));
        const score = measured.reduce((s, f, k) => s + iou(f, placed[k]), 0) / measured.length;
        if (score > best.score) best = { score, boxes: placed, measured, id, params };
      }
    }
  }
  return best;
}
