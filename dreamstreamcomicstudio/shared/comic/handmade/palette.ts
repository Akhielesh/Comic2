// The crayon palette of a cleaned drawing: k-means in Lab over its chromatic ink (the crayon, never the paper, the
// black marker or the blue rules). Deterministic (seeded, farthest-point start). Pure.

import { chromaOf, lumaOf, rgbToLab, seededRandom, toHex, type Rgba } from './image.js';

export interface PaletteOptions {
  k?: number;
  seed?: number;
  /** Samples kept (spread evenly over the image). */
  samples?: number;
}

/** The per-channel median of sRGB samples (never a round trip through Lab). */
const medianRgb = (members: number[][]): [number, number, number] => {
  const at = (c: number) => {
    const v = members.map((m) => m[c]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)] ?? 0;
  };
  return [at(0), at(1), at(2)];
};

/** Crayon hex colours, most used first; [] when the drawing has no colour. */
export const paletteOf = (img: Rgba, opts: PaletteOptions = {}): string[] => {
  const k = Math.max(1, Math.min(8, opts.k ?? 6));
  const want = opts.samples ?? 6000;
  const { w, h, data } = img;
  const rgb: number[][] = [];
  const step = Math.max(1, Math.floor((w * h) / (want * 4)));
  for (let i = 0; i < w * h; i += step) {
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const L = lumaOf(r, g, b);
    // Crayon: clearly coloured, neither paper-light nor marker-dark. Blue rules are pale and thin: their chroma is
    // lower than crayon's at that lightness.
    if (chromaOf(r, g, b) < 55 || L < 35 || L > 225) continue;
    rgb.push([r, g, b]);
    if (rgb.length >= want) break;
  }
  if (rgb.length < 30) return [];
  const pts = rgb.map(([r, g, b]) => rgbToLab(r, g, b));
  const rand = seededRandom(opts.seed ?? 7);
  const centres: [number, number, number][] = [pts[Math.floor(rand() * pts.length)]];
  const d2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  while (centres.length < k) {
    let far = 0;
    let at = 0;
    for (let i = 0; i < pts.length; i += 1) {
      let m = Infinity;
      for (const c of centres) m = Math.min(m, d2(pts[i], c));
      if (m > far) {
        far = m;
        at = i;
      }
    }
    if (far < 100) break; // everything is within ΔE ≈ 10 of a centre already
    centres.push([...pts[at]] as [number, number, number]);
  }
  const assign = new Int32Array(pts.length);
  for (let iter = 0; iter < 12; iter += 1) {
    let moved = 0;
    for (let i = 0; i < pts.length; i += 1) {
      let best = 0;
      let bd = Infinity;
      for (let c = 0; c < centres.length; c += 1) {
        const d = d2(pts[i], centres[c]);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      if (assign[i] !== best) moved += 1;
      assign[i] = best;
    }
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pts.length; i += 1) {
      const s = sums[assign[i]];
      s[0] += pts[i][0];
      s[1] += pts[i][1];
      s[2] += pts[i][2];
      s[3] += 1;
    }
    sums.forEach((s, c) => {
      if (s[3]) centres[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
    });
    if (!moved) break;
  }
  const groups = centres.map((_, i) => ({ members: rgb.filter((__, j) => assign[j] === i) }));
  return groups
    .filter((g) => g.members.length >= pts.length * 0.03)
    .sort((a, b) => b.members.length - a.members.length)
    .map((g) => {
      // The crayon itself: the more saturated half of its members (the rest are strokes blending into the paper).
      const core = [...g.members].sort((a, b) => chromaOf(b[0], b[1], b[2]) - chromaOf(a[0], a[1], a[2])).slice(0, Math.max(1, Math.ceil(g.members.length / 2)));
      const [r, gg, b] = medianRgb(core);
      return toHex(r, gg, b);
    });
};
