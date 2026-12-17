// Freehand strokes on a sketch pad (VIS-3's Draw it; VIS-4's pose and layout sketches read the same). Pure.
//
// A stroke is the points one pointer drew, in the pad's own unit square (0..1, origin top-left). The pad keeps them
// only while it is open: Done rasterizes them on the device (the upload is a picture), so no vector ever enters the
// doc or leaves the device. simplify drops the points a line doesn't need (Ramer-Douglas-Peucker) so a long scribble
// stays light to redraw; quantize snaps them to a grid so two takes of the same stroke compare equal.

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
