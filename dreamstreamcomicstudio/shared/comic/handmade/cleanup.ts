// Cleaning one photographed page into its flat: geometry and global tone only. Pure TypeScript on RGBA, the same
// code on the phone (the preview) and on the server (the stored flat), so one recipe gives one result.
//
// Geometry (all of it in ONE resample of the original): the homography from the recipe's quad (the aspect from the
// side lengths, snapped within 3 % to letter or A4), the quarter-turn, a deskew from the ruled lines' projection
// profile, and the rules straightened by at most 2 % of the page height (off when no rules are found).
// Tone, on that geometry: light flattening (the page divided by a light field from the brightest paper in 8 px cells,
// ink cells filled from their paper neighbours, gain capped so crayon never washes out); white balance to the
// paper's 90th percentile and an ink black point; faint low-chroma show-through returned to paper only outside the
// dilated ink mask; hand, floor or facing-page residue filled with synthesized paper only inside a 4 % border band,
// only where it matches colours sampled outside the quad and connects to the border, and never inside the drawing's
// bounding box (then `finger_on_art` is raised instead). Finally the page is padded to 3:4 with synthesized paper that
// continues its rules. `art` (the cover) keeps chroma and paper texture; `text` raises contrast for reading.
// A self-check compares edges of the geometry-only page with the toned page; under 0.97 the flat falls back to the
// geometry only. There is no sharpening, saturation boost, denoising or generative fill anywhere.

import {
  boxBlur,
  chromaOf,
  clamp,
  components,
  extremeFilter,
  fitLong,
  forRows,
  lumaOf,
  makeImage,
  makePlane,
  maxPool,
  morph,
  labQuick,
  quantile,
  quantileByte,
  resizeArea,
  rgbToLab,
  rotateImage,
  samplePlane,
  sampleBilinear,
  type Plane,
  type Rgba,
  type YieldFn
} from './image.js';
import { applyH, homography, invert, multiply, pageAspect, rotateQuad, rotationAbout, snapAspect, type Mat3 } from './geometry.js';
import { findRules, measurePaper, paintPaper, type PageFrame } from './paper.js';
import type { CleanupFlag, CleanupRecipe, PaperSpec, Pt } from './types.js';

/** The flat's shape: a 3:4 portrait canvas (format.pageAspect of a handmade book). */
export const FLAT_ASPECT = 3 / 4;
/** The self-check's floor (edge agreement of the toned page with the geometry-only page). */
export const EDGE_AGREEMENT_MIN = 0.97;
/** Rules move by at most this fraction of the page height. */
export const MAX_STRAIGHTEN = 0.02;
/** The border band residue may be filled in (fraction of the page). */
export const BORDER_BAND = 0.04;

export interface CleanupOptions {
  /** The canvas height (its long edge) in px. */
  long: number;
  tick?: YieldFn;
  /** Keep masks for tests. */
  debug?: boolean;
  seed?: number;
}

export interface CleanupDebug {
  /** Page-sized: pixels the residue fill painted. */
  residue: Uint8Array;
  /** Page-sized: the dilated ink mask show-through softening kept away from. */
  ink: Uint8Array;
  /** Page-sized: the geometry-only page. */
  geometry: Rgba;
}

export interface CleanupResult {
  image: Rgba;
  /** Where the page sits on the canvas (px). The whole canvas for "as it is". */
  page: PageFrame;
  flags: CleanupFlag[];
  /** The self-check's edge agreement (null when no tone ran). */
  edgeAgreement: number | null;
  /** The flat is geometry only (asked for, or the self-check fell back). */
  geometryOnly: boolean;
  /** The paper measured on the cleaned page (null for "as it is"). */
  paper: PaperSpec | null;
  /** Page px (no rule straightening) → source px; for the lift animation and tests. */
  pageToSource: Mat3 | null;
  /** The rule angle the deskew removed (degrees). */
  deskew: number;
  debug?: CleanupDebug;
}

// ── Geometry ─────────────────────────────────────────────────────────────────

const ruleScoreOf = (r: number, g: number, b: number) => b - (r + g) / 2;

/** The vertical displacement field that straightens the rules: D(x, y) in page px. */
interface Straighten {
  at(x: number, y: number): number;
}

const warp = async (src: Rgba, H: Mat3, w: number, h: number, field: Straighten | null, tick?: YieldFn): Promise<Rgba> => {
  const out = makeImage(w, h, [255, 255, 255]);
  const rgb = [0, 0, 0];
  const [a, b, c, d, e, f, g, hh, i9] = H;
  await forRows(h, tick, (y) => {
    for (let x = 0; x < w; x += 1) {
      const xx = x + 0.5;
      const yy = field ? y + 0.5 + field.at(xx, y + 0.5) : y + 0.5;
      const z = g * xx + hh * yy + i9;
      const sx = (a * xx + b * yy + c) / z;
      const sy = (d * xx + e * yy + f) / z;
      const p = (y * w + x) * 4;
      if (sampleBilinear(src, sx - 0.5, sy - 0.5, rgb)) {
        out.data[p] = rgb[0];
        out.data[p + 1] = rgb[1];
        out.data[p + 2] = rgb[2];
      }
    }
  });
  return out;
};

/** The rules' tilt on a small warp (radians): the angle whose projection profile is sharpest. 0 without rules. */
const ruleAngle = async (src: Rgba, H: Mat3, pw: number, ph: number, tick?: YieldFn): Promise<number> => {
  const s = Math.min(1, 480 / Math.max(pw, ph));
  const w = Math.max(16, Math.round(pw * s));
  const h = Math.max(16, Math.round(ph * s));
  const scaled = multiply(H, [1 / s, 0, 0, 0, 1 / s, 0, 0, 0, 1]);
  const small = await warp(src, scaled, w, h, null, tick);
  const pts: number[] = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const r = small.data[p];
      const g = small.data[p + 1];
      const b = small.data[p + 2];
      const score = ruleScoreOf(r, g, b);
      if (score > 14 && lumaOf(r, g, b) > 80) pts.push(x - w / 2, y, Math.min(60, score));
    }
  }
  if (pts.length < 3 * 60) return 0;
  const bins = new Float64Array(h + 64);
  const sharpness = (theta: number) => {
    bins.fill(0);
    const t = Math.tan(theta);
    for (let i = 0; i < pts.length; i += 3) {
      const r = Math.round(pts[i + 1] - t * pts[i]) + 32;
      if (r >= 0 && r < bins.length) bins[r] += pts[i + 2];
    }
    let s2 = 0;
    for (const v of bins) s2 += v * v;
    return s2;
  };
  const deg = Math.PI / 180;
  let best = 0;
  let bestS = sharpness(0);
  for (let a = -5; a <= 5.0001; a += 0.1) {
    const v = sharpness(a * deg);
    if (v > bestS * 1.0005) {
      bestS = v;
      best = a * deg;
    }
  }
  const coarse = best;
  for (let a = -0.12; a <= 0.12001; a += 0.01) {
    const v = sharpness(coarse + a * deg);
    if (v > bestS) {
      bestS = v;
      best = coarse + a * deg;
    }
  }
  // A plain page (no periodic rules) gives no reliable tilt.
  const flat = sharpness(best + 2.5 * deg);
  return bestS > flat * 1.15 ? best : 0;
};

/** Traces every rule across the page and returns the field that makes each one straight (≤ MAX_STRAIGHTEN). */
const straightenField = (g: Rgba): Straighten | null => {
  const { w, h, data } = g;
  const score = new Float32Array(w * h);
  const row = new Float64Array(h);
  for (let y = 0; y < h; y += 1) {
    let s = 0;
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const v = lumaOf(data[p], data[p + 1], data[p + 2]) > 80 ? Math.max(0, ruleScoreOf(data[p], data[p + 1], data[p + 2]) - 6) : 0;
      score[y * w + x] = Math.min(60, v);
      s += score[y * w + x];
    }
    row[y] = s / w;
  }
  const rules = findRules(row, h);
  if (!rules) return null;
  const bands = 32;
  const bw = w / bands;
  const reach = Math.max(2, Math.floor(rules.pitch / 3));
  const curves: { yt: number; d: Float32Array }[] = [];
  const maxD = MAX_STRAIGHTEN * h;
  for (const y0 of rules.peaks) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let j = 0; j < bands; j += 1) {
      const x0 = Math.floor(j * bw);
      const x1 = Math.max(x0 + 1, Math.floor((j + 1) * bw));
      let bestV = 0;
      let bestY = -1;
      const prof: number[] = [];
      for (let y = Math.max(0, Math.round(y0) - reach); y <= Math.min(h - 1, Math.round(y0) + reach); y += 1) {
        let s = 0;
        for (let x = x0; x < x1; x += 1) s += score[y * w + x];
        prof.push(s);
        if (s > bestV) {
          bestV = s;
          bestY = y;
        }
      }
      if (bestY < 0 || bestV < (x1 - x0) * 6) continue;
      const k = bestY - (Math.max(0, Math.round(y0) - reach));
      const dm = prof[k - 1] ?? bestV;
      const dp = prof[k + 1] ?? bestV;
      const den = dm - 2 * bestV + dp;
      const off = den < 0 ? clamp((0.5 * (dm - dp)) / den, -0.5, 0.5) : 0;
      xs.push((x0 + x1) / 2);
      ys.push(bestY + 0.5 + off);
    }
    if (xs.length < 10) continue;
    // The rule's shape: a 3-band median (a crayon or a stroke can steal one band's peak), then a 3-band mean,
    // linearly interpolated across the page. Any slow curl is followed; nothing sharper than a band is invented.
    const med3 = ys.map((_, i) => {
      const win = [ys[Math.max(0, i - 1)], ys[i], ys[Math.min(ys.length - 1, i + 1)]].sort((a, b) => a - b);
      return win[1];
    });
    const smooth = med3.map((_, i) => (med3[Math.max(0, i - 1)] + med3[i] + med3[Math.min(med3.length - 1, i + 1)]) / 3);
    const yAt = (x: number) => {
      if (x <= xs[0]) return smooth[0];
      if (x >= xs[xs.length - 1]) return smooth[smooth.length - 1];
      let k = 0;
      while (k < xs.length - 2 && xs[k + 1] < x) k += 1;
      const t = (x - xs[k]) / (xs[k + 1] - xs[k]);
      return smooth[k] + (smooth[k + 1] - smooth[k]) * t;
    };
    const d = new Float32Array(w);
    let mean = 0;
    for (let x = 0; x < w; x += 1) mean += yAt(x + 0.5);
    mean /= w;
    for (let x = 0; x < w; x += 1) d[x] = clamp(yAt(x + 0.5) - mean, -maxD, maxD);
    curves.push({ yt: mean, d });
  }
  if (curves.length < 3) return null;
  curves.sort((a, b) => a.yt - b.yt);
  return {
    at(x: number, y: number) {
      const xi = clamp(Math.floor(x), 0, w - 1);
      const first = curves[0];
      const last = curves[curves.length - 1];
      if (y <= first.yt) return first.d[xi] * clamp(y / Math.max(1, first.yt), 0, 1);
      if (y >= last.yt) return last.d[xi] * clamp((h - y) / Math.max(1, h - last.yt), 0, 1);
      let lo = 0;
      let hi = curves.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (curves[mid].yt <= y) lo = mid;
        else hi = mid;
      }
      const a = curves[lo];
      const b = curves[hi];
      const t = (y - a.yt) / Math.max(1e-6, b.yt - a.yt);
      return a.d[xi] + (b.d[xi] - a.d[xi]) * t;
    }
  };
};

// ── Tone ─────────────────────────────────────────────────────────────────────

const CELL = 8;

/** The light field of a page: the brightest paper in each 8 px cell, ink cells filled from their neighbours. */
const lightField = async (L: Plane, radius: number, tick?: YieldFn): Promise<Plane> => {
  const pooled = maxPool(L, CELL);
  const near = await extremeFilter(pooled, 1, true, tick);
  const wide = await extremeFilter(near, Math.max(2, Math.round(radius * Math.max(near.w, near.h))), true, tick);
  const n = near.w * near.h;
  const valid = new Uint8Array(n);
  // A cell is paper when it is within 8 % of the brightest paper around it (a shadow changes far less over that
  // reach); the paper glimpsed between crayon strokes is darker than that and is filled from real paper instead.
  for (let i = 0; i < n; i += 1) valid[i] = near.data[i] >= wide.data[i] * 0.92 ? 1 : 0;
  // Fill ink cells from the nearest paper (breadth first, each takes the mean of its already known neighbours).
  const field = makePlane(near.w, near.h);
  const known = new Uint8Array(n);
  let queue: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (valid[i]) {
      field.data[i] = near.data[i];
      known[i] = 1;
    }
  }
  for (let i = 0; i < n; i += 1) {
    if (known[i]) continue;
    const x = i % near.w;
    const y = (i - x) / near.w;
    if ((x > 0 && known[i - 1]) || (x < near.w - 1 && known[i + 1]) || (y > 0 && known[i - near.w]) || (y < near.h - 1 && known[i + near.w])) queue.push(i);
  }
  if (!known.some(Boolean)) return wide;
  while (queue.length) {
    const next: number[] = [];
    const assigned: number[] = [];
    for (const i of queue) {
      if (known[i]) continue;
      const x = i % near.w;
      const y = (i - x) / near.w;
      let s = 0;
      let c = 0;
      const take = (j: number) => {
        if (known[j]) {
          s += field.data[j];
          c += 1;
        }
      };
      if (x > 0) take(i - 1);
      if (x < near.w - 1) take(i + 1);
      if (y > 0) take(i - near.w);
      if (y < near.h - 1) take(i + near.w);
      if (!c) continue;
      field.data[i] = s / c;
      assigned.push(i);
    }
    for (const i of assigned) known[i] = 1;
    for (const i of assigned) {
      const x = i % near.w;
      const y = (i - x) / near.w;
      if (x > 0 && !known[i - 1]) next.push(i - 1);
      if (x < near.w - 1 && !known[i + 1]) next.push(i + 1);
      if (y > 0 && !known[i - near.w]) next.push(i - near.w);
      if (y < near.h - 1 && !known[i + near.w]) next.push(i + near.w);
    }
    queue = next;
  }
  return boxBlur(await boxBlur(field, 2, tick), 2, tick);
};

/** Log-lightness edges (multiplicative light and white balance change nothing), excluding the border band. */
const edgeMagnitude = (img: Rgba, band: number): Float32Array => {
  const { w, h, data } = img;
  const lg = new Float32Array(w * h);
  for (let i = 0, p = 0; i < w * h; i += 1, p += 4) lg[i] = Math.log(1 + lumaOf(data[p], data[p + 1], data[p + 2]));
  const out = new Float32Array(w * h);
  const bx = Math.max(1, Math.round(band * w));
  const by = Math.max(1, Math.round(band * h));
  for (let y = by; y < h - by; y += 1) {
    for (let x = bx; x < w - bx; x += 1) {
      const i = y * w + x;
      const gx = lg[i - w + 1] + 2 * lg[i + 1] + lg[i + w + 1] - lg[i - w - 1] - 2 * lg[i - 1] - lg[i + w - 1];
      const gy = lg[i + w - 1] + 2 * lg[i + w] + lg[i + w + 1] - lg[i - w - 1] - 2 * lg[i - w] - lg[i - w + 1];
      out[i] = Math.hypot(gx, gy);
    }
  }
  return out;
};

/**
 * Edge agreement of two same-sized pages: the share of strong edges (log-Sobel ≥ 1.3) in either that the other
 * holds too, within 1 px and at 0.7 of the threshold (a tolerant IoU). 1 when neither has edges.
 */
export const edgeAgreement = (a: Rgba, b: Rgba, band = BORDER_BAND, counts?: { a: number; b: number }): number => {
  const ea = edgeMagnitude(a, band);
  const eb = edgeMagnitude(b, band);
  const { w, h } = a;
  const T = 1.3;
  const near = (e: Float32Array, i: number) => {
    const x = i % w;
    const y = (i - x) / w;
    let m = 0;
    for (let dy = -1; dy <= 1; dy += 1) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx += 1) {
        const xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        m = Math.max(m, e[yy * w + xx]);
      }
    }
    return m;
  };
  let na = 0;
  let nb = 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < w * h; i += 1) {
    if (ea[i] >= T) {
      na += 1;
      if (near(eb, i) >= T * 0.7) ma += 1;
    }
    if (eb[i] >= T) {
      nb += 1;
      if (near(ea, i) >= T * 0.7) mb += 1;
    }
  }
  if (counts) {
    counts.a = na;
    counts.b = nb;
  }
  return na + nb ? (ma + mb) / (na + nb) : 1;
};

const labDist2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

interface Toned {
  image: Rgba;
  /** Before the text-mode contrast curve (what the self-check compares). */
  beforeContrast: Rgba;
  residue: Uint8Array;
  ink: Uint8Array;
  finger: boolean;
}

/** Colours just outside the page in the photo (floor, hand, facing page): what residue at the border looks like. */
const outsideColours = (src: Rgba, H: Mat3, pw: number, ph: number): number[][] => {
  const out: number[][] = [];
  const rgb = [0, 0, 0];
  const take = (u: number, v: number) => {
    const [x, y] = applyH(H, u, v);
    if (!sampleBilinear(src, x - 0.5, y - 0.5, rgb)) return;
    const lab = rgbToLab(rgb[0], rgb[1], rgb[2]);
    if (lab[0] >= 30) out.push(lab);
  };
  for (const off of [0.03, 0.06, 0.1]) {
    for (let k = 1; k < 12; k += 1) {
      const t = k / 12;
      take(t * pw, -off * ph);
      take(t * pw, (1 + off) * ph);
      take(-off * pw, t * ph);
      take((1 + off) * pw, t * ph);
    }
  }
  // Keep a spread of at most 24 (farthest-point), so the residue test stays cheap.
  if (out.length <= 24) return out;
  const kept: number[][] = [out[0]];
  const best = out.map((p) => labDist2(p, out[0]));
  while (kept.length < 24) {
    let at = 0;
    for (let i = 1; i < out.length; i += 1) if (best[i] > best[at]) at = i;
    if (best[at] < 16) break;
    kept.push(out[at]);
    for (let i = 0; i < out.length; i += 1) best[i] = Math.min(best[i], labDist2(out[i], out[at]));
  }
  return kept;
};

const tone = async (g: Rgba, recipe: CleanupRecipe, outside: number[][], seed: number, tick?: YieldFn): Promise<Toned> => {
  const { w, h } = g;
  const n = w * h;
  const img: Rgba = { data: new Uint8ClampedArray(g.data), w, h };
  const d = img.data;
  const art = recipe.mode === 'art';

  // 1. Light flattening.
  const L = makePlane(w, h);
  for (let i = 0, p = 0; i < n; i += 1, p += 4) L.data[i] = lumaOf(d[p], d[p + 1], d[p + 2]);
  const field = await lightField(L, recipe.light.radius, tick);
  const target = quantileByte(field.data, 0.95) || 255;
  const cap = recipe.light.gainCap;
  await forRows(h, tick, (y) => {
    for (let x = 0; x < w; x += 1) {
      const bg = samplePlane(field, (x + 0.5) / CELL - 0.5, (y + 0.5) / CELL - 0.5);
      const gain = clamp(target / Math.max(1, bg), 1 / 1.25, cap);
      const p = (y * w + x) * 4;
      d[p] *= gain;
      d[p + 1] *= gain;
      d[p + 2] *= gain;
    }
  });

  // 2. White balance (the paper's 90th percentile per channel) and the ink black point.
  const Y = new Float32Array(n);
  const C = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    Y[i] = lumaOf(d[p], d[p + 1], d[p + 2]);
    C[i] = chromaOf(d[p], d[p + 1], d[p + 2]);
  }
  const bright = quantileByte(Y, 0.6);
  const paper = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) paper[i] = C[i] < 24 && Y[i] >= bright - 10 ? 1 : 0;
  const white = art ? 248 : 253;
  const chan = [0, 1, 2].map((c) => {
    const v = new Float32Array(n);
    for (let i = 0; i < n; i += 1) v[i] = d[i * 4 + c];
    return Math.max(40, quantileByte(v, 0.9, paper));
  });
  const black = quantileByte(Y, 0.02);
  const blackTarget = 30;
  const lift = black > 45 ? (bv: number) => blackTarget + ((bv - black) * (white - blackTarget)) / Math.max(1, white - black) : null;
  await forRows(h, tick, (y) => {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        let v = (d[p + c] * white) / chan[c];
        if (lift) v = lift(v);
        d[p + c] = v;
      }
    }
  });

  // Paper and ink after balance.
  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    Y[i] = lumaOf(d[p], d[p + 1], d[p + 2]);
    C[i] = chromaOf(d[p], d[p + 1], d[p + 2]);
  }
  const paperPx: number[][] = [];
  for (let i = 0; i < n; i += 7) if (C[i] < 18 && Y[i] > white - 30) paperPx.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
  const med = (c: number) => {
    const v = paperPx.map((p) => p[c]).sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : white;
  };
  const paperRgb = [med(0), med(1), med(2)];
  const paperL = lumaOf(paperRgb[0], paperRgb[1], paperRgb[2]);
  // Ink: dark marks, and colour that is not the paper's own printing (a pale blue rule, the red margin line).
  const redOf = (p: number) => d[p] - (d[p + 1] + d[p + 2]) / 2;
  const marginCols = new Uint8Array(w);
  for (let x = 0; x < w; x += 1) {
    let red = 0;
    for (let y = 0; y < h; y += 2) if (redOf((y * w + x) * 4) > 25) red += 1;
    if (red > h * 0.25) marginCols[x] = 1;
  }
  const inkRaw = new Uint8Array(n);
  const rule = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    const x = i % w;
    const nearMargin = marginCols[x] || (x > 0 && marginCols[x - 1]) || (x < w - 1 && marginCols[x + 1]) || (x > 1 && marginCols[x - 2]) || (x < w - 2 && marginCols[x + 2]);
    const printed = (ruleScoreOf(d[p], d[p + 1], d[p + 2]) > 8 && Y[i] > paperL - 100) || (!!nearMargin && redOf(p) > 6 && Y[i] > paperL - 120);
    rule[i] = printed ? 1 : 0;
    inkRaw[i] = !printed && (Y[i] < paperL - 70 || C[i] > 30) ? 1 : 0;
  }
  const ruleNear = await morph(rule, w, h, 1, true, tick);

  // 3. Residue at the border: colours from outside the quad, connected to the page's edge. Only the outer zone is
  //    searched; a residue that reaches its inner limit reaches into the page and is never filled.
  const residueCand = new Uint8Array(n);
  const zoneX = Math.max(2, Math.round(0.1 * w));
  const zoneY = Math.max(2, Math.round(0.1 * h));
  const inZone = (x: number, y: number) => x < zoneX || y < zoneY || x >= w - zoneX || y >= h - zoneY;
  const deep = new Uint8Array(n);
  if (outside.length) {
    const lab: number[] = [0, 0, 0];
    for (let i = 0, p = 0; i < n; i += 1, p += 4) {
      const x = i % w;
      const y = (i - x) / w;
      if (!inZone(x, y)) continue;
      if (!(C[i] > 18 || Y[i] < paperL - 45) || rule[i]) continue;
      if (x === zoneX - 1 || y === zoneY - 1 || x === w - zoneX || y === h - zoneY) deep[i] = 1;
      // Matched in the photo's own light (the geometry page), where the outside samples were taken. Near-black is
      // never residue: a dark floor and a marker stroke look alike, and the stroke must win.
      labQuick(g.data[p], g.data[p + 1], g.data[p + 2], lab);
      if (lab[0] < 30) continue;
      let best = Infinity;
      for (const o of outside) best = Math.min(best, labDist2(lab, o));
      if (best < 14 * 14) residueCand[i] = 1;
    }
  }
  const touching = new Uint8Array(n);
  {
    const stack: number[] = [];
    const push = (i: number) => {
      if (residueCand[i] && !touching[i]) {
        touching[i] = 1;
        stack.push(i);
      }
    };
    for (let x = 0; x < w; x += 1) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y += 1) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (y > 0) push(i - w);
      if (y < h - 1) push(i + w);
    }
  }
  // The drawing's bounding box: solid ink (thin rules and the margin eroded away), residue excluded, robust quantiles.
  const erode = Math.max(1, Math.round(h * 0.0012));
  const solidInk = await morph(inkRaw, w, h, erode, false, tick);
  // The drawing's bounding box: every solid mark that is not residue, grown back by the erosion (exact extents: a word
  // running off the edge puts the box at the edge).
  let bx0 = w;
  let bx1 = -1;
  let by0 = h;
  let by1 = -1;
  for (let i = 0; i < n; i += 1) {
    if (!solidInk[i] || touching[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (x < bx0) bx0 = x;
    if (x > bx1) bx1 = x;
    if (y < by0) by0 = y;
    if (y > by1) by1 = y;
  }
  const bbox = bx1 >= 0 ? { x0: bx0 - erode - 1, x1: bx1 + erode + 1, y0: by0 - erode - 1, y1: by1 + erode + 1 } : null;
  const inBox = (x: number, y: number) => !!bbox && x >= bbox.x0 && x <= bbox.x1 && y >= bbox.y0 && y <= bbox.y1;
  const bandX = Math.max(1, Math.round(BORDER_BAND * w));
  const bandY = Math.max(1, Math.round(BORDER_BAND * h));
  const inBand = (x: number, y: number) => x < bandX || y < bandY || x >= w - bandX || y >= h - bandY;
  const { labels, sizes } = components(touching, w, h);
  // A residue that reaches the inner limit of the searched zone runs into the page: it is never filled, and when it
  // crosses that limit over more than 1 % of the page's width it is a finger (or a hand) on the page.
  const deepLabel = new Uint8Array(sizes.length);
  const crossing = new Int32Array(sizes.length);
  for (let i = 0; i < n; i += 1) {
    const l = labels[i];
    if (l && deep[i]) {
      deepLabel[l] = 1;
      crossing[l] += 1;
    }
  }
  let wideCrossing = false;
  for (let l = 1; l < sizes.length; l += 1) if (crossing[l] > Math.max(3, Math.min(w, h) * 0.01)) wideCrossing = true;
  const residue = new Uint8Array(n);
  let overArt = 0;
  for (let i = 0; i < n; i += 1) {
    const l = labels[i];
    if (!l) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (deepLabel[l]) continue;
    // The fill stops at the drawing's box; what lies inside it stays as photographed.
    if (inBox(x, y)) {
      overArt += 1;
      continue;
    }
    if (inBand(x, y)) residue[i] = 1;
  }
  // Something the colour of the floor or a hand over the drawing, or reaching well into the page: a finger on the art.
  const finger = overArt > n * 0.001 || wideCrossing;
  // Grow the fill by a pixel so no fringe of the hand's edge stays, still inside the band and outside the drawing.
  const grown = await morph(residue, w, h, 1, true, tick);
  for (let i = 0; i < n; i += 1) {
    if (!grown[i] || residue[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    // Never onto a mark that is not residue itself (a word running off the edge beside the floor stays).
    if (inkRaw[i] && !residueCand[i]) continue;
    if (inBand(x, y) && !inBox(x, y)) residue[i] = 1;
  }

  // 4. Show-through: faint, low-chroma marks outside the dilated ink mask return to paper.
  const ink = await morph(inkRaw, w, h, Math.max(2, Math.round(h * 0.006)), true, tick);
  if (recipe.showThrough) {
    for (let i = 0, p = 0; i < n; i += 1, p += 4) {
      if (ink[i] || residue[i] || ruleNear[i]) continue;
      if (C[i] < 20 && Y[i] < paperL - 4 && Y[i] >= paperL - 70) {
        d[p] = paperRgb[0];
        d[p + 1] = paperRgb[1];
        d[p + 2] = paperRgb[2];
      }
    }
  }

  // Residue becomes paper that continues the rules (measured on the balanced page).
  if (residue.some(Boolean)) {
    const spec = measurePaper(img);
    paintPaper(img, spec, { x: 0, y: 0, w, h }, { where: (x, y) => residue[y * w + x] === 1, seed });
  }

  const beforeContrast: Rgba = { data: new Uint8ClampedArray(d), w, h };
  // 5. Text pages: more contrast for reading (paper stays, ink darkens); never on the cover.
  if (!art) {
    for (let i = 0, p = 0; i < n; i += 1, p += 4) {
      const y0 = lumaOf(d[p], d[p + 1], d[p + 2]);
      if (y0 >= paperL || y0 <= 0) continue;
      const k = (paperL * Math.pow(y0 / paperL, 1.25)) / y0;
      d[p] *= k;
      d[p + 1] *= k;
      d[p + 2] *= k;
    }
  }
  return { image: img, beforeContrast, residue, ink, finger };
};

// ── The pipeline ─────────────────────────────────────────────────────────────

const pad = (page: Rgba, spec: PaperSpec, long: number, seed: number): { image: Rgba; frame: PageFrame } => {
  const H = long;
  const W = Math.round(long * FLAT_ASPECT);
  const fx = Math.round((W - page.w) / 2);
  const fy = Math.round((H - page.h) / 2);
  const frame: PageFrame = { x: fx, y: fy, w: page.w, h: page.h };
  const image = makeImage(W, H);
  paintPaper(image, spec, frame, { where: (x, y) => x < fx || y < fy || x >= fx + page.w || y >= fy + page.h, seed });
  for (let y = 0; y < page.h; y += 1) {
    const yy = y + fy;
    if (yy < 0 || yy >= H) continue;
    for (let x = 0; x < page.w; x += 1) {
      const xx = x + fx;
      if (xx < 0 || xx >= W) continue;
      const s = (y * page.w + x) * 4;
      const t = (yy * W + xx) * 4;
      image.data[t] = page.data[s];
      image.data[t + 1] = page.data[s + 1];
      image.data[t + 2] = page.data[s + 2];
      image.data[t + 3] = 255;
    }
  }
  return { image, frame };
};

/** The page's pixel size inside a 3:4 canvas of height `long`, for a page of width/height `aspect`. */
export const pageSizeFor = (aspect: number, long: number): { w: number; h: number } => {
  const W = Math.round(long * FLAT_ASPECT);
  if (aspect > FLAT_ASPECT) return { w: W, h: Math.max(8, Math.round(W / aspect)) };
  return { w: Math.max(8, Math.round(aspect * long)), h: long };
};

/** Cleans one photo with a recipe. */
export async function cleanupPage(src: Rgba, recipe: CleanupRecipe, opts: CleanupOptions): Promise<CleanupResult> {
  const tick = opts.tick;
  const seed = opts.seed ?? 1;
  if (recipe.asIs) {
    const turned = rotateImage(src, recipe.rotate);
    const size = fitLong(turned.w, turned.h, opts.long);
    const image = size.w === turned.w && size.h === turned.h ? turned : resizeArea(turned, size.w, size.h);
    return { image, page: { x: 0, y: 0, w: image.w, h: image.h }, flags: [], edgeAgreement: null, geometryOnly: true, paper: null, pageToSource: null, deskew: 0 };
  }
  const quad = rotateQuad(recipe.quad, recipe.rotate);
  const aspect = snapAspect(pageAspect(quad, src.w, src.h));
  const { w: pw, h: ph } = pageSizeFor(aspect, opts.long);
  const H0 = homography(
    [
      [0, 0],
      [pw, 0],
      [pw, ph],
      [0, ph]
    ],
    quad.map(([x, y]) => [x * src.w, y * src.h] as Pt)
  );
  if (!H0) throw new Error('The page corners do not make a page.');
  const angle = await ruleAngle(src, H0, pw, ph, tick);
  const H = angle ? multiply(H0, rotationAbout(angle, pw / 2, ph / 2)) : H0;
  let geometry = await warp(src, H, pw, ph, null, tick);
  if (recipe.straighten) {
    const field = straightenField(geometry);
    if (field) geometry = await warp(src, H, pw, ph, field, tick);
  }
  const deskew = (angle * 180) / Math.PI;
  if (recipe.geometryOnly) {
    const spec = measurePaper(geometry);
    const { image, frame } = pad(geometry, spec, opts.long, seed);
    return { image, page: frame, flags: [], edgeAgreement: null, geometryOnly: true, paper: spec, pageToSource: H, deskew };
  }
  const toned = await tone(geometry, recipe, outsideColours(src, H, pw, ph), seed, tick);
  const agreement = edgeAgreement(geometry, toned.beforeContrast);
  const fellBack = agreement < EDGE_AGREEMENT_MIN;
  const page = fellBack ? geometry : toned.image;
  const spec = measurePaper(page);
  const { image, frame } = pad(page, spec, opts.long, seed);
  const flags: CleanupFlag[] = toned.finger ? ['finger_on_art'] : [];
  return {
    image,
    page: frame,
    flags,
    edgeAgreement: agreement,
    geometryOnly: fellBack,
    paper: spec,
    pageToSource: H,
    deskew,
    ...(opts.debug ? { debug: { residue: fellBack ? new Uint8Array(pw * ph) : toned.residue, ink: toned.ink, geometry } } : {})
  };
}

/** Source px → canvas px of a cleaned page (no rule straightening; for tests and overlays). */
export const sourceToCanvas = (res: CleanupResult): ((x: number, y: number) => Pt | null) => {
  const inv = res.pageToSource ? invert(res.pageToSource) : null;
  return (x, y) => {
    if (!inv) return null;
    const [u, v] = applyH(inv, x, y);
    return [u + res.page.x, v + res.page.y];
  };
};
