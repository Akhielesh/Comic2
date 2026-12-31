import type { StockCandle, StockPoint, StockQuoteArtifact, StockRange } from '../../../apiTypes';
import { dayText, daysFromToday } from './marketWords';

// What a quote can show for each range: its points, the change over it, and its candles. Pure, so the card only draws.

export const RANGE_ORDER: StockRange[] = ['1D', '5D', '1M', '6M', '1Y', '5Y', 'MAX'];
// How many trailing sessions each range covers when there is only one flat `series` (trading days).
const SESSIONS: Record<StockRange, number> = { '1D': 2, '5D': 5, '1M': 22, '6M': 126, '1Y': 252, '5Y': 1260, MAX: Infinity };

export const RANGE_NAME: Record<StockRange, string> = {
  '1D': 'today',
  '5D': 'past 5 days',
  '1M': 'past month',
  '6M': 'past 6 months',
  '1Y': 'past year',
  '5Y': 'past 5 years',
  MAX: 'all time'
};

/** Quotes read from a coin source carry its name as their venue: coins trade all day, so there is no close. */
const COIN_VENUES = new Set(['CoinGecko', 'Alpaca', 'Yahoo Finance']);
export const isCoin = (data: Pick<StockQuoteArtifact, 'exchange'>): boolean => COIN_VENUES.has(data.exchange ?? '');

/** What a range is called for this quote. A day is only "today" when the price is from today. */
export const spanName = (data: Pick<StockQuoteArtifact, 'exchange' | 'stamp' | 'asOf'>, range: StockRange | undefined, now = Date.now()): string => {
  if (range && range !== '1D') return RANGE_NAME[range];
  if (isCoin(data)) return 'past day';
  const at = data.stamp?.at ?? data.asOf;
  if (!at || Number.isNaN(daysFromToday(at, now))) return 'on the day';
  return daysFromToday(at, now) === 0 ? 'today' : `on ${dayText(at, now)}`;
};

export interface QuoteRanges {
  available: StockRange[];
  points: Partial<Record<StockRange, StockPoint[]>>;
}

/** The ranges with something to draw: the ones sent, else slices of the flat series. */
export const quoteRanges = (data: Pick<StockQuoteArtifact, 'ranges' | 'series'>): QuoteRanges => {
  const points: QuoteRanges['points'] = {};
  if (data.ranges && Object.keys(data.ranges).length > 0) {
    for (const r of RANGE_ORDER) if ((data.ranges[r]?.length ?? 0) >= 2) points[r] = data.ranges[r];
  } else {
    const series = data.series ?? [];
    const lengths = new Set<number>();
    for (const r of RANGE_ORDER) {
      const n = Math.min(series.length, SESSIONS[r]);
      if (n < 2 || lengths.has(n)) continue;
      lengths.add(n);
      points[r] = series.slice(-n);
    }
  }
  return { available: RANGE_ORDER.filter((r) => points[r]), points };
};

export interface RangeChange {
  /** What the change is measured from: yesterday's close for a day, the first value for anything longer. */
  from?: number;
  /** Absent when no source gave the close before: "not known" is not zero. */
  change?: number;
  changePercent?: number;
}

/** How the price moved over a range. A day is the quote's own change, never a sum of ours. */
export const rangeChange = (data: StockQuoteArtifact, range: StockRange | undefined, points: StockPoint[] | undefined): RangeChange => {
  const first = points?.[0]?.close;
  if (range === '1D' || !range || first === undefined || !(first > 0)) {
    const { price, previousClose, change, changePercent } = data;
    const from = previousClose ?? (change !== undefined ? price - change : undefined);
    return { ...(from !== undefined ? { from } : {}), ...(change !== undefined ? { change } : {}), ...(changePercent !== undefined ? { changePercent } : {}) };
  }
  const change = data.price - first;
  return { from: first, change, changePercent: (change / first) * 100 };
};

/** Candles for a range: days for a month, weeks up to a year, months beyond. Undefined when the quote has none that far. */
export const candlesFor = (data: Pick<StockQuoteArtifact, 'candles' | 'candleSets'>, range: StockRange | undefined): StockCandle[] | undefined => {
  const { candles, candleSets } = data;
  const set =
    range === '1M'
      ? candles?.slice(-22)
      : range === '6M'
        ? candleSets?.week?.slice(-26)
        : range === '1Y'
          ? candleSets?.week
          : range === '5Y'
            ? candleSets?.month
            : range === undefined
              ? candles
              : undefined;
  return set && set.length > 1 ? set : undefined;
};
