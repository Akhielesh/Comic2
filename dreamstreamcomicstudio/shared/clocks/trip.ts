// The time before a trip: how far away it is on the calendar, what is still to do and by when, and which days of it the
// forecast already reaches. A date without a time is a day on the calendar, never midnight in London.
import type { TripCountdownArtifact } from '../../apiTypes.js';
import { listed } from './zones.js';

const DATE = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/;
const noon = (day: string): number => Date.parse(`${day}T12:00:00Z`);
/** The day as it was written: "2026-07-03" out of "2026-07-03T10:45". Null when it is not one. */
export const dayPart = (iso: string | undefined): string | null => {
  const m = DATE.exec(iso ?? '');
  return m && !Number.isNaN(noon(m[1])) ? m[1] : null;
};
/** "10:45", when the start has a time. Midnight sharp is a date somebody wrote as a time. */
export const clockPart = (iso: string | undefined): string | null => {
  const t = DATE.exec(iso ?? '')?.[2];
  return t && t !== '00:00' ? t : null;
};
export const daysBetween = (from: string, to: string): number => Math.round((noon(to) - noon(from)) / 86_400_000);
export const addDays = (day: string, n: number): string => new Date(noon(day) + n * 86_400_000).toISOString().slice(0, 10);

export type TripPhase = 'before' | 'during' | 'after';
export interface TripDays {
  phase: TripPhase;
  start: string;
  /** The last day; the same as the start when nobody said. */
  end: string;
  hasEnd: boolean;
  /** Days until it starts; 0 on the day and after. */
  away: number;
  /** How many days it is long, counting both ends. */
  length: number;
  /** Which day of it today is, from 1; 0 outside. */
  day: number;
}
export const tripDays = (data: Pick<TripCountdownArtifact, 'startDate' | 'endDate'>, today: string): TripDays | null => {
  const start = dayPart(data.startDate);
  if (!start) return null;
  const said = dayPart(data.endDate);
  const end = said && said >= start ? said : start;
  // Without an end the day itself is the trip as far as anyone knows.
  const phase: TripPhase = today < start ? 'before' : today > end ? 'after' : 'during';
  return { phase, start, end, hasEnd: Boolean(said && said >= start), away: Math.max(0, daysBetween(today, start)), length: daysBetween(start, end) + 1, day: phase === 'during' ? daysBetween(start, today) + 1 : 0 };
};

export interface Todo {
  /** Stable across saves: the words, not the place in the list. */
  key: string;
  text: string;
  done: boolean;
  /** The day it has to be done by. */
  by?: string;
  link?: { url: string; title?: string };
  /** Added by the person on this card. */
  own?: boolean;
}
/** What the list says, with what the person ticked and added on top. Two things with the same words are told apart. */
export const todosOf = (list: TripCountdownArtifact['checklist'], ticked: Readonly<Record<string, boolean>> = {}, own: readonly string[] = []): Todo[] => {
  const seen = new Map<string, number>();
  const read = [...(Array.isArray(list) ? list : []).filter((x) => typeof x?.text === 'string' && x.text.trim() !== ''), ...own.map((text) => ({ text, own: true }))] as { text: string; done?: boolean; by?: string; link?: Todo['link']; own?: boolean }[];
  return read.map((x) => {
    const text = x.text.trim();
    const n = seen.get(text) ?? 0;
    seen.set(text, n + 1);
    const key = n ? `${text}#${n + 1}` : text;
    const by = dayPart(x.by);
    return { key, text, done: ticked[key] ?? x.done === true, ...(by ? { by } : {}), ...(x.link?.url ? { link: x.link } : {}), ...(x.own ? { own: true } : {}) };
  });
};
/** What is open, the most pressing first: with a day before without, then as it was written. */
export const openTodos = (todos: readonly Todo[]): Todo[] =>
  todos
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => !t.done)
    .sort((a, b) => (a.t.by ?? '9999').localeCompare(b.t.by ?? '9999') || a.i - b.i)
    .map(({ t }) => t);

/** The forecast days that fall into the trip. */
export const tripForecast = <T extends { date: string }>(daily: readonly T[] | undefined, trip: TripDays, today: string): T[] => (daily ?? []).filter((d) => d.date >= trip.start && d.date <= trip.end && d.date >= today);

// ------------------------------------------------------------------ words ------

export interface TripSay {
  /** "today", "tomorrow", "Saturday", "Sat 24 Oct". */
  day(day: string, today: string): string;
}
/** "today", "tomorrow", "in 12 days", "in 9 weeks", "in 7 months". */
export const awayWords = (days: number): string => {
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days < 60) return `in ${days} days`;
  return days < 150 ? `in ${Math.round(days / 7)} weeks` : `in ${Math.round(days / 30.4)} months`;
};
const lower = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s).replace(/[.\s]+$/, '');

/** When something is due, seen from today. */
export const dueWords = (by: string, today: string, say: TripSay): string => {
  const left = daysBetween(today, by);
  if (left < 0) return `was due ${left === -1 ? 'yesterday' : say.day(by, today)}`;
  return left === 0 ? 'due today' : left === 1 ? 'due tomorrow' : `by ${say.day(by, today)}`;
};

/** The one or two sentences a glance is for: when it is, and what is left before it. */
export const tripWords = (place: string, trip: TripDays, todos: readonly Todo[], today: string, say: TripSay): { lead: string; rest: string } => {
  const open = openTodos(todos);
  const next = open[0];
  if (trip.phase === 'after') return { lead: `${place} is over. It ended ${trip.end === addDays(today, -1) ? 'yesterday' : `on ${say.day(trip.end, today)}`}.`, rest: '' };
  if (trip.phase === 'during') {
    const last = trip.day === trip.length;
    return {
      lead: !trip.hasEnd ? `${place} starts today.` : last ? `Last day in ${place}.` : `Day ${trip.day} of ${trip.length} in ${place}.`,
      rest: [trip.hasEnd && !last ? `The last day is ${say.day(trip.end, today)}.` : '', open.length ? `Still open: ${listed(open.slice(0, 2).map((t) => lower(t.text)))}${open.length > 2 ? ` and ${open.length - 2} more` : ''}.` : ''].filter(Boolean).join(' ')
    };
  }
  const lead = `${place} is ${awayWords(trip.away)}.`;
  if (!todos.length) return { lead, rest: '' };
  if (!next) return { lead, rest: todos.length === 1 ? 'The one thing on the list is done.' : `All ${todos.length} things on the list are done.` };
  const late = open.filter((t) => t.by && t.by < today).length;
  const left = open.length === todos.length ? (open.length === 1 ? 'One thing to do' : `${open.length} things to do`) : `${open.length} of ${todos.length} things left`;
  return { lead, rest: `${left}${late ? `, ${late} late` : ''}. ${open.length === 1 && todos.length > 1 ? 'Last' : 'First'}: ${lower(next.text)}${next.by ? `, ${dueWords(next.by, today, say)}` : ''}.` };
};
