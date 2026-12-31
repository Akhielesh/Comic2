// The time slider's arithmetic and words, apart from its drawing: which day a place on the rail is, what each week and
// month of the window holds, and how the chosen stay is said out loud. Pure, so it can be tested without a browser.
import type { ClimateWeek, TripBoardData, TripBrief, TripMonthPrice, TripWhen } from '../../../shared/trip/types';
import { addDays, clampWhen, daysBetween, endOf, eventsFor, monthOf, monthsBetween, priceForMonth, weekOf, type EventView, type TripView } from '../../../shared/trip/when';
import { parseDate } from '../artifacts/kit/timeAxis';
import { formatMoney, formatMonth, monthBasis } from './format';
import { degreeWords, type TempUnit } from './temperature';

// ----------------------------------------------------------------- days ------

const ranges = new Map<string, Intl.DateTimeFormat>();
/** "May 10 to 16, 2027", in the reader's own order of day, month and year. */
export const stayWords = (when: TripWhen, month: 'long' | 'short' = 'long'): string => {
  let f = ranges.get(month);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, { day: 'numeric', month, year: 'numeric' });
    ranges.set(month, f);
  }
  // The dash between the two ends reads badly aloud and looks like a minus: it is written as the word it stands for.
  return f
    .formatRangeToParts(parseDate(when.start), parseDate(endOf(when)))
    .map((p) => (p.type === 'literal' && p.source === 'shared' && /^\s*[\u2010-\u2015-]\s*$/.test(p.value) ? ' to ' : p.value))
    .join('');
};

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
export const weekdayOf = (day: string): string => weekday.format(parseDate(day));

export const nightsWords = (n: number): string => (n < 1 ? 'no night' : `${n} ${n === 1 ? 'night' : 'nights'}`);

/** The same day of another month, or that month's last day when it is shorter. */
export const addMonths = (day: string, n: number): string => {
  const [y, m, d] = day.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const [year, month] = [Math.floor(total / 12), (total % 12) + 1];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};

/** "live price. All of April from $1,570, estimate": the bars stand for months, and the fare of these very days for itself. */
export const fareNote = ({ fare, flight }: Pick<TripView, 'fare' | 'flight'>, planned: number): string =>
  !fare ? '' : fare === flight || !flight ? monthBasis(fare, planned) : `${monthBasis(fare, planned)}. All of ${formatMonth(flight.month)} from ${formatMoney(flight.low, flight.currency)}, ${monthBasis(flight, planned)}`;

// ----------------------------------------------------------------- rail ------

/** How long the window is, in days: the whole width of the rail. */
export const railDays = (brief: Pick<TripBrief, 'windowFrom' | 'windowTo'>): number => Math.max(1, daysBetween(brief.windowFrom, brief.windowTo));

/** The longest stay from this first day. */
export const longestFrom = (brief: Pick<TripBrief, 'windowFrom' | 'windowTo'>, start: string): number => Math.max(1, Math.min(60, daysBetween(start, brief.windowTo)));

export interface RailWeek {
  /** The day the week is drawn at, counted from the start of the window. */
  at: number;
  day: string;
  climate: ClimateWeek;
}

/** The usual weather at one place, week by week across the window. Empty when any week of it is unknown. */
export const railWeeks = (board: Pick<TripBoardData, 'climate' | 'brief'>, placeKey: string | undefined): RailWeek[] => {
  const past = board.climate.find((c) => c.placeKey === placeKey);
  if (!past) return [];
  const total = railDays(board.brief);
  const out: RailWeek[] = [];
  for (let at = 0; ; at = Math.min(total, at + 7)) {
    const day = addDays(board.brief.windowFrom, at);
    const climate = past.weeks.find((w) => w.week === weekOf(day));
    if (!climate) return [];
    out.push({ at, day, climate });
    if (at >= total) return out;
  }
};

export interface RailMonth {
  /** YYYY-MM. */
  month: string;
  /** Its stretch of the rail, in days from the start of the window. */
  from: number;
  to: number;
  price: TripMonthPrice | null;
}

export const railMonths = (board: Pick<TripBoardData, 'monthPrices' | 'brief'>): RailMonth[] => {
  const { windowFrom, windowTo } = board.brief;
  const total = railDays(board.brief);
  return monthsBetween(windowFrom, windowTo).map((month) => ({
    month,
    from: Math.max(0, daysBetween(windowFrom, `${month}-01`)),
    to: Math.min(total, daysBetween(windowFrom, `${addMonths(`${month}-01`, 1)}`)),
    price: priceForMonth(board.monthPrices, 'flight', month)
  })).filter((m) => m.to > m.from);
};

/** "May" in the size of the rail needs so many pixels. */
const NAME_ROOM = 28;
/**
 * What stands on each month of the rail, `dayWidth` pixels a day. Whole months all have a short name, or all a letter: one
 * form for the row. Only a month the window cuts off stays bare when its rest is too narrow for the name.
 */
export const monthLabels = (months: readonly RailMonth[], dayWidth: number): (string | null)[] => {
  const wide = (m: RailMonth) => (m.to - m.from) * dayWidth >= NAME_ROOM;
  // The last day of the window is where the rail ends, so a last month that is all there counts one day less.
  const whole = months.filter((m) => m.to - m.from >= daysBetween(`${m.month}-01`, addMonths(`${m.month}-01`, 1)) - 1);
  const named = whole.every(wide);
  // A lone "J" among whole names could be three months.
  return months.map((m) => {
    const name = formatMonth(m.month, 'short');
    return named && wide(m) ? name : named && whole.length ? null : name.slice(0, 1);
  });
};

/** Everything on the calendar inside the window. A yearly date appears once for each year the window touches. */
export const railEvents = (board: Pick<TripBoardData, 'events' | 'brief'>): EventView[] => {
  const { windowFrom, windowTo } = board.brief;
  const seen = new Map<string, EventView>();
  for (let y = Number(windowFrom.slice(0, 4)); y <= Number(windowTo.slice(0, 4)); y += 1) {
    const start = windowFrom > `${y}-01-01` ? windowFrom : `${y}-01-01`;
    const end = windowTo < `${y}-12-31` ? windowTo : `${y}-12-31`;
    for (const e of eventsFor(board.events, { start, nights: Math.max(0, daysBetween(start, end)) })) seen.set(`${e.key}|${e.on.from}`, e);
  }
  return [...seen.values()].sort((a, b) => a.on.from.localeCompare(b.on.from));
};

// ------------------------------------------------------------ the stay ------

/** Move the first day, keeping the length. */
export const moveTo = (brief: TripBrief, when: TripWhen, start: string): TripWhen => clampWhen(brief, { start, nights: when.nights });

/** Change the length, keeping the first day (the stay never slides away under the hand that stretches it). */
export const stretchTo = (brief: TripBrief, when: TripWhen, nights: number): TripWhen => ({ start: when.start, nights: Math.max(1, Math.min(longestFrom(brief, when.start), Math.round(nights))) });

/** The first day the stay may have, and the last. */
export const lastStart = (brief: TripBrief, nights: number): string => clampWhen(brief, { start: brief.windowTo, nights }).start;

export const sameWhen = (a: TripWhen | null | undefined, b: TripWhen | null | undefined): boolean => !!a && !!b && a.start === b.start && a.nights === b.nights;

/** What the slider says: "May 10 to 16, 2027, 6 nights, usually 20 degrees, flights from US$680". `planned`: the nights the fare was asked for. `without` is said when there is no fare. */
export const stayValueText = (view: TripView, unit: TempUnit, planned: number, without = 'no fare known'): string => {
  const c = view.climate[0];
  return [
    stayWords(view.when),
    nightsWords(view.when.nights),
    c ? `${c.from === 'forecast' ? 'forecast' : 'usually'} ${degreeWords(c.highC.mid, unit)}` : null,
    view.fare ? `flights from ${formatMoney(view.fare.low, view.fare.currency)}, ${monthBasis(view.fare, planned)}` : without
  ]
    .filter(Boolean)
    .join(', ');
};

/** "early", "mid" or "late" in its month. */
export const partOfMonth = (day: string): 'early' | 'mid' | 'late' => {
  const d = Number(day.slice(8));
  return d <= 10 ? 'early' : d <= 20 ? 'mid' : 'late';
};

/**
 * How often it rains, in the one form used everywhere on the board: "1 day in 17", "4 days in 10". One day in so many
 * wherever that is true to the figure, because it is the easiest to picture.
 */
export const rainWords = (share: number): string => {
  if (share < 0.01) return 'almost no days';
  if (share >= 0.95) return 'almost every day';
  const every = Math.round(1 / share);
  return share <= 0.51 && Math.abs(1 / every - share) <= 0.02 ? `1 day in ${every}` : `${Math.round(share * 10)} days in 10`;
};

/** What that comes to on the days they are there. Too little for one whole day is likely dry, never a promise. */
/** `town`: on a trip with several, the days are those there and not the whole trip. */
export const wetWords = (wetDays: number, days: number, town?: string): string => (wetDays > 0 ? `about ${wetDays} of ${town ? `${days} days in ${town}` : `your ${days} days`}` : 'likely dry');

export const sameMonth = (a: string, b: string): boolean => monthOf(a) === monthOf(b);
