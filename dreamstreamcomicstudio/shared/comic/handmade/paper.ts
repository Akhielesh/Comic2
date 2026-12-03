// The child's notebook paper: measured from a cleaned page (base tone, blue rules, red margin) and drawn again by code
// wherever the cleanup needs paper (the 3:4 pad, a hand or the floor filled at the border). Pure.

import { chromaOf, fromHex, lumaOf, quantile, quantileByte, toHex, type Rgba } from './image.js';
import type { PaperSpec } from './types.js';

/** Where the page sits on a canvas (px): rules and the margin are laid out in page coordinates. */
export interface PageFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

const median3 = (list: number[][]): [number, number, number] => {
  if (!list.length) return [245, 243, 236];
  const at = (c: number) => {
    const v = list.map((p) => p[c]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  return [at(0), at(1), at(2)];
};

/** Blue-ness of a pixel (a ruled line), and red-ness (the margin). */
const blueOf = (r: number, g: number, b: number) => b - (r + g) / 2;
const redOf = (r: number, g: number, b: number) => r - (g + b) / 2;

const smooth = (p: Float64Array, r: number): Float64Array => {
  const out = new Float64Array(p.length);
  for (let i = 0; i < p.length; i += 1) {
    let s = 0;
    let n = 0;
    for (let k = -r; k <= r; k += 1) {
      const j = i + k;
      if (j < 0 || j >= p.length) continue;
      s += p[j];
      n += 1;
    }
    out[i] = s / n;
  }
  return out;
};

const at = (p: Float64Array, x: number): number => {
  if (x < 0 || x > p.length - 1) return 0;
  const i = Math.floor(x);
  const t = x - i;
  return i + 1 < p.length ? p[i] * (1 - t) + p[i + 1] * t : p[i];
};

/** Rows of ruled lines: the pitch (px) with the strongest regular comb in the row profile, its phase, and the peaks. */
export const findRules = (profile: Float64Array, h: number): { pitch: number; first: number; peaks: number[] } | null => {
  const base = quantile(profile, 0.5);
  const p = smooth(
    profile.map((v) => Math.max(0, v - base)),
    1
  );
  const peakMax = Math.max(...p);
  if (!(peakMax > 4)) return null;
  const minLag = Math.max(4, Math.round(h * 0.015));
  const maxLag = Math.max(minLag + 1, Math.round(h * 0.12));
  let mean = 0;
  for (const v of p) mean += v;
  mean /= p.length;
  let best = 0;
  let bestLag = 0;
  let zero = 0;
  for (let i = 0; i < p.length; i += 1) zero += (p[i] - mean) ** 2;
  if (!zero) return null;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let s = 0;
    for (let i = 0; i + lag < p.length; i += 1) s += (p[i] - mean) * (p[i + lag] - mean);
    const r = s / zero;
    if (r > best + 0.02) {
      best = r;
      bestLag = lag;
    }
  }
  if (best < 0.25 || !bestLag) return null;
  // Refine the pitch: the comb score over fractional pitches near the lag.
  let pitch = bestLag;
  let first = 0;
  let bestComb = -Infinity;
  for (let dp = -1; dp <= 1.0001; dp += 0.05) {
    const pt = bestLag + dp;
    for (let o = 0; o < pt; o += 0.25) {
      let s = 0;
      let n = 0;
      for (let y = o; y < p.length; y += pt) {
        s += at(p, y);
        n += 1;
      }
      const score = n ? s / n : 0;
      if (score > bestComb) {
        bestComb = score;
        pitch = pt;
        first = o;
      }
    }
  }
  // The peaks that really hold a rule (half the strongest comb tooth).
  const peaks: number[] = [];
  for (let y = first; y < p.length; y += pitch) {
    // Snap each tooth to its local maximum.
    let by = y;
    let bv = at(p, y);
    for (let d = -2; d <= 2; d += 0.25) {
      const v = at(p, y + d);
      if (v > bv) {
        bv = v;
        by = y + d;
      }
    }
    if (bv >= bestComb * 0.35 && bv > 2) peaks.push(by);
  }
  if (peaks.length < 4) return null;
  return { pitch, first: peaks[0], peaks };
};

/** Measures the paper of a cleaned page (the flat). */
export const measurePaper = (img: Rgba): PaperSpec => {
  const { w, h, data } = img;
  const L = new Float32Array(w * h);
  const C = new Float32Array(w * h);
  for (let i = 0, p = 0; i < w * h; i += 1, p += 4) {
    L[i] = lumaOf(data[p], data[p + 1], data[p + 2]);
    C[i] = chromaOf(data[p], data[p + 1], data[p + 2]);
  }
  const bright = quantileByte(L, 0.7);
  const paperPx: number[][] = [];
  const step = Math.max(1, Math.floor((w * h) / 40000));
  for (let i = 0; i < w * h; i += step) {
    if (C[i] < 22 && L[i] >= bright - 12) paperPx.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
  }
  const base = median3(paperPx);
  const paperL = lumaOf(base[0], base[1], base[2]);

  // Rules: the row profile of blue-ness on light pixels.
  const rowBlue = new Float64Array(h);
  for (let y = 0; y < h; y += 1) {
    let s = 0;
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      if (L[y * w + x] < paperL * 0.45) continue;
      s += Math.max(0, blueOf(data[p], data[p + 1], data[p + 2]));
    }
    rowBlue[y] = s / w;
  }
  const rules = findRules(rowBlue, h);
  let rule: PaperSpec['rule'];
  if (rules) {
    const px: number[][] = [];
    let widthSum = 0;
    for (const yc of rules.peaks) {
      const y = Math.round(yc);
      const peak = rowBlue[y] ?? 0;
      let lo = y;
      let hi = y;
      while (lo > 0 && rowBlue[lo - 1] > peak / 2) lo -= 1;
      while (hi < h - 1 && rowBlue[hi + 1] > peak / 2) hi += 1;
      widthSum += hi - lo + 1;
      for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 200))) {
        const p = (y * w + x) * 4;
        if (blueOf(data[p], data[p + 1], data[p + 2]) > 12 && L[y * w + x] > paperL * 0.45) px.push([data[p], data[p + 1], data[p + 2]]);
      }
    }
    const color = median3(px);
    rule = { color: toHex(color[0], color[1], color[2]), pitch: rules.pitch / h, first: rules.first / h, width: Math.max(1, widthSum / rules.peaks.length) / h };
  }

  // The margin: one strong red column.
  const colRed = new Float64Array(w);
  for (let x = 0; x < w; x += 1) {
    let s = 0;
    for (let y = 0; y < h; y += 2) {
      const p = (y * w + x) * 4;
      s += Math.max(0, redOf(data[p], data[p + 1], data[p + 2]));
    }
    colRed[x] = s / Math.ceil(h / 2);
  }
  const medRed = quantile(colRed, 0.5);
  let mx = -1;
  let mv = 0;
  for (let x = Math.floor(w * 0.03); x < Math.floor(w * 0.97); x += 1) {
    if (colRed[x] > mv) {
      mv = colRed[x];
      mx = x;
    }
  }
  let margin: PaperSpec['margin'];
  if (mx >= 0 && mv > 10 && mv > medRed * 5 + 4) {
    const px: number[][] = [];
    for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 200))) {
      const p = (y * w + mx) * 4;
      if (redOf(data[p], data[p + 1], data[p + 2]) > 20) px.push([data[p], data[p + 1], data[p + 2]]);
    }
    const color = median3(px);
    margin = { color: toHex(color[0], color[1], color[2]), x: mx / w };
  }
  return { base: toHex(base[0], base[1], base[2]), ...(rule ? { rule } : {}), ...(margin ? { margin } : {}), aspect: w / h };
};

/** A deterministic grain value in −1..1 for a pixel (integer hash; no state, so any region repaints identically). */
const grainAt = (x: number, y: number, seed: number): number => {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return ((n >>> 0) / 4294967295) * 2 - 1;
};

export interface PaintOptions {
  /** Paint only where this returns true (default: everywhere). */
  where?: (x: number, y: number) => boolean;
  seed?: number;
  /** Grain amplitude in levels (default 0.8). */
  grain?: number;
}

/**
 * The paper (base, rules, margin) at any canvas pixel, for a page laid at `frame`: the colours are read once, so a fill
 * of many pixels (the cleanup's pad, the by-line mask) never parses them again per pixel.
 */
export const paperPainter = (spec: PaperSpec, frame: PageFrame, seed = 1, grain = 0.8): ((x: number, y: number) => [number, number, number]) => {
  const base = fromHex(spec.base) ?? [245, 243, 236];
  const rule = spec.rule && spec.rule.pitch > 0 ? spec.rule : undefined;
  const rc = rule ? fromHex(rule.color) : null;
  const pitch = rule ? rule.pitch * frame.h : 0;
  const ruleW = rule ? Math.max(0.8, rule.width * frame.h) : 0;
  const y0 = rule ? frame.y + rule.first * frame.h : 0;
  const margin = spec.margin;
  const mc = margin ? fromHex(margin.color) : null;
  const mx = margin ? frame.x + margin.x * frame.w : 0;
  const marginW = Math.max(1, (spec.rule?.width ?? 0.002) * frame.h);
  return (x, y) => {
    let r = base[0];
    let g = base[1];
    let b = base[2];
    if (rule) {
      // The rules start at the first one (a notebook's head is plain) and continue below the page.
      const k = Math.max(0, Math.round((y + 0.5 - y0) / pitch));
      const d = Math.abs(y + 0.5 - (y0 + k * pitch));
      const cover = Math.max(0, Math.min(1, ruleW / 2 + 0.5 - d));
      if (cover > 0 && rc) {
        r += (rc[0] - r) * cover;
        g += (rc[1] - g) * cover;
        b += (rc[2] - b) * cover;
      }
    }
    if (margin) {
      const d = Math.abs(x + 0.5 - mx);
      const cover = Math.max(0, Math.min(1, marginW / 2 + 0.5 - d));
      if (cover > 0 && mc) {
        r += (mc[0] - r) * cover;
        g += (mc[1] - g) * cover;
        b += (mc[2] - b) * cover;
      }
    }
    const n = grain ? grainAt(x, y, seed) * grain : 0;
    return [r + n, g + n, b + n];
  };
};

/** The paper (base, rules, margin) at canvas pixel (x, y), for a page laid at `frame`. */
export const paperPixel = (spec: PaperSpec, frame: PageFrame, x: number, y: number, seed = 1, grain = 0.8): [number, number, number] =>
  paperPainter(spec, frame, seed, grain)(x, y);

/**
 * Paints paper into `img` (in place) for a page laid at `frame`: exactly paperPixel at every pixel, with the colours
 * parsed once and the rule's cover worked out once a row and the margin's once a column (a 2K page is 3 million pixels).
 */
export const paintPaper = (img: Rgba, spec: PaperSpec, frame: PageFrame, opts: PaintOptions = {}): Rgba => {
  const row = paperRowPainter(img, spec, frame, opts);
  for (let y = 0; y < img.h; y += 1) row(y);
  return img;
};

/**
 * paintPaper one row at a time: the painter of row y (the server paints a 2K page in row bands, yielding between them
 * with image.ts forRows, so a page's paper never holds the event loop for long).
 */
export const paperRowPainter = (img: Rgba, spec: PaperSpec, frame: PageFrame, opts: PaintOptions = {}): ((y: number) => void) => {
  const seed = opts.seed ?? 1;
  const grain = opts.grain ?? 0.8;
  const base = fromHex(spec.base) ?? [245, 243, 236];
  const rule = spec.rule;
  const rc = rule ? fromHex(rule.color) : null;
  const rowCover = new Float32Array(img.h);
  if (rule && rule.pitch > 0 && rc) {
    const pitch = rule.pitch * frame.h;
    const width = Math.max(0.8, rule.width * frame.h);
    const y0 = frame.y + rule.first * frame.h;
    for (let y = 0; y < img.h; y += 1) {
      const k = Math.max(0, Math.round((y + 0.5 - y0) / pitch));
      const d = Math.abs(y + 0.5 - (y0 + k * pitch));
      rowCover[y] = Math.max(0, Math.min(1, width / 2 + 0.5 - d));
    }
  }
  const margin = spec.margin;
  const mc = margin ? fromHex(margin.color) : null;
  const colCover = new Float32Array(img.w);
  if (margin && mc) {
    const mx = frame.x + margin.x * frame.w;
    const width = Math.max(1, (spec.rule?.width ?? 0.002) * frame.h);
    for (let x = 0; x < img.w; x += 1) colCover[x] = Math.max(0, Math.min(1, width / 2 + 0.5 - Math.abs(x + 0.5 - mx)));
  }
  return (y: number) => {
    const rcov = rowCover[y];
    for (let x = 0; x < img.w; x += 1) {
      if (opts.where && !opts.where(x, y)) continue;
      let r = base[0];
      let g = base[1];
      let b = base[2];
      if (rcov > 0 && rc) {
        r += (rc[0] - r) * rcov;
        g += (rc[1] - g) * rcov;
        b += (rc[2] - b) * rcov;
      }
      const mcov = colCover[x];
      if (mcov > 0 && mc) {
        r += (mc[0] - r) * mcov;
        g += (mc[1] - g) * mcov;
        b += (mc[2] - b) * mcov;
      }
      const n = grain ? grainAt(x, y, seed) * grain : 0;
      const p = (y * img.w + x) * 4;
      img.data[p] = r + n;
      img.data[p + 1] = g + n;
      img.data[p + 2] = b + n;
      img.data[p + 3] = 255;
    }
  };
};

/** A fresh sheet of the measured paper. */
export const synthesizePaper = (spec: PaperSpec, w: number, h: number, opts: PaintOptions = {}): Rgba => {
  const img: Rgba = { data: new Uint8ClampedArray(w * h * 4), w, h };
  return paintPaper(img, spec, { x: 0, y: 0, w, h }, opts);
};
