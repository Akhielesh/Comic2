// The arithmetic the market cards share: lines put on the same days, moves from a common start, how alike two of them
// moved, and the best and worst stretch. Pure, and always about the figures it is given: nothing here fills a gap with a
// guess, and what has too few points to say something says nothing.
import type { StockPoint } from '../../../../apiTypes';
import { parseDate } from '../kit/timeAxis';

export interface DatedLine {
  id: string;
  points: readonly StockPoint[];
}
export interface AlignedLines {
  dates: string[];
  /** One row of values per line, in the order they came, one value per date. */
  values: number[][];
}

const timeOf = (date: string): number => parseDate(date).getTime();

/**
 * Lines on the same days. They start on the first day all of them have, and a day one of them did not trade keeps its
 * last price. Matching by day and not by position is what makes a coin (every day) and a share (weekdays) comparable.
 */
export const alignByDay = (lines: readonly DatedLine[]): AlignedLines => {
  const read = lines.map((l) => l.points.filter((p) => Number.isFinite(p.close) && Number.isFinite(timeOf(p.date))));
  if (!read.length || read.some((p) => p.length < 2)) return { dates: [], values: [] };
  const from = Math.max(...read.map((p) => timeOf(p[0].date)));
  const byTime = new Map<number, string>();
  for (const pts of read) for (const p of pts) if (timeOf(p.date) >= from) byTime.set(timeOf(p.date), p.date);
  const times = [...byTime.keys()].sort((a, b) => a - b);
  if (times.length < 2) return { dates: [], values: [] };
  const values = read.map((pts) => {
    let i = 0;
    return times.map((t) => {
      while (i + 1 < pts.length && timeOf(pts[i + 1].date) <= t) i += 1;
      return pts[i].close;
    });
  });
  return { dates: times.map((t) => byTime.get(t)!), values };
};

/** Percent since the first value. */
export const percentFrom = (values: readonly number[], base = values[0]): number[] => values.map((v) => (base > 0 ? (v / base - 1) * 100 : 0));

const changes = (values: readonly number[]): number[] => values.slice(1).map((v, i) => (values[i] > 0 ? v / values[i] - 1 : 0));

/** How alike two lines moved from step to step, -1 to 1. Undefined with too few steps to say. */
export const correlation = (a: readonly number[], b: readonly number[]): number | undefined => {
  const [x, y] = [changes(a), changes(b)];
  const n = Math.min(x.length, y.length);
  if (n < 12) return undefined;
  const mean = (list: number[]) => list.reduce((s, v) => s + v, 0) / n;
  const [mx, my] = [mean(x), mean(y)];
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (let i = 0; i < n; i += 1) {
    xy += (x[i] - mx) * (y[i] - my);
    xx += (x[i] - mx) ** 2;
    yy += (y[i] - my) ** 2;
  }
  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : undefined;
};

/** What a correlation means, in words and without a number that nobody can picture. */
export const togetherWords = (r: number): string =>
  r >= 0.7 ? 'moved closely together' : r >= 0.4 ? 'often moved the same way' : r >= 0.15 ? 'moved together a little' : r > -0.15 ? 'moved on their own' : 'often moved in opposite directions';

export interface Stretch {
  from: number;
  to: number;
  percent: number;
}
/** The largest rise from a low to a later high, and the largest fall from a high to a later low. */
export const stretches = (values: readonly number[]): { best?: Stretch; worst?: Stretch } => {
  let low = 0;
  let high = 0;
  let best: Stretch | undefined;
  let worst: Stretch | undefined;
  values.forEach((v, i) => {
    if (!(v > 0)) return;
    if (v < values[low]) low = i;
    if (v > values[high]) high = i;
    const up = (v / values[low] - 1) * 100;
    const down = (v / values[high] - 1) * 100;
    if (up > (best?.percent ?? 0)) best = { from: low, to: i, percent: up };
    if (down < (worst?.percent ?? 0)) worst = { from: high, to: i, percent: down };
  });
  return { ...(best ? { best } : {}), ...(worst ? { worst } : {}) };
};

/** The size of a usual step up or down, in percent: the middle one, so a single wild day does not set it. */
export const usualMove = (values: readonly number[]): number | undefined => {
  const sizes = changes(values).map((c) => Math.abs(c) * 100).sort((a, b) => a - b);
  return sizes.length >= 12 ? sizes[Math.floor(sizes.length / 2)] : undefined;
};

/** The nearest place on a line for a day: its own point, or the first one after it. -1 outside the line. */
export const placeOf = (dates: readonly string[], day: string): number => {
  // Points inside a day are found by their time, all others by their day.
  if (dates.length && day.length > 10 && dates[0].length > 10) {
    const t = timeOf(day);
    return t < timeOf(dates[0]) || t > timeOf(dates[dates.length - 1]) ? -1 : dates.findIndex((d) => timeOf(d) >= t);
  }
  if (!dates.length || day < dates[0].slice(0, 10) || day > dates[dates.length - 1].slice(0, 10)) return -1;
  return dates.findIndex((d) => d.slice(0, 10) >= day);
};

/** Where each date stands on a true time scale, 0 to 1. Dates that cannot be read stand evenly. */
export const placesOf = (dates: readonly string[]): number[] => {
  const n = dates.length;
  const at = dates.map(timeOf);
  const [first, last] = [at[0], at[n - 1]];
  return n > 1 && at.every(Number.isFinite) && last > first ? at.map((t) => (t - first) / (last - first)) : dates.map((_, i) => (n > 1 ? i / (n - 1) : 0));
};

/** A move short enough for a button: "+3.2%", "-12%", "+1,240%". */
export const shortPercent = (n: number): string => {
  const size = Math.abs(n);
  const digits = size >= 9.95 ? 0 : 1;
  const shown = Number(size.toFixed(digits));
  return `${shown === 0 ? '' : n > 0 ? '+' : '-'}${shown.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
};

/** Money large enough for words: "$1.2 trillion", "38.4 billion". */
export const bigWords = (n: number, unit = ''): string => {
  const size = Math.abs(n);
  const [by, word] = size >= 1e12 ? [1e12, ' trillion'] : size >= 1e9 ? [1e9, ' billion'] : size >= 1e6 ? [1e6, ' million'] : [1, ''];
  const v = size / by;
  return `${n < 0 ? '-' : ''}${unit}${v.toLocaleString(undefined, { maximumFractionDigits: by === 1 ? 0 : v >= 100 ? 0 : v >= 10 ? 1 : 2 })}${word}`;
};

/** A company as people say it: "Apple", not "Apple Inc.". */
export const plainName = (name: string): string => {
  let out = name.replace(/\s*\([^)]*\)\s*$/, '');
  // Only at the end, and one after the other: "Acme Holdings, Inc."
  for (let before = ''; before !== out;) {
    before = out;
    out = out.replace(/[\s,]+(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|ag|sa|s\.a|se|nv|n\.v|holdings?|group|adr|class [a-c]|common stock)\.?$/i, '');
  }
  // "JPMorgan Chase & Co." leaves an "&", and only "The ... Company" goes without its "The".
  out = out.replace(/\s*(&|\band)$/i, '').trim();
  return (/^the .* company$/i.test(name.trim()) ? out.replace(/^the /i, '') : out) || name;
};

/** The colours of lines beside each other, the first in ink. None of them is the green or red of a move. */
export const LINE_COLORS = ['var(--ds-ink)', 'var(--ds-hue-7)', 'var(--ds-hue-3)', 'var(--ds-hue-5)', 'var(--ds-hue-2)', 'var(--ds-hue-4)'];
