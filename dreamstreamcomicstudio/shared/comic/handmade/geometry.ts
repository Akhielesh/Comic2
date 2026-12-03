// Plane geometry for the handmade cleanup: 4-point homographies, quad checks and the CSS matrix3d that lifts a page
// out of its photo. Pure.

import type { Pt, Quad } from './types.js';

/** A 3×3 matrix, row-major: [a b c; d e f; g h i] maps (x, y) to ((ax+by+c)/(gx+hy+i), (dx+ey+f)/(gx+hy+i)). */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

/** Solves A x = b (n × n, Gaussian elimination with partial pivoting); null when singular. */
const solve = (A: number[][], b: number[]): number[] | null => {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c += 1) {
    let piv = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (!f) continue;
      for (let k = c; k <= n; k += 1) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
};

/** The homography taking each src[i] to dst[i]; null for a degenerate quad. */
export const homography = (src: readonly Pt[], dst: readonly Pt[]): Mat3 | null => {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i += 1) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(A, b);
  if (!h || h.some((v) => !Number.isFinite(v))) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
};

export const applyH = (H: Mat3, x: number, y: number): Pt => {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
};

export const multiply = (A: Mat3, B: Mat3): Mat3 => {
  const out = new Array(9).fill(0) as Mat3;
  for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) for (let k = 0; k < 3; k += 1) out[r * 3 + c] += A[r * 3 + k] * B[k * 3 + c];
  return out;
};

export const invert = (m: Mat3): Mat3 | null => {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
};

/** The rotation by `angle` radians about (cx, cy). */
export const rotationAbout = (angle: number, cx: number, cy: number): Mat3 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c, -s, cx - c * cx + s * cy, s, c, cy - s * cx - c * cy, 0, 0, 1];
};

const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Strictly convex, corners in one turning direction (no self-crossing). */
export const isConvexQuad = (q: readonly Pt[]): boolean => {
  if (q.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const z = cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
    if (Math.abs(z) < 1e-9) return false;
    const s = Math.sign(z);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
};

/** Area (shoelace, absolute). */
export const quadArea = (q: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < q.length; i += 1) {
    const [x1, y1] = q[i];
    const [x2, y2] = q[(i + 1) % q.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
};

export const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerpPt = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The page's width/height from the quad's sides (in pixels of a `w × h` photo). */
export const quadAspect = (q: Quad, w = 1, h = 1): number => {
  const px = q.map(([x, y]) => [x * w, y * h] as Pt);
  const top = dist(px[0], px[1]);
  const bottom = dist(px[3], px[2]);
  const left = dist(px[0], px[3]);
  const right = dist(px[1], px[2]);
  const hh = (left + right) / 2;
  return hh > 0 ? (top + bottom) / 2 / hh : 1;
};

/**
 * The page's real width/height from its photographed quad (px), for a pinhole camera whose principal point is the
 * photo's centre (Zhang and He's whiteboard rectification): the focal length follows from the two vanishing points,
 * then the aspect. Falls back to the mean side lengths when the view is nearly frontal or the solution is implausible.
 */
export const pageAspect = (q: Quad, w: number, h: number): number => {
  const fallback = quadAspect(q, w, h);
  const u0 = w / 2;
  const v0 = h / 2;
  const m = (p: Pt): [number, number, number] => [p[0] * w - u0, p[1] * h - v0, 1];
  const m1 = m(q[0]);
  const m2 = m(q[1]);
  const m4 = m(q[2]);
  const m3 = m(q[3]);
  const crossV = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const c14 = crossV(m1, m4);
  const k2 = dot(c14, m3) / dot(crossV(m2, m4), m3);
  const k3 = dot(c14, m2) / dot(crossV(m3, m4), m2);
  const n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]];
  const n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]];
  if (![k2, k3, ...n2, ...n3].every(Number.isFinite)) return fallback;
  const zz = n2[2] * n3[2];
  const long = Math.max(w, h);
  if (Math.abs(zz) < 1e-6) return fallback;
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / zz;
  if (!(f2 > (0.3 * long) ** 2 && f2 < (5 * long) ** 2)) return fallback;
  const a2 = (n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2;
  const a3 = (n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2;
  const aspect = Math.sqrt(a2 / a3);
  return Number.isFinite(aspect) && aspect > 0.2 && aspect < 5 ? aspect : fallback;
};

/** Paper sizes the aspect snaps to (portrait width/height): US letter, A4. */
export const PAPER_ASPECTS = [8.5 / 11, 210 / 297] as const;
/** Snaps within 3 % to letter or A4 (either orientation). */
export const snapAspect = (a: number): number => {
  for (const p of PAPER_ASPECTS) {
    if (Math.abs(a - p) / p <= 0.03) return p;
    if (Math.abs(a - 1 / p) / (1 / p) <= 0.03) return 1 / p;
  }
  return a;
};

/** The quad's corners rotated so the page reads upright after a clockwise quarter-turn `rotate`. */
export const rotateQuad = (q: Quad, rotate: 0 | 90 | 180 | 270): Quad => {
  const k = rotate / 90;
  // A clockwise turn of the output puts the source's bottom-left corner at the top-left.
  return [0, 1, 2, 3].map((i) => q[(i - k + 4) % 4]) as Quad;
};

/**
 * CSS `matrix3d` that maps an element of `w × h` px onto the quad `to` (px in its container): the page sitting where
 * it lies in the photo. Animating it to `none` lifts the page out of the photo.
 */
export const cssMatrix3d = (w: number, h: number, to: readonly Pt[]): string | null => {
  const H = homography(
    [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h]
    ],
    to
  );
  if (!H) return null;
  // Column-major 4×4 with z passed through.
  const m = [H[0], H[3], 0, H[6], H[1], H[4], 0, H[7], 0, 0, 1, 0, H[2], H[5], 0, H[8]];
  if (m.some((v) => !Number.isFinite(v))) return null;
  return `matrix3d(${m.map((v) => Number(v.toFixed(8))).join(',')})`;
};

/** Fits a line to points (total least squares). Returns the unit normal n and offset c with n·p = c, plus the RMS
 *  distance. */
export const fitLine = (pts: readonly Pt[]): { nx: number; ny: number; c: number; rms: number } | null => {
  if (pts.length < 2) return null;
  let mx = 0;
  let my = 0;
  for (const [x, y] of pts) {
    mx += x;
    my += y;
  }
  mx /= pts.length;
  my /= pts.length;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [x, y] of pts) {
    const dx = x - mx;
    const dy = y - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  // The direction is the principal eigenvector; the normal is perpendicular to it.
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const nx = -Math.sin(theta);
  const ny = Math.cos(theta);
  const c = nx * mx + ny * my;
  let ss = 0;
  for (const [x, y] of pts) ss += (nx * x + ny * y - c) ** 2;
  return { nx, ny, c, rms: Math.sqrt(ss / pts.length) };
};

/** Where two lines n·p = c meet; null when parallel. */
export const intersect = (a: { nx: number; ny: number; c: number }, b: { nx: number; ny: number; c: number }): Pt | null => {
  const det = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(det) < 1e-12) return null;
  return [(a.c * b.ny - a.ny * b.c) / det, (a.nx * b.c - a.c * b.nx) / det];
};
