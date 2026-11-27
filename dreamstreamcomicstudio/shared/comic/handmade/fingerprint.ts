// The artist's hand, measured on the child's cover (the look's baseline). Pure, $0, no model anywhere.
//
//   strokeW    the marker's width: for every dark ink pixel, the shorter of its horizontal and vertical ink runs; the
//              median of those, as a fraction of the page width (a stroke crossed at right angles is its width).
//   crayonHf   the crayon's stroke texture: the mean local contrast (a pixel against its 3×3 mean) inside crayon fills.
//   shadingLf  slow tone change across fills: the spread of the fills' tone once the strokes are blurred away.
//   detail     how busy the drawing is: the share of the drawing's area that is an edge.
//   palette    the crayons (palette.ts, k-means over chromatic ink).
//
// The title and the by-line are writing, not drawing: their boxes are left out. Each measure is 0..1.

import { boxBlur, chromaOf, lumaOf, makePlane, type Rgba, type YieldFn } from './image.js';
import { paletteOf } from './palette.js';
import type { Box1000, HandFingerprint } from './types.js';

/** Dark marker ink (light paper, crayon and pale rules are not). */
export const isMarker = (r: number, g: number, b: number): boolean => lumaOf(r, g, b) < 105 && chromaOf(r, g, b) < 80;
/** Crayon: chromatic, not dark marker. */
export const isCrayon = (r: number, g: number, b: number): boolean => chromaOf(r, g, b) > 45 && lumaOf(r, g, b) >= 70;

const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/** A mask of the pixels inside any of `boxes` (per-mille of the image). */
export const boxMask = (w: number, h: number, boxes: readonly Box1000[]): Uint8Array => {
  const mask = new Uint8Array(w * h);
  for (const b of boxes) {
    const x0 = Math.max(0, Math.floor((b[0] / 1000) * w));
    const y0 = Math.max(0, Math.floor((b[1] / 1000) * h));
    const x1 = Math.min(w, Math.ceil(((b[0] + b[2]) / 1000) * w));
    const y1 = Math.min(h, Math.ceil(((b[1] + b[3]) / 1000) * h));
    for (let y = y0; y < y1; y += 1) mask.fill(1, y * w + x0, y * w + x1);
  }
  return mask;
};

const median = (values: number[]): number => {
  if (!values.length) return 0;
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** The marker's width in pixels (median of the shorter ink run through each ink pixel). */
export const strokeWidthPx = (img: Rgba, skip?: Uint8Array): number => {
  const { w, h, data } = img;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) if (!skip?.[i] && isMarker(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])) ink[i] = 1;
  const hRun = new Uint16Array(w * h);
  for (let y = 0; y < h; y += 1) {
    let x = 0;
    while (x < w) {
      if (!ink[y * w + x]) {
        x += 1;
        continue;
      }
      let e = x;
      while (e < w && ink[y * w + e]) e += 1;
      for (let k = x; k < e; k += 1) hRun[y * w + k] = Math.min(65535, e - x);
      x = e;
    }
  }
  const runs: number[] = [];
  for (let x = 0; x < w; x += 1) {
    let y = 0;
    while (y < h) {
      if (!ink[y * w + x]) {
        y += 1;
        continue;
      }
      let e = y;
      while (e < h && ink[e * w + x]) e += 1;
      // Every other pixel is enough for a median, and keeps a 2048 px cover fast.
      for (let k = y; k < e; k += 2) runs.push(Math.min(hRun[k * w + x], e - y));
      y = e;
    }
  }
  return median(runs);
};

/**
 * The hand's measures on a cleaned cover. `exclude`: boxes that are writing, not drawing (the title, the by-line).
 * Async only for the blur (it yields between rows on the server).
 */
export async function measureHand(img: Rgba, opts: { exclude?: readonly Box1000[]; palette?: string[]; tick?: YieldFn } = {}): Promise<HandFingerprint> {
  const { w, h, data } = img;
  const skip = opts.exclude?.length ? boxMask(w, h, opts.exclude) : undefined;
  const strokeW = w > 0 ? strokeWidthPx(img, skip) / w : 0;

  // Fills and their tone.
  const L = makePlane(w, h);
  const fill = new Uint8Array(w * h);
  let fills = 0;
  let edges = 0;
  let drawn = 0;
  for (let i = 0; i < w * h; i += 1) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    L.data[i] = lumaOf(r, g, b);
    if (skip?.[i]) continue;
    if (isCrayon(r, g, b)) {
      fill[i] = 1;
      fills += 1;
    }
  }
  // Edge density over the drawing (ink or crayon), by a simple gradient.
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      if (skip?.[i]) continue;
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      if (!fill[i] && !isMarker(r, g, b)) continue;
      drawn += 1;
      const gx = Math.abs(L.data[i + 1] - L.data[i - 1]);
      const gy = Math.abs(L.data[i + w] - L.data[i - w]);
      if (gx + gy > 60) edges += 1;
    }
  }
  // Local contrast inside fills (the crayon's strokes), against a 3×3 mean.
  if (opts.tick) await opts.tick();
  const near = await boxBlur(L, 1, opts.tick);
  const wide = await boxBlur(L, Math.max(2, Math.round(Math.min(w, h) / 40)), opts.tick);
  let hf = 0;
  let lfSum = 0;
  let lfSq = 0;
  for (let i = 0; i < w * h; i += 1) {
    if (!fill[i]) continue;
    hf += Math.abs(L.data[i] - near.data[i]);
    lfSum += wide.data[i];
    lfSq += wide.data[i] * wide.data[i];
  }
  const crayonHf = fills ? clamp01(hf / fills / 40) : 0;
  const mean = fills ? lfSum / fills : 0;
  const shadingLf = fills ? clamp01(Math.sqrt(Math.max(0, lfSq / fills - mean * mean)) / 64) : 0;
  const detail = drawn ? clamp01(edges / drawn) : 0;
  return {
    strokeW: r4(strokeW),
    crayonHf: r4(crayonHf),
    shadingLf: r4(shadingLf),
    detail: r4(detail),
    palette: opts.palette?.length ? opts.palette.slice(0, 12) : paletteOf(img)
  };
}
