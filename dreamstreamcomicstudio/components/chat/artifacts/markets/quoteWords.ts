// What a quote says in words: the day against the market and the sector, where the price stands in its own year, what the
// company earned against what was expected. Pure. Facts in the past tense, never what comes next.
import type { QuoteAgainst, QuoteEvent, QuoteQuarter, QuoteResults, StockQuoteArtifact, StockRange } from '../../../../apiTypes';
import { formatPercent } from '../kit/format';
import { dayText, namesText } from '../marketWords';

const known = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

export const yearRange = (data: StockQuoteArtifact): { low: number; high: number } | null => {
  const { week52Low: low, week52High: high } = data.stats ?? {};
  return known(low) && known(high) && high > low ? { low, high } : null;
};

/** Where the price stands between the year's two ends. */
export const yearWords = (price: number, year: { low: number; high: number }): string => {
  if (price >= year.high) return 'At the top of its 52-week range';
  if (price <= year.low) return 'At the bottom of its 52-week range';
  const under = Math.round(((year.high - price) / year.high) * 100);
  return under < 1 ? 'Close to its 52-week high' : `${under}% under its 52-week high`;
};

const beside = (a: QuoteAgainst): string => (a.kind === 'market' ? (a.symbol.includes('-USD') ? a.name : `the ${a.name}`) : a.name);

/**
 * The move beside its market and sector over one range: "More than the S&P 500 (+0.57%) and US technology shares
 * (+1.12%)." Undefined when there is nothing to set it beside.
 */
export const againstWords = (percent: number | undefined, against: readonly QuoteAgainst[] | undefined, range: StockRange = '1D'): string | undefined => {
  if (!known(percent)) return undefined;
  const rows = (against ?? []).flatMap((a) => {
    const move = range === '1D' ? (a.changePercent ?? a.moves?.['1D']) : a.moves?.[range];
    return known(move) ? [{ name: beside(a), move, gap: percent - move }] : [];
  });
  if (!rows.length) return undefined;
  const text = (r: (typeof rows)[number]) => `${r.name} (${formatPercent(r.move)})`;
  // A tenth of a point is the same day.
  const side = (gap: number) => (Math.abs(gap) < 0.1 ? 'About the same as' : gap > 0 ? 'Better than' : 'Worse than');
  const [first, second] = rows;
  if (!second) return `${side(first.gap)} ${text(first)}.`;
  return side(first.gap) === side(second.gap) ? `${side(first.gap)} ${namesText([text(first), text(second)])}.` : `${side(first.gap)} ${text(first)}, ${side(second.gap).toLowerCase()} ${text(second)}.`;
};

export const eventWords = (e: QuoteEvent, money: (n: number) => string): string =>
  e.kind === 'dividend' ? `Paid ${known(e.amount) ? money(e.amount) : 'a dividend'} a share` : e.kind === 'split' ? `Shares split ${e.ratio ?? ''}`.trim() : 'Results published';

/** "Beat what was expected in 3 of the last 4 quarters." Only quarters with both figures count. */
export const resultsWords = (quarters: readonly QuoteQuarter[]): string | undefined => {
  const both = quarters.filter((q) => known(q.actual) && known(q.expected));
  if (!both.length) return undefined;
  const above = both.filter((q) => q.actual! > q.expected!).length;
  if (both.length === 1) return `Earned ${above ? 'more' : both[0].actual === both[0].expected ? 'exactly what was' : 'less'} ${both[0].actual === both[0].expected ? 'expected' : 'than expected'} last quarter.`;
  return `Earned more than expected in ${above} of the last ${both.length} quarters.`;
};

/** "Expected between Jan 28 and Feb 2, not confirmed." */
export const nextResults = (next: QuoteResults['next'], now = Date.now()): string | undefined => {
  if (!next) return undefined;
  const when = next.to && next.to !== next.date ? `between ${dayText(next.date, now)} and ${dayText(next.to, now)}` : `on ${dayText(next.date, now)}`;
  return `Next results ${when}${next.estimated ? ', not confirmed yet' : ''}.`;
};

/** Dividends of the last 365 days, per share. */
export const paidLately = (events: readonly QuoteEvent[] | undefined, today: string): { sum: number; times: number } | undefined => {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  const paid = (events ?? []).filter((e) => e.kind === 'dividend' && known(e.amount) && e.date > from && e.date <= today);
  return paid.length ? { sum: paid.reduce((s, e) => s + e.amount!, 0), times: paid.length } : undefined;
};
