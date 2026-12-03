// The by-line hidden on a copy of the child's cover (shared and public copies only): the box over the artist's name,
// grown a little, filled with the notebook's own paper, drawn by code from the measured PaperSpec, its rules and margin
// laid in the page's own coordinates so they run on straight through the patch. No model, no blur, nothing invented:
// paper where the name was. Without a measured paper the patch takes the tone of the paper just around the box.
// Pure pixels (no I/O); the server stores the result as the cover photo's `publicFlat` (handmade/flatten.ts), and
// passes a `tick` that yields to the event loop every YIELD_ROWS rows, so a big box never stalls other requests.

import { paperPainter } from './paper.js';
import { rectOfBox } from './board.js';
import { forRows, toHex, type Rgba, type YieldFn } from './image.js';
import { MASK_PAD, maskedBoxOf } from './publicCover.js';
import type { Box1000, PaperSpec } from './types.js';

export { MASK_PAD };

/** The paper tone around a rect: the median of a band just outside it (light pixels only, so ink nearby never counts). */
const borderTone = (img: Rgba, r: { x: number; y: number; w: number; h: number }): string => {
  const band = Math.max(2, Math.round(Math.min(img.w, img.h) * 0.01));
  const xs: number[][] = [];
  const take = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
    const p = (y * img.w + x) * 4;
    const px = [img.data[p], img.data[p + 1], img.data[p + 2]];
    if (px[0] + px[1] + px[2] > 3 * 150) xs.push(px);
  };
  for (let x = r.x - band; x < r.x + r.w + band; x += 2) {
    for (let k = 1; k <= band; k += 1) {
      take(x, r.y - k);
      take(x, r.y + r.h + k - 1);
    }
  }
  for (let y = r.y; y < r.y + r.h; y += 2) {
    for (let k = 1; k <= band; k += 1) {
      take(r.x - k, y);
      take(r.x + r.w + k - 1, y);
    }
  }
  if (!xs.length) return '#f5f3ec';
  const at = (c: number) => {
    const v = xs.map((p) => p[c]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  return toHex(at(0), at(1), at(2));
};

/**
 * A copy of `img` with the by-line box (grown by MASK_PAD on each side) filled with paper. `paper` is the cover's
 * measured notebook paper; absent, the patch is the plain tone around the box. `tick` is awaited every YIELD_ROWS
 * rows of the box.
 */
export async function maskByline(
  img: Rgba,
  box: Box1000,
  paper: PaperSpec | undefined,
  opts: { seed?: number; tick?: YieldFn } = {}
): Promise<Rgba> {
  const out: Rgba = { data: new Uint8ClampedArray(img.data), w: img.w, h: img.h };
  const r = rectOfBox(img, maskedBoxOf(box));
  const spec: PaperSpec = paper ?? { base: borderTone(img, r), aspect: img.w / Math.max(1, img.h) };
  const paint = paperPainter(spec, { x: 0, y: 0, w: img.w, h: img.h }, opts.seed ?? 7, 0.6);
  await forRows(r.h, opts.tick, (row) => {
    const y = r.y + row;
    for (let x = r.x; x < r.x + r.w; x += 1) {
      const [pr, pg, pb] = paint(x, y);
      const p = (y * img.w + x) * 4;
      out.data[p] = pr;
      out.data[p + 1] = pg;
      out.data[p + 2] = pb;
      out.data[p + 3] = 255;
    }
  });
  return out;
}
