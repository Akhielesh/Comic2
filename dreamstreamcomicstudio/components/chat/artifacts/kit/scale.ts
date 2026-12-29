export { lttb } from '../../../../shared/downsample';

// The arithmetic every chart shares: what range to draw, where the ticks go, how to put one series on another's grid.

/** Round "nice" tick values (1/2/5×10ᵏ steps) inside [min, max]. */
export const niceTicks = (min: number, max: number, target = 4): number[] => {
  const span = max - min;
  if (!(span > 0) || !Number.isFinite(span)) return [];
  const step0 = span / Math.max(1, target);
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const norm = step0 / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let k = Math.ceil(min / step - 1e-9); k * step <= max + step * 1e-6; k += 1) out.push(Number((k * step).toPrecision(12)));
  return out;
};

export interface DomainOptions {
  /** A reference value that must be on the chart (a previous close). */
  baseline?: number;
  /** Bars and stacked areas stand on zero. A line does not: it would flatten a weight or a rate onto the top edge. */
  includeZero?: boolean;
  /** Air above and below the data, as a share of its span. */
  padRatio?: number;
}

/** The [min, max] to draw. A flat series gets air around it, so it sits in the middle and not on an edge. */
export const domainOf = (values: readonly number[], { baseline, includeZero = false, padRatio = 0.08 }: DomainOptions = {}): [number, number] => {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (typeof baseline === 'number' && Number.isFinite(baseline)) {
    min = Math.min(min, baseline);
    max = Math.max(max, baseline);
  }
  if (includeZero) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (max === min) {
    const air = Math.max(Math.abs(max) * 0.01, 0.5);
    if (includeZero) return max === 0 ? [0, 1] : max > 0 ? [0, max + air] : [min - air, 0];
    return [min - air, max + air];
  }
  const pad = (max - min) * padRatio;
  // A chart that stands on zero stands ON it: no air under the baseline unless the data goes there.
  return [includeZero && min === 0 ? 0 : min - pad, includeZero && max === 0 ? 0 : max + pad];
};

/** Index-resample a series to a new length (linear), first to first and last to last. */
export const resampleSeries = (from: readonly number[], n: number): number[] => {
  if (n <= 0) return [];
  if (from.length === 0) return new Array(n).fill(0);
  if (from.length === n) return from.slice();
  if (from.length === 1 || n === 1) return new Array(n).fill(from[0]);
  return Array.from({ length: n }, (_, i) => {
    const pos = (i / (n - 1)) * (from.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(from.length - 1, lo + 1);
    return from[lo] + (from[hi] - from[lo]) * (pos - lo);
  });
};

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

/** A path number: one decimal, without the cost of toFixed. */
export const px = (n: number): number => Math.round(n * 10) / 10;

/** How wide a tick label draws at 10 px, near enough to reserve a gutter for it before it exists. */
export const labelWidth = (text: string): number => {
  let w = 0;
  for (const c of text) w += /[.,:'|il ]/.test(c) ? 2.9 : /[%MW+]/.test(c) ? 8.6 : 6;
  return Math.ceil(w);
};
