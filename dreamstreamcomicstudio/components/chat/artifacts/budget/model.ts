// A trip's money against its days: what is spent by when, what an even pace would be, what is left for a day, and where
// it ends if the days to come cost what the days so far did. Things paid once (a hotel, a flight) are kept out of the
// daily pace, or the first day would look like a disaster. Pure.
import type { BudgetExpense, TripBudgetArtifact } from '../../../../apiTypes';
import { addDays, dayPart, daysBetween } from '../../../../shared/clocks/trip';

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
/** Kinds somebody pays for in one go. A guess from the name, said on the card and turned around with a press. */
const ONCE = /\b(flights?|airfare|hotels?|hostels?|stay|stays|lodging|accommodation|accomodation|rent|airbnb|insurance|visas?|car hire|car rental|rail pass|h[ôo]tel|vuelos?|vols?|alojamiento|unterkunft|fl[üu]ge?|h[ée]bergement)\b/iu;
export const paidOnce = (kind: string): boolean => ONCE.test(kind);

export interface KindRow {
  label: string;
  spent: number;
  budget?: number;
  once: boolean;
}
export interface DayRow {
  /** 0 is the first day of the trip. */
  index: number;
  date: string;
  spent: number;
  total: number;
  expenses: BudgetExpense[];
}
export interface BudgetView {
  total: number;
  spent: number;
  left: number;
  kinds: KindRow[];
  /** Spent, but under no kind. Negative: the kinds add up to more than the total that was given. */
  unsorted: number;
  days: number;
  start: string | null;
  end: string | null;
  phase: 'before' | 'during' | 'after' | null;
  /** 1 is the first day. */
  dayN: number;
  /** Days to come, today included. */
  daysLeft: number;
  /** Spent on things paid once, and what is still planned for them. */
  onceSpent: number;
  onceToCome: number;
  /** For everything else, on each day left. */
  perDay: number | null;
  /** What the days so far cost, without the things paid once. */
  soFar: number | null;
  /** The whole trip, if the days to come cost the same. */
  ends: number | null;
  /** Spent by now less an even pace. Positive: ahead of it. */
  ahead: number | null;
  /** The days so far, when it is known what was spent on which. */
  byDay: DayRow[];
  /** Spent with no day to it, and spent before the trip began. */
  undated: number;
  early: number;
  expenses: BudgetExpense[];
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
const sum = (list: readonly number[]): number => list.reduce((n, x) => n + x, 0);

export const readBudget = (d: TripBudgetArtifact, today: string, own: readonly BudgetExpense[] = [], turned: Readonly<Record<string, boolean>> = {}): BudgetView | null => {
  if (!finite(d.total) || d.total <= 0 || !finite(d.spent)) return null;
  const given = (d.expenses ?? []).filter((e) => e?.label && finite(e.amount));
  const expenses = [...given, ...own];
  const spent = d.spent + sum(own.map((e) => e.amount));

  const kinds: KindRow[] = (d.categories?.length ? d.categories : [...new Set(given.map((e) => e.kind ?? '').filter(Boolean))].map((label) => ({ label, spent: sum(given.filter((e) => e.kind && same(e.kind, label)).map((e) => e.amount)) })))
    .filter((c) => c?.label && finite(c.spent))
    .map((c) => ({ label: c.label, spent: c.spent, ...(finite((c as KindRow).budget) ? { budget: (c as KindRow).budget } : {}), once: turned[c.label] ?? paidOnce(c.label) }));
  for (const e of own) {
    if (!e.kind) continue;
    const row = kinds.find((k) => same(k.label, e.kind!));
    if (row) row.spent += e.amount;
    else kinds.push({ label: e.kind, spent: e.amount, once: turned[e.kind] ?? paidOnce(e.kind) });
  }
  const unsorted = kinds.length ? spent - sum(kinds.map((k) => k.spent)) : 0;

  const start = dayPart(d.startDate);
  const end = dayPart(d.endDate);
  const known = start !== null && end !== null && end >= start;
  const days = known ? daysBetween(start, end) + 1 : 0;
  const phase = !known ? null : today < start ? 'before' : today > end ? 'after' : 'during';
  const dayN = phase === 'during' ? daysBetween(start!, today) + 1 : phase === 'after' ? days : 0;
  const daysLeft = phase === 'during' ? days - dayN + 1 : phase === 'before' ? days : 0;

  const once = kinds.filter((k) => k.once);
  const onceSpent = sum(once.map((k) => k.spent));
  const onceToCome = sum(once.map((k) => Math.max(0, (k.budget ?? k.spent) - k.spent)));
  const left = d.total - spent;
  const daily = spent - onceSpent;
  const soFar = phase === 'during' || phase === 'after' ? daily / dayN : null;
  const ends = phase === 'during' && soFar !== null ? spent + onceToCome + soFar * (days - dayN) : null;
  const pace = d.total - onceSpent - onceToCome;

  const dated = known ? expenses.flatMap((e) => (dayPart(e.date) ? [{ ...e, date: dayPart(e.date)! }] : [])) : [];
  const early = sum(dated.filter((e) => e.date < start!).map((e) => e.amount));
  const onTrip = dated.filter((e) => e.date >= start! && e.date <= end!);
  const undated = spent - early - sum(onTrip.map((e) => e.amount));
  let total = early + Math.max(0, undated);
  const byDay: DayRow[] = !onTrip.length
    ? []
    : Array.from({ length: Math.max(dayN, ...onTrip.map((e) => daysBetween(start!, e.date) + 1)) }, (_, index) => {
        const date = addDays(start!, index);
        const list = onTrip.filter((e) => e.date === date);
        const cost = sum(list.map((e) => e.amount));
        total += cost;
        return { index, date, spent: cost, total, expenses: list };
      });

  return {
    total: d.total, spent, left, kinds, unsorted: Math.abs(unsorted) < 0.005 ? 0 : unsorted, days, start: known ? start : null, end: known ? end : null, phase, dayN, daysLeft, onceSpent, onceToCome,
    perDay: daysLeft ? (left - onceToCome) / daysLeft : null, soFar, ends, ahead: phase === 'during' ? daily - pace * (dayN / days) : null, byDay, undated: Math.abs(undated) < 0.005 ? 0 : undated, early, expenses
  };
};

/** Today where the reader is. */
export const todayHere = (now: number): string => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The answer first: what a day may cost from now, or that it is spent, or how it ended. `m` writes an amount. */
export const leadOf = (v: BudgetView, m: (n: number) => string): string => {
  if (v.phase === 'after') return v.left >= 0 ? `${m(v.left)} under budget` : `${m(-v.left)} over budget`;
  if (v.left < 0) return `${m(-v.left)} over budget`;
  if (v.perDay === null) return `${m(v.left)} left`;
  if (v.perDay <= 0) return v.phase === 'during' ? 'Nothing left for the days to come' : 'Nothing left for the days';
  return `${m(v.perDay)} a day ${v.phase === 'before' ? 'to spend' : 'left'}`;
};

/** One sentence under it. A forecast is worded as one, and only once a whole day has passed. */
export const lineOf = (v: BudgetView, m: (n: number) => string): string => {
  const kept = v.onceToCome > 0 ? `, with ${m(v.onceToCome)} kept for what is paid once` : '';
  if (v.phase === 'after') return `${plural(v.days, 'day')}, ${m(v.spent)} of ${m(v.total)} spent, ${m(v.spent / v.days)} a day.`;
  if (v.phase === 'before') return `For ${plural(v.days, 'day')}${kept}. ${m(v.spent)} of ${m(v.total)} is spent already.`;
  if (v.phase !== 'during') return `${m(v.spent)} of ${m(v.total)} spent.`;
  const when = v.daysLeft === 1 ? 'For today, the last day' : `For ${plural(v.daysLeft, 'day')}, today included`;
  const close = v.ends !== null && Math.abs(v.ends - v.total) < v.total * 0.02;
  const forecast = v.ends === null || v.dayN < 2 || v.dayN === v.days ? '' : close ? ' At the pace so far it ends about on budget.' : ` At the pace so far it ends ${m(Math.abs(v.ends - v.total))} ${v.ends > v.total ? 'over' : 'under'}.`;
  return v.left < 0 ? `${m(v.spent)} of ${m(v.total)} spent, with ${plural(v.daysLeft, 'day')} to go.` : `${when}${kept}.${forecast}`;
};

/** The day the money is gone at this pace, when that is before the end. */
export const runsOut = (v: BudgetView): number | null => {
  if (v.phase !== 'during' || v.dayN < 2 || !v.soFar || v.ends === null || v.ends <= v.total || v.left < 0) return null;
  const more = Math.floor((v.left - v.onceToCome) / v.soFar);
  return more >= 0 && v.dayN + more < v.days ? v.dayN + more + 1 : null;
};
