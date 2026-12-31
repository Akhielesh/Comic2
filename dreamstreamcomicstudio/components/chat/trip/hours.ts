// Opening hours on the days somebody is really there, in words.
//
// The reading itself is in shared/trip/openingHours.ts, the same one the server plans with, so a card and a plan never
// disagree about a day. Where it gives null, the card shows the words as they were published.
import { openInWeek, readOpenWeek, type OpenSpan, type OpenWeek } from '../../../shared/trip/openingHours';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { addDays, eventsFor } from '../../../shared/trip/when';
import { formatClock, formatDay } from './format';

export type Span = OpenSpan;
export type OpeningWeek = OpenWeek;
/** The week a published text describes, or null when it says more than days and times. */
export const parseHours = readOpenWeek;

export interface DayHours {
  day: string;
  spans: Span[];
  /** The name of the public holiday on this day. */
  holiday?: string;
  /** True on a holiday the source says nothing about: the weekday's hours may not hold. */
  unsure?: true;
}
export interface HoursView {
  /** The simple form could be read. */
  days: DayHours[];
  /** One plain sentence about these days. */
  text: string;
  /** Closed on at least one of the days. */
  closed: DayHours[];
}

export const formatSpans = (spans: readonly Span[]): string =>
  !spans.length ? 'closed' : spans.length === 1 && spans[0].to - spans[0].from >= 1440 ? 'all day' : spans.map((s) => `${formatClock(s.from)} to ${s.to === 1440 ? 'midnight' : formatClock(s.to)}`).join(' and ');

const listOf = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Published hours, read for the days of a stay. Null when the text is not one of the simple forms. */
export const hoursOn = (raw: string | undefined, stay: TripWhen, board: Pick<TripBoardData, 'events'>, placeKey?: string): HoursView | null => {
  const week = parseHours(raw);
  if (!week) return null;
  const holidays = eventsFor(board.events, stay).filter((e) => e.kind === 'holiday' && (!e.placeKey || !placeKey || e.placeKey === placeKey));
  const days = Array.from({ length: stay.nights + 1 }, (_, i): DayHours => {
    const day = addDays(stay.start, i);
    const holiday = holidays.find((h) => h.on.from <= day && h.on.to >= day);
    return { day, ...openInWeek(week, day, !!holiday), ...(holiday ? { holiday: holiday.name } : {}) };
  });
  const open = days.filter((d) => d.spans.length);
  const closed = days.filter((d) => !d.spans.length);

  // The same hours are said once, for the days they hold.
  const groups = new Map<string, DayHours[]>();
  for (const d of open) {
    const key = formatSpans(d.spans);
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const names = (list: DayHours[]) => listOf(list.map((d) => formatDay(d.day, 'weekday')));
  const one = [...groups.keys()][0];
  let text: string;
  if (!open.length) text = days.length === 1 ? 'Closed on your day here' : 'Closed on all your days here';
  else if (groups.size === 1) {
    if (!closed.length) text = `Open every day you are here, ${one}`;
    else if (closed.length <= open.length) text = `Closed ${names(closed)}. Other days ${one}`;
    else text = `Open only ${names(open)}, ${one}`;
  } else {
    const parts = [...groups].sort((a, b) => b[1].length - a[1].length).map(([hours, list], i) => (i === 0 && list.length > 2 ? `most days ${hours}` : `${names(list)} ${hours}`));
    text = sentence(parts.join('; ')) + (closed.length ? `. Closed ${names(closed)}` : '');
  }
  const unsure = days.filter((d) => d.unsure && d.spans.length);
  if (unsure.length) text += `. ${listOf(unsure.map((d) => `${formatDay(d.day, 'weekday')} is ${d.holiday}`))}, so check that day`;
  return { days, closed, text };
};

/** "Mon to Fri 8 AM to 10 PM, Sat 10 AM to 4 PM. Closed Sun", or null when the text is not one of the simple forms. */
export const weekWords = (raw: string | undefined): string | null => {
  const week = parseHours(raw);
  if (!week) return null;
  // 1 January 2024 was a Monday.
  const names = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' });
  const name = (i: number) => names.format(new Date(Date.UTC(2024, 0, 1 + i)));
  const runs: { from: number; to: number; hours: string }[] = [];
  week.days.forEach((spans, i) => {
    const hours = formatSpans(spans);
    const last = runs[runs.length - 1];
    if (last && last.hours === hours) last.to = i;
    else runs.push({ from: i, to: i, hours });
  });
  const days = (r: { from: number; to: number }) => (r.from === r.to ? name(r.from) : r.to === r.from + 1 ? `${name(r.from)} and ${name(r.to)}` : `${name(r.from)} to ${name(r.to)}`);
  const open = runs.filter((r) => r.hours !== 'closed');
  const shut = runs.filter((r) => r.hours === 'closed');
  if (!open.length) return null;
  if (runs.length === 1) return `Every day ${open[0].hours}`;
  return `${open.map((r) => `${days(r)} ${r.hours}`).join(', ')}${shut.length ? `. Closed ${listOf(shut.map(days))}` : ''}`;
};
