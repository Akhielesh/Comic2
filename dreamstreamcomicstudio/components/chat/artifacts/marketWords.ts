// How a market figure reads: its price with the right sign and decimals, its change, and its stamp in words. Pure, so
// every finance card says the same thing the same way.
import type { DataStamp } from '../../../apiTypes';
import { formatPercent, formatSigned } from './kit/format';
import { BEAR, BULL, NEUTRAL } from './kit/theme';
import { parseDate } from './kit/timeAxis';

const isDay = (at: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(at);
const DAY_MS = 86_400_000;

/** Whole days from today to a day, by the calendar where the reader is. NaN when it is not a date. */
export const daysFromToday = (at: string, now = Date.now()): number => {
  const d = parseDate(at);
  const today = new Date(now);
  return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / DAY_MS);
};

const ownYear = (d: Date, now: number): boolean => d.getFullYear() === new Date(now).getFullYear();

/** "Dec 29", with the year when it is another one. */
export const dayText = (at: string, now = Date.now()): string => {
  const d = parseDate(at);
  if (Number.isNaN(d.getTime())) return '';
  // The turn of the year is not another year to say: last week is last week.
  const near = Math.abs(d.getTime() - now) < 45 * DAY_MS;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(near || ownYear(d, now) ? {} : { year: 'numeric' }) });
};

const clockText = (d: Date): string => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** "3:42 PM" today, "Dec 29, 3:42 PM" on another day, "Dec 29" when only the day is known. */
export const whenText = (at: string | undefined, now = Date.now()): string => {
  if (!at) return '';
  const d = parseDate(at);
  if (Number.isNaN(d.getTime())) return '';
  if (isDay(at)) return dayText(at, now);
  return daysFromToday(at, now) === 0 ? clockText(d) : `${dayText(at, now)}, ${clockText(d)}`;
};

/** How long after it was read a price may still be called live, or "15 minutes late". Later it is a price and its time. */
export const FRESH_FOR_MS = 5 * 60_000;

/** When the words of a stamp stop being true, or null when they stay true. */
export const staleAt = (stamp: DataStamp | undefined): number | null => {
  if (!stamp?.at || (stamp.timing !== 'live' && stamp.timing !== 'delayed')) return null;
  const at = Date.parse(stamp.at);
  return Number.isFinite(at) ? at + (stamp.delayMin ?? 0) * 60_000 + FRESH_FOR_MS : null;
};

const late = (min: number): string => (min < 90 ? `${min} min` : `${Math.round(min / 60)} h`);

/** The time of a figure and whether it is live, late, the last one of a closed market, a daily one, or an older one. */
export const stampWords = (stamp: DataStamp | undefined, now = Date.now()): string => {
  if (!stamp) return '';
  const when = whenText(stamp.at, now);
  const stale = staleAt(stamp);
  const fresh = stale !== null && now < stale;
  const say = (how: string): string => (when ? `${how}, ${when}` : how);
  if (stamp.timing === 'live' && fresh) return say('Live');
  if (stamp.timing === 'delayed' && fresh && stamp.delayMin) return say(`Delayed ${late(stamp.delayMin)}`);
  if (stamp.timing === 'close') return when ? `Market closed, last price ${when}` : 'Market closed, last price';
  if (stamp.timing === 'daily') return say('Daily figure');
  if (stamp.timing === 'kept') return say('Last known');
  // A price that is no longer fresh, or a list and when it was read.
  if (stamp.timing === 'live' || stamp.timing === 'delayed') return when ? `Price at ${when}` : '';
  return when ? `As of ${when}` : '';
};

const isIndex = (symbol?: string): boolean => /^\^/.test(symbol ?? '');
/** Yahoo's Treasury yield symbols: their "price" is a percentage. */
export const isYield = (symbol?: string): boolean => /^\^(TNX|TYX|FVX|IRX)$/i.test(symbol ?? '');
const isPair = (symbol?: string): boolean => /=X$/i.test(symbol ?? '');

const number = (n: number, min: number, max: number): string => n.toLocaleString(undefined, { minimumFractionDigits: min, maximumFractionDigits: max });

/** How many decimals a price needs: enough for a coin worth a fraction of a cent, none for a five-figure index. */
const decimalsOf = (n: number): [number, number] => {
  const size = Math.abs(n);
  if (size >= 10_000) return [0, 0];
  if (size >= 1 || size === 0) return [2, 2];
  return [2, Math.min(12, Math.max(2, 3 - Math.floor(Math.log10(size))))];
};

/**
 * A price as people write it: "$187.10", "¥2,841", "CA$12.30", "$0.00001234". An index has points and no currency, a
 * currency pair is a rate, a Treasury symbol is a percentage.
 */
export const quoteText = (n: number | undefined, currency = 'USD', symbol?: string): string => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  if (isYield(symbol)) return `${number(n, 2, 2)}%`;
  if (isPair(symbol)) return Math.abs(n) >= 20 ? number(n, 2, 2) : number(n, 4, 4);
  const [min, max] = decimalsOf(n);
  if (isIndex(symbol)) return number(n, min, max);
  const whole = currency === 'JPY' || currency === 'KRW';
  try {
    return n.toLocaleString(undefined, { style: 'currency', currency, minimumFractionDigits: whole && Math.abs(n) >= 1 ? 0 : min, maximumFractionDigits: whole && Math.abs(n) >= 1 ? 0 : max });
  } catch {
    return `${number(n, min, max)} ${currency}`;
  }
};

/** A day's move in its own words: a percentage, or points when the figure is a percentage itself. */
export const dayMove = (symbol: string | undefined, change: number | undefined, percent: number | undefined, digits = 2): string => {
  if (isYield(symbol)) return typeof change === 'number' && Number.isFinite(change) ? `${formatSigned(change, 2)} points` : '';
  return typeof percent === 'number' && Number.isFinite(percent) ? formatPercent(percent, digits) : '';
};

/** The ink of a move. The sign is always written too. */
export const moveInk = (n: number | undefined): string => (typeof n === 'number' && n > 0 ? BULL : typeof n === 'number' && n < 0 ? BEAR : NEUTRAL);

/** "a", "a and b", "a, b and c". */
export const namesText = (names: readonly string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
