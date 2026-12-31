// Days and clock times in the place's own calendar, whatever zone the reader or the server is in.
import { DAY_MS, HOUR_MS } from './frame.js';

const makers = new Map<string, Intl.DateTimeFormat>();
const parts = (ms: number, tz: string): Record<string, string> => {
  let f = makers.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    makers.set(tz, f);
  }
  return Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, p.value]));
};

export const isZone = (tz: string): boolean => {
  try {
    parts(0, tz);
    return true;
  } catch {
    return false;
  }
};

/** The day it is there, YYYY-MM-DD. */
export const dayThere = (ms: number, tz: string): string => {
  const p = parts(ms, tz);
  return `${p.year}-${p.month}-${p.day}`;
};
/** The time it is there, 19:40. */
export const clock24 = (ms: number, tz: string): string => {
  const p = parts(Math.round(ms / 60_000) * 60_000, tz);
  return `${p.hour}:${p.minute}`;
};

const ahead = (ms: number, tz: string): number => {
  const p = parts(ms, tz);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
};

/** The moment a clock there shows this day and time. In the hour a clock change skips, the moment just after it. */
export const momentThere = (day: string, time: string, tz: string): number => {
  const wall = Date.parse(`${day}T${time.length === 5 ? time : '00:00'}:00Z`);
  const first = wall - ahead(wall, tz);
  return wall - ahead(first, tz);
};

export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
export const plusDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The clock time in the reader's own way of writing it: 7:40 PM or 19:40. */
export const clockFor = (tz: string, locale?: string): ((ms: number) => string) => {
  const f = new Intl.DateTimeFormat(locale, { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  return (ms) => f.format(Math.round(ms / 60_000) * 60_000);
};
export const dayFor = (tz: string, locale?: string, year = false): ((ms: number) => string) => {
  const f = new Intl.DateTimeFormat(locale, { timeZone: tz, day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
  return (ms) => f.format(ms);
};
export const hoursBetween = (a: number, b: number): number => (b - a) / HOUR_MS;
