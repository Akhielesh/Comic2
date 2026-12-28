import { lttb } from './downsample.js';

/**
 * The size of a price history. A quote used to carry 1,250 daily closes for five years, most of which no screen can
 * show, and every chat that asked about a stock kept them all.
 */

interface Point {
  date: string;
  close: number;
}
interface Session {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Two decimals for a share, four for a currency pair, six for something worth a fraction of a cent. */
export const roundPrice = (n: number): number => {
  const abs = Math.abs(n);
  const places = abs >= 100 ? 2 : abs >= 1 ? 4 : 6;
  return Number(n.toFixed(places));
};

/** Minutes are as fine as these bars get. `2026-12-28T14:30Z` reads the same as the long form everywhere. */
const shortStamp = (date: string): string => date.replace(/^(\d{4}-\d\d-\d\dT\d\d:\d\d):00(?:\.0+)?Z$/, '$1Z');

const tidy = (p: Point): Point => ({ date: shortStamp(p.date), close: roundPrice(p.close) });

/** At most `max` points, always with the first, the last, the lowest and the highest one. */
export const thinRange = (points: readonly Point[], max: number): Point[] => lttb(points.map((p) => p.close), max).map((i) => tidy(points[i]));

/** At most `max` points, evenly spaced: for lines that are compared, which must all keep the same days. */
export const evenRange = (points: readonly Point[], max: number): Point[] => {
  const n = points.length;
  if (n <= max) return points.map(tidy);
  return Array.from({ length: max }, (_, k) => tidy(points[Math.round((k * (n - 1)) / (max - 1))]));
};

const weekOf = (date: string): number => {
  // Days since a Monday, so a week never breaks at New Year.
  const days = Math.floor(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / 86_400_000);
  return Math.floor((days + 3) / 7);
};

/** Daily sessions as weeks or months: the first open, the last close, the highest and the lowest in between. */
export const aggregateCandles = (daily: readonly Session[], size: 'week' | 'month'): Session[] => {
  const out: Session[] = [];
  let bucket: string | number | null = null;
  for (const c of daily) {
    const key = size === 'week' ? weekOf(c.date) : c.date.slice(0, 7);
    const last = out[out.length - 1];
    if (last && key === bucket) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
    } else {
      bucket = key;
      out.push({ date: c.date, open: c.open, high: c.high, low: c.low, close: c.close });
    }
  }
  return out;
};

export const roundCandle = (c: Session): Session => ({ date: shortStamp(c.date), open: roundPrice(c.open), high: roundPrice(c.high), low: roundPrice(c.low), close: roundPrice(c.close) });

/** What the candle chart needs past the recent days: a year of weeks, and as many months as there are (five years at most). */
export const candleSetsOf = (daily: readonly Session[]): { week?: Session[]; month?: Session[] } | undefined => {
  if (daily.length < 40) return undefined;
  const week = aggregateCandles(daily, 'week').slice(-52).map(roundCandle);
  const month = aggregateCandles(daily, 'month').slice(-60).map(roundCandle);
  return { week, ...(month.length >= 12 ? { month } : {}) };
};
