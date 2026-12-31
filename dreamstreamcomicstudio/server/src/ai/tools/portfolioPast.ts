// What a list of holdings says about the past year: what the same shares were worth, what they paid, and how much of the
// day came from exchange rates. Pure: the prices, the dividends and the rates are read elsewhere and all of them are
// published figures. Nothing here guesses a day: one without a price takes the last one before it, and the line starts
// where every holding has one.

import type { QuoteEvent, StockPoint } from '../../../../apiTypes.js';

export interface HeldYear {
  shares: number;
  /** Daily closes in the holding's own currency, oldest first. */
  points: readonly StockPoint[];
  /** What one unit of that currency was worth in the total's, by day, oldest first. Absent when it is the same one. */
  worth?: readonly { date: string; rate: number }[];
}

/** The last value on or before each day. Undefined before the first one. */
const heldAt = <T extends { date: string }>(rows: readonly T[]) => {
  let i = -1;
  return (day: string): T | undefined => {
    while (i + 1 < rows.length && rows[i + 1].date.slice(0, 10) <= day) i += 1;
    return rows[i];
  };
};

/** The holdings' worth on every day any of them traded, from the first day all of them have a price (and a rate). */
export const pastValue = (held: readonly HeldYear[]): StockPoint[] => {
  if (!held.length || held.some((h) => h.points.length < 2 || (h.worth && !h.worth.length))) return [];
  const from = held.map((h) => [h.points[0].date.slice(0, 10), h.worth?.[0].date ?? '']).flat().sort().at(-1)!;
  const days = [...new Set(held.flatMap((h) => h.points.map((p) => p.date.slice(0, 10))))].filter((d) => d >= from).sort();
  const readers = held.map((h) => ({ h, price: heldAt(h.points), rate: h.worth && heldAt(h.worth) }));
  return days.map((date) => ({
    date,
    close: readers.reduce((sum, { h, price, rate }) => sum + h.shares * (price(date)?.close ?? 0) * (rate ? (rate(date)?.rate ?? 0) : 1), 0)
  }));
};

/** What one share paid over the 365 days up to `today`. */
export const paidInYear = (events: readonly QuoteEvent[] | undefined, today: string): number => {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  return (events ?? []).reduce((sum, e) => (e.kind === 'dividend' && e.amount && e.date > from && e.date <= today ? sum + e.amount : sum), 0);
};

/** The part of a day's change that is the exchange rate's: yesterday's worth at today's rate, less at yesterday's. */
export const rateMove = (p: { shares: number; previousClose: number }, rates: readonly { rate: number }[]): number | undefined => {
  const [before, now] = [rates.at(-2)?.rate, rates.at(-1)?.rate];
  return before !== undefined && now !== undefined ? p.shares * p.previousClose * (now - before) : undefined;
};

/** The broad index in the currency of the total, so the two lines are in the same money. */
export const INDEX_IN: Record<string, { symbol: string; name: string }> = {
  USD: { symbol: '^GSPC', name: 'S&P 500' },
  EUR: { symbol: '^STOXX50E', name: 'Euro Stoxx 50' },
  GBP: { symbol: '^FTSE', name: 'FTSE 100' },
  JPY: { symbol: '^N225', name: 'Nikkei 225' },
  CHF: { symbol: '^SSMI', name: 'SMI' },
  CAD: { symbol: '^GSPTSE', name: 'S&P/TSX' },
  AUD: { symbol: '^AXJO', name: 'S&P/ASX 200' },
  INR: { symbol: '^NSEI', name: 'Nifty 50' },
  HKD: { symbol: '^HSI', name: 'Hang Seng' },
  SEK: { symbol: '^OMX', name: 'OMX Stockholm 30' }
};
