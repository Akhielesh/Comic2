import type { StockRange } from '../../../../apiTypes';

// Dates on a price chart: what the crosshair says and where the axis marks go. Marks sit where the day, the month or
// the year turns, so a five year chart reads 2023, 2024, 2025 and not five arbitrary days.
//
// Formatters are built once: making one per point is what made a five year chart slow to open.

const formats = new Map<string, Intl.DateTimeFormat>();
const format = (d: Date, options: Intl.DateTimeFormatOptions): string => {
  const key = JSON.stringify(options);
  let f = formats.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, options);
    formats.set(key, f);
  }
  return f.format(d);
};

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date-only value is that calendar day where the reader is, never midnight in London (which is the day before in New York). */
export const parseDate = (value: string): Date => {
  const m = DAY.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
};

/** True for a point that carries a time of day. */
export const isIntraday = (value: string): boolean => /T\d\d:/.test(value);

/** What the crosshair reads at a point. */
export const timeLabel = (value: string, range?: StockRange): string => {
  const d = parseDate(value);
  if (Number.isNaN(d.getTime())) return value;
  if (isIntraday(value)) {
    return range === '1D'
      ? format(d, { hour: 'numeric', minute: '2-digit' })
      : format(d, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  if (range === 'MAX') return format(d, { month: 'short', year: 'numeric' });
  if (range === '1Y' || range === '5Y') return format(d, { month: 'short', day: 'numeric', year: 'numeric' });
  return format(d, { weekday: 'short', month: 'short', day: 'numeric' });
};

export interface AxisTick {
  index: number;
  label: string;
}

const evenly = (count: number, slots: number): number[] => {
  const n = Math.min(slots, count);
  if (n < 2) return count ? [0] : [];
  return [...new Set(Array.from({ length: n }, (_, k) => Math.round((k * (count - 1)) / (n - 1))))];
};

type Unit = 'hour' | 'day' | 'month' | 'year' | 'date';
const UNIT: Partial<Record<StockRange, Unit>> = { '1D': 'hour', '5D': 'day', '6M': 'month', '1Y': 'month', '5Y': 'year', MAX: 'year' };
const UNIT_FORMAT: Record<Unit, Intl.DateTimeFormatOptions> = {
  hour: { hour: 'numeric' },
  day: { weekday: 'short' },
  month: { month: 'short' },
  year: { year: 'numeric' },
  date: { month: 'short', day: 'numeric' }
};
/** A number that changes when the unit turns. */
const turnOf = (d: Date, unit: Unit): number =>
  unit === 'hour' ? d.getDate() * 24 + d.getHours() : unit === 'day' ? d.getMonth() * 31 + d.getDate() : unit === 'month' ? d.getMonth() : d.getFullYear();

/** Up to `slots` marks for a range, placed where the calendar turns. */
export const timeTicks = (dates: readonly string[], range: StockRange | undefined, slots: number): AxisTick[] => {
  const n = dates.length;
  if (n < 2) return [];
  const at = dates.map(parseDate);
  if (at.some((d) => Number.isNaN(d.getTime()))) return evenly(n, slots).map((index) => ({ index, label: dates[index] }));
  const unit: Unit = (range ? UNIT[range] : undefined) ?? 'date';
  if (unit !== 'date') {
    const turns: number[] = [];
    for (let i = 1; i < n; i += 1) if (turnOf(at[i], unit) !== turnOf(at[i - 1], unit)) turns.push(i);
    if (turns.length >= 2) {
      const step = Math.ceil(turns.length / Math.max(1, slots));
      // Counted back from the newest turn, so the latest year or month always has its mark.
      return turns.filter((_, k) => (turns.length - 1 - k) % step === 0).map((index) => ({ index, label: format(at[index], UNIT_FORMAT[unit]) }));
    }
  }
  // Too short for the unit to turn twice (a new listing, a half day).
  const intraday = isIntraday(dates[0]);
  return evenly(n, slots).map((index) => ({ index, label: format(at[index], intraday && range !== '5D' ? { hour: 'numeric', minute: '2-digit' } : UNIT_FORMAT.date) }));
};
