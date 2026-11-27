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

import { boxBlur, chromaOf, deltaE2000, fromHex, labQuick, lumaOf, makePlane, rgbToLab, type Rgba, type YieldFn } from './image.js';
import { paletteOf } from './palette.js';
import type { Box1000, HandFingerprint, HandmadeFit, HandmadeFitFlag } from './types.js';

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

// ── The style meter (every drawn page, $0) ───────────────────────────────────
//
// A drawn page against the cover's hand, on the paper-free art (server/src/comic/handmade/paper.ts keeps it): the
// marker within 0.6–1.8× the cover's width, the crayon's texture at least 0.4× the cover's, slow shading at most 2×,
// edge density at most 2×, and crayon off both the cover's palette and a standard 24-crayon set (ΔE2000 > 25) on at
// most 15 % of the fill. Each is 1 inside its band and falls off outside it; any flag keeps the score under the pass
// line (draw.ts handmadePasses: fit ≥ 0.7).

/** A standard box of 24 wax crayons (generic colours, sRGB). */
export const CRAYON_SET: readonly string[] = [
  '#ed0a3f', '#ff3f34', '#ff861f', '#fbe870', '#c5e17a', '#3aa655', '#0095b7', '#0066ff', '#6456b7', '#8359a3',
  '#bb3385', '#ffa6c9', '#af593e', '#fed8b1', '#000000', '#8b8680', '#ffffff', '#ffae42', '#01786f', '#1560bd',
  '#cc474b', '#c8a2c8', '#1fcecb', '#dec98b'
];

/** The bands of the meter (fixed before release by the dev eval; server/scripts/handmadeEval.ts reports against them). */
export const STYLE_METER = {
  stroke: [0.6, 1.8] as const,
  crayonMin: 0.4,
  shadingMax: 2,
  detailMax: 2,
  offPaletteDeltaE: 25,
  offPaletteMax: 0.15,
  /** Below this much crayon on the page (share of its pixels), crayon, shading and palette are not judged. */
  minFill: 0.01,
  /** The score a page with any flag never reaches (under the 0.7 pass line). */
  flaggedCap: 0.65
} as const;

const DEFAULTS = { strokeW: 0.006, crayonHf: 0.3, shadingLf: 0.05, detail: 0.2 } as const;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Inside [lo, hi] → 1; below lo it falls to 0 at 0; above hi it falls to 0 at 2·hi. */
const band = (v: number, lo: number, hi: number): number => {
  if (v >= lo && v <= hi) return 1;
  if (v < lo) return lo > 0 ? Math.max(0, v / lo) : 1;
  return Math.max(0, 1 - (v - hi) / hi);
};

export interface StyleMeterReading {
  fit: HandmadeFit;
  /** The page's own measures (the eval and the tests read them). */
  measured: HandFingerprint;
  /** Share of the fill off both palettes, and of the page that is crayon. */
  offPalette: number;
  fill: number;
}

/** The style meter: how close a drawn page (paper-free) is to the cover's hand. */
export async function styleMeter(art: Rgba, baseline: HandFingerprint, opts: { tick?: YieldFn } = {}): Promise<StyleMeterReading> {
  const measured = await measureHand(art, { palette: baseline.palette.length ? baseline.palette : ['#000000'], ...(opts.tick ? { tick: opts.tick } : {}) });
  const base = {
    strokeW: baseline.strokeW && baseline.strokeW > 0 ? baseline.strokeW : DEFAULTS.strokeW,
    crayonHf: baseline.crayonHf && baseline.crayonHf > 0 ? baseline.crayonHf : DEFAULTS.crayonHf,
    // A cover with flat crayon has almost no slow shading: a floor keeps "2× nothing" from flagging every page.
    shadingLf: Math.max(baseline.shadingLf ?? DEFAULTS.shadingLf, 0.03),
    detail: Math.max(baseline.detail ?? DEFAULTS.detail, 0.05)
  };
  // The fill and its colours.
  const { w, h, data } = art;
  const targets = [...new Set([...baseline.palette, ...CRAYON_SET])].map((hex) => fromHex(hex)).filter((c): c is [number, number, number] => !!c).map((c) => rgbToLab(c[0], c[1], c[2]));
  const lab = [0, 0, 0];
  let fill = 0;
  let off = 0;
  const step = Math.max(1, Math.floor((w * h) / 60000));
  let seen = 0;
  for (let i = 0; i < w * h; i += step) {
    seen += 1;
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    if (!isCrayon(r, g, b)) continue;
    fill += 1;
    labQuick(r, g, b, lab);
    let best = Infinity;
    for (const t of targets) {
      const d = deltaE2000([lab[0], lab[1], lab[2]], t);
      if (d < best) best = d;
      if (best <= STYLE_METER.offPaletteDeltaE) break;
    }
    if (best > STYLE_METER.offPaletteDeltaE) off += 1;
  }
  const fillShare = seen ? fill / seen : 0;
  const offShare = fill ? off / fill : 0;
  const judged = fillShare >= STYLE_METER.minFill;

  const flags: HandmadeFitFlag[] = [];
  const subs: number[] = [];
  const stroke = (measured.strokeW ?? 0) / base.strokeW;
  subs.push(band(stroke, STYLE_METER.stroke[0], STYLE_METER.stroke[1]));
  if (stroke < STYLE_METER.stroke[0]) flags.push('thin_lines');
  const detail = (measured.detail ?? 0) / base.detail;
  subs.push(band(detail, 0, STYLE_METER.detailMax));
  if (detail > STYLE_METER.detailMax) flags.push('too_detailed');
  if (judged) {
    const crayon = (measured.crayonHf ?? 0) / base.crayonHf;
    subs.push(band(crayon, STYLE_METER.crayonMin, Infinity));
    if (crayon < STYLE_METER.crayonMin) flags.push('too_polished');
    const shading = (measured.shadingLf ?? 0) / base.shadingLf;
    subs.push(band(shading, 0, STYLE_METER.shadingMax));
    if (shading > STYLE_METER.shadingMax) flags.push('shading');
    subs.push(band(offShare, 0, STYLE_METER.offPaletteMax));
    if (offShare > STYLE_METER.offPaletteMax) flags.push('off_palette');
  }
  const mean = subs.reduce((s, v) => s + v, 0) / subs.length;
  const score = r3(flags.length ? Math.min(STYLE_METER.flaggedCap, mean) : mean);
  return { fit: { score, flags }, measured, offPalette: r3(offShare), fill: r3(fillShare) };
}
