// The sums of the debt clock: the estimate between two published figures, and what the past says.
import { parseDate } from '../kit/timeAxis';

const DAY = 86_400_000;
/** A published figure is the one at the end of its day. The estimate counts on from there, at the pace that is given. */
export const debtNow = (amount: number, perSecond: number, asOf: string, now: number): number => {
  const end = parseDate(asOf.slice(0, 10)).getTime() + DAY;
  return Number.isFinite(end) ? amount + perSecond * Math.max(0, (now - end) / 1000) : amount;
};

export interface DebtDay {
  date: string;
  amount: number;
}
/** What it grew by over the last year that is published: the figure closest to a year before the newest one. */
export const grewInYear = (history: readonly DebtDay[] | undefined): { by: number; from: string } | undefined => {
  const h = (history ?? []).filter((d) => Number.isFinite(d.amount));
  const last = h[h.length - 1];
  if (!last) return undefined;
  const wanted = Date.parse(last.date) - 365 * DAY;
  const first = [...h].sort((a, b) => Math.abs(Date.parse(a.date) - wanted) - Math.abs(Date.parse(b.date) - wanted))[0];
  return Math.abs(Date.parse(first.date) - wanted) < 21 * DAY ? { by: last.amount - first.amount, from: first.date } : undefined;
};

/** How much each year added to the one before. */
export const perYear = (years: readonly DebtDay[] | undefined): { year: string; by: number }[] => (years ?? []).slice(1).map((y, i) => ({ year: y.date.slice(0, 4), by: y.amount - years![i].amount }));

/** When it was half of what it is: the last year end at or under that. */
export const halfOf = (years: readonly DebtDay[] | undefined, amount: number): string | undefined => [...(years ?? [])].reverse().find((y) => y.amount <= amount / 2)?.date;
