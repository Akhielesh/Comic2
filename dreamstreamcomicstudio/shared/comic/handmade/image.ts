// Pixel helpers for the handmade cleanup: plain RGBA buffers, colour science and separable filters. Pure TypeScript
// (no canvas, no OpenCV), so the phone's worker and the server run byte-identical code on `{ data, w, h }`.
//
// Long loops take an optional `tick`: the server passes one that yields to the event loop every YIELD_ROWS rows, so a
// 2048 px flatten never blocks a request; the worker passes none.

export interface Rgba {
  data: Uint8ClampedArray;
  w: number;
  h: number;
}

/** A plane of numbers (luma, a mask, a light field). */
export interface Plane {
  data: Float32Array;
  w: number;
  h: number;
}

/** Called between row blocks; resolves when the caller may continue. */
export type YieldFn = () => Promise<void>;
export const YIELD_ROWS = 64;

/** Runs `body(y)` for every row, awaiting `tick` every YIELD_ROWS rows. */
export async function forRows(h: number, tick: YieldFn | undefined, body: (y: number) => void): Promise<void> {
  for (let y = 0; y < h; y += 1) {
    body(y);
    if (tick && y % YIELD_ROWS === YIELD_ROWS - 1) await tick();
  }
}

export const makeImage = (w: number, h: number, fill?: [number, number, number]): Rgba => {
  const data = new Uint8ClampedArray(w * h * 4);
  if (fill) {
    for (let i = 0; i < w * h; i += 1) {
      data[i * 4] = fill[0];
      data[i * 4 + 1] = fill[1];
      data[i * 4 + 2] = fill[2];
      data[i * 4 + 3] = 255;
    }
  } else {
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
  }
  return { data, w, h };
};

export const makePlane = (w: number, h: number, fill = 0): Plane => {
  const data = new Float32Array(w * h);
  if (fill) data.fill(fill);
  return { data, w, h };
};

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Rec. 709 luma of 8-bit sRGB values (0..255). */
export const lumaOf = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** A cheap chroma: the spread of the channels (0..255). */
export const chromaOf = (r: number, g: number, b: number): number => Math.max(r, g, b) - Math.min(r, g, b);

export const lumaPlane = (img: Rgba): Plane => {
  const out = makePlane(img.w, img.h);
  const d = img.data;
  for (let i = 0, p = 0; i < out.data.length; i += 1, p += 4) out.data[i] = lumaOf(d[p], d[p + 1], d[p + 2]);
  return out;
};

export const chromaPlane = (img: Rgba): Plane => {
  const out = makePlane(img.w, img.h);
  const d = img.data;
  for (let i = 0, p = 0; i < out.data.length; i += 1, p += 4) out.data[i] = chromaOf(d[p], d[p + 1], d[p + 2]);
  return out;
};

// ── Colour ───────────────────────────────────────────────────────────────────

const srgbToLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const LINEAR = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) t[i] = srgbToLinear(i);
  return t;
})();
const labF = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);

/** CIE L*a*b* (D65) of an 8-bit sRGB colour. */
export const rgbToLab = (r: number, g: number, b: number): [number, number, number] => {
  const R = LINEAR[clamp(Math.round(r), 0, 255)];
  const G = LINEAR[clamp(Math.round(g), 0, 255)];
  const B = LINEAR[clamp(Math.round(b), 0, 255)];
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
  const y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883;
  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};

/** Lab of a colour quantized to 64 levels per channel (≤ 2 ΔE off): a cache for per-pixel colour matching. */
const LAB_CACHE = new Float32Array(64 * 64 * 64 * 3);
const LAB_KNOWN = new Uint8Array(64 * 64 * 64);
export const labQuick = (r: number, g: number, b: number, out: number[]): void => {
  const k = ((clamp(r, 0, 255) >> 2) << 12) | ((clamp(g, 0, 255) >> 2) << 6) | (clamp(b, 0, 255) >> 2);
  if (!LAB_KNOWN[k]) {
    const lab = rgbToLab(((k >> 12) & 63) * 4 + 2, ((k >> 6) & 63) * 4 + 2, (k & 63) * 4 + 2);
    LAB_CACHE[k * 3] = lab[0];
    LAB_CACHE[k * 3 + 1] = lab[1];
    LAB_CACHE[k * 3 + 2] = lab[2];
    LAB_KNOWN[k] = 1;
  }
  out[0] = LAB_CACHE[k * 3];
  out[1] = LAB_CACHE[k * 3 + 1];
  out[2] = LAB_CACHE[k * 3 + 2];
};

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** CIEDE2000 colour difference. */
export const deltaE2000 = (a: [number, number, number], b: [number, number, number]): number => {
  const [L1, a1, b1] = a;
  const [L2, a2, b2] = b;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cm, 7) / (Math.pow(Cm, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const h1p = C1p === 0 ? 0 : (deg(Math.atan2(b1, a1p)) + 360) % 360;
  const h2p = C2p === 0 ? 0 : (deg(Math.atan2(b2, a2p)) + 360) % 360;
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lmp = (L1 + L2) / 2;
  const Cmp = (C1p + C2p) / 2;
  let hmp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hmp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
    else hmp = (h1p + h2p) / 2;
  }
  const T = 1 - 0.17 * Math.cos(rad(hmp - 30)) + 0.24 * Math.cos(rad(2 * hmp)) + 0.32 * Math.cos(rad(3 * hmp + 6)) - 0.2 * Math.cos(rad(4 * hmp - 63));
  const dTheta = 30 * Math.exp(-Math.pow((hmp - 275) / 25, 2));
  const Rc = 2 * Math.sqrt(Math.pow(Cmp, 7) / (Math.pow(Cmp, 7) + Math.pow(25, 7)));
  const Sl = 1 + (0.015 * Math.pow(Lmp - 50, 2)) / Math.sqrt(20 + Math.pow(Lmp - 50, 2));
  const Sc = 1 + 0.045 * Cmp;
  const Sh = 1 + 0.015 * Cmp * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  return Math.sqrt(Math.pow(dLp / Sl, 2) + Math.pow(dCp / Sc, 2) + Math.pow(dHp / Sh, 2) + Rt * (dCp / Sc) * (dHp / Sh));
};

export const toHex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

export const fromHex = (hex: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// ── Sampling and resizing ────────────────────────────────────────────────────

/** Bilinear sample of channel-interleaved RGBA at (x, y) in pixel centres; writes into `out` (0..2). */
export const sampleBilinear = (img: Rgba, x: number, y: number, out: Float32Array | number[]): boolean => {
  const { w, h, data } = img;
  if (x < -0.5 || y < -0.5 || x > w - 0.5 || y > h - 0.5) return false;
  const fx = clamp(x, 0, w - 1);
  const fy = clamp(y, 0, h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const tx = fx - x0;
  const ty = fy - y0;
  const p00 = (y0 * w + x0) * 4;
  const p10 = (y0 * w + x1) * 4;
  const p01 = (y1 * w + x0) * 4;
  const p11 = (y1 * w + x1) * 4;
  for (let c = 0; c < 3; c += 1) {
    const top = data[p00 + c] + (data[p10 + c] - data[p00 + c]) * tx;
    const bot = data[p01 + c] + (data[p11 + c] - data[p01 + c]) * tx;
    out[c] = top + (bot - top) * ty;
  }
  return true;
};

/** Bilinear sample of a plane (clamped at the edges). */
export const samplePlane = (p: Plane, x: number, y: number): number => {
  const fx = clamp(x, 0, p.w - 1);
  const fy = clamp(y, 0, p.h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(p.w - 1, x0 + 1);
  const y1 = Math.min(p.h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const a = p.data[y0 * p.w + x0];
  const b = p.data[y0 * p.w + x1];
  const c = p.data[y1 * p.w + x0];
  const d = p.data[y1 * p.w + x1];
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
};

/** Area-average downscale (or nearest copy when not smaller) to w × h. */
export const resizeArea = (img: Rgba, w: number, h: number): Rgba => {
  const out = makeImage(w, h);
  const sx = img.w / w;
  const sy = img.h / h;
  const acc = [0, 0, 0];
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(img.h, Math.floor((y + 1) * sy)));
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(img.w, Math.floor((x + 1) * sx)));
      acc[0] = acc[1] = acc[2] = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy += 1) {
        for (let xx = x0; xx < x1; xx += 1) {
          const p = (yy * img.w + xx) * 4;
          acc[0] += img.data[p];
          acc[1] += img.data[p + 1];
          acc[2] += img.data[p + 2];
          n += 1;
        }
      }
      const q = (y * w + x) * 4;
      out.data[q] = acc[0] / n;
      out.data[q + 1] = acc[1] / n;
      out.data[q + 2] = acc[2] / n;
      out.data[q + 3] = 255;
    }
  }
  return out;
};

/** The size that fits `w × h` inside a long edge of `long` (never enlarged). */
export const fitLong = (w: number, h: number, long: number): { w: number; h: number } => {
  const s = Math.min(1, long / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
};

/** Rotate an image by a quarter-turn multiple (clockwise). */
export const rotateImage = (img: Rgba, rotate: 0 | 90 | 180 | 270): Rgba => {
  if (rotate === 0) return img;
  const W = rotate === 180 ? img.w : img.h;
  const H = rotate === 180 ? img.h : img.w;
  const out = makeImage(W, H);
  for (let y = 0; y < img.h; y += 1) {
    for (let x = 0; x < img.w; x += 1) {
      let nx: number;
      let ny: number;
      if (rotate === 90) {
        nx = img.h - 1 - y;
        ny = x;
      } else if (rotate === 180) {
        nx = img.w - 1 - x;
        ny = img.h - 1 - y;
      } else {
        nx = y;
        ny = img.w - 1 - x;
      }
      const p = (y * img.w + x) * 4;
      const q = (ny * W + nx) * 4;
      out.data[q] = img.data[p];
      out.data[q + 1] = img.data[p + 1];
      out.data[q + 2] = img.data[p + 2];
      out.data[q + 3] = 255;
    }
  }
  return out;
};

// ── Separable filters on planes ──────────────────────────────────────────────

/** Box blur of radius r (window 2r+1), edges clamped; two passes of running sums. */
export async function boxBlur(p: Plane, r: number, tick?: YieldFn): Promise<Plane> {
  const rad = Math.max(0, Math.round(r));
  if (!rad) return { data: p.data.slice(), w: p.w, h: p.h };
  const { w, h } = p;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = 2 * rad + 1;
  await forRows(h, tick, (y) => {
    const row = y * w;
    let sum = 0;
    for (let k = -rad; k <= rad; k += 1) sum += p.data[row + clamp(k, 0, w - 1)];
    for (let x = 0; x < w; x += 1) {
      tmp[row + x] = sum / win;
      sum += p.data[row + clamp(x + rad + 1, 0, w - 1)] - p.data[row + clamp(x - rad, 0, w - 1)];
    }
  });
  // Columns: one running sum per column, walked row by row (cache friendly).
  const sums = new Float64Array(w);
  for (let k = -rad; k <= rad; k += 1) {
    const row = clamp(k, 0, h - 1) * w;
    for (let x = 0; x < w; x += 1) sums[x] += tmp[row + x];
  }
  await forRows(h, tick, (y) => {
    const row = y * w;
    const add = clamp(y + rad + 1, 0, h - 1) * w;
    const drop = clamp(y - rad, 0, h - 1) * w;
    for (let x = 0; x < w; x += 1) {
      out[row + x] = sums[x] / win;
      sums[x] += tmp[add + x] - tmp[drop + x];
    }
  });
  return { data: out, w, h };
}

/** Running max (or min) over a 1-D window of radius r: a monotonic deque, O(n). */
const runExtreme = (src: Float32Array, n: number, stride: number, offset: number, r: number, out: Float32Array, max: boolean, idx: Int32Array): void => {
  let head = 0;
  let tail = 0;
  const better = (a: number, b: number) => (max ? a >= b : a <= b);
  let next = 0;
  for (let i = 0; i < n; i += 1) {
    const hi = Math.min(n - 1, i + r);
    while (next <= hi) {
      const v = src[offset + next * stride];
      while (tail > head && better(v, src[offset + idx[tail - 1] * stride])) tail -= 1;
      idx[tail++] = next;
      next += 1;
    }
    while (idx[head] < i - r) head += 1;
    out[offset + i * stride] = src[offset + idx[head] * stride];
  }
};

/** Separable square max (or min) filter of radius r. */
export async function extremeFilter(p: Plane, r: number, max: boolean, tick?: YieldFn): Promise<Plane> {
  const rad = Math.max(0, Math.round(r));
  if (!rad) return { data: p.data.slice(), w: p.w, h: p.h };
  const { w, h } = p;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const idx = new Int32Array(Math.max(w, h));
  await forRows(h, tick, (y) => runExtreme(p.data, w, 1, y * w, rad, tmp, max, idx));
  await forRows(w, tick, (x) => runExtreme(tmp, h, w, x, rad, out, max, idx));
  return { data: out, w, h };
}

/** Max-pool by an integer factor (each output cell is the brightest of its block). */
export const maxPool = (p: Plane, factor: number): Plane => {
  const f = Math.max(1, Math.round(factor));
  const w = Math.max(1, Math.ceil(p.w / f));
  const h = Math.max(1, Math.ceil(p.h / f));
  const out = makePlane(w, h, -Infinity);
  for (let y = 0; y < p.h; y += 1) {
    const oy = Math.floor(y / f) * w;
    for (let x = 0; x < p.w; x += 1) {
      const v = p.data[y * p.w + x];
      const o = oy + Math.floor(x / f);
      if (v > out.data[o]) out.data[o] = v;
    }
  }
  return out;
};

/**
 * Binary mask dilation / erosion with a square of radius r (1 = set): two separable passes of a running count, so the
 * cost does not grow with r. Outside the image counts as unset for a dilation and as set for an erosion.
 */
export async function morph(mask: Uint8Array, w: number, h: number, r: number, dilate: boolean, tick?: YieldFn): Promise<Uint8Array> {
  const rad = Math.max(0, Math.round(r));
  if (!rad) return mask.slice();
  const win = 2 * rad + 1;
  const outside = dilate ? 0 : 1;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  // Rows: a running count along x.
  await forRows(h, tick, (y) => {
    const row = y * w;
    let count = 0;
    for (let k = -rad; k <= rad; k += 1) count += k < 0 || k >= w ? outside : mask[row + k];
    for (let x = 0; x < w; x += 1) {
      tmp[row + x] = dilate ? (count > 0 ? 1 : 0) : count === win ? 1 : 0;
      const add = x + rad + 1;
      const drop = x - rad;
      count += (add >= w ? outside : mask[row + add]) - (drop < 0 ? outside : mask[row + drop]);
    }
  });
  // Columns: one running count per column, walked row by row (cache friendly).
  const count = new Int32Array(w);
  for (let k = -rad; k <= rad; k += 1) {
    if (k < 0 || k >= h) {
      if (outside) for (let x = 0; x < w; x += 1) count[x] += 1;
      continue;
    }
    const row = k * w;
    for (let x = 0; x < w; x += 1) count[x] += tmp[row + x];
  }
  await forRows(h, tick, (y) => {
    const row = y * w;
    const addY = y + rad + 1;
    const dropY = y - rad;
    for (let x = 0; x < w; x += 1) {
      const c = count[x];
      out[row + x] = dilate ? (c > 0 ? 1 : 0) : c === win ? 1 : 0;
      count[x] = c + (addY >= h ? outside : tmp[addY * w + x]) - (dropY < 0 ? outside : tmp[dropY * w + x]);
    }
  });
  return out;
}

/** Otsu threshold of values in 0..255 (only where `use` is set, when given). */
export const otsu = (values: Float32Array, use?: Uint8Array): number => {
  const hist = new Float64Array(256);
  let n = 0;
  for (let i = 0; i < values.length; i += 1) {
    if (use && !use[i]) continue;
    hist[clamp(Math.round(values[i]), 0, 255)] += 1;
    n += 1;
  }
  if (!n) return 128;
  let sum = 0;
  for (let t = 0; t < 256; t += 1) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let at = 128;
  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      at = t;
    }
  }
  return at;
};

/** The q-quantile (0..1) of the values where `use` is set. */
export const quantile = (values: ArrayLike<number>, q: number, use?: Uint8Array): number => {
  const list: number[] = [];
  for (let i = 0; i < values.length; i += 1) if (!use || use[i]) list.push(values[i]);
  if (!list.length) return 0;
  list.sort((a, b) => a - b);
  return list[clamp(Math.round(q * (list.length - 1)), 0, list.length - 1)];
};

/** The q-quantile of values in 0..255 (where `use` is set) from a 1024-bin histogram: O(n), no sort, ±0.125. */
export const quantileByte = (values: ArrayLike<number>, q: number, use?: Uint8Array): number => {
  const hist = new Uint32Array(1024);
  let n = 0;
  for (let i = 0; i < values.length; i += 1) {
    if (use && !use[i]) continue;
    const v = values[i];
    hist[v <= 0 ? 0 : v >= 255.75 ? 1023 : Math.floor(v * 4)] += 1;
    n += 1;
  }
  if (!n) return 0;
  const target = clamp(Math.round(q * (n - 1)), 0, n - 1);
  let acc = 0;
  for (let b = 0; b < 1024; b += 1) {
    acc += hist[b];
    if (acc > target) return (b + 0.5) / 4;
  }
  return 255;
};

/** Labels the 4-connected components of a mask; returns labels (0 = none) and each label's pixel count. */
export const components = (mask: Uint8Array, w: number, h: number): { labels: Int32Array; sizes: number[] } => {
  const labels = new Int32Array(w * h);
  const sizes: number[] = [0];
  const stack = new Int32Array(w * h);
  let next = 0;
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || labels[start]) continue;
    next += 1;
    let top = 0;
    stack[top++] = start;
    labels[start] = next;
    let size = 0;
    const visit = (j: number) => {
      if (mask[j] && !labels[j]) {
        labels[j] = next;
        stack[top++] = j;
      }
    };
    while (top) {
      const i = stack[--top];
      size += 1;
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    sizes.push(size);
  }
  return { labels, sizes };
};

/** Pixels of `mask` reachable from the image border through `mask`. */
export const floodFromBorder = (mask: Uint8Array, w: number, h: number): Uint8Array => {
  const out = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let top = 0;
  const push = (i: number) => {
    if (mask[i] && !out[i]) {
      out[i] = 1;
      stack[top++] = i;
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
  while (top) {
    const i = stack[--top];
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
  return out;
};

/** A small seeded random generator (mulberry32): fixtures and paper grain are reproducible. */
export const seededRandom = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** A rectangle of the image (clipped to it), as a new image. */
export const crop = (img: Rgba, x: number, y: number, w: number, h: number): Rgba => {
  const x0 = Math.max(0, Math.min(img.w - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(img.h - 1, Math.floor(y)));
  const W = Math.max(1, Math.min(img.w - x0, Math.round(w)));
  const H = Math.max(1, Math.min(img.h - y0, Math.round(h)));
  const out = new Uint8ClampedArray(W * H * 4);
  for (let r = 0; r < H; r += 1) out.set(img.data.subarray(((y0 + r) * img.w + x0) * 4, ((y0 + r) * img.w + x0 + W) * 4), r * W * 4);
  return { data: out, w: W, h: H };
};
