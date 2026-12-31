// A record of days, each with what was made or lost: the sums the calendar card shows. Days without a figure are left
// out, never counted as nothing.
import type { PnlDay } from '../../../../apiTypes';

export interface Day extends PnlDay {
  /** YYYY-MM-DD */
  date: string;
  /** Monday is 0. */
  weekday: number;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})/;
/** Days in order, one figure per date (the last one given), by the calendar and never by a time zone. */
export const daysOf = (days: readonly PnlDay[] | undefined): Day[] => {
  const byDate = new Map<string, Day>();
  for (const d of days ?? []) {
    const date = DAY.exec(d?.date ?? '')?.[0];
    if (!date || typeof d.value !== 'number' || !Number.isFinite(d.value)) continue;
    byDate.set(date, { ...d, date, weekday: (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7 });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
};

export const sumOf = (days: readonly Day[]): number => days.reduce((s, d) => s + d.value, 0);
export const runningOf = (days: readonly Day[]): number[] => {
  let sum = 0;
  return days.map((d) => (sum += d.value));
};

export interface Month {
  /** YYYY-MM */
  id: string;
  days: Day[];
  total: number;
}
export const monthsOf = (days: readonly Day[]): Month[] => {
  const months = new Map<string, Month>();
  for (const d of days) {
    const id = d.date.slice(0, 7);
    const m = months.get(id) ?? { id, days: [], total: 0 };
    m.days.push(d);
    m.total += d.value;
    months.set(id, m);
  }
  return [...months.values()];
};

/** Rows of a month, Monday first: null where the month has no such day. Dates as YYYY-MM-DD. */
export const weeksOf = (month: string): (string | null)[][] => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
};

/** The day against which a shade is measured: nine in ten days are smaller, so one wild day does not pale the rest. */
export const usualTop = (days: readonly Day[]): number => {
  const sizes = days.map((d) => Math.abs(d.value)).filter((v) => v > 0).sort((a, b) => a - b);
  return sizes.length ? sizes[Math.min(sizes.length - 1, Math.floor(sizes.length * 0.9))] : 1;
};

/** Days in a row on the same side, up to the newest. Nothing under two. */
export const runOf = (days: readonly Day[]): { side: 'up' | 'down'; days: number } | undefined => {
  const last = days[days.length - 1];
  if (!last?.value) return undefined;
  let n = 0;
  for (let i = days.length - 1; i >= 0 && Math.sign(days[i].value) === Math.sign(last.value); i -= 1) n += 1;
  return n > 1 ? { side: last.value > 0 ? 'up' : 'down', days: n } : undefined;
};

/** "Up on 64 of 104 days. An up day made $210 on average, a down day cost $170." */
export const recordSentence = (days: readonly Day[], money: (n: number) => string): string => {
  const [up, down] = [days.filter((d) => d.value > 0), days.filter((d) => d.value < 0)];
  if (days.length === 1) return 'One day so far.';
  const first = `Up on ${up.length} of ${days.length} days.`;
  if (!up.length || !down.length) return first;
  return `${first} An up day made ${money(sumOf(up) / up.length)} on average, a down day cost ${money(-sumOf(down) / down.length)}.`;
};

/** What each weekday made on average, with how many of them there were. */
export const byWeekday = (days: readonly Day[]): { weekday: number; mean: number; count: number }[] =>
  Array.from({ length: 7 }, (_, weekday) => days.filter((d) => d.weekday === weekday)).flatMap((list, weekday) => (list.length ? [{ weekday, mean: sumOf(list) / list.length, count: list.length }] : []));
