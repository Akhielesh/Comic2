// Ground-truth measurements of a cleaned synthetic page (tests only): where truth page pixels land on the flat, and
// the numbers the cleanup promises (corner error, rule straightness, paper evenness, crayon colour, show-through,
// residue inside ink).

import { cleanupPage, sourceToCanvas, type CleanupResult } from '../cleanup.js';
import { applyH, invert } from '../geometry.js';
import { chromaOf, deltaE2000, lumaOf, rgbToLab, type Rgba } from '../image.js';
import { findRules } from '../paper.js';
import type { CleanupRecipe, Pt, Quad } from '../types.js';
import type { SynthNotebook } from './synthNotebook.js';

/** Largest corner distance (photo px) over the photo's diagonal. */
export const cornerError = (got: Quad, want: Quad, w: number, h: number): number => {
  const diag = Math.hypot(w, h);
  return Math.max(...got.map((p, i) => Math.hypot((p[0] - want[i][0]) * w, (p[1] - want[i][1]) * h))) / diag;
};

/** Truth page px → flat canvas px. */
export const truthToFlat = (nb: SynthNotebook, res: CleanupResult): ((u: number, v: number) => Pt | null) => {
  const toCanvas = sourceToCanvas(res);
  return (u, v) => {
    const [x, y] = applyH(nb.truth.pageToPhoto, u, v);
    return toCanvas(x, y);
  };
};

const pixel = (img: Rgba, p: Pt | null): [number, number, number] | null => {
  if (!p) return null;
  const x = Math.round(p[0] - 0.5);
  const y = Math.round(p[1] - 0.5);
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return null;
  const i = (y * img.w + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};

const dilate = (mask: Uint8Array, w: number, h: number, r: number): Uint8Array => {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!mask[y * w + x]) continue;
      for (let dy = -r; dy <= r; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -r; dx <= r; dx += 1) {
          const xx = x + dx;
          if (xx >= 0 && xx < w) out[yy * w + xx] = 1;
        }
      }
    }
  }
  return out;
};

export interface FlatMetrics {
  /** Worst rule tilt on the flat (degrees). */
  ruleTilt: number;
  rulesTraced: number;
  /** Standard deviation of L* over clean paper. */
  paperSd: number;
  /** Worst crayon colour error, CIEDE2000, relative to the paper (both white-balanced). */
  crayonDeltaE: number;
  /** Share of show-through pixels (away from the front's ink) returned to paper. */
  showThroughRemoved: number;
  /** Residue-filled pixels that land on (dilated) truth ink. */
  residueOnInk: number;
  residueFilled: number;
  /** Residue-filled pixels that land on the truth hand. */
  residueOnHand: number;
}

/** Traces each rule on the flat and returns the worst tilt (degrees). */
export const ruleTiltOf = (img: Rgba, frame: { x: number; y: number; w: number; h: number }): { tilt: number; traced: number } => {
  const { w, data } = img;
  const score = (x: number, y: number) => {
    const p = (y * w + x) * 4;
    const v = data[p + 2] - (data[p] + data[p + 1]) / 2;
    return lumaOf(data[p], data[p + 1], data[p + 2]) > 80 ? Math.max(0, v - 6) : 0;
  };
  const x0 = Math.round(frame.x + frame.w * 0.16);
  const x1 = Math.round(frame.x + frame.w * 0.96);
  const prof = new Float64Array(frame.h);
  for (let y = 0; y < frame.h; y += 1) {
    let s = 0;
    for (let x = x0; x < x1; x += 1) s += score(x, y + frame.y);
    prof[y] = s / (x1 - x0);
  }
  const rules = findRules(prof, frame.h);
  if (!rules) return { tilt: 90, traced: 0 };
  let worst = 0;
  let traced = 0;
  for (const yc of rules.peaks) {
    const pts: Pt[] = [];
    for (let bx = x0; bx + 16 <= x1; bx += 16) {
      let best = 0;
      let by = -1;
      for (let y = Math.round(yc - rules.pitch / 3); y <= Math.round(yc + rules.pitch / 3); y += 1) {
        if (y < 0 || y >= frame.h) continue;
        let s = 0;
        for (let x = bx; x < bx + 16; x += 1) s += score(x, y + frame.y);
        if (s > best) {
          best = s;
          by = y;
        }
      }
      if (by >= 0 && best > 16 * 8) pts.push([bx + 8, by]);
    }
    if (pts.length < 12) continue;
    // Least-squares slope.
    const n = pts.length;
    const mx = pts.reduce((a, p) => a + p[0], 0) / n;
    const my = pts.reduce((a, p) => a + p[1], 0) / n;
    let sxy = 0;
    let sxx = 0;
    for (const [x, y] of pts) {
      sxy += (x - mx) * (y - my);
      sxx += (x - mx) ** 2;
    }
    const tilt = Math.abs((Math.atan(sxy / sxx) * 180) / Math.PI);
    worst = Math.max(worst, tilt);
    traced += 1;
  }
  return { tilt: worst, traced };
};

export const flatMetrics = (nb: SynthNotebook, res: CleanupResult): FlatMetrics => {
  const t = nb.truth;
  const pw = t.page.w;
  const ph = t.page.h;
  const map = truthToFlat(nb, res);
  const img = res.image;
  // The crumple moves content up to a few pixels off the plain homography: keep clear of ink and rules by more.
  const inkNear = dilate(t.ink, pw, ph, 5);
  const rulesNear = dilate(t.rules, pw, ph, 4);
  const handNear = dilate(t.hand, pw, ph, 4);
  const inkTouch = dilate(t.ink, pw, ph, 1);
  const inkFar = dilate(t.ink, pw, ph, 12);

  // Paper: clean paper away from ink, rules, the hand and the page's edge band.
  const Ls: number[] = [];
  const paperRgb: number[][] = [];
  for (let v = Math.round(ph * 0.06); v < ph * 0.94; v += 3) {
    for (let u = Math.round(pw * 0.06); u < pw * 0.94; u += 3) {
      const i = v * pw + u;
      if (inkNear[i] || rulesNear[i] || handNear[i]) continue;
      const c = pixel(img, map(u + 0.5, v + 0.5));
      if (!c) continue;
      Ls.push(rgbToLab(c[0], c[1], c[2])[0]);
      paperRgb.push(c);
    }
  }
  const meanL = Ls.reduce((a, b) => a + b, 0) / Math.max(1, Ls.length);
  const paperSd = Math.sqrt(Ls.reduce((a, b) => a + (b - meanL) ** 2, 0) / Math.max(1, Ls.length));
  const outPaper = [0, 1, 2].map((c) => median(paperRgb.map((p) => p[c])));
  const truthPaper = [0, 1, 2].map((c) => {
    const v: number[] = [];
    for (let i = 0; i < pw * ph; i += 13) if (!inkNear[i] && !rulesNear[i] && !t.showThrough[i]) v.push(t.page.data[i * 4 + c]);
    return median(v);
  });

  // Crayon: the median colour at the truth sample points vs the truth colour scaled into the flat's white balance.
  let crayonDeltaE = 0;
  for (const cr of t.crayons) {
    // The crayon's core: around each sample, the most saturated pixels (hatching leaves paper between strokes, and a
    // pixel or two of the crumple's displacement can land a sample in a gap).
    const got: number[][] = [];
    for (const [u, v] of cr.samples) {
      const at = map(u, v);
      if (!at) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const c = pixel(img, [at[0] + dx, at[1] + dy]);
          if (c) got.push(c);
        }
      }
    }
    if (got.length < 25) continue;
    got.sort((a, b) => chromaOf(b[0], b[1], b[2]) - chromaOf(a[0], a[1], a[2]));
    const core = got.slice(0, Math.ceil(got.length * 0.35));
    const m = [0, 1, 2].map((c) => median(core.map((p) => p[c])));
    const want = cr.color.map((c, k) => (c * outPaper[k]) / truthPaper[k]);
    crayonDeltaE = Math.max(crayonDeltaE, deltaE2000(rgbToLab(m[0], m[1], m[2]), rgbToLab(want[0], want[1], want[2])));
  }

  // Show-through away from the front's ink: back to paper.
  let st = 0;
  let stClean = 0;
  const paperY = lumaOf(outPaper[0], outPaper[1], outPaper[2]);
  for (let i = 0; i < pw * ph; i += 1) {
    if (!t.showThrough[i] || inkFar[i] || rulesNear[i]) continue;
    const u = i % pw;
    const v = (i - u) / pw;
    const c = pixel(img, map(u + 0.5, v + 0.5));
    if (!c) continue;
    st += 1;
    if (Math.abs(lumaOf(c[0], c[1], c[2]) - paperY) <= 3 && chromaOf(c[0], c[1], c[2]) < 14) stClean += 1;
  }

  // Residue: every filled flat pixel, back into the truth page.
  let residueFilled = 0;
  let residueOnInk = 0;
  let residueOnHand = 0;
  const dbg = res.debug;
  if (dbg && res.pageToSource) {
    const toTruth = invert(t.pageToPhoto)!;
    const fw = res.page.w;
    for (let i = 0; i < dbg.residue.length; i += 1) {
      if (!dbg.residue[i]) continue;
      residueFilled += 1;
      const x = i % fw;
      const y = (i - x) / fw;
      const [sx, sy] = applyH(res.pageToSource, x + 0.5, y + 0.5);
      const [u, v] = applyH(toTruth, sx, sy);
      const ui = Math.floor(u);
      const vi = Math.floor(v);
      if (ui < 0 || vi < 0 || ui >= pw || vi >= ph) continue;
      if (inkTouch[vi * pw + ui]) residueOnInk += 1;
      if (handNear[vi * pw + ui]) residueOnHand += 1;
    }
  }
  const tilt = ruleTiltOf(img, res.page);
  return {
    ruleTilt: tilt.tilt,
    rulesTraced: tilt.traced,
    paperSd,
    crayonDeltaE,
    showThroughRemoved: st ? stClean / st : 1,
    residueOnInk,
    residueFilled,
    residueOnHand
  };
};

/** Detect-free cleanup with the truth quad (isolates the cleanup from the detector). */
export const cleanWithQuad = (nb: SynthNotebook, quad: Quad, recipe: Partial<CleanupRecipe>, long = 1024) =>
  cleanupPage(
    nb.photo,
    {
      v: 1,
      quad,
      quadSource: 'auto',
      rotate: 0,
      mode: 'art',
      light: { radius: 0.125, gainCap: 1.8 },
      showThrough: true,
      straighten: true,
      ...recipe
    },
    { long, debug: true }
  );
