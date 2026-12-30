// Finding the page in a photo of a handmade book. Pure TypeScript on RGBA: the phone's worker and the server run it.
//
//   1. Paper mask: low chroma and above an Otsu lightness threshold (a shadowed corner stays paper: the threshold
//      sits between paper and ink, not between lit and shaded paper); a small close bridges the ruled lines; whatever
//      is not reachable from the photo's border through non-paper is the page (holes filled, so the drawings stay in).
//   2. The largest component is the page; two large ones side by side are a two-page spread.
//   3. A spine valley in the rectified column shading splits a spread that touches, or cuts off a sliver of a facing
//      page.
//   4. The quad: boundary pixels go to the nearest side between the diagonal extremes; each side is a trimmed
//      total-least-squares line, so a thumb over one corner is an outlier and the corner is recovered by intersecting
//      the two edges. Each edge is then refined at full resolution in a 1.5 % window (the paper-to-background drop).
//   5. A 0-1 confidence and flags: corners (low confidence), cut_edge, two_pages, dark, blurry.
//   6. The cut sides: with table on three sides, the side the photo missed; on a scan or a photo cropped to the page,
//      where several sides of the paper lie on the picture's border without being cut, a side its writing runs off.

import {
  chromaOf,
  clamp,
  components,
  fitLong,
  floodFromBorder,
  lumaOf,
  lumaPlane,
  chromaPlane,
  morph,
  otsu,
  quantile,
  quantileByte,
  resizeArea,
  sampleBilinear,
  type Rgba,
  type YieldFn
} from './image.js';
import { applyH, dist, fitLine, homography, intersect, isConvexQuad, lerpPt, quadArea } from './geometry.js';
import { FULL_FRAME } from './recipe.js';
import type { CleanupFlag, Pt, Quad } from './types.js';

export type Side = 'top' | 'right' | 'bottom' | 'left';
export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

export interface DetectedPage {
  quad: Quad;
  /** Sides its words or drawings run off (or, with table on the other three, the side the photo missed). */
  cutSides: Side[];
  half?: 'left' | 'right';
}

export interface DetectResult {
  /** One page, or two for a spread (left first). The full frame when no paper was found. */
  pages: DetectedPage[];
  confidence: number;
  flags: CleanupFlag[];
  /** The cut sides of its page or pages together. */
  cutSides: Side[];
  /** How much the photo looks like a sheet of paper (0..1). */
  paperScore: number;
}

/** Below this confidence the family is asked to check the corners. */
export const LOW_CONFIDENCE = 0.6;
/** A photo at or above this paper score looks like a page of a book (the composer nudge). */
export const PAPER_LIKE = 0.35;

const ANALYSIS_LONG = 512;
const LOW_CHROMA = 40;

interface Mask {
  region: Uint8Array;
  labels: Int32Array;
  sizes: number[];
  threshold: number;
  w: number;
  h: number;
}

const paperMask = async (a: Rgba, tick?: YieldFn): Promise<Mask> => {
  const L = lumaPlane(a);
  const C = chromaPlane(a);
  const n = a.w * a.h;
  const lc = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) lc[i] = C.data[i] < LOW_CHROMA ? 1 : 0;
  const threshold = Math.max(35, otsu(L.data, lc));
  const paper = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const p = i * 4;
    // A pale blue rule is paper too (never the floor, a hand or crayon: those are red or dark).
    const rule = a.data[p + 2] - (a.data[p] + a.data[p + 1]) / 2 > 8 && C.data[i] < 110;
    paper[i] = (lc[i] || rule) && L.data[i] > threshold ? 1 : 0;
  }
  // A close of one pixel bridges the thin red margin and anti-aliased edges, never the gutter of a facing page.
  const closed = await morph(await morph(paper, a.w, a.h, 1, true, tick), a.w, a.h, 1, false, tick);
  const notPaper = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) notPaper[i] = closed[i] ? 0 : 1;
  const background = floodFromBorder(notPaper, a.w, a.h);
  const region = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) region[i] = background[i] ? 0 : 1;
  // An open removes threads of paper-coloured noise joining the page to a facing page or the floor.
  const opened = await morph(await morph(region, a.w, a.h, 2, false, tick), a.w, a.h, 2, true, tick);
  const { labels, sizes } = components(opened, a.w, a.h);
  return { region: opened, labels, sizes, threshold, w: a.w, h: a.h };
};

interface Comp {
  label: number;
  size: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const compsOf = (m: Mask): Comp[] => {
  const boxes = new Map<number, Comp>();
  for (let i = 0; i < m.labels.length; i += 1) {
    const l = m.labels[i];
    if (!l) continue;
    const x = i % m.w;
    const y = (i - x) / m.w;
    const b = boxes.get(l);
    if (!b) boxes.set(l, { label: l, size: m.sizes[l], minX: x, maxX: x, minY: y, maxY: y });
    else {
      if (x < b.minX) b.minX = x;
      if (x > b.maxX) b.maxX = x;
      if (y < b.minY) b.minY = y;
      if (y > b.maxY) b.maxY = y;
    }
  }
  return [...boxes.values()].sort((a, b) => b.size - a.size);
};

type Line = { nx: number; ny: number; c: number; rms: number };
interface SideFit {
  line: Line;
  inliers: number;
  assigned: number;
  onBorder: number;
}

/** Trimmed total least squares: refit on the points near the line, three rounds. */
const trimmedFit = (pts: Pt[], floor: number): { line: Line; inliers: number } | null => {
  let use = pts;
  let line = fitLine(use);
  if (!line) return null;
  for (let round = 0; round < 4; round += 1) {
    const res = pts.map(([x, y]) => Math.abs(line!.nx * x + line!.ny * y - line!.c));
    const sorted = [...res].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length * 0.5)] || 0;
    const cut = Math.max(floor, 2.5 * 1.4826 * med);
    const next = pts.filter((_, i) => res[i] <= cut);
    if (next.length < Math.max(2, pts.length * 0.3)) break;
    use = next;
    const refit = fitLine(use);
    if (!refit) break;
    line = refit;
  }
  return { line, inliers: use.length };
};

/** The quad of a component (analysis px), its side fits, and which sides lie on the photo's border. */
const quadOfComponent = (m: Mask, label: number): { quad: Quad; fits: (SideFit | null)[] } | null => {
  const { w, h, labels } = m;
  const boundary: Pt[] = [];
  const border: boolean[] = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (labels[i] !== label) continue;
      const atEdge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      const edge =
        atEdge ||
        labels[i - 1] !== label ||
        labels[i + 1] !== label ||
        labels[i - w] !== label ||
        labels[i + w] !== label;
      if (!edge) continue;
      boundary.push([x + 0.5, y + 0.5]);
      border.push(atEdge);
    }
  }
  if (boundary.length < 40) return null;
  // Coarse corners: the extremes along the diagonals.
  let tl = boundary[0];
  let tr = boundary[0];
  let br = boundary[0];
  let bl = boundary[0];
  for (const p of boundary) {
    if (p[0] + p[1] < tl[0] + tl[1]) tl = p;
    if (p[0] + p[1] > br[0] + br[1]) br = p;
    if (p[0] - p[1] > tr[0] - tr[1]) tr = p;
    if (p[0] - p[1] < bl[0] - bl[1]) bl = p;
  }
  const corners: Pt[] = [tl, tr, br, bl];
  const sidePts: Pt[][] = [[], [], [], []];
  const sideBorder = [0, 0, 0, 0];
  boundary.forEach((p, idx) => {
    let best = -1;
    let bd = Infinity;
    let bt = 0;
    for (let s = 0; s < 4; s += 1) {
      const a = corners[s];
      const b = corners[(s + 1) % 4];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy || 1;
      const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
      const cx = a[0] + clamp(t, 0, 1) * dx;
      const cy = a[1] + clamp(t, 0, 1) * dy;
      const d = Math.hypot(p[0] - cx, p[1] - cy);
      if (d < bd) {
        bd = d;
        best = s;
        bt = t;
      }
    }
    if (best >= 0 && bt > 0.08 && bt < 0.92) {
      sidePts[best].push(p);
      if (border[idx]) sideBorder[best] += 1;
    }
  });
  const fits: (SideFit | null)[] = sidePts.map((pts, s) => {
    if (pts.length < 6) return null;
    const f = trimmedFit(pts, 1.2);
    return f ? { line: f.line, inliers: f.inliers, assigned: pts.length, onBorder: sideBorder[s] } : null;
  });
  const out: Pt[] = [];
  for (let s = 0; s < 4; s += 1) {
    const prev = fits[(s + 3) % 4];
    const cur = fits[s];
    const p = prev && cur ? intersect(prev.line, cur.line) : null;
    out.push(p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && dist(p, corners[s]) < Math.hypot(w, h) * 0.25 ? p : corners[s]);
  }
  const quad = out as Quad;
  return { quad: isConvexQuad(quad) ? quad : (corners as Quad), fits };
};

/** Paper-likeness of a full-resolution pixel (1 = clearly paper), for the edge refinement. */
const paperness = (rgb: number[], threshold: number): number => {
  const L = lumaOf(rgb[0], rgb[1], rgb[2]);
  const C = chromaOf(rgb[0], rgb[1], rgb[2]);
  return clamp((L - threshold + 20) / 40, 0, 1) * clamp((LOW_CHROMA + 15 - C) / 25, 0, 1);
};

/** Refines one side at full resolution: the drop from paper to background along the outward normal. */
const refineSide = (img: Rgba, a: Pt, b: Pt, inward: Pt, threshold: number, window: number): Line | null => {
  const len = dist(a, b);
  if (len < 8) return null;
  const tx = (b[0] - a[0]) / len;
  const ty = (b[1] - a[1]) / len;
  // Outward normal: away from the page's centre.
  let nx = -ty;
  let ny = tx;
  if (nx * inward[0] + ny * inward[1] > 0) {
    nx = -nx;
    ny = -ny;
  }
  const rgb = [0, 0, 0];
  const pts: Pt[] = [];
  const steps = 48;
  const W = Math.max(3, Math.round(window));
  const prof = new Float32Array(2 * W + 3);
  for (let k = 1; k < steps; k += 1) {
    const t = 0.06 + (0.88 * k) / steps;
    const px = a[0] + (b[0] - a[0]) * t;
    const py = a[1] + (b[1] - a[1]) * t;
    let ok = true;
    for (let d = -W - 1; d <= W + 1; d += 1) {
      if (!sampleBilinear(img, px + nx * d, py + ny * d, rgb)) {
        ok = false;
        break;
      }
      prof[d + W + 1] = paperness(rgb, threshold);
    }
    if (!ok) continue;
    let best = 0;
    let at = 0;
    for (let d = -W; d <= W; d += 1) {
      const drop = prof[d + W] - prof[d + W + 2];
      if (drop > best) {
        best = drop;
        at = d;
      }
    }
    if (best < 0.35) continue;
    // Sub-pixel: a parabola through the drop at at-1, at, at+1.
    const dm = at - 1 >= -W ? prof[at - 1 + W] - prof[at - 1 + W + 2] : best;
    const dp = at + 1 <= W ? prof[at + 1 + W] - prof[at + 1 + W + 2] : best;
    const denom = dm - 2 * best + dp;
    const off = denom < 0 ? clamp((0.5 * (dm - dp)) / denom, -0.5, 0.5) : 0;
    const d = at + off;
    pts.push([px + nx * d, py + ny * d]);
  }
  if (pts.length < 10) return null;
  const f = trimmedFit(pts, 0.8);
  return f && f.inliers >= 8 ? f.line : null;
};

const interiorAngle = (prev: Pt, at: Pt, next: Pt): number => {
  const a = Math.atan2(prev[1] - at[1], prev[0] - at[0]);
  const b = Math.atan2(next[1] - at[1], next[0] - at[0]);
  let d = Math.abs(a - b);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return (d * 180) / Math.PI;
};

/** Column shading of the page, rectified: the median lightness of each column (a spine is a valley). */
const spineOf = (a: Rgba, quad: Quad, threshold: number): number | null => {
  const H = homography(
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1]
    ],
    quad
  );
  if (!H) return null;
  const N = 160;
  const M = 60;
  const prof = new Float64Array(N);
  const rgb = [0, 0, 0];
  for (let i = 0; i < N; i += 1) {
    const u = (i + 0.5) / N;
    const col: number[] = [];
    for (let j = 0; j < M; j += 1) {
      const v = 0.1 + (0.8 * (j + 0.5)) / M;
      const [x, y] = applyH(H, u, v);
      // Paper only: the drawings never make a valley, the binding's shadow on the paper does.
      if (sampleBilinear(a, x, y, rgb) && chromaOf(rgb[0], rgb[1], rgb[2]) < LOW_CHROMA) {
        const L = lumaOf(rgb[0], rgb[1], rgb[2]);
        if (L > threshold) col.push(L);
      }
    }
    col.sort((p, q) => p - q);
    prof[i] = col.length >= M * 0.3 ? col[Math.floor(col.length * 0.75)] : NaN;
  }
  // Columns with too little paper take their neighbours' value.
  for (let i = 0; i < N; i += 1) {
    if (!Number.isNaN(prof[i])) continue;
    let l = i - 1;
    while (l >= 0 && Number.isNaN(prof[l])) l -= 1;
    let r = i + 1;
    while (r < N && Number.isNaN(prof[r])) r += 1;
    prof[i] = l >= 0 && r < N ? (prof[l] + prof[r]) / 2 : l >= 0 ? prof[l] : r < N ? prof[r] : 0;
  }
  const med = quantile(prof, 0.5);
  let at = -1;
  let low = Infinity;
  for (let i = Math.floor(N * 0.08); i < Math.ceil(N * 0.92); i += 1) {
    if (prof[i] < low) {
      low = prof[i];
      at = i;
    }
  }
  if (at < 0 || !(low < med * 0.8)) return null;
  // A spine is narrow: the valley is back above the halfway depth within a few columns on both sides.
  const half = (med + low) / 2;
  let lo = at;
  let hi = at;
  while (lo > 0 && prof[lo] < half) lo -= 1;
  while (hi < N - 1 && prof[hi] < half) hi += 1;
  if (hi - lo > N * 0.12) return null;
  return (at + 0.5) / N;
};

/** Splits a quad (analysis px) at the rectified column u. */
const splitQuad = (quad: Quad, u: number): [Quad, Quad] | null => {
  const H = homography(
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1]
    ],
    quad
  );
  if (!H) return null;
  const top = applyH(H, u, 0);
  const bottom = applyH(H, u, 1);
  return [
    [quad[0], top, bottom, quad[3]],
    [top, quad[1], quad[2], bottom]
  ];
};

// ── Which sides are cut ─────────────────────────────────────────────────────

/** The paper reaches a side of the picture when it lies on this much of it, */
const TOUCHES = 0.1;
/** and when this much is paper from its first to its last there: a fringe of torn holes or a striped cloth is less. */
const REACHES = 0.6;
/** Fewer strokes than this at a side are no cut words: one is a crease or a speck, two at the top or bottom a margin line. */
const CUT_STROKES: Record<Side, number> = { top: 3, right: 2, bottom: 3, left: 2 };
/** A stroke of a pen crosses at most this much of a side: longer is a fingertip, a shadow or a coloured field. */
const LONGEST_STROKE = 0.03;
/** A line ruled right across by hand ends at most this far up or down the opposite side. */
const RULED_SLANT = 0.04;

/** Where a page lies on a side of the picture: from its first paper there to its last (0..1 along the side). */
interface Reach {
  from: number;
  to: number;
}

/** Most of this side of the page lies on the picture's border. */
const mostlyOnBorder = (fit: SideFit | null): boolean => !!fit && fit.onBorder > fit.assigned * 0.5;

const isAcross = (side: Side) => side === 'top' || side === 'bottom';

/** Where the page's paper lies on the picture's border on one side (of a split page, up to its spine), or null when table shows there. */
const reachOf = (m: Mask, label: number, page: { quad: Quad; spine?: 'left' | 'right' }, side: Side): Reach | null => {
  if (side === page.spine) return null;
  const across = isAcross(side);
  const n = across ? m.w : m.h;
  const at = side === 'top' || side === 'left' ? 0 : (across ? m.h : m.w) - 1;
  const spineAt = (spine: 'left' | 'right') => page.quad[spine === 'left' ? (side === 'top' ? 0 : 3) : side === 'top' ? 1 : 2][0];
  const lo = across && page.spine === 'left' ? Math.max(0, Math.ceil(spineAt('left'))) : 0;
  const hi = across && page.spine === 'right' ? Math.min(n, Math.floor(spineAt('right'))) : n;
  let paper = 0;
  let first = -1;
  let last = -1;
  for (let k = lo; k < hi; k += 1) {
    if (m.labels[across ? at * m.w + k : k * m.w + at] !== label) continue;
    paper += 1;
    if (first < 0) first = k;
    last = k;
  }
  return paper >= n * TOUCHES && paper >= (last + 1 - first) * REACHES ? { from: first / n, to: (last + 1) / n } : null;
};

/** The middles (0..1 along the side) of the short dark strokes on the line of pixels just inside a side. */
const strokesAt = (img: Rgba, side: Side): number[] => {
  const across = isAcross(side);
  const n = across ? img.w : img.h;
  const inset = Math.max(1, Math.round(Math.max(img.w, img.h) * 0.003));
  const at = side === 'top' || side === 'left' ? inset : (across ? img.h : img.w) - 1 - inset;
  const L = new Float32Array(n);
  const blue = new Uint8Array(n);
  for (let k = 0; k < n; k += 1) {
    const p = (across ? at * img.w + k : k * img.w + at) * 4;
    const [cr, cg, cb] = [img.data[p], img.data[p + 1], img.data[p + 2]];
    L[k] = lumaOf(cr, cg, cb);
    blue[k] = cb - (cr + cg) / 2 > 8 ? 1 : 0;
  }
  // The paper's own lightness nearby, so a shadow along the side is still paper.
  const block = Math.max(8, Math.ceil(n / 12));
  const paper: number[] = [];
  for (let k = 0; k < n; k += block) paper.push(quantile(L.subarray(k, Math.min(n, k + block)), 0.8));
  const strokes: number[] = [];
  let start = -1;
  for (let k = 0; k <= n; k += 1) {
    const level = k < n ? L[k] / Math.max(1, paper[Math.floor(k / block)]) : 1;
    const dark = k < n && level < (blue[k] ? 0.5 : 0.62);
    if (dark && start < 0) start = k;
    if (!dark && start >= 0) {
      if (start > 0 && k < n && k - start <= n * LONGEST_STROKE) strokes.push((start + k) / 2 / n);
      start = -1;
    }
  }
  return strokes;
};

/**
 * The stroke at `t` of a side is one line with the stroke at `o` of the opposite side: darker than the paper around it
 * at every step between them, or under a dark part of the drawing.
 */
const ruledAcross = (img: Rgba, side: Side, t: number, o: number): boolean => {
  const across = isAcross(side);
  const n = across ? img.w : img.h;
  const deep = across ? img.h : img.w;
  const light = (k: number, d: number): number => {
    const at = side === 'top' || side === 'left' ? d : deep - 1 - d;
    const p = (across ? at * img.w + k : k * img.w + at) * 4;
    return lumaOf(img.data[p], img.data[p + 1], img.data[p + 2]);
  };
  let first = 0;
  return [0.02, 0.035, 0.05, 0.1, 0.2, 0.35, 0.5].every((f) => {
    const mid = Math.floor((t + (o - t) * f) * n);
    let line = 255;
    let paper = 0;
    for (let k = Math.max(0, mid - 14); k <= Math.min(n - 1, mid + 14); k += 1) {
      const L = light(k, Math.round(deep * f));
      if (Math.abs(k - mid) <= 2) line = Math.min(line, L);
      paper = Math.max(paper, L);
    }
    first ||= paper;
    return line < paper * 0.72 || paper < first * 0.5;
  });
};

const OPPOSITE: Record<Side, Side> = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' };

/** Whether writing or a drawing runs off a side: enough strokes where the page's paper is, lines ruled right across left out. */
const runsOff = (img: Rgba, strokes: Record<Side, number[]>, side: Side, reach: Reach): boolean =>
  strokes[side].filter((t) => t > reach.from && t < reach.to && !strokes[OPPOSITE[side]].some((o) => Math.abs(o - t) <= RULED_SLANT && ruledAcross(img, side, t, o))).length >= CUT_STROKES[side];

/** The flags of one page of a photo: `cut_edge` belongs to the page that is cut, the others to the whole photo. */
export const pageFlags = (found: DetectResult, page: DetectedPage): CleanupFlag[] => (page.cutSides.length ? found.flags : found.flags.filter((f) => f !== 'cut_edge'));

/** Finds the page (or both pages of a spread) in a photo. */
export async function detectPage(img: Rgba, tick?: YieldFn): Promise<DetectResult> {
  const size = fitLong(img.w, img.h, ANALYSIS_LONG);
  const a = size.w === img.w && size.h === img.h ? img : resizeArea(img, size.w, size.h);
  const mask = await paperMask(a, tick);
  const comps = compsOf(mask);
  const total = a.w * a.h;
  const main = comps[0];
  // No page found: say so, and say when the photo is simply too dark to find one.
  const wholeDark = quantileByte(lumaPlane(a).data, 0.75) < 95;
  const none: DetectResult = { pages: [{ quad: FULL_FRAME.map(([x, y]) => [x, y]) as Quad, cutSides: [] }], confidence: 0, flags: wholeDark ? ['corners', 'dark'] : ['corners'], cutSides: [], paperScore: 0 };
  if (!main || main.size < total * 0.05) return { ...none, paperScore: main ? main.size / total : 0 };

  const sx = img.w / a.w;
  const sy = img.h / a.h;
  const toFull = (q: Quad): Quad => q.map(([x, y]) => [x * sx, y * sy]) as Quad;
  const flags = new Set<CleanupFlag>();

  // Two large components side by side: a spread with a dark spine.
  const second = comps[1];
  const sideBySide =
    !!second &&
    second.size >= main.size * 0.35 &&
    Math.min(main.maxY, second.maxY) - Math.max(main.minY, second.minY) > 0.6 * Math.min(main.maxY - main.minY, second.maxY - second.minY);

  type Found = { quad: Quad; fits: (SideFit | null)[]; spine?: 'left' | 'right'; half?: 'left' | 'right'; /** Its component, when not the main one. */ label?: number };
  const found: Found[] = [];
  const mainQ = quadOfComponent(mask, main.label);
  if (!mainQ) return none;
  if (sideBySide) {
    const otherQ = quadOfComponent(mask, second.label);
    if (otherQ) {
      const mainLeft = main.minX < second.minX;
      const left = mainLeft ? mainQ : otherQ;
      const right = mainLeft ? otherQ : mainQ;
      found.push({ ...left, half: 'left', label: mainLeft ? main.label : second.label }, { ...right, half: 'right', label: mainLeft ? second.label : main.label });
      flags.add('two_pages');
    }
  }
  if (!found.length) {
    const u = spineOf(a, mainQ.quad, mask.threshold);
    const halves = u !== null ? splitQuad(mainQ.quad, u) : null;
    if (u !== null && halves) {
      if (u >= 0.35 && u <= 0.65) {
        found.push({ quad: halves[0], fits: mainQ.fits.map((f, s) => (s === 1 ? null : f)), spine: 'right', half: 'left' });
        found.push({ quad: halves[1], fits: mainQ.fits.map((f, s) => (s === 3 ? null : f)), spine: 'left', half: 'right' });
        flags.add('two_pages');
      } else if (u < 0.35) {
        found.push({ quad: halves[1], fits: mainQ.fits.map((f, s) => (s === 3 ? null : f)), spine: 'left' });
      } else {
        found.push({ quad: halves[0], fits: mainQ.fits.map((f, s) => (s === 1 ? null : f)), spine: 'right' });
      }
    } else {
      found.push(mainQ);
    }
  }

  const diag = Math.hypot(img.w, img.h);
  const window = diag * 0.015;
  let confSum = 0;
  const pages: DetectedPage[] = [];
  for (const f of found) {
    let q = toFull(f.quad);
    const centre: Pt = [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
    // Refine every side that is a real paper edge (not the spine, not the photo's border).
    const lines: (Line | null)[] = [0, 1, 2, 3].map((s) => {
      const fit = f.fits[s];
      const spineSide = (f.spine === 'left' && s === 3) || (f.spine === 'right' && s === 1);
      if (spineSide) return null;
      if (mostlyOnBorder(fit)) return null;
      const a0 = q[s];
      const b0 = q[(s + 1) % 4];
      const mid = lerpPt(a0, b0, 0.5);
      return refineSide(img, a0, b0, [centre[0] - mid[0], centre[1] - mid[1]], mask.threshold, window);
    });
    const refined: Pt[] = [];
    for (let s = 0; s < 4; s += 1) {
      const prev = lines[(s + 3) % 4];
      const cur = lines[s];
      let p: Pt | null = null;
      if (prev && cur) p = intersect(prev, cur);
      else if (prev || cur) {
        // One refined edge: slide the corner onto it along the unrefined side.
        const l = (prev || cur)!;
        const other = prev ? q[(s + 1) % 4] : q[(s + 3) % 4];
        const dx = q[s][0] - other[0];
        const dy = q[s][1] - other[1];
        const den = l.nx * dx + l.ny * dy;
        if (Math.abs(den) > 1e-9) {
          const t = (l.c - l.nx * other[0] - l.ny * other[1]) / den;
          p = [other[0] + dx * t, other[1] + dy * t];
        }
      }
      refined.push(p && dist(p, q[s]) < window * 3 ? p : q[s]);
    }
    if (isConvexQuad(refined)) q = refined as Quad;

    // Confidence: how cleanly the edges fit, the corner angles and the page's share of the photo.
    const fits = f.fits.filter((x): x is SideFit => !!x);
    const inlier = fits.length ? fits.reduce((n, x) => n + x.inliers / Math.max(1, x.assigned), 0) / fits.length : 0;
    const rms = fits.length ? fits.reduce((n, x) => n + x.line.rms, 0) / fits.length : 10;
    const angles = [0, 1, 2, 3].map((i) => interiorAngle(q[(i + 3) % 4], q[i], q[(i + 1) % 4]));
    const anglesOk = angles.every((d) => d > 50 && d < 130);
    const norm = q.map(([x, y]) => [x / img.w, y / img.h] as Pt);
    const area = quadArea(norm);
    const sidesFound = fits.length + (f.spine ? 1 : 0);
    let conf = 0.55 * inlier + 0.45 * (1 - clamp(rms / 3, 0, 1));
    if (!anglesOk) conf *= 0.5;
    if (area < 0.1) conf *= 0.3;
    if (sidesFound < 4) conf *= 0.85;
    if (!isConvexQuad(norm)) conf = 0;
    confSum += conf;
    pages.push({ quad: norm.map(([x, y]) => [clamp(x, -0.05, 1.05), clamp(y, -0.05, 1.05)]) as Quad, cutSides: [], ...(f.half ? { half: f.half } : {}) });
  }
  const confidence = clamp(confSum / Math.max(1, pages.length), 0, 1);
  if (confidence < LOW_CONFIDENCE) flags.add('corners');

  // Cut sides. Most of one side of the paper on the picture's border and table on the others: the photo missed that side.
  // Otherwise (a scan, a photo cropped to the page, a corner just out of the picture) only a side its writing runs off.
  const reaches = found.map((f) => SIDES.map((side) => reachOf(mask, f.label ?? main.label, f, side)));
  const touched = SIDES.filter((_, s) => reaches.some((r) => r[s]));
  const strokes = Object.fromEntries(SIDES.map((side) => [side, touched.length ? strokesAt(img, side) : []])) as unknown as Record<Side, number[]>;
  pages.forEach((page, i) => {
    page.cutSides = SIDES.filter((side, s) => {
      const reach = reaches[i][s];
      return !!reach && ((touched.length === 1 && mostlyOnBorder(found[i].fits[s])) || runsOff(img, strokes, side, reach));
    });
  });
  const cut = SIDES.filter((side) => pages.some((page) => page.cutSides.includes(side)));
  if (cut.length) flags.add('cut_edge');

  // Light and focus, on the page's own pixels at analysis size.
  const L = lumaPlane(a);
  const inPage = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) inPage[i] = mask.labels[i] === main.label ? 1 : 0;
  const paperL = quantileByte(L.data, 0.75, inPage);
  if (paperL < 95) flags.add('dark');
  let ink = 0;
  let pageN = 0;
  const grads: number[] = [];
  for (let y = 1; y < a.h - 1; y += 1) {
    for (let x = 1; x < a.w - 1; x += 1) {
      const i = y * a.w + x;
      if (!inPage[i]) continue;
      pageN += 1;
      if (L.data[i] < paperL * 0.5) ink += 1;
      const gx = L.data[i + 1] - L.data[i - 1];
      const gy = L.data[i + a.w] - L.data[i - a.w];
      grads.push(Math.hypot(gx, gy));
    }
  }
  grads.sort((p, q) => p - q);
  const sharp = grads.length ? grads[Math.floor(grads.length * 0.995)] : 0;
  // Marker and pencil edges are steep in a sharp photo; a soft one spreads every edge over several pixels.
  if (pageN && ink / pageN > 0.003 && sharp < paperL * 0.35) flags.add('blurry');

  const paperScore = paperScoreOf(a, mask, main);
  return { pages, confidence, flags: [...flags], cutSides: cut, paperScore };
}

const paperScoreOf = (a: Rgba, mask: Mask, main: Comp): number => {
  const total = a.w * a.h;
  const share = main.size / total;
  let chromaSum = 0;
  let n = 0;
  for (let i = 0; i < total; i += 4) {
    if (mask.labels[i] !== main.label) continue;
    chromaSum += chromaOf(a.data[i * 4], a.data[i * 4 + 1], a.data[i * 4 + 2]);
    n += 1;
  }
  const calm = n && chromaSum / n < 30 ? 1 : 0.5;
  return clamp((share / 0.5) * calm, 0, 1);
};

/** How much a (small) photo looks like a page of a book, 0..1: the composer's "these look like pages" nudge. */
export async function paperScore(img: Rgba): Promise<number> {
  const size = fitLong(img.w, img.h, 160);
  const a = size.w === img.w && size.h === img.h ? img : resizeArea(img, size.w, size.h);
  const mask = await paperMask(a);
  const main = compsOf(mask)[0];
  return main ? paperScoreOf(a, mask, main) : 0;
}

/**
 * How much a cleaned page looks like a cover (0..1): crayon area (thin blue rules removed) and large marker letters.
 * The photo with the highest score above COVER_LIKE is offered as the cover.
 */
export async function coverScore(flat: Rgba): Promise<number> {
  const size = fitLong(flat.w, flat.h, 384);
  const a = size.w === flat.w && size.h === flat.h ? flat : resizeArea(flat, size.w, size.h);
  const n = a.w * a.h;
  const colour = new Uint8Array(n);
  const dark = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const r = a.data[i * 4];
    const g = a.data[i * 4 + 1];
    const b = a.data[i * 4 + 2];
    const L = lumaOf(r, g, b);
    colour[i] = chromaOf(r, g, b) > 55 && L > 35 && L < 225 ? 1 : 0;
    dark[i] = L < 90 ? 1 : 0;
  }
  const solid = await morph(await morph(colour, a.w, a.h, 1, false), a.w, a.h, 1, true);
  let area = 0;
  for (let i = 0; i < n; i += 1) area += solid[i];
  const { labels, sizes } = components(dark, a.w, a.h);
  const boxes = new Map<number, { x0: number; x1: number; y0: number; y1: number }>();
  for (let i = 0; i < n; i += 1) {
    const l = labels[i];
    if (!l) continue;
    const x = i % a.w;
    const y = (i - x) / a.w;
    const b = boxes.get(l);
    if (!b) boxes.set(l, { x0: x, x1: x, y0: y, y1: y });
    else {
      b.x0 = Math.min(b.x0, x);
      b.x1 = Math.max(b.x1, x);
      b.y0 = Math.min(b.y0, y);
      b.y1 = Math.max(b.y1, y);
    }
  }
  let letters = 0;
  for (const [l, b] of boxes) {
    const bw = b.x1 - b.x0 + 1;
    const bh = b.y1 - b.y0 + 1;
    const fill = sizes[l] / (bw * bh);
    if (bh >= a.h * 0.05 && bw <= a.w * 0.25 && fill < 0.6) letters += 1;
  }
  return clamp(0.7 * Math.min(1, area / n / 0.12) + 0.3 * Math.min(1, letters / 5), 0, 1);
}

/** A cleaned page at or above this score is a likely cover. */
export const COVER_LIKE = 0.3;
