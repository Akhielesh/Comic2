// The artist's hand, measured. Pure, $0, no model anywhere. Two callers share it:
//   - Handmade Books (NB-3/NB-4): measureHand on the cleaned cover and styleMeter on each drawn page, below, unchanged;
//   - Your drawings lead (style-from-drawings.md): measureStyle on any sample at one canonical size, and bandsOf for
//     the person's own tolerance bands across their samples.
//
// measureHand:
//   strokeW    the marker's width: for every dark ink pixel, the shorter of its horizontal and vertical ink runs; the
//              median of those, as a fraction of the page width (a stroke crossed at right angles is its width).
//   crayonHf   the crayon's stroke texture: the mean local contrast (a pixel against its 3×3 mean) inside crayon fills.
//   shadingLf  slow tone change across fills: the spread of the fills' tone once the strokes are blurred away.
//   detail     how busy the drawing is: the share of the drawing's area that is an edge.
//   palette    the crayons (palette.ts, k-means over chromatic ink).
//
// The title and the by-line are writing, not drawing: their boxes are left out. Each measure is 0..1.

import type { FingerprintBands, StyleFingerprint, StyleMeasure } from '../doc.js';
import { boxBlur, chromaOf, deltaE2000, fitLong, fromHex, labQuick, lumaOf, makePlane, quantileByte, resizeArea, rgbToLab, type Rgba, type YieldFn } from '../handmade/image.js';
import { paletteOf } from '../handmade/palette.js';
import type { Box1000, HandFingerprint, HandmadeFit, HandmadeFitFlag } from '../handmade/types.js';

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

// ── Any sample's hand (Your drawings lead) ───────────────────────────────────
//
// measureStyle reads one sample at a canonical size (MEASURE_LONG px on the long edge, area-averaged), so a 512 px and a
// 1024 px copy of the same drawing measure alike. Paper is the bright end of the image (its 90th luma percentile); ink
// is what is clearly darker than the paper; colour is chromatic non-ink.
//
//   strokeW     line width: the median of the shorter ink run through each ink pixel, as a fraction of the width.
//   strokeVar   how much that width wobbles: the inter-quartile spread of the runs over their median (÷ 2).
//   lineDark    how dark the lines are (1 − the luma of their darkest tenth).
//   textureHf   texture inside colour: mean local contrast against a 3×3 mean.
//   shadingLf   slow tone change within a colour (the spread of the smooth tone, per hue).
//   edgeDensity share of the whole image that is an edge.
//   detail      share of the drawn area (ink or colour) that is an edge.
//   chroma      mean colourfulness of the colour (÷ 255).
//   satMean     mean saturation of the drawn area.
//   whiteSpace  share of the image that is bare paper.
//   screentone  how much of the image is a dot screen: grey tone made of fine dots (× 4).
//   palette     palette.ts over the sample.

/** The long edge every sample is measured at. */
export const MEASURE_LONG = 512;
/** The numeric measures, in a fixed order (bands, tests, the eval). */
export const STYLE_MEASURES: readonly StyleMeasure[] = ['strokeW', 'strokeVar', 'lineDark', 'textureHf', 'shadingLf', 'edgeDensity', 'detail', 'chroma', 'satMean', 'whiteSpace', 'screentone'];

/** Every ink run width through `ink`: the shorter of its horizontal and vertical runs (every other pixel down a column, as strokeWidthPx). */
const inkRuns = (ink: Uint8Array, w: number, h: number): number[] => {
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
      for (let k = y; k < e; k += 2) runs.push(Math.min(hRun[k * w + x], e - y));
      y = e;
    }
  }
  return runs;
};

/** The darkest tenth of the ink (its 10th luma percentile, from a histogram): the line's own colour, not its soft edge. */
const darkest = (hist: Uint32Array, count: number): number => {
  let seen = 0;
  for (let v = 0; v < hist.length; v += 1) {
    seen += hist[v];
    if (seen >= count * 0.1) return v;
  }
  return 255;
};

/** One sample's measured hand (StyleFingerprint), at the canonical size. Async only for the blurs (yields on the server). */
export async function measureStyle(source: Rgba, opts: { tick?: YieldFn } = {}): Promise<StyleFingerprint> {
  const size = fitLong(source.w, source.h, MEASURE_LONG);
  const img = size.w === source.w && size.h === source.h ? source : resizeArea(source, size.w, size.h);
  const { w, h, data } = img;
  const n = w * h;
  const L = makePlane(w, h);
  const C = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    L.data[i] = lumaOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    C[i] = chromaOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  }
  const paper = Math.max(96, quantileByte(L.data, 0.9));
  const inkMax = paper * 0.55;
  const ink = new Uint8Array(n);
  const colour = new Uint8Array(n);
  let inkCount = 0;
  const inkLuma = new Uint32Array(256);
  let colourCount = 0;
  let chromaSum = 0;
  let drawn = 0;
  let satSum = 0;
  let paperCount = 0;
  for (let i = 0; i < n; i += 1) {
    const l = L.data[i];
    const c = C[i];
    if (l <= inkMax && c < 50) {
      ink[i] = 1;
      inkCount += 1;
      inkLuma[Math.min(255, Math.round(l))] += 1;
    } else if (c > 40) {
      colour[i] = 1;
      colourCount += 1;
      chromaSum += c;
    } else if (l >= paper - 14) paperCount += 1;
    if (ink[i] || colour[i]) {
      drawn += 1;
      const mx = Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
      satSum += mx > 0 ? c / mx : 0;
    }
  }
  const runs = inkRuns(ink, w, h).sort((a, b) => a - b);
  const at = (q: number) => (runs.length ? runs[Math.min(runs.length - 1, Math.floor(q * runs.length))] : 0);
  const med = at(0.5);
  const strokeW = w > 0 ? med / w : 0;
  const strokeVar = med > 0 ? clamp01((at(0.75) - at(0.25)) / med / 2) : 0;

  let edges = 0;
  let drawnEdges = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const g = Math.abs(L.data[i + 1] - L.data[i - 1]) + Math.abs(L.data[i + w] - L.data[i - w]);
      if (g <= 60) continue;
      edges += 1;
      if (ink[i] || colour[i]) drawnEdges += 1;
    }
  }
  if (opts.tick) await opts.tick();
  const near = await boxBlur(L, 1, opts.tick);
  const wide = await boxBlur(L, Math.max(2, Math.round(Math.min(w, h) / 40)), opts.tick);
  // Shading is tone drifting within one colour: the spread of the smooth tone per hue (12 bins), weighted by area. A page
  // of flat colours has many tones, but each hue keeps one.
  const bins = Array.from({ length: 12 }, () => ({ n: 0, s: 0, q: 0 }));
  let hf = 0;
  let tone = 0;
  for (let i = 0; i < n; i += 1) {
    if (colour[i]) {
      hf += Math.abs(L.data[i] - near.data[i]);
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      // Edges and grain (a pixel far from its 3×3 mean) are texture, not shading.
      if (Math.abs(L.data[i] - near.data[i]) > 12) continue;
      const hue = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b);
      const bin = bins[Math.min(11, Math.floor(((hue + Math.PI) / (2 * Math.PI)) * 12))];
      const v = near.data[i];
      bin.n += 1;
      bin.s += v;
      bin.q += v * v;
    } else if (C[i] < 40 && Math.abs(L.data[i] - near.data[i]) > 25) {
      // A dot screen: grey tone made of fine dots (the blurred tone mid-grey, the pixel far from its neighbours).
      const t = wide.data[i] / paper;
      if (t > 0.2 && t < 0.85) tone += 1;
    }
  }
  let lfVar = 0;
  let smooth = 0;
  for (const bin of bins) smooth += bin.n;
  for (const bin of bins) if (bin.n) lfVar += Math.max(0, bin.q / bin.n - (bin.s / bin.n) ** 2) * bin.n;
  return {
    strokeW: r4(strokeW),
    strokeVar: r4(strokeVar),
    lineDark: r4(inkCount ? 1 - darkest(inkLuma, inkCount) / 255 : 0),
    textureHf: r4(colourCount ? clamp01(hf / colourCount / 40) : 0),
    shadingLf: r4(smooth ? clamp01(Math.sqrt(lfVar / smooth) / 64) : 0),
    edgeDensity: r4(n ? clamp01(edges / n) : 0),
    detail: r4(drawn ? clamp01(drawnEdges / drawn) : 0),
    chroma: r4(colourCount ? clamp01(chromaSum / colourCount / 255) : 0),
    satMean: r4(drawn ? clamp01(satSum / drawn) : 0),
    whiteSpace: r4(n ? paperCount / n : 0),
    screentone: r4(n ? clamp01((tone / n) * 4) : 0),
    palette: paletteOf(img)
  };
}

/** The k of mean ± k·sd. */
export const BAND_K = 2;

/**
 * The narrowest half-width a band may have, for a mean `m`: NB-4's meter multipliers (STYLE_METER) for the measures it
 * has (stroke 0.6–1.8×, texture ≥ 0.4×, shading ≤ 2×, detail ≤ 2×), a small absolute floor for the rest, so one sample
 * (sd 0) still gets a fair band.
 */
const floorOf = (k: StyleMeasure, m: number): { lo: number; hi: number } => {
  switch (k) {
    case 'strokeW':
      return { lo: m * (1 - STYLE_METER.stroke[0]), hi: m * (STYLE_METER.stroke[1] - 1) };
    case 'textureHf':
      return { lo: m * (1 - STYLE_METER.crayonMin), hi: 1 };
    case 'shadingLf':
      return { lo: m, hi: Math.max(m * (STYLE_METER.shadingMax - 1), 0.03) };
    case 'detail':
    case 'edgeDensity':
      return { lo: m * 0.5, hi: Math.max(m * (STYLE_METER.detailMax - 1), 0.05) };
    default:
      return { lo: 0.08, hi: 0.08 };
  }
};

/**
 * Each measure's band across the samples: mean ± max(k·sd, the floor), clamped to 0..1. No samples: the whole range.
 * Mixed with a Studio Original's look (≤ 2 sources, style/mix.ts): the measures in `bySource.measures` take their band
 * from `bySource.fps` (the Original's crops for colour, fill and texture), the rest from `fps` (the person's drawings),
 * so each band stays explainable by the source its traits come from.
 */
export const bandsOf = (fps: readonly StyleFingerprint[], bySource?: { fps: readonly StyleFingerprint[]; measures: readonly StyleMeasure[] }): FingerprintBands => {
  const out = {} as FingerprintBands;
  const other = bySource && bySource.fps.length ? new Set(bySource.measures) : undefined;
  for (const k of STYLE_MEASURES) {
    const vs = (other?.has(k) ? bySource!.fps : fps).map((f) => f[k]).filter((v): v is number => Number.isFinite(v));
    if (!vs.length) {
      out[k] = [0, 1];
      continue;
    }
    const m = vs.reduce((s, v) => s + v, 0) / vs.length;
    const sd = Math.sqrt(vs.reduce((s, v) => s + (v - m) * (v - m), 0) / vs.length);
    const f = floorOf(k, m);
    out[k] = [r4(clamp01(m - Math.max(BAND_K * sd, f.lo))), r4(clamp01(m + Math.max(BAND_K * sd, f.hi)))];
  }
  return out;
};

/** The samples' mean of each measure (StyleProfile.centre: what samplesSpec writes words from). */
export const centreOf = (fps: readonly StyleFingerprint[]): Record<StyleMeasure, number> => {
  const out = {} as Record<StyleMeasure, number>;
  for (const k of STYLE_MEASURES) {
    const vs = fps.map((f) => f[k]).filter((v): v is number => Number.isFinite(v));
    out[k] = vs.length ? r4(vs.reduce((s, v) => s + v, 0) / vs.length) : 0;
  }
  return out;
};
