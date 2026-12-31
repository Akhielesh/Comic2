// Reading ground transport off pages: what counts as a fare, a time or a taxi tariff for one journey, and how several
// sources about the same train or bus become one option. The job (ground.ts) asks; this file decides what may stand.

import type { TripBasis, TripLink, TripMode, TripPoint, TripPrice } from '../../../../../shared/trip/types.js';
import type { PullDoc, PullSpec } from '../pull.js';
import { currencyOf, isOnPage, minutesFrom, moneyFrom, plain } from '../read.js';

/** One end of a journey: a stop, the home town, or an airport. */
export interface End {
  /** Place key, or the plain name when it is not a stop. */
  key: string;
  name: string;
  region?: string;
  country?: string;
  countryCode?: string;
  lat: number;
  lng: number;
  tz?: string;
  currency?: string;
  /** Set for an airport. */
  iata?: string;
  /** The town an airport belongs to. */
  city?: string;
  /** Other names its guide gives it: tickets to Aguas Calientes are sold as Machu Picchu. */
  aka?: string[];
}

export interface FactPrice {
  low: number;
  high?: number;
  currency: string;
  per: TripPrice['per'];
  /** Said beside the price. Absent: the page does not say. */
  trip?: 'one way' | 'round trip' | 'day pass';
  when?: string;
}

/** One thing one source says about one way of doing a journey. */
export interface Fact {
  mode: TripMode;
  /** "PeruRail", or "Taxi" when no company is named. */
  name: string;
  /** What makes two facts be about the same service. Absent: the name. */
  who?: string;
  generic?: boolean;
  minutes?: number;
  price?: FactPrice;
  runs?: string;
  note?: string;
  tone?: 'good' | 'bad';
  /** The words are about a part of the journey only: it starts or ends somewhere else. */
  partFrom?: string;
  partTo?: string;
  /** Read for the opposite direction. */
  back?: boolean;
  /** A taxi meter: the starting fare and the price of a kilometre. */
  start?: { amount: number; currency: string };
  each?: { amount: number; currency: string; unit: 'km' | 'mile' };
  km?: number;
  stops?: number;
  /** Things to know that come with the source itself, not from its words. */
  cons?: string[];
  links?: TripLink[];
  basis: TripBasis;
  url: string;
}
export type SourcedFact = Fact & { src: string[] };

// ---------------------------------------------------------------- modes ------

const MODE_WORDS: Partial<Record<TripMode, RegExp>> = {
  train: /\b(?:trains?|rail(?:way|road)?s?|tren(?:es)?|zug|treno|shinkansen|tgv|eurostar)\b|rail\b/i,
  bus: /\b(?:bus|buses|busses|coach(?:es)?|autob[uú]s(?:es)?|colectivos?)\b|bus\b/i,
  shuttle: /\b(?:shuttles?|minivans?|minibus(?:es)?|vans?|transfers?)\b/i,
  ferry: /\b(?:ferry|ferries|boats?|hydrofoils?|catamarans?|vaporett[oi])\b/i,
  taxi: /\b(?:taxis?|cabs?|taxicabs?)\b/i,
  // Names of apps only as names: "grab a taxi" is not Grab.
  rideshare: /\b(?:Uber|Lyft|Bolt|Grab|DiDi|Didi|Cabify|inDrive|InDrive|Gojek|Careem|FREENOW|Yango|Ola)\b|\b[Rr]ide[- ]?(?:shar\w+|hail\w*|apps?)\b/,
  metro: /\b(?:metro|subway|underground|tube|trams?|streetcars?|light rail|mrt|lrt|skytrain|u-bahn|s-bahn|monorail)\b/i,
  car: /\b(?:driv(?:e|ing)|cars?|rentals?|motorway|highway)\b/i,
  walk: /\b(?:walk(?:ing|s)?|on foot|hik(?:e|ing))\b/i,
  bike: /\b(?:bikes?|bicycles?|cycl(?:e|ing))\b/i
};
const WORD: Partial<Record<TripMode, string>> = {
  train: 'Train', bus: 'Bus', shuttle: 'Shuttle', ferry: 'Ferry', taxi: 'Taxi', rideshare: 'Ride app', metro: 'Metro', car: 'Drive', walk: 'Walk', bike: 'Bike'
};
export const modeWord = (mode: TripMode): string => WORD[mode] ?? mode;

/** The way of travelling, checked against the words: a "train" whose words only speak of a bus is a bus. */
export const modeOf = (claimed: string, words: string): TripMode | null => {
  const mode = (Object.keys(MODE_WORDS) as TripMode[]).find((m) => m === claimed.trim().toLowerCase());
  if (mode && MODE_WORDS[mode]!.test(words)) return mode;
  const said = (Object.keys(MODE_WORDS) as TripMode[]).filter((m) => MODE_WORDS[m]!.test(words));
  if (said.length === 1) return said[0];
  // A line known only by its name ("Alfa Pendular") has no such word beside it.
  return said.length === 0 && mode ? mode : null;
};

/** Faster than this over the straight line, a time belongs to some other journey (km an hour). */
const TOP_SPEED: Partial<Record<TripMode, number>> = { train: 320, bus: 110, shuttle: 110, taxi: 120, rideshare: 120, car: 120, ferry: 80, metro: 90, walk: 7, bike: 30 };
export const plausible = (mode: TripMode, minutes: number, straightKm: number): boolean => straightKm / (minutes / 60) <= (TOP_SPEED[mode] ?? 320);

// ----------------------------------------------------------------- ends ------

const PLACELESS = new Set(
  'the a an from to of at in and or de del la el los las le da do di airport international aeropuerto aeroport flughafen intl city town village centre center central downtown station terminal stop bus train rail railway main old historic area hotel hotels port'.split(' ')
);
const AIRPORT_WORD = /\b(?:airport|aeropuerto|aeroporto|aeroport|flughafen)\b/;
const CENTRE_WORD = /\b(?:city|town|centre|center|downtown|central|station)\b/;
const nameWords = (s: string): string[] => plain(s).split(' ').filter((w) => w.length > 2 && !PLACELESS.has(w));
/** Words many places share: San Jose is not San Francisco. */
const SHARED_WORD = new Set('san santa santo sao saint sankt new north south east west upper lower great grand big puerto porto ciudad villa mount lake cape island beach'.split(' '));
const sameName = (said: string[], name: string[]): boolean => {
  const own = name.filter((w) => !SHARED_WORD.has(w));
  return own.length ? own.some((w) => said.includes(w)) : name.length > 0 && name.every((w) => said.includes(w));
};
const namesOf = (end: End): string[][] => [end.name.split(',')[0], ...(end.aka ?? [])].map(nameWords);

/** Do these words name this end? "Cusco San Pedro station" is Cusco; "the airport" is the airport of the journey. */
export const isEnd = (words: string, end: End, other: End): boolean => {
  const text = plain(words);
  const said = nameWords(words);
  const airport = AIRPORT_WORD.test(text);
  if (end.iata) {
    if (` ${text} `.includes(` ${end.iata.toLowerCase()} `)) return true;
    const town = nameWords(end.city ?? '');
    const own = nameWords(end.name).filter((w) => !town.includes(w));
    if (sameName(said, own)) return true;
    return airport && (!said.length || sameName(said, town));
  }
  if (airport && other.iata) return false;
  if (!said.length) return !!other.iata && CENTRE_WORD.test(text);
  return namesOf(end).some((name) => sameName(said, name));
};
const mentions = (doc: PullDoc, end: End): boolean => {
  const page = ` ${plain(`${doc.title} ${doc.text}`)} `;
  if (end.iata && page.includes(` ${end.iata.toLowerCase()} `)) return true;
  if (end.iata && AIRPORT_WORD.test(page)) return true;
  return namesOf(end).some((own) => own.length > 0 && own.every((w) => page.includes(` ${w} `)));
};

/** "Aguas Calientes, also officially called Machu Picchu Pueblo": the other names a guide opens with. */
export const otherNames = (intro: string): string[] =>
  [...intro.slice(0, 600).matchAll(/\b(?:also|officially|formerly|locally)\s+(?:(?:officially|commonly|sometimes|often)\s+)?(?:known as|called|spelled|spelt)\s+((?:\p{Lu}[\p{L}'’-]+\s?){1,4})/gu)].map((m) => m[1].trim()).slice(0, 2);

type Part = Pick<Fact, 'partFrom' | 'partTo' | 'back'>;
/** Which part of the journey some words are about, or null when they are about another one. */
export const partOf = (fromWords: string, toWords: string, doc: PullDoc, from: End, to: End): Part | null => {
  const a = fromWords && isOnPage(`${doc.title} ${doc.text}`, fromWords) ? fromWords.trim() : '';
  const b = toWords && isOnPage(`${doc.title} ${doc.text}`, toWords) ? toWords.trim() : '';
  const whole = (!a || isEnd(a, from, to)) && (!b || isEnd(b, to, from));
  if (whole) return (a || mentions(doc, from)) && (b || mentions(doc, to)) ? {} : null;
  if ((!a || isEnd(a, to, from)) && (!b || isEnd(b, from, to)) && (a || mentions(doc, to)) && (b || mentions(doc, from))) return { back: true };
  // Trains to Machu Picchu start an hour down the valley, and a taxi fare is given to one square in town: worth
  // knowing, said as what it is. The airport end itself is never swapped for another place.
  if (a && !from.iata && !isEnd(a, from, to) && (b ? isEnd(b, to, from) : !to.iata) && mentions(doc, from)) return { partFrom: a.slice(0, 40) };
  if (b && !to.iata && !isEnd(b, to, from) && a && isEnd(a, from, to) && mentions(doc, to)) return { partTo: b.slice(0, 40) };
  return null;
};

// ---------------------------------------------------------------- money ------

/** "per mile", "/km", "for each 1/8 mile". */
const PER_DISTANCE = /^\W{0,3}(?:per|a|an|each|\/|for (?:each|every))\s*(?:additional\s+)?(?:(\d)\/(\d{1,2})(?:th)?(?:\s+of an?)?\s+)?(km|kilomet\w*|mi\b|miles?)/i;
/** A price of time, not of the ride. A day is kept for passes. */
const PER_TIME = /^\W{0,3}(?:per|an?|each|\/|for (?:each|every))\s*(?:\d+\s+)?(?:min(?:ute)?s?|hours?|hrs?|nights?)\b/i;
const PER_DAY = /^\W{0,3}(?:per|a|each|\/)\s*day\b/i;
/** Money that is not the fare: a fee on top, a discount, a tip. */
const NOT_A_FARE_AFTER = /^\W{0,3}(?:[\p{L}-]+\s+){0,2}(?:fees?|surcharges?|supplements?|tolls?|discounts?|off|extra|tips?|deposits?|fines?|refunds?)\b/iu;
const NOT_A_FARE_BEFORE = /\b(?:save|saves|extra|plus|add|adds|surcharge|supplement|discount|fee|tip|fine|deposit)(?:\s+(?:of|is|up to|a|an))?\W{0,3}$/i;

interface Written extends Omit<FactPrice, 'per'> {
  /** The words that follow it on the page. */
  after: string;
  before: string;
}
/** A price as written in the quote, with its neighbours. The currency may stand just outside the copied words. */
const written = (price: string, quote: string, local?: string): Written | null => {
  if (!price) return null;
  const at = quote.toLowerCase().indexOf(price.toLowerCase());
  const after = at < 0 ? '' : quote.slice(at + price.length, at + price.length + 40);
  const before = at < 0 ? '' : quote.slice(Math.max(0, at - 30), at);
  const code = currencyOf(price, local) ?? currencyOf(before.slice(-5) + price + after.slice(0, 8), local);
  if (!code) return null;
  const money = moneyFrom(price, local) ?? moneyFrom(`${price} ${code}`, local);
  return money ? { low: money.low, ...(money.high ? { high: money.high } : {}), currency: money.currency, after, before } : null;
};

const tripOf = (quote: string): FactPrice['trip'] =>
  /\b(?:day pass|daily pass|24[- ]?h(?:ours?|rs?)?|one[- ]day (?:pass|ticket|card)|day ticket)\b/i.test(quote) ? 'day pass'
  : /\bround[- ]?trip\b|\breturn (?:ticket|fare|trip|journey)|\bida y vuelta\b|\bboth ways\b/i.test(quote) ? 'round trip'
  : /\bone[- ]?way\b|\beach way\b|\bper way\b|\bsingle (?:ticket|fare|ride|journey|trip)\b/i.test(quote) ? 'one way'
  : undefined;

const perOf = (mode: TripMode, quote: string, inTown: boolean): FactPrice['per'] => {
  if (mode === 'taxi' || mode === 'car') return /\b(?:per person|a person|pp|per passenger|per seat)\b/i.test(quote) ? 'person' : 'ride';
  if (/\bper (?:car|vehicle|van|group)\b/i.test(quote)) return 'group';
  if (inTown && tripOf(quote) === 'day pass') return 'day';
  return inTown ? 'ride' : 'person';
};

// -------------------------------------------------------------- official ------

const GOVERNMENT = /(?:^|\.)(?:gov|mil)$|(?:^|\.)(?:gov|gob|gouv|gub|govt|go|admin)\.[a-z]{2}$/;
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'gob', 'or', 'ne', 'ac', 'go']);
const siteName = (host: string): string => {
  const parts = host.replace(/^www\./, '').split('.');
  const at = parts.length > 2 && SECOND_LEVEL.has(parts[parts.length - 2]) ? parts.length - 3 : parts.length - 2;
  return (parts[Math.max(0, at)] ?? '').replace(/-/g, '');
};
/** The operator's own site or a government's. A site that only sounds official ("...airport-guide.com") is not. */
export const isOfficial = (url: string, operator: string): boolean => {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (GOVERNMENT.test(host)) return true;
  const site = siteName(host);
  const who = plain(operator).replace(/ /g, '');
  if (site.length < 3 || who.length < 3) return false;
  return site === who || (who.length >= 4 && site.includes(who) && site.length - who.length <= 3) || (site.length >= 4 && who.includes(site));
};

// ------------------------------------------------------------ what to ask ------

const RULES = [
  'operator is the company or the line as the page writes it. For a taxi without a company write the word the page uses.',
  'start and each are only for a taxi meter: the starting fare, and the price per km or mile together with its unit.',
  'runs is how often it goes or between which hours, as written ("every 20 minutes", "4 trains a day", "from 6 am to 1 am").',
  'People land late: keep what the page says about nights (the last departure, a night bus, a night fare, taxis at any hour), in runs or note.',
  'note is 3 to 14 words from the quote that say something good or bad about this way (comfort, crowds, luggage, booking early, views, safety); tone is good or bad.',
  'Leave a field empty when the quote does not hold it. One item may hold only a note. No flights, tours, hotels or entry tickets.'
];
const COPIED = ['time', 'price', 'runs', 'start', 'each', 'note'];
const EXAMPLE = { mode: 'train', operator: 'Example Rail', from: 'Town A', to: 'Town B', time: '1 h 45 min', price: 'US$ 70', runs: '4 trains a day', start: '', each: '', note: '', tone: '' };

/** What all the words about one way of travelling must pass, whichever journey they are about. */
const readFact = (
  item: Record<string, string>,
  doc: PullDoc,
  opts: { local?: string; currencies: ReadonlySet<string>; inTown: boolean; straightKm?: number }
): Fact | null => {
  const quote = item.quote ?? '';
  const operator = (item.operator ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const mode = modeOf(item.mode ?? '', `${operator} ${quote}`);
  if (!mode) return null;
  const own = plain(operator).split(' ').filter((w) => !/^(?:the|a|by|local|public|official|city|airport|taxis?|cabs?|bus|buses|coach|trains?|rail|shuttles?|ferry|ferries|boats?|metro|subway|trams?|cars?|walk\w*|bikes?|driv\w*|service|services)$/.test(w));
  const generic = own.length === 0;
  const out: Fact = {
    mode,
    name: generic ? (mode === 'metro' && /\btrams?\b/i.test(operator) ? 'Tram' : modeWord(mode)) : operator,
    ...(generic ? { generic: true } : {}),
    basis: isOfficial(doc.url, generic ? '' : operator) ? 'published' : 'reported',
    url: doc.url
  };
  const allowed = (c: string) => opts.currencies.size === 0 || opts.currencies.has(c);

  const minutes = item.time ? minutesFrom(item.time) : null;
  if (minutes && minutes < 4 * 24 * 60 && (opts.straightKm === undefined || plausible(mode, minutes, opts.straightKm))) out.minutes = minutes;

  // The model may put a meter's "2.16 per mile" under price: the words beside it decide what it is.
  let each = written(item.each ?? '', quote, opts.local);
  let price = written(item.price ?? '', quote, opts.local);
  const unitOf = (w: Written | null, own: string) => (w ? PER_DISTANCE.exec(w.after) ?? PER_DISTANCE.exec(own.replace(/^.*?\d[\d.,]*/, '')) : null);
  if (price && unitOf(price, item.price ?? '')) {
    each ??= price;
    price = null;
  }
  if (price && (NOT_A_FARE_AFTER.test(price.after) || NOT_A_FARE_BEFORE.test(price.before) || PER_TIME.test(price.after))) price = null;
  if (price && PER_DAY.test(price.after) && (!opts.inTown || mode === 'taxi' || mode === 'car')) price = null;
  // A ride app's price moves by the minute; nobody's page knows it.
  if (price && mode !== 'rideshare' && mode !== 'walk' && allowed(price.currency)) {
    const trip = tripOf(quote);
    out.price = { low: price.low, ...(price.high ? { high: price.high } : {}), currency: price.currency, per: perOf(mode, quote, opts.inTown), ...(trip ? { trip } : {}) };
  }
  if (mode === 'taxi') {
    const unit = unitOf(each, item.each ?? '') ?? unitOf(each, item.price ?? '');
    const start = written(item.start ?? '', quote, opts.local);
    const share = unit?.[1] ? Number(unit[1]) / Number(unit[2]) : 1;
    if (each && unit && share > 0 && allowed(each.currency)) out.each = { amount: Math.round((each.low / share) * 100) / 100, currency: each.currency, unit: /^k/i.test(unit[3]) ? 'km' : 'mile' };
    if (start && allowed(start.currency)) out.start = { amount: start.low, currency: start.currency };
  }

  const runs = (item.runs ?? '').replace(/\s+/g, ' ').trim();
  if (runs && runs.length <= 60 && /[a-z]/i.test(runs)) out.runs = runs[0].toUpperCase() + runs.slice(1);
  const note = (item.note ?? '').replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '');
  const count = note.split(' ').length;
  if ((item.tone === 'good' || item.tone === 'bad') && count >= 2 && count <= 18 && note.length <= 120) {
    out.note = note[0].toUpperCase() + note.slice(1);
    out.tone = item.tone;
  }
  return out;
};

export const saysSomething = (f: Fact): boolean => !!(f.minutes || f.price || f.runs || f.note || f.each || f.start);

/** Currencies a price for this journey can honestly be in: its own countries', and the two travellers are quoted in. */
const currenciesFor = (ends: End[]): ReadonlySet<string> => {
  const own = ends.map((e) => e.currency).filter((c): c is string => !!c);
  // A page about Dulles airport in pounds is a page made for somebody else.
  return own.length === ends.length ? new Set([...own, 'USD', 'EUR']) : new Set();
};

export const journeySpec = (from: End, to: End, straightKm: number, opts: { children?: boolean; budget?: boolean } = {}): PullSpec<Fact> => ({
  what: `Ways to travel from ${from.name} to ${to.name}: trains, buses, shuttles, ferries, metro, taxis, ride apps. One item for each operator or kind of ride.`,
  example: EXAMPLE,
  rules: [
    'mode is one of train, bus, shuttle, ferry, metro, taxi, rideshare, car, walk.',
    'from and to are the two ends these words are about, as the page writes them. If the page speaks of a part of the way, write that part. Leave them empty when it does not say.',
    'price is the fare for the whole ride, for one person or for one taxi, with its currency.',
    ...RULES,
    ...(opts.children ? ['Also copy as a note what a page says about children: free under an age, child fares, seats.'] : []),
    ...(opts.budget ? ['Also copy as a note words that call a way the cheapest or too expensive.'] : [])
  ],
  copied: COPIED,
  named: ['operator'],
  max: 12,
  keep: (item, doc) => {
    const part = partOf(item.from ?? '', item.to ?? '', doc, from, to);
    if (!part) return null;
    const fact = readFact(item, doc, {
      local: to.currency ?? from.currency,
      currencies: currenciesFor([from, to]),
      inTown: false,
      ...(part.partFrom || part.partTo ? {} : { straightKm })
    });
    if (!fact || !(saysSomething(fact) || (item.from && item.to && !fact.generic))) return null;
    return { ...fact, ...part };
  }
});

/** Getting around inside towns, from their travel guides: each page is one town. */
export const aroundSpec = (towns: Map<string, End>): PullSpec<Fact & { town: string }> => ({
  what: 'How to get around inside each town: metro, tram, bus, taxi, ride apps, ferries, bikes, walking. One item for each kind, with its price if the page gives one.',
  example: { mode: 'metro', operator: 'Metro', time: '', price: '€1.80', runs: 'every 5 minutes', start: '', each: '', note: '', tone: '' },
  rules: [
    'mode is one of metro, bus, train, shuttle, ferry, taxi, rideshare, car, bike, walk.',
    'price is for one ride, or for a day pass, with its currency.',
    ...RULES
  ],
  copied: COPIED,
  named: ['operator'],
  max: 14,
  keep: (item, doc) => {
    const town = towns.get(doc.url);
    if (!town) return null;
    const fact = readFact(item, doc, { local: town.currency, currencies: currenciesFor([town]), inTown: true });
    return fact && saysSomething(fact) ? { ...fact, town: town.key } : null;
  }
});

// ------------------------------------------------------------ what to read ------

const HAS_WAY = new RegExp(
  Object.entries(MODE_WORDS)
    .filter(([m]) => m !== 'car' && m !== 'walk')
    .map(([, re]) => re!.source)
    .join('|'),
  'i'
);
const HAS_FIGURE = /\d\s*(?:h\b|hrs?\b|hours?|min)|[€$£¥₹₩฿]\s?\d|\d\s?(?:€|usd|eur|soles?|pen|yen|jpy|baht|rupees?)|\bevery \d|\bper (?:person|km|mile|way)\b|\bS\/\s?\d|\b(?:last|night) (?:train|bus|departure|service|ferry|fare|tariff|rate)s?\b|\b24[- ]hours?\b|\bmidnight\b/i;

/** The lines of a long page that speak of travelling, in order, with the heading above them. */
export const travelLines = (text: string, limit: number): string => {
  if (text.length <= limit) return text;
  const lines = text
    .split('\n')
    .flatMap((l) => (l.length > 700 ? l.split(/(?<=[.!?])\s+/) : [l]))
    .map((l) => l.trim())
    .filter(Boolean);
  const score = lines.map((l) => (HAS_WAY.test(l) ? 2 : 0) + (HAS_FIGURE.test(l) ? 2 : 0));
  const keep = new Set<number>();
  let used = 0;
  const take = (i: number) => {
    if (keep.has(i) || used + lines[i].length + 1 > limit) return;
    keep.add(i);
    used += lines[i].length + 1;
  };
  for (const wanted of [4, 2]) {
    score.forEach((s, i) => {
      if (s !== wanted) return;
      take(i);
      if (i > 0 && lines[i - 1].length <= 80) take(i - 1);
    });
  }
  return [...keep].sort((a, b) => a - b).map((i) => lines[i]).join('\n');
};

// --------------------------------------------------------------- merging ------

/** One way of doing the journey, before its links and its place in the list. */
export interface Way {
  mode: TripMode;
  name: string;
  generic: boolean;
  minutes?: number;
  minutesBasis?: TripBasis;
  km?: number;
  stops?: number;
  runs?: string;
  price?: TripPrice;
  partial: boolean;
  pros: TripPoint[];
  cons: TripPoint[];
  links: TripLink[];
  src: string[];
}

const RANK: Record<TripBasis, number> = { live: 0, seen: 0, published: 1, reported: 2, estimate: 3 };
const uniq = <T>(list: T[]): T[] => [...new Set(list)];
const srcOf = (facts: SourcedFact[]): string[] => uniq(facts.flatMap((f) => f.src));
export const lasting = (minutes: number): string => {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ');
};
const amount = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2));
export const money = (low: number, high: number | undefined, currency: string): string => `${amount(low)}${high && high > low ? ` to ${amount(high)}` : ''} ${currency}`;

const pickMinutes = (facts: SourcedFact[], cons: TripPoint[]): Pick<Way, 'minutes' | 'minutesBasis'> => {
  const all = facts.filter((f) => f.minutes);
  if (!all.length) return {};
  const best = Math.min(...all.map((f) => RANK[f.basis]));
  const top = all.filter((f) => RANK[f.basis] === best).sort((a, b) => a.minutes! - b.minutes!);
  const [low, high] = [Math.min(...all.map((f) => f.minutes!)), Math.max(...all.map((f) => f.minutes!))];
  if (high >= low * 1.5 && high - low >= 20) cons.push({ text: `Sources say ${lasting(low)} to ${lasting(high)}`, src: srcOf(all) });
  const mid = top[Math.floor((top.length - 1) / 2)];
  return { minutes: mid.minutes, minutesBasis: mid.basis };
};

const TRIP_ORDER = ['one way', undefined, 'day pass', 'round trip'];
const pickPrice = (facts: SourcedFact[], mode: TripMode, cons: TripPoint[]): TripPrice | undefined => {
  const all = facts.filter((f): f is SourcedFact & { price: FactPrice } => !!f.price);
  if (!all.length) return undefined;
  // Only like with like: one currency, one unit, one way or there and back.
  const groups = new Map<string, typeof all>();
  for (const f of all) {
    const k = `${f.price.currency}|${f.price.per}|${f.price.trip ?? ''}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  const best = (g: typeof all) => Math.min(...g.map((f) => RANK[f.basis]));
  const [group] = [...groups.values()].sort(
    (a, b) => best(a) - best(b) || TRIP_ORDER.indexOf(a[0].price.trip) - TRIP_ORDER.indexOf(b[0].price.trip) || b.length - a.length
  );
  const top = group.filter((f) => RANK[f.basis] === best(group));
  const lowOf = (list: typeof all) => Math.min(...list.map((f) => f.price.low));
  const highOf = (list: typeof all) => Math.max(...list.map((f) => f.price.high ?? f.price.low));
  const [low, high, { currency, per, trip }] = [lowOf(top), highOf(top), top[0].price];
  const rest = group.filter((f) => !top.includes(f));
  if (top.length > 1 && high >= low * 2) cons.push({ text: `Sources disagree on the fare: ${money(low, high, currency)}`, src: srcOf(top) });
  else if (rest.length && (highOf(rest) >= high * 1.5 || lowOf(rest) <= low / 1.5)) {
    cons.push({ text: `Other pages say ${money(lowOf(rest), highOf(rest), currency)}`, src: srcOf(rest) });
  }
  const when = top.find((f) => f.price.when)?.price.when;
  const covers = trip ?? (per === 'person' && mode !== 'taxi' ? 'one way or round trip not stated' : undefined);
  return { low, ...(high > low ? { high } : {}), currency, per, basis: top[0].basis, ...(covers ? { covers } : {}), ...(when ? { when } : {}), src: srcOf(top) };
};

const whoOf = (f: Fact): string =>
  plain(f.who ?? f.name).replace(/\b(?:the|s a|sa|s a c|ltd|limited|inc|llc|gmbh|trains?|bus|buses|railways?|service|services|company)\b/g, ' ').replace(/ +/g, ' ').trim() || plain(f.name);

/** Everything the sources say about each way, as one option per service. */
export const mergeWays = (facts: SourcedFact[]): Way[] => {
  const groups = new Map<string, SourcedFact[]>();
  for (const f of facts) {
    const k = [f.mode, whoOf(f), plain(f.partFrom ?? ''), plain(f.partTo ?? '')].join('|');
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  const ways = [...groups.values()].map((all): Way => {
    // Words about the way back stand in only when nobody wrote about this direction.
    const there = all.filter((f) => !f.back);
    const said = (pick: (f: SourcedFact) => unknown): SourcedFact[] => (there.some(pick) ? there : all);
    const cons: TripPoint[] = [];
    const pros: TripPoint[] = [];
    const point = (list: TripPoint[], text: string, src: string[]) => {
      if (list.length < 3 && !list.some((p) => plain(p.text) === plain(text))) list.push({ text, src });
    };
    const { partFrom, partTo, mode } = all[0];
    if (partFrom) point(cons, `Starts in ${partFrom}: getting there is separate`, all[0].src);
    if (partTo) point(cons, `Ends in ${partTo}: the rest is separate`, all[0].src);
    const time = pickMinutes(said((f) => f.minutes), cons);
    const price = pickPrice(said((f) => f.price), mode, cons);
    // A figure for the way back is not a published figure for this way, however alike they usually are.
    const borrowed = [time.minutes && !there.some((f) => f.minutes) ? 'time' : '', price && !there.some((f) => f.price) ? 'fare' : ''].filter(Boolean);
    if (borrowed.includes('time')) time.minutesBasis = 'estimate';
    if (price && borrowed.includes('fare')) Object.assign(price, { basis: 'estimate', how: 'The fare read for the other direction.' });
    if (borrowed.length) point(cons, `The ${borrowed.join(' and ')} ${borrowed.length > 1 ? 'were' : 'was'} read for the other direction`, srcOf(all));
    // The tariff itself is worth knowing where the fare for the ride is not published.
    const meter = price ? undefined : all.find((f) => f.each);
    if (meter?.each) {
      const start = meter.start?.currency === meter.each.currency ? `${money(meter.start.amount, undefined, meter.start.currency)} to start, then ` : '';
      point(pros, `By the meter: ${start}${money(meter.each.amount, undefined, meter.each.currency)} a ${meter.each.unit}`, meter.src);
    }
    for (const f of all) for (const text of f.cons ?? []) point(cons, text, f.src);
    for (const f of all) if (f.note) point(f.tone === 'bad' ? cons : pros, f.note, f.src);
    const ranked = [...all].sort((a, b) => RANK[a.basis] - RANK[b.basis]);
    const first = ranked[0];
    const runs = ranked.find((f) => f.runs)?.runs;
    const km = ranked.find((f) => f.km)?.km;
    const stops = ranked.find((f) => f.stops !== undefined)?.stops;
    const links = ranked.flatMap((f) => f.links ?? []);
    return {
      mode,
      name: `${first.name}${partFrom ? ` from ${partFrom}` : ''}${partTo ? ` to ${partTo}` : ''}`,
      generic: all.every((f) => !!f.generic),
      ...time,
      ...(km ? { km } : {}),
      ...(stops !== undefined ? { stops } : {}),
      ...(runs ? { runs } : {}),
      ...(price ? { price } : {}),
      partial: !!(partFrom || partTo),
      pros,
      cons,
      links: links.filter((l, i) => links.findIndex((x) => x.template === l.template) === i),
      src: srcOf(all)
    };
  });
  // "Buses take two hours" adds nothing once a bus company with a time and a fare is there.
  return ways.filter((w) => !(w.generic && !w.partial && ways.some((o) => o !== w && o.mode === w.mode && !o.generic && !o.partial && o.minutes && o.price)));
};

/** What a taxi would cost by the published meter over the measured road. Null without a price per km or mile. */
export const byMeter = (facts: SourcedFact[], roadKm: number, roadSrc: string[]): TripPrice | null => {
  const meters = facts.filter((f) => f.mode === 'taxi' && f.each).sort((a, b) => RANK[a.basis] - RANK[b.basis]);
  const meter = meters[0];
  if (!meter?.each || !(roadKm > 0)) return null;
  const { amount: each, currency, unit } = meter.each;
  // The starting fare must come from the same page as the rate.
  const start = meter.start ? meter : facts.find((f) => f.url === meter.url && f.start?.currency === currency);
  const first = start?.start?.currency === currency ? start.start.amount : undefined;
  const distance = Math.round((unit === 'km' ? roadKm : roadKm / 1.609344) * 10) / 10;
  const site = new URL(meter.url).hostname.replace(/^www\./, '');
  return {
    low: Math.round(((first ?? 0) + each * distance) * 100) / 100,
    currency,
    per: 'ride',
    basis: 'estimate',
    covers: 'one way, by the meter',
    how: `${first !== undefined ? `${money(first, undefined, currency)} to start plus ` : ''}${money(each, undefined, currency)} a ${unit} for ${distance} ${unit === 'km' ? 'km' : 'miles'} by road, from the tariff on ${site}. ${first === undefined ? 'The starting fare is not stated. ' : ''}Waiting, tolls and tips are not counted.`,
    src: uniq([...meter.src, ...(start && start !== meter ? start.src : []), ...roadSrc])
  };
};
