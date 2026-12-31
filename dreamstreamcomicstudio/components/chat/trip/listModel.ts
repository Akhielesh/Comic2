// What the lists of the Trip Board work out before they draw: which days belong to which stop, the dates a link opens
// on, how far ahead to book, how ways of travelling compare, and the order of a list. All pure, all from the board.
import type { DietMatch, TripBasis, TripBoardData, TripBrief, TripFood, TripGap, TripLead, TripLeg, TripLink, TripMode, TripNote, TripOption, TripPlace, TripPoint, TripPrice, TripRate, TripRating, TripSectionKey, TripSight, TripStay, TripWhen } from '../../../shared/trip/types';
import { addDays, bedWhen, clampWhen, convert, dayOnTrip, daysBetween, endOf, fareFits, fillLink, legWhen, nightless, plannedDays, stopWhen, tripKind, type TripView } from '../../../shared/trip/when';
import { legBefore, missingOut, sameFlight, soldWith, wayTaken } from '../../../shared/trip/way';
import { openInMapsUrl } from '../../../services/basemap';
import { distanceKm, isPlace } from '../map/geo';
import { formatDay, formatLocal, formatMinutes, formatMoney, formatMonth, formatRange, formatSpan, inWords, isQuoted } from './format';
import { nightsWords } from './railModel';

export { matchWords } from './dietTags';

// ---------------------------------------------------------------- stops ------

/** Said where the first night is booked, while nothing says for certain which day they land. */
export const MAYBE_LATER = 'You may land a day later. Check before you book the first night.';

export { legWhen, stopWhen };

/** The days somebody is in a town. Null when the trip is too short for it: a town they do not go to has no days. */
export const daysAt = (brief: Pick<TripBrief, 'stops'>, placeKey: string, trip: TripWhen): TripWhen | null => (nightless(brief, placeKey, trip) === 'short' ? null : stopWhen(brief, placeKey, trip));

/** "2 nights, Jun 29 to Jul 1", or that the trip has no night for it. Nights are the ones in a bed: who lands before dawn has the one before as well. */
export const nightsAt = (brief: Pick<TripBrief, 'stops'>, placeKey: string, trip: TripWhen): string => {
  const own = daysAt(brief, placeKey, bedWhen(trip));
  return own ? `${nightsWords(own.nights)}, ${formatSpan(own.start, endOf(own))}` : 'no night on this trip';
};

export const placeName = (brief: Pick<TripBrief, 'stops'>, placeKey: string): string | undefined => brief.stops.find((s) => s.key === placeKey)?.name;

/** Every visit to the town of this stop, in the order of the trip: Lisbon first and Lisbon again are one town. */
export const visitsOf = (brief: Pick<TripBrief, 'stops'>, placeKey: string): TripPlace[] => {
  const own = brief.stops.find((s) => s.key === placeKey);
  if (!own) return [];
  const name = plainName(own.name);
  return brief.stops.filter((s) => s.key === placeKey || (plainName(s.name) === name && distanceKm(s, own) < SAME_TOWN_KM));
};
const SAME_TOWN_KM = 25;
const plainName = (name: string): string => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export interface StopGroup<T> {
  /** The stop, or the place of the items when it is not a stop of the trip. */
  key: string;
  name?: string;
  when: TripWhen;
  items: T[];
  /** The town was already listed for an earlier visit: the same places, on these other nights. */
  again?: true;
}

/**
 * Items under the stop they belong to, in the order of the trip. A town is looked up once however often the trip goes
 * there, so a later visit has the same places on its own nights: it is a group of its own, never added to the first.
 */
export const byStop = <T extends { key: string; placeKey: string }>(items: readonly T[], brief: Pick<TripBrief, 'stops'>, when: TripWhen): StopGroup<T>[] => {
  const seen = new Set<string>();
  const groups = brief.stops.map((stop): StopGroup<T> => {
    const visits = visitsOf(brief, stop.key);
    const own = items.filter((i) => i.placeKey === stop.key);
    const town = own.length ? own : items.filter((i) => visits.some((v) => v.key === i.placeKey));
    const again = town.length > 0 && town.every((i) => seen.has(i.key));
    town.forEach((i) => seen.add(i.key));
    return { key: stop.key, name: stop.name, when: stopWhen(brief, stop.key, when), items: town, ...(again ? { again } : {}) };
  });
  const elsewhere = [...new Set(items.filter((i) => !seen.has(i.key)).map((i) => i.placeKey))];
  return [...groups, ...elsewhere.map((key) => ({ key, when, items: items.filter((i) => i.placeKey === key) }))].filter((g) => g.items.length);
};

/** The first few of a list, taken in turn from each group in it, in the order of the list: a short list still has every town. */
export const fairFew = <T>(items: readonly T[], few: number, groupOf: (item: T) => string): T[] => {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(groupOf(item), [...(groups.get(groupOf(item)) ?? []), item]);
  const taken = new Set<T>();
  for (let turn = 0; taken.size < Math.min(few, items.length); turn += 1) {
    for (const group of groups.values()) if (group[turn] !== undefined && taken.size < few) taken.add(group[turn]);
  }
  return items.filter((i) => taken.has(i));
};

/** What the map says of a door is a mark on a map: it never stands under the words of guests. */
const OF_THE_MAP = /^The map marks it\b/;
export const heard = (item: { pros: readonly TripPoint[]; cons: readonly TripPoint[] }): { pros: TripPoint[]; cons: TripPoint[]; door: TripPoint[] } => ({
  pros: item.pros.filter((p) => !OF_THE_MAP.test(p.text)),
  cons: item.cons.filter((p) => !OF_THE_MAP.test(p.text)),
  door: [...item.pros, ...item.cons].filter((p) => OF_THE_MAP.test(p.text))
});

/** The same in a line of facts: "not open to wheelchairs on the map". Nothing for people who did not ask about doors. */
export const doorWords = (item: { pros: readonly TripPoint[]; cons: readonly TripPoint[] }): string | null => {
  const [said] = heard(item).door;
  return said ? `${said.text.replace(/^The map marks it as /, '')} on the map` : null;
};

/** Every source an item stands on, for its one mark. */
export const itemSrc = (item: { src: readonly string[]; price?: TripPrice; rating?: TripRating; pros?: readonly TripPoint[]; cons?: readonly TripPoint[]; fits?: readonly TripPoint[]; bookAhead?: TripPoint }): string[] =>
  [...new Set([...item.src, ...(item.price?.src ?? []), ...(item.rating?.src ?? []), ...[...(item.fits ?? []), ...(item.pros ?? []), ...(item.cons ?? []), ...(item.bookAhead ? [item.bookAhead] : [])].flatMap((p) => p.src)])];

/** How far something is, and from where. */
export interface Away { km: number; from: string }

/**
 * How far a place is from the bed they picked in that town, else from the middle of the town. A stay is always held
 * against the middle, so every stay in the list is measured from the same point.
 */
export const awayFrom = (item: { key: string; placeKey: string; lat?: number; lng?: number }, board: Pick<TripBoardData, 'brief' | 'stays'>, picked: ReadonlySet<string>): Away | null => {
  const town = board.brief.stops.find((s) => s.key === item.placeKey);
  if (!town || !isPlace(item)) return null;
  const visits = visitsOf(board.brief, town.key).map((v) => v.key);
  const beds = board.stays.some((s) => s.key === item.key) ? [] : board.stays.filter((s) => picked.has(s.key) && visits.includes(s.placeKey) && isPlace(s));
  const bed = beds.length === 1 ? beds[0] : null;
  if (bed && isPlace(bed)) return { km: distanceKm(item, bed), from: bed.name };
  return isPlace(town) ? { km: distanceKm(item, town), from: `the middle of ${town.name}` } : null;
};

/** A few facts as one line: "Train, 4 a day, 336 km". */
export const factsLine = (facts: readonly (string | null | undefined | false)[]): string => {
  const text = facts.filter(Boolean).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// ---------------------------------------------------------------- links ------

export interface DatedLink {
  href: string;
  /** "Prices for 10 to 14 May". */
  words: string;
  provider: string;
  note?: string;
}

const RETURNS = /\{return(?:YYMMDD)?\}/;
const DEPARTS = /\{depart(?:YYMMDD)?\}/;

const LATER = /\{day(\d{1,2})(YYMMDD)?\}/g;
/** Any field that is filled from the chosen dates. */
const DATED = /\{(?:depart|return|month|nights|day\d)/;

/**
 * A link with the chosen dates in its address and in its words, so a person sees what will open before they press.
 *
 * Two kinds of dates meet here. {depart} and {return} are the days of `when`, which a list gives as the days at one
 * stop. {day4} counts from the day the trip leaves home, so it is always read from the whole `trip`: counted from the
 * stop it would add the days before that stop a second time. Without a `when` (`daysAt`) only a link without dates is left.
 */
export const datedLink = (link: TripLink, when: TripWhen | null, brief: Pick<TripBrief, 'adults'> & Partial<Pick<TripBrief, 'stops'>>, trip: TripWhen | null = when): DatedLink | null => {
  if (!trip) return null;
  // No days there, so nothing to look up by its date. A place's own page is still worth opening.
  if (!when) return DATED.test(link.template) ? null : datedLink(link, trip, brief);
  // From one day to the same day is no stay.
  if (when.nights < 1 && RETURNS.test(link.template)) return null;
  const later: string[] = [];
  const template = link.template.replace(LATER, (_, n: string, short: string | undefined) => {
    const day = addDays(trip.start, dayOnTrip({ stops: brief.stops ?? [] }, Number(n), trip));
    later.push(day);
    return short ? day.slice(2).replace(/-/g, '') : day;
  });
  const href = fillLink({ template }, when, brief);
  if (!href) return null;
  const days = [...(DEPARTS.test(template) ? [when.start] : []), ...later, ...(RETURNS.test(template) ? [endOf(when)] : [])].sort();
  // A flight home asks for its own day only, so that is the day it says.
  const dates = days.length ? formatSpan(days[0], days[days.length - 1]) : template.includes('{month}') ? formatMonth(when.start.slice(0, 7)) : null;
  const label = link.label.trim();
  const said = /\s*\b(?:for|on|in)\s+(?:these|your|the chosen)\s+(?:dates?|days?|month)\b/i;
  const words = !dates ? label : said.test(label) ? label.replace(said, ` for ${dates}`).trim() : `${label} for ${dates}`;
  return { href, words, provider: link.provider, ...(link.note ? { note: link.note } : {}) };
};

const once = (links: readonly (DatedLink | null)[]): DatedLink[] => {
  const seen = new Set<string>();
  return links.filter((l): l is DatedLink => !!l && !seen.has(l.href) && !!seen.add(l.href));
};

/** `when` is what the item is about (the nights at its stop); `trip` is the whole trip, for links that count from its first day. */
export const datedLinks = (links: readonly TripLink[], when: TripWhen | null, brief: Pick<TripBrief, 'adults'> & Partial<Pick<TripBrief, 'stops'>>, trip: TripWhen | null = when): DatedLink[] =>
  once(links.map((l) => datedLink(l, when, brief, trip)));

/** A gap that names one town ("no rooms in Porto") is about the nights there; any other is about the trip. */
export const gapWhen = (brief: TripBrief, text: string, when: TripWhen): TripWhen | null => gapVisits(brief, text, when)[0];

/** The same for a town visited twice: every visit has its own nights. */
const gapVisits = (brief: TripBrief, text: string, when: TripWhen): (TripWhen | null)[] => {
  const said = text.toLocaleLowerCase();
  const named = brief.stops.filter((p) => said.includes(p.name.toLocaleLowerCase()));
  const visits = named.length ? visitsOf(brief, named[0].key) : [];
  return visits.length && named.every((n) => visits.includes(n)) ? visits.map((v) => daysAt(brief, v.key, when)) : [when];
};

/** A way there is bought for the trip, whichever town the gap names: only rooms, kitchens and sights go by the nights. */
const BY_NIGHTS: ReadonlySet<TripSectionKey> = new Set(['stays', 'food', 'sights']);

/** The links of a gap on the right dates, each address once. The town a gap names by its key is sure; one read out of its words is not. */
export const gapLinks = (brief: TripBrief, gap: Pick<EndGap, 'section' | 'text' | 'links' | 'placeKey' | 'each'>, when: TripWhen): DatedLink[] => {
  if (gap.each) return once(gap.each.flatMap(({ name, gap: own }) => gapLinks(brief, own, when).slice(0, 1).map((l) => ({ ...l, words: `${name}: ${/^[A-Z][a-z]/.test(l.words) ? l.words[0].toLowerCase() + l.words.slice(1) : l.words}` }))));
  const visits = gap.placeKey ? visitsOf(brief, gap.placeKey) : [];
  // A room is asked for from the night they need it, as in the list of rooms.
  const at = gap.section === 'stays' ? bedWhen(when) : when;
  const nights = visits.length ? visits.map((v) => daysAt(brief, v.key, at)) : gapVisits(brief, gap.text, at);
  return once((BY_NIGHTS.has(gap.section) ? nights : [when]).flatMap((w) => datedLinks(gap.links, w, brief, when)));
};

/** One line for the whole board, before every other: a service could not be reached at all. */
const WHOLE_BOARD = 'gap-access';
/** What could not be found, the one about the whole board first and then in the order of the board's parts. */
export const gapsInOrder = <T extends TripGap>(gaps: readonly T[], order: readonly TripSectionKey[]): T[] => {
  const rank = (g: TripGap) => (g.key === WHOLE_BOARD ? -1 : order.indexOf(g.section) < 0 ? order.length : order.indexOf(g.section));
  return gaps.map((g, at) => ({ g, at })).sort((a, b) => rank(a.g) - rank(b.g) || a.at - b.at).map((x) => x.g);
};
/** Where a gap about one town stands: with that town in its own part of the board, or on the journey it is about. */
const LISTS = ['stays', 'food', 'sights'] as const;
type ListKey = (typeof LISTS)[number];
type GapHome = { leg: string } | { list: ListKey; placeKey: string } | { card: true };
const legOfGap = (gap: TripGap, board: Pick<TripBoardData, 'legs' | 'brief'>): TripLeg | undefined => {
  const here = visitsOf(board.brief, gap.placeKey!).map((v) => v.key);
  const inside = board.legs.filter((l) => l.from === l.to && here.includes(l.to));
  if (/^ground-in-/.test(gap.key)) return inside[0];
  const own = board.legs.find((l) => gap.key === `${l.key}-gap`);
  if (own) return own;
  const near = board.legs.filter((l) => l.from !== l.to && (here.includes(l.to) || here.includes(l.from)));
  const said = gap.text.toLocaleLowerCase();
  const bare = (name: string) => name.replace(/\s*\([^)]*\)$/, '').toLocaleLowerCase();
  return near.find((l) => said.includes(bare(l.fromName)) && said.includes(bare(l.toName))) ?? near.find((l) => here.includes(l.to)) ?? near[0] ?? inside[0];
};
/** Null: it stands in the list at the end of the board. */
export const gapHome = (gap: TripGap, board: Omit<GapBoard, 'gaps'>): GapHome | null => {
  if (!gap.placeKey || gap.key === WHOLE_BOARD) return null;
  // What the card for the waiter leaves out is read by whoever holds the card out.
  if (gap.key.startsWith('phrase-') && board.phrase?.text.trim() && board.food.length) return { card: true };
  if (gap.section === 'ground') {
    const leg = legOfGap(gap, board);
    return leg ? { leg: leg.key } : null;
  }
  const list = LISTS.find((l) => l === gap.section);
  const here = visitsOf(board.brief, gap.placeKey).map((v) => v.key);
  // Only where that town has a group of its own to stand under.
  const item = list && (board[list] as readonly { placeKey: string }[]).find((i) => i.placeKey === gap.placeKey || here.includes(i.placeKey));
  return item ? { list: list!, placeKey: item.placeKey } : null;
};
type GapBoard = Pick<TripBoardData, 'gaps' | 'legs' | 'brief' | 'phrase' | ListKey>;
/** A line of that list. `each`: the same was missing for several towns, and every one has its own link. */
export interface EndGap extends TripGap { each?: { name: string; gap: TripGap }[] }
const NAME = '\u0000';
/** The ones for that list: a gap about one town stands with that town, in its own part of the board. What is the same for several towns is one line. */
export const gapsAtEnd = (board: GapBoard): EndGap[] => {
  const { stops } = board.brief;
  const lines = new Map<string, { gap: TripGap; text: string; each: { name: string; gap: TripGap }[] }>();
  for (const [at, gap] of board.gaps.entries()) {
    if (gapHome(gap, board)) continue;
    const name = stops.find((s) => s.key === gap.placeKey)?.name;
    // Only one that names its own town and no other can be told of several.
    const own = name && gap.text.includes(name) && !stops.some((s) => s.name !== name && gap.text.includes(s.name)) ? name : undefined;
    const text = own ? gap.text.replaceAll(own, NAME) : gap.text;
    const id = own ? `${gap.section}|${text}` : String(at);
    const line = lines.get(id) ?? { gap, text, each: [] };
    if (own && !line.each.some((e) => e.name === own)) line.each.push({ name: own, gap });
    lines.set(id, line);
  }
  return [...lines.values()].map(({ gap, text, each }) => {
    if (each.length < 2) return gap;
    const { placeKey: _one, ...rest } = gap;
    return { ...rest, text: text.replaceAll(NAME, inWords(each.map((e) => e.name))), each };
  });
};
export const gapsOnLeg = (board: GapBoard, legKey: string): TripGap[] => board.gaps.filter((g) => {
  const home = gapHome(g, board);
  return !!home && 'leg' in home && home.leg === legKey;
});
export const gapsOnCard = (board: GapBoard): TripGap[] => board.gaps.filter((g) => 'card' in (gapHome(g, board) ?? {}));
export const gapsInList = (board: GapBoard, list: ListKey, placeKeys: readonly string[]): TripGap[] => board.gaps.filter((g) => {
  const home = gapHome(g, board);
  return !!home && 'list' in home && home.list === list && placeKeys.includes(home.placeKey);
});

/** Its own links, and the way there when none of them is one. */
export const withDirections = (links: DatedLink[], at: { lat?: number; lng?: number }): DatedLink[] =>
  typeof at.lat !== 'number' || typeof at.lng !== 'number' || links.some((l) => /direction|map|route/i.test(`${l.words} ${l.provider}`))
    ? links
    : [...links, { href: openInMapsUrl({ lat: at.lat, lng: at.lng }), words: 'Directions', provider: 'Google Maps' }];

/** The town of a journey that the trip is too short for. The way there is not made, so it has no day. */
export const skippedOn = (leg: Pick<TripLeg, 'from' | 'to'>, when: TripWhen, brief: TripBrief): TripPlace | undefined =>
  brief.stops.find((s) => (s.key === leg.from || s.key === leg.to) && !daysAt(brief, s.key, when));

/** A round trip link needs the whole trip; a one way link needs the day of this leg. */
export const legLinks = (option: Pick<TripOption, 'links'>, leg: TripLeg, when: TripWhen, brief: TripBrief): DatedLink[] => {
  if (skippedOn(leg, when, brief)) return datedLinks(option.links, null, brief, when);
  const day = legWhen(brief, leg, when);
  return once(option.links.map((l) => datedLink(l, RETURNS.test(l.template) ? when : day, brief, when)));
};

/** Said over a way home whose every fare is half of a ticket they do not fly out on, with the links to a fare for that way alone. */
export const ONLY_HALVES = 'Every way home left here is half of a return ticket you do not fly out on, so it cannot be bought alone. Look for a one-way fare.';
/** Where a one-way fare for this journey is looked for, on its own day. */
export const oneWayLinks = (leg: TripLeg, when: TripWhen, brief: TripBrief): DatedLink[] =>
  once(leg.options.flatMap((o) => legLinks({ links: o.links.filter((l) => !(DEPARTS.test(l.template) && RETURNS.test(l.template))) }, leg, when, brief))).slice(0, 2);

/**
 * They are not there yet when the way on leaves, by the tickets of these very days. Null when all is well, when a ticket is
 * for other days (then its clock is only the usual hour), and when the plan said the same about these two.
 */
export const tooSoon = (leg: TripLeg, board: Pick<TripBoardData, 'brief' | 'legs' | 'days' | 'gaps'>, when: TripWhen, { picked, hidden }: { picked: ReadonlySet<string>; hidden: ReadonlySet<string> }): string | null => {
  const before = legBefore(board, leg);
  const [way, there] = [wayTaken(board, leg, picked, hidden), before ? wayTaken(board, before, picked, hidden) : null];
  if (!before || !way?.departs || !there?.departs || !there.arrives || there.arrives <= way.departs) return null;
  const isFor = (departs: string, l: TripLeg): boolean => departs.slice(0, 10) === legWhen(board.brief, l, when).start;
  if (!isFor(way.departs, leg) || !isFor(there.departs, before)) return null;
  if (board.gaps.some((g) => g.key.startsWith('gap-night-before-way') && g.placeKey === leg.from && g.text.includes(way.name))) return null;
  const at = (local: string): string => `${formatLocal(local)} on ${formatDay(local.slice(0, 10), 'weekday')}`;
  return `${way.name} leaves ${leg.fromName} at ${at(way.departs)}, and with ${there.name} you get there at ${at(there.arrives)}. Take a later one, or an earlier way there.`;
};

// ------------------------------------------------------------ lead time ------

const NUMBER: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const N = `(\\d{1,3}|${Object.keys(NUMBER).join('|')})`;
const LEAD = new RegExp(`\\b${N}(?:\\s*(?:to|or|-|–)\\s*${N})?\\s+(day|week|month)s?(?:'s?)?\\s+(?:ahead|in advance|before|early|earlier|prior|beforehand)\\b`, 'i');
const read = (w: string): number => NUMBER[w.toLowerCase()] ?? Number(w);

/** Days of notice a source names ("two to three weeks ahead" is 21), or null when it gives no number. */
export const leadDays = (text: string): number | null => {
  const m = LEAD.exec(text);
  if (!m) return null;
  const n = Math.max(read(m[1]), m[2] ? read(m[2]) : 0);
  const days = n * { day: 1, week: 7, month: 30 }[m[3].toLowerCase() as 'day' | 'week' | 'month'];
  return days > 0 && days <= 400 ? days : null;
};

export interface BookBy {
  /** The last day to book. */
  by: string;
  /** The day of the visit it was counted from. */
  visit: string;
  /** The visit is on the day plan (true), or the first day at that stop was taken (false). */
  planned: boolean;
  past: boolean;
}

const LEAD_DAYS = { day: 1, week: 7, month: 30 } as const;
/** "Book by 3 April": only when a source says how long before. The board carries the figure; a board saved before it did has only the words. */
export const bookBy = (point: (TripPoint & { lead?: TripLead }) | undefined, sight: Pick<TripSight, 'key' | 'placeKey'>, board: Pick<TripBoardData, 'days' | 'brief'>, when: TripWhen, today: string): BookBy | null => {
  const days = !point ? null : point.lead ? point.lead.n * LEAD_DAYS[point.lead.unit] : leadDays(point.text);
  if (days === null) return null;
  const onDay = plannedDays(board, when).days.find((d) => d.items.some((i) => i.ref === sight.key));
  const there = daysAt(board.brief, sight.placeKey, when);
  if (!there) return null;
  const visit = onDay ? addDays(when.start, onDay.n - 1) : there.start;
  const by = addDays(visit, -days);
  return { by, visit, planned: !!onDay, past: by < today };
};

/** Today where the reader is, as YYYY-MM-DD. */
export const todayHere = (now = new Date()): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** The same day so many months on, or the last of that month. */
const monthsOn = (day: string, months: number): string => {
  const [y, mo, d] = day.split('-').map(Number);
  const month = mo - 1 + months;
  const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, month, Math.min(d, last))).toISOString().slice(0, 10);
};

/**
 * How long a passport has to stay valid for the chosen dates: so many months from the day they arrive or leave, or for
 * the whole stay (`months` 0). A note saved before the board carried the rule is read: "six months beyond your stay"
 * counts from the last day, "six months from arrival" from the first.
 */
export const passportUntil = (note: string | { text: string; validity?: TripNote['validity'] }, when: TripWhen): string | null => {
  const { text, validity } = typeof note === 'string' ? { text: note, validity: undefined } : note;
  const arrive = addDays(when.start, when.lands ?? 0);
  if (validity) return monthsOn(validity.from === 'arrival' && validity.months > 0 ? arrive : endOf(when), validity.months);
  const m = new RegExp(`\\b${N}[\\s-]+months?\\b([^.;]*)`, 'i').exec(text);
  if (!m || !/\b(?:passport|valid)/i.test(text)) return null;
  const from = /\b(?:arriv\w*|entry|entering|enter)\b/i.test(m[2]) ? arrive : /\b(?:depart\w*|leav\w*|stay|return\w*|exit)\b/i.test(m[2]) ? endOf(when) : null;
  return from ? monthsOn(from, read(m[1])) : null;
};

/** The days in the country a rule is about. On a trip through several, the day they leave Japan is not the day they come home. */
export const daysInCountry = (note: Pick<TripNote, 'text'>, brief: Pick<TripBrief, 'stops'>, when: TripWhen): TripWhen => {
  const countries = [...new Set(brief.stops.flatMap((s) => s.country ?? []))];
  if (countries.length < 2) return when;
  const first = countries.filter((c) => note.text.startsWith(`${c}:`));
  const named = first.length ? first : countries.filter((c) => note.text.includes(c));
  const days = named.length === 1 ? brief.stops.flatMap((s) => (s.country === named[0] ? daysAt(brief, s.key, when) ?? [] : [])) : [];
  if (!days.length) return when;
  const start = days.map((d) => d.start).sort()[0];
  return { start, nights: daysBetween(start, days.map(endOf).sort().at(-1)!) };
};

/** The last day to do what a note asks for before the trip: a visa form, a jab. */
export const doBy = (note: Pick<TripNote, 'lead'>, when: TripWhen): string | null => (note.lead ? addDays(when.start, -note.lead.n * LEAD_DAYS[note.lead.unit]) : null);

/** The first dates of the same length that leave enough time from today, once that day has passed. Null when no later start fits. */
export const inTimeFor = (note: Pick<TripNote, 'lead'>, brief: Pick<TripBrief, 'windowFrom' | 'windowTo'>, when: TripWhen, today: string): TripWhen | null => {
  if (!note.lead) return null;
  const start = addDays(today, note.lead.n * LEAD_DAYS[note.lead.unit]);
  const next = clampWhen(brief, { start, nights: when.nights });
  return next.start === start && next.nights === when.nights && start > when.start ? next : null;
};

// ---------------------------------------------------------------- order ------

export type SortKey = 'fit' | 'price' | 'rating';

/** The same money for every item, so a list can be put in order. Null when there is no price or no rate for it. */
const amount = (price: TripPrice | undefined, rates: TripRate[], currency: string): number | null => (price ? convert(price.low, price.currency, currency, rates) : null);
const share = (r: TripRating | undefined): number | null => (r && r.outOf > 0 ? r.value / r.outOf : null);
const last = (a: number | null, b: number | null, up: boolean): number => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : up ? a - b : b - a);

const MATCH_RANK: Record<DietMatch, number> = { all: 0, marked: 1, said: 2, ask: 3 };

/** Their own wish first, then the reasons a source gives, then the order it was found in. */
export const fitRank = (item: TripStay | TripFood | TripSight, brief: Pick<TripBrief, 'mustDo'>): number => {
  if ('match' in item) return MATCH_RANK[item.match];
  if ('fits' in item && item.fits) return -item.fits.length;
  return isWish(item.name, brief) ? -10 : 0;
};
export const isWish = (name: string, brief: Pick<TripBrief, 'mustDo'>): boolean => {
  const n = name.toLowerCase();
  return brief.mustDo.some((m) => m.trim().length > 2 && (n.includes(m.trim().toLowerCase()) || m.toLowerCase().includes(n)));
};

export const sortItems = <T extends TripStay | TripFood | TripSight>(items: readonly T[], sort: SortKey, board: Pick<TripBoardData, 'brief' | 'rates'>): T[] => {
  const currency = items.find((i) => i.price)?.price?.currency ?? 'USD';
  const rating = (i: T) => ('rating' in i ? (i.rating as TripRating | undefined) : undefined);
  return items
    .map((item, at) => ({ item, at }))
    .sort((a, b) => {
      const by = sort === 'price'
        ? last(amount(a.item.price, board.rates, currency), amount(b.item.price, board.rates, currency), true)
        : sort === 'rating' ? last(share(rating(a.item)), share(rating(b.item)), false) || (rating(b.item)?.count ?? 0) - (rating(a.item)?.count ?? 0) : fitRank(a.item, board.brief) - fitRank(b.item, board.brief);
      return by || a.at - b.at;
    })
    .map((x) => x.item);
};

/** The money the person thinks in: their budget's, or the one at home. */
export const homeCurrency = (brief: Pick<TripBrief, 'budget' | 'origin'>): string | undefined => brief.budget?.currency ?? brief.origin?.currency;

/** The same price in the person's own money at the board's published rate; null when it already is, or no rate says. */
export const inHomeMoney = (price: Pick<TripPrice, 'low' | 'high' | 'currency'>, board: Pick<TripBoardData, 'brief' | 'rates'>): { low: number; high?: number; currency: string } | null => {
  const home = homeCurrency(board.brief);
  if (!home || home === price.currency) return null;
  const low = convert(price.low, price.currency, home, board.rates);
  if (low === null) return null;
  const high = price.high === undefined ? null : convert(price.high, price.currency, home, board.rates);
  // A converted figure is as rough as the rate: no cents above ten.
  const tidy = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 100) / 100);
  return { low: tidy(low), ...(high === null ? {} : { high: tidy(high) }), currency: home };
};

/** The rate behind the amounts in the person's own money, when any of these prices needed one. */
export const rateFor = (prices: readonly (Pick<TripPrice, 'low' | 'high' | 'currency'> | undefined)[], board: Pick<TripBoardData, 'brief' | 'rates'>): TripRate | null => {
  const home = homeCurrency(board.brief);
  const other = prices.find((p) => p && inHomeMoney(p, board));
  if (!home || !other) return null;
  return board.rates.find((r) => (r.from === home && r.to === other.currency) || (r.to === home && r.from === other.currency)) ?? board.rates.find((r) => r.from === other.currency || r.to === other.currency) ?? null;
};

// ----------------------------------------------------------------- legs ------

/** Ways that are door to door by nature: nobody changes from one taxi to the next. */
const NO_CHANGES: ReadonlySet<TripMode> = new Set(['taxi', 'rideshare', 'car', 'walk', 'bike']);

/** Sold with the way out: its price is inside that one. A board saved before the option said so has it in its words. */
export const soldWithOut = (o: Pick<TripOption, 'withOut' | 'price' | 'pros'>): boolean => !!o.withOut || (!o.price && o.pros.some((p) => /^On one ticket with\b/.test(p.text)));

/** What each way is called where its name has to do alone, on a button. An airline that is here twice also says when it leaves, and the same flight on two tickets what it costs. */
export const wayNames = (options: readonly TripOption[]): Map<string, string> => {
  const tell = (name: (o: TripOption) => string, more: (o: TripOption) => string | null) => (o: TripOption): string => {
    const said = more(o);
    return said && options.filter((x) => name(x) === name(o)).length > 1 ? `${name(o)}, ${said}` : name(o);
  };
  const timed = tell((o) => o.name, (o) => (o.departs ? formatLocal(o.departs) : null));
  const priced = tell(timed, (o) => (o.price ? formatRange(o.price) : null));
  const flown = tell(priced, (o) => o.flights?.join(' and ') || null);
  return new Map(options.map((o) => [o.key, flown(o)]));
};

/** What stands in place of a price for a way home that is half of a return ticket: whose price it is in, or that they do not fly out on that ticket. */
export const homeHalfWords = (option: TripOption, board: Pick<TripBoardData, 'brief' | 'legs' | 'days'>, { picked, hidden }: { picked: ReadonlySet<string>; hidden: ReadonlySet<string> }, alone: boolean): string => {
  const outs = soldWith(option, board);
  const names = [...new Set(outs.map((o) => o.name))].join(' or ');
  if (outs.length && outs.every((o) => hidden.has(o.key))) return `Sold only with ${names} out, which you put away`;
  if (picked.has(option.key) && missingOut(option, board, picked, hidden).length) return `Sold only with ${names} out, and that is not your way there`;
  const [out] = outs;
  // One flight out sold with two ways home stands there twice: its price says which of the two this is.
  const twice = !!out?.price && board.legs.some((l) => l.options.includes(out) && l.options.some((o) => o !== out && sameFlight(o, out)));
  return outs.length === 1 && !alone ? `In the price of ${out.name} out${twice ? `, ${formatRange(out.price!)}` : ''}` : 'In the price of the way out';
};

/**
 * The journeys in the order they are made: the way out, the rides in the town they arrive in, the way to the next town
 * and the rides there, and the way home last.
 */
export const legsInOrder = (legs: readonly TripLeg[], brief: Pick<TripBrief, 'stops' | 'origin'>): TripLeg[] => {
  const { stops, origin } = brief;
  const at = (key: string) => stops.findIndex((s) => s.key === key);
  const place = (l: TripLeg): number => {
    if (l.from === l.to) return at(l.to) < 0 ? stops.length - 0.4 : at(l.to) + 0.4;
    if (l.to === origin?.key) return stops.length;
    // The way to the airport at home, before the way out.
    if (l.from === origin?.key && at(l.to) < 0) return -1;
    // Out of the last town to one they were in before: the flight home leaves from there, so it comes right before it.
    if (at(l.from) === stops.length - 1 && at(l.to) >= 0) return stops.length - 0.1;
    // Into a town from its airport, after the flight there.
    if (l.kind === 'local' && at(l.to) >= 0) return at(l.to) + 0.2;
    // Out of a town to somewhere that is not a stop: its airport, a day out.
    return at(l.to) >= 0 ? at(l.to) : at(l.from) >= 0 ? at(l.from) + 0.6 : stops.length - 0.2;
  };
  return legs.map((leg, i) => ({ leg, i })).sort((a, b) => place(a.leg) - place(b.leg) || a.i - b.i).map((x) => x.leg);
};

export interface LegRow {
  option: TripOption;
  minutes: number | null;
  /** On the shared price scale, for the people the header names. Null: no price, or one that cannot be compared. */
  cost: { low: number; high: number } | null;
  /** Why a price that exists is not on the scale. */
  offScale?: string;
  changes: number | null;
  /** The price shown: the fare of the chosen month when the board has one for this very fare. */
  price?: TripPrice;
  /** The same for everyone travelling, when ways priced a person stand beside ways priced a ride: what the scale shows. */
  party?: TripPrice;
  /** YYYY-MM when `price` is the fare of the chosen month. */
  month?: string;
  /** Its price was asked for other dates: nothing is called cheapest or fastest on it. */
  stale?: true;
}
export interface LegBest {
  what: 'fastest' | 'cheapest' | 'fewest';
  key: string;
  name: string;
  value?: string;
}
export interface LegView {
  leg: TripLeg;
  rows: LegRow[];
  time: Scale | null;
  money: (Scale & { currency: string; people: number; per: string }) | null;
  best: LegBest[];
  /** What a faster way costs over the cheapest one, in words. */
  tradeOff?: string;
  /** Flights stand beside other ways, whose times run from station to station or door to door. */
  mixedAir: boolean;
  /** What every price here has in common, said once over the list. */
  same: { covers?: string; basis?: TripBasis; when?: string };
}
export interface Scale {
  max: number;
  ticks: number[];
}

const TIME_STEPS = [5, 10, 15, 30, 60, 120, 180, 240, 360, 480, 720, 1440];
/** From nought to a round number past the largest value, with two or three marks. */
export const timeScale = (values: number[]): Scale | null => {
  const top = Math.max(0, ...values);
  if (!top) return null;
  const step = TIME_STEPS.find((s) => s * 3 >= top) ?? Math.ceil(top / 3 / 1440) * 1440;
  return scaleOf(top, step);
};
export const moneyScale = (values: number[]): Scale | null => {
  const top = Math.max(0, ...values);
  if (!top) return null;
  const rough = top / 3;
  const ten = 10 ** Math.floor(Math.log10(rough));
  return scaleOf(top, [1, 2, 2.5, 5, 10].map((n) => n * ten).find((s) => s >= rough) ?? ten * 10);
};
const scaleOf = (top: number, step: number): Scale => {
  const n = Math.max(1, Math.ceil(top / step - 1e-9));
  return { max: n * step, ticks: Array.from({ length: n + 1 }, (_, i) => i * step) };
};

export type LegSort = 'fit' | 'time' | 'price' | 'changes' | 'leaves';

/** One leg with every way of doing it on the same two scales. */
export const legView = (leg: TripLeg, board: Pick<TripBoardData, 'brief' | 'rates'>, view: Pick<TripView, 'flight' | 'month' | 'when'>, sort: LegSort = 'fit', hidden: ReadonlySet<string> = new Set()): LegView => {
  const { brief, rates } = board;
  const people = brief.adults + (brief.children ?? 0);
  const options = leg.options.filter((o) => !hidden.has(o.key));

  // The fare of the chosen month stands in for the range over the whole window, and only for the same kind of fare.
  const flights = leg.options.filter((o) => o.mode === 'flight');
  const monthFare = (o: TripOption): TripPrice | null => {
    const f = view.flight;
    if (!f || o.mode !== 'flight' || leg.from !== brief.origin?.key || leg.kind !== 'main' || flights.length !== 1) return null;
    if (o.price && (isQuoted(o.price.basis) || o.price.per !== f.per || o.price.currency !== f.currency || tripKind(o.price.covers) !== tripKind(f.covers))) return null;
    return f;
  };

  const priced = options.map((option) => {
    const fare = monthFare(option);
    return { option, price: fare ?? option.price, ...(fare ? { month: view.month } : {}) };
  });
  // Everyone's fare is compared: a taxi for two against two train tickets.
  const mixed = new Set(priced.filter((p) => p.price && p.price.per !== 'day').map((p) => (p.price!.per === 'person' || p.price!.per === 'ticket' ? 'person' : 'all'))).size > 1;
  const times = (p: TripPrice): number => (mixed && (p.per === 'person' || p.per === 'ticket') ? people : 1);
  const currency = homeOrMost(priced.flatMap((p) => (p.price ? [p.price.currency] : [])), homeCurrency(brief), rates);
  const day = skippedOn(leg, view.when, brief) ? '' : legWhen(brief, leg, view.when).start;
  const kinds = priced.map((p) => tripKind(p.price?.covers)).filter(Boolean);
  const kind = kinds.filter((k) => k === 'one').length >= kinds.filter((k) => k === 'round').length ? 'one' : 'round';

  const rows = priced.map(({ option, price, ...rest }): LegRow => {
    let cost: LegRow['cost'] = null;
    let offScale: string | undefined;
    if (price) {
      const own = tripKind(price.covers);
      if (price.per === 'day' || price.per === 'night' || price.per === 'meal') offScale = 'priced by the day, so not on the scale';
      else if (own && kinds.length > 1 && own !== kind) offScale = `so not on the scale of the ${kind === 'round' ? 'round trips' : 'one-way prices'}`;
      else {
        const low = convert(price.low * times(price), price.currency, currency, rates);
        const high = convert((price.high ?? price.low) * times(price), price.currency, currency, rates);
        if (low === null || high === null) offScale = `in ${price.currency}, with no rate to compare it`;
        else cost = { low, high };
      }
    }
    const n = price ? times(price) : 1;
    const party = price && cost && n > 1 ? { ...price, low: price.low * n, ...(price.high === undefined ? {} : { high: price.high * n }) } : null;
    const fits = option.price ? fareFits(option.price, day, view.when.nights, brief.nights) : null;
    // A clock is for the day it was read for, also on a way home that has no price of its own.
    const stale = rest.month ? !!view.flight?.stale : (fits === false || (fits === null && !!option.departs && option.departs.slice(0, 10) !== day));
    return { option, ...(party ? { party } : {}), ...(stale ? { stale: true as const } : {}), minutes: option.minutes ?? null, cost, ...(offScale ? { offScale } : {}), changes: option.stops ?? (NO_CHANGES.has(option.mode) ? 0 : null), ...(price ? { price } : {}), ...rest };
  });

  const best: LegBest[] = [];
  const least = (pick: (r: LegRow) => number | null): LegRow | null => {
    const known = rows.filter((r) => !r.stale && pick(r) !== null);
    if (known.length < 2) return null;
    const min = Math.min(...known.map((r) => pick(r)!));
    const at = known.filter((r) => pick(r) === min);
    // One flight out that is sold with two ways home stands here twice, and does not tie with itself: the cheaper ticket is named.
    const [first] = at;
    return at.length === 1 ? first : first && at.every((r) => sameFlight(r.option, first.option)) ? at.reduce((a, b) => ((b.cost?.low ?? Infinity) < (a.cost?.low ?? Infinity) ? b : a)) : null;
  };
  const fastest = least((r) => r.minutes);
  const cheapest = least((r) => r.cost?.low ?? null);
  const fewest = least((r) => r.changes);
  if (fastest) best.push({ what: 'fastest', key: fastest.option.key, name: fastest.option.name, value: formatMinutes(fastest.minutes!) });
  if (cheapest) best.push({ what: 'cheapest', key: cheapest.option.key, name: cheapest.option.name, value: `from ${formatMoney((cheapest.party ?? cheapest.price!).low, cheapest.price!.currency)}${cheapest.party ? ` for ${people}` : ''}` });
  if (fewest) best.push({ what: 'fewest', key: fewest.option.key, name: fewest.option.name, value: fewest.changes === 0 ? 'no changes' : changesText(fewest.changes!) });

  let tradeOff: string | undefined;
  if (fastest && cheapest && fastest !== cheapest && fastest.cost && cheapest.minutes !== null) {
    const more = fastest.cost.low - cheapest.cost!.low;
    const saves = cheapest.minutes - fastest.minutes!;
    if (more > 0 && saves > 0) {
      const each = mixed ? `for ${people} ${people === 1 ? 'person' : 'people'}` : perText(cheapest.price!.per);
      const air = fastest.option.mode === 'flight' && cheapest.option.mode !== 'flight' ? ', before the time at the airports,' : '';
      tradeOff = `${fastest.option.name} saves about ${formatMinutes(saves)} over ${cheapest.option.name}${air} and costs about ${formatMoney(Math.round(more), currency)} more${each ? ` ${each}` : ''}.`;
    }
  }

  const order = (r: LegRow): number | null => (sort === 'time' ? r.minutes : sort === 'price' ? r.cost?.low ?? null : sort === 'changes' ? r.changes : sort === 'leaves' && r.option.departs ? clockMinutes(r.option.departs) : null);
  const fit = (r: LegRow): number => (brief.prefer?.includes(r.option.mode) ? -1 : brief.refuse?.includes(r.option.mode) ? 1 : 0);
  const sorted = rows.map((r, at) => ({ r, at })).sort((a, b) => (sort === 'fit' ? fit(a.r) - fit(b.r) : last(order(a.r), order(b.r), true)) || a.at - b.at).map((x) => x.r);

  const time = timeScale(rows.flatMap((r) => (r.minutes === null ? [] : [r.minutes])));
  const money = moneyScale(rows.flatMap((r) => (r.cost ? [r.cost.high] : [])));
  const firstPer = rows.find((r) => r.cost)?.price?.per ?? 'person';
  const shown = rows.flatMap((r) => (r.price ? [r.price] : []));
  const shared = <K extends 'covers' | 'basis' | 'when'>(k: K): TripPrice[K] | undefined => (shown.length > 1 && shown.every((p) => p[k] === shown[0][k]) ? shown[0][k] : undefined);
  const same = { covers: shared('covers'), basis: shared('basis'), when: shared('when') };
  return {
    leg, rows: sorted, time, best, same: Object.fromEntries(Object.entries(same).filter(([, v]) => v !== undefined)) as LegView['same'], mixedAir: rows.some((r) => r.option.mode === 'flight') && rows.some((r) => r.option.mode !== 'flight'),
    money: money ? { ...money, currency, people, per: mixed ? `for ${people} ${people === 1 ? 'person' : 'people'}` : perText(firstPer) } : null,
    ...(tradeOff ? { tradeOff } : {})
  };
};

const perText = (per: TripPrice['per']): string => (per === 'person' || per === 'ticket' ? 'per person' : per === 'ride' ? 'a ride' : per === 'group' ? 'for the group' : '');
/** The person's own money when every price can be told in it, else the one most of them are in. */
const homeOrMost = (list: string[], home: string | undefined, rates: TripRate[]): string => {
  if (home && list.length && list.every((c) => convert(1, c, home, rates) !== null)) return home;
  const count = new Map<string, number>();
  for (const c of list) count.set(c, (count.get(c) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'USD';
};
/** Minutes from midnight of "2027-05-15T23:35". */
export const clockMinutes = (local: string): number => Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));

export const changesText = (n: number): string => (n === 0 ? 'no changes' : n === 1 ? '1 change' : `${n} changes`);
