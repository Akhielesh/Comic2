// Freehand strokes on a sketch pad (VIS-3's Draw it; VIS-4's pose and layout sketches read the same). Pure.
//
// A stroke is the points one pointer drew, in the pad's own unit square (0..1, origin top-left). The pad keeps them
// only while it is open: Done rasterizes them on the device (the upload is a picture), so no vector ever enters the
// doc or leaves the device. simplify drops the points a line doesn't need (Ramer-Douglas-Peucker) so a long scribble
// stays light to redraw; quantize snaps them to a grid so two takes of the same stroke compare equal.

import { readingOrderOf } from '../../editor/readingOrder.js';

export interface StrokePoint {
  x: number;
  y: number;
  /** Pen pressure 0..1 (absent: a finger or mouse, drawn at full width). */
  p?: number;
}

export interface Stroke {
  points: StrokePoint[];
  /** The pointer that drew it. */
  pen?: boolean;
}

/** The most points one stroke keeps, and the most strokes a pad holds (Undo works back through them). */
export const STROKE_LIMITS = { points: 600, strokes: 120 } as const;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));

/** Distance from p to the segment a–b. */
const segDistance = (p: StrokePoint, a: StrokePoint, b: StrokePoint): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/** Ramer-Douglas-Peucker: the fewest points that keep the line within `tolerance` (unit square). Iterative. */
export function simplify(points: readonly StrokePoint[], tolerance = 0.002): StrokePoint[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    let worst = -1;
    let at = -1;
    for (let i = from + 1; i < to; i += 1) {
      const d = segDistance(points[i], points[from], points[to]);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at > 0 && worst > tolerance) {
      keep[at] = 1;
      stack.push([from, at], [at, to]);
    }
  }
  return points.filter((_, i) => keep[i] === 1).map((p) => ({ ...p }));
}

/** Snap a point to a `grid`-step lattice (0..1 clamped; pressure to two decimals). */
export const quantizePoint = (p: StrokePoint, grid = 1 / 1024): StrokePoint => {
  const q = (n: number) => Math.round(clamp01(n) / grid) * grid;
  const out: StrokePoint = { x: Math.round(q(p.x) * 1e6) / 1e6, y: Math.round(q(p.y) * 1e6) / 1e6 };
  if (typeof p.p === 'number' && Number.isFinite(p.p)) out.p = Math.round(clamp01(p.p) * 100) / 100;
  return out;
};

/** A stroke made ready to keep: quantized, repeats dropped, simplified, at most STROKE_LIMITS.points. */
export function tidyStroke(stroke: Stroke, tolerance = 0.002): Stroke {
  const q: StrokePoint[] = [];
  for (const p of stroke.points) {
    const next = quantizePoint(p);
    const last = q[q.length - 1];
    if (!last || last.x !== next.x || last.y !== next.y) q.push(next);
  }
  let pts = simplify(q, tolerance);
  if (pts.length > STROKE_LIMITS.points) {
    const step = pts.length / STROKE_LIMITS.points;
    pts = Array.from({ length: STROKE_LIMITS.points }, (_, i) => pts[Math.min(pts.length - 1, Math.round(i * step))]);
  }
  return { points: pts, ...(stroke.pen ? { pen: true } : {}) };
}

/** The box the strokes cover (unit square), or null for none. */
export const strokesBox = (strokes: readonly Stroke[]): { x: number; y: number; w: number; h: number } | null => {
  const pts = strokes.flatMap((s) => s.points);
  if (!pts.length) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

/** Whether the strokes draw anything worth sending (a tap or a speck is not a doodle). */
export const hasDrawing = (strokes: readonly Stroke[]): boolean => {
  const box = strokesBox(strokes);
  return !!box && (box.w >= 0.02 || box.h >= 0.02);
};

/** The line width for a point (unit square), from the pad's base width and the pen's pressure. */
export const strokeWidth = (base: number, p?: number): number => (typeof p === 'number' ? base * (0.45 + 0.9 * clamp01(p)) : base);

// ── Draw my own layout (VIS-4; docs/features/page-compositions.md § Draw it) ─

/** What a stroke on the layout sketch means: a frame drawn round, a line across, a scribble out, or nothing. */
export type StrokeKind = 'box' | 'line' | 'scribble' | 'noise';

export interface PageBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const pathLength = (pts: readonly StrokePoint[], aspect: number): number => {
  let n = 0;
  for (let i = 1; i < pts.length; i += 1) n += Math.hypot((pts[i].x - pts[i - 1].x) * aspect, pts[i].y - pts[i - 1].y);
  return n;
};

/** How often a stroke turns back on itself along x or y (a scribble goes back and forth). */
const reversals = (pts: readonly StrokePoint[], aspect: number): number => {
  let count = 0;
  for (const axis of ['x', 'y'] as const) {
    let last = 0;
    let run = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const d = (pts[i][axis] - pts[i - 1][axis]) * (axis === 'x' ? aspect : 1);
      run += d;
      if (Math.abs(run) < 0.015) continue;
      const sign = Math.sign(run);
      if (last && sign !== last) count += 1;
      last = sign;
      run = 0;
    }
  }
  return count;
};

/**
 * What one stroke is (`aspect` the pad's width over its height, so a square drawn on a tall page reads square):
 *   noise     a tap or a speck (shorter than 4% of the page)
 *   line      nearly straight and at least 8% long (splits the frame it crosses)
 *   box       a loop that comes back near its start, about as long as its box's edge (rough rectangles, ovals, a
 *             corner left open)
 *   scribble  much longer than its box's edge, back and forth (deletes the frame under it)
 */
export function classifyStroke(stroke: Stroke, aspect = 1): StrokeKind {
  const pts = stroke.points;
  if (pts.length < 2) return 'noise';
  const box = strokesBox([stroke])!;
  const w = box.w * aspect;
  const h = box.h;
  const diag = Math.hypot(w, h);
  if (diag < 0.04) return 'noise';
  const len = pathLength(pts, aspect);
  const chord = Math.hypot((pts[pts.length - 1].x - pts[0].x) * aspect, pts[pts.length - 1].y - pts[0].y);
  const perimeter = 2 * (w + h);
  const turns = reversals(pts, aspect);
  if (len <= chord * 1.25 && chord >= 0.08) return 'line';
  const ratio = len / Math.max(1e-6, perimeter);
  if (ratio > 1.6 || (turns >= 5 && ratio > 1.1)) return 'scribble';
  const closed = chord <= Math.max(0.05, 0.35 * Math.max(w, h));
  if (closed && Math.min(w, h) >= 0.04 && ratio >= 0.6) return 'box';
  if (turns >= 4) return 'scribble';
  return 'noise';
}

export interface SketchPage {
  /** The page's width over its height. */
  aspect: number;
  rtl?: boolean;
  /** The page's margin and gutter (page fractions; frameStyleOf). */
  margin: number;
  gutter: number;
  /** The smallest frame side (EDITOR_LIMITS.frameMin). */
  frameMin: number;
  /** The most frames a page holds (DOC_LIMITS.panelsPerPage). */
  maxFrames: number;
}

/**
 * One frame the sketch drew. `from` is the index in `base` of the page frame it keeps (the panel stays with it): a frame
 * left as it was, redrawn over by a box, or the first half of a split (in reading order). Absent: a new frame (a box in
 * free space, an inset, the second half of a split), so a new, empty panel.
 */
export interface SketchFrame extends PageBox {
  from?: number;
}

export interface SketchFrames {
  /** The frames, in reading order (right to left on a right-to-left page), page fractions. */
  frames: SketchFrame[];
  /** Strokes that made, split or removed a frame, in order (the rest were read as noise). */
  used: StrokeKind[];
  /** What could not be done, in plain words (a frame too small, the panel cap). */
  notes: string[];
}

/** Edges within this of each other (page fractions) are drawn as one edge. */
export const SKETCH_SNAP = 0.045;

const r4 = (n: number): number => Math.round(n * 10000) / 10000;
const area = (b: PageBox): number => Math.max(0, b.w) * Math.max(0, b.h);
const overlapOf = (a: PageBox, b: PageBox): PageBox | null => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 1e-6 && h > 1e-6 ? { x, y, w, h } : null;
};
const inside = (outer: PageBox, inner: PageBox): boolean =>
  inner.x >= outer.x - 1e-6 && inner.y >= outer.y - 1e-6 && inner.x + inner.w <= outer.x + outer.w + 1e-6 && inner.y + inner.h <= outer.y + outer.h + 1e-6;

/** Pull a box into the live area (inside the margins); edges near a margin snap to it. */
const intoLiveArea = (b: PageBox, page: SketchPage): PageBox => {
  const lo = page.margin;
  const hi = 1 - page.margin;
  let x0 = Math.max(lo, b.x);
  let y0 = Math.max(lo, b.y);
  let x1 = Math.min(hi, b.x + b.w);
  let y1 = Math.min(hi, b.y + b.h);
  if (x0 - lo < SKETCH_SNAP) x0 = lo;
  if (y0 - lo < SKETCH_SNAP) y0 = lo;
  if (hi - x1 < SKETCH_SNAP) x1 = hi;
  if (hi - y1 < SKETCH_SNAP) y1 = hi;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

/** Snap a new box's edges to the edges of the frames already there (meeting a neighbour across one gutter). */
const snapToFrames = (b: PageBox, frames: readonly PageBox[], page: SketchPage): PageBox => {
  let x0 = b.x;
  let y0 = b.y;
  let x1 = b.x + b.w;
  let y1 = b.y + b.h;
  const g = page.gutter;
  const near = (v: number, targets: number[]) => {
    let best = v;
    let d = SKETCH_SNAP;
    for (const t of targets) if (Math.abs(t - v) < d) (d = Math.abs(t - v)), (best = t);
    return best;
  };
  const xs = frames.flatMap((f) => [f.x, f.x + f.w]);
  const ys = frames.flatMap((f) => [f.y, f.y + f.h]);
  x0 = near(x0, [...xs, ...frames.map((f) => f.x + f.w + g)]);
  x1 = near(x1, [...xs, ...frames.map((f) => f.x - g)]);
  y0 = near(y0, [...ys, ...frames.map((f) => f.y + f.h + g)]);
  y1 = near(y1, [...ys, ...frames.map((f) => f.y - g)]);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

/** A new frame clear of `other`: trimmed back along the axis where they overlap least (null when too small). */
const trimClear = (b: PageBox, other: PageBox, page: SketchPage): PageBox | null => {
  const o = overlapOf(b, other);
  if (!o) return b;
  const g = page.gutter;
  let next: PageBox;
  if (o.w <= o.h) {
    next = b.x + b.w / 2 < other.x + other.w / 2 ? { ...b, w: other.x - g - b.x } : { ...b, x: other.x + other.w + g, w: b.x + b.w - (other.x + other.w + g) };
  } else {
    next = b.y + b.h / 2 < other.y + other.h / 2 ? { ...b, h: other.y - g - b.y } : { ...b, y: other.y + other.h + g, h: b.y + b.h - (other.y + other.h + g) };
  }
  return next.w >= page.frameMin && next.h >= page.frameMin ? next : null;
};

/** A frame split in two at `at` (across: a horizontal cut at y; down: a vertical cut at x), one gutter between. */
const splitAt = (f: PageBox, cut: 'across' | 'down', at: number, page: SketchPage): [PageBox, PageBox] | null => {
  const g = page.gutter;
  if (cut === 'across') {
    const mid = Math.min(f.y + f.h - page.frameMin - g / 2, Math.max(f.y + page.frameMin + g / 2, at));
    const a = { ...f, h: mid - g / 2 - f.y };
    const b = { ...f, y: mid + g / 2, h: f.y + f.h - (mid + g / 2) };
    return a.h >= page.frameMin && b.h >= page.frameMin ? [a, b] : null;
  }
  const mid = Math.min(f.x + f.w - page.frameMin - g / 2, Math.max(f.x + page.frameMin + g / 2, at));
  const a = { ...f, w: mid - g / 2 - f.x };
  const b = { ...f, x: mid + g / 2, w: f.x + f.w - (mid + g / 2) };
  return a.w >= page.frameMin && b.w >= page.frameMin ? [a, b] : null;
};

/** Edges drawn nearly level become one edge (their mean; a margin wins), so a rough row reads as a row. */
const alignEdges = (frames: PageBox[], page: SketchPage): PageBox[] => {
  const lo = page.margin;
  const hi = 1 - page.margin;
  const out = frames.map((f) => ({ x0: f.x, y0: f.y, x1: f.x + f.w, y1: f.y + f.h }));
  for (const key of ['x0', 'x1', 'y0', 'y1'] as const) {
    const order = out.map((_, i) => i).sort((a, b) => out[a][key] - out[b][key]);
    let group: number[] = [];
    const flush = () => {
      if (group.length > 1) {
        const values = group.map((i) => out[i][key]);
        const pinned = values.find((v) => v === lo || v === hi);
        const mean = pinned ?? values.reduce((s, v) => s + v, 0) / values.length;
        for (const i of group) out[i][key] = mean;
      }
      group = [];
    };
    for (const i of order) {
      if (group.length && out[i][key] - out[group[0]][key] > SKETCH_SNAP) flush();
      group.push(i);
    }
    flush();
  }
  // Neighbours meet across exactly one gutter.
  const g = page.gutter;
  for (let a = 0; a < out.length; a += 1) {
    for (let b = 0; b < out.length; b += 1) {
      if (a === b) continue;
      const A = out[a];
      const B = out[b];
      const rows = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0) > 0.01;
      const cols = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) > 0.01;
      if (rows && Math.abs(B.x0 - A.x1) < SKETCH_SNAP + g && B.x0 > A.x0 + page.frameMin) {
        const mid = (A.x1 + B.x0) / 2;
        A.x1 = mid - g / 2;
        B.x0 = mid + g / 2;
      }
      if (cols && Math.abs(B.y0 - A.y1) < SKETCH_SNAP + g && B.y0 > A.y0 + page.frameMin) {
        const mid = (A.y1 + B.y0) / 2;
        A.y1 = mid - g / 2;
        B.y0 = mid + g / 2;
      }
    }
  }
  return out.map((e) => ({ x: e.x0, y: e.y0, w: e.x1 - e.x0, h: e.y1 - e.y0 }));
};

/**
 * The frames a layout sketch draws, stroke by stroke over the page's frames as they are (`base`, page fractions):
 *   a box       a new frame: pulled inside the margins, its edges snapped to the margins and to its neighbours (one
 *               gutter between), the frames it mostly covers replaced, trimmed clear of the others, or drawn fully
 *               inside one (an inset);
 *   a line      splits every frame it crosses most of the way (a level line cuts across, an upright one down);
 *   a scribble  removes the frame under it;
 *   noise       nothing.
 * Then nearly-level edges become one edge and neighbours meet across one gutter. Never more than `maxFrames`, never a
 * side under `frameMin`; the frames come back in reading order (rtl: right to left). Each says which base frame it
 * keeps (SketchFrame.from), so the page's panels stay in their own frames: a box drawn over a frame keeps it (over
 * several, the first), a split keeps it on its first half, a scribbled-out frame is gone. Pure; same strokes, same frames.
 */
export function framesFromSketch(strokes: readonly Stroke[], page: SketchPage, base: readonly PageBox[] = []): SketchFrames {
  let frames: SketchFrame[] = base.map((b, i) => ({ ...b, from: i }));
  const used: StrokeKind[] = [];
  const notes = new Set<string>();
  for (const stroke of strokes) {
    const kind = classifyStroke(stroke, page.aspect);
    if (kind === 'noise') continue;
    const sb = strokesBox([stroke])!;
    if (kind === 'box') {
      let b: SketchFrame = intoLiveArea({ x: sb.x, y: sb.y, w: sb.w, h: sb.h }, page);
      b = snapToFrames(b, frames, page);
      if (b.w < page.frameMin || b.h < page.frameMin) {
        notes.add('A panel that small can’t be drawn. Draw it bigger.');
        continue;
      }
      // An inset: drawn fully inside one frame (at least a gutter in from its edges). It is a new panel.
      const host = frames.find((f) => inside(f, b) && area(b) < area(f) * 0.7);
      if (!host) {
        // The frames this box mostly covers are replaced (it keeps the first one's panel); the rest give way.
        const covered = (f: PageBox) => {
          const o = overlapOf(f, b);
          return !!o && area(o) >= area(f) * 0.6;
        };
        const kept = frames.filter((f) => covered(f) && f.from !== undefined).map((f) => f.from!);
        frames = frames.filter((f) => !covered(f));
        let clear: SketchFrame | null = kept.length ? { ...b, from: Math.min(...kept) } : b;
        for (const f of frames) {
          if (!clear) break;
          if (inside(clear, f)) continue;
          clear = trimClear(clear, f, page);
        }
        if (!clear) {
          notes.add('There’s no room for that panel there. Scribble a panel out first, or draw in free space.');
          continue;
        }
        b = clear;
      }
      if (frames.length >= page.maxFrames) {
        notes.add(`A page holds ${page.maxFrames} panels.`);
        continue;
      }
      frames.push(b);
      used.push('box');
      continue;
    }
    if (kind === 'line') {
      const a = stroke.points[0];
      const z = stroke.points[stroke.points.length - 1];
      const across = Math.abs(z.x - a.x) * page.aspect >= Math.abs(z.y - a.y);
      const span = across ? { lo: Math.min(a.x, z.x), hi: Math.max(a.x, z.x) } : { lo: Math.min(a.y, z.y), hi: Math.max(a.y, z.y) };
      const at = across ? (a.y + z.y) / 2 : (a.x + z.x) / 2;
      const next: SketchFrame[] = [];
      let split = false;
      for (const f of frames) {
        const fLo = across ? f.x : f.y;
        const fHi = across ? f.x + f.w : f.y + f.h;
        const crossed = Math.max(0, Math.min(span.hi, fHi) - Math.max(span.lo, fLo)) / Math.max(1e-6, fHi - fLo);
        const within = across ? at > f.y && at < f.y + f.h : at > f.x && at < f.x + f.w;
        if (crossed >= 0.6 && within) {
          if (frames.length + (split ? 1 : 0) >= page.maxFrames) {
            notes.add(`A page holds ${page.maxFrames} panels.`);
            next.push(f);
            continue;
          }
          const halves = splitAt(f, across ? 'across' : 'down', at, page);
          if (halves) {
            // The half read first keeps the panel (the top one; across a right-to-left page's frame, the right one); the
            // other half is a new panel.
            const [a, b] = halves.map(({ x, y, w, h }) => ({ x, y, w, h }));
            const firstIsB = !across && !!page.rtl;
            const keep = f.from === undefined ? {} : { from: f.from };
            next.push(firstIsB ? a : { ...a, ...keep }, firstIsB ? { ...b, ...keep } : b);
            split = true;
            continue;
          }
          notes.add('That panel is too small to split.');
        }
        next.push(f);
      }
      if (split) {
        frames = next.slice(0, page.maxFrames);
        used.push('line');
      }
      continue;
    }
    // A scribble removes the frame under its middle (or the one it covers most).
    const c = { x: sb.x + sb.w / 2, y: sb.y + sb.h / 2 };
    const under = frames.findIndex((f) => c.x >= f.x && c.x <= f.x + f.w && c.y >= f.y && c.y <= f.y + f.h);
    if (under >= 0) {
      // An inset under the scribble goes before its host.
      const insets = frames.map((f, i) => (i !== under && inside(frames[under], f) && c.x >= f.x && c.x <= f.x + f.w && c.y >= f.y && c.y <= f.y + f.h ? i : -1)).filter((i) => i >= 0);
      const drop = insets.length ? insets[0] : under;
      frames = frames.filter((_, i) => i !== drop);
      used.push('scribble');
    }
  }
  const aligned = alignEdges(frames, page)
    .map((f, i): SketchFrame => (frames[i].from === undefined ? f : { ...f, from: frames[i].from }))
    .filter((f) => f.w >= page.frameMin - 1e-6 && f.h >= page.frameMin - 1e-6);
  const rounded = aligned.map((f): SketchFrame => ({ x: r4(f.x), y: r4(f.y), w: r4(f.w), h: r4(f.h), ...(f.from === undefined ? {} : { from: f.from }) }));
  return { frames: readingOrderOf(rounded, !!page.rtl).map((i) => rounded[i]), used, notes: [...notes] };
}
