// How the Trip Board writes money, days and times. One place, so a fare reads the same on the slider, in a list and in
// the budget. The money functions are listed in PRICE_CALLS (tests/config/priceDetect.ts): nothing coloured may sit
// beside what they return.
import type { PriceUnit, TripBasis, TripMode, TripPrice } from '../../../shared/trip/types';
import { addDays, daysBetween, tripKind, type MonthPriceView } from '../../../shared/trip/when';
import { parseDate } from '../artifacts/kit/timeAxis';

// ---------------------------------------------------------------- money ------

const money = new Map<string, Intl.NumberFormat | null>();
const moneyFormat = (currency: string, digits: number): Intl.NumberFormat | null => {
  const key = `${currency}|${digits}`;
  if (!money.has(key)) {
    try {
      money.set(key, new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }));
    } catch {
      // Not a currency code: the amount is still true, so it is written with the word the source used.
      money.set(key, null);
    }
  }
  return money.get(key) ?? null;
};

/** Cents only where they matter: a ride for 2.80, never a flight for 612.40. */
const digitsFor = (n: number): number => (Math.abs(n) >= 100 || Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2);

/** "$612", "€2.80", "PEN 45". */
export const formatMoney = (n: number, currency: string): string => {
  if (!Number.isFinite(n)) return 'unknown';
  const digits = digitsFor(n);
  const f = moneyFormat(currency, digits);
  return f ? f.format(n) : `${n.toFixed(digits)} ${currency}`.trim();
};

/** "€30 to €45", or one amount when the source gives one. */
export const formatRange = (price: Pick<TripPrice, 'low' | 'high' | 'currency'>): string => {
  const low = formatMoney(price.low, price.currency);
  const high = price.high !== undefined && price.high > price.low ? formatMoney(price.high, price.currency) : low;
  return high === low ? low : `${low} to ${high}`;
};

/** What one price pays for, after the amount: "€30 per person". */
export const PER_WORDS: Record<PriceUnit, string> = {
  person: 'per person',
  group: 'for the group',
  night: 'a night',
  ride: 'a ride',
  day: 'a day',
  ticket: 'a ticket',
  meal: 'a meal'
};

/** How a figure is known, in the word shown next to it. */
export const BASIS_WORDS: Record<TripBasis, string> = {
  live: 'live price',
  seen: 'price when checked',
  published: 'published',
  reported: 'reported',
  estimate: 'estimate'
};

/** A booking or data service named this very price, today or on the day the board was checked. */
export const isQuoted = (basis: TripBasis): boolean => basis === 'live' || basis === 'seen';

/** How a length of time is known, which is not how a price is. A live fare comes with its own times, so it needs no word. */
export const timeBasis = (basis: TripBasis, mode: TripMode): string | null =>
  isQuoted(basis) ? null : basis === 'published' ? (mode === 'flight' ? "from the airline's schedule" : 'published timetable') : BASIS_WORDS[basis];

/**
 * The dates a price was seen for: "seen for May 15 to 22" for a return ticket of `nights`, "seen for May 15" for a day,
 * "in May" for a month. Null when the price names none.
 */
export const seenFor = (price: Pick<TripPrice, 'when' | 'covers'>, nights?: number): string | null => {
  if (!price.when) return null;
  if (price.when.length <= 7) return `in ${formatMonth(price.when)}`;
  return `seen for ${nights && tripKind(price.covers) === 'round' ? formatSpan(price.when, addDays(price.when, nights)) : formatDay(price.when)}`;
};

/** A price somebody asked for one date says nothing about another one: said beside it, and it is never called live there. */
export const NOT_YOUR_DATES = 'not for your dates';

/**
 * How the price of a month is known: "live price", "reported". One that was asked for a single day names that day instead,
 * and on the chosen dates it says that it is not theirs: "seen for Jun 28 to Jul 4, not for your dates". `planned` is the
 * length of trip it was asked for. `list`: one of many months, where no dates are chosen.
 */
export const monthBasis = (price: MonthPriceView, planned: number, list = false): string => {
  const day = price.when && price.when.length > 7 ? seenFor(price, planned) : null;
  if (!day || !(price.stale || list)) return BASIS_WORDS[price.basis];
  return [isQuoted(price.basis) ? null : BASIS_WORDS[price.basis], day, price.stale ? NOT_YOUR_DATES : null].filter(Boolean).join(', ');
};

/** The same in a full sentence, for a tooltip or a screen reader. */
export const BASIS_MEANS: Record<TripBasis, string> = {
  live: 'A booking or data service returned this for these exact dates',
  seen: 'A booking or data service returned this for these exact dates on the day the trip was checked',
  published: 'The operator, the venue or the government publishes this',
  reported: 'Another page reports this',
  estimate: 'Worked out from other figures, not read on a page'
};

// ----------------------------------------------------------------- time ------

/** "3 h 30 min", "45 min", "2 h". */
export const formatMinutes = (minutes: number): string => {
  if (!Number.isFinite(minutes) || minutes < 0) return 'unknown';
  const all = Math.round(minutes);
  const h = Math.floor(all / 60);
  const m = all % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
};

/** A time of day as the reader writes it: "12 PM" or "12:00". Minutes from midnight; past 1440 is the next morning. */
export const formatClock = (minutes: number): string => {
  const all = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const text = dateFormat({ hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, Math.floor(all / 60), all % 60));
  // The full hour needs no zeros where the day has two halves: "12 PM", not "12:00 PM".
  return /[ap]\.?m/i.test(text) ? text.replace(/:00(?=\D|$)/, '') : text;
};

/** The clock of "2027-05-15T23:35", as the reader writes it. */
export const formatLocal = (local: string): string => formatClock(Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16)));

/** "11:35 PM to 1:15 PM next day": each end by its own clock. */
export const formatTimes = (departs: string, arrives: string): string => {
  const days = daysBetween(departs.slice(0, 10), arrives.slice(0, 10));
  const later = days === 0 ? '' : days === 1 ? ' next day' : days === -1 ? ' the day before' : ` ${days} days later`;
  return `${formatLocal(departs)} to ${formatLocal(arrives)}${later}`;
};

// ----------------------------------------------------------------- days ------

export type DayStyle = 'short' | 'long' | 'weekday' | 'full';
const DAY_STYLE: Record<DayStyle, Intl.DateTimeFormatOptions> = {
  /** 10 May */
  short: { day: 'numeric', month: 'short' },
  /** 10 April */
  long: { day: 'numeric', month: 'long' },
  /** Mon 10 May */
  weekday: { weekday: 'short', day: 'numeric', month: 'short' },
  /** 10 May 2027 */
  full: { day: 'numeric', month: 'short', year: 'numeric' }
};
const dates = new Map<string, Intl.DateTimeFormat>();
const dateFormat = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  const key = JSON.stringify(options);
  let f = dates.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, options);
    dates.set(key, f);
  }
  return f;
};
const write = (value: string, options: Intl.DateTimeFormatOptions): string => {
  const d = parseDate(value);
  return Number.isNaN(d.getTime()) ? value : dateFormat(options).format(d);
};

/** A name inside a line of plain words. One that runs from right to left is set apart with the marks made for it (what
 *  PlaceName does with a tag), so the time behind it stays behind it. */
export const nameInLine = (name: string): string => (/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(name) ? `\u2068${name}\u2069` : name);

/** A day in the reader's own order: "10 May" or "May 10". A value that is not a date comes back as it was. */
export const formatDay = (day: string, style: DayStyle = 'short'): string => write(day, DAY_STYLE[style]);

/** Two days as one phrase: "10 to 16 May", "28 Apr to 4 May". The month is said once when it is the same. */
export const formatSpan = (from: string, to: string): string => {
  if (from === to) return formatDay(from);
  const a = formatDay(from);
  const b = formatDay(to);
  const digits = (day: string) => String(parseDate(day).getDate());
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${a} to ${b}`;
  // "10 May" puts the day first and "May 10" last: the month stays on the side the reader expects it.
  if (a.startsWith(digits(from))) return `${digits(from)} to ${b}`;
  if (b.endsWith(digits(to))) return `${a} to ${digits(to)}`;
  return `${a} to ${b}`;
};

/** The same words with every day kept beside its month ("2 Jul", "Jul 2") when the line breaks. */
export const keepDates = (text: string): string => text.replace(/(\d) (?!to\b)(?=\p{L})/gu, '$1\u00a0').replace(/(\p{Lu}\p{L}+) (?=\d)/gu, '$1\u00a0');

/** "April" for "2027-04" or "04"; `year` adds the year when the value has one. */
export const formatMonth = (month: string, style: 'long' | 'short' = 'long', year = false): string => {
  const m = /^(?:(\d{4})-)?(\d{2})$/.exec(month);
  if (!m) return month;
  return write(`${m[1] ?? '2000'}-${m[2]}-15`, { month: style, ...(year && m[1] ? { year: 'numeric' } : {}) });
};

/** "Lisbon, Porto and Faro". */
export const inWords = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
