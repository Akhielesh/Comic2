import { useLayoutEffect, useRef } from 'react';
import { easeOutCubic } from './scale';
import { prefersReducedMotion } from './measure';

// Changing the data of a chart moves the line from the shape on screen to the new one.
//
// It works on what is DRAWN, not on values: a shape is points in a unit box (x and y from 0 to 1), so the values and the
// scale they are drawn on always move together. Moving the values on the new scale is what used to squash a day's line
// flat before it grew into five years. Frames are drawn by the caller straight onto the paths; React renders once, with
// the final shape, and is not involved again.

export interface ChartLine {
  /** Left to right, 0 to 1. */
  xs: readonly number[];
  /** Bottom to top, 0 to 1. NaN where there is no value. */
  ys: readonly number[];
  /** False while the series is hidden: it still moves, but does not count for how tall the drawing is. */
  shown?: boolean;
}
export interface ChartShape {
  lines: readonly ChartLine[];
  /** Heights that move with the lines (a baseline). */
  marks?: readonly number[];
}

export const MORPH_MS = 360;
/** Above this a shape is thinned before it is mixed: tapping through ranges quickly must not make the path grow. */
const MAX_MIX = 900;

const heightAt = (line: ChartLine, x: number, from: number): [number, number] => {
  const { xs, ys } = line;
  const last = xs.length - 1;
  let i = from;
  while (i < last && xs[i + 1] < x) i += 1;
  if (i >= last) return [ys[last], last];
  const span = xs[i + 1] - xs[i];
  const f = span > 0 ? Math.min(1, Math.max(0, (x - xs[i]) / span)) : 1;
  return [f === 0 ? ys[i] : f === 1 ? ys[i + 1] : ys[i] + (ys[i + 1] - ys[i]) * f, i];
};

/** A line's heights read at other x positions (both sorted). */
const readAt = (line: ChartLine, xs: readonly number[]): number[] => {
  let from = 0;
  return xs.map((x) => {
    const [y, i] = heightAt(line, x, from);
    from = i;
    return y;
  });
};

const thin = (line: ChartLine, max: number): ChartLine => {
  if (line.xs.length <= max) return line;
  const xs = Array.from({ length: max }, (_, i) => i / (max - 1));
  return { ...line, xs, ys: readAt(line, xs) };
};

/** Every corner of both lines, so the first frame is exactly the old line and the last is exactly the new one. */
const corners = (a: readonly number[], b: readonly number[]): number[] => {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const next = j >= b.length || (i < a.length && a[i] <= b[j]) ? a[i++] : b[j++];
    if (!out.length || next - out[out.length - 1] > 1e-6) out.push(next);
  }
  return out;
};

const extent = (lines: readonly ChartLine[]): [number, number] | null => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of lines) {
    if (l.shown === false) continue;
    for (const y of l.ys) {
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
  }
  return hi >= lo ? [lo, hi] : null;
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** How far the right edge runs behind the left one. */
const SWEEP = 0.6;
/** The most a step is stretched: past this it would magnify noise. */
const MAX_GAIN = 3;

/**
 * The mover between two shapes. A plain average of a rising and a falling line is a flat one, so the change sweeps
 * from left to right (the new line is there at one end while the old one still is at the other), and each step is
 * stretched back to the height it should have on the way.
 */
export const shapeBetween = (from: ChartShape, to: ChartShape): ((t: number) => ChartShape) => {
  const pairs = to.lines.map((target, k) => {
    const source = from.lines[k];
    if (!source || source.xs.length < 2 || target.xs.length < 2) return { xs: target.xs, a: target.ys, b: target.ys, shown: target.shown };
    const start = thin(source, MAX_MIX);
    const xs = corners(start.xs, target.xs);
    return { xs, a: readAt(start, xs), b: readAt(target, xs), shown: target.shown };
  });
  const startExtent = extent(from.lines);
  const endExtent = extent(to.lines);
  return (t) => {
    const lines: ChartLine[] = pairs.map((p) => ({
      xs: p.xs,
      ys: p.b.map((b, i) => (Number.isFinite(p.a[i]) ? mix(p.a[i], b, Math.min(1, Math.max(0, t * (1 + SWEEP) - SWEEP * p.xs[i]))) : b)),
      shown: p.shown
    }));
    const marks = to.marks?.map((m, i) => (typeof from.marks?.[i] === 'number' ? mix(from.marks[i], m, t) : m));
    const got = extent(lines);
    if (startExtent && endExtent && got && got[1] > got[0]) {
      const lo = mix(startExtent[0], endExtent[0], t);
      const hi = mix(startExtent[1], endExtent[1], t);
      const gain = Math.min(MAX_GAIN, (hi - lo) / (got[1] - got[0]));
      if (gain > 1.01) {
        const mid = (got[0] + got[1]) / 2;
        const wanted = (lo + hi) / 2;
        for (const l of lines) l.ys = l.ys.map((y) => wanted + (y - mid) * gain);
      }
    }
    return { lines, marks };
  };
};

/**
 * Draws `target`, moving there from whatever is on screen. `key` says what the data is: the same key means nothing
 * changed (a resize, a hover) and nothing moves. A new target half way starts from the half way shape. Under reduced
 * motion, in a hidden tab and on the first drawing the new shape is simply there.
 */
export function useChartMorph(target: ChartShape, draw: (shape: ChartShape) => void, key: string, durationMs = MORPH_MS): void {
  const shown = useRef<ChartShape | null>(null);
  const drawRef = useRef(draw);
  const targetRef = useRef(target);
  const frame = useRef(0);
  drawRef.current = draw;
  targetRef.current = target;

  useLayoutEffect(() => {
    const to = targetRef.current;
    const from = shown.current;
    const still =
      !from ||
      !to.lines.some((l) => l.xs.length > 1) ||
      prefersReducedMotion() ||
      (typeof document !== 'undefined' && document.hidden) ||
      typeof requestAnimationFrame !== 'function';
    if (still) {
      shown.current = to;
      return;
    }
    const at = shapeBetween(from, to);
    let started = 0;
    // React has just written the finished paths: put the old shape back before the browser paints.
    drawRef.current(at(0));
    const step = (time: number) => {
      started ||= time;
      const t = Math.min(1, (time - started) / durationMs);
      shown.current = t < 1 ? at(easeOutCubic(t)) : targetRef.current;
      drawRef.current(shown.current);
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [key, durationMs]);
}
