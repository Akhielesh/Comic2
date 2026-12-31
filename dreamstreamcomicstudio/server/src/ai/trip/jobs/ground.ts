// Ground transport: how to do every move of the trip without a plane, and how to get around at each stop.
//
// For each move, side by side: public transport and the drive from Google Routes (with a key), ferries from
// Ferryhopper, road times from OpenStreetMap, and what operators, airports and travel guides write (groundRead.ts
// decides what of that may stand). A figure is shown with who said it; a move nobody answers becomes a gap with
// links for that exact pair.

import { NO_LATE_WORDS } from '../../../../../shared/trip/landing.js';
import { addDays } from '../../../../../shared/trip/when.js';
import type { TripBrief, TripGap, TripLeg, TripLink, TripMode, TripOption, TripPlace, TripPoint, TripWhen } from '../../../../../shared/trip/types.js';
import { hostOf } from '../../tools/http.js';
import { airportByCode, kmBetween, nearestAirports } from '../../../lib/airports.js';
import { FERRY_CREDIT, ferries, type FerryAnswer } from '../../../lib/travel/ferryhopper.js';
import { GOOGLE_CREDIT, googleDrive, googleTransit, hasGoogleRoutes, localMoment, scheduleDay, transitCovered, type TransitRoute } from '../../../lib/travel/googleRoutes.js';
import { OSRM_CREDIT, roadTimes, type RoadMode, type RoadTime } from '../../../lib/travel/osrm.js';
import { fetchGuide, WIKIVOYAGE_CREDIT, type Guide } from '../../../lib/travel/wikivoyage.js';
import { pageKey } from '../book.js';
import { nothing, type SearchAnswer, type TripEnv, type TripJob, type TripJobResult } from '../contract.js';
import { dayOfStop, directionsLink, directionsMode, groundLinks, mapLink, placeWords, rideLinks } from '../links.js';
import type { PullDoc, Pulled } from '../pull.js';
import { plain } from '../read.js';
import { aroundSpec, byMeter, isOfficial, journeySpec, lasting, mergeWays, modeWord, otherNames, travelLines, type End, type Fact, type SourcedFact, type Way } from './groundRead.js';

const JOB_MS = 20_000;
/** Nothing is waited for after this, so there is always time to put together what was found. */
const LAST_MS = 17_500;
const MAX_SEARCHES = 5;
const MOST_SEARCHES = 8;
const MAX_OPTIONS = 6;
/** From this many journeys with the same thing missing, one line says it for all. */
const TOGETHER = 4;
/** The same distances the flights job uses, so a move is never left to the other one by both. */
const FLY_KM = 250;
const FLY_KM_ASKED = 120;
const FLY_BETWEEN_KM = 400;
/** Beyond this, going by land is only looked up for someone who will not fly or asked for it. */
const LAND_KM = 900;
const LAND_KM_ASKED = 1_800;
/** Leaving after breakfast: the time of day timetables are read for, so what they say of the day is said of the morning. */
export const LEAVE_HOUR = 9;

const tens = (km: number): string => (Math.round(km / 10) * 10).toLocaleString('en-US');

// ---------------------------------------------------------------- moves ------

export interface Move {
  key: string;
  kind: TripLeg['kind'];
  role: 'main' | 'between' | 'arrive' | 'depart' | 'home';
  from: End;
  to: End;
  /** Days after leaving home. Null when the nights at an earlier stop are not known. */
  day: number | null;
  /** Straight line. */
  km: number;
  /** The same road as this earlier move, the other way. */
  backOf?: string;
}

const placeEnd = (p: TripPlace): End => ({
  key: p.key, name: p.name, ...(p.region ? { region: p.region } : {}), country: p.country, countryCode: p.countryCode, lat: p.lat, lng: p.lng, tz: p.tz, currency: p.currency
});
const portEnd = (p: TripPlace): End | null => {
  const known = p.airport ? airportByCode(p.airport.iata) : nearestAirports(p.lat, p.lng, { country: p.countryCode, max: 1 })[0];
  if (!known) return null;
  const name = `${p.airport?.name ?? known.name} (${known.iata})`;
  const abroad = !!p.countryCode && known.country !== p.countryCode;
  return {
    key: name, name, lat: known.lat, lng: known.lng, iata: known.iata, city: known.city, countryCode: known.country, tz: p.tz,
    ...(abroad ? {} : { country: p.country, currency: p.currency })
  };
};

const LAND: TripMode[] = ['train', 'bus', 'shuttle', 'car', 'ferry'];

/** Every move of the trip that can be made on the ground, in travel order. */
export const planMoves = (brief: TripBrief): Move[] => {
  const { stops } = brief;
  if (!stops.length) return [];
  const [first, last] = [stops[0], stops[stops.length - 1]];
  const noFly = !!brief.refuse?.includes('flight');
  const landLimit = noFly || brief.prefer?.some((m) => LAND.includes(m)) ? LAND_KM_ASKED : LAND_KM;
  const flyFrom = brief.prefer?.includes('flight') ? FLY_KM_ASKED : FLY_KM;
  const lastDay = brief.nights;
  const out: Move[] = [];
  const add = (role: Move['role'], kind: Move['kind'], from: End | null, to: End | null, day: number | null): void => {
    if (!from || !to) return;
    const km = kmBetween(from, to);
    if (km < 0.5) return;
    out.push({ key: `ground-${slug(from.iata ?? from.key)}-${slug(to.iata ?? to.key)}`, kind, role, from, to, day, km });
  };

  const { origin: home } = brief;
  const apart = home ? kmBetween(home, first) : Infinity;
  const [homePort, firstPort, lastPort] = [home ? portEnd(home) : null, portEnd(first), portEnd(last)];
  const flies = !noFly && (!home || (apart >= flyFrom && homePort?.iata !== firstPort?.iata));

  if (home && apart <= landLimit) add('main', 'main', placeEnd(home), placeEnd(first), 0);
  if (flies) {
    if (home) add('home', 'local', placeEnd(home), homePort, 0);
    add('arrive', 'local', firstPort, placeEnd(first), 0);
  }
  stops.slice(1).forEach((stop, i) => {
    const before = stops[i];
    const km = kmBetween(before, stop);
    const day = dayOfStop(brief, i + 1);
    if (km <= LAND_KM_ASKED) add('between', 'between', placeEnd(before), placeEnd(stop), day);
    const [a, b] = [portEnd(before), portEnd(stop)];
    if (!noFly && km >= FLY_BETWEEN_KM && a?.iata !== b?.iata) add('arrive', 'local', b, placeEnd(stop), day);
  });
  // One stop: the way back is the way there.
  if (stops.length > 1) {
    if (flies) {
      // Two airports close together: the ticket home is from the first (flights.ts).
      const port = firstPort && lastPort && kmBetween(firstPort, lastPort) < FLY_KM ? firstPort : lastPort;
      add('depart', 'local', placeEnd(last), port, lastDay);
    } else if (home && kmBetween(last, home) <= landLimit) add('main', 'main', placeEnd(last), placeEnd(home), lastDay);
  }

  const seen = new Set<string>();
  const moves = out.filter((m) => !seen.has(m.key) && seen.add(m.key));
  // Going back the way they came is not asked twice: Aguas Calientes to Cusco airport is the train back to Cusco.
  return moves.flatMap((m, i) => {
    const there = m.role === 'depart' || m.role === 'main' ? moves.slice(0, i).find((o) => !o.backOf && kmBetween(o.from, m.to) <= 25 && kmBetween(o.to, m.from) <= 5) : undefined;
    if (!there) return [m];
    if (there.role === 'arrive') return []; // Straight back to the airport of a stop: the arrival already says how.
    return [{ ...m, to: there.from, key: `ground-${slug(m.from.key)}-${slug(there.from.key)}`, km: there.km, backOf: there.key, ...(m.role === 'depart' ? { kind: 'between' as const } : {}) }];
  });
};

const slug = (s: string): string => plain(s).replace(/ /g, '-').slice(0, 40) || 'x';

// -------------------------------------------------------------- searches ------

const ROLE_FIRST: Record<Move['role'], number> = { main: 0, between: 0, arrive: 1, depart: 2, home: 3 };
/** Sites that carry other people's prices without leave, or nothing a page reader can use. */
const SKIP = /rome2rio|omio\.|busbud|12go|virail|wanderu|moovit|numbeo|youtube|facebook|instagram|tiktok|pinterest|quora|tripadvisor|reddit|\bx\.com|twitter/i;
const PREFER = /rail|train|bahn|bus|ferr|metro|transit|transport|airport|aeropuerto|aeroport|taxi|\.gov|\.gob|\.gouv|\.go\.|wikivoyage/i;

export interface Ask {
  move: Move;
  query: string;
}
/** A few searches, the longest and least known moves first; one long move is asked in two ways when there is room. */
export const planSearches = (moves: Move[], brief: Pick<TripBrief, 'prefer' | 'refuse'>): Ask[] => {
  const open = moves.filter((m) => !m.backOf).sort((a, b) => ROLE_FIRST[a.role] - ROLE_FIRST[b.role] || b.km - a.km);
  const want = (['train', 'bus', 'shuttle', 'ferry'] as TripMode[]).filter((m) => !brief.refuse?.includes(m));
  const liked = want.filter((m) => brief.prefer?.includes(m));
  const ways = (liked.length ? liked : want.filter((m) => m !== 'shuttle')).join(' ');
  // People write "Cusco airport", not the name of the pilot it honours.
  const portName = (e: End) => {
    const name = e.name.replace(/\s*\([A-Z]{3}\)$/, '');
    return e.city && !plain(name).includes(plain(e.city)) ? `${e.city} airport` : name;
  };
  const city = (e: End) => (e.iata ? portName(e) : placeWords({ name: e.name, region: e.region, country: e.country }));
  // Eight towns are seven journeys nobody may skip: a longer list asks a little more.
  const most = Math.max(MAX_SEARCHES, Math.min(MOST_SEARCHES, open.filter((m) => m.role === 'main' || m.role === 'between').length));
  const asks = open.slice(0, most).map((move): Ask => {
    const [a, b] = [city(move.from), city(move.to)];
    if (move.role === 'arrive') return { move, query: `${a} ${move.from.iata} to ${b} city centre taxi fare official train bus` };
    if (move.to.iata) return { move, query: `${a} to ${b} ${move.to.iata} taxi fare train bus official` };
    return { move, query: `${a} to ${b} ${ways} official timetable fare` };
  });
  const long = open.find((m) => (m.role === 'main' || m.role === 'between') && m.km >= 30);
  if (long && asks.length < most) asks.push({ move: long, query: `how to get from ${city(long.from)} to ${city(long.to)} price time` });
  return asks;
};

// ---------------------------------------------------------- facts from data ------

const refused = (brief: Pick<TripBrief, 'refuse'>, mode: TripMode): boolean => !!brief.refuse?.includes(mode);

const niceDay = (day: string): string =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)).replace(',', '');

const noBraces = (url: string): string => url.replace(/\{/g, '%7B').replace(/\}/g, '%7D');

/** A fact from a timetable, with the moment its first ride leaves (UTC). */
export type TimetableFact = SourcedFact & { leaves?: string };

/** What Google says about public transport, one fact per kind and company. `at`: "23:40", when it was not asked for the usual hour. */
export const transitFacts = (env: { brief: Pick<TripBrief, 'refuse'>; book: Pick<TripEnv['book'], 'src'> }, move: Move, routes: TransitRoute[], on: { day: string; exact: boolean; at?: string }): TimetableFact[] => {
  const seen = new Set<string>();
  const url = directionsLink(move.from, move.to, 'transit').template;
  return routes
    .filter((r) => !r.rides.some((x) => refused(env.brief, x.mode)))
    .sort((a, b) => a.minutes - b.minutes)
    .flatMap((r): TimetableFact[] => {
      const main = [...r.rides].sort((a, b) => b.minutes - a.minutes)[0];
      const single = r.rides.length === 1;
      const lines = r.rides.map((x) => x.line ?? x.agency ?? modeWord(x.mode)).join(', then ');
      const name = (single && main.agency && main.line && !plain(main.line).includes(plain(main.agency)) ? `${main.agency} ${main.line}` : lines).slice(0, 90);
      const mark = `${main.mode}|${single ? main.agency ?? name : name}`;
      if (seen.has(mark) || seen.size >= 3) return [];
      seen.add(mark);
      const src = env.book.src({
        url,
        title: `Google Maps: ${move.from.name} to ${move.to.name}`,
        snippet: `Leaving after ${on.at ?? `${LEAVE_HOUR}:00`} on ${niceDay(on.day)}: ${lines}. ${lasting(r.minutes)} from door to door.`,
        credit: GOOGLE_CREDIT
      });
      const agencies = r.rides.filter((x, i) => x.agency && x.agencyUrl && r.rides.findIndex((y) => y.agency === x.agency) === i).slice(0, 2);
      return [
        {
          mode: main.mode,
          name,
          who: single && main.agency ? main.agency : name,
          minutes: r.minutes,
          stops: r.rides.length - 1,
          // A fare off the usual timetable is for no one day: the line beside it says which day it was read for.
          ...(r.fare ? { price: { low: r.fare.amount, currency: r.fare.currency, per: 'person', trip: 'one way', ...(on.exact ? { when: on.day } : {}) } } : {}),
          ...(single && main.everyMinutes ? { runs: `Every ${main.everyMinutes} minutes ${on.at ? 'at that hour' : 'in the morning'}` } : {}),
          ...(r.leaves ? { leaves: r.leaves } : {}),
          ...(on.exact ? {} : { cons: [`Typical schedule, read for ${niceDay(on.day)}`] }),
          links: agencies.map((x): TripLink => ({ label: 'Operator site', provider: x.agency!, template: noBraces(x.agencyUrl!) })),
          basis: on.exact ? 'live' : 'reported',
          url,
          src
        }
      ];
    });
};

const ferryFacts = (env: TripEnv, day: string, exact: boolean, answer: FerryAnswer): SourcedFact[] => {
  if (answer.state !== 'ok') return [];
  const byOperator = new Map<string, typeof answer.sailings>();
  for (const s of answer.sailings) byOperator.set(s.operator, [...(byOperator.get(s.operator) ?? []), s]);
  return [...byOperator].map(([operator, list]): SourcedFact => {
    const prices = list.map((s) => s.euros).filter((n): n is number => !!n);
    const times = list.map((s) => s.minutes).filter((n): n is number => !!n).sort((a, b) => a - b);
    const cheapest = [...list].sort((a, b) => (a.euros ?? Infinity) - (b.euros ?? Infinity))[0];
    const url = cheapest.link ?? 'https://www.ferryhopper.com/en/';
    const [low, high] = [Math.min(...prices), Math.max(...prices)];
    return {
      mode: 'ferry',
      name: operator,
      ...(times.length ? { minutes: times[Math.floor((times.length - 1) / 2)] } : {}),
      stops: Math.min(...list.map((s) => s.changes)),
      runs: `${list.length} ${list.length === 1 ? 'sailing' : 'sailings'} on ${niceDay(day)}`,
      ...(prices.length ? { price: { low, ...(high > low ? { high } : {}), currency: 'EUR', per: 'person', trip: 'one way', when: day } } : {}),
      ...(cheapest.link ? { links: [{ label: 'Book this ferry', provider: 'Ferryhopper', template: cheapest.link, note: `Opens on ${niceDay(day)}.` }] } : {}),
      basis: exact ? 'live' : 'reported',
      url,
      src: env.book.src({
        url,
        title: `Ferryhopper: ${cheapest.fromPort} to ${cheapest.toPort}`,
        snippet: list.slice(0, 4).map((s) => `${operator} ${s.fromPort} ${s.departs.slice(11)} to ${s.toPort} ${s.arrives.slice(11)}`).join('; '),
        credit: FERRY_CREDIT
      })
    };
  });
};

const ROAD: Record<RoadMode, { mode: TripMode; engine: string; words: string }> = {
  drive: { mode: 'car', engine: 'fossgis_osrm_car', words: 'by road, without traffic' },
  walk: { mode: 'walk', engine: 'fossgis_osrm_foot', words: 'on foot' },
  bike: { mode: 'bike', engine: 'fossgis_osrm_bike', words: 'by bike' }
};

interface Road extends RoadTime {
  src: string[];
}
const roadFrom = (env: TripEnv, move: Move, mode: RoadMode, time: RoadTime, google: boolean): Road => {
  const ends = [move.from, move.to].map((e) => `${e.lat},${e.lng}`).join(';');
  return {
    ...time,
    src: env.book.src({
      url: google ? directionsLink(move.from, move.to, 'driving').template : `https://www.openstreetmap.org/directions?engine=${ROAD[mode].engine}&route=${encodeURIComponent(ends)}`,
      title: google ? `Google Maps: ${move.from.name} to ${move.to.name}` : `OpenStreetMap route: ${move.from.name} to ${move.to.name}`,
      snippet: `Worked out on the road map: ${time.km} km ${ROAD[mode].words}, ${lasting(time.minutes)}.`,
      credit: google ? GOOGLE_CREDIT : OSRM_CREDIT
    })
  };
};

// --------------------------------------------------------------- options ------

const PUBLIC: TripMode[] = ['train', 'bus', 'shuttle', 'ferry', 'metro'];
/** "bus or taxi": the ways of these, as they stand in a sentence. */
const wayWords = (options: TripOption[]): string => {
  const all = [...new Set(options.map((o) => modeWord(o.mode).toLowerCase()))];
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} or ${all[all.length - 1]}` : all[0];
};
/** Words that say something about the end of the day. */
const LATE = /\b(?:last|nights?|midnight|late|24[- ]?h(?:ours?)?|round the clock|around the clock|any hour|until|till)\b|\d\s*(?:am|pm|a\.m\.|p\.m\.)|\d{1,2}[:.]\d{2}/i;
/** Ways inside a town that a map search finds the stops of. */
const RAILS: TripMode[] = ['metro', 'train', 'ferry'];

const linksFor = (way: Way, move: Move, facts: SourcedFact[]): TripLink[] => {
  const own = facts.find((f) => f.mode === way.mode && !f.generic && way.src.some((s) => f.src.includes(s)) && isOfficial(f.url, f.name));
  const out: TripLink[] = [...way.links];
  if (own && !out.some((l) => l.template === own.url)) out.unshift({ label: 'Operator page', provider: own.name, template: noBraces(own.url) });
  if (way.mode === 'rideshare') out.push(...rideLinks(move.from, move.to));
  else if (PUBLIC.includes(way.mode)) out.push(...groundLinks(move.from, move.to, { mode: way.mode, day: move.day }));
  else out.push(directionsLink(move.from, move.to, directionsMode(way.mode)));
  return out.slice(0, 5);
};

/** What the options say about each other, from their own figures. */
const compare = (ways: Way[]): void => {
  const whole = ways.filter((w) => !w.partial);
  const timed = whole.filter((w) => w.minutes).sort((a, b) => a.minutes! - b.minutes!);
  if (timed.length > 1 && timed[0].minutes! <= timed[1].minutes! * 0.9) timed[0].pros.unshift({ text: 'Fastest of these', src: timed[0].src });
  const priced = whole.filter((w) => w.price && w.price.basis !== 'estimate' && w.price.per === 'person');
  const same = priced.filter((w) => w.price!.currency === priced[0].price!.currency && w.price!.covers === priced[0].price!.covers).sort((a, b) => a.price!.low - b.price!.low);
  if (same.length > 1 && (same[0].price!.high ?? same[0].price!.low) < same[1].price!.low) same[0].pros.unshift({ text: 'Lowest fare of these', src: same[0].price!.src });
};

interface Found {
  move: Move;
  facts: SourcedFact[];
  roads: Partial<Record<RoadMode, Road>>;
  /** Boats sail between the two: the road route may be one of them. */
  sea?: boolean;
}

const legFrom = (brief: TripBrief, { move, facts, roads, sea }: Found): TripLeg => {
  const local = move.kind === 'local';
  const ways = mergeWays(facts).filter((w) => !refused(brief, w.mode));
  const { drive } = roads;
  const taxis = ways.filter((w) => w.mode === 'taxi' && !w.partial);
  const taxi = taxis[0];
  if (drive && taxi) {
    // A fare worked out from the meter belongs to the taxi whose tariff it is, and only when nobody publishes a fare.
    const meter = taxis.some((w) => w.price) ? null : byMeter(facts, drive.km, drive.src);
    if (meter) (taxis.find((w) => w.src.includes(meter.src[0])) ?? taxi).price = meter;
    for (const w of taxis.filter((x) => !x.minutes)) {
      Object.assign(w, { minutes: drive.minutes, minutesBasis: 'estimate', km: drive.km });
      w.src = [...new Set([...w.src, ...drive.src])];
      w.cons.push({ text: 'Time does not count traffic', src: drive.src });
    }
  }
  // Off a plane nobody has a car waiting: the road time already stands on the taxi. Without a page about one, the road is
  // still there for a taxi, a ride or a hire car, and the ride apps' links stand beside it.
  const airside = move.role === 'arrive' || move.role === 'depart';
  const byRoad = [['taxi', 'taxi'], ['rideshare', 'ride'], ['car', 'hire car']].filter(([m]) => !refused(brief, m as TripMode)).map(([, word]) => word);
  if (drive && (airside ? byRoad.length : !refused(brief, 'car')) && !(taxi && airside) && !ways.some((w) => w.mode === 'car' && !w.partial && w.minutes)) {
    const said = ways.find((w) => w.mode === 'car' && !w.partial);
    const road = { minutes: drive.minutes, minutesBasis: 'estimate' as const, km: drive.km };
    const slow: TripPoint[] = ['Time does not count traffic', ...(sea ? ['The road route may include a car ferry'] : [])].map((text) => ({ text, src: drive.src }));
    if (said) {
      Object.assign(said, road);
      said.src = [...new Set([...said.src, ...drive.src])];
      said.cons.push(...slow);
    } else ways.push({ mode: 'car', name: airside ? `By road: ${byRoad.length > 1 ? `${byRoad.slice(0, -1).join(', ')} or ${byRoad[byRoad.length - 1]}` : byRoad[0]}` : 'Drive', generic: true, ...road, partial: false, pros: [], cons: slow, links: [], src: drive.src });
  }
  for (const mode of ['walk', 'bike'] as const) {
    const road = roads[mode];
    if (road && !ways.some((w) => w.mode === mode && w.minutes)) {
      ways.push({ mode, name: modeWord(mode), generic: true, minutes: road.minutes, minutesBasis: 'estimate', km: road.km, partial: false, pros: [], cons: [], links: [], src: road.src });
    }
  }
  compare(ways);
  const liked = (w: Way) => (brief.prefer?.includes(w.mode) ? 0 : 1);
  const full = (w: Way) => (w.price ? 0 : 1) + (w.minutes ? 0 : 1);
  const part = ways.filter((w) => w.partial).sort((a, b) => full(a) - full(b)).slice(0, 3);
  const best = ways
    .filter((w) => !w.partial || part.includes(w))
    .sort((a, b) => liked(a) - liked(b) || Number(a.partial) - Number(b.partial) || full(a) - full(b) || (a.minutes ?? 9e9) - (b.minutes ?? 9e9))
    .slice(0, MAX_OPTIONS);
  const keys = new Set<string>();
  const options = best.map((w): TripOption => {
    let key = `${move.key}-${w.mode}-${slug(w.name)}`;
    while (keys.has(key)) key += 'x';
    keys.add(key);
    const { generic: _g, partial: _p, links: _l, src, pros, cons, ...rest } = w;
    const links = linksFor(w, move, facts);
    // Without a page that says a ride app runs here, its link stands beside the taxi: the app itself answers.
    const rides = local && !refused(brief, 'rideshare') && !best.some((x) => x.mode === 'rideshare') && (w.mode === 'taxi' || (w.mode === 'car' && w.generic && !taxi));
    return { key, ...rest, pros: pros.slice(0, 3), cons: cons.slice(0, 4), links: rides ? [...links, ...rideLinks(move.from, move.to)].slice(0, 5) : links, src };
  });
  return { key: move.key, from: move.from.key, to: move.to.key, fromName: move.from.name, toName: move.to.name, kind: move.kind, options };
};

/** What pages say about the way there, for the way back. mergeWays says on the option that it is the other direction. */
export const turned = (facts: SourcedFact[]): SourcedFact[] =>
  facts.filter((f) => !f.partFrom && !f.partTo).map((f) => ({ ...f, back: !f.back }));

// ----------------------------------------------------------------- the job ------

const guideDoc = (guide: Guide, section: 'Get in' | 'Get around' | 'Go next', limit: number): PullDoc | null => {
  const text = guide.sections[section]?.trim();
  if (!text) return null;
  return { url: guide.url, title: `${guide.title} travel guide`, text: travelLines(text, limit), credit: WIKIVOYAGE_CREDIT, ...(guide.revisedAt ? { publishedAt: guide.revisedAt } : {}) };
};

/** An end with the other names its guide gives it. */
const named = (end: End, guide: Guide | null): End => {
  const aka = end.iata || !guide ? [] : otherNames(guide.sections.Intro ?? '');
  return aka.length ? { ...end, aka } : end;
};

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const run = async (env: TripEnv): Promise<TripJobResult> => {
  const { brief, when, signal } = env;
  const moves = planMoves(brief);
  if (!brief.stops.length) return nothing('No places to travel between yet.');
  const until = Date.now() + LAST_MS;

  /** What `work` gives, or `otherwise` when it fails, takes too long or the run is stopped. */
  const within = <T, U>(work: Promise<T>, otherwise: U, ms = Infinity): Promise<T | U> =>
    new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = (v: T | U) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        resolve(v);
      };
      const stop = () => done(otherwise);
      timer = setTimeout(stop, Math.max(0, Math.min(ms, until - Date.now())));
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
      work.then(done, stop);
    });

  const guides = new Map(brief.stops.map((s) => [s.key, fetchGuide({ name: s.name, country: s.country, lat: s.lat, lng: s.lng }, signal)] as const));
  const guideOf = (key: string): Promise<Guide | null> => within(guides.get(key) ?? Promise.resolve(null), null, 8_000);

  // Roads: Google's drive when there is a key, OpenStreetMap for the rest and for walking and cycling.
  const near = moves.filter((m) => m.km <= 4);
  const rides = moves.filter((m) => (m.role === 'between' || m.role === 'main') && m.km > 1 && m.km <= (brief.interests.some((i) => /cycl|bik/i.test(i)) ? 60 : 12));
  const roadOf = new Map<string, Found['roads']>(moves.map((m) => [m.key, {}]));
  const osrm = async (mode: RoadMode, list: Move[]) => {
    if (!list.length) return;
    const times = await within(roadTimes(mode, list.map((m) => [m.from, m.to]), signal), [], 9_000);
    list.forEach((m, i) => {
      const t = times[i];
      if (t && (mode !== 'walk' || t.minutes <= 75)) roadOf.get(m.key)![mode] = roadFrom(env, m, mode, t, false);
    });
  };
  const drives = async () => {
    const byGoogle = hasGoogleRoutes() ? await Promise.all(moves.map((m) => within(googleDrive(m.from, m.to), null, 7_000))) : [];
    moves.forEach((m, i) => {
      const t = byGoogle[i];
      if (t) roadOf.get(m.key)!.drive = roadFrom(env, m, 'drive', t, true);
    });
    await osrm('drive', [...moves].sort((a, b) => ROLE_FIRST[a.role] - ROLE_FIRST[b.role]).filter((m) => !roadOf.get(m.key)!.drive));
  };
  const roads = within(Promise.all([drives(), osrm('walk', near), osrm('bike', rides)]), null);

  const asks = planSearches(moves, brief);
  const pages = new Set<string>();

  const read = async (move: Move): Promise<{ facts: SourcedFact[]; asked: boolean }> => {
    const mine = asks.filter((a) => a.move.key === move.key);
    const [answers, to, from] = await Promise.all([
      Promise.all(mine.map((a) => within<Awaited<ReturnType<TripEnv['research']>>, { docs: PullDoc[]; status: SearchAnswer['status'] }>(env.research(a.query, { pages: 4, maxChars: 12_000, prefer: PREFER, skip: SKIP }), { docs: [], status: 'error' }, 10_000))),
      move.to.iata ? guideOf(move.from.key) : guideOf(move.to.key),
      move.from.iata || move.to.iata ? null : guideOf(move.from.key)
    ]);
    const guided = [to && guideDoc(to, 'Get in', 3_000), from && guideDoc(from, 'Go next', 1_500)].filter((d): d is PullDoc => !!d);
    const known = new Set(guided.map((d) => pageKey(d.url)));
    const found = answers
      .flatMap((a) => a.docs)
      .filter((d) => !SKIP.test(hostOf(d.url)) && !known.has(pageKey(d.url)) && known.add(pageKey(d.url)))
      .map((d) => ({ ...d, text: travelLines(d.text, 4_000) }))
      // Governments first; the rest stay as research ordered them. A site naming itself in its title proves nothing.
      .sort((a, b) => Number(isOfficial(b.url, '')) - Number(isOfficial(a.url, '')));
    const best = [...found.slice(0, 6 - guided.length), ...guided];
    for (const d of best) pages.add(pageKey(d.url));
    const facts = best.length
      ? await within<Pulled<Fact>[], Pulled<Fact>[]>(env.pull(journeySpec(named(move.from, move.to.iata ? to : from), named(move.to, move.to.iata ? null : to), move.km, { children: !!brief.children, budget: !!brief.budget }), best), [])
      : [];
    return { facts, asked: best.length > 0 || answers.some((a) => a.status !== 'error') };
  };

  const data = async (move: Move): Promise<{ facts: SourcedFact[]; asked: boolean; sailings?: number }> => {
    // Without the day of a move, its timetable is read for the first day and called typical.
    const day = addDays(when.start, Math.min(move.day ?? 0, when.nights));
    const read = scheduleDay(day, env.today);
    const on = { day: read.day, exact: read.exact && move.day !== null };
    const sea = (move.role === 'main' || move.role === 'between') && !refused(brief, 'ferry');
    const [transit, boats] = await Promise.all([
      hasGoogleRoutes() && transitCovered(move.from.countryCode, move.to.countryCode)
        ? within(googleTransit(move.from, move.to, localMoment(on.day, LEAVE_HOUR, move.from.tz, move.from.lng)), null, 7_000)
        : null,
      sea ? within<FerryAnswer, FerryAnswer>(ferries(move.from, move.to, day), { state: 'error' }, 9_000) : null
    ]);
    return {
      facts: [...(transit ? transitFacts(env, move, transit, on) : []), ...(boats ? ferryFacts(env, day, move.day !== null, boats) : [])],
      asked: transit !== null,
      ...(boats?.state === 'ok' ? { sailings: boats.sailings.length } : {})
    };
  };

  /** Getting around at each stop, three guides to a reading. */
  const around = async (): Promise<Map<string, SourcedFact[]>> => {
    const out = new Map<string, SourcedFact[]>();
    const towns = [...new Map(brief.stops.map((s) => [s.key, s])).values()];
    const docs = (await Promise.all(towns.map(async (s) => ({ s, guide: await guideOf(s.key) })))).flatMap(({ s, guide }) => {
      const doc = guide && guideDoc(guide, 'Get around', 4_500);
      return doc ? [{ s, doc }] : [];
    });
    const batches = Array.from({ length: Math.ceil(docs.length / 3) }, (_, i) => docs.slice(i * 3, i * 3 + 3));
    await Promise.all(
      batches.map(async (batch) => {
        let read = true;
        const spec = { ...aroundSpec(new Map(batch.map(({ s, doc }) => [doc.url, placeEnd(s)]))), unread: () => { read = false; } };
        const facts = await within<Pulled<Fact & { town: string }>[], Pulled<Fact & { town: string }>[] | null>(env.pull(spec, batch.map((b) => b.doc)), null);
        for (const { doc } of batch) pages.add(pageKey(doc.url));
        // A guide that was read and names no way is not one that could not be read.
        if (facts && read) for (const { s } of batch) out.set(s.key, out.get(s.key) ?? []);
        for (const f of facts ?? []) out.set(f.town, [...(out.get(f.town) ?? []), f]);
      })
    );
    return out;
  };

  const forward = moves.filter((m) => !m.backOf);
  const firstArrival = moves.find((m) => m.role === 'arrive');
  const nobody: { facts: SourcedFact[]; asked: boolean; sailings?: number } = { facts: [], asked: false };
  const [readings, figures, towns] = await Promise.all([
    Promise.all(forward.map((m) => within(read(m), nobody))),
    Promise.all(moves.map((m) => within(data(m), nobody))),
    within(around(), new Map<string, SourcedFact[]>()),
    roads
  ]);

  // --- the board ---
  const legs: TripLeg[] = [];
  const gaps: TripGap[] = [];
  /** Journeys about which there is only the same thing to say. */
  const unread: { move: Move; asked: boolean }[] = [];
  /** Gaps that take nothing from what was found. */
  let advice = 0;
  moves.forEach((move, i) => {
    const pair = `${move.from.name} to ${move.to.name}`;
    const there = readings[forward.findIndex((m) => m.key === (move.backOf ?? move.key))] ?? nobody;
    const seen = figures[i];
    const leg = legFrom(brief, { move, facts: [...seen.facts, ...(move.backOf ? turned(there.facts) : there.facts)], roads: roadOf.get(move.key)!, sea: !!seen.sailings });
    // A page that names a boat is no sailing: when the seller has none that day, the boat itself says so.
    const boats = seen.sailings === 0 ? leg.options.filter((o) => o.mode === 'ferry') : [];
    if (boats.length) {
      const onDay = move.day === null ? 'the day you need it' : niceDay(addDays(when.start, Math.min(move.day, when.nights)));
      const src = env.book.src({ url: 'https://www.ferryhopper.com/en/', title: `Ferryhopper: ${pair}`, snippet: `No sailing found for ${onDay}.`, credit: FERRY_CREDIT });
      // Last of the ways: the first one is what the day plan and the budget start from.
      leg.options.sort((a, b) => Number(boats.includes(a)) - Number(boats.includes(b)));
      for (const o of boats) {
        o.offSale = true;
        o.cons = [{ text: `No sailing is on sale for ${onDay}. What is said here is from a guide, not a timetable`, src }, ...o.cons];
      }
    }
    if (leg.options.length) legs.push(leg);
    const carried = leg.options.filter((o) => o.mode !== 'car' && o.mode !== 'walk' && o.mode !== 'bike');
    const boat = seen.sailings !== 0 ? '' : boats.length ? `No ferry from ${pair} is on sale for that day. Check with the ferry company before you book a room there.` : 'No ferry is on sale for that day yet.';
    const text = !carried.length ? `Nothing read names a train, bus, boat or taxi from ${pair}.` : !carried.some((o) => o.price) ? `No published fare was found from ${pair}.`
      : !carried.some((o) => o.minutes) ? `No page says how long it takes by ${wayWords(carried)} from ${pair}.`
      : '';
    // To and from an airport the taxi is the way that always counts, and the first arrival is often a late one.
    const noFare = move.kind === 'local' && !refused(brief, 'taxi') && !leg.options.some((o) => o.mode === 'taxi' && o.price);
    const taxi = noFare && carried.some((o) => o.price) ? (text ? 'No published taxi fare was found either.' : `No published taxi fare was found from ${pair}.`) : '';
    const timed = carried.filter((o) => PUBLIC.includes(o.mode));
    const late = move === firstArrival && timed.length && !timed.some((o) => LATE.test([o.runs, ...o.pros.map((p) => p.text), ...o.cons.map((p) => p.text)].join('. ')))
      ? NO_LATE_WORDS
      : '';
    if (!carried.length && !boat) {
      unread.push({ move, asked: there.asked || seen.asked });
      return;
    }
    const said = [text, taxi, late, boat].filter(Boolean).join(' ');
    if (!text && !boat && said) advice += 1;
    const about = move.role === 'arrive' ? move.to.key : move.role === 'depart' ? move.from.key : '';
    if (said) {
      gaps.push({
        key: `${move.key}-gap`, section: 'ground', ...(about ? { placeKey: about } : {}), text: said,
        links: [...(noFare && !refused(brief, 'rideshare') ? rideLinks(move.from, move.to) : []), ...groundLinks(move.from, move.to, { day: move.day })].slice(0, 5)
      });
    }
  });
  // Somebody who will not fly to the other side of the world is told so, not left with an empty first day.
  const { origin: home } = brief;
  const [first, final] = [brief.stops[0], brief.stops[brief.stops.length - 1]];
  if (home && brief.refuse?.includes('flight') && !moves.some((m) => m.role === 'main') && kmBetween(home, first) > LAND_KM_ASKED) {
    gaps.push({
      key: 'ground-no-fly-gap', section: 'ground',
      text: `You said no flights, and ${home.name} to ${first.name} is about ${tens(kmBetween(home, first))} km in a straight line. No way there or back is on this board, so plan that part first.`,
      links: [...groundLinks(home, first, { day: 0 }).slice(0, 2), ...(first.key === final.key ? [] : groundLinks(final, home, { day: brief.nights }).slice(0, 1))]
    });
  }
  // One line for each, or one for all the journeys between towns: the same sentence seven times over is not read. The way
  // to and from an airport stays its own line, beside its town and with its own ride links.
  const alike = (list: typeof unread, one: (pair: string) => string, many: string, key: string): void => {
    const pairOf = (m: Move) => `${m.from.name} to ${m.to.name}`;
    const linksOf = (m: Move): TripLink[] => [...(m.kind === 'local' && !refused(brief, 'taxi') && !refused(brief, 'rideshare') ? rideLinks(m.from, m.to) : []), ...groundLinks(m.from, m.to, { day: m.day })];
    const far = list.filter((u) => u.move.kind !== 'local');
    const together = far.length >= TOGETHER;
    for (const { move: m } of together ? list.filter((u) => u.move.kind === 'local') : list) {
      const about = m.role === 'arrive' ? m.to.key : m.role === 'depart' ? m.from.key : '';
      gaps.push({ key: `${m.key}-gap`, section: 'ground', ...(about ? { placeKey: about } : {}), text: one(pairOf(m)), links: linksOf(m).slice(0, 5) });
    }
    if (!together) return;
    const route = (m: Move): TripLink[] => {
      const all = groundLinks(m.from, m.to, { day: m.day });
      const best = all.find((l) => l.provider === 'Rome2Rio') ?? all[0];
      return best ? [{ ...best, label: pairOf(m) }] : [];
    };
    gaps.push({ key, section: 'ground', text: `${many} ${far.map((u) => pairOf(u.move)).join('; ')}.`, links: far.flatMap((u) => route(u.move)).slice(0, 6) });
  };
  alike(unread.filter((u) => u.asked), (p) => `Nothing read names a train, bus, boat or taxi from ${p}.`, 'Nothing read names a train, bus, boat or taxi for these journeys:', 'ground-unread-gap');
  alike(unread.filter((u) => !u.asked), (p) => `Trains, buses and taxis from ${p} could not be checked just now.`, 'Trains, buses and taxis for these journeys could not be checked just now:', 'ground-unasked-gap');

  for (const stop of new Map(brief.stops.map((s) => [s.key, s])).values()) {
    const facts = towns.get(stop.key) ?? [];
    const ways = mergeWays(facts).filter((w) => !refused(brief, w.mode));
    if (!ways.length) {
      gaps.push({ key: `ground-in-${slug(stop.key)}-gap`, section: 'ground', placeKey: stop.key, text: towns.has(stop.key) ? `The guide to ${stop.name} was read, but it names no way of getting around clearly enough to show.` : `No guide could be read about getting around ${stop.name}.`, links: [mapLink(stop), directionsLink(null, stop, 'transit')] });
      continue;
    }
    const liked = (w: Way) => (brief.prefer?.includes(w.mode) ? 0 : 1);
    legs.push({
      key: `ground-in-${slug(stop.key)}`, kind: 'local', from: stop.key, to: stop.key, fromName: stop.name, toName: stop.name,
      options: ways
        .sort((a, b) => liked(a) - liked(b) || Number(!a.price) - Number(!b.price))
        .slice(0, MAX_OPTIONS)
        .map((w, n): TripOption => {
          const { generic: _g, partial: _p, links, src, ...rest } = w;
          return { key: `ground-in-${slug(stop.key)}-${w.mode}-${n + 1}`, ...rest, links: links.length || !RAILS.includes(w.mode) ? links : [mapLink({ name: `${w.name}, ${stop.name}`, country: stop.country })], src };
        })
    });
  }

  const options = legs.reduce((n, l) => n + l.options.length, 0);
  if (!options) return { patch: { legs: [], gaps }, state: 'none', note: 'No way of travelling on the ground could be read. The links open each journey.' };
  const priced = legs.reduce((n, l) => n + l.options.filter((o) => o.price).length, 0);
  return {
    patch: { legs, gaps },
    state: gaps.length > advice ? 'partial' : 'ready',
    note: `Looked at ${count(moves.length, 'journey')} and read ${count(pages.size, 'page')}: ${count(options, 'way')} to travel, ${priced} with a price.`
  };
};

export const groundJob: TripJob = {
  section: 'ground',
  step: 'trip_ground',
  ms: JOB_MS,
  key: (brief: TripBrief, when: TripWhen) =>
    JSON.stringify([
      [brief.origin, ...brief.stops].map((p) => (p ? [p.key, p.name, p.country ?? '', p.lat, p.lng, p.airport?.iata ?? '', p.nights ?? 0] : null)),
      when.start, when.nights, brief.nights, [...(brief.prefer ?? [])].sort(), [...(brief.refuse ?? [])].sort(), !!brief.children, !!brief.budget,
      brief.interests.some((i) => /cycl|bik/i.test(i))
    ]),
  run
};
