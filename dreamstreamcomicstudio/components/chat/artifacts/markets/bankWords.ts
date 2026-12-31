// Policy rates in words and on one set of days.
import type { CentralBank } from '../../../../apiTypes';
import { formatSigned } from '../kit';
import { parseDate } from '../kit/timeAxis';
import { dayText } from '../marketWords';
import { alignByDay } from './model';

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
/** Rates move in quarters and eighths of a point: "4.00%", "3.875%". */
export const ratePercent = (n: number): string => `${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 3 })}%`;
/** "0.25", "0.125": two decimals, a third only where the move has one. */
const points = (n: number): string => (Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n.toFixed(2) : n.toFixed(3));
export const lastMove = (bank: CentralBank): string => (bank.changed && finite(bank.changed.by) && bank.changed.by !== 0 ? `${formatSigned(bank.changed.by, 2)} points on ${dayText(bank.changed.date)}` : '');

export interface RateStep {
  date: string;
  ratePct: number;
}
export const stepsOf = (bank: CentralBank): RateStep[] => (bank.history ?? []).filter((h) => finite(h?.ratePct) && Number.isFinite(parseDate(h.date).getTime()));
export const monthText = (day: string): string => parseDate(day).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

export const banksSentence = (banks: readonly CentralBank[]): string => {
  const moved = banks.filter((b) => b.changed && b.changed.by !== 0).sort((a, b) => b.changed!.date.localeCompare(a.changed!.date))[0];
  if (!moved?.changed) return '';
  return `${moved.name} moved last: ${moved.changed.by < 0 ? 'down' : 'up'} ${points(Math.abs(moved.changed.by))} points to ${ratePercent(moved.ratePct)} on ${dayText(moved.changed.date)}.`;
};

/** How far a rate is from its highest in the time that is known: "1.75 points under its highest, 5.375%". */
export const fromPeak = (bank: CentralBank): string => {
  const steps = stepsOf(bank);
  if (steps.length < 2) return '';
  const top = Math.max(...steps.map((s) => s.ratePct));
  const low = Math.min(...steps.map((s) => s.ratePct));
  if (top === low) return `Unchanged since ${monthText(steps[0].date)}`;
  return bank.ratePct >= top ? `At its highest since ${monthText(steps[0].date)}` : `${points(top - bank.ratePct)} points under its highest, ${ratePercent(top)}`;
};

/** All rates on the same days: the days something changed, and the first of each month between, so a line can be read anywhere. */
export const ratesTogether = (banks: readonly CentralBank[]): { dates: string[]; rows: { bank: CentralBank; values: number[] }[] } => {
  const known = banks.filter((b) => stepsOf(b).length > 1);
  if (!known.length) return { dates: [], rows: [] };
  const start = known.map((b) => stepsOf(b)[0].date).sort().at(-1)!;
  const end = known.map((b) => stepsOf(b).at(-1)!.date).sort().at(-1)!;
  const months: string[] = [];
  for (let d = new Date(`${start.slice(0, 7)}-01T00:00:00Z`); ; ) {
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    const day = d.toISOString().slice(0, 10);
    if (day >= end || months.length > 240) break;
    months.push(day);
  }
  const held = (steps: RateStep[], day: string): number => [...steps].reverse().find((s) => s.date.slice(0, 10) <= day)?.ratePct ?? steps[0].ratePct;
  const lined = alignByDay(known.map((b) => {
    const steps = stepsOf(b);
    const days = [...new Set([start, ...steps.map((s) => s.date.slice(0, 10)), ...months, end])].filter((d) => d >= start).sort();
    return { id: b.name, points: days.map((date) => ({ date, close: held(steps, date) })) };
  }));
  return { dates: lined.dates, rows: known.map((bank, i) => ({ bank, values: lined.values[i] ?? [] })) };
};
