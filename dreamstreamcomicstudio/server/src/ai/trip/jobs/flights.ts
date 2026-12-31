// Flights: how to get there and home, and what a ticket costs month by month.
//
// Three kinds of source, asked in this order of trust and never blended without saying so:
//  1. Ignav: live fares for the opening dates and the lowest fare per day for up to four months ("live").
//  2. Travelpayouts: tickets Aviasales users have seen in the last days ("reported").
//  3. Pages that report fares by month, read and copied ("reported"), when neither gave a month's price.
// Pros and cons are read off the journey itself (stops, waits, clock times, bags), never written by a model.

import { agesOf } from '../../../../../shared/trip/ages.js';
import { addDays, endOf, monthOf, monthsBetween, startRange } from '../../../../../shared/trip/when.js';
import type { TripBrief, TripGap, TripLeg, TripLink, TripMonthPrice, TripOption, TripPlace, TripPoint, TripWhen } from '../../../../../shared/trip/types.js';
import { airportByCode, kmBetween, nearestAirports, type Airport } from '../../../lib/airports.js';
import { airlineName, connectionsOf, minutesWords, partyOf, partyWords, type Fare, type FareLeg } from '../../../lib/travel/fares.js';
import { IGNAV_CALENDAR_DAYS_AHEAD, IGNAV_DAYS_AHEAD, ignavCalendar, ignavFares, ignavOn } from '../../../lib/travel/ignav.js';
import { seenByMonth, seenFares, travelpayoutsOn, type SeenFare } from '../../../lib/travel/travelpayouts.js';
import { dayWords } from '../brief.js';
import { nothing, type TripEnv, type TripJob, type TripJobResult } from '../contract.js';
import { dayOfStop, flightLinks } from '../links.js';
import type { PullDoc } from '../pull.js';
import { DOLLAR_CODES, isOnPage, minutesFrom, moneyFrom, monthsFrom, plain } from '../read.js';

/** Nearer than this, flying to the airport and waiting there takes longer than going by road or rail. */
const MIN_KM = 250;
/** When they asked to fly, still not worth it below this. */
const MIN_KM_ASKED = 120;
/** Flights between two stops of the trip are only looked at beyond this. */
const BETWEEN_KM = 400;
const MAX_CALENDARS = 4;
const MAX_BETWEEN = 2;
const MAX_OPTIONS = 5;
const JOB_MS = 27_000;
/** Kept back at the end, so a slow page never costs the fares already found. */
const SPARE_MS = 1_500;

// ------------------------------------------------------------- airports ------

type Port = Airport & { km: number };
interface End {
  place: TripPlace;
  port: Port;
}

const endFor = (place: TripPlace): End | null => {
  const known = place.airport ? airportByCode(place.airport.iata) : null;
  const port = known ? { ...known, km: Math.round(kmBetween(place, known)) } : nearestAirports(place.lat, place.lng, { country: place.countryCode, max: 1 })[0];
  return port ? { place, port } : null;
};

const farEnough = (a: TripPlace, b: TripPlace, brief: TripBrief): boolean =>
  kmBetween(a, b) >= (brief.prefer?.includes('flight') ? MIN_KM_ASKED : MIN_KM);

interface Route {
  /** `round`: one ticket there and back. `jaw`: home from another airport. `out`, `home`: only one way is worth flying. */
  shape: 'round' | 'jaw' | 'out' | 'home';
  out?: { from: End; to: End };
  home?: { from: End; to: End };
}

const routeFor = (brief: TripBrief): Route | null => {
  const start = brief.origin ? endFor(brief.origin) : null;
  const first = brief.stops[0] ? endFor(brief.stops[0]) : null;
  const last = brief.stops.length ? endFor(brief.stops[brief.stops.length - 1]) : null;
  if (!start || !first || !last) return null;
  const goes = farEnough(start.place, first.place, brief) && start.port.iata !== first.port.iata;
  const comes = farEnough(last.place, start.place, brief) && start.port.iata !== last.port.iata;
  const out = { from: start, to: first };
  if (goes && comes) {
    // Stops this close together share one ticket: they fly home from the first airport.
    const same = first.port.iata === last.port.iata || kmBetween(first.port, last.port) < MIN_KM;
    return { shape: same ? 'round' : 'jaw', out, home: { from: same ? first : last, to: start } };
  }
  if (goes) return { shape: 'out', out };
  if (comes) return { shape: 'home', home: { from: last, to: start } };
  return null;
};

// ---------------------------------------------------------------- words ------

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const joined = (list: string[]): string => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
/** "March, May and August 2027". */
const monthWords = (months: string[]): string => {
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  return joined(years.map((y) => `${joined(months.filter((m) => m.startsWith(y)).map((m) => MONTH_NAMES[Number(m.slice(5)) - 1]))} ${y}`));
};
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const portWords = (code: string): string => {
  const city = airportByCode(code)?.city;
  return city ? `${city} (${code})` : code;
};
const money2 = (n: number): number => Math.round(n * 100) / 100;
/** "2027-05-15T23:35": the clock at that end, without seconds. */
const localTime = (local?: string): string | undefined => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.exec(local ?? '')?.[0];
const clockOf = (local?: string): string | null => /T(\d{2}:\d{2})/.exec(local ?? '')?.[1] ?? null;

// ------------------------------------------------------- what a leg says ------

/** What is good and bad about one direction, from its own times and stops. */
export const pointsOf = (leg: FareLeg, bags: Fare['bags'], src: string[]): { pros: TripPoint[]; cons: TripPoint[] } => {
  const pros: string[] = [];
  const cons: string[] = [];
  if (leg.stops === 0) pros.push('Nonstop');
  if (leg.stops > 1) cons.push(`${leg.stops} stops`);
  for (const c of connectionsOf(leg)) {
    const wait = minutesWords(c.minutes);
    if (c.next) cons.push(`Change of airport: lands at ${c.at}, goes on from ${c.next} after ${wait}`);
    else if (c.overnight) cons.push(`Overnight stop of ${wait} in ${portWords(c.at)}`);
    else if (c.minutes < 60) cons.push(`Only ${wait} to change in ${portWords(c.at)}`);
    else if (c.minutes >= 300) cons.push(`Long stop of ${wait} in ${portWords(c.at)}`);
  }
  const leaves = clockOf(leg.segments[0].departs);
  const lands = clockOf(leg.segments[leg.segments.length - 1].arrives);
  if (leaves && leaves < '06:00') cons.push(`Leaves at ${leaves}`);
  if (lands && (lands < '05:00' || lands >= '23:00')) cons.push(`Lands at ${lands}`);
  if (bags?.checked) pros.push(bags.checked === 1 ? 'Checked bag in the price' : `${bags.checked} checked bags in the price`);
  if (bags?.checked === 0) cons.push('No checked bag in this price');
  if (bags?.cabin === 0) cons.push('No cabin bag in this price');
  const point = (text: string): TripPoint => ({ text, src });
  return { pros: pros.map(point), cons: cons.map(point) };
};

/** When it leaves and lands, the numbers on the ticket and the waits between: what a person plans the day by. */
export const timesOf = (leg: FareLeg): Pick<TripOption, 'departs' | 'arrives' | 'flights' | 'layovers'> => {
  const departs = localTime(leg.segments[0]?.departs);
  const arrives = localTime(leg.segments[leg.segments.length - 1]?.arrives);
  const flights = leg.segments.map((s) => s.flight).filter((f): f is string => !!f);
  const layovers = connectionsOf(leg).map((c) => {
    const city = airportByCode(c.at)?.city;
    return { at: c.at, ...(city ? { name: city } : {}), minutes: c.minutes, ...(c.next ? { next: c.next } : {}) };
  });
  return { ...(departs ? { departs } : {}), ...(arrives ? { arrives } : {}), ...(flights.length === leg.segments.length ? { flights } : {}), ...(layovers.length ? { layovers } : {}) };
};

const wholeTime = (f: Fare): number => (f.legs.every((l) => l.minutes) ? f.legs.reduce((n, l) => n + l.minutes!, 0) : Infinity);

/** A few that differ: the cheapest, the quickest, the cheapest nonstop, then the cheapest of each other airline. */
export const pickFares = (fares: Fare[], max = MAX_OPTIONS): Fare[] => {
  const byPrice = [...fares].sort((a, b) => a.total - b.total);
  const quick = [...byPrice].sort((a, b) => wholeTime(a) - wholeTime(b))[0];
  const direct = byPrice.find((f) => f.legs.every((l) => l.stops === 0));
  const picked = new Set<Fare>([byPrice[0], quick && Number.isFinite(wholeTime(quick)) ? quick : undefined, direct].filter((f): f is Fare => !!f));
  const airlines = new Set([...picked].map((f) => f.legs[0].airline));
  for (const f of byPrice) {
    if (picked.size >= max) break;
    if (airlines.has(f.legs[0].airline)) continue;
    airlines.add(f.legs[0].airline);
    picked.add(f);
  }
  return byPrice.filter((f) => picked.has(f));
};

/** The same flight keeps its key when the trip is researched again, so a choice the person made stays made. */
const keyOf = (prefix: string, leg: FareLeg): string =>
  `${prefix}-${leg.segments.map((s) => s.flight ?? `${s.from}${s.to}`).join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

// ----------------------------------------------------------------- live ------

const legWords = (l: FareLeg): string =>
  `${l.airline}, ${l.segments[0].from} to ${l.segments[l.segments.length - 1].to}, ${l.stops === 0 ? 'nonstop' : count(l.stops, 'stop')}` +
  `${l.segments[0].departs ? `, leaves ${l.segments[0].departs.slice(0, 16).replace('T', ' ')}` : ''}${l.minutes ? `, ${minutesWords(l.minutes)}` : ''}`;

/** "round trip, economy", and how one person's share was worked out when the service prices the whole party. */
const coversWords = (way: string, p: { people: number; words: string }, confirmed: boolean): string =>
  `${way}, economy${p.people > 1 ? `, one share of the price for ${p.words}` : ''}${confirmed ? '' : ', to be confirmed when booking'}`;

const liveSource = (env: TripEnv, title: string, snippet: string): string[] =>
  env.book.src({ url: 'https://ignav.com/', title, snippet, credit: 'Ignav' });

const tripLeg = (key: string, kind: TripLeg['kind'], from: End, to: End, options: TripOption[]): TripLeg => ({
  key, kind, from: from.place.key, to: to.place.key,
  fromName: `${from.place.name} (${from.port.iata})`, toName: `${to.place.name} (${to.port.iata})`, options
});

/** Options for one direction from a list of fares. The price sits on the way out; the way home names the flights it comes with. */
const optionsFrom = (
  env: TripEnv,
  fares: Fare[],
  at: number,
  way: string,
  party: { people: number; words: string },
  links: TripLink[],
  day: string,
  prefix: string,
  priced: boolean,
  checkedAt: string
): TripOption[] => {
  // The same flights there and home at two prices are one ticket: the cheaper one, which stands first.
  const ticket = (f: Fare): string => f.legs.map((l) => keyOf('', l)).join('|');
  const tickets = fares.filter((f, i) => fares.findIndex((x) => ticket(x) === ticket(f)) === i);
  const cheapest = tickets[0];
  const quickest = tickets.length > 1 ? [...tickets].sort((a, b) => wholeTime(a) - wholeTime(b))[0] : null;
  const seen = new Map<string, { option: TripOption; outs: string[] }>();
  return tickets.flatMap((f): TripOption[] => {
    const leg = f.legs[at];
    const flight = keyOf(prefix, leg);
    const there = seen.get(flight);
    const each = money2(f.total / party.people);
    const src = liveSource(
      env, 'Ignav live fare search',
      `${f.legs.map(legWords).join('. Back: ')}. ${f.currency} ${f.total} for ${party.words}, ${f.confirmed ? 'checked' : 'not yet confirmed'} ${checkedAt.slice(0, 16).replace('T', ' ')} UTC.`
    );
    const numbers = (l: FareLeg): string => l.segments.map((s) => s.flight).filter(Boolean).join(' and ');
    const with_ = numbers(f.legs[0]);
    // Two fares can share a flight one way. A way home that is sold with either way out is one line.
    if (there && !priced) {
      const { option, outs } = there;
      const said = option.pros.find((p) => /^On one ticket with\b/.test(p.text));
      if (said && with_ && outs.length && !outs.includes(with_)) {
        outs.push(with_);
        Object.assign(said, { text: `On one ticket with ${outs.join(', or with ')} out`, src: [...new Set([...said.src, ...src])] });
      }
      option.src = [...new Set([...option.src, ...src])];
      return [];
    }
    // The same way out with another way home is another ticket, with a price of its own.
    const homeward = priced && f.legs.length > 1 ? f.legs[1] : null;
    const key = there && homeward ? `${flight}-${keyOf('back', homeward)}` : flight;
    const { pros, cons } = pointsOf(leg, f.bags, src);
    if (homeward && tickets.some((x) => x !== f && keyOf(prefix, x.legs[at]) === flight)) pros.unshift({ text: `This fare flies home with ${numbers(homeward) || homeward.airline}`, src });
    if (priced && tickets.length > 1 && f === cheapest) pros.unshift({ text: 'Lowest fare found for these dates', src });
    if (priced && f === quickest && Number.isFinite(wholeTime(f))) pros.push({ text: f.legs.length > 1 ? 'Quickest found, there and back' : 'Quickest found', src });
    if (!priced) pros.push({ text: with_ ? `On one ticket with ${with_} out` : 'On one ticket with the way out', src: [...src] });
    const one: TripOption = {
      key, mode: 'flight', name: leg.airline, stops: leg.stops,
      ...(leg.minutes ? { minutes: leg.minutes, minutesBasis: 'live' as const } : {}),
      ...timesOf(leg), ...(priced ? {} : { withOut: true as const }),
      ...(priced ? { price: { low: each, currency: f.currency, per: 'person' as const, basis: 'live' as const, covers: coversWords(way, party, f.confirmed), when: day, src } } : {}),
      pros, cons, links: links.slice(0, 2), src
    };
    seen.set(flight, there ?? { option: one, outs: with_ ? [with_] : [] });
    return [one];
  });
};

/** The months worth asking for: the opening one, then the ones furthest from those already chosen. */
export const monthsToCheck = (months: string[], opening: string, max = MAX_CALENDARS): string[] => {
  if (months.length <= max) return months;
  const at = months.indexOf(opening);
  const chosen = new Set<number>([at < 0 ? 0 : at]);
  while (chosen.size < max) {
    let best = -1;
    let gap = 0;
    months.forEach((_, i) => {
      const near = Math.min(...[...chosen].map((c) => Math.abs(c - i)));
      if (near > gap) [best, gap] = [i, near];
    });
    if (best < 0) break;
    chosen.add(best);
  }
  return months.filter((_, i) => chosen.has(i));
};

const lastDayOf = (month: string): string => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10);
};
const later = (a: string, b: string): string => (a > b ? a : b);
const sooner = (a: string, b: string): string => (a < b ? a : b);

/** Lowest and highest daily fare of each month that could be asked for. It says what the month costs, and is no fare for the day they fly. */
const liveMonths = async (env: TripEnv, from: Port, to: Port, nights: number | undefined, months: string[], market?: string): Promise<{ prices: TripMonthPrice[]; checked: string[] }> => {
  const range = startRange(env.brief, env.when.nights);
  const adults = partyOf(env.brief.adults).adults;
  const party = { people: adults, words: partyWords({ adults }) };
  const horizon = addDays(env.today, IGNAV_CALENDAR_DAYS_AHEAD);
  const answers = await Promise.all(
    months.map(async (month) => {
      const start = later(later(`${month}-01`, range.from), addDays(env.today, 1));
      const end = sooner(sooner(lastDayOf(month), range.to), horizon);
      if (start > end) return null;
      const r = await ignavCalendar({ from: from.iata, to: to.iata, start, end, ...(nights ? { nights } : {}), adults: env.brief.adults, market }, env.signal);
      return r.ok ? { month, days: r.days, checkedAt: r.checkedAt } : null;
    })
  );
  const prices = answers.flatMap((a): TripMonthPrice[] => {
    if (!a?.days.length) return [];
    const { currency } = a.days[0];
    const days = a.days.filter((d) => d.currency === currency).sort((x, y) => x.total - y.total);
    const [low, high] = [days[0], days[days.length - 1]];
    const src = liveSource(
      env, 'Ignav fare calendar',
      `${from.iata} to ${to.iata}${nights ? `, ${count(nights, 'night')}` : ', one way'}, for ${party.words}. Lowest day ${low.depart}: ${currency} ${low.total}. Highest day ${high.depart}: ${currency} ${high.total}. ${count(days.length, 'day')} with a price, read ${a.checkedAt.slice(0, 16).replace('T', ' ')} UTC.`
    );
    if (!src.length) return [];
    const each = (n: number) => money2(n / adults);
    return [{
      month: a.month, what: 'flight', low: each(low.total), ...(high.total > low.total ? { high: each(high.total) } : {}), currency, per: 'person', basis: 'estimate', when: a.month,
      // The same words for every month, so the board can compare them.
      covers: `${coversWords(nights ? 'round trip' : 'one way', party, false)}; lowest to highest day of the month`,
      how: `The cheapest day of the month is ${dayWords(low.depart)}, the dearest ${dayWords(high.depart)}.`, src
    }];
  });
  return { prices, checked: answers.filter((a) => !!a).map((a) => a!.month) };
};

// ----------------------------------------------------- seen by travellers ------

const SEEN_TITLE = 'Aviasales, fares seen by travellers in the last days';
const seenSource = (env: TripEnv, f: SeenFare, from: string, to: string): string[] =>
  env.book.src({
    url: f.url ?? 'https://www.aviasales.com/', title: SEEN_TITLE, credit: 'Aviasales, through Travelpayouts',
    snippet: `${from} to ${to}, leave ${f.depart}${f.back ? `, back ${f.back}` : ''}: ${f.currency} ${f.price} for one adult${f.stops === undefined ? '' : `, ${f.stops === 0 ? 'nonstop' : count(f.stops, 'stop')} on the way out`}${f.airlineCode ? `, airline ${f.airlineCode}` : ''}.`
  });

/** Trips of about the length asked for: a weekend fare says little about a fortnight. */
const nightsLike = (nights: number): { min: number; max: number } => {
  const slack = Math.max(3, Math.round(nights / 2));
  return { min: Math.max(1, nights - slack), max: nights + slack };
};
const nightsOf = (f: SeenFare): number | null => (f.back ? Math.round((Date.parse(f.back) - Date.parse(f.depart)) / 86_400_000) : null);

const seenMonths = async (env: TripEnv, from: Port, to: Port, round: boolean, months: string[], ask: string[], buyer: { market?: string; currency?: string }): Promise<TripMonthPrice[]> => {
  const like = nightsLike(env.when.nights);
  const base = { from: from.iata, to: to.iata, ...buyer };
  const [grouped, ...lists] = await Promise.all([
    seenByMonth({ ...base, ...(round ? { nights: like } : {}) }, env.signal),
    ...ask.map((m) => seenFares({ ...base, depart: m, ...(round ? { back: m } : {}) }, env.signal))
  ]);
  const all = [grouped, ...lists].flatMap((r) => (r.ok ? r.fares : []));
  const fits = all.filter((f) => {
    const n = nightsOf(f);
    return round ? n !== null && n >= like.min && n <= like.max : n === null;
  });
  return months.flatMap((month): TripMonthPrice[] => {
    const best = fits.filter((f) => monthOf(f.depart) === month).sort((a, b) => a.price - b.price)[0];
    if (!best) return [];
    const src = seenSource(env, best, from.iata, to.iata);
    if (!src.length) return [];
    return [{
      month, what: 'flight', low: best.price, currency: best.currency, per: 'person', basis: 'reported', when: best.depart,
      covers: `${round ? `round trip of ${like.min} to ${like.max} nights` : 'one way'}, economy, one adult; the lowest a traveller has seen lately`, src
    }];
  });
};

const seenOptions = (env: TripEnv, fares: SeenFare[], from: Port, to: Port, way: string, links: TripLink[]): TripOption[] => {
  const byAirline = new Map<string, SeenFare>();
  for (const f of [...fares].sort((a, b) => a.price - b.price)) {
    const who = `${f.airlineCode ?? ''}|${f.stops ?? ''}`;
    if (f.airlineCode && !byAirline.has(who)) byAirline.set(who, f);
  }
  return [...byAirline.values()].slice(0, MAX_OPTIONS).map((f, i): TripOption => {
    const src = seenSource(env, f, from.iata, to.iata);
    const leaves = clockOf(f.departs);
    return {
      key: `seen-${(f.flight ?? `${f.airlineCode}-${i}`).toLowerCase()}`, mode: 'flight', name: airlineName(f.airlineCode!), ...(f.stops !== undefined ? { stops: f.stops } : {}),
      ...(f.minutes ? { minutes: f.minutes, minutesBasis: 'reported' as const } : {}),
      ...(localTime(f.departs) ? { departs: localTime(f.departs) } : {}), ...(f.flight ? { flights: [f.flight] } : {}),
      price: { low: f.price, currency: f.currency, per: 'person', basis: 'reported', covers: `${way}, economy, one adult; a price a traveller has seen lately`, when: f.depart, src },
      pros: f.stops === 0 ? [{ text: 'Nonstop', src }] : [],
      cons: [...(f.stops && f.stops > 1 ? [{ text: `${f.stops} stops`, src }] : []), ...(leaves && leaves < '06:00' ? [{ text: `Leaves at ${leaves}`, src }] : [])],
      links: [...(f.url ? [{ label: 'Look for this fare', provider: 'Aviasales', template: f.url.replace(/[{}]/g, ''), note: `Opens ${dayWords(f.depart)}, the date this fare was seen for.` }] : []), ...links.slice(0, 2)],
      src
    };
  });
};

// ------------------------------------------------------ reported by pages ------

/** Sites that publish fares by month and can usually be read. */
const FARE_SITES = /(momondo|kayak|cheapflights|skyscanner|expedia|farecompare|faredetective|trip\.com|edreams|wego|cheapair|travelocity|orbitz|google\.[a-z.]+\/travel)/i;
/** Sellers of tickets, not airlines. */
const SELLERS = /^(kayak|momondo|skyscanner|expedia|cheapflights|trip com|google flights|google|priceline|orbitz|travelocity|kiwi|kiwi com|wego|edreams|opodo|booking com|cheapoair|flights?|airlines?|direct flights?)$/;

const DOLLAR_SITES: [RegExp, string][] = [[/\.com\.au$|\.au$/, 'AUD'], [/\.ca$/, 'CAD'], [/\.co\.nz$|\.nz$/, 'NZD'], [/\.sg$/, 'SGD'], [/\.hk$/, 'HKD'], [/\.mx$/, 'MXN']];
/** Which dollar a page means. A bare "$" on a .com page is US dollars wherever the reader lives, in Barbados as in Canada. */
const pageCurrency = (url: string, home?: string): string | undefined => {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return undefined;
  }
  const own = DOLLAR_SITES.find(([tail]) => tail.test(host))?.[1];
  if (own) return own;
  return home && !DOLLAR_CODES.includes(home) ? home : undefined;
};

const cityNames = (end: End): string[] => [...new Set([end.port.city, end.place.name.split(',')[0], end.port.iata].map((s) => s.trim()).filter((s) => s.length > 2))];

/** Does a page speak about this route, in this direction? */
export const aboutRoute = (doc: Pick<PullDoc, 'title' | 'text'>, from: string[], to: string[]): boolean => {
  const has = (names: string[]) => names.some((n) => isOnPage(doc.title, n) || isOnPage(doc.text, n));
  if (!has(from) || !has(to)) return false;
  const title = ` ${plain(doc.title)} `;
  const order = (a: string[], b: string[]) => a.some((x) => b.some((y) => new RegExp(` ${plain(x)}(?: \\w+){0,3} to(?: \\w+){0,3} ${plain(y)} `).test(title)));
  return !(order(to, from) && !order(from, to));
};

type Way = 'round trip' | 'one way' | null;
const wayIn = (words: string): Way => (/\b(round[- ]?trip|return (?:flight|fare|ticket|trip)s?|there and back)\b/i.test(words) ? 'round trip' : /\bone[- ]?way\b/i.test(words) ? 'one way' : null);

interface ReportedFare {
  months: string[];
  low: number;
  high?: number;
  currency: string;
  way: Way;
  when?: string;
  url: string;
}

/** The months a quote speaks of: YYYY-MM when it names a year that is still ahead, MM when it speaks of any year. */
export const reportedMonths = (words: string, quote: string, today: string): { months: string[]; when?: string } | null => {
  const months = monthsFrom(words).map((m) => String(m).padStart(2, '0'));
  if (!months.length || months.length > 6) return null;
  const year = /\b(20\d\d)\b/.exec(quote)?.[1];
  if (!year) return { months };
  const dated = months.map((m) => `${year}-${m}`);
  if (dated.every((m) => m >= monthOf(today))) return { months: dated };
  // A past month still says what that season costs, for a year and a half. Older than that it says nothing.
  const oldest = monthOf(addDays(today, -548));
  return dated.every((m) => m >= oldest) ? { months, when: dated[0] } : null;
};

const MONTH_WORD = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/g;
const PRICE_WORD = /(?:[$€£¥₹]|\b[A-Z]{3}\s?)\d[\d.,]*|\d[\d.,]*\s?(?:€|£|[A-Z]{3}\b|dollars|euros|pounds)/g;
/**
 * "March from $520, July from $960" holds two pairs. A price is taken for a month only when both stand at the same place
 * in their row; a sentence whose months and prices cannot be matched that way is left out.
 */
export const monthGoesWithPrice = (quote: string, month: string, price: string): boolean => {
  const [m, p] = [quote.indexOf(month), quote.indexOf(price)];
  const others = (re: RegExp, at: number, own: string) => [...quote.matchAll(re)].map((x) => x.index!).filter((i) => at < 0 || i < at || i >= at + own.length);
  const [months, prices] = [others(MONTH_WORD, m, month), others(PRICE_WORD, p, price)];
  if (!months.length || !prices.length) return true;
  return m >= 0 && p >= 0 && months.length === prices.length && months.filter((i) => i < m).length === prices.filter((i) => i < p).length;
};

const readReported = async (env: TripEnv, docs: PullDoc[], from: End, to: End, want: Way, window: string[]): Promise<TripMonthPrice[]> => {
  const route = `${from.port.city} (${from.port.iata}) to ${to.port.city} (${to.port.iata})`;
  const fares = await env.pull<ReportedFare>(
    {
      what: `Air fares for flights from ${route}, with the month or months each fare is for.`,
      example: { month: 'March', price: '$520', way: 'round trip' },
      rules: [
        'month: the month words exactly as written, for example "June to August". Leave out fares with no month.',
        'price: the fare exactly as written, with its currency sign.',
        'way: "round trip" or "one way" if the quote says it, otherwise empty.',
        'Leave out fares from other cities, savings, discounts and price differences.'
      ],
      copied: ['month', 'price'],
      max: 14,
      keep: (item, doc) => {
        const quote = item.quote ?? '';
        if (/\b(sav(?:e|es|ing|ings)|discounts?|cheaper by|less than|difference|% off)\b/i.test(quote)) return null;
        const when = reportedMonths(item.month ?? '', quote, env.today);
        const price = moneyFrom(item.price ?? '', pageCurrency(doc.url, env.brief.origin?.currency));
        if (!when || !price || !monthGoesWithPrice(quote, item.month ?? '', item.price ?? '')) return null;
        const way = wayIn(quote);
        // A one-way fare is not half of a round trip, and the other way about.
        if (way && way !== want) return null;
        return { ...when, ...price, way, url: doc.url };
      }
    },
    docs
  );
  return seriesOf(fares, window);
};

/** One price a month. The page that covers most months is the series; others only fill the months it leaves out. */
export const seriesOf = (fares: (ReportedFare & { src: string[] })[], windowMonths: string[]): TripMonthPrice[] => {
  const pages = new Map<string, (ReportedFare & { src: string[] })[]>();
  for (const f of fares) {
    const page = `${f.url}|${f.currency}|${f.way ?? ''}`;
    pages.set(page, [...(pages.get(page) ?? []), f]);
  }
  const wanted = new Set(windowMonths.flatMap((m) => [m, m.slice(5)]));
  const covers = (list: ReportedFare[]) => new Set(list.flatMap((f) => f.months).filter((m) => !wanted.size || wanted.has(m)).map((m) => m.slice(-2))).size;
  const ranked = [...pages.values()].sort((a, b) => Number(!!b[0].way) - Number(!!a[0].way) || covers(b) - covers(a));
  const out = new Map<string, TripMonthPrice>();
  for (const page of ranked) {
    const mine = new Map<string, TripMonthPrice>();
    for (const f of page) {
      for (const month of f.months) {
        if ((wanted.size && !wanted.has(month)) || out.has(month.slice(-2))) continue;
        const before = mine.get(month.slice(-2));
        if (before && before.low <= f.low) continue;
        mine.set(month.slice(-2), {
          month, what: 'flight', low: f.low, ...(f.high ? { high: f.high } : {}), currency: f.currency, per: 'person', basis: 'reported',
          covers: f.way ? `${f.way}, as the page reports it` : 'as the page reports it; it does not say one way or round trip', ...(f.when ? { when: f.when } : {}), src: f.src
        });
      }
    }
    mine.forEach((p, m) => out.set(m, p));
  }
  return [...out.values()].sort((a, b) => a.month.slice(-2).localeCompare(b.month.slice(-2)));
};

/** Who flies the route and how long it takes, as pages report it. */
const readAirlines = async (env: TripEnv, docs: PullDoc[], from: End, to: End, links: TripLink[]): Promise<TripOption[]> => {
  const found = await env.pull<{ airline: string; stops?: number; minutes?: number }>(
    {
      what: `Airlines that fly from ${from.port.city} (${from.port.iata}) to ${to.port.city} (${to.port.iata}), with the number of stops and the flight time.`,
      example: { airline: 'TAP Air Portugal', stops: 'nonstop', duration: '7 hours 35 minutes' },
      rules: ['stops: the words for it exactly as written ("nonstop", "direct", "1 stop"), or empty.', 'duration: the flight time exactly as written, or empty.', 'Only airlines on this route, one item each.'],
      copied: ['stops', 'duration'],
      named: ['airline'],
      max: 6,
      keep: (item) => {
        const airline = (item.airline ?? '').trim();
        if (airline.length < 3 || airline.length > 40 || SELLERS.test(plain(airline)) || !isOnPage(item.quote ?? '', airline)) return null;
        const said = item.stops ?? '';
        const stops = /\b(non[- ]?stop|direct)\b/i.test(said) ? 0 : /\b(\d)\s*(?:or more\s*)?stops?\b/i.exec(said)?.[1];
        const minutes = minutesFrom(item.duration ?? '');
        // Under half an hour or over two days is a figure about something else.
        const real = minutes && minutes >= 30 && minutes <= 2_880 ? minutes : null;
        if (stops === undefined && !real) return null;
        return { airline, ...(stops !== undefined ? { stops: Number(stops) } : {}), ...(real ? { minutes: real } : {}) };
      }
    },
    docs
  );
  const one = new Map<string, TripOption>();
  for (const f of found) {
    const id = plain(f.airline);
    if (one.has(id)) continue;
    one.set(id, {
      key: `told-${id.replace(/ /g, '-')}`, mode: 'flight', name: f.airline, ...(f.stops !== undefined ? { stops: f.stops } : {}),
      ...(f.minutes ? { minutes: f.minutes, minutesBasis: 'reported' as const } : {}),
      pros: f.stops === 0 ? [{ text: 'Nonstop', src: f.src }] : [], cons: [], links: links.slice(0, 2), src: f.src
    });
  }
  return [...one.values()].slice(0, MAX_OPTIONS);
};

// ------------------------------------------------------------------ job ------

/** The airports themselves, so a leg always has a real distance and links even when no fare was found. */
const portSource = (env: TripEnv, ...ports: Port[]): string[] =>
  env.book.src({
    url: 'https://ourairports.com/data/', title: 'OurAirports', credit: 'OurAirports, public domain',
    snippet: ports.map((p) => `${p.iata}: ${p.name}, ${p.city}, ${p.lat}, ${p.lng}`).join('. ')
  });

const plainOption = (env: TripEnv, from: End, to: End, links: TripLink[], prefix: string): TripOption => {
  const src = portSource(env, from.port, to.port);
  return {
    key: `${prefix}-any`, mode: 'flight', name: `Flights ${from.port.iata} to ${to.port.iata}, any airline`, km: Math.round(kmBetween(from.port, to.port)), pros: [], cons: farPoints(env, from, to), links, src
  };
};

/** An airport well outside the town is worth knowing before booking. */
const farPoints = (env: TripEnv, ...ends: End[]): TripPoint[] =>
  ends.filter((e) => e.port.km > 60).map((e) => ({ text: `${e.port.iata} is ${e.port.km} km from ${e.place.name} in a straight line`, src: portSource(env, e.port) }));

const inTime = <T>(work: Promise<T>, ms: number, instead: T): Promise<T> => {
  if (ms <= 0) return Promise.resolve(instead);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<T>((done) => { timer = setTimeout(() => done(instead), ms); })]).finally(() => clearTimeout(timer));
};

const gap = (key: string, text: string, links: TripLink[]): TripGap => ({ key, section: 'flights', text, links });

/** Flights between two far stops, for the day they move on. */
const betweenLegs = async (env: TripEnv, market?: string): Promise<{ legs: TripLeg[]; live: number }> => {
  const { brief } = env;
  const pairs = brief.stops.slice(1).flatMap((stop, i) => {
    const from = endFor(brief.stops[i]);
    const to = endFor(stop);
    if (!from || !to || from.port.iata === to.port.iata || kmBetween(from.place, to.place) < BETWEEN_KM || from.port.km > 150 || to.port.km > 150) return [];
    return [{ from, to, day: dayOfStop(brief, i + 1) }];
  });
  let live = 0;
  const legs = await Promise.all(
    pairs.map(async ({ from, to, day }, i): Promise<TripLeg> => {
      const links = day === null ? flightLinks(from.port.iata, to.port.iata, { way: 'out' }).map((l) => ({ ...l, note: 'Opens on the first day of the trip: pick your day there.' })) : flightLinks(from.port.iata, to.port.iata, { day });
      const key = `fly-${from.place.key}-${to.place.key}`;
      const date = day === null ? null : addDays(env.when.start, Math.min(day, env.when.nights));
      const party = partyOf(brief.adults, brief.children, brief.childAges);
      const said = { people: party.people, words: partyWords(party) };
      const r = date && i < MAX_BETWEEN && ignavOn() && date <= addDays(env.today, IGNAV_DAYS_AHEAD)
        ? await ignavFares({ legs: [{ from: from.port.iata, to: to.port.iata, date }], ...party, market }, env.signal)
        : null;
      const fares = r?.ok ? pickFares(r.fares, 3) : [];
      live += fares.length;
      const options = r?.ok && date ? optionsFrom(env, fares, 0, 'one way', said, links, date, key, true, r.checkedAt) : [];
      return tripLeg(key, 'between', from, to, options.length ? options : [plainOption(env, from, to, links, key)]);
    })
  );
  return { legs, live };
};

const run = async (env: TripEnv): Promise<TripJobResult> => {
  const began = Date.now();
  const left = () => JOB_MS - SPARE_MS - (Date.now() - began);
  const { brief, when } = env;
  if (brief.refuse?.includes('flight')) return nothing('You said no flights, so none were looked up.');
  if (!brief.stops.length) return nothing('Pick a place to go and flights can be looked up.');
  if (!brief.origin) {
    return nothing('Say where you start from and flights can be looked up.', [
      gap('gap-fly-origin', 'Flights need the city you start from.', [{ label: 'Search flights', provider: 'Google Flights', template: 'https://www.google.com/travel/flights?hl=en' }])
    ]);
  }

  const market = brief.origin.countryCode;
  const buyer = { market, currency: brief.origin.currency };
  const route = routeFor(brief);
  if (!route) {
    const between = await betweenLegs(env, market);
    if (between.legs.length) {
      return { patch: { legs: between.legs }, state: between.live ? 'ready' : 'partial', note: 'Home and the trip are close enough to go by road or rail. Looked at flights between far stops only.' };
    }
    const km = Math.round(kmBetween(brief.origin, brief.stops[0]));
    return nothing(
      km >= MIN_KM ? 'No airport with scheduled flights was found near one end of the trip.' : `${brief.origin.name} and ${brief.stops[0].name} are ${km} km apart: too near to be worth flying. See ground transport.`
    );
  }

  const back = endOf(when);
  const party = partyOf(brief.adults, brief.children, brief.childAges);
  const said = { people: party.people, words: partyWords(party) };
  const { shape, out, home } = route;
  const main = (out ?? home)!;
  const twoWay = shape === 'round' || shape === 'jaw';
  const outLinks = out ? flightLinks(out.from.port.iata, out.to.port.iata, { way: shape === 'round' ? 'round' : 'out' }) : [];
  const homeLinks = home ? flightLinks(home.from.port.iata, home.to.port.iata, { way: 'back' }) : [];
  const mainLinks = out ? outLinks : homeLinks;
  const windowMonths = (() => {
    const range = startRange(brief, when.nights);
    return monthsBetween(range.from, range.to);
  })();
  const opening = monthOf(when.start);
  const checkMonths = monthsToCheck(windowMonths, opening);
  // The month fares are for the way out and back to the first airport; only trips one way are priced one way.
  const [mFrom, mTo] = [main.from.port, main.to.port];

  // ---- live fares for the opening dates
  const exact = async (): Promise<TripLeg[]> => {
    if (!ignavOn() || back > addDays(env.today, IGNAV_DAYS_AHEAD) || when.start < env.today) return [];
    const there = out && { from: out.from.port.iata, to: out.to.port.iata, date: when.start };
    const homeward = home && { from: home.from.port.iata, to: home.to.port.iata, date: back };
    const search = (legs: { from: string; to: string; date: string }[]) => ignavFares({ legs, ...party, market }, env.signal);
    if (there && homeward) {
      const r = await search([there, homeward]);
      if (r.ok && r.fares.length) {
        const way = shape === 'round' ? 'round trip' : `there and home from ${home!.from.port.iata}`;
        const fares = pickFares(r.fares);
        return [
          tripLeg('leg-out', 'main', out!.from, out!.to, optionsFrom(env, fares, 0, way, said, outLinks, when.start, 'out', true, r.checkedAt)),
          tripLeg('leg-home', 'main', home!.from, home!.to, optionsFrom(env, fares, 1, way, said, homeLinks, back, 'home', false, r.checkedAt))
        ];
      }
      if (shape === 'round' || (r.ok === false && r.why !== 'refused')) return [];
    }
    // One ticket for each direction.
    const one = async (ask: typeof there, at: { from: End; to: End } | undefined, key: string, links: TripLink[]) => {
      if (!ask || !at) return null;
      const r = await search([ask]);
      return r.ok && r.fares.length ? tripLeg(key === 'out' ? 'leg-out' : 'leg-home', 'main', at.from, at.to, optionsFrom(env, pickFares(r.fares), 0, 'one way', said, links, ask.date, key, true, r.checkedAt)) : null;
    };
    return (await Promise.all([one(there, out, 'out', outLinks), one(homeward, home, 'home', homeLinks)])).filter((l): l is TripLeg => !!l);
  };

  const seenExact = async (): Promise<TripLeg[]> => {
    if (!travelpayoutsOn()) return [];
    const day = out ? when.start : back;
    const r = await seenFares({ from: mFrom.iata, to: mTo.iata, ...buyer, depart: day, ...(shape === 'round' ? { back } : {}) }, env.signal);
    const fares = r.ok ? r.fares.filter((f) => f.depart === day && (shape === 'round' ? f.back === back : !f.back)) : [];
    const options = seenOptions(env, fares, mFrom, mTo, shape === 'round' ? 'round trip' : 'one way', mainLinks);
    return options.length ? [tripLeg(out ? 'leg-out' : 'leg-home', 'main', main.from, main.to, options)] : [];
  };

  const readPages = async () => {
    const [a, b] = [main.from.port, main.to.port];
    const names = [cityNames(main.from), cityNames(main.to)] as const;
    const [fares, airlines] = await Promise.all([
      env.research(`cheap flights ${a.city} (${a.iata}) to ${b.city} (${b.iata}) average price by month`, { pages: 4, prefer: FARE_SITES }),
      env.research(`${a.city} ${a.iata} to ${b.city} ${b.iata} which airlines fly nonstop flight time`, { pages: 3 })
    ]);
    const about = (docs: PullDoc[]) => docs.filter((d) => aboutRoute(d, names[0], names[1]));
    const [fareDocs, routeDocs] = [about(fares.docs), about(airlines.docs)];
    const every = [...new Map([...routeDocs, ...fareDocs].map((d) => [d.url, d])).values()];
    const [months, options] = await Promise.all([readReported(env, fareDocs, main.from, main.to, twoWay ? 'round trip' : 'one way', windowMonths), readAirlines(env, every, main.from, main.to, mainLinks)]);
    return { months, airlines: options, pages: every.length, status: fares.status };
  };

  // Without a key, pages are the only source, so reading starts at once. With one, it waits to see what is missing.
  const keyed = ignavOn() || travelpayoutsOn();
  const early = keyed ? null : readPages();
  // If the run is stopped while the services are still answering, nobody is left to hear about it.
  early?.catch(() => undefined);

  const [liveLegs, live, seen, seenDates, between] = await Promise.all([
    exact(),
    ignavOn() ? liveMonths(env, mFrom, mTo, twoWay ? when.nights : undefined, checkMonths, market) : { prices: [], checked: [] },
    travelpayoutsOn() ? seenMonths(env, mFrom, mTo, twoWay, windowMonths, checkMonths, buyer) : [],
    seenExact(),
    betweenLegs(env, market)
  ]);

  const months: TripMonthPrice[] = [...live.prices];
  const has = (month: string) => months.some((p) => p.month === month || p.month === month.slice(5));
  // The exact fares speak for the opening month when its calendar did not answer.
  const best = liveLegs[0]?.options.find((o) => o.price)?.price;
  if (best && !has(opening) && (shape !== 'jaw' || liveLegs[1]?.options.every((o) => !o.price))) {
    months.push({ ...best, month: opening, what: 'flight', covers: `${best.covers}; for these exact dates only` });
  }
  for (const p of seen) if (!has(p.month)) months.push(p);

  const haveExact = liveLegs.length > 0;
  // Pages also say who flies there, which is worth reading when no service named an airline.
  const needPages = !months.length || (!haveExact && !seenDates.length);
  const pages = needPages ? await inTime(early ?? readPages(), left(), null) : null;
  const told = !months.length && pages ? pages.months : [];
  months.push(...told);

  // ---- legs
  const legs: TripLeg[] = [];
  const legOut = liveLegs.find((l) => l.key === 'leg-out');
  const legHome = liveLegs.find((l) => l.key === 'leg-home');
  const mainKey = out ? 'leg-out' : 'leg-home';
  const others = (key: string): TripOption[] => (key === mainKey ? (seenDates[0]?.options ?? pages?.airlines ?? []) : []);
  if (out) legs.push(legOut ?? tripLeg('leg-out', 'main', out.from, out.to, [...others('leg-out'), plainOption(env, out.from, out.to, outLinks, 'out')]));
  if (home && (legHome || shape !== 'round')) {
    legs.push(legHome ?? tripLeg('leg-home', 'main', home.from, home.to, [...others('leg-home'), plainOption(env, home.from, home.to, homeLinks, 'home')]));
  }
  for (const l of [legOut, legHome]) if (l) l.options.forEach((o) => o.cons.push(...(l === legOut ? farPoints(env, out!.from, out!.to) : farPoints(env, home!.from, home!.to))));
  legs.push(...between.legs);

  // ---- gaps
  const gaps: TripGap[] = [];
  if (!haveExact) {
    const beyond = ignavOn() && back > addDays(env.today, IGNAV_DAYS_AHEAD);
    const words = beyond
      ? 'These dates are more than a year away, further than the fare service looks.'
      : live.prices.length
        ? 'Only the lowest fares of a month could be checked, not these exact dates. The exact fare is one click away.'
        : months.length || seenDates.length
          ? 'The fares here are ones others have seen or reported. The exact fare for your dates is one click away.'
          : 'No fare could be checked here. These open live fares for your dates.';
    gaps.push(gap('gap-fly-exact', words, [...(outLinks.length ? outLinks : homeLinks), ...(shape === 'jaw' ? homeLinks.slice(0, 2).map((l) => ({ ...l, label: 'Fares for the way home' })) : [])]));
  }
  if (brief.children && !party.childAges && (haveExact || between.live)) {
    gaps.push(gap('gap-fly-ages', 'These fares count every child with a seat of their own, because no ages are known. Give the ages where you book: the price can change, above all for a baby.', mainLinks.slice(0, 1)));
  }
  const missing = windowMonths.filter((m) => !has(m));
  if (missing.length) {
    const [first] = mainLinks;
    // "No fare was found" is only true of a month somebody was asked about; a long window has more of them than are asked.
    const wide = travelpayoutsOn() || !!pages?.pages;
    const none = missing.filter((m) => wide || live.checked.includes(m));
    const unasked = missing.filter((m) => !none.includes(m));
    const words = !months.length
      ? !pages || pages.status === 'error'
        ? 'Fares by month could not be checked just now.'
        : 'No source with fares by month was found for this route.'
      : [
          none.length ? `No fare was found for ${monthWords(none)}.` : '',
          unasked.length ? `The fares of ${monthWords(unasked)} were not looked up.` : '',
          'Move the dates there and open the link to see one.'
        ].filter(Boolean).join(' ');
    gaps.push(gap('gap-fly-months', words, first ? [first, ...mainLinks.slice(1, 2)] : []));
  }

  // ---- what was done, in one line
  const liveCount = liveLegs[0]?.options.length ?? 0;
  const done = [
    liveCount ? `Found ${count(liveCount, 'live fare')} worth showing from ${main.from.port.iata} to ${main.to.port.iata}` : '',
    live.checked.length ? `checked ${monthWords(live.checked)} day by day` : '',
    seen.length || seenDates.length ? `found fares travellers have seen for ${seen.length ? count(seen.length, 'month') : 'your dates'}` : '',
    pages?.pages ? `read ${count(pages.pages, 'page')} and kept fares for ${count(told.length, 'month')}` : ''
  ].filter(Boolean);
  const text = done.length ? `${joined(done)}.` : 'No fares could be read, so the board gives links for your dates.';
  const jaw = shape === 'jaw' && live.prices.length + seen.length + told.length ? ` Month prices are for a round trip to ${mTo.city}; flying home from ${home!.from.place.name.split(',')[0]} can cost more or less.` : '';
  return {
    patch: { legs, monthPrices: months.sort((a, b) => a.month.localeCompare(b.month)), gaps },
    state: haveExact && months.length ? 'ready' : 'partial',
    note: `${text[0].toUpperCase()}${text.slice(1)}${jaw}`
  };
};

export const flightsJob: TripJob = {
  section: 'flights',
  step: 'trip_flights',
  ms: JOB_MS,
  key: (brief: TripBrief, when: TripWhen) =>
    JSON.stringify([
      [brief.origin, ...brief.stops].map((p) => (p ? [p.key, p.name, p.lat, p.lng, p.airport?.iata ?? '', p.nights ?? 0] : null)),
      brief.origin?.countryCode, brief.origin?.currency, brief.windowFrom, brief.windowTo, when.start, when.nights, brief.adults, brief.children ?? 0, agesOf(brief),
      !!brief.refuse?.includes('flight'), !!brief.prefer?.includes('flight')
    ]),
  run
};
