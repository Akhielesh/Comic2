// A plan that is only proposed, held against the day it would stand in: what it lies on, what is around it, where it
// would fit instead, and what would change about a plan that is there already.
import type { CalendarEventDraftArtifact, CalendarEventView } from '../../../../apiTypes';
import { zonedToUtc } from '../../../../shared/freeTime';
import { barsOn, clashesIn, counts, minuteOn, plansOn, readPlans, startOfDay, timesOf, type Bar, type Clash, type Plan } from './model';

type DraftEvent = CalendarEventDraftArtifact['event'];
const WALL_TIME = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::\d\d(?:\.\d+)?)?$/;
const HOUR = 3_600_000;

/** The moment a time names, as the calendar will take it: without an offset it is a time in the event's own zone. */
const moment = (iso: string | undefined, zone: string | undefined): string | undefined => {
  const wall = iso && zone ? WALL_TIME.exec(iso) : null;
  if (!wall || !zone) return iso;
  const [y, m, d, hh, mm] = wall.slice(1).map(Number);
  try {
    return new Date(zonedToUtc(y, m, d, hh, mm, zone)).toISOString();
  } catch {
    return iso;
  }
};

/** The draft as the calendar would show it once it is saved: an hour long when no end was said. */
export const draftView = (e: DraftEvent, id: string, before?: CalendarEventView): CalendarEventView => {
  const allDay = e.allDay ?? before?.allDay ?? false;
  const start = moment(e.start, e.timeZone) ?? before?.start ?? undefined;
  const from = Date.parse(start ?? '');
  const end = moment(e.end, e.timeZone) ?? (e.start && !allDay && Number.isFinite(from) ? new Date(from + HOUR).toISOString() : e.start ? undefined : before?.end ?? undefined);
  return {
    ...before,
    id, title: e.title || before?.title || 'Event', start, end, allDay,
    location: e.location ?? before?.location, description: e.description ?? before?.description,
    ...(e.attendees ? { attendees: [...(before?.attendees ?? []).filter((a) => a.self), ...e.attendees.map((email) => before?.attendees?.find((a) => a.email?.toLowerCase() === email.toLowerCase()) ?? { email })] } : {}),
    responseStatus: 'accepted', status: 'confirmed', free: undefined
  };
};
export const draftPlan = (e: DraftEvent, id: string, before?: CalendarEventView): Plan | null => readPlans([draftView(e, id, before)])[0] ?? null;

export interface Around {
  clashes: Clash[];
  /** What ends last before it and begins first after it, on the same day. */
  before?: Plan;
  after?: Plan;
}
/** `others` never holds the plan itself. */
export const aroundPlan = (plan: Plan, others: readonly Plan[]): Around => {
  const day = plansOn(others, startOfDay(plan.start)).timed.filter(counts);
  if (plan.allDay) return { clashes: [] };
  return {
    clashes: clashesIn([...others.filter((o) => o.end > plan.start && o.start < plan.end), plan].sort((a, b) => a.start - b.start)).filter((c) => c.a === plan || c.b === plan),
    before: day.filter((o) => o.end <= plan.start).sort((a, b) => b.end - a.end)[0],
    after: day.filter((o) => o.start >= plan.end).sort((a, b) => a.start - b.start)[0]
  };
};

/** The starts nearest to the plan's own where it would fit that day, between 8 and 20, never in the past. */
export const fitsAt = (plan: Plan, others: readonly Plan[], now: number, most = 3): number[] => {
  const day = startOfDay(plan.start);
  const long = (plan.end - plan.start) / 60_000;
  const taken = plansOn(others, day).timed.filter(counts).map((o) => [minuteOn(o.start, day), minuteOn(o.end, day)]);
  const wanted = minuteOn(plan.start, day);
  const first = Math.max(8 * 60, now > day ? Math.ceil((minuteOn(now, day) + 1) / 15) * 15 : 0);
  const out: number[] = [];
  for (let at = first; at + long <= 20 * 60; at += 15) if (at !== wanted && taken.every(([a, b]) => at + long <= a || at >= b)) out.push(at);
  const near = out.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted));
  // Three starts a quarter of an hour apart are one choice, not three.
  const kept: number[] = [];
  for (const at of near) if (kept.length < most && kept.every((k) => Math.abs(k - at) >= Math.min(60, long))) kept.push(at);
  return kept.sort((a, b) => a - b).map((at) => new Date(new Date(day).setHours(0, at, 0, 0)).getTime());
};

/** The bars of a day with the proposed plans among the others. */
export const barsWith = (others: readonly Plan[], drafts: readonly Plan[], day: number, ways: Readonly<Record<string, number>>): Bar[] => {
  const mine = new Set(drafts.map((d) => d.id));
  return barsOn([...others, ...drafts].sort((a, b) => a.start - b.start || a.end - b.end), day, ways).map((b) => (mine.has(b.id) ? { ...b, fresh: true } : b));
};

export interface Change {
  what: 'Name' | 'When' | 'Where' | 'Notes' | 'Guests';
  was?: string;
  now: string;
}
const whenWords = (p: Plan): string => `${new Date(p.start).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}, ${p.allDay ? 'all day' : timesOf(p)}`;
/** What a saved change would do to the plan that is there. What stays the same is left out. */
export const changesOf = (e: DraftEvent, before?: CalendarEventView): Change[] => {
  const was = before ? readPlans([{ ...before, status: 'confirmed' }])[0] : undefined;
  const next = draftPlan(e, 'next', before);
  const out: Change[] = [];
  const add = (what: Change['what'], now: string | undefined, old: string | undefined) => {
    if (now !== undefined && now.trim() !== (old ?? '').trim()) out.push({ what, now: now.trim() || 'Taken out', ...(old?.trim() ? { was: old.trim() } : {}) });
  };
  add('Name', e.title || undefined, before?.title);
  if (e.start && next) add('When', whenWords(next), was ? whenWords(was) : undefined);
  add('Where', e.location, before?.location ?? undefined);
  add('Notes', e.description?.slice(0, 600), before?.description?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 600));
  if (e.attendees) {
    const old = (before?.attendees ?? []).filter((a) => !a.self && a.email).map((a) => a.email!.toLowerCase());
    const now = e.attendees.map((a) => a.toLowerCase());
    if (old.join() !== now.join()) {
      const joins = now.filter((a) => !old.includes(a));
      const leaves = old.filter((a) => !now.includes(a) && !(before?.attendees ?? []).some((b) => b.self && b.email?.toLowerCase() === a));
      const said = [joins.length ? `${joins.join(', ')} ${joins.length === 1 ? 'is' : 'are'} invited` : '', before && leaves.length ? `${leaves.join(', ')} ${leaves.length === 1 ? 'is' : 'are'} taken off` : ''].filter(Boolean).join('. ');
      if (said) out.push({ what: 'Guests', now: said });
    }
  }
  return out;
};
