// "Save my picks to my trip": what was picked on a researched trip board, written into the person's own trip.
//
// Every row it writes has an id made from what the row is about, so pressing the button again changes those rows and
// never adds them twice. What the person booked, timed, priced or moved by hand is theirs from then on.
import type { TripBoardData, TripDay, TripLeg, TripMode, TripWhen } from '../../trip/types.js';
import { addDays, bedWhen, convert, endOf, legWhen, nightless, onTheirWays, plannedDays, stopWhen } from '../../trip/when.js';
import { daysBetween } from './dates.js';
import { sameValue } from './rows.js';
import { bySchedule } from './trip.js';
import { findMarks, savedView, tripItems, tripPlaces } from './tripBoard.js';
import type { StopKind, TripBoardSaved, TripData, TripPlanned, TripStop } from './types.js';

const plain = (s: string): string => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const own = (tripId: string) => `tb|${tripId}|`;

const KIND: Partial<Record<TripMode, StopKind>> = { flight: 'flight', train: 'train' };
/** Ways of travelling that sell a seat. */
const SEAT: ReadonlySet<TripMode> = new Set<TripMode>(['flight', 'train', 'bus', 'shuttle', 'ferry']);

/** The days at a stop, the same ones the board shows and its links open on. Null when the trip is too short for it. */
const daysAt = (b: TripBoardData, placeKey: string, when: TripWhen, days: readonly TripDay[]): TripWhen | null => {
  const { stops } = b.brief;
  if (nightless(b.brief, placeKey, when) === 'short') return null;
  const own = stopWhen(b.brief, placeKey, when);
  if (stops.length < 2 || !stops.some((s) => s.nights === undefined)) return own;
  // Nobody said how long each stop is: the day plan may know the first day there, and no last day is made up.
  const first = Math.min(...days.filter((x) => x.placeKey === placeKey).map((x) => x.n));
  return { start: Number.isFinite(first) ? addDays(when.start, first - 1) : own.start, nights: 0 };
};

/** The day of a journey: where the day plan has it, else the day its links open on. */
const legDay = (b: TripBoardData, leg: TripLeg, when: TripWhen, days: readonly TripDay[]): string => {
  const planned = days.find((d) => d.items.some((i) => i.ref === leg.key || leg.options.some((o) => o.key === i.ref)))?.n;
  return planned ? addDays(when.start, planned - 1) : legWhen(b.brief, leg, when).start;
};

/** The stops the board would write for these dates, and the picks in towns the dates have no night or no day for. */
const wantedStops = (d: TripBoardSaved, b: TripBoardData, when: TripWhen): { stops: TripStop[]; left: string[]; /** The id a row had before a flight was known by its number. */ old: Map<string, string> } => {
  const { picked, hidden } = findMarks(d, b);
  // The plan as the page has it: with the way they take to each town now.
  const { days } = plannedDays(b, when, picked, hidden);
  const items = tripItems(b);
  const last = when.nights + 1;
  const left: string[] = [];
  const day = (n: number) => addDays(when.start, Math.min(Math.max(1, n), last) - 1);
  const known = b.brief.stops.length < 2 || !b.brief.stops.some((s) => s.nights === undefined);
  const place = (key: string | undefined, area?: string) => {
    const name = b.brief.stops.find((s) => s.key === key)?.name;
    return area && name && plain(area) !== plain(name) ? `${area}, ${name}` : (name ?? area);
  };
  const out: TripStop[] = [];
  const done = new Set<string>();
  const old = new Map<string, string>();
  const put = (key: string, stop: Omit<TripStop, 'id'>) => {
    if (done.has(key)) return;
    done.add(key);
    const item = items.get(key);
    const id = `${own(b.tripId)}${item?.what ?? key}`;
    if (item?.old) old.set(`${own(b.tripId)}${item.old}`, id);
    out.push({ id, ...stop });
  };

  for (const leg of b.legs) {
    // Nobody goes to a town the trip is too short for, so there is nothing to book on the way there.
    const past = [leg.from, leg.to].some((key) => nightless(b.brief, key, when) === 'short');
    for (const o of leg.options.filter((x) => picked.has(x.key))) {
      const route = `${leg.fromName} to ${leg.toName}`;
      if (past) {
        done.add(o.key);
        left.push(`${o.name}, ${route}`);
        continue;
      }
      put(o.key, {
        date: legDay(b, leg, when, days), kind: KIND[o.mode] ?? 'other',
        title: leg.kind === 'local' ? `${o.name}, getting around ${place(leg.from) ?? leg.fromName}` : `${o.name}, ${route}`,
        ...(SEAT.has(o.mode) && leg.kind !== 'local' ? { toBook: true } : {})
      });
      if (leg.kind !== 'local') done.add(leg.key);
    }
  }
  for (const s of b.stays.filter((x) => picked.has(x.key))) {
    // Whoever lands before dawn checks in the day before.
    const own = daysAt(b, s.placeKey, bedWhen(when), days);
    if (!own || (known && !own.nights)) {
      done.add(s.key);
      left.push(s.name);
      continue;
    }
    put(s.key, { date: own.start, ...(own.nights ? { endDate: endOf(own) } : {}), kind: 'stay', title: s.name, place: place(s.placeKey, s.area), toBook: true });
  }
  const sight = new Map(b.sights.map((s) => [s.key, s]));
  const food = new Map(b.food.map((f) => [f.key, f]));
  const see = (key: string, date: string): boolean => {
    const s = sight.get(key);
    const f = food.get(key);
    if (s) put(key, { date, kind: 'see', title: s.name, place: place(s.placeKey), ...(s.bookAhead && picked.has(key) ? { toBook: true } : {}) });
    if (f) put(key, { date, kind: 'food', title: f.name, place: place(f.placeKey, f.area) });
    return !!s || !!f;
  };
  for (const x of days) {
    for (const i of x.items) {
      if (i.kind === 'tip' || i.kind === 'free' || i.kind === 'stay' || hidden.has(i.key) || (i.ref && (hidden.has(i.ref) || done.has(i.ref)))) continue;
      if (i.ref && see(i.ref, day(x.n))) continue;
      const leg = i.kind === 'travel' ? b.legs.find((l) => l.key === i.ref) : undefined;
      if (leg && leg.options.some((o) => done.has(o.key))) continue;
      const modes = new Set(leg?.options.map((o) => o.mode));
      // Nothing picked, but every way there sells seats: it still has to be booked, and saying nothing would look like it was.
      const seat = !!leg && leg.kind !== 'local' && modes.size > 0 && [...modes].every((m) => SEAT.has(m));
      const kind: StopKind = i.kind === 'food' ? 'food' : i.kind === 'sight' ? 'see' : modes.size === 1 ? (KIND[[...modes][0]] ?? 'other') : 'other';
      put(i.key, { date: day(x.n), kind, title: i.title, ...(i.kind === 'travel' ? {} : { place: place(x.placeKey) }), ...(seat ? { toBook: true } : {}) });
    }
  }
  // Picked, and not on any day of the plan: the first day there, until the person moves it.
  for (const key of picked) {
    const item = done.has(key) ? undefined : sight.get(key) ?? food.get(key);
    const own = item && daysAt(b, item.placeKey, when, days);
    if (own) see(key, own.start);
    else if (item) left.push(item.name);
  }
  return { stops: out.map((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as unknown as TripStop), left, old };
};

/** The person wrote something on it: a code, a time, a price, a tick, or that it is booked. */
const touched = (s: TripStop): boolean => !!(s.ref || s.time || s.cost || s.done) || s.toBook === false;

/** Something of their own already covers it. */
const covered = (theirs: TripStop[], s: TripStop): boolean =>
  theirs.some((t) => {
    if (plain(t.title) === plain(s.title)) return true;
    if (s.kind === 'stay') return t.kind === 'stay' && t.date < (s.endDate ?? addDays(s.date, 1)) && (t.endDate ?? addDays(t.date, 1)) > s.date;
    return (s.kind === 'flight' || s.kind === 'train') && t.kind === s.kind && t.date === s.date;
  });

export interface PicksSaved {
  data: TripData;
  /** New on the trip. */
  added: { toBook: number; plans: number; costs: number };
  /** Moved to the board's new dates, or no longer picked and never booked. */
  moved: number;
  removed: number;
  /** Picks that were not written, because these dates have no night there or never reach the town. */
  left: string[];
  /** Nothing differs from what the trip already had. */
  same: boolean;
}

const daysIn = (s: Pick<TripStop, 'date' | 'endDate'>): string => (s.endDate ? `${s.date}/${s.endDate}` : s.date);
/** Ways to get there a trip that was written before its days were kept may have been counted with. */
const LANDINGS: readonly Pick<TripWhen, 'lands' | 'early'>[] = [{}, { lands: 1 }, { lands: 1, early: true }, { lands: 2 }, { lands: 2, early: true }];

/** The person's trip with the picks, the plan and the estimates of a trip board written into it. */
export const picksToTrip = (d: TripBoardSaved, b: TripBoardData, trip: TripData): PicksSaved => {
  const { view } = savedView(d, b);
  const { when, budget: cost } = view;
  const mark = own(b.tripId);
  const { stops: wanted, left, old } = wantedStops(d, b, when);
  const from = trip.fromBoard?.tripId === b.tripId ? trip.fromBoard : undefined;
  const known = new Set(trip.stops.map((s) => s.id));
  /** The rows as the trip has them, a flight by its number. */
  const rows = trip.stops.map((s) => (old.has(s.id) && !known.has(old.get(s.id)!) ? { ...s, id: old.get(s.id)! } : s));
  // The days the board wrote then. An older trip does not have them: then whichever day the flight picked at that time landed on.
  const then = new Map<string, string[]>();
  if (from) {
    for (const [id, days] of Object.entries(from.dates ?? {})) then.set(old.get(id) ?? id, [days]);
    const plain = { start: from.start, nights: Math.max(1, daysBetween(from.start, from.end)) };
    const { picked, hidden } = findMarks(d, b);
    for (const at of from.dates ? [] : [...LANDINGS.map((x) => ({ ...plain, ...x })), onTheirWays(b, plain, picked, hidden).when]) {
      for (const s of wantedStops(d, b, at).stops) then.set(s.id, [...(then.get(s.id) ?? []), daysIn(s)]);
    }
  }
  const byId = new Map(wanted.map((s) => [s.id, s]));
  const theirs = rows.filter((s) => !s.id.startsWith(mark));
  let moved = 0;
  let removed = 0;
  const kept = rows.flatMap((s): TripStop[] => {
    if (!s.id.startsWith(mark)) return [s];
    const next = byId.get(s.id);
    if (!next) {
      if (touched(s)) return [s];
      removed += 1;
      return [];
    }
    const was = then.get(s.id);
    // Booked, or moved by hand: the date is theirs.
    if (s.ref || s.toBook === false || (was && !was.includes(daysIn(s)))) return [s];
    if (next.date === s.date && next.endDate === s.endDate) return [s];
    moved += 1;
    const { endDate: _old, ...rest } = s;
    return [{ ...rest, date: next.date, ...(next.endDate ? { endDate: next.endDate } : {}) }];
  });
  const here = new Set(kept.map((s) => s.id));
  const fresh = wanted.filter((s) => !here.has(s.id) && !covered(theirs, s));

  const written = new Set([...here, ...fresh.map((s) => s.id)]);

  const planned: TripPlanned[] = (cost?.lines ?? []).map((l) => ({
    id: `${mark}cost:${plain(l.label)}`, label: l.label, low: Math.round(l.low), high: Math.round(l.high), currency: cost!.currency,
    // Written down, it is the price of the day the trip was researched.
    basis: l.basis === 'live' ? 'seen' : l.basis, ...(l.how ? { how: l.how } : {})
  }));
  const wasPlanned = trip.planned ?? [];
  const limit = b.brief.budget;
  const people = b.brief.adults + (b.brief.children ?? 0);
  const budget = limit ? convert(limit.amount * (limit.per === 'person' ? people : 1), limit.currency, trip.homeCurrency, b.rates) : null;
  const first = b.brief.stops[0];
  // The dates follow the board while they are still the ones it wrote.
  const follow = !trip.start || !trip.end || (!!from && trip.start === from.start && trip.end === from.end);
  const span = { start: when.start, end: endOf(when) };
  const data: TripData = {
    ...trip,
    destination: trip.destination || tripPlaces(b.brief),
    ...(!trip.country && first?.country ? { country: first.country } : {}),
    ...(follow ? span : {}),
    ...(trip.travellers === undefined ? { travellers: people } : {}),
    ...(!trip.localCurrency && first?.currency && first.currency !== trip.homeCurrency ? { localCurrency: first.currency } : {}),
    ...(trip.budget === undefined && budget !== null ? { budget: Math.round(budget) } : {}),
    stops: [...kept, ...fresh].sort(bySchedule),
    planned: [...wasPlanned.filter((p) => !p.id.startsWith(mark)), ...planned],
    fromBoard: { tripId: b.tripId, ...span, dates: Object.fromEntries(wanted.filter((s) => written.has(s.id)).map((s) => [s.id, daysIn(s)])) }
  };
  const had = new Set(wasPlanned.map((p) => p.id));
  // The days it was written with say nothing new to anybody.
  const bare = (t: TripData) => ({ ...t, fromBoard: t.fromBoard && { ...t.fromBoard, dates: undefined }, planned: (t.planned ?? []).map(({ updatedAt: _u, ...p }) => p) });
  return {
    data,
    added: { toBook: fresh.filter((s) => s.toBook).length, plans: fresh.filter((s) => !s.toBook).length, costs: planned.filter((p) => !had.has(p.id)).length },
    moved,
    removed,
    left,
    same: sameValue(bare(data), bare(trip))
  };
};

/** "3 to book, 5 plans and 3 cost estimates". Empty when nothing new was added. */
export const savedWords = ({ added, moved, removed }: Pick<PicksSaved, 'added' | 'moved' | 'removed'>): string => {
  const parts = [
    added.toBook && `${added.toBook} to book`,
    added.plans && `${added.plans} ${added.plans === 1 ? 'plan' : 'plans'}`,
    added.costs && `${added.costs} cost ${added.costs === 1 ? 'estimate' : 'estimates'}`,
    moved && `${moved} moved to the new dates`,
    removed && `${removed} taken off`
  ].filter((x): x is string => !!x);
  return parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
};
