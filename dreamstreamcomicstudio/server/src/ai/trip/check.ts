// The last gate before the board is shown. Whatever a specialist handed in, nothing gets past here without a real
// source, a figure that can be true, a link that opens and a place that is where the trip is. What fails is dropped,
// not mended: a hole on the board is honest, a wrong fact is not.

import {
  TRIP_LIMITS, TRIP_SECTIONS, type PriceUnit, type Sourced, type TripBoardData, type TripGap, type TripImage, type TripLink, type TripMode, type TripOption, type TripPlace, type TripPoint, type TripPrice, type TripRate, type TripRating, type TripSectionKey, type TripSource
} from '../../../../shared/trip/types.js';
import { convert, daysBetween, fillLink, firstWhen, isDay } from '../../../../shared/trip/when.js';
import { kmBetween } from '../../lib/airports.js';
import { cleanSnippet } from './book.js';
import { joined } from './jobs/countries.js';
import { plain } from './read.js';

/** What was dropped and why, for tests and the server log. No person's words: only list names, item keys and reasons. */
export interface Dropped {
  list: string;
  key: string;
  why: string;
}

export interface CheckResult {
  board: TripBoardData;
  dropped: Dropped[];
}

// ---------------------------------------------------------------- bounds ------

/**
 * The most one unit can sensibly cost, in US dollars: a first class ticket round the world, a palace suite, a private
 * transfer over a border, a safari permit, a tasting menu. A figure above this was misread (a year, a phone number,
 * the price in another currency).
 */
const MOST_USD: Record<PriceUnit, number> = { person: 30_000, group: 100_000, night: 20_000, ride: 5_000, day: 5_000, ticket: 5_000, meal: 2_000 };
/** The least: under this a flight or a room is a tax, a deposit or a misread figure, and a meal lost its thousands. Entry and a ride may be free. */
const LEAST_USD: Partial<Record<PriceUnit, number>> = { night: 2, meal: 0.1, person: 0.05, ride: 0.02, ticket: 0.02 };
const LEAST_FLIGHT_USD = 8;
/** The same over a distance: nobody has ever flown an ocean for the price of a taxi. From this many km, at least so much. */
const LEAST_FAR_USD: [number, number][] = [[4_000, 50], [2_000, 15]];
/** Without a rate only the wildest figures can be told: the weakest currencies count a night in millions. */
const MOST_ANY = 1_000_000_000;
/** From cheapest to dearest. Wider than this, two different things were read as one price. */
const WIDEST_RANGE = 60;
/** Currencies near enough to a dollar or worth more, for boards without a dollar rate. */
const STRONG = new Set(['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'NZD', 'SGD']);

const FARTHEST_KM = 400;
const SAME_SPOT_KM = 0.3;
const LONGEST_MINUTES = 6_000;
const CURRENCY = /^[A-Z]{3}$/;
const LOCAL_CLOCK = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const FLIGHT_NUMBER = /^[A-Z0-9]{2,3} ?\d{1,4}[A-Z]?$/;
const BASES = new Set(['live', 'published', 'reported', 'estimate']);

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isHttps = (url: unknown): url is string => {
  if (typeof url !== 'string' || url.length > 2_000) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.');
  } catch {
    return false;
  }
};

/** Is this price possible at all? */
export const sanePrice = (p: TripPrice | undefined, rates: TripRate[], flight = false, flightKm = 0): boolean => {
  if (!p || !BASES.has(p.basis) || !CURRENCY.test(p.currency ?? '') || !finite(p.low) || p.low < 0 || !(p.per in MOST_USD)) return false;
  // Free entry is a price; a free flight or room is a misread page.
  if (p.low === 0 && p.per !== 'ticket' && p.per !== 'ride') return false;
  if (p.high !== undefined && (!finite(p.high) || p.high < p.low || (p.low > 0 && p.high / p.low > WIDEST_RANGE))) return false;
  if (p.basis === 'estimate' && !text(p.how, 10)) return false;
  const top = p.high ?? p.low;
  const usd = (n: number): number | null => convert(n, p.currency, 'USD', rates) ?? (STRONG.has(p.currency) ? n : null);
  const [most, least] = [usd(top), usd(p.low)];
  if (most === null || least === null) return top <= MOST_ANY;
  return most <= MOST_USD[p.per] && (p.low === 0 || least >= (flight ? (LEAST_FAR_USD.find(([km]) => flightKm >= km)?.[1] ?? LEAST_FLIGHT_USD) : (LEAST_USD[p.per] ?? 0)));
};

/** The most a way of travelling covers in an hour, in a straight line. A flight of 9 hours over 13,000 km was misread. */
const FASTEST_KMH: Partial<Record<TripMode, number>> = { flight: 1_050, train: 330, bus: 120, shuttle: 130, taxi: 140, rideshare: 140, car: 140, ferry: 90 };
const SHORT_KM = 60;
/** Could this journey take that long? Only the two ends are known, so only what cannot be is refused. */
export const sanePace = (o: Pick<TripOption, 'mode' | 'minutes' | 'stops' | 'pros'>, km: number): boolean => {
  if (!finite(o.minutes) || km < SHORT_KM) return true;
  const most = FASTEST_KMH[o.mode];
  if (most && km / (o.minutes / 60) > most) return false;
  // Without a stop it is hardly slower than this, the time on the ground included.
  const nonstop = o.mode === 'flight' && (o.stops === 0 || (o.stops === undefined && o.pros?.some((p) => /^non-?stop$/i.test(p?.text ?? ''))));
  return !nonstop || o.minutes <= (km / 450) * 60 + 120;
};

// ------------------------------------------------------------------ gaps ------

/** Which gaps are read first: what can stop a person at the border or make them ill. */
const GAPS_FIRST: readonly TripSectionKey[] = ['entry', 'food'];
const GAP_CHARS = 320;
const MASK = '\u0000';
/** With room left for what is said later of the whole board (step-free access, a full board). */
const KEPT_GAPS = 16;

/** The same gap of several stops, told once: "Places to eat in Lisbon, Porto and Faro could not be checked just now." */
const joinGaps = (gaps: TripGap[], stops: TripPlace[]): TripGap[] => {
  const groups = new Map<string, { gap: TripGap; names: string[]; text: string; links: TripGap['links'] }>();
  // The links of several towns stand in one row, so each says which town it is for.
  const named = (gap: TripGap, name: string): TripGap['links'] => gap.links.slice(0, 1).map((l) => ({ ...l, label: `${name}: ${/^[A-Z][a-z]/.test(l.label) ? l.label[0].toLowerCase() + l.label.slice(1) : l.label}` }));
  for (const [i, gap] of gaps.entries()) {
    const stop = stops.find((s) => s.key === gap.placeKey);
    const text = stop ? gap.text.replaceAll(stop.name, MASK) : '';
    // Only a gap that names its own stop and no other one can be told of several.
    const alone = !stop || !text.includes(MASK) || stops.some((s) => s !== stop && gap.text.includes(s.name));
    const id = alone ? String(i) : `${gap.section}|${text}`;
    const group = groups.get(id);
    if (!group) groups.set(id, { gap, names: stop ? [stop.name] : [], text, links: stop ? named(gap, stop.name) : [] });
    else {
      if (!group.names.includes(stop!.name)) group.names.push(stop!.name);
      group.links.push(...named(gap, stop!.name));
      const { placeKey: _one, ...rest } = group.gap;
      group.gap = { ...rest, links: group.links.slice(0, CAPS.links) };
    }
  }
  return [...groups.values()].map(({ gap, names, text }) => (names.length > 1 ? { ...gap, text: text.replaceAll(MASK, joined(names)).slice(0, GAP_CHARS) } : gap));
};

/** The gaps a board shows. With too many, every section keeps its first ones, and says how many more it had. */
const fitGaps = (all: TripGap[], stops: TripPlace[]): TripGap[] => {
  if (all.length <= CAPS.gaps) return all;
  const gaps = joinGaps(all, stops);
  if (gaps.length <= CAPS.gaps) return gaps;
  const nth = new Map<TripGap, number>();
  const seen = new Map<TripSectionKey, number>();
  for (const g of gaps) {
    const n = seen.get(g.section) ?? 0;
    nth.set(g, n);
    seen.set(g.section, n + 1);
  }
  const rank = (g: TripGap) => (GAPS_FIRST.includes(g.section) ? GAPS_FIRST.indexOf(g.section) : GAPS_FIRST.length);
  const kept = new Set([...gaps].sort((a, b) => nth.get(a)! - nth.get(b)! || rank(a) - rank(b)).slice(0, KEPT_GAPS));
  return gaps.filter((g) => kept.has(g)).map((g, i, list) => {
    const more = seen.get(g.section)! - list.filter((x) => x.section === g.section).length;
    if (!more || list.slice(i + 1).some((x) => x.section === g.section)) return g;
    const words = ` And ${more} more like this ${more === 1 ? 'is' : 'are'} not listed.`;
    return { ...g, text: `${g.text.slice(0, GAP_CHARS - words.length)}${words}` };
  });
};

// ------------------------------------------------------------------ gate ------

/** How long each list may be: more than a person reads, less than what makes the board slow. */
const CAPS = { legs: 24, options: 8, monthPrices: 80, stays: 32, food: 48, sights: 48, events: 80, notes: 40, rates: 24, news: 12, photos: 24, gaps: 18, points: 5, links: 6, forecast: 160 } as const;

export const checkBoard = (raw: TripBoardData): CheckResult => {
  const dropped: Dropped[] = [];
  const drop = (list: string, key: string, why: string): null => {
    dropped.push({ list, key, why });
    return null;
  };
  const { brief } = raw;
  const when = firstWhen(brief);

  const sources = new Map<string, TripSource>();
  for (const s of raw.sources) {
    if (!isHttps(s?.url) || !s.key) drop('sources', String(s?.key), 'address');
    else if (!sources.has(s.key)) sources.set(s.key, s.snippet && s.snippet.length > TRIP_LIMITS.snippet ? { ...s, snippet: cleanSnippet(s.snippet) } : s);
  }
  const srcOf = (o: Partial<Sourced> | undefined): string[] => [...new Set((Array.isArray(o?.src) ? o.src : []).filter((k) => sources.has(k)))];
  /** The fact with only real sources, or nothing. */
  const sourced = <T extends Sourced>(o: T | undefined): T | undefined => {
    const src = srcOf(o);
    return o && src.length ? (src.length === o.src.length ? o : { ...o, src }) : undefined;
  };

  // A rate comes first: it decides which prices are possible.
  const rates = raw.rates.flatMap((r) => {
    const ok = sourced(r);
    if (!ok) return drop('rates', `${r.from}-${r.to}`, 'source') ?? [];
    return finite(r.rate) && r.rate > 0 && CURRENCY.test(r.from) && CURRENCY.test(r.to) ? [ok] : (drop('rates', `${r.from}-${r.to}`, 'value') ?? []);
  }).slice(0, CAPS.rates);

  const price = <T extends TripPrice>(p: T | undefined, list: string, key: string, flight = false, flightKm = 0): T | undefined => {
    if (!p) return undefined;
    const ok = sourced(p);
    if (!ok) return drop(list, key, 'price source') ?? undefined;
    return sanePrice(ok, rates, flight, flightKm) ? ok : (drop(list, key, 'price value') ?? undefined);
  };
  const points = (l: TripPoint[] | undefined): TripPoint[] => (l ?? []).flatMap((p) => {
    const ok = sourced(p);
    return ok && text(ok.text, 5) ? [{ ...ok, text: text(ok.text, 240) }] : [];
  }).slice(0, CAPS.points);
  const links = (l: TripLink[] | undefined, list: string, key: string): TripLink[] => {
    const seen = new Set<string>();
    return (l ?? []).filter((x) => {
      if (!x || typeof x.template !== 'string' || !fillLink(x, when, brief) || !isHttps(x.template.replace(/\{\w+\}/g, '1')) || !text(x.label, 5)) return !!drop(list, key, 'link');
      return !seen.has(x.template) && !!seen.add(x.template);
    }).slice(0, CAPS.links);
  };
  const image = (i: TripImage | undefined): TripImage | undefined =>
    i && isHttps(i.url) && isHttps(i.pageUrl) && text(i.credit, 5) ? (i.thumb && !isHttps(i.thumb) ? (({ thumb: _thumb, ...rest }) => rest)(i) : i) : undefined;
  const rating = (r: TripRating | undefined): TripRating | undefined => {
    const ok = sourced(r);
    if (!ok || !finite(ok.value) || !finite(ok.outOf) || ok.value <= 0 || ok.outOf <= 0 || ok.value > ok.outOf || !text(ok.platform, 5)) return undefined;
    return ok.count !== undefined && !(finite(ok.count) && ok.count > 0) ? { ...ok, count: undefined } : ok;
  };

  // Places.
  const stops = new Map<string, TripPlace>(brief.stops.map((s) => [s.key, s]));
  // A day names a sight, a meal, a room, a leg or a note by key alone, so those share one set of keys.
  const usedKeys = new Set<string>();
  const eventKeys = new Set<string>();
  const fresh = (key: unknown, list: string, used = usedKeys): string | null => {
    const k = typeof key === 'string' && key ? key : null;
    if (!k || used.has(k)) return drop(list, String(key), k ? 'key used twice' : 'no key');
    used.add(k);
    return k;
  };
  interface Item extends Sourced {
    key: string;
    name: string;
    placeKey: string;
    lat?: number;
    lng?: number;
    links: TripLink[];
    pros: TripPoint[];
    cons: TripPoint[];
    price?: TripPrice;
    rating?: TripRating;
    image?: TripImage;
  }
  const items = <T extends Item>(all: T[], list: 'stays' | 'food' | 'sights', more: (item: T) => Partial<T>): T[] => {
    const kept: T[] = [];
    const byName = new Map<string, T[]>();
    for (const one of all) {
      const ok = sourced(one);
      if (!ok) { drop(list, String(one?.key), 'source'); continue; }
      const stop = stops.get(ok.placeKey);
      const name = text(ok.name, 140);
      if (!stop || !name) { drop(list, ok.key, stop ? 'name' : 'unknown stop'); continue; }
      const hasPoint = ok.lat !== undefined || ok.lng !== undefined;
      const good = finite(ok.lat) && finite(ok.lng) && Math.abs(ok.lat) <= 90 && Math.abs(ok.lng) <= 180 && !(ok.lat === 0 && ok.lng === 0);
      const at = good ? { lat: ok.lat!, lng: ok.lng! } : null;
      if (hasPoint && !at) drop(list, ok.key, 'position');
      // So far from the town it is said to be in, it is another place with the same name.
      if (at && kmBetween(at, stop) > FARTHEST_KM) { drop(list, ok.key, 'far from its stop'); continue; }
      const namesakes = byName.get(plain(name)) ?? [];
      const twin = namesakes.some((k) => (at && finite(k.lat) && finite(k.lng) ? kmBetween(at, { lat: k.lat, lng: k.lng }) <= SAME_SPOT_KM : k.placeKey === ok.placeKey));
      if (twin) { drop(list, ok.key, 'said twice'); continue; }
      if (!fresh(ok.key, list)) continue;
      const { lat: _lat, lng: _lng, ...rest } = ok;
      const clean = {
        ...rest, name, ...(at ?? {}), price: price(ok.price, list, ok.key), rating: rating(ok.rating), image: image(ok.image), pros: points(ok.pros), cons: points(ok.cons), links: links(ok.links, list, ok.key)
      } as unknown as T;
      Object.assign(clean, more(clean));
      for (const k of Object.keys(clean) as (keyof T)[]) if (clean[k] === undefined) delete clean[k];
      kept.push(clean);
      byName.set(plain(name), [...namesakes, clean]);
      if (kept.length >= CAPS[list]) break;
    }
    return kept;
  };
  const minutes = (m: number | undefined): number | undefined => (finite(m) && m > 0 && m <= LONGEST_MINUTES ? Math.round(m) : undefined);
  const stays = items(raw.stays, 'stays', (s) => ({ fits: s.fits?.length ? points(s.fits) : undefined }));
  const food = items(raw.food, 'food', (f) => (['all', 'marked', 'said', 'ask'].includes(f.match) ? {} : { match: 'ask' as const, matchWhy: undefined }));
  const sights = items(raw.sights, 'sights', (s) => {
    const [bookAhead] = points(s.bookAhead ? [s.bookAhead] : []);
    // The figure goes with its words or not at all.
    if (bookAhead && !leadOk((bookAhead as { lead?: unknown }).lead)) delete (bookAhead as { lead?: unknown }).lead;
    return { bookAhead, minutes: minutes(s.minutes) };
  });

  // The clock at each end, the numbers on the ticket and the waits: each as it should look, or not at all.
  const timesOk = (o: TripOption): Pick<TripOption, 'departs' | 'arrives' | 'flights' | 'layovers'> => {
    const clock = (v: unknown) => (typeof v === 'string' && LOCAL_CLOCK.test(v) && isDay(v.slice(0, 10)) ? v : undefined);
    const [departs, arrives] = [clock(o.departs), clock(o.arrives)];
    // Landing long before leaving, or days after, is a misread clock: both go.
    const span = departs && arrives ? daysBetween(departs.slice(0, 10), arrives.slice(0, 10)) : 0;
    const right = span >= -1 && span <= 3;
    const flights = Array.isArray(o.flights) ? o.flights.filter((f) => typeof f === 'string' && FLIGHT_NUMBER.test(f)).slice(0, 6) : [];
    const layovers = Array.isArray(o.layovers)
      ? o.layovers.flatMap((l) => (/^[A-Z]{3}$/.test(l?.at ?? '') && finite(l.minutes) && l.minutes > 0 && l.minutes < 3 * 1440
        ? [{ at: l.at, ...(text(l.name, 1) ? { name: text(l.name, 60) } : {}), minutes: Math.round(l.minutes), ...(/^[A-Z]{3}$/.test(l.next ?? '') ? { next: l.next } : {}) }] : [])).slice(0, 5)
      : [];
    return { departs: right ? departs : undefined, arrives: right ? arrives : undefined, flights: flights.length ? flights : undefined, layovers: layovers.length ? layovers : undefined };
  };

  const ends = new Set([...stops.keys(), ...(brief.origin ? [brief.origin.key] : [])]);
  const endOf = (key: string): TripPlace | undefined => stops.get(key) ?? (brief.origin?.key === key ? brief.origin : undefined);
  const kmOf = (a: TripPlace | undefined, b: TripPlace | undefined): number => (a && b ? kmBetween(a, b) : 0);
  const legs = raw.legs.flatMap((l) => {
    const legKm = kmOf(endOf(l.from), endOf(l.to));
    const options = l.options.flatMap((o) => {
      const ok = sourced(o);
      if (!ok || !text(ok.name, 5)) return drop('options', String(o?.key), ok ? 'name' : 'source') ?? [];
      const m = sanePace(ok, legKm) ? minutes(ok.minutes) : (drop('options', ok.key, 'minutes') ?? undefined);
      const clean = {
        ...ok, name: text(ok.name, 140), minutes: m, minutesBasis: m ? ok.minutesBasis : undefined, km: finite(ok.km) && ok.km > 0 && ok.km < 25_000 ? ok.km : undefined,
        ...timesOk(ok), withOut: ok.withOut === true ? (true as const) : undefined,
        price: price(ok.price, 'options', ok.key, ok.mode === 'flight', legKm), pros: points(ok.pros).filter((p) => m || !/^Fastest\b/.test(p.text)), cons: points(ok.cons), links: links(ok.links, 'options', ok.key)
      };
      for (const k of Object.keys(clean) as (keyof typeof clean)[]) if (clean[k] === undefined) delete clean[k];
      return [clean];
    }).filter((o, i, all) => all.findIndex((x) => x.key === o.key) === i).slice(0, CAPS.options);
    if (!options.length) return drop('legs', l.key, 'nothing sourced') ?? [];
    if (!text(l.fromName, 5) || !text(l.toName, 5) || (l.kind !== 'local' && !ends.has(l.from) && !ends.has(l.to))) return drop('legs', l.key, 'ends') ?? [];
    return fresh(l.key, 'legs') ? [{ ...l, options }] : [];
  }).slice(0, CAPS.legs);

  const monthPrices = raw.monthPrices.flatMap((p) => {
    if (!/^(\d{4}-)?(0[1-9]|1[0-2])$/.test(p?.month ?? '') || (p.what !== 'flight' && p.what !== 'stay')) return drop('monthPrices', String(p?.month), 'month') ?? [];
    const ok = price(p, 'monthPrices', `${p.what}-${p.month}`, p.what === 'flight', kmOf(brief.origin, brief.stops[0]));
    return ok ? [ok] : [];
  }).slice(0, CAPS.monthPrices);

  // Weather: a year of figures that could be the weather of a place on Earth.
  const degrees = (n: unknown) => finite(n) && n >= -95 && n <= 65;
  const climate = raw.climate.flatMap((c) => {
    const ok = sourced(c);
    const sane = ok?.weeks?.every((w) => Number.isInteger(w.week) && w.week >= 0 && w.week <= 51 && [w.highC, w.lowC].every((s) => s && degrees(s.low) && degrees(s.mid) && degrees(s.high) && s.low <= s.mid && s.mid <= s.high) && w.lowC.mid <= w.highC.mid && finite(w.wet) && w.wet >= 0 && w.wet <= 1 && finite(w.rainMm) && w.rainMm >= 0 && w.rainMm < 500);
    return ok && sane && ok.weeks.length && stops.has(ok.placeKey) ? [ok] : (drop('climate', String(c?.placeKey), ok ? 'value' : 'source') ?? []);
  }).filter((c, i, all) => all.findIndex((x) => x.placeKey === c.placeKey) === i);
  const forecast = raw.forecast.flatMap((f) => {
    const ok = sourced(f);
    return ok && stops.has(ok.placeKey) && isDay(ok.date) && degrees(ok.highC) && degrees(ok.lowC) && ok.lowC <= ok.highC && (ok.rainChance === undefined || (finite(ok.rainChance) && ok.rainChance >= 0 && ok.rainChance <= 100)) ? [ok] : (drop('forecast', String(f?.date), 'value') ?? []);
  }).slice(0, CAPS.forecast);

  const events = raw.events.flatMap((e) => {
    const ok = sourced(e);
    if (!ok || !text(ok.name, 5)) return drop('events', String(e?.key), 'source') ?? [];
    const day = (d: string) => (ok.yearly ? isDay(`2028-${d}`) : isDay(d));
    if (!day(ok.from) || !day(ok.to) || (!ok.yearly && ok.to < ok.from) || (ok.placeKey !== undefined && !stops.has(ok.placeKey))) return drop('events', ok.key, 'dates or place') ?? [];
    return fresh(ok.key, 'events', eventKeys) ? [ok] : [];
  }).slice(0, CAPS.events);
  const moods = raw.moods.flatMap((m) => {
    const ok = sourced(m);
    return ok && Number.isInteger(ok.month) && ok.month >= 1 && ok.month <= 12 && (ok.crowds || ok.text) ? [ok] : (drop('moods', String(m?.month), 'value') ?? []);
  }).filter((m, i, all) => all.findIndex((x) => x.month === m.month) === i);
  const notes = raw.notes.flatMap((n) => {
    const ok = sourced(n);
    if (!ok || !text(ok.text, 5)) return drop('notes', String(n?.key), ok ? 'empty' : 'source') ?? [];
    if (!fresh(ok.key, 'notes')) return [];
    const { lead, validity, ...rest } = ok;
    // An alarm colour belongs to an official level only.
    return [{
      ...rest, text: text(ok.text, 600), ...(ok.tone && !ok.level ? { tone: undefined } : {}), ...(lead && leadOk(lead) ? { lead } : {}),
      ...(validity && Number.isInteger(validity.months) && validity.months >= 0 && validity.months <= 12 && (validity.from === 'arrival' || validity.from === 'departure') ? { validity } : {})
    }];
  }).slice(0, CAPS.notes);
  const news = raw.news.filter((n, i, all) => (isHttps(n?.url) && !!text(n.title, 5) && all.findIndex((x) => x.url === n.url) === i) || !!drop('news', String(n?.key), 'address')).slice(0, CAPS.news);
  const photos = raw.photos.flatMap((p) => image(p) ?? drop('photos', text(p?.alt, 40), 'address or credit') ?? []).slice(0, CAPS.photos);
  const phrase = raw.phrase && text(raw.phrase.text, 5) && text(raw.phrase.means, 5) ? { ...raw.phrase, machine: true as const } : undefined;

  const seenGaps = new Set<string>();
  const gaps: TripGap[] = fitGaps(raw.gaps.flatMap((g, i) => {
    const words = text(g?.text, GAP_CHARS);
    if (!words || seenGaps.has(plain(words)) || !TRIP_SECTIONS.includes(g.section)) return [];
    seenGaps.add(plain(words));
    const { placeKey, ...rest } = g;
    return [{ ...rest, ...(placeKey && stops.has(placeKey) ? { placeKey } : {}), key: raw.gaps.findIndex((x) => x.key === g.key) === i ? g.key : `${g.key}-${i}`, text: words, links: links(g.links, 'gaps', g.key) }];
  }), brief.stops);

  // The money lines stand on prices that may just have gone.
  let budget = raw.budget;
  if (budget) {
    const lines = budget.lines.flatMap((l) => {
      const ok = sourced(l);
      return ok && finite(ok.low) && finite(ok.high) && ok.low >= 0 && ok.high >= ok.low && BASES.has(ok.basis) && text(ok.how, 5) ? [ok] : (drop('budget', String(l?.key), ok ? 'value' : 'source') ?? []);
    });
    budget = lines.length || budget.missing.length ? { ...budget, lines } : undefined;
  }

  let board: TripBoardData = {
    ...raw, rates, stays, food, sights, legs, monthPrices, climate, forecast, events, moods, notes, news, photos, gaps, sources: []
  };
  if (budget) board.budget = budget;
  else delete board.budget;
  if (phrase) board.phrase = phrase;
  else delete board.phrase;

  board = withDays(board, drop);
  board = withSources(board, sources, drop);
  board = withinBytes(board, drop);
  // The dates, the places and the dishes a full board had no room for are said to be missing.
  if (dropped.some((d) => d.why === 'too much' && d.list !== 'photos') && !board.gaps.some((g) => g.text === BOARD_FULL)) {
    board = { ...board, gaps: [...board.gaps, { key: 'gap-full', section: 'sights', text: BOARD_FULL, links: [] }] };
  }
  return { board, dropped };
};

const BOARD_FULL = 'This trip is too big for one board, so the last finds of some lists are left out. Plan fewer stops at a time to see them all.';
type Drop = (list: string, key: string, why: string) => null;

const leadOk = (l: unknown): boolean => {
  const { n, unit } = (l ?? {}) as { n?: unknown; unit?: unknown };
  return Number.isInteger(n) && (n as number) > 0 && (n as number) <= 400 && (unit === 'day' || unit === 'week' || unit === 'month');
};

/** The most points a drawn road may have: more says nothing on a small map. */
const PATH_POINTS = 80;
/** A road that starts or ends further away than this is the road of two other places. */
const PATH_OFF_KM = 0.6;
/** A line that is really a road, from about where the item before is to about where this one is. */
const pathOk = (path: unknown, from: RoadEnd, to: RoadEnd): path is [number, number][] => {
  if (!Array.isArray(path) || path.length < 2 || path.length > PATH_POINTS) return false;
  if (!path.every((p) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180)) return false;
  const near = (p: [number, number], end: RoadEnd) => !end || kmBetween({ lat: p[0], lng: p[1] }, end) <= PATH_OFF_KM;
  return near(path[0], from) && near(path[path.length - 1], to);
};
type RoadEnd = { lat: number; lng: number } | undefined;

/** Days name items by key; what an item lost with its source, its day loses too. */
const withDays = (board: TripBoardData, drop: Drop): TripBoardData => {
  const keys = new Set([board.sights, board.food, board.stays, board.legs, board.notes].flatMap((l) => l.map((x: { key: string }) => x.key)));
  const spots = new Map([board.sights, board.food, board.stays].flatMap((l) => l.flatMap((x: { key: string; lat?: number; lng?: number }) => (finite(x.lat) && finite(x.lng) ? [[x.key, { lat: x.lat, lng: x.lng }] as const] : []))));
  return {
    ...board,
    days: board.days.map((d) => ({
      ...d,
      items: d.items.flatMap((i, n) => {
        if (i.ref && !keys.has(i.ref)) return drop('days', i.key, 'item gone') ?? [];
        // A sight, a meal or a room without its item would be a bare claim.
        if (!i.ref && (i.kind === 'sight' || i.kind === 'food' || i.kind === 'stay' || i.kind === 'tip')) return drop('days', i.key, 'no item') ?? [];
        const h = i.hop;
        if (h && !(finite(h.minutes) && h.minutes > 0 && h.minutes < 1_440 && finite(h.km) && h.km >= 0 && h.km < 2_000)) {
          drop('days', i.key, 'hop');
          const { hop: _hop, ...rest } = i;
          return [rest];
        }
        if (h?.path && !pathOk(h.path, spots.get(d.items[n - 1]?.ref ?? ''), spots.get(i.ref ?? ''))) {
          drop('days', i.key, 'path');
          const { path: _path, ...hop } = h;
          return [{ ...i, hop }];
        }
        return [i];
      })
    }))
  };
};

/** Every source key some fact in here stands on: those of whole items first, then those of the prices and points in them. */
export const sourceKeysIn = (value: unknown): Set<string> => {
  const used = new Set<string>();
  let level: unknown[] = [value];
  while (level.length) {
    const next: unknown[] = [];
    for (const v of level) {
      if (!v || typeof v !== 'object') continue;
      const { src } = v as { src?: unknown };
      if (!Array.isArray(v) && Array.isArray(src)) src.forEach((k) => used.add(String(k)));
      for (const x of Object.values(v)) if (x && typeof x === 'object' && x !== src) next.push(x);
    }
    level = next;
  }
  return used;
};
const sourcesUsed = ({ sources: _sources, brief: _brief, ...facts }: TripBoardData): Set<string> => sourceKeysIn(facts);

/** The lists that may lose their last items when the board is too big, least missed first. */
const TAILS = ['photos', 'news', 'events', 'food', 'stays', 'sights', 'notes', 'forecast'] as const;
const KEEP_AT_LEAST: Record<(typeof TAILS)[number], number> = { photos: 0, news: 3, events: 12, food: 8, stays: 6, sights: 10, notes: 8, forecast: 0 };

const shorten = (board: TripBoardData, share: number, drop: Drop): TripBoardData => {
  const next = { ...board };
  for (const list of TAILS) {
    const all = next[list] as { key?: string; placeKey?: string }[];
    const keep = Math.max(KEEP_AT_LEAST[list], Math.floor(all.length * share));
    if (all.length <= keep) continue;
    // Every stop loses its last ones, not the last stop all of its own.
    const nth = new Map<string, number>();
    const turn = all.map((x) => {
      const n = nth.get(x.placeKey ?? '') ?? 0;
      nth.set(x.placeKey ?? '', n + 1);
      return n;
    });
    const kept = new Set(all.map((_, i) => i).sort((a, b) => turn[a] - turn[b] || a - b).slice(0, keep));
    all.forEach((x, i) => kept.has(i) || drop(list, x.key ?? String(i), 'too much'));
    (next as Record<string, unknown>)[list] = all.filter((_, i) => kept.has(i));
  }
  return withDays(next, drop);
};

/** At most so many good and bad points on each item: the first ones are the ones worth reading. */
const fewerPoints = (board: TripBoardData, max: number): TripBoardData => {
  const cut = <T extends { pros: TripPoint[]; cons: TripPoint[] }>(list: T[]): T[] => list.map((x) => ({ ...x, pros: x.pros.slice(0, max), cons: x.cons.slice(0, max) }));
  return { ...board, stays: cut(board.stays), food: cut(board.food), sights: cut(board.sights), legs: board.legs.map((l) => ({ ...l, options: cut(l.options) })) };
};

const withSources = (board: TripBoardData, sources: Map<string, TripSource>, drop: Drop): TripBoardData => {
  let next = board;
  const over = () => sourcesUsed(next).size > TRIP_LIMITS.sources;
  // What is missed least goes first: long lists of points, then the ends of long lists, then the second point.
  for (const cut of [
    () => fewerPoints(next, 3), () => fewerPoints(next, 2), () => shorten(next, 0.8, drop), () => shorten(next, 0.7, drop), () => fewerPoints(next, 1), () => shorten(next, 0.5, drop), () => shorten(next, 0, drop)
  ]) {
    if (!over()) break;
    next = cut();
  }
  if (over()) {
    // Still too many: an item keeps its own source before any price or point in it does.
    const used = [...sourcesUsed(next)];
    used.slice(TRIP_LIMITS.sources).forEach((k) => drop('sources', k, 'too many'));
    next = onlyWith(next, new Set(used.slice(0, TRIP_LIMITS.sources)));
  }
  return { ...next, sources: [...sourcesUsed(next)].flatMap((k) => sources.get(k) ?? []) };
};

/** The board with nothing that stands on another source than these. */
const onlyWith = (board: TripBoardData, keep: Set<string>): TripBoardData => {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk).filter((x) => x !== undefined);
    if (!v || typeof v !== 'object') return v;
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.src)) {
      const src = (o.src as string[]).filter((k) => keep.has(k));
      if (!src.length) return undefined;
      return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, k === 'src' ? src : walk(x)] as const).filter(([, x]) => x !== undefined));
    }
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, walk(x)] as const).filter(([, x]) => x !== undefined));
  };
  const { brief, status, gaps, sources, ...facts } = board;
  const next = { ...(walk(facts) as Omit<TripBoardData, 'brief' | 'status' | 'gaps' | 'sources'>), brief, status, gaps, sources };
  return withDays({ ...next, legs: next.legs.filter((l) => l.options.length) }, () => null);
};

export const bytesOf = (board: TripBoardData): number => Buffer.byteLength(JSON.stringify(board), 'utf8');

const withinBytes = (board: TripBoardData, drop: Drop): TripBoardData => {
  let next = board;
  let size = bytesOf(next);
  if (size <= TRIP_LIMITS.bytes) return next;
  if (next.photos.length) {
    drop('photos', String(next.photos.length), 'too big');
    next = { ...next, photos: [] };
    size = bytesOf(next);
  }
  // The drawn roads are the next to go: the map says so and draws a straight line.
  if (size > TRIP_LIMITS.bytes && next.days.some((d) => d.items.some((i) => i.hop?.path))) {
    drop('days', 'paths', 'too big');
    next = { ...next, days: next.days.map((d) => ({ ...d, items: d.items.map((i) => (i.hop?.path ? { ...i, hop: { mode: i.hop.mode, minutes: i.hop.minutes, km: i.hop.km } } : i)) })) };
    size = bytesOf(next);
  }
  // The words behind a link are nice to have: cut the longest, then more of them.
  for (const max of [220, 120, 0]) {
    if (size <= TRIP_LIMITS.bytes) return next;
    next = { ...next, sources: next.sources.map((s) => (s.snippet && s.snippet.length > max ? (max ? { ...s, snippet: `${s.snippet.slice(0, max - 1).trimEnd()}…` } : { ...s, snippet: undefined }) : s)) };
    size = bytesOf(next);
  }
  for (let i = 0; i < 8 && size > TRIP_LIMITS.bytes; i += 1) {
    const cut = shorten(next, 0.7, drop);
    const used = sourcesUsed(cut);
    next = { ...cut, sources: next.sources.filter((s) => used.has(s.key)) };
    size = bytesOf(next);
  }
  // Only journeys with a great many ways are left to cut: the first ones listed are the best.
  for (const max of [4, 2, 1]) {
    if (size <= TRIP_LIMITS.bytes) return next;
    drop('options', String(max), 'too big');
    const cut = { ...next, legs: next.legs.map((l) => ({ ...l, options: l.options.slice(0, max) })) };
    const used = sourcesUsed(cut);
    next = { ...cut, sources: next.sources.filter((s) => used.has(s.key)) };
    size = bytesOf(next);
  }
  return next;
};
