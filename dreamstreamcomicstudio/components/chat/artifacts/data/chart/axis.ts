// Where the words of a chart go: the marks along the bottom, the names at the ends of the lines, and how wide each draws.
import { labelWidth, niceTicks } from '../../kit/scale';

/** 12 px words, the smallest a card writes. */
export const TEXT = 'fill-[var(--ds-muted)] text-[12px] tabular-nums';
export const STRONG = 'fill-[var(--ds-ink)] text-[12px] font-semibold tabular-nums';
/** Keeps a word readable where a line runs through it. */
export const HALO = { stroke: 'var(--ds-canvas)', strokeWidth: 3, strokeOpacity: 0.85, paintOrder: 'stroke' } as const;

export const textWidth = (text: string): number => {
  // Letters outside Latin are about as wide as they are tall.
  const wide = [...text].filter((c) => c.codePointAt(0)! > 0x2e7f).length;
  return Math.ceil(labelWidth(text) * 1.17 + wide * 5);
};

/** The words that fit, with an ellipsis when they were cut. */
export const fit = (text: string, width: number): string => {
  if (textWidth(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && textWidth(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
};

/** Text centred on x that never leaves 0 to W. */
export const inside = (x: number, text: string, W: number): { x: number; textAnchor: 'start' | 'middle' | 'end' } => {
  const half = textWidth(text) / 2;
  if (x - half < 0) return { x: 0, textAnchor: 'start' };
  if (x + half > W) return { x: W, textAnchor: 'end' };
  return { x, textAnchor: 'middle' };
};

export interface Mark {
  i: number;
  x: number;
  text: string;
}

/**
 * The words along the bottom: every one where they fit, else every second, third, fifth … so the steps stay even; places
 * that are not evenly spread keep each word that has room. Counted back from the last, which is the one people look for.
 */
export const bottomMarks = (xs: readonly number[], names: readonly string[], W: number, gap = 14): Mark[] => {
  const n = names.length;
  if (!n) return [];
  const cut = names.map((t) => fit(t, Math.max(48, Math.min(110, W / 2))));
  const all = cut.map((text, i) => ({ i, x: xs[i], text }));
  const clear = (marks: readonly Mark[]) => {
    const spans = marks.map((m) => {
      const w = textWidth(m.text);
      const left = Math.min(Math.max(0, m.x - w / 2), Math.max(0, W - w));
      return [left, left + w] as const;
    });
    return spans.every(([a], k) => k === 0 || a >= spans[k - 1][1] + gap);
  };
  const even = n < 3 || xs.every((x, i) => i === 0 || Math.abs(x - xs[i - 1] - (xs[1] - xs[0])) < 1.5);
  if (even) {
    for (const step of [1, 2, 3, 4, 5, 6, 7, 10, 12, 14, 20, 24, 30, 50, 100, 200, 500, 1000]) {
      const marks = all.filter((m) => (n - 1 - m.i) % step === 0);
      if (marks.length < 2) break;
      if (clear(marks)) return marks;
    }
    const ends = n > 1 ? [all[0], all[n - 1]] : [all[0]];
    return clear(ends) ? ends : [all[n - 1]];
  }
  const kept: Mark[] = [];
  for (let k = n - 1; k >= 0; k -= 1) if (clear([all[k], ...kept])) kept.unshift(all[k]);
  return kept;
};

/** Names beside the ends of their lines, moved apart just far enough not to touch. */
export const spreadApart = (wanted: readonly number[], size: number, low: number, high: number): number[] => {
  const order = wanted.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y || a.i - b.i);
  const out = order.map((o) => Math.min(Math.max(o.y, low), high));
  for (let k = 1; k < out.length; k += 1) out[k] = Math.max(out[k], out[k - 1] + size);
  if (out.length && out[out.length - 1] > high) {
    out[out.length - 1] = high;
    for (let k = out.length - 2; k >= 0; k -= 1) out[k] = Math.min(out[k], out[k + 1] - size);
  }
  const back: number[] = [];
  order.forEach((o, k) => {
    back[o.i] = out[k];
  });
  return back;
};

/** The range to draw and its round steps. Bars and shades stand on zero; a line fills its room and the caption says so. */
export const scaleOf = (values: readonly number[], fromZero: boolean, steps: number, { tight = false, free = false } = {}): { min: number; max: number; ticks: number[] } => {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  if (min === Infinity) return { min: 0, max: 1, ticks: [] };
  // Close enough to zero to stand on it: a scale from 3 to 162 only looks as if something were hidden.
  if (fromZero || (!free && min > 0 && min < max * 0.35)) min = Math.min(0, min);
  if (fromZero) max = Math.max(0, max);
  if (min === max) {
    const air = Math.max(Math.abs(max) * 0.05, 0.5);
    min -= air;
    max += air;
  }
  // A small drawing has no numbers beside its lines, so it spends no room on rounding them: only the ground it stands on.
  if (tight) return { min, max, ticks: [min < 0 && max > 0 ? 0 : min] };
  let guess = niceTicks(min, max, steps);
  for (let fewer = steps - 1; guess.length > steps + 1 && fewer > 1; fewer -= 1) guess = niceTicks(min, max, fewer);
  const step = guess.length > 1 ? guess[1] - guess[0] : max - min;
  // Out to the next round step, so the top line has its number too.
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, k) => Number((lo + k * step).toPrecision(12)));
  return { min: ticks[0] ?? lo, max: ticks[ticks.length - 1] ?? hi, ticks };
};
