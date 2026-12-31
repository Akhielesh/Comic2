// Ranges for a history of one price a day, cut by the calendar: a coin trades every day and a share does not, so
// "the past month" is a stretch of days, not a number of points.

import type { StockPoint, StockQuoteArtifact, StockRange } from '../../../../apiTypes.js';
import { evenRange, thinRange } from '../../../../shared/priceHistory.js';

const DAYS: Partial<Record<StockRange, number>> = { '1M': 31, '6M': 183, '1Y': 366, '5Y': 1_827 };
const CALENDAR = Object.entries(DAYS) as [StockRange, number][];
const POINTS = 160;

/** The days of a history that fall in a range, counted back from its last day. A number is that many days. */
export const lastDays = (daily: StockPoint[], range: keyof typeof DAYS | number): StockPoint[] => {
  const last = daily.at(-1);
  const days = typeof range === 'number' ? range : DAYS[range];
  if (!last || days === undefined) return daily;
  const from = new Date(Date.parse(`${last.date.slice(0, 10)}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  return daily.filter((p) => p.date >= from);
};

/** The `series` and `ranges` of a quote from daily prices, oldest first. Nothing when there is nothing to draw. */
export const dailyRanges = (daily: StockPoint[]): Pick<StockQuoteArtifact, 'series' | 'ranges'> => {
  if (daily.length < 2) return {};
  const ranges: NonNullable<StockQuoteArtifact['ranges']> = { '5D': thinRange(daily.slice(-6), POINTS) };
  let covered = 0;
  for (const [range, days] of CALENDAR) {
    const cut = lastDays(daily, days);
    // A longer range that holds no more days than the one before it says nothing new.
    if (cut.length < 2 || cut.length <= covered) continue;
    covered = cut.length;
    ranges[range] = thinRange(cut, POINTS);
  }
  return { series: evenRange(daily.slice(-30), 30), ranges };
};
